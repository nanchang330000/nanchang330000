<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useSessionStore, type MinigameResult } from '../stores/session';
import { playTone } from '../game/audio';
import { isHotspotActive } from '../game/hotspot';
import { exportFishingCard } from '../share/fishingCard';
import {
  biteQuality, biteStartMs, cstDayString, dailyFishingPool, FISHING_ALL_BONUS, FISHING_ATTEMPTS, FISHING_GOOD_MS, FISHING_PERFECT_MS,
  FISHING_POINTS, fishingQualityLabel, fishingScore, mulberry32, seededShuffle, type FishingOutcome,
} from '../game/fishing';

const props = defineProps<{ spotName?: string; spotId?: string }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const store = useSessionStore();
const cfg = computed(() => store.content!.minigames.mg_fishing);
const fishList = computed(() => cfg.value.fish ?? []);
const fishById = computed(() => new Map(fishList.value.map((f) => [f.id, f])));
const spot = computed(() => (store.content?.fishing_spots ?? []).find((s) => s.id === props.spotId) ?? null);
const spotsSlots = computed(() => spot.value?.slots ?? []);
const selectedSlotId = ref(spotsSlots.value[0]?.id ?? '');
watch(spotsSlots, (list) => {
  if (!list.some((s) => s.id === selectedSlotId.value)) selectedSlotId.value = list[0]?.id ?? '';
});
const selectedSlot = computed(() => spotsSlots.value.find((s) => s.id === selectedSlotId.value) ?? spotsSlots.value[0] ?? null);
const todayDay = computed(() => cstDayString(new Date(nowTick.value + store.serverOffsetMs)));
const localDailyIds = computed(() => {
  const sl = selectedSlot.value;
  const sp = spot.value;
  if (!sl || !sp) return [];
  return dailyFishingPool(sl.fish, todayDay.value, sp.id, sl.id);
});
const localDailyFish = computed(() => localDailyIds.value
  .map((id) => fishById.value.get(id))
  .filter((f): f is NonNullable<typeof f> => !!f));
const roundPool = ref<string[] | null>(null);
const roundFish = computed(() => {
  if (roundPool.value && roundPool.value.length) {
    const picked = roundPool.value
      .map((id) => fishById.value.get(id))
      .filter((f): f is NonNullable<typeof f> => !!f);
    if (picked.length) return picked;
  }
  if (localDailyFish.value.length) return localDailyFish.value;
  return fishList.value;
});
const caughtMap = computed(() => store.fishingCaught);
const compendium = computed(() => fishList.value.map((f) => ({
  ...f,
  caught: !!caughtMap.value[f.id],
  entry: caughtMap.value[f.id],
})));
const caughtCount = computed(() => Object.keys(caughtMap.value).filter((id) => fishById.value.has(id)).length);
const ATTEMPTS = computed(() => cfg.value.attempts ?? FISHING_ATTEMPTS);
const WINDOW_MS = computed(() => cfg.value.bite_window_ms ?? 1600);
const SLOT_MS = computed(() => cfg.value.slot_ms ?? 5200);
const START_MS = 500;

type Phase = 'intro' | 'playing' | 'submitting' | 'result' | 'error';
interface OutcomeNotice { attempt: number; outcome: FishingOutcome; fishName: string; at: number; early?: boolean }

const phase = ref<Phase>('intro');
const nowTick = ref(Date.now());
const errorText = ref('');
const sessionId = ref<string | null>(null);
const exporting = ref(false);
const canvasEl = ref<HTMLCanvasElement | null>(null);
const lastOutcome = ref<OutcomeNotice | null>(null);
const best = computed(() => store.bestScoreOf('mg_fishing'));

const S = reactive({
  elapsedMs: 0,
  jitters: [] as number[],
  order: [] as number[],
  outcomes: [] as (FishingOutcome | null)[],
  activeIdx: -1,
  biteActive: false,
  biteElapsed: 0,
  result: null as MinigameResult | null,
  round: 0,
});

const hotspotCfg = computed(() => cfg.value.hotspot);
const hotspotActive = computed(() => isHotspotActive(hotspotCfg.value, new Date(nowTick.value + store.serverOffsetMs)));
const hotspotLabel = computed(() => {
  const h = hotspotCfg.value;
  if (!h) return '';
  return `夜钓热点 ${h.start}–${h.end} · 收益 ×${h.multiplier}`;
});
const remaining = computed(() => Math.max(0, cfg.value.duration_s * 1000 - S.elapsedMs));
const timePct = computed(() => Math.max(0, Math.min(100, (remaining.value / (cfg.value.duration_s * 1000)) * 100)));
const bitePct = computed(() => Math.max(0, Math.min(100, (S.biteElapsed / WINDOW_MS.value) * 100)));
const caught = computed(() => S.outcomes.filter((o) => o && o !== 'miss').length);
const liveScore = computed(() => fishingScore(S.outcomes.map((o) => o ?? 'miss')));
const activeFish = computed(() => roundFish.value[S.order[S.activeIdx] ?? -1] ?? null);
const completedQuest = computed(() => store.content?.quests.find((q) => q.id === S.result?.quest_completed) ?? null);
const newCatches = computed(() => (S.result?.catches ?? []).filter((c) => c.is_new));
const newCatchNames = computed(() => newCatches.value.map((c) => fishById.value.get(c.fish_id)?.name ?? c.fish_id));
const statusText = computed(() => {
  if (S.biteActive) return '咬钩了！快提竿！';
  if (S.activeIdx >= 0) return '浮漂立稳，鱼正在靠近…';
  if (S.elapsedMs < START_MS) return '抛竿入水…';
  return '换饵再抛，等下一竿…';
});
const bannerText = computed(() => {
  const o = lastOutcome.value;
  if (!o) return '';
  if (o.outcome === 'miss') return o.early ? `提早提竿 · ${o.fishName} 被惊走了` : `脱钩 · ${o.fishName} 溜了`;
  return `${fishingQualityLabel(o.outcome)} · ${o.fishName} +${FISHING_POINTS[o.outcome]}`;
});

let raf = 0;
let startedAt = 0;
let clock: ReturnType<typeof setInterval> | null = null;
let bannerTimer: ReturnType<typeof setTimeout> | null = null;
const fx = { catchAt: 0, splashAt: 0 };

function slotStart(i: number): number {
  return START_MS + i * SLOT_MS.value;
}

function fishNameAt(i: number): string {
  const list = roundFish.value;
  const idx = S.order[i] ?? 0;
  return list[idx]?.name ?? '赣江鱼';
}

function fishAt(i: number): { id: string; name: string } {
  const list = roundFish.value;
  const idx = S.order[i] ?? 0;
  return list[idx] ?? { id: 'fish_jiang', name: '赣江鱼' };
}

function resetRound(seed: number): void {
  const rand = mulberry32(seed || 1234567);
  const n = ATTEMPTS.value;
  S.jitters = Array.from({ length: n }, () => rand());
  const fishTotal = Math.max(1, roundFish.value.length);
  const base = Array.from({ length: fishTotal }, (_, i) => i);
  const shuffled = seededShuffle(base, seed || 1234567);
  const order: number[] = [];
  for (let i = 0; i < n; i++) order.push(shuffled[i % shuffled.length]);
  S.order = order;
  S.outcomes = Array.from({ length: n }, () => null);
  S.elapsedMs = 0;
  S.activeIdx = -1;
  S.biteActive = false;
  S.biteElapsed = 0;
  S.result = null;
  lastOutcome.value = null;
  fx.catchAt = 0;
  fx.splashAt = 0;
}

async function start(): Promise<void> {
  errorText.value = '';
  phase.value = 'submitting';
  try {
    const sl = selectedSlot.value;
    const sp = spot.value;
    const s = await store.startMinigame('mg_fishing', sp && sl ? { spotId: sp.id, slotId: sl.id } : undefined);
    const daily = s.dailyFish && s.dailyFish.length
      ? s.dailyFish
      : (sp && sl ? dailyFishingPool(sl.fish, s.day ?? todayDay.value, sp.id, sl.id) : null);
    roundPool.value = daily;
    sessionId.value = s.sessionId;
    resetRound(s.seed || Math.floor(Math.random() * 2 ** 31));
    startedAt = performance.now();
    phase.value = 'playing';
  } catch (e) {
    errorText.value = e instanceof Error ? e.message : '开局失败';
    phase.value = 'error';
  }
}

function showNotice(notice: OutcomeNotice): void {
  lastOutcome.value = notice;
  if (bannerTimer) clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => {
    if (lastOutcome.value?.at === notice.at) lastOutcome.value = null;
  }, 1400);
}

function loop(now: number): void {
  if (phase.value === 'playing') {
    const elapsed = now - startedAt;
    S.elapsedMs = Math.floor(elapsed / 50) * 50;
    const total = cfg.value.duration_s * 1000;
    let active = -1;
    for (let i = 0; i < ATTEMPTS.value; i++) {
      if (S.outcomes[i] !== null) continue;
      const s = slotStart(i);
      const b0 = biteStartMs(s, S.jitters[i] ?? 0.5);
      const b1 = b0 + WINDOW_MS.value;
      if (elapsed >= b1) {
        S.outcomes[i] = 'miss';
        fx.splashAt = performance.now();
        showNotice({ attempt: i, outcome: 'miss', fishName: fishNameAt(i), at: performance.now() });
        playTone(180, 120, 'sawtooth', 0.07);
        continue;
      }
      if (elapsed >= s) { active = i; break; }
    }
    if (S.activeIdx !== active) {
      S.activeIdx = active;
      S.biteActive = false;
      S.biteElapsed = 0;
    }
    if (active >= 0) {
      const b0 = biteStartMs(slotStart(active), S.jitters[active] ?? 0.5);
      const inBite = elapsed >= b0 && elapsed < b0 + WINDOW_MS.value;
      if (inBite) {
        if (!S.biteActive) {
          S.biteActive = true;
          playTone(760, 70, 'sine', 0.08);
          setTimeout(() => { if (phase.value === 'playing') playTone(980, 90, 'sine', 0.08); }, 110);
        }
        S.biteElapsed = Math.floor((elapsed - b0) / 25) * 25;
      } else {
        S.biteActive = false;
        S.biteElapsed = 0;
      }
    } else {
      S.biteActive = false;
      S.biteElapsed = 0;
    }
    if (elapsed >= total || S.outcomes.every((o) => o !== null)) {
      void finish();
    }
  }
  draw(now);
  raf = requestAnimationFrame(loop);
}

function strike(): void {
  if (phase.value !== 'playing') return;
  const i = S.activeIdx;
  if (i < 0 || S.outcomes[i] !== null) return;
  const b0 = biteStartMs(slotStart(i), S.jitters[i] ?? 0.5);
  const b1 = b0 + WINDOW_MS.value;
  const elapsed = performance.now() - startedAt;
  if (elapsed < b0) {
    S.outcomes[i] = 'miss';
    fx.splashAt = performance.now();
    showNotice({ attempt: i, outcome: 'miss', fishName: fishNameAt(i), at: performance.now(), early: true });
    playTone(200, 150, 'sawtooth', 0.08);
    S.biteActive = false;
    S.biteElapsed = 0;
    S.activeIdx = -1;
    return;
  }
  if (elapsed > b1) return;
  const quality = biteQuality(elapsed - b0, WINDOW_MS.value);
  if (!quality) return;
  S.outcomes[i] = quality;
  fx.catchAt = performance.now();
  showNotice({ attempt: i, outcome: quality, fishName: fishNameAt(i), at: performance.now() });
  if (quality === 'perfect') {
    playTone(880, 80, 'triangle', 0.1);
    setTimeout(() => playTone(1180, 130, 'triangle', 0.09), 90);
  } else if (quality === 'good') {
    playTone(720, 110, 'triangle', 0.09);
  } else {
    playTone(560, 110, 'triangle', 0.08);
  }
  S.biteActive = false;
  S.biteElapsed = 0;
  S.activeIdx = -1;
  if (S.outcomes.every((o) => o !== null)) void finish();
}

async function exportCard(): Promise<void> {
  if (!S.result || exporting.value) return;
  exporting.value = true;
  try {
    await exportFishingCard({
      spotId: props.spotId,
      spotName: props.spotName || '赣江边',
      nickname: store.nickname,
      score: S.result.score,
      grade: S.result.grade,
      catches: S.outcomes.map((o, i) => ({ name: fishNameAt(i), quality: (o ?? 'miss') as FishingOutcome })),
      hotspotApplied: S.result.hotspot_applied,
      hotspotMultiplier: S.result.hotspot_multiplier,
    });
    store.toast('夜钓战报已导出 PNG', 'success');
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '导出失败', 'warn');
  } finally {
    exporting.value = false;
  }
}

async function finish(): Promise<void> {
  if (phase.value !== 'playing') return;
  phase.value = 'submitting';
  S.biteActive = false;
  for (let i = 0; i < S.outcomes.length; i++) if (S.outcomes[i] === null) S.outcomes[i] = 'miss';
  const outcomes = S.outcomes as FishingOutcome[];
  const score = fishingScore(outcomes);
  try {
    const res = await store.finishMinigame('mg_fishing', sessionId.value, score, outcomes.map((q, i) => ({
      attempt: i, fish: fishAt(i).id, quality: q,
    })));
    S.result = res;
    phase.value = 'result';
    S.round += 1;
    if (res.quest_completed) {
      const q = store.content?.quests.find((x) => x.id === res.quest_completed);
      if (q) store.toast(`任务完成：${q.title}，奖励 ${q.reward} 洪城币`, 'success');
    }
  } catch (e) {
    errorText.value = e instanceof Error ? e.message : '结算失败';
    phase.value = 'error';
  }
}

function onKey(e: KeyboardEvent): void {
  if (e.code === 'Escape') { e.preventDefault(); emit('close'); return; }
  if (phase.value !== 'playing') return;
  const target = e.target as HTMLElement | null;
  if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
  if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); strike(); }
}

// ---------- night river canvas ----------

const stars = Array.from({ length: 56 }, (_, i) => ({
  x: ((i * 37 + 11) % 100) / 100,
  y: ((i * 61 + 7) % 53) / 100,
  r: 0.5 + ((i * 17) % 10) / 16,
  ph: i * 0.73,
}));

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawSkyline(ctx: CanvasRenderingContext2D, w: number, baseY: number): void {
  for (let i = 0; i < 17; i++) {
    const bw = 22 + ((i * 31) % 26);
    const bh = 16 + ((i * 47) % 54);
    const bx = i * (w / 16) - 8;
    ctx.fillStyle = i % 3 === 0 ? '#0a2034' : '#081c2e';
    ctx.fillRect(bx, baseY - bh, bw, bh);
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(242, 193, 78, .5)';
      ctx.fillRect(bx + bw / 2 - 0.8, baseY - bh - 5, 1.6, 5);
    }
    for (let r = 0; r < Math.floor(bh / 8); r++) {
      for (let c = 0; c < 2; c++) {
        if ((i * 5 + r * 7 + c * 3) % 7 < 2) continue;
        ctx.fillStyle = (i + r + c) % 3 === 0 ? 'rgba(242, 193, 78, .45)' : 'rgba(255, 230, 170, .22)';
        ctx.fillRect(bx + 4 + (c * (bw - 12)) / 2, baseY - bh + 4 + r * 8, 3.5, 2.5);
      }
    }
  }
}

function drawPagoda(ctx: CanvasRenderingContext2D, cx: number, baseY: number): void {
  const tiers = [{ w: 86, h: 24 }, { w: 66, h: 21 }, { w: 48, h: 18 }];
  let y = baseY;
  for (let i = 0; i < tiers.length; i++) {
    const { w, h } = tiers[i];
    ctx.fillStyle = '#0a2034';
    ctx.fillRect(cx - w / 2, y - h, w, h);
    ctx.fillStyle = 'rgba(242, 193, 78, .72)';
    for (let k = -1; k <= 1; k++) ctx.fillRect(cx + k * (w / 4) - 2, y - h + 6, 5, 8);
    ctx.fillStyle = '#1f5c4b';
    ctx.beginPath();
    ctx.moveTo(cx - w / 2 - 10, y - h + 2);
    ctx.quadraticCurveTo(cx - w / 2 - 4, y - h - 4, cx - w / 2, y - h - 2);
    ctx.lineTo(cx + w / 2, y - h - 2);
    ctx.quadraticCurveTo(cx + w / 2 + 4, y - h - 4, cx + w / 2 + 10, y - h + 2);
    ctx.lineTo(cx + w / 2 - 2, y - h + 4);
    ctx.lineTo(cx - w / 2 + 2, y - h + 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(242, 193, 78, .45)';
    ctx.fillRect(cx - w / 2 - 8, y - h + 2, w + 16, 1.5);
    y -= h + 1;
  }
  ctx.strokeStyle = '#f2c14e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, y + 1);
  ctx.lineTo(cx, y - 12);
  ctx.stroke();
  ctx.fillStyle = '#f2c14e';
  ctx.beginPath();
  ctx.arc(cx, y - 13, 2.4, 0, Math.PI * 2);
  ctx.fill();
}

function drawTwinTowers(ctx: CanvasRenderingContext2D, cx: number, baseY: number): void {
  const towers = [{ x: cx - 24, w: 30, h: 112 }, { x: cx + 18, w: 28, h: 98 }];
  for (const t of towers) {
    const g = ctx.createLinearGradient(t.x, baseY - t.h, t.x, baseY);
    g.addColorStop(0, '#12314d');
    g.addColorStop(1, '#091d30');
    ctx.fillStyle = g;
    ctx.fillRect(t.x, baseY - t.h, t.w, t.h);
    ctx.fillStyle = '#0f2a43';
    ctx.fillRect(t.x + 4, baseY - t.h - 8, t.w - 8, 8);
    ctx.fillRect(t.x + 9, baseY - t.h - 14, t.w - 18, 6);
    ctx.strokeStyle = 'rgba(242, 193, 78, .6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(t.x + t.w / 2, baseY - t.h - 14);
    ctx.lineTo(t.x + t.w / 2, baseY - t.h - 30);
    ctx.stroke();
    for (let row = 0; row < Math.floor(t.h / 9); row++) {
      for (let col = 0; col < 3; col++) {
        if ((row * 7 + col * 5 + Math.round(t.x)) % 5 === 0) continue;
        ctx.fillStyle = row % 3 === 0 ? 'rgba(242, 193, 78, .62)' : 'rgba(255, 224, 150, .3)';
        ctx.fillRect(t.x + 4 + (col * (t.w - 8)) / 3 + 1, baseY - t.h + 6 + row * 9, 4, 3);
      }
    }
  }
  ctx.fillStyle = '#0c2439';
  ctx.fillRect(cx - 8, baseY - 42, 28, 42);
}

function drawFerrisWheel(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, now: number): void {
  const rot = now * 0.00012;
  ctx.strokeStyle = 'rgba(200, 215, 230, .42)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx - r * 0.55, cy + r * 1.55);
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + r * 0.55, cy + r * 1.55);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(242, 193, 78, .8)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(200, 220, 235, .3)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
  ctx.stroke();
  const colors = ['#e8543e', '#f2c14e', '#2fb39a', '#4f86e8', '#ff9f68', '#8e7be8'];
  for (let i = 0; i < 16; i++) {
    const a = rot + (i / 16) * Math.PI * 2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    ctx.strokeStyle = 'rgba(200, 220, 235, .25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.fillStyle = colors[i % colors.length];
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(px, py, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#f2c14e';
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawFishShadow(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(0.12);
  ctx.fillStyle = 'rgba(3, 14, 24, .5)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 18 * scale, 6.5 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-15 * scale, 0);
  ctx.lineTo(-26 * scale, -6 * scale);
  ctx.lineTo(-26 * scale, 6 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function draw(now: number): void {
  const canvas = canvasEl.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(280, rect.width || 600);
  const h = Math.max(180, rect.height || 250);
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const hy = h * 0.48;
  const moonX = w * 0.8;
  const moonY = h * 0.16;

  // 夜空
  const sky = ctx.createLinearGradient(0, 0, 0, hy);
  sky.addColorStop(0, '#061525');
  sky.addColorStop(0.6, '#0d2b45');
  sky.addColorStop(1, '#1c4868');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, hy);

  for (const st of stars) {
    const a = 0.28 + 0.32 * Math.sin(now * 0.001 + st.ph);
    ctx.fillStyle = `rgba(255, 246, 214, ${Math.max(0.08, a)})`;
    ctx.beginPath();
    ctx.arc(st.x * w, st.y * hy, st.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 月亮与光晕
  const moonGlow = ctx.createRadialGradient(moonX, moonY, 2, moonX, moonY, h * 0.42);
  moonGlow.addColorStop(0, 'rgba(255, 240, 200, .42)');
  moonGlow.addColorStop(0.35, 'rgba(255, 230, 170, .14)');
  moonGlow.addColorStop(1, 'rgba(255, 230, 170, 0)');
  ctx.fillStyle = moonGlow;
  ctx.fillRect(moonX - h * 0.5, 0, h, hy);
  ctx.fillStyle = '#fff2cf';
  ctx.beginPath();
  ctx.arc(moonX, moonY, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(230, 205, 160, .35)';
  ctx.beginPath();
  ctx.arc(moonX - 5, moonY - 3, 3, 0, Math.PI * 2);
  ctx.arc(moonX + 5, moonY + 4, 2.2, 0, Math.PI * 2);
  ctx.fill();
  // 流云
  ctx.fillStyle = 'rgba(210, 228, 245, .07)';
  const cloudX = ((now * 0.006) % (w + 180)) - 90;
  ctx.beginPath();
  ctx.ellipse(cloudX, h * 0.13, 64, 8, 0, 0, Math.PI * 2);
  ctx.ellipse(cloudX + 50, h * 0.15, 40, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // 天际线剪影
  drawSkyline(ctx, w, hy);
  if (props.spotId === 'fish_qiushui') {
    drawTwinTowers(ctx, w * 0.32, hy);
  } else if (props.spotId === 'fish_tengwangge') {
    drawPagoda(ctx, w * 0.24, hy);
  } else if (props.spotId === 'fish_ncstar') {
    drawFerrisWheel(ctx, w * 0.74, hy - 42, 40, now);
  } else {
    drawPagoda(ctx, w * 0.24, hy);
  }

  // 江面
  const water = ctx.createLinearGradient(0, hy, 0, h);
  water.addColorStop(0, '#163e5b');
  water.addColorStop(0.5, '#0c2942');
  water.addColorStop(1, '#061524');
  ctx.fillStyle = water;
  ctx.fillRect(0, hy, w, h - hy);

  // 月光倒影
  for (let k = 0; k < 16; k++) {
    const y = hy + 5 + k * ((h - hy - 12) / 16);
    const rw = 8 + k * 2.1;
    const rx = moonX + Math.sin(now * 0.0018 + k * 0.9) * 4;
    ctx.fillStyle = `rgba(255, 220, 150, ${Math.max(0.03, 0.24 - k * 0.013)})`;
    roundRect(ctx, rx - rw / 2, y, rw, 2.2, 1.1);
    ctx.fill();
  }
  // 水波
  ctx.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    const y = hy + 10 + i * ((h - hy - 20) / 7);
    ctx.strokeStyle = `rgba(160, 205, 230, ${0.12 - i * 0.008})`;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 16) {
      const wy = y + Math.sin(x * 0.02 + now * 0.0009 + i * 1.3) * 1.8;
      if (x === 0) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
  }

  // 浮漂状态计算
  let biting = false;
  let preBite = -1;
  if (phase.value === 'playing' && S.activeIdx >= 0 && S.outcomes[S.activeIdx] === null) {
    const i = S.activeIdx;
    const b0 = biteStartMs(slotStart(i), S.jitters[i] ?? 0.5);
    const b1 = b0 + WINDOW_MS.value;
    const e = now - startedAt;
    if (e >= b0 && e < b1) biting = true;
    else if (e >= b0 - 1300 && e < b0) preBite = (e - (b0 - 1300)) / 1300;
  }

  const floatX = w * 0.44;
  const baseFloatY = h * 0.64;
  let floatY = baseFloatY + Math.sin(now * 0.0026) * 1.5;
  if (preBite >= 0) floatY += preBite * 2.2 + Math.sin(now * 0.02) * 1.2;
  if (biting) floatY += 7 + Math.sin(now * 0.045) * 2.4;

  // 水面涟漪
  const idleT = (now % 1900) / 1900;
  ctx.strokeStyle = `rgba(200, 230, 245, ${0.26 * (1 - idleT)})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(floatX, baseFloatY + 5, 6 + idleT * 28, 2.5 + idleT * 9, 0, 0, Math.PI * 2);
  ctx.stroke();

  if (preBite >= 0) drawFishShadow(ctx, floatX + 96 * (1 - preBite), floatY + 20 + Math.sin(now * 0.012) * 2, 1 - preBite * 0.35);
  if (biting) {
    const rt = (now % 760) / 760;
    ctx.strokeStyle = `rgba(255, 214, 107, ${0.55 * (1 - rt)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(floatX, baseFloatY + 6, 10 + rt * 38, 4 + rt * 12, 0, 0, Math.PI * 2);
    ctx.stroke();
    drawFishShadow(ctx, floatX + Math.sin(now * 0.018) * 16, floatY + 27, 1);
  }

  // 钓竿与鱼线
  const tipX = w * 0.66;
  const tipY = h * 0.16;
  const lineSag = biting ? 10 : 22;
  ctx.strokeStyle = 'rgba(220, 236, 248, .45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.quadraticCurveTo((tipX + floatX) / 2 + 16, (tipY + floatY) / 2 + lineSag, floatX, floatY - 13);
  ctx.stroke();

  ctx.strokeStyle = '#120c08';
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.94, h + 6);
  ctx.quadraticCurveTo(w * 0.84, h * 0.46, tipX, tipY);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(140, 102, 64, .55)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(w * 0.935, h + 2);
  ctx.quadraticCurveTo(w * 0.835, h * 0.46, tipX + 1, tipY + 2);
  ctx.stroke();
  ctx.lineCap = 'butt';

  // 浮漂
  ctx.strokeStyle = 'rgba(225, 242, 252, .5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(floatX, baseFloatY + 5, 5, 2, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#f2c14e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(floatX, floatY - 20);
  ctx.lineTo(floatX, floatY - 9);
  ctx.stroke();
  ctx.fillStyle = '#e8543e';
  roundRect(ctx, floatX - 2.4, floatY - 11, 4.8, 9, 2.2);
  ctx.fill();
  ctx.fillStyle = '#f6f1e6';
  roundRect(ctx, floatX - 2.2, floatY - 2, 4.4, 6, 2);
  ctx.fill();
  if (biting) {
    const pulse = 15 + Math.sin(now * 0.02) * 3;
    ctx.strokeStyle = 'rgba(255, 214, 107, .85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(floatX, floatY - 4, pulse, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 中鱼水花与跃鱼
  const catchT = (now - fx.catchAt) / 700;
  if (fx.catchAt > 0 && catchT >= 0 && catchT < 1) {
    ctx.strokeStyle = `rgba(200, 235, 255, ${0.6 * (1 - catchT)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(floatX, baseFloatY + 5, 10 + catchT * 46, 4 + catchT * 14, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (let k = 0; k < 12; k++) {
      const spread = (k - 5.5) / 5.5;
      const px = floatX + spread * 34 * catchT;
      const py = baseFloatY - Math.sin(Math.PI * catchT) * (22 + ((k * 13) % 14));
      ctx.fillStyle = `rgba(214, 240, 255, ${0.9 * (1 - catchT)})`;
      ctx.beginPath();
      ctx.arc(px, py, 1.6 + ((k * 7) % 5) * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    const fishX = floatX + 54 * catchT;
    const fishY = baseFloatY - Math.sin(Math.PI * catchT) * 42;
    ctx.save();
    ctx.translate(fishX, fishY);
    ctx.rotate(-0.45 - catchT * 0.9);
    ctx.fillStyle = `rgba(222, 242, 252, ${0.9 * (1 - catchT * 0.6)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 11, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(-18, -5);
    ctx.lineTo(-18, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const splashT = (now - fx.splashAt) / 520;
  if (fx.splashAt > 0 && splashT >= 0 && splashT < 1) {
    ctx.strokeStyle = `rgba(210, 235, 250, ${0.45 * (1 - splashT)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(floatX, baseFloatY + 5, 6 + splashT * 26, 2.5 + splashT * 8, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 近景木栈台与夜灯
  const dockY = h - 34;
  ctx.fillStyle = '#20140c';
  ctx.fillRect(0, dockY, w, 34);
  ctx.strokeStyle = 'rgba(120, 80, 44, .42)';
  ctx.lineWidth = 1;
  for (let x = 20; x < w + 40; x += 46) {
    ctx.beginPath();
    ctx.moveTo(x, dockY);
    ctx.lineTo(x - 8, h);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255, 174, 88, .14)';
  ctx.beginPath();
  ctx.ellipse(w - 52, dockY + 16, 74, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd27a';
  roundRect(ctx, w - 62, dockY + 8, 14, 18, 5);
  ctx.fill();
  ctx.fillStyle = '#2b1a0f';
  ctx.fillRect(w - 64, dockY + 5, 18, 4);

  // 暗角
  const vignette = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.3, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, .34)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
  clock = setInterval(() => { nowTick.value = Date.now(); }, 1000);
  raf = requestAnimationFrame(loop);
  if (store.isLoggedIn) {
    void store.loadFishingCollection().catch(() => { /* keep previous collection on network error */ });
  }
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  cancelAnimationFrame(raf);
  if (clock) clearInterval(clock);
  if (bannerTimer) clearTimeout(bannerTimer);
});
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card fishing-panel">
      <div class="panel-head">
        <div>
          <h2>赣江夜钓 · 看漂提竿</h2>
          <div class="sub">{{ props.spotName || '赣江边' }} · {{ cfg.duration_s }} 秒一局 · 每日前 {{ cfg.daily_rewarded_rounds }} 局有洪城币</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div class="row wrap" style="margin-bottom: 10px">
        <span class="chip" :class="hotspotActive ? 'gold' : ''">{{ hotspotLabel }}</span>
        <span class="chip" :class="hotspotActive ? 'jade' : ''">
          {{ hotspotActive ? '热点进行中 · 结算收益 ×' + (hotspotCfg?.multiplier ?? 1) : '非热点时段 · ' + (hotspotCfg?.start ?? '') + ' 后再来' }}
        </span>
      </div>

      <div class="fish-stage" :class="{ biting: S.biteActive }" @click="strike">
        <canvas ref="canvasEl" class="fish-canvas" aria-hidden="true"></canvas>
        <div class="fish-hud">
          <span class="fish-attempts" aria-label="抛竿进度">
            <i v-for="(o, i) in S.outcomes" :key="i"
               :class="[o || 'pending', S.activeIdx === i && !o ? 'current' : '']">{{ i + 1 }}</i>
          </span>
          <span class="fish-clock mono">{{ (remaining / 1000).toFixed(1) }}s</span>
        </div>
        <div v-if="phase === 'playing' || phase === 'submitting'" class="fish-status" :class="{ hot: S.biteActive }">
          <b>{{ statusText }}</b>
          <small v-if="S.activeIdx >= 0 && activeFish">
            {{ S.biteActive ? activeFish.name + ' · ' + (activeFish.hint || '') : '第 ' + (S.activeIdx + 1) + ' 竿 · ' + activeFish.name + '（' + activeFish.rarity + '）' }}
          </small>
          <small v-else>握稳鱼竿，准备下一竿…</small>
        </div>
        <div v-else-if="phase === 'intro'" class="fish-status">
          <b>夜色正好，江风微凉</b>
          <small>{{ store.touchUi ? '点击水面提竿' : '点击水面或按 Space 提竿' }}</small>
        </div>
        <div v-else-if="phase === 'result'" class="fish-status">
          <b>收竿清点渔获</b>
          <small>最佳成绩 {{ best || 0 }} 分</small>
        </div>
        <div v-if="lastOutcome && phase === 'playing'" :key="lastOutcome.at" class="fish-banner" :class="lastOutcome.outcome">
          {{ bannerText }}
        </div>
        <div v-if="phase === 'playing'" class="fish-meter">
          <div class="fish-meter-track">
            <i class="zone perfect" /><i class="zone good" /><i class="zone ok" />
            <b v-if="S.biteActive" class="fish-meter-cursor" :style="{ left: Math.min(100, bitePct) + '%' }" />
          </div>
          <div class="fish-meter-labels">
            <span>完美 +{{ FISHING_POINTS.perfect }}</span>
            <span>不错 +{{ FISHING_POINTS.good }}</span>
            <span>上鱼 +{{ FISHING_POINTS.ok }}</span>
            <span>错过</span>
          </div>
        </div>
      </div>

      <div v-if="phase === 'playing' || phase === 'submitting'" class="mg-timer" style="margin-top: 12px">
        <i :style="{ width: timePct + '%' }" />
      </div>

      <div v-if="phase === 'intro'">
        <div v-if="spotsSlots.length > 0" class="fish-slots" :class="{ 'is-touch': store.touchUi }">
          <div class="fish-slots-head">
            <b>选个钓位</b>
            <span class="hint">不同钓位鱼情不同，每天换一波</span>
          </div>
          <div class="fish-slot-list">
            <button
              v-for="sl in spotsSlots"
              :key="sl.id"
              class="fish-slot-btn"
              :class="{ active: selectedSlot?.id === sl.id }"
              @click="selectedSlotId = sl.id"
            >{{ sl.name }}</button>
          </div>
          <p v-if="selectedSlot" class="fish-slot-intro">{{ selectedSlot.intro }}</p>
          <div v-if="localDailyFish.length" class="fish-today">
            <span class="hint">今日鱼情 · {{ todayDay }}</span>
            <div class="fish-fishlist">
              <span v-for="f in localDailyFish" :key="f.id" class="chip">{{ f.name }} · {{ f.rarity }}</span>
            </div>
          </div>
        </div>
        <p>
          <b>玩法：</b>一局 {{ ATTEMPTS }} 竿，每竿水面先有鱼影靠近，浮漂猛沉时<span v-if="store.touchUi">点击水面提竿</span><span v-else>按 <span class="keycap">Space</span> 或点击水面提竿</span>。
          起竿越快评价越高：{{ (FISHING_PERFECT_MS / 1000).toFixed(1) }} 秒内 <b>完美 +{{ FISHING_POINTS.perfect }}</b>，{{ (FISHING_GOOD_MS / 1000).toFixed(1) }} 秒内 <b>不错 +{{ FISHING_POINTS.good }}</b>，咬钩窗口内 <b>上鱼 +{{ FISHING_POINTS.ok }}</b>。
          鱼还没咬钩就提竿会惊跑它；{{ ATTEMPTS }} 条全中再 <b>+{{ FISHING_ALL_BONUS }}</b>。
        </p>
        <div class="row between" style="margin-top: 14px">
          <span class="hint">最高分：{{ best || 0 }}</span>
          <button class="btn gold" @click="start">抛竿，开钓！</button>
        </div>
      </div>

      <div v-else-if="phase === 'playing' || phase === 'submitting'" class="row between fish-action-bar" :class="{ 'is-touch': store.touchUi }" style="margin-top: 10px">
        <span class="hint fish-score-line">本局得分 <b class="mono" style="color: var(--ink)">{{ liveScore }}</b> · 已上鱼 {{ caught }}/{{ ATTEMPTS }}</span>
        <button class="btn gold sm fish-strike-btn" :class="{ pulse: S.biteActive }" @click.stop="strike">{{ S.biteActive ? '提竿！' : '等待咬钩…' }}</button>
      </div>

      <div v-else-if="phase === 'result' && S.result">
        <div class="fish-result">
          <div class="mg-result-big">{{ S.result.grade }}</div>
          <div class="fish-result-main">
            <p><b style="font-size: 22px">{{ S.result.score }}</b> 分 · 上鱼 {{ caught }}/{{ ATTEMPTS }} · 洪城币 +{{ S.result.reward }}</p>
            <p v-if="S.result.hotspot_applied" class="chip gold" style="display: table; margin: 4px 0">
              夜钓热点 ×{{ S.result.hotspot_multiplier }} · 基础奖励 {{ S.result.base_reward }} 洪城币
            </p>
            <p v-if="completedQuest" class="chip jade" style="display: table; margin: 4px 0">
              任务完成：{{ completedQuest.title }} +{{ completedQuest.reward }} 洪城币
            </p>
            <div class="fish-caught-list">
              <span v-for="(o, i) in S.outcomes" :key="i" class="fish-caught" :class="o || 'pending'">
                {{ fishNameAt(i) }}<small>{{ o ? fishingQualityLabel(o) : '未抛竿' }}</small>
              </span>
            </div>
            <p v-if="newCatches.length" class="chip gold" style="display: table; margin: 6px 0">
              新收录：{{ newCatchNames.join('、') }} · 图鉴 {{ caughtCount }}/{{ store.fishingTotal || fishList.length }}
            </p>
          </div>
        </div>
        <div v-if="spotsSlots.length > 0" class="fish-slots fish-slots-compact" :class="{ 'is-touch': store.touchUi }">
          <div class="fish-slot-list">
            <button
              v-for="sl in spotsSlots"
              :key="sl.id"
              class="fish-slot-btn"
              :class="{ active: selectedSlot?.id === sl.id }"
              @click="selectedSlotId = sl.id"
            >{{ sl.name }}</button>
          </div>
          <p v-if="selectedSlot" class="fish-slot-intro">{{ selectedSlot.intro }}</p>
        </div>
        <div class="row between" style="margin-top: 12px">
          <span class="hint">最佳成绩 {{ S.result.best_score }} · 今日第 {{ S.result.rewarded_rounds_today }} 局</span>
          <div class="row">
            <button class="btn ghost" :disabled="exporting" @click="exportCard">{{ exporting ? '导出中…' : '导出战报 PNG' }}</button>
            <button class="btn ghost" @click="emit('close')">收竿离开</button>
            <button class="btn gold" @click="start">再钓一局</button>
          </div>
        </div>
        <p v-if="S.result.rewarded_rounds_today >= cfg.daily_rewarded_rounds" class="hint" style="margin-top: 8px">今日奖励已领满，明天再来。</p>
      </div>

      <div v-else-if="phase === 'error'">
        <p class="error-text">{{ errorText }}</p>
        <div class="row between">
          <button class="btn ghost" @click="emit('close')">离开</button>
          <button class="btn gold" @click="start">重新开钓</button>
        </div>
      </div>

      <div class="fish-compendium">
        <div class="row between" style="margin-bottom: 6px">
          <b>赣江鱼类图鉴</b>
          <span class="hint">已收录 {{ caughtCount }}/{{ store.fishingTotal || fishList.length }}</span>
        </div>
        <div class="fish-compendium-grid">
          <span
            v-for="f in compendium"
            :key="f.id"
            class="chip fish-compendium-item"
            :class="{ caught: f.caught }"
          >
            <template v-if="f.caught">{{ f.name }} · {{ f.rarity }}<small v-if="f.entry"> ×{{ f.entry.count }}</small></template>
            <template v-else>未收录 · {{ f.rarity }}</template>
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fishing-panel { width: min(680px, 100%); }
.fish-stage {
  position: relative; height: 250px; border-radius: 18px; overflow: hidden;
  background: #07172b; border: 1px solid #21384f; cursor: pointer; user-select: none;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .04), 0 14px 30px rgba(7, 20, 36, .26);
}
.fish-canvas { display: block; width: 100%; height: 100%; }
.fish-hud {
  position: absolute; top: 10px; left: 12px; right: 12px;
  display: flex; align-items: center; justify-content: space-between; pointer-events: none;
}
.fish-attempts { display: flex; gap: 5px; }
.fish-attempts i {
  width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center;
  font: 700 10px/1 var(--mono); font-style: normal;
  color: rgba(255, 255, 255, .62); background: rgba(255, 255, 255, .12);
  border: 1px solid rgba(255, 255, 255, .18); backdrop-filter: blur(4px);
  transition: background 160ms ease, color 160ms ease, border-color 160ms ease;
}
.fish-attempts i.current { border-color: rgba(242, 193, 78, .85); color: #ffe6a8; box-shadow: 0 0 0 3px rgba(242, 193, 78, .18); }
.fish-attempts i.perfect { background: #f2c14e; color: #2b2208; border-color: #ffe7a8; }
.fish-attempts i.good { background: #57c7a4; color: #0b2a22; border-color: #b6efdc; }
.fish-attempts i.ok { background: #7fa8da; color: #0c2038; border-color: #cfe2ff; }
.fish-attempts i.miss { background: rgba(232, 84, 62, .82); color: #fff; border-color: #ffb5a6; }
.fish-clock {
  font: 700 12px var(--mono); color: rgba(255, 255, 255, .88);
  background: rgba(6, 18, 32, .55); padding: 4px 9px; border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, .14);
}
.fish-status {
  position: absolute; left: 13px; bottom: 38px; display: flex; flex-direction: column; gap: 2px;
  pointer-events: none; color: #eaf4fb; text-shadow: 0 2px 10px rgba(0, 0, 0, .65);
}
.fish-status b { font-family: var(--serif); font-size: 19px; letter-spacing: .03em; }
.fish-status small { font-size: 11px; color: rgba(214, 232, 245, .84); }
.fish-status.hot b { color: #ffd66b; animation: fish-pulse .45s ease-in-out infinite alternate; }
.fish-banner {
  position: absolute; left: 50%; top: 34%; transform: translate(-50%, -50%);
  padding: 7px 16px; border-radius: 999px; font-size: 14px; font-weight: 800; letter-spacing: .04em;
  white-space: nowrap; pointer-events: none; color: #fff;
  background: rgba(8, 22, 36, .74); border: 1px solid rgba(255, 255, 255, .22);
  backdrop-filter: blur(6px); animation: fish-banner-in 1.4s var(--ease-out) both;
}
.fish-banner.perfect { border-color: #f2c14e; color: #ffe08a; box-shadow: 0 0 22px rgba(242, 193, 78, .35); }
.fish-banner.good { border-color: #57c7a4; color: #9df0d3; }
.fish-banner.ok { border-color: #8eb4e8; color: #cfe2ff; }
.fish-banner.miss { border-color: #e8543e; color: #ffb9aa; }
.fish-meter { position: absolute; left: 13px; right: 13px; bottom: 9px; pointer-events: none; }
.fish-meter-track {
  position: relative; height: 8px; border-radius: 999px; overflow: hidden;
  background: rgba(255, 255, 255, .12); box-shadow: 0 0 0 1px rgba(255, 255, 255, .12);
}
.fish-meter-track .zone { position: absolute; top: 0; bottom: 0; display: block; }
.fish-meter-track .zone.perfect { left: 0; width: 18.75%; background: #f2c14e; }
.fish-meter-track .zone.good { left: 18.75%; width: 31.25%; background: #57c7a4; }
.fish-meter-track .zone.ok { left: 50%; width: 50%; background: #6f8ba8; }
.fish-meter-cursor {
  position: absolute; top: -3px; width: 4px; height: 14px; margin-left: -2px;
  border-radius: 2px; background: #fff; box-shadow: 0 0 8px #fff;
}
.fish-meter-labels {
  display: flex; justify-content: space-between; gap: 6px; margin-top: 4px;
  font-size: 10px; color: rgba(226, 239, 248, .74);
}
.fish-fishlist { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.fish-slots { margin-bottom: 12px; padding: 10px 12px; border-radius: 12px; background: #f4efe2; border: 1px solid #e4dcc8; }
.fish-slots-compact { margin-top: 12px; }
.fish-slots-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.fish-slot-list { display: flex; flex-wrap: wrap; gap: 6px; }
.fish-slot-btn {
  padding: 5px 12px; border-radius: 999px; border: 1px solid #d8cfb9; background: #fffdf7;
  font: 600 12px/1.2 inherit; color: var(--ink); cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: border-color 150ms ease, background 150ms ease, color 150ms ease, transform 110ms ease;
}
.fish-slot-btn:active { transform: scale(0.96); }
.fish-slots.is-touch .fish-slot-btn { min-height: 40px; padding: 8px 14px; font-size: 13px; }
.fish-slot-btn.active { border-color: var(--ink); background: #2b2f36; color: #fff6e0; }
.fish-strike-btn { -webkit-tap-highlight-color: transparent; transition: transform 110ms ease, box-shadow 140ms ease; }
.fish-strike-btn:active { transform: scale(0.96); }
.fish-action-bar.is-touch {
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
}
.fish-action-bar.is-touch .fish-score-line {
  text-align: center;
}
.fish-action-bar.is-touch .fish-strike-btn {
  width: 100%;
  min-height: 50px;
  justify-content: center;
  font-size: 15px;
  font-weight: 900;
  border-radius: 14px;
}
.fish-action-bar.is-touch .fish-strike-btn.pulse {
  box-shadow: 0 0 0 3px rgba(242, 193, 78, .48), 0 8px 20px rgba(242, 193, 78, .28);
}
.fish-slot-intro { margin: 7px 0 0; font-size: 12px; color: var(--muted); line-height: 1.55; }
.fish-today { margin-top: 8px; }
.fish-compendium { margin-top: 14px; padding-top: 12px; border-top: 1px dashed #ddd3be; }
.fish-compendium-grid { display: flex; flex-wrap: wrap; gap: 6px; }
.fish-compendium-item { opacity: .62; }
.fish-compendium-item.caught { opacity: 1; border-color: #b9a06a; background: #fbf3d9; font-weight: 700; }
.fish-compendium-item small { font-weight: 600; color: var(--muted); }
.fish-result { display: flex; align-items: center; gap: 18px; }
.fish-result .mg-result-big { min-width: 70px; font-size: 64px; }
.fish-result-main { flex: 1; min-width: 0; }
.fish-result-main p { margin: 4px 0; }
.fish-caught-list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.fish-caught {
  display: flex; flex-direction: column; gap: 1px; padding: 5px 9px;
  border-radius: 10px; background: #f4efe2; border: 1px solid #e4dcc8;
  font-size: 11px; font-weight: 700; color: var(--ink);
}
.fish-caught small { font-weight: 600; color: var(--muted); font-size: 10px; }
.fish-caught.perfect { border-color: #e8c56a; background: #fbf3d9; }
.fish-caught.good { border-color: #a9d9c8; background: #e9f6f1; }
.fish-caught.ok { border-color: #bccfe8; background: #eef4fb; }
.fish-caught.miss { opacity: .58; }
.btn.pulse { animation: fish-pulse .35s ease-in-out infinite alternate; }
@keyframes fish-banner-in {
  0% { opacity: 0; transform: translate(-50%, -30%) scale(.86); }
  14% { opacity: 1; transform: translate(-50%, -50%) scale(1.04); }
  22% { transform: translate(-50%, -50%) scale(1); }
  78% { opacity: 1; }
  100% { opacity: 0; transform: translate(-50%, -62%) scale(.98); }
}
@keyframes fish-pulse { from { transform: scale(1); } to { transform: scale(1.06); } }
@media (max-width: 520px) {
  .fish-slot-btn { min-height: 40px; padding: 8px 14px; font-size: 13px; }
  .fish-action-bar { flex-direction: column; align-items: stretch; gap: 8px; }
  .fish-action-bar .fish-score-line { text-align: center; }
  .fish-action-bar .fish-strike-btn {
    width: 100%; min-height: 50px; justify-content: center;
    font-size: 15px; font-weight: 900; border-radius: 14px;
  }
  .fish-action-bar .fish-strike-btn.pulse {
    box-shadow: 0 0 0 3px rgba(242, 193, 78, .48), 0 8px 20px rgba(242, 193, 78, .28);
  }
}
@media (prefers-reduced-motion: reduce) {
  .fish-status.hot b,
  .btn.pulse,
  .fish-strike-btn.pulse {
    animation: none;
  }
}
</style>
