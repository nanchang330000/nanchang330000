// Metro rides and river cruises: ride start/complete with the minimum-ride guard and
// the guest-side daily reward bookkeeping.
import { api } from '../../api/client';
import { cstDayString } from '../../game/fishing';
import { localCompleteQuest } from './quests';
import type { SessionDeps } from './types';

export interface MetroStartResult {
  rideId: string; durationS: number; subtitle: string; minSeconds: number; startedAt: number;
}

export interface MetroCompleteResult {
  exit: { station_id: string; x: number; z: number };
  reward: number;
  wallet: { balance: number };
  quest_completed?: string;
}

export interface CruiseStartResult {
  rideId: string; durationS: number; subtitle: string; audioId: string; minSeconds: number; startedAt: number;
}

export interface CruiseCompleteResult {
  completed: boolean;
  exit: { dock_id: string; name: string; x: number; z: number };
  reward: number;
  daily_first: boolean;
  wallet: { balance: number };
}

export async function startMetro(deps: SessionDeps, from: string, to: string): Promise<MetroStartResult> {
  if (deps.profile) {
    const res = await api.metroStart(from, to);
    return { rideId: res.ride_id, durationS: res.duration_s, subtitle: res.subtitle, minSeconds: res.min_complete_after_s, startedAt: Date.now() };
  }
  const seg = deps.content?.metro.rideable_segments.find((s) => s.from === from && s.to === to);
  return { rideId: 'guest-' + Math.random().toString(36).slice(2), durationS: seg?.duration_s ?? 30, subtitle: seg?.subtitle ?? '', minSeconds: 15, startedAt: Date.now() };
}

export async function completeMetro(
  deps: SessionDeps,
  rideId: string,
  from: string,
  to: string,
  startedAt: number,
): Promise<MetroCompleteResult> {
  if (deps.profile) {
    const res = await api.metroComplete(rideId);
    deps.applyWallet(res.wallet.balance);
    if (res.quest_completed) deps.applyQuest(res.quest_completed);
    return res;
  }
  if (Date.now() - startedAt < 15000) throw new Error('ride_too_short');
  const content = deps.content;
  if (!content) throw new Error('内容未加载');
  const station = content.metro.stations.find((s) => s.id === to);
  if (!station) throw new Error('站点不存在');
  const guest = deps.guest;
  if (!guest) throw new Error('游客存档缺失');
  let reward = 0;
  let questCompleted: string | undefined;
  if (!deps.quests.includes('q_metro')) {
    const q = localCompleteQuest(deps, 'q_metro');
    if (q) { reward = q.reward; questCompleted = 'q_metro'; }
  }
  deps.track('metro_ride_completed', { from_station: from, to_station: to, duration_ms: Date.now() - startedAt });
  return { exit: { station_id: to, x: station.pos.x, z: station.pos.z }, reward, wallet: { balance: deps.balance }, quest_completed: questCompleted };
}

export async function startCruise(deps: SessionDeps, fromDock: string, toDock: string): Promise<CruiseStartResult> {
  if (deps.profile) {
    const res = await api.cruiseStart(fromDock, toDock);
    return { rideId: res.ride_id, durationS: res.duration_s, subtitle: res.subtitle, audioId: res.audio_id, minSeconds: res.min_complete_after_s, startedAt: Date.now() };
  }
  const cruise = deps.content?.cruises?.find((c) => c.segments.some((s) => s.from === fromDock && s.to === toDock));
  const seg = cruise?.segments.find((s) => s.from === fromDock && s.to === toDock);
  if (!cruise || !seg) throw new Error('该码头之间暂无游船航线');
  return {
    rideId: 'guest-' + Math.random().toString(36).slice(2), durationS: seg.duration_s, subtitle: seg.subtitle,
    audioId: seg.audio_id, minSeconds: cruise.min_complete_after_s, startedAt: Date.now(),
  };
}

export async function completeCruise(
  deps: SessionDeps,
  rideId: string,
  fromDock: string,
  toDock: string,
  startedAt: number,
): Promise<CruiseCompleteResult> {
  if (deps.profile) {
    const res = await api.cruiseComplete(rideId);
    deps.applyWallet(res.wallet.balance);
    return res;
  }
  const cruise = deps.content?.cruises?.find((c) => c.segments.some((s) => s.from === fromDock && s.to === toDock));
  const seg = cruise?.segments.find((s) => s.from === fromDock && s.to === toDock);
  const to = cruise?.docks.find((d) => d.id === toDock);
  if (!cruise || !seg || !to) throw new Error('航线配置缺失');
  if (Date.now() - startedAt < cruise.min_complete_after_s * 1000) throw new Error('ride_too_short');
  const guest = deps.guest;
  if (!guest) throw new Error('游客存档缺失');
  const day = cstDayString(deps.serverNow());
  const dailyFirst = guest.eventDates.cruise !== day;
  let reward = 0;
  if (dailyFirst) {
    guest.eventDates.cruise = day;
    reward = cruise.daily_reward;
    guest.balance += reward;
  }
  deps.track('cruise_completed', { cruise_id: cruise.id, from_dock: fromDock, to_dock: toDock, duration_ms: Date.now() - startedAt, reward, daily_first: dailyFirst });
  void deps.persistGuest();
  return { completed: true, exit: { dock_id: to.id, name: to.name, x: to.pos.x, z: to.pos.z }, reward, daily_first: dailyFirst, wallet: { balance: guest.balance } };
}
