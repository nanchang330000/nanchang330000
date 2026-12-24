<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, toRaw, watch } from 'vue';
import { useSessionStore } from '../stores/session';
import { drawCityMap } from '../game/mapRender';
import {
  clampMapCenter, collectMapPois, distanceTo, formatDistance, hitTestPoi,
  MAP_FILTERS, POI_STYLE, poiGlyph, sortPoisByDistance,
  type MapFilter, type MapPoi, type MapTransform,
} from '../game/mapModel';
import { spanX, spanZ } from '../game/worldMath';
import { collectJournalSpots, journalProgress } from '../game/journal';

const props = defineProps<{
  player: { x: number; z: number; yaw: number };
  waypoint?: { x: number; z: number; label?: string; name?: string } | null;
  teleporting?: boolean;
}>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'waypoint', target: { x: number; z: number; name: string }): void;
  (e: 'teleport', poi: MapPoi): void;
}>();

const store = useSessionStore();
const filter = ref<MapFilter>('all');
const selectedId = ref<string | null>(null);
const hoverId = ref<string | null>(null);
const hoverPos = ref<{ x: number; y: number } | null>(null);
const zoom = ref(1);
const center = ref<{ x: number; z: number } | null>(null);
const mapEl = ref<HTMLDivElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);
const size = reactive({ w: 640, h: 520 });
const PAD = 14;

const rawManifest = computed(() => (store.manifest ? toRaw(store.manifest) : null));
const rawContent = computed(() => (store.content ? toRaw(store.content) : null));
const worldCenter = computed(() => {
  const m = rawManifest.value;
  return m ? { x: spanX(m) / 2, z: spanZ(m) / 2 } : { x: 0, z: 0 };
});
const wp = computed(() => (props.waypoint ? {
  x: props.waypoint.x, z: props.waypoint.z, name: props.waypoint.name ?? props.waypoint.label,
} : null));

const allPois = computed<MapPoi[]>(() => {
  if (!rawContent.value || !rawManifest.value) return [];
  return collectMapPois(rawContent.value, filter.value, rawManifest.value);
});
const pois = computed(() => sortPoisByDistance(allPois.value, props.player));
const filtersWithCounts = computed(() => MAP_FILTERS.map((t) => ({
  ...t,
  count: rawContent.value && rawManifest.value ? collectMapPois(rawContent.value, t.id, rawManifest.value).length : 0,
  color: t.id === 'all' ? '#16181c' : POI_STYLE[t.id].color,
})));
const selectedPoi = computed(() => allPois.value.find((p) => p.id === selectedId.value) ?? null);
const teleportCost = computed(() => store.content?.economy.teleport_cost ?? 10);
const hoverPoi = computed(() => (hoverId.value ? allPois.value.find((p) => p.id === hoverId.value) ?? null : null));
const hoverDistance = computed(() => (hoverPoi.value ? formatDistance(distanceTo(hoverPoi.value.x, hoverPoi.value.z, props.player)) : ''));
const discoveredSet = computed(() => new Set(store.discoveries));
const journalSummary = computed(() => {
  if (!rawContent.value) return { count: 0, total: 0 };
  const spots = collectJournalSpots(rawContent.value, rawManifest.value ?? undefined);
  const p = journalProgress(spots, store.discoveries);
  return { count: p.count, total: p.total };
});

let tf: MapTransform | null = null;
let raf = 0;
let ro: ResizeObserver | null = null;

function scheduleDraw(): void {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    draw();
  });
}

function draw(): void {
  const el = canvasEl.value;
  const m = rawManifest.value;
  const c = rawContent.value;
  if (!el || !m || !c) return;
  const w = Math.max(120, size.w);
  const h = Math.max(120, size.h);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (el.width !== bw || el.height !== bh) {
    el.width = bw;
    el.height = bh;
  }
  const ctx = el.getContext('2d');
  if (!ctx) return;
  tf = drawCityMap({
    ctx, width: w, height: h, dpr, pad: PAD,
    manifest: m, content: c,
    filter: filter.value,
    zoom: zoom.value,
    center: center.value ?? worldCenter.value,
    player: props.player,
    waypoint: wp.value,
    selectedId: selectedId.value,
    hoverId: hoverId.value,
    discovered: store.discoveries,
  });
}

function clampCenter(x: number, z: number, zLevel = zoom.value): { x: number; z: number } {
  const m = rawManifest.value;
  if (!m) return { x, z };
  return clampMapCenter(x, z, spanX(m), spanZ(m), zLevel, size.w, size.h, PAD);
}

function localPoint(e: { clientX: number; clientY: number }): { x: number; y: number } {
  const r = canvasEl.value!.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

const drag = { active: false, moved: false, pointerId: 0, startX: 0, startY: 0, startCenter: { x: 0, z: 0 } };
const activePointers = new Map<number, { x: number; y: number }>();
let pinchState: { dist: number; zoom: number } | null = null;

function zoomAtPoint(p: { x: number; y: number }, nextZoomRaw: number): void {
  const m = rawManifest.value;
  if (!m || !tf) return;
  const nextZoom = Math.max(1, Math.min(6, nextZoomRaw));
  if (Math.abs(nextZoom - zoom.value) < 0.001) return;
  const wx = tf.wx(p.x);
  const wz = tf.wz(p.y);
  const fit = Math.min((size.w - 2 * PAD) / spanX(m), (size.h - 2 * PAD) / spanZ(m));
  const scale = fit * nextZoom;
  const cx = wx - (p.x - size.w / 2) / scale;
  const cz = wz - (p.y - size.h / 2) / scale;
  zoom.value = nextZoom;
  center.value = nextZoom <= 1.001 ? null : clampMapCenter(cx, cz, spanX(m), spanZ(m), nextZoom, size.w, size.h, PAD);
  hoverId.value = null;
  hoverPos.value = null;
  scheduleDraw();
}

function onPointerDown(e: PointerEvent): void {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    drag.active = false;
    drag.moved = true;
    drag.pointerId = -1;
    pinchState = { dist: Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)), zoom: zoom.value };
    return;
  }
  if (activePointers.size === 1) {
    pinchState = null;
    drag.active = true;
    drag.moved = false;
    drag.pointerId = e.pointerId;
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    drag.startCenter = { ...(center.value ?? worldCenter.value) };
  }
}

function hitAt(p: { x: number; y: number }): MapPoi | null {
  if (!tf) return null;
  const hit = hitTestPoi(allPois.value, p.x, p.y, tf, 15);
  if (!hit) return null;
  if (hit.kind === 'bridge' && filter.value !== 'bridge' && hit.id !== selectedId.value) return null;
  return hit;
}

function onPointerMove(e: PointerEvent): void {
  const el = canvasEl.value;
  if (!el) return;
  const p = localPoint(e);
  if (activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2 && pinchState) {
      const pts = [...activePointers.values()];
      const dist = Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
      const midRaw = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      zoomAtPoint(localPoint({ clientX: midRaw.x, clientY: midRaw.y }), pinchState.zoom * (dist / pinchState.dist));
      el.style.cursor = 'grabbing';
      return;
    }
  }
  if (drag.active) {
    if (e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
    if (drag.moved) {
      if (zoom.value > 1 && tf) {
        center.value = clampCenter(drag.startCenter.x - dx / tf.scale, drag.startCenter.z - dy / tf.scale);
      }
      hoverId.value = null;
      hoverPos.value = null;
      el.style.cursor = 'grabbing';
      scheduleDraw();
    }
    return;
  }
  if (!tf) return;
  const hit = hitAt(p);
  const id = hit ? hit.id : null;
  if (id !== hoverId.value) {
    hoverId.value = id;
    scheduleDraw();
  }
  hoverPos.value = id ? { x: p.x, y: p.y } : null;
  el.style.cursor = id ? 'pointer' : zoom.value > 1 ? 'grab' : 'default';
}

function onPointerUp(e: PointerEvent): void {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinchState = null;
  if (!drag.active || drag.pointerId !== e.pointerId) return;
  const wasDrag = drag.moved;
  drag.active = false;
  (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  if (canvasEl.value) canvasEl.value.style.cursor = hoverId.value ? 'pointer' : zoom.value > 1 ? 'grab' : 'default';
  if (wasDrag) return;
  const p = localPoint(e);
  const hit = hitAt(p);
  if (hit) selectPoi(hit);
  else selectedId.value = null;
  scheduleDraw();
}

function onPointerLeave(): void {
  if (drag.active) return;
  hoverId.value = null;
  hoverPos.value = null;
  scheduleDraw();
}

function onWheel(e: WheelEvent): void {
  const el = canvasEl.value;
  if (!el || !tf) return;
  const p = localPoint(e);
  zoomAtPoint(p, zoom.value * (e.deltaY < 0 ? 1.25 : 0.8));
}

function zoomBy(factor: number): void {
  const m = rawManifest.value;
  if (!m) return;
  const nextZoom = Math.max(1, Math.min(6, zoom.value * factor));
  zoom.value = nextZoom;
  if (nextZoom <= 1.001) {
    center.value = null;
  } else {
    const cur = center.value ?? worldCenter.value;
    center.value = clampCenter(cur.x, cur.z, nextZoom);
  }
  scheduleDraw();
}

function fitAll(): void {
  zoom.value = 1;
  center.value = null;
  scheduleDraw();
}

function locateMe(): void {
  const m = rawManifest.value;
  if (!m) return;
  const z = Math.max(zoom.value, 1.8);
  zoom.value = z;
  center.value = clampMapCenter(props.player.x, props.player.z, spanX(m), spanZ(m), z, size.w, size.h, PAD);
  scheduleDraw();
}

function selectPoi(p: MapPoi, fromList = false): void {
  selectedId.value = p.id;
  const m = rawManifest.value;
  if (m && zoom.value > 1.05 && fromList) center.value = clampCenter(p.x, p.z);
  hoverId.value = null;
  hoverPos.value = null;
  scheduleDraw();
  void nextTick(() => {
    const row = document.getElementById(`poi-row-${p.id}`);
    row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

function navigateTo(p: MapPoi): void {
  emit('waypoint', { x: p.x, z: p.z, name: p.name });
}

function teleportTo(p: MapPoi): void {
  emit('teleport', p);
}

watch(filter, () => {
  if (selectedId.value && !allPois.value.some((p) => p.id === selectedId.value)) selectedId.value = null;
  hoverId.value = null;
  hoverPos.value = null;
  scheduleDraw();
});
watch([selectedId, hoverId, zoom, center], scheduleDraw);
watch(() => store.discoveries.join('|'), scheduleDraw);
watch(() => [props.player.x, props.player.z, props.player.yaw, props.waypoint?.x, props.waypoint?.z], scheduleDraw);

onMounted(() => {
  const wrap = mapEl.value;
  if (wrap) {
    size.w = wrap.clientWidth || 640;
    size.h = wrap.clientHeight || 520;
    ro = new ResizeObserver(() => {
      if (!mapEl.value) return;
      size.w = mapEl.value.clientWidth;
      size.h = mapEl.value.clientHeight;
      scheduleDraw();
    });
    ro.observe(wrap);
  }
  scheduleDraw();
});
onBeforeUnmount(() => {
  if (raf) cancelAnimationFrame(raf);
  ro?.disconnect();
});
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card map-panel">
      <div class="panel-head">
        <div>
          <h2>南昌探索地图</h2>
          <div class="sub">8.8 × 7.2 km 核心区 · {{ store.touchUi ? '双指缩放 / 单指拖动' : '滚轮缩放 / 拖动平移' }} · 点标记选点 · 导航设为带路目标 · 传送直达景点（每次 {{ teleportCost }} 洪城币）</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div class="map-layout">
        <section class="map-stage">
          <div ref="mapEl" class="map-canvas-wrap">
            <canvas
              ref="canvasEl"
              class="city-map-canvas"
              aria-label="南昌探索地图"
              @pointerdown="onPointerDown"
              @pointermove="onPointerMove"
              @pointerup="onPointerUp"
              @pointercancel="onPointerUp"
              @pointerleave="onPointerLeave"
              @wheel.prevent="onWheel"
            />
            <div class="map-tools" aria-label="地图视图">
              <button type="button" title="放大" @click="zoomBy(1.35)">＋</button>
              <button type="button" title="缩小" @click="zoomBy(1 / 1.35)">－</button>
              <button type="button" class="wide" @click="fitAll">全城</button>
              <button type="button" class="wide" @click="locateMe">定位我</button>
            </div>
            <div v-if="hoverPoi && hoverPos" class="map-tip" :style="{ left: hoverPos.x + 'px', top: hoverPos.y + 'px' }">
              <b>{{ hoverPoi.name }}</b>
              <span>{{ hoverPoi.kindLabel }} · 距 {{ hoverDistance }}</span>
            </div>
          </div>
          <div class="map-stage-foot">
            <span>{{ selectedPoi ? `已选：${selectedPoi.name} · ${selectedPoi.kindLabel}` : '点击地图标记或列表查看地点' }}</span>
            <span class="mono">{{ Math.round(zoom * 100) }}%</span>
          </div>
        </section>

        <aside class="map-side">
          <div class="map-filters" role="tablist" aria-label="地点分类">
            <button
              v-for="t in filtersWithCounts"
              :key="t.id"
              type="button"
              role="tab"
              class="map-filter"
              :class="{ active: filter === t.id }"
              :aria-selected="filter === t.id"
              @click="filter = t.id"
            >
              <i :style="{ background: t.color }" aria-hidden="true"></i>{{ t.label }}<em>{{ t.count }}</em>
            </button>
          </div>
          <div class="map-list" role="listbox" aria-label="按距离排序的地点">
            <div
              v-for="it in pois"
              :id="`poi-row-${it.id}`"
              :key="it.id"
              class="map-row"
              :class="{ selected: it.id === selectedId }"
              role="option"
              tabindex="0"
              :aria-selected="it.id === selectedId"
              @click="selectPoi(it, true)"
              @keydown.enter="selectPoi(it, true)"
            >
              <span class="map-dot" :style="{ background: POI_STYLE[it.kind].color }">{{ poiGlyph(it) }}</span>
              <span class="map-row-main">
                <span class="map-row-top">
                  <b>{{ it.name }}</b>
                  <span class="map-kind">{{ it.kindLabel }}</span>
                  <span v-if="discoveredSet.has(it.id)" class="chip jade map-found">已寻访</span>
                  <span class="map-dist">{{ formatDistance(distanceTo(it.x, it.z, player)) }}</span>
                </span>
                <span class="map-desc">{{ it.desc }}</span>
              </span>
              <span class="map-row-actions">
                <button type="button" class="btn gold sm map-nav-btn" :disabled="teleporting" @click.stop="teleportTo(it)">传送 {{ teleportCost }}币</button>
                <button type="button" class="btn ghost sm map-nav-btn" @click.stop="navigateTo(it)">导航</button>
              </span>
            </div>
            <p v-if="!pois.length" class="map-empty">这个分类暂时没有地点。</p>
          </div>
          <div class="map-side-foot">洪城币 {{ store.balance }} · 共 {{ pois.length }} 个地点 · 按距你由近到远排序 · 洪城手记 已收录 {{ journalSummary.count }}/{{ journalSummary.total }}</div>
        </aside>
      </div>
    </div>
  </div>
</template>

<style scoped>
.panel.card.map-panel { width: min(1120px, 100%); --pad-x: 24px; }
.map-layout {
  display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(300px, 0.95fr);
  gap: 18px; align-items: start;
}
.map-stage { min-width: 0; }
.map-canvas-wrap {
  position: relative; height: clamp(360px, 56vh, 560px); border-radius: 18px; overflow: hidden;
  border: 1px solid var(--line); background: #f4efe3;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .7), var(--shadow-sm);
}
.city-map-canvas { display: block; width: 100%; height: 100%; touch-action: none; cursor: grab; }
.map-tools {
  position: absolute; left: 12px; top: 12px; display: flex; flex-wrap: wrap; gap: 6px; max-width: calc(100% - 70px);
}
.map-tools button {
  min-width: 32px; height: 32px; padding: 0 10px; border-radius: 10px;
  border: 1px solid rgba(22, 24, 28, .14); background: rgba(255, 253, 248, .92);
  color: var(--ink); font: 800 14px/1 var(--sans); box-shadow: var(--shadow-xs);
  transition: background-color 150ms ease, transform 140ms var(--ease-out);
}
.map-tools button.wide { font-size: 11.5px; font-weight: 700; }
.map-tools button:hover { background: #fff; transform: translateY(-1px); }
.map-tools button:active { transform: scale(.96); }
.map-tip {
  position: absolute; z-index: 3; pointer-events: none; transform: translate(-50%, calc(-100% - 14px));
  display: flex; flex-direction: column; gap: 1px; padding: 7px 10px; border-radius: 10px;
  background: rgba(22, 24, 28, .92); color: #fffdf8; white-space: nowrap; box-shadow: var(--shadow-md);
}
.map-tip b { font-size: 12px; font-weight: 800; }
.map-tip span { font: 600 10px/1.4 var(--mono); color: rgba(255, 253, 248, .72); }
.map-stage-foot {
  display: flex; justify-content: space-between; gap: 10px; margin-top: 8px; padding: 0 4px;
  font-size: 11.5px; color: var(--muted);
}
.map-side {
  display: flex; flex-direction: column; gap: 10px; height: clamp(360px, 56vh, 560px); min-height: 0;
}
.map-filters { display: flex; flex-wrap: wrap; gap: 6px; flex: none; }
.map-filter {
  display: inline-flex; align-items: center; gap: 5px; padding: 5px 9px; border-radius: 999px;
  border: 1px solid var(--line-soft); background: var(--surface); color: var(--ink2);
  font-size: 11.5px; font-weight: 700; line-height: 1.2; white-space: nowrap;
  transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease;
}
.map-filter i { width: 7px; height: 7px; border-radius: 2px; flex: none; }
.map-filter em { font-style: normal; font: 700 9.5px/1 var(--mono); color: var(--faint); }
.map-filter.active { background: var(--ink); border-color: var(--ink); color: var(--lime); }
.map-filter.active em { color: rgba(242, 193, 78, .72); }
.map-filter.active i { box-shadow: 0 0 0 1px rgba(255, 253, 248, .55); }
.map-list {
  flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 6px;
  padding: 2px 4px 10px 2px; scroll-behavior: smooth;
}
.map-row {
  flex: none; display: flex; align-items: flex-start; gap: 9px; padding: 9px 10px; border-radius: 12px;
  border: 1px solid var(--line-soft); background: var(--surface); cursor: pointer;
  transition: border-color 150ms ease, background-color 150ms ease, box-shadow 160ms ease;
}
.map-row:hover { border-color: var(--line); background: #fff; }
.map-row:focus-visible { outline: 2px solid var(--jade); outline-offset: 1px; }
.map-row.selected { border-color: var(--ink); background: #fff; box-shadow: 0 0 0 1px var(--ink), var(--shadow-xs); }
.map-dot {
  flex: none; width: 22px; height: 22px; margin-top: 1px; border-radius: 50%; color: #fffdf8;
  display: grid; place-items: center; font: 700 10px/1 var(--sans);
  box-shadow: 0 0 0 2px #fffdf8, 0 1px 4px rgba(22, 24, 28, .2);
}
.map-row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.map-row-top { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.map-row-top b { font-size: 13px; font-weight: 800; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.map-kind { flex: none; font-size: 10px; font-weight: 700; color: var(--muted); }
.map-found { flex: none; padding: 1px 6px; font-size: 10px; }
.map-dist { margin-left: auto; flex: none; font: 700 10px/1 var(--mono); color: var(--coral-ink); }
.map-desc {
  font-size: 11.5px; line-height: 1.55; color: var(--muted);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.map-row.selected .map-desc { -webkit-line-clamp: 4; }
.map-row-actions { flex: none; align-self: center; display: flex; flex-direction: column; gap: 4px; }
.map-nav-btn { flex: none; min-height: 26px; padding: 3px 10px; font-size: 11px; white-space: nowrap; }
.map-empty { margin: 18px 0; text-align: center; color: var(--muted); font-size: 12.5px; }
.map-side-foot { flex: none; font-size: 11px; color: var(--faint); padding: 0 2px; }
@media (max-width: 860px) {
  .panel-layer { padding: 54px 10px 10px; }
  .panel.card.map-panel {
    --pad-x: 16px; --pad-y: 14px;
    align-self: stretch; height: 100%; max-height: none;
    display: flex; flex-direction: column; overflow: hidden;
    padding: var(--pad-y) var(--pad-x) 10px;
  }
  .map-panel .panel-head { flex: none; margin-bottom: 8px; padding-bottom: 8px; }
  .map-panel .panel-head > div { flex: 1 1 auto; min-width: 0; }
  .map-panel .panel-head h2 { font-size: 21px; line-height: 1.2; }
  .map-panel .panel-head .sub {
    margin-top: 3px; font-size: 11px; line-height: 1.4;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .map-layout { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: stretch; gap: 6px; }
  .map-stage { flex: none; min-width: 0; width: 100%; display: flex; flex-direction: column; }
  .map-canvas-wrap { height: clamp(200px, 30vh, 260px); border-radius: 14px; }
  .map-stage-foot { margin-top: 4px; font-size: 10.5px; line-height: 1.3; }
  .map-stage-foot span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .map-side { flex: 1; min-height: 0; width: 100%; min-width: 0; height: auto; gap: 6px; }
  .map-filters {
    flex: none; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden;
    gap: 5px; padding: 1px 2px 4px; scrollbar-width: none; -webkit-overflow-scrolling: touch;
  }
  .map-filters::-webkit-scrollbar { display: none; }
  .map-filter { flex: none; padding: 5px 9px; }
  .map-list {
    flex: 1; min-height: 0; max-height: none; overflow-y: auto;
    gap: 6px; padding: 0 2px 4px; scroll-behavior: auto;
    -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
  }
  .map-row { padding: 8px; gap: 8px; border-radius: 11px; }
  .map-row-actions { gap: 3px; }
  .map-nav-btn { min-height: 24px; padding: 2px 8px; font-size: 10.5px; }
  .map-desc, .map-row.selected .map-desc { font-size: 11px; line-height: 1.45; -webkit-line-clamp: 1; }
  .map-row-top b { font-size: 12.5px; }
  .map-side-foot {
    font-size: 10px; line-height: 1.3; padding: 0;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .map-tools { left: 8px; top: 8px; gap: 4px; }
  .map-tools button { height: 30px; min-width: 30px; padding: 0 8px; }
}
@media (max-width: 860px) and (orientation: landscape) {
  .panel-layer { padding: 8px 10px; }
  .panel.card.map-panel { --pad-y: 10px; padding: var(--pad-y) var(--pad-x) 8px; }
  .map-panel .panel-head { margin-bottom: 6px; padding-bottom: 6px; }
  .map-layout {
    display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
    align-items: stretch; gap: 10px;
  }
  .map-stage { width: auto; min-height: 0; }
  .map-canvas-wrap { flex: 1; height: auto; min-height: 0; }
  .map-side { width: auto; min-height: 0; }
}
</style>
