<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import { formatCountdown, formatEventSchedule, nextEventStart } from '../game/events';

const emit = defineEmits<{ (e: 'close'): void; (e: 'waypoint', target: { x: number; z: number; name: string }): void }>();
const store = useSessionStore();
const nowTick = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;

const KIND_META: Record<string, { label: string; chip: string; text: string }> = {
  fountain: { label: '喷泉', chip: 'blue', text: '秋水广场音乐喷泉，到广场 80 米内停留 30 秒可领洪城币。' },
  flag: { label: '升旗观礼', chip: 'coral', text: '周末清晨八一广场升旗观礼，庄重肃立，不骑乘载具。' },
  fireworks: { label: '周末烟花', chip: 'gold', text: '周六晚秋水广场上空烟花，赣江两岸都能看到；到广场 220 米内停留 5 秒可领到场奖励。' },
};

const events = computed(() => {
  const now = new Date(nowTick.value + store.serverOffsetMs);
  const c = store.content;
  if (!c) return [];
  return c.events.map((ev) => {
    const win = nextEventStart(ev, now);
    const lm = c.landmarks.find((l) => l.id === ev.landmark_id);
    return {
      ev,
      meta: KIND_META[ev.kind] ?? { label: ev.kind, chip: '', text: '' },
      win,
      landmark: lm ?? null,
      schedule: formatEventSchedule(ev),
    };
  }).sort((a, b) => (Number(b.win.active) - Number(a.win.active)) || (a.win.startsInMs - b.win.startsInMs));
});

function statusText(item: { win: { active: boolean; startsInMs: number; endsInMs: number } }): string {
  if (item.win.active) return `进行中 · 还剩 ${formatCountdown(item.win.endsInMs)}`;
  return `${formatCountdown(item.win.startsInMs)} 后开始`;
}

function guide(item: { landmark: { name: string; pos: { x: number; z: number } } | null }): void {
  if (!item.landmark) return;
  emit('waypoint', { x: item.landmark.pos.x, z: item.landmark.pos.z, name: item.landmark.name });
}

onMounted(() => { timer = setInterval(() => { nowTick.value = Date.now(); }, 1000); });
onBeforeUnmount(() => { if (timer) clearInterval(timer); });
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card">
      <div class="panel-head">
        <div>
          <h2>城市活动日历</h2>
          <div class="sub">喷泉 · 升旗观礼 · 周末烟花 · 时间均为北京时间</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div class="list">
        <div v-for="item in events" :key="item.ev.id" class="cal-item card" :class="{ active: item.win.active }">
          <div class="row between wrap">
            <div class="row">
              <span class="chip" :class="item.meta.chip">{{ item.meta.label }}</span>
              <b>{{ item.ev.name }}</b>
            </div>
            <span class="chip" :class="item.win.active ? 'jade' : ''">{{ statusText(item) }}</span>
          </div>
          <p class="hint" style="margin: 6px 0 4px">{{ item.meta.text }}</p>
          <div class="row between wrap">
            <span class="hint">{{ item.schedule }}<template v-if="item.landmark"> · {{ item.landmark.name }}</template><template v-if="item.ev.reward > 0"> · 到场 +{{ item.ev.reward }} 洪城币</template></span>
            <button v-if="item.landmark" class="btn ghost sm" @click="guide(item)">带路</button>
          </div>
        </div>
      </div>

      <div class="row between" style="margin-top: 14px">
        <span class="hint">活动按服务器时间（北京时间）开放；庄重区内请肃立观礼。</span>
        <button class="btn ghost sm" @click="emit('close')">关闭</button>
      </div>
    </div>
  </div>
</template>
