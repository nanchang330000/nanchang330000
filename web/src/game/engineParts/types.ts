import * as THREE from 'three';
import type { TileBuilding } from '../contentTypes';
import type { ColliderIndex } from '../worldMath';
import type { Avatar } from '../avatar';
import type { LampSpot, StreetPropSpot } from '../streetscape';

export interface TileVisual {
  root: THREE.Group;
  mesh?: THREE.InstancedMesh;
  gltf?: THREE.Object3D;
  facadeMats?: THREE.MeshStandardMaterial[];
  pbrMats?: THREE.MeshStandardMaterial[];
  trees?: THREE.InstancedMesh[];
  lamps?: { pole: THREE.InstancedMesh; glow: THREE.Points; pool: THREE.InstancedMesh; spots: LampSpot[] };
  treePits?: THREE.InstancedMesh;
  props?: { meshes: THREE.InstancedMesh[]; spots: StreetPropSpot[] };
  shopfronts?: THREE.Mesh;
  buildings: TileBuilding[];
  colliderIndex?: ColliderIndex;
}
export interface PeerVisual {
  root: THREE.Group;
  avatarGroup: THREE.Group;
  avatar: Avatar | null;
  lookKey: string;
  vehicle: THREE.Group | null;
  vehicleId: string | null;
  x: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
}

export const FERRIS_MS = 12000;
export const PLAYER_RADIUS = 0.45;
export const CAMERA_DIST_MIN = 3.5;
export const CAMERA_DIST_MAX = 40;
export const CAMERA_AVOID_OFFSETS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, Math.PI / 2, -Math.PI / 2, 2, -2, 2.5, -2.5, Math.PI] as const;

export const MAX_NAV_CHEVRONS = 42;
export type { MoveResult } from '../worldMath';
