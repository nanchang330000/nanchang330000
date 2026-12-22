import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useSessionStore } from './session';
import type { Meta } from '../game/contentTypes';

vi.mock('../api/client', () => ({
  api: { meta: vi.fn() },
  ApiError: class ApiError extends Error {},
}));

import { api } from '../api/client';

function meta(overrides: Partial<Meta> = {}): Meta {
  return {
    server_time: '2026-12-22T12:00:00+08:00',
    app_build: 'build-a',
    world_version: 'world-a',
    content_version: 'content-a',
    assets_base_url: '/world/',
    flags: {},
    announcements: [],
    ...overrides,
  };
}

describe('session store maintenance and update detection', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.mocked(api.meta).mockReset();
  });

  it('stops loading early and marks ready when meta reports maintenance', async () => {
    vi.mocked(api.meta).mockResolvedValue(meta({ maintenance: true }));
    const store = useSessionStore();
    await store.init();
    expect(store.maintenance).toBe(true);
    expect(store.updateAvailable).toBe(false);
    expect(store.ready).toBe(true);
    expect(store.error).toBe('');
    expect(store.meta?.maintenance).toBe(true);
    expect(store.manifest).toBeNull();
    expect(store.content).toBeNull();
    expect(store.guest).toBeNull();
    expect(store.profile).toBeNull();
  });

  it('flags an available update when the polled build differs', async () => {
    const store = useSessionStore();
    store.meta = meta();
    vi.mocked(api.meta).mockResolvedValue(meta({ app_build: 'build-b', world_version: 'world-b' }));
    await store.refreshMeta();
    expect(store.maintenance).toBe(false);
    expect(store.updateAvailable).toBe(true);
    expect(store.latestMeta?.app_build).toBe('build-b');
    expect(store.meta?.app_build).toBe('build-a');
  });

  it('enters maintenance from a poll and clears the update banner', async () => {
    const store = useSessionStore();
    store.meta = meta();
    store.updateAvailable = true;
    vi.mocked(api.meta).mockResolvedValue(meta({ app_build: 'build-b', maintenance: true }));
    await store.refreshMeta();
    expect(store.maintenance).toBe(true);
    expect(store.updateAvailable).toBe(false);
    expect(store.latestMeta?.maintenance).toBe(true);
  });

  it('keeps previous state when a meta poll fails and handles missing meta', async () => {
    const store = useSessionStore();
    vi.mocked(api.meta).mockRejectedValue(new Error('offline'));
    await store.refreshMeta();
    expect(store.maintenance).toBe(false);
    expect(store.updateAvailable).toBe(false);

    vi.mocked(api.meta).mockResolvedValue(meta({ maintenance: true }));
    await store.refreshMeta();
    expect(store.maintenance).toBe(true);
    expect(store.updateAvailable).toBe(false);
    expect(store.latestMeta?.maintenance).toBe(true);
  });
});
