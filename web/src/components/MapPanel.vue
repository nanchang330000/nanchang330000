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
  route?: readonly { x: number; z: number }[] | null;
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
const shortOnCoins = computed(() => store.balance < teleportCost.value);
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
    route: props.route ?? null,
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
watch(() => [props.player.x, props.player.z, props.player.yaw, props.waypoint?.x, props.waypoint?.z, props.route?.length], scheduleDraw);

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
      <div class="panel-head map-head">
        <div class="map-head-main">
          <div class="map-eyebrow">
            <span class="map-pin" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z"/><circle cx="12" cy="10" r="2.4"/></svg>
            </span>
            <span>城市探索</span><i aria-hidden="true"></i><span>{{ filtersWithCounts[0]?.count ?? 0 }} 处风物</span><i aria-hidden="true"></i><span>已寻访 {{ journalSummary.count }}/{{ journalSummary.total }}</span>
          </div>
          <h2>南昌探索地图</h2>
          <div class="sub">{{ store.touchUi ? `8.8 × 7.2 km · 双指缩放 / 拖动 · 传送 ${teleportCost} 币` : `8.8 × 7.2 km 核心区 · 滚轮缩放 / 拖动平移 · 点标记选点 · 导航设为带路目标 · 传送直达景点（每次 ${teleportCost} 洪城币）` }}</div>
        </div>
        <button class="panel-close" aria-label="关闭地图" @click="emit('close')">×</button>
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
              <div class="map-tool-group">
                <button type="button" class="map-tool icon" title="放大" aria-label="放大" @click="zoomBy(1.35)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
                </button>
                <button type="button" class="map-tool icon" title="缩小" aria-label="缩小" @click="zoomBy(1 / 1.35)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>
                </button>
              </div>
              <div class="map-tool-group">
                <button type="button" class="map-tool" title="全城视野" @click="fitAll">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>
                  <span>全城</span>
                </button>
                <button type="button" class="map-tool" title="定位到我" @click="locateMe">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>
                  <span>定位我</span>
                </button>
              </div>
            </div>
            <div v-if="hoverPoi && hoverPos" class="map-tip" :style="{ left: hoverPos.x + 'px', top: hoverPos.y + 'px' }">
              <b>{{ hoverPoi.name }}</b>
              <span>{{ hoverPoi.kindLabel }} · 距 {{ hoverDistance }}</span>
            </div>
          </div>
          <div class="map-stage-foot">
            <span class="foot-hint">{{ selectedPoi ? `已选：${selectedPoi.name} · ${selectedPoi.kindLabel}` : '点地图标记或列表选点' }}</span>
            <span class="map-zoom-pill mono">{{ Math.round(zoom * 100) }}%</span>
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
                  <span v-if="discoveredSet.has(it.id)" class="map-found">已寻访</span>
                  <span class="map-dist">{{ formatDistance(distanceTo(it.x, it.z, player)) }}</span>
                </span>
                <span class="map-desc">{{ it.desc }}</span>
              </span>
              <span class="map-row-actions">
                <button type="button" class="map-nav-btn map-act map-act-primary" :class="{ 'is-short': shortOnCoins }" :disabled="teleporting" :title="shortOnCoins ? '洪城币不足：去过早摊、签到或盖章赚取' : ''" @click.stop="teleportTo(it)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 10-12h-7l0-8Z"/></svg>
                  <span>传送</span><em>{{ teleportCost }}币</em>
                </button>
                <button type="button" class="map-nav-btn map-act map-act-ghost" @click.stop="navigateTo(it)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11 20 4l-7 16-2.5-6.5L4 11Z"/></svg>
                  <span>导航</span>
                </button>
              </span>
            </div>
            <p v-if="!pois.length" class="map-empty">这个分类暂时没有地点。</p>
          </div>
          <p v-if="shortOnCoins" class="map-short-hint">洪城币不足：完成过早摊/夜市/夜钓/灯谜、每日签到或首次盖章都能赚取洪城币。</p>
          <div class="map-side-foot">
            <span class="foot-chip coin">{{ store.balance }} 洪城币</span>
            <span class="foot-chip">{{ pois.length }} 个地点</span>
            <span class="foot-chip">已寻访 {{ journalSummary.count }}/{{ journalSummary.total }}</span>
            <span class="foot-sort">按距离由近到远</span>
          </div>
        </aside>
      </div>
    </div>
  </div>
</template>

<style scoped>
.panel.card.map-panel {
  width: min(1160px, 100%); --pad-x: 26px; padding-bottom: 24px;
  background:
    radial-gradient(80% 55% at 6% -8%, rgba(242, 193, 78, .18), transparent 62%),
    radial-gradient(70% 50% at 100% 0%, rgba(15, 122, 106, .08), transparent 58%),
    var(--card);
}
.map-panel .panel-head {
  align-items: flex-start; border-bottom: 1px solid var(--line-soft);
  background: linear-gradient(180deg, rgba(255, 253, 248, .97), rgba(255, 253, 248, .9));
  padding-bottom: 13px; margin-bottom: 14px;
}
.map-head-main { min-width: 0; }
.map-eyebrow {
  display: flex; align-items: center; gap: 6px; margin-bottom: 8px;
  font: 800 10px/1 var(--mono); letter-spacing: .09em; color: var(--muted);
}
.map-eyebrow i { width: 3px; height: 3px; border-radius: 50%; background: var(--line); }
.map-pin {
  width: 20px; height: 20px; border-radius: 7px; display: grid; place-items: center;
  color: #fffdf8; background: linear-gradient(140deg, #dc5340, #b83327);
  box-shadow: 0 2px 6px rgba(200, 64, 46, .32), inset 0 1px 0 rgba(255, 255, 255, .3);
}
.map-pin svg { width: 12px; height: 12px; }
.map-panel .panel-head h2 { font-size: 29px; letter-spacing: .03em; line-height: 1.12; }
.map-panel .panel-head .sub { margin-top: 6px; font-size: 11px; line-height: 1.5; letter-spacing: .02em; }

.map-layout {
  display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(330px, .95fr);
  gap: 20px; align-items: stretch;
}
.map-stage { min-width: 0; min-height: 0; display: flex; flex-direction: column; height: clamp(390px, 57vh, 576px); }
.map-canvas-wrap {
  position: relative; flex: 1; min-height: 0; border-radius: 20px; overflow: hidden;
  border: 1px solid rgba(22, 24, 28, .12); background: #f4efe3;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .55), 0 10px 24px rgba(70, 52, 24, .10);
}
.city-map-canvas { display: block; width: 100%; height: 100%; touch-action: none; cursor: grab; }
.map-tools {
  position: absolute; left: 12px; top: 12px; z-index: 2;
  display: flex; flex-wrap: wrap; gap: 7px; max-width: calc(100% - 72px);
}
.map-tool-group {
  display: inline-flex; align-items: center; overflow: hidden; border-radius: 12px;
  background: rgba(255, 253, 248, .94); border: 1px solid rgba(22, 24, 28, .12);
  box-shadow: 0 4px 12px rgba(22, 24, 28, .12); backdrop-filter: blur(10px);
}
.map-tool {
  height: 34px; padding: 0 11px; border: 0; border-right: 1px solid var(--line-soft);
  background: transparent; color: var(--ink); cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  font: 800 12px/1 var(--sans); white-space: nowrap;
  transition: background-color 150ms ease, color 150ms ease, transform 120ms var(--ease-out);
}
.map-tool:last-child { border-right: 0; }
.map-tool svg { width: 14px; height: 14px; flex: none; }
.map-tool.icon { width: 34px; padding: 0; }
.map-tool:hover { background: #fff; }
.map-tool:active { transform: scale(.95); }
.map-tool:focus-visible { outline: 2px solid var(--jade); outline-offset: -2px; }
.map-tip {
  position: absolute; z-index: 3; pointer-events: none; transform: translate(-50%, calc(-100% - 14px));
  display: flex; flex-direction: column; gap: 2px; padding: 8px 11px; border-radius: 11px;
  background: rgba(22, 24, 28, .94); color: #fffdf8; white-space: nowrap;
  box-shadow: 0 8px 20px rgba(16, 18, 21, .3);
}
.map-tip b { font-size: 12px; font-weight: 800; }
.map-tip span { font: 600 10px/1.4 var(--mono); color: rgba(255, 253, 248, .75); }
.map-stage-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  margin-top: 8px; padding: 0 4px; min-height: 24px; font-size: 11.5px; color: var(--muted);
}
.foot-hint {
  display: inline-flex; align-items: center; gap: 6px; min-width: 0;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.foot-hint::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--coral); flex: none; }
.map-zoom-pill {
  flex: none; padding: 4px 9px; border-radius: 999px; font: 800 10px/1 var(--mono);
  color: var(--ink2); background: var(--surface); border: 1px solid var(--line-soft);
}

.map-side { display: flex; flex-direction: column; gap: 10px; min-height: 0; height: clamp(390px, 57vh, 576px); }
.map-filters { display: flex; flex-wrap: wrap; gap: 5px; flex: none; padding: 2px 0; }
.map-filter {
  display: inline-flex; align-items: center; gap: 5px; padding: 5px 8px; border-radius: 999px;
  border: 1px solid var(--line-soft); background: var(--surface); color: var(--ink2);
  font-size: 11px; font-weight: 700; line-height: 1.2; white-space: nowrap; cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease, transform 140ms var(--ease-out), box-shadow 150ms ease;
}
.map-filter i { width: 7px; height: 7px; border-radius: 50%; flex: none; box-shadow: 0 0 0 2px rgba(255, 255, 255, .65); }
.map-filter em {
  font-style: normal; font: 800 9.5px/1 var(--mono); color: var(--muted);
  padding: 2px 5px; border-radius: 999px; background: rgba(22, 24, 28, .055);
}
.map-filter:hover { background: #fff; border-color: rgba(22, 24, 28, .2); transform: translateY(-1px); }
.map-filter.active {
  background: var(--ink); border-color: var(--ink); color: var(--lime);
  box-shadow: 0 4px 10px rgba(22, 24, 28, .2);
}
.map-filter.active em { color: var(--lime); background: rgba(242, 193, 78, .2); }
.map-filter.active i { box-shadow: 0 0 0 2px rgba(255, 253, 248, .35); }

.map-list {
  flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 7px;
  padding: 2px 4px 8px 2px; scroll-behavior: smooth; scrollbar-width: thin;
  scrollbar-color: rgba(22, 24, 28, .2) transparent;
}
.map-list::-webkit-scrollbar { width: 6px; }
.map-list::-webkit-scrollbar-thumb { background: rgba(22, 24, 28, .18); border-radius: 999px; }
.map-list::-webkit-scrollbar-track { background: transparent; }
.map-row {
  position: relative; flex: none; display: flex; align-items: flex-start; gap: 10px;
  padding: 10px 11px; border-radius: 14px; border: 1px solid var(--line-soft);
  background: linear-gradient(180deg, #fffdf9, var(--surface)); cursor: pointer;
  box-shadow: 0 1px 2px rgba(70, 52, 24, .04);
  transition: border-color 150ms ease, background-color 150ms ease, box-shadow 170ms ease, transform 150ms var(--ease-out);
}
.map-row:hover { border-color: rgba(22, 24, 28, .22); box-shadow: 0 6px 16px rgba(70, 52, 24, .08); transform: translateY(-1px); }
.map-row:focus-visible { outline: 2px solid var(--jade); outline-offset: 1px; }
.map-row.selected {
  border-color: var(--ink); background: linear-gradient(135deg, #fffef9, #fff5da);
  box-shadow: 0 0 0 1px var(--ink), 0 8px 20px rgba(70, 52, 24, .12);
}
.map-row.selected::before {
  content: ""; position: absolute; left: 0; top: 12px; bottom: 12px; width: 3px;
  border-radius: 0 3px 3px 0; background: linear-gradient(180deg, var(--lime), var(--coral));
}
.map-dot {
  flex: none; width: 26px; height: 26px; margin-top: 1px; border-radius: 9px; color: #fffdf8;
  display: grid; place-items: center; font: 800 11px/1 var(--sans);
  box-shadow: 0 0 0 2px #fffdf8, 0 0 0 3px rgba(22, 24, 28, .08), 0 3px 7px rgba(22, 24, 28, .2), inset 0 1px 0 rgba(255, 255, 255, .28);
}
.map-row.selected .map-dot { box-shadow: 0 0 0 2px #fffdf8, 0 0 0 4px rgba(22, 24, 28, .16), 0 3px 8px rgba(22, 24, 28, .24), inset 0 1px 0 rgba(255, 255, 255, .3); }
.map-row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.map-row-top { display: flex; align-items: center; gap: 5px; min-width: 0; }
.map-row-top b { font-size: 13.5px; font-weight: 800; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: .01em; }
.map-kind {
  flex: none; padding: 2px 6px; border-radius: 999px; font-size: 9.5px; font-weight: 800;
  color: var(--muted); background: rgba(22, 24, 28, .055);
}
.map-found {
  flex: none; padding: 2px 6px; border-radius: 999px; font-size: 9.5px; font-weight: 800;
  color: #0b6a5c; background: rgba(15, 122, 106, .12); border: 1px solid rgba(15, 122, 106, .2);
}
.map-dist {
  margin-left: auto; flex: none; padding: 3px 7px; border-radius: 999px;
  font: 800 10px/1 var(--mono); color: var(--coral-ink); background: var(--coral-soft);
}
.map-desc {
  font-size: 11.5px; line-height: 1.55; color: var(--muted);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.map-row.selected .map-desc { -webkit-line-clamp: 4; }
.map-row-actions { flex: none; align-self: center; display: flex; flex-direction: column; gap: 5px; width: 82px; }
.map-act {
  display: inline-flex; align-items: center; justify-content: center; gap: 3px;
  min-height: 28px; padding: 4px 7px; border-radius: 9px; border: 1px solid transparent;
  font: 800 10.5px/1 var(--sans); white-space: nowrap; cursor: pointer;
  transition: transform 120ms var(--ease-out), box-shadow 150ms ease, background-color 150ms ease, border-color 150ms ease;
}
.map-act svg { width: 12px; height: 12px; flex: none; }
.map-act em { font-style: normal; font-size: 9.5px; font-weight: 800; opacity: .72; }
.map-act:active { transform: scale(.95); }
.map-act-primary {
  color: var(--ink); border-color: rgba(22, 24, 28, .18);
  background: linear-gradient(180deg, #f8d676, var(--lime) 58%, #e9b53e);
  box-shadow: 0 2px 5px rgba(22, 24, 28, .14), inset 0 1px 0 rgba(255, 255, 255, .55);
}
.map-act-primary:hover { box-shadow: 0 4px 10px rgba(22, 24, 28, .18), inset 0 1px 0 rgba(255, 255, 255, .6); }
.map-act-primary:disabled { opacity: .55; cursor: default; transform: none; }
.map-act-primary.is-short { color: var(--muted); border-color: var(--line-soft); background: var(--surface); box-shadow: none; }
.map-act-primary.is-short:hover { box-shadow: none; }
.map-short-hint {
  flex: none; margin: 0 0 6px; padding: 6px 9px; border-radius: 10px;
  background: rgba(242, 193, 78, .17); border: 1px solid rgba(236, 210, 138, .9);
  color: #7a5a12; font-size: 11px; font-weight: 700; line-height: 1.45;
}
.map-act-ghost { color: var(--ink2); background: rgba(255, 253, 248, .85); border-color: var(--line); }
.map-act-ghost:hover { background: #fff; border-color: rgba(22, 24, 28, .28); }
.map-empty {
  margin: 6px 0; padding: 28px 16px; text-align: center; color: var(--muted); font-size: 12.5px;
  border: 1px dashed var(--line); border-radius: 14px; background: rgba(255, 253, 248, .5);
}
.map-side-foot { flex: none; display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; padding: 0 2px; }
.foot-chip {
  display: inline-flex; align-items: center; gap: 4px; padding: 5px 8px; border-radius: 999px;
  font: 700 10.5px/1 var(--sans); color: var(--ink2); background: var(--surface);
  border: 1px solid var(--line-soft); white-space: nowrap;
}
.foot-chip.coin {
  color: var(--ink); border-color: #ecd28a;
  background: linear-gradient(180deg, #fff7df, #fbe9b8);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .6);
}
.foot-sort { margin-left: auto; font-size: 10px; color: var(--faint); white-space: nowrap; }

@media (hover: hover) and (pointer: fine) {
  .map-tool:hover span { color: var(--ink); }
}

@media (max-width: 860px) {
  .panel-layer { padding: 54px 10px 10px; }
  .panel.card.map-panel {
    --pad-x: 16px; --pad-y: 14px;
    align-self: stretch; height: 100%; max-height: none;
    display: flex; flex-direction: column; overflow: hidden;
    padding: var(--pad-y) var(--pad-x) 10px;
    background:
      radial-gradient(90% 42% at 8% -6%, rgba(242, 193, 78, .2), transparent 64%),
      var(--card);
  }
  .map-panel .panel-head { flex: none; margin-bottom: 8px; padding-bottom: 8px; }
  .map-panel .panel-head > div { flex: 1 1 auto; min-width: 0; }
  .map-eyebrow { display: none; }
  .map-panel .panel-head h2 { font-size: 21px; line-height: 1.2; }
  .map-panel .panel-head .sub {
    margin-top: 3px; font-size: 11px; line-height: 1.4;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .map-layout { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: stretch; gap: 6px; }
  .map-stage { flex: none; min-width: 0; width: 100%; height: auto; display: flex; flex-direction: column; }
  .map-canvas-wrap { flex: none; height: clamp(200px, 30vh, 260px); border-radius: 16px; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .5), 0 6px 16px rgba(70, 52, 24, .09); }
  .map-tools { left: 8px; top: 8px; gap: 5px; max-width: calc(100% - 56px); }
  .map-tool { height: 31px; padding: 0 9px; font-size: 11px; gap: 4px; }
  .map-tool.icon { width: 31px; }
  .map-tool svg { width: 13px; height: 13px; }
  .map-tool-group { border-radius: 11px; }
  .map-stage-foot { margin-top: 4px; font-size: 10.5px; line-height: 1.3; min-height: 20px; }
  .foot-hint { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .map-zoom-pill { padding: 3px 7px; font-size: 9.5px; }
  .map-side { flex: 1; min-height: 0; width: 100%; min-width: 0; height: auto; gap: 6px; }
  .map-filters {
    flex: none; flex-wrap: wrap; overflow: visible;
    gap: 4px; padding: 1px 2px 4px;
  }
  .map-filter { flex: none; padding: 5px 8px; font-size: 11px; gap: 5px; }
  .map-short-hint { margin-bottom: 4px; padding: 5px 8px; font-size: 10.5px; }
  .map-list {
    flex: 1; min-height: 0; max-height: none; overflow-y: auto;
    gap: 6px; padding: 0 2px 4px; scroll-behavior: auto;
    -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
  }
  .map-row { padding: 9px 10px; gap: 8px; border-radius: 12px; }
  .map-row:hover { transform: none; }
  .map-dot { width: 24px; height: 24px; border-radius: 8px; font-size: 10px; }
  .map-row-top b { font-size: 12.5px; }
  .map-kind, .map-found { font-size: 9px; padding: 1.5px 5px; }
  .map-dist { font-size: 9.5px; padding: 2.5px 6px; }
  .map-row-actions { gap: 4px; width: 76px; }
  .map-act { min-height: 27px; padding: 3px 6px; font-size: 10px; }
  .map-act svg { width: 11px; height: 11px; }
  .map-act em { font-size: 9px; }
  .map-desc { font-size: 11px; line-height: 1.45; -webkit-line-clamp: 1; }
  .map-row.selected .map-desc { -webkit-line-clamp: 2; }
  .map-side-foot { padding: 0; gap: 5px; }
  .foot-chip { padding: 4px 7px; font-size: 10px; }
  .foot-sort { display: none; }
}
@media (max-width: 860px) and (orientation: landscape) {
  .panel-layer { padding: 8px 10px; }
  .panel.card.map-panel { --pad-y: 10px; padding: var(--pad-y) var(--pad-x) 8px; }
  .map-panel .panel-head { margin-bottom: 6px; padding-bottom: 6px; }
  .map-layout {
    display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
    align-items: stretch; gap: 10px;
  }
  .map-stage { width: auto; min-height: 0; height: auto; }
  .map-canvas-wrap { flex: 1; height: auto; min-height: 0; }
  .map-side { width: auto; min-height: 0; }
}
</style>
