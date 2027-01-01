import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { PUDHERI_BOMB_MAP } from "../data/bombMaps";
import { BombState, Player, Team } from "../types";

interface Props {
  bs: BombState;
  me: Player;
  players: Player[];
  myTeam: Team;
  playerGeo?: { lat: number; lng: number } | null;
  gpsStatus?: { acc: number | null; weak: boolean; stale: boolean };
  radarYaw: number;
  spectating: boolean;
  spectateTarget: Player | null;
}

const DEFAULT_ANCHOR: { lat: number; lng: number } = { lat: 13.0846, lng: 79.6283 };
const DARK_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";

function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function circlePolygon(
  lat: number,
  lng: number,
  radiusM: number,
  kind: string,
  color: string,
  fillOpacity: number,
  steps = 48
): GeoJSON.Feature<GeoJSON.Polygon> {
  const coords: [number, number][] = [];
  const cosLat = Math.max(0.01, Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const dLat = (Math.sin(theta) * radiusM) / 111320;
    const dLng = (Math.cos(theta) * radiusM) / (111320 * cosLat);
    coords.push([lng + dLng, lat + dLat]);
  }
  return {
    type: "Feature",
    properties: { kind, color, fillOpacity },
    geometry: { type: "Polygon", coordinates: [coords] },
  };
}

function createSelfArrowEl(color: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "live-bomb-marker";
  el.style.width = "26px";
  el.style.height = "26px";
  el.innerHTML = `<div style="position:relative;width:26px;height:26px;">
    <div style="position:absolute;left:50%;top:50%;width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-bottom:13px solid ${color}88;transform:translate(-50%,-100%);"></div>
    <div style="position:absolute;left:50%;top:50%;width:10px;height:10px;border-radius:9999px;background:${color};border:1.5px solid #020617;transform:translate(-50%,-50%);box-shadow:0 0 8px ${color};"></div>
  </div>`;
  return el;
}

function createSiteEl(label: string, armed: boolean): HTMLDivElement {
  const bg = armed ? "rgba(244,63,94,0.92)" : "rgba(2,6,23,0.86)";
  const border = armed ? "#f43f5e" : "#fbbf24";
  const content = armed
    ? `<img src="/assets/bomb.png" alt="${label}" style="width:12px;height:12px;object-fit:contain;" />`
    : `<span style="color:#fff;font:900 8.5px system-ui;line-height:1;">${label}</span>`;
  const el = document.createElement("div");
  el.className = "live-bomb-marker";
  el.style.width = "24px";
  el.style.height = "24px";
  el.innerHTML = `<div style="position:relative;width:24px;height:24px;display:grid;place-items:center;">
    <div style="position:absolute;inset:0;border:1px dashed ${border};border-radius:9999px;opacity:.92;"></div>
    <div style="position:absolute;left:50%;top:0;width:1px;height:4px;background:${border};transform:translateX(-50%);"></div>
    <div style="position:absolute;left:50%;bottom:0;width:1px;height:4px;background:${border};transform:translateX(-50%);"></div>
    <div style="position:absolute;top:50%;left:0;height:1px;width:4px;background:${border};transform:translateY(-50%);"></div>
    <div style="position:absolute;top:50%;right:0;height:1px;width:4px;background:${border};transform:translateY(-50%);"></div>
    <div style="width:14px;height:14px;border-radius:9999px;background:${bg};border:1.5px solid ${border};display:grid;place-items:center;box-shadow:0 0 8px ${border}88;">${content}</div>
  </div>`;
  return el;
}

function createSpawnEl(label: string, color: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "live-bomb-marker";
  el.innerHTML = `<div style="font:900 7px system-ui;color:${color};background:rgba(2,6,23,0.84);border:1px solid ${color};border-radius:4px;padding:1px 3px;text-align:center;letter-spacing:.06em;">${label}</div>`;
  return el;
}

export default function LiveBombMap({
  bs,
  me,
  players,
  myTeam,
  playerGeo,
  gpsStatus,
  radarYaw,
  spectating,
  spectateTarget,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const readyRef = useRef(false);
  const siteMarkersRef = useRef<maplibregl.Marker[]>([]);
  const selfMarkerRef = useRef<maplibregl.Marker | null>(null);
  const selfColorRef = useRef<string>("");

  const anchorLat = bs.anchor?.lat ?? DEFAULT_ANCHOR.lat;
  const anchorLng = bs.anchor?.lng ?? DEFAULT_ANCHOR.lng;
  const mapRadiusM = bs.map_radius_m || bs.preload_radius_m || 150;
  const spotRadiusM = bs.spot_radius_m || 1.0;

  const isWeakGps = Boolean(gpsStatus?.weak || (typeof me.accuracy_m === "number" && me.accuracy_m > 35));
  const isStaleGps = Boolean(gpsStatus?.stale || me.gps_stale);
  const accDisplay = gpsStatus?.acc ?? me.accuracy_m ?? null;
  const activeSites = bs.spots.length ? bs.spots : PUDHERI_BOMB_MAP.sites;
  const siteA = activeSites.find(s => s.id === "A");
  const siteB = activeSites.find(s => s.id === "B");
  const distToA =
    playerGeo && siteA && typeof siteA.lat === "number" && typeof siteA.lng === "number"
      ? haversineM(playerGeo.lat, playerGeo.lng, siteA.lat, siteA.lng)
      : null;
  const distToB =
    playerGeo && siteB && typeof siteB.lat === "number" && typeof siteB.lng === "number"
      ? haversineM(playerGeo.lat, playerGeo.lng, siteB.lat, siteB.lng)
      : null;

  const buildZonesGeoJson = (): GeoJSON.FeatureCollection<GeoJSON.Polygon> => {
    const features: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
    // 150m outer boundary circle
    features.push(circlePolygon(anchorLat, anchorLng, mapRadiusM, "boundary", "#94a3b8", 0.08, 64));
    // Team spawn zones (10m)
    const atkSpawn = bs.attacker_spawn ?? { ...PUDHERI_BOMB_MAP.spawns.attackers, radius_m: 10 };
    const rscSpawn = bs.rescuer_spawn ?? { ...PUDHERI_BOMB_MAP.spawns.rescuers, radius_m: 10 };
    features.push(circlePolygon(atkSpawn.lat, atkSpawn.lng, atkSpawn.radius_m || 10, "spawn-atk", "#fb7185", 0.16));
    features.push(circlePolygon(rscSpawn.lat, rscSpawn.lng, rscSpawn.radius_m || 10, "spawn-rsc", "#22d3ee", 0.16));
    // 1.0m Site A & B circles
    for (const site of activeSites) {
      if (typeof site.lat !== "number" || typeof site.lng !== "number") continue;
      const armed = bs.bomb_status === "planted" && bs.planted_spot === site.id;
      const r = typeof site.radius_m === "number" ? site.radius_m : spotRadiusM;
      features.push(circlePolygon(site.lat, site.lng, r, `site-${site.id}`, armed ? "#f43f5e" : "#fbbf24", armed ? 0.35 : 0.25, 32));
    }
    return { type: "FeatureCollection", features };
  };

  const buildRemotePlayersGeoJson = (): GeoJSON.FeatureCollection<GeoJSON.Point> => {
    const features: GeoJSON.Feature<GeoJSON.Point>[] = [];
    for (const pl of players) {
      if (pl.alive === false || pl.id === me.id) continue;
      if (typeof pl.lat !== "number" || typeof pl.lng !== "number" || !Number.isFinite(pl.lat) || !Number.isFinite(pl.lng)) continue;
      const isAttacker = (pl.team ?? "attackers") === "attackers";
      const isWatched = spectating && spectateTarget?.id === pl.id;
      const color = isWatched ? "#a3e635" : isAttacker ? "#f43f5e" : "#22d3ee";
      features.push({
        type: "Feature",
        properties: {
          id: pl.id,
          team: pl.team ?? "attackers",
          color,
          watched: isWatched,
          radius: isWatched ? 6 : 4.5,
        },
        geometry: { type: "Point", coordinates: [pl.lng, pl.lat] },
      });
    }
    return { type: "FeatureCollection", features };
  };

  // Initialize MapLibre GL JS once centered on [lng, lat] = [79.6283, 13.0846].
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: DARK_STYLE_URL,
      center: [anchorLng, anchorLat],
      zoom: 16.5,
      minZoom: 14,
      maxZoom: 21,
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
    });

    map.on("load", () => {
      readyRef.current = true;
      map.addSource("bomb-zones", {
        type: "geojson",
        data: buildZonesGeoJson(),
      });
      map.addLayer({
        id: "bomb-zones-fill",
        type: "fill",
        source: "bomb-zones",
        paint: {
          "fill-color": ["get", "color"],
          "fill-opacity": ["get", "fillOpacity"],
        },
      });
      map.addLayer({
        id: "bomb-zones-line",
        type: "line",
        source: "bomb-zones",
        paint: {
          "line-color": ["get", "color"],
          "line-width": 1.6,
          "line-opacity": 0.9,
        },
      });

      // Remote players GeoJSON source + circle layer (team-colored: Attackers vs Rescuers).
      map.addSource("players", {
        type: "geojson",
        data: buildRemotePlayersGeoJson(),
      });
      map.addLayer({
        id: "players-dots",
        type: "circle",
        source: "players",
        paint: {
          "circle-radius": ["get", "radius"],
          "circle-color": ["get", "color"],
          "circle-stroke-width": 1.5,
          "circle-stroke-color": "#020617",
        },
      });
    });

    mapRef.current = map;
    const timer = window.setTimeout(() => map.resize(), 180);
    return () => {
      window.clearTimeout(timer);
      readyRef.current = false;
      siteMarkersRef.current.forEach(m => m.remove());
      siteMarkersRef.current = [];
      selfMarkerRef.current?.remove();
      selfMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update GeoJSON zone rings + Site A/B & spawn markers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (readyRef.current) {
      const src = map.getSource("bomb-zones") as maplibregl.GeoJSONSource | undefined;
      src?.setData(buildZonesGeoJson());
    }

    siteMarkersRef.current.forEach(m => m.remove());
    siteMarkersRef.current = [];

    const atkSpawn = bs.attacker_spawn ?? { ...PUDHERI_BOMB_MAP.spawns.attackers, radius_m: 10 };
    const rscSpawn = bs.rescuer_spawn ?? { ...PUDHERI_BOMB_MAP.spawns.rescuers, radius_m: 10 };
    siteMarkersRef.current.push(
      new maplibregl.Marker({ element: createSpawnEl("ATK", "#fb7185"), anchor: "center" })
        .setLngLat([atkSpawn.lng, atkSpawn.lat])
        .addTo(map),
      new maplibregl.Marker({ element: createSpawnEl("RSC", "#22d3ee"), anchor: "center" })
        .setLngLat([rscSpawn.lng, rscSpawn.lat])
        .addTo(map)
    );

    for (const site of activeSites) {
      if (typeof site.lat !== "number" || typeof site.lng !== "number") continue;
      const armed = bs.bomb_status === "planted" && bs.planted_spot === site.id;
      siteMarkersRef.current.push(
        new maplibregl.Marker({ element: createSiteEl(site.id, armed), anchor: "center" })
          .setLngLat([site.lng, site.lat])
          .addTo(map)
      );
    }
  }, [anchorLat, anchorLng, mapRadiusM, spotRadiusM, bs.spots, bs.bomb_status, bs.planted_spot, bs.attacker_spawn, bs.rescuer_spawn]);

  // Update remote players GeoJSON source via setData.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const src = map.getSource("players") as maplibregl.GeoJSONSource | undefined;
    src?.setData(buildRemotePlayersGeoJson());
  }, [players, me.id, spectating, spectateTarget?.id]);

  // Update local player custom rotated HTML arrow marker (rotationAlignment: "map").
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const lat = playerGeo ? playerGeo.lat : me.lat;
    const lng = playerGeo ? playerGeo.lng : me.lng;
    if (me.alive === false || typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      selfMarkerRef.current?.remove();
      selfMarkerRef.current = null;
      return;
    }
    const color = myTeam === "attackers" ? "#fb7185" : "#22d3ee";
    if (!selfMarkerRef.current || selfColorRef.current !== color) {
      selfMarkerRef.current?.remove();
      selfColorRef.current = color;
      selfMarkerRef.current = new maplibregl.Marker({
        element: createSelfArrowEl(color),
        anchor: "center",
        rotationAlignment: "map",
      })
        .setLngLat([lng, lat])
        .setRotation(radarYaw)
        .addTo(map);
    } else {
      selfMarkerRef.current.setLngLat([lng, lat]);
      selfMarkerRef.current.setRotation(radarYaw);
    }
  }, [playerGeo, me.lat, me.lng, me.alive, myTeam, radarYaw]);

  const handleRecenter = () => {
    mapRef.current?.flyTo({ center: [anchorLng, anchorLat], zoom: 16.5, essential: true });
  };

  return (
    <div className="relative h-36 w-36 overflow-hidden rounded-xl border border-white/20 bg-slate-950/90 shadow-lg backdrop-blur">
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute left-1.5 top-1 z-10 flex items-center gap-1 rounded bg-slate-950/80 px-1.5 py-0.5 text-[7px] font-black tracking-wider text-white/80">
        <span>N</span>
        <span className="text-white/40">•</span>
        <span>{Math.round(mapRadiusM)}M</span>
      </div>
      <button
        type="button"
        onClick={handleRecenter}
        className="pointer-events-auto absolute right-1 top-1 z-10 rounded border border-white/15 bg-slate-950/80 px-1.5 py-0.5 text-[7px] font-black tracking-wider text-cyan-300 hover:bg-slate-900"
      >
        ANCHOR
      </button>
      <div className="pointer-events-none absolute inset-x-1 bottom-1 z-10 flex flex-col gap-0.5">
        {(isWeakGps || isStaleGps) && (
          <div className="rounded border border-rose-400/40 bg-rose-950/90 px-1.5 py-0.5 text-center text-[7px] font-black tracking-wider text-rose-200">
            {isWeakGps ? "WEAK_GPS" : "STALE_GPS"}{accDisplay !== null ? ` ±${Math.round(accDisplay)}M` : ""}
          </div>
        )}
        <div className="flex items-center justify-between rounded bg-slate-950/85 px-1.5 py-0.5 text-[6.5px] font-bold tracking-wider text-white/85">
          <span className="text-amber-300">
            A:{distToA !== null ? `${distToA.toFixed(1)}m` : "--"}
          </span>
          <span className="text-amber-300">
            B:{distToB !== null ? `${distToB.toFixed(1)}m` : "--"}
          </span>
          <span className="text-white/60">
            {accDisplay !== null ? `±${Math.round(accDisplay)}m` : "±--"}
          </span>
        </div>
      </div>
    </div>
  );
}
