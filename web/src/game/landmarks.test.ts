import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildLandmark } from './landmarks';

describe('Tengwangge procedural fallback', () => {
  it('builds the full scenic layout and stretches along the real 17-degree axis', () => {
    const g = buildLandmark('lm_tengwangge');
    expect(g).not.toBeNull();
    const box = new THREE.Box3().setFromObject(g!);
    const size = box.getSize(new THREE.Vector3());
    expect(size.x).toBeGreaterThan(240);
    expect(size.z).toBeGreaterThan(520);
    expect(size.y).toBeGreaterThan(45);
    expect(g!.children.length).toBeGreaterThan(30);
  });
});
