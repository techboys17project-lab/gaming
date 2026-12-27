export type Color = "cyan" | "magenta" | "amber" | "lime";
export type Mode = "coop" | "pvp";
export type Weapon = "pistol" | "sniper" | "burst" | "plasma";
export const HEX: Record<Color, string> = { cyan: "#22d3ee", magenta: "#e879f9", amber: "#fbbf24", lime: "#a3e635" };
export type HitZone = "body" | "head";
export interface HitEvent {
  id: string;
  shooter_id: string;
  target_id: string;
  weapon: Weapon;
  zone: HitZone;
  points_delta: number;
  damage: number;
  target_hp: number;
  scores: Record<string, number>;
}
export interface Player { id: string; name: string; color: Color; hp: number; ammo: number; score: number; online: boolean; reloading: boolean; shield: boolean; yaw?: number; pitch?: number; ph?: number; }
export interface Drone { id: number; yaw: number; pitch: number; hp: number; ph: number; }
export interface State { code: string; state: "LOBBY" | "COUNTDOWN" | "PLAYING" | "RESULTS"; mode: Mode; now: number; left: number; wave: number; host: string; players: Player[]; drones: Drone[]; }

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
