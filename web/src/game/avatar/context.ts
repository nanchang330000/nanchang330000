import type * as THREE from 'three';
import type { AvatarAppearance } from '../appearance';

export interface AvatarBuildContext {
  fallbackGroup: THREE.Group;
  upper: THREE.Group;
  owned: (THREE.BufferGeometry | THREE.Material)[];
  addMesh(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D): THREE.Mesh;
  U(y: number): number;
  look: Required<AvatarAppearance>;
  wearsSkirt: boolean;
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
  hasBeret: boolean;
  hasHairclip: boolean;
  hasGlasses: boolean;
  hasRoundGlasses: boolean;
  hasPack: boolean;
  hasTote: boolean;
  hasMask: boolean;
  hasHeadphones: boolean;
  hasScarf: boolean;
}
