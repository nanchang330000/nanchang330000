// Pure guest-progress shaping: defaults, legacy backfill and the merge payload.
import type { GuestProgress } from '../../api/client';
import { DEFAULT_APPEARANCE } from '../../game/appearance';
import type { ContentPack, SaveState } from '../../game/contentTypes';
import type { GuestState } from './types';

/** Deep clone plain JSON state (the save is JSON by construction). */
export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function randomAnonId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function defaultGuestState(content: ContentPack | null): GuestState {
  const c = content;
  const uniforms = c ? c.uniforms.filter((u) => u.is_default_owned).map((u) => u.id) : [];
  const vehicles = c ? c.vehicles.filter((v) => v.is_default_owned).map((v) => v.id) : ['vh_ebike_shared'];
  const apartments = c ? c.apartments.filter((a) => a.is_default_owned).map((a) => a.id) : ['apt_1802'];
  const save: SaveState = {
    schema_version: 1,
    tutorial: { step: 'q_downstairs', seen_hints: [] },
    home: { apartment_id: apartments[0] ?? 'apt_1802' },
    inventory: {
      vehicles, uniforms, apartments, decor: [],
      active_vehicle: vehicles[0] ?? 'vh_ebike_shared',
      active_uniform: null,
      accessories: ['pack'],
    },
    appearance: { ...DEFAULT_APPEARANCE },
    settings: { quality: 'auto', music: true, ambient: true, voice: true },
  };
  return {
    balance: 0, quests: [], stamps: [], bestScore: 0, gameBest: {}, gameRounds: {},
    titleId: 'title_new_resident',
    save, revision: 0, minigameDay: '', minigameRounds: 0, fountainDate: '', eventDates: {}, alumniCheckins: [], poemAttempts: 0, discoveries: [],
    fishCatches: {},
  };
}

/** Merge a stored guest save over the defaults, backfilling fields older saves lack. */
export function mergeGuestDefaults(content: ContentPack | null, stored: GuestState | null): GuestState {
  const def = defaultGuestState(content);
  if (!stored) return def;
  const merged: GuestState = {
    ...def, ...stored,
    gameBest: { ...def.gameBest, ...(stored.gameBest ?? {}) },
    gameRounds: { ...def.gameRounds, ...(stored.gameRounds ?? {}) },
    eventDates: { ...def.eventDates, ...(stored.eventDates ?? {}) },
    alumniCheckins: stored.alumniCheckins ?? [],
    discoveries: stored.discoveries ?? [],
    fishCatches: { ...def.fishCatches, ...(stored.fishCatches ?? {}) },
    save: { ...def.save, ...stored.save, inventory: { ...def.save.inventory, ...stored.save?.inventory } },
  };
  if (stored.bestScore > 0 && !merged.gameBest.mg_breakfast) merged.gameBest.mg_breakfast = stored.bestScore;
  if (stored.fountainDate && !merged.eventDates.fountain) merged.eventDates.fountain = stored.fountainDate;
  return merged;
}

/** Payload sent when a guest registers so the server can fold local progress in. */
export function guestProgressForMerge(guest: GuestState | null): GuestProgress | undefined {
  if (!guest) return undefined;
  return {
    balance: guest.balance, quests: guest.quests, stamps: guest.stamps, best_score: guest.bestScore,
    game_best: { ...(guest.gameBest ?? {}) },
    appearance: { ...(guest.save.appearance ?? DEFAULT_APPEARANCE) } as Record<string, string>,
    accessories: [...(guest.save.inventory.accessories ?? ['pack'])],
    discoveries: [...(guest.discoveries ?? [])],
    last_location: guest.save.lastLocation,
    fish_catches: { ...(guest.fishCatches ?? {}) },
  };
}
