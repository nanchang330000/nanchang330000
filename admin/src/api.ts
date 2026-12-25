const BASE = `${import.meta.env.BASE_URL}api/v1`;

export class AdminApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function adminRequest<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(opts.headers as Record<string, string> | undefined) };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { credentials: 'same-origin', ...opts, headers });
  const text = await res.text();
  let data: unknown = null;
  if (text) { try { data = JSON.parse(text); } catch { data = text; } }
  if (!res.ok) {
    const body = data as { code?: string; message?: string } | null;
    throw new AdminApiError(res.status, body?.code ?? 'http_error', body?.message ?? `请求失败 (${res.status})`);
  }
  return data as T;
}

/* ---------- 响应类型（对应 server/internal/server 中各 admin handler 的返回字段） ---------- */

export interface AdminAccount {
  id: string;
  username: string;
}

export interface AdminLoginResponse {
  admin: AdminAccount;
}

/** 举报条目中的居民简要信息 */
export interface ReportActor {
  id: string;
  nickname: string;
  resident_no: string;
}

export interface AdminReport {
  id: string;
  reason: string;
  detail: string;
  status: string;
  action: string;
  handled_note: string;
  created_at: string;
  handled_at: string | null;
  reporter: ReportActor;
  target: ReportActor;
}

export interface AdminPlayer {
  id: string;
  resident_no: string;
  nickname: string;
  username: string;
  status: string;
  created_at: string;
  balance: number;
}

export interface PlayerSanction {
  id: string;
  type: string;
  reason: string;
  note: string;
  expires_at: string | null;
  created_at: string;
  lifted_at: string | null;
}

export interface PlayerRevision {
  revision: number;
  created_at: string;
}

export interface PlayerLedgerEntry {
  delta: number;
  reason: string;
  ref_type: string;
  ref_id: string;
  balance_after: number;
  created_at: string;
}

export interface PlayerProfile {
  account: { id: string; username: string; status: string; created_at: string };
  resident: {
    resident_no: string;
    nickname: string;
    title_id: string;
    uniform_id: string | null;
    area_code: string;
    created_at: string;
  };
  wallet: { balance: number };
  stamps: string[];
  quests: string[];
  alumni_checkins: string[];
  discoveries: string[];
  save: { revision: number; state: unknown };
  best_scores: Record<string, number>;
}

export interface PlayerDetail {
  profile: PlayerProfile;
  sanctions: PlayerSanction[];
  revisions: PlayerRevision[];
  ledger: PlayerLedgerEntry[];
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  starts_at: string;
  ends_at: string;
  active: boolean;
  created_at: string;
}

export interface ClientErrorGroup {
  message: string;
  app_build: string;
  count: number;
  last_seen: string;
  stack: string;
}

export interface InviteCode {
  code: string;
  max_uses: number;
  used_count: number;
  active: boolean;
  created_at: string;
}

export interface Mail {
  id: string;
  title: string;
  body: string;
  coins: number;
  recipient_id: string;
  recipient_nickname: string;
  created_at: string;
  claimed_count: number;
}

export interface WorldCommand {
  id: string;
  kind: string;
  message: string;
  duration_s: number;
  created_at: string;
  expires_at: string;
}

export interface Season {
  id: string;
  name: string;
  starts_at: string;
  ends_at: string;
  active: boolean;
  created_at: string;
}

export interface CreatorSubmission {
  id: string;
  kind: string;
  title: string;
  payload: unknown;
  status: string;
  review_note: string;
  created_at: string;
  resident_id: string;
  author: { nickname: string; resident_no: string };
}

export interface RecentChatMessage {
  id: string;
  from: string;
  nickname: string;
  uniform: string | null;
  scope: string;
  body: string;
  at: number;
}

export interface GateRetentionRow {
  d0: string;
  cohort: number;
  retained_d1: number;
  d1_rate: number;
}

export interface GateFunnel {
  registered: number;
  first_quest: number;
  first_play: number;
  first_purchase: number;
  d1_returned: number;
  quest_rate: number;
  play_rate: number;
  purchase_rate: number;
  d1_rate: number;
  first_purchase_minutes_p50: number | null;
}

export interface GateMetrics {
  from: string;
  to: string;
  registrations: number;
  retention: GateRetentionRow[];
  funnel: GateFunnel;
  load_ms_p50: number | null;
  load_ms_p90: number | null;
  boot_players: number;
  sharers: number;
  share_rate: number;
  quest_completions: Record<string, number>;
  stamps_granted: number;
  minigame_rounds: number;
  minigame_avg_score: number | null;
  fountain_attended: number;
}

/* ---------- 请求 ---------- */

export const adminApi = {
  login: (username: string, password: string) => adminRequest<AdminLoginResponse>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: () => adminRequest<void>('/auth/logout', { method: 'POST' }),
  reports: (status = 'open') => adminRequest<{ reports: AdminReport[] }>(`/reports?status=${status}`),
  resolveReport: (id: string, action: string, note: string) => adminRequest<{ report_id: string; status: string; action: string }>(`/reports/${id}/resolve`, { method: 'POST', body: JSON.stringify({ action, note }) }),
  players: (q: string) => adminRequest<{ players: AdminPlayer[] }>(`/players?q=${encodeURIComponent(q)}`),
  player: (id: string) => adminRequest<PlayerDetail>(`/players/${id}`),
  sanction: (id: string, payload: { type: string; reason: string; note: string; expires_at?: string }) => adminRequest<{ sanction_id: string; type: string }>(`/players/${id}/sanctions`, { method: 'POST', body: JSON.stringify(payload) }),
  lift: (id: string, sid: string) => adminRequest<{ sanction_id: string; lifted: boolean }>(`/players/${id}/sanctions/${sid}/lift`, { method: 'POST' }),
  rollback: (id: string, revision: number) => adminRequest<{ revision: number; restored_from: number }>(`/players/${id}/rollback`, { method: 'POST', body: JSON.stringify({ revision }) }),
  flags: () => adminRequest<{ flags: Record<string, boolean> }>('/flags'),
  setFlag: (key: string, value: boolean) => adminRequest<{ key: string; value: boolean }>(`/flags/${key}`, { method: 'PUT', body: JSON.stringify({ value }) }),
  announcements: () => adminRequest<{ announcements: Announcement[] }>('/announcements'),
  createAnnouncement: (payload: { title: string; body: string; ends_at: string }) => adminRequest<{ id: string }>('/announcements', { method: 'POST', body: JSON.stringify(payload) }),
  updateAnnouncement: (id: string, payload: Record<string, unknown>) => adminRequest<unknown>(`/announcements/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  errors: () => adminRequest<{ errors: ClientErrorGroup[] }>('/errors'),
  invites: () => adminRequest<{ invites: InviteCode[] }>('/invites'),
  createInvite: (payload: { code?: string; max_uses?: number }) => adminRequest<{ code: string }>('/invites', { method: 'POST', body: JSON.stringify(payload) }),
  revokeInvite: (code: string) => adminRequest<void>(`/invites/${encodeURIComponent(code)}`, { method: 'DELETE' }),
  gates: () => adminRequest<GateMetrics>('/metrics/gates'),
  opsSettings: () => adminRequest<{ economy_multiplier: number }>('/ops/settings'),
  setOpsSettings: (payload: { economy_multiplier: number }) => adminRequest<{ economy_multiplier: number }>('/ops/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  mails: () => adminRequest<{ mails: Mail[] }>('/mails'),
  createMail: (payload: { title: string; body: string; coins: number; recipient_id?: string }) => adminRequest<{ id: string }>('/mails', { method: 'POST', body: JSON.stringify(payload) }),
  worldCommands: () => adminRequest<{ commands: WorldCommand[] }>('/world/commands'),
  createWorldCommand: (payload: { kind: string; message: string; duration_s: number }) => adminRequest<{ id: string }>('/world/commands', { method: 'POST', body: JSON.stringify(payload) }),
  seasons: () => adminRequest<{ seasons: Season[] }>('/seasons'),
  createSeason: (payload: { name: string; starts_at?: string; ends_at?: string }) => adminRequest<{ id: string }>('/seasons', { method: 'POST', body: JSON.stringify(payload) }),
  endSeason: (id: string) => adminRequest<unknown>(`/seasons/${id}/end`, { method: 'POST' }),
  creatorSubmissions: (status = 'pending') => adminRequest<{ submissions: CreatorSubmission[] }>(`/creator/submissions?status=${status}`),
  reviewCreator: (id: string, approve: boolean, note: string) => adminRequest<{ id: string; status: string; reward: number }>(`/creator/submissions/${id}/review`, { method: 'POST', body: JSON.stringify({ approve, note }) }),
  moderationWords: () => adminRequest<{ words: string[] }>('/moderation/words'),
  saveModerationWords: (words: string[]) => adminRequest<{ words: string[] }>('/moderation/words', { method: 'PUT', body: JSON.stringify({ words }) }),
  recentChat: (limit = 100) => adminRequest<{ messages: RecentChatMessage[]; max: number }>(`/chat/recent?limit=${limit}`),
};
