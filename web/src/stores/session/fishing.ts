// Fishing compendium bookkeeping. Quality ranking is shared with game/fishing so the
// store's settlement can never drift from the minigame's own scoring rules.
import type { FishingCollection } from '../../api/client';
import type { ContentPack } from '../../game/contentTypes';
import { betterFishingQuality } from '../../game/fishing';
import type { FishingRoundCatch, GuestState } from './types';

export interface RoundCatches {
  catches: FishingRoundCatch[];
  collection: { caught_count: number; total: number };
}

export interface ProfileFishingDeps {
  content: ContentPack | null;
  fishingCollection: FishingCollection | null;
}

/**
 * Group a fishing round's steps into per-fish catches and fold them into the guest
 * compendium. Unknown fish and any quality outside perfect/good/ok are ignored.
 */
export function guestFishingCatches(
  content: ContentPack | null,
  guest: GuestState | null,
  steps: unknown[],
): RoundCatches | null {
  if (!content || !guest) return null;
  const compendium = content.minigames.mg_fishing?.fish ?? [];
  const known = new Set(compendium.map((f) => f.id));
  const round = new Map<string, { count: number; best: string }>();
  for (const raw of steps) {
    if (!raw || typeof raw !== 'object') continue;
    const step = raw as { fish?: string; quality?: string };
    if (step.quality === 'miss') continue;
    if (!step.fish || !known.has(step.fish)) continue;
    if (step.quality !== 'perfect' && step.quality !== 'good' && step.quality !== 'ok') continue;
    const cur = round.get(step.fish);
    if (cur) {
      cur.count += 1;
      cur.best = betterFishingQuality(cur.best, step.quality);
    } else {
      round.set(step.fish, { count: 1, best: step.quality });
    }
  }
  if (!guest.fishCatches) guest.fishCatches = {};
  const seen = guest.fishCatches;
  const catches: FishingRoundCatch[] = [...round.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([fish_id, r]) => {
      const prev = seen[fish_id];
      const count = (prev?.count ?? 0) + r.count;
      const best = prev ? betterFishingQuality(prev.best_quality, r.best) : r.best;
      seen[fish_id] = { count, best_quality: best };
      return { fish_id, quality: r.best, count, best_quality: best, is_new: !prev };
    });
  return { catches, collection: { caught_count: Object.keys(seen).length, total: compendium.length } };
}

/** Fold the server's catch list into the profile compendium view, keeping it sorted by fish id. */
export function mergeProfileFishingCatches(
  deps: ProfileFishingDeps,
  catches: FishingRoundCatch[],
  collection?: { caught_count: number; total: number },
): void {
  const total = collection?.total ?? deps.content?.minigames.mg_fishing?.fish?.length ?? 0;
  let own = deps.fishingCollection;
  if (!own) {
    own = { total, caught_count: 0, species: [] };
    deps.fishingCollection = own;
  }
  if (collection) own.caught_count = collection.caught_count;
  const nowIso = new Date().toISOString();
  for (const c of catches) {
    const existing = own.species.find((s) => s.fish_id === c.fish_id);
    if (existing) {
      existing.count = c.count;
      existing.best_quality = c.best_quality;
      existing.last_at = nowIso;
    } else {
      own.species.push({ fish_id: c.fish_id, count: c.count, best_quality: c.best_quality, first_at: nowIso, last_at: nowIso });
    }
  }
  own.species.sort((a, b) => (a.fish_id < b.fish_id ? -1 : a.fish_id > b.fish_id ? 1 : 0));
  if (!collection) own.caught_count = own.species.length;
}
