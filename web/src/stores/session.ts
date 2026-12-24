import { defineStore } from 'pinia';
import { api, ApiError, type FishingCollection, type GuestProgress } from '../api/client';
import type { ContentPack, LeaderboardData, LeagueData, MailItem, Manifest, Meta, PassData, Profile, SaveState } from '../game/contentTypes';
import { applyHotspot, isHotspotActive, type HotspotConfig } from '../game/hotspot';
import { eventWindow } from '../game/events';
import { betterFishingQuality, cstDayString, dailyFishingPool } from '../game/fishing';
import { collectJournalSpots, journalProgress, journalReward, journalTitleFor, preferredTitle } from '../game/journal';
import type { ChatMessage } from '../game/presence';
import { DEFAULT_APPEARANCE, normalizeAppearance, type AvatarAppearance } from '../game/appearance';
import { idbGet, idbSet, LOCAL_SAVE_KEY } from './localSave';
import { initAnalytics, track as trackEvent } from '../analytics/track';
import { evaluateMeta } from '../game/update';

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

let toastSeq = 1;

function todayCST(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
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

function randomAnonId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function guestStorageKey(): string {
  return 'nc_local_save_v1';
}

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
      if (!msg.id || this.chatMessages.some((m) => m.id === msg.id)) return;
      this.chatMessages.push(msg);
      if (this.chatMessages.length > 80) this.chatMessages = this.chatMessages.slice(-80);
    },
    setChatError(code: string, message: string): void {
      this.chatError = { code, message, at: Date.now() };
    },
    clearChatError(): void {
      this.chatError = null;
    },

    defaultGuestState(): GuestState {
      const c = this.content;
      const uniforms = c ? c.uniforms.filter((u) => u.is_default_owned).map((u) => u.id) : [];
      const vehicles = c ? c.vehicles.filter((v) => v.is_default_owned).map((v) => v.id) : ['vh_ebike_shared'];
      const apartments = c ? c.apartments.filter((a) => a.is_default_owned).map((a) => a.id) : ['apt_1802'];
      const save: SaveState = {
        schema_version: 1,
        tutorial: { step: 'q_downstairs', seen_hints: [] },
        home: { apartment_id: apartments[0] ?? 'apt_1802' },
        inventory: {
          vehicles, uniforms, apartments, decor: [],
          active_vehicle: vehicles[0] ?? 'vh_ebike_shared',
          active_uniform: null,
          accessories: ['pack'],
        },
        appearance: { ...DEFAULT_APPEARANCE },
        settings: { quality: 'auto', music: true, ambient: true, voice: true },
      };
      return {
        balance: 0, quests: [], stamps: [], bestScore: 0, gameBest: {}, gameRounds: {},
        titleId: 'title_new_resident',
        save, revision: 0, minigameDay: '', minigameRounds: 0, fountainDate: '', eventDates: {}, alumniCheckins: [], poemAttempts: 0, discoveries: [],
        fishCatches: {},
      };
    },

    async refreshMeta(): Promise<void> {
      try {
        const meta = await api.meta();
        this.lastMetaCheckAt = Date.now();
        this.serverOffsetMs = Date.parse(meta.server_time) - Date.now();
        this.latestMeta = meta;
        if (!this.meta) {
          this.maintenance = !!meta.maintenance;
          this.updateAvailable = false;
          return;
        }
        const ev = evaluateMeta(this.meta, meta);
        this.maintenance = ev.maintenance;
        this.updateAvailable = ev.maintenance ? false : ev.updateAvailable;
      } catch {
        // Ignore transient network failures; the next poll retries.
      }
    },

    async init(): Promise<void> {
      this.loadStep = 'meta';
      this.loadProgress = 4;
      try {
        const loadWorld = async (): Promise<{ manifest: Manifest; content: ContentPack }> => {
          const [manifestRes, contentRes] = await Promise.all([
            fetch(`${import.meta.env.BASE_URL}world/manifest.json`, { cache: 'no-cache' }),
            fetch(`${import.meta.env.BASE_URL}world/content.json`, { cache: 'no-cache' }),
          ]);
          if (!manifestRes.ok || !contentRes.ok) throw new Error('世界数据加载失败');
          const [manifest, content] = await Promise.all([
            manifestRes.json() as Promise<Manifest>,
            contentRes.json() as Promise<ContentPack>,
          ]);
          return { manifest, content };
        };
        let storedToken = '';
        try { storedToken = localStorage.getItem('nc_guest_token_v1') || ''; } catch { /* storage unavailable */ }
        const metaP = api.meta();
        const worldP = loadWorld();
        const guestP = !storedToken && typeof api.guest === 'function' ? api.guest() : Promise.resolve(null);
        const meP = typeof api.me === 'function' ? api.me().catch(() => null) : Promise.resolve(null);
        // Parallel starts must not become unhandled rejections when meta returns early (maintenance) or fails.
        worldP.catch(() => undefined);
        guestP.catch(() => undefined);

        const meta = await metaP;
        this.meta = meta;
        this.latestMeta = meta;
        this.lastMetaCheckAt = Date.now();
        this.serverOffsetMs = Date.parse(meta.server_time) - Date.now();
        this.maintenance = !!meta.maintenance;
        if (this.maintenance) {
          this.updateAvailable = false;
          this.ready = true;
          return;
        }
        this.loadProgress = 14;
        this.loadStep = 'world';
        const { manifest, content } = await worldP;
        this.manifest = manifest;
        this.content = content;
        this.loadProgress = 30;
        this.loadStep = 'save';

        this.anonId = localStorage.getItem('nc_anon_id_v1') || '';
        if (!this.anonId) {
          this.anonId = randomAnonId();
          try { localStorage.setItem('nc_anon_id_v1', this.anonId); } catch { /* ignore */ }
        }
        initAnalytics(this.anonId);

        if (storedToken) {
          this.guestToken = storedToken;
        } else {
          const g = await guestP;
          if (g) {
            this.guestToken = g.guest_token;
            try { localStorage.setItem('nc_guest_token_v1', g.guest_token); } catch { /* ignore */ }
          }
        }

        const storedGuest = await idbGet<GuestState>(guestStorageKey());
        this.guest = this.mergeGuestDefaults(storedGuest);
        this.loadProgress = 44;

        this.profile = await meP;
        this.loadProgress = 55;
        this.loadStep = 'ready';
        this.ready = true;
        this.track('session_start', { app_build: meta.app_build, world_version: meta.world_version });
      } catch (e) {
        this.error = e instanceof Error ? e.message : '初始化失败';
        this.ready = true;
      }
    },

    mergeGuestDefaults(stored: GuestState | null): GuestState {
      const def = this.defaultGuestState();
      if (!stored) return def;
      const merged: GuestState = {
        ...def, ...stored,
        gameBest: { ...def.gameBest, ...(stored.gameBest ?? {}) },
        gameRounds: { ...def.gameRounds, ...(stored.gameRounds ?? {}) },
        eventDates: { ...def.eventDates, ...(stored.eventDates ?? {}) },
        alumniCheckins: stored.alumniCheckins ?? [],
        discoveries: stored.discoveries ?? [],
        fishCatches: { ...def.fishCatches, ...(stored.fishCatches ?? {}) },
        save: { ...def.save, ...stored.save, inventory: { ...def.save.inventory, ...stored.save?.inventory } },
      };
      if (stored.bestScore > 0 && !merged.gameBest.mg_breakfast) merged.gameBest.mg_breakfast = stored.bestScore;
      if (stored.fountainDate && !merged.eventDates.fountain) merged.eventDates.fountain = stored.fountainDate;
      return merged;
    },

    async persistGuest(): Promise<void> {
      if (this.guest) await idbSet(guestStorageKey(), this.guest);
    },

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

    async syncSave(): Promise<void> {
      if (!this.profile) { await this.persistGuest(); return; }
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => { this.saveTimer = 0; void this.flushSave(); }, 1500);
    },

    async flushSave(): Promise<void> {
      if (!this.profile) return;
      const base = this.profile.save.revision;
      const state = this.profile.save.state;
      try {
        const res = await api.save(base, state);
        this.profile.save = { revision: res.revision, state: res.state };
        this.lastSaveError = '';
      } catch (e) {
        if (e instanceof ApiError && e.code === 'revision_conflict') {
          const body = e.body as { save?: { revision: number; state: SaveState } };
          if (body?.save) this.profile.save = body.save;
          this.toast('存档已在其他设备更新，已采用云端版本', 'warn');
        } else {
          this.lastSaveError = e instanceof Error ? e.message : '保存失败';
        }
      }
    },

    updateSave(mutator: (s: SaveState) => void): void {
      const cur = this.saveState;
      if (!cur) return;
      const next = clone(cur);
      mutator(next);
      if (this.profile) this.profile.save.state = next;
      else if (this.guest) this.guest.save = next;
      void this.syncSave();
    },

    /** Persist the player's latest ground position without cloning the whole save on every tick. */
    rememberLocation(x: number, z: number, yaw: number): void {
      if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(yaw)) return;
      const loc = { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(yaw * 1000) / 1000 };
      const cur = this.saveState;
      if (!cur) return;
      const prev = cur.lastLocation;
      if (prev && Math.abs(prev.x - loc.x) < 0.5 && Math.abs(prev.z - loc.z) < 0.5 && Math.abs(prev.yaw - loc.yaw) < 0.15) return;
      if (this.profile) {
        this.profile.save.state.lastLocation = loc;
        if (!this.saveTimer) {
          this.saveTimer = setTimeout(() => { this.saveTimer = 0; void this.flushSave(); }, 2500);
        }
      } else if (this.guest) {
        this.guest.save.lastLocation = loc;
        void this.persistGuest();
      }
    },

    async persistLocationNow(): Promise<void> {
      if (this.profile) await this.flushSave();
      else await this.persistGuest();
    },

    localCompleteQuest(id: string): { reward: number } | null {
      if (!this.content || !this.guest) return null;
      if (this.guest.quests.includes(id)) return null;
      const quest = this.content.quests.find((q) => q.id === id);
      const reward = this.content.economy.quest_rewards[id] ?? quest?.reward ?? 0;
      this.guest.quests.push(id);
      this.guest.balance += reward;
      this.track('quest_completed', { quest_id: id });
      void this.persistGuest();
      return { reward };
    },

    localGrantStamp(stampId: string, source: string): { granted: boolean; reward: number; wallet: { balance: number }; title_id: string; quest_completed?: string } {
      const base = { granted: false, reward: 0, wallet: { balance: this.balance }, title_id: this.titleId };
      if (!this.content || !this.guest) return base;
      if (this.guest.stamps.includes(stampId)) return base;
      const st = this.content.stamps.find((s) => s.id === stampId);
      if (!st || !st.unlocked_in_mvp) return base;
      this.guest.stamps.push(stampId);
      let reward = this.content.economy.stamp_reward;
      this.guest.balance += reward;
      let questCompleted: string | undefined;
      if (!this.guest.quests.includes('q_first_stamp')) {
        const q = this.localCompleteQuest('q_first_stamp');
        if (q) { reward += q.reward; questCompleted = 'q_first_stamp'; }
      }
      const mvp = this.content.stamps.filter((s) => s.unlocked_in_mvp).map((s) => s.id);
      if (mvp.every((id) => this.guest!.stamps.includes(id)) && this.guest.titleId !== 'title_new_nanchang') {
        this.guest.titleId = 'title_new_nanchang';
        this.track('title_changed', { title_id: 'title_new_nanchang' });
      }
      this.track('stamp_granted', { stamp_id: stampId, source });
      void this.persistGuest();
      return { granted: true, reward, wallet: { balance: this.guest.balance }, title_id: this.guest.titleId, quest_completed: questCompleted };
    },

    async completeDownstairs(): Promise<{ reward: number } | null> {
      if (this.quests.includes('q_downstairs')) return null;
      if (this.profile) {
        const res = await api.completeQuest('q_downstairs');
        this.applyWallet(res.wallet.balance);
        if (res.completed) this.applyQuest('q_downstairs');
        return { reward: res.reward };
      }
      return this.localCompleteQuest('q_downstairs');
    },

    async grantStamp(stampId: string, source: string): Promise<{ granted: boolean; reward: number; wallet: { balance: number }; title_id: string; quest_completed?: string }> {
      if (this.profile) {
        const res = await api.grantStamp(stampId, source);
        this.applyWallet(res.wallet.balance);
        if (res.granted) this.applyStamp(stampId);
        if (res.title_id) this.applyTitle(res.title_id);
        if (res.quest_completed) this.applyQuest(res.quest_completed);
        return res;
      }
      return this.localGrantStamp(stampId, source);
    },

    /**
     * Record a first visit to a journal spot. Returns discovered=false on a local duplicate or any
     * network error so the engine can retry later; never throws.
     */
    async discoverSpot(spotId: string): Promise<{ discovered: boolean; reward: number; unlockedTitle?: string }> {
      if (!spotId || this.discoveries.includes(spotId)) return { discovered: false, reward: 0 };
      if (this.profile) {
        try {
          const res = await api.journalDiscover(spotId);
          this.applyWallet(res.wallet.balance);
          // `duplicate` means the server already has this spot; mirror it locally so the engine stops retrying.
          if (res.discovered || res.duplicate) {
            if (!this.profile.discoveries) this.profile.discoveries = [];
            if (!this.profile.discoveries.includes(spotId)) this.profile.discoveries.push(spotId);
          }
          if (res.title_changed && res.title_id) this.applyTitle(res.title_id);
          return { discovered: res.discovered, reward: res.reward, unlockedTitle: res.title_changed ? res.title_id : undefined };
        } catch {
          return { discovered: false, reward: 0 };
        }
      }
      const content = this.content;
      const guest = this.guest;
      if (!content || !guest) return { discovered: false, reward: 0 };
      if (!guest.discoveries) guest.discoveries = [];
      if (guest.discoveries.includes(spotId)) return { discovered: false, reward: 0 };
      guest.discoveries.push(spotId);
      const reward = journalReward(content);
      guest.balance += reward;
      let unlockedTitle: string | undefined;
      const spots = collectJournalSpots(content, this.manifest ?? undefined);
      const progress = journalProgress(spots, guest.discoveries);
      const candidate = journalTitleFor(progress.count, progress.total, content);
      const nextTitle = preferredTitle(guest.titleId, candidate);
      if (nextTitle) {
        guest.titleId = nextTitle;
        unlockedTitle = nextTitle;
        this.track('title_changed', { title_id: nextTitle });
      }
      void this.persistGuest();
      this.track('journal_discovered', { spot_id: spotId, reward });
      return { discovered: true, reward, unlockedTitle };
    },

    async startMinigame(gameId = 'mg_breakfast', opts?: { spotId?: string; slotId?: string }): Promise<{
      sessionId: string | null; seed: number; hotspotActive: boolean; hotspotMultiplier: number;
      dailyFish?: string[]; day?: string; spotId?: string; slotId?: string;
    }> {
      const cfg = this.content?.minigames[gameId];
      if (this.profile) {
        const res = await api.minigameStart(gameId, opts ? { spot_id: opts.spotId, slot_id: opts.slotId } : undefined);
        return {
          sessionId: res.session_id, seed: res.seed,
          hotspotActive: !!res.hotspot_active, hotspotMultiplier: res.hotspot_multiplier ?? 1,
          dailyFish: res.daily_fish, day: res.day, spotId: res.spot_id, slotId: res.slot_id,
        };
      }
      const day = cstDayString(this.serverNow());
      let dailyFish: string[] | undefined;
      let spotId: string | undefined;
      let slotId: string | undefined;
      if (gameId === 'mg_fishing' && opts?.spotId && opts.slotId) {
        const spot = this.content?.fishing_spots?.find((sp) => sp.id === opts.spotId);
        const slot = spot?.slots?.find((sl) => sl.id === opts.slotId);
        if (spot && slot) {
          spotId = spot.id;
          slotId = slot.id;
          dailyFish = dailyFishingPool(slot.fish, day, spot.id, slot.id);
        }
      }
      return {
        sessionId: null, seed: Math.floor(Math.random() * 2 ** 31),
        hotspotActive: isHotspotActive(cfg?.hotspot, this.serverNow()),
        hotspotMultiplier: cfg?.hotspot?.multiplier ?? 1,
        dailyFish, day, spotId, slotId,
      };
    },

    guestFishingCatches(steps: unknown[]): { catches: FishingRoundCatch[]; collection: { caught_count: number; total: number } } | null {
      const content = this.content;
      const guest = this.guest;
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
      const catches: FishingRoundCatch[] = [...round.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([fish_id, r]) => {
          const prev = guest.fishCatches[fish_id];
          const count = (prev?.count ?? 0) + r.count;
          const best = prev ? betterFishingQuality(prev.best_quality, r.best) : r.best;
          guest.fishCatches[fish_id] = { count, best_quality: best };
          return { fish_id, quality: r.best, count, best_quality: best, is_new: !prev };
        });
      return { catches, collection: { caught_count: Object.keys(guest.fishCatches).length, total: compendium.length } };
    },

    applyProfileFishingCatches(catches: FishingRoundCatch[], collection?: { caught_count: number; total: number }): void {
      const total = collection?.total ?? this.content?.minigames.mg_fishing?.fish?.length ?? 0;
      if (!this.fishingCollection) this.fishingCollection = { total, caught_count: 0, species: [] };
      if (collection) this.fishingCollection.caught_count = collection.caught_count;
      const nowIso = new Date().toISOString();
      for (const c of catches) {
        const existing = this.fishingCollection.species.find((s) => s.fish_id === c.fish_id);
        if (existing) {
          existing.count = c.count;
          existing.best_quality = c.best_quality;
          existing.last_at = nowIso;
        } else {
          this.fishingCollection.species.push({ fish_id: c.fish_id, count: c.count, best_quality: c.best_quality, first_at: nowIso, last_at: nowIso });
        }
      }
      this.fishingCollection.species.sort((a, b) => (a.fish_id < b.fish_id ? -1 : a.fish_id > b.fish_id ? 1 : 0));
      if (!collection) this.fishingCollection.caught_count = this.fishingCollection.species.length;
    },

    async loadFishingCollection(): Promise<void> {
      if (!this.profile) return;
      this.fishingCollection = await api.fishingCollection();
    },

    async finishMinigame(gameId: string, sessionId: string | null, score: number, steps: unknown[]): Promise<MinigameResult> {
      if (this.profile && sessionId) {
        const res = await api.minigameSubmit(sessionId, score, steps);
        this.applyWallet(res.wallet.balance);
        if (res.quest_completed) this.applyQuest(res.quest_completed);
        this.profile.best_scores[gameId] = res.best_score;
        if (gameId === 'mg_fishing' && res.catches) this.applyProfileFishingCatches(res.catches, res.collection);
        return {
          game_id: res.game_id ?? gameId, score: res.score, grade: res.grade, reward: res.reward,
          base_reward: res.base_reward ?? res.reward, hotspot_applied: !!res.hotspot_applied,
          hotspot_multiplier: res.hotspot_multiplier ?? 1, best_score: res.best_score,
          rewarded_rounds_today: res.rewarded_rounds_today, quest_completed: res.quest_completed,
          catches: res.catches, collection: res.collection,
        };
      }
      const content = this.content!;
      const guest = this.guest!;
      const mg = content.economy.minigame[gameId] ?? content.minigames[gameId];
      const grade = gradeForScore(score);
      const band = rewardForScore(mg.reward_bands, score);
      const day = todayCST();
      const prev = guest.gameRounds[gameId];
      const rounds = prev && prev.day === day ? prev.rounds : 0;
      const roundIndex = rounds + 1;
      guest.gameRounds[gameId] = { day, rounds: roundIndex };
      if (gameId === 'mg_breakfast') { guest.minigameDay = day; guest.minigameRounds = roundIndex; }
      const base = roundIndex <= mg.daily_rewarded_rounds ? band : 0;
      const hs = applyHotspot(base, content.minigames[gameId]?.hotspot as HotspotConfig | undefined, this.serverNow());
      let reward = hs.reward;
      guest.balance += reward;
      const best = Math.max(guest.gameBest[gameId] ?? 0, score);
      guest.gameBest[gameId] = best;
      if (gameId === 'mg_breakfast') guest.bestScore = Math.max(guest.bestScore, score);
      let questCompleted: string | undefined;
      if (gameId === 'mg_breakfast' && !guest.quests.includes('q_breakfast')) {
        const q = this.localCompleteQuest('q_breakfast');
        if (q) { reward += q.reward; questCompleted = 'q_breakfast'; }
      }
      if (gameId === 'mg_fishing' && !guest.quests.includes('q_fishing')) {
        const q = this.localCompleteQuest('q_fishing');
        if (q) { reward += q.reward; questCompleted = 'q_fishing'; }
      }
      if (gameId === 'mg_riddle' && !guest.quests.includes('q_riddle')) {
        const q = this.localCompleteQuest('q_riddle');
        if (q) { reward += q.reward; questCompleted = 'q_riddle'; }
      }
      let fishing: { catches: FishingRoundCatch[]; collection: { caught_count: number; total: number } } | null = null;
      if (gameId === 'mg_fishing') fishing = this.guestFishingCatches(steps);
      this.track('minigame_end', {
        game_id: gameId, score, grade, reward: hs.reward, base_reward: base,
        hotspot_applied: hs.applied, round_index_today: roundIndex,
      });
      void this.persistGuest();
      return {
        game_id: gameId, score, grade, reward, base_reward: base, hotspot_applied: hs.applied,
        hotspot_multiplier: content.minigames[gameId]?.hotspot?.multiplier ?? 1,
        best_score: best, rewarded_rounds_today: roundIndex, quest_completed: questCompleted,
        catches: fishing?.catches, collection: fishing?.collection,
      };
    },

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

    async readPoem(answers: number[]): Promise<{ correct: number; passed: boolean; stamp_granted: boolean; reward: number; wallet: { balance: number }; title_id?: string; quest_completed?: string }> {
      if (this.profile) {
        const res = await api.poem(answers);
        this.applyWallet(res.wallet.balance);
        if (res.wallet) this.applyWallet(res.wallet.balance);
        if (res.stamp_granted) this.applyStamp('stamp_tengwangge');
        if (res.title_id) this.applyTitle(res.title_id);
        if (res.quest_completed) this.applyQuest(res.quest_completed);
        return res;
      }
      const task = this.content!.landmark_tasks.find((t) => t.id === 'task_tengwangge_poem')!;
      let correct = 0;
      task.questions.forEach((q, i) => { if (answers[i] === q.answer_index) correct++; });
      const passed = correct >= task.pass_correct;
      const guest = this.guest!;
      guest.poemAttempts += 1;
      this.track('poem_attempt', { correct_count: correct, passed, attempt_no: guest.poemAttempts });
      if (!passed) return { correct, passed, stamp_granted: false, reward: 0, wallet: { balance: this.balance } };
      const gs = this.localGrantStamp(task.stamp_id, 'poem');
      return { correct, passed, stamp_granted: gs.granted, reward: gs.reward, wallet: gs.wallet, title_id: gs.title_id, quest_completed: gs.quest_completed };
    },

    async startMetro(from: string, to: string): Promise<{ rideId: string; durationS: number; subtitle: string; minSeconds: number; startedAt: number }> {
      if (this.profile) {
        const res = await api.metroStart(from, to);
        return { rideId: res.ride_id, durationS: res.duration_s, subtitle: res.subtitle, minSeconds: res.min_complete_after_s, startedAt: Date.now() };
      }
      const seg = this.content?.metro.rideable_segments.find((s) => s.from === from && s.to === to);
      return { rideId: 'guest-' + Math.random().toString(36).slice(2), durationS: seg?.duration_s ?? 30, subtitle: seg?.subtitle ?? '', minSeconds: 15, startedAt: Date.now() };
    },

    async completeMetro(rideId: string, from: string, to: string, startedAt: number): Promise<{ exit: { station_id: string; x: number; z: number }; reward: number; wallet: { balance: number }; quest_completed?: string }> {
      if (this.profile) {
        const res = await api.metroComplete(rideId);
        this.applyWallet(res.wallet.balance);
        if (res.quest_completed) this.applyQuest(res.quest_completed);
        return res;
      }
      if (Date.now() - startedAt < 15000) throw new Error('ride_too_short');
      const station = this.content!.metro.stations.find((s) => s.id === to)!;
      let reward = 0;
      let questCompleted: string | undefined;
      if (!this.quests.includes('q_metro')) {
        const q = this.localCompleteQuest('q_metro');
        if (q) { reward = q.reward; questCompleted = 'q_metro'; }
      }
      this.track('metro_ride_completed', { from_station: from, to_station: to, duration_ms: Date.now() - startedAt });
      return { exit: { station_id: to, x: station.pos.x, z: station.pos.z }, reward, wallet: { balance: this.balance }, quest_completed: questCompleted };
    },

    async attendFountain(): Promise<{ granted: boolean; reward: number; wallet: { balance: number }; stamp_granted: boolean; title_id?: string; quest_completed?: string }> {
      if (this.profile) {
        const res = await api.fountainAttend();
        this.applyWallet(res.wallet.balance);
        if (res.stamp_granted) this.applyStamp('stamp_qiushui');
        if (res.title_id) this.applyTitle(res.title_id);
        if (res.quest_completed) this.applyQuest(res.quest_completed);
        return res;
      }
      const guest = this.guest!;
      const day = todayCST();
      if (guest.fountainDate === day) return { granted: false, reward: 0, wallet: { balance: guest.balance }, stamp_granted: false };
      guest.fountainDate = day;
      guest.eventDates.fountain = day;
      let reward = this.content!.economy.fountain_daily.reward;
      guest.balance += reward;
      this.track('fountain_attended', { reward });
      const gs = this.localGrantStamp('stamp_qiushui', 'arrive');
      reward += gs.reward;
      return { granted: true, reward, wallet: { balance: guest.balance }, stamp_granted: gs.granted, title_id: gs.title_id, quest_completed: gs.quest_completed };
    },

    async attendEvent(eventId: string): Promise<{ granted: boolean; reward: number; wallet: { balance: number }; stamp_granted?: boolean }> {
      if (this.profile) {
        const res = await api.attendEvent(eventId);
        this.applyWallet(res.wallet.balance);
        if (res.stamp_granted) this.applyStamp('stamp_qiushui');
        if (res.title_id) this.applyTitle(res.title_id);
        if (res.quest_completed) this.applyQuest(res.quest_completed);
        return res;
      }
      const ev = this.content?.events.find((e) => e.id === eventId);
      if (!ev) throw new Error('活动不存在');
      const win = eventWindow(ev, this.serverNow());
      if (!win.active) throw new Error('event_not_active');
      const guest = this.guest!;
      const day = todayCST();
      if (guest.eventDates[eventId] === day) return { granted: false, reward: 0, wallet: { balance: guest.balance }, stamp_granted: false };
      guest.eventDates[eventId] = day;
      const reward = ev.reward;
      guest.balance += reward;
      this.track('event_attended', { event_id: eventId, reward });
      void this.persistGuest();
      return { granted: true, reward, wallet: { balance: guest.balance }, stamp_granted: false };
    },

    async checkinAlumni(uniformId: string): Promise<{ checked_in: boolean; duplicate: boolean; uniform_id: string; school_name: string; reward: number; wallet: { balance: number } }> {
      if (this.profile) {
        const res = await api.alumniCheckin(uniformId);
        this.applyWallet(res.wallet.balance);
        if (!res.duplicate) {
          if (!this.profile.alumni_checkins) this.profile.alumni_checkins = [];
          if (!this.profile.alumni_checkins.includes(uniformId)) this.profile.alumni_checkins.push(uniformId);
        }
        return res;
      }
      const content = this.content!;
      const guest = this.guest!;
      const uniform = content.uniforms.find((u) => u.id === uniformId);
      if (!uniform) throw new Error('校服不存在');
      if (guest.alumniCheckins.includes(uniformId)) {
        return { checked_in: true, duplicate: true, uniform_id: uniform.id, school_name: uniform.school_name, reward: 0, wallet: { balance: guest.balance } };
      }
      guest.alumniCheckins.push(uniformId);
      const reward = content.economy.alumni_checkin_reward ?? 0;
      guest.balance += reward;
      this.track('alumni_checkin', { uniform_id: uniformId, school_name: uniform.school_name, reward });
      void this.persistGuest();
      return { checked_in: true, duplicate: false, uniform_id: uniform.id, school_name: uniform.school_name, reward, wallet: { balance: guest.balance } };
    },

    async startCruise(fromDock: string, toDock: string): Promise<{ rideId: string; durationS: number; subtitle: string; audioId: string; minSeconds: number; startedAt: number }> {
      if (this.profile) {
        const res = await api.cruiseStart(fromDock, toDock);
        return { rideId: res.ride_id, durationS: res.duration_s, subtitle: res.subtitle, audioId: res.audio_id, minSeconds: res.min_complete_after_s, startedAt: Date.now() };
      }
      const cruise = this.content?.cruises?.find((c) => c.segments.some((s) => s.from === fromDock && s.to === toDock));
      const seg = cruise?.segments.find((s) => s.from === fromDock && s.to === toDock);
      if (!cruise || !seg) throw new Error('该码头之间暂无游船航线');
      return {
        rideId: 'guest-' + Math.random().toString(36).slice(2), durationS: seg.duration_s, subtitle: seg.subtitle,
        audioId: seg.audio_id, minSeconds: cruise.min_complete_after_s, startedAt: Date.now(),
      };
    },

    async completeCruise(rideId: string, fromDock: string, toDock: string, startedAt: number): Promise<{ completed: boolean; exit: { dock_id: string; name: string; x: number; z: number }; reward: number; daily_first: boolean; wallet: { balance: number } }> {
      if (this.profile) {
        const res = await api.cruiseComplete(rideId);
        this.applyWallet(res.wallet.balance);
        return res;
      }
      const cruise = this.content?.cruises?.find((c) => c.segments.some((s) => s.from === fromDock && s.to === toDock));
      const seg = cruise?.segments.find((s) => s.from === fromDock && s.to === toDock);
      const to = cruise?.docks.find((d) => d.id === toDock);
      if (!cruise || !seg || !to) throw new Error('航线配置缺失');
      if (Date.now() - startedAt < cruise.min_complete_after_s * 1000) throw new Error('ride_too_short');
      const guest = this.guest!;
      const day = todayCST();
      const dailyFirst = guest.eventDates.cruise !== day;
      let reward = 0;
      if (dailyFirst) {
        guest.eventDates.cruise = day;
        reward = cruise.daily_reward;
        guest.balance += reward;
      }
      this.track('cruise_completed', { cruise_id: cruise.id, from_dock: fromDock, to_dock: toDock, duration_ms: Date.now() - startedAt, reward, daily_first: dailyFirst });
      void this.persistGuest();
      return { completed: true, exit: { dock_id: to.id, name: to.name, x: to.pos.x, z: to.pos.z }, reward, daily_first: dailyFirst, wallet: { balance: guest.balance } };
    },

    async purchase(itemId: string): Promise<{ wallet: { balance: number }; save: { revision: number; state: SaveState } }> {
      const item = this.content!.shop.find((s) => s.item_id === itemId);
      if (!item) throw new Error('商品不存在');
      if (this.profile) {
        const res = await api.purchase(itemId);
        this.profile.wallet = res.wallet;
        this.profile.save = res.save;
        return res;
      }
      const guest = this.guest!;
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
        this.track('shop_purchase', { item_id: itemId, price: item.price });
      }
      await this.persistGuest();
      return { wallet: { balance: guest.balance }, save: { revision: guest.revision, state: guest.save } };
    },

    async payTeleport(poiId: string, x: number, z: number): Promise<{ cost: number; balance: number }> {
      const cost = this.content?.economy.teleport_cost ?? 10;
      if (this.profile) {
        const res = await api.teleport(poiId, x, z);
        this.applyWallet(res.wallet.balance);
        return { cost: res.cost, balance: res.wallet.balance };
      }
      const guest = this.guest;
      if (!guest || guest.balance < cost) throw new Error('insufficient_funds');
      guest.balance -= cost;
      await this.persistGuest();
      return { cost, balance: guest.balance };
    },

    guestProgressForMerge(): GuestProgress | undefined {
      if (!this.guest) return undefined;
      const guest = this.guest;
      return {
        balance: guest.balance, quests: guest.quests, stamps: guest.stamps, best_score: guest.bestScore,
        game_best: { ...(guest.gameBest ?? {}) },
        appearance: { ...(guest.save.appearance ?? DEFAULT_APPEARANCE) } as Record<string, string>,
        accessories: [...(guest.save.inventory.accessories ?? ['pack'])],
        discoveries: [...(guest.discoveries ?? [])],
        last_location: guest.save.lastLocation,
        fish_catches: { ...(guest.fishCatches ?? {}) },
      };
    },

    async register(payload: { username: string; password: string; nickname: string; inviteCode: string }): Promise<void> {
      const res = await api.register({
        username: payload.username, password: payload.password, nickname: payload.nickname,
        invite_code: payload.inviteCode || undefined,
        guest_token: this.guestToken || undefined,
        guest_progress: this.guestProgressForMerge(),
      });
      this.profile = res.profile;
      this.fishingCollection = null;
      this.toast('注册成功，居民证已发放', 'success');
    },

    async login(username: string, password: string): Promise<void> {
      const res = await api.login(username, password);
      this.profile = res.profile;
      this.fishingCollection = null;
      this.toast('欢迎回来，' + res.profile.resident.nickname, 'success');
    },

    async logout(): Promise<void> {
      try { await api.logout(); } catch { /* ignore */ }
      this.profile = null;
      this.fishingCollection = null;
      this.guest = this.defaultGuestState();
      await this.persistGuest();
      this.toast('已退出登录，当前为游客模式', 'info');
    },

    async reportPlayer(targetId: string, reason: string, detail: string): Promise<void> {
      await api.report(targetId, reason, detail);
      this.toast('举报已提交，城主会尽快处理', 'success');
    },
  },
});
