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

export type PresenceStatus = 'connecting' | 'connected' | 'disconnected' | 'room_full' | 'banned' | 'replaced' | 'disabled';

export interface PresenceCallbacks {
  onPeers(peers: PeerState[]): void;
  onStatus(status: PresenceStatus): void;
  onEvent(kind: string, phase: string, durationS: number): void;
  onSocial?(kind: string, data: Record<string, unknown>): void;
}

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
      let msg: { t?: string; players?: PeerState[]; code?: string; kind?: string; phase?: string; duration_s?: number } & Record<string, unknown>;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (msg.t === 'welcome') {
        this.retry = 0;
        this.callbacks.onStatus('connected');
      } else if (msg.t === 'peers' && Array.isArray(msg.players)) {
        this.callbacks.onPeers(msg.players);
      } else if (msg.t === 'event' && msg.kind) {
        this.callbacks.onEvent(msg.kind, msg.phase || '', Number(msg.duration_s) || 0);
      } else if (msg.t === 'social' && msg.kind) {
        this.callbacks.onSocial?.(msg.kind, msg);
      } else if (msg.t === 'error' && msg.code === 'room_full') {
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
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ t: 'state', ...state }));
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
