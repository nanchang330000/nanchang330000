<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue';
import type { ContentPack, Manifest } from '../game/contentTypes';
import { spanX, spanZ } from '../game/worldMath';
import { clampMapCenter, drawCityMap, drawCityMapOverlay } from '../game/mapRender';

const props = defineProps<{
  manifest: Manifest;
  content: ContentPack;
  player: { x: number; z: number; yaw: number };
  size?: number;
  zoom?: number;
  followPlayer?: boolean;
  miniSquare?: boolean;
  waypoint?: { x: number; z: number } | null;
  route?: readonly { x: number; z: number }[] | null;
}>();

const canvas = ref<HTMLCanvasElement | null>(null);
const px = () => props.size ?? 190;
const py = () => props.miniSquare
  ? px()
  : Math.round(px() * spanZ(props.manifest) / spanX(props.manifest));
const effectiveZoom = () => props.zoom ?? (props.followPlayer ? 2.3 : 1);
let ro: ResizeObserver | null = null;

let baseCanvas: HTMLCanvasElement | null = null;
let baseKey = '';
let lastKey = '';
let lastObserved: { w: number; h: number } | null = null;
const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;
function objectId(value: object): number {
  const raw = toRaw(value);
  let id = objectIds.get(raw);
  if (!id) {
    id = nextObjectId++;
    objectIds.set(raw, id);
  }
  return id;
}

function draw(forceBase = false): void {
  const el = canvas.value;
  if (!el) return;
  const w = px();
  const h = py();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  const manifest = toRaw(props.manifest);
  const content = toRaw(props.content);
  const player = props.player;
  const wp = props.waypoint;
  const rt = props.route ?? null;
  const follow = props.followPlayer ?? false;
  const zoom = effectiveZoom();
  const mId = objectId(manifest);
  const cId = objectId(content);
  const center = follow
    ? clampMapCenter(manifest, w, h, zoom, 0, { x: player.x, z: player.z })
    : undefined;
  // Quantized visible-state key: skip all canvas work while nothing on screen changed.
  const rtKey = rt && rt.length ? `${rt.length}:${Math.round(rt[0].x)},${Math.round(rt[rt.length - 1].x)}` : '-';
  const stateKey = `${w}x${h}@${dpr}:${mId}:${cId}:${follow ? 1 : 0}:${zoom.toFixed(3)}|`
    + `${Math.round(player.x * 10)},${Math.round(player.z * 10)},${Math.round(player.yaw * 1000)}|`
    + `${wp ? `${Math.round(wp.x * 10)},${Math.round(wp.z * 10)}` : '-'}|${rtKey}`;
  const sizeDirty = el.width !== bw || el.height !== bh;
  if (!forceBase && !sizeDirty && stateKey === lastKey) return;
  if (sizeDirty) {
    el.width = bw;
    el.height = bh;
  }
  const ctx = el.getContext('2d');
  if (!ctx) return;

  // When following the player, redraw directly for silky sub-pixel panning without stale cache churn.
  if (follow) {
    drawCityMap({
      ctx, width: w, height: h, dpr, pad: 0, mini: true,
      zoom, followPlayer: true, center,
      manifest, content, player,
      waypoint: wp ? { x: wp.x, z: wp.z } : null,
      route: rt,
    });
    lastKey = stateKey;
    return;
  }

  const nextBaseKey = `${w}x${h}@${dpr}:${mId}:${cId}:${zoom.toFixed(3)}`;
  if (forceBase || !baseCanvas || nextBaseKey !== baseKey) {
    const off = document.createElement('canvas');
    off.width = bw;
    off.height = bh;
    const octx = off.getContext('2d');
    if (!octx) {
      drawCityMap({
        ctx, width: w, height: h, dpr, pad: 0, mini: true,
        zoom, followPlayer: false,
        manifest, content, player,
        waypoint: wp ? { x: wp.x, z: wp.z } : null,
        route: rt,
      });
      lastKey = stateKey;
      return;
    }
    drawCityMap({
      ctx: octx, width: w, height: h, dpr, pad: 0, mini: true,
      zoom, followPlayer: false,
      manifest, content, baseOnly: true,
    });
    baseCanvas = off;
    baseKey = nextBaseKey;
  }
  // Blit cached static base pixel-for-pixel, then draw the dynamic overlay.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, bw, bh);
  ctx.drawImage(baseCanvas, 0, 0);
  ctx.restore();
  drawCityMapOverlay({
    ctx, width: w, height: h, dpr, pad: 0, mini: true,
    zoom, followPlayer: false,
    manifest, content, player,
    waypoint: wp ? { x: wp.x, z: wp.z } : null,
    route: rt,
  });
  lastKey = stateKey;
}

watch(
  () => [
    props.player.x,
    props.player.z,
    props.player.yaw,
    props.waypoint?.x,
    props.waypoint?.z,
    props.route?.length,
    props.size,
    props.zoom,
    props.followPlayer,
    props.miniSquare,
  ],
  () => draw(),
  { flush: 'post' },
);
onMounted(() => {
  draw();
  ro = new ResizeObserver((entries) => {
    const box = entries[0]?.contentRect;
    if (!box) return;
    const w = Math.round(box.width * 100) / 100;
    const h = Math.round(box.height * 100) / 100;
    const prev = lastObserved;
    lastObserved = { w, h };
    const changed = prev !== null && (prev.w !== w || prev.h !== h);
    draw(changed);
  });
  if (canvas.value) ro.observe(canvas.value);
});
onBeforeUnmount(() => {
  ro?.disconnect();
  ro = null;
  baseCanvas = null;
});
</script>

<template>
  <canvas ref="canvas" :width="px()" :height="py()" class="mini-map-canvas" aria-label="南昌小地图" />
</template>
