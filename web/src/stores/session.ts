import { defineStore } from 'pinia';
import { api, type FishingCollection } from '../api/client';
import type { ContentPack, LeaderboardData, LeagueData, MailItem, Manifest, Meta, PassData, Profile, SaveState } from '../game/contentTypes';
import { normalizeAppearance, type AvatarAppearance } from '../game/appearance';
import type { ChatMessage } from '../game/presence';
import { track as trackEvent } from '../analytics/track';
import { login, logout, register } from './session/auth';
import { bootSession, pollMeta } from './session/bootstrap';
import { attendEvent, attendFountain, checkinAlumni, payTeleport, purchase, readPoem } from './session/economy';
import { guestFishingCatches, mergeProfileFishingCatches } from './session/fishing';
import { defaultGuestState, guestProgressForMerge, mergeGuestDefaults } from './session/guest';
import { finishMinigame, startMinigame } from './session/minigame';
import {
  SAVE_DEBOUNCE_MS, flushProfileSave, rememberLocationInSave, saveStoredGuest, scheduleSaveFlush, updateSaveState,
} from './session/persistence';
import { completeDownstairs, discoverSpot, grantStamp, localCompleteQuest, localGrantStamp } from './session/quests';
import { appendChatMessage, reportPlayer } from './session/social';
import { completeCruise, completeMetro, startCruise, startMetro } from './session/transit';
import type { ChatErrorState, FishCatchEntry, FishingRoundCatch, GuestState, LoadStep, MinigameResult, Toast } from './session/types';

export type { ChatErrorState, FishCatchEntry, FishingRoundCatch, GuestState, LoadStep, MinigameResult, Toast };

let toastSeq = 1;

export const useSessionStore = defineStore('session', {
  state: () => ({
    meta: null as Meta | null,
    content: null as ContentPack | null,
    manifest: null as Manifest | null,
    guestToken: '',
    anonId: '',
    profile: null as Profile | null,
    guest: null as GuestState | null,
    ready: false,
    loadStep: 'meta' as LoadStep,
    loadProgress: 4,
    error: '',
    toasts: [] as Toast[],
    serverOffsetMs: 0,
    dismissedAnnouncements: [] as string[],
    saveTimer: 0 as unknown as ReturnType<typeof setTimeout> | 0,
    lastSaveError: '',
    leaderboards: null as LeaderboardData | null,
    fishingCollection: null as FishingCollection | null,
    league: null as LeagueData | null,
    passData: null as PassData | null,
    mails: [] as MailItem[],
    chatMessages: [] as ChatMessage[],
    chatError: null as ChatErrorState | null,
    leaderboardsAt: 0,
    booted: false,
    maintenance: false,
    updateAvailable: false,
    latestMeta: null as Meta | null,
    lastMetaCheckAt: 0,
    touchUi: false,
  }),
  getters: {
    isLoggedIn(state): boolean { return !!state.profile; },
    balance(state): number { return state.profile ? state.profile.wallet.balance : state.guest?.balance ?? 0; },
    stamps(state): string[] { return state.profile ? state.profile.stamps : state.guest?.stamps ?? []; },
    quests(state): string[] { return state.profile ? state.profile.quests : state.guest?.quests ?? []; },
    alumniCheckins(state): string[] { return state.profile ? state.profile.alumni_checkins ?? [] : state.guest?.alumniCheckins ?? []; },
    discoveries(state): string[] { return state.profile ? state.profile.discoveries ?? [] : state.guest?.discoveries ?? []; },
    titleId(state): string { return state.profile ? state.profile.resident.title_id : state.guest?.titleId ?? 'title_new_resident'; },
    nickname(state): string { return state.profile ? state.profile.resident.nickname : '南昌游客'; },
    residentNo(state): string { return state.profile ? state.profile.resident.resident_no : '注册后领取'; },
    saveState(state): SaveState | null { return state.profile ? state.profile.save.state : state.guest?.save ?? null; },
    flags(state): Record<string, boolean> { return state.latestMeta?.flags ?? state.meta?.flags ?? {}; },
    bestScoreOf(state) {
      return (gameId: string): number => {
        if (state.profile) return state.profile.best_scores[gameId] ?? 0;
        return state.guest?.gameBest?.[gameId] ?? (gameId === 'mg_breakfast' ? state.guest?.bestScore ?? 0 : 0);
      };
    },
    bestScore(): number { return this.bestScoreOf('mg_breakfast'); },
    fishingCaught(state): Record<string, FishCatchEntry> {
      if (state.profile) {
        const out: Record<string, FishCatchEntry> = {};
        for (const sp of state.fishingCollection?.species ?? []) {
          out[sp.fish_id] = { count: sp.count, best_quality: sp.best_quality };
        }
        return out;
      }
      return state.guest?.fishCatches ?? {};
    },
    fishingCaughtCount(): number {
      return Object.keys(this.fishingCaught).length;
    },
    fishingTotal(state): number {
      return state.content?.minigames.mg_fishing?.fish?.length ?? state.fishingCollection?.total ?? 0;
    },
    titleName(): string {
      const t = this.content?.titles.find((x) => x.id === this.titleId);
      return t?.name ?? '新居民';
    },
    activeVehicleId(): string {
      return this.saveState?.inventory.active_vehicle || 'vh_ebike_shared';
    },
    activeUniformId(): string | null {
      return this.saveState?.inventory.active_uniform ?? null;
    },
    accessories(): string[] {
      return this.saveState?.inventory.accessories ?? ['pack'];
    },
    appearance(): Required<AvatarAppearance> {
      return normalizeAppearance(this.saveState?.appearance);
    },
    savedLocation(): { x: number; z: number; yaw: number } | null {
      const p = this.saveState?.lastLocation;
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(p.yaw)) return null;
      return { x: p.x, z: p.z, yaw: p.yaw };
    },
    currentAnnouncement(state): { id: string; title: string; body: string } | null {
      const a = state.meta?.announcements?.find((x) => !state.dismissedAnnouncements.includes(x.id));
      return a ?? null;
    },
  },
  actions: {
    serverNow(): Date {
      return new Date(Date.now() + this.serverOffsetMs);
    },
    ts(...args: Parameters<typeof console.log>): void {
      if (import.meta.env.DEV) console.log(...args);
    },
    track(name: string, props: Record<string, unknown> = {}): void {
      trackEvent(name, props);
    },
    toast(text: string, kind: Toast['kind'] = 'info'): void {
      if (this.toasts.some((t) => t.text === text && t.kind === kind)) return;
      const id = toastSeq++;
      this.toasts.push({ id, text, kind });
      if (this.toasts.length > 3) this.toasts = this.toasts.slice(-3);
      setTimeout(() => { this.toasts = this.toasts.filter((t) => t.id !== id); }, 2600);
    },
    dismissAnnouncement(id: string): void {
      this.dismissedAnnouncements.push(id);
    },
    pushChatMessage(msg: ChatMessage): void {
      appendChatMessage(this, msg);
    },
    setChatError(code: string, message: string): void {
      this.chatError = { code, message, at: Date.now() };
    },
    clearChatError(): void {
      this.chatError = null;
    },

    // --- boot / session lifecycle (see stores/session/bootstrap.ts) ---
    defaultGuestState(): GuestState {
      return defaultGuestState(this.content);
    },
    async refreshMeta(): Promise<void> {
      await pollMeta(this);
    },
    async init(): Promise<void> {
      await bootSession(this);
    },
    mergeGuestDefaults(stored: GuestState | null): GuestState {
      return mergeGuestDefaults(this.content, stored);
    },
    async persistGuest(): Promise<void> {
      if (this.guest) await saveStoredGuest(this.guest);
    },

    // --- dual guest/logged-in mutations ---
    applyWallet(balance: number): void {
      if (this.profile) this.profile.wallet.balance = balance;
      else if (this.guest) this.guest.balance = balance;
    },
    applyQuest(questId: string): void {
      const list = this.quests;
      if (!list.includes(questId)) {
        if (this.profile) this.profile.quests.push(questId);
        else if (this.guest) this.guest.quests.push(questId);
      }
    },
    applyStamp(stampId: string): void {
      const list = this.stamps;
      if (!list.includes(stampId)) {
        if (this.profile) this.profile.stamps.push(stampId);
        else if (this.guest) this.guest.stamps.push(stampId);
      }
    },
    applyTitle(titleId: string): void {
      if (!titleId) return;
      if (this.profile) this.profile.resident.title_id = titleId;
      else if (this.guest) this.guest.titleId = titleId;
    },

    // --- save persistence (see stores/session/persistence.ts) ---
    async syncSave(): Promise<void> {
      if (!this.profile) { await this.persistGuest(); return; }
      scheduleSaveFlush(this, SAVE_DEBOUNCE_MS);
    },
    async flushSave(): Promise<void> {
      await flushProfileSave(this);
    },
    updateSave(mutator: (s: SaveState) => void): void {
      updateSaveState(this, mutator);
    },
    /** Persist the player's latest ground position without cloning the whole save on every tick. */
    rememberLocation(x: number, z: number, yaw: number): void {
      rememberLocationInSave(this, x, z, yaw);
    },
    async persistLocationNow(): Promise<void> {
      if (this.profile) await this.flushSave();
      else await this.persistGuest();
    },

    // --- quests, stamps, journal (see stores/session/quests.ts) ---
    localCompleteQuest(id: string): { reward: number } | null {
      return localCompleteQuest(this, id);
    },
    localGrantStamp(stampId: string, source: string) {
      return localGrantStamp(this, stampId, source);
    },
    async completeDownstairs(): Promise<{ reward: number } | null> {
      return completeDownstairs(this);
    },
    async grantStamp(stampId: string, source: string) {
      return grantStamp(this, stampId, source);
    },
    /**
     * Record a first visit to a journal spot. Returns discovered=false on a local duplicate or any
     * network error so the engine can retry later; never throws.
     */
    async discoverSpot(spotId: string): Promise<{ discovered: boolean; reward: number; unlockedTitle?: string }> {
      return discoverSpot(this, spotId);
    },

    // --- minigames + fishing compendium (see stores/session/minigame.ts) ---
    async startMinigame(gameId = 'mg_breakfast', opts?: { spotId?: string; slotId?: string }) {
      return startMinigame(this, gameId, opts);
    },
    guestFishingCatches(steps: unknown[]): { catches: FishingRoundCatch[]; collection: { caught_count: number; total: number } } | null {
      return guestFishingCatches(this.content, this.guest, steps);
    },
    applyProfileFishingCatches(catches: FishingRoundCatch[], collection?: { caught_count: number; total: number }): void {
      mergeProfileFishingCatches(this, catches, collection);
    },
    async loadFishingCollection(): Promise<void> {
      if (!this.profile) return;
      this.fishingCollection = await api.fishingCollection();
    },
    async finishMinigame(gameId: string, sessionId: string | null, score: number, steps: unknown[]): Promise<MinigameResult> {
      return finishMinigame(this, gameId, sessionId, score, steps);
    },

    // --- leaderboards / league / passes / mail ---
    async loadLeaderboards(): Promise<void> {
      this.leaderboards = await api.leaderboards();
      this.leaderboardsAt = Date.now();
    },

    async loadLeague(): Promise<void> {
      this.league = await api.league();
    },

    async loadPasses(): Promise<void> {
      this.passData = await api.passes();
    },
    async purchasePass(id: string): Promise<{ duplicate: boolean; coupons_added: string[] }> {
      const res = await api.purchasePass(id);
      this.applyWallet(res.wallet.balance);
      await this.loadPasses();
      return { duplicate: res.duplicate, coupons_added: res.coupons_added };
    },
    async claimCoupon(id: string): Promise<{ reward: number }> {
      const res = await api.claimCoupon(id);
      this.applyWallet(res.wallet.balance);
      await this.loadPasses();
      return { reward: res.reward };
    },

    async loadMails(): Promise<void> {
      this.mails = (await api.mails()).mails;
    },

    async claimMail(id: string): Promise<{ claimed: boolean; duplicate: boolean; reward: number }> {
      const res = await api.claimMail(id);
      this.applyWallet(res.wallet.balance);
      const m = this.mails.find((x) => x.id === id);
      if (m) { m.claimed = true; if (res.reward > 0) m.reward = res.reward; }
      return { claimed: res.claimed, duplicate: res.duplicate, reward: res.reward };
    },

    // --- coin sinks and daily rewards (see stores/session/economy.ts) ---
    async readPoem(answers: number[]) {
      return readPoem(this, answers);
    },
    async attendFountain() {
      return attendFountain(this);
    },
    async attendEvent(eventId: string) {
      return attendEvent(this, eventId);
    },
    async checkinAlumni(uniformId: string) {
      return checkinAlumni(this, uniformId);
    },
    async purchase(itemId: string) {
      return purchase(this, itemId);
    },
    async payTeleport(poiId: string, x: number, z: number): Promise<{ cost: number; balance: number }> {
      return payTeleport(this, poiId, x, z);
    },

    // --- metro + cruise (see stores/session/transit.ts) ---
    async startMetro(from: string, to: string) {
      return startMetro(this, from, to);
    },
    async completeMetro(rideId: string, from: string, to: string, startedAt: number) {
      return completeMetro(this, rideId, from, to, startedAt);
    },
    async startCruise(fromDock: string, toDock: string) {
      return startCruise(this, fromDock, toDock);
    },
    async completeCruise(rideId: string, fromDock: string, toDock: string, startedAt: number) {
      return completeCruise(this, rideId, fromDock, toDock, startedAt);
    },

    // --- account + social (see stores/session/auth.ts, social.ts) ---
    guestProgressForMerge() {
      return guestProgressForMerge(this.guest);
    },
    async register(payload: { username: string; password: string; nickname: string; inviteCode: string }): Promise<void> {
      await register(this, payload);
    },
    async login(username: string, password: string): Promise<void> {
      await login(this, username, password);
    },
    async logout(): Promise<void> {
      await logout(this);
    },
    async reportPlayer(targetId: string, reason: string, detail: string): Promise<void> {
      await reportPlayer(this, targetId, reason, detail);
    },
  },
});
