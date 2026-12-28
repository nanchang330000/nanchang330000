import type { ContentPack, Manifest } from './contentTypes';
import { canStand, circleOverlaps, inWater, isNearRoad, onCrossing, spanX, spanZ, type Collider } from './worldMath';
import { landmarkApproach, landmarkColliders, propColliders } from './collision';

export type MapFilter = 'all' | 'landmark' | 'street' | 'food' | 'metro' | 'market' | 'cruise' | 'fishing' | 'riddle' | 'bridge';
export type MapPoiKind = Exclude<MapFilter, 'all'>;

export interface MapPoi {
  id: string;
  name: string;
  kind: MapPoiKind;
  kindLabel: string;
  x: number;
  z: number;
  desc: string;
  major: boolean;
}

export const MAP_FILTERS: { id: MapFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'landmark', label: '地标' },
  { id: 'street', label: '街区' },
  { id: 'food', label: '美食' },
  { id: 'metro', label: '地铁' },
  { id: 'market', label: '夜市' },
  { id: 'cruise', label: '游船' },
  { id: 'fishing', label: '夜钓' },
  { id: 'riddle', label: '灯谜' },
  { id: 'bridge', label: '过江通道' },
];

export const POI_STYLE: Record<MapPoiKind, { color: string; label: string; glyph: string }> = {
  landmark: { color: '#0f7a6a', label: '地标', glyph: '阁' },
  street: { color: '#c8402e', label: '街区', glyph: '街' },
  food: { color: '#b07d22', label: '美食', glyph: '食' },
  metro: { color: '#2f62c9', label: '地铁', glyph: 'M' },
  market: { color: '#8a4b1f', label: '夜市', glyph: '市' },
  cruise: { color: '#1f7a9a', label: '游船', glyph: '船' },
  fishing: { color: '#2d7a6a', label: '夜钓', glyph: '钓' },
  riddle: { color: '#a83a5a', label: '灯谜', glyph: '谜' },
  bridge: { color: '#8c1f14', label: '过江通道', glyph: '桥' },
};

const LANDMARK_GLYPHS: Record<string, string> = {
  lm_tengwangge: '阁',
  lm_qiushui_square: '泉',
  lm_bayi_square: '塔',
  lm_bayi_memorial: '馆',
  lm_nc_star: '星',
  lm_wanshougong: '宫',
  lm_shengjinta: '塔',
  lm_greenland_303: '塔',
  lm_jx_museum: '博',
  lm_jx_art_museum: '美',
  lm_youmin_temple: '寺',
  lm_zhongshan_arcade: '楼',
};

/** Append “站” only when the raw station name does not already end with it. */
export function stationDisplayName(name: string): string {
  return name.endsWith('站') ? name : `${name}站`;
}

export function poiGlyph(p: MapPoi): string {
  if (p.kind === 'landmark') return LANDMARK_GLYPHS[p.id] ?? p.name.slice(0, 1);
  return POI_STYLE[p.kind].glyph;
}

export function collectMapPois(content: ContentPack, filter: MapFilter = 'all', manifest?: Manifest): MapPoi[] {
  const out: MapPoi[] = [];
  const want = (k: MapPoiKind): boolean => filter === 'all' || filter === k;
  if (want('landmark')) {
    for (const l of content.landmarks) {
      out.push({
        id: l.id, name: l.name, kind: 'landmark', kindLabel: '地标',
        x: l.pos.x, z: l.pos.z, desc: l.poi_text, major: l.level === 'L2',
      });
    }
  }
  if (want('street')) {
    for (const s of content.streets) {
      out.push({
        id: s.id, name: s.name, kind: 'street', kindLabel: '街区',
        x: s.pos.x, z: s.pos.z, desc: s.intro, major: true,
      });
    }
  }
  if (want('food')) {
    for (const f of content.foods) {
      out.push({
        id: f.id, name: f.name, kind: 'food', kindLabel: '美食',
        x: f.pos.x, z: f.pos.z, desc: f.intro, major: false,
      });
    }
    for (const s of content.early_stalls ?? []) {
      out.push({
        id: s.id, name: s.name, kind: 'food', kindLabel: '过早摊',
        x: s.pos.x, z: s.pos.z, desc: '街边过早摊，靠近可开始过早摊小游戏。', major: false,
      });
    }
  }
  if (want('metro')) {
    for (const s of content.metro.stations) {
      out.push({
        id: s.id, name: stationDisplayName(s.name), kind: 'metro', kindLabel: '地铁',
        x: s.pos.x, z: s.pos.z, desc: s.intro, major: false,
      });
    }
  }
  if (want('market')) {
    for (const m of content.night_markets ?? []) {
      out.push({
        id: m.id, name: m.name, kind: 'market', kindLabel: '夜市',
        x: m.pos.x, z: m.pos.z, desc: m.intro, major: true,
      });
    }
  }
  if (want('cruise')) {
    for (const cr of content.cruises ?? []) {
      for (const d of cr.docks) {
        out.push({
          id: d.id, name: d.name, kind: 'cruise', kindLabel: '游船',
          x: d.pos.x, z: d.pos.z, desc: `${cr.name} · ${cr.intro}`, major: true,
        });
      }
    }
  }
  if (want('fishing')) {
    for (const s of content.fishing_spots ?? []) {
      out.push({
        id: s.id, name: s.name, kind: 'fishing', kindLabel: '夜钓',
        x: s.pos.x, z: s.pos.z, desc: s.intro, major: false,
      });
    }
  }
  if (want('riddle')) {
    for (const s of content.riddle_spots ?? []) {
      out.push({
        id: s.id, name: s.name, kind: 'riddle', kindLabel: '灯谜',
        x: s.pos.x, z: s.pos.z, desc: s.intro, major: false,
      });
    }
  }
  if (want('bridge')) {
    const bridges = manifest?.bridges?.length
      ? manifest.bridges.map((b) => ({ id: b.id, name: b.name, x1: b.x1, z1: b.z1, x2: b.x2, z2: b.z2, kind: b.kind }))
      : content.crossings.map((c) => ({ id: c.id, name: c.name, x1: c.trigger.x1, z1: c.trigger.z1, x2: c.trigger.x2, z2: c.trigger.z2, kind: c.kind }));
    for (const b of bridges) {
      out.push({
        id: b.id, name: b.name, kind: 'bridge', kindLabel: '过江通道',
        x: (b.x1 + b.x2) / 2, z: (b.z1 + b.z2) / 2,
        desc: b.kind === 'tunnel' || b.name.includes('隧道') ? '过江隧道，经过即可盖印章。' : '跨赣江大桥，经过即可盖印章。',
        major: false,
      });
    }
  }
  return out;
}

export function distanceTo(x: number, z: number, player: { x: number; z: number }): number {
  return Math.hypot(x - player.x, z - player.z);
}

export function sortPoisByDistance(pois: MapPoi[], player: { x: number; z: number }): MapPoi[] {
  return [...pois].sort((a, b) => distanceTo(a.x, a.z, player) - distanceTo(b.x, b.z, player));
}

export function formatDistance(meters: number): string {
  if (meters < 995) return `${Math.max(1, Math.round(meters / 10) * 10)} m`;
  const km = meters / 1000;
  return `${km >= 10 ? km.toFixed(0) : km.toFixed(1)} km`;
}

export interface MapTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  sx(x: number): number;
  sy(z: number): number;
  wx(px: number): number;
  wz(py: number): number;
}

export function clampMapCenter(
  cx: number, cz: number, spanXm: number, spanZm: number,
  zoom: number, width: number, height: number, pad: number,
): { x: number; z: number } {
  const fit = Math.min((width - 2 * pad) / spanXm, (height - 2 * pad) / spanZm);
  const scale = Math.max(fit * zoom, 1e-6);
  const halfW = (width - 2 * pad) / (2 * scale);
  const halfH = (height - 2 * pad) / (2 * scale);
  const clampAxis = (v: number, span: number, half: number): number => {
    if (half * 2 >= span) return span / 2;
    return Math.max(half, Math.min(span - half, v));
  };
  return { x: clampAxis(cx, spanXm, halfW), z: clampAxis(cz, spanZm, halfH) };
}

export function createMapTransform(
  manifest: Manifest, width: number, height: number,
  zoom: number, center: { x: number; z: number }, pad: number,
): MapTransform {
  const sxm = spanX(manifest);
  const szm = spanZ(manifest);
  const fit = Math.min((width - 2 * pad) / sxm, (height - 2 * pad) / szm);
  const scale = Math.max(fit * zoom, 1e-6);
  const c = clampMapCenter(center.x, center.z, sxm, szm, zoom, width, height, pad);
  const offsetX = width / 2 - c.x * scale;
  const offsetY = height / 2 - c.z * scale;
  return {
    scale, offsetX, offsetY,
    sx: (x) => offsetX + x * scale,
    sy: (z) => offsetY + z * scale,
    wx: (px) => (px - offsetX) / scale,
    wz: (py) => (py - offsetY) / scale,
  };
}

export function hitTestPoi(
  pois: MapPoi[], px: number, py: number, tf: MapTransform, threshold = 15,
): MapPoi | null {
  let best: MapPoi | null = null;
  let bestD = threshold * threshold;
  for (const p of pois) {
    const dx = tf.sx(p.x) - px;
    const dy = tf.sy(p.z) - py;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestD) { bestD = d2; best = p; }
  }
  return best;
}

export function labelPriority(p: Pick<MapPoi, 'kind' | 'major'>): number {
  switch (p.kind) {
    case 'landmark': return p.major ? 100 : 60;
    case 'street': return 85;
    case 'market': return 80;
    case 'cruise': return 75;
    case 'fishing': return 72;
    case 'riddle': return 74;
    case 'bridge': return 65;
    case 'metro': return 45;
    default: return 35;
  }
}

export interface TeleportTargetOptions {
  manifest: Manifest;
  content: ContentPack;
  player?: { x: number; z: number };
  extraColliders?: Collider[];
  isBlocked?: (x: number, z: number, r: number) => boolean;
}

const TELEPORT_RADII = [0, 12, 20, 30, 45, 65, 90, 120, 160, 200, 260, 340];
const TELEPORT_RING_STEPS = 24;
const TELEPORT_CLEARANCE_R = 1.2;
const EARLY_STALL_INTERACT_RADIUS = 7;

export function resolveTeleportTarget(poi: MapPoi, opts: TeleportTargetOptions): { x: number; z: number } {
  const { manifest, content, player, extraColliders, isBlocked } = opts;
  const props = propColliders(content);
  const bridges = manifest.bridges.length
    ? manifest.bridges
    : content.crossings.map((c) => ({
      id: c.id, name: c.name, kind: c.kind, stamp_id: c.stamp_id,
      x1: c.trigger.x1, z1: c.trigger.z1, x2: c.trigger.x2, z2: c.trigger.z2, half_width: c.trigger.half_width,
    }));

  const staticNear: Collider[] = [...props, ...(extraColliders ?? [])];
  for (const lm of content.landmarks) {
    staticNear.push(...landmarkColliders(lm.id, lm.pos.x, lm.pos.z).filter((c) => !c.camera_only));
  }

  const anchors: { x: number; z: number }[] = [];
  const approachOffsets: { x: number; z: number }[] = [];
  if (poi.kind === 'bridge') {
    const b = bridges.find((br) => br.id === poi.id);
    const ends = b ? [{ x: b.x1, z: b.z1 }, { x: b.x2, z: b.z2 }] : [];
    if (player) ends.sort((p, q) => Math.hypot(p.x - player.x, p.z - player.z) - Math.hypot(q.x - player.x, q.z - player.z));
    anchors.push(...ends);
  } else if (poi.kind === 'landmark') {
    const ap = landmarkApproach(poi.id, poi.x, poi.z);
    if (ap) {
      const dx = ap.x - poi.x;
      const dz = ap.z - poi.z;
      const len = Math.hypot(dx, dz);
      if (len > 0.5) {
        for (const viewDist of [70, 85, 55]) {
          approachOffsets.push({ x: poi.x + (dx / len) * viewDist, z: poi.z + (dz / len) * viewDist });
        }
      }
      anchors.push(ap);
    }
  }
  anchors.push(...approachOffsets);
  anchors.push({ x: poi.x, z: poi.z });

  const landOk = (x: number, z: number, roadMargin: number): boolean => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    if (!canStand(x, z, manifest)) return false;
    if (inWater(x, z, manifest)) return false;
    if (onCrossing(x, z, manifest)) return false;
    if (roadMargin > 0 && isNearRoad(x, z, manifest, roadMargin)) return false;
    if (circleOverlaps(x, z, TELEPORT_CLEARANCE_R, staticNear, 0.13)) return false;
    if (isBlocked?.(x, z, TELEPORT_CLEARANCE_R)) return false;
    return true;
  };
  const round = (p: { x: number; z: number }) => ({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 });
  const preferNear = content.early_stalls?.some((s) => s.id === poi.id) ?? false;
  const radii = preferNear ? [4, 6, 8, 10, ...TELEPORT_RADII] : TELEPORT_RADII;
  const inReach = (x: number, z: number): boolean =>
    !preferNear || Math.hypot(x - poi.x, z - poi.z) <= EARLY_STALL_INTERACT_RADIUS;

  for (const a of approachOffsets) {
    if (landOk(a.x, a.z, 1.5)) return round(a);
  }

  for (const roadMargin of [1.5, 0]) {
    for (const a of anchors) {
      for (const r of radii) {
        for (let i = 0; i < TELEPORT_RING_STEPS; i++) {
          const ang = (i * 2 * Math.PI) / TELEPORT_RING_STEPS;
          const x = a.x + Math.cos(ang) * r;
          const z = a.z + Math.sin(ang) * r;
          if (inReach(x, z) && landOk(x, z, roadMargin)) return round({ x, z });
        }
      }
    }
  }
  return round(anchors[0]);
}
