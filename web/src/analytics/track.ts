import { api } from '../api/client';

interface QueuedEvent {
  event_id: string;
  name: string;
  anon_id: string;
  client_ts: string;
  props: Record<string, unknown>;
}

const STORAGE_KEY = 'nc_events_queue_v1';
let anonId = '';
let queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
let started = false;

function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'ev-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function initAnalytics(id: string): void {
  anonId = id;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as QueuedEvent[];
      if (Array.isArray(parsed)) queue = parsed.slice(-200);
    }
  } catch { /* ignore storage errors */ }
  if (!started) {
    started = true;
    window.addEventListener('pagehide', flushBeacon);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushBeacon();
    });
  }
  schedule();
}

function socketUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}${import.meta.env.BASE_URL}ws/v1/presence`;
}

export function track(name: string, props: Record<string, unknown> = {}): void {
  if (!anonId) return;
  queue.push({ event_id: uuid(), name, anon_id: anonId, client_ts: new Date().toISOString(), props });
  if (queue.length > 500) queue = queue.slice(-500);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(queue.slice(-200))); } catch { /* ignore */ }
  if (queue.length >= 20) void flush();
  else schedule();
}

function schedule(): void {
  if (timer) return;
  timer = setTimeout(() => { timer = null; void flush(); }, 4000);
}

export async function flush(): Promise<void> {
  if (flushing || queue.length === 0 || !anonId) return;
  flushing = true;
  try {
    const batch = queue.slice(0, 20);
    await api.trackEvents(anonId, batch);
    const done = new Set(batch.map((e) => e.event_id));
    queue = queue.filter((e) => !done.has(e.event_id));
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(queue.slice(-200))); } catch { /* ignore */ }
  } catch {
    // keep events for the next attempt
  } finally {
    flushing = false;
    if (queue.length > 0) schedule();
  }
}

export function flushBeacon(): void {
  if (queue.length === 0 || !anonId || typeof navigator.sendBeacon !== 'function') return;
  const batch = queue.slice(0, 20);
  const body = JSON.stringify({ anon_id: anonId, events: batch });
  const sent = navigator.sendBeacon(`${import.meta.env.BASE_URL}api/v1/analytics/events`, new Blob([body], { type: 'application/json' }));
  if (!sent) return;
  const done = new Set(batch.map((e) => e.event_id));
  queue = queue.filter((e) => !done.has(e.event_id));
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(queue.slice(-200))); } catch { /* ignore */ }
}

export function reportClientError(message: string, stack: string, appBuild: string, worldVersion: string, fatal = false): void {
  void api.clientError({ message, stack, app_build: appBuild, world_version: worldVersion, actor: anonId, fatal }).catch(() => undefined);
}

export function presenceSocketUrl(): string { return socketUrl(); }
