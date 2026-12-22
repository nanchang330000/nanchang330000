import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildVehicleModel, vehiclePalette } from './vehicleModels';

describe('vehicle models', () => {
  it('builds a detailed e-bike and car with sane dimensions and forward +x orientation', () => {
    const ebike = buildVehicleModel('ebike', 'vh_ebike_shared');
    const car = buildVehicleModel('car', 'vh_hongcheng_car');
    let ebikeMeshes = 0;
    ebike.traverse((o) => { if ((o as THREE.Mesh).isMesh) ebikeMeshes++; });
    let carMeshes = 0;
    car.traverse((o) => { if ((o as THREE.Mesh).isMesh) carMeshes++; });
    expect(ebikeMeshes).toBeGreaterThan(18);
    expect(carMeshes).toBeGreaterThan(25);

    const eb = new THREE.Box3().setFromObject(ebike);
    const es = eb.getSize(new THREE.Vector3());
    expect(es.x).toBeGreaterThan(1.6);
    expect(es.x).toBeLessThan(2.2);
    expect(es.z).toBeLessThan(0.8);
    expect(es.y).toBeGreaterThan(0.85);
    expect(es.y).toBeLessThan(1.4);

    const cb = new THREE.Box3().setFromObject(car);
    const cs = cb.getSize(new THREE.Vector3());
    expect(cs.x).toBeGreaterThan(3.4);
    expect(cs.x).toBeLessThan(3.9);
    expect(cs.z).toBeGreaterThan(1.6);
    expect(cs.z).toBeLessThan(2.0);
    expect(cs.y).toBeGreaterThan(1.5);
    expect(cs.y).toBeLessThan(2.1);
  });

  it('gives each vehicle its own palette with distinct body colours', () => {
    const shared = vehiclePalette('vh_ebike_shared', 'ebike');
    const personal = vehiclePalette('vh_ebike_personal', 'ebike');
    const car = vehiclePalette('vh_hongcheng_car', 'car');
    expect(new Set([shared.body, personal.body, car.body]).size).toBe(3);
    expect(vehiclePalette(undefined, 'car')).toEqual(car);
    expect(vehiclePalette(undefined, 'ebike')).toEqual(shared);
  });
});
