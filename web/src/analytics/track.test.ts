import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const STORAGE_KEY = 'nc_events_queue_v1';

describe('analytics event queue', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function loadModules(initial: Record<string, string> = {}) {
    const store = new Map(Object.entries(initial));
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    });
    vi.stubGlobal('window', { addEventListener: vi.fn() });
    vi.stubGlobal('document', { addEventListener: vi.fn(), visibilityState: 'visible' });
    vi.stubGlobal('location', { protocol: 'https:', host: 'example.test' });
    vi.stubGlobal('navigator', { sendBeacon: vi.fn(() => true) });
    const apiMod = await import('../api/client');
    const trackMod = await import('./track');
    return { api: apiMod.api, ...trackMod, store };
  }

  it('ignores events before initAnalytics', async () => {
    const { api, track, flush } = await loadModules();
    const spy = vi.spyOn(api, 'trackEvents').mockResolvedValue({ accepted: 0, duplicates: 0 });
    track('quest_completed');
    await flush();
    expect(spy).not.toHaveBeenCalled();
  });

  it('batches and flushes accepted events after the debounce window', async () => {
    const { api, initAnalytics, track } = await loadModules();
    const spy = vi.spyOn(api, 'trackEvents').mockResolvedValue({ accepted: 1, duplicates: 0 });
    initAnalytics('anon-1');
    track('quest_completed', { quest_id: 'q_downstairs' });
    expect(spy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4000);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toBe('anon-1');
    expect(spy.mock.calls[0][1][0]).toMatchObject({ name: 'quest_completed', props: { quest_id: 'q_downstairs' } });
  });

  it('keeps events queued when a flush fails and retries later', async () => {
    const { api, initAnalytics, track } = await loadModules();
    const spy = vi.spyOn(api, 'trackEvents')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ accepted: 1, duplicates: 0 });
    initAnalytics('anon-2');
    track('boot_ready');
    await vi.advanceTimersByTimeAsync(4000);
    expect(spy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4000);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('restores queued events persisted by a previous session', async () => {
    const persisted = [{
      event_id: 'ev-1', name: 'session_start', anon_id: 'old-anon',
      client_ts: '2026-12-28T00:00:00.000Z', props: {},
    }];
    const { api, initAnalytics } = await loadModules({ [STORAGE_KEY]: JSON.stringify(persisted) });
    const spy = vi.spyOn(api, 'trackEvents').mockResolvedValue({ accepted: 1, duplicates: 0 });
    initAnalytics('anon-new');
    await vi.advanceTimersByTimeAsync(4000);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1][0].event_id).toBe('ev-1');
  });
});
