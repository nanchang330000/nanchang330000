<script setup lang="ts">
import { computed } from 'vue';
import { useSessionStore } from '../stores/session';
import type { ItineraryStop } from '../game/contentTypes';
import { isItineraryStopDone, itineraryProgress, type ItineraryState } from '../game/itinerary';

const emit = defineEmits<{ (e: 'close'): void; (e: 'waypoint', target: { x: number; z: number; name: string }): void }>();
const store = useSessionStore();

const KIND_LABEL: Record<string, string> = {
  food: '过早', riddle: '灯谜', landmark: '地标', metro: '地铁', fishing: '夜钓', market: '夜市', free: '自由',
};

const stops = computed(() => store.content?.itinerary_stops ?? []);
const state = computed<ItineraryState>(() => ({
  quests: store.quests,
  stamps: store.stamps,
  best: (id: string) => store.bestScoreOf(id),
}));
const progress = computed(() => itineraryProgress(stops.value, state.value));
const pct = computed(() => (progress.value.total ? Math.round((progress.value.done / progress.value.total) * 100) : 0));

function done(stop: ItineraryStop): boolean {
  return isItineraryStopDone(stop, state.value);
}

function guide(stop: ItineraryStop): void {
  emit('waypoint', { x: stop.target.x, z: stop.target.z, name: stop.place });
}
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card itinerary-panel">
      <div class="panel-head">
        <div>
          <h2>南昌一日线</h2>
          <div class="sub">07:30 – 21:00 · {{ stops.length }} 站行程 · {{ progress.total }} 站必打卡 · 任务面板 / 设置可打开</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div class="it-hero">
        <svg class="it-hero-art" viewBox="0 0 320 120" aria-hidden="true">
          <circle cx="268" cy="30" r="18" fill="rgba(255, 226, 168, .9)" />
          <g fill="rgba(255, 255, 255, .14)">
            <rect x="18" y="70" width="22" height="40" /><rect x="46" y="52" width="18" height="58" />
            <rect x="70" y="78" width="26" height="32" /><rect x="104" y="44" width="20" height="66" />
            <rect x="130" y="64" width="24" height="46" /><rect x="160" y="56" width="18" height="54" />
            <rect x="184" y="74" width="28" height="36" /><rect x="220" y="48" width="20" height="62" />
            <rect x="250" y="64" width="24" height="46" /><rect x="280" y="76" width="24" height="34" />
          </g>
          <g fill="rgba(255, 255, 255, .24)">
            <polygon points="172,54 186,36 200,54" /><rect x="177" y="54" width="18" height="10" />
            <polygon points="168,64 186,46 204,64" /><rect x="174" y="64" width="24" height="12" />
            <polygon points="164,78 186,58 208,78" /><rect x="171" y="78" width="30" height="18" />
          </g>
          <rect x="0" y="108" width="320" height="12" fill="rgba(13, 30, 42, .35)" />
        </svg>
        <div class="it-hero-copy">
          <span class="it-kicker">NANCHANG ONE DAY</span>
          <h3>从巷口烟火到赣江夜色</h3>
          <p>过早、诗词、灯谜、地铁过江、喷泉、夜钓、夜市与摩天轮，一条线逛完一江两岸。</p>
        </div>
        <div class="it-ring" :style="{ background: `conic-gradient(#ffd98a ${pct}%, rgba(255, 255, 255, .18) 0)` }">
          <div class="it-ring-inner">
            <b class="mono">{{ progress.done }}/{{ progress.total }}</b>
            <small>已打卡</small>
          </div>
        </div>
      </div>

      <div v-if="progress.next" class="it-next">
        <div class="it-next-copy">
          <span class="it-next-label">下一站 · {{ progress.next.time }}</span>
          <b>{{ progress.next.title }} <em>{{ progress.next.place }}</em></b>
        </div>
        <button class="btn gold sm" @click="guide(progress.next)">带路去下一站</button>
      </div>
      <div v-else class="it-next done">
        <div class="it-next-copy">
          <span class="it-next-label">一日线达成</span>
          <b>七站必打卡全部完成，继续自由逛南昌</b>
        </div>
        <span class="chip jade">全部完成</span>
      </div>

      <div class="it-list">
        <div v-for="stop in stops" :key="stop.id" class="it-stop" :class="{ done: done(stop), optional: stop.optional }">
          <div class="it-time">
            <b class="mono">{{ stop.time }}</b>
            <i />
          </div>
          <div class="it-card">
            <div class="it-card-head">
              <div class="it-card-title">
                <span class="chip" :class="done(stop) ? 'jade' : (stop.optional ? '' : 'gold')">{{ done(stop) ? '已完成' : (stop.optional ? '自由体验' : '待打卡') }}</span>
                <span class="chip">{{ KIND_LABEL[stop.kind] || stop.kind }}</span>
                <b>{{ stop.title }}</b>
              </div>
              <button class="btn ghost sm" @click="guide(stop)">带路</button>
            </div>
            <div class="it-place">{{ stop.place }}</div>
            <p class="it-detail">{{ stop.detail }}</p>
          </div>
        </div>
      </div>

      <div class="row between wrap" style="margin-top: 14px; gap: 10px">
        <span class="hint">打卡进度会自动读取任务、印章与小游戏最高分；点「带路」升起金色光柱并在小地图画出路线。</span>
        <button class="btn ghost sm" @click="emit('close')">关闭</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.itinerary-panel { width: min(720px, 100%); }
.it-hero {
  position: relative; overflow: hidden; display: flex; align-items: center; gap: 16px;
  padding: 18px 20px; border-radius: 20px; color: #fff6e6;
  background: linear-gradient(135deg, #183a4d 0%, #246459 55%, #b97b34 100%);
  box-shadow: 0 14px 30px rgba(16, 38, 48, .22);
}
.it-hero-art { position: absolute; right: 76px; bottom: -6px; width: 290px; height: 108px; opacity: .8; pointer-events: none; }
.it-hero-copy { position: relative; z-index: 1; flex: 1; min-width: 0; max-width: 380px; }
.it-kicker { font: 700 10.5px/1 var(--mono); letter-spacing: .16em; color: rgba(255, 236, 198, .78); }
.it-hero-copy h3 {
  display: block; margin: 7px 0 6px; font-family: var(--serif); font-size: 25px; font-weight: 900;
  letter-spacing: .03em; color: #fffaf0; line-height: 1.25;
  text-shadow: 0 2px 10px rgba(10, 28, 32, .34);
}
.it-hero-copy h3::after { display: none; content: none; }
.it-hero-copy p { margin: 0; font-size: 12.5px; line-height: 1.65; color: rgba(255, 244, 224, .82); }
.it-ring {
  position: relative; z-index: 1; flex: none; width: 88px; height: 88px; border-radius: 50%;
  display: grid; place-items: center; margin-left: auto;
  box-shadow: 0 8px 18px rgba(8, 24, 32, .25);
}
.it-ring-inner {
  width: 70px; height: 70px; border-radius: 50%; display: flex; flex-direction: column;
  align-items: center; justify-content: center; background: #1d4a4c;
}
.it-ring-inner b { font-size: 19px; line-height: 1; }
.it-ring-inner small { margin-top: 4px; font-size: 10px; color: rgba(255, 240, 210, .75); letter-spacing: .05em; }
.it-next {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 14px;
  padding: 12px 14px; border-radius: 16px; background: #fbf3df; border: 1px solid #ecd9a6;
}
.it-next.done { background: #e9f6f1; border-color: #b9dfd3; }
.it-next-copy { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.it-next-label { font: 700 10.5px/1 var(--mono); letter-spacing: .08em; color: #a06a12; }
.it-next.done .it-next-label { color: #1f7a6a; }
.it-next-copy b { font-size: 14px; color: var(--ink); }
.it-next-copy em { font-style: normal; font-weight: 600; color: var(--muted); margin-left: 6px; font-size: 12px; }
.it-list { display: flex; flex-direction: column; gap: 4px; margin-top: 14px; }
.it-stop { display: flex; gap: 12px; align-items: stretch; }
.it-time { flex: none; width: 56px; display: flex; flex-direction: column; align-items: center; padding-top: 12px; }
.it-time b { font-size: 12.5px; color: var(--ink2); letter-spacing: .01em; }
.it-time i { flex: 1; width: 2px; margin-top: 7px; border-radius: 2px; background: linear-gradient(180deg, #d9cfba, rgba(217, 207, 186, 0)); }
.it-card {
  flex: 1; min-width: 0; margin: 4px 0; padding: 10px 13px 11px; border-radius: 15px;
  background: #fffdf8; border: 1px solid #e8dfcd;
}
.it-stop.done .it-card { background: #f4faf7; border-color: #cbe6dd; }
.it-stop.optional .it-card { background: #faf7f1; border-style: dashed; }
.it-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.it-card-title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.it-card-title b { font-size: 14px; color: var(--ink); }
.it-place { margin-top: 5px; font-size: 11.5px; font-weight: 700; color: #a06a12; }
.it-stop.done .it-place { color: #1f7a6a; }
.it-detail { margin: 4px 0 0; font-size: 12px; line-height: 1.6; color: var(--ink2); }
@media (max-width: 620px) {
  .it-hero { padding: 14px; gap: 10px; }
  .it-hero-art { display: none; }
  .it-hero-copy h3 { font-size: 20px; }
  .it-ring { width: 74px; height: 74px; }
  .it-ring-inner { width: 58px; height: 58px; }
  .it-time { width: 44px; }
}
</style>
