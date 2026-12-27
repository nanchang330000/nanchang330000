<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import { formatCountdown, formatEventCountdown, formatEventSchedule, formatEventStartLabel, nextEventStart } from '../game/events';

const emit = defineEmits<{ (e: 'close'): void; (e: 'waypoint', target: { x: number; z: number; name: string }): void }>();
const store = useSessionStore();
const nowTick = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;
const nowDate = computed(() => new Date(nowTick.value + store.serverOffsetMs));

const KIND_META: Record<string, { label: string; chip: string; text: string }> = {
  fountain: { label: '喷泉', chip: 'blue', text: '秋水广场音乐喷泉，到广场 80 米内停留 30 秒可领洪城币。' },
  flag: { label: '升旗观礼', chip: 'coral', text: '周末清晨八一广场升旗观礼，庄重肃立，不骑乘载具。' },
  fireworks: { label: '烟花', chip: 'gold', text: '秋水广场上空烟花，赣江两岸都能看到；到广场 220 米内停留 5 秒可领到场奖励。' },
};

const events = computed(() => {
  const now = nowDate.value;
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

const tonightEvents = computed(() => events.value.filter(
  (item) => item.win.active || formatEventStartLabel(item.win.startsAt, nowDate.value).startsWith('今天 '),
));

function statusText(item: { win: { active: boolean; startsInMs: number; endsInMs: number; startsAt: Date } }): string {
  if (item.win.active) return `进行中 · 还剩 ${formatCountdown(item.win.endsInMs)}`;
  return `${formatEventStartLabel(item.win.startsAt, nowDate.value)} · ${formatEventCountdown(item.win.startsInMs)} 后开始`;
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
          <div class="sub">喷泉 · 升旗观礼 · 烟花 · 时间均为北京时间</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div v-if="tonightEvents.length" class="cal-tonight card">
        <b>今天可参与</b>
        <span>{{ tonightEvents.map((item) => item.ev.name).join('、') }}</span>
      </div>
      <div v-else-if="events.length" class="cal-tonight card">
        <b>今天暂无活动</b>
        <span>下一场 {{ events[0].ev.name }} · {{ statusText(events[0]) }}</span>
      </div>

      <div class="list">
        <div v-for="item in events" :key="item.ev.id" class="cal-item card" :class="{ active: item.win.active }">
          <div class="cal-head">
            <div class="cal-title">
              <span class="chip" :class="item.meta.chip">{{ item.meta.label }}</span>
              <b>{{ item.ev.name }}</b>
            </div>
            <span class="chip cal-status" :class="item.win.active ? 'jade' : ''">{{ statusText(item) }}</span>
          </div>
          <p class="hint cal-desc">{{ item.meta.text }}</p>
          <div class="cal-foot">
            <span class="hint cal-schedule">{{ item.schedule }}<template v-if="item.landmark"> · {{ item.landmark.name }}</template><template v-if="item.ev.reward > 0"> · 到场 +{{ item.ev.reward }} 洪城币</template></span>
            <button v-if="item.landmark" class="btn ghost sm cal-go" @click="guide(item)">带路</button>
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

<style scoped>
.cal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.cal-title { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
.cal-title b { font-size: 14.5px; line-height: 1.35; color: var(--ink); }
.cal-status { flex: none; margin-top: 1px; }
.cal-tonight { display: flex; align-items: center; gap: 10px; padding: 9px 12px; margin-bottom: 10px; font-size: 13px; }
.cal-tonight b { color: var(--ink); }
.cal-desc { margin: 7px 0 8px; }
.cal-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.cal-schedule { flex: 1; min-width: 0; }
.cal-go { flex: none; }
@media (max-width: 480px) {
  .cal-head { flex-wrap: wrap; gap: 6px; }
  .cal-title { flex: 1 1 auto; }
  .cal-status { margin-left: auto; }
}
</style>
