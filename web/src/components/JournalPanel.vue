<script setup lang="ts">
import { computed, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import {
  collectJournalSpots, journalMilestones, journalProgress, journalReward, nearestUndiscovered,
  type JournalChapterId, type JournalSpot,
} from '../game/journal';
import { POI_STYLE, poiGlyph, formatDistance } from '../game/mapModel';

const props = defineProps<{ player?: { x: number; z: number } }>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'waypoint', target: { x: number; z: number; name: string }): void;
}>();

const store = useSessionStore();
type ChapterTab = 'all' | JournalChapterId;
const chapter = ref<ChapterTab>('all');

const content = computed(() => store.content);
const spots = computed<JournalSpot[]>(() => (
  content.value ? collectJournalSpots(content.value, store.manifest ?? undefined) : []
));
const discoveredSet = computed(() => new Set(store.discoveries));
const progress = computed(() => journalProgress(spots.value, store.discoveries));
const reward = computed(() => (content.value ? journalReward(content.value) : 0));
const origin = computed(() => props.player ?? { x: 0, z: 0 });

const next = computed(() => nearestUndiscovered(spots.value, store.discoveries, origin.value.x, origin.value.z));
const allDone = computed(() => progress.value.total > 0 && progress.value.count >= progress.value.total);

const milestones = computed(() => {
  const c = content.value;
  if (!c) return [];
  const titles = c.titles;
  return journalMilestones(c).map((m) => {
    const isAll = !!m.all;
    const target = isAll ? progress.value.total : (m.count ?? 0);
    return {
      titleId: m.title_id,
      name: titles.find((t) => t.id === m.title_id)?.name ?? m.title_id,
      threshold: isAll ? '全收集' : `${target} 处`,
      target,
      unlocked: isAll ? allDone.value : progress.value.count >= target,
    };
  });
});

const tabs = computed(() => [
  { id: 'all' as ChapterTab, label: '全部', count: progress.value.count, total: progress.value.total },
  ...progress.value.chapters.map((c) => ({ id: c.id as ChapterTab, label: c.label, count: c.count, total: c.total })),
]);

function distanceOf(spot: JournalSpot): number {
  return Math.hypot(spot.x - origin.value.x, spot.z - origin.value.z);
}

const filtered = computed(() => {
  const list = chapter.value === 'all' ? spots.value : spots.value.filter((s) => s.chapter === chapter.value);
  return [...list].sort((a, b) => distanceOf(a) - distanceOf(b));
});

function isFound(spot: JournalSpot): boolean {
  return discoveredSet.value.has(spot.id);
}

function guide(spot: JournalSpot): void {
  emit('waypoint', { x: spot.x, z: spot.z, name: spot.name });
}
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card journal-panel">
      <div class="panel-head">
        <div>
          <h2>洪城手记</h2>
          <div class="sub">街头巷尾，走过才算数 · 已收录 {{ progress.count }} / {{ progress.total }}{{ store.touchUi ? '' : ' · 按 B 打开' }}</div>
        </div>
        <button type="button" class="panel-close" aria-label="关闭" @click="emit('close')">×</button>
      </div>

      <div class="jr-hero">
        <div class="jr-hero-copy">
          <span class="jr-kicker">NANCHANG FIELD NOTES</span>
          <h3>走过一座城，记下一段洪城</h3>
          <p>地标、街巷、美食、过江通道与江畔风物，第一次走近就自动收录，每收录一处得 <b>+{{ reward }} 洪城币</b>。</p>
          <div class="jr-milestones">
            <span
              v-for="m in milestones"
              :key="m.titleId"
              class="jr-milestone"
              :class="{ on: m.unlocked }"
            >
              <i aria-hidden="true"></i>
              <b>{{ m.threshold }} · {{ m.name }}</b>
              <em>{{ m.unlocked ? '已解锁' : `${progress.count}/${m.target}` }}</em>
            </span>
          </div>
        </div>
        <div
          class="jr-ring"
          :style="{ background: `conic-gradient(#ffd98a ${progress.pct}%, rgba(255, 255, 255, .18) 0)` }"
          role="img"
          :aria-label="`已收录 ${progress.count} / ${progress.total}`"
        >
          <div class="jr-ring-inner">
            <b class="mono">{{ progress.count }}/{{ progress.total }}</b>
            <small>已收录</small>
          </div>
        </div>
      </div>

      <div v-if="next" class="jr-next">
        <div class="jr-next-copy">
          <span class="jr-next-label">下一处</span>
          <b>{{ next.spot.name }} <em>{{ next.spot.kindLabel }} · 距 {{ formatDistance(next.dist) }}</em></b>
        </div>
        <button type="button" class="btn gold sm" @click="guide(next.spot)">带路</button>
      </div>
      <div v-else class="jr-next done">
        <div class="jr-next-copy">
          <span class="jr-next-label">全部收录</span>
          <b>{{ progress.total }} 处洪城风物已全部收录</b>
        </div>
        <span class="chip jade">洪城活地图</span>
      </div>

      <div class="tabs jr-tabs" role="tablist" aria-label="手记章节">
        <button
          v-for="t in tabs"
          :key="t.id"
          type="button"
          role="tab"
          class="jr-tab"
          :class="{ active: chapter === t.id }"
          :aria-selected="chapter === t.id"
          @click="chapter = t.id"
        >
          {{ t.label }}<em>{{ t.count }}/{{ t.total }}</em>
        </button>
      </div>

      <div v-if="allDone" class="jr-complete">
        <b>{{ progress.total }} 处洪城风物已全部收录</b>
        <span>手记写满，接着自由逛南昌。</span>
      </div>

      <div class="jr-list">
        <div v-for="spot in filtered" :key="spot.id" class="jr-row" :class="{ found: isFound(spot) }">
          <span class="jr-dot" :style="{ background: POI_STYLE[spot.kind].color }" aria-hidden="true">{{ poiGlyph(spot) }}</span>
          <div class="jr-row-main">
            <div class="jr-row-top">
              <b>{{ spot.name }}</b>
              <span class="jr-kind">{{ spot.kindLabel }}</span>
              <span class="jr-dist mono">{{ formatDistance(distanceOf(spot)) }}</span>
            </div>
            <p v-if="isFound(spot)" class="jr-desc">{{ spot.desc }}</p>
            <div v-else class="jr-locked">
              <span>{{ spot.kind === 'bridge' ? '经过即可收录' : '走近即可收录' }}</span>
              <button type="button" class="btn ghost sm" @click="guide(spot)">带路</button>
            </div>
          </div>
          <span class="chip jr-chip" :class="isFound(spot) ? 'jade' : ''">{{ isFound(spot) ? '已收录' : '未寻访' }}</span>
        </div>
        <p v-if="!filtered.length" class="jr-empty">
          {{ allDone ? `${progress.total} 处洪城风物已全部收录` : '这一章还没有可收录的地点。' }}
        </p>
      </div>

      <div class="row between wrap jr-foot">
        <span class="hint">走近地标、街区、美食与站点自动收录；穿过大桥或隧道也会收录。</span>
        <button type="button" class="btn ghost sm" @click="emit('close')">关闭</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.journal-panel { width: min(760px, 100%); }
.jr-hero {
  position: relative; overflow: hidden; display: flex; align-items: center; gap: 16px;
  padding: 18px 20px; border-radius: 20px; color: #fff6e6;
  background: linear-gradient(135deg, #1c3b2f 0%, #246459 52%, #b97b34 100%);
  box-shadow: 0 14px 30px rgba(16, 38, 48, .22);
}
.jr-hero-copy { position: relative; z-index: 1; flex: 1; min-width: 0; }
.jr-kicker { font: 700 10.5px/1 var(--mono); letter-spacing: .16em; color: rgba(255, 236, 198, .78); }
.jr-hero-copy h3 {
  display: block; margin: 7px 0 6px; font-family: var(--serif); font-size: 24px; font-weight: 900;
  letter-spacing: .03em; color: #fffaf0; line-height: 1.25;
  text-shadow: 0 2px 10px rgba(10, 28, 24, .32);
}
.jr-hero-copy h3::after { display: none; content: none; }
.jr-hero-copy p { margin: 0; font-size: 12.5px; line-height: 1.65; color: rgba(255, 244, 224, .82); }
.jr-hero-copy p b { color: #ffe2a8; }
.jr-milestones { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 11px; }
.jr-milestone {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
  background: rgba(8, 24, 32, .28); border: 1px solid rgba(255, 246, 230, .18);
  font-size: 11px; color: rgba(255, 246, 230, .72);
}
.jr-milestone b { font-weight: 700; }
.jr-milestone em { font-style: normal; font: 700 9.5px/1 var(--mono); color: rgba(255, 246, 230, .6); }
.jr-milestone i { width: 7px; height: 7px; border-radius: 50%; background: rgba(255, 246, 230, .34); flex: none; }
.jr-milestone.on { background: rgba(255, 217, 138, .18); border-color: rgba(255, 217, 138, .55); color: #fff3d6; }
.jr-milestone.on i { background: #ffd98a; box-shadow: 0 0 0 3px rgba(255, 217, 138, .22); }
.jr-milestone.on em { color: #ffe2a8; }
.jr-ring {
  position: relative; z-index: 1; flex: none; width: 88px; height: 88px; border-radius: 50%;
  display: grid; place-items: center; margin-left: auto;
  box-shadow: 0 8px 18px rgba(8, 24, 32, .25);
}
.jr-ring-inner {
  width: 70px; height: 70px; border-radius: 50%; display: flex; flex-direction: column;
  align-items: center; justify-content: center; background: #1d4a44;
}
.jr-ring-inner b { font-size: 18px; line-height: 1; }
.jr-ring-inner small { margin-top: 4px; font-size: 10px; color: rgba(255, 240, 210, .75); letter-spacing: .05em; }
.jr-next {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 14px;
  padding: 12px 14px; border-radius: 16px; background: #fbf3df; border: 1px solid #ecd9a6;
}
.jr-next.done { background: #e9f6f1; border-color: #b9dfd3; }
.jr-next-copy { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.jr-next-label { font: 700 10.5px/1 var(--mono); letter-spacing: .08em; color: #a06a12; }
.jr-next.done .jr-next-label { color: #1f7a6a; }
.jr-next-copy b { font-size: 14px; color: var(--ink); }
.jr-next-copy em { font-style: normal; font-weight: 600; color: var(--muted); margin-left: 6px; font-size: 12px; }
.jr-tabs { margin: 14px 0 0; display: flex; }
.jr-tab em { font-style: normal; margin-left: 5px; font: 700 9.5px/1 var(--mono); color: var(--faint); }
.jr-tab.active em { color: rgba(242, 193, 78, .78); }
.jr-complete {
  display: flex; flex-direction: column; gap: 2px; margin-top: 12px; padding: 11px 14px;
  border-radius: 14px; background: var(--jade-soft); border: 1px solid #b9dfd3; color: var(--jade-ink);
}
.jr-complete b { font-size: 13.5px; }
.jr-complete span { font-size: 11.5px; color: #3d7a6c; }
.jr-list { display: flex; flex-direction: column; gap: 6px; margin-top: 12px; }
.jr-row {
  display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border-radius: 14px;
  background: #fffdf8; border: 1px solid #e8dfcd;
}
.jr-row.found { background: #f4faf7; border-color: #cbe6dd; }
.jr-dot {
  flex: none; width: 26px; height: 26px; margin-top: 1px; border-radius: 50%; color: #fffdf8;
  display: grid; place-items: center; font: 700 11px/1 var(--sans);
  box-shadow: 0 0 0 2px #fffdf8, 0 1px 4px rgba(22, 24, 28, .2);
}
.jr-row:not(.found) .jr-dot { opacity: .62; }
.jr-row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.jr-row-top { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.jr-row-top b { font-size: 13.5px; font-weight: 800; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.jr-kind { flex: none; font-size: 10.5px; font-weight: 700; color: var(--muted); }
.jr-dist { margin-left: auto; flex: none; font-weight: 700; font-size: 10.5px; color: var(--coral-ink); }
.jr-desc { margin: 0; font-size: 12px; line-height: 1.62; color: var(--ink2); }
.jr-locked { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 11.5px; color: var(--muted); }
.jr-locked .btn { min-height: 24px; padding: 2px 9px; font-size: 11px; }
.jr-chip { flex: none; align-self: center; }
.jr-row:not(.found) .jr-chip { color: var(--muted); }
.jr-empty { margin: 18px 0; text-align: center; color: var(--muted); font-size: 12.5px; }
.jr-foot { margin-top: 14px; gap: 10px; }
@media (max-width: 620px) {
  .jr-hero { padding: 14px; gap: 10px; }
  .jr-hero-copy h3 { font-size: 19px; }
  .jr-ring { width: 72px; height: 72px; }
  .jr-ring-inner { width: 56px; height: 56px; }
  .jr-ring-inner b { font-size: 15px; }
  .jr-row { padding: 9px 10px; gap: 8px; }
  .jr-row-top { flex-wrap: wrap; }
  .jr-dist { margin-left: 0; }
  .jr-chip { font-size: 10.5px; padding: 1px 7px; }
}
</style>
