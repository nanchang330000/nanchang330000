// Shared types for the session store and the store surface its domain modules use.
// Everything here is type-only, so the store and the modules can reference each
// other without creating a runtime import cycle.
import type { ContentPack, Manifest, Profile, SaveState } from '../../game/contentTypes';

export interface FishCatchEntry {
  count: number;
  best_quality: string;
}

export interface FishingRoundCatch {
  fish_id: string;
  quality: string;
  count: number;
  best_quality: string;
  is_new: boolean;
}

export interface GuestState {
  balance: number;
  quests: string[];
  stamps: string[];
  bestScore: number;
  gameBest: Record<string, number>;
  gameRounds: Record<string, { day: string; rounds: number }>;
  titleId: string;
  save: SaveState;
  revision: number;
  minigameDay: string;
  minigameRounds: number;
  fountainDate: string;
  eventDates: Record<string, string>;
  alumniCheckins: string[];
  poemAttempts: number;
  discoveries: string[];
  fishCatches: Record<string, FishCatchEntry>;
}

export interface MinigameResult {
  game_id: string;
  score: number;
  grade: string;
  reward: number;
  base_reward: number;
  hotspot_applied: boolean;
  hotspot_multiplier: number;
  best_score: number;
  rewarded_rounds_today: number;
  quest_completed?: string;
  catches?: FishingRoundCatch[];
  collection?: { caught_count: number; total: number };
}

export interface ChatErrorState {
  code: string;
  message: string;
  at: number;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'warn';
}

export type LoadStep = 'meta' | 'world' | 'save' | 'ready';

/**
 * The slice of the session store that the domain modules depend on. The store passes
 * `this`; unit tests can pass a plain object exposing the same members.
 */
export interface SessionDeps {
  content: ContentPack | null;
  manifest: Manifest | null;
  profile: Profile | null;
  guest: GuestState | null;
  balance: number;
  titleId: string;
  quests: string[];
  stamps: string[];
  discoveries: string[];
  saveState: SaveState | null;
  serverNow(): Date;
  track(name: string, props?: Record<string, unknown>): void;
  toast(text: string, kind?: Toast['kind']): void;
  persistGuest(): Promise<void>;
  applyWallet(balance: number): void;
  applyQuest(questId: string): void;
  applyStamp(stampId: string): void;
  applyTitle(titleId: string): void;
}
