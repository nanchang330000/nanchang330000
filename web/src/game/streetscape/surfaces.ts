import * as THREE from 'three';
import type { Manifest, Road } from '../contentTypes';
import { type BoxCollider, inWater } from '../worldMath';
import { frameAt, junctionArms, junctionNodeKey, roadNetwork, type RoadEdge, type RoadFrame, type RoadNetwork } from '../roadNetwork';
import { isElevatedRoad } from '../viaducts';
import { createSidewalkTexture } from './textures';
import {
  type CarriagewayIndex,
  getCarriagewayIndex,
  type LaneLayout,
  mergeSkipRanges,
  pushColoredQuad,
  pushDashed,
  pushFramedQuad,
  pushSolidLine,
  pushUpTri,
  roadLaneLayout,
  subtractRanges,
} from './geometry';

const MARK_WHITE: [number, number, number] = [0.95, 0.93, 0.87];
const MARK_YELLOW: [number, number, number] = [0.97, 0.79, 0.25];

/**
 * Straight road ribbons per class, each merged into one geometry with UVs for
 * the asphalt texture. Winding faces up so the road is visible from above.
 */
export function buildRoadRibbons(manifest: Manifest): Partial<Record<'arterial' | 'local' | 'bridge' | 'tunnel', THREE.BufferGeometry>> {
  const pos: Record<string, number[]> = {};
  const idx: Record<string, number[]> = {};
  const uv: Record<string, number[]> = {};
  const network = roadNetwork(manifest);
  for (const edge of network.edges) {
    // Underground tunnels are excluded so they do not paint surface asphalt over plazas/parks.
    // Elevated OSM bridge ways (layer >= 1) are drawn as raised decks in viaducts.ts.
    if (edge.road.crossing_id || edge.cls === 'tunnel' || isElevatedRoad(edge.road)) continue;
    const cls = edge.cls;
    if (!pos[cls]) { pos[cls] = []; idx[cls] = []; uv[cls] = []; }
    const frames = edge.frames;
    const hw = edge.halfWidth;
    const y = cls === 'bridge' ? SECTION.bridgeY : cls === 'local' ? SECTION.localRoadY : SECTION.roadY;
    for (let i = 0; i < frames.length - 1; i++) {
      pushFramedQuad(pos[cls], idx[cls], frames[i], frames[i + 1], -hw, hw, y, uv[cls], SECTION.roadUvScale);
    }
  }
  // asphalt discs under shared junctions close off any small gaps between meeting ribbons
  for (const j of network.junctions.values()) {
    let cls: 'arterial' | 'local' = 'local';
    for (const ri of j.roads) {
      if (manifest.roads[ri].class !== 'local') { cls = 'arterial'; break; }
    }
    if (!pos[cls]) { pos[cls] = []; idx[cls] = []; uv[cls] = []; }
    const radius = j.maxHalf + SECTION.junctionDiscPad;
    const seg = 12;
    const y = SECTION.junctionDiscY;
    for (let s = 0; s < seg; s++) {
      const a0 = (s / seg) * Math.PI * 2;
      const a1 = ((s + 1) / seg) * Math.PI * 2;
      const base = pos[cls].length / 3;
      const p0x = j.x + Math.cos(a0) * radius;
      const p0z = j.z + Math.sin(a0) * radius;
      const p1x = j.x + Math.cos(a1) * radius;
      const p1z = j.z + Math.sin(a1) * radius;
      pos[cls].push(j.x, y, j.z, p0x, y, p0z, p1x, y, p1z);
      uv[cls].push(j.x / 10, j.z / 10, p0x / 10, p0z / 10, p1x / 10, p1z / 10);
      pushUpTri(pos[cls], idx[cls], base, base + 1, base + 2);
    }
  }
  // Fill asphalt corner flares all the way to the curved kerb foot so oblique intersections
  // never expose bare ground between the straight road ribbons and the rounded kerb.
  for (const corner of collectJunctionCorners(manifest, network)) {
    const cls = corner.cls;
    if (!pos[cls]) { pos[cls] = []; idx[cls] = []; uv[cls] = []; }
    const y = cls === 'local' ? SECTION.localRoadY - 0.004 : SECTION.roadY - 0.004;
    const pts = corner.kOutPts;
    const [jx, jz] = corner.center;
    const [cx, cz] = corner.cIn;
    for (let s = 0; s < pts.length - 1; s++) {
      const p0 = pts[s];
      const p1 = pts[s + 1];
      const crossJ = (p0[0] - jx) * (p1[1] - jz) - (p0[1] - jz) * (p1[0] - jx);
      const ax = crossJ > 1e-4 ? jx : cx;
      const az = crossJ > 1e-4 ? jz : cz;
      const base = pos[cls].length / 3;
      pos[cls].push(ax, y, az, p0[0], y, p0[1], p1[0], y, p1[1]);
      uv[cls].push(
        ax / SECTION.roadUvScale, az / SECTION.roadUvScale,
        p0[0] / SECTION.roadUvScale, p0[1] / SECTION.roadUvScale,
        p1[0] / SECTION.roadUvScale, p1[1] / SECTION.roadUvScale,
      );
      pushUpTri(pos[cls], idx[cls], base, base + 1, base + 2);
    }
  }

  const out: Partial<Record<'arterial' | 'local' | 'bridge' | 'tunnel', THREE.BufferGeometry>> = {};
  for (const cls of Object.keys(pos) as ('arterial' | 'local' | 'bridge' | 'tunnel')[]) {
    if (idx[cls].length === 0) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos[cls], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv[cls], 2));
    geo.setIndex(idx[cls]);
    geo.computeVertexNormals();
    out[cls] = geo;
  }
  return out;
}

type MarkBuffer = { pos: number[]; col: number[]; idx: number[] };

interface SurfaceBuffers {
  swPos: number[]; swUv: number[]; swIdx: number[];
  kerbPos: number[]; kerbIdx: number[];
  curbColliders: BoxCollider[];
  mark: MarkBuffer;
}

/** Road cross-section shared by ribbons, sidewalks, kerbs and curb colliders (metres). */
const SECTION = {
  roadY: 0.048,
  localRoadY: 0.042,
  bridgeY: 0.066,
  junctionDiscY: 0.020,
  sidewalkInset: 0.02,
  sidewalkOffset: 2.6,
  sidewalkY: 0.118,
  kerbInnerInset: 0.02,
  kerbOuterInset: 0.22,
  kerbFaceFootY: 0.02,
  kerbTopY: 0.158,
  curbColliderOffset: 0.12,
  curbColliderDepth: 0.2,
  curbColliderHeight: 0.12,
  paintY: 0.094,
  lanePaintY: 0.100,
  crosswalkY: 0.106,
  apronY: 0.015,
  junctionDiscPad: 1.2,
  apronPad: 4.0,
  junctionDiscUvScale: 10,
  sidewalkUvScale: 3,
  roadUvScale: 10,
} as const;

/** Raised sidewalk strips, outer skirts and kerbs on both sides, clipped at junction breaks and crossing carriageways. */
function addSidewalks(
  manifest: Manifest,
  ri: number,
  frames: RoadFrame[],
  hw: number,
  kerbSkip: [number, number][],
  roadIdx: CarriagewayIndex,
  buf: SurfaceBuffers,
): void {
  const kIn = hw + SECTION.kerbInnerInset;
  const kOut = hw + SECTION.kerbOuterInset;
  const kMid = hw + SECTION.curbColliderOffset;
  const swInner = hw + SECTION.sidewalkInset;
  const swFullOuter = hw + SECTION.sidewalkOffset;
  const swWidths = [swFullOuter, hw + 1.4, hw + 0.7, kOut];

  const emitRun = (
    side: number,
    s0: number,
    s1: number,
    segStartS: number,
    segEndS: number,
    segIdx: number,
    outer: number,
  ): void => {
    if (s1 - s0 < 0.05) return;
    const f1 = frameAt(frames, s0);
    const f2 = frameAt(frames, s1);
    const segDx = f2.x - f1.x;
    const segDz = f2.z - f1.z;
    const segLen = Math.hypot(segDx, segDz);
    if (segLen < 0.05) return;
    const ux = segDx / segLen;
    const uz = segDz / segLen;
    const keepFrames = f1.tx * ux + f1.tz * uz > 0.15
      && f2.tx * ux + f2.tz * uz > 0.15
      && Math.hypot(f1.nx, f1.nz) > 0.5
      && Math.hypot(f2.nx, f2.nz) > 0.5;
    const n1x = keepFrames ? f1.nx : -uz;
    const n1z = keepFrames ? f1.nz : ux;
    const n2x = keepFrames ? f2.nx : -uz;
    const n2z = keepFrames ? f2.nz : ux;
    const latLow = side > 0 ? swInner : -outer;
    const latHigh = side > 0 ? outer : -swInner;
    const kLow = side > 0 ? kIn : -kOut;
    const kHigh = side > 0 ? kOut : -kIn;
    if (outer > kOut + 0.05) {
      pushFramedQuad(buf.swPos, buf.swIdx, f1, f2, latLow, latHigh, SECTION.sidewalkY, buf.swUv, SECTION.sidewalkUvScale);
      // outer sidewalk vertical skirt embedded below ground (-0.15) so raised slabs never hover
      const oLat = side * outer;
      const oa = buf.swPos.length / 3;
      buf.swPos.push(
        f1.x + n1x * oLat, -0.15, f1.z + n1z * oLat,
        f1.x + n1x * oLat, SECTION.sidewalkY, f1.z + n1z * oLat,
        f2.x + n2x * oLat, -0.15, f2.z + n2z * oLat,
        f2.x + n2x * oLat, SECTION.sidewalkY, f2.z + n2z * oLat,
      );
      buf.swUv.push(0, s0 / 3, 0.04, s0 / 3, 0, s1 / 3, 0.04, s1 / 3);
      if (side > 0) buf.swIdx.push(oa, oa + 2, oa + 1, oa + 1, oa + 2, oa + 3);
      else buf.swIdx.push(oa, oa + 1, oa + 2, oa + 1, oa + 3, oa + 2);
    }
    // raised kerb top face
    pushFramedQuad(buf.kerbPos, buf.kerbIdx, f1, f2, kLow, kHigh, SECTION.kerbTopY);
    // road-facing vertical kerb face (wound outward toward the carriageway)
    const a = buf.kerbPos.length / 3;
    const lat = side * kIn;
    buf.kerbPos.push(
      f1.x + n1x * lat, SECTION.kerbFaceFootY, f1.z + n1z * lat,
      f1.x + n1x * lat, SECTION.kerbTopY, f1.z + n1z * lat,
      f2.x + n2x * lat, SECTION.kerbFaceFootY, f2.z + n2z * lat,
      f2.x + n2x * lat, SECTION.kerbTopY, f2.z + n2z * lat,
    );
    if (side > 0) buf.kerbIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    else buf.kerbIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    // sidewalk-facing vertical kerb face (closes the 4cm slit between kerb top and sidewalk)
    const b = buf.kerbPos.length / 3;
    const latOut = side * kOut;
    const kerbBackFootY = outer > kOut + 0.05 ? SECTION.sidewalkY : SECTION.kerbFaceFootY;
    buf.kerbPos.push(
      f1.x + n1x * latOut, kerbBackFootY, f1.z + n1z * latOut,
      f1.x + n1x * latOut, SECTION.kerbTopY, f1.z + n1z * latOut,
      f2.x + n2x * latOut, kerbBackFootY, f2.z + n2z * latOut,
      f2.x + n2x * latOut, SECTION.kerbTopY, f2.z + n2z * latOut,
    );
    if (side > 0) buf.kerbIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    else buf.kerbIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    // close kerb start/end caps at junction breaks
    if (s0 > segStartS + 0.05 || segIdx === 0) {
      const c0 = buf.kerbPos.length / 3;
      buf.kerbPos.push(
        f1.x + n1x * lat, SECTION.kerbFaceFootY, f1.z + n1z * lat,
        f1.x + n1x * lat, SECTION.kerbTopY, f1.z + n1z * lat,
        f1.x + n1x * latOut, SECTION.kerbFaceFootY, f1.z + n1z * latOut,
        f1.x + n1x * latOut, SECTION.kerbTopY, f1.z + n1z * latOut,
      );
      buf.kerbIdx.push(c0, c0 + 1, c0 + 2, c0 + 1, c0 + 3, c0 + 2);
    }
    if (s1 < segEndS - 0.05 || segIdx === frames.length - 2) {
      const c1 = buf.kerbPos.length / 3;
      buf.kerbPos.push(
        f2.x + n2x * lat, SECTION.kerbFaceFootY, f2.z + n2z * lat,
        f2.x + n2x * lat, SECTION.kerbTopY, f2.z + n2z * lat,
        f2.x + n2x * latOut, SECTION.kerbFaceFootY, f2.z + n2z * latOut,
        f2.x + n2x * latOut, SECTION.kerbTopY, f2.z + n2z * latOut,
      );
      buf.kerbIdx.push(c1, c1 + 2, c1 + 1, c1 + 1, c1 + 2, c1 + 3);
    }
    // one solid low box per contiguous kerb run; local x runs along the tangent
    const midX = (f1.x + f2.x) * 0.5;
    const midZ = (f1.z + f2.z) * 0.5;
    const curbLat = side * kMid;
    buf.curbColliders.push({
      shape: 'box',
      x: midX + (-uz) * curbLat,
      z: midZ + ux * curbLat,
      w: segLen,
      d: SECTION.curbColliderDepth,
      h: SECTION.curbColliderHeight,
      yaw: -Math.atan2(uz, ux),
    });
  };

  for (const side of [-1, 1]) {
    for (let i = 0; i < frames.length - 1; i++) {
      const fA = frames[i];
      const fB = frames[i + 1];
      const segStartS = fA.s;
      const segEndS = fB.s;
      const segSpan = segEndS - segStartS;
      if (segSpan < 0.05) continue;
      const sdx = fB.x - fA.x;
      const sdz = fB.z - fA.z;
      const sLen = Math.hypot(sdx, sdz);
      if (sLen < 0.05) continue;
      const sux = sdx / sLen;
      const suz = sdz / sLen;
      const useMiter = fA.tx * sux + fA.tz * suz > 0.15
        && fB.tx * sux + fB.tz * suz > 0.15
        && Math.hypot(fA.nx, fA.nz) > 0.5
        && Math.hypot(fB.nx, fB.nz) > 0.5;
      const naX = useMiter ? fA.nx : -suz;
      const naZ = useMiter ? fA.nz : sux;
      const nbX = useMiter ? fB.nx : -suz;
      const nbZ = useMiter ? fB.nz : sux;
      // Fast coarse water check per segment to avoid calling polygon inWater() on dry inland roads.
      const checkWater = (
        inWater(fA.x + naX * (side * swFullOuter), fA.z + naZ * (side * swFullOuter), manifest)
        || inWater(fB.x + nbX * (side * swFullOuter), fB.z + nbZ * (side * swFullOuter), manifest)
        || inWater((fA.x + fB.x) * 0.5 + (-suz) * (side * swFullOuter), (fA.z + fB.z) * 0.5 + sux * (side * swFullOuter), manifest)
      );

      const blockedAt = (s: number, lat: number, margin: number): boolean => {
        const t = (s - segStartS) / segSpan;
        const fx = fA.x + sdx * t;
        const fz = fA.z + sdz * t;
        const nx = naX + (nbX - naX) * t;
        const nz = naZ + (nbZ - naZ) * t;
        const px = fx + nx * (side * lat);
        const pz = fz + nz * (side * lat);
        if (roadIdx.inOtherRoad(px, pz, ri, margin, i)) return true;
        return checkWater && inWater(px, pz, manifest);
      };

      const safeOuterAt = (a: number, b: number): number | null => {
        const m = (a + b) * 0.5;
        if (blockedAt(m, kMid, 0.08) || blockedAt(a, kMid, 0.02) || blockedAt(b, kMid, 0.02)) {
          return null;
        }
        for (const w of swWidths) {
          if (w <= kOut + 0.05) return kOut;
          const midW = (kOut + w) * 0.5;
          if (
            !blockedAt(m, w, 0.08)
            && !blockedAt(m, midW, 0.08)
            && !blockedAt(a, w, 0.02)
            && !blockedAt(b, w, 0.02)
          ) {
            return w;
          }
        }
        return kOut;
      };

      for (const [s0, s1] of subtractRanges(segStartS, segEndS, kerbSkip)) {
        const runLen = s1 - s0;
        if (runLen < 0.05) continue;
        // Fast path: check if the whole run is clear at kerb and full sidewalk outer edge.
        const samples = Math.max(2, Math.ceil(runLen / 2.0));
        let allClear = !checkWater;
        if (allClear) {
          for (let k = 0; k <= samples; k++) {
            const s = s0 + (runLen * k) / samples;
            if (
              blockedAt(s, kMid, 0.08)
              || blockedAt(s, swFullOuter, 0.08)
              || blockedAt(s, (kOut + swFullOuter) * 0.5, 0.08)
            ) {
              allClear = false;
              break;
            }
          }
        }
        if (allClear) {
          emitRun(side, s0, s1, segStartS, segEndS, i, swFullOuter);
          continue;
        }
        // Clipped path: subdivide into ~1.5 m slices and merge contiguous slices with equal safe width.
        const slices = Math.max(1, Math.ceil(runLen / 1.5));
        let curStart = -1;
        let curOuter = -1;
        for (let k = 0; k < slices; k++) {
          const a = s0 + (runLen * k) / slices;
          const b = s0 + (runLen * (k + 1)) / slices;
          const outer = safeOuterAt(a, b);
          if (outer === null) {
            if (curStart >= 0) {
              emitRun(side, curStart, a, segStartS, segEndS, i, curOuter);
              curStart = -1;
              curOuter = -1;
            }
          } else if (curStart < 0) {
            curStart = a;
            curOuter = outer;
          } else if (Math.abs(outer - curOuter) > 1e-3) {
            emitRun(side, curStart, a, segStartS, segEndS, i, curOuter);
            curStart = a;
            curOuter = outer;
          }
        }
        if (curStart >= 0) {
          emitRun(side, curStart, s1, segStartS, segEndS, i, curOuter);
        }
      }
    }
  }
}

/** Solid edge lines, centre line and lane dividers for an arterial carriageway. */
function paintLanes(road: Road, frames: RoadFrame[], layout: LaneLayout, skipRanges: [number, number][], mark: MarkBuffer): void {
  const y = SECTION.paintY;
  const y2 = SECTION.lanePaintY;
  const oneway = Boolean(road.oneway);
  // edge lines hugged close to the kerb
  if (layout.edgeOffset !== null) {
    for (const side of [-1, 1]) {
      pushSolidLine(mark, frames, side * layout.edgeOffset, road.width >= 16 ? 0.14 : 0.12, y, MARK_WHITE, skipRanges);
    }
  }
  if (oneway) {
    for (const div of layout.laneDividers) {
      if (div === 0) {
        pushDashed(mark, frames, 0, 0.12, 2.8, 5.2, y2, MARK_WHITE, 1.4, skipRanges);
      } else {
        for (const side of [-1, 1]) pushDashed(mark, frames, side * div, 0.12, 2.8, 5.2, y2, MARK_WHITE, 1.4, skipRanges);
      }
    }
  } else if (layout.doubleYellow) {
    // double solid yellow centre line
    const halfGap = road.width >= 16 ? 0.16 : 0.14;
    for (const side of [-1, 1]) pushSolidLine(mark, frames, side * halfGap, 0.11, y2, MARK_YELLOW, skipRanges);
  } else {
    pushDashed(mark, frames, 0, 0.16, 4.0, 6.0, y2, MARK_YELLOW, 0, skipRanges);
  }
  if (!oneway) {
    for (const div of layout.laneDividers) {
      // lane dividers strictly between the yellow centre line and the white edge line
      for (const side of [-1, 1]) pushDashed(mark, frames, side * div, 0.12, 2.8, 5.2, y2, MARK_WHITE, 1.4, skipRanges);
    }
  }
}

/** Zebra crossings and approach-only stop lines placed outside the crossing carriageway. */
function paintCrosswalks(
  manifest: Manifest,
  ri: number,
  edge: RoadEdge,
  layout: LaneLayout,
  roadIdx: CarriagewayIndex,
  mark: MarkBuffer,
): void {
  const { road, frames, halfWidth: hw } = edge;
  const oneway = Boolean(road.oneway);
  if (!(road.width >= 10 || (oneway && road.width >= 8.5))) return;
  const y3 = SECTION.crosswalkY;
  const zebraHalf = (layout.edgeOffset ?? hw - 0.6) - 0.35;
  for (let i = 0; i < frames.length; i++) {
    const jn = edge.junctionAt[i];
    if (!jn || jn.maxHalf < 4) continue;
    const f = frames[i];
    // Skip merge/split nodes: a zebra crossing needs a genuinely crossing arm from another road.
    const crossed = junctionArms(manifest, jn).some(
      ([ax, az, , armRi]) => armRi !== ri && Math.abs(f.tx * az - f.tz * ax) > 0.65,
    );
    if (!crossed) continue;
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= frames.length) continue;
      const nb = frames[j];
      const dx = nb.x - f.x;
      const dz = nb.z - f.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < jn.maxHalf + 8.5) continue;
      const ux = dx / segLen;
      const uz = dz / segLen;
      const crossDist = jn.maxHalf + 2.2;
      const sCross = f.s + (j > i ? crossDist : -crossDist);
      if (edge.paintSkip.some(([a, b]) => !(f.s >= a && f.s <= b) && sCross >= a && sCross <= b)) continue;
      const cx = f.x + ux * crossDist;
      const cz = f.z + uz * crossDist;
      if (inWater(cx, cz, manifest)) continue;
      // Skip crosswalks that would land inside a perpendicular or parallel carriageway at tight dual-carriageway junctions.
      const nx = -uz;
      const nz = ux;
      if (
        roadIdx.inOtherRoad(cx, cz, ri, -0.15)
        || roadIdx.inOtherRoad(cx + nx * (zebraHalf * 0.6), cz + nz * (zebraHalf * 0.6), ri, -0.15)
        || roadIdx.inOtherRoad(cx - nx * (zebraHalf * 0.6), cz - nz * (zebraHalf * 0.6), ri, -0.15)
      ) continue;
      // Skip crosswalks that would paint over a river-crossing bridge deck.
      const onBridgeDeck = (manifest.bridges ?? []).some((br) => {
        if (br.kind === 'tunnel') return false;
        const bdx = br.x2 - br.x1;
        const bdz = br.z2 - br.z1;
        const bLen = Math.hypot(bdx, bdz);
        if (bLen < 1) return false;
        const bux = bdx / bLen;
        const buz = bdz / bLen;
        const rx = cx - (br.x1 + br.x2) / 2;
        const rz = cz - (br.z1 + br.z2) / 2;
        const along = Math.abs(rx * bux + rz * buz);
        const across = Math.abs(-rx * buz + rz * bux);
        return along <= bLen / 2 + 40 && across <= br.half_width + 1.5;
      });
      if (onBridgeDeck) continue;
      const stepBar = 1.0;
      const bars = Math.max(3, Math.floor((zebraHalf * 2) / stepBar));
      const barPitch = (zebraHalf * 2) / bars;
      for (let b = 0; b < bars; b++) {
        const lat = -zebraHalf + barPitch * (b + 0.5);
        pushColoredQuad(mark, cx, cz, ux, uz, 3.2, 0.45, lat, y3, MARK_WHITE);
      }
      const stopDist = crossDist + 3.0;
      const stopOuter = layout.edgeOffset ?? hw - 0.4;
      if (oneway) {
        // One-way flow follows vertex order: only j === i - 1 is the approaching arm.
        if (j === i - 1) {
          const span = (stopOuter - 0.2) * 2;
          if (span > 1.0) {
            pushColoredQuad(mark, f.x + ux * stopDist, f.z + uz * stopDist, ux, uz, 0.38, span, 0, y3, MARK_WHITE);
          }
        }
      } else {
        // stop line ONLY across the approaching half (cars driving inward along -u keep to their right, which is -lat relative to +u)
        const stopInner = 0.22;
        const stopSpan = stopOuter - stopInner;
        if (stopSpan > 0.5) {
          pushColoredQuad(
            mark, f.x + ux * stopDist, f.z + uz * stopDist, ux, uz, 0.38, stopSpan, -(stopOuter + stopInner) / 2, y3, MARK_WHITE,
          );
        }
      }
    }
  }
}

function addRoadEdge(manifest: Manifest, ri: number, edge: RoadEdge, roadIdx: CarriagewayIndex, buf: SurfaceBuffers): void {
  if (edge.cls === 'bridge') return;
  const { road, frames, halfWidth: hw, kerbSkip, paintSkip } = edge;
  addSidewalks(manifest, ri, frames, hw, kerbSkip, roadIdx, buf);
  if (edge.cls === 'local') {
    // Two-lane 8 m neighbourhood streets get a subtle dashed yellow centreline.
    if (!road.oneway && road.width >= 8) {
      pushDashed(buf.mark, frames, 0, 0.13, 3.0, 5.0, SECTION.paintY, MARK_YELLOW, 0, paintSkip);
    }
    return;
  }
  if (road.width < 5.5) return;
  const layout = roadLaneLayout(road.width, Boolean(road.oneway));
  paintLanes(road, frames, layout, paintSkip, buf.mark);
  paintCrosswalks(manifest, ri, edge, layout, roadIdx, buf.mark);
}

interface JunctionCorner {
  cls: 'arterial' | 'local';
  center: [number, number];
  cIn: [number, number];
  inPts: [number, number][];
  kOutPts: [number, number][];
  outPts: [number, number][];
}

/**
 * Shared corner-fillet geometry for every junction so asphalt corner flares,
 * curved sidewalks and raised kerbs align 1-to-1 without gaps.
 */
function collectJunctionCorners(manifest: Manifest, network: RoadNetwork): JunctionCorner[] {
  type CornerArm = {
    ux: number; uz: number; theta: number; hw: number;
    fCut: RoadFrame; dir: -1 | 1; distCut: number;
  };
  const corners: JunctionCorner[] = [];
  const roadIdx = getCarriagewayIndex(manifest);
  const mergedCache = new Map<number, [number, number][]>();
  const getMerged = (ri: number): [number, number][] => {
    let m = mergedCache.get(ri);
    if (!m) {
      m = mergeSkipRanges(network.edges[ri].kerbSkip);
      mergedCache.set(ri, m);
    }
    return m;
  };
  const quadBez = (p0: [number, number], p1: [number, number], p2: [number, number], t: number): [number, number] => {
    const u = 1 - t;
    return [
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ];
  };

  for (const j of network.junctions.values()) {
    let cls: 'arterial' | 'local' = 'local';
    for (const ri of j.roads) {
      if (manifest.roads[ri].class !== 'local') { cls = 'arterial'; break; }
    }
    const rawArms: CornerArm[] = [];
    for (const ri of j.roads) {
      const edge = network.edges[ri];
      if (edge.road.crossing_id || edge.cls === 'tunnel' || edge.cls === 'bridge' || isElevatedRoad(edge.road)) continue;
      const frames = edge.frames;
      if (frames.length < 2) continue;
      const totalLen = frames[frames.length - 1].s;
      const merged = getMerged(ri);
      for (let idx = 0; idx < frames.length; idx++) {
        if (junctionNodeKey(frames[idx].x, frames[idx].z) !== j.key) continue;
        const sNode = frames[idx].s;
        const hit = merged.find(([a, b]) => sNode >= a - 0.1 && sNode <= b + 0.1);
        if (!hit) continue;
        for (const dir of [-1, 1] as const) {
          const nbIdx = idx + dir;
          if (nbIdx < 0 || nbIdx >= frames.length) continue;
          const sCut = dir > 0 ? hit[1] : hit[0];
          if (sCut <= 0.05 || sCut >= totalLen - 0.05) continue;
          const distCut = Math.abs(sCut - sNode);
          // Reject arms whose merged skip range jumped across a neighbouring junction (dual-carriageway box).
          if (distCut > j.maxHalf + 12) continue;
          let crossedOtherJunction = false;
          for (let k = idx + dir; k >= 0 && k < frames.length; k += dir) {
            const sk = frames[k].s;
            if (dir > 0 ? sk >= sCut - 0.05 : sk <= sCut + 0.05) break;
            const otherJn = edge.junctionAt[k];
            if (otherJn && otherJn.key !== j.key) {
              crossedOtherJunction = true;
              break;
            }
          }
          if (crossedOtherJunction) continue;
          const sTest = sCut + dir * 0.25;
          if (merged.some(([a, b]) => sTest > a + 0.05 && sTest < b - 0.05)) continue;
          const dx = frames[nbIdx].x - frames[idx].x;
          const dz = frames[nbIdx].z - frames[idx].z;
          const dLen = Math.hypot(dx, dz);
          if (dLen < 0.2) continue;
          const ux = dx / dLen;
          const uz = dz / dLen;
          rawArms.push({
            ux, uz, theta: Math.atan2(uz, ux), hw: edge.halfWidth,
            fCut: frameAt(frames, sCut), dir, distCut,
          });
        }
        break;
      }
    }
    if (rawArms.length < 2) continue;
    // Deduplicate nearly-collinear arms, keeping the wider carriageway.
    const arms: CornerArm[] = [];
    for (const a of rawArms) {
      const existingIdx = arms.findIndex((u) => a.ux * u.ux + a.uz * u.uz > 0.96);
      if (existingIdx < 0) arms.push(a);
      else if (a.hw > arms[existingIdx].hw) arms[existingIdx] = a;
    }
    if (arms.length < 2) continue;
    arms.sort((a, b) => a.theta - b.theta);

    for (let i = 0; i < arms.length; i++) {
      const A = arms[i];
      const B = arms[(i + 1) % arms.length];
      const alpha = (B.theta - A.theta + Math.PI * 2) % (Math.PI * 2);
      if (alpha < 0.35 || alpha > Math.PI + 0.15) continue;

      const uAx = A.fCut.tx * A.dir;
      const uAz = A.fCut.tz * A.dir;
      const nAx = -uAz;
      const nAz = uAx;
      const uBx = B.fCut.tx * B.dir;
      const uBz = B.fCut.tz * B.dir;
      const nBx = uBz;
      const nBz = -uBx;

      const ptA = (lat: number): [number, number] => [A.fCut.x + nAx * (A.hw + lat), A.fCut.z + nAz * (A.hw + lat)];
      const ptB = (lat: number): [number, number] => [B.fCut.x + nBx * (B.hw + lat), B.fCut.z + nBz * (B.hw + lat)];
      const pAIn = ptA(SECTION.kerbInnerInset);
      const pAKOut = ptA(SECTION.kerbOuterInset);
      const pAOut = ptA(SECTION.sidewalkOffset);
      const pBIn = ptB(SECTION.kerbInnerInset);
      const pBKOut = ptB(SECTION.kerbOuterInset);
      const pBOut = ptB(SECTION.sidewalkOffset);
      const chord = Math.hypot(pBIn[0] - pAIn[0], pBIn[1] - pAIn[1]);
      if (chord < 0.1 || chord > 44) continue;

      const isStraight = Math.abs(alpha - Math.PI) < 0.12;
      let cIn: [number, number];
      let cKOut: [number, number];
      let cOut: [number, number];
      if (isStraight) {
        cIn = [(pAIn[0] + pBIn[0]) / 2, (pAIn[1] + pBIn[1]) / 2];
        cKOut = [(pAKOut[0] + pBKOut[0]) / 2, (pAKOut[1] + pBKOut[1]) / 2];
        cOut = [(pAOut[0] + pBOut[0]) / 2, (pAOut[1] + pBOut[1]) / 2];
      } else {
        const det = uAx * uBz - uAz * uBx;
        if (Math.abs(det) < 0.25) continue;
        const intersect = (pA: [number, number], pB: [number, number]): [number, number] | null => {
          const dx = pB[0] - pA[0];
          const dz = pB[1] - pA[1];
          const tA = -(dx * uBz - dz * uBx) / det;
          const tB = -(dx * uAz - dz * uAx) / det;
          if (tA < -1.0 || tB < -1.0 || tA > 28 || tB > 28) return null;
          const tClamped = Math.max(0.1, tA);
          return [pA[0] - uAx * tClamped, pA[1] - uAz * tClamped];
        };
        const hitIn = intersect(pAIn, pBIn);
        if (!hitIn) continue;
        cIn = hitIn;
        cKOut = intersect(pAKOut, pBKOut) ?? [cIn[0] + (nAx + nBx) * 0.12, cIn[1] + (nAz + nBz) * 0.12];
        cOut = intersect(pAOut, pBOut) ?? [cIn[0] + (nAx + nBx) * 1.6, cIn[1] + (nAz + nBz) * 1.6];
      }

      // Reject any corner fillet whose kerb or sidewalk enters a ground carriageway or water.
      let cornerBlocked = false;
      for (const t of [0.05, 0.25, 0.5, 0.75, 0.95]) {
        const pIn = quadBez(pAIn, cIn, pBIn, t);
        const pK = quadBez(pAKOut, cKOut, pBKOut, t);
        const pO = quadBez(pAOut, cOut, pBOut, t);
        const pMid: [number, number] = [(pK[0] + pO[0]) * 0.5, (pK[1] + pO[1]) * 0.5];
        if (
          inWater(pIn[0], pIn[1], manifest)
          || inWater(pO[0], pO[1], manifest)
          || roadIdx.inAnyRoad(pIn[0], pIn[1], -0.05)
          || roadIdx.inAnyRoad(pK[0], pK[1], -0.05)
          || roadIdx.inAnyRoad(pMid[0], pMid[1], -0.05)
          || roadIdx.inAnyRoad(pO[0], pO[1], -0.05)
        ) {
          cornerBlocked = true;
          break;
        }
      }
      if (cornerBlocked) continue;

      const steps = isStraight ? 1 : 8;
      const inPts: [number, number][] = [];
      const kOutPts: [number, number][] = [];
      const outPts: [number, number][] = [];
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        inPts.push(quadBez(pAIn, cIn, pBIn, t));
        kOutPts.push(quadBez(pAKOut, cKOut, pBKOut, t));
        outPts.push(quadBez(pAOut, cOut, pBOut, t));
      }
      corners.push({ cls, center: [j.x, j.z], cIn, inPts, kOutPts, outPts });
    }
  }
  return corners;
}

/**
 * Connect adjacent sidewalk & kerb terminations around every junction with
 * smooth curved corner fillets (or straight spans on the uncut side of T-junctions)
 * at exact sidewalk/kerb elevation, eliminating sunken polygonal spikes and green gaps.
 */
function addJunctionCorners(manifest: Manifest, network: RoadNetwork, buf: SurfaceBuffers): void {
  const pushFlatQuad = (
    pos: number[], idx: number[], uv: number[] | null,
    p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], y: number,
  ): void => {
    const a = pos.length / 3;
    pos.push(p0[0], y, p0[1], p1[0], y, p1[1], p2[0], y, p2[1], p3[0], y, p3[1]);
    if (uv) {
      const s = SECTION.sidewalkUvScale;
      uv.push(p0[0] / s, p0[1] / s, p1[0] / s, p1[1] / s, p2[0] / s, p2[1] / s, p3[0] / s, p3[1] / s);
    }
    pushUpTri(pos, idx, a, a + 1, a + 2);
    pushUpTri(pos, idx, a, a + 2, a + 3);
  };
  const pushVertQuad = (
    pos: number[], idx: number[], uv: number[] | null,
    p0: [number, number], p1: [number, number], y0: number, y1: number, flip: boolean,
  ): void => {
    const a = pos.length / 3;
    pos.push(p0[0], y0, p0[1], p0[0], y1, p0[1], p1[0], y0, p1[1], p1[0], y1, p1[1]);
    if (uv) {
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      uv.push(0, 0, 0.04, 0, 0, len / 3, 0.04, len / 3);
    }
    if (flip) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  };

  for (const { inPts, kOutPts, outPts } of collectJunctionCorners(manifest, network)) {
    for (let s = 0; s < inPts.length - 1; s++) {
      // Sidewalk top + grounded outer skirt
      pushFlatQuad(buf.swPos, buf.swIdx, buf.swUv, inPts[s], outPts[s], outPts[s + 1], inPts[s + 1], SECTION.sidewalkY);
      pushVertQuad(buf.swPos, buf.swIdx, buf.swUv, outPts[s], outPts[s + 1], -0.15, SECTION.sidewalkY, false);
      // Raised kerb top + road-facing vertical face + sidewalk-facing vertical face
      pushFlatQuad(buf.kerbPos, buf.kerbIdx, null, inPts[s], kOutPts[s], kOutPts[s + 1], inPts[s + 1], SECTION.kerbTopY);
      pushVertQuad(buf.kerbPos, buf.kerbIdx, null, inPts[s], inPts[s + 1], SECTION.kerbFaceFootY, SECTION.kerbTopY, true);
      pushVertQuad(buf.kerbPos, buf.kerbIdx, null, kOutPts[s], kOutPts[s + 1], SECTION.sidewalkY, SECTION.kerbTopY, false);
    }
  }
}

/**
 * Sidewalk aprons, raised kerbs and rich lane markings for the whole road
 * network. Every layer is merged into one mesh (or three for the surfaces) to
 * keep draw calls low.
 */
export function buildRoadSurfaces(manifest: Manifest): { sidewalk: THREE.Mesh; curbs: THREE.Mesh; markings: THREE.Mesh; curbColliders: BoxCollider[] } {
  const network = roadNetwork(manifest);
  const roadIdx = getCarriagewayIndex(manifest);
  const buf: SurfaceBuffers = {
    swPos: [], swUv: [], swIdx: [],
    kerbPos: [], kerbIdx: [],
    curbColliders: [],
    mark: { pos: [], col: [], idx: [] },
  };
  network.edges.forEach((edge, ri) => {
    if (edge.road.crossing_id || edge.cls === 'tunnel' || isElevatedRoad(edge.road)) return;
    addRoadEdge(manifest, ri, edge, roadIdx, buf);
  });
  const { swPos, swUv, swIdx, kerbPos, kerbIdx, curbColliders, mark } = buf;

  // Connect adjacent sidewalk & kerb ends around every junction with smooth curved corners
  // at exact sidewalk/kerb elevation (replacing sunken circular apron discs that left gaps & spikes).
  addJunctionCorners(manifest, network, buf);

  const swGeo = new THREE.BufferGeometry();
  swGeo.setAttribute('position', new THREE.Float32BufferAttribute(swPos, 3));
  swGeo.setAttribute('uv', new THREE.Float32BufferAttribute(swUv, 2));
  swGeo.setIndex(swIdx);
  swGeo.computeVertexNormals();
  const hasCanvas = typeof document !== 'undefined';
  const sidewalk = new THREE.Mesh(swGeo, new THREE.MeshStandardMaterial({
    color: hasCanvas ? 0xffffff : 0xd2c9b8,
    map: hasCanvas ? createSidewalkTexture() : null,
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.24,
  }));
  const kerbGeo = new THREE.BufferGeometry();
  kerbGeo.setAttribute('position', new THREE.Float32BufferAttribute(kerbPos, 3));
  // Subtle gutter AO + concrete grain variation in vertex colors to blend kerbs with asphalt & pavers.
  const kerbColors = new Float32Array(kerbPos.length);
  for (let i = 0; i < kerbPos.length; i += 3) {
    const x = kerbPos[i];
    const y = kerbPos[i + 1];
    const z = kerbPos[i + 2];
    const grain = 0.94 + 0.08 * Math.sin(x * 1.7 + z * 2.1);
    const ao = y < SECTION.sidewalkY ? 0.72 : (y < SECTION.kerbTopY - 0.01 ? 0.86 : 1.0);
    const v = Math.min(1, ao * grain);
    kerbColors[i] = v * 0.99;
    kerbColors[i + 1] = v * 0.97;
    kerbColors[i + 2] = v * 0.93;
  }
  kerbGeo.setAttribute('color', new THREE.BufferAttribute(kerbColors, 3));
  kerbGeo.setIndex(kerbIdx);
  kerbGeo.computeVertexNormals();
  const curbs = new THREE.Mesh(kerbGeo, new THREE.MeshStandardMaterial({
    color: 0xc4baa6, vertexColors: true, side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.22,
  }));
  const mkGeo = new THREE.BufferGeometry();
  mkGeo.setAttribute('position', new THREE.Float32BufferAttribute(mark.pos, 3));
  mkGeo.setAttribute('color', new THREE.Float32BufferAttribute(mark.col, 3));
  mkGeo.setIndex(mark.idx);
  mkGeo.computeVertexNormals();
  const markings = new THREE.Mesh(mkGeo, new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, opacity: 0.88, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  sidewalk.matrixAutoUpdate = false;
  curbs.matrixAutoUpdate = false;
  markings.matrixAutoUpdate = false;
  return { sidewalk, curbs, markings, curbColliders };
}

export interface SurfaceHeightSampler {
  heightAt(x: number, z: number): number;
}

/**
 * Spatial-grid height sampler built directly from horizontal upward-facing triangles
 * of sidewalks, kerbs, and ground roads so feet and vehicles sit flush on raised slabs.
 */
export function buildSurfaceHeightSampler(
  geometries: readonly (THREE.BufferGeometry | null | undefined)[],
  cellSize = 20,
): SurfaceHeightSampler {
  // Store [ax, az, bx, bz, cx, cz, y] per indexed horizontal triangle.
  const tris: number[] = [];
  const cells = new Map<number, number[]>();
  const keyOf = (cx: number, cz: number): number => (cx + 1024) * 4096 + (cz + 1024);

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
  ): void => {
    // Only index horizontal deck/sidewalk/kerb faces above ground (ignore vertical skirts).
    if (ay <= 0.005 || Math.abs(by - ay) > 0.015 || Math.abs(cy - ay) > 0.015) return;
    const area2 = Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az));
    if (area2 < 1e-4) return;
    const y = (ay + by + cy) / 3;
    const ti = tris.length / 7;
    tris.push(ax, az, bx, bz, cx, cz, y);

    const minCx = Math.floor(Math.min(ax, bx, cx) / cellSize);
    const maxCx = Math.floor(Math.max(ax, bx, cx) / cellSize);
    const minCz = Math.floor(Math.min(az, bz, cz) / cellSize);
    const maxCz = Math.floor(Math.max(az, bz, cz) / cellSize);
    for (let gx = minCx; gx <= maxCx; gx++) {
      for (let gz = minCz; gz <= maxCz; gz++) {
        const k = keyOf(gx, gz);
        let bucket = cells.get(k);
        if (!bucket) {
          bucket = [];
          cells.set(k, bucket);
        }
        bucket.push(ti);
      }
    }
  };

  for (const geo of geometries) {
    if (!geo) continue;
    const pos = geo.getAttribute('position');
    if (!pos) continue;
    const idx = geo.getIndex();
    if (idx) {
      for (let i = 0; i + 2 < idx.count; i += 3) {
        const i0 = idx.getX(i);
        const i1 = idx.getX(i + 1);
        const i2 = idx.getX(i + 2);
        pushTri(
          pos.getX(i0), pos.getY(i0), pos.getZ(i0),
          pos.getX(i1), pos.getY(i1), pos.getZ(i1),
          pos.getX(i2), pos.getY(i2), pos.getZ(i2),
        );
      }
    } else {
      for (let i = 0; i + 2 < pos.count; i += 3) {
        pushTri(
          pos.getX(i), pos.getY(i), pos.getZ(i),
          pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1),
          pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2),
        );
      }
    }
  }

  return {
    heightAt(x: number, z: number): number {
      const bucket = cells.get(keyOf(Math.floor(x / cellSize), Math.floor(z / cellSize)));
      if (!bucket) return 0;
      let best = 0;
      for (let k = 0; k < bucket.length; k++) {
        const o = bucket[k] * 7;
        const y = tris[o + 6];
        if (y <= best) continue;
        const ax = tris[o], az = tris[o + 1];
        const bx = tris[o + 2], bz = tris[o + 3];
        const cx = tris[o + 4], cz = tris[o + 5];
        const d1 = (x - bx) * (az - bz) - (ax - bx) * (z - bz);
        const d2 = (x - cx) * (bz - cz) - (bx - cx) * (z - cz);
        const d3 = (x - ax) * (cz - az) - (cx - ax) * (z - az);
        const hasNeg = d1 < -1e-6 || d2 < -1e-6 || d3 < -1e-6;
        const hasPos = d1 > 1e-6 || d2 > 1e-6 || d3 > 1e-6;
        if (!(hasNeg && hasPos)) best = y;
      }
      return best;
    },
  };
}
