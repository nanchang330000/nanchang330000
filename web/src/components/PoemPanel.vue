<script setup lang="ts">
import { computed, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import { playVoice, resolveVoiceUrl } from '../game/audio';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void }>();
const task = computed(() => store.content?.landmark_tasks.find((t) => t.id === 'task_tengwangge_poem'));
const answers = ref<number[]>([]);
const step = ref(0);
const busy = ref(false);
const result = ref<null | { correct: number; passed: boolean; stamp_granted: boolean; reward: number; quest_completed?: string }>(null);
const owned = computed(() => store.stamps.includes('stamp_tengwangge'));

function choose(optionIndex: number): void {
  if (busy.value || result.value || !task.value) return;
  answers.value[step.value] = optionIndex;
  if (step.value < task.value.questions.length - 1) {
    step.value += 1;
  } else {
    void submit();
  }
}

async function submit(): Promise<void> {
  if (!task.value || busy.value) return;
  busy.value = true;
  try {
    const res = await store.readPoem(answers.value);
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

function retry(): void {
  answers.value = [];
  step.value = 0;
  result.value = null;
}
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card">
      <div class="panel-head">
        <div>
          <h2>滕王阁 · 落霞与孤鹜</h2>
          <div class="sub">{{ owned ? '已获得滕王阁印章，可再答一次温故' : '3 道题答对 2 道，即可盖上滕王阁印章' }}</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <template v-if="!result && task">
        <div class="row between" style="margin-bottom: 8px">
          <span class="chip gold">第 {{ step + 1 }} / {{ task.questions.length }} 题</span>
          <span class="hint">不限时 · 可重试</span>
        </div>
        <p style="font-family: var(--serif); font-size: 20px; font-weight: 800">{{ task.questions[step].prompt }}</p>
        <div class="list" style="margin-top: 10px">
          <button v-for="(opt, i) in task.questions[step].options" :key="i" class="list-item" style="text-align: left; cursor: pointer" :disabled="busy" @click="choose(i)">
            <span>{{ String.fromCharCode(65 + i) }}. {{ opt }}</span>
            <span class="muted">选择</span>
          </button>
        </div>
      </template>

      <template v-else-if="result">
        <p style="font-size: 18px; font-weight: 800">{{ result.passed ? '答对 ' + result.correct + ' 题，通过！' : '答对 ' + result.correct + ' 题，还差一点' }}</p>
        <p v-if="result.stamp_granted" class="chip jade">获得印章：滕王阁</p>
        <p v-else-if="result.passed" class="chip">已拥有滕王阁印章</p>
        <p v-else class="hint">答对 2 题即可通过，再试一次吧。</p>
        <div class="row between" style="margin-top: 14px">
          <button class="btn ghost" @click="emit('close')">离开</button>
          <button class="btn gold" @click="retry">再答一次</button>
        </div>
      </template>
    </div>
  </div>
</template>
