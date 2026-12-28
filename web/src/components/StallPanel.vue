<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useSessionStore, type MinigameResult } from '../stores/session';
import { playTone, playVoice, resolveVoiceUrl } from '../game/audio';
import { isHotspotActive } from '../game/hotspot';

const props = defineProps<{ stallName?: string; voiceId?: string }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const store = useSessionStore();
const cfg = computed(() => store.content!.minigames.mg_stall);
const foods = computed(() => (cfg.value.foods ?? [])
  .map((id) => store.content!.foods.find((f) => f.id === id))
  .filter((f): f is NonNullable<typeof f> => !!f));
const windowMs = computed(() => cfg.value.customer_window_ms ?? 3500);
const SLOT_MS = 3800;
const START_MS = 400;
const HIT_POINTS = 15;
const ALL_BONUS = 10;

type Phase = 'intro' | 'playing' | 'submitting' | 'result' | 'error';
const phase = ref<Phase>('intro');
const errorText = ref('');
const sessionId = ref<string | null>(null);
const lastPick = ref<{ idx: number; ok: boolean } | null>(null);
const nowTick = ref(Date.now());
let raf = 0;
let startedAt = 0;
let clock: ReturnType<typeof setInterval> | null = null;

const S = reactive({
  elapsedMs: 0,
  order: [] as number[],
  states: [] as ('pending' | 'hit' | 'miss')[],
  activeIdx: -1,
  hits: 0,
  result: null as MinigameResult | null,
  round: 0,
});

const hotspotCfg = computed(() => cfg.value.hotspot);
const hotspotActive = computed(() => isHotspotActive(hotspotCfg.value, new Date(nowTick.value + store.serverOffsetMs)));
const hotspotLabel = computed(() => {
  const h = hotspotCfg.value;
  if (!h) return '';
  return `夜市热点 ${h.start}–${h.end} · 收益 ×${h.multiplier}`;
});
const remaining = computed(() => Math.max(0, cfg.value.duration_s * 1000 - S.elapsedMs));
const timePct = computed(() => Math.max(0, Math.min(100, (remaining.value / (cfg.value.duration_s * 1000)) * 100)));
const activeCustomer = computed(() => (S.activeIdx >= 0 && S.activeIdx < S.order.length ? S.order[S.activeIdx] : -1));
const activeFood = computed(() => (activeCustomer.value >= 0 ? foods.value[activeCustomer.value] : null));
const resolved = computed(() => S.states.filter((s) => s !== 'pending').length);
const best = computed(() => store.bestScoreOf('mg_stall'));

function shuffle(n: number): number[] {
  const arr = Array.from({ length: n }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function resetRound(): void {
  S.elapsedMs = 0;
  S.order = shuffle(foods.value.length);
  S.states = S.order.map(() => 'pending');
  S.activeIdx = -1;
  S.hits = 0;
  S.result = null;
  lastPick.value = null;
}

async function start(): Promise<void> {
  resetRound();
  errorText.value = '';
  phase.value = 'submitting';
  try {
    const s = await store.startMinigame('mg_stall');
    sessionId.value = s.sessionId;
    startedAt = performance.now();
    phase.value = 'playing';
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
  } catch (e) {
    errorText.value = e instanceof Error ? e.message : '开张失败';
    phase.value = 'error';
  }
}

function windowFor(i: number): { start: number; end: number } {
  const start = START_MS + i * SLOT_MS;
  return { start, end: start + windowMs.value };
}

function recomputeActive(): number {
  for (let i = 0; i < S.states.length; i++) {
    if (S.states[i] !== 'pending') continue;
    const w = windowFor(i);
    if (S.elapsedMs >= w.start && S.elapsedMs < w.end) return i;
  }
  return -1;
}

function loop(now: number): void {
  if (phase.value !== 'playing') return;
  S.elapsedMs = now - startedAt;
  for (let i = 0; i < S.states.length; i++) {
    if (S.states[i] === 'pending' && S.elapsedMs >= windowFor(i).end) {
      S.states[i] = 'miss';
      playTone(180, 120, 'sawtooth', 0.07);
    }
  }
  const active = recomputeActive();
  if (active !== S.activeIdx) {
    S.activeIdx = active;
    if (active >= 0) lastPick.value = null;
  }
  if (S.elapsedMs >= cfg.value.duration_s * 1000 || S.states.every((s) => s !== 'pending')) {
    S.activeIdx = -1;
    void finish();
    return;
  }
  raf = requestAnimationFrame(loop);
}

function serve(foodIdx: number): void {
  if (phase.value !== 'playing') return;
  const i = S.activeIdx;
  if (i < 0 || S.states[i] !== 'pending') return;
  if (foodIdx < 0 || foodIdx >= foods.value.length) return;
  const ok = foodIdx === S.order[i];
  S.states[i] = ok ? 'hit' : 'miss';
  if (ok) S.hits += 1;
  lastPick.value = { idx: foodIdx, ok };
  playTone(ok ? 780 : 220, ok ? 90 : 130, ok ? 'triangle' : 'sawtooth', 0.09);
  S.activeIdx = -1;
  if (S.states.every((s) => s !== 'pending')) {
    void finish();
    return;
  }
  const next = recomputeActive();
  if (next !== -1) { S.activeIdx = next; lastPick.value = null; }
}

function onKey(e: KeyboardEvent): void {
  if (e.code === 'Escape') { e.preventDefault(); emit('close'); return; }
  if (phase.value !== 'playing') return;
  const target = e.target as HTMLElement | null;
  if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  if (m) {
    e.preventDefault();
    serve(Number(m[1]) - 1);
  }
}

async function finish(): Promise<void> {
  if (phase.value !== 'playing') return;
  phase.value = 'submitting';
  cancelAnimationFrame(raf);
  for (let i = 0; i < S.states.length; i++) if (S.states[i] === 'pending') S.states[i] = 'miss';
  const hits = S.states.filter((s) => s === 'hit').length;
  S.hits = hits;
  const score = hits * HIT_POINTS + (hits === S.states.length ? ALL_BONUS : 0);
  try {
    const res = await store.finishMinigame('mg_stall', sessionId.value, score, S.states.map((s, i) => ({
      customer: i, food: foods.value[S.order[i]]?.id ?? '', state: s,
    })));
    S.result = res;
    phase.value = 'result';
    S.round += 1;
    const url = resolveVoiceUrl(store.content?.voices ?? [], props.voiceId || 'voice_breakfast_05');
    void playVoice(url, store.saveState?.settings.voice !== false);
  } catch (e) {
    errorText.value = e instanceof Error ? e.message : '结算失败';
    phase.value = 'error';
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
  clock = setInterval(() => { nowTick.value = Date.now(); }, 1000);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  cancelAnimationFrame(raf);
  if (clock) clearInterval(clock);
});
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card narrow">
      <div class="panel-head">
        <div>
          <h2>夜市摆摊 · 深夜小吃摊</h2>
          <div class="sub">{{ props.stallName || '南昌夜市' }} · {{ cfg.duration_s }} 秒一局 · 每日前 {{ cfg.daily_rewarded_rounds }} 局有洪城币</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div class="row wrap" style="margin-bottom: 10px">
        <span class="chip" :class="hotspotActive ? 'gold' : ''">{{ hotspotLabel }}</span>
        <span class="chip" :class="hotspotActive ? 'jade' : ''">{{ hotspotActive ? '热点进行中 · 结算收益 ×' + (hotspotCfg?.multiplier ?? 1) : '非热点时段 · ' + (hotspotCfg?.start ?? '') + ' 后再来' }}</span>
      </div>

      <div v-if="phase === 'intro'">
        <p><b>玩法：</b>{{ foods.length }} 位客人依次上门，每位客人有 {{ (windowMs / 1000).toFixed(1) }} 秒。看清客人想吃的小吃，<span v-if="store.touchUi">点下方对应菜品按钮端上</span><span v-else>按对应数字键 <span class="keycap">1</span> 到 <span class="keycap">{{ foods.length }}</span> 或直接点按钮端上</span>。端对一单 +{{ HIT_POINTS }} 分，端错或超时算过号；{{ foods.length }} 单全中再 +{{ ALL_BONUS }} 分。</p>
        <div class="row between" style="margin-top: 14px">
          <span class="hint">最高分：{{ best || 0 }}</span>
          <button class="btn gold" @click="start">支摊，开张！</button>
        </div>
      </div>

      <div v-else-if="phase === 'playing' || phase === 'submitting'" class="minigame-stage">
        <div class="mg-timer"><i :style="{ width: timePct + '%' }" /></div>
        <div class="row between" style="font-size: 12px; color: #9aa3ae">
          <span>{{ store.touchUi ? '夜市摊 · 点菜上菜' : '夜市摊 · 按数字键上菜' }}</span>
          <span class="mono">{{ (remaining / 1000).toFixed(1) }}s</span>
        </div>
        <div class="mg-prompt">
          <template v-if="activeFood">
            <div style="font-size: 12px; color: #b9c0c8; letter-spacing: .08em">第 {{ S.activeIdx + 1 }} 位客人想吃</div>
            <div class="step">{{ activeFood.name }}</div>
            <div style="font-size: 12px; color: #b9c0c8"><template v-if="store.touchUi">点下方「{{ activeFood.name }}」按钮端上</template><template v-else>按数字键 <b class="mono" style="color: var(--lime)">{{ activeCustomer + 1 }}</b> 或点下方按钮</template></div>
          </template>
          <template v-else>
            <div class="step" style="font-size: 28px; color: #cfd5dc">等客人上门…</div>
            <div style="font-size: 12px; color: #b9c0c8">已接待 {{ resolved }}/{{ S.states.length }} · 端对 {{ S.hits }} 单</div>
          </template>
        </div>
        <div class="mg-food-grid" :class="{ 'is-touch': store.touchUi }">
          <button v-for="(f, i) in foods" :key="f.id" class="mg-food"
                  :class="{ right: lastPick?.idx === i && lastPick.ok, wrong: lastPick?.idx === i && !lastPick.ok }"
                  @click="serve(i)">
            <span v-if="!store.touchUi" class="mg-food-key mono">{{ i + 1 }}</span>
            <span class="mg-food-name">{{ f.name }}</span>
          </button>
        </div>
        <div class="step-dots">
          <i v-for="(st, i) in S.states" :key="i" :class="{ ok: st === 'hit', bad: st === 'miss' }" />
        </div>
      </div>

      <div v-else-if="phase === 'result' && S.result">
        <div class="mg-result"><div class="mg-result-big">{{ S.result.grade }}</div></div>
        <p style="text-align: center; margin-top: 4px"><b style="font-size: 22px">{{ S.result.score }}</b> 分 · 端对 {{ S.hits }}/{{ S.states.length }} 单 · 洪城币 +{{ S.result.reward }}</p>
        <p v-if="S.result.hotspot_applied" class="chip gold" style="display: table; margin: 0 auto">夜市热点 ×{{ S.result.hotspot_multiplier }} · 基础奖励 {{ S.result.base_reward }} 洪城币</p>
        <div class="row between" style="margin-top: 10px">
          <span class="hint">最佳成绩 {{ S.result.best_score }} · 今日第 {{ S.result.rewarded_rounds_today }} 局</span>
          <div class="row">
            <button class="btn ghost" @click="emit('close')">收摊离开</button>
            <button class="btn gold" @click="start">再摆一局</button>
          </div>
        </div>
        <p v-if="S.result.rewarded_rounds_today >= cfg.daily_rewarded_rounds" class="hint" style="margin-top: 8px">今日奖励已领满，明天再来。</p>
      </div>

      <div v-else-if="phase === 'error'">
        <p class="error-text">{{ errorText }}</p>
        <div class="row between">
          <button class="btn ghost" @click="emit('close')">离开</button>
          <button class="btn gold" @click="start">重新开张</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mg-food {
  -webkit-tap-highlight-color: transparent;
  transition: transform 110ms ease, background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}
.mg-food:active {
  transform: scale(0.95);
}
.mg-food.right {
  background: rgba(15, 122, 106, .38);
  border-color: var(--lime);
  color: #fff3cc;
  box-shadow: 0 0 0 2px rgba(242, 193, 78, .35);
}
.mg-food.wrong {
  background: rgba(200, 64, 46, .42);
  border-color: #ff8c7a;
  color: #ffe3dd;
  box-shadow: 0 0 0 2px rgba(200, 64, 46, .4);
}
.mg-food-grid.is-touch {
  gap: 10px;
}
.mg-food-grid.is-touch .mg-food {
  min-height: 52px;
  padding: 10px 14px;
  font-size: 14px;
  border-left: 3px solid rgba(242, 193, 78, .55);
  justify-content: flex-start;
}
.mg-food-grid.is-touch .mg-food.right {
  border-left-color: var(--lime);
}
.mg-food-grid.is-touch .mg-food.wrong {
  border-left-color: #ff8c7a;
}
.mg-food-grid.is-touch .mg-food-name {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.mg-food-grid.is-touch .mg-food-name::before {
  content: "";
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--lime);
  opacity: .75;
  flex: none;
}
.mg-food-grid.is-touch .mg-food.right .mg-food-name::before {
  background: #8ff0d8;
  opacity: 1;
}
.mg-food-grid.is-touch .mg-food.wrong .mg-food-name::before {
  background: #ff9c8e;
  opacity: 1;
}
@media (max-width: 520px) {
  .mg-food-grid {
    gap: 10px;
  }
  .mg-food {
    min-height: 52px;
    padding: 10px 12px;
    font-size: 13.5px;
  }
}
</style>
