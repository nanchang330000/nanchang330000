import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createAvatar, createBlobShadow, type AvatarMount } from './avatar';
import type { AvatarAppearance } from './appearance';

function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function transformDigest(root: THREE.Object3D): string {
  const parts: string[] = [];
  root.traverse((o) => {
    const r = (n: number) => Number(n.toFixed(4)).toString();
    parts.push([
      o.type === 'Mesh' ? 'M' : o.type === 'Group' ? 'G' : 'O',
      o.visible ? 1 : 0,
      r(o.position.x), r(o.position.y), r(o.position.z),
      r(o.rotation.x), r(o.rotation.y), r(o.rotation.z),
      r(o.scale.x), r(o.scale.y), r(o.scale.z),
    ].join(','));
  });
  return fnv1a(parts.join('|'));
}

function meshStats(root: THREE.Object3D) {
  let meshes = 0;
  let vertices = 0;
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      meshes++;
      vertices += (o as THREE.Mesh).geometry.attributes.position.count;
    }
  });
  const box = new THREE.Box3().setFromObject(root);
  const r = (n: number) => Number(n.toFixed(4));
  return { meshes, vertices, min: box.min.toArray().map(r), max: box.max.toArray().map(r) };
}

const POSE_CASES: [number, string, boolean | AvatarMount, number?][] = [
  [0, 'idle', false], [1.2, 'walk', false], [2.5, 'run', false], [3.7, 'idle', false],
  [1.3, 'jump', false], [0.8, 'climb', false],
  [1.1, 'idle', 'car'], [1.1, 'idle', 'passenger_car'], [1.1, 'idle', 'bench'], [1.1, 'idle', 'bench', 0.5],
  [1.1, 'walk', 'passenger_two'], [0.5, 'walk', 'ebike'], [0.5, 'idle', 'bike'], [0.5, 'walk', 'bike'],
];

const LOOKS: Record<string, {
  primary?: string;
  accent?: string;
  pattern?: string;
  accessories?: string[];
  appearance?: Partial<AvatarAppearance>;
}> = {
  default: {},
  shortCap: { accessories: ['hat', 'glasses', 'headphones', 'mask'], appearance: { hairStyle: 'short', gender: 'boy', height: 'tall', headShape: 'square' } },
  bobPack: { primary: '#b83c32', accent: '#ffffff', pattern: 'chevron', accessories: ['pack'], appearance: { hairStyle: 'bob', gender: 'girl', height: 'petite', pants: 'khaki' } },
  bunScarf: { primary: '#264b73', accent: '#f2c14e', pattern: 'wave', accessories: ['scarf', 'glasses'], appearance: { hairStyle: 'bun', skin: 'wheat', hairColor: 'wine' } },
  ponytail: { pattern: 'grid', accessories: ['mask', 'headphones'], appearance: { hairStyle: 'ponytail', hairColor: 'silver', pants: 'grey' } },
};

const EXPECTED: Record<string, {
  initial: { stats: { meshes: number; vertices: number; min: number[]; max: number[] }; digest: string };
  poses: Record<string, string>;
}> = {
  default: {
    initial: { stats: { meshes: 29, vertices: 168681, min: [-0.2839, -0.0008, -0.2442], max: [0.2715, 1.8521, 0.1833] }, digest: '7dd11ef4' },
    poses: {
      '0:idle:false:': '7dd11ef4', '1.2:walk:false:': '9c51bff9', '2.5:run:false:': '27f03df8', '3.7:idle:false:': '21271408',
      '1.3:jump:false:': 'be78a335', '0.8:climb:false:': '2da795e0', '1.1:idle:car:': '839888b2', '1.1:idle:passenger_car:': 'fa7d0714',
      '1.1:idle:bench:': '5f487a67', '1.1:idle:bench:0.5': '2cf78467', '1.1:walk:passenger_two:': '8d6b7ece', '0.5:walk:ebike:': '3d328959',
      '0.5:idle:bike:': '92a22a48', '0.5:walk:bike:': '0afc0d1a',
    },
  },
  shortCap: {
    initial: { stats: { meshes: 27, vertices: 166041, min: [-0.3159, -0.0009, -0.2153], max: [0.3027, 1.9806, 0.1888] }, digest: '143b1924' },
    poses: {
      '0:idle:false:': '143b1924', '1.2:walk:false:': 'e7aebc2c', '2.5:run:false:': '0e90789f', '3.7:idle:false:': '128bb51a',
      '1.3:jump:false:': '5eef9943', '0.8:climb:false:': '1a9b0344', '1.1:idle:car:': 'ecbccd3d', '1.1:idle:passenger_car:': 'f563341b',
      '1.1:idle:bench:': '4e467748', '1.1:idle:bench:0.5': '684cd8dc', '1.1:walk:passenger_two:': '2927fee6', '0.5:walk:ebike:': 'fcdd26c8',
      '0.5:idle:bike:': 'dbc8e21c', '0.5:walk:bike:': '01020917',
    },
  },
  bobPack: {
    initial: { stats: { meshes: 29, vertices: 168681, min: [-0.2514, -0.0008, -0.2269], max: [0.2399, 1.7224, 0.17] }, digest: '3d32b7d7' },
    poses: {
      '0:idle:false:': '3d32b7d7', '1.2:walk:false:': '70856346', '2.5:run:false:': '1acb586f', '3.7:idle:false:': 'b817dff3',
      '1.3:jump:false:': 'b7a8e11c', '0.8:climb:false:': '54c07795', '1.1:idle:car:': '53b9e198', '1.1:idle:passenger_car:': 'a70965b6',
      '1.1:idle:bench:': '5588239e', '1.1:idle:bench:0.5': 'fec88932', '1.1:walk:passenger_two:': '491406a9', '0.5:walk:ebike:': 'c88175c5',
      '0.5:idle:bike:': '0fa1204a', '0.5:walk:bike:': 'f2b3774e',
    },
  },
  bunScarf: {
    initial: { stats: { meshes: 28, vertices: 161097, min: [-0.2839, -0.0008, -0.2521], max: [0.2715, 1.8521, 0.1833] }, digest: 'f503197a' },
    poses: {
      '0:idle:false:': 'f503197a', '1.2:walk:false:': '57dd1431', '2.5:run:false:': '944e9bc4', '3.7:idle:false:': '1a557098',
      '1.3:jump:false:': 'b10a47d9', '0.8:climb:false:': 'a6b4708c', '1.1:idle:car:': '040c3134', '1.1:idle:passenger_car:': '6c3bd4c2',
      '1.1:idle:bench:': '438655c3', '1.1:idle:bench:0.5': '28395273', '1.1:walk:passenger_two:': '541cec5c', '0.5:walk:ebike:': '89208316',
      '0.5:idle:bike:': 'a6ca33ae', '0.5:walk:bike:': '63dc6cdd',
    },
  },
  ponytail: {
    initial: { stats: { meshes: 29, vertices: 164493, min: [-0.2839, -0.0008, -0.3361], max: [0.2715, 1.8521, 0.1833] }, digest: '789d708f' },
    poses: {
      '0:idle:false:': '789d708f', '1.2:walk:false:': 'a72b9a1d', '2.5:run:false:': 'd4b3397c', '3.7:idle:false:': 'ae62bd7c',
      '1.3:jump:false:': '506336ef', '0.8:climb:false:': '9cfd1750', '1.1:idle:car:': '5cf98c1c', '1.1:idle:passenger_car:': 'd3032fca',
      '1.1:idle:bench:': '54dfd615', '1.1:idle:bench:0.5': '35f454fd', '1.1:walk:passenger_two:': '0b1c891e', '0.5:walk:ebike:': '941566f1',
      '0.5:idle:bike:': '69a14848', '0.5:walk:bike:': '5d91feea',
    },
  },
};

describe('procedural avatar model', () => {
  const prevDocument = (globalThis as { document?: unknown }).document;

  beforeAll(() => {
    const noop = () => {};
    const gradient = { addColorStop: noop };
    const ctx = new Proxy({}, {
      get: (_t, prop) => (prop === 'createLinearGradient' || prop === 'createRadialGradient') ? () => gradient : noop,
      set: () => true,
    });
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }),
    };
  });

  afterAll(() => {
    if (prevDocument === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDocument;
  });

  for (const [key, cfg] of Object.entries(LOOKS)) {
    it(`keeps mesh assembly, bounds and pose transforms for ${key}`, () => {
      const statuses: string[] = [];
      const avatar = createAvatar(cfg.primary, cfg.accent, cfg.pattern, {
        accessories: cfg.accessories,
        appearance: cfg.appearance,
        useVrm: false,
        onStatus: (s) => statuses.push(s),
      });
      expect(statuses).toEqual(['ready']);
      expect(meshStats(avatar.group)).toEqual(EXPECTED[key].initial.stats);
      expect(transformDigest(avatar.group)).toBe(EXPECTED[key].initial.digest);

      for (const [t, anim, mount, seatHeight] of POSE_CASES) {
        avatar.pose(t, anim, mount, false, seatHeight);
        expect(transformDigest(avatar.group)).toBe(EXPECTED[key].poses[`${t}:${anim}:${String(mount)}:${seatHeight ?? ''}`]);
      }

      expect(avatar.updateLook?.('#ffffff', '#000000', {})).toBe(false);

      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      avatar.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          geometries.add(mesh.geometry);
          materials.add(mesh.material as THREE.Material);
        }
      });
      let disposedGeos = 0;
      let disposedMats = 0;
      geometries.forEach((g) => g.addEventListener('dispose', () => { disposedGeos++; }));
      materials.forEach((m) => m.addEventListener('dispose', () => { disposedMats++; }));
      avatar.dispose();
      avatar.dispose();
      expect(disposedGeos).toBeGreaterThan(0);
      expect(disposedMats).toBe(1);
    });
  }


  it('keeps soles flush with the ground plane for every silhouette', () => {
    for (const cfg of Object.values(LOOKS)) {
      const avatar = createAvatar(cfg.primary, cfg.accent, cfg.pattern, {
        accessories: cfg.accessories,
        appearance: cfg.appearance,
        useVrm: false,
      });
      avatar.pose(0, 'idle', false);
      const box = new THREE.Box3().setFromObject(avatar.group);
      expect(box.min.y).toBeGreaterThan(-0.02);
      expect(box.min.y).toBeLessThan(0.01);
      avatar.dispose();
    }
  });

  it('mounts all ten accessory ids without throwing', () => {
    const ids = ['hat', 'beret', 'hairclip', 'glasses', 'roundGlasses', 'pack', 'tote', 'mask', 'headphones', 'scarf'];
    const base = meshStats(createAvatar(undefined, undefined, 'band', { accessories: [], useVrm: false }).group).meshes;
    for (const id of ids) {
      const avatar = createAvatar(undefined, undefined, 'band', { accessories: [id], useVrm: false });
      expect(meshStats(avatar.group).meshes).toBeGreaterThanOrEqual(base);
      avatar.dispose();
    }
  });

  it('scales height and head shape independently', () => {
    const headWidth = (root: THREE.Object3D): number => {
      root.updateMatrixWorld(true);
      let maxX = 0;
      const v = new THREE.Vector3();
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const pos = mesh.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
          if (v.y > 1.45 && Math.abs(v.x) > maxX) maxX = Math.abs(v.x);
        }
      });
      return maxX;
    };
    const std = createAvatar(undefined, undefined, 'band', { appearance: { height: 'standard', headShape: 'standard' }, useVrm: false });
    const tall = createAvatar(undefined, undefined, 'band', { appearance: { height: 'tall', headShape: 'standard' }, useVrm: false });
    const round = createAvatar(undefined, undefined, 'band', { appearance: { height: 'standard', headShape: 'round' }, useVrm: false });
    expect(meshStats(tall.group).max[1]).toBeGreaterThan(meshStats(std.group).max[1]);
    expect(headWidth(round.group)).toBeGreaterThan(headWidth(std.group));
    std.dispose(); tall.dispose(); round.dispose();
  });

  it('builds the shared soft blob shadow disc', () => {
    const blob = createBlobShadow();
    blob.geometry.computeBoundingSphere();
    expect(blob.rotation.x).toBe(-Math.PI / 2);
    expect((blob.material as THREE.MeshBasicMaterial).opacity).toBe(0.42);
    expect(blob.geometry.boundingSphere?.radius).toBeCloseTo(0.46, 6);
  });
});
