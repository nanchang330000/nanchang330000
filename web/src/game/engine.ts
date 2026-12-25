import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { ContentPack, DignityZone, GameEvent, Landmark, Manifest, TileBuilding, TileDoc } from './contentTypes';
import {
  buildNavGraph, computeNavRoute, evaluateNavGuidance,
  type NavGraph, type NavManeuver, type NavPoint, type NavRoute,
} from './navigation';
import { buildCruiseDock, buildFishingSpot, buildLandmark, buildNightMarket, buildRiddleStand, buildStall, buildStationSign } from './landmarks';
import { buildBridge, bridgeColliders } from './bridges';
import { buildGreenery } from './greenery';
import { bindLandmarkModelHook, loadLandmarkModel, nearbyLandmarkModelIds } from './landmarkModels';
import { buildColliderIndex, canStand, circleOverlaps, clampCameraBoom, dist, hash2, inCrossing, isNearRoad, isRestorableLocation, onCrossing, pushCircleOut, resolveGroundMove, spanX, spanZ, zoneAt, type Collider, type ColliderIndex } from './worldMath';
import { buildingCollider, landmarkColliders, landmarkInteractRadius, landmarkSurfaces, propColliders, surfaceElevation, treeCollider, vehicleCollider, type LandmarkSurface } from './collision';
import { accessorySet, CAR_SEAT_LATERAL, createAvatar, createBlobShadow, DEFAULT_ACCENT, DEFAULT_PRIMARY, rideHeightForVehicle, seatOffsetForVehicle, type Avatar, type AvatarMount } from './avatar';
import { activeEventOfKind, eventWindow, formatCountdown } from './events';
import { collectJournalSpots, type JournalSpot } from './journal';
import { PresenceClient, type ChatMessage, type ChatScope, type PeerState, type PresenceStatus } from './presence';
import { useSessionStore } from '../stores/session';
import { track } from '../analytics/track';
import { playBikeBell, playTone, playVehicleHorn, playVoice, resolveVoiceUrl, unlockAudio } from './audio';
import { createTeleportFx, TELEPORT_CHARGE_S, type TeleportFx } from './teleportFx';
import { BUILDING_TINTS, buildRiverReflections, createFacadeEmissiveTexture, createFacadeTexture, createGroundDetailTexture, createSky, createTreeAtlasTexture, createWaterLook, createZoneGroundTexture, makeFacadeGeometry, makeTreeGeometries, makeTreeLeafGeometries, scatterTrees, type RiverReflections, type TreeSpot, type WaterLook } from './scenery';
import {
  applySkyColors, ATMOSPHERE_PRESETS, buildHorizonHills, buildSkyDecor, normalizeTimeOfDay, snapShadowAnchor, type SkyDecor, type TimeOfDay,
} from './atmosphere';
import type { PostFxPipeline } from './postFx';
import { AUTO_COOLDOWN_MS, AUTO_DOWNGRADE_FPS, AUTO_FALLBACK_FPS, AUTO_UPGRADE_FPS, AUTO_WARMUP_MS, nextAutoTier, qualityProfile, type QualityMode, type QualityTier } from './quality';
import {
  buildRoadRibbons, buildRoadSurfaces, createAsphaltTexture, createLampGlowTexture, makeLampPoleGeometry,
  makeStreetPropGeometries, makeTreePitGeometry, scatterLamps, scatterStreetProps, streetPropCollider,
  type LampSpot, type StreetPropKind, type StreetPropSpot,
} from './streetscape';
import { buildFirstPersonCockpit, buildVehicleModel } from './vehicleModels';
import { buildRoadIndex, buildShopfronts, type RoadIndex } from './shopfronts';
import { buildViaducts, type ViaductBuild } from './viaducts';
import { heightScale, normalizeAppearance, type AvatarAppearance } from './appearance';
import { buildApartmentSite } from './residential';
import { resolveHomeApartment } from './apartments';
import { buildRiverLife, type RiverLife } from './riverLife';
import { buildRiverfrontDetails, type RiverfrontVisual } from './riverfront';
import { buildCityWalkers, type CityWalkers } from './cityLife';
import { buildCityTraffic, type CityTraffic } from './traffic';
import { buildTrafficSignalSystem, type TrafficSignalSystem } from './trafficSignals';
import { paintLanduseTexture, scatterLanduseTrees, type LanduseDoc } from './landuse';
import { buildSportsCourts, type SportsCourtsVisual } from './sportsCourts';
import { buildInfillMeshes, generateInfillBuildings, type InfillBuilding } from './infill';
import { angleDiff, resolveControlMode, TOUCH_CONSTANTS, ZERO_MOVE, type MoveInput, type PlayControlMode } from './touchInput';

export interface Interactable {
  id: string;
  kind: 'apartment' | 'stall' | 'station' | 'landmark' | 'street' | 'food' | 'extra' | 'market' | 'cruise' | 'fishing' | 'riddle';
  title: string;
  action: string;
  x: number;
  z: number;
  radius: number;
  data: Record<string, unknown>;
}

export interface PromptInfo { title: string; action: string }
export interface VehicleState { name: string; kind: string; lightsOn: boolean; lightsAuto: boolean }
export interface ScreenPeer { id: string; nickname: string; sx: number; sy: number; distance: number }
export interface MinimapNavState {
  dist: number;
  angle: number;
  maneuver?: NavManeuver;
  headline?: string;
  subline?: string;
  distToNext?: number;
  etaSec?: number;
  crossings?: string[];
  routed?: boolean;
  offRoute?: boolean;
}
export interface MinimapState { x: number; z: number; yaw: number; nav?: MinimapNavState | null; route?: readonly NavPoint[] | null }
export interface EngineCallbacks {
  onOpenPanel(panel: string, payload?: unknown): void;
  onPrompt(info: PromptInfo | null): void;
  onMinimap(s: MinimapState): void;
  onDignity(zone: DignityZone | null): void;
  onPeersScreen(peers: ScreenPeer[]): void;
  onPresenceStatus(status: PresenceStatus): void;
  onEventHint(text: string | null): void;
  onFountainWindow(active: boolean): void;
  onFlagWindow(active: boolean): void;
  onFireworksWindow(active: boolean, name?: string): void;
  onFerris(active: boolean): void;
  onBootReady(loadMs: number): void;
  onBootProgress?(loaded: number, total: number): void;
  onWaypointReached(label: string): void;
  onWorldEvent?(kind: string, phase: string, durationS: number): void;
  onSocial?(kind: string, data: Record<string, unknown>): void;
  onChat?(msg: ChatMessage): void;
  onChatError?(code: string, message: string): void;
  onLocation?(loc: { x: number; z: number; yaw: number }): void;
  onTourChange?(active: boolean): void;
  onControlMode?(mode: PlayControlMode): void;
  onTeleportFlash?(kind: 'charge' | 'arrival'): void;
  onVehicleState?(state: VehicleState): void;
}

interface TileVisual {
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
interface PeerVisual {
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

const FERRIS_MS = 12000;
const PLAYER_RADIUS = 0.45;
const CAMERA_DIST_MIN = 3.5;
const CAMERA_DIST_MAX = 40;
const CAMERA_AVOID_OFFSETS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, Math.PI / 2, -Math.PI / 2, 2, -2, 2.5, -2.5, Math.PI] as const;

export class Engine {
  private store = useSessionStore();
  private renderer: THREE.WebGLRenderer;
  private maxAnisotropy = 1;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private raf = 0;
  private landuseDoc: Promise<LanduseDoc | null> | null = null;
  private lastT = 0;
  private disposed = false;
  private inputEnabled = true;
  private keys = new Set<string>();
  private dragging = false;
  private touchMove: MoveInput = { ...ZERO_MOVE };
  private touchBoost = false;
  private touchBrake = false;
  private jumpBufferUntil = 0;
  private lastLookInputAt = 0;
  private lastControlMode: PlayControlMode | '' = '';

  private manifest!: Manifest;
  private content!: ContentPack;
  private tiles = new Map<string, TileVisual>();
  private tileMetaMap = new Map<string, Manifest['tiles'][number]>();
  private loadingTiles = new Set<string>();
  private staticColliders: Collider[] = [];
  private staticColliderIndex: ColliderIndex | null = null;

  private player = new THREE.Group();
  private avatar: Avatar | null = null;
  private lookKey = '';
  private blob: THREE.Mesh | null = null;
  private facadeGeo!: THREE.BoxGeometry;
  private facadeMat!: THREE.MeshLambertMaterial;
  private treeGeos: THREE.BufferGeometry[] = [];
  private treeLeafGeos: THREE.BufferGeometry[] = [];
  private treeMat!: THREE.MeshLambertMaterial;
  private treeLeafMat!: THREE.MeshLambertMaterial;
  private treeLeafDepthMat: THREE.MeshDepthMaterial | null = null;
  private treeAtlas: THREE.Texture | null = null;
  private treeMap = new Map<string, TreeSpot[]>();
  private lampGeo!: THREE.BufferGeometry;
  private lampMat!: THREE.MeshLambertMaterial;
  private lampGlowMat!: THREE.PointsMaterial;
  private lampPoolGeo!: THREE.PlaneGeometry;
  private lampPoolMat!: THREE.MeshBasicMaterial;
  private lampPoolTex: THREE.CanvasTexture | null = null;
  private lampMap = new Map<string, LampSpot[]>();
  private streetMat!: THREE.MeshLambertMaterial;
  private propGeos!: Record<StreetPropKind, THREE.BufferGeometry>;
  private treePitGeo!: THREE.BufferGeometry;
  private propMap = new Map<string, StreetPropSpot[]>();
  private roadIndex: RoadIndex | null = null;
  private curbIndex: ColliderIndex | null = null;
  private landuseTreeIndex: ColliderIndex | null = null;
  private shopfrontMat!: THREE.MeshLambertMaterial;
  private waterLook: WaterLook | null = null;
  private groundDetailTex: THREE.CanvasTexture | null = null;
  private riverReflections: RiverReflections | null = null;
  private pendingMarkers: { x: number; z: number; color: number; radius: number }[] = [];
  private markerMeshes: THREE.InstancedMesh[] = [];
  private groundMat: THREE.MeshStandardMaterial | null = null;
  private roadMats: Record<string, THREE.MeshStandardMaterial> = {};
  private sky: THREE.Mesh | null = null;
  private skyDecor: SkyDecor | null = null;
  private hills: THREE.Mesh | null = null;
  private hemiLight: THREE.HemisphereLight | null = null;
  private sunLight: THREE.DirectionalLight | null = null;
  private fillLight: THREE.DirectionalLight | null = null;
  private bridgeStrips: THREE.Mesh[] = [];
  private bridgeMats: { mat: THREE.MeshLambertMaterial; day: number; night: number }[] = [];
  private landmarkLights: { light: THREE.PointLight; baseIntensity: number }[] = [];
  private landmarkMats = new Map<string, THREE.MeshStandardMaterial[]>();
  private envTex: THREE.Texture | null = null;
  private postFx: PostFxPipeline | null = null;
  private postFxLoading = false;
  private postFxDisabled = false;
  private postFxSizedForBloom = false;
  private timeOfDay: TimeOfDay = 'day';
  private shadowAnchor: [number, number] = [Number.NaN, Number.NaN];
  private elapsed = 0;
  private waypoint: { x: number; z: number; label: string } | null = null;
  private beacon: THREE.Group | null = null;
  private navGraph: NavGraph | null = null;
  private navRoute: NavRoute | null = null;
  private navRibbon: THREE.Mesh | null = null;
  private navRibbonMat: THREE.ShaderMaterial | null = null;
  private navChevrons: THREE.InstancedMesh | null = null;
  private navChevronItems: { x: number; y: number; z: number; yaw: number; s: number; scale: number }[] = [];
  private navDummy = new THREE.Object3D();
  private navColTmp = new THREE.Color();
  private navBaseCol = new THREE.Color('#0c8c68');
  private navGlowCol = new THREE.Color('#5ef2c1');
  private navOffRouteSince = 0;
  private navLastRerouteAt = 0;
  private navRibbonKey = '';
  private qualityMode: QualityMode = 'auto';
  private qualityTier: QualityTier = 'medium';
  private startedAt = 0;
  private lastTierChangeAt = 0;
  private highUpgradeBlockedUntil = 0;
  private treesVisible = true;
  private landuseTrees: THREE.InstancedMesh[] = [];
  private sportsCourtsVisual: SportsCourtsVisual | null = null;
  private infillVisual: { group: THREE.Group; dispose(): void } | null = null;
  private infillGrid = new Map<string, InfillBuilding[]>();
  private fpsAcc = 0;
  private fpsFrames = 0;
  private lowFpsWindows = 0;
  private highFpsWindows = 0;
  private presenceSuspended = false;
  private gltfLoader: GLTFLoader | null = null;
  private dracoLoader: DRACOLoader | null = null;
  private pos = { x: 0, z: 0 };
  private yaw = 0;
  private camYaw = 0;
  private camPitch = 0.32;
  private camDist = 9;
  private camBoom = 9;
  private camAvoidYaw = 0;
  private jumpY = 0;
  private velY = 0;
  private anim = 'idle';
  private riding = false;
  private vehicleReady = false;
  private vehiclePos = { x: 0, z: 0, y: 0, yaw: 0.8 };
  private vehicleMesh: THREE.Group | null = null;
  private vehicleNightRig: THREE.Group | null = null;
  private vehicleHeadlight: THREE.SpotLight | null = null;
  private cockpitMesh: THREE.Group | null = null;
  private vehicleKind = 'ebike';
  private vehicleLean = 0;
  private vehicleSteer = 0;
  private vehicleLightsOn = false;
  private vehicleLightsAuto = true;
  private bellAt = 0;
  private firstPerson = false;
  private tandemRiding = false;
  private tandemKind: string | null = null;
  private tour = { active: false, startedAt: 0, manualPhase: -1 };
  private tourCurve: THREE.CatmullRomCurve3 | null = null;
  private tourLookCurve: THREE.CatmullRomCurve3 | null = null;
  private riverLife: RiverLife | null = null;
  private riverfrontVisual: RiverfrontVisual | null = null;
  private viaductBuild: ViaductBuild | null = null;
  private cityWalkers: CityWalkers | null = null;
  private cityTraffic: CityTraffic | null = null;
  private citySignals: TrafficSignalSystem | null = null;
  private activeVehicleKey = '';
  private moving = false;
  private curSpeed = 0;
  private lastMoveDir = { x: 0, z: 1 };
  private baseFov = 62;
  private camTarget = new THREE.Vector3();

  private interactables: Interactable[] = [];
  private nearest: Interactable | null = null;
  private lastPromptKey = '';
  private journalSpots: JournalSpot[] = [];
  private journalAt = 0;
  private journalPending = new Set<string>();
  private discoveryToastQueue: { name: string; reward: number }[] = [];
  private discoveryToastTimer: ReturnType<typeof setTimeout> | null = null;
  private landmarkGroups = new Map<string, THREE.Group>();
  private landmarkModelsRequested = new Set<string>();
  private landmarkCheckAt = 0;
  private fountainJets: THREE.Group | null = null;
  private fireworksGroup: THREE.Group | null = null;
  private fireworksBursts: { points: THREE.Points; mat: THREE.PointsMaterial; offset: number }[] = [];
  private fireworks = { previewUntil: 0, attendedKey: '', inRadiusSince: 0 };
  private tpFx: TeleportFx | null = null;
  private tpPending: { x: number; z: number; yaw?: number; t: number } | null = null;
  private groundY = 0;
  private onRamp = false;
  private elevationSites: { x: number; z: number; surfaces: LandmarkSurface[] }[] = [];
  private eventHintShown = '';
  private ferrisWheel: THREE.Group | null = null;
  private ferris = { active: false, startedAt: 0, savedX: 0, savedZ: 0 };

  private dignityZone: DignityZone | null = null;
  private dignitySince = 0;
  private crossingCheckAt = 0;
  private fountain = { inRadiusSince: 0, attendedKey: '', hint: '', announced: false };
  private flag = { dwellStart: 0, watchedKey: '', announced: false };
  private eventCheckAt = 0;
  private streamAt = 0;
  private minimapAt = 0;
  private booted = false;
  private bootTargets: Set<string> | null = null;
  private bootLoaded = new Set<string>();
  private bootFinishing = false;
  private bootStartedAt = 0;
  private bootStart = typeof performance !== 'undefined' ? performance.now() : 0;
  private apartmentLeft = false;

  private presence: PresenceClient | null = null;
  private presenceCheckAt = 0;
  private presenceSendAt = 0;
  private presenceLastKey = '';
  private presenceLastSentAt = 0;
  private presenceStatus: PresenceStatus = 'disabled';
  private peers = new Map<string, PeerState>();
  private peerVisuals = new Map<string, PeerVisual>();
  private peerScreenAt = 0;
  private peerScreenKey = '';
  private presenceSeq = 0;
  private followPeerId: string | null = null;
  private reportedLocation: { x: number; z: number; yaw: number } | null = null;
  private locationReportAt = 0;


  constructor(
    private canvas: HTMLCanvasElement,
    manifest: Manifest,
    content: ContentPack,
    private cb: EngineCallbacks,
    private initialLocation?: { x: number; z: number; yaw: number } | null,
  ) {
    this.manifest = manifest;
    this.content = content;
    for (const t of manifest.tiles) this.tileMetaMap.set(t.id, t);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 1);
    // Avoid synchronous getProgramInfoLog stalls in production; keep diagnostics in dev.
    if (import.meta.env.PROD) this.renderer.debug.checkShaderErrors = false;
    this.renderer.setPixelRatio(qualityProfile('medium', window.devicePixelRatio || 1).pixelRatio);
    this.renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = ATMOSPHERE_PRESETS.day.exposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(62, (canvas.clientWidth || window.innerWidth) / (canvas.clientHeight || window.innerHeight), 0.6, 5200);
    this.scene.add(this.camera);
    this.scene.background = new THREE.Color(ATMOSPHERE_PRESETS.day.background);
    this.scene.fog = new THREE.Fog(ATMOSPHERE_PRESETS.day.fogColor, 760, 3300);
  }

  start(): void {
    this.getGltfLoader();
    this.dracoLoader?.preload();
    this.buildStaticWorld();
    this.initPlayer();
    this.bindInput();
    this.startedAt = performance.now();
    this.setQuality(this.store.saveState?.settings.quality ?? 'auto');
    this.setTimeOfDay(normalizeTimeOfDay(this.store.saveState?.settings.timeOfDay ?? this.timeOfDay));
    this.emitControlMode();
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    this.prewarm();
    this.ensureLandmarkModels(this.pos.x, this.pos.z);
    void this.loadLanduse();
    if (this.qualityTier !== 'low' && !this.shouldUseBloom()) void this.ensurePostFx();
  }

  private loop = (t: number): void => {
    if (this.disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (t - this.lastT) / 1000));
    this.lastT = t;
    this.update(dt, t);
    if (this.shouldUseBloom() && this.postFx) {
      try {
        this.postFx.render();
      } catch (err) {
        console.warn('[engine] postFx render failed, falling back to direct render', err);
        this.postFxDisabled = true;
        this.postFx?.dispose();
        this.postFx = null;
        this.postFxSizedForBloom = false;
        this.renderer.render(this.scene, this.camera);
      }
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    if (!this.disposed) this.raf = requestAnimationFrame(this.loop);
  };

  /**
   * Swap in Blender-authored GLBs as the player approaches; procedural models
   * stay in place for distant landmarks until their hero asset streams in.
   */
  private ensureLandmarkModels(x: number, z: number): void {
    for (const id of nearbyLandmarkModelIds(this.content.landmarks, x, z)) {
      if (this.landmarkModelsRequested.has(id)) continue;
      const lm = this.content.landmarks.find((l) => l.id === id);
      if (!lm) continue;
      this.landmarkModelsRequested.add(id);
      void this.attachLandmarkModel(id, lm);
    }
  }

  private async attachLandmarkModel(id: string, lm: Landmark): Promise<void> {
    try {
      const model = await loadLandmarkModel(id, this.getGltfLoader(), import.meta.env.BASE_URL, this.manifest.world_version);
      if (!model || this.disposed) return;
      model.name = id;
      model.userData.isGlb = true;
      model.position.set(lm.pos.x, 0, lm.pos.z);
      const hooks = bindLandmarkModelHook(id, model);
      if (hooks.wheel) this.ferrisWheel = hooks.wheel as THREE.Group;
      if (hooks.fountainJets) {
        this.fountainJets = hooks.fountainJets as THREE.Group;
        hooks.fountainJets.visible = false;
      }
      const current = this.landmarkGroups.get(id);
      if (current) {
        this.scene.remove(current);
        this.disposeObject(current, false);
      }
      const mats = new Set<THREE.MeshStandardMaterial>();
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const transparent = list.some((m) => m.transparent);
        mesh.castShadow = !transparent;
        mesh.receiveShadow = !transparent;
        for (const m of list) {
          if (m instanceof THREE.MeshStandardMaterial) mats.add(m);
        }
      });
      this.landmarkMats.set(id, Array.from(mats));
      this.applyLandmarkAtmosphere(id);
      this.scene.add(model);
      this.landmarkGroups.set(id, model);
    } catch {
      // keep the procedural landmark if the GLB asset is missing or fails to decode
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    if (this.discoveryToastTimer) clearTimeout(this.discoveryToastTimer);
    this.unbindInput();
    this.presence?.close();
    this.presence = null;
    for (const tile of this.tiles.values()) {
      this.scene.remove(tile.root);
      tile.mesh?.dispose();
      if (tile.gltf) this.disposeObject(tile.gltf);
      tile.trees?.forEach((m) => m.dispose());
      tile.treePits?.dispose();
      tile.props?.meshes.forEach((m) => m.dispose());
      tile.lamps?.pole.dispose();
      tile.lamps?.glow.geometry.dispose();
      tile.lamps?.pool.dispose();
      tile.shopfronts?.geometry.dispose();
    }
    this.tiles.clear();
    for (const group of this.landmarkGroups.values()) {
      this.scene.remove(group);
      this.disposeObject(group, Boolean(group.userData.isGlb));
    }
    this.landmarkGroups.clear();
    this.landmarkMats.clear();
    for (const vis of this.peerVisuals.values()) {
      this.scene.remove(vis.root);
      vis.avatar?.dispose();
      if (vis.vehicle) this.disposeObject(vis.vehicle);
    }
    this.peerVisuals.clear();
    this.peers.clear();
    this.avatar?.dispose();
    this.avatar = null;
    if (this.vehicleMesh) {
      this.scene.remove(this.vehicleMesh);
      this.disposeObject(this.vehicleMesh);
      this.vehicleMesh = null;
      this.vehicleNightRig = null;
      this.vehicleHeadlight = null;
    }
    if (this.cockpitMesh) {
      this.camera.remove(this.cockpitMesh);
      this.disposeObject(this.cockpitMesh);
      this.cockpitMesh = null;
    }
    this.dracoLoader?.dispose();
    this.dracoLoader = null;
    this.gltfLoader = null;
    for (const m of this.landuseTrees) {
      this.scene.remove(m);
      m.dispose();
    }
    this.landuseTrees = [];
    if (this.infillVisual) {
      this.scene.remove(this.infillVisual.group);
      this.infillVisual.dispose();
      this.infillVisual = null;
    }
    if (this.sportsCourtsVisual) {
      this.scene.remove(this.sportsCourtsVisual.group);
      this.sportsCourtsVisual.dispose();
      this.sportsCourtsVisual = null;
    }
    this.infillGrid.clear();
    if (this.riverLife) {
      this.scene.remove(this.riverLife.group);
      this.riverLife.dispose();
      this.riverLife = null;
    }
    if (this.riverfrontVisual) {
      this.scene.remove(this.riverfrontVisual.group);
      this.riverfrontVisual.dispose();
      this.riverfrontVisual = null;
    }
    if (this.cityWalkers) {
      this.scene.remove(this.cityWalkers.group);
      this.cityWalkers.dispose();
      this.cityWalkers = null;
    }
    if (this.cityTraffic) {
      this.scene.remove(this.cityTraffic.group);
      this.cityTraffic.dispose();
      this.cityTraffic = null;
    }
    if (this.citySignals) {
      this.scene.remove(this.citySignals.group);
      this.citySignals.dispose();
      this.citySignals = null;
    }
    if (this.skyDecor) {
      this.scene.remove(this.skyDecor.group);
      this.skyDecor.dispose();
      this.skyDecor = null;
    }
    if (this.riverReflections) {
      this.scene.remove(this.riverReflections.group);
      this.riverReflections.dispose();
      this.riverReflections = null;
    }
    if (this.navRibbon) {
      this.scene.remove(this.navRibbon);
      this.navRibbon.geometry.dispose();
      this.navRibbonMat?.dispose();
      this.navRibbon = null;
      this.navRibbonMat = null;
    }
    if (this.navChevrons) {
      this.scene.remove(this.navChevrons);
      this.navChevrons.geometry.dispose();
      (this.navChevrons.material as THREE.Material).dispose();
      this.navChevrons = null;
      this.navChevronItems.length = 0;
    }
    if (this.tpFx) {
      this.scene.remove(this.tpFx.group);
      this.tpFx.dispose();
      this.tpFx = null;
    }
    this.tpPending = null;
    for (const m of this.markerMeshes) {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.markerMeshes = [];
    this.postFx?.dispose();
    this.postFx = null;
    this.postFxSizedForBloom = false;
    this.envTex?.dispose();
    this.envTex = null;
    this.scene.environment = null;
    this.facadeGeo?.dispose();
    if (this.facadeMat) {
      this.facadeMat.map?.dispose();
      this.facadeMat.emissiveMap?.dispose();
      this.facadeMat.dispose();
    }
    this.treeGeos.forEach((g) => g.dispose());
    this.treeGeos = [];
    this.treeLeafGeos.forEach((g) => g.dispose());
    this.treeLeafGeos = [];
    this.treeAtlas?.dispose();
    this.treeAtlas = null;
    this.treeMat?.dispose();
    this.treeLeafMat?.dispose();
    this.treeLeafDepthMat?.dispose();
    this.treeLeafDepthMat = null;
    this.lampGeo?.dispose();
    this.lampMat?.dispose();
    this.lampGlowMat?.dispose();
    this.lampPoolGeo?.dispose();
    this.lampPoolMat?.dispose();
    this.lampPoolTex?.dispose();
    this.lampPoolTex = null;
    this.streetMat?.dispose();
    this.treePitGeo?.dispose();
    if (this.propGeos) Object.values(this.propGeos).forEach((g) => g.dispose());
    this.shopfrontMat?.dispose();
    this.waterLook?.dispose();
    this.waterLook = null;
    this.groundDetailTex?.dispose();
    this.groundDetailTex = null;
    this.beacon?.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    this.groundMat?.map?.dispose();
    this.groundMat?.dispose();
    this.groundMat = null;
    (this.renderer as unknown as { dispose?: () => void }).dispose?.();
  }

  setInputEnabled(flag: boolean): void {
    this.inputEnabled = flag;
    if (!flag) {
      this.keys.clear();
      this.clearTouchInput();
    }
    this.emitControlMode();
  }

  setTouchMove(input: MoveInput): void {
    this.touchMove = input;
  }

  setTouchBoost(active: boolean): void {
    this.touchBoost = active;
  }

  setTouchBrake(active: boolean): void {
    this.touchBrake = active;
  }

  orbitBy(dyaw: number, dpitch: number): void {
    if (!this.inputEnabled) return;
    this.camYaw -= dyaw;
    this.camPitch = Math.max(0.06, Math.min(1.15, this.camPitch + dpitch));
    this.lastLookInputAt = performance.now();
  }

  zoomBy(deltaDist: number): void {
    if (!this.inputEnabled) return;
    this.camDist = Math.max(CAMERA_DIST_MIN, Math.min(CAMERA_DIST_MAX, this.camDist + deltaDist));
  }

  recenterCamera(): void {
    this.camYaw = this.yaw;
    this.camPitch = 0.32;
    this.lastLookInputAt = performance.now();
  }

  queueJump(): void {
    if (!this.inputEnabled || this.riding) return;
    this.jumpBufferUntil = performance.now() + TOUCH_CONSTANTS.JUMP_BUFFER_MS;
  }

  clearTouchInput(): void {
    this.touchMove = { ...ZERO_MOVE };
    this.touchBoost = false;
    this.touchBrake = false;
    this.jumpBufferUntil = 0;
  }

  private emitControlMode(): void {
    const m = this.getControlMode();
    if (m !== this.lastControlMode) {
      this.lastControlMode = m;
      this.cb.onControlMode?.(m);
    }
  }

  getControlMode(): PlayControlMode {
    return resolveControlMode({
      panelOpen: this.blockedByPanel || !this.inputEnabled,
      touring: this.tour.active,
      ferris: this.ferris.active,
      passenger: this.tandemRiding,
      riding: this.riding,
    });
  }

  isFirstPerson(): boolean {
    return this.firstPerson;
  }

  isNearVehicle(): boolean {
    return !this.riding && this.tryMountNearVehicle();
  }

  dismountVehicle(): void {
    this.dismount(false);
  }

  // ---------- quality tiers & presence control ----------

  setQuality(mode: string): void {
    const m: QualityMode = mode === 'low' || mode === 'medium' || mode === 'high' ? mode : 'auto';
    this.qualityMode = m;
    this.qualityTier = m === 'auto' ? 'medium' : m;
    this.lowFpsWindows = 0;
    this.highFpsWindows = 0;
    this.lastTierChangeAt = performance.now();
    this.highUpgradeBlockedUntil = 0;
    this.applyQualityTier();
  }

  private applyQualityTier(): void {
    const profile = qualityProfile(this.qualityTier, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(profile.pixelRatio);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.treesVisible = profile.treesVisible;
    for (const m of this.landuseTrees) m.visible = this.treesVisible;
    for (const tile of this.tiles.values()) {
      tile.trees?.forEach((m) => { m.visible = this.treesVisible; });
      if (tile.treePits) tile.treePits.visible = this.treesVisible;
    }
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) {
      fog.far = profile.fogFar;
      fog.near = fog.far * ATMOSPHERE_PRESETS[this.timeOfDay].fogNearRatio;
      const p = ATMOSPHERE_PRESETS[this.timeOfDay];
      this.waterLook?.applyAtmosphere({
        color: p.waterColor, specular: p.waterSpecular, skyHorizon: p.sky.horizon,
        sunOffset: p.sunOffset, fogColor: p.fogColor, fogNear: fog.near, fogFar: fog.far,
      });
    }
    this.syncShadowMode();
    if (this.sunLight && this.qualityTier !== 'low') {
      const sExt = this.qualityTier === 'high' ? 48 : 64;
      const sc = this.sunLight.shadow.camera;
      if (sc.right !== sExt) {
        sc.left = -sExt;
        sc.right = sExt;
        sc.top = sExt;
        sc.bottom = -sExt;
        sc.updateProjectionMatrix();
        this.sunLight.shadow.needsUpdate = true;
      }
    }
    if (this.shouldUseBloom()) {
      this.activatePostFxForBloom(ATMOSPHERE_PRESETS[this.timeOfDay].bloomStrength);
    } else {
      this.postFx?.setBloom(0);
    }
    const nightMul = this.timeOfDay === 'day' ? 0 : this.timeOfDay === 'dusk' ? 0.55 : 1;
    const lightMul = nightMul * (this.qualityTier === 'low' ? 0.72 : 1);
    for (const item of this.landmarkLights) {
      item.light.visible = nightMul > 0.01;
      item.light.intensity = item.baseIntensity * lightMul;
    }
    this.syncVehicleNightRig();
  }

  /**
   * Keep the shadow program variant stable across times of day. At night the sun
   * stays a shadow-casting light in the shader but its shadow intensity is zero
   * and the map stops updating, so toggling night does not recompile every material.
   */
  private syncShadowMode(): void {
    if (!this.sunLight) return;
    const wantShadow = this.qualityTier !== 'low';
    if (this.renderer.shadowMap.enabled !== wantShadow) {
      this.renderer.shadowMap.enabled = wantShadow;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.sunLight.castShadow = wantShadow;
    const shadowOn = wantShadow && ATMOSPHERE_PRESETS[this.timeOfDay].shadowsEnabled;
    this.sunLight.shadow.intensity = shadowOn ? 1 : 0;
    this.sunLight.shadow.autoUpdate = shadowOn;
    if (shadowOn || !this.sunLight.shadow.map) this.sunLight.shadow.needsUpdate = true;
  }

  setTimeOfDay(mode: TimeOfDay): void {
    const next = normalizeTimeOfDay(mode);
    this.timeOfDay = next;
    this.applyAtmosphere();
  }

  private shouldUseBloom(): boolean {
    return !this.postFxDisabled && this.qualityTier !== 'low' && ATMOSPHERE_PRESETS[this.timeOfDay].bloomStrength > 0.01;
  }

  private ensurePostFx(): void {
    if (this.postFxDisabled || this.postFx || this.postFxLoading || this.disposed) return;
    this.postFxLoading = true;
    void import('./postFx').then(({ createPostFx }) => {
      if (this.disposed) return;
      this.postFx = createPostFx(this.renderer, this.scene, this.camera);
      if (this.shouldUseBloom()) {
        this.postFxSizedForBloom = true;
        this.postFx.setBloom(ATMOSPHERE_PRESETS[this.timeOfDay].bloomStrength);
      } else {
        this.postFxSizedForBloom = false;
        this.postFx.setBloom(0);
        this.warmPostFxShaders();
      }
    }).catch(() => {
      // fall back to direct rendering if postprocessing fails to load or initialize
      this.postFxDisabled = true;
      this.postFx?.dispose();
      this.postFx = null;
      this.postFxSizedForBloom = false;
    }).finally(() => {
      this.postFxLoading = false;
    });
  }

  private activatePostFxForBloom(strength: number): void {
    this.ensurePostFx();
    if (!this.postFx) return;
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.postFx.resize(w, h, this.renderer.getPixelRatio());
    this.postFxSizedForBloom = true;
    this.postFx.setBloom(strength);
  }

  /** Compile bloom shaders once at 8x8 behind the boot splash so the first dusk/night switch is instant. */
  private warmPostFxShaders(): void {
    if (!this.postFx || this.booted || this.shouldUseBloom()) return;
    try {
      this.postFx.resize(8, 8, 1);
      this.postFx.setBloom(0.25);
      this.postFx.render();
    } finally {
      this.postFx.setBloom(0);
    }
  }

  private bakeEnvironment(): void {
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(20, 16, 12),
        new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }),
      );
      applySkyColors(dome, ATMOSPHERE_PRESETS.day);
      envScene.add(dome);
      const rt = pmrem.fromScene(envScene, 0.04);
      this.envTex = rt.texture;
      this.scene.environment = this.envTex;
      dome.geometry.dispose();
      (dome.material as THREE.Material).dispose();
      pmrem.dispose();
    } catch {
      // older software WebGL contexts can skip PMREM gracefully
    }
  }

  private applyLandmarkAtmosphere(id?: string): void {
    const p = ATMOSPHERE_PRESETS[this.timeOfDay];
    const applyMats = (mats: THREE.MeshStandardMaterial[]) => {
      for (const m of mats) {
        if (m.userData.hasEmissive) {
          const base = typeof m.userData.baseEmissiveIntensity === 'number' ? m.userData.baseEmissiveIntensity : 1;
          m.emissiveIntensity = base * p.landmarkEmissive;
        }
        m.envMapIntensity = 1;
      }
    };
    if (id) {
      const mats = this.landmarkMats.get(id);
      if (mats) applyMats(mats);
      return;
    }
    for (const mats of this.landmarkMats.values()) applyMats(mats);
  }

  private applyAtmosphere(): void {
    const p = ATMOSPHERE_PRESETS[this.timeOfDay];
    this.renderer.toneMappingExposure = p.exposure;
    this.scene.background = new THREE.Color(p.background);
    this.scene.environmentIntensity = p.envIntensity;
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) {
      fog.color.setHex(p.fogColor);
      fog.near = fog.far * p.fogNearRatio;
    }
    if (this.sky) applySkyColors(this.sky, p);
    this.skyDecor?.applyTimeOfDay(this.timeOfDay);
    this.riverReflections?.applyTimeOfDay(this.timeOfDay);
    if (this.hills) (this.hills.material as THREE.MeshBasicMaterial).color.setHex(p.hillsColor);
    if (this.hemiLight) {
      this.hemiLight.color.setHex(p.hemiSky);
      this.hemiLight.groundColor.setHex(p.hemiGround);
      this.hemiLight.intensity = p.hemiIntensity;
    }
    if (this.sunLight) {
      this.sunLight.color.setHex(p.sunColor);
      this.sunLight.intensity = p.sunIntensity;
    }
    if (this.fillLight) {
      this.fillLight.color.setHex(p.fillColor);
      this.fillLight.intensity = p.fillIntensity;
    }
    this.syncShadowMode();
    this.shadowAnchor = [Number.NaN, Number.NaN];
    this.updateShadowAnchor(this.pos.x, this.pos.z);

    if (this.groundMat) this.groundMat.color.setHex(p.groundTint);
    for (const cls of Object.keys(this.roadMats)) {
      this.roadMats[cls].color.setHex(cls === 'tunnel' ? 0x262b35 : p.roadTint);
    }
    if (this.waterLook) {
      const fogNear = fog ? fog.near : 760;
      const fogFar = fog ? fog.far : 3300;
      this.waterLook.applyAtmosphere({
        color: p.waterColor, specular: p.waterSpecular, skyHorizon: p.sky.horizon,
        sunOffset: p.sunOffset, fogColor: p.fogColor, fogNear, fogFar,
      });
    }
    if (this.lampGlowMat) this.lampGlowMat.opacity = p.lampOpacity;
    if (this.lampPoolMat) {
      const poolOpacity = this.timeOfDay === 'day' ? 0 : this.timeOfDay === 'dusk' ? 0.32 : 0.58;
      this.lampPoolMat.opacity = poolOpacity;
      this.lampPoolMat.visible = poolOpacity > 0.01;
    }
    for (const strip of this.bridgeStrips) {
      strip.visible = p.bridgeStripVisible;
    }
    for (const bm of this.bridgeMats) {
      if (this.timeOfDay === 'day') bm.mat.color.setHex(bm.day);
      else if (this.timeOfDay === 'dusk') bm.mat.color.setHex(bm.day).lerp(new THREE.Color(bm.night), 0.35);
      else bm.mat.color.setHex(bm.night);
    }
    const uplightMul = this.timeOfDay === 'day' ? 0 : this.timeOfDay === 'dusk' ? 0.55 : 1;
    const uplightTrim = this.qualityTier === 'low' ? 0.72 : 1;
    for (const item of this.landmarkLights) {
      item.light.visible = uplightMul > 0.01;
      item.light.intensity = item.baseIntensity * uplightMul * uplightTrim;
    }
    this.cityTraffic?.setNight(this.timeOfDay !== 'day');
    this.syncVehicleNightRig();
    if (this.facadeMat) this.facadeMat.emissiveIntensity = p.buildingEmissive;
    for (const tile of this.tiles.values()) {
      tile.pbrMats?.forEach((m) => {
        m.envMapIntensity = 0.45;
      });
      tile.facadeMats?.forEach((m) => {
        m.emissiveIntensity = p.buildingEmissive;
      });
    }
    this.applyLandmarkAtmosphere();
    if (this.shouldUseBloom()) {
      this.activatePostFxForBloom(p.bloomStrength);
    } else {
      this.postFx?.setBloom(0);
    }
  }

  private updateShadowAnchor(x: number, z: number): void {
    if (!this.sunLight || !this.sunLight.castShadow) return;
    const [ax, az] = snapShadowAnchor(x, z, 2);
    if (ax === this.shadowAnchor[0] && az === this.shadowAnchor[1]) return;
    this.shadowAnchor = [ax, az];
    const [ox, oy, oz] = ATMOSPHERE_PRESETS[this.timeOfDay].sunOffset;
    this.sunLight.position.set(ax + ox, oy, az + oz);
    this.sunLight.target.position.set(ax, 0, az);
    this.sunLight.target.updateMatrixWorld();
  }

  private adaptQuality(dt: number): void {
    if (this.qualityMode !== 'auto') return;
    const now = performance.now();
    // Ignore shader-compile and tile-streaming hitches right after boot or a tier switch.
    if (now - this.startedAt < AUTO_WARMUP_MS || now - this.lastTierChangeAt < AUTO_COOLDOWN_MS) {
      this.fpsAcc = 0;
      this.fpsFrames = 0;
      return;
    }
    this.fpsAcc += dt;
    this.fpsFrames += 1;
    if (this.fpsAcc < 2) return;
    const fps = this.fpsFrames / this.fpsAcc;
    this.fpsAcc = 0;
    this.fpsFrames = 0;
    const downCut = this.qualityTier === 'high' ? AUTO_DOWNGRADE_FPS : AUTO_FALLBACK_FPS;
    const canUpgradeHigh = this.qualityTier !== 'medium' || now >= this.highUpgradeBlockedUntil;
    if (fps < downCut) {
      this.highFpsWindows = 0;
      this.lowFpsWindows += 1;
    } else if (fps > AUTO_UPGRADE_FPS && canUpgradeHigh) {
      this.lowFpsWindows = 0;
      this.highFpsWindows += 1;
    } else {
      this.lowFpsWindows = 0;
      this.highFpsWindows = 0;
    }
    const next = nextAutoTier(this.qualityTier, this.lowFpsWindows, this.highFpsWindows);
    if (!next) return;
    if (this.qualityTier === 'high' && next === 'medium') this.highUpgradeBlockedUntil = now + 120000;
    this.qualityTier = next;
    this.lowFpsWindows = 0;
    this.highFpsWindows = 0;
    this.lastTierChangeAt = now;
    this.applyQualityTier();
  }

  setPresenceSuspended(flag: boolean): void {
    this.presenceSuspended = flag;
    if (flag && this.presence) {
      this.presence.close();
      this.presence = null;
      this.peers.clear();
      this.presenceStatus = 'disabled';
      this.cb.onPresenceStatus('disabled');
    }
  }

  // ---------- world construction ----------

  private buildStaticWorld(): void {
    const sx = spanX(this.manifest);
    const sz = spanZ(this.manifest);

    // sky dome, clouds/stars/moon, horizon hills and zoned ground plane
    this.sky = createSky();
    this.scene.add(this.sky);
    this.skyDecor = buildSkyDecor();
    this.scene.add(this.skyDecor.group);
    this.hills = buildHorizonHills(0, 0);
    this.scene.add(this.hills);
    this.tpFx = createTeleportFx();
    this.scene.add(this.tpFx.group);
    this.elevationSites = this.content.landmarks
      .map((lm) => ({ x: lm.pos.x, z: lm.pos.z, surfaces: landmarkSurfaces(lm.id) }))
      .filter((site) => site.surfaces.length > 0);

    const groundTex = createZoneGroundTexture(this.manifest);
    const detailTex = createGroundDetailTexture();
    this.groundDetailTex = detailTex;
    this.groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      color: ATMOSPHERE_PRESETS.day.groundTint,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });
    this.groundMat.onBeforeCompile = (shader) => {
      shader.uniforms.uDetailMap = { value: detailTex };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWorldPos;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvGroundWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uDetailMap;\nvarying vec3 vGroundWorldPos;')
        .replace(
          '#include <map_fragment>',
          '#include <map_fragment>\nfloat gDetail = texture2D(uDetailMap, vGroundWorldPos.xz * 0.075).r;\nfloat gMacro = texture2D(uDetailMap, vGroundWorldPos.xz * 0.011).r;\ndiffuseColor.rgb *= mix(0.84, 1.07, gDetail * 0.62 + gMacro * 0.38);',
        );
    };
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(sx, sz),
      this.groundMat,
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(sx / 2, -0.14, sz / 2);
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.bakeEnvironment();
    const dayP = ATMOSPHERE_PRESETS.day;
    this.hemiLight = new THREE.HemisphereLight(dayP.hemiSky, dayP.hemiGround, dayP.hemiIntensity);
    this.scene.add(this.hemiLight);
    const sun = new THREE.DirectionalLight(dayP.sunColor, dayP.sunIntensity);
    sun.position.set(2029 + dayP.sunOffset[0], dayP.sunOffset[1], 2229 + dayP.sunOffset[2]);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 650;
    const sExt = 64;
    sun.shadow.camera.left = -sExt;
    sun.shadow.camera.right = sExt;
    sun.shadow.camera.top = sExt;
    sun.shadow.camera.bottom = -sExt;
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.025;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;
    const fill = new THREE.DirectionalLight(dayP.fillColor, dayP.fillIntensity);
    fill.position.set(-1800, 1400, 4200);
    this.scene.add(fill);
    this.fillLight = fill;

    // shared materials for buildings and street trees
    this.facadeGeo = makeFacadeGeometry();
    this.facadeMat = new THREE.MeshLambertMaterial({
      map: createFacadeTexture(),
      emissive: 0xffffff,
      emissiveMap: createFacadeEmissiveTexture(),
      emissiveIntensity: 0,
    });
    this.treeGeos = makeTreeGeometries();
    this.treeLeafGeos = makeTreeLeafGeometries();
    this.treeAtlas = typeof document !== 'undefined' ? createTreeAtlasTexture() : null;
    this.treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: this.treeAtlas ?? undefined });
    this.treeLeafMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: this.treeAtlas ?? undefined,
      alphaTest: 0.28,
      alphaToCoverage: this.renderer.capabilities.isWebGL2,
      side: THREE.DoubleSide,
    });
    this.treeLeafDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking, map: this.treeAtlas ?? undefined, alphaTest: 0.28,
    });
    this.treeMap = scatterTrees(this.manifest);
    this.lampMap = scatterLamps(this.manifest, this.content);
    this.streetMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.propGeos = makeStreetPropGeometries();
    this.treePitGeo = makeTreePitGeometry();
    this.propMap = scatterStreetProps(this.manifest, this.content, { trees: this.treeMap, lamps: this.lampMap });
    const plaza = this.content.landmarks.find((l) => l.id === 'lm_qiushui_square');
    if (plaza) this.addTreeCluster(plaza.pos.x, plaza.pos.z, 54, 16, 0.95);
    const spawn = this.content.apartments[0].spawn;
    this.addTreeCluster(spawn.x + 14, spawn.z - 12, 12, 5, 0.8, true);
    this.addTreeCluster(spawn.x - 13, spawn.z - 17, 5.5, 3, 0.85, true);
    this.addTreeCluster(spawn.x + 15, spawn.z - 19, 5, 3, 0.8, true);

    // water
    const waterLook = createWaterLook();
    this.waterLook = waterLook;
    const waterMat = waterLook.material;
    const initFog = this.scene.fog as THREE.Fog | null;
    waterLook.applyAtmosphere({
      color: dayP.waterColor, specular: dayP.waterSpecular, skyHorizon: dayP.sky.horizon,
      sunOffset: dayP.sunOffset, fogColor: dayP.fogColor,
      fogNear: initFog ? initFog.near : 760, fogFar: initFog ? initFog.far : 3300,
    });
    const shapes: THREE.Shape[] = [];
    const addWater = (polygon: number[][]) => {
      const shape = new THREE.Shape();
      polygon.forEach(([x, z], i) => { if (i === 0) shape.moveTo(x, -z); else shape.lineTo(x, -z); });
      shapes.push(shape);
    };
    for (const poly of this.manifest.water.river.polygons) addWater(poly);
    for (const lake of this.manifest.water.lakes) addWater(lake.polygon);
    if (shapes.length > 0) {
      const geo = new THREE.ShapeGeometry(shapes);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, waterMat);
      // Keep water above ground (-0.03) but below sidewalks (0.022), roads (0.045) and bridges (0.054).
      mesh.position.y = 0.008;
      this.scene.add(mesh);
    }
    this.riverReflections = buildRiverReflections(this.manifest);
    this.scene.add(this.riverReflections.group);

    // roads: one merged textured ribbon per class, with UVs for the asphalt map
    const asphalt = createAsphaltTexture();
    this.roadMats = {
      arterial: new THREE.MeshStandardMaterial({ color: ATMOSPHERE_PRESETS.day.roadTint, map: asphalt, roughness: 0.86, metalness: 0.05, envMapIntensity: 0.35 }),
      local: new THREE.MeshStandardMaterial({ color: ATMOSPHERE_PRESETS.day.roadTint, map: asphalt, roughness: 0.88, metalness: 0.04, envMapIntensity: 0.32 }),
      bridge: new THREE.MeshStandardMaterial({ color: ATMOSPHERE_PRESETS.day.roadTint, map: asphalt, roughness: 0.85, metalness: 0.06, envMapIntensity: 0.36 }),
      tunnel: new THREE.MeshStandardMaterial({ color: 0x262b35, map: asphalt, roughness: 0.9, metalness: 0.04, envMapIntensity: 0.2 }),
    };
    const roadGeos = buildRoadRibbons(this.manifest);
    for (const cls of Object.keys(roadGeos) as ('arterial' | 'local' | 'bridge' | 'tunnel')[]) {
      const geo = roadGeos[cls];
      if (geo) {
        const roadMesh = new THREE.Mesh(geo, this.roadMats[cls] ?? this.roadMats.arterial);
        roadMesh.receiveShadow = true;
        this.scene.add(roadMesh);
      }
    }

    // raised viaducts and interchanges from OSM bridge=yes + layer tags
    const viaducts = buildViaducts(this.manifest);
    this.viaductBuild = viaducts;
    if (viaducts) {
      const deckMesh = new THREE.Mesh(viaducts.deck, this.roadMats.bridge ?? this.roadMats.arterial);
      deckMesh.receiveShadow = true;
      const structureMat = new THREE.MeshStandardMaterial({
        vertexColors: true, side: THREE.DoubleSide, roughness: 0.88, metalness: 0.03, envMapIntensity: 0.28,
      });
      const structureMesh = new THREE.Mesh(viaducts.structure, structureMat);
      structureMesh.castShadow = true;
      structureMesh.receiveShadow = true;
      this.scene.add(deckMesh, structureMesh);
      if (viaducts.markings) {
        this.scene.add(new THREE.Mesh(viaducts.markings, new THREE.MeshLambertMaterial({
          vertexColors: true, transparent: true, opacity: 0.88, depthWrite: false,
          polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
        })));
      }
      this.staticColliders.push(...viaducts.colliders);
    }

    // sidewalks, lane markings and street lamps give the streets a human scale
    const surfaces = buildRoadSurfaces(this.manifest);
    surfaces.sidewalk.receiveShadow = true;
    surfaces.curbs.receiveShadow = true;
    surfaces.curbs.castShadow = true;
    this.scene.add(surfaces.sidewalk, surfaces.curbs, surfaces.markings);
    this.curbIndex = buildColliderIndex(surfaces.curbColliders);
    this.lampGeo = makeLampPoleGeometry();
    this.lampMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.lampPoolTex = createLampGlowTexture();
    this.lampGlowMat = new THREE.PointsMaterial({
      map: this.lampPoolTex, color: 0xffd58a, size: 3.0, sizeAttenuation: true,
      transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.lampPoolGeo = new THREE.PlaneGeometry(11, 11);
    this.lampPoolGeo.rotateX(-Math.PI / 2);
    this.lampPoolMat = new THREE.MeshBasicMaterial({
      map: this.lampPoolTex, color: 0xffca7a, transparent: true, opacity: 0,
      visible: false, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.shopfrontMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.roadIndex = buildRoadIndex(this.manifest);

    // park lawns, kerbs, shrubs and flower beds
    const greenery = buildGreenery();
    greenery.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      m.receiveShadow = true;
      m.castShadow = true;
    });
    this.scene.add(greenery);

    // bridges & tunnel portals
    this.bridgeStrips = [];
    this.bridgeMats = [];
    const bridgeNightColors: Record<string, number> = {
      asphalt: 0x6f82a3,
      pylon: 0xa1b5d4,
      parapet: 0x8ea4c7,
      sidewalk: 0x7c90b2,
      structure: 0x7083a3,
    };
    for (const bridge of this.manifest.bridges) {
      const group = buildBridge(bridge, this.manifest.crossing_geometry, this.manifest);
      const strip = group.userData.nightStrip as THREE.Mesh | undefined;
      if (strip) this.bridgeStrips.push(strip);
      const nm = group.userData.nightMaterials as Record<string, THREE.MeshLambertMaterial> | undefined;
      if (nm) {
        for (const [k, nightHex] of Object.entries(bridgeNightColors)) {
          const mat = nm[k];
          if (mat) this.bridgeMats.push({ mat, day: mat.color.getHex(), night: nightHex });
        }
      }
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || mesh === strip) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      });
      this.scene.add(group);
    }
    this.staticColliders.push(...bridgeColliders(this.manifest.bridges, this.manifest.crossing_geometry, this.manifest));

    // landmarks
    this.landmarkLights = [];
    const uplightDefs: Record<string, { pos: [number, number, number]; color: number; intensity: number; distance: number }[]> = {
      lm_tengwangge: [
        { pos: [39, 16, 27], color: 0xffc97d, intensity: 42, distance: 130 },
        { pos: [47, 16, 0], color: 0xffc97d, intensity: 42, distance: 130 },
        { pos: [83, 12, 24], color: 0xffd592, intensity: 34, distance: 120 },
        { pos: [152, 12, 48], color: 0xffc97d, intensity: 30, distance: 120 },
        { pos: [75, 18, -320], color: 0xffd592, intensity: 40, distance: 220 },
      ],
      lm_shengjinta: [{ pos: [0, 20, 24], color: 0xffc97d, intensity: 34, distance: 120 }],
      lm_greenland_303: [{ pos: [0, 14, 34], color: 0xffda99, intensity: 32, distance: 120 }],
      lm_bayi_square: [{ pos: [0, 18, 22], color: 0xffd191, intensity: 30, distance: 120 }],
      lm_wanshougong: [{ pos: [0, 12, 24], color: 0xffc276, intensity: 26, distance: 110 }],
    };
    for (const lm of this.content.landmarks) {
      const defs = uplightDefs[lm.id];
      if (defs) {
        for (const d of defs) {
          const pl = new THREE.PointLight(d.color, 0, d.distance, 1.15);
          pl.position.set(lm.pos.x + d.pos[0], d.pos[1], lm.pos.z + d.pos[2]);
          pl.visible = false;
          this.scene.add(pl);
          this.landmarkLights.push({ light: pl, baseIntensity: d.intensity });
        }
      }
      const group = buildLandmark(lm.id);
      if (group) {
        group.position.set(lm.pos.x, 0, lm.pos.z);
        this.scene.add(group);
        this.staticColliders.push(...landmarkColliders(lm.id, lm.pos.x, lm.pos.z));
        this.landmarkGroups.set(lm.id, group);
        if (lm.id === 'lm_qiushui_square') {
          const jets = group.userData.fountainJets as THREE.Group | undefined;
          if (jets) { this.fountainJets = jets; jets.visible = false; }
        }
        if (lm.id === 'lm_nc_star') {
          const wheel = group.userData.wheel as THREE.Group | undefined;
          if (wheel) this.ferrisWheel = wheel;
        }
      }
      this.addMarker(lm.pos.x, lm.pos.z, 0xf2c14e, lm.radius_m * 0.35);
      this.interactables.push({
        id: lm.id, kind: 'landmark', title: lm.name,
        action: lm.level === 'L2' ? '交互' : '查看',
        x: lm.pos.x, z: lm.pos.z,
        radius: landmarkInteractRadius(lm.id, lm.level === 'L2' ? 26 : 18),
        data: { landmark: lm },
      });
    }

    // metro station entrances
    const lineColors = new Map(this.content.metro.lines.map((l) => [l.id, l.color]));
    for (const st of this.content.metro.stations) {
      const sign = buildStationSign(lineColors.get(st.line) ?? '#c8402e');
      sign.position.set(st.pos.x, 0, st.pos.z);
      this.scene.add(sign);
      this.addMarker(st.pos.x, st.pos.z, 0xc8402e, 3.2);
      this.interactables.push({
        id: st.id, kind: 'station', title: st.name + '站',
        action: st.rideable ? '乘车' : '查看站点',
        x: st.pos.x, z: st.pos.z, radius: 10,
        data: { station: st },
      });
    }

    // early breakfast stalls
    for (const stall of this.content.early_stalls) {
      const g = buildStall();
      g.position.set(stall.pos.x, 0, stall.pos.z);
      this.scene.add(g);
      this.addMarker(stall.pos.x, stall.pos.z, 0xf2c14e, 3.6);
      this.interactables.push({
        id: stall.id, kind: 'stall', title: stall.name, action: '开始过早摊',
        x: stall.pos.x, z: stall.pos.z, radius: 7,
        data: { stall },
      });
    }

    // night market stalls (mg_stall)
    for (const market of this.content.night_markets ?? []) {
      const g = buildNightMarket();
      g.position.set(market.pos.x, 0, market.pos.z);
      this.scene.add(g);
      this.addMarker(market.pos.x, market.pos.z, 0xffb347, 5);
      this.interactables.push({
        id: market.id, kind: 'market', title: market.name, action: '摆摊',
        x: market.pos.x, z: market.pos.z, radius: 9,
        data: { market },
      });
    }

    // Ganjiang night fishing platforms (mg_fishing)
    for (const spot of this.content.fishing_spots ?? []) {
      const g = buildFishingSpot();
      g.position.set(spot.pos.x, 0, spot.pos.z);
      g.rotation.y = spot.yaw ?? 0;
      this.scene.add(g);
      this.addMarker(spot.pos.x, spot.pos.z, 0x5fd4c0, 4.2);
      this.interactables.push({
        id: spot.id, kind: 'fishing', title: spot.name, action: '夜钓',
        x: spot.pos.x, z: spot.pos.z, radius: 9,
        data: { spot },
      });
    }

    // Shengjin Tower lantern riddle stand (mg_riddle)
    for (const spot of this.content.riddle_spots ?? []) {
      const g = buildRiddleStand();
      g.position.set(spot.pos.x, 0, spot.pos.z);
      g.rotation.y = spot.yaw ?? 0;
      this.scene.add(g);
      this.addMarker(spot.pos.x, spot.pos.z, 0xffb347, 4.6);
      this.interactables.push({
        id: spot.id, kind: 'riddle', title: spot.name, action: '猜灯谜',
        x: spot.pos.x, z: spot.pos.z, radius: 9,
        data: { spot },
      });
    }

    // Ganjiang cruise docks
    for (const cruise of this.content.cruises ?? []) {
      for (const dock of cruise.docks) {
        const g = buildCruiseDock();
        g.position.set(dock.pos.x, 0, dock.pos.z);
        this.scene.add(g);
        this.addMarker(dock.pos.x, dock.pos.z, 0x2f62c9, 4.2);
        this.interactables.push({
          id: dock.id, kind: 'cruise', title: dock.name, action: '乘船',
          x: dock.pos.x, z: dock.pos.z, radius: 9,
          data: { dock, cruise },
        });
      }
    }

    // weekend fireworks bursts over the Ganjiang, east of Qiushui Square
    const fw = new THREE.Group();
    fw.position.set(2540, 0, 2240);
    const fwSprite = (() => {
      if (typeof document === 'undefined') return null;
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const g = c.getContext('2d');
      if (!g) return null;
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      return tex;
    })();
    const burstDefs = [
      { pos: [0, 52, 0], colorA: 0xf2c14e, colorB: 0xe8543e, offset: 0 },
      { pos: [-58, 42, 36], colorA: 0x2fb39a, colorB: 0xffe08a, offset: 0.55 },
      { pos: [60, 62, -28], colorA: 0xe8543e, colorB: 0xf2c14e, offset: 1.1 },
      { pos: [8, 74, 24], colorA: 0x4f86e8, colorB: 0xffe08a, offset: 1.6 },
    ];
    for (const def of burstDefs) {
      const count = 72;
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const cA = new THREE.Color(def.colorA);
      const cB = new THREE.Color(def.colorB);
      for (let i = 0; i < count; i++) {
        const y = 1 - (i / (count - 1)) * 2;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const phi = i * 2.399963;
        positions[i * 3] = Math.cos(phi) * r;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = Math.sin(phi) * r;
        const c = cA.clone().lerp(cB, (i % 7) / 6);
        colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const pm = new THREE.PointsMaterial({
        size: 5.6, vertexColors: true, map: fwSprite, transparent: true, opacity: 1, depthWrite: false,
        sizeAttenuation: true,
      });
      const points = new THREE.Points(geo, pm);
      points.position.set(def.pos[0], def.pos[1], def.pos[2]);
      fw.add(points);
      this.fireworksBursts.push({ points, mat: pm, offset: def.offset });
    }
    fw.visible = false;
    this.fireworksGroup = fw;
    this.scene.add(fw);

    // streets, foods, extra POIs
    for (const s of this.content.streets) {
      this.addMarker(s.pos.x, s.pos.z, 0x0f7a6a, 4.5);
      this.interactables.push({ id: s.id, kind: 'street', title: s.name, action: '查看街区', x: s.pos.x, z: s.pos.z, radius: 14, data: { street: s } });
    }
    for (const f of this.content.foods) {
      this.addMarker(f.pos.x, f.pos.z, 0xc8402e, 2.4);
      this.interactables.push({ id: f.id, kind: 'food', title: f.name, action: '查看美食', x: f.pos.x, z: f.pos.z, radius: 9, data: { food: f } });
    }
    for (const e of this.content.extra_pois) {
      this.addMarker(e.pos.x, e.pos.z, 0x2f62c9, 2.4);
      this.interactables.push({ id: e.id, kind: 'extra', title: e.name, action: '查看', x: e.pos.x, z: e.pos.z, radius: 9, data: { poi: e } });
    }

    // apartment tower, paved forecourt and street furniture
    const siteApt = this.content.apartments[0];
    const homeApt = resolveHomeApartment(this.content.apartments, this.store.saveState?.home.apartment_id) ?? siteApt;
    this.scene.add(buildApartmentSite(siteApt.spawn));
    this.addMarker(siteApt.spawn.x, siteApt.spawn.z, 0xf2c14e, 2.2);
    this.interactables.push({
      id: homeApt.id, kind: 'apartment', title: homeApt.name, action: '查看住所',
      x: siteApt.spawn.x, z: siteApt.spawn.z, radius: 8, data: { apartment: homeApt },
    });

    this.flushMarkers();
    // ambient river life: sailboats, wupeng boats and circling river gulls
    this.riverLife = buildRiverLife(this.manifest);
    this.scene.add(this.riverLife.group);
    const riverClearZones = [
      ...(this.content.fishing_spots ?? []).map((s) => ({ x: s.pos.x, z: s.pos.z, r: 9 })),
      ...(this.content.cruises ?? []).flatMap((c) => c.docks.map((d) => ({ x: d.pos.x, z: d.pos.z, r: 10 }))),
    ];
    this.riverfrontVisual = buildRiverfrontDetails(this.manifest, riverClearZones);
    this.scene.add(this.riverfrontVisual.group);
    this.staticColliders.push(...this.riverfrontVisual.colliders);
    // neighbourhood walkers on landmark plazas
    this.cityWalkers = buildCityWalkers();
    this.scene.add(this.cityWalkers.group);
    this.citySignals = buildTrafficSignalSystem(this.manifest);
    if (this.citySignals) this.scene.add(this.citySignals.group);
    this.cityTraffic = buildCityTraffic(this.manifest, 92, this.citySignals?.byNode);
    if (this.cityTraffic) this.scene.add(this.cityTraffic.group);
    void this.fetchLanduse();

    // static colliders for stalls, night markets, docks, station signs and the apartment block
    this.staticColliders.push(...propColliders(this.content));
    this.staticColliderIndex = buildColliderIndex(this.staticColliders, 32);

    // field journal: proximity discovery runs in update(); collect the spots once the world is built
    this.journalSpots = collectJournalSpots(this.content, this.manifest);

    // waypoint beacon: tall translucent gold beam visible through buildings
    const beacon = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.34, 110, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.5, depthTest: false, side: THREE.DoubleSide }),
    );
    beam.position.y = 55;
    beam.renderOrder = 6;
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(2.0, 2.55, 36),
      new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.14;
    halo.renderOrder = 6;
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.05, 0),
      new THREE.MeshBasicMaterial({ color: 0xf2c14e, depthTest: false }),
    );
    gem.position.y = 98;
    gem.renderOrder = 6;
    beacon.add(beam, halo, gem);
    beacon.visible = false;
    this.beacon = beacon;
    this.scene.add(beacon);
  }

  private static readonly MAX_NAV_CHEVRONS = 42;

  private ensureNavRibbon(): THREE.Mesh {
    if (!this.navRibbon) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uTotalDist: { value: 120 },
          uBaseColor: { value: new THREE.Color('#0b946e') },
          uCoreColor: { value: new THREE.Color('#7cf7cf') },
        },
        vertexShader: `
          varying vec2 vUv;
          varying float vDist;
          void main() {
            vUv = uv;
            vDist = uv.y;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uTotalDist;
          uniform vec3 uBaseColor;
          uniform vec3 uCoreColor;
          varying vec2 vUv;
          varying float vDist;
          void main() {
            float across = abs(vUv.x - 0.5) * 2.0;
            float outer = pow(max(0.0, 1.0 - across), 1.45);
            float core = exp(-across * across * 16.0);
            float flow = 0.74 + 0.26 * sin(vDist * 0.68 - uTime * 4.0);
            float fadeStart = smoothstep(2.0, 5.2, vDist);
            float fadeEnd = (1.0 - smoothstep(130.0, 200.0, vDist)) * smoothstep(0.0, 2.2, uTotalDist - vDist);
            float alpha = (outer * 0.50 + core * 0.42) * flow * fadeStart * fadeEnd;
            if (alpha < 0.01) discard;
            vec3 col = mix(uBaseColor, uCoreColor, clamp(core * 0.72, 0.0, 1.0));
            gl_FragColor = vec4(col, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.renderOrder = 5;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.navRibbonMat = mat;
      this.navRibbon = mesh;
      this.scene.add(mesh);
    }
    return this.navRibbon;
  }

  private ensureNavChevrons(): THREE.InstancedMesh {
    if (!this.navChevrons) {
      // Swept aerodynamic V-wing chevron lying flat on XZ, tip pointing +Z.
      const shape = new THREE.Shape();
      shape.moveTo(0, 0.44);
      shape.lineTo(0.64, -0.30);
      shape.lineTo(0.42, -0.38);
      shape.lineTo(0, 0.11);
      shape.lineTo(-0.42, -0.38);
      shape.lineTo(-0.64, -0.30);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.055, bevelEnabled: false });
      geo.rotateX(Math.PI / 2);
      geo.translate(0, 0.0275, 0);

      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.InstancedMesh(geo, mat, Engine.MAX_NAV_CHEVRONS);
      mesh.count = 0;
      mesh.renderOrder = 6;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.navChevrons = mesh;
      this.scene.add(mesh);
    }
    return this.navChevrons;
  }

  private animateNavGuide(): void {
    if (this.navRibbon?.visible && this.navRibbonMat) {
      this.navRibbonMat.uniforms.uTime.value = this.elapsed;
    }
    if (this.navChevrons?.visible && this.navChevronItems.length > 0) {
      const dummy = this.navDummy;
      const col = this.navColTmp;
      const base = this.navBaseCol;
      const glow = this.navGlowCol;
      const t = this.elapsed;
      for (let i = 0; i < this.navChevronItems.length; i++) {
        const it = this.navChevronItems[i];
        const wave = Math.pow(Math.max(0, Math.sin(it.s * 0.24 - t * 4.2)), 3.0);
        const s = it.scale * (1 + 0.14 * wave);
        dummy.position.set(it.x, it.y + wave * 0.055, it.z);
        dummy.rotation.set(0, it.yaw, 0);
        dummy.scale.set(s, 1, s);
        dummy.updateMatrix();
        this.navChevrons.setMatrixAt(i, dummy.matrix);
        col.copy(base).lerp(glow, wave * 0.88);
        this.navChevrons.setColorAt(i, col);
      }
      this.navChevrons.instanceMatrix.needsUpdate = true;
      if (this.navChevrons.instanceColor) this.navChevrons.instanceColor.needsUpdate = true;
    }
  }

  private updateNavRibbonGeometry(ahead: NavPoint[]): void {
    const mesh = this.ensureNavRibbon();
    const chevrons = this.ensureNavChevrons();
    if (ahead.length < 2) {
      mesh.visible = false;
      chevrons.visible = false;
      this.navChevronItems.length = 0;
      return;
    }
    const key = ahead.map((p) => `${Math.round(p.x)},${Math.round(p.z)}`).join('|');
    if (key === this.navRibbonKey && mesh.visible) return;
    this.navRibbonKey = key;

    // Build cumulative arc length along aheadPoints.
    const cum = new Array<number>(ahead.length);
    cum[0] = 0;
    for (let i = 1; i < ahead.length; i++) {
      cum[i] = cum[i - 1] + Math.hypot(ahead[i].x - ahead[i - 1].x, ahead[i].z - ahead[i - 1].z);
    }
    const totalLen = cum[cum.length - 1];
    if (totalLen < 2.6) {
      mesh.visible = false;
      chevrons.visible = false;
      this.navChevronItems.length = 0;
      return;
    }

    // Trim the first 2.0 m so the guide starts smoothly ahead of the player, never under their shoes.
    const startOffset = 2.0;
    const trimmed: { x: number; z: number; s: number }[] = [];
    for (let i = 1; i < ahead.length; i++) {
      const a = ahead[i - 1];
      const b = ahead[i];
      const sa = cum[i - 1];
      const sb = cum[i];
      if (sb <= startOffset) continue;
      if (trimmed.length === 0) {
        const t = sb > sa ? (startOffset - sa) / (sb - sa) : 0;
        trimmed.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, s: startOffset });
      }
      trimmed.push({ x: b.x, z: b.z, s: sb });
    }

    if (trimmed.length >= 2) {
      const hwBase = 0.78;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i < trimmed.length; i++) {
        const p = trimmed[i];
        const prev = trimmed[Math.max(0, i - 1)];
        const next = trimmed[Math.min(trimmed.length - 1, i + 1)];
        const dx = next.x - prev.x;
        const dz = next.z - prev.z;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;
        // Subtle width taper right as the trail emerges ahead of the player.
        const emerge = Math.min(1, Math.max(0.25, (p.s - startOffset) / 2.8));
        const hw = hwBase * emerge;
        const y = Math.max(0.22, this.elevationAt(p.x, p.z).y + 0.16);
        positions.push(p.x - nx * hw, y, p.z - nz * hw);
        positions.push(p.x + nx * hw, y, p.z + nz * hw);
        uvs.push(0, p.s, 1, p.s);
        if (i > 0) {
          const b = (i - 1) * 2;
          indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      mesh.geometry.dispose();
      mesh.geometry = geo;
      if (this.navRibbonMat) {
        this.navRibbonMat.uniforms.uTotalDist.value = totalLen;
      }
      mesh.visible = true;
    } else {
      mesh.visible = false;
    }

    // Place evenly spaced sculpted 3D floating chevrons starting 3.0 m ahead of the player.
    this.navChevronItems.length = 0;
    const step = 3.8;
    const maxS = Math.min(totalLen - 1.2, 160);
    let targetS = 3.0;
    let segIdx = 1;
    while (targetS <= maxS && this.navChevronItems.length < Engine.MAX_NAV_CHEVRONS) {
      while (segIdx < ahead.length - 1 && cum[segIdx] < targetS) segIdx++;
      const a = ahead[segIdx - 1];
      const b = ahead[segIdx];
      const segLen = cum[segIdx] - cum[segIdx - 1];
      const t = segLen > 1e-4 ? Math.max(0, Math.min(1, (targetS - cum[segIdx - 1]) / segLen)) : 0;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const y = Math.max(0.36, this.elevationAt(x, z).y + 0.30);
      const nearScale = Math.min(1, 0.80 + ((targetS - 3.0) / 4.2) * 0.20);
      const farScale = targetS > 95 ? Math.max(0.45, 1 - ((targetS - 95) / 70) * 0.55) : 1;
      this.navChevronItems.push({ x, y, z, yaw, s: targetS, scale: nearScale * farScale });
      targetS += step;
    }
    chevrons.count = this.navChevronItems.length;
    chevrons.visible = this.navChevronItems.length > 0;
    this.animateNavGuide();
  }

  getNavRoute(): readonly NavPoint[] | null {
    return this.navRoute?.points ?? null;
  }

  setWaypoint(x: number, z: number, label: string): void {
    this.waypoint = { x, z, label };
    if (this.beacon) {
      this.beacon.position.set(x, 0, z);
      this.beacon.visible = true;
    }
    if (!this.navGraph && this.manifest) {
      this.navGraph = buildNavGraph(this.manifest);
    }
    this.navRoute = this.navGraph
      ? computeNavRoute(this.navGraph, { x: this.pos.x, z: this.pos.z }, { x, z })
      : null;
    this.navOffRouteSince = 0;
    this.navLastRerouteAt = performance.now();
    this.navRibbonKey = '';
    if (this.navRoute) {
      const guide = evaluateNavGuidance(this.navRoute, this.pos, this.camYaw, this.riding ? 12 : 4.5);
      this.updateNavRibbonGeometry(guide.aheadPoints);
      this.cb.onMinimap({
        x: this.pos.x,
        z: this.pos.z,
        yaw: this.camYaw,
        route: this.navRoute.points,
        nav: {
          dist: guide.remainingDist,
          angle: guide.arrowAngle,
          maneuver: guide.nextStep.maneuver,
          headline: guide.headline,
          subline: guide.subline,
          distToNext: guide.distToNext,
          etaSec: guide.etaSec,
          crossings: guide.route.crossings,
          routed: guide.route.routed,
          offRoute: guide.offRoute,
        },
      });
    }
  }

  clearWaypoint(): void {
    this.waypoint = null;
    this.navRoute = null;
    this.navRibbonKey = '';
    this.navOffRouteSince = 0;
    if (this.beacon) this.beacon.visible = false;
    if (this.navRibbon) this.navRibbon.visible = false;
    if (this.navChevrons) {
      this.navChevrons.visible = false;
      this.navChevrons.count = 0;
    }
    this.navChevronItems.length = 0;
  }

  private fetchLanduse(): Promise<LanduseDoc | null> {
    if (!this.landuseDoc) {
      const wv = encodeURIComponent(this.manifest.world_version || 'dev');
      this.landuseDoc = fetch(`${import.meta.env.BASE_URL}world/landuse.json?v=${wv}`, { cache: 'force-cache' })
        .then(async (resp) => (resp.ok ? resp.json() as Promise<LanduseDoc> : null))
        .catch(() => null);
    }
    return this.landuseDoc;
  }

  private computeLanduseSync(doc: LanduseDoc, existingTrees: TreeSpot[]): { infill: InfillBuilding[]; spots: TreeSpot[] } {
    const infill = generateInfillBuildings(this.manifest, doc, this.content);
    const spots = scatterLanduseTrees(this.manifest, doc, existingTrees, 5200, infill);
    return { infill, spots };
  }

  /**
   * Infill placement and landuse tree scatter are pure CPU work (~270 ms); run
   * them in a worker so boot and the first playable frame stay responsive.
   */
  private async computeLanduse(doc: LanduseDoc, existingTrees: TreeSpot[]): Promise<{ infill: InfillBuilding[]; spots: TreeSpot[] }> {
    if (typeof Worker === 'undefined') return this.computeLanduseSync(doc, existingTrees);
    try {
      return await new Promise<{ infill: InfillBuilding[]; spots: TreeSpot[] }>((resolve, reject) => {
        const worker = new Worker(new URL('./landuseWorker.ts', import.meta.url), { type: 'module' });
        const finish = (err: Error | null, value?: { infill: InfillBuilding[]; spots: TreeSpot[] }): void => {
          worker.terminate();
          if (err) reject(err);
          else resolve(value as { infill: InfillBuilding[]; spots: TreeSpot[] });
        };
        worker.onmessage = (ev: MessageEvent<{ ok: boolean; infill?: InfillBuilding[]; spots?: TreeSpot[]; error?: string }>) => {
          const data = ev.data;
          if (data?.ok && Array.isArray(data.infill) && Array.isArray(data.spots)) {
            finish(null, { infill: data.infill, spots: data.spots });
          } else {
            finish(new Error(data?.error || 'landuse worker failed'));
          }
        };
        worker.onerror = (ev) => finish(new Error(ev.message || 'landuse worker error'));
        worker.postMessage({
          manifest: this.manifest,
          content: this.content,
          doc,
          existingTrees,
          maxTrees: 5200,
        });
      });
    } catch {
      return this.computeLanduseSync(doc, existingTrees);
    }
  }

  private async loadLanduse(): Promise<void> {
    try {
      const doc = await this.fetchLanduse();
      if (this.disposed || !doc || !doc.areas || !doc.paths) return;
      // Upgrade the 512 px base map to a crisp 2048 px OSM landuse + paths + building-pad ground map.
      if (this.groundMat) {
        const oldMap = this.groundMat.map;
        const tex = paintLanduseTexture(this.manifest, doc, 2048);
        this.groundMat.map = tex;
        this.groundMat.needsUpdate = true;
        oldMap?.dispose();
      }
      // Instantiate 3D basketball courts (hoops/backboards/rims) & soccer pitches (turf/goals) from real OSM pitch data.
      if (!this.sportsCourtsVisual) {
        const courts = buildSportsCourts(doc);
        if (courts) {
          this.scene.add(courts.group);
          this.sportsCourtsVisual = courts;
        }
      }
      const existingTrees = [...this.treeMap.values()].flat();
      const { infill, spots } = await this.computeLanduse(doc, existingTrees);
      if (this.disposed) return;
      // Fill sparse residential/commercial/campus/industrial blocks with low-rise courtyard context buildings.
      if (infill.length > 0 && this.facadeGeo && this.facadeMat) {
        const visual = buildInfillMeshes(infill, this.facadeGeo, this.facadeMat);
        this.scene.add(visual.group);
        this.infillVisual = visual;
        const cell = 120;
        for (const b of infill) {
          const k = `${Math.floor(b.x / cell)},${Math.floor(b.z / cell)}`;
          let list = this.infillGrid.get(k);
          if (!list) { list = []; this.infillGrid.set(k, list); }
          list.push(b);
        }
        this.settleCollision();
      }
      // Populate real OSM mapped trees plus deterministic park/woodland groves in 3 instanced draw calls.
      if (this.treeGeos.length > 0) {
        this.landuseTreeIndex = buildColliderIndex(spots.map(treeCollider), 32);
        if (spots.length > 0 && !this.disposed) {
          const variantCount = this.treeGeos.length;
          const groups: TreeSpot[][] = Array.from({ length: variantCount }, () => []);
          for (const t of spots) {
            const vi = t.v !== undefined ? Math.abs(Math.floor(t.v)) % variantCount : 0;
            groups[vi].push(t);
          }
          const pos = new THREE.Vector3();
          const q = new THREE.Quaternion();
          const e = new THREE.Euler();
          const scale = new THREE.Vector3();
          const mat = new THREE.Matrix4();
          groups.forEach((list, vi) => {
            if (!list.length) return;
            const mesh = new THREE.InstancedMesh(this.treeGeos[vi], this.treeMat, list.length);
            list.forEach((t, i) => {
              pos.set(t.x, 0.02, t.z);
              q.setFromEuler(e.set(0, t.r, 0));
              scale.set(t.s, t.s, t.s);
              mat.compose(pos, q, scale);
              mesh.setMatrixAt(i, mat);
            });
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
            mesh.receiveShadow = true;
            mesh.visible = this.treesVisible;
            this.scene.add(mesh);
            this.landuseTrees.push(mesh);
            const leafGeo = this.treeLeafGeos[vi];
            if (leafGeo) {
              const leaf = new THREE.InstancedMesh(leafGeo, this.treeLeafMat, list.length);
              list.forEach((t, i) => {
                pos.set(t.x, 0.02, t.z);
                q.setFromEuler(e.set(0, t.r, 0));
                scale.set(t.s, t.s, t.s);
                mat.compose(pos, q, scale);
                leaf.setMatrixAt(i, mat);
              });
              leaf.instanceMatrix.needsUpdate = true;
              leaf.computeBoundingSphere();
              leaf.receiveShadow = false;
              leaf.visible = this.treesVisible;
              this.scene.add(leaf);
              this.landuseTrees.push(leaf);
            }
          });
        }
      }
    } catch {
      // keep the base zoned ground texture if landuse.json is unavailable
    }
  }

  private addTreeCluster(cx: number, cz: number, radius: number, count: number, scale: number, withPit = false): void {
    const size = this.manifest.tile_size_m;
    const { cols, rows } = this.manifest.grid;
    const spawn = this.content.apartments[0]?.spawn;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.35;
      const r = radius * (0.88 + 0.12 * (((i * 37) % 10) / 10));
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (!canStand(x, z, this.manifest)) continue;
      if (isNearRoad(x, z, this.manifest, Math.max(1.0, 0.8 * scale))) continue;
      const onSpawnPlaza = withPit && spawn && x >= spawn.x - 21 && x <= spawn.x + 17 && z >= spawn.z - 22 && z <= spawn.z + 8;
      const col = Math.min(cols - 1, Math.max(0, Math.floor(x / size)));
      const row = Math.min(rows - 1, Math.max(0, Math.floor(z / size)));
      const key = `t_${col}_${row}`;
      const list = this.treeMap.get(key) ?? [];
      list.push({ x, z, s: scale, r: i * 1.3, pit: onSpawnPlaza || undefined });
      this.treeMap.set(key, list);
    }
  }

  private addMarker(x: number, z: number, color: number, radius: number): void {
    this.pendingMarkers.push({ x, z, color, radius });
  }

  private flushMarkers(): void {
    const items = this.pendingMarkers;
    this.pendingMarkers = [];
    if (items.length === 0) return;
    // Batch all POI ground markers into 2 instanced meshes (subtle ring + center disc).
    const ringGeo = new THREE.RingGeometry(0.955, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false });
    const ringInst = new THREE.InstancedMesh(ringGeo, ringMat, items.length);

    const discGeo = new THREE.CircleGeometry(0.955, 32);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.04, depthWrite: false });
    const discInst = new THREE.InstancedMesh(discGeo, discMat, items.length);

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    items.forEach((it, i) => {
      const outer = Math.max(2.2, it.radius * 0.92);
      const scale = outer + Math.max(0.22, outer * 0.06);
      dummy.position.set(it.x, 0.09, it.z);
      dummy.scale.set(scale, 1, scale);
      dummy.updateMatrix();
      ringInst.setMatrixAt(i, dummy.matrix);
      dummy.position.set(it.x, 0.085, it.z);
      dummy.updateMatrix();
      discInst.setMatrixAt(i, dummy.matrix);
      col.setHex(it.color);
      ringInst.setColorAt(i, col);
      discInst.setColorAt(i, col);
    });
    ringInst.instanceMatrix.needsUpdate = true;
    discInst.instanceMatrix.needsUpdate = true;
    if (ringInst.instanceColor) ringInst.instanceColor.needsUpdate = true;
    if (discInst.instanceColor) discInst.instanceColor.needsUpdate = true;
    ringInst.computeBoundingSphere();
    discInst.computeBoundingSphere();
    this.scene.add(ringInst, discInst);
    this.markerMeshes.push(ringInst, discInst);
  }

  private initPlayer(): void {
    const spawn = this.manifest.spawn;
    const saved = this.initialLocation;
    const resume = saved && isRestorableLocation(saved.x, saved.z, this.manifest)
      ? {
          x: saved.x,
          z: saved.z,
          yaw: Number.isFinite(saved.yaw) ? saved.yaw : spawn.yaw,
        }
      : null;
    const start = resume ?? { x: spawn.x, z: spawn.z, yaw: spawn.yaw };
    this.pos.x = start.x;
    this.pos.z = start.z;
    this.yaw = start.yaw;
    this.camYaw = start.yaw;
    this.reportedLocation = { x: start.x, z: start.z, yaw: start.yaw };
    if (resume && dist(start.x, start.z, spawn.x, spawn.z) > 10) this.apartmentLeft = true;

    this.player.position.set(this.pos.x, 0, this.pos.z);
    this.player.rotation.y = this.yaw;
    this.scene.add(this.player);
    this.updateShadowAnchor(this.pos.x, this.pos.z);

    const blob = createBlobShadow();
    blob.position.set(this.pos.x, 0.058, this.pos.z);
    this.blob = blob;
    this.scene.add(blob);
    this.applyUniformColor();

    this.vehiclePos.x = this.pos.x + 2;
    this.vehiclePos.z = this.pos.z + 1;
    this.vehiclePos.y = this.elevationAt(this.vehiclePos.x, this.vehiclePos.z).y;
    this.vehiclePos.yaw = 0.8 + Math.PI / 2;
  }

  getPlayerLocation(): { x: number; z: number; yaw: number; y: number } {
    return { x: this.pos.x, z: this.pos.z, yaw: this.yaw, y: this.groundY };
  }

  private applyUniformColor(): void {
    const c = this.content;
    const active = this.store.activeUniformId;
    const uniform = c.uniforms.find((u) => u.id === active);
    const accessories = this.store.accessories;
    const appearance = this.store.appearance;
    this.lookKey = this.avatarKey();
    if (this.avatar) {
      this.player.remove(this.avatar.group);
      this.avatar.dispose();
    }
    this.avatar = createAvatar(
      uniform?.palette?.[0] ?? DEFAULT_PRIMARY,
      uniform?.palette?.[1] ?? DEFAULT_ACCENT,
      uniform?.pattern,
      { accessories, appearance },
    );
    this.avatar.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) m.castShadow = true;
    });
    this.player.add(this.avatar.group);
    this.rebuildVehicleMesh();
  }

  private avatarKey(): string {
    const a = this.store.appearance;
    return `${this.store.activeUniformId ?? ''}|${this.store.accessories.join(',')}|${a.skin},${a.hairStyle},${a.hairColor},${a.pants},${a.headShape},${a.gender},${a.height}`;
  }

  setFirstPerson(flag: boolean): void {
    this.firstPerson = flag;
    this.syncCameraNear();
  }

  toggleFirstPerson(): boolean {
    this.firstPerson = !this.firstPerson;
    this.syncCameraNear();
    return this.firstPerson;
  }

  /** Near plane closer in first-person (handlebars), farther in third-person for better depth precision. */
  private syncCameraNear(): void {
    const near = this.firstPerson ? 0.3 : 0.6;
    if (Math.abs(this.camera.near - near) < 1e-4) return;
    this.camera.near = near;
    this.camera.updateProjectionMatrix();
  }

  private syncVehicleNightRig(): void {
    if (!this.vehicleNightRig) return;
    if (this.vehicleLightsAuto) this.vehicleLightsOn = this.timeOfDay !== 'day';
    const effective = this.riding ? this.vehicleLightsOn : this.timeOfDay !== 'day';
    this.vehicleNightRig.visible = effective;
    if (this.vehicleHeadlight) {
      const mul = !effective ? 0 : (this.timeOfDay === 'night' ? 1 : this.timeOfDay === 'dusk' ? 0.5 : 0.55) * (this.qualityTier === 'low' ? 0.72 : 1);
      this.vehicleHeadlight.intensity = 22 * mul;
      this.vehicleHeadlight.visible = effective;
    }
    this.cb.onVehicleState?.(this.getVehicleState());
  }

  getVehicleState(): VehicleState {
    return {
      name: this.currentVehicleName(),
      kind: this.vehicleKind,
      lightsOn: this.riding ? this.vehicleLightsOn : this.timeOfDay !== 'day',
      lightsAuto: this.vehicleLightsAuto,
    };
  }

  toggleVehicleLights(): boolean {
    if (!this.riding) return false;
    this.vehicleLightsAuto = false;
    this.vehicleLightsOn = !this.vehicleLightsOn;
    this.syncVehicleNightRig();
    this.store.toast(this.vehicleLightsOn ? '车灯已打开' : '车灯已关闭', 'info');
    return this.vehicleLightsOn;
  }

  ringVehicleBell(): void {
    if (!this.riding || !this.vehicleReady) return;
    const now = performance.now();
    if (now - this.bellAt < 180) return;
    this.bellAt = now;
    if (this.vehicleKind === 'car') playVehicleHorn();
    else playBikeBell();
  }

  private rebuildVehicleMesh(): void {
    if (this.vehicleMesh) {
      this.scene.remove(this.vehicleMesh);
      this.disposeObject(this.vehicleMesh);
      this.vehicleMesh = null;
      this.vehicleNightRig = null;
      this.vehicleHeadlight = null;
    }
    const vid = this.store.activeVehicleId;
    this.activeVehicleKey = vid ?? '';
    const v = this.content.vehicles.find((x) => x.id === vid) ?? this.content.vehicles[0];
    this.vehicleKind = v?.kind ?? 'ebike';
    const g = buildVehicleModel(this.vehicleKind, v?.id);
    g.visible = false;
    g.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
    });
    // Local vehicle forward points along +x (engine rotates mesh by yaw - PI/2).
    const isCar = this.vehicleKind === 'car';
    const frontX = isCar ? 1.98 : 0.88;
    const rearX = isCar ? -1.96 : -0.88;
    const lampY = isCar ? 0.72 : 0.88;
    const tailY = isCar ? 0.78 : 0.76;
    const nightRig = new THREE.Group();
    nightRig.name = 'vehicle_night_rig';

    const coneLen = isCar ? 13 : 8.5;
    const coneRad = isCar ? 2.4 : 1.55;
    const coneGeo = new THREE.ConeGeometry(coneRad, coneLen, 16, 1, true);
    // Point cone apex toward the lamp and flare outward along +x slightly downward.
    coneGeo.rotateZ(Math.PI / 2);
    coneGeo.translate(coneLen / 2, 0, 0);
    const gradCanvas = document.createElement('canvas');
    gradCanvas.width = 4;
    gradCanvas.height = 64;
    const gctx = gradCanvas.getContext('2d')!;
    const grad = gctx.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0.0, 'rgba(255,240,192,0.34)');
    grad.addColorStop(0.35, 'rgba(255,232,174,0.14)');
    grad.addColorStop(1.0, 'rgba(255,224,156,0.0)');
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, 4, 64);
    const coneTex = new THREE.CanvasTexture(gradCanvas);
    coneTex.colorSpace = THREE.SRGBColorSpace;
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: coneTex,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(frontX, lampY, 0);
    cone.rotation.z = -0.05;
    nightRig.add(cone);

    const headGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, isCar ? 0.18 : 0.14, isCar ? 1.32 : 0.24),
      new THREE.MeshBasicMaterial({ color: 0xfff5d6, toneMapped: false }),
    );
    headGlow.position.set(frontX, lampY, 0);
    nightRig.add(headGlow);

    const tailGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, isCar ? 0.18 : 0.12, isCar ? 1.36 : 0.24),
      new THREE.MeshBasicMaterial({ color: 0xff3b2f, toneMapped: false }),
    );
    tailGlow.position.set(rearX, tailY, 0);
    nightRig.add(tailGlow);

    const spot = new THREE.SpotLight(0xffefc4, 22, 38, Math.PI / 4.8, 0.55, 1.25);
    spot.position.set(frontX, lampY + 0.15, 0);
    const target = new THREE.Object3D();
    target.position.set(frontX + 20, -0.5, 0);
    g.add(spot, target);
    spot.target = target;

    g.add(nightRig);
    this.vehicleNightRig = nightRig;
    this.vehicleHeadlight = spot;
    this.vehicleLightsAuto = true;
    this.vehicleLightsOn = this.timeOfDay !== 'day';
    this.syncVehicleNightRig();
    this.vehicleMesh = g;
    this.scene.add(g);
    if (this.cockpitMesh) {
      this.camera.remove(this.cockpitMesh);
      this.disposeObject(this.cockpitMesh);
      this.cockpitMesh = null;
    }
    const cockpit = buildFirstPersonCockpit(this.vehicleKind, v?.id);
    cockpit.visible = false;
    this.camera.add(cockpit);
    this.cockpitMesh = cockpit;
  }

  // ---------- input ----------

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.defaultPrevented) return;
    const target = e.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    if (!this.inputEnabled) return;
    const code = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
    this.keys.add(code);
    if (e.repeat) return;
    switch (code) {
      case 'KeyE': this.onInteractKey(); break;
      case 'KeyV': this.toggleVehicle(); break;
      case 'KeyM': this.cb.onOpenPanel('map'); break;
      case 'KeyJ': this.cb.onOpenPanel('quests'); break;
      case 'KeyB': this.cb.onOpenPanel('journal'); break;
      case 'KeyP': this.cb.onOpenPanel('passport'); break;
      case 'KeyC': this.cb.onOpenPanel('resident'); break;
      case 'KeyG': this.cb.onOpenPanel('shop'); break;
      case 'KeyL': this.cb.onOpenPanel('leaderboard'); break;
      case 'KeyN': this.cb.onOpenPanel('mail'); break;
      case 'KeyF': this.cb.onOpenPanel('social'); break;
      case 'KeyT': this.cb.onOpenPanel('creator'); break;
      case 'KeyX': if (this.riding) this.toggleVehicleLights(); break;
      case 'KeyR': if (this.riding) this.ringVehicleBell(); break;
      case 'Escape':
        if (this.tour.active) this.stopTour();
        else this.cb.onOpenPanel('settings');
        break;
      default: break;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => { this.keys.delete(e.code); };
  private onBlur = (): void => { this.keys.clear(); this.clearTouchInput(); };
  private onMouseMove = (e: MouseEvent): void => {
    if (!this.inputEnabled || !this.dragging) return;
    const dx = e.movementX ?? 0;
    const dy = e.movementY ?? 0;
    this.camYaw -= dx * 0.0026;
    this.camPitch = Math.max(0.06, Math.min(1.15, this.camPitch + dy * 0.0022));
    this.lastLookInputAt = performance.now();
  };
  private onMouseDown = (e: MouseEvent): void => { if (e.button === 0) this.dragging = true; };
  private onMouseUp = (): void => { this.dragging = false; };
  private onWheel = (e: WheelEvent): void => {
    if (!this.inputEnabled) return;
    this.camDist = Math.max(CAMERA_DIST_MIN, Math.min(CAMERA_DIST_MAX, this.camDist + e.deltaY * 0.01));
  };

  private greeted = false;

  private playVoiceById(id: string): void {
    const url = resolveVoiceUrl(this.content.voices, id);
    void playVoice(url, this.store.saveState?.settings.voice !== false);
  }

  private onCanvasClick = (): void => {
    unlockAudio();
    if (!this.inputEnabled) return;
    if (!this.greeted) {
      this.greeted = true;
      this.playVoiceById('voice_event_04');
    }
  };
  private onResize = (): void => {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.postFx && this.shouldUseBloom()) this.postFx.resize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  };
  private onContextRestored = (): void => {
    if (this.disposed || this.raf) return;
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  };

  private bindInput(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: true });
    this.canvas.addEventListener('click', this.onCanvasClick);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    window.addEventListener('resize', this.onResize);
  }

  private unbindInput(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('click', this.onCanvasClick);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    window.removeEventListener('resize', this.onResize);
  }

  // ---------- tiles & streaming ----------

  private tileKey(col: number, row: number): string { return `t_${col}_${row}`; }

  private getGltfLoader(): GLTFLoader {
    if (!this.gltfLoader) {
      const loader = new GLTFLoader();
      const draco = new DRACOLoader();
      draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
      loader.setDRACOLoader(draco);
      this.dracoLoader = draco;
      this.gltfLoader = loader;
    }
    return this.gltfLoader;
  }

  private disposeMaterial(mat: THREE.Material, disposeTextures: boolean): void {
    // Procedural landmark materials are shared across landmarks via landmarks.ts caches.
    if (mat.userData?.shared) return;
    if (disposeTextures) {
      const rec = mat as unknown as Record<string, { dispose?: () => void } | undefined>;
      for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'aoMap', 'bumpMap']) {
        rec[k]?.dispose?.();
      }
    }
    mat.dispose();
  }

  private disposeObject(obj: THREE.Object3D, disposeTextures = true): void {
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) mat.forEach((m) => this.disposeMaterial(m, disposeTextures));
      else if (mat) this.disposeMaterial(mat, disposeTextures);
    });
  }

  private async loadTile(col: number, row: number): Promise<void> {
    const { cols, rows } = this.manifest.grid;
    if (col < 0 || row < 0 || col >= cols || row >= rows) return;
    const key = this.tileKey(col, row);
    if (this.tiles.has(key) || this.loadingTiles.has(key)) return;
    const info = this.tileMetaMap.get(key);
    if (!info) return;
    this.loadingTiles.add(key);
    try {
      const wv = encodeURIComponent(this.manifest.world_version || 'dev');
      const [res, glbRes] = await Promise.all([
        fetch(`${import.meta.env.BASE_URL}world/${info.file}?v=${wv}`, { cache: 'force-cache' }),
        info.glb ? fetch(`${import.meta.env.BASE_URL}world/${info.glb}?v=${wv}`, { cache: 'force-cache' }) : Promise.resolve(null),
      ]);
      if (!res.ok) throw new Error('tile ' + key);
      const doc = (await res.json()) as TileDoc;
      if (this.disposed || this.tiles.has(key)) return;
      const root = new THREE.Group();
      root.name = key;
      let mesh: THREE.InstancedMesh | undefined;
      let gltfObj: THREE.Object3D | undefined;
      let facadeMats: THREE.MeshStandardMaterial[] | undefined;
      let pbrMats: THREE.MeshStandardMaterial[] | undefined;
      let renderedByGltf = false;
      if (glbRes && glbRes.ok) {
        try {
          const buffer = await glbRes.arrayBuffer();
          const gltf = await this.getGltfLoader().parseAsync(buffer, '');
          gltfObj = gltf.scene;
          const p = ATMOSPHERE_PRESETS[this.timeOfDay];
          const foundEm = new Set<THREE.MeshStandardMaterial>();
          const foundPbr = new Set<THREE.MeshStandardMaterial>();
          gltfObj.traverse((obj) => {
            const mObj = obj as THREE.Mesh;
            if (!mObj.isMesh) return;
            mObj.castShadow = true;
            mObj.receiveShadow = true;
            const list = Array.isArray(mObj.material) ? mObj.material : [mObj.material];
            for (const m of list) {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.envMapIntensity = 0.45;
                for (const tex of [m.map, m.emissiveMap, m.normalMap, m.roughnessMap, m.metalnessMap]) {
                  if (tex && tex.anisotropy !== this.maxAnisotropy) {
                    tex.anisotropy = this.maxAnisotropy;
                    tex.needsUpdate = true;
                  }
                }
                foundPbr.add(m);
                if (m.emissiveMap) {
                  m.emissiveIntensity = p.buildingEmissive;
                  foundEm.add(m);
                }
              }
            }
          });
          if (foundEm.size) facadeMats = Array.from(foundEm);
          if (foundPbr.size) pbrMats = Array.from(foundPbr);
          root.add(gltfObj);
          renderedByGltf = true;
        } catch {
          renderedByGltf = false;
        }
      }
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const pos = new THREE.Vector3();
      const scale = new THREE.Vector3();
      const color = new THREE.Color();
      if (!renderedByGltf && doc.buildings.length > 0) {
        // fallback when the GLB is missing or fails to parse
        const count = doc.buildings.length;
        mesh = new THREE.InstancedMesh(this.facadeGeo, this.facadeMat, count);
        doc.buildings.forEach((b, i) => {
          pos.set(b.x, b.h / 2, b.z);
          q.setFromEuler(e.set(0, b.yaw ?? 0, 0));
          scale.set(b.w, b.h, b.d);
          m.compose(pos, q, scale);
          mesh!.setMatrixAt(i, m);
          const idx = Math.floor(hash2(b.x, b.z) * BUILDING_TINTS.length) % BUILDING_TINTS.length;
          color.setHex(BUILDING_TINTS[idx]);
          mesh!.setColorAt(i, color);
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        root.add(mesh);
      }

      let trees: THREE.InstancedMesh[] | undefined;
      const spots = (this.treeMap.get(key) ?? []).filter((t) => !doc.buildings.some((b) => treeHitsBuilding(t, b)));
      if (spots.length > 0 && this.treeGeos.length > 0) {
        const variantCount = this.treeGeos.length;
        const groups: TreeSpot[][] = Array.from({ length: variantCount }, () => []);
        for (const t of spots) {
          const vi = t.v !== undefined
            ? Math.abs(Math.floor(t.v)) % variantCount
            : Math.floor(hash2(t.x, t.z) * variantCount) % variantCount;
          groups[vi].push(t);
        }
        trees = [];
        groups.forEach((list, vi) => {
          if (!list.length) return;
          const mesh = new THREE.InstancedMesh(this.treeGeos[vi], this.treeMat, list.length);
          list.forEach((t, i) => {
            pos.set(t.x, t.pit ? 0.024 : 0.02, t.z);
            q.setFromEuler(e.set(0, t.r, 0));
            scale.set(t.s, t.s, t.s);
            m.compose(pos, q, scale);
            mesh.setMatrixAt(i, m);
          });
          mesh.instanceMatrix.needsUpdate = true;
          mesh.computeBoundingSphere();
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.visible = this.treesVisible;
          root.add(mesh);
          trees!.push(mesh);
          const leafGeo = this.treeLeafGeos[vi];
          if (leafGeo) {
            const leaf = new THREE.InstancedMesh(leafGeo, this.treeLeafMat, list.length);
            list.forEach((t, i) => {
              pos.set(t.x, t.pit ? 0.024 : 0.02, t.z);
              q.setFromEuler(e.set(0, t.r, 0));
              scale.set(t.s, t.s, t.s);
              m.compose(pos, q, scale);
              leaf.setMatrixAt(i, m);
            });
            leaf.instanceMatrix.needsUpdate = true;
            leaf.computeBoundingSphere();
            leaf.castShadow = true;
            leaf.receiveShadow = false;
            if (this.treeLeafDepthMat) leaf.customDepthMaterial = this.treeLeafDepthMat;
            leaf.visible = this.treesVisible;
            root.add(leaf);
            trees!.push(leaf);
          }
        });
      }
      let treePits: THREE.InstancedMesh | undefined;
      const pitSpots = spots.filter((t) => t.pit);
      if (pitSpots.length > 0) {
        treePits = new THREE.InstancedMesh(this.treePitGeo, this.streetMat, pitSpots.length);
        pitSpots.forEach((t, i) => {
          pos.set(t.x, 0.024, t.z);
          q.setFromEuler(e.set(0, t.r, 0));
          scale.set(t.s, t.s, t.s);
          m.compose(pos, q, scale);
          treePits!.setMatrixAt(i, m);
        });
        treePits.instanceMatrix.needsUpdate = true;
        treePits.computeBoundingSphere();
        treePits.visible = this.treesVisible;
        root.add(treePits);
      }
      let lamps: TileVisual['lamps'];
      const lampSpots = (this.lampMap.get(key) ?? []).filter((l) => !doc.buildings.some((b) => spotHitsBuilding(l.x, l.z, 0.6, b)));
      if (lampSpots.length > 0) {
        const pole = new THREE.InstancedMesh(this.lampGeo, this.lampMat, lampSpots.length);
        const pool = new THREE.InstancedMesh(this.lampPoolGeo, this.lampPoolMat, lampSpots.length);
        const glowPos = new Float32Array(lampSpots.length * 3);
        lampSpots.forEach((l, i) => {
          pos.set(l.x, 0.118, l.z);
          q.setFromEuler(e.set(0, l.yaw, 0));
          scale.set(l.s, l.s, l.s);
          m.compose(pos, q, scale);
          pole.setMatrixAt(i, m);
          const gx = l.x + Math.cos(l.yaw) * 1.2 * l.s;
          const gz = l.z - Math.sin(l.yaw) * 1.2 * l.s;
          glowPos[i * 3] = gx;
          glowPos[i * 3 + 1] = 0.118 + 5.95 * l.s;
          glowPos[i * 3 + 2] = gz;
          pos.set(gx, 0.128, gz);
          q.identity();
          scale.set(l.s, 1, l.s);
          m.compose(pos, q, scale);
          pool.setMatrixAt(i, m);
        });
        pole.instanceMatrix.needsUpdate = true;
        pole.computeBoundingSphere();
        pole.castShadow = true;
        pool.instanceMatrix.needsUpdate = true;
        pool.computeBoundingSphere();
        pool.renderOrder = 1;
        const glowGeo = new THREE.BufferGeometry();
        glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
        const glow = new THREE.Points(glowGeo, this.lampGlowMat);
        root.add(pole, glow, pool);
        lamps = { pole, glow, pool, spots: lampSpots };
      }
      let propsVisual: TileVisual['props'];
      const propSpots = (this.propMap.get(key) ?? []).filter((p) => !doc.buildings.some((b) => spotHitsBuilding(p.x, p.z, 0.85, b)));
      if (propSpots.length > 0) {
        const meshes: THREE.InstancedMesh[] = [];
        const byKind: Record<StreetPropKind, StreetPropSpot[]> = { bench: [], planter: [], bin: [] };
        for (const p of propSpots) byKind[p.kind].push(p);
        (Object.keys(byKind) as StreetPropKind[]).forEach((kind) => {
          const list = byKind[kind];
          if (!list.length) return;
          const mesh = new THREE.InstancedMesh(this.propGeos[kind], this.streetMat, list.length);
          list.forEach((p, i) => {
            pos.set(p.x, 0.118, p.z);
            q.setFromEuler(e.set(0, p.yaw, 0));
            scale.set(1, 1, 1);
            m.compose(pos, q, scale);
            mesh.setMatrixAt(i, m);
          });
          mesh.instanceMatrix.needsUpdate = true;
          mesh.computeBoundingSphere();
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          root.add(mesh);
          meshes.push(mesh);
        });
        propsVisual = { meshes, spots: propSpots };
      }
      let shopfronts: THREE.Mesh | undefined;
      if (this.roadIndex) {
        const signGeo = buildShopfronts(doc.buildings, this.roadIndex);
        if (signGeo) {
          shopfronts = new THREE.Mesh(signGeo, this.shopfrontMat);
          root.add(shopfronts);
        }
      }
      const tileColliders: Collider[] = doc.buildings.map(buildingCollider);
      for (const tr of spots) tileColliders.push(treeCollider(tr));
      for (const lp of lampSpots) tileColliders.push({ shape: 'circle', x: lp.x, z: lp.z, r: 0.2, h: 5.6 });
      for (const sp of propSpots) tileColliders.push(streetPropCollider(sp));
      const colliderIndex = buildColliderIndex(tileColliders, 32);
      // parseAsync and the instancing work above span multiple awaits; the engine may have
      // been disposed while they ran, so release the freshly built root instead of leaking it.
      if (this.disposed) {
        mesh?.dispose();
        if (gltfObj) this.disposeObject(gltfObj);
        trees?.forEach((m) => m.dispose());
        treePits?.dispose();
        propsVisual?.meshes.forEach((m) => m.dispose());
        lamps?.pole.dispose();
        lamps?.glow.geometry.dispose();
        lamps?.pool.dispose();
        shopfronts?.geometry.dispose();
        return;
      }
      this.scene.add(root);
      this.tiles.set(key, { root, mesh, gltf: gltfObj, facadeMats, pbrMats, trees, treePits, lamps, props: propsVisual, shopfronts, buildings: doc.buildings, colliderIndex });
      this.noteBootTile(key);
    } catch {
      // tile fetch failure leaves the tile empty; the next stream tick retries
    } finally {
      this.loadingTiles.delete(key);
    }
  }

  private updateStreaming(now: number, force = false): void {
    // during boot only the 3x3 core tiles are requested, so they don't compete for bandwidth
    if (!this.booted) return;
    if (!force && now - this.streamAt < 300) return;
    this.streamAt = now;
    const size = this.manifest.tile_size_m;
    const pc = Math.floor(this.pos.x / size);
    const pr = Math.floor(this.pos.z / size);
    const loadR = 2;
    const keepR = 3;
    // Queue missing tiles nearest-first and cap concurrent fetches to keep frame pacing smooth.
    const want: { c: number; r: number; d: number }[] = [];
    for (let dc = -loadR; dc <= loadR; dc++) {
      for (let dr = -loadR; dr <= loadR; dr++) {
        const c = pc + dc;
        const r = pr + dr;
        const k = this.tileKey(c, r);
        if (!this.tiles.has(k) && !this.loadingTiles.has(k) && this.tileMetaMap.has(k)) {
          want.push({ c, r, d: dc * dc + dr * dr });
        }
      }
    }
    want.sort((a, b) => a.d - b.d);
    const maxConcurrent = 6;
    for (const item of want) {
      if (this.loadingTiles.size >= maxConcurrent) break;
      void this.loadTile(item.c, item.r);
    }
    for (const [key, visual] of this.tiles) {
      const [, c, r] = key.split('_');
      const col = Number(c);
      const row = Number(r);
      if (Math.abs(col - pc) > keepR || Math.abs(row - pr) > keepR) {
        this.scene.remove(visual.root);
        visual.mesh?.dispose();
        if (visual.gltf) this.disposeObject(visual.gltf);
        visual.trees?.forEach((m) => m.dispose());
        visual.treePits?.dispose();
        visual.props?.meshes.forEach((m) => m.dispose());
        visual.lamps?.pole.dispose();
        visual.lamps?.glow.geometry.dispose();
        visual.lamps?.pool.dispose();
        visual.shopfronts?.geometry.dispose();
        this.tiles.delete(key);
      }
    }
  }

  private prewarm(): void {
    const size = this.manifest.tile_size_m;
    const { cols, rows } = this.manifest.grid;
    const pc = Math.min(cols - 1, Math.max(0, Math.floor(this.pos.x / size)));
    const pr = Math.min(rows - 1, Math.max(0, Math.floor(this.pos.z / size)));
    // the first screen waits for the 3x3 tiles around the player and reports real progress
    this.bootTargets = new Set<string>();
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        const c = pc + dc;
        const r = pr + dr;
        if (c >= 0 && r >= 0 && c < cols && r < rows) this.bootTargets.add(this.tileKey(c, r));
      }
    }
    this.bootLoaded = new Set();
    this.bootStartedAt = performance.now();
    this.cb.onBootProgress?.(0, this.bootTargets.size);
    for (const key of this.bootTargets) {
      const [, c, r] = key.split('_');
      void this.loadTile(Number(c), Number(r));
    }
    const spawnKey = this.tileKey(pc, pr);
    const check = () => {
      if (this.disposed || this.booted || this.bootFinishing) return;
      const total = this.bootTargets?.size ?? 0;
      const loaded = this.bootLoaded.size;
      if (loaded >= total) {
        this.bootFinishing = true;
        this.cb.onBootProgress?.(total, total);
        this.finishBoot();
        return;
      }
      // never trap the player behind the splash if one tile keeps failing
      if (performance.now() - this.bootStartedAt > 12000 && this.tiles.has(spawnKey)) {
        this.bootFinishing = true;
        this.cb.onBootProgress?.(total, total);
        this.finishBoot();
        return;
      }
      setTimeout(check, 60);
    };
    setTimeout(check, 40);
  }

  private noteBootTile(key: string): void {
    if (!this.bootTargets || this.booted || !this.bootTargets.has(key) || this.bootLoaded.has(key)) return;
    this.bootLoaded.add(key);
    this.cb.onBootProgress?.(this.bootLoaded.size, this.bootTargets.size);
  }

  private finishBoot(): void {
    if (this.booted || this.disposed) return;
    this.booted = true;
    this.updateStreaming(performance.now(), true);
    this.cb.onBootReady(Math.round(performance.now()));
  }

  // ---------- interactions ----------

  private findNearest(): Interactable | null {
    let best: Interactable | null = null;
    let bestD = Infinity;
    for (const it of this.interactables) {
      if (it.kind === 'apartment') {
        const apt = resolveHomeApartment(this.content.apartments, this.store.saveState?.home.apartment_id);
        if (apt && (it.id !== apt.id || it.title !== apt.name)) {
          it.id = apt.id;
          it.title = apt.name;
          it.data = { apartment: apt };
        }
      }
      const d = dist(this.pos.x, this.pos.z, it.x, it.z);
      if (d <= it.radius && d < bestD) {
        // skip vehicle pickup prompt when it is the player's own parked vehicle
        best = it;
        bestD = d;
      }
    }
    return best;
  }

  private interact(): void {
    if (this.ferris.active) return;
    if (this.riding) { this.dismount(); return; }
    const it = this.nearest;
    if (!it) return;
    switch (it.kind) {
      case 'apartment': {
        const apt = resolveHomeApartment(this.content.apartments, this.store.saveState?.home.apartment_id);
        if (!apt) break;
        it.title = apt.name;
        it.data = { apartment: apt };
        this.playVoiceById('voice_daily_01');
        this.cb.onOpenPanel('interior', { apartment: apt });
        break;
      }
      case 'stall':
        this.cb.onOpenPanel('minigame', { stall: it.data.stall });
        break;
      case 'market':
        this.cb.onOpenPanel('stall', { market: it.data.market });
        break;
      case 'cruise':
        this.cb.onOpenPanel('cruise', { dock: it.data.dock, cruise: it.data.cruise });
        break;
      case 'fishing':
        this.cb.onOpenPanel('fishing', { spot: it.data.spot });
        break;
      case 'riddle':
        this.cb.onOpenPanel('riddle', { spot: it.data.spot });
        break;
      case 'station': {
        const st = it.data.station as { rideable: boolean; name: string; intro: string };
        if (st.rideable) this.cb.onOpenPanel('metro', { station: it.data.station });
        else this.cb.onOpenPanel('info', { subtitle: '地铁站', title: it.title, body: st.intro });
        break;
      }
      case 'landmark': {
        const lm = it.data.landmark as Landmark;
        if (lm.interaction === 'poem') {
          this.cb.onOpenPanel('poem', { landmark: lm });
        } else if (lm.interaction === 'ferris') {
          this.startFerris();
        } else if (lm.interaction === 'flag' || lm.interaction === 'museum') {
          const zoneId = lm.id === 'lm_bayi_square' ? 'zone_dignity_bayi_square' : 'zone_dignity_bayi_memorial';
          this.cb.onOpenPanel('dignity', { zoneId, landmark: lm });
        } else if (lm.interaction === 'fountain') {
          void this.claimStamp('stamp_qiushui', 'arrive').then(() => {
            this.cb.onOpenPanel('info', { subtitle: '地标 · 秋水广场', title: lm.name, body: lm.poi_text, event: 'ev_fountain_daily' });
          });
        } else {
          this.cb.onOpenPanel('info', { subtitle: '地标', title: lm.name, body: lm.poi_text, tags: lm.tags });
        }
        break;
      }
      case 'street': {
        const s = it.data.street as { name: string; intro: string };
        this.cb.onOpenPanel('info', { subtitle: '街区', title: s.name, body: s.intro });
        break;
      }
      case 'food': {
        const f = it.data.food as { name: string; intro: string };
        this.cb.onOpenPanel('info', { subtitle: '美食', title: f.name, body: f.intro });
        break;
      }
      case 'extra': {
        const p = it.data.poi as { name: string; poi_text: string };
        this.cb.onOpenPanel('info', { subtitle: '南昌生活点', title: p.name, body: p.poi_text });
        break;
      }
      default: break;
    }
  }

  private async claimStamp(stampId: string, source: string): Promise<void> {
    if (this.store.stamps.includes(stampId)) return;
    try {
      const res = await this.store.grantStamp(stampId, source);
      if (!res.granted) return;
      const stamp = this.content.stamps.find((s) => s.id === stampId);
      this.store.toast(`获得印章：${stamp?.name ?? stampId}，洪城币 +${res.reward}`, 'success');
      if (res.quest_completed) this.toastQuest(res.quest_completed);
    } catch {
      // offline or rate limited; retried when the player passes the trigger again
    }
  }

  private toastQuest(questId: string): void {
    const q = this.content.quests.find((x) => x.id === questId);
    if (q) this.store.toast(`任务完成：${q.title}，奖励 ${q.reward} 洪城币`, 'success');
  }

  private queueDiscoveryToast(name: string, reward: number): void {
    this.discoveryToastQueue.push({ name, reward });
    if (this.discoveryToastTimer) return;
    this.discoveryToastTimer = setTimeout(() => {
      this.discoveryToastTimer = null;
      const items = this.discoveryToastQueue.splice(0);
      const total = items.reduce((sum, it) => sum + it.reward, 0);
      const bonus = total > 0 ? `，洪城币 +${total}` : '';
      this.store.toast(
        items.length === 1
          ? `洪城手记收录：${items[0].name}${bonus}`
          : `洪城手记收录 ${items.length} 处：${items.slice(0, 2).map((it) => it.name).join('、')}${items.length > 2 ? ' 等' : ''}${bonus}`,
        'success',
      );
    }, 320);
  }

  /** Record a journal spot the player walked into; failures stay silent and are retried on the next tick. */
  private tryDiscover(spotId: string): void {
    if (this.store.discoveries.includes(spotId) || this.journalPending.has(spotId)) return;
    this.journalPending.add(spotId);
    const spot = this.journalSpots.find((s) => s.id === spotId);
    void this.store.discoverSpot(spotId).then((res) => {
      if (!res.discovered) return;
      this.queueDiscoveryToast(spot?.name ?? spotId, res.reward);
      if (res.unlockedTitle) {
        const title = this.content.titles.find((t) => t.id === res.unlockedTitle);
        if (title) this.store.toast(`解锁称号：${title.name}`, 'success');
      }
    }).catch(() => {
      // network hiccup already folded into discoverSpot; retried when the player is still inside the radius
    }).finally(() => {
      this.journalPending.delete(spotId);
    });
  }

  private async completeDownstairsOnce(): Promise<void> {
    if (this.store.quests.includes('q_downstairs')) return;
    try {
      const res = await this.store.completeDownstairs();
      if (res) this.store.toast(`任务完成：下楼取车，奖励 ${res.reward} 洪城币`, 'success');
    } catch { /* retry next time */ }
  }

  toggleVehicle(): void {
    if (this.ferris.active) return;
    if (this.riding) { this.dismount(); return; }
    const zone = this.dignityActiveZone();
    if (zone) { this.store.toast('庄重区内请步行，不使用载具', 'warn'); return; }
    if (!this.vehicleReady) {
      if (!this.placeVehicleNear()) {
        this.store.toast('周围空间不足，无法停靠载具', 'warn');
        return;
      }
      this.vehicleReady = true;
      this.store.toast(`已呼叫${this.currentVehicleName()}`, 'info');
      void this.completeDownstairsOnce();
      return;
    }
    // bring the vehicle next to the player
    if (this.placeVehicleNear()) this.store.toast(`${this.currentVehicleName()}已停到身边，按 E 上车`, 'info');
    else this.store.toast('周围空间不足，载具保持原位', 'warn');
  }

  private currentVehicleName(): string {
    const v = this.content.vehicles.find((x) => x.id === this.store.activeVehicleId);
    return v?.name ?? '共享电单车';
  }

  private currentVehicleSpeed(): number {
    const v = this.content.vehicles.find((x) => x.id === this.store.activeVehicleId);
    return (v?.max_speed_kmh ?? 25) / 3.6;
  }

  private mount(): void {
    if (!this.vehicleReady || this.riding) return;
    const zone = this.dignityActiveZone();
    if (zone) { this.store.toast('庄重区内请步行，不使用载具', 'warn'); return; }
    this.riding = true;
    this.vehicleLightsAuto = true;
    this.syncVehicleNightRig();
    this.settleCollision();
    this.emitControlMode();
    void this.completeDownstairsOnce();
  }

  private dismount(auto = false): void {
    if (!this.riding) return;
    this.riding = false;
    this.vehicleLightsAuto = true;
    this.syncVehicleNightRig();
    // place the vehicle a couple of metres to the side, on free ground
    this.placeVehicleNear();
    this.settleCollision();
    this.emitControlMode();
    if (!auto) this.store.toast('已下车', 'info');
  }

  private vehicleRadius(): number {
    return this.vehicleKind === 'car' ? 1.7 : 0.85;
  }

  /** Collision radius grows when riding so the vehicle body cannot clip walls. */
  private playerRadius(): number {
    return this.riding ? this.vehicleRadius() : PLAYER_RADIUS;
  }

  /** Pick a free spot around the player for the parked vehicle; never overlaps solids, water or the player. */
  private placeVehicleNear(): boolean {
    const vr = this.vehicleRadius();
    const offsets = [0, Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI / 4, -Math.PI / 4, 3 * Math.PI / 4, -3 * Math.PI / 4];
    for (const d of [2.4, 3.2, 4.2, 5.4, 6.8]) {
      for (const off of offsets) {
        const a = this.yaw + off;
        const px = this.pos.x + Math.sin(a) * d;
        const pz = this.pos.z + Math.cos(a) * d;
        if (!canStand(px, pz, this.manifest)) continue;
        const near = this.nearbyColliders(px, pz, false);
        if (circleOverlaps(px, pz, vr + 0.1, near)) continue;
        if (circleOverlaps(px, pz, vr, [{ shape: 'circle', x: this.pos.x, z: this.pos.z, r: PLAYER_RADIUS, h: 2 }])) continue;
        this.vehiclePos.x = px;
        this.vehiclePos.z = pz;
        this.vehiclePos.y = this.elevationAt(px, pz).y;
        this.vehiclePos.yaw = this.yaw;
        return true;
      }
    }
    return false;
  }

  /** Colliders near a point: static props/landmarks, loaded tile buildings and trees, plus the parked vehicle. */
  private nearbyColliders(x: number, z: number, includeVehicle = true): Collider[] {
    const queryRange = Math.max(2.5, this.playerRadius() + 1.0);
    const out: Collider[] = this.staticColliderIndex
      ? this.staticColliderIndex.query(x, z, queryRange)
      : [...this.staticColliders];
    const size = this.manifest.tile_size_m;
    const pc = Math.floor(x / size);
    const pr = Math.floor(z / size);
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        const key = this.tileKey(pc + dc, pr + dr);
        const t = this.tiles.get(key);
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
        const trees = this.treeMap.get(key);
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
    if (this.infillGrid.size > 0) {
      const cell = 120;
      const cx = Math.floor(x / cell);
      const cz = Math.floor(z / cell);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = this.infillGrid.get(`${cx + dx},${cz + dz}`);
          if (!list) continue;
          for (const b of list) {
            const reach = Math.hypot(b.w, b.d) / 2 + 4;
            if (Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach) out.push(buildingCollider(b));
          }
        }
      }
    }
    if (this.landuseTreeIndex) out.push(...this.landuseTreeIndex.query(x, z, queryRange));
    if (this.cityWalkers) out.push(...this.cityWalkers.collidersNear(x, z, 16));
    if (this.curbIndex) out.push(...this.curbIndex.query(x, z, queryRange));
    if (this.cityTraffic) out.push(...this.cityTraffic.collidersNear(x, z, 6));
    if (this.citySignals) out.push(...this.citySignals.collidersNear(x, z, 6));
    if (this.viaductBuild) out.push(...this.viaductBuild.sideCollidersNear(x, z, this.groundY));
    if (includeVehicle && this.vehicleReady && !this.riding) {
      out.push(vehicleCollider(this.vehicleKind, this.vehiclePos.x, this.vehiclePos.z, this.vehiclePos.yaw - Math.PI / 2));
    }
    return out;
  }

  private elevationAt(x: number, z: number, curY = this.groundY): { y: number; ramp: boolean } {
    let bestY = 0;
    let ramp = false;
    for (const site of this.elevationSites) {
      const hit = surfaceElevation(site.surfaces, x - site.x, z - site.z);
      if (hit && hit.y > bestY) {
        bestY = hit.y;
        ramp = hit.ramp;
      }
    }
    const via = this.viaductBuild?.surfaceAt(x, z, curY);
    if (via && via.y > bestY) {
      bestY = via.y;
      ramp = via.ramp;
    }
    return { y: bestY, ramp: bestY > 0.01 && ramp };
  }

  /** Push the player out of any solid that appeared around them (tile load, teleport, etc.). */
  private settleCollision(): void {
    const r = this.playerRadius();
    const feetY = this.groundY + (this.riding ? this.jumpY : Math.max(this.jumpY, 0.13));
    const near = this.nearbyColliders(this.pos.x, this.pos.z);
    if (!circleOverlaps(this.pos.x, this.pos.z, r, near, feetY)) return;
    const pushed = pushCircleOut(this.pos.x, this.pos.z, r, near, 4, feetY);
    if (canStand(pushed.x, pushed.z, this.manifest) && !circleOverlaps(pushed.x, pushed.z, r, near, feetY)) {
      this.pos.x = pushed.x;
      this.pos.z = pushed.z;
    }
  }

  private dignityActiveZone(): DignityZone | null {
    if (this.store.flags.dignity_mode_enabled === false) return null;
    return zoneAt(this.pos.x, this.pos.z, this.content.dignity_zones);
  }

  private startFerris(): void {
    if (this.ferris.active) return;
    if (this.riding) this.dismount(true);
    this.ferris = { active: true, startedAt: performance.now(), savedX: this.pos.x, savedZ: this.pos.z };
    this.cb.onFerris(true);
    this.emitControlMode();
    this.store.toast('登上南昌之星，看一江两岸灯光', 'info');
  }

  teleportTo(x: number, z: number, yaw?: number): void {
    this.tpPending = null;
    if (this.tour.active || this.tour.manualPhase !== -1) this.stopTour();
    if (this.ferris.active) this.skipFerris();
    if (this.riding) this.dismount(true);
    this.followPeerId = null;
    this.pos.x = x;
    this.pos.z = z;
    this.camAvoidYaw = 0;
    this.jumpY = 0;
    this.velY = 0;
    this.groundY = this.elevationAt(x, z, 0).y;
    this.onRamp = false;
    this.settleCollision();
    this.groundY = this.elevationAt(this.pos.x, this.pos.z, 0).y;
    this.updateStreaming(performance.now(), true);
    this.ensureLandmarkModels(this.pos.x, this.pos.z);
    this.playTeleportArrival();
    if (typeof yaw === 'number' && Number.isFinite(yaw)) {
      this.camYaw = yaw;
      this.yaw = yaw;
      return;
    }
    // Auto-orient camera toward the nearest landmark front when landing nearby.
    let bestD = 90;
    let bestLm: Landmark | null = null;
    for (const lm of this.content.landmarks) {
      const d = Math.hypot(lm.pos.x - this.pos.x, lm.pos.z - this.pos.z);
      if (d > 4 && d < bestD) { bestD = d; bestLm = lm; }
    }
    if (bestLm) {
      const faceYaw = Math.atan2(bestLm.pos.x - this.pos.x, bestLm.pos.z - this.pos.z);
      this.camYaw = faceYaw;
      this.yaw = faceYaw;
    }
  }

  /** Charged teleport: rune charge at the current spot, then the instant swap and arrival burst. */
  teleportSkillTo(x: number, z: number, yaw?: number): void {
    if (!this.tpFx) {
      this.teleportTo(x, z, yaw);
      return;
    }
    this.tpPending = { x, z, yaw, t: 0 };
    this.curSpeed = 0;
    this.tpFx.charge(this.pos.x, this.pos.z, this.groundY);
    this.cb.onTeleportFlash?.('charge');
    playTone(523.25, 70, 'triangle', 0.045);
    window.setTimeout(() => playTone(659.25, 80, 'triangle', 0.045), 75);
    window.setTimeout(() => playTone(783.99, 90, 'triangle', 0.045), 150);
    window.setTimeout(() => playTone(1046.5, 130, 'triangle', 0.05), 230);
  }

  private playTeleportArrival(): void {
    if (!this.tpFx) return;
    this.tpFx.burst(this.pos.x, this.pos.z, this.groundY);
    this.cb.onTeleportFlash?.('arrival');
    playTone(1318.5, 90, 'sine', 0.05);
    playTone(1760, 140, 'sine', 0.045);
  }

  isSpotClear(x: number, z: number, radius: number): boolean {
    return canStand(x, z, this.manifest) && !circleOverlaps(x, z, radius, this.nearbyColliders(x, z, false), 0.13);
  }

  setView(yaw: number, pitch?: number, dist?: number): void {
    this.camYaw = yaw;
    if (typeof pitch === 'number') this.camPitch = Math.max(0.04, Math.min(1.15, pitch));
    if (typeof dist === 'number') this.camDist = Math.max(CAMERA_DIST_MIN, Math.min(CAMERA_DIST_MAX, dist));
  }

  getView(): { yaw: number; pitch: number; dist: number; boom: number; avoidYaw: number; playerVisible: boolean } {
    return { yaw: this.camYaw, pitch: this.camPitch, dist: this.camDist, boom: this.camBoom, avoidYaw: this.camAvoidYaw, playerVisible: this.player.visible };
  }

  startRidingWith(peerId: string, x?: number, z?: number): void {
    this.followPeerId = peerId;
    if (this.riding) this.dismount(true);
    if (typeof x === 'number' && typeof z === 'number') this.teleportTo(x, z);
  }

  stopRiding(): void {
    this.followPeerId = null;
    this.tandemRiding = false;
    this.tandemKind = null;
    this.emitControlMode();
  }

  startTour(): void {
    if (!this.tourCurve || !this.tourLookCurve) {
      // Closed scenic aerial loop over Qiushui -> Greenland 303 -> Bayi Bridge -> Tengwangge -> Nanchang Star.
      this.tourCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(2820, 128, 2240),
        new THREE.Vector3(1780, 195, 1960),
        new THREE.Vector3(3460, 118, 1620),
        new THREE.Vector3(3880, 108, 2460),
        new THREE.Vector3(2120, 145, 4220),
      ], true, 'catmullrom', 0.45);
      this.tourLookCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(2209, 14, 2195),
        new THREE.Vector3(1473, 120, 1790),
        new THREE.Vector3(3924, 18, 1397),
        new THREE.Vector3(4117, 24, 2387),
        new THREE.Vector3(1060, 56, 5150),
      ], true, 'catmullrom', 0.45);
    }
    this.tour.active = true;
    this.tour.startedAt = performance.now();
    this.tour.manualPhase = -1;
    if (this.cockpitMesh) this.cockpitMesh.visible = false;
    this.cb.onTourChange?.(true);
    this.emitControlMode();
  }

  stopTour(): void {
    if (!this.tour.active && this.tour.manualPhase === -1) return;
    this.tour.active = false;
    this.tour.manualPhase = -1;
    this.cb.onTourChange?.(false);
    this.emitControlMode();
  }

  toggleTour(): boolean {
    if (this.tour.active) this.stopTour();
    else this.startTour();
    return this.tour.active;
  }

  setTourPhase(t: number): void {
    if (!this.tour.active) this.startTour();
    this.tour.manualPhase = ((t % 1) + 1) % 1;
  }

  private updateTour(now: number): void {
    if (!this.tourCurve || !this.tourLookCurve) return;
    const t = this.tour.manualPhase >= 0
      ? this.tour.manualPhase
      : ((now - this.tour.startedAt) / 42000) % 1;
    const pos = this.tourCurve.getPointAt(t);
    const look = this.tourLookCurve.getPointAt(t);
    this.camera.position.copy(pos);
    this.camera.lookAt(look);
    if (this.sky) this.sky.position.copy(this.camera.position);
    if (this.hills) this.hills.position.set(this.camera.position.x, 0, this.camera.position.z);
    this.skyDecor?.update(this.elapsed, this.camera.position);
    if (this.cockpitMesh) this.cockpitMesh.visible = false;
    if (!this.player.visible) this.player.visible = true;
  }

  skipFerris(): void {
    if (!this.ferris.active) return;
    this.ferris.active = false;
    this.pos.x = this.ferris.savedX;
    this.pos.z = this.ferris.savedZ;
    this.groundY = this.elevationAt(this.pos.x, this.pos.z, 0).y;
    this.settleCollision();
    this.groundY = this.elevationAt(this.pos.x, this.pos.z, 0).y;
    this.cb.onFerris(false);
    this.emitControlMode();
  }

  private updateFerris(now: number): void {
    const star = this.content.landmarks.find((l) => l.id === 'lm_nc_star');
    if (!star) return;
    const elapsed = now - this.ferris.startedAt;
    if (elapsed >= FERRIS_MS) {
      this.skipFerris();
      return;
    }
    const a = (elapsed / FERRIS_MS) * Math.PI * 2;
    const radius = 82;
    this.camera.position.set(star.pos.x + Math.cos(a) * radius, 72 + Math.sin(a * 2) * 8, star.pos.z + Math.sin(a) * radius);
    this.camera.lookAt(star.pos.x, 44, star.pos.z);
  }

  // ---------- presence ----------

  /** Send a chat message over the presence socket; false when not connected. */
  sendChat(scope: ChatScope, body: string): boolean {
    return this.presence?.sendChat(scope, body) ?? false;
  }

  private updatePresence(now: number): void {
    if (now - this.presenceCheckAt > 2000) {
      this.presenceCheckAt = now;
      const want = this.store.isLoggedIn && this.store.flags.presence_enabled !== false && !this.presenceSuspended;
      if (want && !this.presence) {
        this.presenceLastKey = '';
        this.presenceLastSentAt = 0;
        this.presence = new PresenceClient({
          onPeers: (peers) => {
            const selfId = this.store.profile?.account.id;
            this.peers.clear();
            for (const p of peers) {
              if (selfId && p.id === selfId) continue;
              this.peers.set(p.id, p);
            }
          },
          onStatus: (status) => {
            this.presenceStatus = status;
            this.cb.onPresenceStatus(status);
            if (status === 'connected') track('presence_connected', { peers: this.peers.size });
            if (status === 'disconnected') track('presence_disconnected', { reason: 'socket_closed' });
          },
          onEvent: (kind, phase, durationS) => { this.cb.onWorldEvent?.(kind, phase, durationS); },
          onSocial: (kind, data) => { this.cb.onSocial?.(kind, data); },
          onChat: (msg) => { this.cb.onChat?.(msg); },
          onChatError: (code, message) => { this.cb.onChatError?.(code, message); },
        });
        this.presence.connect();
      } else if (!want && this.presence) {
        this.presence.close();
        this.presence = null;
        this.peers.clear();
        this.presenceStatus = 'disabled';
        this.cb.onPresenceStatus('disabled');
      } else if (!want && this.presenceStatus !== 'disabled') {
        this.presenceStatus = 'disabled';
        this.cb.onPresenceStatus('disabled');
      }
    }
    if (this.presence && now - this.presenceSendAt >= 100) {
      this.presenceSendAt = now;
      const state = {
        x: Math.round(this.pos.x * 100) / 100, y: 0, z: Math.round(this.pos.z * 100) / 100,
        yaw: Math.round(this.yaw * 1000) / 1000, anim: this.anim,
        vehicle: (this.riding || this.followPeerId) ? this.store.activeVehicleId : null,
        uniform: this.store.activeUniformId,
        appearance: { ...this.store.appearance } as Record<string, string>,
        accessories: [...this.store.accessories],
      };
      const key = JSON.stringify(state);
      // Moving players stream at 10 Hz; idle players send a 1 Hz heartbeat instead of identical frames.
      if (key !== this.presenceLastKey || now - this.presenceLastSentAt >= 1000) {
        this.presenceLastKey = key;
        this.presenceLastSentAt = now;
        this.presenceSeq += 1;
        this.presence.sendState(state);
      }
    }
  }

  private updatePeerVisuals(dt: number): void {
    for (const [id, peer] of this.peers) {
      const look = normalizeAppearance(peer.appearance as AvatarAppearance | null | undefined);
      const accessories = accessorySet(peer.accessories ?? undefined);
      const appKey = `${look.skin},${look.hairStyle},${look.hairColor},${look.pants},${look.headShape},${look.gender},${look.height}`;
      const lookKey = `${peer.uniform ?? ''}|${appKey}|${[...accessories].sort().join(',')}`;
      let vis = this.peerVisuals.get(id);
      if (!vis) {
        const root = new THREE.Group();
        const avatarGroup = new THREE.Group();
        root.add(avatarGroup);
        this.scene.add(root);
        vis = {
          root, avatarGroup, avatar: null, lookKey: '', vehicle: null, vehicleId: null,
          x: peer.x, z: peer.z, yaw: peer.yaw, targetX: peer.x, targetZ: peer.z, targetYaw: peer.yaw,
        };
        this.peerVisuals.set(id, vis);
      }
      if (vis.lookKey !== lookKey) {
        if (vis.avatar) {
          vis.avatarGroup.remove(vis.avatar.group);
          vis.avatar.dispose();
        }
        const uniform = this.content.uniforms.find((u) => u.id === peer.uniform);
        const avatar = createAvatar(
          uniform?.palette?.[0] ?? '#3a6ea5',
          uniform?.palette?.[1] ?? DEFAULT_ACCENT,
          uniform?.pattern,
          { accessories: [...accessories], appearance: look },
        );
        vis.avatarGroup.add(avatar.group);
        vis.avatar = avatar;
        vis.lookKey = lookKey;
      }
      const vehicleId = peer.vehicle && this.content.vehicles.some((v) => v.id === peer.vehicle) ? peer.vehicle : null;
      const def = vehicleId ? this.content.vehicles.find((v) => v.id === vehicleId) : undefined;
      const peerKind = def?.kind ?? 'ebike';
      if (vis.vehicleId !== vehicleId) {
        if (vis.vehicle) {
          vis.root.remove(vis.vehicle);
          this.disposeObject(vis.vehicle);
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
      vis.avatar?.pose(this.elapsed, peer.anim, peerMount);
      vis.targetX = peer.x;
      vis.targetZ = peer.z;
      vis.targetYaw = peer.yaw;
      const k = Math.min(1, dt * 12);
      vis.x += (vis.targetX - vis.x) * k;
      vis.z += (vis.targetZ - vis.z) * k;
      vis.yaw += (vis.targetYaw - vis.yaw) * k;
      vis.root.position.set(vis.x, this.elevationAt(vis.x, vis.z).y, vis.z);
      vis.root.rotation.y = vis.yaw;
    }
    for (const [id, vis] of this.peerVisuals) {
      if (!this.peers.has(id)) {
        this.scene.remove(vis.root);
        vis.avatar?.dispose();
        if (vis.vehicle) this.disposeObject(vis.vehicle);
        this.peerVisuals.delete(id);
      }
    }
  }

  private emitPeerLabels(now = performance.now()): void {
    // Labels are whole-pixel CSS positions; 10 Hz with a signature check avoids a Vue
    // reactive update on every animation frame when nothing visibly moved.
    if (now - this.peerScreenAt < 100) return;
    this.peerScreenAt = now;
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const out: ScreenPeer[] = [];
    const v = new THREE.Vector3();
    for (const [id, vis] of this.peerVisuals) {
      v.set(vis.x, 2.5, vis.z).project(this.camera);
      if (v.z > 1 || v.z < -1) continue;
      const peer = this.peers.get(id);
      if (!peer) continue;
      const d = dist(this.pos.x, this.pos.z, vis.x, vis.z);
      if (d > 100) continue;
      out.push({ id, nickname: peer.nickname, sx: Math.round((v.x * 0.5 + 0.5) * w), sy: Math.round((-v.y * 0.5 + 0.5) * h), distance: d });
    }
    out.sort((a, b) => a.distance - b.distance);
    const visible = out.slice(0, 30).map((p) => ({ ...p, distance: Math.round(p.distance * 10) / 10 }));
    const key = visible.map((p) => `${p.id}:${p.nickname}:${p.sx}:${p.sy}:${p.distance}`).join('|');
    if (key === this.peerScreenKey) return;
    this.peerScreenKey = key;
    this.cb.onPeersScreen(visible);
  }

  // ---------- events ----------

  private updateEvents(now: number): void {
    if (now - this.eventCheckAt < 1000) return;
    this.eventCheckAt = now;
    const serverNow = this.store.serverNow();
    const flags = this.store.flags;

    // fountain
    const fountainEv = this.content.events.find((e) => e.kind === 'fountain') as GameEvent | undefined;
    let hint = '';
    if (fountainEv && flags.fountain_event_enabled !== false) {
      const win = eventWindow(fountainEv, serverNow);
      const active = win.active;
      if (this.fountainJets) this.fountainJets.visible = active;
      this.cb.onFountainWindow(active);
      const lm = this.content.landmarks.find((l) => l.id === fountainEv.landmark_id);
      const d = lm ? dist(this.pos.x, this.pos.z, lm.pos.x, lm.pos.z) : Infinity;
      if (active) {
        hint = `秋水广场喷泉进行中 · 还剩 ${formatCountdown(win.endsInMs)}`;
        if (lm && d <= fountainEv.radius_m) {
          if (!this.fountain.inRadiusSince) this.fountain.inRadiusSince = Date.now();
          const dayKey = `${fountainEv.id}:${win.startsAt.toISOString().slice(0, 10)}`;
          if (Date.now() - this.fountain.inRadiusSince >= fountainEv.min_stay_s * 1000 && this.fountain.attendedKey !== dayKey) {
            this.fountain.attendedKey = dayKey;
            void this.attendFountain();
          }
        } else {
          this.fountain.inRadiusSince = 0;
        }
      } else {
        this.fountain.inRadiusSince = 0;
        if (win.dayMatches && win.startsInMs > 0 && win.startsInMs <= 5 * 60 * 1000) {
          hint = `秋水广场喷泉 ${formatCountdown(win.startsInMs)} 后开始`;
          if (!this.fountain.announced) {
            this.fountain.announced = true;
            this.playVoiceById('voice_event_01');
          }
        } else {
          this.fountain.announced = false;
        }
      }
    } else {
      if (this.fountainJets) this.fountainJets.visible = false;
      this.cb.onFountainWindow(false);
    }
    // fireworks over the Ganjiang (weekly Saturday plus festival date rules)
    const fwEvents = this.content.events.filter((e) => e.kind === 'fireworks' && flags[e.flag || 'fireworks_enabled'] !== false);
    const activeFw = activeEventOfKind(fwEvents, 'fireworks', serverNow);
    const preview = now < this.fireworks.previewUntil && fwEvents.length > 0;
    const fwActive = activeFw !== null || preview;
    let fwHint = '';
    if (activeFw) {
      const { event: fwEv, win } = activeFw;
      fwHint = `${fwEv.name}进行中 · 还剩 ${formatCountdown(win.endsInMs)}`;
      const lm = this.content.landmarks.find((l) => l.id === fwEv.landmark_id);
      const d = lm ? dist(this.pos.x, this.pos.z, lm.pos.x, lm.pos.z) : Infinity;
      if (lm && d <= fwEv.radius_m) {
        if (!this.fireworks.inRadiusSince) this.fireworks.inRadiusSince = Date.now();
        const dayKey = `${fwEv.id}:${win.startsAt.toISOString().slice(0, 10)}`;
        if (Date.now() - this.fireworks.inRadiusSince >= fwEv.min_stay_s * 1000 && this.fireworks.attendedKey !== dayKey) {
          this.fireworks.attendedKey = dayKey;
          void this.attendFireworks(fwEv.id);
        }
      } else {
        this.fireworks.inRadiusSince = 0;
      }
    } else {
      this.fireworks.inRadiusSince = 0;
    }
    if (this.fireworksGroup) this.fireworksGroup.visible = fwActive;
    const fwName = activeFw?.event.name ?? (preview ? (fwEvents[0]?.name ?? '秋水广场周末烟花') : undefined);
    this.cb.onFireworksWindow(fwActive, fwName);
    const combinedHint = hint || fwHint;
    if (combinedHint !== this.eventHintShown) {
      this.eventHintShown = combinedHint;
      this.cb.onEventHint(combinedHint || null);
    }

    // flag ceremony
    const flagEv = this.content.events.find((e) => e.kind === 'flag');
    let flagActive = false;
    if (flagEv && flags.flag_ceremony_enabled !== false) {
      const win = eventWindow(flagEv, serverNow);
      const lm = this.content.landmarks.find((l) => l.id === flagEv.landmark_id);
      const near = lm ? dist(this.pos.x, this.pos.z, lm.pos.x, lm.pos.z) <= flagEv.radius_m : false;
      if (win.active && near) {
        if (!this.flag.announced) {
          this.flag.announced = true;
          this.playVoiceById('voice_event_03');
        }
        flagActive = true;
        const key = `${flagEv.id}:${win.startsAt.toISOString().slice(0, 10)}`;
        if (!this.flag.dwellStart) this.flag.dwellStart = Date.now();
        if (Date.now() - this.flag.dwellStart >= flagEv.min_stay_s * 1000 && this.flag.watchedKey !== key) {
          this.flag.watchedKey = key;
          track('flag_ceremony_watched', { event_id: flagEv.id, dwell_ms: Date.now() - this.flag.dwellStart });
        }
      } else {
        this.flag.dwellStart = 0;
        this.flag.announced = false;
      }
    } else {
      this.flag.dwellStart = 0;
      this.flag.announced = false;
    }
    this.cb.onFlagWindow(flagActive);
  }

  /** Show the fireworks bursts for a few seconds (used by ui_smoke and manual previews). */
  previewFireworks(seconds = 8): void {
    this.fireworks.previewUntil = performance.now() + Math.max(1, seconds) * 1000;
    this.eventCheckAt = 0;
    if (this.fireworksGroup) this.fireworksGroup.visible = true;
  }

  private async attendFireworks(eventId: string): Promise<void> {
    try {
      const res = await this.store.attendEvent(eventId);
      if (res.granted) {
        const name = this.content.events.find((e) => e.id === eventId)?.name ?? '秋水广场烟花';
        this.store.toast(`${name}到场奖励，洪城币 +${res.reward}`, 'success');
      }
    } catch {
      this.fireworks.attendedKey = '';
    }
  }

  private async attendFountain(): Promise<void> {
    try {
      const res = await this.store.attendFountain();
      if (res.granted) {
        this.store.toast(`秋水广场喷泉到场奖励，洪城币 +${res.reward}`, 'success');
        if (res.stamp_granted) this.store.toast('获得印章：秋水广场', 'success');
        if (res.quest_completed) this.toastQuest(res.quest_completed);
      }
    } catch {
      this.fountain.attendedKey = '';
    }
  }

  // ---------- frame update ----------

  private update(dt: number, now: number): void {
    this.elapsed += dt;
    if (this.tpPending) {
      this.tpPending.t += dt;
      if (this.tpPending.t >= TELEPORT_CHARGE_S) {
        const p = this.tpPending;
        this.tpPending = null;
        this.teleportTo(p.x, p.z, p.yaw);
      }
    }
    this.tpFx?.update(dt);
    if (now - this.landmarkCheckAt > 400) {
      this.landmarkCheckAt = now;
      if (this.tour.active || this.ferris.active) this.ensureLandmarkModels(this.camera.position.x, this.camera.position.z);
      else this.ensureLandmarkModels(this.pos.x, this.pos.z);
    }
    this.riverLife?.update(this.elapsed);
    this.cityWalkers?.update(this.elapsed, this.pos);
    this.citySignals?.update(this.elapsed);
    this.cityTraffic?.update(this.elapsed);
    if (this.avatarKey() !== this.lookKey) this.applyUniformColor();
    if ((this.store.activeVehicleId ?? '') !== this.activeVehicleKey) this.rebuildVehicleMesh();
    this.adaptQuality(dt);
    this.waterLook?.update(this.elapsed);
    if (this.sky) this.sky.position.copy(this.camera.position);
    if (this.hills) this.hills.position.set(this.camera.position.x, 0, this.camera.position.z);
    this.skyDecor?.update(this.elapsed, this.camera.position);
    this.riverReflections?.update(this.elapsed);
    if (this.beacon && this.beacon.visible) {
      const halo = this.beacon.children[1];
      const pulse = 1 + 0.16 * Math.sin(now / 240);
      halo.scale.set(pulse, pulse, 1);
      this.beacon.children[2].rotation.y += dt * 1.4;
    }
    if (this.blob) {
      this.blob.position.set(this.pos.x, this.groundY + 0.058, this.pos.z);
      const s = Math.max(0.55, 1 - this.jumpY * 0.22);
      this.blob.scale.set(s, s, 1);
    }
    if (this.ferris.active) {
      this.emitControlMode();
      this.updateFerris(now);
      if (this.ferrisWheel) this.ferrisWheel.rotation.z += dt * 0.25;
      this.emitPeerLabels();
      return;
    }
    if (this.tour.active) {
      const cancelMove = this.keys.has('KeyW') || this.keys.has('KeyA') || this.keys.has('KeyS') || this.keys.has('KeyD')
        || this.keys.has('ArrowUp') || this.keys.has('ArrowDown') || this.keys.has('ArrowLeft') || this.keys.has('ArrowRight')
        || this.touchMove.magnitude > 0.15;
      if (cancelMove || this.keys.has('Escape')) {
        this.stopTour();
      } else {
        this.emitControlMode();
        this.updateTour(now);
        if (this.ferrisWheel) this.ferrisWheel.rotation.z += dt * 0.06;
        return;
      }
    }

    this.handleMovement(dt);
    this.emitControlMode();
    this.updateShadowAnchor(this.pos.x, this.pos.z);
    this.updateStreaming(now);
    this.updatePresence(now);
    this.updatePeerVisuals(dt);
    this.updateEvents(now);
    if (now - this.locationReportAt > 1200) {
      this.locationReportAt = now;
      const prev = this.reportedLocation;
      if (!prev || dist(this.pos.x, this.pos.z, prev.x, prev.z) > 0.6 || Math.abs(this.yaw - prev.yaw) > 0.2) {
        this.reportedLocation = { x: this.pos.x, z: this.pos.z, yaw: this.yaw };
        this.cb.onLocation?.(this.reportedLocation);
      }
    }

    if (this.ferrisWheel) this.ferrisWheel.rotation.z += dt * 0.06;
    if (this.fireworksGroup?.visible) {
      const t = now / 1000;
      for (const b of this.fireworksBursts) {
        const phase = ((t + b.offset) % 2.2) / 2.2;
        const scale = 6 + 46 * (1 - Math.pow(1 - phase, 2.2));
        b.points.scale.setScalar(scale);
        b.mat.opacity = Math.max(0, 1 - phase * phase);
      }
    }
    if (this.fountainJets?.visible) {
      const t = now / 1000;
      this.fountainJets.children.forEach((child, i) => {
        const s = 0.75 + 0.25 * Math.sin(t * 2.2 + i * 0.9);
        child.scale.y = s;
      });
    }

    // nearest interactable prompt (same priority as onInteractKey so UI never lies)
    const near = this.findNearest();
    this.nearest = near;
    const mountNear = !this.riding && this.tryMountNearVehicle();
    const prompt: PromptInfo | null = this.riding
      ? { title: this.currentVehicleName(), action: '下车' }
      : mountNear
        ? { title: this.currentVehicleName(), action: '跨上' }
        : near
          ? { title: near.title, action: near.action }
          : null;
    const promptKey = prompt ? `${prompt.action}:${prompt.title}` : '';
    if (promptKey !== this.lastPromptKey) {
      this.lastPromptKey = promptKey;
      this.cb.onPrompt(prompt);
    }

    if (this.blockedByPanel) {
      this.keys.clear();
    }

    // crossing stamps and journal entries for bridges / tunnels
    if (now - this.crossingCheckAt > 400) {
      this.crossingCheckAt = now;
      for (const bridge of this.manifest.bridges) {
        if (!inCrossing(this.pos.x, this.pos.z, bridge)) continue;
        this.tryDiscover(bridge.id);
        if (!this.store.stamps.includes(bridge.stamp_id)) void this.claimStamp(bridge.stamp_id, 'crossing');
      }
    }

    // journal proximity (on foot or riding; bridges only count through the crossing check above)
    if (now - this.journalAt > 350) {
      this.journalAt = now;
      for (const s of this.journalSpots) {
        if (s.radius <= 0 || this.store.discoveries.includes(s.id)) continue;
        if (dist(this.pos.x, this.pos.z, s.x, s.z) <= s.radius) this.tryDiscover(s.id);
      }
    }

    // animate luminous navigation trail and floating 3D chevrons toward the destination
    this.animateNavGuide();

    // minimap + live turn-by-turn navigation guidance
    if (now - this.minimapAt > 100) {
      this.minimapAt = now;
      let nav: MinimapState['nav'] = null;
      if (this.waypoint) {
        const dx = this.waypoint.x - this.pos.x;
        const dz = this.waypoint.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 10) {
          const label = this.waypoint.label;
          this.clearWaypoint();
          this.cb.onWaypointReached(label);
        } else {
          if (!this.navGraph && this.manifest) {
            this.navGraph = buildNavGraph(this.manifest);
          }
          if (!this.navRoute && this.navGraph) {
            this.navRoute = computeNavRoute(this.navGraph, { x: this.pos.x, z: this.pos.z }, this.waypoint);
          }
          if (this.navRoute) {
            const speed = this.riding ? 12 : 4.5;
            const guide = evaluateNavGuidance(this.navRoute, this.pos, this.camYaw, speed);
            if (guide.offRoute) {
              if (!this.navOffRouteSince) this.navOffRouteSince = now;
              if (now - this.navOffRouteSince > 1500 && now - this.navLastRerouteAt > 3000 && this.navGraph) {
                this.navRoute = computeNavRoute(this.navGraph, { x: this.pos.x, z: this.pos.z }, this.waypoint);
                this.navLastRerouteAt = now;
                this.navOffRouteSince = 0;
                this.navRibbonKey = '';
              }
            } else {
              this.navOffRouteSince = 0;
            }
            this.updateNavRibbonGeometry(guide.aheadPoints);
            nav = {
              dist: guide.remainingDist,
              angle: guide.arrowAngle,
              maneuver: guide.nextStep.maneuver,
              headline: guide.headline,
              subline: guide.subline,
              distToNext: guide.distToNext,
              etaSec: guide.etaSec,
              crossings: guide.route.crossings,
              routed: guide.route.routed,
              offRoute: guide.offRoute,
            };
          } else {
            const targetYaw = Math.atan2(dx, dz);
            let rel = this.camYaw - targetYaw;
            while (rel > Math.PI) rel -= Math.PI * 2;
            while (rel < -Math.PI) rel += Math.PI * 2;
            nav = { dist: d, angle: rel };
          }
        }
      }
      this.cb.onMinimap({ x: this.pos.x, z: this.pos.z, yaw: this.camYaw, nav, route: this.navRoute?.points ?? null });
      this.emitPeerLabels();
    }
  }

  private blockedByPanel = false;

  setPanelOpen(open: boolean): void {
    this.blockedByPanel = open;
    this.setInputEnabled(!open);
  }

  private handleMovement(dt: number): void {
    this.tandemRiding = false;
    this.tandemKind = null;
    let speed = 1.8;
    let moving = false;
    let braking = false;
    let steerTarget = 0;
    if (this.followPeerId) {
      const peer = this.peers.get(this.followPeerId);
      if (peer) {
        const peerVeh = this.content.vehicles.find((v) => v.id === peer.vehicle);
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
        this.pos.x = tx;
        this.pos.z = tz;
        this.yaw = peer.yaw;
        this.jumpY = 0;
        this.velY = 0;
        this.moving = false;
        this.tandemRiding = true;
        this.tandemKind = peerKind;
      }
    }
    if (!this.tandemRiding) {
      const tpLock = !!this.tpPending;
      const up = !tpLock && (this.keys.has('KeyW') || this.keys.has('ArrowUp'));
      const down = !tpLock && (this.keys.has('KeyS') || this.keys.has('ArrowDown'));
      const left = !tpLock && (this.keys.has('KeyA') || this.keys.has('ArrowLeft'));
      const right = !tpLock && (this.keys.has('KeyD') || this.keys.has('ArrowRight'));
      const kbdX = (right ? 1 : 0) - (left ? 1 : 0);
      const kbdY = (up ? 1 : 0) - (down ? 1 : 0);
      const kbdLen = Math.hypot(kbdX, kbdY);
      const inX = kbdLen > 0 ? kbdX / kbdLen : (tpLock ? 0 : this.touchMove.x);
      const inY = kbdLen > 0 ? kbdY / kbdLen : (tpLock ? 0 : this.touchMove.y);
      const analog = tpLock ? 0 : (kbdLen > 0 ? 1 : this.touchMove.magnitude);
      moving = analog > 0.02;
      const fx = Math.sin(this.camYaw);
      const fz = Math.cos(this.camYaw);
      const rx = -Math.cos(this.camYaw);
      const rz = Math.sin(this.camYaw);
      let wx = fx * inY + rx * inX;
      let wz = fz * inY + rz * inX;
      const len = Math.hypot(wx, wz);
      if (len > 0) { wx /= len; wz /= len; }

      const shift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const boost = shift || this.touchBoost;
      const sprint = shift || this.touchMove.sprint;
      const maxSpeed = this.riding ? this.currentVehicleSpeed() * (boost ? 1.25 : 1) : (sprint ? 7.8 : 3.8);
      const zone = this.dignityActiveZone();
      braking = this.riding && (this.touchBrake || this.keys.has('Space'));
      const targetSpeed = len > 0 && !braking ? (zone ? Math.min(maxSpeed, zone.speed_limit_mps) : maxSpeed) * analog : 0;
      const accelRate = this.riding ? (braking ? 12 : (len > 0 ? 5.5 : 6.5)) : 14;
      this.curSpeed += (targetSpeed - this.curSpeed) * Math.min(1, accelRate * dt);
      if ((len === 0 || braking) && this.curSpeed < 0.05) this.curSpeed = 0;
      speed = this.curSpeed;

      if (len > 0 && !braking) {
        this.lastMoveDir.x = wx;
        this.lastMoveDir.z = wz;
      }
      if (speed > 0.01) {
        const mx = this.lastMoveDir.x;
        const mz = this.lastMoveDir.z;
        const nx = this.pos.x + mx * speed * dt;
        const nz = this.pos.z + mz * speed * dt;
        const walkFeetY = this.riding ? this.jumpY : Math.max(this.jumpY, 0.13);
        const moved = resolveGroundMove(
          this.pos.x, this.pos.z, nx, nz, this.playerRadius(), this.manifest, this.nearbyColliders(nx, nz), 0.3, walkFeetY,
          (hx, hz, curY) => this.elevationAt(hx, hz, curY ?? this.groundY).y, this.riding ? 0.08 : 0.6, this.riding ? 0.08 : 0.85,
        );
        this.pos.x = moved.x;
        this.pos.z = moved.z;
        this.groundY = moved.y;
        if (len > 0 && !braking) {
          const desiredYaw = Math.atan2(mx, mz);
          const deltaYaw = angleDiff(desiredYaw, this.yaw);
          const turnRate = this.riding ? 10 : 16;
          this.yaw += deltaYaw * Math.min(1, turnRate * dt);
          steerTarget = Math.max(-1, Math.min(1, deltaYaw * 1.4));
        }
      } else {
        this.settleCollision();
      }

      // GTA sightseeing recenter: when riding without recent manual look, ease camera behind heading.
      if (this.riding && !braking && this.curSpeed > 0.4 && performance.now() - this.lastLookInputAt > TOUCH_CONSTANTS.RECENTER_DELAY_MS) {
        this.camYaw += angleDiff(this.yaw, this.camYaw) * Math.min(1, 2.2 * dt);
      }

      // jump (with touch jump buffer)
      const nowMs = performance.now();
      if (!this.riding && this.jumpY <= 0.001 && (this.keys.has('Space') || nowMs < this.jumpBufferUntil)) {
        this.velY = 5.2;
        this.jumpBufferUntil = 0;
      }
      if (this.jumpY > 0 || this.velY > 0) {
        this.velY -= 15 * dt;
        this.jumpY = Math.max(0, this.jumpY + this.velY * dt);
        if (this.jumpY === 0) this.velY = 0;
      }

      // dignity zone transitions
      const curZone = this.dignityActiveZone();
      if ((curZone?.id ?? '') !== (this.dignityZone?.id ?? '')) {
        if (this.dignityZone) {
          track('dignity_zone_exit', { zone_id: this.dignityZone.id, dwell_ms: Date.now() - this.dignitySince });
        }
        this.dignityZone = curZone;
        if (curZone) {
          this.dignitySince = Date.now();
          track('dignity_zone_enter', { zone_id: curZone.id });
        }
        this.cb.onDignity(curZone);
      }
      if (curZone && this.riding) this.dismount(true);

      // apartment-left tracking for q_downstairs
      const spawnX = this.manifest.spawn.x;
      const spawnZ = this.manifest.spawn.z;
      if (!this.apartmentLeft && dist(this.pos.x, this.pos.z, spawnX, spawnZ) > 10) {
        this.apartmentLeft = true;
      }

      this.moving = len > 0;
    }
    const elevNow = this.elevationAt(this.pos.x, this.pos.z);
    this.groundY = elevNow.y;
    this.onRamp = elevNow.ramp;
    const activeMount: AvatarMount = this.tandemRiding
      ? (this.tandemKind === 'car' ? 'passenger_car' : 'passenger_two')
      : (this.riding
        ? (this.vehicleKind === 'car' ? 'car' : this.vehicleKind === 'bike' ? 'bike' : 'ebike')
        : 'none');
    const mountKind = this.tandemRiding ? (this.tandemKind ?? 'ebike') : this.vehicleKind;
    const airborne = !this.riding && !this.tandemRiding && this.jumpY > 0.04;
    this.anim = airborne
      ? 'jump'
      : !moving
        ? 'idle'
        : (this.riding ? 'run' : (this.onRamp ? 'climb' : (speed > 4.6 ? 'run' : 'walk')));

    // Smooth steering angle and subtle two-wheeler corner lean.
    const steerK = Math.min(1, dt * 9);
    this.vehicleSteer += (steerTarget - this.vehicleSteer) * steerK;
    const targetLean = this.riding && this.vehicleKind !== 'car'
      ? -this.vehicleSteer * Math.min(1, speed / 5) * 0.20
      : 0;
    this.vehicleLean += (targetLean - this.vehicleLean) * steerK;

    // player & vehicle transforms
    // Vehicle models face +x; rotate by yaw - PI/2 so +x aligns with forward (+z at yaw 0).
    const seatOffset = seatOffsetForVehicle(mountKind);
    const hs = heightScale(this.store.appearance.height);
    const seated = this.riding || this.tandemRiding;
    const rideHeight = seated ? rideHeightForVehicle(activeMount, hs) : 0;
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rightX = -Math.cos(this.yaw);
    const rightZ = Math.sin(this.yaw);
    const driverLat = this.riding && !this.tandemRiding && this.vehicleKind === 'car' ? -CAR_SEAT_LATERAL : 0;
    this.player.position.set(
      this.pos.x + rightX * driverLat,
      this.groundY + this.jumpY + rideHeight,
      this.pos.z + rightZ * driverLat,
    );
    this.player.rotation.set(0, this.yaw, this.vehicleLean * 0.65);
    this.avatar?.pose(this.elapsed, this.anim, activeMount);
    if (this.vehicleMesh) {
      this.vehicleMesh.visible = this.vehicleReady;
      if (this.vehicleReady) {
        if (this.riding) {
          this.vehicleMesh.position.set(
            this.pos.x + fwdX * seatOffset,
            this.groundY,
            this.pos.z + fwdZ * seatOffset,
          );
          this.vehicleMesh.rotation.order = 'YXZ';
          this.vehicleMesh.rotation.set(this.vehicleLean, this.yaw - Math.PI / 2, 0);
          const wheels = this.vehicleMesh.userData.wheels as THREE.Object3D[] | undefined;
          const wr = (this.vehicleMesh.userData.wheelRadius as number | undefined) ?? 0.32;
          if (wheels && speed > 0.02) {
            const spin = (speed * dt) / wr;
            for (const w of wheels) w.rotation.z -= spin;
          }
          const brakes = this.vehicleMesh.userData.brakeLights as THREE.Mesh[] | undefined;
          if (brakes) {
            for (const b of brakes) {
              const mat = b.material as THREE.MeshBasicMaterial;
              if (mat?.color) {
                mat.color.setHex(braking ? 0xff3b26 : (this.vehicleKind === 'car' ? 0xe8543e : 0xdf2f22));
              }
            }
          }
        } else {
          this.vehicleMesh.position.set(this.vehiclePos.x, this.vehiclePos.y, this.vehiclePos.z);
          this.vehicleMesh.rotation.set(0, this.vehiclePos.yaw - Math.PI / 2, 0);
        }
      }
    }

    // camera follow: first-person driving/walking eye view or third-person boom with wall collision
    if (this.cockpitMesh) {
      this.cockpitMesh.visible = this.firstPerson && this.riding;
      const steer = this.cockpitMesh.userData.steering as THREE.Object3D | undefined;
      if (steer) {
        if (this.vehicleKind === 'car') steer.rotation.z = this.vehicleSteer * 0.45;
        else steer.rotation.y = this.vehicleSteer * 0.16;
      }
    }
    if (this.firstPerson) {
      const cfwdX = Math.sin(this.camYaw);
      const cfwdZ = Math.cos(this.camYaw);
      const eyeLat = this.riding && this.vehicleKind === 'car' ? -CAR_SEAT_LATERAL : 0;
      const eyeY = this.groundY + (this.riding ? (this.vehicleKind === 'car' ? 1.52 : 1.72) : 1.78 + this.jumpY);
      const forwardPush = this.riding ? (this.vehicleKind === 'car' ? 0.65 : 0.35) : 0.15;
      const pitchOffset = Math.sin(Math.max(-0.35, Math.min(0.45, 0.18 - this.camPitch))) * 18;
      const ex = this.pos.x + rightX * eyeLat + cfwdX * forwardPush;
      const ez = this.pos.z + rightZ * eyeLat + cfwdZ * forwardPush;
      this.camera.position.set(ex, eyeY, ez);
      this.camera.lookAt(ex + cfwdX * 20, eyeY + pitchOffset, ez + cfwdZ * 20);
      if (this.player.visible) this.player.visible = false;
      if (this.blob && this.blob.visible) this.blob.visible = false;
      return;
    }
    // Subtle dynamic FOV punch when riding at speed, plus the teleport charge/burst kick.
    const tpKick = this.tpFx ? this.tpFx.fovKick() : 0;
    const wantFov = (this.riding && !this.tandemRiding ? this.baseFov + Math.min(8, this.curSpeed * 0.36) : this.baseFov) + tpKick;
    if (Math.abs(this.camera.fov - wantFov) > 0.05 || Math.abs(tpKick) > 0.05) {
      this.camera.fov += (wantFov - this.camera.fov) * Math.min(1, (Math.abs(tpKick) > 0.05 ? 16 : 5) * dt);
      this.camera.updateProjectionMatrix();
    }
    const target = this.camTarget.set(this.pos.x, this.groundY + 1.7 + this.jumpY, this.pos.z);
    const cp = Math.cos(this.camPitch);
    const sp = Math.sin(this.camPitch);
    const occluders = this.nearbyColliders(this.pos.x, this.pos.z, false)
      .filter((c) => c.h - this.groundY >= 3.2 && (c.shape !== 'circle' || c.r >= 0.45));
    // If the desired camera angle is blocked, swing around the player to the nearest clear angle
    // instead of pulling the camera inside the avatar or hiding it.
    const neededBoom = Math.min(this.camDist, 4.5);
    let targetAvoid = 0;
    let bestAvoid = 0;
    let bestClear = -1;
    for (const offset of CAMERA_AVOID_OFFSETS) {
      const yaw = this.camYaw + offset;
      const ax = -Math.sin(yaw) * cp;
      const az = -Math.cos(yaw) * cp;
      const clear = clampCameraBoom(target.x, target.y, target.z, ax, sp, az, this.camDist, occluders, 0.42);
      if (clear > bestClear) { bestClear = clear; bestAvoid = offset; }
      if (clear >= neededBoom) { targetAvoid = offset; break; }
    }
    if (bestClear < neededBoom) targetAvoid = bestAvoid;
    this.camAvoidYaw += angleDiff(targetAvoid, this.camAvoidYaw) * Math.min(1, 14 * dt);
    if (Math.abs(this.camAvoidYaw) < 0.002 && targetAvoid === 0) this.camAvoidYaw = 0;
    const viewYaw = this.camYaw + this.camAvoidYaw;
    const vx = -Math.sin(viewYaw) * cp;
    const vz = -Math.cos(viewYaw) * cp;
    const boom = clampCameraBoom(target.x, target.y, target.z, vx, sp, vz, this.camDist, occluders, 0.42);
    this.camBoom = boom;
    this.camera.position.set(target.x + vx * boom, target.y + sp * boom, target.z + vz * boom);
    this.camera.lookAt(target);
    if (!this.player.visible) this.player.visible = true;
    if (this.blob && !this.blob.visible) this.blob.visible = true;
  }

  // mount the parked vehicle on E when not standing on an interactable
  private tryMountNearVehicle(): boolean {
    if (this.riding || !this.vehicleReady) return false;
    return dist(this.pos.x, this.pos.z, this.vehiclePos.x, this.vehiclePos.z) <= 3.2;
  }

  onInteractKey(): void {
    if (this.tpPending) return;
    if (this.tryMountNearVehicle()) {
      this.mount();
      return;
    }
    this.interact();
  }
}

function spotHitsBuilding(x: number, z: number, pad: number, b: TileBuilding): boolean {
  const yaw = b.yaw ?? 0;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const dx = x - b.x;
  const dz = z - b.z;
  if (Math.abs(dx) > Math.hypot(b.w, b.d) / 2 + 3 || Math.abs(dz) > Math.hypot(b.w, b.d) / 2 + 3) return false;
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.abs(lx) < b.w / 2 + pad && Math.abs(lz) < b.d / 2 + pad;
}

function treeHitsBuilding(t: TreeSpot, b: TileBuilding): boolean {
  return spotHitsBuilding(t.x, t.z, 1.4, b);
}
