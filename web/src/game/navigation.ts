import type { Manifest, Road } from './contentTypes';

/**
 * Amap-style client-side navigation engine built over the OSM road/bridge graph
 * in manifest.json. Pure TypeScript (no DOM, no Three.js) so routing, turn
 * extraction and off-route checks are deterministic and unit-tested.
 */

export type NavManeuver =
  | 'start'
  | 'straight'
  | 'slight_left'
  | 'left'
  | 'sharp_left'
  | 'slight_right'
  | 'right'
  | 'sharp_right'
  | 'uturn'
  | 'bridge'
  | 'tunnel'
  | 'arrive';

export interface NavPoint {
  x: number;
  z: number;
}

export interface NavStep {
  maneuver: NavManeuver;
  at: NavPoint;
  distance: number;
  s: number;
  instruction: string;
  crossingName?: string;
}

export interface NavRoute {
  points: NavPoint[];
  cumDist: number[];
  totalDist: number;
  steps: NavStep[];
  routed: boolean;
  crossings: string[];
}

export interface NavGuidance {
  route: NavRoute;
  remainingDist: number;
  nextStep: NavStep;
  distToNext: number;
  headline: string;
  subline: string;
  progressS: number;
  arrowAngle: number;
  offRoute: boolean;
  etaSec: number;
  aheadPoints: NavPoint[];
}

interface GraphNode {
  id: number;
  x: number;
  z: number;
  edges: GraphEdge[];
}

interface GraphEdge {
  to: number;
  length: number;
  weight: number;
  cls: 'arterial' | 'local' | 'bridge' | 'tunnel';
  crossingId?: string;
  crossingName?: string;
}

export interface NavGraph {
  nodes: GraphNode[];
  /** Grid index of all nodes for fast snapping. */
  cellSize: number;
  grid: Map<string, number[]>;
  bridgeNames: Map<string, { name: string; kind: string }>;
}

const NODE_BUCKET_M = 3.0;
const STITCH_ENDPOINT_M = 28.0;
const BRIDGE_SNAP_M = 130.0;
const SNAP_SEARCH_MAX_M = 260.0;
export const OFF_ROUTE_M = 48.0;
const WALK_SPEED_MPS = 4.2;

const graphCache = new WeakMap<Manifest, NavGraph>();

function bucketKey(x: number, z: number, size: number): string {
  return `${Math.round(x / size)},${Math.round(z / size)}`;
}

function addEdge(
  nodes: GraphNode[],
  a: number,
  b: number,
  cls: GraphEdge['cls'],
  crossingId?: string,
  crossingName?: string,
): void {
  if (a === b) return;
  const na = nodes[a];
  const nb = nodes[b];
  const length = Math.hypot(nb.x - na.x, nb.z - na.z);
  if (length < 0.2) return;
  const mult = cls === 'bridge' || cls === 'tunnel' ? 0.92 : cls === 'arterial' ? 1.0 : 1.12;
  const weight = length * mult;
  // Deduplicate identical parallel edges keeping the cheaper one.
  const exist = na.edges.find((e) => e.to === b);
  if (exist) {
    if (weight < exist.weight) {
      exist.weight = weight;
      exist.cls = cls;
      exist.crossingId = crossingId;
      exist.crossingName = crossingName;
    }
    const rev = nb.edges.find((e) => e.to === a);
    if (rev && weight < rev.weight) {
      rev.weight = weight;
      rev.cls = cls;
      rev.crossingId = crossingId;
      rev.crossingName = crossingName;
    }
    return;
  }
  na.edges.push({ to: b, length, weight, cls, crossingId, crossingName });
  nb.edges.push({ to: a, length, weight, cls, crossingId, crossingName });
}

function roadClassOf(road: Road): GraphEdge['cls'] {
  if (road.class === 'bridge') return 'bridge';
  if (road.class === 'tunnel') return 'tunnel';
  if (road.class === 'arterial' || road.width >= 12) return 'arterial';
  return 'local';
}

function insertGrid(grid: Map<string, number[]>, cellSize: number, node: GraphNode): void {
  const k = bucketKey(node.x, node.z, cellSize);
  let list = grid.get(k);
  if (!list) {
    list = [];
    grid.set(k, list);
  }
  list.push(node.id);
}

function nearestNode(
  nodes: GraphNode[],
  grid: Map<string, number[]>,
  cellSize: number,
  x: number,
  z: number,
  maxDist: number,
  excludeId = -1,
  excludeSet?: Set<number>,
): { id: number; dist: number } | null {
  const r = Math.ceil(maxDist / cellSize);
  const cx = Math.round(x / cellSize);
  const cz = Math.round(z / cellSize);
  let bestId = -1;
  let bestD2 = maxDist * maxDist;
  for (let gx = cx - r; gx <= cx + r; gx++) {
    for (let gz = cz - r; gz <= cz + r; gz++) {
      const list = grid.get(`${gx},${gz}`);
      if (!list) continue;
      for (const id of list) {
        if (id === excludeId || excludeSet?.has(id)) continue;
        const n = nodes[id];
        const dx = n.x - x;
        const dz = n.z - z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestId = id;
        }
      }
    }
  }
  return bestId >= 0 ? { id: bestId, dist: Math.sqrt(bestD2) } : null;
}

/** Build (and cache per manifest object) the undirected routing graph for Nanchang roads and bridges. */
export function buildNavGraph(manifest: Manifest): NavGraph {
  const cached = graphCache.get(manifest);
  if (cached) return cached;

  const nodes: GraphNode[] = [];
  const bucketToNode = new Map<string, number>();
  const cellSize = 40;
  const grid = new Map<string, number[]>();
  const bridgeNames = new Map<string, { name: string; kind: string }>();

  for (const br of manifest.bridges ?? []) {
    bridgeNames.set(br.id, { name: br.name, kind: br.kind });
  }

  const getOrCreate = (x: number, z: number): number => {
    const k = bucketKey(x, z, NODE_BUCKET_M);
    const existing = bucketToNode.get(k);
    if (existing !== undefined) return existing;
    const id = nodes.length;
    const node: GraphNode = { id, x, z, edges: [] };
    nodes.push(node);
    bucketToNode.set(k, id);
    insertGrid(grid, cellSize, node);
    return id;
  };

  // 1. Add all roads from manifest.
  for (const road of manifest.roads ?? []) {
    const pts = road.points;
    if (!pts || pts.length < 2) continue;
    const cls = roadClassOf(road);
    const cid = road.crossing_id;
    const info = cid ? bridgeNames.get(cid) : undefined;
    let prev = getOrCreate(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const cur = getOrCreate(pts[i][0], pts[i][1]);
      addEdge(nodes, prev, cur, cls, cid, info?.name);
      prev = cur;
    }
  }

  // 2. Explicitly link named Ganjiang bridges/tunnels to nearby surface road nodes (up to 3 distinct nodes
  //    per end so a crossing never gets trapped on a dead-end approach stub).
  for (const br of manifest.bridges ?? []) {
    const cls: GraphEdge['cls'] = br.kind === 'tunnel' ? 'tunnel' : 'bridge';
    const a = getOrCreate(br.x1, br.z1);
    const b = getOrCreate(br.x2, br.z2);
    addEdge(nodes, a, b, cls, br.id, br.name);
    for (const endId of [a, b]) {
      const en = nodes[endId];
      const exclude = new Set<number>([a, b, ...en.edges.map((e) => e.to)]);
      for (let k = 0; k < 3; k++) {
        const near = nearestNode(nodes, grid, cellSize, en.x, en.z, BRIDGE_SNAP_M, endId, exclude);
        if (!near) break;
        addEdge(nodes, endId, near.id, cls, br.id, br.name);
        exclude.add(near.id);
      }
    }
  }

  // 3. Stitch un-noded T-junctions & tiny OSM gaps between road endpoints.
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.edges.length > 1) continue;
    const exclude = new Set<number>([i, ...n.edges.map((e) => e.to)]);
    const near = nearestNode(nodes, grid, cellSize, n.x, n.z, STITCH_ENDPOINT_M, i, exclude);
    if (near) {
      addEdge(nodes, i, near.id, 'local');
    }
  }

  const graph: NavGraph = { nodes, cellSize, grid, bridgeNames };
  graphCache.set(manifest, graph);
  return graph;
}

class MinHeap {
  private data: { id: number; f: number }[] = [];
  get size(): number { return this.data.length; }
  push(id: number, f: number): void {
    const d = this.data;
    d.push({ id, f });
    let i = d.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (d[p].f <= d[i].f) break;
      [d[p], d[i]] = [d[i], d[p]];
      i = p;
    }
  }
  pop(): number {
    const d = this.data;
    const top = d[0].id;
    const last = d.pop()!;
    if (d.length > 0) {
      d[0] = last;
      let i = 0;
      const n = d.length;
      while (true) {
        let s = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < n && d[l].f < d[s].f) s = l;
        if (r < n && d[r].f < d[s].f) s = r;
        if (s === i) break;
        [d[i], d[s]] = [d[s], d[i]];
        i = s;
      }
    }
    return top;
  }
}

function buildCumDist(pts: NavPoint[]): number[] {
  const out = new Array<number>(pts.length);
  out[0] = 0;
  for (let i = 1; i < pts.length; i++) {
    out[i] = out[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  }
  return out;
}

function normalizeAngle(a: number): number {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
}

/** In world coords (+x east, +z south), heading = atan2(dx, dz).
 *  Positive delta (heading2 - heading1) turns left (counter-clockwise on map looking top-down). */
function classifyTurn(deltaRad: number): NavManeuver {
  const deg = (deltaRad * 180) / Math.PI;
  const abs = Math.abs(deg);
  if (abs < 26) return 'straight';
  if (abs > 148) return 'uturn';
  if (deg > 0) {
    if (abs < 58) return 'slight_left';
    if (abs < 122) return 'left';
    return 'sharp_left';
  }
  if (abs < 58) return 'slight_right';
  if (abs < 122) return 'right';
  return 'sharp_right';
}

function maneuverLabel(m: NavManeuver, crossingName?: string): string {
  switch (m) {
    case 'bridge': return crossingName ? `经${crossingName}过江` : '上桥直行';
    case 'tunnel': return crossingName ? `经${crossingName}过江` : '进入隧道';
    case 'slight_left': return '向左前方';
    case 'left': return '左转';
    case 'sharp_left': return '向左后转';
    case 'slight_right': return '向右前方';
    case 'right': return '右转';
    case 'sharp_right': return '向右后转';
    case 'uturn': return '掉头';
    case 'arrive': return '到达目的地';
    case 'start':
    case 'straight':
    default: return '直行';
  }
}

function extractSteps(
  points: NavPoint[],
  cumDist: number[],
  edgeMeta: ({ cls: GraphEdge['cls']; crossingName?: string } | null)[],
  totalDist: number,
): { steps: NavStep[]; crossings: string[] } {
  const steps: NavStep[] = [];
  const crossings: string[] = [];
  const seenCrossing = new Set<string>();
  const lastIdx = points.length - 1;

  if (lastIdx <= 0) {
    return {
      steps: [{ maneuver: 'arrive', at: points[0], distance: 0, s: 0, instruction: '到达目的地' }],
      crossings,
    };
  }

  let activeCrossing: string | undefined;
  let lastEmitS = -999;

  for (let i = 1; i < lastIdx; i++) {
    const meta = edgeMeta[i];
    const s = cumDist[i];

    // Emit bridge/tunnel entry instruction once per named crossing.
    if (meta?.crossingName && meta.crossingName !== activeCrossing) {
      activeCrossing = meta.crossingName;
      if (!seenCrossing.has(activeCrossing)) {
        seenCrossing.add(activeCrossing);
        crossings.push(activeCrossing);
      }
      const m: NavManeuver = meta.cls === 'tunnel' ? 'tunnel' : 'bridge';
      steps.push({
        maneuver: m,
        at: points[i],
        distance: 0,
        s,
        instruction: maneuverLabel(m, activeCrossing),
        crossingName: activeCrossing,
      });
      lastEmitS = s;
      continue;
    }
    if (!meta?.crossingName) {
      activeCrossing = undefined;
    }

    // Measure turn angle using a ~20 m chord so micro-segmented curves & ramp joints don't trigger fake U-turns.
    const sHere = cumDist[i];
    let backIdx = i - 1;
    while (backIdx > 0 && sHere - cumDist[backIdx] < 18) backIdx--;
    let fwdIdx = i + 1;
    while (fwdIdx < lastIdx && cumDist[fwdIdx] - sHere < 18) fwdIdx++;
    const ax = points[i].x - points[backIdx].x;
    const az = points[i].z - points[backIdx].z;
    const bx = points[fwdIdx].x - points[i].x;
    const bz = points[fwdIdx].z - points[i].z;
    if (Math.hypot(ax, az) < 8 || Math.hypot(bx, bz) < 8) continue;
    const h1 = Math.atan2(ax, az);
    const h2 = Math.atan2(bx, bz);
    const delta = normalizeAngle(h2 - h1);
    const maneuver = classifyTurn(delta);
    if (maneuver !== 'straight' && maneuver !== 'uturn' && s - lastEmitS >= 30 && totalDist - s >= 20) {
      steps.push({
        maneuver,
        at: points[i],
        distance: 0,
        s,
        instruction: maneuverLabel(maneuver),
      });
      lastEmitS = s;
    }
  }

  // Ensure a starting straight step if the first maneuver is far ahead.
  if (steps.length === 0 || steps[0].s > 25) {
    steps.unshift({
      maneuver: 'straight',
      at: points[0],
      distance: 0,
      s: 0,
      instruction: '沿道路直行',
    });
  }

  steps.push({
    maneuver: 'arrive',
    at: points[lastIdx],
    distance: 0,
    s: totalDist,
    instruction: '到达目的地',
  });

  // Backfill segment distance from each step to the next.
  for (let i = 0; i < steps.length - 1; i++) {
    steps[i].distance = Math.max(0, steps[i + 1].s - steps[i].s);
  }
  return { steps, crossings };
}

function straightFallback(from: NavPoint, to: NavPoint): NavRoute {
  const points = [from, to];
  const cumDist = buildCumDist(points);
  const totalDist = cumDist[1];
  const steps: NavStep[] = [
    { maneuver: 'straight', at: from, distance: totalDist, s: 0, instruction: '向目标方向直行' },
    { maneuver: 'arrive', at: to, distance: 0, s: totalDist, instruction: '到达目的地' },
  ];
  return { points, cumDist, totalDist, steps, routed: false, crossings: [] };
}

/** Compute an Amap-style route from `from` to `to` along the Nanchang road/bridge graph. */
export function computeNavRoute(graph: NavGraph, from: NavPoint, to: NavPoint): NavRoute {
  const directDist = Math.hypot(to.x - from.x, to.z - from.z);
  if (directDist < 14 || graph.nodes.length === 0) {
    return straightFallback(from, to);
  }

  const startSnap = nearestNode(graph.nodes, graph.grid, graph.cellSize, from.x, from.z, SNAP_SEARCH_MAX_M);
  const goalSnap = nearestNode(graph.nodes, graph.grid, graph.cellSize, to.x, to.z, SNAP_SEARCH_MAX_M);
  if (!startSnap || !goalSnap || startSnap.id === goalSnap.id) {
    return straightFallback(from, to);
  }

  const n = graph.nodes.length;
  const gScore = new Float64Array(n);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(n);
  cameFrom.fill(-1);
  const cameEdge = new Array<GraphEdge | null>(n).fill(null);
  const closed = new Uint8Array(n);

  const gx = graph.nodes[goalSnap.id].x;
  const gz = graph.nodes[goalSnap.id].z;
  const heap = new MinHeap();
  gScore[startSnap.id] = 0;
  heap.push(startSnap.id, Math.hypot(gx - graph.nodes[startSnap.id].x, gz - graph.nodes[startSnap.id].z) * 0.9);

  let found = false;
  while (heap.size > 0) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    if (cur === goalSnap.id) {
      found = true;
      break;
    }
    closed[cur] = 1;
    const node = graph.nodes[cur];
    const baseG = gScore[cur];
    for (const edge of node.edges) {
      if (closed[edge.to]) continue;
      const ng = baseG + edge.weight;
      if (ng < gScore[edge.to]) {
        gScore[edge.to] = ng;
        cameFrom[edge.to] = cur;
        cameEdge[edge.to] = edge;
        const nb = graph.nodes[edge.to];
        const h = Math.hypot(gx - nb.x, gz - nb.z) * 0.9;
        heap.push(edge.to, ng + h);
      }
    }
  }

  if (!found) {
    return straightFallback(from, to);
  }

  // Reconstruct path from goal -> start.
  const revIds: number[] = [];
  const revEdges: (GraphEdge | null)[] = [];
  let c = goalSnap.id;
  while (c !== -1) {
    revIds.push(c);
    revEdges.push(cameEdge[c]);
    c = cameFrom[c];
  }
  revIds.reverse();
  revEdges.reverse();

  const points: NavPoint[] = [];
  const edgeMeta: ({ cls: GraphEdge['cls']; crossingName?: string } | null)[] = [];

  if (Math.hypot(graph.nodes[revIds[0]].x - from.x, graph.nodes[revIds[0]].z - from.z) > 2) {
    points.push({ x: from.x, z: from.z });
    edgeMeta.push(null);
  }
  for (let i = 0; i < revIds.length; i++) {
    const node = graph.nodes[revIds[i]];
    const edge = revEdges[i];
    points.push({ x: node.x, z: node.z });
    edgeMeta.push(edge ? { cls: edge.cls, crossingName: edge.crossingName } : null);
  }
  const last = points[points.length - 1];
  if (Math.hypot(to.x - last.x, to.z - last.z) > 2) {
    points.push({ x: to.x, z: to.z });
    edgeMeta.push(null);
  }

  const cumDist = buildCumDist(points);
  const totalDist = cumDist[cumDist.length - 1];
  const { steps, crossings } = extractSteps(points, cumDist, edgeMeta, totalDist);
  return { points, cumDist, totalDist, steps, routed: true, crossings };
}

function pointAtS(route: NavRoute, targetS: number): NavPoint {
  const { points, cumDist } = route;
  if (targetS <= 0) return points[0];
  const last = points.length - 1;
  if (targetS >= cumDist[last]) return points[last];
  for (let i = 1; i <= last; i++) {
    if (cumDist[i] >= targetS) {
      const seg = Math.max(1e-6, cumDist[i] - cumDist[i - 1]);
      const t = (targetS - cumDist[i - 1]) / seg;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
        z: points[i - 1].z + (points[i].z - points[i - 1].z) * t,
      };
    }
  }
  return points[last];
}

export function sampleAheadPoints(route: NavRoute, fromS: number, maxLenM = 220, pos?: NavPoint): NavPoint[] {
  const out: NavPoint[] = [];
  if (pos) out.push({ x: pos.x, z: pos.z });
  const startS = Math.max(0, Math.min(route.totalDist, fromS + (pos ? 2 : 0)));
  const endS = Math.min(route.totalDist, fromS + maxLenM);
  if (endS <= startS) {
    out.push(pointAtS(route, route.totalDist));
    return out;
  }
  out.push(pointAtS(route, startS));
  for (let i = 0; i < route.points.length; i++) {
    const s = route.cumDist[i];
    if (s > startS + 1 && s < endS - 1) {
      out.push(route.points[i]);
    }
  }
  out.push(pointAtS(route, endS));
  return out;
}

export function formatNavDist(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  if (m >= 100) return `${Math.round(m / 10) * 10} m`;
  return `${Math.max(1, Math.round(m))} m`;
}

export function formatNavEta(sec: number): string {
  if (sec < 60) return '约 1 分钟';
  const mins = Math.round(sec / 60);
  if (mins >= 60) return `约 ${Math.floor(mins / 60)} 小时 ${mins % 60} 分`;
  return `约 ${mins} 分钟`;
}

/** Project player onto the active route and emit real-time Amap-style guidance. */
export function evaluateNavGuidance(
  route: NavRoute,
  pos: NavPoint,
  camYaw: number,
  speedMps = WALK_SPEED_MPS,
): NavGuidance {
  let bestDist2 = Infinity;
  let bestS = 0;

  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1];
    const b = route.points[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    let t = 0;
    if (len2 > 1e-6) {
      t = Math.max(0, Math.min(1, ((pos.x - a.x) * dx + (pos.z - a.z) * dz) / len2));
    }
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d2 = (pos.x - px) * (pos.x - px) + (pos.z - pz) * (pos.z - pz);
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestS = route.cumDist[i - 1] + Math.sqrt(len2) * t;
    }
  }

  const distFromRoute = Math.sqrt(bestDist2);
  const offRoute = route.routed && distFromRoute > OFF_ROUTE_M;
  // While off-route the projection onto the stale route would report a nonsense
  // remaining distance (e.g. "剩 10 m" after a long teleport). Report the straight-line
  // distance to the destination instead and mark the route as re-planning.
  const dest = route.points[route.points.length - 1];
  const straightDist = Math.hypot(dest.x - pos.x, dest.z - pos.z);
  const remainingDist = offRoute ? straightDist : Math.max(0, route.totalDist - bestS);
  const effSpeed = Math.max(2.2, speedMps);
  const etaSec = remainingDist / effSpeed;

  // Next upcoming maneuver ahead of the player.
  let nextStep = route.steps[route.steps.length - 1];
  for (const step of route.steps) {
    if (step.s > bestS + 8) {
      nextStep = step;
      break;
    }
  }
  const distToNext = Math.max(0, nextStep.s - bestS);

  let headline: string;
  if (offRoute) {
    headline = '已偏航 · 正在重新规划';
  } else if (remainingDist <= 24) {
    headline = '即将到达目的地';
  } else if (nextStep.maneuver === 'arrive') {
    headline = `直行 ${formatNavDist(remainingDist)} 到达`;
  } else if (distToNext <= 20) {
    headline = `前方 ${nextStep.instruction}`;
  } else if (nextStep.maneuver === 'bridge' || nextStep.maneuver === 'tunnel') {
    headline = `${formatNavDist(distToNext)} 后 · ${nextStep.instruction}`;
  } else if (nextStep.maneuver === 'straight') {
    headline = `直行 ${formatNavDist(distToNext)}`;
  } else {
    headline = `${formatNavDist(distToNext)} 后 · ${nextStep.instruction}`;
  }

  const lookS = Math.min(route.totalDist, bestS + Math.min(36, Math.max(12, remainingDist * 0.45)));
  const look = pointAtS(route, lookS);
  const targetYaw = Math.atan2(look.x - pos.x, look.z - pos.z);
  const arrowAngle = normalizeAngle(camYaw - targetYaw);

  const crossTag = route.crossings.length ? `经${route.crossings[0]} · ` : '';
  const subline = offRoute
    ? `正在重新规划路线 · 距目的地 ${formatNavDist(remainingDist)}`
    : `${crossTag}剩 ${formatNavDist(remainingDist)} · ${formatNavEta(etaSec)}`;

  const aheadPoints = sampleAheadPoints(route, bestS, 220, pos);
  return {
    route,
    remainingDist,
    nextStep,
    distToNext,
    headline,
    subline,
    progressS: bestS,
    arrowAngle,
    offRoute,
    etaSec,
    aheadPoints,
  };
}
