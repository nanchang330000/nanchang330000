import type { Engine, ScreenPeer } from '../engine';
import * as THREE from 'three';
import type { GameEvent } from '../contentTypes';
import { dist } from '../worldMath';
import { accessorySet, CAR_SEAT_LATERAL, createAvatar, DEFAULT_ACCENT, rideHeightForVehicle, seatOffsetForVehicle, type AvatarMount } from '../avatar';
import { activeEventOfKind, eventWindow, formatCountdown } from '../events';
import { PresenceClient, type ChatScope } from '../presence';
import { track } from '../../analytics/track';
import { buildVehicleModel } from '../vehicleModels';
import { heightScale, normalizeAppearance, type AvatarAppearance } from '../appearance';

export function setPresenceSuspended(eng: Engine, flag: boolean): void {
    eng.presenceSuspended = flag;
    if (flag && eng.presence) {
      eng.presence.close();
      eng.presence = null;
      eng.peers.clear();
      eng.presenceStatus = 'disabled';
      eng.cb.onPresenceStatus('disabled');
    }
  }

  // ---------- world construction ----------


export function sendChat(eng: Engine, scope: ChatScope, body: string): boolean {
    return eng.presence?.sendChat(scope, body) ?? false;
  }


export function updatePresence(eng: Engine, now: number): void {
    if (now - eng.presenceCheckAt > 2000) {
      eng.presenceCheckAt = now;
      const want = eng.store.isLoggedIn && eng.store.flags.presence_enabled !== false && !eng.presenceSuspended;
      if (want && !eng.presence) {
        eng.presenceLastKey = '';
        eng.presenceLastSentAt = 0;
        eng.presence = new PresenceClient({
          onPeers: (peers) => {
            const selfId = eng.store.profile?.account.id;
            eng.peers.clear();
            for (const p of peers) {
              if (selfId && p.id === selfId) continue;
              eng.peers.set(p.id, p);
            }
          },
          onStatus: (status) => {
            eng.presenceStatus = status;
            eng.cb.onPresenceStatus(status);
            if (status === 'connected') track('presence_connected', { peers: eng.peers.size });
            if (status === 'disconnected') track('presence_disconnected', { reason: 'socket_closed' });
          },
          onEvent: (kind, phase, durationS) => { eng.cb.onWorldEvent?.(kind, phase, durationS); },
          onSocial: (kind, data) => { eng.cb.onSocial?.(kind, data); },
          onChat: (msg) => { eng.cb.onChat?.(msg); },
          onChatError: (code, message) => { eng.cb.onChatError?.(code, message); },
        });
        eng.presence.connect();
      } else if (!want && eng.presence) {
        eng.presence.close();
        eng.presence = null;
        eng.peers.clear();
        eng.presenceStatus = 'disabled';
        eng.cb.onPresenceStatus('disabled');
      } else if (!want && eng.presenceStatus !== 'disabled') {
        eng.presenceStatus = 'disabled';
        eng.cb.onPresenceStatus('disabled');
      }
    }
    if (eng.presence && now - eng.presenceSendAt >= 100) {
      eng.presenceSendAt = now;
      const state = {
        x: Math.round(eng.pos.x * 100) / 100, y: 0, z: Math.round(eng.pos.z * 100) / 100,
        yaw: Math.round(eng.yaw * 1000) / 1000, anim: eng.anim,
        vehicle: (eng.riding || eng.followPeerId) ? eng.store.activeVehicleId : null,
        uniform: eng.store.activeUniformId,
        appearance: { ...eng.store.appearance } as Record<string, string>,
        accessories: [...eng.store.accessories],
      };
      const key = JSON.stringify(state);
      // Moving players stream at 10 Hz; idle players send a 1 Hz heartbeat instead of identical frames.
      if (key !== eng.presenceLastKey || now - eng.presenceLastSentAt >= 1000) {
        eng.presenceLastKey = key;
        eng.presenceLastSentAt = now;
        eng.presenceSeq += 1;
        eng.presence.sendState(state);
      }
    }
  }


export function updatePeerVisuals(eng: Engine, dt: number): void {
    for (const [id, peer] of eng.peers) {
      const look = normalizeAppearance(peer.appearance as AvatarAppearance | null | undefined);
      const accessories = accessorySet(peer.accessories ?? undefined);
      const appKey = Object.values(look).join(',');
      const lookKey = `${peer.uniform ?? ''}|${appKey}|${[...accessories].sort().join(',')}`;
      let vis = eng.peerVisuals.get(id);
      if (!vis) {
        const root = new THREE.Group();
        const avatarGroup = new THREE.Group();
        root.add(avatarGroup);
        eng.scene.add(root);
        vis = {
          root, avatarGroup, avatar: null, lookKey: '', vehicle: null, vehicleId: null,
          x: peer.x, z: peer.z, yaw: peer.yaw, targetX: peer.x, targetZ: peer.z, targetYaw: peer.yaw,
        };
        eng.peerVisuals.set(id, vis);
      }
      if (vis.lookKey !== lookKey) {
        const uniform = eng.content.uniforms.find((u) => u.id === peer.uniform);
        const primary = uniform?.palette?.[0] ?? '#3a6ea5';
        const accent = uniform?.palette?.[1] ?? DEFAULT_ACCENT;
        if (!vis.avatar?.updateLook?.(primary, accent, { accessories: [...accessories], appearance: look })) {
          if (vis.avatar) {
            vis.avatarGroup.remove(vis.avatar.group);
            vis.avatar.dispose();
          }
          const avatar = createAvatar(primary, accent, uniform?.pattern, { accessories: [...accessories], appearance: look });
          avatar.setTimeOfDay?.(eng.timeOfDay);
          vis.avatarGroup.add(avatar.group);
          vis.avatar = avatar;
        }
        vis.lookKey = lookKey;
      }
      const vehicleId = peer.vehicle && eng.content.vehicles.some((v) => v.id === peer.vehicle) ? peer.vehicle : null;
      const def = vehicleId ? eng.content.vehicles.find((v) => v.id === vehicleId) : undefined;
      const peerKind = def?.kind ?? 'ebike';
      if (vis.vehicleId !== vehicleId) {
        if (vis.vehicle) {
          vis.root.remove(vis.vehicle);
          eng.disposeObject(vis.vehicle);
          vis.vehicle = null;
        }
        vis.vehicleId = vehicleId;
        if (vehicleId) {
          const vehicle = buildVehicleModel(peerKind, vehicleId);
          vehicle.position.set(0, 0, seatOffsetForVehicle(peerKind));
          vehicle.rotation.y = -Math.PI / 2;
          vis.root.add(vehicle);
          vis.vehicle = vehicle;
        }
      }
      const riding = !!vehicleId;
      const hs = heightScale(look.height);
      const peerMount: AvatarMount = riding
        ? (peerKind === 'car' ? 'car' : peerKind === 'bike' ? 'bike' : 'ebike')
        : 'none';
      vis.avatarGroup.position.set(
        riding && peerKind === 'car' ? CAR_SEAT_LATERAL : 0,
        riding ? rideHeightForVehicle(peerKind, hs) : 0,
        0,
      );
      const peerDist = dist(eng.pos.x, eng.pos.z, peer.x, peer.z);
      vis.avatar?.pose(eng.elapsed, peer.anim, peerMount, peerDist > 18);
      vis.targetX = peer.x;
      vis.targetZ = peer.z;
      vis.targetYaw = peer.yaw;
      const k = Math.min(1, dt * 12);
      vis.x += (vis.targetX - vis.x) * k;
      vis.z += (vis.targetZ - vis.z) * k;
      vis.yaw += (vis.targetYaw - vis.yaw) * k;
      vis.root.position.set(vis.x, eng.elevationAt(vis.x, vis.z).y, vis.z);
      vis.root.rotation.y = vis.yaw;
    }
    for (const [id, vis] of eng.peerVisuals) {
      if (!eng.peers.has(id)) {
        eng.scene.remove(vis.root);
        vis.avatar?.dispose();
        if (vis.vehicle) eng.disposeObject(vis.vehicle);
        eng.peerVisuals.delete(id);
      }
    }
  }


export function emitPeerLabels(eng: Engine, now = performance.now()): void {
    // Labels are whole-pixel CSS positions; 10 Hz with a signature check avoids a Vue
    // reactive update on every animation frame when nothing visibly moved.
    if (now - eng.peerScreenAt < 100) return;
    eng.peerScreenAt = now;
    const w = eng.canvas.clientWidth || window.innerWidth;
    const h = eng.canvas.clientHeight || window.innerHeight;
    const out: ScreenPeer[] = [];
    const v = new THREE.Vector3();
    for (const [id, vis] of eng.peerVisuals) {
      v.set(vis.x, 2.5, vis.z).project(eng.camera);
      if (v.z > 1 || v.z < -1) continue;
      const peer = eng.peers.get(id);
      if (!peer) continue;
      const d = dist(eng.pos.x, eng.pos.z, vis.x, vis.z);
      if (d > 100) continue;
      out.push({ id, nickname: peer.nickname, sx: Math.round((v.x * 0.5 + 0.5) * w), sy: Math.round((-v.y * 0.5 + 0.5) * h), distance: d });
    }
    out.sort((a, b) => a.distance - b.distance);
    const visible = out.slice(0, 30).map((p) => ({ ...p, distance: Math.round(p.distance * 10) / 10 }));
    const key = visible.map((p) => `${p.id}:${p.nickname}:${p.sx}:${p.sy}:${p.distance}`).join('|');
    if (key === eng.peerScreenKey) return;
    eng.peerScreenKey = key;
    eng.cb.onPeersScreen(visible);
  }

  // ---------- events ----------


export function updateEvents(eng: Engine, now: number): void {
    if (now - eng.eventCheckAt < 1000) return;
    eng.eventCheckAt = now;
    const serverNow = eng.store.serverNow();
    const flags = eng.store.flags;

    // fountain
    const fountainEv = eng.content.events.find((e) => e.kind === 'fountain') as GameEvent | undefined;
    let hint = '';
    if (fountainEv && flags.fountain_event_enabled !== false) {
      const win = eventWindow(fountainEv, serverNow);
      const active = win.active;
      if (eng.fountainJets) eng.fountainJets.visible = active;
      eng.cb.onFountainWindow(active);
      const lm = eng.content.landmarks.find((l) => l.id === fountainEv.landmark_id);
      const d = lm ? dist(eng.pos.x, eng.pos.z, lm.pos.x, lm.pos.z) : Infinity;
      if (active) {
        hint = `秋水广场喷泉进行中 · 还剩 ${formatCountdown(win.endsInMs)}`;
        if (lm && d <= fountainEv.radius_m) {
          if (!eng.fountain.inRadiusSince) eng.fountain.inRadiusSince = Date.now();
          const dayKey = `${fountainEv.id}:${win.startsAt.toISOString().slice(0, 10)}`;
          if (Date.now() - eng.fountain.inRadiusSince >= fountainEv.min_stay_s * 1000 && eng.fountain.attendedKey !== dayKey) {
            eng.fountain.attendedKey = dayKey;
            void eng.attendFountain();
          }
        } else {
          eng.fountain.inRadiusSince = 0;
        }
      } else {
        eng.fountain.inRadiusSince = 0;
        if (win.dayMatches && win.startsInMs > 0 && win.startsInMs <= 5 * 60 * 1000) {
          hint = `秋水广场喷泉 ${formatCountdown(win.startsInMs)} 后开始`;
          if (!eng.fountain.announced) {
            eng.fountain.announced = true;
            eng.playVoiceById('voice_event_01');
          }
        } else {
          eng.fountain.announced = false;
        }
      }
    } else {
      if (eng.fountainJets) eng.fountainJets.visible = false;
      eng.cb.onFountainWindow(false);
    }
    // fireworks over the Ganjiang (weekly Saturday plus festival date rules)
    const fwEvents = eng.content.events.filter((e) => e.kind === 'fireworks' && flags[e.flag || 'fireworks_enabled'] !== false);
    const activeFw = activeEventOfKind(fwEvents, 'fireworks', serverNow);
    const preview = now < eng.fireworks.previewUntil && fwEvents.length > 0;
    const fwActive = activeFw !== null || preview;
    let fwHint = '';
    if (activeFw) {
      const { event: fwEv, win } = activeFw;
      fwHint = `${fwEv.name}进行中 · 还剩 ${formatCountdown(win.endsInMs)}`;
      const lm = eng.content.landmarks.find((l) => l.id === fwEv.landmark_id);
      const d = lm ? dist(eng.pos.x, eng.pos.z, lm.pos.x, lm.pos.z) : Infinity;
      if (lm && d <= fwEv.radius_m) {
        if (!eng.fireworks.inRadiusSince) eng.fireworks.inRadiusSince = Date.now();
        const dayKey = `${fwEv.id}:${win.startsAt.toISOString().slice(0, 10)}`;
        if (Date.now() - eng.fireworks.inRadiusSince >= fwEv.min_stay_s * 1000 && eng.fireworks.attendedKey !== dayKey) {
          eng.fireworks.attendedKey = dayKey;
          void eng.attendFireworks(fwEv.id);
        }
      } else {
        eng.fireworks.inRadiusSince = 0;
      }
    } else {
      eng.fireworks.inRadiusSince = 0;
    }
    if (eng.fireworksGroup) eng.fireworksGroup.visible = fwActive;
    const fwName = activeFw?.event.name ?? (preview ? (fwEvents[0]?.name ?? '秋水广场周末烟花') : undefined);
    eng.cb.onFireworksWindow(fwActive, fwName);
    const combinedHint = hint || fwHint;
    if (combinedHint !== eng.eventHintShown) {
      eng.eventHintShown = combinedHint;
      eng.cb.onEventHint(combinedHint || null);
    }

    // flag ceremony
    const flagEv = eng.content.events.find((e) => e.kind === 'flag');
    let flagActive = false;
    if (flagEv && flags.flag_ceremony_enabled !== false) {
      const win = eventWindow(flagEv, serverNow);
      const lm = eng.content.landmarks.find((l) => l.id === flagEv.landmark_id);
      const near = lm ? dist(eng.pos.x, eng.pos.z, lm.pos.x, lm.pos.z) <= flagEv.radius_m : false;
      if (win.active && near) {
        if (!eng.flag.announced) {
          eng.flag.announced = true;
          eng.playVoiceById('voice_event_03');
        }
        flagActive = true;
        const key = `${flagEv.id}:${win.startsAt.toISOString().slice(0, 10)}`;
        if (!eng.flag.dwellStart) eng.flag.dwellStart = Date.now();
        if (Date.now() - eng.flag.dwellStart >= flagEv.min_stay_s * 1000 && eng.flag.watchedKey !== key) {
          eng.flag.watchedKey = key;
          track('flag_ceremony_watched', { event_id: flagEv.id, dwell_ms: Date.now() - eng.flag.dwellStart });
        }
      } else {
        eng.flag.dwellStart = 0;
        eng.flag.announced = false;
      }
    } else {
      eng.flag.dwellStart = 0;
      eng.flag.announced = false;
    }
    eng.cb.onFlagWindow(flagActive);
  }

  /** Show the fireworks bursts for a few seconds (used by ui_smoke and manual previews). */

export function previewFireworks(eng: Engine, seconds = 8): void {
    eng.fireworks.previewUntil = performance.now() + Math.max(1, seconds) * 1000;
    eng.eventCheckAt = 0;
    if (eng.fireworksGroup) eng.fireworksGroup.visible = true;
  }


export async function attendFireworks(eng: Engine, eventId: string): Promise<void> {
    try {
      const res = await eng.store.attendEvent(eventId);
      if (res.granted) {
        const name = eng.content.events.find((e) => e.id === eventId)?.name ?? '秋水广场烟花';
        eng.store.toast(`${name}到场奖励，洪城币 +${res.reward}`, 'success');
      }
    } catch {
      eng.fireworks.attendedKey = '';
    }
  }


export async function attendFountain(eng: Engine): Promise<void> {
    try {
      const res = await eng.store.attendFountain();
      if (res.granted) {
        eng.store.toast(`秋水广场喷泉到场奖励，洪城币 +${res.reward}`, 'success');
        if (res.stamp_granted) eng.store.toast('获得印章：秋水广场', 'success');
        if (res.quest_completed) eng.toastQuest(res.quest_completed);
      }
    } catch {
      eng.fountain.attendedKey = '';
    }
  }

  // ---------- frame update ----------

