import type { ContentPack, Manifest } from './contentTypes';
import { attributionMapLines } from './attribution';
import { spanX, spanZ } from './worldMath';
import {
  clampMapCenter as clampModelMapCenter,
  collectMapPois, createMapTransform, labelPriority, POI_STYLE,
  type MapFilter, type MapPoi, type MapTransform,
} from './mapModel';

export interface MapRenderOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  manifest: Manifest;
  content: ContentPack;
  filter?: MapFilter;
  zoom?: number;
  followPlayer?: boolean;
  center?: { x: number; z: number };
  pad?: number;
  mini?: boolean;
  player?: { x: number; z: number; yaw: number } | null;
  waypoint?: { x: number; z: number; name?: string } | null;
  /** Road-following Amap navigation polyline rendered in place of the straight dashed line. */
  route?: readonly { x: number; z: number }[] | null;
  selectedId?: string | null;
  hoverId?: string | null;
  /** Journal spot ids already recorded; discovered markers get a gold rim and check badge. */
  discovered?: readonly string[];
  dpr?: number;
  /** Render only the static base layers; skip waypoint route/marker and player cone/marker. */
  baseOnly?: boolean;
}

/** Clamp a camera target so the viewport hugs the city bounds without exposing empty margins. */
export function clampMapCenter(
  manifest: Manifest,
  width: number,
  height: number,
  zoom: number,
  pad: number,
  target: { x: number; z: number },
): { x: number; z: number } {
  return clampModelMapCenter(
    target.x,
    target.z,
    spanX(manifest),
    spanZ(manifest),
    zoom,
    width,
    height,
    pad,
  );
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function tracePoly(ctx: CanvasRenderingContext2D, poly: number[][], tf: MapTransform): void {
  ctx.beginPath();
  poly.forEach(([x, z], i) => {
    const px = tf.sx(x);
    const py = tf.sy(z);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
}

function riverLabelPoint(polys: number[][][]): { x: number; z: number } | null {
  let best: number[][] | null = null;
  let bestArea = 0;
  for (const poly of polys) {
    let area = 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      area += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    }
    area = Math.abs(area / 2);
    if (area > bestArea) { bestArea = area; best = poly; }
  }
  if (!best || bestArea <= 0) return null;
  let cx = 0;
  let cz = 0;
  for (let i = 0, j = best.length - 1; i < best.length; j = i++) {
    const cross = best[j][0] * best[i][1] - best[i][0] * best[j][1];
    cx += (best[j][0] + best[i][0]) * cross;
    cz += (best[j][1] + best[i][1]) * cross;
  }
  cx /= 6 * bestArea;
  cz /= 6 * bestArea;
  return { x: cx, z: cz };
}

function strokeRoad(ctx: CanvasRenderingContext2D, road: Manifest['roads'][number], tf: MapTransform, width: number, color: string): void {
  ctx.beginPath();
  road.points.forEach(([x, z], i) => {
    const px = tf.sx(x);
    const py = tf.sy(z);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

/** Draw subtle water bathymetry: base gradient + clipped inner shallow rim + crisp bank outline. */
function drawWaterBody(
  ctx: CanvasRenderingContext2D,
  poly: number[][],
  tf: MapTransform,
  fill: string | CanvasGradient,
  bank: string,
  lw: number,
  shallowWidth: number,
): void {
  ctx.save();
  tracePoly(ctx, poly, tf);
  ctx.fillStyle = fill;
  ctx.fill();
  // Clipped inner pale ribbon simulates shallow bank water (cartographic bathymetry).
  if (shallowWidth > 0) {
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = shallowWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = bank;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

interface PendingCrossingLabel {
  name: string;
  x1: number; y1: number; x2: number; y2: number;
  len: number; w: number;
  isTunnel: boolean;
  accentColor: string;
  textColor: string;
}

/** Cartographic elevated bridge / underground tunnel rendering; returns deferred label specs so labels paint above markers without clipping. */
function drawCrossings(
  ctx: CanvasRenderingContext2D,
  bridges: Manifest['bridges'],
  tf: MapTransform,
  mini: boolean,
  zoom: number,
  showLabels: boolean,
): PendingCrossingLabel[] {
  const pending: PendingCrossingLabel[] = [];

  for (const br of bridges) {
    const isTunnel = br.kind === 'tunnel' || br.name.includes('隧道');
    const isCable = br.id === 'br_bayidaqiao' || br.id === 'br_chaoyangdaqiao';
    const isBayi = br.id === 'br_bayidaqiao';
    const x1 = tf.sx(br.x1);
    const y1 = tf.sy(br.z1);
    const x2 = tf.sx(br.x2);
    const y2 = tf.sy(br.z2);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;

    if (mini) {
      const w = Math.min(4.0, Math.max(2.0, br.half_width * 2 * tf.scale * 0.72));
      const miniColor = isBayi ? '#b84638' : isCable ? '#bd7a38' : '#7d786f';
      ctx.save();
      ctx.lineCap = 'round';
      if (isTunnel) {
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#4772bf';
        ctx.setLineDash([3, 2.5]);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const [px, py] of [[x1, y1], [x2, y2]]) {
          ctx.beginPath();
          ctx.arc(px, py, 2.4, 0, Math.PI * 2);
          ctx.fillStyle = '#fffdf8';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(px, py, 1.6, 0, Math.PI * 2);
          ctx.fillStyle = '#3561b3';
          ctx.fill();
        }
      } else {
        // 1. Subtle cool water shadow
        ctx.beginPath();
        ctx.moveTo(x1 + 0.8, y1 + 1.3);
        ctx.lineTo(x2 + 0.8, y2 + 1.3);
        ctx.lineWidth = w + 1.3;
        ctx.strokeStyle = 'rgba(20, 48, 72, 0.16)';
        ctx.stroke();

        // 2. Crisp ivory-white deck casing
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
        ctx.lineWidth = w + 1.3;
        ctx.strokeStyle = '#fffdf8';
        ctx.stroke();

        // 3. Clean refined structural accent fill
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
        ctx.lineWidth = w;
        ctx.strokeStyle = miniColor;
        ctx.stroke();

        // 4. Delicate circular pylon pips for cable-stayed bridges
        if (isCable) {
          for (const t of [0.328, 0.672]) {
            const px = x1 + dx * t;
            const py = y1 + dy * t;
            ctx.beginPath();
            ctx.arc(px, py, 2.4, 0, Math.PI * 2);
            ctx.fillStyle = '#fffdf8';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(px, py, 1.6, 0, Math.PI * 2);
            ctx.fillStyle = miniColor;
            ctx.fill();
          }
        }
      }
      ctx.restore();

      // Defer subtle horizontal haloed bridge micro-labels on radar minimap (zoom >= 1.8) until after markers
      if (zoom >= 1.8 && len >= 24) {
        pending.push({
          name: br.name, x1, y1, x2, y2, len, w, isTunnel,
          accentColor: isTunnel ? '#3668c4' : miniColor,
          textColor: isTunnel ? 'rgba(42, 82, 158, 0.88)' : 'rgba(74, 48, 36, 0.88)',
        });
      }
      continue;
    }

    const w = Math.min(11.5, Math.max(4.2, br.half_width * 2 * tf.scale * 0.92));
    const casingColor = isBayi ? '#a2352a' : isCable ? '#9b5a24' : '#6f6659';

    if (isTunnel) {
      // Soft blue underground corridor casing
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.lineWidth = w + 5.2;
      ctx.strokeStyle = 'rgba(47, 98, 201, 0.16)';
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.lineWidth = w * 0.62;
      ctx.strokeStyle = '#3668c4';
      ctx.setLineDash([6.5, 4.5]);
      ctx.stroke();
      ctx.setLineDash([]);
      // Distinct portal mouth ticks at both entrances
      const cap = w * 0.85 + 2.2;
      for (const [px, py] of [[x1, y1], [x2, y2]]) {
        ctx.beginPath();
        ctx.moveTo(px - nx * cap, py - ny * cap);
        ctx.lineTo(px + nx * cap, py + ny * cap);
        ctx.lineWidth = 4.4;
        ctx.strokeStyle = '#fffdf8';
        ctx.stroke();
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = '#2452a6';
        ctx.stroke();
      }
      ctx.restore();
    } else {
      ctx.save();
      ctx.lineCap = 'butt';
      // 1. Offset drop shadow beneath the elevated bridge deck
      ctx.beginPath();
      ctx.moveTo(x1 + 1.8, y1 + 2.8);
      ctx.lineTo(x2 + 1.8, y2 + 2.8);
      ctx.lineWidth = w + 3.6;
      ctx.strokeStyle = 'rgba(22, 42, 62, 0.22)';
      ctx.stroke();

      // 2. Refined masonry abutment wings at both land ends
      const flareLen = 4.4;
      const flareW = w * 0.5 + 2.2;
      const drawAbutment = (ax: number, ay: number, dir: number): void => {
        const bx = ax + ux * dir * flareLen;
        const by = ay + uy * dir * flareLen;
        ctx.beginPath();
        ctx.moveTo(ax - nx * flareW, ay - ny * flareW);
        ctx.lineTo(ax + nx * flareW, ay + ny * flareW);
        ctx.lineTo(bx + nx * (w * 0.5 + 0.8), by + ny * (w * 0.5 + 0.8));
        ctx.lineTo(bx - nx * (w * 0.5 + 0.8), by - ny * (w * 0.5 + 0.8));
        ctx.closePath();
        ctx.fillStyle = '#fffdf8';
        ctx.fill();
        ctx.strokeStyle = casingColor;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      };
      drawAbutment(x1, y1, 1);
      drawAbutment(x2, y2, -1);

      // 3. Outer white halo + colored structural girder casing + asphalt deck
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.lineWidth = w + 3.8;
      ctx.strokeStyle = '#fffdf8';
      ctx.stroke();

      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.lineWidth = w + 2.0;
      ctx.strokeStyle = casingColor;
      ctx.stroke();

      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.lineWidth = Math.max(1.2, w - 1.0);
      ctx.strokeStyle = '#4f5358';
      ctx.stroke();

      // 4. Subtle dashed golden center divider line
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.lineWidth = 1.15;
      ctx.strokeStyle = 'rgba(242, 193, 78, 0.9)';
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      // 5. Pylon towers (cable-stay) or pier ticks (beam bridge) matching real bridge type
      if (isCable) {
        for (const t of [0.328, 0.672]) {
          const px = x1 + dx * t;
          const py = y1 + dy * t;
          const halfSpan = w * 0.5 + 2.6;
          ctx.beginPath();
          ctx.moveTo(px - nx * halfSpan, py - ny * halfSpan);
          ctx.lineTo(px + nx * halfSpan, py + ny * halfSpan);
          ctx.lineWidth = 4.2;
          ctx.lineCap = 'round';
          ctx.strokeStyle = '#fffdf8';
          ctx.stroke();
          ctx.lineWidth = 2.3;
          ctx.strokeStyle = isBayi ? '#c8402e' : '#d18a3a';
          ctx.stroke();
        }
      } else {
        const piers = 5;
        for (let i = 1; i <= piers; i++) {
          const t = i / (piers + 1);
          const px = x1 + dx * t;
          const py = y1 + dy * t;
          const tick = w * 0.5 + 1.6;
          ctx.beginPath();
          ctx.moveTo(px - nx * tick, py - ny * tick);
          ctx.lineTo(px + nx * tick, py + ny * tick);
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = '#d8cfc0';
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Defer horizontal rounded pill tag until after markers so pins never clip text
    if (showLabels && len >= 38) {
      pending.push({
        name: br.name, x1, y1, x2, y2, len, w, isTunnel,
        accentColor: isTunnel ? '#3668c4' : casingColor,
        textColor: isTunnel ? '#214d9f' : '#2c2420',
      });
    }
  }
  return pending;
}

function drawCrossingLabels(
  ctx: CanvasRenderingContext2D,
  items: PendingCrossingLabel[],
  mini: boolean,
  width: number,
  height: number,
  placed: { x: number; y: number; w: number; h: number }[],
): void {
  const overlaps = (rect: { x: number; y: number; w: number; h: number }, pad = 3): boolean =>
    placed.some((q) => rect.x < q.x + q.w + pad && rect.x + rect.w + pad > q.x && rect.y < q.y + q.h + pad && rect.y + rect.h + pad > q.y);

  for (const it of items) {
    const mx = (it.x1 + it.x2) / 2;
    const my = (it.y1 + it.y2) / 2;
    if (mini) {
      ctx.save();
      ctx.font = '600 9px -apple-system, "PingFang SC", "Hiragino Sans GB", sans-serif';
      const tw = ctx.measureText(it.name).width;
      const rw = tw + 4;
      const rh = 11;
      const offs = [-(it.w * 0.5 + 8.5), it.w * 0.5 + 8.5];
      let ly: number | null = null;
      for (const dy of offs) {
        const rect = { x: mx - rw / 2, y: my + dy - rh / 2, w: rw, h: rh };
        if (rect.x < 10 || rect.x + rect.w > width - 10 || rect.y < 14 || rect.y + rect.h > height - 10) continue;
        if (overlaps(rect, 2)) continue;
        placed.push(rect);
        ly = my + dy;
        break;
      }
      if (ly !== null) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 2.8;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(255, 253, 248, 0.94)';
        ctx.strokeText(it.name, mx, ly);
        ctx.fillStyle = it.textColor;
        ctx.fillText(it.name, mx, ly);
      }
      ctx.restore();
      continue;
    }

    ctx.save();
    ctx.font = '700 10.5px -apple-system, "PingFang SC", "Hiragino Sans GB", sans-serif';
    const tw = ctx.measureText(it.name).width;
    const dotR = 2.6;
    const padL = 7;
    const padR = 7;
    const gap = 5;
    const pillW = Math.ceil(padL + dotR * 2 + gap + tw + padR);
    const pillH = 18;
    const northOff = it.w * 0.5 + 15;
    const candidates: [number, number][] = [
      [mx - pillW / 2, my - northOff - pillH / 2],
      [mx - pillW / 2, my + northOff - pillH / 2],
      [mx - pillW - 10, my - pillH / 2],
      [mx + 10, my - pillH / 2],
      [mx - pillW * 0.72, my - northOff - pillH / 2],
      [mx - pillW * 0.28, my + northOff - pillH / 2],
    ];
    let chosen: { x: number; y: number; w: number; h: number } | null = null;
    for (const [rx, ry] of candidates) {
      const rect = { x: rx, y: ry, w: pillW, h: pillH };
      if (rect.x < 10 || rect.x + rect.w > width - 10 || rect.y < 54 || rect.y + rect.h > height - 38) continue;
      if (overlaps(rect, 3)) continue;
      chosen = rect;
      break;
    }
    if (!chosen) {
      // Fallback: keep major bridge labels visible without clipping outside the viewport
      const fx = Math.max(10, Math.min(width - pillW - 10, mx - pillW / 2));
      const fy = Math.max(54, Math.min(height - pillH - 38, my - northOff - pillH / 2));
      chosen = { x: fx, y: fy, w: pillW, h: pillH };
    }
    placed.push(chosen);
    ctx.save();
    ctx.shadowColor = 'rgba(22, 24, 28, 0.14)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 1;
    roundRect(ctx, chosen.x, chosen.y, chosen.w, chosen.h, 9);
    ctx.fillStyle = 'rgba(255, 253, 248, 0.94)';
    ctx.fill();
    ctx.restore();
    roundRect(ctx, chosen.x, chosen.y, chosen.w, chosen.h, 9);
    ctx.strokeStyle = 'rgba(22, 24, 28, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const cy = chosen.y + chosen.h / 2;
    ctx.beginPath();
    ctx.arc(chosen.x + padL + dotR, cy, dotR, 0, Math.PI * 2);
    ctx.fillStyle = it.accentColor;
    ctx.fill();

    ctx.fillStyle = it.textColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(it.name, chosen.x + padL + dotR * 2 + gap, cy + 0.5);
    ctx.restore();
  }
}

/** Crisp Canvas2D vector pictograms (centered at 0,0 inside radius s) for every POI & landmark. */
function drawPoiGlyph(ctx: CanvasRenderingContext2D, poi: MapPoi, s: number, mini = false): void {
  ctx.save();
  ctx.fillStyle = '#fffdf8';
  ctx.strokeStyle = '#fffdf8';
  ctx.lineWidth = Math.max(mini ? 0.75 : 1.1, s * 0.2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (poi.kind === 'landmark') {
    switch (poi.id) {
      case 'lm_tengwangge':
      case 'lm_shengjinta': {
        // Tiered pavilion / pagoda silhouette
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.92);
        ctx.lineTo(s * 0.22, -s * 0.56);
        ctx.lineTo(-s * 0.22, -s * 0.56);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(-s * 0.42, -s * 0.52, s * 0.84, s * 0.16);
        ctx.fillRect(-s * 0.34, -s * 0.32, s * 0.68, s * 0.28);
        ctx.fillRect(-s * 0.62, -s * 0.02, s * 1.24, s * 0.18);
        ctx.fillRect(-s * 0.46, s * 0.18, s * 0.92, s * 0.46);
        ctx.fillRect(-s * 0.72, s * 0.64, s * 1.44, s * 0.14);
        break;
      }
      case 'lm_bayi_square': {
        // Monument obelisk + star cap
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.95);
        ctx.lineTo(s * 0.2, -s * 0.58);
        ctx.lineTo(s * 0.26, s * 0.48);
        ctx.lineTo(-s * 0.26, s * 0.48);
        ctx.lineTo(-s * 0.2, -s * 0.58);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(-s * 0.66, s * 0.52, s * 1.32, s * 0.22);
        break;
      }
      case 'lm_nc_star': {
        // Ferris wheel ring + A-frame base
        ctx.beginPath();
        ctx.arc(0, -s * 0.12, s * 0.62, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-s * 0.55, s * 0.78);
        ctx.lineTo(0, -s * 0.12);
        ctx.lineTo(s * 0.55, s * 0.78);
        ctx.moveTo(-s * 0.62, -s * 0.12);
        ctx.lineTo(s * 0.62, -s * 0.12);
        ctx.moveTo(0, -s * 0.74);
        ctx.lineTo(0, s * 0.5);
        ctx.stroke();
        break;
      }
      case 'lm_greenland_303': {
        // Twin skyscrapers
        ctx.fillRect(-s * 0.58, -s * 0.68, s * 0.46, s * 1.44);
        ctx.fillRect(s * 0.12, -s * 0.88, s * 0.46, s * 1.64);
        break;
      }
      case 'lm_qiushui_square': {
        // Musical fountain plumes
        ctx.beginPath();
        ctx.moveTo(0, s * 0.36); ctx.quadraticCurveTo(0, -s * 0.55, 0, -s * 0.78);
        ctx.moveTo(-s * 0.1, s * 0.36); ctx.quadraticCurveTo(-s * 0.42, -s * 0.5, -s * 0.65, -s * 0.1);
        ctx.moveTo(s * 0.1, s * 0.36); ctx.quadraticCurveTo(s * 0.42, -s * 0.5, s * 0.65, -s * 0.1);
        ctx.stroke();
        ctx.fillRect(-s * 0.78, s * 0.42, s * 1.56, s * 0.24);
        break;
      }
      case 'lm_jx_museum':
      case 'lm_jx_art_museum':
      case 'lm_bayi_memorial': {
        // Classical pediment + columns
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.75);
        ctx.lineTo(s * 0.78, -s * 0.22);
        ctx.lineTo(-s * 0.78, -s * 0.22);
        ctx.closePath();
        ctx.fill();
        for (const cx of [-0.46, 0, 0.46]) ctx.fillRect(s * (cx - 0.1), -s * 0.14, s * 0.2, s * 0.66);
        ctx.fillRect(-s * 0.76, s * 0.54, s * 1.52, s * 0.2);
        break;
      }
      default: {
        // Swept traditional roof / archway
        ctx.beginPath();
        ctx.moveTo(-s * 0.85, -s * 0.16);
        ctx.quadraticCurveTo(0, -s * 0.82, s * 0.85, -s * 0.16);
        ctx.lineTo(s * 0.62, -s * 0.04);
        ctx.lineTo(-s * 0.62, -s * 0.04);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(-s * 0.5, s * 0.02, s * 0.22, s * 0.66);
        ctx.fillRect(s * 0.28, s * 0.02, s * 0.22, s * 0.66);
        ctx.fillRect(-s * 0.72, s * 0.56, s * 1.44, s * 0.16);
        break;
      }
    }
    ctx.restore();
    return;
  }

  switch (poi.kind) {
    case 'street': {
      // Historic paifang archway
      ctx.fillRect(-s * 0.78, -s * 0.58, s * 1.56, s * 0.2);
      ctx.fillRect(-s * 0.56, -s * 0.34, s * 1.12, s * 0.16);
      ctx.fillRect(-s * 0.52, -s * 0.18, s * 0.2, s * 0.86);
      ctx.fillRect(s * 0.32, -s * 0.18, s * 0.2, s * 0.86);
      break;
    }
    case 'food': {
      // Bowl with chopsticks
      ctx.beginPath();
      ctx.arc(0, s * 0.1, s * 0.66, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-s * 0.58, -s * 0.04);
      ctx.lineTo(s * 0.64, -s * 0.58);
      ctx.moveTo(-s * 0.22, -s * 0.04);
      ctx.lineTo(s * 0.74, -s * 0.28);
      ctx.stroke();
      break;
    }
    case 'metro': {
      // Subway train front
      roundRect(ctx, -s * 0.52, -s * 0.68, s * 1.04, s * 1.16, s * 0.26);
      ctx.fill();
      ctx.fillStyle = POI_STYLE.metro.color;
      roundRect(ctx, -s * 0.34, -s * 0.44, s * 0.68, s * 0.42, s * 0.12);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-s * 0.24, s * 0.24, s * 0.11, 0, Math.PI * 2);
      ctx.arc(s * 0.24, s * 0.24, s * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fffdf8';
      ctx.beginPath();
      ctx.moveTo(-s * 0.46, s * 0.74); ctx.lineTo(-s * 0.24, s * 0.52);
      ctx.moveTo(s * 0.46, s * 0.74); ctx.lineTo(s * 0.24, s * 0.52);
      ctx.stroke();
      break;
    }
    case 'market': {
      // Night market stall awning
      ctx.beginPath();
      ctx.moveTo(-s * 0.76, -s * 0.18);
      ctx.lineTo(-s * 0.52, -s * 0.66);
      ctx.lineTo(s * 0.52, -s * 0.66);
      ctx.lineTo(s * 0.76, -s * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-s * 0.58, -s * 0.1, s * 0.18, s * 0.76);
      ctx.fillRect(s * 0.4, -s * 0.1, s * 0.18, s * 0.76);
      ctx.fillRect(-s * 0.66, s * 0.36, s * 1.32, s * 0.22);
      break;
    }
    case 'cruise': {
      // Ferry boat silhouette
      ctx.fillRect(-s * 0.38, -s * 0.58, s * 0.76, s * 0.46);
      ctx.beginPath();
      ctx.moveTo(-s * 0.76, -s * 0.04);
      ctx.lineTo(s * 0.76, -s * 0.04);
      ctx.lineTo(s * 0.52, s * 0.44);
      ctx.lineTo(-s * 0.52, s * 0.44);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-s * 0.68, s * 0.66);
      ctx.quadraticCurveTo(-s * 0.32, s * 0.5, 0, s * 0.66);
      ctx.quadraticCurveTo(s * 0.32, s * 0.82, s * 0.68, s * 0.66);
      ctx.stroke();
      break;
    }
    case 'fishing': {
      // Fish / hook
      ctx.beginPath();
      ctx.moveTo(s * 0.12, -s * 0.7);
      ctx.lineTo(s * 0.12, s * 0.32);
      ctx.arc(-s * 0.2, s * 0.32, s * 0.32, 0, Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.52, s * 0.32);
      ctx.lineTo(-s * 0.38, s * 0.06);
      ctx.stroke();
      break;
    }
    case 'riddle': {
      // Round festival lantern with tassel
      ctx.fillRect(-s * 0.28, -s * 0.68, s * 0.56, s * 0.16);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.06, s * 0.56, s * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-s * 0.26, s * 0.42, s * 0.52, s * 0.14);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.56);
      ctx.lineTo(0, s * 0.82);
      ctx.stroke();
      break;
    }
    case 'bridge': {
      // Twin-tower suspension bridge arch
      ctx.beginPath();
      ctx.moveTo(-s * 0.78, s * 0.24);
      ctx.lineTo(s * 0.78, s * 0.24);
      ctx.moveTo(-s * 0.44, -s * 0.58);
      ctx.lineTo(-s * 0.44, s * 0.52);
      ctx.moveTo(s * 0.44, -s * 0.58);
      ctx.lineTo(s * 0.44, s * 0.52);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.76, s * 0.22);
      ctx.quadraticCurveTo(-s * 0.44, -s * 0.55, 0, s * 0.06);
      ctx.quadraticCurveTo(s * 0.44, -s * 0.55, s * 0.76, s * 0.22);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

function drawTeardropPin(
  ctx: CanvasRenderingContext2D, px: number, py: number, r: number,
  fill: string, haloColor: string, selected: boolean, hovered: boolean,
): { cx: number; cy: number } {
  const tipY = py;
  const cy = py - r * 1.38;
  const tracePin = (rr: number, yShift: number): void => {
    const cx = px;
    const cy2 = cy + yShift;
    const ty = tipY + yShift;
    ctx.beginPath();
    ctx.moveTo(cx, ty);
    ctx.bezierCurveTo(cx - rr * 0.42, ty - rr * 0.52, cx - rr, cy2 + rr * 0.58, cx - rr, cy2);
    ctx.arc(cx, cy2, rr, Math.PI, 0, false);
    ctx.bezierCurveTo(cx + rr, cy2 + rr * 0.58, cx + rr * 0.42, ty - rr * 0.52, cx, ty);
    ctx.closePath();
  };
  // Ground contact ellipse shadow
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(px, py + 1.5, r * 0.52, r * 0.22, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(22, 24, 28, 0.22)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = selected ? 'rgba(22, 24, 28, .36)' : 'rgba(22, 24, 28, .22)';
  ctx.shadowBlur = selected ? 10 : 6;
  ctx.shadowOffsetY = 2;
  tracePin(r + (selected ? 2.8 : 2.2), 0);
  ctx.fillStyle = haloColor;
  ctx.fill();
  ctx.restore();

  tracePin(r, 0);
  ctx.fillStyle = fill;
  ctx.fill();

  if (selected || hovered) {
    tracePin(r + 4.4, 0);
    ctx.strokeStyle = selected ? '#16181c' : 'rgba(22, 24, 28, 0.5)';
    ctx.lineWidth = selected ? 2.0 : 1.4;
    ctx.stroke();
  }
  return { cx: px, cy };
}

function drawMarker(
  ctx: CanvasRenderingContext2D, poi: MapPoi, px: number, py: number, radius: number,
  selected: boolean, hovered: boolean, mini: boolean, zoom: number, found: boolean | null,
): void {
  const style = POI_STYLE[poi.kind];
  const r = radius + (selected ? 2.4 : hovered ? 1.4 : 0);

  if (mini) {
    const radar = zoom >= 1.8;
    // Tier-1 landmarks: crisp circular badge with refined thin rim & real miniature vector glyph
    if (poi.kind === 'landmark' && poi.major) {
      ctx.save();
      ctx.shadowColor = 'rgba(20, 28, 36, 0.22)';
      ctx.shadowBlur = 2.6;
      ctx.shadowOffsetY = 0.8;
      ctx.beginPath();
      ctx.arc(px, py, r + 0.8, 0, Math.PI * 2);
      ctx.fillStyle = '#f8f2e2';
      ctx.fill();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(px, py, r * 0.94, 0, Math.PI * 2);
      ctx.fillStyle = style.color;
      ctx.fill();
      ctx.save();
      ctx.translate(px, py);
      drawPoiGlyph(ctx, poi, r * 0.58, true);
      ctx.restore();
      return;
    }
    // Metro stations: crisp subtle ring dot on both overview & radar
    if (poi.kind === 'metro') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = '#fffdf8';
      ctx.fill();
      ctx.lineWidth = radar ? 1.35 : 1.1;
      ctx.strokeStyle = style.color;
      ctx.stroke();
      ctx.restore();
      return;
    }
    // Secondary landmarks, streets, markets, cruises
    if (poi.kind === 'street' || poi.kind === 'market' || poi.kind === 'cruise' || poi.kind === 'landmark') {
      ctx.save();
      const isSquircle = poi.kind === 'street' || poi.kind === 'market';
      if (radar) {
        const rim = r + 1.1;
        ctx.shadowColor = 'rgba(20, 42, 60, 0.16)';
        ctx.shadowBlur = 2.5;
        ctx.shadowOffsetY = 0.8;
        if (isSquircle) {
          roundRect(ctx, px - rim, py - rim, rim * 2, rim * 2, rim * 0.56);
          ctx.fillStyle = '#fffdf8';
          ctx.fill();
          ctx.shadowColor = 'transparent';
          roundRect(ctx, px - r, py - r, r * 2, r * 2, r * 0.48);
          ctx.fillStyle = style.color;
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(px, py, rim, 0, Math.PI * 2);
          ctx.fillStyle = '#fffdf8';
          ctx.fill();
          ctx.shadowColor = 'transparent';
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fillStyle = style.color;
          ctx.fill();
        }
        ctx.translate(px, py);
        drawPoiGlyph(ctx, poi, r * 0.62, true);
      } else {
        // Overview: compact clean pill-dot with crisp white rim
        ctx.beginPath();
        ctx.arc(px, py, r + 1.0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 253, 248, 0.94)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = style.color;
        ctx.fill();
      }
      ctx.restore();
      return;
    }
    // Utility dots on radar (food / fishing / riddle)
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, r + 0.95, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 253, 248, 0.92)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = style.color;
    ctx.fill();
    ctx.restore();
    return;
  }

  // Full map: keep undiscovered crisp (0.86), discovered pops with warm gold ring + check dot.
  const dim = found === false && !selected && !hovered;
  if (dim) {
    ctx.save();
    ctx.globalAlpha = 0.86;
  }

  let iconX = px;
  let iconY = py;
  const haloColor = found === true ? '#f2c14e' : '#fffdf8';

  if (poi.kind === 'landmark' && poi.major) {
    const c = drawTeardropPin(ctx, px, py, r * 1.08, style.color, haloColor, selected, hovered);
    iconX = c.cx;
    iconY = c.cy;
    ctx.save();
    ctx.translate(iconX, iconY);
    drawPoiGlyph(ctx, poi, r * 0.64);
    ctx.restore();
  } else {
    const isSquircle = poi.kind === 'street' || poi.kind === 'market';
    const isDiamond = poi.kind === 'bridge';
    ctx.save();
    ctx.shadowColor = selected ? 'rgba(22, 24, 28, .32)' : 'rgba(22, 24, 28, .2)';
    ctx.shadowBlur = selected ? 10 : 5;
    ctx.shadowOffsetY = 2;
    if (isDiamond) {
      ctx.translate(px, py);
      ctx.rotate(Math.PI / 4);
      const o = r + 2.0;
      roundRect(ctx, -o, -o, o * 2, o * 2, 2.5);
      ctx.fillStyle = haloColor;
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.PI / 4);
      roundRect(ctx, -r, -r, r * 2, r * 2, 2.0);
      ctx.fillStyle = style.color;
      ctx.fill();
      ctx.restore();
    } else if (isSquircle) {
      const o = r + 2.2;
      roundRect(ctx, px - o, py - o, o * 2, o * 2, o * 0.56);
      ctx.fillStyle = haloColor;
      ctx.fill();
      ctx.restore();
      roundRect(ctx, px - r, py - r, r * 2, r * 2, r * 0.5);
      ctx.fillStyle = style.color;
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(px, py, r + 2.2, 0, Math.PI * 2);
      ctx.fillStyle = haloColor;
      ctx.fill();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = style.color;
      ctx.fill();
    }
    if (selected || hovered) {
      ctx.beginPath();
      ctx.arc(px, py, r + (selected ? 6.2 : 4.5), 0, Math.PI * 2);
      ctx.strokeStyle = selected ? '#16181c' : 'rgba(22, 24, 28, .5)';
      ctx.lineWidth = selected ? 2.2 : 1.5;
      ctx.stroke();
      if (selected) {
        ctx.beginPath();
        ctx.arc(px, py, r + 10, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(242, 193, 78, .72)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
  }

  // Draw crisp centered vector glyph inside non-teardrop icons
  if (!(poi.kind === 'landmark' && poi.major)) {
    ctx.save();
    ctx.translate(iconX, iconY);
    drawPoiGlyph(ctx, poi, r * 0.62);
    ctx.restore();
  }

  if (found === true) {
    const bx = iconX + r * 0.78;
    const by = iconY + r * 0.74;
    ctx.beginPath();
    ctx.arc(bx, by, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = '#f2c14e';
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = '#fffdf8';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx - 2.0, by + 0.1);
    ctx.lineTo(bx - 0.5, by + 1.6);
    ctx.lineTo(bx + 2.2, by - 1.5);
    ctx.strokeStyle = '#16181c';
    ctx.lineWidth = 1.35;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  if (dim) ctx.restore();
}

function mapLayout(o: MapRenderOptions): {
  tf: MapTransform; mini: boolean; zoom: number; dpr: number; sxm: number; szm: number;
} {
  const mini = o.mini ?? false;
  const followPlayer = o.followPlayer ?? false;
  const zoom = o.zoom ?? (followPlayer ? 2.3 : 1);
  const pad = o.pad ?? (mini ? 0 : 14);
  const dpr = o.dpr ?? 1;
  const sxm = spanX(o.manifest);
  const szm = spanZ(o.manifest);
  const rawCenter = o.center ?? (followPlayer && o.player ? { x: o.player.x, z: o.player.z } : undefined);
  const centerPoint = (!rawCenter || (!followPlayer && rawCenter.x === 0 && rawCenter.z === 0))
    ? { x: sxm / 2, z: szm / 2 }
    : clampMapCenter(o.manifest, o.width, o.height, zoom, pad, rawCenter);
  const tf = createMapTransform(o.manifest, o.width, o.height, zoom, centerPoint, pad);
  return { tf, mini, zoom, dpr, sxm, szm };
}

/** Draw the dynamic overlay (waypoint route/marker + player view cone/marker) using the same transform as drawCityMap. */
function paintCityMapOverlay(
  ctx: CanvasRenderingContext2D,
  tf: MapTransform,
  mini: boolean,
  width: number,
  height: number,
  player: MapRenderOptions['player'],
  waypoint: MapRenderOptions['waypoint'],
  route?: MapRenderOptions['route'],
): void {
  // Match the canvas state left by the base pass before the overlay is drawn.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // ---- waypoint route (Amap-style jade-emerald polyline with white direction chevrons) ----
  if (waypoint) {
    const wx = tf.sx(waypoint.x);
    const wy = tf.sy(waypoint.z);
    if (route && route.length >= 2) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tf.sx(route[0].x), tf.sy(route[0].z));
      for (let i = 1; i < route.length; i++) {
        ctx.lineTo(tf.sx(route[i].x), tf.sy(route[i].z));
      }
      // Crisp white halo + deep border + vibrant jade-emerald Amap core
      ctx.lineWidth = mini ? 3.6 : 6.2;
      ctx.strokeStyle = 'rgba(255, 253, 248, 0.94)';
      ctx.stroke();
      ctx.lineWidth = mini ? 2.5 : 4.4;
      ctx.strokeStyle = '#116e52';
      ctx.stroke();
      ctx.lineWidth = mini ? 1.65 : 2.9;
      ctx.strokeStyle = '#20b085';
      ctx.stroke();

      // White forward chevrons spaced along screen path length.
      const stepPx = mini ? 20 : 30;
      const chevSize = mini ? 1.7 : 2.6;
      let acc = stepPx * 0.5;
      ctx.strokeStyle = 'rgba(255, 253, 248, 0.96)';
      ctx.lineWidth = mini ? 1.0 : 1.45;
      for (let i = 1; i < route.length; i++) {
        const ax = tf.sx(route[i - 1].x);
        const ay = tf.sy(route[i - 1].z);
        const bx = tf.sx(route[i].x);
        const by = tf.sy(route[i].z);
        const seg = Math.hypot(bx - ax, by - ay);
        if (seg < 1e-2) continue;
        const ux = (bx - ax) / seg;
        const uy = (by - ay) / seg;
        while (acc <= seg) {
          const cx = ax + ux * acc;
          const cy = ay + uy * acc;
          if (cx >= -6 && cx <= width + 6 && cy >= -6 && cy <= height + 6) {
            ctx.beginPath();
            ctx.moveTo(cx - ux * chevSize - uy * chevSize * 0.72, cy - uy * chevSize + ux * chevSize * 0.72);
            ctx.lineTo(cx + ux * chevSize * 0.55, cy + uy * chevSize * 0.55);
            ctx.lineTo(cx - ux * chevSize + uy * chevSize * 0.72, cy - uy * chevSize - ux * chevSize * 0.72);
            ctx.stroke();
          }
          acc += stepPx;
        }
        acc -= seg;
      }
      ctx.restore();
    } else if (player) {
      const px = tf.sx(player.x);
      const py = tf.sy(player.z);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(wx, wy);
      ctx.lineWidth = mini ? 2.2 : 3.8;
      ctx.strokeStyle = 'rgba(255, 253, 248, .9)';
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(wx, wy);
      ctx.lineWidth = mini ? 1.3 : 2.0;
      ctx.strokeStyle = '#189872';
      ctx.stroke();
      ctx.restore();
    }
    const inView = wx >= 8 && wx <= width - 8 && wy >= 8 && wy <= height - 8;
    if (!mini || inView) {
      const d = mini ? 3.8 : 5.4;
      ctx.save();
      ctx.translate(wx, wy);
      ctx.beginPath();
      ctx.arc(0, 0, mini ? 6.8 : 9.8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(200, 64, 46, 0.22)';
      ctx.fill();
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#c8402e';
      ctx.strokeStyle = '#fffdf8';
      ctx.lineWidth = mini ? 1.3 : 1.9;
      ctx.fillRect(-d, -d, d * 2, d * 2);
      ctx.strokeRect(-d, -d, d * 2, d * 2);
      ctx.restore();
    } else if (mini) {
      // Edge-clamped directional indicator when waypoint lies outside the minimap frame
      const m = 11;
      const cx = width / 2;
      const cy = height / 2;
      const ang = Math.atan2(wy - cy, wx - cx);
      const tx = Math.abs(Math.cos(ang)) > 1e-4 ? ((width / 2 - m) / Math.abs(Math.cos(ang))) : 1e6;
      const ty = Math.abs(Math.sin(ang)) > 1e-4 ? ((height / 2 - m) / Math.abs(Math.sin(ang))) : 1e6;
      const k = Math.min(tx, ty);
      const ex = cx + Math.cos(ang) * k;
      const ey = cy + Math.sin(ang) * k;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(6.5, 0);
      ctx.lineTo(-4.5, -4.5);
      ctx.lineTo(-2.5, 0);
      ctx.lineTo(-4.5, 4.5);
      ctx.closePath();
      ctx.fillStyle = '#c8402e';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#fffdf8';
      ctx.stroke();
      ctx.restore();
    }
    if (!mini && waypoint.name) {
      ctx.font = '700 11px -apple-system, "PingFang SC", sans-serif';
      const text = `终 · ${waypoint.name}`;
      const w = Math.ceil(ctx.measureText(text).width) + 16;
      const x = Math.max(6, Math.min(width - w - 6, wx - w / 2));
      const y = Math.max(6, wy - 36);
      roundRect(ctx, x, y, w, 21, 7);
      ctx.fillStyle = '#126b55';
      ctx.fill();
      ctx.fillStyle = '#fffaf0';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + 8, y + 11);
    }
  }

  // ---- player with directional FOV viewing cone ----
  if (player) {
    const px = tf.sx(player.x);
    const py = tf.sy(player.z);
    const big = mini ? 6.2 : 11;
    const heading = Math.PI - player.yaw;

    // Refined translucent teal-gold view cone showing where the player is facing
    const coneLen = mini ? 22 : 42;
    const coneHalf = Math.PI * 0.16;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(heading);
    const cg = ctx.createRadialGradient(0, 0, 2, 0, 0, coneLen);
    cg.addColorStop(0, 'rgba(15, 122, 106, 0.24)');
    cg.addColorStop(0.6, 'rgba(212, 178, 86, 0.08)');
    cg.addColorStop(1, 'rgba(15, 122, 106, 0.0)');
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, coneLen, -Math.PI / 2 - coneHalf, -Math.PI / 2 + coneHalf);
    ctx.closePath();
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(px, py, big * 1.38, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 122, 106, 0.12)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px, py, big * 1.36, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(242, 193, 78, 0.72)';
    ctx.lineWidth = mini ? 1.0 : 1.45;
    ctx.stroke();

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(heading);
    ctx.beginPath();
    ctx.moveTo(0, -big);
    ctx.lineTo(big * 0.7, big * 0.72);
    ctx.lineTo(0, big * 0.34);
    ctx.lineTo(-big * 0.7, big * 0.72);
    ctx.closePath();
    ctx.fillStyle = '#16181c';
    ctx.fill();
    ctx.strokeStyle = '#f2c14e';
    ctx.lineWidth = mini ? 1.2 : 1.7;
    ctx.stroke();
    ctx.restore();
  }
}

/** Draw only the dynamic overlay (waypoint route/marker + player cone/marker) with the same transform/styles as drawCityMap. */
export function drawCityMapOverlay(o: MapRenderOptions): MapTransform {
  const { tf, mini, dpr } = mapLayout(o);
  o.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintCityMapOverlay(o.ctx, tf, mini, o.width, o.height, o.player, o.waypoint, o.route);
  return tf;
}

/** Draw the Nanchang city map on a 2D canvas; returns the world<->screen transform used. */
export function drawCityMap(o: MapRenderOptions): MapTransform {
  const { ctx, width, height, manifest, content } = o;
  const filter = o.filter ?? 'all';
  const { tf, mini, zoom, dpr, sxm, szm } = mapLayout(o);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#f5f0e4';
  ctx.fillRect(0, 0, width, height);

  if (!mini) {
    // Warm sunlit vignette + subtle architectural grid
    const glow = ctx.createRadialGradient(width * 0.24, height * 0.2, 20, width * 0.24, height * 0.2, width * 0.85);
    glow.addColorStop(0, 'rgba(242, 193, 78, .12)');
    glow.addColorStop(1, 'rgba(242, 193, 78, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.strokeStyle = 'rgba(110, 96, 72, 0.065)';
    ctx.lineWidth = 1;
    const step = 1000;
    for (let x = 0; x <= sxm; x += step) {
      const px = tf.sx(x);
      if (px >= 0 && px <= width) { ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, height); ctx.stroke(); }
    }
    for (let z = 0; z <= szm; z += step) {
      const py = tf.sy(z);
      if (py >= 0 && py <= height) { ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke(); }
    }
    ctx.restore();
  }

  // ---- water with bathymetry gradient ----
  const riverGrad = ctx.createLinearGradient(0, 0, width, height);
  riverGrad.addColorStop(0, '#9ecae0');
  riverGrad.addColorStop(0.5, '#b6dae9');
  riverGrad.addColorStop(1, '#9ac6dc');
  for (const lake of manifest.water.lakes) {
    drawWaterBody(ctx, lake.polygon, tf, '#b2d8e8', '#82aec4', mini ? 0.45 : 0.9, mini ? 1.8 : 5.0);
  }
  for (const poly of manifest.water.river.polygons) {
    drawWaterBody(ctx, poly, tf, riverGrad, '#7eaac1', mini ? 0.6 : 1.1, mini ? 3.2 : 9.5);
  }
  if (!mini) {
    const rp = riverLabelPoint(manifest.water.river.polygons);
    if (rp) {
      const lx = tf.sx(rp.x);
      const ly = tf.sy(rp.z);
      if (lx > -20 && lx < width + 20 && ly > -40 && ly < height + 40) {
        ctx.save();
        ctx.font = '600 16px "Songti SC", "STSong", "Noto Serif SC", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(220, 240, 248, 0.72)';
        ctx.strokeText('赣', lx + 4, ly - 15);
        ctx.strokeText('江', lx - 4, ly + 15);
        ctx.fillStyle = 'rgba(31, 86, 114, 0.58)';
        ctx.fillText('赣', lx + 4, ly - 15);
        ctx.fillText('江', lx - 4, ly + 15);
        ctx.restore();
      }
    }
  }

  // ---- roads: casing then hierarchy fills ----
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const roads = manifest.roads.filter((r) => !r.crossing_id && r.class !== 'tunnel');
  const lane = (road: Manifest['roads'][number]): number => {
    const arterial = road.class !== 'local';
    const base = road.width * tf.scale * 1.25;
    if (mini) {
      return arterial ? Math.min(7.5, Math.max(1.3, base)) : Math.min(4.5, Math.max(0.7, base));
    }
    return arterial ? Math.min(14, Math.max(2.0, base)) : Math.min(9, Math.max(0.85, base));
  };
  for (const road of roads) strokeRoad(ctx, road, tf, lane(road) + (mini ? 0.75 : 1.7), mini ? '#d9ccb6' : '#d0c2aa');
  for (const road of roads) {
    if (road.class === 'local') strokeRoad(ctx, road, tf, lane(road), mini ? '#fbf8f0' : '#f6f1e6');
  }
  for (const road of roads) {
    if (road.class !== 'local') strokeRoad(ctx, road, tf, lane(road), mini ? '#e9dcc5' : '#eadbbf');
  }
  if (!mini) {
    // Subtle center crease on wide arterials at higher zoom
    for (const road of roads) {
      if (road.class === 'local' || lane(road) < 5.5) continue;
      strokeRoad(ctx, road, tf, 0.7, 'rgba(182, 160, 122, 0.45)');
    }
  }
  ctx.save();
  ctx.setLineDash([5, 4]);
  for (const road of manifest.roads) {
    if (road.crossing_id || road.class !== 'tunnel') continue;
    strokeRoad(ctx, road, tf, Math.max(1.4, road.width * tf.scale * 0.8), '#9b968a');
  }
  ctx.restore();

  // ---- crossing bridges & tunnel ----
  const pendingBridgeLabels = drawCrossings(ctx, manifest.bridges, tf, mini, zoom, !mini && (filter === 'bridge' || zoom >= 1.15 || filter === 'all'));

  // ---- POIs ----
  const pois = collectMapPois(content, filter, manifest);
  const visible = pois
    .map((p) => ({ p, x: tf.sx(p.x), y: tf.sy(p.z) }))
    .filter((it) => it.x > -28 && it.x < width + 28 && it.y > -28 && it.y < height + 28);

  const markerRadius = (p: MapPoi): number => {
    if (mini) {
      const radar = zoom >= 1.8;
      if (p.kind === 'bridge') return 0;
      if (p.kind === 'landmark') return p.major ? (radar ? 6.4 : 5.4) : (radar ? 4.6 : 3.0);
      if (p.kind === 'street' || p.kind === 'market' || p.kind === 'cruise') return radar ? 4.6 : 3.0;
      if (p.kind === 'metro') return radar ? 2.8 : 2.0;
      if (p.kind === 'food' || p.kind === 'fishing' || p.kind === 'riddle') return 2.4;
      return 2.0;
    }
    if (p.kind === 'landmark') return p.major ? 10.2 : 8.0;
    if (p.kind === 'street') return 8.8;
    if (p.kind === 'market' || p.kind === 'cruise' || p.kind === 'fishing' || p.kind === 'riddle') return 8.4;
    if (p.kind === 'bridge') return 8.2;
    if (p.kind === 'metro') return 7.0;
    return 6.2;
  };

  let drawList = visible
    .filter((it) => {
      if (it.p.kind !== 'bridge') return true;
      return filter === 'bridge' || it.p.id === o.selectedId || it.p.id === o.hoverId;
    });

  if (mini) {
    const radar = zoom >= 1.8;
    const utility = (k: MapPoi['kind']): boolean => k === 'food' || k === 'fishing' || k === 'riddle';
    const isTier1 = (p: MapPoi): boolean => p.kind === 'landmark' && p.major;
    const rank = (p: MapPoi): number => {
      if (isTier1(p)) return 100;
      if (p.kind === 'street' || p.kind === 'market' || p.kind === 'cruise') return 80;
      if (p.kind === 'landmark') return 70;
      if (p.kind === 'metro') return 40;
      return 20;
    };
    const filtered = drawList.filter((it) => {
      if (it.p.kind === 'bridge') return false;
      if (utility(it.p.kind)) return radar;
      return true;
    }).sort((a, b) => rank(b.p) - rank(a.p) || labelPriority(b.p) - labelPriority(a.p));

    const accepted: typeof filtered = [];
    for (const it of filtered) {
      if (isTier1(it.p)) {
        accepted.push(it);
        continue;
      }
      const isUtil = utility(it.p.kind) || it.p.kind === 'metro';
      const minGap = radar ? (isUtil ? 11 : 10) : (it.p.kind === 'metro' ? 8 : 9);
      if (accepted.some((q) => Math.hypot(q.x - it.x, q.y - it.y) < minGap)) continue;
      accepted.push(it);
    }
    // Paint lower-priority markers first so Tier-1 badges stay cleanly on top
    drawList = accepted.reverse();
  } else {
    drawList = drawList.sort((a, b) => Number(a.p.major) - Number(b.p.major) || labelPriority(a.p) - labelPriority(b.p));
    // Fan out co-located POI pairs (e.g., landmark + historic street at same coord) so both remain visible.
    const seen: { x: number; y: number }[] = [];
    for (const it of drawList) {
      let overlap = seen.filter((s) => Math.hypot(s.x - it.x, s.y - it.y) < 12).length;
      if (overlap > 0) {
        const ang = (overlap - 1) * (Math.PI * 0.75) + 0.35;
        const dist = 13;
        it.x += Math.cos(ang) * dist;
        it.y += Math.sin(ang) * dist * 0.7;
      }
      seen.push({ x: it.x, y: it.y });
    }
  }
  const foundSet = !mini && o.discovered ? new Set(o.discovered) : null;
  for (const it of drawList) {
    const selected = it.p.id === o.selectedId;
    const hovered = it.p.id === o.hoverId;
    const found = foundSet ? foundSet.has(it.p.id) : null;
    drawMarker(ctx, it.p, it.x, it.y, markerRadius(it.p), selected, hovered, mini, zoom, found);
  }

  // ---- labels with collision avoidance (bridge labels painted above markers so pins never clip text) ----
  const markerRects = drawList.map((it) => {
    const mr = markerRadius(it.p) + (mini ? 1 : 2);
    const topPad = !mini && it.p.kind === 'landmark' && it.p.major ? mr * 2.4 : mr;
    return { x: it.x - mr, y: it.y - topPad, w: mr * 2, h: topPad + mr };
  });
  const placedLabels: { x: number; y: number; w: number; h: number }[] = [...markerRects];
  if (pendingBridgeLabels.length > 0) {
    drawCrossingLabels(ctx, pendingBridgeLabels, mini, width, height, placedLabels);
  }
  if (!mini) {
    const compact = width < 460;
    const placed = placedLabels;
    const overlaps = (r: { x: number; y: number; w: number; h: number }): boolean =>
      placed.some((q) => r.x < q.x + q.w + 3 && r.x + r.w + 3 > q.x && r.y < q.y + q.h + 3 && r.y + r.h + 3 > q.y);
    const labels = visible
      .filter((it) => {
        if (it.p.id === o.selectedId || it.p.id === o.hoverId) return true;
        if (it.p.kind === 'bridge') return filter === 'bridge';
        if (it.p.kind === 'street') return filter === 'street' || (!compact && zoom >= 1.35);
        if (compact) return it.p.major || (zoom >= 1.6 && labelPriority(it.p) >= 85);
        if (labelPriority(it.p) >= 75) return true;
        if (it.p.major) return true;
        return zoom >= 1.8 && (it.p.kind === 'food' || it.p.kind === 'fishing' || it.p.kind === 'riddle');
      })
      .sort((a, b) => {
        const selA = a.p.id === o.selectedId || a.p.id === o.hoverId ? 1000 : 0;
        const selB = b.p.id === o.selectedId || b.p.id === o.hoverId ? 1000 : 0;
        return (selB + labelPriority(b.p)) - (selA + labelPriority(a.p));
      });
    ctx.font = '700 11.5px -apple-system, "PingFang SC", "Hiragino Sans GB", sans-serif';
    ctx.textBaseline = 'middle';
    for (const it of labels) {
      const text = it.p.name;
      const tw = ctx.measureText(text).width;
      const w = Math.ceil(tw) + 16;
      const h = 21;
      const r = markerRadius(it.p) + 4;
      const cy = it.p.kind === 'landmark' && it.p.major ? it.y - r * 1.15 : it.y;
      const offsets: [number, number][] = [
        [r + 6, -h / 2],
        [-w - r - 6, -h / 2],
        [-w / 2, -r - h - 10],
        [-w / 2, r + 6],
      ];
      let chosen: { x: number; y: number; w: number; h: number } | null = null;
      for (const [ox, oy] of offsets) {
        const rect = { x: it.x + ox, y: cy + oy, w, h };
        if (rect.x < 6 || rect.y < 6 || rect.x + rect.w > width - 6 || rect.y + rect.h > height - 6) continue;
        if (overlaps(rect)) continue;
        chosen = rect;
        break;
      }
      if (!chosen) continue;
      placed.push(chosen);
      const selected = it.p.id === o.selectedId;
      const hovered = it.p.id === o.hoverId;
      ctx.save();
      ctx.shadowColor = 'rgba(22, 24, 28, .16)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 1;
      roundRect(ctx, chosen.x, chosen.y, chosen.w, chosen.h, 7);
      ctx.fillStyle = selected ? '#16181c' : hovered ? '#fffdf8' : 'rgba(255, 253, 248, .94)';
      ctx.fill();
      ctx.restore();
      roundRect(ctx, chosen.x, chosen.y, chosen.w, chosen.h, 7);
      ctx.strokeStyle = selected ? '#16181c' : 'rgba(22, 24, 28, .14)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = selected ? '#f2c14e' : '#252a31';
      ctx.textAlign = 'left';
      ctx.fillText(text, chosen.x + 8, chosen.y + chosen.h / 2 + 0.5);
    }
  }

  // ---- dynamic overlay: waypoint route/marker + player cone/marker ----
  if (!o.baseOnly) paintCityMapOverlay(ctx, tf, mini, width, height, o.player, o.waypoint, o.route);

  // ---- chrome: north compass, properly sized scale bar, attribution ----
  if (!mini) {
    // north rose
    const nx = width - 26;
    const ny = 26;
    ctx.save();
    ctx.shadowColor = 'rgba(22, 24, 28, .12)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 1;
    ctx.beginPath();
    ctx.arc(nx, ny, 16, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 253, 248, .94)';
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(22, 24, 28, .16)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(nx, ny - 10);
    ctx.lineTo(nx + 4.2, ny + 1.5);
    ctx.lineTo(nx, ny - 1.5);
    ctx.lineTo(nx - 4.2, ny + 1.5);
    ctx.closePath();
    ctx.fillStyle = '#c8402e';
    ctx.fill();
    ctx.fillStyle = '#16181c';
    ctx.font = '700 8.5px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 7.5);

    // scale bar (pill width includes the measured label so text never overflows)
    const targetPx = Math.min(120, Math.max(64, width * 0.14));
    const meters = [100, 200, 250, 500, 1000, 2000, 2500].find((m) => m * tf.scale >= targetPx * 0.75) ?? 2000;
    const barPx = meters * tf.scale;
    const label = meters >= 1000 ? `${meters / 1000} km` : `${meters} m`;
    ctx.font = '700 9.5px ui-monospace, Menlo, monospace';
    const labelW = Math.ceil(ctx.measureText(label).width);
    const bx = 16;
    const by = height - 18;
    const pillW = barPx + 10 + labelW + 14;
    ctx.save();
    ctx.shadowColor = 'rgba(22, 24, 28, .1)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 1;
    roundRect(ctx, bx - 7, by - 16, pillW, 24, 7);
    ctx.fillStyle = 'rgba(255, 253, 248, .9)';
    ctx.fill();
    ctx.restore();
    roundRect(ctx, bx - 7, by - 16, pillW, 24, 7);
    ctx.strokeStyle = 'rgba(22, 24, 28, .14)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.strokeStyle = '#252a31';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(bx, by - 8); ctx.lineTo(bx, by);
    ctx.lineTo(bx + barPx, by); ctx.lineTo(bx + barPx, by - 8);
    ctx.moveTo(bx, by - 4); ctx.lineTo(bx + barPx, by - 4);
    ctx.stroke();
    ctx.fillStyle = '#252a31';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + barPx + 9, by - 4);

    // attribution
    ctx.fillStyle = 'rgba(98, 95, 86, .72)';
    ctx.font = '600 9px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    const creditLines = attributionMapLines(o.content);
    const creditStep = 11;
    creditLines.forEach((line, i) => {
      ctx.fillText(line, width - 10, height - 7 - (creditLines.length - 1 - i) * creditStep);
    });
  }

  return tf;
}
