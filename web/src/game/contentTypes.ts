import type { AvatarAppearance } from './appearance';

export interface Pos { x: number; z: number }
export interface Landmark {
  id: string; name: string; side: string; level: 'L1' | 'L2'; pos: Pos; radius_m: number;
  interaction?: string; poi_text: string; tags: string[];
}
export interface Crossing { id: string; name: string; kind: string; stamp_id: string; trigger: { x1: number; z1: number; x2: number; z2: number; half_width: number } }
export interface Stamp { id: string; name: string; category: string; grant: string; reward: number; description: string; unlocked_in_mvp: boolean }
export interface Station { id: string; name: string; line: string; pos: Pos; rideable: boolean; intro: string }
export interface MetroSegment { from: string; to: string; duration_s: number; audio_id: string; subtitle: string }
export interface Metro { lines: { id: string; name: string; color: string }[]; stations: Station[]; rideable_segments: MetroSegment[] }
export interface Street { id: string; name: string; pos: Pos; intro: string; food_ids: string[] }
export interface Food { id: string; name: string; pos: Pos; intro: string }
export interface Uniform { id: string; school_name: string; palette: string[]; pattern: string; is_default_owned: boolean }
export interface Voice { id: string; category: string; subtitle: string; meaning: string; reviewed_by: string; audio_url?: string; audio_source?: string; audio_voice?: string }
export interface Vehicle { id: string; name: string; price: number; max_speed_kmh: number; kind: string; is_default_owned: boolean }
export interface Apartment { id: string; name: string; price: number; spawn: { x: number; z: number; yaw: number }; is_default_owned: boolean; style?: string; tagline?: string }
export interface Quest { id: string; title: string; description: string; reward: number; order: number; trigger: string }
export interface Question { prompt: string; options: string[]; answer_index: number }
export interface LandmarkTask { id: string; landmark_id: string; type: string; pass_correct: number; stamp_id: string; questions: Question[] }
export interface FishingFish { id: string; name: string; rarity: string; hint?: string }
export interface RiddleItem { id: string; prompt: string; options: string[]; answer_index: number; hint?: string }
export interface MinigameConfig {
  duration_s: number; step_window_ms?: number; soup_window_ms?: number; steps?: string[]; keys?: string[];
  ingredients?: string[]; customer_window_ms?: number; foods?: string[];
  attempts?: number; bite_window_ms?: number; slot_ms?: number; fish?: FishingFish[];
  riddle_count?: number; riddles?: RiddleItem[];
  reward_bands: [number, number][]; daily_rewarded_rounds: number;
  hotspot?: { start: string; end: string; multiplier: number };
}
export interface GameEvent {
  id: string; name: string; kind: 'fountain' | 'flag' | 'fireworks'; days?: string[]; dates?: string[]; start: string; duration_s: number;
  landmark_id: string; radius_m: number; min_stay_s: number; reward: number; flag: string;
}
export interface DignityZone { id: string; name: string; speed_limit_mps: number; polygon: [number, number][] }
export interface DignityContent { id: string; zone_id: string; title: string; body: string; reviewed_by: string; reviewed_at: string }
export interface ShopItem { item_id: string; kind: string; price: number; currency: string; name: string; desc?: string }
export interface TitleDef { id: string; name: string; unlock: string }
export interface EarlyStall { id: string; name: string; pos: Pos; voice_id: string }
export interface NightMarket { id: string; name: string; street_id: string; pos: Pos; voice_id: string; intro: string }
export interface FishingSlot { id: string; name: string; intro: string; fish: string[] }
export interface FishingSpot { id: string; name: string; pos: Pos; yaw: number; intro: string; slots?: FishingSlot[] }
export interface RiddleSpot { id: string; name: string; pos: Pos; yaw: number; intro: string }
export interface ItineraryStop {
  id: string; time: string; title: string; place: string; kind: string; target: Pos; detail: string;
  optional?: boolean; done?: { type: 'quest' | 'stamp' | 'best'; id: string };
}
export interface ExtraPOI { id: string; name: string; kind: string; pos: Pos; poi_text: string }
export interface CruiseDock { id: string; name: string; pos: Pos; landmark_id: string; voice_id: string }
export interface CruiseSegment { from: string; to: string; duration_s: number; audio_id: string; subtitle: string }
export interface Cruise { id: string; name: string; intro: string; daily_reward: number; min_complete_after_s: number; docks: CruiseDock[]; segments: CruiseSegment[] }
export interface Economy {
  currency: string; max_balance: number; signup_bonus?: number; quest_rewards: Record<string, number>; stamp_reward: number;
  minigame: Record<string, { duration_s: number; reward_bands: [number, number][]; daily_rewarded_rounds: number }>;
  alumni_checkin_reward?: number;
  teleport_cost?: number;
  fountain_daily: { reward: number; radius_m: number; min_stay_s: number };
}
export interface JournalMilestone { count?: number; all?: boolean; title_id: string }
export interface JournalConfig { reward: number; milestones?: JournalMilestone[] }
export interface ContentPack {
  schema_version: number; content_version: string;
  landmarks: Landmark[]; crossings: Crossing[]; stamps: Stamp[]; metro: Metro; streets: Street[]; foods: Food[];
  uniforms: Uniform[]; voices: Voice[]; vehicles: Vehicle[]; apartments: Apartment[]; quests: Quest[];
  landmark_tasks: LandmarkTask[]; minigames: Record<string, MinigameConfig>; events: GameEvent[];
  dignity_zones: DignityZone[]; dignity_content: DignityContent[]; shop: ShopItem[]; titles: TitleDef[];
  journal?: JournalConfig;
  economy: Economy; early_stalls: EarlyStall[]; night_markets: NightMarket[]; fishing_spots?: FishingSpot[]; riddle_spots?: RiddleSpot[]; itinerary_stops?: ItineraryStop[]; extra_pois: ExtraPOI[]; cruises?: Cruise[];
  tourism_passes?: { id: string; name: string; intro: string; price: number; coupons: string[] }[];
  merchant_coupons?: { id: string; name: string; merchant: string; intro: string; reward: number }[];
  attribution: Record<string, string>;
  voice_audio_note?: string;
}

export interface LeaderboardResidentEntry {
  rank: number; nickname: string; title_id: string; uniform_id: string | null; resident_no: string; school_name: string; value: number;
}
export interface LeaderboardAlumniEntry { rank: number; uniform_id: string; school_name: string; palette: string[]; value: number }
export interface LeaderboardMe { rank: number; value: number; uniform_id?: string; school_name?: string }
export interface LeaderboardBoard<T> { title: string; unit: string; entries: T[]; me: LeaderboardMe }
export interface LeaderboardData {
  generated_at: string;
  bridges: LeaderboardBoard<LeaderboardResidentEntry> & { total_stamps: number };
  breakfast: LeaderboardBoard<LeaderboardResidentEntry>;
  fishing?: LeaderboardBoard<LeaderboardResidentEntry>;
  fishing_weekly?: LeaderboardBoard<LeaderboardResidentEntry>;
  riddle?: LeaderboardBoard<LeaderboardResidentEntry>;
  alumni: LeaderboardBoard<LeaderboardAlumniEntry>;
}

export interface TileBuilding {
  /** World-space oriented bounding box: collision, fallback rendering, tree clearance. */
  x: number; z: number; w: number; d: number; h: number; yaw?: number;
  /** Model metadata from pipeline/world_model.py (schema 2); GLB is the primary renderer. */
  id?: number; floors?: number; style?: string; roof?: string;
  foot?: [number, number][]; ground?: boolean; tower?: boolean; spire?: boolean; pal?: string;
}
export interface TileDoc { id: string; col: number; row: number; buildings: TileBuilding[] }
export interface Road { class: string; width: number; points: [number, number][]; crossing_id?: string; oneway?: boolean; layer?: number }
export interface Bridge { id: string; name: string; kind: string; stamp_id: string; x1: number; z1: number; x2: number; z2: number; half_width: number }
export interface ManifestDataCoverage {
  schema_version?: number;
  area_km2?: number;
  buildings?: number;
  real_footprint_polygons?: number;
  obb_fallback_footprints?: number;
  footprint_polygon_ratio?: number;
  building_density_per_km2?: number;
  footprint_area_m2?: number;
  footprint_coverage_ratio?: number;
  mean_footprint_m2?: number;
  height?: {
    real_tags?: number;
    real_ratio?: number;
    estimated?: number;
    estimated_ratio?: number;
    manual_overrides?: number;
    sources?: Record<string, number>;
    min_m?: number;
    max_m?: number;
  };
  functional?: {
    buildings?: Record<string, number>;
    mall_tagged?: number;
    total_functional_tagged?: number;
    functional_ratio?: number;
  };
}
export interface Manifest {
  schema_version: number; world_version: string; content_version: string; generated_at: string; source: string;
  tile_size_m: number; grid: { cols: number; rows: number }; world_span_m: number;
  world_span_x_m?: number; world_span_z_m?: number;
  budgets: Record<string, number>;
  stats: { buildings: number; road_segments: number; water_bodies: number; pois: number; glb_tiles?: number; glb_bytes?: number };
  model?: {
    schema_version?: number;
    footprint_polygons?: number;
    obb_fallbacks?: number;
    height_sources?: Record<string, number>;
    kinds?: Record<string, number>;
  };
  data_coverage?: ManifestDataCoverage;
  tiles: { id: string; col: number; row: number; file: string; buildings: number; bytes: number; glb?: string; glb_bytes?: number; glb_draco?: boolean }[];
  roads: Road[];
  water: { river: { name: string; polygons: number[][][] }; lakes: { name: string; polygon: number[][]; kind?: string }[] };
  crossing_geometry?: {
    bridge_deck_length_pad: number;
    tunnel_ramp_length: number;
    tunnel_mouth_inset: number;
    tunnel_mouth_min_half: number;
    tunnel_ramp_wall_pad: number;
  };
  bridges: Bridge[];
  footbridges?: { id?: string; width: number; points: number[][] }[];
  landmarks: { id: string; name: string; side: string; level: string; interaction?: string; pos: Pos; radius_m: number }[];
  spawn: { id: string; x: number; z: number; yaw: number };
  allowed_ids: string[];
  attribution: Record<string, string>;
}

export interface SaveState {
  schema_version: number;
  tutorial: { step: string; seen_hints: string[] };
  home: { apartment_id: string };
  inventory: { vehicles: string[]; uniforms: string[]; apartments: string[]; decor?: string[]; active_vehicle: string; active_uniform: string | null; accessories?: string[] };
  appearance?: AvatarAppearance;
  lastLocation?: { x: number; z: number; yaw: number };
  settings: { quality?: string; timeOfDay?: 'day' | 'dusk' | 'night'; music?: boolean; ambient?: boolean; voice?: boolean } & Record<string, unknown>;
}

export interface Profile {
  account: { id: string; username: string; status: string; created_at: string };
  resident: { resident_no: string; nickname: string; title_id: string; uniform_id: string | null; area_code: string; created_at: string };
  wallet: { balance: number };
  stamps: string[];
  quests: string[];
  alumni_checkins?: string[];
  discoveries?: string[];
  save: { revision: number; state: SaveState };
  best_scores: Record<string, number>;
}

export interface Meta {
  server_time: string; app_build: string; world_version: string; content_version: string;
  assets_base_url: string; flags: Record<string, boolean>;
  announcements: { id: string; title: string; body: string; starts_at: string; ends_at: string }[];
  economy_multiplier?: number;
  maintenance?: boolean;
}

export interface MailItem {
  id: string; title: string; body: string; coins: number; created_at: string;
  claimed: boolean; claimed_at?: string | null; reward?: number;
}

export interface WorldCommand {
  id: string; kind: 'fireworks' | 'banner' | string; message: string; duration_s: number; created_at?: string; expires_at?: string;
}

export interface LeagueTeam {
  rank: number; uniform_id: string; school_name: string; palette: string[]; points: number; members: number;
}
export interface LeaguePlayer {
  rank: number; resident_id: string; nickname: string; uniform_id: string; school_name: string; points: number;
}
export interface LeagueData {
  season: { id: string; name: string; starts_at: string; ends_at: string } | null;
  teams: LeagueTeam[];
  players: LeaguePlayer[];
  total_players: number;
  me: { rank: number; points: number; uniform_id: string; school_name: string; team_rank: number } | null;
}

export interface SocialFriend {
  id: string; nickname: string; resident_no: string; uniform_id: string; school_name: string;
  online: boolean; unread: number; last_message: string; last_message_at?: string | null;
}
export interface SocialRequest {
  id: string; created_at: string;
  from?: { id: string; nickname: string; resident_no: string };
  to?: { id: string; nickname: string; resident_no: string };
}
export interface SocialMessage {
  id: string; from_id: string; to_id: string; body: string; created_at: string; mine: boolean;
}
export interface SocialOverview {
  friends: SocialFriend[];
  incoming: SocialRequest[];
  outgoing: SocialRequest[];
  ride_invite: { id: string; created_at: string; expires_at: string; from: { id: string; nickname: string } } | null;
  active_ride: { id: string; role: 'driver' | 'passenger'; expires_at: string; partner: { id: string; nickname: string } } | null;
}

export interface PassCouponView {
  id: string; name: string; merchant: string; intro: string; reward: number;
  owned: boolean; claimed: boolean; source_pass?: string;
}
export interface TourismPassView {
  id: string; name: string; intro: string; price: number; owned: boolean; coupons: PassCouponView[];
}
export interface PassData { passes: TourismPassView[]; coupons: PassCouponView[] }

export interface SuburbanRouteView {
  id: string; name: string; destination: string; intro: string; eta: string; reward: number; visited: boolean;
  question: { prompt: string; options: string[] };
}
export interface CreatorSubmissionView {
  id: string; kind: 'route' | 'shop' | 'uniform' | string; title: string;
  payload: Record<string, unknown>; status?: string; review_note?: string; created_at: string;
  author?: { nickname: string; resident_no: string };
}

export interface DailyCommission {
  id: string; title: string; desc: string; progress: number; target: number;
  reward: number; completed: boolean; claimed: boolean;
}
export interface DailyData {
  day: string;
  checkin: { checked_in: boolean; streak: number; next_reward: number; total_days: number };
  commissions: DailyCommission[];
}
