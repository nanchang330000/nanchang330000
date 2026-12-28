import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../../api/client';
import {
  SAVE_RETRY_MS, flushProfileSave, rememberLocationInSave, roundLocation, sameLocation, submitSave,
  type SaveDeps,
} from './persistence';
import type { SaveState } from '../../game/contentTypes';

function makeDeps(): SaveDeps & { flushCalls: number } {
  const state = { schema_version: 1, inventory: {} } as unknown as SaveState;
  const deps: SaveDeps & { flushCalls: number } = {
    profile: { wallet: { balance: 0 }, save: { revision: 1, state } } as unknown as SaveDeps['profile'],
    guest: null,
    saveState: state,
    lastSaveError: '',
    saveTimer: 0,
    flushCalls: 0,
    toast: vi.fn(),
    persistGuest: vi.fn(async () => {}),
    syncSave: vi.fn(async () => {}),
    flushSave: vi.fn(async () => {
      deps.flushCalls += 1;
      await flushProfileSave(deps);
    }),
  };
  return deps;
}

describe('profile save persistence', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('retries a failed save flush until it succeeds', async () => {
    vi.useFakeTimers();
    const deps = makeDeps();
    const save = vi.spyOn(api, 'save');
    save.mockRejectedValueOnce(new Error('网络错误'));
    save.mockResolvedValueOnce({ revision: 2, state: deps.profile!.save.state });

    await flushProfileSave(deps);
    expect(deps.lastSaveError).toBe('网络错误');
    expect(deps.saveTimer).not.toBe(0);

    await vi.advanceTimersByTimeAsync(SAVE_RETRY_MS);
    await Promise.resolve();
    expect(save).toHaveBeenCalledTimes(2);
    expect(deps.flushCalls).toBe(1);
    expect(deps.lastSaveError).toBe('');
    expect(deps.profile!.save.revision).toBe(2);
    expect(deps.saveTimer).toBe(0);
  });

  it('does not stack multiple retry timers when a flush is already pending', async () => {
    vi.useFakeTimers();
    const deps = makeDeps();
    vi.spyOn(api, 'save').mockRejectedValue(new Error('offline'));

    await flushProfileSave(deps);
    const firstTimer = deps.saveTimer;
    expect(firstTimer).not.toBe(0);
    await flushProfileSave(deps);
    expect(deps.saveTimer).toBe(firstTimer);
  });

  it('rounds and dead-zones location updates', () => {
    expect(roundLocation(12.3456, -7.891, 1.23456)).toEqual({ x: 12.35, z: -7.89, yaw: 1.235 });
    const prev = { x: 10, z: 10, yaw: 1 };
    expect(sameLocation(prev, { x: 10.2, z: 10.1, yaw: 1.05 })).toBe(true);
    expect(sameLocation(prev, { x: 10.6, z: 10, yaw: 1 })).toBe(false);
    expect(sameLocation(prev, { x: 10, z: 10, yaw: 1.2 })).toBe(false);
    expect(sameLocation(undefined, prev)).toBe(false);
  });

  it('ignores non-finite locations when remembering', () => {
    const deps = makeDeps();
    rememberLocationInSave(deps, Number.NaN, 10, 0);
    expect(deps.profile!.save.state.lastLocation).toBeUndefined();
  });
});

describe('submitSave outcomes', () => {
  afterEach(() => vi.restoreAllMocks());

  it('returns the saved revision and state on success', async () => {
    const state = { schema_version: 1 } as unknown as SaveState;
    vi.spyOn(api, 'save').mockResolvedValue({ revision: 3, state });
    await expect(submitSave(2, state)).resolves.toEqual({ kind: 'saved', save: { revision: 3, state } });
  });

  it('resolves revision_conflict with the server save when provided', async () => {
    const state = { schema_version: 1 } as unknown as SaveState;
    vi.spyOn(api, 'save').mockRejectedValue(new ApiError(409, 'revision_conflict', 'conflict', {
      save: { revision: 4, state },
    }));
    await expect(submitSave(2, state)).resolves.toEqual({ kind: 'conflict', save: { revision: 4, state } });
  });

  it('returns an error outcome for non-conflict failures', async () => {
    const state = { schema_version: 1 } as unknown as SaveState;
    vi.spyOn(api, 'save').mockRejectedValue(new Error('服务暂时不可用'));
    await expect(submitSave(2, state)).resolves.toEqual({ kind: 'error', message: '服务暂时不可用' });
  });
});
