import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushBeacon, initAnalytics, track } from './track';

describe('analytics beacon flush', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('dequeues persisted events only after sendBeacon accepts the batch', () => {
    vi.useFakeTimers();
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    });
    const sendBeacon = vi.fn<() => boolean>();
    vi.stubGlobal('window', { addEventListener: vi.fn() });
    vi.stubGlobal('document', { addEventListener: vi.fn(), visibilityState: 'visible' });
    vi.stubGlobal('navigator', { sendBeacon });

    initAnalytics('anon-1');
    track('page_view', { ok: true });
    const saved = () => JSON.parse(store.get('nc_events_queue_v1') ?? '[]') as unknown[];
    expect(saved()).toHaveLength(1);

    // Beacon refused (e.g. queue full): keep events for the next flush.
    sendBeacon.mockReturnValueOnce(false);
    flushBeacon();
    expect(saved()).toHaveLength(1);

    sendBeacon.mockReturnValueOnce(true);
    flushBeacon();
    expect(sendBeacon).toHaveBeenCalledTimes(2);
    expect(saved()).toHaveLength(0);

    // Nothing left to send, so a later pagehide beacon is a no-op.
    flushBeacon();
    expect(sendBeacon).toHaveBeenCalledTimes(2);
  });
});
