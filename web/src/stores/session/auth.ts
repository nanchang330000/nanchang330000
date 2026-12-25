// Guest -> account transitions: register (merging guest progress), login and logout.
import { api, type FishingCollection } from '../../api/client';
import type { ContentPack, Profile } from '../../game/contentTypes';
import { guestProgressForMerge } from './guest';
import type { GuestState, Toast } from './types';

export interface AuthDeps {
  guestToken: string;
  guest: GuestState | null;
  profile: Profile | null;
  content: ContentPack | null;
  fishingCollection: FishingCollection | null;
  toast(text: string, kind?: Toast['kind']): void;
  persistGuest(): Promise<void>;
  defaultGuestState(): GuestState;
}

export async function register(
  deps: AuthDeps,
  payload: { username: string; password: string; nickname: string; inviteCode: string },
): Promise<void> {
  const res = await api.register({
    username: payload.username, password: payload.password, nickname: payload.nickname,
    invite_code: payload.inviteCode || undefined,
    guest_token: deps.guestToken || undefined,
    guest_progress: guestProgressForMerge(deps.guest),
  });
  deps.profile = res.profile;
  deps.fishingCollection = null;
  deps.toast('注册成功，居民证已发放', 'success');
}

export async function login(deps: AuthDeps, username: string, password: string): Promise<void> {
  const res = await api.login(username, password);
  deps.profile = res.profile;
  deps.fishingCollection = null;
  deps.toast('欢迎回来，' + res.profile.resident.nickname, 'success');
}

export async function logout(deps: AuthDeps): Promise<void> {
  try { await api.logout(); } catch { /* ignore */ }
  deps.profile = null;
  deps.fishingCollection = null;
  deps.guest = deps.defaultGuestState();
  await deps.persistGuest();
  deps.toast('已退出登录，当前为游客模式', 'info');
}
