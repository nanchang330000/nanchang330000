<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import type { ContentPack, Manifest } from '../game/contentTypes';
import { spanX, spanZ } from '../game/worldMath';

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
  ctx.fillStyle = '#f6f1e6';
  ctx.fillRect(0, 0, w, h);
  // faint district grid
  ctx.strokeStyle = 'rgba(22, 24, 28, 0.045)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx <= 8; gx++) {
    ctx.beginPath(); ctx.moveTo((w * gx) / 8, 0); ctx.lineTo((w * gx) / 8, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, (h * gx) / 8); ctx.lineTo(w, (h * gx) / 8); ctx.stroke();
  }

  const fillPoly = (poly: number[][], color: string) => {
    ctx.beginPath();
    poly.forEach(([x, z], i) => { if (i === 0) ctx.moveTo(x * sx, z * sy); else ctx.lineTo(x * sx, z * sy); });
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  for (const poly of props.manifest.water.river.polygons) fillPoly(poly, '#a8cde6');
  for (const lake of props.manifest.water.lakes) fillPoly(lake.polygon, '#a8cde6');

  for (const road of props.manifest.roads) {
    if (road.crossing_id) continue;
    ctx.lineWidth = road.class === 'arterial' ? 1.35 : 0.85;
    ctx.strokeStyle = road.class === 'arterial' ? '#cfc3ad' : '#ddd4c3';
    ctx.beginPath();
    road.points.forEach(([x, z], i) => { if (i === 0) ctx.moveTo(x * sx, z * sy); else ctx.lineTo(x * sx, z * sy); });
    ctx.stroke();
  }
  ctx.lineWidth = 2.3;
  ctx.strokeStyle = '#c8402e';
  ctx.lineCap = 'round';
  for (const b of props.manifest.bridges) {
    ctx.beginPath();
    ctx.moveTo(b.x1 * sx, b.z1 * sy);
    ctx.lineTo(b.x2 * sx, b.z2 * sy);
    ctx.stroke();
  }
  // POI dots
  const dot = (x: number, z: number, color: string, r: number, halo = false) => {
    if (halo) {
      ctx.beginPath();
      ctx.arc(x * sx, z * sy, r + 1.6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 253, 248, 0.9)';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x * sx, z * sy, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  for (const st of props.content.metro.stations) dot(st.pos.x, st.pos.z, '#c8402e', 2.1, true);
  for (const st of props.content.early_stalls) dot(st.pos.x, st.pos.z, '#c99a2e', 1.8);
  for (const m of props.content.night_markets ?? []) dot(m.pos.x, m.pos.z, '#8a4b1f', 2.2, true);
  for (const cr of props.content.cruises ?? []) {
    for (const d of cr.docks) dot(d.pos.x, d.pos.z, '#2f62c9', 2.4, true);
  }
  for (const lm of props.content.landmarks) {
    if (lm.level === 'L2') dot(lm.pos.x, lm.pos.z, '#0f7a6a', 2.8, true);
    else dot(lm.pos.x, lm.pos.z, '#8a8578', 1.7);
  }
  // player marker with soft halo
  const cx = props.player.x * sx;
  const cz = props.player.z * sy;
  ctx.beginPath();
  ctx.arc(cx, cz, 10, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(242, 193, 78, 0.22)';
  ctx.fill();
  ctx.save();
  ctx.translate(cx, cz);
  ctx.rotate(Math.PI - props.player.yaw);
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(5.2, 5.6);
  ctx.lineTo(0, 2.8);
  ctx.lineTo(-5.2, 5.6);
  ctx.closePath();
  ctx.fillStyle = '#16181c';
  ctx.fill();
  ctx.strokeStyle = '#f2c14e';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
  // waypoint diamond + dashed route line
  if (props.waypoint) {
    const wx = props.waypoint.x * sx;
    const wz = props.waypoint.z * sy;
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(200, 64, 46, 0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, cz);
    ctx.lineTo(wx, wz);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(wx, wz);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#c8402e';
    ctx.strokeStyle = '#fffdf8';
    ctx.lineWidth = 1.4;
    ctx.fillRect(-4.2, -4.2, 8.4, 8.4);
    ctx.strokeRect(-4.2, -4.2, 8.4, 8.4);
    ctx.restore();
  }
}

watch(() => [props.player.x, props.player.z, props.player.yaw, props.waypoint?.x, props.waypoint?.z], draw);
onMounted(draw);
</script>

<template>
  <canvas ref="canvas" :width="px()" :height="py()" class="mini-map-canvas" />
</template>
