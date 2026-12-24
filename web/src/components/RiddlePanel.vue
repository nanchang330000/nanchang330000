<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useSessionStore, type MinigameResult } from '../stores/session';
import { playTone } from '../game/audio';
import { RIDDLE_POINTS, riddleCorrectCount, riddleScore } from '../game/riddle';

const props = defineProps<{ spotName?: string }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const store = useSessionStore();
const cfg = computed(() => store.content!.minigames.mg_riddle);
const roundSeed = ref(Math.floor(Math.random() * 1_000_000));
const riddles = computed(() => {
  const pool = [...(cfg.value.riddles ?? [])];
  let seed = roundSeed.value || 1;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, cfg.value.riddle_count ?? 5);
});
const total = computed(() => riddles.value.length);
const best = computed(() => store.bestScoreOf('mg_riddle'));
const TOUCH_MARKERS = ['A', 'B', 'C', 'D'];

type Phase = 'intro' | 'playing' | 'submitting' | 'result' | 'error';
const phase = ref<Phase>('intro');
const errorText = ref('');
const sessionId = ref<string | null>(null);

const S = reactive({
  elapsedMs: 0,
  current: 0,
  answers: [] as (boolean | null)[],
  selected: null as number | null,
  locked: false,
  result: null as MinigameResult | null,
  round: 0,
});

const remaining = computed(() => Math.max(0, cfg.value.duration_s * 1000 - S.elapsedMs));
const timePct = computed(() => Math.max(0, Math.min(100, (remaining.value / (cfg.value.duration_s * 1000)) * 100)));
const currentRiddle = computed(() => riddles.value[S.current] ?? null);
const correctCount = computed(() => riddleCorrectCount(S.answers));
const liveScore = computed(() => riddleScore(S.answers));
const answered = computed(() => S.answers.filter((a) => a !== null).length);
const selectedIsCorrect = computed(() => S.selected !== null && currentRiddle.value !== null && S.selected === currentRiddle.value.answer_index);
const feedbackText = computed(() => {
  if (S.selected === null || !currentRiddle.value) return '';
  if (selectedIsCorrect.value) return `猜中了！+${RIDDLE_POINTS} 分`;
  return `差一点，正确答案是「${currentRiddle.value.options[currentRiddle.value.answer_index]}」`;
});
const wrongIndex = computed(() => (S.selected !== null && !selectedIsCorrect.value ? S.selected : -1));
const completedQuest = computed(() => store.content?.quests.find((q) => q.id === S.result?.quest_completed) ?? null);

let raf = 0;
let startedAt = 0;
let advanceTimer: ReturnType<typeof setTimeout> | null = null;

function resetRound(): void {
  roundSeed.value = (roundSeed.value + 7919 + Math.floor(Math.random() * 997)) >>> 0;
  S.elapsedMs = 0;
  S.current = 0;
  S.answers = riddles.value.map(() => null);
  S.selected = null;
  S.locked = false;
  S.result = null;
}

async function start(): Promise<void> {
  resetRound();
  errorText.value = '';
  phase.value = 'submitting';
  try {
    const s = await store.startMinigame('mg_riddle');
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
  S.elapsedMs = Math.floor((now - startedAt) / 100) * 100;
  if (S.elapsedMs >= cfg.value.duration_s * 1000) {
    S.locked = true;
    for (let i = 0; i < S.answers.length; i++) if (S.answers[i] === null) S.answers[i] = false;
    void finish();
    return;
  }
  raf = requestAnimationFrame(loop);
}

function choose(optionIndex: number): void {
  if (phase.value !== 'playing' || S.locked) return;
  const riddle = currentRiddle.value;
  if (!riddle || optionIndex < 0 || optionIndex >= riddle.options.length) return;
  S.locked = true;
  S.selected = optionIndex;
  const ok = optionIndex === riddle.answer_index;
  S.answers[S.current] = ok;
  if (ok) {
    playTone(880, 90, 'triangle', 0.1);
    setTimeout(() => { if (phase.value === 'playing') playTone(1180, 130, 'triangle', 0.08); }, 95);
  } else {
    playTone(220, 140, 'sawtooth', 0.08);
  }
  advanceTimer = setTimeout(() => {
    advanceTimer = null;
    if (phase.value !== 'playing') return;
    if (S.current + 1 >= total.value) {
      void finish();
    } else {
      S.current += 1;
      S.selected = null;
      S.locked = false;
    }
  }, 950);
}

async function finish(): Promise<void> {
  if (phase.value !== 'playing') return;
  phase.value = 'submitting';
  cancelAnimationFrame(raf);
  if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = null; }
  for (let i = 0; i < S.answers.length; i++) if (S.answers[i] === null) S.answers[i] = false;
  const score = riddleScore(S.answers);
  try {
    const res = await store.finishMinigame('mg_riddle', sessionId.value, score, riddles.value.map((r, i) => ({
      riddle: r.id, choice: S.answers[i] ? r.answer_index : -1, correct: S.answers[i] === true,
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
  const m = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
  if (m) {
    e.preventDefault();
    choose(Number(m[1]) - 1);
  }
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  cancelAnimationFrame(raf);
  if (advanceTimer) clearTimeout(advanceTimer);
});
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card riddle-panel">
      <div class="panel-head">
        <div>
          <h2>绳金塔灯谜会</h2>
          <div class="sub">{{ props.spotName || '绳金塔' }} · {{ cfg.duration_s }} 秒一局 · 每日前 {{ cfg.daily_rewarded_rounds }} 局有洪城币</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div class="riddle-night" aria-hidden="true">
        <svg viewBox="0 0 640 118" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="riddleSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#10182f" />
              <stop offset="0.65" stop-color="#3a2338" />
              <stop offset="1" stop-color="#6a332d" />
            </linearGradient>
            <radialGradient id="lanternGlow" cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stop-color="rgba(255, 196, 110, .55)" />
              <stop offset="1" stop-color="rgba(255, 196, 110, 0)" />
            </radialGradient>
          </defs>
          <rect width="640" height="118" fill="url(#riddleSky)" />
          <g fill="rgba(255, 246, 214, .55)">
            <circle cx="58" cy="22" r="1.4" /><circle cx="132" cy="40" r="1.1" /><circle cx="230" cy="18" r="1.4" />
            <circle cx="332" cy="34" r="1" /><circle cx="458" cy="20" r="1.3" /><circle cx="540" cy="42" r="1.1" />
            <circle cx="610" cy="26" r="1.4" /><circle cx="285" cy="50" r="0.9" /><circle cx="392" cy="52" r="1" />
          </g>
          <!-- 绳金塔剪影 -->
          <g transform="translate(492 20)" fill="#1d2b3d" stroke="#d9b464" stroke-width="1.6">
            <polygon points="48,0 58,10 38,10" />
            <rect x="42" y="10" width="12" height="16" />
            <polygon points="36,26 22,26 32,36 52,36 62,26 48,26" />
            <rect x="34" y="36" width="28" height="18" />
            <polygon points="28,54 12,54 24,66 48,66 72,54 68,54 48,54" />
            <rect x="26" y="66" width="44" height="22" />
            <polygon points="20,88 0,88 16,104 48,104 80,88 76,88 48,88" />
            <rect x="14" y="104" width="68" height="14" />
          </g>
          <g fill="rgba(255, 214, 130, .85)">
            <rect x="44" y="42" width="8" height="10" rx="2" /><rect x="42" y="72" width="12" height="11" rx="2" />
            <rect x="36" y="108" width="16" height="8" rx="2" />
          </g>
          <!-- 灯笼串 -->
          <path d="M0 12 Q160 30 330 12 T640 16" fill="none" stroke="#4a3326" stroke-width="2" />
          <g transform="translate(270 18)"><g class="lantern l1">
            <line x1="0" y1="0" x2="0" y2="16" stroke="#4a3326" stroke-width="2" />
            <circle cx="0" cy="46" r="34" fill="url(#lanternGlow)" />
            <ellipse cx="0" cy="40" rx="19" ry="22" fill="#d83a2c" />
            <rect x="-10" y="15" width="20" height="6" rx="2" fill="#e7b94f" />
            <rect x="-10" y="59" width="20" height="6" rx="2" fill="#e7b94f" />
            <line x1="0" y1="65" x2="0" y2="82" stroke="#e7b94f" stroke-width="2" />
            <ellipse cx="0" cy="40" rx="6" ry="18" fill="rgba(255, 214, 130, .28)" />
          </g></g>
          <g transform="translate(360 14)"><g class="lantern l2">
            <line x1="0" y1="0" x2="0" y2="14" stroke="#4a3326" stroke-width="2" />
            <circle cx="0" cy="42" r="30" fill="url(#lanternGlow)" />
            <ellipse cx="0" cy="36" rx="17" ry="20" fill="#e8543e" />
            <rect x="-9" y="13" width="18" height="5" rx="2" fill="#e7b94f" />
            <rect x="-9" y="53" width="18" height="5" rx="2" fill="#e7b94f" />
            <line x1="0" y1="58" x2="0" y2="74" stroke="#e7b94f" stroke-width="2" />
          </g></g>
          <g transform="translate(450 20)"><g class="lantern l3">
            <line x1="0" y1="0" x2="0" y2="12" stroke="#4a3326" stroke-width="2" />
            <circle cx="0" cy="38" r="27" fill="url(#lanternGlow)" />
            <ellipse cx="0" cy="33" rx="15" ry="18" fill="#f2c14e" />
            <rect x="-8" y="12" width="16" height="5" rx="2" fill="#c8402e" />
            <rect x="-8" y="48" width="16" height="5" rx="2" fill="#c8402e" />
            <line x1="0" y1="53" x2="0" y2="68" stroke="#c8402e" stroke-width="2" />
          </g></g>
          <!-- 水面 -->
          <rect y="100" width="640" height="18" fill="#13273c" />
          <g stroke="rgba(255, 214, 150, .35)" stroke-width="2">
            <line x1="60" y1="106" x2="140" y2="106" /><line x1="200" y1="111" x2="280" y2="111" />
            <line x1="380" y1="107" x2="470" y2="107" /><line x1="520" y1="112" x2="590" y2="112" />
          </g>
        </svg>
        <div class="riddle-night-title">
          <b>绳金塔下 · 灯火猜谜</b>
          <small>五道洪城灯谜 · 每题 {{ RIDDLE_POINTS }} 分</small>
        </div>
      </div>

      <div v-if="phase === 'intro'">
        <p>
          <b>玩法：</b>一局 {{ total }} 道灯谜，共 {{ cfg.duration_s }} 秒。<span v-if="store.touchUi">读题后直接点击选项作答</span><span v-else>读题后按数字键 <span class="keycap">1</span> 到 <span class="keycap">4</span> 或直接点击选项作答</span>，答对一题 <b>+{{ RIDDLE_POINTS }} 分</b>，答错不扣分但会亮出正确答案。全部答完或计时结束自动结算。
        </p>
        <div class="row wrap" style="margin-top: 8px">
          <span class="chip gold">满分 100 · S 级</span>
          <span class="chip">每局 {{ total }} 谜</span>
          <span class="chip">题目涵盖自然 · 器物 · 昆虫 · 蔬菜 · 南昌地标</span>
        </div>
        <div class="row between" style="margin-top: 14px">
          <span class="hint">最高分：{{ best || 0 }}</span>
          <button class="btn gold" @click="start">掌灯，猜谜！</button>
        </div>
      </div>

      <div v-else-if="phase === 'playing' || phase === 'submitting'" class="riddle-stage">
        <div class="mg-timer"><i :style="{ width: timePct + '%' }" /></div>
        <div class="row between riddle-meta">
          <span>第 {{ S.current + 1 }} / {{ total }} 谜 · 已答对 {{ correctCount }} 题</span>
          <span class="mono">{{ (remaining / 1000).toFixed(1) }}s</span>
        </div>
        <div class="riddle-dots">
          <i v-for="(a, i) in S.answers" :key="i"
             :class="{ ok: a === true, bad: a === false, current: i === S.current && a === null }" />
        </div>
        <div v-if="currentRiddle" class="riddle-card" :class="{ correct: S.selected !== null && selectedIsCorrect, wrong: wrongIndex >= 0 }">
          <div class="riddle-head">
            <span class="riddle-no">灯谜 {{ S.current + 1 }}</span>
            <span v-if="currentRiddle.hint" class="chip">{{ currentRiddle.hint }}</span>
          </div>
          <p class="riddle-prompt">{{ currentRiddle.prompt }}</p>
          <div class="riddle-options">
            <button v-for="(opt, i) in currentRiddle.options" :key="i" class="riddle-option"
                    :class="{
                      selected: S.selected === i,
                      correct: S.selected !== null && i === currentRiddle.answer_index,
                      wrong: i === wrongIndex,
                    }"
                    :disabled="S.locked"
                    @click="choose(i)">
              <span class="riddle-key mono">{{ store.touchUi ? (TOUCH_MARKERS[i] ?? String(i + 1)) : i + 1 }}</span>
              <span>{{ opt }}</span>
            </button>
          </div>
          <div class="riddle-feedback" :class="{ good: selectedIsCorrect, bad: wrongIndex >= 0 }">{{ feedbackText }}</div>
        </div>
      </div>

      <div v-else-if="phase === 'result' && S.result">
        <div class="mg-result"><div class="mg-result-big">{{ S.result.grade }}</div></div>
        <p style="text-align: center; margin-top: 4px">
          <b style="font-size: 22px">{{ S.result.score }}</b> 分 · 猜中 {{ correctCount }}/{{ total }} 题 · 洪城币 +{{ S.result.reward }}
        </p>
        <p v-if="completedQuest" class="chip jade" style="display: table; margin: 4px auto 0">
          任务完成：{{ completedQuest.title }} +{{ completedQuest.reward }} 洪城币
        </p>
        <div class="riddle-review">
          <div v-for="(r, i) in riddles" :key="r.id" class="riddle-review-row" :class="{ ok: S.answers[i] === true, bad: S.answers[i] !== true }">
            <span class="mono">{{ i + 1 }}</span>
            <span class="riddle-review-q">{{ r.prompt }}</span>
            <b>{{ r.options[r.answer_index] }}</b>
          </div>
        </div>
        <div class="row between" style="margin-top: 12px">
          <span class="hint">最佳成绩 {{ S.result.best_score }} · 今日第 {{ S.result.rewarded_rounds_today }} 局</span>
          <div class="row">
            <button class="btn ghost" @click="emit('close')">收起灯谜</button>
            <button class="btn gold" @click="start">再猜一局</button>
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
.riddle-panel { width: min(680px, 100%); }
.riddle-night {
  position: relative; height: 118px; border-radius: 18px; overflow: hidden;
  border: 1px solid #2c2a44; margin-bottom: 14px;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .04), 0 12px 26px rgba(10, 16, 32, .2);
}
.riddle-night svg { display: block; width: 100%; height: 100%; }
.riddle-night .lantern { transform-box: fill-box; transform-origin: top center; animation: riddle-sway 3.2s ease-in-out infinite alternate; }
.riddle-night .l2 { animation-delay: -1.1s; }
.riddle-night .l3 { animation-delay: -2.2s; }
.riddle-night-title {
  position: absolute; left: 0; bottom: 0; right: 0; padding: 24px 16px 14px;
  display: flex; flex-direction: column; gap: 2px;
  background: linear-gradient(90deg, rgba(16, 20, 38, .82) 0%, rgba(16, 20, 38, .48) 54%, transparent 86%),
              linear-gradient(180deg, transparent 0%, rgba(16, 20, 38, .46) 100%);
  color: #fff3da; text-shadow: 0 2px 10px rgba(0, 0, 0, .65); pointer-events: none;
}
.riddle-night-title b { font-family: var(--serif); font-size: 21px; letter-spacing: .08em; }
.riddle-night-title small { font-size: 11px; color: rgba(255, 236, 205, .78); letter-spacing: .06em; }
.riddle-stage { padding-top: 2px; }
.riddle-meta { font-size: 12px; color: #8a8478; margin-bottom: 8px; }
.riddle-dots { display: flex; gap: 6px; margin-bottom: 10px; }
.riddle-dots i {
  height: 6px; flex: 1; border-radius: 999px; background: #e8e0d0;
  transition: background 180ms ease;
}
.riddle-dots i.ok { background: #2f9c8a; }
.riddle-dots i.bad { background: #e8543e; }
.riddle-dots i.current { background: #e7b94f; }
.riddle-card {
  border: 1px solid #e5d9c3; border-radius: 18px; padding: 16px 18px 14px;
  background: radial-gradient(120% 90% at 50% 0%, #fffaf0, #f7efdf 72%);
  transition: border-color 180ms ease, box-shadow 180ms ease;
}
.riddle-card.correct { border-color: #8fcbbd; box-shadow: 0 0 0 3px rgba(47, 156, 138, .1); }
.riddle-card.wrong { border-color: #efb3a6; box-shadow: 0 0 0 3px rgba(232, 84, 62, .08); }
.riddle-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.riddle-no { font: 700 11px/1 var(--mono); letter-spacing: .1em; color: #b0732a; }
.riddle-prompt {
  margin: 10px 0 14px; font-family: var(--serif); font-size: 23px; font-weight: 900;
  line-height: 1.5; color: var(--ink); letter-spacing: .02em;
}
.riddle-options { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; }
.riddle-option {
  display: flex; align-items: center; gap: 9px; text-align: left; cursor: pointer;
  min-height: 50px; padding: 10px 12px; border-radius: 13px; border: 1px solid #e2d7c2;
  background: #fffdf8; color: var(--ink); font-size: 14px; font-weight: 700;
  -webkit-tap-highlight-color: transparent;
  transition: border-color 140ms ease, background 140ms ease, transform 120ms ease;
}
.riddle-option:hover:not(:disabled) { border-color: #d9b464; transform: translateY(-1px); }
.riddle-option:active:not(:disabled) { transform: scale(0.97); border-color: #d9b464; background: #fbf5e6; }
.riddle-option:disabled { cursor: default; }
.riddle-key {
  display: grid; place-items: center; width: 22px; height: 22px; border-radius: 7px;
  background: #f1e7d3; color: #7a5716; font-size: 11px; flex: none;
}
.riddle-option.correct { border-color: #2f9c8a; background: #e9f6f1; color: #145f53; }
.riddle-option.correct .riddle-key { background: #2f9c8a; color: #fff; }
.riddle-option.wrong { border-color: #e8543e; background: #fdeeea; color: #9c3024; }
.riddle-option.wrong .riddle-key { background: #e8543e; color: #fff; }
.riddle-feedback { min-height: 20px; margin-top: 10px; font-size: 12.5px; font-weight: 700; color: #8a8478; }
.riddle-feedback.good { color: #1f7a6a; }
.riddle-feedback.bad { color: #b03a2a; }
.riddle-review { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
.riddle-review-row {
  display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 10px;
  background: #f6f0e4; border: 1px solid #e7dcc8; font-size: 12px; color: var(--ink2);
}
.riddle-review-row > span:first-child {
  display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%;
  background: #e2d7c2; color: #4a4336; font-size: 10px; flex: none;
}
.riddle-review-row.ok { background: #eaf6f1; border-color: #b9dfd3; }
.riddle-review-row.ok > span:first-child { background: #2f9c8a; color: #fff; }
.riddle-review-row.bad { background: #fbefeb; border-color: #efc5ba; }
.riddle-review-row.bad > span:first-child { background: #e8543e; color: #fff; }
.riddle-review-q { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.riddle-review-row b { flex: none; color: var(--ink); }
@keyframes riddle-sway { from { transform: rotate(-3.2deg); } to { transform: rotate(3.2deg); } }
@media (max-width: 520px) {
  .riddle-night { height: 92px; margin-bottom: 12px; }
  .riddle-night-title { bottom: 0; padding: 20px 14px 12px; }
  .riddle-night-title b { font-size: 18px; }
  .riddle-card { padding: 14px 14px 12px; }
  .riddle-prompt { font-size: 20px; margin: 8px 0 12px; }
  .riddle-options { grid-template-columns: 1fr; gap: 8px; }
}
@media (prefers-reduced-motion: reduce) {
  .riddle-night .lantern { animation: none; }
}
</style>
