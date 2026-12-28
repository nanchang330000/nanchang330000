// Coin-spending and daily-reward flows: shop purchase, teleport fee, fountain/event
// attendance, alumni check-in and the Tengwang Pavilion poem task.
import { api } from '../../api/client';
import type { SaveState } from '../../game/contentTypes';
import { eventWindow } from '../../game/events';
import { cstDayString } from '../../game/fishing';
import { localGrantStamp } from './quests';
import type { SessionDeps } from './types';

export interface PurchaseResult {
  wallet: { balance: number };
  save: { revision: number; state: SaveState };
}

export interface PoemResult {
  correct: number;
  passed: boolean;
  stamp_granted: boolean;
  reward: number;
  wallet: { balance: number };
  title_id?: string;
  quest_completed?: string;
}

export interface FountainResult {
  granted: boolean;
  reward: number;
  wallet: { balance: number };
  stamp_granted: boolean;
  title_id?: string;
  quest_completed?: string;
}

export interface EventResult {
  granted: boolean;
  reward: number;
  wallet: { balance: number };
  stamp_granted?: boolean;
  title_id?: string;
  quest_completed?: string;
}

export interface AlumniResult {
  checked_in: boolean;
  duplicate: boolean;
  uniform_id: string;
  school_name: string;
  reward: number;
  wallet: { balance: number };
}

export async function purchase(deps: SessionDeps, itemId: string): Promise<PurchaseResult> {
  const content = deps.content;
  if (!content) throw new Error('内容未加载');
  const item = content.shop.find((s) => s.item_id === itemId);
  if (!item) throw new Error('商品不存在');
  const profile = deps.profile;
  if (profile) {
    const res = await api.purchase(itemId);
    profile.wallet = res.wallet;
    profile.save = res.save;
    return res;
  }
  const guest = deps.guest;
  if (!guest) throw new Error('游客存档缺失');
  const inv = guest.save.inventory;
  const owned = item.kind === 'vehicle' ? inv.vehicles.includes(itemId)
    : item.kind === 'apartment' ? inv.apartments.includes(itemId)
    : (inv.decor ?? []).includes(itemId);
  if (!owned) {
    if (guest.balance < item.price) throw new Error('insufficient_funds');
    guest.balance -= item.price;
    if (item.kind === 'vehicle') { inv.vehicles.push(itemId); inv.active_vehicle = itemId; }
    if (item.kind === 'apartment') { inv.apartments.push(itemId); guest.save.home.apartment_id = itemId; }
    if (item.kind === 'decor') { inv.decor = [...(inv.decor ?? []), itemId]; }
    deps.track('shop_purchase', { item_id: itemId, price: item.price });
  }
  await deps.persistGuest();
  return { wallet: { balance: guest.balance }, save: { revision: guest.revision, state: guest.save } };
}

export async function payTeleport(
  deps: SessionDeps,
  poiId: string,
  x: number,
  z: number,
): Promise<{ cost: number; balance: number }> {
  const cost = deps.content?.economy.teleport_cost ?? 10;
  if (deps.profile) {
    const res = await api.teleport(poiId, x, z);
    deps.applyWallet(res.wallet.balance);
    return { cost: res.cost, balance: res.wallet.balance };
  }
  const guest = deps.guest;
  if (!guest || guest.balance < cost) throw new Error('insufficient_funds');
  guest.balance -= cost;
  await deps.persistGuest();
  return { cost, balance: guest.balance };
}

export async function readPoem(deps: SessionDeps, answers: number[]): Promise<PoemResult> {
  if (deps.profile) {
    const res = await api.poem(answers);
    deps.applyWallet(res.wallet.balance);
    if (res.stamp_granted) deps.applyStamp('stamp_tengwangge');
    if (res.title_id) deps.applyTitle(res.title_id);
    if (res.quest_completed) deps.applyQuest(res.quest_completed);
    return res;
  }
  const content = deps.content;
  if (!content) throw new Error('内容未加载');
  const task = content.landmark_tasks.find((t) => t.id === 'task_tengwangge_poem');
  if (!task) throw new Error('诗词任务配置缺失');
  let correct = 0;
  task.questions.forEach((q, i) => { if (answers[i] === q.answer_index) correct++; });
  const passed = correct >= task.pass_correct;
  const guest = deps.guest;
  if (!guest) throw new Error('游客存档缺失');
  guest.poemAttempts += 1;
  deps.track('poem_attempt', { correct_count: correct, passed, attempt_no: guest.poemAttempts });
  if (!passed) {
    // Persist the attempt counter even though no stamp/reward was granted.
    await deps.persistGuest();
    return { correct, passed, stamp_granted: false, reward: 0, wallet: { balance: deps.balance } };
  }
  const gs = localGrantStamp(deps, task.stamp_id, 'poem');
  // localGrantStamp skips persisting when the stamp is already owned; keep attempts too.
  await deps.persistGuest();
  return { correct, passed, stamp_granted: gs.granted, reward: gs.reward, wallet: gs.wallet, title_id: gs.title_id, quest_completed: gs.quest_completed };
}

export async function attendFountain(deps: SessionDeps): Promise<FountainResult> {
  if (deps.profile) {
    const res = await api.fountainAttend();
    deps.applyWallet(res.wallet.balance);
    if (res.stamp_granted) deps.applyStamp('stamp_qiushui');
    if (res.title_id) deps.applyTitle(res.title_id);
    if (res.quest_completed) deps.applyQuest(res.quest_completed);
    return res;
  }
  const content = deps.content;
  if (!content) throw new Error('内容未加载');
  const guest = deps.guest;
  if (!guest) throw new Error('游客存档缺失');
  const day = cstDayString(deps.serverNow());
  if (guest.fountainDate === day) return { granted: false, reward: 0, wallet: { balance: guest.balance }, stamp_granted: false };
  guest.fountainDate = day;
  guest.eventDates.fountain = day;
  let reward = content.economy.fountain_daily.reward;
  guest.balance += reward;
  deps.track('fountain_attended', { reward });
  const gs = localGrantStamp(deps, 'stamp_qiushui', 'arrive');
  reward += gs.reward;
  // localGrantStamp only persists when it actually grants the stamp; persist here
  // so repeat-day attendance (stamp already owned) keeps the reward and date.
  await deps.persistGuest();
  return { granted: true, reward, wallet: { balance: guest.balance }, stamp_granted: gs.granted, title_id: gs.title_id, quest_completed: gs.quest_completed };
}

export async function attendEvent(deps: SessionDeps, eventId: string): Promise<EventResult> {
  if (deps.profile) {
    const res = await api.attendEvent(eventId);
    deps.applyWallet(res.wallet.balance);
    if (res.stamp_granted) deps.applyStamp('stamp_qiushui');
    if (res.title_id) deps.applyTitle(res.title_id);
    if (res.quest_completed) deps.applyQuest(res.quest_completed);
    return res;
  }
  const content = deps.content;
  if (!content) throw new Error('内容未加载');
  const ev = content.events.find((e) => e.id === eventId);
  if (!ev) throw new Error('活动不存在');
  const win = eventWindow(ev, deps.serverNow());
  if (!win.active) throw new Error('event_not_active');
  const guest = deps.guest;
  if (!guest) throw new Error('游客存档缺失');
  const day = cstDayString(deps.serverNow());
  const isFountain = ev.kind === 'fountain';
  // The fountain event and the dedicated attendFountain flow share one daily
  // occurrence on the server (event_attendances), so share the guest guard too.
  if (guest.eventDates[eventId] === day || (isFountain && guest.fountainDate === day)) {
    return { granted: false, reward: 0, wallet: { balance: guest.balance }, stamp_granted: false };
  }
  guest.eventDates[eventId] = day;
  if (isFountain) guest.fountainDate = day;
  let reward = ev.reward;
  guest.balance += reward;
  deps.track('event_attended', { event_id: eventId, reward: ev.reward });
  let stampGranted = false;
  let titleId: string | undefined;
  let questCompleted: string | undefined;
  if (isFountain) {
    // Mirror the server: fountain attendance also grants stamp_qiushui and its
    // stamp reward / q_first_stamp chain.
    const gs = localGrantStamp(deps, 'stamp_qiushui', 'arrive');
    stampGranted = gs.granted;
    reward += gs.reward;
    titleId = gs.title_id;
    questCompleted = gs.quest_completed;
  }
  await deps.persistGuest();
  const out: EventResult = {
    granted: true, reward, wallet: { balance: guest.balance }, stamp_granted: stampGranted,
  };
  if (titleId) out.title_id = titleId;
  if (questCompleted) out.quest_completed = questCompleted;
  return out;
}

export async function checkinAlumni(deps: SessionDeps, uniformId: string): Promise<AlumniResult> {
  const profile = deps.profile;
  if (profile) {
    const res = await api.alumniCheckin(uniformId);
    deps.applyWallet(res.wallet.balance);
    if (!res.duplicate) {
      if (!profile.alumni_checkins) profile.alumni_checkins = [];
      if (!profile.alumni_checkins.includes(uniformId)) profile.alumni_checkins.push(uniformId);
    }
    return res;
  }
  const content = deps.content;
  if (!content) throw new Error('内容未加载');
  const guest = deps.guest;
  if (!guest) throw new Error('游客存档缺失');
  const uniform = content.uniforms.find((u) => u.id === uniformId);
  if (!uniform) throw new Error('校服不存在');
  if (guest.alumniCheckins.includes(uniformId)) {
    return { checked_in: true, duplicate: true, uniform_id: uniform.id, school_name: uniform.school_name, reward: 0, wallet: { balance: guest.balance } };
  }
  guest.alumniCheckins.push(uniformId);
  const reward = content.economy.alumni_checkin_reward ?? 0;
  guest.balance += reward;
  deps.track('alumni_checkin', { uniform_id: uniformId, school_name: uniform.school_name, reward });
  void deps.persistGuest();
  return { checked_in: true, duplicate: false, uniform_id: uniform.id, school_name: uniform.school_name, reward, wallet: { balance: guest.balance } };
}
