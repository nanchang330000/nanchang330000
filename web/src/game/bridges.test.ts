import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { buildBridge, bridgeColliders, bridgeSideSpans, type BridgeMeta } from './bridges';
import { circleOverlaps, resolveGroundMove, type Collider } from './worldMath';
import type { Manifest } from './contentTypes';

const manifestPath = path.resolve(process.cwd(), '../world-build/manifest.json');
const hasWorld = fs.existsSync(manifestPath);
const manifest = hasWorld ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest) : null;

function flatManifest(span = 9000): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 12, rows: 12 }, world_span_m: span, budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 }, tiles: [], roads: [],
    water: { river: { name: '赣江', polygons: [] }, lakes: [] }, bridges: [], landmarks: [],
    spawn: { id: 'x', x: span / 2, z: span / 2, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

function triangleCount(group: THREE.Object3D): number {
  let tris = 0;
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return tris;
}

function geometryChecksum(group: THREE.Object3D): number {
  let sum = 0;
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 7) sum += pos.getX(i) + pos.getY(i) * 1.7 + pos.getZ(i) * 2.3;
  });
  return Math.round(sum * 1000);
}

function assertFiniteGeometry(group: THREE.Object3D): void {
  let meshes = 0;
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    const pos = mesh.geometry.attributes.position;
    expect(pos.count).toBeGreaterThan(0);
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Number.isFinite(pos.getZ(i))).toBe(true);
    }
  });
  expect(meshes).toBeGreaterThan(2);
}

const fixtures = [
  { id: 'br_bayidaqiao', kind: 'bridge', half_width: 32, span: 720, expectKind: 'cable' },
  { id: 'br_chaoyangdaqiao', kind: 'bridge', half_width: 28, span: 640, expectKind: 'cable' },
  { id: 'br_nanchangdaqiao', kind: 'bridge', half_width: 34, span: 760, expectKind: 'beam' },
  { id: 'br_honggu_tunnel', kind: 'tunnel', half_width: 20, span: 620, expectKind: 'tunnel' },
] as const;

describe('procedural bridges', () => {
  it('builds distinct cable-stayed, beam and tunnel structures', () => {
    for (const f of fixtures) {
      const group = buildBridge({
        id: f.id, name: f.id, kind: f.kind,
        x1: -f.span / 2, z1: 0, x2: f.span / 2, z2: 0, half_width: f.half_width,
      });
      const meta = group.userData.bridgeMeta as BridgeMeta;
      expect(group.name, f.id).toBe(`bridge_${f.id}`);
      expect(meta.kind, f.id).toBe(f.expectKind);
      expect(meta.width, f.id).toBe(f.half_width * 2);
      expect(meta.span, f.id).toBe(Math.round(f.span));
      assertFiniteGeometry(group);
      expect(triangleCount(group), f.id).toBeGreaterThan(f.expectKind === 'tunnel' ? 120 : 900);
      if (f.expectKind === 'cable') {
        expect(meta.pylons, f.id).toBe(2);
        expect(meta.cables, f.id).toBeGreaterThanOrEqual(40);
        expect(meta.lamps, f.id).toBeGreaterThan(15);
        expect(meta.piers, f.id).toBe(0);
      } else if (f.expectKind === 'beam') {
        expect(meta.piers, f.id).toBeGreaterThanOrEqual(3);
        expect(meta.lamps, f.id).toBeGreaterThan(15);
        expect(meta.cables, f.id).toBe(0);
      } else {
        expect(meta.lamps + meta.piers + meta.cables + meta.pylons, f.id).toBe(0);
      }
    }
  });

  it('aligns the deck with the crossing and spans the full river gap', () => {
    const group = buildBridge({
      id: 'br_bayidaqiao', name: '八一大桥', kind: 'bridge',
      x1: -300, z1: 120, x2: 420, z2: 520, half_width: 32,
    });
    expect(group.position.x).toBeCloseTo(60, 6);
    expect(group.position.z).toBeCloseTo(320, 6);
    expect(group.rotation.y).toBeCloseTo(-Math.atan2(400, 720), 6);
    const span = Math.hypot(720, 400);
    const savedRot = group.rotation.y;
    group.rotation.y = 0;
    group.position.set(0, 0, 0);
    group.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
    group.rotation.y = savedRot;
    expect(Math.abs(size.x - (span + 80))).toBeLessThan(6);
    expect(size.z).toBeGreaterThan(64);
    expect(size.y).toBeGreaterThan(50);
  });

  it('is deterministic and keeps draw calls low after material merging', () => {
    const def = {
      id: 'br_chaoyangdaqiao', name: '朝阳大桥', kind: 'bridge',
      x1: -320, z1: 0, x2: 320, z2: 0, half_width: 28,
    };
    const a = buildBridge(def);
    const b = buildBridge(def);
    expect(geometryChecksum(a)).toBe(geometryChecksum(b));
    expect(a.children.length).toBe(b.children.length);
    expect(a.children.length).toBeLessThanOrEqual(20);
    for (const child of a.children) {
      expect((child as THREE.Mesh).isMesh).toBe(true);
      expect(child.matrixAutoUpdate).toBe(false);
    }
  });

  it('uses detailed models for every bridge in the shipped manifest', () => {
    if (!manifest || !hasWorld) return;
    expect(manifest.bridges.length).toBe(4);
    const kinds = new Set<string>();
    for (const bridge of manifest.bridges) {
      const group = buildBridge(bridge);
      const meta = group.userData.bridgeMeta as BridgeMeta;
      assertFiniteGeometry(group);
      kinds.add(meta.kind);
      if (bridge.kind === 'tunnel') {
        expect(meta.kind, bridge.id).toBe('tunnel');
      } else {
        expect(group.children.length, bridge.id).toBeGreaterThanOrEqual(5);
        expect(triangleCount(group), bridge.id).toBeGreaterThan(1500);
        expect(meta.lamps, bridge.id).toBeGreaterThanOrEqual(20);
      }
    }
    expect(kinds).toEqual(new Set(['beam', 'cable', 'tunnel']));
  });
});

describe('bridge solid colliders', () => {
  const PLAYER = 0.65;

  it('deck parapets and lamp posts stop the player from walking off the bridge', () => {
    const bridge = {
      id: 'br_bayidaqiao', name: '八一大桥', kind: 'bridge',
      x1: 4000, z1: 4500, x2: 4800, z2: 4500, half_width: 32,
    };
    const cols: Collider[] = bridgeColliders([bridge]);
    expect(cols.length).toBeGreaterThan(20);
    // deck carriageway stays open for a car-sized circle
    expect(circleOverlaps(4400, 4500, 1.7, cols)).toBe(false);
    // walking sideways from mid-deck (between lamp posts) stops at the parapet, never beyond the deck edge
    const end = resolveGroundMove(4410, 4500, 4410, 4560, PLAYER, flatManifest(), cols, 0.3);
    const parapetInner = 32 - 0.34 - 0.21;
    expect(end.z).toBeLessThanOrEqual(4500 + parapetInner - PLAYER + 0.05);
    expect(end.z).toBeGreaterThanOrEqual(4500 + parapetInner - PLAYER - 0.05);
    expect(circleOverlaps(end.x, end.z, PLAYER, cols)).toBe(false);
    // a jump cannot clear the parapet rail either
    expect(circleOverlaps(4400, 4500 + 31.6, PLAYER, cols, 0.9)).toBe(true);
    // cable-stayed H-frame pylon pedestals block walking through the tower legs
    const tx = 4000 + 400 - 800 * 0.172;
    expect(circleOverlaps(tx, 4500 + 32 + 2.2, PLAYER, cols, 10)).toBe(true);
    expect(circleOverlaps(tx, 4500 - 32 - 2.2, PLAYER, cols, 10)).toBe(true);
    // beam-bridge deck railing pylons are also solid
    const beam = {
      id: 'br_nanchangdaqiao', name: '南昌大桥', kind: 'bridge',
      x1: 4000, z1: 4500, x2: 4800, z2: 4500, half_width: 34,
    };
    const beamCols = bridgeColliders([beam]);
    const count = Math.max(3, Math.round(800 / 118));
    const px = 4400 - 400 + 800 / (count + 1);
    expect(circleOverlaps(px, 4500 + 34 - 0.34, PLAYER, beamCols, 1.8)).toBe(true);
  });

  it('tunnel portal barriers and jambs are solid but the tunnel mouth stays walkable', () => {
    const tunnel = {
      id: 'br_honggu_tunnel', name: '红谷隧道', kind: 'tunnel',
      x1: 4000, z1: 4500, x2: 4400, z2: 4500, half_width: 20,
    };
    const cols: Collider[] = bridgeColliders([tunnel]);
    expect(cols.length).toBeGreaterThan(8);
    const manifest = flatManifest();
    // tunnel mouth centre (portal at x=4400) is open
    expect(circleOverlaps(4400, 4500, PLAYER, cols)).toBe(false);
    const through = resolveGroundMove(4390, 4500, 4450, 4500, PLAYER, manifest, cols, 0.3);
    expect(through.x).toBeGreaterThan(4449);
    // approach barrier wall at z = 4500 ± (mouthHalf + 2.9) blocks stepping off sideways
    const across = resolveGroundMove(4440, 4500, 4440, 4540, PLAYER, manifest, cols, 0.3);
    expect(across.z).toBeLessThan(4500 + 15.4 - 0.2 - PLAYER + 0.05);
    expect(circleOverlaps(across.x, across.z, PLAYER, cols)).toBe(false);
    // portal side wall blocks entering through the masonry beside the mouth
    expect(circleOverlaps(4400, 4500 + 14.1, PLAYER, cols, 0.9)).toBe(true);
  });

  it('every bridge in the shipped manifest carries solid colliders', () => {
    if (!manifest || !hasWorld) return;
    for (const bridge of manifest.bridges) {
      const cols = bridgeColliders([bridge], manifest.crossing_geometry, manifest);
      expect(cols.length, bridge.id).toBeGreaterThan(8);
      for (const c of cols) expect(c.h, bridge.id).toBeGreaterThan(0.9);
    }
  });

  it('opens parapet gaps where landward roads cross bridge approaches while keeping river spans solid', () => {
    if (!manifest || !hasWorld) return;
    for (const bridge of manifest.bridges) {
      if (bridge.kind === 'tunnel') continue;
      const spans = bridgeSideSpans(bridge, manifest, manifest.crossing_geometry);
      const cols = bridgeColliders([bridge], manifest.crossing_geometry, manifest);
      const dx = bridge.x2 - bridge.x1;
      const dz = bridge.z2 - bridge.z1;
      const span = Math.hypot(dx, dz);
      const len = span + (manifest.crossing_geometry?.bridge_deck_length_pad ?? 80);
      const yaw = -Math.atan2(dz, dx);
      const cx = (bridge.x1 + bridge.x2) / 2;
      const cz = (bridge.z1 + bridge.z2) / 2;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const toWorld = (lx: number, lz: number): [number, number] => [cx + lx * cos + lz * sin, cz - lx * sin + lz * cos];

      // At least one landward road crossing opens a real gap on each shipped river bridge.
      const totalGaps = (spans['-1'].length - 1) + (spans['1'].length - 1);
      expect(totalGaps, bridge.id).toBeGreaterThan(0);

      // Inside each gap, a player walks freely across the bridge edge with no parapet collider blocking them.
      for (const side of [-1, 1] as const) {
        const list = spans[side < 0 ? '-1' : '1'];
        for (let i = 0; i < list.length - 1; i++) {
          const midX = (list[i][1] + list[i + 1][0]) / 2;
          if (list[i + 1][0] - list[i][1] < 4.0) continue;
          const [wx, wz] = toWorld(midX, side * (bridge.half_width - 0.34));
          expect(circleOverlaps(wx, wz, PLAYER, cols), `${bridge.id} side=${side} lx=${midX}`).toBe(false);
        }
      }

      // Mid-river (lx=0) remains solidly fenced on both sides.
      for (const side of [-1, 1] as const) {
        const [wx, wz] = toWorld(0, side * (bridge.half_width - 0.34));
        expect(circleOverlaps(wx, wz, PLAYER, cols), `${bridge.id} mid-river side=${side}`).toBe(true);
      }

      // Keep total solid span strictly within deck bounds.
      for (const side of [-1, 1] as const) {
        for (const [a, b] of spans[side < 0 ? '-1' : '1']) {
          expect(a).toBeGreaterThanOrEqual(-len / 2 - 0.01);
          expect(b).toBeLessThanOrEqual(len / 2 + 0.01);
          expect(b).toBeGreaterThan(a);
        }
      }
    }
  });
});
