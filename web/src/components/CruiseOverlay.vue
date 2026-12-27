<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { Cruise, CruiseDock, CruiseSegment } from '../game/contentTypes';
import { useSessionStore } from '../stores/session';
import { playVoice, resolveVoiceUrl } from '../game/audio';

const props = defineProps<{ dock: CruiseDock; cruise: Cruise }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'arrived', exit: { dock_id: string; name: string; x: number; z: number }): void }>();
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

interface Destination { dock: CruiseDock; seg: CruiseSegment }
const destinations = computed<Destination[]>(() => props.cruise.segments
  .filter((s) => s.from === props.dock.id)
  .map((seg) => ({ seg, dock: props.cruise.docks.find((d) => d.id === seg.to) }))
  .filter((d): d is Destination => !!d.dock));

function clearTimers(): void {
  timers.forEach((t) => clearTimeout(t));
  timers = [];
  if (skipInterval) clearInterval(skipInterval);
  skipInterval = null;
  cancelAnimationFrame(raf);
}

async function go(dest: Destination): Promise<void> {
  clearTimers();
  skipWaitS.value = 0;
  errorText.value = '';
  targetName.value = dest.dock.name;
  phase.value = 'waiting';
  try {
    const s = await store.startCruise(props.dock.id, dest.dock.id);
    session = { rideId: s.rideId, from: props.dock.id, to: dest.dock.id, startedAt: s.startedAt, durationS: s.durationS, minSeconds: s.minSeconds };
    subtitle.value = s.subtitle;
    timers.push(setTimeout(() => {
      phase.value = 'riding';
      const url = resolveVoiceUrl(store.content?.voices ?? [], s.audioId);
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
    }, 2500));
  } catch (e) {
    errorText.value = e instanceof Error ? e.message : '暂时无法登船';
    phase.value = 'error';
  }
}

function skipAnimation(): void {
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
    const res = await store.completeCruise(cur.rideId, cur.from, cur.to, cur.startedAt);
    skipWaitS.value = 0;
    if (skipInterval) { clearInterval(skipInterval); skipInterval = null; }
    phase.value = 'done';
    progress.value = 1;
    rewardText.value = res.daily_first && res.reward > 0
      ? `每日首航奖励 +${res.reward} 洪城币`
      : res.reward > 0 ? `洪城币 +${res.reward}` : '今日首航奖励已领取';
    if (res.reward > 0) store.toast(`游船到岸：${targetName.value}，洪城币 +${res.reward}`, 'success');
    emit('arrived', res.exit);
  } catch (e) {
    const msg = e instanceof Error ? e.message : '到岸结算失败';
    errorText.value = msg.includes('too_short') ? '游船还没靠岸，请稍候' : msg;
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
          <h2>{{ props.dock.name }}</h2>
          <div class="sub">{{ props.cruise.name }} · 赣江游船 · 每日首航 +{{ props.cruise.daily_reward }} 洪城币</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div v-if="phase === 'choose'">
        <p>从{{ props.dock.name }}登船，沿赣江主航道看一江两岸。每日首航有洪城币奖励。</p>
        <div class="list" style="margin-top: 10px">
          <button v-for="d in destinations" :key="d.dock.id" class="btn jade" style="justify-content: space-between" @click="go(d)">
            <span>往 {{ d.dock.name }}</span>
            <span class="mono" style="font-size: 12px; opacity: .85">约 {{ d.seg.duration_s }} 秒</span>
          </button>
        </div>
        <p class="hint" style="margin-top: 10px">游船沿赣江主航道航行，可看滕王阁、秋水广场与南昌之星。乘船期间会暂时离开同屏房间。</p>
      </div>

      <div v-else-if="phase === 'waiting'" class="cruise-shot">
        <div class="line">{{ props.dock.name }} → {{ targetName }}</div>
        <div class="cruise-water"><i class="cruise-boat" /></div>
        <div class="sub">游船靠岸中，请稍候…</div>
      </div>

      <div v-else-if="phase === 'riding'" class="cruise-shot">
        <div class="line">{{ props.cruise.name }} · 赣江航线</div>
        <div class="cruise-water"><i class="cruise-boat" :style="{ left: (8 + progress * 72) + '%' }" /></div>
        <div class="sub">{{ subtitle || '游船正在通过赣江' }}</div>
        <div class="mg-timer"><i :style="{ width: (progress * 100) + '%' }" /></div>
        <div style="font-size: 12px; opacity: .85">{{ props.dock.name }} → {{ targetName }}</div>
      </div>

      <div v-else-if="phase === 'done'">
        <p style="font-weight: 800; font-size: 16px">已到达 {{ targetName }}</p>
        <p v-if="rewardText">{{ rewardText }}</p>
        <p class="hint">下船后你会出现在 {{ targetName }}。</p>
        <div class="row between" style="margin-top: 12px">
          <span />
          <button class="btn gold" @click="emit('close')">下船</button>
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
        <span class="hint">{{ skipWaitS > 0 ? `已跳过动画 · 到岸判定还需 ${skipWaitS} 秒` : '可跳过动画，到岸判定仍按真实时间计算' }}</span>
        <button class="btn ghost sm" :disabled="skipWaitS > 0" @click="skipAnimation">{{ skipWaitS > 0 ? '等待靠岸' : '跳过动画' }}</button>
      </div>
    </div>
  </div>
</template>
