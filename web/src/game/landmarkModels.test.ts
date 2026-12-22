import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { adaptLandmarkModel, LANDMARK_MODEL_FILES, loadLandmarkModel } from './landmarkModels';
import type { ContentPack } from './contentTypes';

const root = path.resolve(process.cwd(), '..');
const content = JSON.parse(fs.readFileSync(path.join(root, 'content/content.json'), 'utf8')) as ContentPack;

function glbJson(file: string): { doc: Record<string, any>; bytes: number } {
  const data = fs.readFileSync(path.join(process.cwd(), 'public', file));
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  expect(view.getUint32(0, true)).toBe(0x46546c67);
  expect(view.getUint32(4, true)).toBe(2);
  expect(view.getUint32(8, true)).toBe(data.length);
  const jsonLen = view.getUint32(12, true);
  expect(view.getUint32(16, true)).toBe(0x4e4f534a);
  return { doc: JSON.parse(new TextDecoder().decode(data.subarray(20, 20 + jsonLen))), bytes: data.length };
}

describe('Blender hero landmark models', () => {
  it('maps every override to a shipped landmark and a compact Draco GLB', () => {
    const landmarkIds = new Set(content.landmarks.map((l) => l.id));
    const entries = Object.entries(LANDMARK_MODEL_FILES);
    expect(entries.length).toBeGreaterThanOrEqual(1);
    for (const [id, file] of entries) {
      expect(landmarkIds.has(id), id).toBe(true);
      const full = path.join(process.cwd(), 'public', file);
      expect(fs.existsSync(full), full).toBe(true);
      const { doc, bytes } = glbJson(file);
      expect(bytes, file).toBeLessThan(1_500_000);
      expect(doc.extensionsUsed).toContain('KHR_draco_mesh_compression');
      expect(doc.images ?? []).toHaveLength(0);
      expect(doc.textures ?? []).toHaveLength(0);
      expect(doc.nodes.every((n: Record<string, unknown>) => typeof n.mesh === 'number'), `${file} empty node`).toBe(true);
      expect(doc.materials.length, file).toBeGreaterThanOrEqual(15);
      expect(doc.materials.length, file).toBeLessThanOrEqual(30);
      let tris = 0;
      let minY = Infinity;
      let maxY = -Infinity;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const mesh of doc.meshes as { primitives: any[] }[]) {
        for (const prim of mesh.primitives) {
          tris += doc.accessors[prim.indices].count / 3;
          const pos = doc.accessors[prim.attributes.POSITION];
          minX = Math.min(minX, pos.min[0]);
          maxX = Math.max(maxX, pos.max[0]);
          minY = Math.min(minY, pos.min[1]);
          maxY = Math.max(maxY, pos.max[1]);
          minZ = Math.min(minZ, pos.min[2]);
          maxZ = Math.max(maxZ, pos.max[2]);
        }
      }
      expect(tris, file).toBeGreaterThan(30_000);
      expect(tris, file).toBeLessThan(150_000);
      if (id === 'lm_tengwangge') {
        expect(maxX - minX).toBeGreaterThan(70);
        expect(maxX - minX).toBeLessThan(90);
        expect(maxY - minY).toBeGreaterThan(55);
        expect(maxY - minY).toBeLessThan(62);
        expect(maxZ - minZ).toBeGreaterThan(55);
        expect(maxZ - minZ).toBeLessThan(72);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
      if (id === 'lm_shengjinta') {
        expect(maxX - minX).toBeGreaterThan(48);
        expect(maxX - minX).toBeLessThan(58);
        expect(maxY - minY).toBeGreaterThan(48);
        expect(maxY - minY).toBeLessThan(55);
        expect(maxZ - minZ).toBeGreaterThan(46);
        expect(maxZ - minZ).toBeLessThan(56);
        expect(minY).toBeGreaterThanOrEqual(-0.5);
        expect(minY).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('converts PBR materials to shared Lambert materials without losing emissive or double sides', () => {
    const rootGroup = new THREE.Group();
    const src = new THREE.MeshStandardMaterial({
      name: 'roof_green', color: 0x2c7a5c, roughness: 0.42,
      emissive: 0x112233, emissiveIntensity: 1.4, side: THREE.DoubleSide,
    });
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), src);
    const b = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), src);
    const noNormals = new THREE.Mesh(new THREE.BufferGeometry(), src);
    noNormals.geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    rootGroup.add(a, b, noNormals);
    const adapted = adaptLandmarkModel(rootGroup);
    expect(adapted).toBe(rootGroup);
    const ma = a.material as unknown as THREE.MeshLambertMaterial;
    const mb = b.material as unknown as THREE.MeshLambertMaterial;
    expect(ma).toBeInstanceOf(THREE.MeshLambertMaterial);
    expect(ma).toBe(mb);
    expect(ma.name).toBe('roof_green');
    expect(ma.color.getHex()).toBe(0x2c7a5c);
    expect(ma.emissive.getHex()).toBe(0x112233);
    expect(ma.emissiveIntensity).toBeCloseTo(1.4, 6);
    expect(ma.side).toBe(THREE.DoubleSide);
    expect(noNormals.geometry.attributes.normal).toBeTruthy();

    const single = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    const wrapped = adaptLandmarkModel(single);
    expect(wrapped).toBeInstanceOf(THREE.Group);
    expect(wrapped.children).toContain(single);
    expect(single.material).toBeInstanceOf(THREE.MeshLambertMaterial);
  });

  it('returns null for unknown landmark ids without fetching', async () => {
    const loader = {} as Parameters<typeof loadLandmarkModel>[1];
    await expect(loadLandmarkModel('lm_unknown', loader)).resolves.toBeNull();
  });
});
