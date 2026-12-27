<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import { playVoice, resolveVoiceUrl } from '../game/audio';
import {
  POETRY_PUZZLES,
  RUBBING_ITEMS,
  TIME_PRESETS,
  VIEW_PRESETS,
  checkVerseAnswer,
  drawFortuneSlip,
  getShuffledTokens,
  isAllRubbingsCollected,
  loadTwgProgress,
  mapAnswersToOriginal,
  markRubbingCollected,
  saveTwgProgress,
  shuffleQuestionOptions,
  type FortuneSlip,
  type TwgProgress,
  type TwgTimeOfDay,
  type ViewPreset,
} from '../game/tengwanggeActivities';

type TabId = 'quiz' | 'poetry' | 'rubbing' | 'view';

interface NcBridge {
  setView?: (yaw: number, pitch?: number, dist?: number) => void;
  setTimeOfDay?: (tod: TwgTimeOfDay) => void;
  getLocation?: () => { x: number; z: number; yaw: number; y?: number };
  teleportTo?: (x: number, z: number, yaw?: number) => void;
}

function getNc(): NcBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { __nc?: NcBridge }).__nc;
}

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void }>();

const activeTab = ref<TabId>('quiz');
const progress = ref<TwgProgress>(loadTwgProgress());

function persistProgress(): void {
  saveTwgProgress(progress.value);
}

// --- Tab 1: 赋诗印章 (quiz) ---
const task = computed(() => store.content?.landmark_tasks.find((t) => t.id === 'task_tengwangge_poem'));
const quizSeed = ref(Math.floor(Date.now() % 100000) + 17);
const shuffledQuestions = computed(() => {
  if (!task.value) return [];
  return task.value.questions.map((q, idx) =>
    shuffleQuestionOptions(q.prompt, q.options, quizSeed.value + idx * 131),
  );
});
const pickedDisplay = ref<number[]>([]);
const step = ref(0);
const busy = ref(false);
const result = ref<null | { correct: number; passed: boolean; stamp_granted: boolean; reward: number; quest_completed?: string }>(null);
const owned = computed(() => store.stamps.includes('stamp_tengwangge'));

function chooseQuiz(displayIndex: number): void {
  if (busy.value || result.value || !shuffledQuestions.value.length) return;
  pickedDisplay.value[step.value] = displayIndex;
  if (step.value < shuffledQuestions.value.length - 1) {
    step.value += 1;
  } else {
    void submitQuiz();
  }
}

async function submitQuiz(): Promise<void> {
  if (!task.value || busy.value) return;
  busy.value = true;
  try {
    const mappedAnswers = mapAnswersToOriginal(shuffledQuestions.value, pickedDisplay.value);
    const res = await store.readPoem(mappedAnswers);
    result.value = res;
    if (res.quest_completed) {
      const q = store.content?.quests.find((x) => x.id === res.quest_completed);
      if (q) store.toast(`任务完成：${q.title}，奖励 ${q.reward} 洪城币`, 'success');
    }
    if (res.stamp_granted) store.toast(`获得印章：滕王阁，洪城币 +${res.reward}`, 'success');
    if (res.passed) {
      const url = resolveVoiceUrl(store.content?.voices ?? [], 'voice_event_02');
      void playVoice(url, store.saveState?.settings.voice !== false);
    }
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '提交失败，请稍后再试', 'warn');
  } finally {
    busy.value = false;
  }
}

function retryQuiz(): void {
  pickedDisplay.value = [];
  step.value = 0;
  result.value = null;
  quizSeed.value += 97;
}

// --- Tab 2: 飞花接句 (poetry) ---
const puzzleIdx = ref(0);
const poetrySeed = ref(101);
const currentPuzzle = computed(() => POETRY_PUZZLES[puzzleIdx.value]);
const poolTokens = computed(() =>
  getShuffledTokens(currentPuzzle.value, poetrySeed.value + puzzleIdx.value * 53).map((label, idx) => ({
    key: `${puzzleIdx.value}-${poetrySeed.value}-${idx}`,
    label,
  })),
);
const chosenTokenKeys = ref<string[]>([]);
const chosenLabels = computed(() =>
  chosenTokenKeys.value
    .map((k) => poolTokens.value.find((t) => t.key === k)?.label ?? '')
    .filter(Boolean),
);
const poetryFeedback = ref<'idle' | 'correct' | 'wrong'>('idle');
const allPoetryDone = computed(() => progress.value.completedPoetryIds.length >= POETRY_PUZZLES.length);

function pickToken(key: string): void {
  if (poetryFeedback.value === 'correct') return;
  if (chosenTokenKeys.value.includes(key)) return;
  if (chosenTokenKeys.value.length >= currentPuzzle.value.tokens.length) return;
  chosenTokenKeys.value = [...chosenTokenKeys.value, key];
  poetryFeedback.value = 'idle';

  const check = checkVerseAnswer(currentPuzzle.value, chosenLabels.value);
  if (!check.complete) return;

  if (check.correct) {
    poetryFeedback.value = 'correct';
    const nextStreak = progress.value.currentStreak + 1;
    const completed = progress.value.completedPoetryIds.includes(currentPuzzle.value.id)
      ? progress.value.completedPoetryIds
      : [...progress.value.completedPoetryIds, currentPuzzle.value.id];
    progress.value = {
      ...progress.value,
      currentStreak: nextStreak,
      bestStreak: Math.max(progress.value.bestStreak, nextStreak),
      completedPoetryIds: completed,
    };
    persistProgress();
  } else {
    poetryFeedback.value = 'wrong';
    progress.value = { ...progress.value, currentStreak: 0 };
    persistProgress();
  }
}

function undoToken(idx: number): void {
  if (poetryFeedback.value === 'correct') return;
  const next = [...chosenTokenKeys.value];
  next.splice(idx, 1);
  chosenTokenKeys.value = next;
  poetryFeedback.value = 'idle';
}

function clearTokens(): void {
  chosenTokenKeys.value = [];
  poetryFeedback.value = 'idle';
}

function nextPuzzle(): void {
  puzzleIdx.value = (puzzleIdx.value + 1) % POETRY_PUZZLES.length;
  poetrySeed.value += 37;
  chosenTokenKeys.value = [];
  poetryFeedback.value = 'idle';
}

function jumpToPuzzle(idx: number): void {
  puzzleIdx.value = idx;
  poetrySeed.value += 19;
  chosenTokenKeys.value = [];
  poetryFeedback.value = 'idle';
}

// --- Tab 3: 登阁拓碑 (rubbing) ---
const activeRubbingId = ref(RUBBING_ITEMS[0].id);
const activeRubbing = computed(() => RUBBING_ITEMS.find((r) => r.id === activeRubbingId.value) ?? RUBBING_ITEMS[0]);
const rubbingProgress = ref<Record<string, number>>({});
const rubbingTimers = new Map<string, ReturnType<typeof setInterval>>();
const allRubbingsDone = computed(() => isAllRubbingsCollected(progress.value.collectedRubbings));

function itemRevealPct(id: string): number {
  if (progress.value.collectedRubbings.includes(id)) return 100;
  return rubbingProgress.value[id] ?? 0;
}

function startRubbing(id: string): void {
  if (progress.value.collectedRubbings.includes(id)) return;
  if (rubbingTimers.has(id)) return;
  const start = rubbingProgress.value[id] ?? 0;
  if (start >= 100) return;

  const timer = setInterval(() => {
    const next = Math.min(100, (rubbingProgress.value[id] ?? 0) + 8);
    rubbingProgress.value = { ...rubbingProgress.value, [id]: next };
    if (next >= 100) {
      clearInterval(timer);
      rubbingTimers.delete(id);
      progress.value = {
        ...progress.value,
        collectedRubbings: markRubbingCollected(progress.value.collectedRubbings, id),
      };
      persistProgress();
      const item = RUBBING_ITEMS.find((r) => r.id === id);
      if (item) store.toast(`已拓印「${item.title}」`, 'success');
    }
  }, 60);
  rubbingTimers.set(id, timer);
}

// --- Tab 4: 江风观景与诗签 (view) ---
function readInitialTod(): TwgTimeOfDay {
  const cur = store.saveState?.settings.timeOfDay;
  return cur === 'dusk' || cur === 'night' || cur === 'day' ? cur : 'day';
}

const bodyRef = ref<HTMLElement | null>(null);
const activeTod = ref<TwgTimeOfDay>(readInitialTod());
const activeViewId = ref<string | null>(null);
const viewing = ref(false);
const shaking = ref(false);
const slip = ref<FortuneSlip | null>(null);
let shakeTimer: ReturnType<typeof setTimeout> | null = null;

/** Tengwangge east-plaza approach point (landmark-local), kept clear by the world pipeline. */
const TWG_STAND: [number, number] = [55.47, 16.96];

function switchTime(tod: TwgTimeOfDay, label: string): void {
  activeTod.value = tod;
  const nc = getNc();
  if (nc?.setTimeOfDay) {
    nc.setTimeOfDay(tod);
    store.toast(`已切换时段：${label}`, 'info');
  } else {
    store.toast(`当前预览未连接 3D 场景（${label}）`, 'info');
  }
}

/** Place the player on the east-plaza approach axis, facing the main tower. */
function standAtTengwangge(yaw: number): void {
  const nc = getNc();
  const lm = store.content?.landmarks.find((l) => l.id === 'lm_tengwangge');
  if (lm && nc?.teleportTo) {
    nc.teleportTo(lm.pos.x + TWG_STAND[0], lm.pos.z + TWG_STAND[1], yaw);
  }
}

function applyViewPreset(preset: ViewPreset): void {
  const nc = getNc();
  if (!nc?.setView) {
    store.toast(`当前预览未连接 3D 场景（${preset.label}）`, 'info');
    return;
  }
  standAtTengwangge(preset.yaw);
  nc.setView(preset.yaw, preset.pitch, preset.dist);
  store.toast(`观景机位：${preset.label}`, 'info');
}

/** Picking a view from the tab collapses the panel so the 3D view is actually visible. */
function switchView(preset: ViewPreset): void {
  activeViewId.value = preset.id;
  if (!getNc()?.setView) {
    applyViewPreset(preset);
    return;
  }
  applyViewPreset(preset);
  viewing.value = true;
}

function pickViewChip(preset: ViewPreset): void {
  activeViewId.value = preset.id;
  applyViewPreset(preset);
}

function exitViewing(): void {
  viewing.value = false;
  activeTab.value = 'view';
}

function shakeFortune(): void {
  if (shaking.value) return;
  shaking.value = true;
  if (shakeTimer) clearTimeout(shakeTimer);
  shakeTimer = setTimeout(() => {
    shaking.value = false;
    slip.value = drawFortuneSlip();
    void nextTick(() => {
      if (bodyRef.value) {
        bodyRef.value.scrollTo({ top: bodyRef.value.scrollHeight, behavior: 'smooth' });
      }
    });
  }, 460);
}

async function copySlip(): Promise<void> {
  if (!slip.value) return;
  const text = `【滕王阁诗签 · ${slip.value.rank}】${slip.value.title}｜“${slip.value.poem}” —— ${slip.value.meaning}${slip.value.goodFor}`;
  try {
    await navigator.clipboard.writeText(text);
    store.toast('签语已复制', 'success');
  } catch {
    store.toast('当前环境不支持自动复制', 'warn');
  }
}

onBeforeUnmount(() => {
  for (const timer of rubbingTimers.values()) clearInterval(timer);
  rubbingTimers.clear();
  if (shakeTimer) clearTimeout(shakeTimer);
});
</script>

<template>
  <div v-if="!viewing" class="panel-layer" @click.self="emit('close')">
    <div class="panel card twg-panel">
      <div class="panel-head">
        <div>
          <h2>滕王阁 · 落霞与孤鹜</h2>
          <div class="sub">{{ owned ? '已获滕王阁印章 · 四雅游园尽兴体验' : '赋诗盖章 · 飞花接句 · 登阁拓碑 · 观景求签' }}</div>
        </div>
        <button class="panel-close" aria-label="关闭" @click="emit('close')">×</button>
      </div>

      <nav class="twg-tabs" role="tablist" aria-label="滕王阁玩法切换">
        <button
          role="tab"
          class="twg-tab"
          :class="{ active: activeTab === 'quiz' }"
          :aria-selected="activeTab === 'quiz'"
          @click="activeTab = 'quiz'"
        >
          赋诗印章
          <i v-if="owned" class="twg-dot jade" title="已盖章"></i>
        </button>
        <button
          role="tab"
          class="twg-tab"
          :class="{ active: activeTab === 'poetry' }"
          :aria-selected="activeTab === 'poetry'"
          @click="activeTab = 'poetry'"
        >
          飞花接句
          <span class="twg-tab-count">{{ progress.completedPoetryIds.length }}/{{ POETRY_PUZZLES.length }}</span>
        </button>
        <button
          role="tab"
          class="twg-tab"
          :class="{ active: activeTab === 'rubbing' }"
          :aria-selected="activeTab === 'rubbing'"
          @click="activeTab = 'rubbing'"
        >
          登阁拓碑
          <span class="twg-tab-count">{{ progress.collectedRubbings.length }}/{{ RUBBING_ITEMS.length }}</span>
        </button>
        <button
          role="tab"
          class="twg-tab"
          :class="{ active: activeTab === 'view' }"
          :aria-selected="activeTab === 'view'"
          @click="activeTab = 'view'"
        >
          观景诗签
        </button>
      </nav>

      <div ref="bodyRef" class="twg-body">
        <!-- Tab 1: 赋诗印章 -->
        <section v-if="activeTab === 'quiz'">
          <template v-if="!result && task && shuffledQuestions[step]">
            <div class="row between" style="margin-bottom: 10px">
              <span class="chip gold">第 {{ step + 1 }} / {{ shuffledQuestions.length }} 题</span>
              <span class="hint">选项已乱序 · 答对 2 题盖章</span>
            </div>
            <p class="twg-prompt">{{ shuffledQuestions[step].prompt }}</p>
            <div class="list" style="margin-top: 12px">
              <button
                v-for="(opt, i) in shuffledQuestions[step].options"
                :key="`${quizSeed}-${step}-${opt.originalIndex}`"
                class="list-item twg-option"
                :disabled="busy"
                @click="chooseQuiz(i)"
              >
                <span>{{ String.fromCharCode(65 + i) }}. {{ opt.label }}</span>
                <span class="muted">选择</span>
              </button>
            </div>
          </template>

          <template v-else-if="result">
            <div class="twg-result-box">
              <p class="twg-result-title">{{ result.passed ? '答对 ' + result.correct + ' 题，通过！' : '答对 ' + result.correct + ' 题，还差一点' }}</p>
              <p v-if="result.stamp_granted" class="chip jade">获得印章：滕王阁</p>
              <p v-else-if="result.passed" class="chip">已拥有滕王阁印章</p>
              <p v-else class="hint">答对 2 题即可通过，再试一次吧。</p>
            </div>
            <div class="row between" style="margin-top: 14px">
              <button class="btn ghost" @click="emit('close')">离开</button>
              <button class="btn gold" @click="retryQuiz">再答一次</button>
            </div>
          </template>

          <p v-else class="hint">暂未载入滕王阁诗题内容。</p>
        </section>

        <!-- Tab 2: 飞花接句 -->
        <section v-else-if="activeTab === 'poetry'">
          <div class="row between wrap" style="gap: 8px; margin-bottom: 10px">
            <div class="row wrap" style="gap: 6px">
              <span class="chip gold">连胜 {{ progress.currentStreak }}</span>
              <span class="chip">最高 {{ progress.bestStreak }}</span>
              <span v-if="allPoetryDone" class="chip jade">七句通晓</span>
            </div>
            <span class="hint">{{ currentPuzzle.author }}</span>
          </div>

          <div class="twg-puzzle-dots" aria-label="诗句题号">
            <button
              v-for="(p, idx) in POETRY_PUZZLES"
              :key="p.id"
              class="twg-pdot"
              :class="{
                current: idx === puzzleIdx,
                done: progress.completedPoetryIds.includes(p.id),
              }"
              :title="p.title"
              @click="jumpToPuzzle(idx)"
            >
              {{ idx + 1 }}
            </button>
          </div>

          <p class="twg-section-note">按顺序点击下方词砖，拼出「{{ currentPuzzle.title }}」：</p>

          <div
            class="twg-slots"
            :class="{ 'is-correct': poetryFeedback === 'correct', 'is-wrong': poetryFeedback === 'wrong' }"
          >
            <button
              v-for="(label, idx) in chosenLabels"
              :key="chosenTokenKeys[idx]"
              class="twg-tile picked"
              title="点击撤回"
              @click="undoToken(idx)"
            >
              {{ label }}
            </button>
            <span v-if="!chosenLabels.length" class="twg-slot-placeholder">点击下方词砖开始接句…</span>
            <span
              v-for="n in Math.max(0, currentPuzzle.tokens.length - chosenLabels.length)"
              :key="`empty-${n}`"
              class="twg-slot-blank"
              aria-hidden="true"
            />
          </div>

          <div class="twg-pool">
            <button
              v-for="tok in poolTokens"
              :key="tok.key"
              class="twg-tile"
              :class="{ used: chosenTokenKeys.includes(tok.key) }"
              :disabled="chosenTokenKeys.includes(tok.key) || poetryFeedback === 'correct'"
              @click="pickToken(tok.key)"
            >
              {{ tok.label }}
            </button>
          </div>

          <div v-if="poetryFeedback === 'correct'" class="twg-callout jade">
            <div class="twg-callout-head">✓ 句意浑成 · 已收录</div>
            <p class="twg-callout-body">{{ currentPuzzle.appreciation }}</p>
          </div>
          <div v-else-if="poetryFeedback === 'wrong'" class="twg-callout warn">
            <div class="twg-callout-head">句序略有出入，点击已选词砖可撤回重拼。</div>
          </div>

          <div class="row between" style="margin-top: 12px">
            <button class="btn ghost sm" :disabled="!chosenTokenKeys.length" @click="clearTokens">重排</button>
            <button class="btn gold sm" @click="nextPuzzle">{{ poetryFeedback === 'correct' ? '下一句 →' : '换一句' }}</button>
          </div>
        </section>

        <!-- Tab 3: 登阁拓碑 -->
        <section v-else-if="activeTab === 'rubbing'">
          <div class="row between wrap" style="gap: 8px; margin-bottom: 10px">
            <span class="hint">轻点「执墨拓印」，令匾额碑记渐显墨色</span>
            <span v-if="allRubbingsDone" class="chip jade">墨宝齐备 · {{ RUBBING_ITEMS.length }}/{{ RUBBING_ITEMS.length }}</span>
            <span v-else class="chip gold">已拓 {{ progress.collectedRubbings.length }} / {{ RUBBING_ITEMS.length }}</span>
          </div>

          <div class="twg-rubbing-tabs">
            <button
              v-for="item in RUBBING_ITEMS"
              :key="item.id"
              class="twg-rchip"
              :class="{
                active: activeRubbingId === item.id,
                done: progress.collectedRubbings.includes(item.id),
              }"
              @click="activeRubbingId = item.id"
            >
              {{ item.title }}
            </button>
          </div>

          <div class="twg-stele-card">
            <div class="twg-stele-meta">
              <span>{{ activeRubbing.subtitle }}</span>
              <span>{{ activeRubbing.era }}</span>
            </div>

            <div class="twg-paper">
              <div
                class="twg-ink-text"
                :class="{ 'is-long': activeRubbing.inscription.length > 10 }"
                :style="{
                  opacity: 0.14 + (itemRevealPct(activeRubbing.id) / 100) * 0.86,
                  filter: `blur(${((100 - itemRevealPct(activeRubbing.id)) / 100) * 2.2}px)`,
                }"
              >
                {{ activeRubbing.inscription }}
              </div>
              <div
                class="twg-seal"
                :class="{ visible: itemRevealPct(activeRubbing.id) >= 100 }"
                aria-hidden="true"
              >
                {{ activeRubbing.seal }}
              </div>
            </div>

            <div class="twg-progress-track" aria-label="拓印进度">
              <div class="twg-progress-fill" :style="{ width: `${itemRevealPct(activeRubbing.id)}%` }"></div>
            </div>

            <div class="row between" style="margin-top: 8px; align-items: center">
              <span class="hint">显影 {{ itemRevealPct(activeRubbing.id) }}%</span>
              <button
                v-if="!progress.collectedRubbings.includes(activeRubbing.id)"
                class="btn gold sm"
                @click="startRubbing(activeRubbing.id)"
              >
                {{ itemRevealPct(activeRubbing.id) > 0 ? '拓印中…' : '执墨拓印' }}
              </button>
              <span v-else class="chip jade">已收拓本</span>
            </div>

            <p v-if="itemRevealPct(activeRubbing.id) >= 100" class="twg-stele-note">
              {{ activeRubbing.note }}
            </p>
          </div>
        </section>

        <!-- Tab 4: 江风观景与诗签 -->
        <section v-else-if="activeTab === 'view'">
          <div class="twg-block">
            <div class="twg-block-title">天色时辰</div>
            <div class="twg-grid-3">
              <button
                v-for="t in TIME_PRESETS"
                :key="t.id"
                class="twg-ctrl-btn"
                :class="{ active: activeTod === t.id }"
                @click="switchTime(t.id, t.label)"
              >
                <strong>{{ t.label }}</strong>
                <small>{{ t.desc }}</small>
              </button>
            </div>
          </div>

          <div class="twg-block">
            <div class="twg-block-title">观景机位</div>
            <div class="twg-grid-2">
              <button
                v-for="v in VIEW_PRESETS"
                :key="v.id"
                class="twg-ctrl-btn"
                :class="{ active: activeViewId === v.id }"
                @click="switchView(v)"
              >
                <strong>{{ v.label }}</strong>
                <small>{{ v.desc }}</small>
              </button>
            </div>
            <div class="hint twg-view-hint">点选机位后自动收起面板，画面下方可继续切换机位与时辰</div>
          </div>

          <div class="twg-block twg-fortune-box">
            <div class="row between" style="align-items: center; gap: 10px">
              <div>
                <div class="twg-block-title" style="margin-bottom: 2px">滕王阁诗签</div>
                <div class="hint">江风过阁，轻摇一签得古人佳句</div>
              </div>
              <button class="btn gold sm" :class="{ 'is-shaking': shaking }" :disabled="shaking" @click="shakeFortune">
                {{ shaking ? '摇签中…' : slip ? '再摇一签' : '轻摇签筒' }}
              </button>
            </div>

            <div v-if="slip" class="twg-slip" :class="{ 'is-shaking': shaking }">
              <div class="row between" style="margin-bottom: 6px">
                <span class="chip gold">{{ slip.rank }}</span>
                <span class="twg-slip-title">{{ slip.title }}</span>
              </div>
              <p class="twg-slip-poem">「{{ slip.poem }}」</p>
              <p class="twg-slip-meaning">{{ slip.meaning }}</p>
              <div class="row between wrap" style="gap: 8px; margin-top: 8px; align-items: center">
                <span class="hint">{{ slip.goodFor }}</span>
                <button class="btn ghost sm" @click="copySlip">复制签语</button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>

  <!-- Compact sightseeing bar shown after picking a view preset, so the panel never blocks the 3D scene. -->
  <div v-else class="twg-viewbar" role="region" aria-label="滕王阁观景机位">
    <div class="twg-viewbar-top">
      <span class="twg-viewbar-title">滕王阁 · 观景</span>
      <span class="twg-viewbar-cur">{{ VIEW_PRESETS.find((v) => v.id === activeViewId)?.label ?? '自选视角' }}</span>
      <button class="btn ghost sm" @click="exitViewing">返回诗签</button>
    </div>
    <div class="twg-viewbar-row" role="group" aria-label="切换观景机位">
      <button
        v-for="v in VIEW_PRESETS"
        :key="v.id"
        class="twg-vchip"
        :class="{ active: activeViewId === v.id }"
        @click="pickViewChip(v)"
      >
        {{ v.label }}
      </button>
    </div>
    <div class="twg-viewbar-row" role="group" aria-label="切换时辰">
      <button
        v-for="t in TIME_PRESETS"
        :key="t.id"
        class="twg-vchip time"
        :class="{ active: activeTod === t.id }"
        @click="switchTime(t.id, t.label)"
      >
        {{ t.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.twg-panel {
  max-width: 560px;
  width: calc(100vw - 24px);
  max-height: min(86vh, 720px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.twg-tabs {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 2px 2px 10px;
  margin-bottom: 10px;
  border-bottom: 1px solid rgba(90, 68, 38, 0.16);
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}
.twg-tabs::-webkit-scrollbar {
  display: none;
}

.twg-tab {
  flex: 0 0 auto;
  min-height: 40px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid rgba(90, 68, 38, 0.18);
  background: rgba(255, 251, 242, 0.72);
  color: #5b4933;
  font-size: 13.5px;
  font-weight: 700;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease;
}
.twg-tab.active {
  background: linear-gradient(135deg, #2b6f63, #1f554c);
  color: #fffaf0;
  border-color: #1f554c;
}
.twg-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #3aa88b;
}
.twg-tab-count {
  font-size: 11px;
  opacity: 0.78;
  font-variant-numeric: tabular-nums;
}

.twg-body {
  overflow-y: auto;
  padding-right: 2px;
  -webkit-overflow-scrolling: touch;
}

.twg-prompt {
  font-family: var(--serif);
  font-size: 19px;
  font-weight: 800;
  line-height: 1.5;
  margin: 0;
}

.twg-option {
  text-align: left;
  cursor: pointer;
  min-height: 44px;
}

.twg-result-box {
  padding: 16px 14px;
  border-radius: 14px;
  background: rgba(255, 250, 238, 0.85);
  border: 1px solid rgba(182, 141, 70, 0.28);
}
.twg-result-title {
  font-family: var(--serif);
  font-size: 19px;
  font-weight: 800;
  margin: 0 0 8px;
}

.twg-puzzle-dots {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.twg-pdot {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1px solid rgba(90, 68, 38, 0.22);
  background: rgba(255, 252, 244, 0.9);
  color: #6b563c;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.twg-pdot.done {
  background: rgba(43, 111, 99, 0.14);
  border-color: rgba(43, 111, 99, 0.45);
  color: #1f554c;
}
.twg-pdot.current {
  background: #c8953a;
  border-color: #b48027;
  color: #fffaf0;
}

.twg-section-note {
  margin: 0 0 8px;
  font-size: 13.5px;
  color: #5b4933;
}

.twg-slots {
  min-height: 62px;
  padding: 10px;
  border-radius: 14px;
  border: 1.5px dashed rgba(145, 114, 65, 0.42);
  background: rgba(255, 251, 242, 0.85);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  transition: border-color 0.2s ease, background 0.2s ease;
}
.twg-slots.is-correct {
  border-style: solid;
  border-color: rgba(43, 111, 99, 0.55);
  background: rgba(232, 246, 241, 0.72);
}
.twg-slots.is-wrong {
  border-style: solid;
  border-color: rgba(186, 76, 56, 0.5);
  background: rgba(253, 238, 234, 0.72);
}
.twg-slot-placeholder {
  font-size: 13px;
  color: rgba(91, 73, 51, 0.62);
}
.twg-slot-blank {
  width: 34px;
  height: 28px;
  border-radius: 8px;
  border-bottom: 1.5px solid rgba(145, 114, 65, 0.3);
}

.twg-pool {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.twg-tile {
  min-height: 40px;
  padding: 6px 13px;
  border-radius: 10px;
  border: 1px solid rgba(145, 114, 65, 0.32);
  background: linear-gradient(180deg, #fffdf7, #f4ead4);
  color: #3a2d1d;
  font-family: var(--serif);
  font-size: 15.5px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 2px 0 rgba(120, 92, 48, 0.14);
  transition: transform 0.12s ease, opacity 0.15s ease;
}
.twg-tile:active:not(:disabled) {
  transform: translateY(1px);
}
.twg-tile.picked {
  background: linear-gradient(180deg, #2b6f63, #21574e);
  color: #fffaf0;
  border-color: #1f554c;
  box-shadow: none;
}
.twg-tile.used {
  opacity: 0.32;
  cursor: default;
  box-shadow: none;
}

.twg-callout {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  font-size: 13.5px;
  line-height: 1.6;
}
.twg-callout.jade {
  background: rgba(43, 111, 99, 0.1);
  border: 1px solid rgba(43, 111, 99, 0.28);
  color: #1d4b43;
}
.twg-callout.warn {
  background: rgba(186, 76, 56, 0.09);
  border: 1px solid rgba(186, 76, 56, 0.26);
  color: #8f3526;
}
.twg-callout-head {
  font-weight: 800;
}
.twg-callout-body {
  margin: 4px 0 0;
}

.twg-rubbing-tabs {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 8px;
  scrollbar-width: none;
}
.twg-rubbing-tabs::-webkit-scrollbar {
  display: none;
}
.twg-rchip {
  flex: 0 0 auto;
  min-height: 36px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid rgba(90, 68, 38, 0.22);
  background: rgba(255, 252, 244, 0.85);
  color: #5b4933;
  font-size: 12.5px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}
.twg-rchip.done {
  border-color: rgba(43, 111, 99, 0.45);
  color: #1f554c;
}
.twg-rchip.active {
  background: #3a2f22;
  color: #f8efda;
  border-color: #3a2f22;
}

.twg-stele-card {
  padding: 14px;
  border-radius: 16px;
  background: rgba(250, 243, 228, 0.92);
  border: 1px solid rgba(145, 114, 65, 0.28);
}
.twg-stele-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: #745d3f;
  margin-bottom: 10px;
}

.twg-paper {
  position: relative;
  min-height: 118px;
  padding: 20px 18px;
  border-radius: 12px;
  background:
    radial-gradient(circle at 20% 25%, rgba(210, 185, 138, 0.22), transparent 60%),
    linear-gradient(135deg, #f7eed9 0%, #efe2c4 100%);
  border: 1px solid rgba(130, 102, 58, 0.34);
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  overflow: hidden;
}
.twg-ink-text {
  font-family: var(--serif);
  font-size: 32px;
  font-weight: 900;
  letter-spacing: 0.14em;
  color: #1f1b16;
  transition: opacity 0.2s linear, filter 0.2s linear;
}
.twg-ink-text.is-long {
  font-size: 17px;
  letter-spacing: 0.06em;
  line-height: 1.85;
  text-align: left;
}
.twg-seal {
  position: absolute;
  right: 12px;
  bottom: 10px;
  width: 34px;
  height: 34px;
  border-radius: 4px;
  border: 1.5px solid #b83226;
  color: #b83226;
  font-family: var(--serif);
  font-size: 11px;
  font-weight: 800;
  line-height: 1.05;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 2px;
  opacity: 0;
  transform: scale(1.25) rotate(-6deg);
  transition: opacity 0.28s ease, transform 0.28s ease;
}
.twg-seal.visible {
  opacity: 0.88;
  transform: scale(1) rotate(-4deg);
}

.twg-progress-track {
  height: 6px;
  border-radius: 999px;
  background: rgba(90, 68, 38, 0.14);
  overflow: hidden;
  margin-top: 12px;
}
.twg-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #4b4338, #1f1b16);
  transition: width 0.08s linear;
}

.twg-stele-note {
  margin: 10px 0 0;
  font-size: 13.5px;
  line-height: 1.65;
  color: #4f3f2b;
  padding-top: 8px;
  border-top: 1px dashed rgba(145, 114, 65, 0.3);
}

.twg-block {
  margin-bottom: 10px;
}
.twg-block:last-child {
  margin-bottom: 0;
}
.twg-block-title {
  font-size: 13px;
  font-weight: 800;
  color: #5a462f;
  margin-bottom: 6px;
}

.twg-grid-3 {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.twg-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.twg-ctrl-btn {
  min-height: 48px;
  padding: 7px 10px;
  border-radius: 12px;
  border: 1px solid rgba(90, 68, 38, 0.2);
  background: rgba(255, 251, 242, 0.85);
  color: #3a2d1d;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 2px;
  text-align: left;
  cursor: pointer;
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}
.twg-ctrl-btn strong {
  font-size: 13.5px;
}
.twg-ctrl-btn small {
  font-size: 11px;
  opacity: 0.72;
}
.twg-ctrl-btn.active {
  background: linear-gradient(135deg, #2b6f63, #1f554c);
  border-color: #1f554c;
  color: #fffaf0;
}

.twg-fortune-box {
  padding: 12px;
  border-radius: 14px;
  background: rgba(250, 243, 228, 0.82);
  border: 1px solid rgba(182, 141, 70, 0.28);
}
.twg-slip {
  margin-top: 10px;
  padding: 12px;
  border-radius: 12px;
  background: #fffcf4;
  border: 1px solid rgba(182, 141, 70, 0.35);
}
.twg-slip-title {
  font-family: var(--serif);
  font-size: 15px;
  font-weight: 800;
  color: #3a2d1d;
}
.twg-slip-poem {
  font-family: var(--serif);
  font-size: 16.5px;
  font-weight: 800;
  margin: 4px 0 6px;
  color: #1f554c;
}
.twg-slip-meaning {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: #5b4933;
}

.twg-view-hint {
  margin-top: 6px;
  line-height: 1.5;
}

/* Floating sightseeing toolbar so view/time presets are visible without a modal blocking the scene. */
.twg-viewbar {
  position: fixed;
  left: 50%;
  bottom: 92px;
  transform: translateX(-50%);
  z-index: 48;
  width: min(660px, calc(100vw - 24px));
  padding: 10px 12px;
  border-radius: 16px;
  background: rgba(255, 250, 240, 0.94);
  border: 1px solid rgba(145, 114, 65, 0.32);
  box-shadow: 0 10px 28px rgba(28, 22, 12, 0.28);
  backdrop-filter: blur(10px);
  color: #3a2d1d;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.twg-viewbar-top {
  display: flex;
  align-items: center;
  gap: 10px;
}
.twg-viewbar-title {
  font-family: var(--serif);
  font-weight: 800;
  font-size: 14px;
  flex: 0 0 auto;
}
.twg-viewbar-cur {
  font-size: 12px;
  color: #6b563c;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.twg-viewbar-row {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 1px;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}
.twg-viewbar-row::-webkit-scrollbar {
  display: none;
}
.twg-vchip {
  flex: 0 0 auto;
  min-height: 36px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(90, 68, 38, 0.2);
  background: rgba(255, 252, 244, 0.9);
  color: #3a2d1d;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}
.twg-vchip.time {
  min-height: 32px;
  font-size: 12px;
  background: rgba(246, 238, 222, 0.85);
}
.twg-vchip.active {
  background: linear-gradient(135deg, #2b6f63, #1f554c);
  border-color: #1f554c;
  color: #fffaf0;
}

@keyframes twg-shake {
  0%, 100% { transform: rotate(0deg); }
  20% { transform: rotate(-5deg); }
  40% { transform: rotate(5deg); }
  60% { transform: rotate(-4deg); }
  80% { transform: rotate(4deg); }
}
.is-shaking {
  animation: twg-shake 0.44s ease-in-out;
}

@media (max-width: 700px) {
  .twg-viewbar {
    bottom: 132px;
    width: calc(100vw - 16px);
    padding: 8px 10px;
  }
  .twg-vchip {
    min-height: 38px;
  }
}

@media (max-width: 440px) {
  .twg-grid-3 {
    grid-template-columns: 1fr;
  }
  .twg-ink-text {
    font-size: 26px;
  }
}
</style>
