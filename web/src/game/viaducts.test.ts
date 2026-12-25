import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildViaducts, isElevatedRoad, VIADUCT, viaductDeckY } from './viaducts';
import type { Manifest } from './contentTypes';

function demoManifest(): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 1, rows: 1 }, world_span_m: 600,
    world_span_x_m: 600, world_span_z_m: 600, budgets: {},
    stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 }, tiles: [],
    roads: [
      { class: 'bridge', layer: 1, width: 14, points: [[20, 300], [580, 300]] },
      { class: 'bridge', width: 8, points: [[300, 40], [300, 120]] },
    ],
    water: { river: { name: '赣江', polygons: [] }, lakes: [] }, bridges: [], landmarks: [],
    spawn: { id: 'x', x: 0, z: 0, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

describe('elevated viaducts', () => {
  it('classifies only layer >= 1 bridge ways as elevated', () => {
    expect(isElevatedRoad({ class: 'bridge', layer: 1, width: 10, points: [] })).toBe(true);
    expect(isElevatedRoad({ class: 'bridge', layer: 0, width: 10, points: [] })).toBe(false);
    expect(isElevatedRoad({ class: 'bridge', width: 10, points: [] })).toBe(false);
    expect(isElevatedRoad({ class: 'arterial', layer: 2, width: 10, points: [] })).toBe(false);
    expect(viaductDeckY(1)).toBeCloseTo(VIADUCT.baseDeckY, 3);
    expect(viaductDeckY(2) - viaductDeckY(1)).toBeCloseTo(VIADUCT.levelHeight, 3);
  });

  it('builds a raised deck with ramps, parapets, piers and lane paint', () => {
    const build = buildViaducts(demoManifest());
    expect(build).toBeTruthy();
    expect(build!.roads).toBe(1);
    const deck = build!.deck;
    deck.computeBoundingBox();
    expect(deck.boundingBox!.max.y).toBeCloseTo(VIADUCT.baseDeckY, 2);
    // both ends taper to grade, so the deck starts at y=0 at the endpoints
    expect(deck.boundingBox!.min.y).toBeCloseTo(0, 2);
    const nor = deck.attributes.normal;
    expect(nor).toBeTruthy();
    let upNormals = 0;
    for (let i = 0; i < nor.count; i++) if (nor.getY(i) > 0.9) upNormals++;
    expect(upNormals).toBe(nor.count);
    const structure = build!.structure;
    structure.computeBoundingBox();
    expect(structure.boundingBox!.max.y).toBeGreaterThan(VIADUCT.baseDeckY + VIADUCT.barrierHeight - 0.05);
    expect(structure.boundingBox!.min.y).toBeCloseTo(-VIADUCT.deckThickness, 2);
    expect(structure.attributes.color).toBeTruthy();
    expect(structure.attributes.color.count).toBe(structure.attributes.position.count);
    expect(deck.attributes.uv.count).toBe(deck.attributes.position.count);
    expect(build!.markings).toBeTruthy();
    expect(build!.markings!.attributes.color.count).toBe(build!.markings!.attributes.position.count);
    build!.markings!.computeBoundingBox();
    expect(build!.markings!.boundingBox!.max.y).toBeGreaterThan(VIADUCT.baseDeckY);
    expect(build!.colliders.length).toBeGreaterThan(2);
    for (const c of build!.colliders) {
      expect(Number.isFinite(c.x) && Number.isFinite(c.z) && Number.isFinite(c.h)).toBe(true);
      expect(c.h).toBeGreaterThanOrEqual(1);
    }
    // Walk underneath the high middle deck at y=0 without snapping onto the 5.8m deck.
    expect(build!.surfaceAt(300, 300, 0)).toBeNull();
    // On the elevated deck, surfaceAt keeps the player on top and side parapets guard the edges.
    const top = build!.surfaceAt(300, 300, VIADUCT.baseDeckY);
    expect(top?.y).toBeCloseTo(VIADUCT.baseDeckY, 2);
    expect(build!.sideCollidersNear(300, 300, VIADUCT.baseDeckY).length).toBeGreaterThanOrEqual(2);
    // Ramp toe starts at grade (walkable & open), mid-ramp lifts cleanly and blocks sideways clipping.
    const toe = build!.surfaceAt(22, 300, 0);
    expect(toe?.ramp).toBe(true);
    expect(toe!.y).toBeLessThan(0.5);
    expect(build!.sideCollidersNear(20, 300, 0).length).toBe(0);
    expect(build!.sideCollidersNear(36, 300, 0).length).toBeGreaterThanOrEqual(2);
    // Pier collider width matches the rendered pier cross-section.
    const expectedAcross = Math.max(VIADUCT.pierAcrossMin, Math.min(VIADUCT.pierAcrossMax, 7 * 0.24));
    expect(build!.colliders[0].d).toBeCloseTo(expectedAcross, 3);
  });

  it('keeps full height where two elevated ways meet', () => {
    const manifest = demoManifest();
    manifest.roads = [
      { class: 'bridge', layer: 1, width: 14, points: [[20, 300], [300, 300]] },
      { class: 'bridge', layer: 1, width: 14, points: [[300, 300], [580, 300]] },
    ];
    const build = buildViaducts(manifest);
    expect(build).toBeTruthy();
    const pos = build!.deck.attributes.position;
    let atJoint = 0;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getX(i) - 300) < 0.2) atJoint = Math.max(atJoint, pos.getY(i));
    }
    expect(atJoint).toBeCloseTo(VIADUCT.baseDeckY, 2);
  });

  it('reads the built manifest as real elevated roads', () => {
    const manifestPath = path.resolve(process.cwd(), '../world-build/manifest.json');
    if (!fs.existsSync(manifestPath)) return;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
    const build = buildViaducts(manifest);
    expect(build).toBeTruthy();
    expect(build!.roads).toBeGreaterThan(100);
    expect(build!.lengthM).toBeGreaterThan(40000);
    expect(build!.colliders.length).toBeGreaterThan(500);
    const pos = build!.deck.attributes.position;
    expect(pos.count).toBeGreaterThan(10000);
    let maxY = 0;
    let minY = Infinity;
    for (let i = 0; i < pos.count; i++) {
      maxY = Math.max(maxY, pos.getY(i));
      minY = Math.min(minY, pos.getY(i));
      expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
    }
    expect(maxY).toBeCloseTo(viaductDeckY(3), 1);
    expect(minY).toBeGreaterThanOrEqual(-0.01);
  });
});
