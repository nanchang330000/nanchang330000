import type { Engine } from '../engine';
import * as THREE from 'three';
import { canStand, circleOverlaps, clampCameraBoom, dist, pushCircleOut, type Collider } from '../worldMath';
import { buildingCollider, surfaceElevation, treeCameraCollider, treeCollider, vehicleCollider } from '../collision';
import { CAR_SEAT_LATERAL, rideHeightForVehicle, seatOffsetForVehicle, type AvatarMount } from '../avatar';
import { track } from '../../analytics/track';
import { streetPropCollider } from '../streetscape';
import { heightScale } from '../appearance';
import { angleDiff, TOUCH_CONSTANTS } from '../touchInput';
import { CAMERA_AVOID_OFFSETS } from './types';

export function nearbyColliders(eng: Engine, x: number, z: number, includeVehicle = true): Collider[] {
    const queryRange = Math.max(2.5, eng.playerRadius() + 1.0);
    const out: Collider[] = (eng.staticColliderIndex
      ? eng.staticColliderIndex.query(x, z, queryRange)
      : [...eng.staticColliders]).filter((c) => !c.camera_only);
    const size = eng.manifest.tile_size_m;
    const pc = Math.floor(x / size);
    const pr = Math.floor(z / size);
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        const key = eng.tileKey(pc + dc, pr + dr);
        const t = eng.tiles.get(key);
        if (!t) continue;
        if (t.colliderIndex) {
          const hits = t.colliderIndex.query(x, z, queryRange);
          for (const c of hits) out.push(c);
          continue;
        }
        for (const b of t.buildings) {
          const reach = Math.hypot(b.w, b.d) / 2 + 4;
          if (Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach) out.push(buildingCollider(b));
        }
        const trees = eng.treeMap.get(key);
        if (trees) {
          for (const tr of trees) {
            if (Math.abs(tr.x - x) < 3 && Math.abs(tr.z - z) < 3) {
              out.push(treeCollider(tr));
            }
          }
        }
        const lamps = t.lamps?.spots;
        if (lamps) {
          for (const lp of lamps) {
            if (Math.abs(lp.x - x) < 1.6 && Math.abs(lp.z - z) < 1.6) {
              out.push({ shape: 'circle', x: lp.x, z: lp.z, r: 0.2, h: 5.6 });
            }
          }
        }
        const props = t.props?.spots;
        if (props) {
          for (const sp of props) {
            if (Math.abs(sp.x - x) < sp.w / 2 + 3 && Math.abs(sp.z - z) < sp.d / 2 + 3) {
              out.push(streetPropCollider(sp));
            }
          }
        }
      }
    }
    if (eng.infillGrid.size > 0) {
      const cell = 120;
      const cx = Math.floor(x / cell);
      const cz = Math.floor(z / cell);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = eng.infillGrid.get(`${cx + dx},${cz + dz}`);
          if (!list) continue;
          for (const b of list) {
            const reach = Math.hypot(b.w, b.d) / 2 + 4;
            if (Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach) out.push(buildingCollider(b));
          }
        }
      }
    }
    if (eng.landuseTreeIndex) out.push(...eng.landuseTreeIndex.query(x, z, queryRange));
    if (eng.cityWalkers) out.push(...eng.cityWalkers.collidersNear(x, z, 16));
    if (eng.curbIndex) out.push(...eng.curbIndex.query(x, z, queryRange));
    if (eng.cityTraffic) out.push(...eng.cityTraffic.collidersNear(x, z, 6));
    if (eng.citySignals) out.push(...eng.citySignals.collidersNear(x, z, 6));
    if (eng.viaductBuild) out.push(...eng.viaductBuild.sideCollidersNear(x, z, eng.groundY));
    if (includeVehicle && eng.vehicleReady && !eng.riding) {
      out.push(vehicleCollider(eng.vehicleKind, eng.vehiclePos.x, eng.vehiclePos.z, eng.vehiclePos.yaw - Math.PI / 2));
    }
    return out;
  }


/**
 * Collider sweep for the third-person camera boom. `nearbyColliders` only covers walking
 * reach (~2.5 m around the player), so a wall, landmark or tree crown 3–10 m behind the
 * avatar never entered the camera test and the boom passed straight through it.
 * Here we query `range` metres around the follow target and add crown-band occluders for
 * trees in every tile, park cluster and landuse grove.
 */
function cameraCollider(c: Collider): Collider {
    // Landmark GLB trees are authored as thin trunk circles (r≈0.4, h≈4.5); widen them
    // into a crown band so the camera cannot park inside their foliage.
    if (c.shape === 'circle' && c.r >= 0.35 && c.r <= 0.65 && c.h >= 3 && c.h <= 6) {
      return { shape: 'circle', x: c.x, z: c.z, r: Math.max(c.r, 2.2), h: c.h + 2.5, base: 1.6 };
    }
    return c;
  }

export function cameraOccluders(eng: Engine, x: number, z: number, range: number): Collider[] {
    const out: Collider[] = eng.staticColliderIndex
      ? eng.staticColliderIndex.query(x, z, range).map(cameraCollider)
      : eng.staticColliders.filter((c) => {
        const reach = (c.shape === 'circle' ? c.r : Math.hypot(c.w, c.d) / 2) + range;
        return Math.abs(c.x - x) < reach && Math.abs(c.z - z) < reach;
      }).map(cameraCollider);
    const size = eng.manifest.tile_size_m;
    const pc = Math.floor(x / size);
    const pr = Math.floor(z / size);
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        const key = eng.tileKey(pc + dc, pr + dr);
        const t = eng.tiles.get(key);
        if (!t) continue;
        if (t.colliderIndex) {
          out.push(...t.colliderIndex.query(x, z, range));
        } else {
          for (const b of t.buildings) {
            const reach = Math.hypot(b.w, b.d) / 2 + range;
            if (Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach) out.push(buildingCollider(b));
          }
        }
        const trees = eng.treeMap.get(key);
        if (trees) {
          for (const tr of trees) {
            if (Math.abs(tr.x - x) < range + 3 && Math.abs(tr.z - z) < range + 3) out.push(treeCameraCollider(tr));
          }
        }
        const props = t.props?.spots;
        if (props) {
          for (const sp of props) {
            if (Math.abs(sp.x - x) < sp.w / 2 + range && Math.abs(sp.z - z) < sp.d / 2 + range) out.push(streetPropCollider(sp));
          }
        }
      }
    }
    if (eng.infillGrid.size > 0) {
      const cell = 120;
      const cx = Math.floor(x / cell);
      const cz = Math.floor(z / cell);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = eng.infillGrid.get(`${cx + dx},${cz + dz}`);
          if (!list) continue;
          for (const b of list) {
            const reach = Math.hypot(b.w, b.d) / 2 + range;
            if (Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach) out.push(buildingCollider(b));
          }
        }
      }
    }
    for (const tr of eng.landuseTreeSpots) {
      if (Math.abs(tr.x - x) < range + 3 && Math.abs(tr.z - z) < range + 3) out.push(treeCameraCollider(tr));
    }
    if (eng.landuseTreeIndex) out.push(...eng.landuseTreeIndex.query(x, z, range));
    return out;
  }


export function elevationAt(eng: Engine, x: number, z: number, curY = eng.groundY): { y: number; ramp: boolean } {
    let bestY = eng.surfaceSampler?.heightAt(x, z) ?? 0;
    let ramp = false;
    for (const site of eng.elevationSites) {
      const hit = surfaceElevation(site.surfaces, x - site.x, z - site.z);
      if (hit && hit.y > bestY) {
        bestY = hit.y;
        ramp = hit.ramp;
      }
    }
    const via = eng.viaductBuild?.surfaceAt(x, z, curY);
    if (via && via.y > bestY) {
      bestY = via.y;
      ramp = via.ramp;
    }
    return { y: bestY, ramp: bestY > 0.01 && ramp };
  }

  /** Push the player out of any solid that appeared around them (tile load, teleport, etc.). */

export function settleCollision(eng: Engine): void {
    const r = eng.playerRadius();
    const feetY = eng.groundY + (eng.riding ? eng.jumpY : Math.max(eng.jumpY, 0.13));
    const near = eng.nearbyColliders(eng.pos.x, eng.pos.z);
    if (!circleOverlaps(eng.pos.x, eng.pos.z, r, near, feetY)) return;
    const pushed = pushCircleOut(eng.pos.x, eng.pos.z, r, near, 4, feetY);
    if (canStand(pushed.x, pushed.z, eng.manifest) && !circleOverlaps(pushed.x, pushed.z, r, near, feetY)) {
      eng.pos.x = pushed.x;
      eng.pos.z = pushed.z;
    }
  }


export function isSpotClear(eng: Engine, x: number, z: number, radius: number): boolean {
    return canStand(x, z, eng.manifest) && !circleOverlaps(x, z, radius, eng.nearbyColliders(x, z, false), 0.13);
  }


export function handleMovement(eng: Engine, dt: number): void {
    eng.tandemRiding = false;
    eng.tandemKind = null;
    let speed = 1.8;
    let moving = false;
    let braking = false;
    let steerTarget = 0;
    let isSitting = false;
    if (eng.seated) {
      const tpLock = !!eng.tpPending;
      const wantsMove = !tpLock && (
        eng.keys.has('KeyW') || eng.keys.has('ArrowUp') ||
        eng.keys.has('KeyS') || eng.keys.has('ArrowDown') ||
        eng.keys.has('KeyA') || eng.keys.has('ArrowLeft') ||
        eng.keys.has('KeyD') || eng.keys.has('ArrowRight') ||
        eng.touchMove.magnitude > 0.15
      );
      const wantsJump = !tpLock && (eng.keys.has('Space') || performance.now() < eng.jumpBufferUntil);
      if (wantsMove || wantsJump) {
        eng.standUp();
        if (wantsJump) {
          eng.keys.delete('Space');
          eng.jumpBufferUntil = 0;
        }
      } else {
        isSitting = true;
        eng.pos.x = eng.seated.x;
        eng.pos.z = eng.seated.z;
        eng.yaw = eng.seated.yaw;
        eng.curSpeed = 0;
        eng.jumpY = 0;
        eng.velY = 0;
        eng.moving = false;
      }
    }
    if (!isSitting && eng.followPeerId) {
      const peer = eng.peers.get(eng.followPeerId);
      if (peer) {
        const peerVeh = eng.content.vehicles.find((v) => v.id === peer.vehicle);
        const peerKind = peerVeh?.kind ?? 'ebike';
        const isCar = peerKind === 'car';
        const fwdX = Math.sin(peer.yaw);
        const fwdZ = Math.cos(peer.yaw);
        // Match handleMovement right-hand basis: at yaw=0 (+z forward), screen-right is -x.
        const rightX = -Math.cos(peer.yaw);
        const rightZ = Math.sin(peer.yaw);
        // Seat passenger behind the rider on two-wheelers, or in the right-hand co-driver seat on cars.
        const tx = peer.x + (isCar ? rightX * CAR_SEAT_LATERAL : -fwdX * 0.62);
        const tz = peer.z + (isCar ? rightZ * CAR_SEAT_LATERAL : -fwdZ * 0.62);
        eng.pos.x = tx;
        eng.pos.z = tz;
        eng.yaw = peer.yaw;
        eng.jumpY = 0;
        eng.velY = 0;
        eng.moving = false;
        eng.tandemRiding = true;
        eng.tandemKind = peerKind;
      }
    }
    if (!isSitting && !eng.tandemRiding) {
      const tpLock = !!eng.tpPending;
      const up = !tpLock && (eng.keys.has('KeyW') || eng.keys.has('ArrowUp'));
      const down = !tpLock && (eng.keys.has('KeyS') || eng.keys.has('ArrowDown'));
      const left = !tpLock && (eng.keys.has('KeyA') || eng.keys.has('ArrowLeft'));
      const right = !tpLock && (eng.keys.has('KeyD') || eng.keys.has('ArrowRight'));
      const kbdX = (right ? 1 : 0) - (left ? 1 : 0);
      const kbdY = (up ? 1 : 0) - (down ? 1 : 0);
      const kbdLen = Math.hypot(kbdX, kbdY);
      const inX = kbdLen > 0 ? kbdX / kbdLen : (tpLock ? 0 : eng.touchMove.x);
      const inY = kbdLen > 0 ? kbdY / kbdLen : (tpLock ? 0 : eng.touchMove.y);
      const analog = tpLock ? 0 : (kbdLen > 0 ? 1 : eng.touchMove.magnitude);
      moving = analog > 0.02;
      const fx = Math.sin(eng.camYaw);
      const fz = Math.cos(eng.camYaw);
      const rx = -Math.cos(eng.camYaw);
      const rz = Math.sin(eng.camYaw);
      let wx = fx * inY + rx * inX;
      let wz = fz * inY + rz * inX;
      const len = Math.hypot(wx, wz);
      if (len > 0) { wx /= len; wz /= len; }

      const shift = eng.keys.has('ShiftLeft') || eng.keys.has('ShiftRight');
      const boost = shift || eng.touchBoost;
      const sprint = shift || eng.touchMove.sprint;
      const maxSpeed = eng.riding ? eng.currentVehicleSpeed() * (boost ? 1.25 : 1) : (sprint ? 7.8 : 3.8);
      const zone = eng.dignityActiveZone();
      braking = eng.riding && (eng.touchBrake || eng.keys.has('Space'));
      const targetSpeed = len > 0 && !braking ? (zone ? Math.min(maxSpeed, zone.speed_limit_mps) : maxSpeed) * analog : 0;
      const accelRate = eng.riding ? (braking ? 12 : (len > 0 ? 5.5 : 6.5)) : 14;
      eng.curSpeed += (targetSpeed - eng.curSpeed) * Math.min(1, accelRate * dt);
      if ((len === 0 || braking) && eng.curSpeed < 0.05) eng.curSpeed = 0;
      speed = eng.curSpeed;

      if (len > 0 && !braking) {
        eng.lastMoveDir.x = wx;
        eng.lastMoveDir.z = wz;
      }
      if (speed > 0.01) {
        const mx = eng.lastMoveDir.x;
        const mz = eng.lastMoveDir.z;
        const nx = eng.pos.x + mx * speed * dt;
        const nz = eng.pos.z + mz * speed * dt;
        const walkFeetY = eng.riding ? eng.jumpY : Math.max(eng.jumpY, 0.13);
        const moved = eng.resolveGroundStep(nx, nz, walkFeetY);
        eng.pos.x = moved.x;
        eng.pos.z = moved.z;
        eng.groundY = moved.y;
        if (len > 0 && !braking) {
          const desiredYaw = Math.atan2(mx, mz);
          const deltaYaw = angleDiff(desiredYaw, eng.yaw);
          const turnRate = eng.riding ? 10 : 16;
          eng.yaw += deltaYaw * Math.min(1, turnRate * dt);
          steerTarget = Math.max(-1, Math.min(1, deltaYaw * 1.4));
        }
      } else {
        eng.settleCollision();
      }

      // GTA sightseeing recenter: when riding without recent manual look, ease camera behind heading.
      if (eng.riding && !braking && eng.curSpeed > 0.4 && performance.now() - eng.lastLookInputAt > TOUCH_CONSTANTS.RECENTER_DELAY_MS) {
        eng.camYaw += angleDiff(eng.yaw, eng.camYaw) * Math.min(1, 2.2 * dt);
      }

      // jump (with touch jump buffer)
      const nowMs = performance.now();
      if (!eng.riding && eng.jumpY <= 0.001 && (eng.keys.has('Space') || nowMs < eng.jumpBufferUntil)) {
        eng.velY = 5.2;
        eng.jumpBufferUntil = 0;
      }
      if (eng.jumpY > 0 || eng.velY > 0) {
        eng.velY -= 15 * dt;
        eng.jumpY = Math.max(0, eng.jumpY + eng.velY * dt);
        if (eng.jumpY === 0) eng.velY = 0;
      }

      // dignity zone transitions
      const curZone = eng.dignityActiveZone();
      if ((curZone?.id ?? '') !== (eng.dignityZone?.id ?? '')) {
        if (eng.dignityZone) {
          track('dignity_zone_exit', { zone_id: eng.dignityZone.id, dwell_ms: Date.now() - eng.dignitySince });
        }
        eng.dignityZone = curZone;
        if (curZone) {
          eng.dignitySince = Date.now();
          track('dignity_zone_enter', { zone_id: curZone.id });
        }
        eng.cb.onDignity(curZone);
      }
      if (curZone && eng.riding) eng.dismount(true);

      // apartment-left tracking for q_downstairs
      const spawnX = eng.manifest.spawn.x;
      const spawnZ = eng.manifest.spawn.z;
      if (!eng.apartmentLeft && dist(eng.pos.x, eng.pos.z, spawnX, spawnZ) > 10) {
        eng.apartmentLeft = true;
      }

      eng.moving = len > 0;
    }
    const elevNow = isSitting && eng.seated
      ? { y: eng.elevationAt(eng.seated.exitX, eng.seated.exitZ).y, ramp: false }
      : eng.elevationAt(eng.pos.x, eng.pos.z);
    eng.groundY = elevNow.y;
    eng.onRamp = elevNow.ramp;
    const activeMount: AvatarMount = isSitting
      ? 'bench'
      : eng.tandemRiding
        ? (eng.tandemKind === 'car' ? 'passenger_car' : 'passenger_two')
        : (eng.riding
          ? (eng.vehicleKind === 'car' ? 'car' : eng.vehicleKind === 'bike' ? 'bike' : 'ebike')
          : 'none');
    const mountKind = eng.tandemRiding ? (eng.tandemKind ?? 'ebike') : eng.vehicleKind;
    const airborne = !isSitting && !eng.riding && !eng.tandemRiding && eng.jumpY > 0.04;
    eng.anim = isSitting
      ? 'sit'
      : airborne
        ? 'jump'
        : !moving
          ? 'idle'
          : (eng.riding ? 'run' : (eng.onRamp ? 'climb' : (speed > 4.6 ? 'run' : 'walk')));

    // Smooth steering angle and subtle two-wheeler corner lean.
    const steerK = Math.min(1, dt * 9);
    eng.vehicleSteer += (steerTarget - eng.vehicleSteer) * steerK;
    const targetLean = eng.riding && eng.vehicleKind !== 'car'
      ? -eng.vehicleSteer * Math.min(1, speed / 5) * 0.20
      : 0;
    eng.vehicleLean += (targetLean - eng.vehicleLean) * steerK;

    // player & vehicle transforms
    // Vehicle models face +x; rotate by yaw - PI/2 so +x aligns with forward (+z at yaw 0).
    const seatOffset = seatOffsetForVehicle(mountKind);
    const hs = heightScale(eng.store.appearance.height);
    const seated = eng.riding || eng.tandemRiding;
    const rideHeight = seated ? rideHeightForVehicle(activeMount, hs) : 0;
    const fwdX = Math.sin(eng.yaw);
    const fwdZ = Math.cos(eng.yaw);
    const rightX = -Math.cos(eng.yaw);
    const rightZ = Math.sin(eng.yaw);
    const driverLat = eng.riding && !eng.tandemRiding && eng.vehicleKind === 'car' ? -CAR_SEAT_LATERAL : 0;
    eng.player.position.set(
      eng.pos.x + rightX * driverLat,
      isSitting && eng.seated ? eng.seated.seatY : eng.groundY + eng.jumpY + rideHeight,
      eng.pos.z + rightZ * driverLat,
    );
    eng.player.rotation.set(0, eng.yaw, eng.vehicleLean * 0.65);
    eng.avatar?.pose(
      eng.elapsed,
      eng.anim,
      activeMount,
      false,
      isSitting && eng.seated ? eng.seated.seatY - eng.elevationAt(eng.seated.x, eng.seated.z).y : undefined,
    );
    if (eng.vehicleMesh) {
      eng.vehicleMesh.visible = eng.vehicleReady;
      if (eng.vehicleReady) {
        const ksDown = eng.vehicleMesh.userData.kickstandDown as THREE.Object3D | undefined;
        const ksUp = eng.vehicleMesh.userData.kickstandUp as THREE.Object3D | undefined;
        if (ksDown) ksDown.visible = !eng.riding;
        if (ksUp) ksUp.visible = eng.riding;
        if (eng.riding) {
          eng.vehicleMesh.position.set(
            eng.pos.x + fwdX * seatOffset,
            eng.groundY,
            eng.pos.z + fwdZ * seatOffset,
          );
          eng.vehicleMesh.rotation.order = 'YXZ';
          eng.vehicleMesh.rotation.set(eng.vehicleLean, eng.yaw - Math.PI / 2, 0);
          const wheels = eng.vehicleMesh.userData.wheels as THREE.Object3D[] | undefined;
          const wr = (eng.vehicleMesh.userData.wheelRadius as number | undefined) ?? 0.32;
          if (wheels && speed > 0.02) {
            const spin = (speed * dt) / wr;
            for (const w of wheels) w.rotation.z -= spin;
          }
          const brakes = eng.vehicleMesh.userData.brakeLights as THREE.Mesh[] | undefined;
          if (brakes) {
            for (const b of brakes) {
              const mat = b.material as THREE.MeshBasicMaterial;
              if (mat?.color) {
                mat.color.setHex(braking ? 0xff3b26 : (eng.vehicleKind === 'car' ? 0xe8543e : 0xdf2f22));
              }
            }
          }
        } else {
          eng.vehicleMesh.position.set(eng.vehiclePos.x, eng.vehiclePos.y, eng.vehiclePos.z);
          eng.vehicleMesh.rotation.set(0, eng.vehiclePos.yaw - Math.PI / 2, 0);
        }
      }
    }

    // camera follow: first-person driving/walking eye view or third-person boom with wall collision
    if (eng.cockpitMesh) {
      eng.cockpitMesh.visible = eng.firstPerson && eng.riding;
      const steer = eng.cockpitMesh.userData.steering as THREE.Object3D | undefined;
      if (steer) {
        if (eng.vehicleKind === 'car') steer.rotation.z = eng.vehicleSteer * 0.45;
        else steer.rotation.y = eng.vehicleSteer * 0.16;
      }
    }
    if (eng.firstPerson) {
      const cfwdX = Math.sin(eng.camYaw);
      const cfwdZ = Math.cos(eng.camYaw);
      const eyeLat = eng.riding && eng.vehicleKind === 'car' ? -CAR_SEAT_LATERAL : 0;
      const eyeY = isSitting && eng.seated
        ? eng.seated.seatY + 0.72
        : eng.groundY + (eng.riding ? (eng.vehicleKind === 'car' ? 1.52 : 1.72) : 1.78 + eng.jumpY);
      const forwardPush = eng.riding ? (eng.vehicleKind === 'car' ? 0.65 : 0.35) : 0.15;
      const pitchOffset = Math.sin(Math.max(-0.35, Math.min(0.45, 0.18 - eng.camPitch))) * 18;
      const ex = eng.pos.x + rightX * eyeLat + cfwdX * forwardPush;
      const ez = eng.pos.z + rightZ * eyeLat + cfwdZ * forwardPush;
      eng.camera.position.set(ex, eyeY, ez);
      eng.camera.lookAt(ex + cfwdX * 20, eyeY + pitchOffset, ez + cfwdZ * 20);
      if (eng.player.visible) eng.player.visible = false;
      if (eng.blob && eng.blob.visible) eng.blob.visible = false;
      return;
    }
    // Subtle dynamic FOV punch when riding at speed, plus the teleport charge/burst kick.
    const tpKick = eng.tpFx ? eng.tpFx.fovKick() : 0;
    const wantFov = (eng.riding && !eng.tandemRiding ? eng.baseFov + Math.min(8, eng.curSpeed * 0.36) : eng.baseFov) + tpKick;
    if (Math.abs(eng.camera.fov - wantFov) > 0.05 || Math.abs(tpKick) > 0.05) {
      eng.camera.fov += (wantFov - eng.camera.fov) * Math.min(1, (Math.abs(tpKick) > 0.05 ? 16 : 5) * dt);
      eng.camera.updateProjectionMatrix();
    }
    const targetY = isSitting && eng.seated ? eng.seated.seatY + 0.62 : eng.groundY + 1.7 + eng.jumpY;
    const target = eng.camTarget.set(eng.pos.x, targetY, eng.pos.z);
    const cp = Math.cos(eng.camPitch);
    const sp = Math.sin(eng.camPitch);
    const occluders = cameraOccluders(eng, eng.pos.x, eng.pos.z, eng.camDist + 2.5)
      .filter((c) => c.h - eng.groundY >= 3.2 && (c.shape !== 'circle' || c.r >= 0.45));
    // If the desired camera angle is blocked, swing around the player to the nearest clear angle
    // instead of pulling the camera inside the avatar or hiding it.
    const neededBoom = Math.min(eng.camDist, 4.5);
    let targetAvoid = 0;
    let bestAvoid = 0;
    let bestClear = -1;
    for (const offset of CAMERA_AVOID_OFFSETS) {
      const yaw = eng.camYaw + offset;
      const ax = -Math.sin(yaw) * cp;
      const az = -Math.cos(yaw) * cp;
      const clear = clampCameraBoom(target.x, target.y, target.z, ax, sp, az, eng.camDist, occluders, 0.42);
      if (clear > bestClear) { bestClear = clear; bestAvoid = offset; }
      if (clear >= neededBoom) { targetAvoid = offset; break; }
    }
    if (bestClear < neededBoom) targetAvoid = bestAvoid;
    eng.camAvoidYaw += angleDiff(targetAvoid, eng.camAvoidYaw) * Math.min(1, 14 * dt);
    if (Math.abs(eng.camAvoidYaw) < 0.002 && targetAvoid === 0) eng.camAvoidYaw = 0;
    const viewYaw = eng.camYaw + eng.camAvoidYaw;
    const vx = -Math.sin(viewYaw) * cp;
    const vz = -Math.cos(viewYaw) * cp;
    const boom = clampCameraBoom(target.x, target.y, target.z, vx, sp, vz, eng.camDist, occluders, 0.42);
    eng.camBoom = boom;
    eng.camera.position.set(target.x + vx * boom, target.y + sp * boom, target.z + vz * boom);
    eng.camera.lookAt(target);
    if (!eng.player.visible) eng.player.visible = true;
    if (eng.blob && !eng.blob.visible) eng.blob.visible = true;
  }

  // mount the parked vehicle on E when not standing on an interactable

export function tryMountNearVehicle(eng: Engine): boolean {
    if (eng.riding || !eng.vehicleReady) return false;
    return dist(eng.pos.x, eng.pos.z, eng.vehiclePos.x, eng.vehiclePos.z) <= 3.2;
  }

