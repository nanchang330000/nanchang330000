import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import type { Meta } from '../../game/contentTypes';
import { ensureAnonId, pollMeta, type BootDeps } from './bootstrap';

function makeMeta(over: Partial<Meta> = {}): Meta {
  return {
    server_time: '2026-12-28T12:00:00+08:00',
    app_build: 'build-a',
    world_version: 'world-a',
    content_version: 'content-a',
    assets_base_url: '/world/',
    flags: {},
    announcements: [],
    ...over,
  };
}

function makeDeps(meta: Meta | null = null): BootDeps {
  return {
    meta,
    content: null,
    manifest: null,
    guestToken: '',
    anonId: '',
    profile: null,
    guest: null,
    ready: false,
    loadStep: 'meta',
    loadProgress: 4,
    error: '',
    serverOffsetMs: 0,
    maintenance: false,
    updateAvailable: false,
    latestMeta: null,
    lastMetaCheckAt: 0,
    track: vi.fn(),
  };
}

describe('pollMeta', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('records server offset and initial maintenance state when there is no baseline meta', async () => {
    const meta = makeMeta({ maintenance: true, server_time: '2030-01-01T00:00:00Z' });
    vi.spyOn(api, 'meta').mockResolvedValue(meta);
    const deps = makeDeps(null);
    await pollMeta(deps);
    expect(deps.latestMeta).toBe(meta);
    expect(deps.maintenance).toBe(true);
    expect(deps.updateAvailable).toBe(false);
    const expectedOffset = Date.parse(meta.server_time) - Date.now();
    expect(Math.abs(deps.serverOffsetMs - expectedOffset)).toBeLessThan(1000);
    expect(deps.lastMetaCheckAt).toBeGreaterThan(0);
  });

  it('flags an update when build identity changes', async () => {
    const baseline = makeMeta();
    vi.spyOn(api, 'meta').mockResolvedValue(makeMeta({ app_build: 'build-b', content_version: 'content-b' }));
    const deps = makeDeps(baseline);
    await pollMeta(deps);
    expect(deps.maintenance).toBe(false);
    expect(deps.updateAvailable).toBe(true);
  });

  it('suppresses the update banner while maintenance mode is on', async () => {
    const baseline = makeMeta();
    vi.spyOn(api, 'meta').mockResolvedValue(makeMeta({ app_build: 'build-b', maintenance: true }));
    const deps = makeDeps(baseline);
    await pollMeta(deps);
    expect(deps.maintenance).toBe(true);
    expect(deps.updateAvailable).toBe(false);
  });

  it('keeps previous state when the meta request fails', async () => {
    const baseline = makeMeta();
    vi.spyOn(api, 'meta').mockRejectedValue(new Error('offline'));
    const deps = makeDeps(baseline);
    deps.maintenance = false;
    deps.updateAvailable = false;
    deps.lastMetaCheckAt = 123;
    await pollMeta(deps);
    expect(deps.maintenance).toBe(false);
    expect(deps.updateAvailable).toBe(false);
    expect(deps.lastMetaCheckAt).toBe(123);
    expect(deps.latestMeta).toBeNull();
  });
});

describe('ensureAnonId', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('falls back to an in-memory id when localStorage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    const id = ensureAnonId();
    expect(id).toMatch(/^[0-9a-f]{16}$/);
  });
});
