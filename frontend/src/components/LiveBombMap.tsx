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

function circlePolygon(lat: number, lng: number, radiusM: number, steps = 48): GeoJSON.Feature<GeoJSON.Polygon> {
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
    properties: {},
    geometry: { type: "Polygon", coordinates: [coords] },
  };
}

function createPlayerEl(color: string, headingDeg: number, isSelf: boolean): HTMLDivElement {
  const size = isSelf ? 24 : 18;
  const el = document.createElement("div");
  el.className = "live-bomb-marker";
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.innerHTML = `<div style="position:relative;width:${size}px;height:${size}px;transform:rotate(${headingDeg}deg);">
    <div style="position:absolute;left:50%;top:50%;width:0;height:0;border-left:${isSelf ? 6 : 4}px solid transparent;border-right:${isSelf ? 6 : 4}px solid transparent;border-bottom:${isSelf ? 12 : 9}px solid ${color}66;transform:translate(-50%,-100%);"></div>
    <div style="position:absolute;left:50%;top:50%;width:${isSelf ? 9 : 7}px;height:${isSelf ? 9 : 7}px;border-radius:9999px;background:${color};border:1.5px solid #020617;transform:translate(-50%,-50%);box-shadow:0 0 8px ${color};"></div>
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
  const playerMarkersRef = useRef<Record<string, { marker: maplibregl.Marker; el: HTMLDivElement }>>({});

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
  const distDisplay = playerGeo
    ? Math.round(haversineM(playerGeo.lat, playerGeo.lng, anchorLat, anchorLng))
    : typeof me.distance_to_anchor_m === "number"
      ? Math.round(me.distance_to_anchor_m)
      : null;
  const outOfPlayZone = !isWeakGps && !isStaleGps && distDisplay !== null && distDisplay > mapRadiusM;

  // Initialize MapLibre GL JS once centered on [79.6283, 13.0846] (Periyapalaiyathu Amman).
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = new maplibregl.Map({
      container: el,
      style: DARK_STYLE_URL,
      center: [anchorLng, anchorLat],
      zoom: 17.5,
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
        data: { type: "FeatureCollection", features: [] },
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
          "line-width": ["get", "weight"],
        },
      });
    });

    mapRef.current = map;
    return () => {
      readyRef.current = false;
      siteMarkersRef.current.forEach(m => m.remove());
      siteMarkersRef.current = [];
      Object.values(playerMarkersRef.current).forEach(entry => entry.marker.remove());
      playerMarkersRef.current = {};
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update 150m outer boundary, 1.0m Site A/B rings, and Attacker/Rescuer spawn zones.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const syncZones = () => {
      const src = map.getSource("bomb-zones") as maplibregl.GeoJSONSource | undefined;
      const features: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
      const outerColor = outOfPlayZone ? "#f43f5e" : "#38bdf8";
      features.push({
        ...circlePolygon(anchorLat, anchorLng, mapRadiusM, 64),
        properties: { color: outerColor, weight: 1.5, fillOpacity: 0.05 },
      });

      const sitesList = bs.spots.length ? bs.spots : PUDHERI_BOMB_MAP.sites;
      for (const sp of sitesList) {
        if (typeof sp.lat !== "number" || typeof sp.lng !== "number") continue;
        const armed = bs.bomb_status === "planted" && bs.planted_spot === sp.id;
        features.push({
          ...circlePolygon(sp.lat, sp.lng, sp.radius_m || spotRadiusM, 24),
          properties: { color: armed ? "#f43f5e" : "#fbbf24", weight: 2, fillOpacity: armed ? 0.35 : 0.25 },
        });
      }

      const atk = bs.attacker_spawn ?? PUDHERI_BOMB_MAP.spawns.attackers;
      const rsc = bs.rescuer_spawn ?? PUDHERI_BOMB_MAP.spawns.rescuers;
      features.push({
        ...circlePolygon(atk.lat, atk.lng, bs.spawn_radius_m || 10, 32),
        properties: { color: "#f43f5e", weight: 1.2, fillOpacity: 0.14 },
      });
      features.push({
        ...circlePolygon(rsc.lat, rsc.lng, bs.spawn_radius_m || 10, 32),
        properties: { color: "#22d3ee", weight: 1.2, fillOpacity: 0.14 },
      });
      src?.setData({ type: "FeatureCollection", features });

      siteMarkersRef.current.forEach(m => m.remove());
      siteMarkersRef.current = [];
      for (const sp of sitesList) {
        if (typeof sp.lat !== "number" || typeof sp.lng !== "number") continue;
        const armed = bs.bomb_status === "planted" && bs.planted_spot === sp.id;
        siteMarkersRef.current.push(
          new maplibregl.Marker({ element: createSiteEl(sp.id, armed), anchor: "center" })
            .setLngLat([sp.lng, sp.lat])
            .addTo(map)
        );
      }
      siteMarkersRef.current.push(
        new maplibregl.Marker({ element: createSpawnEl("ATK", "#f43f5e"), anchor: "center" })
          .setLngLat([atk.lng, atk.lat])
          .addTo(map)
      );
      siteMarkersRef.current.push(
        new maplibregl.Marker({ element: createSpawnEl("RSC", "#22d3ee"), anchor: "center" })
          .setLngLat([rsc.lng, rsc.lat])
          .addTo(map)
      );
    };

    if (readyRef.current) syncZones();
    else map.once("load", syncZones);
  }, [anchorLat, anchorLng, mapRadiusM, spotRadiusM, bs.spots, bs.bomb_status, bs.planted_spot, bs.attacker_spawn, bs.rescuer_spawn, bs.spawn_radius_m, outOfPlayZone]);

  // Update live player blips + heading cones smoothly.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const seen = new Set<string>();
    const activePlayer = spectating && spectateTarget ? spectateTarget : me;
    const selfLat = !spectating && playerGeo ? playerGeo.lat : activePlayer.lat;
    const selfLng = !spectating && playerGeo ? playerGeo.lng : activePlayer.lng;

    const list: Array<{ id: string; lat: number; lng: number; color: string; heading: number; isSelf: boolean }> = [];
    if (typeof selfLat === "number" && typeof selfLng === "number" && Number.isFinite(selfLat) && Number.isFinite(selfLng)) {
      list.push({ id: activePlayer.id, lat: selfLat, lng: selfLng, color: "#34d399", heading: radarYaw, isSelf: true });
    }
    for (const pl of players) {
      if (pl.id === activePlayer.id || (!pl.online && !pl.is_bot) || pl.hp <= 0 || pl.alive === false) continue;
      if (typeof pl.lat !== "number" || typeof pl.lng !== "number" || !Number.isFinite(pl.lat) || !Number.isFinite(pl.lng)) continue;
      list.push({
        id: pl.id,
        lat: pl.lat,
        lng: pl.lng,
        color: pl.team === myTeam ? "#22d3ee" : "#f43f5e",
        heading: pl.latest_pose?.heading_deg ?? pl.yaw ?? 0,
        isSelf: false,
      });
    }

    for (const item of list) {
      seen.add(item.id);
      const existing = playerMarkersRef.current[item.id];
      if (existing) {
        existing.marker.setLngLat([item.lng, item.lat]);
        const inner = existing.el.firstElementChild as HTMLElement | null;
        if (inner) inner.style.transform = `rotate(${item.heading}deg)`;
      } else {
        const el = createPlayerEl(item.color, item.heading, item.isSelf);
        const marker = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([item.lng, item.lat])
          .addTo(map);
        playerMarkersRef.current[item.id] = { marker, el };
      }
    }

    for (const id of Object.keys(playerMarkersRef.current)) {
      if (!seen.has(id)) {
        playerMarkersRef.current[id].marker.remove();
        delete playerMarkersRef.current[id];
      }
    }
  }, [me, players, myTeam, playerGeo, radarYaw, spectating, spectateTarget]);

  const recenterAnchor = (e: React.PointerEvent) => {
    e.stopPropagation();
    mapRef.current?.flyTo({ center: [anchorLng, anchorLat], zoom: 17.5, essential: true });
  };

  const size = 122;
  return (
    <div
      className="pointer-events-auto fixed z-20 flex flex-col items-center gap-1"
      style={{
        left: "max(0.75rem, env(safe-area-inset-left))",
        top: "max(66px, calc(env(safe-area-inset-top) + 54px))",
      }}
    >
      <div
        className={`relative overflow-hidden rounded-full border-2 bg-slate-950 shadow-[0_6px_24px_rgba(2,6,23,0.75)] ${
          isWeakGps ? "border-amber-400/80" : outOfPlayZone ? "border-rose-500/85" : "border-slate-400/45"
        }`}
        style={{ width: size, height: size }}
      >
        <div ref={containerRef} className="h-full w-full" />
        <span className="pointer-events-none absolute left-1/2 top-1 z-[500] -translate-x-1/2 text-[7px] font-black text-slate-200 [text-shadow:0_1px_3px_#000]">
          N
        </span>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onPointerDown={recenterAnchor}
          className="rounded border border-white/20 bg-slate-950/85 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider text-cyan-200 backdrop-blur"
        >
          ANCHOR
        </button>
        <div
          className={`pointer-events-none whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[8px] font-black uppercase tracking-wider ring-1 ${
            isWeakGps
              ? "bg-amber-950/90 text-amber-200 ring-amber-400/70"
              : isStaleGps
                ? "bg-slate-950/90 text-slate-300 ring-slate-500/70"
                : outOfPlayZone
                  ? "bg-rose-950/90 text-rose-200 ring-rose-500/70"
                  : "bg-emerald-950/85 text-emerald-200 ring-emerald-500/50"
          }`}
        >
          {isWeakGps
            ? `WEAK GPS ±${accDisplay !== null ? Math.round(accDisplay) : "?"}m`
            : isStaleGps
              ? "STALE GPS"
              : `A:${distToA !== null ? `${distToA.toFixed(1)}m` : "--"} B:${distToB !== null ? `${distToB.toFixed(1)}m` : "--"} • ±${accDisplay !== null ? Math.round(accDisplay) : "?"}m`}
        </div>
      </div>
    </div>
  );
}
