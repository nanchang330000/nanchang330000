// Save persistence: guest storage (IndexedDB + localStorage fallback), the debounced
// server save flush with `revision_conflict` handling, and the location dead-zone.
import { api, ApiError } from '../../api/client';
import type { Profile, SaveState } from '../../game/contentTypes';
import { idbGet, idbSet, LOCAL_SAVE_KEY } from '../localSave';
import { clone } from './guest';
import type { GuestState, Toast } from './types';

/** Debounce window for a full save flush (updateSave / syncSave). */
export const SAVE_DEBOUNCE_MS = 1500;
/** Debounce window for a location-only flush (rememberLocation). */
export const LOCATION_SAVE_DEBOUNCE_MS = 2500;
/** Delay before retrying a failed profile save flush. */
export const SAVE_RETRY_MS = 4000;

/** Storage key holding the guest progress. */
export function guestStorageKey(): string {
  return LOCAL_SAVE_KEY;
}

export async function loadStoredGuest(): Promise<GuestState | null> {
  return idbGet<GuestState>(guestStorageKey());
}

export async function saveStoredGuest(guest: GuestState): Promise<void> {
  await idbSet(guestStorageKey(), guest);
}

export interface SaveDeps {
  profile: Profile | null;
  guest: GuestState | null;
  saveState: SaveState | null;
  lastSaveError: string;
  saveTimer: ReturnType<typeof setTimeout> | 0;
  toast(text: string, kind?: Toast['kind']): void;
  persistGuest(): Promise<void>;
  syncSave(): Promise<void>;
  flushSave(): Promise<void>;
}

export type SaveOutcome =
  | { kind: 'saved'; save: { revision: number; state: SaveState } }
  | { kind: 'conflict'; save: { revision: number; state: SaveState } | null }
  | { kind: 'error'; message: string };

/** PUT the save. A `revision_conflict` resolves to the server copy instead of throwing. */
export async function submitSave(base: number, state: SaveState): Promise<SaveOutcome> {
  try {
    const res = await api.save(base, state);
    return { kind: 'saved', save: { revision: res.revision, state: res.state } };
  } catch (e) {
    if (e instanceof ApiError && e.code === 'revision_conflict') {
      const body = e.body as { save?: { revision: number; state: SaveState } };
      return { kind: 'conflict', save: body?.save ?? null };
    }
    return { kind: 'error', message: e instanceof Error ? e.message : '保存失败' };
  }
}

/** Push the current save to the server and fold the outcome back into the store. */
export async function flushProfileSave(deps: SaveDeps): Promise<void> {
  const profile = deps.profile;
  if (!profile) return;
  const base = profile.save.revision;
  const state = profile.save.state;
  const outcome = await submitSave(base, state);
  if (outcome.kind === 'saved') {
    profile.save = outcome.save;
    deps.lastSaveError = '';
  } else if (outcome.kind === 'conflict') {
    if (outcome.save) profile.save = outcome.save;
    deps.toast('存档已在其他设备更新，已采用云端版本', 'warn');
  } else {
    deps.lastSaveError = outcome.message;
    // A failed flush must retry on its own; otherwise standing still after a
    // network blip would leave progress unsaved until the next local mutation.
    if (!deps.saveTimer) scheduleSaveFlush(deps, SAVE_RETRY_MS);
  }
}

/** Clear any pending flush timer and re-arm it. */
export function scheduleSaveFlush(deps: SaveDeps, delayMs: number): void {
  if (deps.saveTimer) clearTimeout(deps.saveTimer);
  deps.saveTimer = setTimeout(() => { deps.saveTimer = 0; void deps.flushSave(); }, delayMs);
}

/** Clone the save, apply the mutation and persist it (guest saves go straight to storage). */
export function updateSaveState(deps: SaveDeps, mutator: (s: SaveState) => void): void {
  const cur = deps.saveState;
  if (!cur) return;
  const next = clone(cur);
  mutator(next);
  if (deps.profile) deps.profile.save.state = next;
  else if (deps.guest) deps.guest.save = next;
  void deps.syncSave();
}

/** Round a ground position to the precision stored in the save. */
export function roundLocation(x: number, z: number, yaw: number): { x: number; z: number; yaw: number } {
  return { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(yaw * 1000) / 1000 };
}

/**
 * Dead zone: ignore sub-0.5m / sub-0.15rad moves so the save is not rewritten on
 * every tick while the player stands still.
 */
export function sameLocation(
  prev: { x: number; z: number; yaw: number } | undefined,
  next: { x: number; z: number; yaw: number },
): boolean {
  if (!prev) return false;
  return Math.abs(prev.x - next.x) < 0.5 && Math.abs(prev.z - next.z) < 0.5 && Math.abs(prev.yaw - next.yaw) < 0.15;
}

/** Persist the player's latest ground position without cloning the whole save on every tick. */
export function rememberLocationInSave(deps: SaveDeps, x: number, z: number, yaw: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(yaw)) return;
  const loc = roundLocation(x, z, yaw);
  const cur = deps.saveState;
  if (!cur) return;
  if (sameLocation(cur.lastLocation, loc)) return;
  if (deps.profile) {
    deps.profile.save.state.lastLocation = loc;
    if (!deps.saveTimer) {
      deps.saveTimer = setTimeout(() => { deps.saveTimer = 0; void deps.flushSave(); }, LOCATION_SAVE_DEBOUNCE_MS);
    }
  } else if (deps.guest) {
    deps.guest.save.lastLocation = loc;
    void deps.persistGuest();
  }
}
