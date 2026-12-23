import type { CreatorSubmissionView, DailyData, LeaderboardData, LeagueData, MailItem, PassData, Profile, SaveState, SocialMessage, SocialOverview, SuburbanRouteView, WorldCommand } from '../game/contentTypes';

export class ApiError extends Error {
  status: number;
  code: string;
  body: unknown;
  constructor(status: number, code: string, message: string, body?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

async function request<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(opts.headers as Record<string, string> | undefined) };
  if (opts.body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${import.meta.env.BASE_URL}api/v1${path}`, { credentials: 'same-origin', ...opts, headers });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  if (!res.ok) {
    const body = data as { code?: string; message?: string } | null;
    throw new ApiError(res.status, body?.code || 'http_error', body?.message || `请求失败 (${res.status})`, data);
  }
  return data as T;
}

function post<T>(path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  return request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body), headers });
}

export interface GuestProgress {
  balance: number; quests: string[]; stamps: string[]; best_score: number;
  game_best?: Record<string, number>;
  appearance?: Record<string, string>;
  accessories?: string[];
  discoveries?: string[];
  last_location?: { x: number; z: number; yaw: number };
  fish_catches?: Record<string, { count: number; best_quality: string }>;
}

export interface FishingCatchResult {
  fish_id: string; quality: string; count: number; best_quality: string; is_new: boolean;
}
export interface FishingCollectionCount {
  caught_count: number; total: number;
}
export interface FishingCollection {
  total: number; caught_count: number;
  species: { fish_id: string; count: number; best_quality: string; first_at: string; last_at: string }[];
}

export const api = {
  meta: () => request<import('../game/contentTypes').Meta>('/meta'),
  guest: () => post<{ guest_token: string; expires_at: string }>('/guest'),
  register: (payload: { username: string; password: string; nickname: string; invite_code?: string; guest_token?: string; guest_progress?: GuestProgress }) => post<{ profile: Profile }>('/auth/register', payload),
  login: (username: string, password: string) => post<{ profile: Profile }>('/auth/login', { username, password }),
  logout: () => post<void>('/auth/logout'),
  me: () => request<Profile>('/me'),
  save: (base_revision: number, state: SaveState) => post<{ revision: number; state: SaveState }>('/save', { base_revision, state }),
  completeQuest: (questId: string) => post<{ quest_id: string; completed: boolean; reward: number; wallet: { balance: number } }>(`/quests/${questId}/complete`, undefined, { 'Idempotency-Key': crypto.randomUUID() }),
  minigameStart: (gameId: string, opts?: { spot_id?: string; slot_id?: string }) => post<{
    session_id: string; game_id?: string; seed: number; expires_at: string; rules_version: string;
    hotspot_active?: boolean; hotspot_multiplier?: number;
    day?: string; spot_id?: string; slot_id?: string; daily_fish?: string[];
  }>('/minigame/sessions', { game_id: gameId, ...(opts ?? {}) }),
  minigameSubmit: (sessionId: string, score: number, steps: unknown[]) => post<{
    accepted: boolean; game_id?: string; score: number; grade: string; reward: number;
    base_reward?: number; hotspot_applied?: boolean; hotspot_multiplier?: number;
    best_score: number; rewarded_rounds_today: number; wallet: { balance: number }; quest_completed?: string;
    catches?: FishingCatchResult[]; collection?: FishingCollectionCount;
  }>(`/minigame/sessions/${sessionId}/submit`, { score, steps }, { 'Idempotency-Key': crypto.randomUUID() }),
  fishingCollection: () => request<FishingCollection>('/fishing/collection'),
  leaderboards: () => request<LeaderboardData>('/leaderboards'),
  league: () => request<LeagueData>('/league/current'),
  grantStamp: (stampId: string, source: string) => post<{ granted: boolean; stamp_id: string; reward: number; wallet: { balance: number }; title_id: string; quest_completed?: string }>(`/stamps/${stampId}`, { source }, { 'Idempotency-Key': crypto.randomUUID() }),
  poem: (answers: number[]) => post<{ correct: number; passed: boolean; stamp_granted: boolean; reward: number; wallet: { balance: number }; title_id?: string; quest_completed?: string }>('/landmarks/tengwangge/poem', { answers }),
  metroStart: (from_station: string, to_station: string) => post<{ ride_id: string; started_at: string; min_complete_after_s: number; duration_s: number; subtitle: string; audio_id: string }>('/metro/rides', { from_station, to_station }),
  metroComplete: (rideId: string) => post<{ completed: boolean; exit: { station_id: string; x: number; z: number }; reward: number; wallet: { balance: number }; quest_completed?: string }>(`/metro/rides/${rideId}/complete`, undefined, { 'Idempotency-Key': crypto.randomUUID() }),
  fountainAttend: () => post<{ granted: boolean; reward: number; wallet: { balance: number }; stamp_granted: boolean; title_id?: string; quest_completed?: string }>('/events/fountain/attend', undefined, { 'Idempotency-Key': crypto.randomUUID() }),
  attendEvent: (eventId: string) => post<{ granted: boolean; reward: number; wallet: { balance: number }; stamp_granted?: boolean; title_id?: string; quest_completed?: string }>(`/events/${eventId}/attend`, undefined, { 'Idempotency-Key': crypto.randomUUID() }),
  cruiseStart: (fromDock: string, toDock: string) => post<{ ride_id: string; cruise_id: string; from_dock: string; to_dock: string; started_at: string; min_complete_after_s: number; duration_s: number; subtitle: string; audio_id: string }>('/cruises/rides', { from_dock: fromDock, to_dock: toDock }),
  cruiseComplete: (rideId: string) => post<{ completed: boolean; duplicate?: boolean; exit: { dock_id: string; name: string; x: number; z: number }; reward: number; daily_first: boolean; wallet: { balance: number } }>(`/cruises/rides/${rideId}/complete`, undefined, { 'Idempotency-Key': crypto.randomUUID() }),
  alumniCheckin: (uniformId: string) => post<{ checked_in: boolean; duplicate: boolean; uniform_id: string; school_name: string; reward: number; wallet: { balance: number } }>('/alumni/checkins', { uniform_id: uniformId }, { 'Idempotency-Key': crypto.randomUUID() }),
  journalDiscover: (spotId: string) => post<{ discovered: boolean; duplicate: boolean; spot_id: string; reward: number; wallet: { balance: number }; title_id: string; title_changed: boolean }>('/journal/discoveries', { spot_id: spotId }, { 'Idempotency-Key': crypto.randomUUID() }),
  purchase: (itemId: string) => post<{ item_id: string; wallet: { balance: number }; save: { revision: number; state: SaveState } }>('/shop/purchase', { item_id: itemId }, { 'Idempotency-Key': crypto.randomUUID() }),
  teleport: (poiId: string, x: number, z: number) => post<{ cost: number; wallet: { balance: number } }>('/teleport', { poi_id: poiId, x, z }, { 'Idempotency-Key': crypto.randomUUID() }),
  report: (target_player_id: string, reason: string, detail: string) => post<{ report_id: string; status: string }>('/reports', { target_player_id, reason, detail }),
  mails: () => request<{ mails: MailItem[] }>('/mail'),
  claimMail: (id: string) => post<{ mail_id: string; claimed: boolean; duplicate: boolean; reward: number; wallet: { balance: number } }>(`/mail/${id}/claim`),
  worldCurrent: () => request<{ command: WorldCommand | null }>('/world/current'),
  passes: () => request<PassData>('/passes'),
  purchasePass: (id: string) => post<{ pass_id: string; duplicate: boolean; coupons_added: string[]; wallet: { balance: number } }>(`/passes/${id}/purchase`),
  claimCoupon: (id: string) => post<{ coupon_id: string; claimed: boolean; reward: number; wallet: { balance: number } }>(`/passes/coupons/${id}/claim`),
  socialOverview: () => request<SocialOverview>('/social/overview'),
  sendFriendRequest: (resident_no: string) => post<{ status: string; request_id: string }>('/social/friends/requests', { resident_no }),
  sendFriendRequestById: (resident_id: string) => post<{ status: string; request_id: string }>('/social/friends/requests', { resident_id }),
  respondFriendRequest: (id: string, accept: boolean) => post<{ request_id: string; status: string }>(`/social/friends/requests/${id}/respond`, { accept }),
  deleteFriend: (id: string) => request<void>(`/social/friends/${id}`, { method: 'DELETE' }),
  socialMessages: (withId: string) => request<{ messages: SocialMessage[]; friend: { id: string; nickname: string; resident_no: string; school_name: string; online: boolean } }>(`/social/messages?with=${encodeURIComponent(withId)}`),
  sendSocialMessage: (toId: string, body: string) => post<SocialMessage>('/social/messages', { to_id: toId, body }),
  inviteRide: (toId: string) => post<{ invite_id: string; status: string }>('/social/rides', { to_id: toId }),
  respondRide: (id: string, accept: boolean) => post<{ invite_id: string; status: string; from: { id: string; nickname: string }; driver?: { x: number; z: number; yaw: number; vehicle: string | null } }>(`/social/rides/${id}/respond`, { accept }),
  endRide: (id: string) => post<{ invite_id: string; status: string }>(`/social/rides/${id}/end`),
  suburbanRoutes: () => request<{ routes: SuburbanRouteView[] }>('/suburban/routes'),
  visitSuburban: (id: string, answerIndex: number) => post<{ correct: boolean; first_visit: boolean; reward: number; wallet: { balance: number } }>(`/suburban/routes/${id}/visit`, { answer_index: answerIndex }),
  creatorFeed: () => request<{ submissions: CreatorSubmissionView[] }>('/creator/feed'),
  creatorMine: () => request<{ submissions: CreatorSubmissionView[] }>('/creator/submissions'),
  creatorSubmit: (kind: string, title: string, payload: Record<string, unknown>) => post<{ id: string; status: string }>('/creator/submissions', { kind, title, payload }),
  daily: () => request<DailyData>('/daily'),
  dailyCheckin: () => post<{ checked_in: boolean; duplicate: boolean; day: string; streak: number; reward: number; wallet: { balance: number } }>('/daily/checkin'),
  claimDailyCommission: (id: string) => post<{ commission_id: string; claimed: boolean; day: string; reward: number; wallet: { balance: number } }>(`/daily/commissions/${encodeURIComponent(id)}/claim`),
  trackEvents: (anon_id: string, events: { event_id: string; name: string; anon_id: string; client_ts: string; props: Record<string, unknown> }[]) => post<{ accepted: number; duplicates: number }>('/analytics/events', { anon_id, events }),
  clientError: (payload: { message: string; stack: string; app_build: string; world_version: string; actor?: string; fatal?: boolean }) => post<void>('/client-errors', payload),
};
