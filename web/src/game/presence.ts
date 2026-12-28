export interface PeerState {
  id: string;
  nickname: string;
  uniform: string | null;
  vehicle: string | null;
  appearance?: Record<string, string> | null;
  accessories?: string[] | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
  anim: string;
}

export type ChatScope = 'city' | 'nearby';

export interface ChatMessage {
  id: string;
  from: string;
  nickname: string;
  uniform: string | null;
  scope: ChatScope;
  body: string;
  at: number;
}

export type ChatErrorCode = 'rate_limited' | 'invalid_param' | 'sensitive' | 'not_ready' | 'muted' | 'chat_disabled';

export type PresenceStatus = 'connecting' | 'connected' | 'disconnected' | 'room_full' | 'banned' | 'replaced' | 'disabled';

export interface PresenceCallbacks {
  onPeers(peers: PeerState[]): void;
  onStatus(status: PresenceStatus): void;
  onEvent(kind: string, phase: string, durationS: number): void;
  onSocial?(kind: string, data: Record<string, unknown>): void;
  onChat?(msg: ChatMessage): void;
  onChatError?(code: string, message: string): void;
}

export type PresenceFrame =
  | { t: 'welcome' }
  | { t: 'peers'; players: PeerState[] }
  | { t: 'event'; kind: string; phase: string; durationS: number }
  | { t: 'social'; kind: string; data: Record<string, unknown> }
  | { t: 'error'; code: string }
  | { t: 'chat'; message: ChatMessage }
  | { t: 'chat_error'; code: string; message: string };

function finiteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function parsePeerState(value: unknown): PeerState | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || !raw.id || typeof raw.nickname !== 'string') return null;
  const peer: PeerState = {
    id: raw.id,
    nickname: raw.nickname,
    uniform: typeof raw.uniform === 'string' ? raw.uniform : null,
    vehicle: typeof raw.vehicle === 'string' ? raw.vehicle : null,
    x: finiteNumber(raw.x),
    y: finiteNumber(raw.y),
    z: finiteNumber(raw.z),
    yaw: finiteNumber(raw.yaw),
    anim: typeof raw.anim === 'string' ? raw.anim : 'idle',
  };
  if (raw.appearance && typeof raw.appearance === 'object' && !Array.isArray(raw.appearance)) {
    const appearance: Record<string, string> = {};
    for (const [key, val] of Object.entries(raw.appearance as Record<string, unknown>)) {
      if (typeof val === 'string') appearance[key] = val;
    }
    peer.appearance = appearance;
  }
  if (Array.isArray(raw.accessories)) {
    peer.accessories = raw.accessories.filter((item): item is string => typeof item === 'string');
  }
  return peer;
}

/** Parse one server frame from the presence socket. Returns null for frames the client ignores. */
export function parsePresenceFrame(input: unknown): PresenceFrame | null {
  let msg: Record<string, unknown>;
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (!parsed || typeof parsed !== 'object') return null;
      msg = parsed as Record<string, unknown>;
    } catch {
      return null;
    }
  } else if (input && typeof input === 'object') {
    msg = input as Record<string, unknown>;
  } else {
    return null;
  }

  if (msg.t === 'welcome') return { t: 'welcome' };
  if (msg.t === 'peers' && Array.isArray(msg.players)) {
    return { t: 'peers', players: msg.players.map(parsePeerState).filter((p): p is PeerState => p !== null) };
  }
  if (msg.t === 'event' && typeof msg.kind === 'string' && msg.kind) {
    return { t: 'event', kind: msg.kind, phase: typeof msg.phase === 'string' ? msg.phase : '', durationS: Number(msg.duration_s) || 0 };
  }
  if (msg.t === 'social' && typeof msg.kind === 'string' && msg.kind) {
    return { t: 'social', kind: msg.kind, data: msg };
  }
  if (msg.t === 'error' && typeof msg.code === 'string') return { t: 'error', code: msg.code };
  if (msg.t === 'chat' && msg.message && typeof msg.message === 'object') {
    const m = msg.message as Record<string, unknown>;
    const scope: ChatScope | null = m.scope === 'city' ? 'city' : m.scope === 'nearby' ? 'nearby' : null;
    if (!scope || typeof m.id !== 'string' || typeof m.from !== 'string' || typeof m.nickname !== 'string' || typeof m.body !== 'string') {
      return null;
    }
    return {
      t: 'chat',
      message: {
        id: m.id,
        from: m.from,
        nickname: m.nickname,
        uniform: typeof m.uniform === 'string' ? m.uniform : null,
        scope,
        body: m.body,
        at: Number(m.at) || 0,
      },
    };
  }
  if (msg.t === 'chat_error' && typeof msg.code === 'string') {
    return { t: 'chat_error', code: msg.code, message: typeof msg.message === 'string' ? msg.message : '' };
  }
  return null;
}

/** Wire payload for a chat frame; exported so tests can assert the exact shape. */
export function chatPayload(scope: ChatScope, body: string): string {
  return JSON.stringify({ t: 'chat', scope, body });
}

const WS_OPEN = 1;

export class PresenceClient {
  private ws: WebSocket | null = null;
  private stopped = false;
  private retry = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectedAt = 0;

  constructor(private callbacks: PresenceCallbacks) {}

  connect(): void {
    if (this.stopped) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${location.host}${import.meta.env.BASE_URL}ws/v1/presence`;
    this.callbacks.onStatus('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => { this.connectedAt = Date.now(); };
    ws.onmessage = (ev) => {
      const frame = parsePresenceFrame(String(ev.data));
      if (!frame) return;
      if (frame.t === 'welcome') {
        this.retry = 0;
        this.callbacks.onStatus('connected');
      } else if (frame.t === 'peers') {
        this.callbacks.onPeers(frame.players);
      } else if (frame.t === 'event') {
        this.callbacks.onEvent(frame.kind, frame.phase, frame.durationS);
      } else if (frame.t === 'social') {
        this.callbacks.onSocial?.(frame.kind, frame.data);
      } else if (frame.t === 'chat') {
        this.callbacks.onChat?.(frame.message);
      } else if (frame.t === 'chat_error') {
        this.callbacks.onChatError?.(frame.code, frame.message);
      } else if (frame.t === 'error' && frame.code === 'room_full') {
        this.stopped = true;
        this.callbacks.onStatus('room_full');
      }
    };
    ws.onclose = (ev) => {
      this.ws = null;
      if (this.connectedAt > 0) {
        this.callbacks.onPeers([]);
        this.connectedAt = 0;
      }
      if (ev.code === 4001) { this.stopped = true; this.callbacks.onStatus('room_full'); return; }
      if (ev.code === 4002) { this.stopped = true; this.callbacks.onStatus('replaced'); return; }
      if (ev.code === 4003) { this.stopped = true; this.callbacks.onStatus('banned'); return; }
      if (this.stopped) return;
      this.callbacks.onStatus('disconnected');
      this.scheduleReconnect();
    };
    ws.onerror = () => { /* handled by onclose */ };
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    const delays = [1000, 2000, 4000, 8000];
    const delay = delays[Math.min(this.retry, delays.length - 1)];
    this.retry += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  sendState(state: {
    x: number; y: number; z: number; yaw: number; anim: string;
    vehicle: string | null; uniform: string | null;
    appearance: Record<string, string>; accessories: string[];
  }): void {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return;
    this.ws.send(JSON.stringify({ t: 'state', ...state }));
  }

  /** Send a chat frame; returns false when the socket is not open. */
  sendChat(scope: ChatScope, body: string): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return false;
    this.ws.send(chatPayload(scope, body));
    return true;
  }

  close(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
      this.ws = null;
    }
  }
}
