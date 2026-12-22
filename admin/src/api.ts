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

export const adminApi = {
  login: (username: string, password: string) => adminRequest<{ admin: { id: string; username: string } }>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: () => adminRequest<void>('/auth/logout', { method: 'POST' }),
  reports: (status = 'open') => adminRequest<{ reports: any[] }>(`/reports?status=${status}`),
  resolveReport: (id: string, action: string, note: string) => adminRequest<unknown>(`/reports/${id}/resolve`, { method: 'POST', body: JSON.stringify({ action, note }) }),
  players: (q: string) => adminRequest<{ players: any[] }>(`/players?q=${encodeURIComponent(q)}`),
  player: (id: string) => adminRequest<any>(`/players/${id}`),
  sanction: (id: string, payload: { type: string; reason: string; note: string; expires_at?: string }) => adminRequest<unknown>(`/players/${id}/sanctions`, { method: 'POST', body: JSON.stringify(payload) }),
  lift: (id: string, sid: string) => adminRequest<unknown>(`/players/${id}/sanctions/${sid}/lift`, { method: 'POST' }),
  rollback: (id: string, revision: number) => adminRequest<unknown>(`/players/${id}/rollback`, { method: 'POST', body: JSON.stringify({ revision }) }),
  flags: () => adminRequest<{ flags: Record<string, boolean> }>('/flags'),
  setFlag: (key: string, value: boolean) => adminRequest<unknown>(`/flags/${key}`, { method: 'PUT', body: JSON.stringify({ value }) }),
  announcements: () => adminRequest<{ announcements: any[] }>('/announcements'),
  createAnnouncement: (payload: { title: string; body: string; ends_at: string }) => adminRequest<{ id: string }>('/announcements', { method: 'POST', body: JSON.stringify(payload) }),
  updateAnnouncement: (id: string, payload: Record<string, unknown>) => adminRequest<unknown>(`/announcements/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  errors: () => adminRequest<{ errors: any[] }>('/errors'),
  invites: () => adminRequest<{ invites: any[] }>('/invites'),
  createInvite: (payload: { code?: string; max_uses?: number }) => adminRequest<{ code: string }>('/invites', { method: 'POST', body: JSON.stringify(payload) }),
  revokeInvite: (code: string) => adminRequest<void>(`/invites/${encodeURIComponent(code)}`, { method: 'DELETE' }),
  gates: () => adminRequest<any>('/metrics/gates'),
  opsSettings: () => adminRequest<{ economy_multiplier: number }>('/ops/settings'),
  setOpsSettings: (payload: { economy_multiplier: number }) => adminRequest<{ economy_multiplier: number }>('/ops/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  mails: () => adminRequest<{ mails: any[] }>('/mails'),
  createMail: (payload: { title: string; body: string; coins: number; recipient_id?: string }) => adminRequest<{ id: string }>('/mails', { method: 'POST', body: JSON.stringify(payload) }),
  worldCommands: () => adminRequest<{ commands: any[] }>('/world/commands'),
  createWorldCommand: (payload: { kind: string; message: string; duration_s: number }) => adminRequest<{ id: string }>('/world/commands', { method: 'POST', body: JSON.stringify(payload) }),
  seasons: () => adminRequest<{ seasons: any[] }>('/seasons'),
  createSeason: (payload: { name: string; starts_at?: string; ends_at?: string }) => adminRequest<{ id: string }>('/seasons', { method: 'POST', body: JSON.stringify(payload) }),
  endSeason: (id: string) => adminRequest<unknown>(`/seasons/${id}/end`, { method: 'POST' }),
  creatorSubmissions: (status = 'pending') => adminRequest<{ submissions: any[] }>(`/creator/submissions?status=${status}`),
  reviewCreator: (id: string, approve: boolean, note: string) => adminRequest<{ id: string; status: string; reward: number }>(`/creator/submissions/${id}/review`, { method: 'POST', body: JSON.stringify({ approve, note }) }),
  moderationWords: () => adminRequest<{ words: string[] }>('/moderation/words'),
  saveModerationWords: (words: string[]) => adminRequest<{ words: string[] }>('/moderation/words', { method: 'PUT', body: JSON.stringify({ words }) }),
  recentChat: (limit = 100) => adminRequest<{ messages: any[]; max: number }>(`/chat/recent?limit=${limit}`),
};
