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
        <p v-if="store.touchUi"><b>玩法：</b>前 20 秒拌粉，依次点按提示亮起的 <span class="keycap">F</span> / <span class="keycap">G</span> / <span class="keycap">H</span> 按钮（1.5 秒内命中得 12 分，点错或慢半拍得 6 分）。后 10 秒瓦罐汤，指针进绿区时点「起罐」，命中 40 分。</p>
        <p v-else><b>玩法：</b>前 20 秒拌粉，依次按提示按下 <span class="keycap">F</span> <span class="keycap">G</span> <span class="keycap">H</span>（1.5 秒内命中得 12 分，按错或慢半拍得 6 分）。后 10 秒瓦罐汤，指针进绿区时按 <span class="keycap">Space</span> 起罐，命中 40 分。</p>
        <div class="row between" style="margin-top: 14px">
          <span class="hint">最高分：{{ store.bestScore || 0 }}</span>
          <button class="btn gold" @click="start">开火，过早！</button>
        </div>
      </div>

      <div v-else-if="phase === 'playing' || phase === 'submitting'" class="minigame-stage">
        <div class="mg-timer"><i :style="{ width: timePct + '%' }" /></div>
        <div class="row between" style="font-size: 12px; color: #9aa3ae">
          <span>{{ soupPhase ? '瓦罐汤 · 看火候起罐' : (store.touchUi ? '拌粉 · 跟着提示点按钮' : '拌粉 · 跟着提示按键') }}</span>
          <span class="mono">{{ (remaining / 1000).toFixed(1) }}s</span>
        </div>
        <div class="mg-prompt">
          <div class="step">{{ activeName }}</div>
          <div style="font-size: 12px; color: #b9c0c8">{{ S.activeStep >= 0 ? (store.touchUi ? '点按 ' : '按下 ') + (keys[S.activeStep] || 'F') : (soupPhase ? (store.touchUi ? '指针进绿区时点「起罐」' : '指针进绿区时按 Space') : '等下一步…') }}</div>
        </div>
        <div class="mg-keys">
          <button v-for="(k, i) in keys" :key="i" class="mg-key"
                  :class="{ right: S.steps[i]?.state === 'hit', wrong: S.steps[i]?.state === 'partial' || S.steps[i]?.state === 'miss' }"
                  @click="pressStep('Key' + k)">{{ k }}</button>
        </div>
        <div class="step-dots">
          <i v-for="(st, i) in S.steps" :key="i" :class="{ ok: st.state === 'hit', bad: st.state === 'partial' || st.state === 'miss' }" />
        </div>
        <template v-if="soupPhase">
          <div class="mg-soup"><i :style="{ left: S.soupPos + '%' }" /></div>
          <div class="row between">
            <span style="font-size: 12px; color: #b9c0c8">瓦罐汤火候：{{ S.soupState === 'pending' ? '等待起罐' : S.soupState === 'hit' ? '火候正好 +40' : S.soupState === 'partial' ? '差一点 +20' : '过火 0' }}</span>
            <button class="btn gold sm" @click="pressSoup">{{ store.touchUi ? '起罐' : 'Space 起罐' }}</button>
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
