<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import type { ContentPack, Manifest } from '../game/contentTypes';
import { spanX, spanZ } from '../game/worldMath';

const props = defineProps<{
  manifest: Manifest;
  content: ContentPack;
  player: { x: number; z: number; yaw: number };
  size?: number;
}>();

const canvas = ref<HTMLCanvasElement | null>(null);
const px = () => props.size ?? 190;
const py = () => Math.round(px() * spanZ(props.manifest) / spanX(props.manifest));

function draw(): void {
  const el = canvas.value;
  if (!el) return;
  const ctx = el.getContext('2d');
  if (!ctx) return;
  const w = px();
  const h = py();
  const sx = w / spanX(props.manifest);
  const sy = h / spanZ(props.manifest);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#e9e2d2';
  ctx.fillRect(0, 0, w, h);

  const fillPoly = (poly: number[][], color: string) => {
    ctx.beginPath();
    poly.forEach(([x, z], i) => { if (i === 0) ctx.moveTo(x * sx, z * sy); else ctx.lineTo(x * sx, z * sy); });
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  for (const poly of props.manifest.water.river.polygons) fillPoly(poly, '#9cc4e4');
  for (const lake of props.manifest.water.lakes) fillPoly(lake.polygon, '#9cc4e4');

  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#c7bda9';
  for (const road of props.manifest.roads) {
    if (road.crossing_id) continue;
    ctx.beginPath();
    road.points.forEach(([x, z], i) => { if (i === 0) ctx.moveTo(x * sx, z * sy); else ctx.lineTo(x * sx, z * sy); });
    ctx.stroke();
  }
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = '#c8402e';
  for (const b of props.manifest.bridges) {
    ctx.beginPath();
    ctx.moveTo(b.x1 * sx, b.z1 * sy);
    ctx.lineTo(b.x2 * sx, b.z2 * sy);
    ctx.stroke();
  }
  // POI dots
  const dot = (x: number, z: number, color: string, r: number) => {
    ctx.beginPath();
    ctx.arc(x * sx, z * sy, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  for (const st of props.content.metro.stations) dot(st.pos.x, st.pos.z, '#c8402e', 2.2);
  for (const st of props.content.early_stalls) dot(st.pos.x, st.pos.z, '#b58100', 1.8);
  for (const lm of props.content.landmarks) {
    dot(lm.pos.x, lm.pos.z, lm.level === 'L2' ? '#0f7a6a' : '#6c6a60', lm.level === 'L2' ? 3 : 2);
  }
  // player marker
  const cx = props.player.x * sx;
  const cz = props.player.z * sy;
  ctx.save();
  ctx.translate(cx, cz);
  ctx.rotate(Math.PI - props.player.yaw);
  ctx.beginPath();
  ctx.moveTo(0, -7);
  ctx.lineTo(4.6, 5);
  ctx.lineTo(0, 2.4);
  ctx.lineTo(-4.6, 5);
  ctx.closePath();
  ctx.fillStyle = '#16181c';
  ctx.fill();
  ctx.strokeStyle = '#f2c14e';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

watch(() => [props.player.x, props.player.z, props.player.yaw], draw);
onMounted(draw);
</script>

<template>
  <canvas ref="canvas" :width="px()" :height="py()" class="mini-map-canvas" />
</template>
