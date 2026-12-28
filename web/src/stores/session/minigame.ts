// Minigame session start and settlement: server-authoritative path for logged-in
// players, local settlement (reward bands + hotspot + daily cap) for guests.
import { api, type FishingCollection } from '../../api/client';
import { applyHotspot, isHotspotActive, type HotspotConfig } from '../../game/hotspot';
import { cstDayString, dailyFishingPool } from '../../game/fishing';
import { guestFishingCatches, mergeProfileFishingCatches } from './fishing';
import { localCompleteQuest } from './quests';
import type { FishingRoundCatch, MinigameResult, SessionDeps } from './types';

export interface MinigameDeps extends SessionDeps {
  fishingCollection: FishingCollection | null;
}

export interface MinigameStartResult {
  sessionId: string | null; seed: number; hotspotActive: boolean; hotspotMultiplier: number;
  dailyFish?: string[]; day?: string; spotId?: string; slotId?: string;
}

function gradeForScore(score: number): string {
  if (score >= 90) return 'S';
  if (score >= 75) return 'A';
  if (score >= 60) return 'B';
  return 'C';
}

function rewardForScore(bands: [number, number][], score: number): number {
  for (const [min, coins] of bands) if (score >= min) return coins;
  return 0;
}

export async function startMinigame(
  deps: SessionDeps,
  gameId = 'mg_breakfast',
  opts?: { spotId?: string; slotId?: string },
): Promise<MinigameStartResult> {
  const cfg = deps.content?.minigames[gameId];
  if (deps.profile) {
    const res = await api.minigameStart(gameId, opts ? { spot_id: opts.spotId, slot_id: opts.slotId } : undefined);
    return {
      sessionId: res.session_id, seed: res.seed,
      hotspotActive: !!res.hotspot_active, hotspotMultiplier: res.hotspot_multiplier ?? 1,
      dailyFish: res.daily_fish, day: res.day, spotId: res.spot_id, slotId: res.slot_id,
    };
  }
  const day = cstDayString(deps.serverNow());
  let dailyFish: string[] | undefined;
  let spotId: string | undefined;
  let slotId: string | undefined;
  if (gameId === 'mg_fishing' && opts?.spotId && opts.slotId) {
    const spot = deps.content?.fishing_spots?.find((sp) => sp.id === opts.spotId);
    const slot = spot?.slots?.find((sl) => sl.id === opts.slotId);
    if (spot && slot) {
      spotId = spot.id;
      slotId = slot.id;
      dailyFish = dailyFishingPool(slot.fish, day, spot.id, slot.id);
    }
  }
  return {
    sessionId: null, seed: Math.floor(Math.random() * 2 ** 31),
    hotspotActive: isHotspotActive(cfg?.hotspot, deps.serverNow()),
    hotspotMultiplier: cfg?.hotspot?.multiplier ?? 1,
    dailyFish, day, spotId, slotId,
  };
}

export async function finishMinigame(
  deps: MinigameDeps,
  gameId: string,
  sessionId: string | null,
  score: number,
  steps: unknown[],
): Promise<MinigameResult> {
  const profile = deps.profile;
  if (profile) {
    if (!sessionId) throw new Error('小游戏会话缺失，请重新开始');
    const res = await api.minigameSubmit(sessionId, score, steps);
    deps.applyWallet(res.wallet.balance);
    if (res.quest_completed) deps.applyQuest(res.quest_completed);
    profile.best_scores[gameId] = res.best_score;
    if (gameId === 'mg_fishing' && res.catches) mergeProfileFishingCatches(deps, res.catches, res.collection);
    return {
      game_id: res.game_id ?? gameId, score: res.score, grade: res.grade, reward: res.reward,
      base_reward: res.base_reward ?? res.reward, hotspot_applied: !!res.hotspot_applied,
      hotspot_multiplier: res.hotspot_multiplier ?? 1, best_score: res.best_score,
      rewarded_rounds_today: res.rewarded_rounds_today, quest_completed: res.quest_completed,
      catches: res.catches, collection: res.collection,
    };
  }
  const content = deps.content!;
  const guest = deps.guest!;
  const mg = content.economy.minigame[gameId] ?? content.minigames[gameId];
  const grade = gradeForScore(score);
  const band = rewardForScore(mg.reward_bands, score);
  const day = cstDayString(deps.serverNow());
  const prev = guest.gameRounds[gameId];
  const rounds = prev && prev.day === day ? prev.rounds : 0;
  const roundIndex = rounds + 1;
  guest.gameRounds[gameId] = { day, rounds: roundIndex };
  if (gameId === 'mg_breakfast') { guest.minigameDay = day; guest.minigameRounds = roundIndex; }
  const base = roundIndex <= mg.daily_rewarded_rounds ? band : 0;
  const hs = applyHotspot(base, content.minigames[gameId]?.hotspot as HotspotConfig | undefined, deps.serverNow());
  let reward = hs.reward;
  guest.balance += reward;
  const best = Math.max(guest.gameBest[gameId] ?? 0, score);
  guest.gameBest[gameId] = best;
  if (gameId === 'mg_breakfast') guest.bestScore = Math.max(guest.bestScore, score);
  let questCompleted: string | undefined;
  if (gameId === 'mg_breakfast' && !guest.quests.includes('q_breakfast')) {
    const q = localCompleteQuest(deps, 'q_breakfast');
    if (q) { reward += q.reward; questCompleted = 'q_breakfast'; }
  }
  if (gameId === 'mg_fishing' && !guest.quests.includes('q_fishing')) {
    const q = localCompleteQuest(deps, 'q_fishing');
    if (q) { reward += q.reward; questCompleted = 'q_fishing'; }
  }
  if (gameId === 'mg_riddle' && !guest.quests.includes('q_riddle')) {
    const q = localCompleteQuest(deps, 'q_riddle');
    if (q) { reward += q.reward; questCompleted = 'q_riddle'; }
  }
  let fishing: { catches: FishingRoundCatch[]; collection: { caught_count: number; total: number } } | null = null;
  if (gameId === 'mg_fishing') fishing = guestFishingCatches(content, guest, steps);
  deps.track('minigame_end', {
    game_id: gameId, score, grade, reward: hs.reward, base_reward: base,
    hotspot_applied: hs.applied, round_index_today: roundIndex,
  });
  void deps.persistGuest();
  return {
    game_id: gameId, score, grade, reward, base_reward: base, hotspot_applied: hs.applied,
    hotspot_multiplier: content.minigames[gameId]?.hotspot?.multiplier ?? 1,
    best_score: best, rewarded_rounds_today: roundIndex, quest_completed: questCompleted,
    catches: fishing?.catches, collection: fishing?.collection,
  };
}
