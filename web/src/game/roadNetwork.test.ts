import { describe, expect, it } from 'vitest';
import type { Manifest, Road } from './contentTypes';
import { collectRoadNodes, junctionNodeKey, roadNetwork } from './roadNetwork';

function miniManifest(roads: Road[], bridges: Manifest['bridges'] = []): Manifest {
  return {
    schema_version: 1, world_version: 't', content_version: 't', generated_at: '', source: 'test',
    tile_size_m: 800, grid: { cols: 1, rows: 1 }, world_span_m: 1000, world_span_x_m: 1000, world_span_z_m: 1000,
    budgets: {}, stats: { buildings: 0, road_segments: 0, water_bodies: 0, pois: 0 }, tiles: [],
    roads,
    water: { river: { name: 'x', polygons: [] }, lakes: [] }, bridges, landmarks: [],
    spawn: { id: 'x', x: 500, z: 500, yaw: 0 }, allowed_ids: [], attribution: {},
  };
}

describe('road graph', () => {
  it('buckets shared road vertices into junction nodes and only breaks paint on non-bridge surface roads', () => {
    const manifest = miniManifest([
      { class: 'arterial', width: 18, points: [[100, 500], [500, 500], [900, 500]] },
      { class: 'arterial', width: 12, points: [[500, 100], [500, 500], [500, 900]] },
      // A narrow local street shares the same node but is too narrow for a junction disc.
      { class: 'local', width: 4, points: [[500, 500], [700, 700]] },
    ]);
    const net = roadNetwork(manifest);
    const node = net.junctions.get(junctionNodeKey(500, 500))!;
    expect(node).toBeTruthy();
    expect([...node.roads].sort()).toEqual([0, 1]);
    expect(node.maxHalf).toBe(9);

    const horizontal = net.edges[0];
    const at = horizontal.frames.findIndex((f) => f.x === 500 && f.z === 500);
    expect(horizontal.junctionAt[at]).toBe(node);
    // Paint clears the wider crossing carriageway; kerbs clear only this edge's half-width.
    expect(horizontal.paintSkip).toContainEqual([400 - 15.4, 400 + 15.4]);
    expect(horizontal.kerbSkip).toContainEqual([400 - 11.4, 400 + 11.4]);
    // The 4 m local road never joins the junction map.
    expect(net.junctions.size).toBe(1);
  });

  it('breaks kerbs and paint at un-noded geometric crossings', () => {
    const manifest = miniManifest([
      { class: 'arterial', width: 14, points: [[100, 500], [900, 500]] },
      { class: 'arterial', width: 12, points: [[500, 100], [500, 900]] },
    ]);
    const net = roadNetwork(manifest);
    expect(net.junctions.size).toBe(0);
    const horizontal = net.edges[0];
    // Crossing road half-width (6) plus 0.8 m clearance, centred on the 400 m station.
    const paintH = horizontal.paintSkip.find(([a, b]) => a < 400 && b > 400)!;
    const kerbH = horizontal.kerbSkip.find(([a, b]) => a < 400 && b > 400)!;
    expect(paintH[0]).toBeCloseTo(393.2, 6);
    expect(paintH[1]).toBeCloseTo(406.8, 6);
    expect(kerbH[0]).toBeCloseTo(392.6, 6);
    expect(kerbH[1]).toBeCloseTo(407.4, 6);
    const vertical = net.edges[1];
    const paintV = vertical.paintSkip.find(([a, b]) => a < 400 && b > 400)!;
    const kerbV = vertical.kerbSkip.find(([a, b]) => a < 400 && b > 400)!;
    expect(paintV[0]).toBeCloseTo(392.2, 6);
    expect(paintV[1]).toBeCloseTo(407.8, 6);
    expect(kerbV[0]).toBeCloseTo(391.6, 6);
    expect(kerbV[1]).toBeCloseTo(408.4, 6);
  });

  it('clips surface road break ranges inside bridge decks', () => {
    const manifest = miniManifest(
      [{ class: 'local', width: 8, points: [[500, 100], [500, 900]] }],
      [{ id: 'br', name: 'bridge', kind: 'bridge', stamp_id: 's', x1: 400, z1: 500, x2: 600, z2: 500, half_width: 10 }],
    );
    manifest.crossing_geometry = {
      bridge_deck_length_pad: 80, tunnel_ramp_length: 78, tunnel_mouth_inset: 7.5,
      tunnel_mouth_min_half: 9, tunnel_ramp_wall_pad: 6.4,
    };
    const edge = roadNetwork(manifest).edges[0];
    // The 200 m deck spans the vertical road at station 400; the break clears half-width 10.5 m.
    expect(edge.paintSkip).toContainEqual([400 - 10.5, 400 + 10.5]);
    expect(edge.kerbSkip).toContainEqual([400 - 11.1, 400 + 11.1]);
  });

  it('restricts collectRoadNodes to accepted roads and is deterministic', () => {
    const manifest = miniManifest([
      { class: 'arterial', width: 16, points: [[0, 0], [100, 0]] },
      { class: 'arterial', width: 10, points: [[100, 0], [100, 100]] },
      { class: 'bridge', width: 12, points: [[100, 0], [200, 0]] },
    ]);
    const surface = collectRoadNodes(manifest, (r) => !r.crossing_id && r.class !== 'bridge');
    const key = junctionNodeKey(100, 0);
    expect(surface.get(key)!.roads.size).toBe(2);
    const once = roadNetwork(manifest);
    const twice = roadNetwork(manifest);
    expect(twice).toBe(once);
    expect(once.edges.map((e) => e.frames.length)).toEqual([2, 2, 2]);
  });

  it('treats straight way splits as continuations, not junctions', () => {
    const manifest = miniManifest([
      { class: 'arterial', width: 14, points: [[100, 500], [500, 500]] },
      // Width change on the same straight road is still a continuation, not an intersection.
      { class: 'arterial', width: 10, points: [[500, 500], [900, 500]] },
    ]);
    const net = roadNetwork(manifest);
    const key = junctionNodeKey(500, 500);
    expect(net.junctions.has(key)).toBe(false);
    for (const edge of net.edges) {
      expect(edge.paintSkip.some(([a, b]) => a < 400 && b > 400)).toBe(false);
      expect(edge.kerbSkip.some(([a, b]) => a < 400 && b > 400)).toBe(false);
    }
  });
});
