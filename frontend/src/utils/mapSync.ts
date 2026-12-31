export interface GeoCoord {
  lat: number;
  lng: number;
}

export interface PixelCoord {
  x: number;
  y: number;
}

export interface GroundControlPoint {
  gps: GeoCoord;
  pixel: PixelCoord; // Source image pixel coords (2000 x 1125)
}

export interface MapConfig {
  id: string;
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  anchorGPS: GeoCoord;
  anchorPixel: PixelCoord; // Center of Site A (periyapalaiyathu amman) inside source image
  metersPerPixel: number; // Derived from Site A <-> Site B distance (m / px)
  mapRotationRad: number; // Rotation angle aligning East/North with image axes
  radius_meters: number;
  scan_lock_radius_m: number;
  preload_radius_m: number;
  max_gps_accuracy_m: number;
}

const CALIBRATION_KEY = "warzone_pudheri_calibration_v1";
const METERS_PER_DEG_LAT = 111320;

export function gpsToLocalMeters(
  target: GeoCoord,
  anchor: GeoCoord = MAP_CONFIG.anchorGPS
): { east_m: number; north_m: number; distance_m: number } {
  const cosLat = Math.max(0.01, Math.cos((anchor.lat * Math.PI) / 180));
  const east_m = (target.lng - anchor.lng) * METERS_PER_DEG_LAT * cosLat;
  const north_m = (target.lat - anchor.lat) * METERS_PER_DEG_LAT;
  return {
    east_m,
    north_m,
    distance_m: Math.hypot(east_m, north_m),
  };
}

/**
 * 2-point Ground Control Point calibration helper.
 * Solves `metersPerPixel` and `mapRotationRad` from two real GPS/pixel pairs (e.g. Site A & Site B).
 */
export function computeCalibrationFromPins(
  gcpA: GroundControlPoint,
  gcpB: GroundControlPoint
): { metersPerPixel: number; mapRotationRad: number; anchorGPS: GeoCoord; anchorPixel: PixelCoord } {
  const enu = gpsToLocalMeters(gcpB.gps, gcpA.gps);
  const dpx = gcpB.pixel.x - gcpA.pixel.x;
  const dpy = -(gcpB.pixel.y - gcpA.pixel.y); // Invert Y so +up matches +North
  const pixelDist = Math.hypot(dpx, dpy);
  const metersPerPixel =
    pixelDist > 0.001 && enu.distance_m > 0.001 ? enu.distance_m / pixelDist : 0.0904;
  const geoAngle = Math.atan2(enu.north_m, enu.east_m);
  const imgAngle = Math.atan2(dpy, dpx);
  const mapRotationRad = imgAngle - geoAngle;
  return {
    metersPerPixel,
    mapRotationRad,
    anchorGPS: { ...gcpA.gps },
    anchorPixel: { ...gcpA.pixel },
  };
}

const DEFAULT_ANCHOR_GPS: GeoCoord = { lat: 13.0846, lng: 79.6283 };
const DEFAULT_SITE_A_PIXEL: PixelCoord = { x: 1094, y: 562 }; // periyapalaiyathu amman crosshair on 2000x1125 PNG
const DEFAULT_SITE_B_PIXEL: PixelCoord = { x: 804, y: 460 }; // Volleyball Ground crosshair on 2000x1125 PNG
const DEFAULT_SITE_B_GPS: GeoCoord = {
  lat: Number((DEFAULT_ANCHOR_GPS.lat + 14 / METERS_PER_DEG_LAT).toFixed(7)),
  lng: Number(
    (
      DEFAULT_ANCHOR_GPS.lng +
      -24 / (METERS_PER_DEG_LAT * Math.max(0.01, Math.cos((DEFAULT_ANCHOR_GPS.lat * Math.PI) / 180)))
    ).toFixed(7)
  ),
};

const defaultCal = computeCalibrationFromPins(
  { gps: DEFAULT_ANCHOR_GPS, pixel: DEFAULT_SITE_A_PIXEL },
  { gps: DEFAULT_SITE_B_GPS, pixel: DEFAULT_SITE_B_PIXEL }
);

export const MAP_CONFIG: MapConfig = {
  id: "pudheri_periyapalaiyathu_30m",
  imageUrl: "/assets/pudheri-bomb-map.png",
  imageWidth: 2000,
  imageHeight: 1125,
  anchorGPS: defaultCal.anchorGPS,
  anchorPixel: defaultCal.anchorPixel,
  metersPerPixel: defaultCal.metersPerPixel,
  mapRotationRad: defaultCal.mapRotationRad,
  radius_meters: 30,
  scan_lock_radius_m: 55,
  preload_radius_m: 150,
  max_gps_accuracy_m: 35,
};

export interface CalibrationOverride {
  metersPerPixel: number;
  mapRotationRad: number;
  anchorPixel?: PixelCoord;
  anchorGPS?: GeoCoord;
}

export function loadMapCalibration(): CalibrationOverride | null {
  try {
    const raw = localStorage.getItem(CALIBRATION_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (
      typeof data?.metersPerPixel === "number" &&
      Number.isFinite(data.metersPerPixel) &&
      data.metersPerPixel > 0 &&
      typeof data?.mapRotationRad === "number" &&
      Number.isFinite(data.mapRotationRad)
    ) {
      return data as CalibrationOverride;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveMapCalibration(cal: CalibrationOverride | null) {
  try {
    if (!cal) localStorage.removeItem(CALIBRATION_KEY);
    else localStorage.setItem(CALIBRATION_KEY, JSON.stringify(cal));
  } catch {
    /* storage unavailable */
  }
}

export function getActiveMapConfig(override?: CalibrationOverride | null): MapConfig {
  const cal = override === undefined ? loadMapCalibration() : override;
  if (!cal) return MAP_CONFIG;
  return {
    ...MAP_CONFIG,
    metersPerPixel: cal.metersPerPixel,
    mapRotationRad: cal.mapRotationRad,
    ...(cal.anchorPixel ? { anchorPixel: cal.anchorPixel } : {}),
    ...(cal.anchorGPS ? { anchorGPS: cal.anchorGPS } : {}),
  };
}

/**
 * Converts local ENU meters (East, North) into canvas pixel coordinates.
 * Applies scale (`metersPerPixel`), rotation matrix (`mapRotationRad`), inverted Y for canvas,
 * and optional `canvasWidth` / `canvasHeight` scaling relative to the source image.
 */
export function localMetersToPixel(
  east_m: number,
  north_m: number,
  opts?: {
    canvasWidth?: number;
    canvasHeight?: number;
    config?: MapConfig;
  }
): PixelCoord {
  const cfg = opts?.config ?? getActiveMapConfig();
  const invScale = 1 / Math.max(1e-6, cfg.metersPerPixel);
  const ux = east_m * invScale;
  const uy = north_m * invScale;
  const c = Math.cos(cfg.mapRotationRad);
  const s = Math.sin(cfg.mapRotationRad);
  const rotX = ux * c - uy * s;
  const rotY = ux * s + uy * c;
  // Invert Y because canvas pixel +Y goes downward while ENU +North goes upward.
  const imgX = cfg.anchorPixel.x + rotX;
  const imgY = cfg.anchorPixel.y - rotY;
  if (opts?.canvasWidth && opts?.canvasHeight) {
    return {
      x: (imgX / cfg.imageWidth) * opts.canvasWidth,
      y: (imgY / cfg.imageHeight) * opts.canvasHeight,
    };
  }
  return { x: imgX, y: imgY };
}

/**
 * Full GPS -> local ENU meters -> canvas pixel pipeline.
 */
export function getPlayerMapPixel(
  playerGPS: GeoCoord,
  opts?: {
    canvasWidth?: number;
    canvasHeight?: number;
    config?: MapConfig;
  }
): PixelCoord {
  const cfg = opts?.config ?? getActiveMapConfig();
  const enu = gpsToLocalMeters(playerGPS, cfg.anchorGPS);
  return localMetersToPixel(enu.east_m, enu.north_m, { ...opts, config: cfg });
}
