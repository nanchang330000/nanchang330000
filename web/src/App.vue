<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, toRaw, watch } from 'vue';
import { useSessionStore } from './stores/session';
import { waypointTarget } from './game/collision';
import type { Engine, MinimapState, PromptInfo, ScreenPeer } from './game/engine';
import type { PlayControlMode } from './game/touchInput';
import { nextTimeOfDay, normalizeTimeOfDay, TIME_OF_DAY_LABELS } from './game/timeOfDay';
import { attributionLabel } from './game/attribution';
import type { Cruise, CruiseDock, DignityZone, Station, TileBuilding } from './game/contentTypes';
import type { ChatScope, PresenceStatus } from './game/presence';
import MiniMap from './components/MiniMap.vue';
import MobileGuide from './components/MobileGuide.vue';
import TouchControls from './components/TouchControls.vue';
import SplashScreen from './components/SplashScreen.vue';
import MaintenanceScreen from './components/MaintenanceScreen.vue';
const MapPanel = defineAsyncComponent(() => import('./components/MapPanel.vue'));
const QuestPanel = defineAsyncComponent(() => import('./components/QuestPanel.vue'));
const PassportPanel = defineAsyncComponent(() => import('./components/PassportPanel.vue'));
const ResidentCardPanel = defineAsyncComponent(() => import('./components/ResidentCardPanel.vue'));
const SettingsPanel = defineAsyncComponent(() => import('./components/SettingsPanel.vue'));
const ShopPanel = defineAsyncComponent(() => import('./components/ShopPanel.vue'));
const ApartmentInterior = defineAsyncComponent(() => import('./components/ApartmentInterior.vue'));
const MinigamePanel = defineAsyncComponent(() => import('./components/MinigamePanel.vue'));
const StallPanel = defineAsyncComponent(() => import('./components/StallPanel.vue'));
const FishingPanel = defineAsyncComponent(() => import('./components/FishingPanel.vue'));
const RiddlePanel = defineAsyncComponent(() => import('./components/RiddlePanel.vue'));
const ItineraryPanel = defineAsyncComponent(() => import('./components/ItineraryPanel.vue'));
const JournalPanel = defineAsyncComponent(() => import('./components/JournalPanel.vue'));
const LeaderboardPanel = defineAsyncComponent(() => import('./components/LeaderboardPanel.vue'));
const CruiseOverlay = defineAsyncComponent(() => import('./components/CruiseOverlay.vue'));
const EventCalendarPanel = defineAsyncComponent(() => import('./components/EventCalendarPanel.vue'));
const MetroOverlay = defineAsyncComponent(() => import('./components/MetroOverlay.vue'));
const PoemPanel = defineAsyncComponent(() => import('./components/PoemPanel.vue'));
const AuthModal = defineAsyncComponent(() => import('./components/AuthModal.vue'));
const MailPanel = defineAsyncComponent(() => import('./components/MailPanel.vue'));
const SocialPanel = defineAsyncComponent(() => import('./components/SocialPanel.vue'));
const ChatPanel = defineAsyncComponent(() => import('./components/ChatPanel.vue'));
const CreatorPanel = defineAsyncComponent(() => import('./components/CreatorPanel.vue'));
import { api } from './api/client';
import { reportClientError, flush } from './analytics/track';
import { eventWindow, formatCountdown, formatEventCountdown, formatEventStartLabel, nextEventStart } from './game/events';
import { collectJournalSpots, journalProgress, journalReward, nearestUndiscovered } from './game/journal';
import { formatDistance, resolveTeleportTarget, stationDisplayName, type MapPoi } from './game/mapModel';
import { circleOverlaps } from './game/worldMath';
import { evaluateMeta } from './game/update';
import { unlockAudio } from './game/audio';
import { soundscapeStatus, startSoundscape, stopSoundscape, updateSoundscape } from './game/soundscape';

const store = useSessionStore();
const canvasEl = ref<HTMLCanvasElement | null>(null);
const engine = shallowRef<Engine | null>(null);
const webglSupported = ref(true);
const booted = ref(false);
const bootProgress = reactive({ loaded: 0, total: 9 });
const bootPercent = computed(() => {
  const total = bootProgress.total || 9;
  return 55 + 45 * Math.min(1, bootProgress.loaded / total);
});
const mobileForced = ref(false);
const viewportW = ref(typeof window !== 'undefined' ? window.innerWidth : 1280);
const viewportH = ref(typeof window !== 'undefined' ? window.innerHeight : 800);
const coarseMq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;
const touchQueryForced = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('touch') === '1';
const isCoarse = ref(touchQueryForced || !!coarseMq?.matches);
store.touchUi = isCoarse.value;
const mobileBlocked = computed(() => !mobileForced.value && isCoarse.value && viewportW.value < 900 && !touchQueryForced);
const isCompactDock = computed(() => isCoarse.value || viewportW.value <= 520 || viewportH.value <= 500);
const mobileMoreOpen = ref(false);
const desktopMoreOpen = ref(false);
const MINIMAP_PREF_KEY = 'nc_show_minimap';
const showMiniMap = ref(readShowMiniMap());
function readShowMiniMap(): boolean {
  try {
    const v = typeof window !== 'undefined' ? window.localStorage.getItem(MINIMAP_PREF_KEY) : null;
    return v !== '0';
  } catch { return true; }
}
function toggleMiniMap(): void {
  showMiniMap.value = !showMiniMap.value;
  try { window.localStorage.setItem(MINIMAP_PREF_KEY, showMiniMap.value ? '1' : '0'); } catch { /* ignore */ }
  store.toast(showMiniMap.value ? '已显示左上角小地图' : '已隐藏小地图（可在「更多」重新开启）', 'info');
}
const nowTick = ref(Date.now());
const reportReason = ref('nickname');
const reportDetail = ref('');
let tickTimer: ReturnType<typeof setInterval> | null = null;
let metaTimer: ReturnType<typeof setInterval> | null = null;
const announcedUpdateVersion = ref('');

const ui = reactive({
  panel: '' as string,
  payload: null as Record<string, unknown> | null,
  hudHidden: false,
  firstPerson: false,
  touring: false,
  controlMode: 'on_foot' as PlayControlMode,
  vehicleLightsOn: false,
  vehicleKind: 'ebike',
  prompt: null as PromptInfo | null,
  minimap: { x: 0, z: 0, yaw: 0 } as MinimapState,
  dignity: null as DignityZone | null,
  peers: [] as ScreenPeer[],
  presence: 'disabled' as PresenceStatus,
  eventHint: '',
  fountainActive: false,
  flagActive: false,
  fireworksActive: false,
  fireworksName: '秋水广场周末烟花',
  ferris: false,
  waypoint: null as { x: number; z: number; label: string } | null,
  peerMenuId: '' as string,
  chatUnread: 0,
  rideInvite: null as { id: string; fromId: string; nickname: string } | null,
  ride: null as { id: string; partnerId: string; partnerName: string; role: 'driver' | 'passenger' } | null,
});

const currentQuest = computed(() => {
  const list = [...(store.content?.quests ?? [])].sort((a, b) => a.order - b.order);
  return list.find((q) => !store.quests.includes(q.id)) ?? null;
});
const questDone = computed(() => (store.content?.quests ?? []).filter((q) => store.quests.includes(q.id)).length);
const questTotal = computed(() => (store.content?.quests ?? []).length);
const journalSpots = computed(() => (store.content ? collectJournalSpots(store.content, store.manifest ?? undefined) : []));
const journalSummary = computed(() => journalProgress(journalSpots.value, store.discoveries));
const journalNext = computed(() => nearestUndiscovered(journalSpots.value, store.discoveries, ui.minimap.x, ui.minimap.z));
const journalRewardValue = computed(() => (store.content ? journalReward(store.content) : 0));
const presenceLabel = computed(() => {
  switch (ui.presence) {
    case 'connected': return '同屏可见 · 在线';
    case 'connecting': return '同屏连接中…';
    case 'room_full': return '同屏人数已满';
    case 'banned': return '账号状态异常';
    case 'replaced': return '已在其他窗口连接';
    case 'disconnected': return '同屏已断开，重连中…';
    default: return store.isLoggedIn ? '同屏未开启' : '登录后可见其他居民';
  }
});
const presenceDot = computed(() => (ui.presence === 'connected' ? 'on' : ui.presence === 'connecting' ? 'wait' : ''));

const nav = computed(() => {
  if (!ui.waypoint || !ui.minimap.nav) return null;
  const n = ui.minimap.nav;
  return {
    label: ui.waypoint.label,
    dist: n.dist,
    angle: n.angle,
    maneuver: n.maneuver ?? 'straight',
    headline: n.headline ?? `沿方向前往 ${ui.waypoint.label}`,
    subline: n.subline ?? `${n.dist >= 1000 ? (n.dist / 1000).toFixed(1) + ' km' : Math.round(n.dist) + ' m'}`,
    offRoute: !!n.offRoute,
    routed: !!n.routed,
  };
});

const showUpdateBanner = computed(() => store.updateAvailable && !store.maintenance && !store.error);

function reloadPage(): void {
  window.location.reload();
}

function setWaypoint(x: number, z: number, label: string): void {
  const target = store.content ? waypointTarget(x, z, store.content.landmarks) : { x, z };
  ui.waypoint = { x: target.x, z: target.z, label };
  engine.value?.setWaypoint(target.x, target.z, label);
}
function clearWaypoint(): void {
  ui.waypoint = null;
  engine.value?.clearWaypoint();
}

function questTarget(questId: string): { x: number; z: number; name: string } | null {
  const c = store.content;
  if (!c) return null;
  const px = ui.minimap.x;
  const pz = ui.minimap.z;
  const nearest = <T,>(list: T[], at: (t: T) => { x: number; z: number }): T | null => {
    let best: T | null = null;
    let bd = Infinity;
    for (const item of list) {
      const p = at(item);
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d < bd) { bd = d; best = item; }
    }
    return best;
  };
  if (questId === 'q_breakfast') {
    const stall = nearest(c.early_stalls, (t) => t.pos);
    return stall ? { x: stall.pos.x, z: stall.pos.z, name: stall.name } : null;
  }
  if (questId === 'q_metro') {
    const st = nearest(c.metro.stations.filter((x) => x.rideable), (t) => t.pos);
    return st ? { x: st.pos.x, z: st.pos.z, name: stationDisplayName(st.name) } : null;
  }
  if (questId === 'q_riddle') {
    const spots = c.riddle_spots ?? [];
    if (!spots.length) return null;
    const spot = nearest(spots, (s) => s.pos)!;
    return { x: spot.pos.x, z: spot.pos.z + 5, name: spot.name };
  }
  if (questId === 'q_fishing') {
    const spots = c.fishing_spots ?? [];
    if (!spots.length) return null;
    const spot = nearest(spots, (s) => s.pos)!;
    const lx = spot.pos.x - Math.sin(spot.yaw ?? 0) * 5;
    const lz = spot.pos.z - Math.cos(spot.yaw ?? 0) * 5;
    return { x: lx, z: lz, name: spot.name };
  }
  if (questId === 'q_first_stamp') {
    const lm = c.landmarks.find((l) => l.id === 'lm_tengwangge');
    return lm ? { x: lm.pos.x, z: lm.pos.z, name: lm.name } : null;
  }
  return null;
}

function guideToQuest(questId: string, closeAfter = false): void {
  if (questId === 'q_downstairs') {
    store.toast(store.touchUi ? '就在楼下：点右下角「叫车」，靠近后点「跨上」上车' : '就在楼下：按 V 呼叫共享电单车，再按 E 上车', 'info');
    if (closeAfter) closePanel();
    return;
  }
  const t = questTarget(questId);
  if (!t) {
    store.toast('跟着场景里的光圈走，留意 HUD 提示', 'info');
    return;
  }
  setWaypoint(t.x, t.z, t.name);
  const d = Math.hypot(t.x - ui.minimap.x, t.z - ui.minimap.z);
  const dist = d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
  const fare = store.content?.economy.teleport_cost ?? 10;
  const tip = d > 600
    ? (store.touchUi ? `，点「叫车」骑电单车更快（或在地图花 ${fare} 洪城币传送）` : `，按 V 骑电单车更快（或按 M 花 ${fare} 洪城币传送）`)
    : '';
  store.toast(`带路：${t.name} · ${dist}${tip}`, 'info');
  if (closeAfter) closePanel();
}

function onMapWaypoint(t: { x: number; z: number; name: string }): void {
  closePanel();
  setWaypoint(t.x, t.z, t.name);
  store.toast('已设为带路目标：' + t.name, 'info');
}
function onJournalWaypoint(t: { x: number; z: number; name: string }): void {
  closePanel();
  setWaypoint(t.x, t.z, t.name);
  store.toast('带路：' + t.name, 'info');
}
function guideToJournal(): void {
  const next = journalNext.value;
  if (!next) {
    store.toast(`洪城手记 ${journalSummary.value.total} 处已全部收录`, 'info');
    return;
  }
  setWaypoint(next.spot.x, next.spot.z, next.spot.name);
  const d = Math.hypot(next.spot.x - ui.minimap.x, next.spot.z - ui.minimap.z);
  store.toast(`带路：${next.spot.name} · ${formatDistance(d)}`, 'info');
}
function onCalendarWaypoint(t: { x: number; z: number; name: string }): void {
  closePanel();
  setWaypoint(t.x, t.z, t.name);
  store.toast('带路：' + t.name, 'info');
}
const nextEvent = computed(() => {
  const c = store.content;
  if (!c) return null;
  const now = new Date(nowTick.value + store.serverOffsetMs);
  let best: { name: string; active: boolean; ms: number; endsInMs: number; startLabel: string } | null = null;
  for (const ev of c.events) {
    const win = nextEventStart(ev, now);
    const cand = { name: ev.name, active: win.active, ms: win.startsInMs, endsInMs: win.endsInMs, startLabel: formatEventStartLabel(win.startsAt, now) };
    if (!best || (cand.active && !best.active) || (cand.active === best.active && cand.ms < best.ms)) best = cand;
  }
  return best;
});
const infoPayload = computed(() => {
  const p = (ui.payload ?? {}) as Record<string, any>;
  return {
    title: p.title as string | undefined, subtitle: p.subtitle as string | undefined, body: p.body as string | undefined,
    tags: p.tags as string[] | undefined, event: p.event as string | undefined,
    targetId: p.targetId as string | undefined, targetNickname: p.targetNickname as string | undefined,
    zoneId: p.zoneId as string | undefined, station: p.station as Station | undefined,
    stallName: p.stall?.name as string | undefined,
    stallVoiceId: p.stall?.voice_id as string | undefined,
    marketName: p.market?.name as string | undefined,
    marketVoiceId: p.market?.voice_id as string | undefined,
    landmarkName: (p.landmark?.name as string | undefined) ?? '史料卡片',
    spot: p.spot as { name?: string; id?: string } | undefined,
    apartment: p.apartment as { id: string; name: string; style?: string; tagline?: string } | undefined,
    dock: p.dock as CruiseDock | undefined,
    cruise: p.cruise as Cruise | undefined,
  };
});
const currentApartment = computed(() => infoPayload.value.apartment ?? store.content?.apartments?.[0] ?? { id: 'apt_1802', name: '江景公寓 1802 室' });
const cruisePayload = computed(() => {
  const { dock, cruise } = infoPayload.value;
  return dock && cruise ? { dock, cruise } : null;
});
const metroStation = computed(() => infoPayload.value.station ?? null);
const dignityCards = computed(() => (store.content?.dignity_content ?? []).filter((d) => d.zone_id === infoPayload.value.zoneId));
const eventCountdown = computed(() => {
  const ev = store.content?.events.find((e) => e.kind === 'fountain');
  if (!ev) return '';
  const win = eventWindow(ev, new Date(nowTick.value + store.serverOffsetMs));
  if (win.active) return `喷泉进行中 · 还剩 ${formatCountdown(win.endsInMs)}`;
  if (win.dayMatches && win.startsInMs > 0) return `距 19:30 喷泉 ${formatCountdown(win.startsInMs)}`;
  return '每日 19:30 至 19:40';
});

function checkWebGL2(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch { return false; }
}

let gestureSeen = false;
function soundOptions(): { music: boolean; ambient: boolean } {
  const st = store.saveState?.settings;
  return { music: st?.music !== false, ambient: st?.ambient !== false };
}
function syncSoundscape(): void {
  if (!gestureSeen || !booted.value || mobileBlocked.value || !webglSupported.value) return;
  const opts = soundOptions();
  if (opts.music || opts.ambient) startSoundscape(opts);
  else updateSoundscape(opts);
}
function onFirstGesture(): void {
  if (gestureSeen) return;
  gestureSeen = true;
  syncSoundscape();
}

function openPanel(panel: string, payload?: unknown): void {
  mobileMoreOpen.value = false;
  desktopMoreOpen.value = false;
  ui.payload = (payload as Record<string, unknown>) ?? null;
  ui.panel = panel;
  if (panel === 'chat') ui.chatUnread = 0;
}
function closePanel(): void {
  ui.panel = '';
  ui.payload = null;
}

watch(() => ui.panel, (p) => {
  engine.value?.setPanelOpen(!!p);
  engine.value?.setPresenceSuspended(p === 'metro');
});

watch(() => store.saveState?.settings.quality, (q) => {
  if (q && engine.value) engine.value.setQuality(String(q));
});
watch(() => store.saveState?.settings.timeOfDay, (tod) => {
  if (engine.value) engine.value.setTimeOfDay(normalizeTimeOfDay(tod));
});
watch(() => [store.saveState?.settings.music, store.saveState?.settings.ambient, booted.value] as const, () => {
  syncSoundscape();
});

function onMetroArrived(exit: { x: number; z: number }): void {
  engine.value?.teleportTo(exit.x, exit.z);
}

const teleportTileBuildings = new Map<string, TileBuilding[]>();
const teleporting = ref(false);
const teleportFlashKey = ref(0);
const teleportFlashKind = ref<'charge' | 'arrival'>('charge');

async function onMapTeleport(poi: MapPoi): Promise<void> {
  const eng = engine.value;
  const manifest = store.manifest ? toRaw(store.manifest) : null;
  const content = store.content ? toRaw(store.content) : null;
  if (!eng || !manifest || !content) {
    store.toast('地图尚未加载完成，请稍后再试', 'warn');
    return;
  }
  if (teleporting.value) return;
  const cost = content.economy.teleport_cost ?? 10;
  if (store.balance < cost) {
    store.toast(`洪城币不足，传送每次需 ${cost} 洪城币（去过早摊或盖章可赚取）`, 'warn');
    return;
  }
  teleporting.value = true;
  try {
    const player = { x: ui.minimap.x, z: ui.minimap.z };
    const isBlocked = (x: number, z: number, r: number): boolean => {
      if (!eng.isSpotClear(x, z, r)) return true;
      for (const list of teleportTileBuildings.values()) {
        if (circleOverlaps(x, z, r, list, 0.13)) return true;
      }
      return false;
    };
    let target = resolveTeleportTarget(poi, { manifest, content, player, isBlocked });
    // Building footprints from unloaded tiles only exist in the tile JSON; fetch the landing tile and re-resolve if needed.
    for (let attempt = 0; attempt < 4; attempt++) {
      const col = Math.floor(target.x / manifest.tile_size_m);
      const row = Math.floor(target.z / manifest.tile_size_m);
      const meta = manifest.tiles.find((t) => t.col === col && t.row === row);
      if (!meta || teleportTileBuildings.has(meta.id)) break;
      try {
        const wv = encodeURIComponent(manifest.world_version || 'dev');
        const res = await fetch(`${import.meta.env.BASE_URL}world/${meta.file}?v=${wv}`, { cache: 'force-cache' });
        if (!res.ok) break;
        const doc = (await res.json()) as { buildings?: TileBuilding[] };
        teleportTileBuildings.set(meta.id, doc.buildings ?? []);
      } catch {
        break;
      }
      target = resolveTeleportTarget(poi, { manifest, content, player, isBlocked });
    }
    const paid = await store.payTeleport(poi.id, target.x, target.z);
    clearWaypoint();
    eng.teleportSkillTo(target.x, target.z);
    closePanel();
    store.toast(`已传送至 ${poi.name}（花费 ${paid.cost} 洪城币）`, 'success');
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (msg.includes('insufficient')) store.toast(`洪城币不足，传送每次需 ${cost} 洪城币（去过早摊或盖章可赚取）`, 'warn');
    else store.toast(msg || '传送失败，请稍后再试', 'warn');
  } finally {
    teleporting.value = false;
  }
}

const activePeerMenu = computed(() => (ui.peerMenuId ? ui.peers.find((p) => p.id === ui.peerMenuId) ?? null : null));
function openPeerMenu(peer: ScreenPeer): void {
  if (peer.id === store.profile?.account.id) return;
  ui.peerMenuId = ui.peerMenuId === peer.id ? '' : peer.id;
}
async function quickAddFriend(peer: ScreenPeer): Promise<void> {
  ui.peerMenuId = '';
  if (!store.isLoggedIn) { store.toast('登录后才能添加好友', 'info'); openPanel('auth'); return; }
  try {
    const res = await api.sendFriendRequestById(peer.id);
    store.toast(res.status === 'accepted' ? `已与 ${peer.nickname} 成为好友` : `已向 ${peer.nickname} 发送好友申请`, 'success');
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '发送申请失败', 'warn');
  }
}
async function quickInviteRide(peer: ScreenPeer): Promise<void> {
  ui.peerMenuId = '';
  if (!store.isLoggedIn) { store.toast('登录后才能邀请同乘', 'info'); openPanel('auth'); return; }
  try {
    await api.inviteRide(peer.id);
    store.toast(`已向 ${peer.nickname} 发出同乘邀请`, 'success');
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '邀请失败（需先成为好友）', 'warn');
  }
}
function openReport(peer: ScreenPeer): void {
  ui.peerMenuId = '';
  if (!store.isLoggedIn) { store.toast('登录后才能举报其他居民', 'info'); return; }
  if (peer.id === store.profile?.account.id) return;
  reportReason.value = 'nickname';
  reportDetail.value = '';
  openPanel('report', { targetId: peer.id, targetNickname: peer.nickname });
}

async function submitReport(): Promise<void> {
  const p = infoPayload.value;
  if (!p.targetId) return;
  try {
    await store.reportPlayer(p.targetId, reportReason.value, reportDetail.value);
    closePanel();
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '举报失败', 'warn');
  }
}

function cycleTimeOfDay(): void {
  const next = nextTimeOfDay(normalizeTimeOfDay(store.saveState?.settings.timeOfDay));
  store.updateSave((s) => { s.settings = { ...s.settings, timeOfDay: next }; });
  engine.value?.setTimeOfDay(next);
  store.toast(`时段已切换：${TIME_OF_DAY_LABELS[next]}`, 'info');
}
function toggleCameraView(): void {
  if (!engine.value) return;
  const fp = engine.value.toggleFirstPerson();
  ui.firstPerson = fp;
  store.toast(fp ? (store.touchUi ? '已切换：第一人称视角' : '已切换：第一人称视角（按 K 返回）') : '已切换：第三人称视角', 'info');
}
function toggleAerialTour(): void {
  if (!engine.value) return;
  const on = engine.value.toggleTour();
  ui.touring = on;
  store.toast(on ? (store.touchUi ? '洪城巡游已开启（点「退出巡游」结束）' : '洪城巡游已开启（移动或按 U/Esc 退出）') : '已退出洪城巡游', 'info');
}
const currentTod = computed(() => normalizeTimeOfDay(store.saveState?.settings.timeOfDay));

const PANEL_HOTKEYS: Record<string, string> = {
  KeyM: 'map', KeyJ: 'quests', KeyB: 'journal', KeyP: 'passport', KeyC: 'resident',
  KeyG: 'shop', KeyL: 'leaderboard', KeyN: 'mail', KeyF: 'social', KeyT: 'creator',
};
const SWITCHABLE_PANELS = new Set([
  'map', 'quests', 'journal', 'passport', 'resident', 'shop', 'leaderboard', 'mail', 'social', 'creator', 'calendar', 'itinerary', 'settings', 'auth', 'dignity',
]);

function onKeyDownGlobal(e: KeyboardEvent): void {
  const target = e.target as HTMLElement | null;
  if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
  // Panel hotkeys toggle the open panel closed (press M again to close the map) and
  // switch directly between standard panels instead of being swallowed by the open one.
  const hotPanel = PANEL_HOTKEYS[e.code];
  if (hotPanel) {
    if (e.repeat) return;
    if (ui.panel === hotPanel) {
      e.preventDefault();
      closePanel();
      return;
    }
    if (!ui.panel || SWITCHABLE_PANELS.has(ui.panel)) {
      e.preventDefault();
      openPanel(hotPanel);
      return;
    }
    return;
  }
  if (e.code === 'KeyO' && !ui.panel && engine.value) {
    cycleTimeOfDay();
    return;
  }
  if (e.code === 'KeyK' && !ui.panel && engine.value) {
    toggleCameraView();
    return;
  }
  if (e.code === 'KeyU' && !ui.panel && engine.value) {
    toggleAerialTour();
    return;
  }
  if (e.code === 'KeyH' && !ui.panel && booted.value) {
    ui.hudHidden = !ui.hudHidden;
    store.toast(ui.hudHidden ? '已隐藏界面（按 H 恢复）' : '已恢复界面', 'info');
    return;
  }
  if (e.code === 'Escape' && desktopMoreOpen.value && !ui.panel) {
    e.preventDefault();
    e.stopImmediatePropagation();
    desktopMoreOpen.value = false;
    return;
  }
  if (e.code === 'Escape' && ui.touring && engine.value) {
    e.preventDefault();
    e.stopImmediatePropagation();
    engine.value.stopTour();
    ui.touring = false;
    return;
  }
  if (e.code !== 'Escape' || !ui.panel) return;
  // minigame and metro handle their own Esc; panels close here
  if (ui.panel === 'minigame' || ui.panel === 'fishing' || ui.panel === 'riddle' || ui.panel === 'metro') return;
  // Stop propagation so engine.ts does not see inputEnabled=true and immediately reopen settings.
  e.preventDefault();
  e.stopImmediatePropagation();
  closePanel();
}

function onWindowError(ev: ErrorEvent): void {
  reportClientError(ev.message || 'window error', ev.error?.stack ?? `${ev.filename}:${ev.lineno}`, store.meta?.app_build ?? 'dev', store.manifest?.world_version ?? 'dev', true);
}
function onUnhandledRejection(ev: PromiseRejectionEvent): void {
  const reason = ev.reason;
  reportClientError(reason instanceof Error ? reason.message : String(reason), reason instanceof Error ? reason.stack ?? '' : '', store.meta?.app_build ?? 'dev', store.manifest?.world_version ?? 'dev', false);
}

function handleSocial(kind: string, data: Record<string, unknown>): void {
  const nickname = String(data.nickname || '好友');
  const inviteId = String(data.invite_id || '');
  if (kind === 'dm') {
    store.toast(`收到 ${nickname} 的私信，${store.touchUi ? '点「更多 → 社交」查看' : '按 F 查看'}`, 'info');
  } else if (kind === 'friend_request') {
    store.toast(`${nickname} 想加你为好友，${store.touchUi ? '点「更多 → 社交」查看' : '按 F 查看'}`, 'info');
  } else if (kind === 'friend_accepted') {
    store.toast(`${nickname} 已接受你的好友申请`, 'success');
  } else if (kind === 'ride_invite') {
    ui.rideInvite = { id: inviteId, fromId: String(data.from || ''), nickname };
    store.toast(`${nickname} 邀请你同乘一辆车`, 'info');
  } else if (kind === 'ride_accepted') {
    ui.ride = { id: inviteId, partnerId: String(data.from || ''), partnerName: nickname, role: 'driver' };
    store.toast(`${nickname} 接受了同乘邀请，已坐上车后座`, 'success');
  } else if (kind === 'ride_declined') {
    store.toast(`${nickname} 婉拒了同乘邀请`, 'info');
  } else if (kind === 'ride_ended' && ui.ride?.id === inviteId) {
    engine.value?.stopRiding();
    ui.ride = null;
    store.toast(`${nickname} 结束了同乘`, 'info');
  }
}

function handleChatSend(scope: ChatScope, body: string): void {
  const ok = engine.value?.sendChat(scope, body) ?? false;
  if (!ok) {
    store.toast('实时连接未就绪，请稍后再试', 'warn');
    return;
  }
  store.track('chat_sent', { scope });
}

async function acceptRideInvite(): Promise<void> {
  const inv = ui.rideInvite;
  if (!inv) return;
  try {
    const res = await api.respondRide(inv.id, true);
    engine.value?.startRidingWith(inv.fromId, res.driver?.x, res.driver?.z);
    ui.ride = { id: inv.id, partnerId: inv.fromId, partnerName: inv.nickname, role: 'passenger' };
    ui.rideInvite = null;
    store.toast(`已同乘 ${inv.nickname} 的车，正在跟随`, 'success');
  } catch (e) {
    ui.rideInvite = null;
    store.toast(e instanceof Error ? e.message : '同乘失败', 'warn');
  }
}

async function respondRideInvite(accept: boolean): Promise<void> {
  const inv = ui.rideInvite;
  if (!inv) return;
  ui.rideInvite = null;
  try {
    await api.respondRide(inv.id, accept);
    if (accept) engine.value?.startRidingWith(inv.fromId);
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '操作失败', 'warn');
  }
}

async function endRide(): Promise<void> {
  const r = ui.ride;
  if (!r) return;
  try { await api.endRide(r.id); } catch { /* local stop still applies */ }
  engine.value?.stopRiding();
  ui.ride = null;
  store.toast('已结束同乘', 'info');
}

async function startEngine(): Promise<void> {
  if (store.maintenance || engine.value || !canvasEl.value || !store.manifest || !store.content) return;
  bootProgress.loaded = 0;
  bootProgress.total = 9;
  const { Engine: EngineCtor } = await import('./game/engine');
  if (store.maintenance || engine.value || !canvasEl.value || !store.manifest || !store.content) return;
  // Pinia state is deeply reactive; unwrap once so geometry/physics loops never run through proxies.
  let peersScreenKey = '';
  const eng = new EngineCtor(canvasEl.value, toRaw(store.manifest), toRaw(store.content), {
    onOpenPanel: (panel, payload) => openPanel(panel, payload),
    onPrompt: (info) => { ui.prompt = info; },
    onMinimap: (s) => { ui.minimap = s; },
    onDignity: (zone) => { ui.dignity = zone; },
    onPeersScreen: (peers) => {
      const key = peers.map((p) => `${p.id}:${p.nickname}:${p.sx}:${p.sy}:${p.distance}`).join('|');
      if (key === peersScreenKey) return;
      peersScreenKey = key;
      ui.peers = peers;
    },
    onPresenceStatus: (status) => { ui.presence = status; },
    onEventHint: (text) => { ui.eventHint = text ?? ''; },
    onFountainWindow: (active) => { ui.fountainActive = active; },
    onFlagWindow: (active) => { ui.flagActive = active; },
    onFireworksWindow: (active, name) => { ui.fireworksActive = active; if (name) ui.fireworksName = name; },
    onFerris: (active) => { ui.ferris = active; },
    onBootProgress: (loaded, total) => {
      bootProgress.loaded = loaded;
      bootProgress.total = total || 9;
    },
    onBootReady: (loadMs) => {
      booted.value = true;
      store.track('boot_ready', { load_ms: loadMs, quality: 'auto', tiles_loaded: bootProgress.total });
    },
    onLocation: (loc) => { store.rememberLocation(loc.x, loc.z, loc.yaw); },
    onTourChange: (active) => { ui.touring = active; },
    onControlMode: (mode) => { ui.controlMode = mode; },
    onVehicleState: (s) => { ui.vehicleLightsOn = s.lightsOn; ui.vehicleKind = s.kind; },
    onTeleportFlash: (kind) => {
      teleportFlashKind.value = kind;
      teleportFlashKey.value = Date.now();
    },
    onWaypointReached: (label) => {
      ui.waypoint = null;
      store.toast('已到达 ' + label, 'success');
    },
    onSocial: (kind, data) => handleSocial(kind, data),
    onChat: (msg) => {
      store.pushChatMessage(msg);
      if (ui.panel !== 'chat' && msg.from !== store.profile?.account.id) ui.chatUnread = Math.min(99, ui.chatUnread + 1);
    },
    onChatError: (code, message) => {
      store.setChatError(code, message);
      store.toast(message || '消息发送失败', 'warn');
    },
    onWorldEvent: (kind, phase, durationS) => {
      if (kind === 'fireworks') {
        engine.value?.previewFireworks(durationS || 10);
        store.toast(phase || '城主点亮了赣江两岸的烟花', 'success');
      } else if (phase) {
        store.toast(phase, 'info');
      }
    },
  }, store.savedLocation);
  engine.value = eng;
  // Automation seam for scripts/ui_smoke.py and manual debugging.
  (window as unknown as { __nc?: unknown }).__nc = {
    openPanel,
    teleportTo: (x: number, z: number) => eng.teleportTo(x, z),
    teleportSkillTo: (x: number, z: number) => eng.teleportSkillTo(x, z),
    setView: (yaw: number, pitch?: number, dist?: number) => eng.setView(yaw, pitch, dist),
    setTimeOfDay: (tod: 'day' | 'dusk' | 'night') => {
      store.updateSave((s) => { s.settings = { ...s.settings, timeOfDay: tod }; });
      eng.setTimeOfDay(tod);
    },
    setFirstPerson: (flag: boolean) => { ui.firstPerson = flag; eng.setFirstPerson(flag); },
    startTour: () => { ui.touring = true; eng.startTour(); },
    setTourPhase: (t: number) => { ui.touring = true; eng.setTourPhase(t); },
    stopTour: () => { ui.touring = false; eng.stopTour(); },
    callVehicle: () => eng.toggleVehicle(),
    previewFireworks: (seconds?: number) => eng.previewFireworks(seconds ?? 8),
    getLocation: () => eng.getPlayerLocation(),
    getView: () => eng.getView(),
    getSoundscape: () => soundscapeStatus(),
    getControlMode: () => eng.getControlMode(),
    getVehicleState: () => eng.getVehicleState(),
    getInventoryStats: () => eng.getInventoryStats(),
    isNearVehicle: () => eng.isNearVehicle(),
    isTouchUi: () => isCoarse.value,
  };
  eng.setQuality(String(store.saveState?.settings.quality ?? 'auto'));
  eng.setTimeOfDay(normalizeTimeOfDay(store.saveState?.settings.timeOfDay));
  eng.start();
  if (ui.panel) eng.setPanelOpen(true);
}

watch(mobileBlocked, async (blocked) => {
  if (!blocked && store.ready && webglSupported.value && !store.maintenance) {
    await nextTick();
    await startEngine();
  }
});

watch(() => store.maintenance, (on, was) => {
  if (on) {
    if (engine.value) {
      engine.value.dispose();
      engine.value = null;
    }
    stopSoundscape();
    booted.value = false;
    return;
  }
  if (was) window.location.reload();
});

watch(() => store.updateAvailable, (on) => {
  if (!on || store.maintenance || !store.latestMeta) return;
  const next = store.latestMeta;
  const version = `${next.app_build}|${next.world_version}|${next.content_version ?? ''}`;
  if (announcedUpdateVersion.value === version) return;
  announcedUpdateVersion.value = version;
  store.track('update_prompt_shown', {
    app_build: store.meta?.app_build ?? '',
    world_version: store.meta?.world_version ?? '',
    content_version: store.meta?.content_version ?? '',
    latest_app_build: next.app_build,
    latest_world_version: next.world_version,
    latest_content_version: next.content_version ?? '',
    changed: store.meta ? evaluateMeta(store.meta, next).changed : [],
  });
});

function startMetaPoll(): void {
  if (metaTimer) return;
  metaTimer = setInterval(() => {
    if (document.hidden) return;
    void store.refreshMeta();
  }, 60_000);
}

onMounted(async () => {
  window.addEventListener('error', onWindowError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);
  window.addEventListener('keydown', onKeyDownGlobal);
  window.addEventListener('pagehide', handleUnload);
  window.addEventListener('pointerdown', unlockAudio, { once: true });
  window.addEventListener('pointerdown', onFirstGesture);
  window.addEventListener('keydown', onFirstGesture);
  window.addEventListener('resize', onViewportResize);
  coarseMq?.addEventListener?.('change', onCoarseChange);
  window.addEventListener('beforeunload', handleUnload);
  tickTimer = setInterval(() => { nowTick.value = Date.now(); }, 1000);
  await store.init();
  startMetaPoll();
  if (store.error || store.maintenance) return;
  webglSupported.value = checkWebGL2();
  if (!webglSupported.value) return;
  await nextTick();
  if (mobileBlocked.value) return;
  await startEngine();
});

onBeforeUnmount(() => {
  window.removeEventListener('error', onWindowError);
  window.removeEventListener('unhandledrejection', onUnhandledRejection);
  window.removeEventListener('keydown', onKeyDownGlobal);
  window.removeEventListener('pagehide', handleUnload);
  window.removeEventListener('resize', onViewportResize);
  coarseMq?.removeEventListener?.('change', onCoarseChange);
  window.removeEventListener('pointerdown', unlockAudio);
  window.removeEventListener('pointerdown', onFirstGesture);
  window.removeEventListener('keydown', onFirstGesture);
  window.removeEventListener('beforeunload', handleUnload);
  stopSoundscape();
  if (tickTimer) clearInterval(tickTimer);
  if (metaTimer) { clearInterval(metaTimer); metaTimer = null; }
  engine.value?.dispose();
  engine.value = null;
  void flush();
});

function handleUnload(): void {
  void store.persistLocationNow();
  void flush();
}
function onViewportResize(): void {
  viewportW.value = window.innerWidth;
  viewportH.value = window.innerHeight;
}
function onCoarseChange(ev: MediaQueryListEvent): void {
  isCoarse.value = touchQueryForced || ev.matches;
  store.touchUi = isCoarse.value;
}
function stopAerialTourFromTouch(): void {
  if (!engine.value) return;
  engine.value.stopTour();
  ui.touring = false;
}
</script>

<template>
  <MaintenanceScreen v-if="store.maintenance" :last-checked-at="store.lastMetaCheckAt" />

  <SplashScreen v-else-if="store.error" variant="error" :error="store.error" />

  <SplashScreen v-else-if="!store.ready" variant="loading" :step="store.loadStep" :progress="store.loadProgress" />

  <div v-else-if="!webglSupported" class="fade-screen fallback-screen">
    <div class="fallback-card">
      <div class="fallback-kicker"><i></i> 网上南昌 · NANCHANG ONLINE</div>
      <h1 style="font-family: var(--serif); font-size: 30px; margin: 0 0 6px">当前浏览器不支持 WebGL2</h1>
      <p>3D 城市无法启动。请使用最近两个大版本的 Chrome、Edge 或 Safari 在电脑上打开。你仍可以查看居民证信息。</p>
      <div class="kv" style="margin: 14px 0 12px">
        <span class="k">昵称</span><span>{{ store.nickname }}</span>
        <span class="k">居民号</span><span class="mono">{{ store.residentNo }}</span>
        <span class="k">称号</span><span>{{ store.titleName }}</span>
        <span class="k">印章</span><span>{{ store.stamps.length }} 枚</span>
      </div>
      <p class="hint">{{ attributionLabel(store.content) }}</p>
    </div>
  </div>

  <div v-else-if="mobileBlocked" class="mobile-guide-screen">
    <MobileGuide @continue="mobileForced = true" @open-panel="(p: string) => openPanel(p)" />
    <PassportPanel v-if="ui.panel === 'passport'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
    <ResidentCardPanel v-if="ui.panel === 'resident'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
    <LeaderboardPanel v-if="ui.panel === 'leaderboard'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
    <ItineraryPanel v-if="ui.panel === 'itinerary'" @close="closePanel" @waypoint="onCalendarWaypoint" />
    <JournalPanel v-if="ui.panel === 'journal'" :player="store.content?.apartments[0]?.spawn" @close="closePanel" @waypoint="onJournalWaypoint" />
    <AuthModal v-if="ui.panel === 'auth'" @close="closePanel" />
  </div>

  <template v-else>
    <canvas ref="canvasEl" class="scene-canvas" />
    <div
      v-if="teleportFlashKey"
      :key="teleportFlashKey"
      class="teleport-flash"
      :class="{ 'is-charge': teleportFlashKind === 'charge' }"
      aria-hidden="true"
      @animationend="teleportFlashKey = 0"
    />

    <SplashScreen v-if="!booted" variant="booting" :progress="bootPercent" :tiles="bootProgress" />

    <div v-if="booted" class="hud" :class="{ 'hidden-hud': ui.hudHidden, 'touch-hud': isCoarse }">
      <TouchControls
        v-if="isCoarse"
        :engine="engine"
        :mode="ui.panel ? 'blocked' : ui.controlMode"
        :prompt="ui.prompt"
        :first-person="ui.firstPerson"
        :dignity-active="!!ui.dignity"
        :touring="ui.touring"
        :vehicle-lights-on="ui.vehicleLightsOn"
        :vehicle-kind="ui.vehicleKind"
        @toggle-view="toggleCameraView"
        @stop-tour="stopAerialTourFromTouch"
      />
      <!-- top-left brand + minimap -->
      <div class="hud-topleft">
        <div class="brand-lockup">
          <span class="brand-seal">昌</span>
          <div>
            <div class="brand-cn">网上南昌</div>
            <div class="brand-en">NANCHANG ONLINE</div>
          </div>
        </div>
        <div
          v-if="!isCoarse || showMiniMap"
          class="minimap-wrap"
          role="button"
          tabindex="0"
          title="打开南昌探索地图（M）"
          aria-label="打开南昌探索地图"
          @click="openPanel('map')"
          @keydown.enter="openPanel('map')"
        >
          <MiniMap
            v-if="store.manifest && store.content"
            :manifest="store.manifest"
            :content="store.content"
            :player="ui.minimap"
            :waypoint="ui.waypoint"
            :route="ui.minimap.route"
            :size="isCoarse ? 104 : 162"
            :zoom="isCoarse ? 2.6 : 2.55"
            :follow-player="true"
            :mini-square="true"
          />
          <span class="compass">N</span>
        </div>
        <div v-if="!isCompactDock && (ui.touring || ui.firstPerson || ui.controlMode === 'in_vehicle')" class="hud-quickbar">
          <button v-if="ui.touring" class="quick-pill active" type="button" title="退出洪城巡游（快捷键 U / Esc）" @click="toggleAerialTour()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 9l8 6 8-6-8-6Z"/><path d="m4 15 8 6 8-6"/></svg>
            <span>退出巡游</span>
            <kbd>Esc</kbd>
          </button>
          <button v-if="ui.firstPerson && !ui.touring" class="quick-pill active" type="button" title="切回第三人称（快捷键 K）" @click="toggleCameraView()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.6"/></svg>
            <span>第一人称</span>
            <kbd>K</kbd>
          </button>
          <template v-if="ui.controlMode === 'in_vehicle' && !ui.touring">
            <button class="quick-pill" type="button" :class="{ active: ui.vehicleLightsOn }" title="开关车灯（快捷键 X）" @click="engine?.toggleVehicleLights()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.2 1.1 2V16h5v-.2c0-.8.5-1.5 1.1-2A6 6 0 0 0 12 3Z"/></svg>
              <span>车灯</span>
              <kbd>X</kbd>
            </button>
            <button class="quick-pill" type="button" :title="ui.vehicleKind === 'car' ? '按喇叭（快捷键 R）' : '按车铃（快捷键 R）'" @click="engine?.ringVehicleBell()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z"/><path d="M10 21a2 2 0 0 0 4 0"/></svg>
              <span>{{ ui.vehicleKind === 'car' ? '喇叭' : '车铃' }}</span>
              <kbd>R</kbd>
            </button>
            <button class="quick-pill" type="button" title="下车（快捷键 E）" @click="engine?.dismountVehicle()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/></svg>
              <span>下车</span>
              <kbd>E</kbd>
            </button>
          </template>
        </div>
      </div>

      <!-- top-right quest tracker -->
      <div class="hud-topright">
        <div v-if="isCoarse" class="touch-status">
          <button
            type="button"
            class="touch-quest-pill"
            @click="openPanel(currentQuest ? 'quests' : 'journal')"
          >
            <i class="touch-quest-dot" :class="{ done: !currentQuest }" aria-hidden="true"></i>
            <span class="touch-quest-title">{{ currentQuest ? currentQuest.title : `手记 ${journalSummary.count}/${journalSummary.total}` }}</span>
            <span class="touch-quest-count mono">{{ questDone }}/{{ questTotal }}</span>
          </button>
          <button
            type="button"
            class="touch-coin-pill"
            aria-label="洪城币余额，点击打开车库与商店"
            @click="openPanel('shop')"
          >
            <i class="touch-coin-dot" aria-hidden="true"></i>
            <span class="mono">{{ store.balance }}</span>
            <small>HCC</small>
          </button>
          <button
            v-if="!store.isLoggedIn"
            type="button"
            class="touch-guest-pill"
            @click="openPanel('auth')"
          >
            <span>游客模式 · 注册领居民证</span>
          </button>
        </div>
        <div class="quest-card card" @click="openPanel(currentQuest ? 'quests' : 'journal')">
          <div class="q-top">
            <span class="label">新手任务 · {{ questDone }}/{{ questTotal }}</span>
            <span class="q-progress" aria-hidden="true">
              <i v-for="n in questTotal" :key="n" :class="{ on: n <= questDone }"></i>
            </span>
          </div>
          <template v-if="currentQuest">
            <div class="q-title">{{ currentQuest.title }}</div>
            <div class="q-desc">{{ currentQuest.description }}</div>
            <div class="q-reward"><i></i>完成奖励 +{{ currentQuest.reward }} 洪城币</div>
            <div class="q-actions">
              <button class="q-go" @click.stop="guideToQuest(currentQuest.id)">{{ currentQuest.id === 'q_downstairs' ? '怎么去' : '带路' }}<span>→</span></button>
              <span class="hint">按 J 看全部</span>
              <span class="q-money mono">{{ store.balance }}<small>HCC</small></span>
            </div>
          </template>
          <template v-else>
            <div class="q-title">洪城手记 · {{ journalSummary.count }}/{{ journalSummary.total }}</div>
            <template v-if="journalNext">
              <div class="q-desc">下一处：{{ journalNext.spot.name }} · 距 {{ formatDistance(journalNext.dist) }}，收录得 +{{ journalRewardValue }} 洪城币</div>
              <div class="q-reward"><i></i>每处首访 +{{ journalRewardValue }} 洪城币</div>
              <div class="q-actions">
                <button class="q-go" @click.stop="guideToJournal()">带路<span>→</span></button>
                <span class="hint">{{ store.touchUi ? '点看手记' : '按 B 看手记' }}</span>
                <span class="q-money mono">{{ store.balance }}<small>HCC</small></span>
              </div>
            </template>
            <template v-else>
              <div class="q-desc">{{ journalSummary.total }} 处洪城风物已全部收录，继续自由逛南昌。</div>
              <div class="q-actions">
                <span class="hint">{{ store.touchUi ? '点看手记' : '按 B 看手记' }}</span>
                <span class="q-money mono">{{ store.balance }}<small>HCC</small></span>
              </div>
            </template>
          </template>
        </div>
        <div class="wallet-card card">
          <span class="k">洪城币</span>
          <span class="v mono">{{ store.balance }}<small>HCC</small></span>
        </div>
        <button v-if="nextEvent" class="calendar-card card" @click="openPanel('calendar')" title="城市活动日历">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2.4"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
          <span class="cal-text">
            <b>城市日历 · {{ nextEvent.name }}</b>
            <small v-if="nextEvent.active">进行中 · 还剩 {{ formatCountdown(nextEvent.endsInMs) }}</small>
            <small v-else-if="nextEvent.startLabel.startsWith('今天 ')">今天可参与 · {{ nextEvent.startLabel.slice(3) }} · {{ formatEventCountdown(nextEvent.ms) }} 后开始</small>
            <small v-else>今晚暂无活动 · 下一场 {{ nextEvent.startLabel }} · {{ formatEventCountdown(nextEvent.ms) }} 后开始</small>
          </span>
        </button>
      </div>

      <!-- top-center announcements & event hint -->
      <div class="hud-topcenter">
        <div v-if="store.currentAnnouncement" class="announce">
          <span><b>{{ store.currentAnnouncement.title }}</b> · {{ store.currentAnnouncement.body }}</span>
          <button @click="store.dismissAnnouncement(store.currentAnnouncement.id)">知道了</button>
        </div>
        <div v-if="ui.rideInvite" class="announce">
          <span><b>{{ ui.rideInvite.nickname }}</b> 邀请你同乘一辆车</span>
          <button @click="acceptRideInvite()">接受</button>
          <button @click="respondRideInvite(false)">婉拒</button>
        </div>
        <div v-if="ui.ride" class="announce">
          <span>同乘中 · {{ ui.ride.partnerName }}{{ ui.ride.role === 'passenger' ? '（跟随中）' : ' 正坐在后座' }}</span>
          <button @click="endRide()">结束同乘</button>
        </div>
        <div v-if="ui.eventHint" class="event-hint">{{ ui.eventHint }}</div>
      </div>

      <!-- banners + waypoint nav + interaction prompt (stacked cleanly on mobile) -->
      <div class="hud-action-stack">
      <div v-if="ui.dignity" class="hud-banner hud-banner-dignity">
        <span class="hud-banner-text">{{ ui.dignity.name }} · 观礼与史料讲解</span>
        <button class="btn gold sm" @click="openPanel('dignity', { zoneId: ui.dignity.id })">查看史料</button>
      </div>
      <div v-if="ui.flagActive" class="hud-banner ink">
        <span class="hud-banner-text">八一广场升旗观礼进行中 · 请肃立</span>
        <button class="btn gold sm" @click="openPanel('dignity', { zoneId: 'zone_dignity_bayi_square' })">观礼须知</button>
      </div>
      <div v-if="ui.ferris" class="hud-banner jade">
        <span class="hud-banner-text">南昌之星 · 一江两岸</span>
        <button class="btn gold sm" @click="engine?.skipFerris()">跳过</button>
      </div>
      <div v-if="ui.fireworksActive && !ui.ferris" class="hud-banner jade hud-banner-fw">
        <span class="hud-banner-text">{{ ui.fireworksName }} · 一江两岸</span>
        <button class="btn gold sm" @click="openPanel('calendar')">活动日历</button>
      </div>

      <!-- peer labels -->
      <template v-if="ui.presence === 'connected'">
        <div v-for="p in ui.peers" :key="p.id" class="peer-label" :style="{ left: p.sx + 'px', top: p.sy + 'px' }" @click="openPeerMenu(p)">
          {{ p.nickname }}<small>{{ Math.round(p.distance) }}m</small>
        </div>
        <div v-if="activePeerMenu && !ui.panel" class="peer-menu card" :style="{ left: activePeerMenu.sx + 'px', top: activePeerMenu.sy + 'px' }">
          <div class="peer-menu-head">
            <b>{{ activePeerMenu.nickname }}</b>
            <small>{{ Math.round(activePeerMenu.distance) }}m</small>
          </div>
          <div class="peer-menu-actions">
            <button class="btn gold sm" @click="quickAddFriend(activePeerMenu)">加好友</button>
            <button class="btn jade sm" @click="quickInviteRide(activePeerMenu)">邀请同乘</button>
            <button class="btn ghost sm" @click="openReport(activePeerMenu)">举报</button>
            <button class="btn ghost sm" @click="ui.peerMenuId = ''">关闭</button>
          </div>
        </div>
      </template>

      <!-- Amap-style turn-by-turn navigation card -->
      <div v-if="nav && !ui.panel" class="hud-nav" :class="{ 'is-offroute': nav.offRoute }" role="status" aria-live="polite">
        <span class="nav-arrow" :class="`mv-${nav.maneuver}`" aria-hidden="true">
          <svg v-if="nav.maneuver === 'left' || nav.maneuver === 'sharp_left'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M16 19v-7a3 3 0 0 0-3-3H6" />
            <path d="M10 5 6 9l4 4" />
          </svg>
          <svg v-else-if="nav.maneuver === 'slight_left'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 19v-6L8 6" />
            <path d="M13 6H8v5" />
          </svg>
          <svg v-else-if="nav.maneuver === 'right' || nav.maneuver === 'sharp_right'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M8 19v-7a3 3 0 0 1 3-3h7" />
            <path d="M14 5l4 4-4 4" />
          </svg>
          <svg v-else-if="nav.maneuver === 'slight_right'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 19v-6l7-7" />
            <path d="M11 6h5v5" />
          </svg>
          <svg v-else-if="nav.maneuver === 'bridge' || nav.maneuver === 'tunnel'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 16h18M4 16V10M20 16V10M4 13a8 8 0 0 1 16 0M9 10v6M15 10v6" />
          </svg>
          <svg v-else-if="nav.maneuver === 'arrive'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z" />
            <circle cx="12" cy="10" r="2.4" fill="currentColor" />
          </svg>
          <svg v-else viewBox="0 0 24 24" :style="{ transform: `rotate(${nav.angle}rad)` }">
            <path d="M12 3.5 19 19l-7-3.6L5 19 12 3.5Z" fill="currentColor" />
          </svg>
        </span>
        <div class="nav-body">
          <strong class="nav-headline">{{ nav.headline }}</strong>
          <span class="nav-subline">{{ nav.label }} · {{ nav.subline }}</span>
        </div>
        <button class="nav-clear" aria-label="取消导航" title="取消导航" @click="clearWaypoint()">×</button>
      </div>

      <!-- interaction prompt -->
      <div v-if="ui.prompt && !ui.panel && !ui.touring && !(ui.firstPerson && ui.controlMode === 'in_vehicle')" class="hud-prompt">
        <button v-if="isCoarse" type="button" class="prompt-pill" @click="engine?.onInteractKey()"><span class="prompt-pill-title">{{ ui.prompt.action }} · {{ ui.prompt.title }}</span><span class="prompt-pill-act">点此</span></button>
        <button v-else type="button" class="prompt-box" @click="engine?.onInteractKey()">
          <span class="keycap">E</span>
          <span>{{ ui.prompt.action }} · {{ ui.prompt.title }}</span>
        </button>
      </div>
      </div>

      <!-- mobile more drawer -->
      <div v-if="isCompactDock && mobileMoreOpen && !ui.panel" class="mobile-more-backdrop" @click="mobileMoreOpen = false">
        <div class="mobile-more-sheet card" @click.stop>
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="mobile-more-head">
            <b>更多功能</b>
            <button type="button" class="panel-close" aria-label="关闭" @click="mobileMoreOpen = false">×</button>
          </div>
          <div class="mobile-more-grid">
            <button class="more-item" @click="openPanel('journal')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5Z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H19v3H6.5A2.5 2.5 0 0 1 4 20.5Z"/><path d="M9 7.5h6M9 11h4"/></svg>
              <span>手记</span>
            </button>
            <button class="more-item" @click="openPanel('passport')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4Z"/><path d="M5 17a2 2 0 0 1 2-2h11"/><circle cx="12" cy="9" r="2.2"/></svg>
              <span>护照</span>
            </button>
            <button class="more-item" @click="openPanel('leaderboard')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21V10M12 21V4M16 21v-7M4 21h16"/></svg>
              <span>排行</span>
            </button>
            <button class="more-item" @click="openPanel('social')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.5-3 2.7-4.8 5.5-4.8s5 1.8 5.5 4.8"/><circle cx="17" cy="9" r="2.4"/><path d="M15.8 14.4c2.4.1 4.3 1.6 4.7 4.1"/></svg>
              <span>社交</span>
            </button>
            <button class="more-item" style="position: relative" @click="openPanel('chat')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4A2.5 2.5 0 0 1 3 13.5v-8Z"/><path d="M8 7.5h8M8 11h5"/></svg>
              <span>频道</span>
              <i v-if="ui.chatUnread > 0" class="dock-badge">{{ ui.chatUnread > 9 ? '9+' : ui.chatUnread }}</i>
            </button>
            <button class="more-item" @click="openPanel('mail')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.4"/><path d="m3.8 7 8.2 6 8.2-6"/></svg>
              <span>信箱</span>
            </button>
            <button class="more-item gold" @click="openPanel('resident')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.4"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16c.6-1.4 1.7-2 3-2s2.4.6 3 2M14 10h4M14 14h3"/></svg>
              <span>{{ store.isLoggedIn ? '居民证' : '登录' }}</span>
            </button>
            <button class="more-item" @click="openPanel('settings')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h.1a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>
              <span>设置</span>
            </button>
          </div>
          <div class="more-section-label">快捷切换</div>
          <div class="mobile-more-grid">
            <button
              class="more-item"
              :title="`切换时段（当前：${TIME_OF_DAY_LABELS[currentTod]}）`"
              :aria-label="`切换时段（当前：${TIME_OF_DAY_LABELS[currentTod]}）`"
              @click="mobileMoreOpen = false; cycleTimeOfDay()"
            >
              <svg v-if="currentTod === 'day'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>
              <svg v-else-if="currentTod === 'dusk'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3M4.9 8.9l2.1 2.1M19.1 8.9 17 11M2 17h20M7 17a5 5 0 0 1 10 0"/></svg>
              <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>
              <span>时段</span>
              <small>{{ TIME_OF_DAY_LABELS[currentTod] }}</small>
            </button>
            <button
              class="more-item"
              :class="{ active: ui.firstPerson }"
              :title="ui.firstPerson ? '切到第三人称' : '切到第一人称'"
              :aria-label="ui.firstPerson ? '切到第三人称' : '切到第一人称'"
              @click="mobileMoreOpen = false; toggleCameraView()"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.6"/></svg>
              <span>视角</span>
              <small>{{ ui.firstPerson ? '第一人称' : '第三人称' }}</small>
            </button>
            <button
              class="more-item"
              :class="{ active: ui.touring }"
              :title="ui.touring ? '退出巡游' : '一键航拍洪城巡游'"
              :aria-label="ui.touring ? '退出巡游' : '一键航拍洪城巡游'"
              @click="mobileMoreOpen = false; toggleAerialTour()"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 9l8 6 8-6-8-6Z"/><path d="m4 15 8 6 8-6"/></svg>
              <span>巡游</span>
              <small>{{ ui.touring ? '进行中' : '一键航拍' }}</small>
            </button>
            <button class="more-item" title="城市活动日历" aria-label="城市活动日历" @click="openPanel('calendar')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2.4"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
              <span>日历</span>
              <small>城市活动</small>
            </button>
          </div>
          <button
            v-if="isCoarse"
            type="button"
            class="more-toggle-row"
            role="switch"
            :aria-checked="showMiniMap"
            data-testid="toggle-minimap"
            @click="toggleMiniMap"
          >
            <span class="more-toggle-left">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5Z"/><path d="M9 4v13.5M15 6.5V20"/></svg>
              <span class="more-toggle-text">
                <b>左上角小地图</b>
                <small>{{ showMiniMap ? '显示实时位置雷达' : '已隐藏，点击开启' }}</small>
              </span>
            </span>
            <span class="more-switch" :class="{ on: showMiniMap }" aria-hidden="true"><i></i></span>
          </button>
        </div>
      </div>

      <!-- bottom-right identity chips + dock -->
      <div class="hud-bottomright">
        <div class="bubble">
          <span v-if="store.isLoggedIn">居民 <b>{{ store.nickname }}</b> · {{ store.titleName }} · 印章 {{ store.stamps.length }}/6</span>
          <span v-else>游客模式 · <b>注册可领居民证</b></span>
        </div>
        <div class="bubble"><span class="presence-dot" :class="presenceDot"></span>{{ presenceLabel }}</div>
        <nav v-if="isCompactDock" class="dock dock-compact" aria-label="主要功能">
          <button class="dock-btn" @click="openPanel('map')" title="地图">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5Z"/><path d="M9 4v13.5M15 6.5V20"/></svg>
            <span>地图</span>
          </button>
          <button class="dock-btn" @click="openPanel('quests')" title="任务">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h12M8 12h12M8 18h12"/><path d="m3.5 6 1.4 1.4L7 5M3.5 12l1.4 1.4L7 11M3.5 18l1.4 1.4L7 17"/></svg>
            <span>任务</span>
          </button>
          <button class="dock-btn" @click="openPanel('shop')" title="车库与公寓">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15v3h2v-2h12v2h2v-3l-1.6-5.2A2 2 0 0 0 16.5 8h-9a2 2 0 0 0-1.9 1.8L4 15Z"/><circle cx="7.5" cy="15" r="1.3"/><circle cx="16.5" cy="15" r="1.3"/></svg>
            <span>车库</span>
          </button>
          <button class="dock-cta" style="position: relative" data-testid="dock-more" @click="mobileMoreOpen = !mobileMoreOpen" title="更多">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18" cy="12" r="1.6" fill="currentColor"/></svg>
            <span>更多</span>
            <i v-if="ui.chatUnread > 0" class="dock-badge">{{ ui.chatUnread > 9 ? '9+' : ui.chatUnread }}</i>
          </button>
        </nav>
        <nav v-else class="dock dock-desktop" aria-label="主要功能">
          <button class="dock-btn" @click="openPanel('map')" title="地图（快捷键 M）">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5Z"/><path d="M9 4v13.5M15 6.5V20"/></svg>
            <span>地图</span><kbd>M</kbd>
          </button>
          <button class="dock-btn" @click="openPanel('quests')" title="任务（快捷键 J）">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h12M8 12h12M8 18h12"/><path d="m3.5 6 1.4 1.4L7 5M3.5 12l1.4 1.4L7 11M3.5 18l1.4 1.4L7 17"/></svg>
            <span>任务</span><kbd>J</kbd>
          </button>
          <button class="dock-btn" @click="openPanel('shop')" title="车库与公寓（快捷键 G）">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15v3h2v-2h12v2h2v-3l-1.6-5.2A2 2 0 0 0 16.5 8h-9a2 2 0 0 0-1.9 1.8L4 15Z"/><circle cx="7.5" cy="15" r="1.3"/><circle cx="16.5" cy="15" r="1.3"/></svg>
            <span>车库</span><kbd>G</kbd>
          </button>
          <button class="dock-cta" @click="openPanel('resident')" title="居民证（快捷键 C）">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.4"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16c.6-1.4 1.7-2 3-2s2.4.6 3 2M14 10h4M14 14h3"/></svg>
            <span>{{ store.isLoggedIn ? '居民证' : '注册 / 登录' }}</span><kbd>C</kbd>
          </button>
          <span class="dock-sep" aria-hidden="true"></span>
          <button
            class="dock-btn dock-more-trigger"
            :class="{ active: desktopMoreOpen }"
            style="position: relative"
            aria-haspopup="menu"
            :aria-expanded="desktopMoreOpen"
            data-testid="desktop-dock-more"
            title="更多功能与设置"
            @click="desktopMoreOpen = !desktopMoreOpen"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18" cy="12" r="1.6" fill="currentColor"/></svg>
            <span>更多</span>
            <i v-if="ui.chatUnread > 0" class="dock-badge">{{ ui.chatUnread > 9 ? '9+' : ui.chatUnread }}</i>
          </button>
        </nav>
      </div>

      <!-- desktop secondary popover menu -->
      <div v-if="!isCompactDock && desktopMoreOpen && !ui.panel" class="desktop-more-backdrop" @click="desktopMoreOpen = false">
        <div class="desktop-more-popover card" role="menu" aria-label="更多功能" @click.stop>
          <div class="desktop-more-head">
            <b>更多功能</b>
            <small class="hint">按 Esc 关闭</small>
          </div>
          <div class="desktop-more-grid">
            <button role="menuitem" class="dmore-item" @click="openPanel('journal')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5Z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H19v3H6.5A2.5 2.5 0 0 1 4 20.5Z"/><path d="M9 7.5h6M9 11h4"/></svg>
              <span>手记</span><kbd>B</kbd>
            </button>
            <button role="menuitem" class="dmore-item" @click="openPanel('passport')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4Z"/><path d="M5 17a2 2 0 0 1 2-2h11"/><circle cx="12" cy="9" r="2.2"/></svg>
              <span>护照</span><kbd>P</kbd>
            </button>
            <button role="menuitem" class="dmore-item" @click="openPanel('leaderboard')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21V10M12 21V4M16 21v-7M4 21h16"/></svg>
              <span>排行</span><kbd>L</kbd>
            </button>
            <button role="menuitem" class="dmore-item" @click="openPanel('social')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.5-3 2.7-4.8 5.5-4.8s5 1.8 5.5 4.8"/><circle cx="17" cy="9" r="2.4"/><path d="M15.8 14.4c2.4.1 4.3 1.6 4.7 4.1"/></svg>
              <span>社交</span><kbd>F</kbd>
            </button>
            <button role="menuitem" class="dmore-item" style="position: relative" @click="openPanel('chat')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4A2.5 2.5 0 0 1 3 13.5v-8Z"/><path d="M8 7.5h8M8 11h5"/></svg>
              <span>频道</span>
              <i v-if="ui.chatUnread > 0" class="dock-badge">{{ ui.chatUnread > 9 ? '9+' : ui.chatUnread }}</i>
            </button>
            <button role="menuitem" class="dmore-item" @click="openPanel('mail')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.4"/><path d="m3.8 7 8.2 6 8.2-6"/></svg>
              <span>信箱</span><kbd>N</kbd>
            </button>
            <button role="menuitem" class="dmore-item" @click="openPanel('calendar')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2.4"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
              <span>日历</span>
            </button>
            <button role="menuitem" class="dmore-item" @click="openPanel('settings')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h.1a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>
              <span>设置</span><kbd>Esc</kbd>
            </button>
          </div>
          <div class="more-section-label">画面与视角</div>
          <div class="desktop-more-toggles">
            <button role="menuitem" class="dmore-toggle" @click="cycleTimeOfDay()">
              <span>时段 · {{ TIME_OF_DAY_LABELS[currentTod] }}</span>
              <kbd>O</kbd>
            </button>
            <button role="menuitem" class="dmore-toggle" :class="{ active: ui.firstPerson }" @click="toggleCameraView(); desktopMoreOpen = false">
              <span>{{ ui.firstPerson ? '退出第一人称' : '第一人称' }}</span>
              <kbd>K</kbd>
            </button>
            <button role="menuitem" class="dmore-toggle" :class="{ active: ui.touring }" @click="toggleAerialTour(); desktopMoreOpen = false">
              <span>{{ ui.touring ? '退出巡游' : '航拍巡游' }}</span>
              <kbd>U</kbd>
            </button>
            <button role="menuitem" class="dmore-toggle" @click="desktopMoreOpen = false; ui.hudHidden = !ui.hudHidden; store.toast(ui.hudHidden ? '已隐藏界面（按 H 恢复）' : '已恢复界面', 'info')">
              <span>隐藏界面</span>
              <kbd>H</kbd>
            </button>
          </div>
        </div>
      </div>

      <!-- bottom key bar (contextual to current play state) -->
      <div v-if="!isCompactDock" class="hud-keybar" aria-hidden="true">
        <template v-if="ui.touring">
          <span class="kb"><b>WASD</b>退出巡游</span>
          <span class="kb"><b>Esc</b>退出巡游</span>
          <span class="kb"><b>U</b>切换巡游</span>
        </template>
        <template v-else-if="ui.controlMode === 'in_vehicle'">
          <span class="kb"><b>WASD</b>驾驶</span>
          <span class="kb"><b>Shift</b>加速</span>
          <span class="kb"><b>Space</b>手刹</span>
          <span class="kb"><b>X</b>车灯</span>
          <span class="kb"><b>R</b>{{ ui.vehicleKind === 'car' ? '喇叭' : '车铃' }}</span>
          <span class="kb"><b>E</b>下车</span>
        </template>
        <template v-else-if="ui.controlMode === 'passenger'">
          <span class="kb">同乘观景中</span>
          <span class="kb"><b>O</b>时段</span>
          <span class="kb"><b>K</b>视角</span>
          <span class="kb"><b>H</b>隐藏界面</span>
        </template>
        <template v-else>
          <span class="kb"><b>WASD</b>移动</span>
          <span class="kb"><b>Shift</b>奔跑</span>
          <span class="kb"><b>Space</b>跳跃</span>
          <span class="kb"><b>V</b>叫车</span>
          <span class="kb"><b>H</b>隐藏界面</span>
        </template>
      </div>

      <!-- panels -->
      <div v-if="ui.panel === 'map'" class="panel-layer">
        <MapPanel :player="ui.minimap" :waypoint="ui.waypoint" :route="ui.minimap.route" :teleporting="teleporting" @waypoint="onMapWaypoint" @teleport="onMapTeleport" @close="closePanel" />
      </div>
      <QuestPanel v-else-if="ui.panel === 'quests'" @close="closePanel" @guide="(id: string) => guideToQuest(id, true)" @open-panel="(p: string) => openPanel(p)" />
      <PassportPanel v-else-if="ui.panel === 'passport'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
      <ResidentCardPanel v-else-if="ui.panel === 'resident'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
      <ShopPanel
        v-else-if="ui.panel === 'shop'"
        @close="closePanel"
        @enter-apartment="(a) => openPanel('interior', { apartment: a })"
      />
      <ApartmentInterior
        v-else-if="ui.panel === 'interior'"
        :apartment="currentApartment"
        @close="closePanel"
      />
      <SettingsPanel v-else-if="ui.panel === 'settings'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
      <MinigamePanel v-else-if="ui.panel === 'minigame'" :stall-name="infoPayload.stallName" :voice-id="infoPayload.stallVoiceId" @close="closePanel" />
      <StallPanel v-else-if="ui.panel === 'stall'" :stall-name="infoPayload.marketName" :voice-id="infoPayload.marketVoiceId" @close="closePanel" />
      <FishingPanel v-else-if="ui.panel === 'fishing'" :spot-name="infoPayload.spot?.name" :spot-id="infoPayload.spot?.id" @close="closePanel" />
      <RiddlePanel v-else-if="ui.panel === 'riddle'" :spot-name="infoPayload.spot?.name" @close="closePanel" />
      <ItineraryPanel v-else-if="ui.panel === 'itinerary'" @close="closePanel" @waypoint="onCalendarWaypoint" />
      <JournalPanel v-else-if="ui.panel === 'journal'" :player="ui.minimap" @close="closePanel" @waypoint="onJournalWaypoint" />
      <LeaderboardPanel v-else-if="ui.panel === 'leaderboard'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
      <MailPanel v-else-if="ui.panel === 'mail'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
      <SocialPanel v-else-if="ui.panel === 'social'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
      <ChatPanel v-else-if="ui.panel === 'chat'" :connected="ui.presence === 'connected'" @close="closePanel" @open-panel="(p) => openPanel(p)" @send="handleChatSend" />
      <CreatorPanel v-else-if="ui.panel === 'creator'" @close="closePanel" @open-panel="(p) => openPanel(p)" @waypoint="onCalendarWaypoint" />
      <CruiseOverlay v-else-if="ui.panel === 'cruise' && cruisePayload" :dock="cruisePayload.dock" :cruise="cruisePayload.cruise" @close="closePanel" @arrived="onMetroArrived" />
      <EventCalendarPanel v-else-if="ui.panel === 'calendar'" @close="closePanel" @waypoint="onCalendarWaypoint" />
      <MetroOverlay v-else-if="ui.panel === 'metro' && metroStation" :station="metroStation" @close="closePanel" @arrived="onMetroArrived" />
      <PoemPanel v-else-if="ui.panel === 'poem'" @close="closePanel" />
      <AuthModal v-else-if="ui.panel === 'auth'" @close="closePanel" />

      <!-- generic info panel -->
      <div v-else-if="ui.panel === 'info'" class="panel-layer" @click.self="closePanel">
        <div class="panel card narrow">
          <div class="panel-head">
            <div>
              <h2>{{ infoPayload.title }}</h2>
              <div class="sub">{{ infoPayload.subtitle }}</div>
            </div>
            <button class="panel-close" @click="closePanel">×</button>
          </div>
          <p class="panel-lead">{{ infoPayload.body }}</p>
          <p v-if="infoPayload.event === 'ev_fountain_daily'" class="chip gold">{{ eventCountdown }} · 在广场 80 米内停留 30 秒可领 +10 洪城币</p>
          <div v-if="(infoPayload.tags || []).length" class="row wrap" style="margin-top: 12px">
            <span v-for="t in infoPayload.tags || []" :key="t" class="chip">{{ t }}</span>
          </div>
          <div class="panel-foot">
            <span class="hint">{{ store.content?.attribution.disclaimer }}</span>
            <button class="btn ghost sm" @click="closePanel">关闭</button>
          </div>
        </div>
      </div>

      <!-- dignity content panel -->
      <div v-else-if="ui.panel === 'dignity'" class="panel-layer" @click.self="closePanel">
        <div class="panel card">
          <div class="panel-head">
            <div>
              <h2>{{ infoPayload.landmarkName || '史料卡片' }}</h2>
              <div class="sub">庄重区 · 观礼与史料讲解</div>
            </div>
            <button class="panel-close" @click="closePanel">×</button>
          </div>
          <div class="list">
            <div v-for="card in dignityCards" :key="card.id" class="list-item stack">
              <div>
                <div style="font-weight: 800">{{ card.title }}</div>
                <div class="muted" style="font-size: 13px; margin-top: 4px; line-height: 1.65">{{ card.body }}</div>
                <div class="hint" style="margin-top: 4px">审稿：{{ card.reviewed_by }} · {{ card.reviewed_at }}</div>
              </div>
            </div>
          </div>
          <p class="hint" style="margin-top: 12px">庄重区内只做观礼、史料与讲解，请保持肃静，不骑乘载具、不进行小游戏。</p>
          <div class="panel-foot">
            <span />
            <button class="btn gold" @click="closePanel">已了解</button>
          </div>
        </div>
      </div>

      <!-- report panel -->
      <div v-else-if="ui.panel === 'report'" class="panel-layer" @click.self="closePanel">
        <div class="panel card narrow">
          <div class="panel-head">
            <div>
              <h2>{{ infoPayload.targetNickname }}</h2>
              <div class="sub">举报玩家</div>
            </div>
            <button class="panel-close" @click="closePanel">×</button>
          </div>
          <div class="field">
            <label>原因</label>
            <select v-model="reportReason">
              <option value="nickname">不当昵称</option>
              <option value="behavior">不当行为</option>
              <option value="other">其他</option>
            </select>
          </div>
          <div class="field">
            <label>补充说明（最多 200 字）</label>
            <textarea v-model="reportDetail" maxlength="200" />
          </div>
          <div class="panel-foot">
            <span class="hint">城主会在后台处理，处理过程留存审计。</span>
            <button class="btn coral" @click="submitReport">提交举报</button>
          </div>
        </div>
      </div>
    </div>
  </template>

  <div v-if="showUpdateBanner" class="update-banner" role="status" aria-live="polite">
    <i class="update-banner-dot" aria-hidden="true"></i>
    <span><b>发现新版本</b> · 刷新以载入最新城市内容</span>
    <button type="button" @click="reloadPage">立即刷新</button>
  </div>

  <TransitionGroup name="toast" tag="div" class="toasts" :class="{ 'panel-open': !!ui.panel, 'is-touch': isCoarse, 'has-nav': !!nav && !ui.panel, 'has-topcenter': !ui.panel && !!(store.currentAnnouncement || ui.ride || ui.eventHint) }">
    <div v-for="t in store.toasts" :key="t.id" class="toast" :class="t.kind">{{ t.text }}</div>
  </TransitionGroup>
</template>
