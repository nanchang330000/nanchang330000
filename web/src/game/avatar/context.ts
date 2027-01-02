import type * as THREE from 'three';

export interface AvatarBuildContext {
  fallbackGroup: THREE.Group;
  upper: THREE.Group;
  owned: (THREE.BufferGeometry | THREE.Material)[];
  addMesh(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D): THREE.Mesh;
  U(y: number): number;
  primary: THREE.ColorRepresentation;
  accent: THREE.ColorRepresentation;
  pattern: string;
  primaryHex: string;
  accentHex: string;
  primaryShade: THREE.Color;
  accentShade: THREE.Color;
  skinColor: string;
  skinShade: THREE.Color;
  hairHex: string;
  pantsHex: string;
  build: { shoulderX: number; hipX: number; torsoScaleX: number };
  hasHat: boolean;
  hasGlasses: boolean;
  hasPack: boolean;
  hasMask: boolean;
  hasHeadphones: boolean;
  hasScarf: boolean;
}
