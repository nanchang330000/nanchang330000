import type * as THREE from 'three';
import type { AvatarAppearance } from '../appearance';
import type { TimeOfDay } from '../timeOfDay';

export type AvatarMount = 'none' | 'ebike' | 'bike' | 'car' | 'passenger_two' | 'passenger_car' | 'bench';

export interface Avatar {
  group: THREE.Group;
  pose(time: number, anim: string, seatedOrMount: boolean | AvatarMount, skipPhysics?: boolean, seatHeight?: number): void;
  /** Returns true if updated in-place without reloading the VRM mesh. */
  updateLook?(
    primary?: THREE.ColorRepresentation,
    accent?: THREE.ColorRepresentation,
    options?: { accessories?: readonly string[]; appearance?: AvatarAppearance },
  ): boolean;
  setTimeOfDay?(tod: TimeOfDay): void;
  dispose(): void;
}
