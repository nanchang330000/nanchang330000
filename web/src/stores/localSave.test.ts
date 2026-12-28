import { afterEach, describe, expect, it, vi } from 'vitest';
import { idbGet, idbSet } from './localSave';

describe('localSave fallback store', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists and reads JSON through localStorage when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    });

    await idbSet('save', { balance: 42, name: '洪城' });
    expect(await idbGet<{ balance: number; name: string }>('save')).toEqual({ balance: 42, name: '洪城' });
    await idbSet('save', { balance: 7, name: '更新' });
    expect(await idbGet<{ balance: number }>('save')).toEqual({ balance: 7, name: '更新' });
  });

  it('returns null for corrupt or missing localStorage values', async () => {
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (k === 'broken' ? '{not-json' : null),
      setItem: () => {},
      removeItem: () => {},
    });
    expect(await idbGet('broken')).toBeNull();
    expect(await idbGet('missing')).toBeNull();
  });
});
