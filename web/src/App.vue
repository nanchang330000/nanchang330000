<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useSessionStore } from './stores/session';
import { Engine, type MinimapState, type PromptInfo, type ScreenPeer } from './game/engine';
import type { DignityZone } from './game/contentTypes';
import type { PresenceStatus } from './game/presence';
import MiniMap from './components/MiniMap.vue';
import MapPanel from './components/MapPanel.vue';
import QuestPanel from './components/QuestPanel.vue';
import PassportPanel from './components/PassportPanel.vue';
import ResidentCardPanel from './components/ResidentCardPanel.vue';
import SettingsPanel from './components/SettingsPanel.vue';
import ShopPanel from './components/ShopPanel.vue';
import MinigamePanel from './components/MinigamePanel.vue';
import MetroOverlay from './components/MetroOverlay.vue';
import PoemPanel from './components/PoemPanel.vue';
import AuthModal from './components/AuthModal.vue';
import { reportClientError, flush } from './analytics/track';
import { eventWindow, formatCountdown } from './game/events';

const store = useSessionStore();
const canvasEl = ref<HTMLCanvasElement | null>(null);
const engine = shallowRef<Engine | null>(null);
const webglSupported = ref(true);
const booted = ref(false);
const nowTick = ref(Date.now());
const reportReason = ref('nickname');
const reportDetail = ref('');
let tickTimer: ReturnType<typeof setInterval> | null = null;

const ui = reactive({
  panel: '' as string,
  payload: null as Record<string, unknown> | null,
  hudHidden: false,
  prompt: null as PromptInfo | null,
  minimap: { x: 0, z: 0, yaw: 0 } as MinimapState,
  dignity: null as DignityZone | null,
  peers: [] as ScreenPeer[],
  presence: 'disabled' as PresenceStatus,
  eventHint: '',
  fountainActive: false,
  flagActive: false,
  ferris: false,
});

const currentQuest = computed(() => {
  const list = [...(store.content?.quests ?? [])].sort((a, b) => a.order - b.order);
  return list.find((q) => !store.quests.includes(q.id)) ?? null;
});
const questDone = computed(() => (store.content?.quests ?? []).filter((q) => store.quests.includes(q.id)).length);
const questTotal = computed(() => (store.content?.quests ?? []).length);
const presenceLabel = computed(() => {
  switch (ui.presence) {
    case 'connected': return '同屏可见 · 在线';
    case 'connecting': return '同屏连接中…';
    case 'room_full': return '同屏人数已满';
    case 'banned': return '账号状态异常';
    case 'disconnected': return '同屏已断开，重连中…';
    default: return store.isLoggedIn ? '同屏未开启' : '登录后可见其他居民';
  }
});
const infoPayload = computed(() => {
  const p = (ui.payload ?? {}) as Record<string, any>;
  return {
    title: p.title as string | undefined, subtitle: p.subtitle as string | undefined, body: p.body as string | undefined,
    tags: p.tags as string[] | undefined, event: p.event as string | undefined,
    targetId: p.targetId as string | undefined, targetNickname: p.targetNickname as string | undefined,
    zoneId: p.zoneId as string | undefined, station: p.station, stallName: p.stall?.name as string | undefined,
    landmarkName: (p.landmark?.name as string | undefined) ?? '史料卡片',
  };
});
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
    return !!c.getContext('webgl2');
  } catch { return false; }
}

function openPanel(panel: string, payload?: unknown): void {
  ui.payload = (payload as Record<string, unknown>) ?? null;
  ui.panel = panel;
}
function closePanel(): void {
  ui.panel = '';
  ui.payload = null;
  try { engine.value?.refreshInputFocus(); } catch { /* ignore */ }
}

watch(() => ui.panel, (p) => {
  engine.value?.setPanelOpen(!!p);
  if (p && document.pointerLockElement) document.exitPointerLock?.();
});

function onMetroArrived(exit: { x: number; z: number }): void {
  engine.value?.teleportTo(exit.x, exit.z);
}

function openReport(peer: ScreenPeer): void {
  if (!store.isLoggedIn || peer.id === store.profile?.account.id) return;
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

function onKeyDownGlobal(e: KeyboardEvent): void {
  if (e.code !== 'Escape' || !ui.panel) return;
  const target = e.target as HTMLElement | null;
  if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
  // minigame and metro handle their own Esc; panels close here
  if (ui.panel === 'minigame' || ui.panel === 'metro') return;
  closePanel();
}

function onWindowError(ev: ErrorEvent): void {
  reportClientError(ev.message || 'window error', ev.error?.stack ?? `${ev.filename}:${ev.lineno}`, store.meta?.app_build ?? 'dev', store.manifest?.world_version ?? 'dev', true);
}
function onUnhandledRejection(ev: PromiseRejectionEvent): void {
  const reason = ev.reason;
  reportClientError(reason instanceof Error ? reason.message : String(reason), reason instanceof Error ? reason.stack ?? '' : '', store.meta?.app_build ?? 'dev', store.manifest?.world_version ?? 'dev', false);
}

onMounted(async () => {
  window.addEventListener('error', onWindowError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);
  window.addEventListener('keydown', onKeyDownGlobal);
  tickTimer = setInterval(() => { nowTick.value = Date.now(); }, 1000);
  await store.init();
  if (store.error) return;
  webglSupported.value = checkWebGL2();
  if (!webglSupported.value) return;
  await nextTick();
  if (!canvasEl.value || !store.manifest || !store.content) return;
  const eng = new Engine(canvasEl.value, store.manifest, store.content, {
    onOpenPanel: (panel, payload) => openPanel(panel, payload),
    onPrompt: (info) => { ui.prompt = info; },
    onMinimap: (s) => { ui.minimap = s; },
    onDignity: (zone) => { ui.dignity = zone; },
    onPeersScreen: (peers) => { ui.peers = peers; },
    onPresenceStatus: (status) => { ui.presence = status; },
    onEventHint: (text) => { ui.eventHint = text ?? ''; },
    onFountainWindow: (active) => { ui.fountainActive = active; },
    onFlagWindow: (active) => { ui.flagActive = active; },
    onFerris: (active) => { ui.ferris = active; },
    onBootReady: (loadMs) => {
      booted.value = true;
      store.track('boot_ready', { load_ms: loadMs, quality: 'auto', tiles_loaded: 9 });
    },
  });
  engine.value = eng;
  eng.start();
  if (ui.panel) eng.setPanelOpen(true);
});

onBeforeUnmount(() => {
  window.removeEventListener('error', onWindowError);
  window.removeEventListener('unhandledrejection', onUnhandledRejection);
  window.removeEventListener('keydown', onKeyDownGlobal);
  if (tickTimer) clearInterval(tickTimer);
  engine.value?.dispose();
  engine.value = null;
  void flush();
});

function handleUnload(): void { void flush(); }
window.addEventListener('beforeunload', handleUnload);
</script>

<template>
  <div v-if="store.error" class="fade-screen">
    <div class="box card">
      <h1>网上南昌</h1>
      <p>加载失败：{{ store.error }}</p>
      <p class="hint">请确认服务已启动，刷新页面重试。</p>
    </div>
  </div>

  <div v-else-if="!store.ready" class="fade-screen">
    <div class="box">
      <h1>网上南昌</h1>
      <p>NANCHANG ONLINE · 正在加载一江两岸…</p>
    </div>
  </div>

  <div v-else-if="!webglSupported" class="fade-screen">
    <div class="box card" style="pointer-events: auto">
      <h1>网上南昌</h1>
      <p><b>当前浏览器不支持 WebGL2，3D 城市无法启动。</b></p>
      <p class="hint">请使用最近两个大版本的 Chrome、Edge 或 Safari 在电脑上打开。你仍可以查看居民证信息。</p>
      <div class="kv" style="text-align: left; max-width: 360px; margin: 14px auto">
        <span class="k">昵称</span><span>{{ store.nickname }}</span>
        <span class="k">居民号</span><span class="mono">{{ store.residentNo }}</span>
        <span class="k">称号</span><span>{{ store.titleName }}</span>
        <span class="k">印章</span><span>{{ store.stamps.length }} 枚</span>
      </div>
      <p class="hint">{{ store.content?.attribution.osm }}</p>
    </div>
  </div>

  <template v-else>
    <canvas ref="canvasEl" class="scene-canvas" />

    <div v-if="!booted" class="fade-screen" style="background: rgba(20, 22, 26, .82); color: var(--paper)">
      <div class="box">
        <h1 style="color: var(--paper)">网上南昌</h1>
        <p style="color: #b9c0c8">正在铺开赣江两岸…</p>
      </div>
    </div>

    <div class="hud" :class="{ 'hidden-hud': ui.hudHidden }">
      <!-- top-left minimap -->
      <div class="hud-topleft">
        <div class="minimap-wrap card" style="width: 190px">
          <MiniMap v-if="store.manifest && store.content" :manifest="store.manifest" :content="store.content" :player="ui.minimap" :size="176" />
        </div>
      </div>

      <!-- top-right quest tracker -->
      <div class="hud-topright">
        <div class="quest-card card" @click="openPanel('quests')" style="cursor: pointer">
          <div class="row between">
            <span class="chip gold">新手任务 {{ questDone }}/{{ questTotal }}</span>
            <span class="hint">J</span>
          </div>
          <template v-if="currentQuest">
            <div class="q-title" style="margin-top: 6px">{{ currentQuest.title }}</div>
            <div class="q-desc">{{ currentQuest.description }}</div>
            <div class="q-desc" style="margin-top: 4px; color: #6b4b00">奖励 +{{ currentQuest.reward }} 洪城币</div>
          </template>
          <template v-else>
            <div class="q-title" style="margin-top: 6px">新手任务全部完成</div>
            <div class="q-desc">集齐 6 枚印章即可升级为“新南昌人”。</div>
          </template>
        </div>
        <div class="card" style="padding: 8px 10px; display: flex; justify-content: space-between; align-items: center">
          <span class="muted" style="font-size: 12px">洪城币</span>
          <b class="mono" style="font-size: 18px">{{ store.balance }}</b>
        </div>
      </div>

      <!-- top-center announcements & event hint -->
      <div class="hud-topcenter">
        <div v-if="store.currentAnnouncement" class="announce">
          <span><b>{{ store.currentAnnouncement.title }}</b> · {{ store.currentAnnouncement.body }}</span>
          <button @click="store.dismissAnnouncement(store.currentAnnouncement.id)">知道了</button>
        </div>
        <div v-if="ui.eventHint" class="event-hint">{{ ui.eventHint }}</div>
      </div>

      <!-- banners -->
      <div v-if="ui.dignity" class="hud-banner" style="top: auto; bottom: 168px">
        <span>庄重区 · {{ ui.dignity.name }} · 只做观礼与史料讲解</span>
        <button class="btn gold sm" @click="openPanel('dignity', { zoneId: ui.dignity.id })">查看史料</button>
      </div>
      <div v-if="ui.flagActive" class="hud-banner ink">
        <span>八一广场升旗观礼进行中 · 请肃立</span>
        <button class="btn gold sm" @click="openPanel('dignity', { zoneId: 'zone_dignity_bayi_square' })">观礼须知</button>
      </div>
      <div v-if="ui.ferris" class="hud-banner jade">
        <span>南昌之星 · 一江两岸</span>
        <button class="btn gold sm" @click="engine?.skipFerris()">跳过</button>
      </div>

      <!-- peer labels -->
      <template v-if="ui.presence === 'connected'">
        <div v-for="p in ui.peers" :key="p.id" class="peer-label" :style="{ left: p.sx + 'px', top: p.sy + 'px' }" @click="openReport(p)">
          {{ p.nickname }}<small>{{ Math.round(p.distance) }}m</small>
        </div>
      </template>

      <!-- interaction prompt -->
      <div v-if="ui.prompt && !ui.panel" class="hud-prompt">
        <div class="prompt-box">
          <span class="keycap">E</span>
          <span>{{ ui.prompt.action }} · {{ ui.prompt.title }}</span>
        </div>
      </div>

      <!-- bottom-right action buttons -->
      <div class="hud-bottomright">
        <div class="bubble">
          <span v-if="store.isLoggedIn">居民 <b>{{ store.nickname }}</b> · {{ store.titleName }} · 印章 {{ store.stamps.length }}/6</span>
          <span v-else>游客模式 · <b>注册可领居民证</b></span>
        </div>
        <div class="bubble" style="opacity: .9">{{ presenceLabel }}</div>
        <div class="hud-actions">
          <button class="btn ghost sm" @click="openPanel('map')">地图 M</button>
          <button class="btn ghost sm" @click="openPanel('quests')">任务 J</button>
          <button class="btn ghost sm" @click="openPanel('passport')">护照 P</button>
          <button class="btn gold sm" @click="openPanel('resident')">{{ store.isLoggedIn ? '居民证 C' : '注册 / 登录' }}</button>
          <button class="btn ghost sm" @click="openPanel('shop')">车库 G</button>
          <button class="btn ghost sm" @click="openPanel('settings')">设置 Esc</button>
        </div>
      </div>

      <!-- bottom key bar -->
      <div class="hud-keybar">
        <span><b>WASD</b>移动</span>
        <span><b>Shift</b>加速</span>
        <span><b>E</b>交互</span>
        <span><b>V</b>载具</span>
        <span><b>M</b>地图</span>
        <span><b>J</b>任务</span>
        <span><b>P</b>护照</span>
        <span><b>C</b>居民证</span>
        <span><b>G</b>车库</span>
        <span><b>H</b>隐藏界面</span>
      </div>

      <!-- panels -->
      <div v-if="ui.panel === 'map'" class="panel-layer">
        <MapPanel :player="ui.minimap" @close="closePanel" />
      </div>
      <QuestPanel v-else-if="ui.panel === 'quests'" @close="closePanel" />
      <PassportPanel v-else-if="ui.panel === 'passport'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
      <ResidentCardPanel v-else-if="ui.panel === 'resident'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
      <ShopPanel v-else-if="ui.panel === 'shop'" @close="closePanel" />
      <SettingsPanel v-else-if="ui.panel === 'settings'" @close="closePanel" @open-panel="(p) => openPanel(p)" />
      <MinigamePanel v-else-if="ui.panel === 'minigame'" :stall-name="infoPayload.stallName" @close="closePanel" />
      <MetroOverlay v-else-if="ui.panel === 'metro' && infoPayload.station" :station="(ui.payload as any).station" @close="closePanel" @arrived="onMetroArrived" />
      <PoemPanel v-else-if="ui.panel === 'poem'" @close="closePanel" />
      <AuthModal v-else-if="ui.panel === 'auth'" @close="closePanel" />

      <!-- generic info panel -->
      <div v-else-if="ui.panel === 'info'" class="panel-layer" @click.self="closePanel">
        <div class="panel card narrow">
          <div class="panel-head">
            <div>
              <div class="sub">{{ infoPayload.subtitle }}</div>
              <h2>{{ infoPayload.title }}</h2>
            </div>
            <button class="panel-close" @click="closePanel">×</button>
          </div>
          <p>{{ infoPayload.body }}</p>
          <p v-if="infoPayload.event === 'ev_fountain_daily'" class="chip gold">{{ eventCountdown }} · 在广场 80 米内停留 30 秒可领 +10 洪城币</p>
          <div class="row wrap" style="margin-top: 10px">
            <span v-for="t in infoPayload.tags || []" :key="t" class="chip">{{ t }}</span>
          </div>
          <div class="row between" style="margin-top: 14px">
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
              <div class="sub">庄重区 · 观礼与史料讲解</div>
              <h2>{{ infoPayload.landmarkName || '史料卡片' }}</h2>
            </div>
            <button class="panel-close" @click="closePanel">×</button>
          </div>
          <div class="list">
            <div v-for="card in dignityCards" :key="card.id" class="list-item" style="align-items: flex-start">
              <div>
                <div style="font-weight: 800">{{ card.title }}</div>
                <div class="muted" style="font-size: 13px; margin-top: 4px">{{ card.body }}</div>
                <div class="hint" style="margin-top: 4px">审稿：{{ card.reviewed_by }} · {{ card.reviewed_at }}</div>
              </div>
            </div>
          </div>
          <p class="hint" style="margin-top: 10px">庄重区内只做观礼、史料与讲解，请保持肃静，不骑乘载具、不进行小游戏。</p>
          <div class="row between" style="margin-top: 12px">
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
              <div class="sub">举报玩家</div>
              <h2>{{ infoPayload.targetNickname }}</h2>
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
          <div class="row between">
            <span class="hint">城主会在后台处理，处理过程留存审计。</span>
            <button class="btn coral" @click="submitReport">提交举报</button>
          </div>
        </div>
      </div>
    </div>

    <div class="toasts">
      <div v-for="t in store.toasts" :key="t.id" class="toast" :class="t.kind">{{ t.text }}</div>
    </div>
  </template>
</template>
