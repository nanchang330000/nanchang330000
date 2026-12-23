import type { ContentPack, Manifest } from './contentTypes';
import { spanX, spanZ } from './worldMath';
import {
  collectMapPois, createMapTransform, labelPriority, POI_STYLE, poiGlyph,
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
  center?: { x: number; z: number };
  pad?: number;
  mini?: boolean;
  player?: { x: number; z: number; yaw: number } | null;
  waypoint?: { x: number; z: number; name?: string } | null;
  selectedId?: string | null;
  hoverId?: string | null;
  /** Journal spot ids already recorded; when present, undiscovered markers dim and discovered ones get a gold dot. */
  discovered?: readonly string[];
  dpr?: number;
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

function drawMarker(
  ctx: CanvasRenderingContext2D, poi: MapPoi, px: number, py: number, radius: number,
  selected: boolean, hovered: boolean, mini: boolean, found: boolean | null,
): void {
  const style = POI_STYLE[poi.kind];
  const r = radius + (selected ? 2.5 : hovered ? 1.5 : 0);
  // `found === null` means the caller does not track discoveries: draw everything at full strength.
  const dim = found === false && !selected && !hovered;
  if (dim) {
    ctx.save();
    ctx.globalAlpha = 0.5;
  }
  if (!mini) {
    ctx.save();
    ctx.shadowColor = selected ? 'rgba(22, 24, 28, .32)' : 'rgba(22, 24, 28, .22)';
    ctx.shadowBlur = selected ? 10 : 6;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.arc(px, py, r + 2.4, 0, Math.PI * 2);
    ctx.fillStyle = '#fffdf8';
    ctx.fill();
    ctx.restore();
  } else {
    ctx.beginPath();
    ctx.arc(px, py, r + 1.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 253, 248, .92)';
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(px, py, r, 0, Math.PI * 2);
  ctx.fillStyle = style.color;
  ctx.fill();
  if (!mini && r >= 7.4) {
    ctx.fillStyle = '#fffdf8';
    ctx.font = `700 ${Math.round(r * 0.98)}px -apple-system, "PingFang SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(poiGlyph(poi), px, py + 0.5);
  }
  if (selected || hovered) {
    ctx.beginPath();
    ctx.arc(px, py, r + (selected ? 6 : 4.5), 0, Math.PI * 2);
    ctx.strokeStyle = selected ? '#16181c' : 'rgba(22, 24, 28, .55)';
    ctx.lineWidth = selected ? 2.4 : 1.6;
    ctx.stroke();
    if (selected) {
      ctx.beginPath();
      ctx.arc(px, py, r + 10, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(242, 193, 78, .65)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
  if (!mini && found === true) {
    // collector dot: bottom-right of the marker, never dimmed
    ctx.beginPath();
    ctx.arc(px + r * 0.74 + 1.2, py + r * 0.74 + 1.2, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#f2c14e';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#fffdf8';
    ctx.stroke();
  }
  if (dim) ctx.restore();
}

/** Draw the Nanchang city map on a 2D canvas; returns the world<->screen transform used. */
export function drawCityMap(o: MapRenderOptions): MapTransform {
  const { ctx, width, height, manifest, content, mini = false } = o;
  const filter = o.filter ?? 'all';
  const zoom = o.zoom ?? 1;
  const pad = o.pad ?? (mini ? 0 : 14);
  const center = o.center ?? { x: 0, z: 0 };
  const dpr = o.dpr ?? 1;
  const sxm = spanX(manifest);
  const szm = spanZ(manifest);
  const centerPoint = (center.x === 0 && center.z === 0) ? { x: sxm / 2, z: szm / 2 } : center;
  const tf = createMapTransform(manifest, width, height, zoom, centerPoint, pad);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#f4efe3';
  ctx.fillRect(0, 0, width, height);
  if (!mini) {
    const glow = ctx.createRadialGradient(width * 0.22, height * 0.18, 20, width * 0.22, height * 0.18, width * 0.8);
    glow.addColorStop(0, 'rgba(242, 193, 78, .1)');
    glow.addColorStop(1, 'rgba(242, 193, 78, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }

  // ---- water ----
  const drawPoly = (poly: number[][], fill: string, stroke: string, lw: number): void => {
    ctx.beginPath();
    poly.forEach(([x, z], i) => {
      const px = tf.sx(x);
      const py = tf.sy(z);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  };
  // lakes first so overlapping water inside the river blends into one surface
  for (const lake of manifest.water.lakes) {
    drawPoly(lake.polygon, '#b6d8e7', '#8ebad0', mini ? 0.4 : 0.8);
  }
  for (const poly of manifest.water.river.polygons) {
    drawPoly(poly, '#b6d8e7', '#8ebad0', mini ? 0.5 : 1);
  }
  if (!mini) {
    const rp = riverLabelPoint(manifest.water.river.polygons);
    if (rp) {
      const lx = tf.sx(rp.x);
      const ly = tf.sy(rp.z);
      if (lx > -20 && lx < width + 20 && ly > -40 && ly < height + 40) {
        ctx.save();
        ctx.font = '600 15px "Songti SC", "STSong", "Noto Serif SC", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(31, 86, 110, .5)';
        ctx.fillText('赣', lx, ly - 12);
        ctx.fillText('江', lx, ly + 12);
        ctx.restore();
      }
    }
  }

  // ---- roads: casing then surface ----
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const roads = manifest.roads.filter((r) => !r.crossing_id && r.class !== 'tunnel');
  const lane = (road: Manifest['roads'][number]): number => {
    const arterial = road.class !== 'local';
    const base = road.width * tf.scale * 1.25;
    return arterial ? Math.min(14, Math.max(1.7, base)) : Math.min(9, Math.max(0.9, base));
  };
  for (const road of roads) strokeRoad(ctx, road, tf, lane(road) + (mini ? 0.8 : 1.5), '#d5c9b4');
  for (const road of roads) {
    if (road.class === 'local') strokeRoad(ctx, road, tf, lane(road), '#f0eadc');
  }
  for (const road of roads) {
    if (road.class !== 'local') strokeRoad(ctx, road, tf, lane(road), '#e7dcc6');
  }
  ctx.save();
  ctx.setLineDash([5, 4]);
  for (const road of manifest.roads) {
    if (road.crossing_id || road.class !== 'tunnel') continue;
    strokeRoad(ctx, road, tf, Math.max(1.4, road.width * tf.scale * 0.8), '#b7aa93');
  }
  ctx.restore();

  // ---- crossing bridges / tunnel ----
  for (const br of manifest.bridges) {
    const isTunnel = br.kind === 'tunnel' || br.name.includes('隧道');
    const x1 = tf.sx(br.x1);
    const y1 = tf.sy(br.z1);
    const x2 = tf.sx(br.x2);
    const y2 = tf.sy(br.z2);
    const w = Math.min(9, Math.max(mini ? 1.8 : 2.6, br.half_width * 2 * tf.scale * 0.85));
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.lineWidth = w + (mini ? 1.4 : 2.6);
    ctx.strokeStyle = '#fffdf8';
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.lineWidth = w;
    ctx.strokeStyle = isTunnel ? '#2f62c9' : '#c8402e';
    if (isTunnel) ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // ---- POIs ----
  const pois = collectMapPois(content, filter, manifest);
  const visible = pois
    .map((p) => ({ p, x: tf.sx(p.x), y: tf.sy(p.z) }))
    .filter((it) => it.x > -26 && it.x < width + 26 && it.y > -26 && it.y < height + 26);

  const markerRadius = (p: MapPoi): number => {
    if (mini) {
      if (p.kind === 'bridge') return 0;
      if (p.kind === 'landmark') return p.major ? 2.9 : 2.1;
      if (p.kind === 'market' || p.kind === 'cruise' || p.kind === 'fishing' || p.kind === 'riddle' || p.kind === 'street') return 2.2;
      if (p.kind === 'metro') return 1.8;
      return 1.4;
    }
    if (p.kind === 'landmark') return p.major ? 9.5 : 7.2;
    if (p.kind === 'street') return 8.6;
    if (p.kind === 'market' || p.kind === 'cruise' || p.kind === 'fishing' || p.kind === 'riddle') return 8.2;
    if (p.kind === 'bridge') return 7.2;
    if (p.kind === 'metro') return 6.2;
    return 5.4;
  };

  const drawList = visible
    .filter((it) => {
      if (it.p.kind !== 'bridge') return true;
      return filter === 'bridge' || it.p.id === o.selectedId || it.p.id === o.hoverId;
    })
    .sort((a, b) => Number(a.p.major) - Number(b.p.major) || labelPriority(a.p) - labelPriority(b.p));
  const foundSet = !mini && o.discovered ? new Set(o.discovered) : null;
  for (const it of drawList) {
    const selected = it.p.id === o.selectedId;
    const hovered = it.p.id === o.hoverId;
    const found = foundSet ? foundSet.has(it.p.id) : null;
    drawMarker(ctx, it.p, it.x, it.y, markerRadius(it.p), selected, hovered, mini, found);
  }

  // ---- labels with collision avoidance ----
  if (!mini) {
    const compact = width < 460;
    const placed: { x: number; y: number; w: number; h: number }[] = drawList.map((it) => {
      const mr = markerRadius(it.p) + 2;
      return { x: it.x - mr, y: it.y - mr, w: mr * 2, h: mr * 2 };
    });
    const overlaps = (r: { x: number; y: number; w: number; h: number }): boolean =>
      placed.some((q) => r.x < q.x + q.w + 2 && r.x + r.w + 2 > q.x && r.y < q.y + q.h + 2 && r.y + r.h + 2 > q.y);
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
      const r = markerRadius(it.p) + 3;
      const offsets: [number, number][] = [
        [r + 6, -h / 2],
        [-w - r - 6, -h / 2],
        [-w / 2, -r - h - 5],
        [-w / 2, r + 5],
      ];
      let chosen: { x: number; y: number; w: number; h: number } | null = null;
      for (const [ox, oy] of offsets) {
        const rect = { x: it.x + ox, y: it.y + oy, w, h };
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
      ctx.fillStyle = selected ? '#16181c' : hovered ? '#fffdf8' : 'rgba(255, 253, 248, .92)';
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

  // ---- waypoint route ----
  if (o.waypoint) {
    const wx = tf.sx(o.waypoint.x);
    const wy = tf.sy(o.waypoint.z);
    if (o.player) {
      const px = tf.sx(o.player.x);
      const py = tf.sy(o.player.z);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(wx, wy);
      ctx.lineWidth = mini ? 2 : 3.6;
      ctx.strokeStyle = 'rgba(255, 253, 248, .9)';
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(wx, wy);
      ctx.lineWidth = mini ? 1.2 : 1.9;
      ctx.strokeStyle = '#c8402e';
      ctx.stroke();
      ctx.restore();
    }
    const d = mini ? 4 : 5.5;
    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#c8402e';
    ctx.strokeStyle = '#fffdf8';
    ctx.lineWidth = mini ? 1.2 : 1.8;
    ctx.fillRect(-d, -d, d * 2, d * 2);
    ctx.strokeRect(-d, -d, d * 2, d * 2);
    ctx.restore();
    if (!mini && o.waypoint.name) {
      ctx.font = '700 11px -apple-system, "PingFang SC", sans-serif';
      const text = `带路 · ${o.waypoint.name}`;
      const w = Math.ceil(ctx.measureText(text).width) + 16;
      const x = Math.max(6, Math.min(width - w - 6, wx - w / 2));
      const y = Math.max(6, wy - 34);
      roundRect(ctx, x, y, w, 21, 7);
      ctx.fillStyle = '#c8402e';
      ctx.fill();
      ctx.fillStyle = '#fff8ef';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + 8, y + 11);
    }
  }

  // ---- player ----
  if (o.player) {
    const px = tf.sx(o.player.x);
    const py = tf.sy(o.player.z);
    const big = mini ? 7 : 11;
    ctx.beginPath();
    ctx.arc(px, py, big * 2.1, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(242, 193, 78, .24)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px, py, big * 1.45, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(242, 193, 78, .7)';
    ctx.lineWidth = mini ? 1 : 1.4;
    ctx.stroke();
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI - o.player.yaw);
    ctx.beginPath();
    ctx.moveTo(0, -big);
    ctx.lineTo(big * 0.68, big * 0.72);
    ctx.lineTo(0, big * 0.36);
    ctx.lineTo(-big * 0.68, big * 0.72);
    ctx.closePath();
    ctx.fillStyle = '#16181c';
    ctx.fill();
    ctx.strokeStyle = '#f2c14e';
    ctx.lineWidth = mini ? 1.2 : 1.6;
    ctx.stroke();
    ctx.restore();
  }

  // ---- chrome: north arrow, scale bar, attribution ----
  if (!mini) {
    // north
    const nx = width - 26;
    const ny = 26;
    ctx.beginPath();
    ctx.arc(nx, ny, 15, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 253, 248, .9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(22, 24, 28, .14)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(nx, ny - 9);
    ctx.lineTo(nx + 4, ny + 1);
    ctx.lineTo(nx, ny - 1.5);
    ctx.lineTo(nx - 4, ny + 1);
    ctx.closePath();
    ctx.fillStyle = '#c8402e';
    ctx.fill();
    ctx.fillStyle = '#16181c';
    ctx.font = '700 8px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 7);

    // scale bar
    const targetPx = Math.min(120, Math.max(64, width * 0.14));
    const meters = [100, 200, 250, 500, 1000, 2000, 2500].find((m) => m * tf.scale >= targetPx * 0.75) ?? 2000;
    const barPx = meters * tf.scale;
    const bx = 16;
    const by = height - 18;
    ctx.fillStyle = 'rgba(255, 253, 248, .8)';
    roundRect(ctx, bx - 7, by - 17, barPx + 14, 26, 7);
    ctx.fill();
    ctx.strokeStyle = 'rgba(22, 24, 28, .14)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.strokeStyle = '#252a31';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx, by - 8); ctx.lineTo(bx, by);
    ctx.lineTo(bx + barPx, by); ctx.lineTo(bx + barPx, by - 8);
    ctx.moveTo(bx, by - 4); ctx.lineTo(bx + barPx, by - 4);
    ctx.stroke();
    ctx.fillStyle = '#252a31';
    ctx.font = '700 9.5px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(meters >= 1000 ? `${meters / 1000} km` : `${meters} m`, bx + barPx + 10, by - 4);

    // attribution
    ctx.fillStyle = 'rgba(98, 95, 86, .72)';
    ctx.font = '600 9.5px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('© OpenStreetMap · 8.8 × 7.2 km', width - 10, height - 7);
  }

  return tf;
}
