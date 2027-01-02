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
import { buildColliderIndex, canStand, circleOverlaps, clampCameraBoom, dist, hash2, inCrossing, isNearRoad, isRestorableLocation, onCrossing, pushCircleOut, resolveGroundMove, spanX, spanZ, usableRideStart, zoneAt, type Collider, type ColliderIndex } from './worldMath';
import { buildingCollider, landmarkColliders, landmarkInteractRadius, landmarkSurfaces, propColliders, surfaceElevation, treeCollider, vehicleCollider, type LandmarkSurface } from './collision';
import { accessorySet, CAR_SEAT_LATERAL, createAvatar, createBlobShadow, DEFAULT_ACCENT, DEFAULT_PRIMARY, rideHeightForVehicle, seatOffsetForVehicle, type Avatar, type AvatarMount } from './avatar';
import { loadVrmBuffer, normalizeLookForVrm, variantForAppearance } from './vrmAvatar';
import { activeEventOfKind, eventWindow, formatCountdown } from './events';
import { collectJournalSpots, type JournalSpot } from './journal';
import { PresenceClient, type ChatMessage, type ChatScope, type PeerState, type PresenceStatus } from './presence';
import { useSessionStore } from '../stores/session';
import { track } from '../analytics/track';
import { playBikeBell, playTone, playVehicleHorn, playVoice, resolveVoiceUrl, unlockAudio } from './audio';
import { createTeleportFx, TELEPORT_CHARGE_S, type TeleportFx } from './teleportFx';
import { BUILDING_TINTS, buildRiverReflections, createFacadeEmissiveTexture, createFacadeTexture, createGroundDetailTexture, createSky, createWaterLook, createZoneGroundTexture, makeFacadeGeometry, makeTreeGeometries, scatterTrees, type RiverReflections, type TreeSpot, type WaterLook } from './scenery';
import {
  applySkyColors, ATMOSPHERE_PRESETS, buildHorizonHills, buildSkyDecor, normalizeTimeOfDay, snapShadowAnchor, type SkyDecor, type TimeOfDay,
} from './atmosphere';
import type { PostFxPipeline } from './postFx';
import { AUTO_COOLDOWN_MS, AUTO_DOWNGRADE_FPS, AUTO_FALLBACK_FPS, AUTO_UPGRADE_FPS, AUTO_WARMUP_MS, nextAutoTier, qualityProfile, type QualityMode, type QualityTier } from './quality';
import {
  buildRoadRibbons, buildRoadSurfaces, createAsphaltTexture, createLampGlowTexture, makeLampPoleGeometry,
  makeStreetPropGeometries, makeTreePitGeometry, scatterLamps, scatterStreetProps, streetPropCollider,
  type LampSpot, type StreetPropKind, type StreetPropSpot, type SurfaceHeightSampler,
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
import { FERRIS_MS, PLAYER_RADIUS, CAMERA_DIST_MIN, CAMERA_DIST_MAX, CAMERA_AVOID_OFFSETS, MAX_NAV_CHEVRONS, type TileVisual, type PeerVisual, type MoveResult } from './engineParts/types';
import { buildDeferredWorld as buildDeferredWorldPart, buildStaticWorld as buildStaticWorldPart } from './engineParts/staticWorld';
import { addTreeCluster as addTreeClusterPart, addMarker as addMarkerPart, flushMarkers as flushMarkersPart } from './engineParts/markers';
import { ensureLandmarkModels as ensureLandmarkModelsPart, attachLandmarkModel as attachLandmarkModelPart, tileKey as tileKeyPart, getGltfLoader as getGltfLoaderPart, disposeMaterial as disposeMaterialPart, disposeObject as disposeObjectPart, loadTile as loadTilePart, updateStreaming as updateStreamingPart, prewarm as prewarmPart, noteBootTile as noteBootTilePart, finishBoot as finishBootPart, prefetchBootAssets as prefetchBootAssetsPart } from './engineParts/tiles';
import { ensureNavRibbon as ensureNavRibbonPart, ensureNavChevrons as ensureNavChevronsPart, animateNavGuide as animateNavGuidePart, updateNavRibbonGeometry as updateNavRibbonGeometryPart, getNavRoute as getNavRoutePart, setWaypoint as setWaypointPart, clearWaypoint as clearWaypointPart } from './engineParts/navigation';
import { fetchLanduse as fetchLandusePart, computeLanduseSync as computeLanduseSyncPart, computeLanduse as computeLandusePart, loadLanduse as loadLandusePart } from './engineParts/landuse';
import { nearbyColliders as nearbyCollidersPart, elevationAt as elevationAtPart, settleCollision as settleCollisionPart, isSpotClear as isSpotClearPart, handleMovement as handleMovementPart, tryMountNearVehicle as tryMountNearVehiclePart } from './engineParts/movement';
import { setQuality as setQualityPart, applyQualityTier as applyQualityTierPart, syncShadowMode as syncShadowModePart, setTimeOfDay as setTimeOfDayPart, shouldUseBloom as shouldUseBloomPart, ensurePostFx as ensurePostFxPart, activatePostFxForBloom as activatePostFxForBloomPart, warmPostFxShaders as warmPostFxShadersPart, bakeEnvironment as bakeEnvironmentPart, applyLandmarkAtmosphere as applyLandmarkAtmospherePart, applyAtmosphere as applyAtmospherePart, updateShadowAnchor as updateShadowAnchorPart, adaptQuality as adaptQualityPart } from './engineParts/atmosphere';
import { setPresenceSuspended as setPresenceSuspendedPart, sendChat as sendChatPart, updatePresence as updatePresencePart, updatePeerVisuals as updatePeerVisualsPart, emitPeerLabels as emitPeerLabelsPart, updateEvents as updateEventsPart, previewFireworks as previewFireworksPart, attendFireworks as attendFireworksPart, attendFountain as attendFountainPart } from './engineParts/presenceEvents';
import { findNearest as findNearestPart, findNearestSeat as findNearestSeatPart, interact as interactPart, sitDown as sitDownPart, standUp as standUpPart, claimStamp as claimStampPart, toastQuest as toastQuestPart, queueDiscoveryToast as queueDiscoveryToastPart, tryDiscover as tryDiscoverPart, completeDownstairsOnce as completeDownstairsOncePart, toggleVehicle as toggleVehiclePart, currentVehicleName as currentVehicleNamePart, currentVehicleSpeed as currentVehicleSpeedPart, mount as mountPart, dismount as dismountPart, vehicleRadius as vehicleRadiusPart, playerRadius as playerRadiusPart, placeVehicleNear as placeVehicleNearPart, dignityActiveZone as dignityActiveZonePart, teleportSkillTo as teleportSkillToPart, playTeleportArrival as playTeleportArrivalPart, setView as setViewPart, getView as getViewPart } from './engineParts/interactions';
import type { SeatSpot } from './seating';
import { dispose as disposePart } from './engineParts/disposal';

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


export class Engine {
  store = useSessionStore();
  renderer: THREE.WebGLRenderer;
  maxAnisotropy = 1;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  raf = 0;
  landuseDoc: Promise<LanduseDoc | null> | null = null;
  lastT = 0;
  disposed = false;
  inputEnabled = true;
  keys = new Set<string>();
  dragging = false;
  touchMove: MoveInput = { ...ZERO_MOVE };
  touchBoost = false;
  touchBrake = false;
  jumpBufferUntil = 0;
  lastLookInputAt = 0;
  lastControlMode: PlayControlMode | '' = '';

  manifest!: Manifest;
  content!: ContentPack;
  tiles = new Map<string, TileVisual>();
  tileMetaMap = new Map<string, Manifest['tiles'][number]>();
  loadingTiles = new Set<string>();
  staticColliders: Collider[] = [];
  staticColliderIndex: ColliderIndex | null = null;
  staticSeats: SeatSpot[] = [];
  seated: SeatSpot | null = null;
  nearestSeat: SeatSpot | null = null;

  player = new THREE.Group();
  avatar: Avatar | null = null;
  lookKey = '';
  blob: THREE.Mesh | null = null;
  facadeGeo!: THREE.BoxGeometry;
  facadeMat!: THREE.MeshLambertMaterial;
  treeGeos: THREE.BufferGeometry[] = [];
  treeLeafGeos: THREE.BufferGeometry[] = [];
  treeMat!: THREE.MeshLambertMaterial;
  treeLeafMat!: THREE.MeshLambertMaterial;
  treeLeafDepthMat: THREE.MeshDepthMaterial | null = null;
  treeAtlas: THREE.Texture | null = null;
  treeMap = new Map<string, TreeSpot[]>();
  lampGeo!: THREE.BufferGeometry;
  lampMat!: THREE.MeshLambertMaterial;
  lampGlowMat!: THREE.PointsMaterial;
  lampPoolGeo!: THREE.PlaneGeometry;
  lampPoolMat!: THREE.MeshBasicMaterial;
  lampPoolTex: THREE.CanvasTexture | null = null;
  lampMap = new Map<string, LampSpot[]>();
  streetMat!: THREE.MeshLambertMaterial;
  propGeos!: Record<StreetPropKind, THREE.BufferGeometry>;
  treePitGeo!: THREE.BufferGeometry;
  propMap = new Map<string, StreetPropSpot[]>();
  roadIndex: RoadIndex | null = null;
  curbIndex: ColliderIndex | null = null;
  landuseTreeIndex: ColliderIndex | null = null;
  /** Spots behind landuseTreeIndex, kept for camera crown occlusion (the index only holds thin trunks). */
  landuseTreeSpots: TreeSpot[] = [];
  shopfrontMat!: THREE.MeshLambertMaterial;
  waterLook: WaterLook | null = null;
  groundDetailTex: THREE.CanvasTexture | null = null;
  riverReflections: RiverReflections | null = null;
  pendingMarkers: { x: number; z: number; color: number; radius: number }[] = [];
  markerMeshes: THREE.InstancedMesh[] = [];
  groundMat: THREE.MeshStandardMaterial | null = null;
  groundNightUniform: { value: number } | null = null;
  roadMats: Record<string, THREE.MeshStandardMaterial> = {};
  sky: THREE.Mesh | null = null;
  skyDecor: SkyDecor | null = null;
  hills: THREE.Mesh | null = null;
  hemiLight: THREE.HemisphereLight | null = null;
  sunLight: THREE.DirectionalLight | null = null;
  fillLight: THREE.DirectionalLight | null = null;
  bridgeStrips: THREE.Mesh[] = [];
  bridgeMats: { mat: THREE.MeshLambertMaterial; day: number; night: number }[] = [];
  landmarkLights: { light: THREE.PointLight; baseIntensity: number }[] = [];
  landmarkMats = new Map<string, THREE.MeshStandardMaterial[]>();
  envTex: THREE.Texture | null = null;
  postFx: PostFxPipeline | null = null;
  postFxLoading = false;
  postFxDisabled = false;
  postFxSizedForBloom = false;
  timeOfDay: TimeOfDay = 'day';
  shadowAnchor: [number, number] = [Number.NaN, Number.NaN];
  elapsed = 0;
  waypoint: { x: number; z: number; label: string } | null = null;
  beacon: THREE.Group | null = null;
  navGraph: NavGraph | null = null;
  navRoute: NavRoute | null = null;
  navRibbon: THREE.Mesh | null = null;
  navRibbonMat: THREE.ShaderMaterial | null = null;
  navChevrons: THREE.InstancedMesh | null = null;
  navChevronItems: { x: number; y: number; z: number; yaw: number; s: number; scale: number }[] = [];
  navDummy = new THREE.Object3D();
  navColTmp = new THREE.Color();
  navBaseCol = new THREE.Color('#0c8c68');
  navGlowCol = new THREE.Color('#5ef2c1');
  navOffRouteSince = 0;
  navLastRerouteAt = 0;
  navRibbonKey = '';
  qualityMode: QualityMode = 'auto';
  qualityTier: QualityTier = 'medium';
  startedAt = 0;
  lastTierChangeAt = 0;
  highUpgradeBlockedUntil = 0;
  treesVisible = true;
  landuseTrees: THREE.InstancedMesh[] = [];
  sportsCourtsVisual: SportsCourtsVisual | null = null;
  infillVisual: { group: THREE.Group; dispose(): void } | null = null;
  infillGrid = new Map<string, InfillBuilding[]>();
  infillBuildingCount = 0;
  fpsAcc = 0;
  fpsFrames = 0;
  lowFpsWindows = 0;
  highFpsWindows = 0;
  presenceSuspended = false;
  gltfLoader: GLTFLoader | null = null;
  dracoLoader: DRACOLoader | null = null;
  pos = { x: 0, z: 0 };
  yaw = 0;
  camYaw = 0;
  camPitch = 0.22;
  camDist = 9;
  camBoom = 9;
  camAvoidYaw = 0;
  jumpY = 0;
  velY = 0;
  anim = 'idle';
  riding = false;
  vehicleReady = false;
  vehiclePos = { x: 0, z: 0, y: 0, yaw: 0.8 };
  vehicleMesh: THREE.Group | null = null;
  vehicleNightRig: THREE.Group | null = null;
  vehicleHeadlight: THREE.SpotLight | null = null;
  cockpitMesh: THREE.Group | null = null;
  vehicleKind = 'ebike';
  vehicleLean = 0;
  vehicleSteer = 0;
  vehicleLightsOn = false;
  vehicleLightsAuto = true;
  bellAt = 0;
  firstPerson = false;
  tandemRiding = false;
  tandemKind: string | null = null;
  tour = { active: false, startedAt: 0, manualPhase: -1 };
  tourCurve: THREE.CatmullRomCurve3 | null = null;
  tourLookCurve: THREE.CatmullRomCurve3 | null = null;
  riverLife: RiverLife | null = null;
  riverfrontVisual: RiverfrontVisual | null = null;
  viaductBuild: ViaductBuild | null = null;
  cityWalkers: CityWalkers | null = null;
  cityTraffic: CityTraffic | null = null;
  citySignals: TrafficSignalSystem | null = null;
  activeVehicleKey = '';
  moving = false;
  curSpeed = 0;
  lastMoveDir = { x: 0, z: 1 };
  baseFov = 62;
  camTarget = new THREE.Vector3();

  interactables: Interactable[] = [];
  nearest: Interactable | null = null;
  lastPromptKey = '';
  journalSpots: JournalSpot[] = [];
  journalAt = 0;
  journalPending = new Set<string>();
  discoveryToastQueue: { name: string; reward: number }[] = [];
  discoveryToastTimer: ReturnType<typeof setTimeout> | null = null;
  landmarkGroups = new Map<string, THREE.Group>();
  landmarkModelsRequested = new Set<string>();
  landmarkCheckAt = 0;
  fountainJets: THREE.Group | null = null;
  fireworksGroup: THREE.Group | null = null;
  fireworksBursts: { points: THREE.Points; mat: THREE.PointsMaterial; offset: number }[] = [];
  fireworks = { previewUntil: 0, attendedKey: '', inRadiusSince: 0 };
  tpFx: TeleportFx | null = null;
  tpPending: { x: number; z: number; yaw?: number; t: number } | null = null;
  groundY = 0;
  onRamp = false;
  elevationSites: { x: number; z: number; surfaces: LandmarkSurface[] }[] = [];
  surfaceSampler: SurfaceHeightSampler | null = null;
  eventHintShown = '';
  ferrisWheel: THREE.Group | null = null;
  ferris = { active: false, startedAt: 0, savedX: 0, savedZ: 0 };

  dignityZone: DignityZone | null = null;
  dignitySince = 0;
  crossingCheckAt = 0;
  fountain = { inRadiusSince: 0, attendedKey: '', hint: '', announced: false };
  flag = { dwellStart: 0, watchedKey: '', announced: false };
  eventCheckAt = 0;
  streamAt = 0;
  minimapAt = 0;
  booted = false;
  /** Render the VRM rig from boot; the procedural rig is only a fallback when VRM fails. */
  vrmEnabled = false;
  /** True once the active avatar's VRM load settled (mounted or fell back), so boot can lift the splash. */
  vrmSettled = true;
  /** Warm HTTP fetches for the 3x3 boot tiles, started before the static world is built. */
  tilePrefetch = new Map<string, Promise<[Response, Response | null]>>();
  /** Landmarks too far from the landing spot to build procedurally before the first frame. */
  deferredLandmarks: Landmark[] = [];
  landmarkVisualsBuilt = new Set<string>();
  greeneryPlantsAdded = false;
  bootTargets: Set<string> | null = null;
  bootLoaded = new Set<string>();
  bootFinishing = false;
  bootStartedAt = 0;
  bootStart = typeof performance !== 'undefined' ? performance.now() : 0;
  apartmentLeft = false;

  presence: PresenceClient | null = null;
  presenceCheckAt = 0;
  presenceSendAt = 0;
  presenceLastKey = '';
  presenceLastSentAt = 0;
  presenceStatus: PresenceStatus = 'disabled';
  peers = new Map<string, PeerState>();
  peerVisuals = new Map<string, PeerVisual>();
  peerScreenAt = 0;
  peerScreenKey = '';
  presenceSeq = 0;
  followPeerId: string | null = null;
  reportedLocation: { x: number; z: number; yaw: number } | null = null;
  locationReportAt = 0;


  constructor(
    public canvas: HTMLCanvasElement,
    manifest: Manifest,
    content: ContentPack,
    public cb: EngineCallbacks,
    public initialLocation?: { x: number; z: number; yaw: number } | null,
  ) {
    this.manifest = manifest;
    this.content = content;
    for (const t of manifest.tiles) this.tileMetaMap.set(t.id, t);
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: false, antialias: true, powerPreference: 'high-performance' });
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
    // Kick off the 3x3 boot tile + landuse downloads before the (synchronous) static world build
    // so network latency overlaps with JS setup instead of queueing behind it.
    this.prefetchBootAssets();
    // Download the active VRM in the same window so the real character mounts during boot
    // instead of swapping in after the procedural fallback.
    this.vrmEnabled = true;
    void loadVrmBuffer(variantForAppearance(normalizeAppearance(this.store.appearance)));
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
    // Lazy-load only the active VRM avatar to avoid downloading all 27.7 MB of models on first visit.
  }

  resolveGroundStep(nx: number, nz: number, walkFeetY: number): MoveResult {
    return resolveGroundMove(
      this.pos.x, this.pos.z, nx, nz, this.playerRadius(), this.manifest, this.nearbyColliders(nx, nz), 0.3, walkFeetY,
      (hx, hz, curY) => this.elevationAt(hx, hz, curY ?? this.groundY).y, this.riding ? 0.08 : 0.6, this.riding ? 0.08 : 0.85,
    );
  }

  private lastPanelRenderAt = 0;

  loop = (t: number): void => {
    if (this.disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (t - this.lastT) / 1000));
    this.lastT = t;
    this.update(dt, t);
    // Throttle background 3D city rendering to ~4 Hz while a full modal panel covers the viewport.
    if (this.blockedByPanel && t - this.lastPanelRenderAt < 250) {
      if (!this.disposed) this.raf = requestAnimationFrame(this.loop);
      return;
    }
    if (this.blockedByPanel) this.lastPanelRenderAt = t;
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
  ensureLandmarkModels(x: number, z: number): void { return ensureLandmarkModelsPart(this, x, z); }
  async attachLandmarkModel(id: string, lm: Landmark): Promise<void> { return attachLandmarkModelPart(this, id, lm); }
  dispose(): void { return disposePart(this); }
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

  emitControlMode(): void {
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

  setQuality(mode: string): void { return setQualityPart(this, mode); }
  applyQualityTier(): void { return applyQualityTierPart(this); }
  syncShadowMode(): void { return syncShadowModePart(this); }
  setTimeOfDay(mode: TimeOfDay): void { return setTimeOfDayPart(this, mode); }
  shouldUseBloom(): boolean { return shouldUseBloomPart(this); }
  ensurePostFx(): void { return ensurePostFxPart(this); }
  activatePostFxForBloom(strength: number): void { return activatePostFxForBloomPart(this, strength); }
  warmPostFxShaders(): void { return warmPostFxShadersPart(this); }
  bakeEnvironment(): void { return bakeEnvironmentPart(this); }
  applyLandmarkAtmosphere(id?: string): void { return applyLandmarkAtmospherePart(this, id); }
  applyAtmosphere(): void { return applyAtmospherePart(this); }
  updateShadowAnchor(x: number, z: number): void { return updateShadowAnchorPart(this, x, z); }
  adaptQuality(dt: number): void { return adaptQualityPart(this, dt); }
  setPresenceSuspended(flag: boolean): void { return setPresenceSuspendedPart(this, flag); }
  buildStaticWorld(): void { return buildStaticWorldPart(this); }

  static readonly MAX_NAV_CHEVRONS = MAX_NAV_CHEVRONS;

  ensureNavRibbon(): THREE.Mesh { return ensureNavRibbonPart(this); }
  ensureNavChevrons(): THREE.InstancedMesh { return ensureNavChevronsPart(this); }
  animateNavGuide(): void { return animateNavGuidePart(this); }
  updateNavRibbonGeometry(ahead: NavPoint[]): void { return updateNavRibbonGeometryPart(this, ahead); }
  getNavRoute(): readonly NavPoint[] | null { return getNavRoutePart(this); }
  setWaypoint(x: number, z: number, label: string): void { return setWaypointPart(this, x, z, label); }
  clearWaypoint(): void { return clearWaypointPart(this); }
  fetchLanduse(): Promise<LanduseDoc | null> { return fetchLandusePart(this); }
  computeLanduseSync(doc: LanduseDoc, existingTrees: TreeSpot[]): { infill: InfillBuilding[]; spots: TreeSpot[] } { return computeLanduseSyncPart(this, doc, existingTrees); }
  async computeLanduse(doc: LanduseDoc, existingTrees: TreeSpot[]): Promise<{ infill: InfillBuilding[]; spots: TreeSpot[] }> { return computeLandusePart(this, doc, existingTrees); }
  async loadLanduse(): Promise<void> { return loadLandusePart(this); }
  addTreeCluster(cx: number, cz: number, radius: number, count: number, scale: number, withPit = false): void { return addTreeClusterPart(this, cx, cz, radius, count, scale, withPit); }
  addMarker(x: number, z: number, color: number, radius: number): void { return addMarkerPart(this, x, z, color, radius); }
  flushMarkers(): void { return flushMarkersPart(this); }
  initPlayer(): void {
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
    blob.position.set(this.pos.x, this.groundY + 0.018, this.pos.z);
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

  getInventoryStats(): {
    realBuildings: number;
    realFootprintPolygons: number | null;
    realHeightTags: number | null;
    runtimeInfillBuildings: number;
    runtimeInfillIncludedInReal: false;
    loadedTiles: number;
  } {
    const cov = this.manifest.data_coverage;
    const model = this.manifest.model;
    const hs = model?.height_sources;
    const realFootprintPolygons = typeof cov?.real_footprint_polygons === 'number'
      ? cov.real_footprint_polygons
      : typeof model?.footprint_polygons === 'number'
        ? model.footprint_polygons
        : null;
    const realHeightTags = typeof cov?.height?.real_tags === 'number'
      ? cov.height.real_tags
      : hs
        ? (hs.height ?? 0) + (hs.levels ?? 0)
        : null;
    return {
      realBuildings: cov?.buildings ?? this.manifest.stats.buildings,
      realFootprintPolygons,
      realHeightTags,
      runtimeInfillBuildings: this.infillBuildingCount,
      runtimeInfillIncludedInReal: false,
      loadedTiles: this.tiles.size,
    };
  }

  applyUniformColor(): void {
    const c = this.content;
    const active = this.store.activeUniformId;
    const uniform = c.uniforms.find((u) => u.id === active);
    const primary = uniform?.palette?.[0] ?? DEFAULT_PRIMARY;
    const accent = uniform?.palette?.[1] ?? DEFAULT_ACCENT;
    const accessories = this.store.accessories;
    const appearance = this.store.appearance;
    this.lookKey = this.avatarKey();
    if (this.avatar?.updateLook?.(primary, accent, { accessories, appearance })) {
      return;
    }
    if (this.avatar) {
      this.player.remove(this.avatar.group);
      this.avatar.dispose();
    }
    this.vrmSettled = !this.vrmEnabled;
    this.avatar = createAvatar(primary, accent, uniform?.pattern, {
      accessories,
      appearance,
      useVrm: this.vrmEnabled,
      onStatus: (status) => {
        if (status !== 'loading') this.vrmSettled = true;
      },
    });
    this.avatar.setTimeOfDay?.(this.timeOfDay);
    this.avatar.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) m.castShadow = true;
    });
    this.player.add(this.avatar.group);
    this.rebuildVehicleMesh();
  }

  avatarKey(): string {
    const a = normalizeLookForVrm(this.store.appearance);
    return `${this.store.activeUniformId ?? ''}|${this.store.accessories.join(',')}|${Object.values(a).join(',')}`;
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
  syncCameraNear(): void {
    const near = this.firstPerson ? 0.3 : 0.6;
    if (Math.abs(this.camera.near - near) < 1e-4) return;
    this.camera.near = near;
    this.camera.updateProjectionMatrix();
  }

  syncVehicleNightRig(): void {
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

  rebuildVehicleMesh(): void {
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

    // Soft contact AO shadow hugging vehicle tires so low-angle sun shadows never read as floating
    const aoCanvas = document.createElement('canvas');
    aoCanvas.width = 128;
    aoCanvas.height = 64;
    const actx = aoCanvas.getContext('2d')!;
    const ag = actx.createRadialGradient(64, 32, 4, 64, 32, 60);
    ag.addColorStop(0, 'rgba(18,15,12,0.52)');
    ag.addColorStop(0.55, 'rgba(18,15,12,0.24)');
    ag.addColorStop(1, 'rgba(18,15,12,0)');
    actx.save();
    actx.translate(64, 32);
    actx.scale(1, 0.48);
    actx.translate(-64, -32);
    actx.fillStyle = ag;
    actx.fillRect(0, 0, 128, 64);
    actx.restore();
    const aoTex = new THREE.CanvasTexture(aoCanvas);
    aoTex.colorSpace = THREE.SRGBColorSpace;
    const aoMat = new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false });
    const aoW = isCar ? 4.1 : 1.78;
    const aoD = isCar ? 2.0 : 0.72;
    const aoMesh = new THREE.Mesh(new THREE.PlaneGeometry(aoW, aoD), aoMat);
    aoMesh.rotation.x = -Math.PI / 2;
    aoMesh.position.set(0, 0.042, 0);
    aoMesh.castShadow = false;
    aoMesh.receiveShadow = false;
    g.add(aoMesh);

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

  onKeyDown = (e: KeyboardEvent): void => {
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

  onKeyUp = (e: KeyboardEvent): void => { this.keys.delete(e.code); };
  onBlur = (): void => { this.keys.clear(); this.clearTouchInput(); };
  onMouseMove = (e: MouseEvent): void => {
    if (!this.inputEnabled || !this.dragging) return;
    const dx = e.movementX ?? 0;
    const dy = e.movementY ?? 0;
    this.camYaw -= dx * 0.0026;
    this.camPitch = Math.max(0.06, Math.min(1.15, this.camPitch + dy * 0.0022));
    this.lastLookInputAt = performance.now();
  };
  onMouseDown = (e: MouseEvent): void => { if (e.button === 0) this.dragging = true; };
  onMouseUp = (): void => { this.dragging = false; };
  onWheel = (e: WheelEvent): void => {
    if (!this.inputEnabled) return;
    this.camDist = Math.max(CAMERA_DIST_MIN, Math.min(CAMERA_DIST_MAX, this.camDist + e.deltaY * 0.01));
  };

  greeted = false;

  playVoiceById(id: string): void {
    const url = resolveVoiceUrl(this.content.voices, id);
    void playVoice(url, this.store.saveState?.settings.voice !== false);
  }

  onCanvasClick = (): void => {
    unlockAudio();
    if (!this.inputEnabled) return;
    if (!this.greeted) {
      this.greeted = true;
      this.playVoiceById('voice_event_04');
    }
  };
  onResize = (): void => {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.postFx && this.shouldUseBloom()) this.postFx.resize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  onContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  };
  onContextRestored = (): void => {
    if (this.disposed || this.raf) return;
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  };

  bindInput(): void {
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

  unbindInput(): void {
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

  tileKey(col: number, row: number): string { return tileKeyPart(this, col, row); }
  getGltfLoader(): GLTFLoader { return getGltfLoaderPart(this); }
  disposeMaterial(mat: THREE.Material, disposeTextures: boolean): void { return disposeMaterialPart(this, mat, disposeTextures); }
  disposeObject(obj: THREE.Object3D, disposeTextures = true): void { return disposeObjectPart(this, obj, disposeTextures); }
  async loadTile(col: number, row: number): Promise<void> { return loadTilePart(this, col, row); }
  updateStreaming(now: number, force = false): void { return updateStreamingPart(this, now, force); }
  prewarm(): void { return prewarmPart(this); }
  prefetchBootAssets(): void { return prefetchBootAssetsPart(this); }
  buildDeferredWorld(onlyLandmarkId?: string): void { return buildDeferredWorldPart(this, onlyLandmarkId); }
  /** Upgrade a procedural fallback avatar to the VRM rig when VRM was not enabled at boot. */
  enableVrmAvatar(): void {
    if (this.vrmEnabled || this.disposed) return;
    this.vrmEnabled = true;
    this.applyUniformColor();
  }
  noteBootTile(key: string): void { return noteBootTilePart(this, key); }
  finishBoot(): void { return finishBootPart(this); }
  findNearest(): Interactable | null { return findNearestPart(this); }
  findNearestSeat(): SeatSpot | null { return findNearestSeatPart(this); }
  sitDown(seat: SeatSpot): void { return sitDownPart(this, seat); }
  standUp(): void { return standUpPart(this); }
  interact(): void { return interactPart(this); }
  async claimStamp(stampId: string, source: string): Promise<void> { return claimStampPart(this, stampId, source); }
  toastQuest(questId: string): void { return toastQuestPart(this, questId); }
  queueDiscoveryToast(name: string, reward: number): void { return queueDiscoveryToastPart(this, name, reward); }
  tryDiscover(spotId: string): void { return tryDiscoverPart(this, spotId); }
  async completeDownstairsOnce(): Promise<void> { return completeDownstairsOncePart(this); }
  toggleVehicle(): void { return toggleVehiclePart(this); }
  currentVehicleName(): string { return currentVehicleNamePart(this); }
  currentVehicleSpeed(): number { return currentVehicleSpeedPart(this); }
  mount(): void { return mountPart(this); }
  dismount(auto = false): void { return dismountPart(this, auto); }
  vehicleRadius(): number { return vehicleRadiusPart(this); }
  playerRadius(): number { return playerRadiusPart(this); }
  placeVehicleNear(): boolean { return placeVehicleNearPart(this); }
  nearbyColliders(x: number, z: number, includeVehicle = true): Collider[] { return nearbyCollidersPart(this, x, z, includeVehicle); }
  elevationAt(x: number, z: number, curY = this.groundY): { y: number; ramp: boolean } { return elevationAtPart(this, x, z, curY); }
  settleCollision(): void { return settleCollisionPart(this); }
  dignityActiveZone(): DignityZone | null { return dignityActiveZonePart(this); }
  startFerris(): void {
    if (this.ferris.active) return;
    if (this.riding) this.dismount(true);
    if (this.seated) this.standUp();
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
    this.seated = null;
    this.followPeerId = null;
    this.pos.x = x;
    this.pos.z = z;
    this.camAvoidYaw = 0;
    this.jumpY = 0;
    this.velY = 0;
    // A teleport invalidates the cached walking route: drop it so guidance re-plans
    // from the landing spot on the very next tick instead of waiting out the off-route timer.
    this.navRoute = null;
    this.navOffRouteSince = 0;
    this.navRibbonKey = '';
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
  teleportSkillTo(x: number, z: number, yaw?: number): void { return teleportSkillToPart(this, x, z, yaw); }
  playTeleportArrival(): void { return playTeleportArrivalPart(this); }
  isSpotClear(x: number, z: number, radius: number): boolean { return isSpotClearPart(this, x, z, radius); }
  setView(yaw: number, pitch?: number, dist?: number): void { return setViewPart(this, yaw, pitch, dist); }
  getView(): { yaw: number; pitch: number; dist: number; boom: number; avoidYaw: number; playerVisible: boolean } { return getViewPart(this); }
  startRidingWith(peerId: string, x?: number, z?: number): void {
    this.followPeerId = peerId;
    if (this.riding) this.dismount(true);
    this.seated = null;
    const start = usableRideStart(x, z, this.manifest);
    if (start) this.teleportTo(start.x, start.z);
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

  updateTour(now: number): void {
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

  updateFerris(now: number): void {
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
  sendChat(scope: ChatScope, body: string): boolean { return sendChatPart(this, scope, body); }
  updatePresence(now: number): void { return updatePresencePart(this, now); }
  updatePeerVisuals(dt: number): void { return updatePeerVisualsPart(this, dt); }
  emitPeerLabels(now = performance.now()): void { return emitPeerLabelsPart(this, now); }
  updateEvents(now: number): void { return updateEventsPart(this, now); }
  previewFireworks(seconds = 8): void { return previewFireworksPart(this, seconds); }
  async attendFireworks(eventId: string): Promise<void> { return attendFireworksPart(this, eventId); }
  async attendFountain(): Promise<void> { return attendFountainPart(this); }
  update(dt: number, now: number): void {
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
      this.blob.position.set(this.pos.x, this.groundY + 0.018, this.pos.z);
      this.blob.rotation.z = -this.yaw;
      const s = Math.max(0.55, 1 - this.jumpY * 0.24);
      this.blob.scale.set(s, s, 1);
      const bMat = this.blob.material as THREE.MeshBasicMaterial;
      const sunShadowOn = this.qualityTier !== 'low' && ATMOSPHERE_PRESETS[this.timeOfDay].shadowsEnabled;
      const baseOp = sunShadowOn ? (this.timeOfDay === 'dusk' ? 0.42 : 0.34) : 0.65;
      bMat.opacity = baseOp * Math.max(0.15, 1 - this.jumpY * 0.48);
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
    const nearSeat = !this.riding && !this.seated ? this.findNearestSeat() : null;
    this.nearestSeat = nearSeat;
    const mountNear = !this.riding && !this.seated && this.tryMountNearVehicle();
    const prompt: PromptInfo | null = this.seated
      ? { title: this.seated.title, action: '起身' }
      : this.riding
        ? { title: this.currentVehicleName(), action: '下车' }
        : mountNear
          ? { title: this.currentVehicleName(), action: '跨上' }
          : nearSeat
            ? { title: nearSeat.title, action: '坐下' }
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
        if (dist(this.pos.x, this.pos.z, s.x, s.z) <= s.radius) {
          this.tryDiscover(s.id);
          if (s.id === 'lm_qiushui_square' && !this.store.stamps.includes('stamp_qiushui')) {
            void this.claimStamp('stamp_qiushui', 'arrive');
          }
        }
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

  blockedByPanel = false;

  setPanelOpen(open: boolean): void {
    this.blockedByPanel = open;
    if (!open) this.lastPanelRenderAt = 0;
    this.setInputEnabled(!open);
  }

  handleMovement(dt: number): void { return handleMovementPart(this, dt); }
  tryMountNearVehicle(): boolean { return tryMountNearVehiclePart(this); }
  onInteractKey(): void {
    if (this.tpPending) return;
    if (this.seated) {
      this.standUp();
      return;
    }
    if (this.tryMountNearVehicle()) {
      this.mount();
      return;
    }
    if (this.nearestSeat) {
      this.sitDown(this.nearestSeat);
      return;
    }
    this.interact();
  }
}

