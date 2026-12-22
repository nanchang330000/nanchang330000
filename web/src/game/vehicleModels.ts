import * as THREE from 'three';

export interface VehiclePalette {
  body: number;
  accent: number;
  trim: number;
  seat: number;
  glass: number;
}

const PALETTES: Record<string, VehiclePalette> = {
  vh_ebike_shared: { body: 0xf2c14e, accent: 0x262b33, trim: 0xf7f1e3, seat: 0x2b2f36, glass: 0x384654 },
  vh_ebike_personal: { body: 0x2f9c8a, accent: 0x183a34, trim: 0xf1e4cd, seat: 0x3a2f26, glass: 0x384654 },
  vh_hongcheng_car: { body: 0xc8402e, accent: 0xf3e6cf, trim: 0xf7f1e3, seat: 0x2c3036, glass: 0x324250 },
  vh_ganjiang_bike: { body: 0x2b7a96, accent: 0x1b2a33, trim: 0xf1e4cd, seat: 0x5a3d2b, glass: 0x384654 },
};

export function vehiclePalette(vehicleId?: string, kind = 'ebike'): VehiclePalette {
  if (vehicleId && PALETTES[vehicleId]) return PALETTES[vehicleId];
  if (kind === 'car') return PALETTES.vh_hongcheng_car;
  if (kind === 'bike') return PALETTES.vh_ganjiang_bike;
  return PALETTES.vh_ebike_shared;
}

/** Procedural low-poly vehicle matching the city's stylised palette. Forward is +x. */
export function buildVehicleModel(kind = 'ebike', vehicleId?: string): THREE.Group {
  const p = vehiclePalette(vehicleId, kind);
  const group = new THREE.Group();
  group.name = `vehicle_${vehicleId ?? kind}`;
  const mats = new Map<number, THREE.MeshLambertMaterial>();
  const glowMats = new Map<number, THREE.MeshBasicMaterial>();
  const mat = (color: number): THREE.MeshLambertMaterial => {
    let m = mats.get(color);
    if (!m) { m = new THREE.MeshLambertMaterial({ color }); mats.set(color, m); }
    return m;
  };
  const glow = (color: number): THREE.MeshBasicMaterial => {
    let m = glowMats.get(color);
    if (!m) { m = new THREE.MeshBasicMaterial({ color, toneMapped: false }); glowMats.set(color, m); }
    return m;
  };
  const box = (w: number, h: number, d: number, color: number, x: number, y: number, z: number, rz = 0, basic = false): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), basic ? glow(color) : mat(color));
    mesh.position.set(x, y, z);
    if (rz) mesh.rotation.z = rz;
    group.add(mesh);
    return mesh;
  };
  const cyl = (rTop: number, rBot: number, h: number, color: number, x: number, y: number, z: number, rx = 0, rz = 0, seg = 10, basic = false): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), basic ? glow(color) : mat(color));
    mesh.position.set(x, y, z);
    mesh.rotation.x = rx;
    mesh.rotation.z = rz;
    group.add(mesh);
    return mesh;
  };
  const wheel = (x: number, r: number, width: number, hubColor: number, z = 0): void => {
    const tire = new THREE.Mesh(new THREE.TorusGeometry(r * 0.76, r * 0.24, 7, 16), mat(0x1f2226));
    tire.position.set(x, r, z);
    group.add(tire);
    cyl(r * 0.46, r * 0.46, width, hubColor, x, r, z, Math.PI / 2, 0, 10);
    const spokes = new THREE.Mesh(new THREE.BoxGeometry(r * 1.06, 0.05, width * 0.6), mat(hubColor));
    spokes.position.set(x, r, z);
    group.add(spokes);
  };

  if (kind === 'car') {
    // wheels + hubs
    for (const wx of [-1.14, 1.14]) {
      for (const wz of [-0.82, 0.82]) {
        wheel(wx, 0.36, 0.24, 0xc9c4b8, wz);
        const cap = cyl(0.2, 0.2, 0.27, p.accent, wx, 0.36, wz, Math.PI / 2, 0, 12);
        cap.scale.set(0.82, 1, 0.82);
      }
    }
    // lower body, hood, trunk (open-top cockpit so the driver is visible)
    box(3.46, 0.5, 1.64, p.body, 0, 0.73, 0);
    box(0.98, 0.2, 1.52, p.body, 1.28, 1.08, 0, -0.05);
    box(0.7, 0.22, 1.52, p.body, -1.36, 1.08, 0, 0.05);
    box(2.7, 0.1, 1.56, p.seat, 0, 0.48, 0);
    // cockpit walls, dashboard and rear bulkhead
    for (const pz of [-0.78, 0.78]) box(1.86, 0.22, 0.08, p.body, -0.12, 1.04, pz);
    box(0.3, 0.32, 1.5, p.body, 0.72, 1.1, 0);
    box(0.1, 0.05, 1.26, p.seat, 0.8, 1.27, 0);
    box(0.1, 0.3, 1.5, p.body, -0.98, 1.09, 0);
    // bench seat + backrest with cream piping
    box(0.66, 0.16, 1.0, p.seat, -0.22, 0.96, 0);
    box(0.16, 0.58, 1.0, p.seat, -0.58, 1.28, 0);
    box(0.04, 0.48, 0.86, p.accent, -0.49, 1.31, 0);
    // steering wheel + column
    const wheelMesh = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.032, 8, 22), mat(p.seat));
    wheelMesh.rotation.y = Math.PI / 2;
    wheelMesh.position.set(0.38, 1.15, 0);
    group.add(wheelMesh);
    box(0.04, 0.04, 0.46, p.seat, 0.38, 1.15, 0);
    box(0.04, 0.42, 0.04, p.seat, 0.38, 1.15, 0);
    cyl(0.024, 0.024, 0.3, p.seat, 0.55, 1.11, 0, 0, Math.PI / 2, 8);
    // low windshield + cream frame
    box(0.05, 0.5, 1.36, p.glass, 0.73, 1.5, 0, 0.34);
    for (const pz of [-0.68, 0.68]) box(0.06, 0.52, 0.06, p.accent, 0.73, 1.5, pz, 0.34);
    box(0.07, 0.07, 1.38, p.accent, 0.645, 1.745, 0);
    // bumpers + side trim
    box(0.22, 0.24, 1.7, p.seat, 1.72, 0.66, 0);
    box(0.22, 0.24, 1.7, p.seat, -1.72, 0.66, 0);
    for (const pz of [-0.83, 0.83]) box(2.86, 0.12, 0.03, p.accent, 0.02, 0.9, pz);
    // lights, grille, mirrors, plates
    for (const pz of [-0.54, 0.54]) {
      box(0.08, 0.16, 0.26, 0xffe6a8, 1.73, 0.92, pz, 0, true);
      box(0.08, 0.14, 0.24, 0xe8543e, -1.73, 0.94, pz, 0, true);
    }
    for (const pz of [-0.86, 0.86]) {
      box(0.12, 0.09, 0.12, p.seat, 0.68, 1.38, pz);
      box(0.06, 0.04, 0.16, p.accent, 0.68, 1.33, pz > 0 ? 0.79 : -0.79);
    }
    box(0.07, 0.15, 0.62, p.seat, 1.74, 0.7, 0);
    box(0.05, 0.14, 0.4, p.trim, 1.77, 0.58, 0);
    box(0.05, 0.14, 0.4, p.trim, -1.77, 0.6, 0);
    return group;
  }


  if (kind === 'bike') {
    // 赣江公路车：细管菱形车架、弯把、挡泥板与尾灯；骑行接触点与电单车保持一致
    const tube = (x1: number, y1: number, x2: number, y2: number, t: number, color: number, z = 0): THREE.Mesh => {
      const len = Math.hypot(x2 - x1, y2 - y1);
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, t, t), mat(color));
      mesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, z);
      mesh.rotation.z = ang;
      group.add(mesh);
      return mesh;
    };
    wheel(0.68, 0.37, 0.06, 0xc9c4b8);
    wheel(-0.68, 0.37, 0.07, 0x8e8c86);
    for (const wx of [-0.68, 0.68]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.016, 6, 24), mat(0xdfd9cc));
      rim.position.set(wx, 0.37, 0);
      group.add(rim);
      for (let i = 0; i < 4; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.014, 0.016), mat(0xd0ccc2));
        spoke.position.set(wx, 0.37, 0);
        spoke.rotation.z = (i / 4) * Math.PI;
        group.add(spoke);
      }
    }
    // diamond frame
    tube(-0.05, 0.45, 0.43, 0.78, 0.055, p.body);
    tube(-0.25, 0.96, 0.37, 1.02, 0.05, p.body);
    tube(-0.05, 0.45, -0.25, 0.96, 0.055, p.body);
    tube(-0.05, 0.45, -0.68, 0.37, 0.04, p.accent);
    tube(-0.26, 0.92, -0.68, 0.37, 0.032, p.accent);
    tube(0.37, 1.03, 0.47, 0.72, 0.07, p.accent);
    for (const pz of [-0.07, 0.07]) tube(0.47, 0.72, 0.68, 0.37, 0.04, p.accent, pz);
    // stem + drop handlebar + grips + bell
    tube(0.37, 1.02, 0.42, 1.15, 0.04, p.accent);
    cyl(0.026, 0.026, 0.5, p.accent, 0.43, 1.16, 0, Math.PI / 2, 0, 8);
    for (const pz of [-0.23, 0.23]) {
      cyl(0.024, 0.024, 0.22, p.accent, 0.46, 1.06, pz, 0, 0, 8);
      cyl(0.028, 0.028, 0.13, p.seat, 0.46, 0.97, pz, 0, 0, 8);
    }
    cyl(0.05, 0.05, 0.03, 0xe7b94f, 0.4, 1.19, 0.16, 0, 0, 12);
    // saddle + post
    cyl(0.028, 0.032, 0.36, p.accent, -0.24, 0.82, 0, 0, 0.14, 8);
    const saddle = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.28, 4, 10), mat(p.seat));
    saddle.rotation.z = Math.PI / 2;
    saddle.position.set(-0.24, 0.99, 0);
    group.add(saddle);
    // chainring, chain, cranks + pedals
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.018, 6, 20), mat(0xc9c4b8));
    ring.rotation.y = Math.PI / 2;
    ring.position.set(-0.05, 0.44, 0.07);
    group.add(ring);
    box(0.6, 0.022, 0.018, 0x2a2e33, -0.36, 0.42, 0.075);
    for (const side of [-1, 1]) {
      box(0.035, 0.26, 0.03, p.seat, -0.05, 0.44, side * 0.11, side * 0.55);
      box(0.16, 0.04, 0.12, p.accent, -0.05 + side * 0.11, 0.44 + side * 0.13, side * 0.18);
    }
    // frame bottle + fenders + rear rack + tail light + plate
    cyl(0.04, 0.04, 0.22, p.trim, 0.16, 0.68, 0.14, 0, -0.65, 10);
    box(0.56, 0.035, 0.16, p.trim, 0.68, 0.79, 0);
    box(0.56, 0.035, 0.16, p.trim, -0.68, 0.79, 0);
    box(0.44, 0.045, 0.26, p.accent, -0.76, 0.86, 0);
    for (const pz of [-0.1, 0.1]) box(0.04, 0.28, 0.04, p.accent, -0.86, 0.73, pz, -0.3);
    box(0.05, 0.08, 0.14, 0xdf2f22, -0.99, 0.86, 0, 0, true);
    box(0.04, 0.12, 0.2, p.trim, -0.98, 0.72, 0);
    // headlight
    const lamp = cyl(0.06, 0.072, 0.085, 0xffe4a3, 0.55, 0.96, 0, 0, Math.PI / 2, 12, true);
    lamp.scale.set(1, 1, 1.45);
    return group;
  }

  // ---- shared / personal e-bike ----
  wheel(0.62, 0.3, 0.11, 0xc9c4b8);
  wheel(-0.62, 0.3, 0.12, 0x8e8c86);
  // frame: floorboard, head tube, rear body
  box(0.82, 0.09, 0.42, p.body, -0.02, 0.44, 0);
  box(0.14, 0.7, 0.17, p.body, 0.5, 0.76, 0, -0.2);
  box(0.66, 0.32, 0.25, p.body, -0.38, 0.64, 0, 0.12);
  box(0.2, 0.12, 0.22, p.accent, 0.2, 0.5, 0);
  // forks
  for (const pz of [-0.09, 0.09]) box(0.07, 0.5, 0.05, p.accent, 0.61, 0.52, pz, -0.18);
  // seat + post (shifted forward so the rider's hips land on the saddle)
  cyl(0.035, 0.035, 0.32, p.accent, -0.24, 0.78, 0, 0, 0.16, 8);
  const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.36, 4, 10), mat(p.seat));
  seat.rotation.z = Math.PI / 2;
  seat.position.set(-0.24, 0.95, 0);
  group.add(seat);
  // rear rack + tail light + plate
  box(0.42, 0.05, 0.28, p.accent, -0.72, 0.7, 0);
  for (const pz of [-0.11, 0.11]) box(0.04, 0.3, 0.04, p.accent, -0.8, 0.56, pz, 0.25);
  box(0.06, 0.1, 0.16, 0xdf2f22, -0.94, 0.72, 0, 0, true);
  box(0.04, 0.13, 0.22, p.trim, -0.92, 0.5, 0);
  // swept-back handlebar + grips + display, within the rider's arm reach
  box(0.2, 0.06, 0.08, p.accent, 0.38, 1.09, 0, Math.PI * 0.75);
  cyl(0.032, 0.032, 0.58, p.accent, 0.32, 1.15, 0, Math.PI / 2, 0, 8);
  for (const pz of [-0.27, 0.27]) cyl(0.042, 0.042, 0.12, p.seat, 0.32, 1.15, pz, Math.PI / 2, 0, 8);
  box(0.06, 0.09, 0.2, p.seat, 0.38, 1.19, 0);
  // headlight
  const lamp = cyl(0.085, 0.1, 0.09, 0xffe4a3, 0.68, 0.88, 0, 0, Math.PI / 2, 12, true);
  lamp.scale.set(1, 1, 1.5);
  // front basket + rim
  box(0.3, 0.22, 0.36, 0xb98b56, 0.82, 0.92, 0);
  box(0.33, 0.04, 0.39, 0x8d6a3f, 0.82, 1.03, 0);
  // front fender
  box(0.02, 0.18, 0.14, p.trim, 0.52, 0.58, 0, -0.15);
  return group;
}
