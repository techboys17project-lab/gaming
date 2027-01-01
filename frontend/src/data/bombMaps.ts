export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface BombMapSite {
  id: "A" | "B";
  name: string;
  lat: number;
  lng: number;
  x: number; // East meters relative to anchor
  y: number; // South meters relative to anchor (-north)
  radius_m: number;
}

export type BombMapMode = "uploaded_only" | "gps_anchored";

export interface BombMapPack {
  id: string;
  mapMode: BombMapMode;
  name: string;
  locationLabel: string;
  imageUrl: string;
  anchor: GeoPoint;
  radius_meters: number;
  scan_lock_radius_m: number;
  preload_radius_m: number;
  sites: BombMapSite[];
  spawns: {
    attackers: GeoPoint & { label: string; x: number; y: number };
    rescuers: GeoPoint & { label: string; x: number; y: number };
  };
}

const METERS_PER_DEG_LAT = 111320;

export function latLngToEnuMeters(
  lat: number,
  lng: number,
  anchor: GeoPoint
): { east_m: number; north_m: number; x: number; y: number; distance_m: number } {
  const cosLat = Math.max(0.01, Math.cos((anchor.lat * Math.PI) / 180));
  const east_m = (lng - anchor.lng) * METERS_PER_DEG_LAT * cosLat;
  const north_m = (lat - anchor.lat) * METERS_PER_DEG_LAT;
  const x = east_m;
  const y = -north_m;
  return {
    east_m,
    north_m,
    x,
    y,
    distance_m: Math.hypot(east_m, north_m),
  };
}

export function enuMetersToLatLng(east_m: number, north_m: number, anchor: GeoPoint): GeoPoint {
  const cosLat = Math.max(0.01, Math.cos((anchor.lat * Math.PI) / 180));
  return {
    lat: Number((anchor.lat + north_m / METERS_PER_DEG_LAT).toFixed(7)),
    lng: Number((anchor.lng + east_m / (METERS_PER_DEG_LAT * cosLat)).toFixed(7)),
  };
}

export function latLngToEnu(
  lat: number,
  lng: number,
  anchor: GeoPoint
): { east_m: number; north_m: number; x: number; y: number; distance_m: number } {
  return latLngToEnuMeters(lat, lng, anchor);
}

export interface RawGpsPose {
  east_m: number;
  north_m: number;
  x: number;
  y: number;
  accuracy_m: number | null;
}

/**
 * Smooths raw ENU GPS fixes with accuracy gating, deadband jitter filter, and EMA.
 * - Ignores wildly inaccurate fixes (> maxAccuracyM) once a valid pose exists.
 * - Applies deadband (< deadbandM) so stationary GPS drift does not wiggle the marker.
 * - Blends valid moves via exponential moving average (alpha).
 */
export function smoothPose(
  prev: { x: number; y: number } | null,
  next: RawGpsPose,
  opts: { maxAccuracyM?: number; deadbandM?: number; alpha?: number } = {}
): { x: number; y: number; accepted: boolean } {
  const maxAccuracyM = opts.maxAccuracyM ?? 35;
  const deadbandM = opts.deadbandM ?? 1.0;
  const alpha = opts.alpha ?? 0.35;
  if (!prev) {
    return { x: next.x, y: next.y, accepted: true };
  }
  if (typeof next.accuracy_m === "number" && Number.isFinite(next.accuracy_m) && next.accuracy_m > maxAccuracyM) {
    return { x: prev.x, y: prev.y, accepted: false };
  }
  const dist = Math.hypot(next.x - prev.x, next.y - prev.y);
  if (dist < deadbandM) {
    return { x: prev.x, y: prev.y, accepted: false };
  }
  const dynAlpha =
    typeof next.accuracy_m === "number" && next.accuracy_m > 12 ? Math.min(alpha, 0.2) : alpha;
  return {
    x: prev.x + (next.x - prev.x) * dynAlpha,
    y: prev.y + (next.y - prev.y) * dynAlpha,
    accepted: true,
  };
}

export function enuToRadarPx(
  x_m: number,
  y_m: number,
  preloadRadiusM: number,
  halfPx: number,
  drawRadiusPx: number
): { px: number; py: number; clamped: boolean } {
  return projectToRadarPx(x_m, y_m, preloadRadiusM, halfPx, drawRadiusPx);
}

export function projectToRadarPx(
  x_m: number,
  y_m: number,
  maxRadiusM: number,
  halfPx: number,
  drawRadiusPx: number
): { px: number; py: number; clamped: boolean } {
  const dist = Math.hypot(x_m, y_m);
  const clamped = dist > maxRadiusM && maxRadiusM > 0;
  const scale = clamped ? maxRadiusM / dist : 1;
  const nx = (x_m * scale) / Math.max(1, maxRadiusM);
  const ny = (y_m * scale) / Math.max(1, maxRadiusM);
  return {
    px: halfPx + nx * drawRadiusPx,
    py: halfPx + ny * drawRadiusPx,
    clamped,
  };
}

import { gpsToLocalMeters, MAP_CONFIG } from "../utils/mapSync";
export {
  computeCalibrationFromPins,
  getActiveMapConfig,
  getPlayerMapPixel,
  gpsToLocalMeters,
  localMetersToPixel,
  MAP_CONFIG,
} from "../utils/mapSync";

const PUDHERI_ANCHOR: GeoPoint = { ...MAP_CONFIG.anchorGPS };
const SITE_B_LL = enuMetersToLatLng(-24, 14, PUDHERI_ANCHOR);
const ATTACKER_SPAWN_LL = enuMetersToLatLng(10, 48, PUDHERI_ANCHOR);
const RESCUER_SPAWN_LL = enuMetersToLatLng(-18, -2, PUDHERI_ANCHOR);

export function enuFromAnchor(target: GeoPoint, anchor: GeoPoint = MAP_CONFIG.anchorGPS) {
  return gpsToLocalMeters(target, anchor);
}

export const PUDHERI_BOMB_MAP: BombMapPack = {
  id: "pudheri_periyapalaiyathu_30m",
  mapMode: "gps_anchored",
  name: "OPERATION PUDHERI",
  locationLabel: "periyapalaiyathu amman, Pudheri (13.0846° N, 79.6283° E)",
  imageUrl: "/assets/pudheri-bomb-map.png",
  anchor: PUDHERI_ANCHOR,
  radius_meters: 150,
  scan_lock_radius_m: 150,
  preload_radius_m: 150,
  sites: [
    {
      id: "A",
      name: "periyapalaiyathu amman",
      lat: PUDHERI_ANCHOR.lat,
      lng: PUDHERI_ANCHOR.lng,
      x: 0,
      y: 0,
      radius_m: 1.0,
    },
    {
      id: "B",
      name: "Volleyball Ground",
      lat: SITE_B_LL.lat,
      lng: SITE_B_LL.lng,
      x: -24,
      y: -14,
      radius_m: 1.0,
    },
  ],
  spawns: {
    attackers: {
      label: "Attacker Squad",
      lat: ATTACKER_SPAWN_LL.lat,
      lng: ATTACKER_SPAWN_LL.lng,
      x: 10,
      y: -48,
    },
    rescuers: {
      label: "Rescuer Squad",
      lat: RESCUER_SPAWN_LL.lat,
      lng: RESCUER_SPAWN_LL.lng,
      x: -18,
      y: 2,
    },
  },
};

export const BOMB_MAPS: Record<string, BombMapPack> = {
  [PUDHERI_BOMB_MAP.id]: PUDHERI_BOMB_MAP,
};
