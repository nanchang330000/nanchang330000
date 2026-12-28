// Boot sequence: parallel meta/world/guest/me loading, client identity and the meta poll
// that drives the maintenance and update banners.
import { api } from '../../api/client';
import { initAnalytics } from '../../analytics/track';
import type { ContentPack, Manifest, Meta, Profile } from '../../game/contentTypes';
import { evaluateMeta } from '../../game/update';
import { mergeGuestDefaults, randomAnonId } from './guest';
import { loadStoredGuest } from './persistence';
import type { GuestState, LoadStep } from './types';

const GUEST_TOKEN_KEY = 'nc_guest_token_v1';
const ANON_ID_KEY = 'nc_anon_id_v1';

export interface BootDeps {
  meta: Meta | null;
  content: ContentPack | null;
  manifest: Manifest | null;
  guestToken: string;
  anonId: string;
  profile: Profile | null;
  guest: GuestState | null;
  ready: boolean;
  loadStep: LoadStep;
  loadProgress: number;
  error: string;
  serverOffsetMs: number;
  maintenance: boolean;
  updateAvailable: boolean;
  latestMeta: Meta | null;
  lastMetaCheckAt: number;
  track(name: string, props?: Record<string, unknown>): void;
}

async function loadWorld(): Promise<{ manifest: Manifest; content: ContentPack }> {
  const [manifestRes, contentRes] = await Promise.all([
    fetch(`${import.meta.env.BASE_URL}world/manifest.json`, { cache: 'no-cache' }),
    fetch(`${import.meta.env.BASE_URL}world/content.json`, { cache: 'no-cache' }),
  ]);
  if (!manifestRes.ok || !contentRes.ok) throw new Error('世界数据加载失败');
  const [manifest, content] = await Promise.all([
    manifestRes.json() as Promise<Manifest>,
    contentRes.json() as Promise<ContentPack>,
  ]);
  return { manifest, content };
}

/** Client analytics id, created on first launch and reused afterwards. */
export function ensureAnonId(): string {
  let anonId = '';
  try { anonId = localStorage.getItem(ANON_ID_KEY) || ''; } catch { /* storage unavailable */ }
  if (!anonId) {
    anonId = randomAnonId();
    try { localStorage.setItem(ANON_ID_KEY, anonId); } catch { /* ignore */ }
  }
  return anonId;
}

/** Poll meta and recompute the maintenance / update flags. */
export async function pollMeta(deps: BootDeps): Promise<void> {
  try {
    const meta = await api.meta();
    deps.lastMetaCheckAt = Date.now();
    deps.serverOffsetMs = Date.parse(meta.server_time) - Date.now();
    deps.latestMeta = meta;
    if (!deps.meta) {
      deps.maintenance = !!meta.maintenance;
      deps.updateAvailable = false;
      return;
    }
    const ev = evaluateMeta(deps.meta, meta);
    deps.maintenance = ev.maintenance;
    deps.updateAvailable = ev.maintenance ? false : ev.updateAvailable;
  } catch {
    // Ignore transient network failures; the next poll retries.
  }
}

/** Full boot: meta first (maintenance short-circuits), then world, guest save and profile. */
export async function bootSession(deps: BootDeps): Promise<void> {
  deps.loadStep = 'meta';
  deps.loadProgress = 4;
  try {
    let storedToken = '';
    try { storedToken = localStorage.getItem(GUEST_TOKEN_KEY) || ''; } catch { /* storage unavailable */ }
    const metaP = api.meta();
    const worldP = loadWorld();
    const guestP = !storedToken && typeof api.guest === 'function' ? api.guest() : Promise.resolve(null);
    const meP = typeof api.me === 'function' ? api.me().catch(() => null) : Promise.resolve(null);
    // Parallel starts must not become unhandled rejections when meta returns early (maintenance) or fails.
    worldP.catch(() => undefined);
    guestP.catch(() => undefined);

    const meta = await metaP;
    deps.meta = meta;
    deps.latestMeta = meta;
    deps.lastMetaCheckAt = Date.now();
    deps.serverOffsetMs = Date.parse(meta.server_time) - Date.now();
    deps.maintenance = !!meta.maintenance;
    if (deps.maintenance) {
      deps.updateAvailable = false;
      deps.ready = true;
      return;
    }
    deps.loadProgress = 14;
    deps.loadStep = 'world';
    const { manifest, content } = await worldP;
    deps.manifest = manifest;
    deps.content = content;
    deps.loadProgress = 30;
    deps.loadStep = 'save';

    deps.anonId = ensureAnonId();
    initAnalytics(deps.anonId);

    if (storedToken) {
      deps.guestToken = storedToken;
    } else {
      const g = await guestP;
      if (g) {
        deps.guestToken = g.guest_token;
        try { localStorage.setItem(GUEST_TOKEN_KEY, g.guest_token); } catch { /* ignore */ }
      }
    }

    const storedGuest = await loadStoredGuest();
    deps.guest = mergeGuestDefaults(deps.content, storedGuest);
    deps.loadProgress = 44;

    deps.profile = await meP;
    deps.loadProgress = 55;
    deps.loadStep = 'ready';
    deps.ready = true;
    deps.track('session_start', { app_build: meta.app_build, world_version: meta.world_version });
  } catch (e) {
    deps.error = e instanceof Error ? e.message : '初始化失败';
    deps.ready = true;
  }
}
