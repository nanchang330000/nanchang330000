export interface SiteProp {
  id: string;
  kind: 'planter' | 'bench' | 'rack' | 'lamp' | 'sign';
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  h: number;
  r: number;
}

/**
 * Forecourt furniture around the spawn apartment: kept deterministic so the
 * rendered props and their colliders always agree. Every item sits well
 * outside the 8 m interaction ring around the spawn point.
 */
export function spawnSiteProps(spawn: { x: number; z: number }): SiteProp[] {
  const x = spawn.x;
  const z = spawn.z;
  return [
    { id: 'site_planter_w', kind: 'planter', x: x - 10.5, z: z - 8.5, yaw: 0.18, w: 3.2, d: 1.3, h: 1.15, r: 0 },
    { id: 'site_planter_n', kind: 'planter', x: x + 2.5, z: z - 16.0, yaw: 0, w: 4.2, d: 1.4, h: 1.15, r: 0 },
    { id: 'site_bench_e1', kind: 'bench', x: x + 9.0, z: z - 4.5, yaw: Math.PI / 2, w: 2.2, d: 0.72, h: 0.95, r: 0 },
    { id: 'site_bench_e2', kind: 'bench', x: x + 9.0, z: z - 10.5, yaw: Math.PI / 2, w: 2.2, d: 0.72, h: 0.95, r: 0 },
    { id: 'site_rack', kind: 'rack', x: x - 11.5, z: z - 1.0, yaw: 0.1, w: 3.6, d: 0.9, h: 1.05, r: 0 },
    { id: 'site_lamp_w', kind: 'lamp', x: x - 6.5, z: z - 14.5, yaw: 0, w: 0, d: 0, h: 5.5, r: 0.22 },
    { id: 'site_lamp_e', kind: 'lamp', x: x + 11.5, z: z - 13.5, yaw: 0, w: 0, d: 0, h: 5.5, r: 0.22 },
    { id: 'site_sign', kind: 'sign', x: x - 13.0, z: z - 9.0, yaw: 0.3, w: 1.8, d: 0.35, h: 2.4, r: 0 },
  ];
}
