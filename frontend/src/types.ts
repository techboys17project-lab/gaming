export type Color = "cyan" | "magenta" | "amber" | "lime";
export type Mode = "coop" | "pvp" | "arena" | "bomb";
export type Team = "attackers" | "rescuers" | "team1" | "team2" | "team3" | "team4";
export type ArenaTeam = "team1" | "team2" | "team3" | "team4";
export type Weapon = "pistol" | "rifle" | "sniper" | "burst" | "plasma";
export type BombPhase = "lobby" | "trial_staging" | "staging_failed" | "buy" | "live" | "round_over";
export type BombStatus = "unplanted" | "planted" | "defused" | "exploded";
export interface BombSpot {
  id: "A" | "B" | "C";
  name?: string;
  lat?: number;
  lng?: number;
  distance_m: number;
  angle_deg: number;
  x: number;
  y: number;
  z?: number;
  radius_m: number;
  radius?: number;
  on_road?: boolean;
}
export interface BombAnchor {
  lat: number;
  lng: number;
}
export interface BombState {
  started: boolean;
  combat_active?: boolean;
  map_id?: string;
  map_mode?: "uploaded_only" | "gps_anchored";
  round_number: number;
  phase: BombPhase;
  phase_ends_at: number;
  staging_ends_at?: number;
  staging_remaining_s?: number;
  spawn_radius_m?: number;
  trial_walk_target_m?: number;
  attacker_trial_complete?: boolean;
  rescuer_trial_complete?: boolean;
  attacker_spawn?: { lat: number; lng: number; x: number; y: number; radius_m: number };
  rescuer_spawn?: { lat: number; lng: number; x: number; y: number; radius_m: number };
  spawn_ready_all?: boolean;
  spawn_missing?: string[];
  bomb_status: BombStatus;
  plant_progress: number;
  defuse_progress: number;
  bomb_expires_at: number;
  wins: { attackers: number; rescuers: number };
  last_winner: Team | null;
  site_yaw: number;
  site_pitch: number;
  map_radius_m?: number;
  spot_radius_m?: number;
  radius_meters: number;
  scan_lock_radius_m?: number;
  preload_radius_m?: number;
  override_anchor?: boolean;
  anchor?: BombAnchor;
  spots: BombSpot[];
  planted_spot: "A" | "B" | "C" | null;
  carrier_id: string | null;
}
export interface LatestPose {
  lat: number;
  lng: number;
  accuracy_m: number | null;
  heading_deg: number;
  ts: number;
}
export const HEX: Record<Color, string> = { cyan: "#22d3ee", magenta: "#e879f9", amber: "#fbbf24", lime: "#a3e635" };
export type HitZone = "body" | "head";
export interface HitEvent {
  id: string;
  shooter_id: string;
  target_id: string;
  killer_id?: string | null;
  weapon: Weapon;
  zone: HitZone;
  distance_m?: number;
  shot_seq?: number;
  points_delta?: number;
  damage: number;
  hp_before?: number;
  hp_after?: number;
  target_hp: number;
  target_alive?: boolean;
  scores?: Record<string, number>;
}
export interface Player { id: string; name: string; color: Color; team?: Team; is_bot?: boolean; hp: number; alive?: boolean; killer_id?: string | null; ammo: number; score: number; coins?: number; online: boolean; reloading: boolean; shield: boolean; yaw?: number; pitch?: number; pos_x?: number; pos_y?: number; lat?: number | null; lng?: number | null; accuracy_m?: number | null; pose_updated_at?: number; latest_pose?: LatestPose | null; gps_stale?: boolean; distance_to_anchor_m?: number | null; in_scan_lock?: boolean; in_play_zone?: boolean; dist_to_spawn_m?: number | null; in_spawn?: boolean; trial_walked_m?: number; trial_target_m?: number; in_trial_zone?: boolean; trial_ready?: boolean; ready?: boolean; ph?: number; }
export interface Drone { id: number; yaw: number; pitch: number; hp: number; ph: number; }
export interface State { code: string; state: "LOBBY" | "COUNTDOWN" | "PLAYING" | "RESULTS"; mode: Mode; now: number; left: number; wave: number; host: string; players: Player[]; drones: Drone[]; bomb_state?: BombState; arena_started?: boolean; team_counts?: Record<string, number>; }

export type CrosshairStyle = "cross" | "dot" | "brackets";
export type CrosshairColor = "white" | "cyan" | "lime" | "team";
export type AdsMode = "toggle" | "hold";
export type ControlId = "fire" | "fireLeft" | "ads" | "reload";
export interface BtnPos { x: number; y: number; } // viewport % (0–100) center
export interface HudSettings {
  sensitivity: number;
  adsMode: AdsMode;
  leftFire: boolean;
  crosshairStyle: CrosshairStyle;
  crosshairColor: CrosshairColor;
  layout: Record<ControlId, BtnPos>;
}
