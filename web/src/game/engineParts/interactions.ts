import type { Engine, Interactable } from '../engine';
import type { DignityZone, Landmark } from '../contentTypes';
import { canStand, circleOverlaps, dist, zoneAt } from '../worldMath';
import { playTone } from '../audio';
import { resolveHomeApartment } from '../apartments';
import { findNearestSeat as pickNearestSeat, seatExitCandidates, seatFromStreetProp, type SeatSpot } from '../seating';
import { PLAYER_RADIUS, CAMERA_DIST_MIN, CAMERA_DIST_MAX } from './types';

export function findNearest(eng: Engine): Interactable | null {
    let best: Interactable | null = null;
    let bestD = Infinity;
    for (const it of eng.interactables) {
      if (it.kind === 'apartment') {
        const apt = resolveHomeApartment(eng.content.apartments, eng.store.saveState?.home.apartment_id);
        if (apt && (it.id !== apt.id || it.title !== apt.name)) {
          it.id = apt.id;
          it.title = apt.name;
          it.data = { apartment: apt };
        }
      }
      const d = dist(eng.pos.x, eng.pos.z, it.x, it.z);
      if (d <= it.radius && d < bestD) {
        // skip vehicle pickup prompt when it is the player's own parked vehicle
        best = it;
        bestD = d;
      }
    }
    return best;
  }


export function interact(eng: Engine): void {
    if (eng.ferris.active) return;
    if (eng.riding) { eng.dismount(); return; }
    const it = eng.nearest;
    if (!it) return;
    switch (it.kind) {
      case 'apartment': {
        const apt = resolveHomeApartment(eng.content.apartments, eng.store.saveState?.home.apartment_id);
        if (!apt) break;
        it.title = apt.name;
        it.data = { apartment: apt };
        eng.playVoiceById('voice_daily_01');
        eng.cb.onOpenPanel('interior', { apartment: apt });
        break;
      }
      case 'stall':
        eng.cb.onOpenPanel('minigame', { stall: it.data.stall });
        break;
      case 'market':
        eng.cb.onOpenPanel('stall', { market: it.data.market });
        break;
      case 'cruise':
        eng.cb.onOpenPanel('cruise', { dock: it.data.dock, cruise: it.data.cruise });
        break;
      case 'fishing':
        eng.cb.onOpenPanel('fishing', { spot: it.data.spot });
        break;
      case 'riddle':
        eng.cb.onOpenPanel('riddle', { spot: it.data.spot });
        break;
      case 'station': {
        const st = it.data.station as { rideable: boolean; name: string; intro: string };
        if (st.rideable) eng.cb.onOpenPanel('metro', { station: it.data.station });
        else eng.cb.onOpenPanel('info', { subtitle: '地铁站', title: it.title, body: st.intro });
        break;
      }
      case 'landmark': {
        const lm = it.data.landmark as Landmark;
        if (lm.interaction === 'poem') {
          eng.cb.onOpenPanel('poem', { landmark: lm });
        } else if (lm.interaction === 'ferris') {
          eng.startFerris();
        } else if (lm.interaction === 'flag' || lm.interaction === 'museum') {
          const zoneId = lm.id === 'lm_bayi_square' ? 'zone_dignity_bayi_square' : 'zone_dignity_bayi_memorial';
          eng.cb.onOpenPanel('dignity', { zoneId, landmark: lm });
        } else if (lm.interaction === 'fountain') {
          void eng.claimStamp('stamp_qiushui', 'arrive').then(() => {
            eng.cb.onOpenPanel('info', { subtitle: '地标 · 秋水广场', title: lm.name, body: lm.poi_text, event: 'ev_fountain_daily' });
          });
        } else {
          eng.cb.onOpenPanel('info', { subtitle: '地标', title: lm.name, body: lm.poi_text, tags: lm.tags });
        }
        break;
      }
      case 'street': {
        const s = it.data.street as { name: string; intro: string };
        eng.cb.onOpenPanel('info', { subtitle: '街区', title: s.name, body: s.intro });
        break;
      }
      case 'food': {
        const f = it.data.food as { name: string; intro: string };
        eng.cb.onOpenPanel('info', { subtitle: '美食', title: f.name, body: f.intro });
        break;
      }
      case 'extra': {
        const p = it.data.poi as { name: string; poi_text: string };
        eng.cb.onOpenPanel('info', { subtitle: '南昌生活点', title: p.name, body: p.poi_text });
        break;
      }
      default: break;
    }
  }


export async function claimStamp(eng: Engine, stampId: string, source: string): Promise<void> {
    if (eng.store.stamps.includes(stampId)) return;
    try {
      const res = await eng.store.grantStamp(stampId, source);
      if (!res.granted) return;
      const stamp = eng.content.stamps.find((s) => s.id === stampId);
      eng.store.toast(`获得印章：${stamp?.name ?? stampId}，洪城币 +${res.reward}`, 'success');
      if (res.quest_completed) eng.toastQuest(res.quest_completed);
    } catch {
      // offline or rate limited; retried when the player passes the trigger again
    }
  }


export function toastQuest(eng: Engine, questId: string): void {
    const q = eng.content.quests.find((x) => x.id === questId);
    if (q) eng.store.toast(`任务完成：${q.title}，奖励 ${q.reward} 洪城币`, 'success');
  }


export function queueDiscoveryToast(eng: Engine, name: string, reward: number): void {
    eng.discoveryToastQueue.push({ name, reward });
    if (eng.discoveryToastTimer) return;
    eng.discoveryToastTimer = setTimeout(() => {
      eng.discoveryToastTimer = null;
      const items = eng.discoveryToastQueue.splice(0);
      const total = items.reduce((sum, it) => sum + it.reward, 0);
      const bonus = total > 0 ? `，洪城币 +${total}` : '';
      eng.store.toast(
        items.length === 1
          ? `洪城手记收录：${items[0].name}${bonus}`
          : `洪城手记收录 ${items.length} 处：${items.slice(0, 2).map((it) => it.name).join('、')}${items.length > 2 ? ' 等' : ''}${bonus}`,
        'success',
      );
    }, 320);
  }

  /** Record a journal spot the player walked into; failures stay silent and are retried on the next tick. */

export function tryDiscover(eng: Engine, spotId: string): void {
    if (eng.store.discoveries.includes(spotId) || eng.journalPending.has(spotId)) return;
    eng.journalPending.add(spotId);
    const spot = eng.journalSpots.find((s) => s.id === spotId);
    void eng.store.discoverSpot(spotId).then((res) => {
      if (!res.discovered) return;
      eng.queueDiscoveryToast(spot?.name ?? spotId, res.reward);
      if (res.unlockedTitle) {
        const title = eng.content.titles.find((t) => t.id === res.unlockedTitle);
        if (title) eng.store.toast(`解锁称号：${title.name}`, 'success');
      }
    }).catch(() => {
      // network hiccup already folded into discoverSpot; retried when the player is still inside the radius
    }).finally(() => {
      eng.journalPending.delete(spotId);
    });
  }


export async function completeDownstairsOnce(eng: Engine): Promise<void> {
    if (eng.store.quests.includes('q_downstairs')) return;
    try {
      const res = await eng.store.completeDownstairs();
      if (res) eng.store.toast(`任务完成：下楼取车，奖励 ${res.reward} 洪城币`, 'success');
    } catch { /* retry next time */ }
  }


export function findNearestSeat(eng: Engine): SeatSpot | null {
    const candidates: SeatSpot[] = [...eng.staticSeats];
    const size = eng.manifest.tile_size_m;
    const pc = Math.floor(eng.pos.x / size);
    const pr = Math.floor(eng.pos.z / size);
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        const key = eng.tileKey(pc + dc, pr + dr);
        const spots = eng.tiles.get(key)?.props?.spots;
        if (!spots) continue;
        for (let i = 0; i < spots.length; i++) {
          const p = spots[i];
          if (p.kind !== 'bench') continue;
          if (Math.abs(p.x - eng.pos.x) > 4 || Math.abs(p.z - eng.pos.z) > 4) continue;
          candidates.push(seatFromStreetProp(p, key, i, eng.elevationAt(p.x, p.z, 0).y));
        }
      }
    }
    return pickNearestSeat(eng.pos.x, eng.pos.z, candidates);
  }


export function sitDown(eng: Engine, seat: SeatSpot): void {
    if (eng.ferris.active || eng.riding || eng.tandemRiding) return;
    eng.seated = seat;
    eng.pos.x = seat.x;
    eng.pos.z = seat.z;
    eng.yaw = seat.yaw;
    eng.curSpeed = 0;
    eng.jumpY = 0;
    eng.velY = 0;
    eng.moving = false;
    eng.groundY = eng.elevationAt(seat.exitX, seat.exitZ).y;
    eng.emitControlMode();
    eng.store.toast(`已坐上${seat.title}，移动或按 E 起身`, 'info');
  }


export function standUp(eng: Engine): void {
    const seat = eng.seated;
    if (!seat) return;
    eng.seated = null;
    const r = PLAYER_RADIUS;
    let chosen = { x: seat.exitX, z: seat.exitZ };
    for (const c of seatExitCandidates(seat)) {
      if (!canStand(c.x, c.z, eng.manifest)) continue;
      if (!circleOverlaps(c.x, c.z, r, eng.nearbyColliders(c.x, c.z, false), 0.13)) {
        chosen = c;
        break;
      }
    }
    eng.pos.x = chosen.x;
    eng.pos.z = chosen.z;
    eng.curSpeed = 0;
    eng.groundY = eng.elevationAt(eng.pos.x, eng.pos.z).y;
    eng.emitControlMode();
  }


export function toggleVehicle(eng: Engine): void {
    if (eng.ferris.active) return;
    if (eng.seated) eng.standUp();
    if (eng.riding) { eng.dismount(); return; }
    const zone = eng.dignityActiveZone();
    if (zone) { eng.store.toast('庄重区内请步行，不使用载具', 'warn'); return; }
    if (!eng.vehicleReady) {
      if (!eng.placeVehicleNear()) {
        eng.store.toast('周围空间不足，无法停靠载具', 'warn');
        return;
      }
      eng.vehicleReady = true;
      eng.store.toast(`已呼叫${eng.currentVehicleName()}`, 'info');
      void eng.completeDownstairsOnce();
      return;
    }
    // bring the vehicle next to the player
    if (eng.placeVehicleNear()) eng.store.toast(`${eng.currentVehicleName()}已停到身边，按 E 上车`, 'info');
    else eng.store.toast('周围空间不足，载具保持原位', 'warn');
  }


export function currentVehicleName(eng: Engine): string {
    const v = eng.content.vehicles.find((x) => x.id === eng.store.activeVehicleId);
    return v?.name ?? '共享电单车';
  }


export function currentVehicleSpeed(eng: Engine): number {
    const v = eng.content.vehicles.find((x) => x.id === eng.store.activeVehicleId);
    return (v?.max_speed_kmh ?? 25) / 3.6;
  }


export function mount(eng: Engine): void {
    if (!eng.vehicleReady || eng.riding) return;
    const zone = eng.dignityActiveZone();
    if (zone) { eng.store.toast('庄重区内请步行，不使用载具', 'warn'); return; }
    eng.riding = true;
    eng.vehicleLightsAuto = true;
    eng.syncVehicleNightRig();
    eng.settleCollision();
    eng.emitControlMode();
    void eng.completeDownstairsOnce();
  }


export function dismount(eng: Engine, auto = false): void {
    if (!eng.riding) return;
    eng.riding = false;
    eng.vehicleLightsAuto = true;
    eng.syncVehicleNightRig();
    // place the vehicle a couple of metres to the side, on free ground
    eng.placeVehicleNear();
    eng.settleCollision();
    eng.emitControlMode();
    if (!auto) eng.store.toast('已下车', 'info');
  }


export function vehicleRadius(eng: Engine): number {
    return eng.vehicleKind === 'car' ? 1.7 : 0.85;
  }

  /** Collision radius grows when riding so the vehicle body cannot clip walls. */

export function playerRadius(eng: Engine): number {
    return eng.riding ? eng.vehicleRadius() : PLAYER_RADIUS;
  }

  /** Pick a free spot around the player for the parked vehicle; never overlaps solids, water or the player. */

export function placeVehicleNear(eng: Engine): boolean {
    const vr = eng.vehicleRadius();
    // Prefer side-front spots first so spawned e-bikes never overlap the player/camera center line.
    const offsets = [Math.PI / 2, -Math.PI / 2, Math.PI / 3, -Math.PI / 3, 2 * Math.PI / 3, -2 * Math.PI / 3, 0, Math.PI];
    for (const d of [2.5, 3.3, 4.2, 5.4, 6.8]) {
      for (const off of offsets) {
        const a = eng.yaw + off;
        const px = eng.pos.x + Math.sin(a) * d;
        const pz = eng.pos.z + Math.cos(a) * d;
        if (!canStand(px, pz, eng.manifest)) continue;
        const near = eng.nearbyColliders(px, pz, false);
        if (circleOverlaps(px, pz, vr + 0.1, near)) continue;
        if (circleOverlaps(px, pz, vr, [{ shape: 'circle', x: eng.pos.x, z: eng.pos.z, r: PLAYER_RADIUS, h: 2 }])) continue;
        eng.vehiclePos.x = px;
        eng.vehiclePos.z = pz;
        eng.vehiclePos.y = eng.elevationAt(px, pz).y;
        eng.vehiclePos.yaw = eng.yaw;
        return true;
      }
    }
    return false;
  }

  /** Colliders near a point: static props/landmarks, loaded tile buildings and trees, plus the parked vehicle. */

export function dignityActiveZone(eng: Engine): DignityZone | null {
    if (eng.store.flags.dignity_mode_enabled === false) return null;
    return zoneAt(eng.pos.x, eng.pos.z, eng.content.dignity_zones);
  }


export function teleportSkillTo(eng: Engine, x: number, z: number, yaw?: number): void {
    if (!eng.tpFx) {
      eng.teleportTo(x, z, yaw);
      return;
    }
    eng.tpPending = { x, z, yaw, t: 0 };
    eng.curSpeed = 0;
    eng.tpFx.charge(eng.pos.x, eng.pos.z, eng.groundY);
    eng.cb.onTeleportFlash?.('charge');
    playTone(523.25, 70, 'triangle', 0.045);
    window.setTimeout(() => playTone(659.25, 80, 'triangle', 0.045), 75);
    window.setTimeout(() => playTone(783.99, 90, 'triangle', 0.045), 150);
    window.setTimeout(() => playTone(1046.5, 130, 'triangle', 0.05), 230);
  }


export function playTeleportArrival(eng: Engine): void {
    if (!eng.tpFx) return;
    eng.tpFx.burst(eng.pos.x, eng.pos.z, eng.groundY);
    eng.cb.onTeleportFlash?.('arrival');
    playTone(1318.5, 90, 'sine', 0.05);
    playTone(1760, 140, 'sine', 0.045);
  }


export function setView(eng: Engine, yaw: number, pitch?: number, dist?: number): void {
    eng.camYaw = yaw;
    if (typeof pitch === 'number') eng.camPitch = Math.max(0.04, Math.min(1.15, pitch));
    if (typeof dist === 'number') eng.camDist = Math.max(CAMERA_DIST_MIN, Math.min(CAMERA_DIST_MAX, dist));
  }


export function getView(eng: Engine): { yaw: number; pitch: number; dist: number; boom: number; avoidYaw: number; playerVisible: boolean } {
    return { yaw: eng.camYaw, pitch: eng.camPitch, dist: eng.camDist, boom: eng.camBoom, avoidYaw: eng.camAvoidYaw, playerVisible: eng.player.visible };
  }

