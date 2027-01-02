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
    initial: { stats: { meshes: 24, vertices: 134050, min: [-0.2885, -0.0004, -0.254], max: [0.2885, 1.8808, 0.214] }, digest: 'dc239d2d' },
    poses: {
      '0:idle:false:': 'dc239d2d', '1.2:walk:false:': '422c1604', '2.5:run:false:': '295a7e05', '3.7:idle:false:': '0d5ba598',
      '1.3:jump:false:': '3e9e3dfa', '0.8:climb:false:': 'e72a2cdf', '1.1:idle:car:': '9dfa8a28', '1.1:idle:passenger_car:': 'ae5847ce',
      '1.1:idle:bench:': '3c98e13d', '1.1:idle:bench:0.5': '0188f1f5', '1.1:walk:passenger_two:': 'ec21f220',
      '0.5:walk:ebike:': '7b7e1557', '0.5:idle:bike:': '7b0ff9ac', '0.5:walk:bike:': '20c4d61c',
    },
  },
  shortCap: {
    initial: { stats: { meshes: 21, vertices: 138706, min: [-0.3209, -0.0004, -0.2116], max: [0.3209, 2.0009, 0.2921] }, digest: '444abfe6' },
    poses: {
      '0:idle:false:': '444abfe6', '1.2:walk:false:': '3ddb3cb0', '2.5:run:false:': '1216e9a1', '3.7:idle:false:': 'c806feaa',
      '1.3:jump:false:': '36f4b959', '0.8:climb:false:': '4d3dbed8', '1.1:idle:car:': '5c5e034d', '1.1:idle:passenger_car:': 'b9ac3d87',
      '1.1:idle:bench:': '3ed85082', '1.1:idle:bench:0.5': 'd39a5e22', '1.1:walk:passenger_two:': '779412f2',
      '0.5:walk:ebike:': '8b503de4', '0.5:idle:bike:': '4a5b4ade', '0.5:walk:bike:': '81de210b',
    },
  },
  bobPack: {
    initial: { stats: { meshes: 24, vertices: 136330, min: [-0.2557, -0.0004, -0.2362], max: [0.2557, 1.7491, 0.1991] }, digest: '9cc73c34' },
    poses: {
      '0:idle:false:': '9cc73c34', '1.2:walk:false:': '7a58ea69', '2.5:run:false:': 'e8493666', '3.7:idle:false:': '7774dc5b',
      '1.3:jump:false:': '5523bb3f', '0.8:climb:false:': '209cab66', '1.1:idle:car:': 'f2fcee3f', '1.1:idle:passenger_car:': '0f0dcd89',
      '1.1:idle:bench:': '20ed10e4', '1.1:idle:bench:0.5': 'e15d7fd8', '1.1:walk:passenger_two:': '96c269d3',
      '0.5:walk:ebike:': '267f4ef6', '0.5:idle:bike:': '2a1c4b0f', '0.5:walk:bike:': '31d629e1',
    },
  },
  bunScarf: {
    initial: { stats: { meshes: 24, vertices: 125422, min: [-0.2885, -0.0004, -0.2853], max: [0.2885, 1.8808, 0.214] }, digest: 'c3540276' },
    poses: {
      '0:idle:false:': 'c3540276', '1.2:walk:false:': '450e1fc1', '2.5:run:false:': '4755d31a', '3.7:idle:false:': '6f348455',
      '1.3:jump:false:': 'c7e0d3c5', '0.8:climb:false:': 'cd7509dc', '1.1:idle:car:': '05aae881', '1.1:idle:passenger_car:': 'e120bbdb',
      '1.1:idle:bench:': '19219ca8', '1.1:idle:bench:0.5': '5b42e680', '1.1:walk:passenger_two:': '836a163b',
      '0.5:walk:ebike:': '830a1d3d', '0.5:idle:bike:': 'd4a55669', '0.5:walk:bike:': '369f4426',
    },
  },
  ponytail: {
    initial: { stats: { meshes: 23, vertices: 125962, min: [-0.2885, -0.0004, -0.3636], max: [0.2885, 1.8808, 0.214] }, digest: 'f1ee768e' },
    poses: {
      '0:idle:false:': 'f1ee768e', '1.2:walk:false:': '18eaf5c2', '2.5:run:false:': '929d2fa3', '3.7:idle:false:': 'e6628f24',
      '1.3:jump:false:': '655276d0', '0.8:climb:false:': 'e26a02dd', '1.1:idle:car:': 'd2ad97aa', '1.1:idle:passenger_car:': '44858974',
      '1.1:idle:bench:': '96576d6f', '1.1:idle:bench:0.5': 'fa5979b7', '1.1:walk:passenger_two:': '9e030174',
      '0.5:walk:ebike:': 'aeb4d4c7', '0.5:idle:bike:': '75d149da', '0.5:walk:bike:': 'e10bc1d0',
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

  it('builds the shared soft blob shadow disc', () => {
    const blob = createBlobShadow();
    blob.geometry.computeBoundingSphere();
    expect(blob.rotation.x).toBe(-Math.PI / 2);
    expect((blob.material as THREE.MeshBasicMaterial).opacity).toBe(0.42);
    expect(blob.geometry.boundingSphere?.radius).toBeCloseTo(0.46, 6);
  });
});
