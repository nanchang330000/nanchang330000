<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { Station } from '../game/contentTypes';
import { useSessionStore } from '../stores/session';
import { playVoice, resolveVoiceUrl } from '../game/audio';

const props = defineProps<{ station: Station }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'arrived', exit: { station_id: string; x: number; z: number }): void }>();
const store = useSessionStore();
type Phase = 'choose' | 'waiting' | 'riding' | 'done' | 'error';
const phase = ref<Phase>('choose');
const errorText = ref('');
const progress = ref(0);
const subtitle = ref('');
const targetName = ref('');
const rewardText = ref('');
const skipWaitS = ref(0);
let timers: ReturnType<typeof setTimeout>[] = [];
let skipInterval: ReturnType<typeof setInterval> | null = null;
let raf = 0;
let session: { rideId: string; from: string; to: string; startedAt: number; durationS: number; minSeconds: number } | null = null;

const destinations = computed(() => {
  const all = store.content?.metro.stations ?? [];
  const segs = store.content?.metro.rideable_segments ?? [];
  return segs.filter((s) => s.from === props.station.id).map((s) => all.find((x) => x.id === s.to)).filter(Boolean) as Station[];
});

function clearTimers(): void {
  timers.forEach((t) => clearTimeout(t));
  timers = [];
  if (skipInterval) clearInterval(skipInterval);
  skipInterval = null;
  cancelAnimationFrame(raf);
}

async function go(to: Station): Promise<void> {
  clearTimers();
  skipWaitS.value = 0;
  errorText.value = '';
  targetName.value = to.name;
  phase.value = 'waiting';
  try {
    const s = await store.startMetro(props.station.id, to.id);
    session = { rideId: s.rideId, from: props.station.id, to: to.id, startedAt: s.startedAt, durationS: s.durationS, minSeconds: s.minSeconds };
    subtitle.value = s.subtitle;
    timers.push(setTimeout(() => {
      phase.value = 'riding';
      const seg = store.content?.metro.rideable_segments.find((x) => x.from === props.station.id && x.to === to.id);
      const url = resolveVoiceUrl(store.content?.voices ?? [], seg?.audio_id ?? null);
      void playVoice(url, store.saveState?.settings.voice !== false);
      progress.value = 0;
      const rideStart = performance.now();
      const tick = (now: number) => {
        if (phase.value !== 'riding') return;
        progress.value = Math.min(1, (now - rideStart) / (s.durationS * 1000));
        if (progress.value < 1) raf = requestAnimationFrame(tick);
        else void arrive();
      };
      raf = requestAnimationFrame(tick);
    }, 11000));
  } catch (e) {
    errorText.value = e instanceof Error ? e.message : '暂时无法乘车';
    phase.value = 'error';
  }
}

async function skipAnimation(): Promise<void> {
  if (!session || phase.value === 'done' || skipWaitS.value > 0) return;
  clearTimers();
  phase.value = 'riding';
  progress.value = 1;
  const elapsed = Date.now() - session.startedAt;
  const wait = Math.max(0, session.minSeconds * 1000 - elapsed);
  if (wait <= 0) { void arrive(); return; }
  skipWaitS.value = Math.ceil(wait / 1000);
  skipInterval = setInterval(() => {
    skipWaitS.value = Math.max(0, skipWaitS.value - 1);
    if (skipWaitS.value === 0 && skipInterval) {
      clearInterval(skipInterval);
      skipInterval = null;
    }
  }, 1000);
  timers.push(setTimeout(() => { void arrive(); }, wait));
}

async function arrive(): Promise<void> {
  if (!session || phase.value === 'done') return;
  const cur = session;
  try {
    const res = await store.completeMetro(cur.rideId, cur.from, cur.to, cur.startedAt);
    skipWaitS.value = 0;
    if (skipInterval) { clearInterval(skipInterval); skipInterval = null; }
    phase.value = 'done';
    progress.value = 1;
    rewardText.value = res.reward > 0 ? `任务完成，奖励 ${res.reward} 洪城币` : '';
    if (res.quest_completed) {
      const q = store.content?.quests.find((x) => x.id === res.quest_completed);
      if (q) store.toast(`任务完成：${q.title}，奖励 ${q.reward} 洪城币`, 'success');
    }
    emit('arrived', res.exit);
  } catch (e) {
    errorText.value = e instanceof Error && e.message.includes('too_short') ? '请完成乘车后再下车' : (e instanceof Error ? e.message : '到站结算失败');
    phase.value = 'error';
  }
}

onBeforeUnmount(clearTimers);
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card narrow">
      <div class="panel-head">
        <div>
          <h2>{{ props.station.name.endsWith('站') ? props.station.name : props.station.name + '站' }}</h2>
          <div class="sub">1 号线 · 过江段 · {{ props.station.intro }}</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div v-if="phase === 'choose'">
        <p>选择方向。乘车全程约 40 秒，含南昌话报站（当前以字幕呈现）。</p>
        <div class="list" style="margin-top: 10px">
          <button v-for="d in destinations" :key="d.id" class="btn jade" style="justify-content: center" @click="go(d)">往 {{ d.name }}</button>
        </div>
        <p class="hint" style="margin-top: 10px">乘车期间会暂时离开同屏房间，到站后重新出现。</p>
      </div>
      <div v-else-if="phase === 'waiting'" class="metro-shot">
        <div class="line">{{ props.station.name }} → {{ targetName }}</div>
        <div class="sub">候车中，列车即将进站…</div>
        <div style="font-size: 12px; opacity: .8">约 10 秒</div>
      </div>
      <div v-else-if="phase === 'riding'" class="metro-shot">
        <div class="line">1 号线 · 过江</div>
        <div class="sub">{{ subtitle || '列车正在通过赣江' }}</div>
        <div class="mg-timer"><i :style="{ width: (progress * 100) + '%' }" /></div>
        <div style="font-size: 12px; opacity: .85">{{ props.station.name }} → {{ targetName }}</div>
      </div>
      <div v-else-if="phase === 'done'">
        <p style="font-weight: 800; font-size: 16px">已到达 {{ targetName }}</p>
        <p v-if="rewardText">{{ rewardText }}</p>
        <p class="hint">出站后你会出现在 {{ targetName }} 站出口。</p>
        <div class="row between" style="margin-top: 12px">
          <span />
          <button class="btn gold" @click="emit('close')">出站</button>
        </div>
      </div>
      <div v-else>
        <p class="error-text">{{ errorText }}</p>
        <div class="row between">
          <button class="btn ghost" @click="emit('close')">关闭</button>
          <button class="btn gold" @click="phase = 'choose'; errorText = ''">重试</button>
        </div>
      </div>

      <div v-if="phase === 'waiting' || phase === 'riding'" class="row between" style="margin-top: 12px">
        <span class="hint">{{ skipWaitS > 0 ? `已跳过动画 · 到站判定还需 ${skipWaitS} 秒` : '可跳过动画，任务判定仍按真实时间计算' }}</span>
        <button class="btn ghost sm" :disabled="skipWaitS > 0" @click="skipAnimation">{{ skipWaitS > 0 ? '等待到站' : '跳过动画' }}</button>
      </div>
    </div>
  </div>
</template>
