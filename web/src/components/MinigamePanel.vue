<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import { playTone, playVoice, resolveVoiceUrl } from '../game/audio';

const props = defineProps<{ stallName?: string; voiceId?: string }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const store = useSessionStore();
const cfg = computed(() => store.content!.minigames.mg_breakfast);
const steps = computed(() => cfg.value.steps ?? []);
const keys = computed(() => cfg.value.keys ?? []);
const STEP_START_MS = 800;
const STEP_GAP_MS = 3100;

type Phase = 'intro' | 'playing' | 'submitting' | 'result' | 'error';
const phase = ref<Phase>('intro');
const errorText = ref('');
const sessionId = ref<string | null>(null);
let raf = 0;
let startedAt = 0;

const S = reactive({
  elapsedMs: 0,
  steps: [] as { state: 'pending' | 'hit' | 'partial' | 'miss' }[],
  activeStep: -1,
  soupPos: 50,
  soupState: 'pending' as 'pending' | 'hit' | 'partial' | 'miss',
  score: 0,
  result: null as null | { game_id: string; score: number; grade: string; reward: number; base_reward: number; hotspot_applied: boolean; hotspot_multiplier: number; best_score: number; rewarded_rounds_today: number; quest_completed?: string },
  round: 0,
});

const remaining = computed(() => Math.max(0, cfg.value.duration_s * 1000 - S.elapsedMs));
const timePct = computed(() => Math.max(0, Math.min(100, (remaining.value / (cfg.value.duration_s * 1000)) * 100)));
const soupPhase = computed(() => S.elapsedMs >= (cfg.value.duration_s - 10) * 1000);
const activeName = computed(() => (S.activeStep >= 0 ? steps.value[S.activeStep] : (soupPhase.value ? '瓦罐汤' : '准备中…')));

interface TouchStepPad {
  key: string;       // underlying F/G/H key code passed to pressStep('Key' + key)
  labels: string[];  // unique culinary step names bound to this key from cfg.steps & cfg.keys
  active: boolean;   // true when S.activeStep maps to this key
  state: 'pending' | 'hit' | 'partial' | 'miss'; // latest feedback state for this key
}

const touchPads = computed<TouchStepPad[]>(() => {
  const seen = new Map<string, { labels: string[]; indices: number[] }>();
  keys.value.forEach((rawKey, i) => {
    const key = rawKey || 'F';
    let entry = seen.get(key);
    if (!entry) {
      entry = { labels: [], indices: [] };
      seen.set(key, entry);
    }
    const label = steps.value[i];
    if (label && !entry.labels.includes(label)) entry.labels.push(label);
    entry.indices.push(i);
  });
  const activeKey = S.activeStep >= 0 ? (keys.value[S.activeStep] ?? '') : '';
  return Array.from(seen.entries()).map(([key, entry]) => {
    let state: TouchStepPad['state'] = 'pending';
    for (const idx of entry.indices) {
      const st = S.steps[idx]?.state;
      if (st && st !== 'pending') state = st;
    }
    return {
      key,
      labels: entry.labels,
      active: activeKey !== '' && activeKey === key,
      state,
    };
  });
});

function resetRound(): void {
  S.elapsedMs = 0;
  S.steps = steps.value.map(() => ({ state: 'pending' as const }));
  S.activeStep = -1;
  S.soupPos = 50;
  S.soupState = 'pending';
  S.score = 0;
  S.result = null;
}

async function start(): Promise<void> {
  resetRound();
  errorText.value = '';
  phase.value = 'submitting';
  try {
    const s = await store.startMinigame('mg_breakfast');
    sessionId.value = s.sessionId;
    startedAt = performance.now();
    phase.value = 'playing';
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
  } catch (e) {
    errorText.value = e instanceof Error ? e.message : '开局失败';
    phase.value = 'error';
  }
}

function loop(now: number): void {
  if (phase.value !== 'playing') return;
  S.elapsedMs = now - startedAt;
  const total = cfg.value.duration_s * 1000;
  const soupStart = (cfg.value.duration_s - 10) * 1000;
  const windowMs = cfg.value.step_window_ms ?? 1500;
  steps.value.forEach((_, i) => {
    const st = S.steps[i];
    const wStart = STEP_START_MS + i * STEP_GAP_MS;
    const wEnd = wStart + windowMs;
    if (st.state === 'pending' && S.elapsedMs >= wEnd) st.state = 'miss';
  });
  const active = steps.value.findIndex((_, i) => {
    const wStart = STEP_START_MS + i * STEP_GAP_MS;
    return S.elapsedMs >= wStart && S.elapsedMs < wStart + windowMs && S.steps[i].state === 'pending';
  });
  S.activeStep = active;
  if (S.elapsedMs >= soupStart) {
    const t = ((S.elapsedMs - soupStart) / 600) % 1;
    const tri = t < 0.5 ? t * 2 : 2 - 2 * t;
    S.soupPos = tri * 100;
  }
  if (S.elapsedMs >= total) {
    S.steps.forEach((st) => { if (st.state === 'pending') st.state = 'miss'; });
    void finish();
    return;
  }
  raf = requestAnimationFrame(loop);
}

function pressStep(code: string): void {
  if (phase.value !== 'playing') return;
  const i = S.activeStep;
  if (i < 0 || S.steps[i].state !== 'pending') return;
  const expected = keys.value[i] ?? 'F';
  const key = code.replace('Key', '');
  const hit = key === expected;
  S.steps[i].state = hit ? 'hit' : 'partial';
  playTone(hit ? 780 : 220, hit ? 90 : 130, hit ? 'triangle' : 'sawtooth', 0.09);
  // recompute active step immediately so a second press cannot hit the same step
  S.activeStep = -1;
  const windowMs = cfg.value.step_window_ms ?? 1500;
  steps.value.forEach((_, j) => {
    const st = S.steps[j];
    const wStart = STEP_START_MS + j * STEP_GAP_MS;
    if (st.state === 'pending' && S.elapsedMs >= wStart && S.elapsedMs < wStart + windowMs) S.activeStep = j;
  });
}

function pressSoup(): void {
  if (phase.value !== 'playing' || !soupPhase.value || S.soupState !== 'pending') return;
  const d = Math.abs(S.soupPos - 50);
  S.soupState = d <= 10 ? 'hit' : d <= 24 ? 'partial' : 'miss';
  playTone(S.soupState === 'hit' ? 920 : S.soupState === 'partial' ? 480 : 180, 140, 'triangle', 0.1);
}

function onKey(e: KeyboardEvent): void {
  if (phase.value !== 'playing') return;
  const target = e.target as HTMLElement | null;
  if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
  if (e.code === 'KeyF' || e.code === 'KeyG' || e.code === 'KeyH') { e.preventDefault(); pressStep(e.code); }
  if (e.code === 'Space') { e.preventDefault(); pressSoup(); }
  if (e.code === 'Escape') { e.preventDefault(); emit('close'); }
}

async function finish(): Promise<void> {
  if (phase.value !== 'playing') return;
  phase.value = 'submitting';
  cancelAnimationFrame(raf);
  const stepScore = S.steps.reduce((a, st) => a + (st.state === 'hit' ? 12 : st.state === 'partial' ? 6 : 0), 0);
  const soupScore = S.soupState === 'hit' ? 40 : S.soupState === 'partial' ? 20 : 0;
  S.score = stepScore + soupScore;
  try {
    const res = await store.finishMinigame('mg_breakfast', sessionId.value, S.score, S.steps.map((s, i) => ({ step: i, state: s.state })));
    S.result = res;
    phase.value = 'result';
    S.round += 1;
    const url = resolveVoiceUrl(store.content?.voices ?? [], props.voiceId || 'voice_breakfast_01');
    void playVoice(url, store.saveState?.settings.voice !== false);
    if (res.quest_completed) {
      const q = store.content?.quests.find((x) => x.id === res.quest_completed);
      if (q) store.toast(`任务完成：${q.title}，奖励 ${q.reward} 洪城币`, 'success');
    }
  } catch (e) {
    errorText.value = e instanceof Error ? e.message : '结算失败';
    phase.value = 'error';
  }
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  cancelAnimationFrame(raf);
});
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card narrow">
      <div class="panel-head">
        <div>
          <h2>过早摊 · 拌粉与瓦罐汤</h2>
          <div class="sub">{{ props.stallName || '南昌的早晨' }} · 30 秒一局 · 每日前 {{ cfg.daily_rewarded_rounds }} 局有洪城币</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div v-if="phase === 'intro'">
        <p v-if="store.touchUi"><b>玩法：</b>前 20 秒拌粉，看提示点按亮起的工序按钮（1.5 秒内命中得 12 分，点错得 6 分，超时不得分）。后 10 秒瓦罐汤，指针进绿区时点下方大大的「起罐」按钮，命中 40 分。</p>
        <p v-else><b>玩法：</b>前 20 秒拌粉，依次按提示按下 <span class="keycap">F</span> <span class="keycap">G</span> <span class="keycap">H</span>（1.5 秒内命中得 12 分，按错得 6 分，超时不得分）。后 10 秒瓦罐汤，指针进绿区时按 <span class="keycap">Space</span> 起罐，命中 40 分。</p>
        <div class="row between" style="margin-top: 14px">
          <span class="hint">最高分：{{ store.bestScore || 0 }}</span>
          <button class="btn gold" @click="start">开火，过早！</button>
        </div>
      </div>

      <div v-else-if="phase === 'playing' || phase === 'submitting'" class="minigame-stage">
        <div class="mg-timer"><i :style="{ width: timePct + '%' }" /></div>
        <div class="row between" style="font-size: 12px; color: #9aa3ae">
          <span>{{ soupPhase ? '瓦罐汤 · 看火候起罐' : (store.touchUi ? '拌粉 · 跟着提示点工序' : '拌粉 · 跟着提示按键') }}</span>
          <span class="mono">{{ (remaining / 1000).toFixed(1) }}s</span>
        </div>
        <div class="mg-prompt">
          <div class="step">{{ activeName }}</div>
          <div style="font-size: 12px; color: #b9c0c8">{{ S.activeStep >= 0 ? (store.touchUi ? '点亮起的操作按钮' : '按下 ' + (keys[S.activeStep] || 'F')) : (soupPhase ? (store.touchUi ? '指针进绿区时点「起罐」' : '指针进绿区时按 Space') : '等下一步…') }}</div>
        </div>
        <div v-if="store.touchUi" class="mg-touch-pads">
          <button
            v-for="pad in touchPads"
            :key="pad.key"
            class="mg-touch-pad"
            :class="{
              active: pad.active,
              right: !pad.active && pad.state === 'hit',
              wrong: !pad.active && (pad.state === 'partial' || pad.state === 'miss'),
            }"
            @click="pressStep('Key' + pad.key)"
          >
            <span v-if="pad.active" class="mg-pad-badge">点按</span>
            <span class="mg-pad-label">{{ pad.labels.join(' / ') }}</span>
          </button>
        </div>
        <div v-else class="mg-keys">
          <button v-for="(k, i) in keys" :key="i" class="mg-key"
                  :class="{ right: S.steps[i]?.state === 'hit', wrong: S.steps[i]?.state === 'partial' || S.steps[i]?.state === 'miss' }"
                  @click="pressStep('Key' + k)">{{ k }}</button>
        </div>
        <div class="step-dots">
          <i v-for="(st, i) in S.steps" :key="i" :class="{ ok: st.state === 'hit', bad: st.state === 'partial' || st.state === 'miss' }" />
        </div>
        <template v-if="soupPhase">
          <div class="mg-soup"><i :style="{ left: S.soupPos + '%' }" /></div>
          <template v-if="store.touchUi">
            <div class="mg-soup-status">
              瓦罐汤火候：{{ S.soupState === 'pending' ? '等待起罐' : S.soupState === 'hit' ? '火候正好 +40' : S.soupState === 'partial' ? '差一点 +20' : '过火 0' }}
            </div>
            <button
              class="btn gold mg-soup-btn"
              :class="{ done: S.soupState !== 'pending' }"
              :disabled="S.soupState !== 'pending'"
              @click="pressSoup"
            >
              {{ S.soupState === 'pending' ? '起罐' : (S.soupState === 'hit' ? '火候正好！+40' : S.soupState === 'partial' ? '差一点！+20' : '过火了 0') }}
            </button>
          </template>
          <div v-else class="row between">
            <span style="font-size: 12px; color: #b9c0c8">瓦罐汤火候：{{ S.soupState === 'pending' ? '等待起罐' : S.soupState === 'hit' ? '火候正好 +40' : S.soupState === 'partial' ? '差一点 +20' : '过火 0' }}</span>
            <button class="btn gold sm" @click="pressSoup">Space 起罐</button>
          </div>
        </template>
      </div>

      <div v-else-if="phase === 'result' && S.result">
        <div class="mg-result"><div class="mg-result-big">{{ S.result.grade }}</div></div>
        <p style="text-align: center; margin-top: 4px"><b style="font-size: 22px">{{ S.result.score }}</b> 分 · 洪城币 +{{ S.result.reward }}</p>
        <p v-if="S.result.hotspot_applied" class="chip gold" style="display: table; margin: 0 auto">夜市热点 ×{{ S.result.hotspot_multiplier }} · 基础奖励 {{ S.result.base_reward }} 洪城币</p>
        <div class="row between" style="margin-top: 10px">
          <span class="hint">最佳成绩 {{ S.result.best_score }} · 今日第 {{ S.result.rewarded_rounds_today }} 局</span>
          <div class="row">
            <button class="btn ghost" @click="emit('close')">离开摊位</button>
            <button class="btn gold" @click="start">再来一局</button>
          </div>
        </div>
        <p v-if="S.result.rewarded_rounds_today >= cfg.daily_rewarded_rounds" class="hint" style="margin-top: 8px">今日奖励已领满，明天再来。</p>
      </div>

      <div v-else-if="phase === 'error'">
        <p class="error-text">{{ errorText }}</p>
        <div class="row between">
          <button class="btn ghost" @click="emit('close')">离开</button>
          <button class="btn gold" @click="start">重新开始</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mg-touch-pads {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-top: 14px;
}
.mg-touch-pad {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 60px;
  padding: 10px 8px;
  border-radius: 14px;
  border: 1.5px solid rgba(255, 255, 255, .18);
  background: rgba(255, 255, 255, .07);
  color: var(--paper);
  font-weight: 800;
  font-size: 13.5px;
  line-height: 1.25;
  text-align: center;
  -webkit-tap-highlight-color: transparent;
  transition: transform 110ms ease, background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}
.mg-touch-pad:active {
  transform: scale(0.95);
}
.mg-pad-label {
  word-break: keep-all;
}
.mg-pad-badge {
  position: absolute;
  top: -9px;
  left: 50%;
  transform: translateX(-50%);
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--lime);
  color: var(--ink);
  font: 800 10px/1.1 var(--mono);
  letter-spacing: .04em;
  box-shadow: 0 2px 8px rgba(242, 193, 78, .45);
  white-space: nowrap;
}
.mg-touch-pad.active {
  border-color: var(--lime);
  background: linear-gradient(180deg, rgba(242, 193, 78, .3), rgba(242, 193, 78, .14));
  color: #fff6dc;
  box-shadow: 0 0 0 3px rgba(242, 193, 78, .38), 0 8px 20px rgba(242, 193, 78, .22);
  animation: mg-pad-pulse 0.72s ease-in-out infinite alternate;
}
.mg-touch-pad.right {
  border-color: var(--jade);
  background: rgba(15, 122, 106, .34);
  color: #c8f3e9;
}
.mg-touch-pad.wrong {
  border-color: var(--coral);
  background: rgba(200, 64, 46, .3);
  color: #ffd3cb;
}
.mg-soup-status {
  margin-bottom: 8px;
  font-size: 12.5px;
  color: #cfd5dc;
  text-align: center;
}
.mg-soup-btn {
  width: 100%;
  min-height: 52px;
  justify-content: center;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: .06em;
  border-radius: 14px;
  -webkit-tap-highlight-color: transparent;
  transition: transform 110ms ease, box-shadow 140ms ease, opacity 140ms ease;
}
.mg-soup-btn:not(:disabled):active {
  transform: scale(0.97);
}
.mg-soup-btn.done {
  opacity: .72;
}
@keyframes mg-pad-pulse {
  from {
    box-shadow: 0 0 0 2px rgba(242, 193, 78, .32), 0 6px 14px rgba(242, 193, 78, .18);
  }
  to {
    box-shadow: 0 0 0 5px rgba(242, 193, 78, .58), 0 10px 26px rgba(242, 193, 78, .34);
  }
}
@media (prefers-reduced-motion: reduce) {
  .mg-touch-pad.active {
    animation: none;
  }
}
</style>
