import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildFirstPersonCockpit, buildVehicleModel, vehiclePalette } from './vehicleModels';

describe('vehicle models', () => {
  it('builds a detailed e-bike and car with sane dimensions and forward +x orientation', () => {
    const ebike = buildVehicleModel('ebike', 'vh_ebike_shared');
    const car = buildVehicleModel('car', 'vh_hongcheng_car');
    const bike = buildVehicleModel('bike', 'vh_ganjiang_bike');
    let ebikeMeshes = 0;
    ebike.traverse((o) => { if ((o as THREE.Mesh).isMesh) ebikeMeshes++; });
    let carMeshes = 0;
    car.traverse((o) => { if ((o as THREE.Mesh).isMesh) carMeshes++; });
    let bikeMeshes = 0;
    bike.traverse((o) => { if ((o as THREE.Mesh).isMesh) bikeMeshes++; });
    expect(ebikeMeshes).toBeGreaterThan(18);
    expect(carMeshes).toBeGreaterThan(25);
    expect(bikeMeshes).toBeGreaterThan(26);

    const bb = new THREE.Box3().setFromObject(bike);
    const bs = bb.getSize(new THREE.Vector3());
    expect(bs.x).toBeGreaterThan(1.8);
    expect(bs.x).toBeLessThan(2.4);
    expect(bs.z).toBeLessThan(0.9);
    expect(bs.y).toBeGreaterThan(0.95);
    expect(bs.y).toBeLessThan(1.45);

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
    const bike = vehiclePalette('vh_ganjiang_bike', 'bike');
    expect(new Set([shared.body, personal.body, car.body, bike.body]).size).toBe(4);
    expect(vehiclePalette(undefined, 'car')).toEqual(car);
    expect(vehiclePalette(undefined, 'bike')).toEqual(bike);
    expect(vehiclePalette(undefined, 'ebike')).toEqual(shared);
  });

  it('builds specialty banfen delivery scooter, panda GT pop-up car, and first-person cockpits', () => {
    const delivery = buildVehicleModel('ebike', 'vh_banfen_delivery');
    const baseEbike = buildVehicleModel('ebike', 'vh_ebike_shared');
    const gt = buildVehicleModel('car', 'vh_hongcheng_gt');
    const baseCar = buildVehicleModel('car', 'vh_hongcheng_car');
    const countMeshes = (g: THREE.Object3D) => {
      let c = 0;
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh) c++; });
      return c;
    };
    expect(countMeshes(delivery)).toBeGreaterThan(countMeshes(baseEbike));
    expect(countMeshes(gt)).toBeGreaterThan(countMeshes(baseCar));
    expect(vehiclePalette('vh_banfen_delivery', 'ebike').body).toBe(0xff9b28);
    expect(vehiclePalette('vh_hongcheng_gt', 'car').body).toBe(0xf4f4f0);

    const fpBike = buildFirstPersonCockpit('ebike', 'vh_banfen_delivery');
    const fpCar = buildFirstPersonCockpit('car', 'vh_hongcheng_gt');
    expect(countMeshes(fpBike)).toBeGreaterThanOrEqual(5);
    expect(countMeshes(fpCar)).toBeGreaterThanOrEqual(6);
  });
});
