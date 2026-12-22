<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue';
import type { ContentPack, Manifest } from '../game/contentTypes';
import { spanX, spanZ } from '../game/worldMath';
import { drawCityMap } from '../game/mapRender';

const props = defineProps<{
  manifest: Manifest;
  content: ContentPack;
  player: { x: number; z: number; yaw: number };
  size?: number;
  waypoint?: { x: number; z: number } | null;
}>();

const canvas = ref<HTMLCanvasElement | null>(null);
const px = () => props.size ?? 190;
const py = () => Math.round(px() * spanZ(props.manifest) / spanX(props.manifest));
let ro: ResizeObserver | null = null;

function draw(): void {
  const el = canvas.value;
  if (!el) return;
  const w = px();
  const h = py();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (el.width !== bw || el.height !== bh) {
    el.width = bw;
    el.height = bh;
  }
  const ctx = el.getContext('2d');
  if (!ctx) return;
  drawCityMap({
    ctx, width: w, height: h, dpr, pad: 0, mini: true,
    manifest: toRaw(props.manifest),
    content: toRaw(props.content),
    player: props.player,
    waypoint: props.waypoint ? { x: props.waypoint.x, z: props.waypoint.z } : null,
  });
}

watch(() => [props.player.x, props.player.z, props.player.yaw, props.waypoint?.x, props.waypoint?.z, props.size], draw);
onMounted(() => {
  draw();
  ro = new ResizeObserver(draw);
  if (canvas.value) ro.observe(canvas.value);
});
onBeforeUnmount(() => ro?.disconnect());
</script>

<template>
  <canvas ref="canvas" :width="px()" :height="py()" class="mini-map-canvas" aria-label="南昌小地图" />
</template>
