import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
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

const DEFAULT_ANCHOR: [number, number] = [13.0846, 79.6283];

function playerDotIcon(color: string, headingDeg: number, isSelf: boolean) {
  const size = isSelf ? 24 : 18;
  const half = size / 2;
  return L.divIcon({
    className: "live-bomb-marker",
    iconSize: [size, size],
    iconAnchor: [half, half],
    html: `<div style="position:relative;width:${size}px;height:${size}px;transform:rotate(${headingDeg}deg);">
      <div style="position:absolute;left:50%;top:50%;width:0;height:0;border-left:${isSelf ? 6 : 4}px solid transparent;border-right:${isSelf ? 6 : 4}px solid transparent;border-bottom:${isSelf ? 12 : 9}px solid ${color}66;transform:translate(-50%,-100%);"></div>
      <div style="position:absolute;left:50%;top:50%;width:${isSelf ? 9 : 7}px;height:${isSelf ? 9 : 7}px;border-radius:9999px;background:${color};border:1.5px solid #020617;transform:translate(-50%,-50%);box-shadow:0 0 8px ${color};"></div>
    </div>`,
  });
}

function sitePinIcon(label: string, armed: boolean) {
  const bg = armed ? "rgba(244,63,94,0.9)" : "rgba(2,6,23,0.88)";
  const border = armed ? "#f43f5e" : "#fbbf24";
  const content = armed
    ? `<img src="/assets/bomb.png" alt="${label}" style="width:12px;height:12px;object-fit:contain;" />`
    : `<span style="color:#fff;font:900 9px system-ui;">${label}</span>`;
  return L.divIcon({
    className: "live-bomb-marker",
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    html: `<div style="width:18px;height:18px;border-radius:9999px;background:${bg};border:1.5px solid ${border};display:grid;place-items:center;box-shadow:0 0 8px ${border}88;">${content}</div>`,
  });
}

function spawnIcon(label: string, color: string) {
  return L.divIcon({
    className: "live-bomb-marker",
    iconSize: [28, 14],
    iconAnchor: [14, 7],
    html: `<div style="font:900 7px system-ui;color:${color};background:rgba(2,6,23,0.82);border:1px solid ${color};border-radius:4px;padding:1px 3px;text-align:center;letter-spacing:.06em;">${label}</div>`,
  });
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
  const mapRef = useRef<L.Map | null>(null);
  const ringsRef = useRef<L.LayerGroup | null>(null);
  const sitesRef = useRef<L.LayerGroup | null>(null);
  const playerMarkersRef = useRef<Record<string, L.Marker>>({});

  const anchorLat = bs.anchor?.lat ?? DEFAULT_ANCHOR[0];
  const anchorLng = bs.anchor?.lng ?? DEFAULT_ANCHOR[1];
  const radiusM = bs.radius_meters || 30;
  const scanLockM = bs.scan_lock_radius_m || 55;
  const preloadM = bs.preload_radius_m || 150;

  const isWeakGps = Boolean(gpsStatus?.weak || (typeof me.accuracy_m === "number" && me.accuracy_m > 35));
  const isStaleGps = Boolean(gpsStatus?.stale || me.gps_stale);
  const accDisplay = gpsStatus?.acc ?? me.accuracy_m ?? null;
  const distDisplay =
    playerGeo && Number.isFinite(playerGeo.lat) && Number.isFinite(playerGeo.lng)
      ? Math.round(L.latLng(playerGeo.lat, playerGeo.lng).distanceTo(L.latLng(anchorLat, anchorLng)))
      : typeof me.distance_to_anchor_m === "number"
        ? Math.round(me.distance_to_anchor_m)
        : null;
  const outOfPlayZone = !isWeakGps && !isStaleGps && distDisplay !== null && distDisplay > radiusM;

  // Initialize Leaflet map once centered on authoritative anchor [13.0846, 79.6283].
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [anchorLat, anchorLng],
      zoom: 18,
      minZoom: 15,
      maxZoom: 20,
      zoomControl: false,
      attributionControl: false,
      dragging: true,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 20,
      maxNativeZoom: 19,
      crossOrigin: true,
    }).addTo(map);

    ringsRef.current = L.layerGroup().addTo(map);
    sitesRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      ringsRef.current = null;
      sitesRef.current = null;
      playerMarkersRef.current = {};
    };
  }, []);

  // Draw/update 30m, 55m, 150m L.circle rings + A/B sites + Attacker/Rescuer spawns.
  useEffect(() => {
    const map = mapRef.current;
    const rings = ringsRef.current;
    const sitesGroup = sitesRef.current;
    if (!map || !rings || !sitesGroup) return;

    rings.clearLayers();
    sitesGroup.clearLayers();

    const center: L.LatLngExpression = [anchorLat, anchorLng];
    L.circle(center, { radius: preloadM, color: "#94a3b8", weight: 1, dashArray: "3 3", fillOpacity: 0.03 }).addTo(rings);
    L.circle(center, { radius: scanLockM, color: "#38bdf8", weight: 1.2, fillOpacity: 0.06 }).addTo(rings);
    L.circle(center, {
      radius: radiusM,
      color: outOfPlayZone ? "#f43f5e" : "#fbbf24",
      weight: 1.6,
      fillColor: outOfPlayZone ? "#f43f5e" : "#fbbf24",
      fillOpacity: 0.09,
    }).addTo(rings);

    const activeSites = bs.spots.length ? bs.spots : PUDHERI_BOMB_MAP.sites;
    for (const sp of activeSites) {
      if (typeof sp.lat !== "number" || typeof sp.lng !== "number") continue;
      const armed = bs.bomb_status === "planted" && bs.planted_spot === sp.id;
      L.marker([sp.lat, sp.lng], { icon: sitePinIcon(sp.id, armed), interactive: false }).addTo(sitesGroup);
    }

    const atk = bs.attacker_spawn ?? PUDHERI_BOMB_MAP.spawns.attackers;
    const rsc = bs.rescuer_spawn ?? PUDHERI_BOMB_MAP.spawns.rescuers;
    L.circle([atk.lat, atk.lng], { radius: bs.spawn_radius_m || 10, color: "#f43f5e", weight: 1.1, fillOpacity: 0.14 }).addTo(rings);
    L.marker([atk.lat, atk.lng], { icon: spawnIcon("ATK", "#f43f5e"), interactive: false }).addTo(sitesGroup);
    L.circle([rsc.lat, rsc.lng], { radius: bs.spawn_radius_m || 10, color: "#22d3ee", weight: 1.1, fillOpacity: 0.14 }).addTo(rings);
    L.marker([rsc.lat, rsc.lng], { icon: spawnIcon("RSC", "#22d3ee"), interactive: false }).addTo(sitesGroup);
  }, [anchorLat, anchorLng, radiusM, scanLockM, preloadM, bs.spots, bs.bomb_status, bs.planted_spot, bs.attacker_spawn, bs.rescuer_spawn, bs.spawn_radius_m, outOfPlayZone]);

  // Smoothly update live player markers via setLatLng.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const seen = new Set<string>();
    const activePlayer = spectating && spectateTarget ? spectateTarget : me;
    const selfLat =
      !spectating && playerGeo ? playerGeo.lat : activePlayer.lat;
    const selfLng =
      !spectating && playerGeo ? playerGeo.lng : activePlayer.lng;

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
      const icon = playerDotIcon(item.color, item.heading, item.isSelf);
      if (existing) {
        existing.setLatLng([item.lat, item.lng]);
        existing.setIcon(icon);
      } else {
        playerMarkersRef.current[item.id] = L.marker([item.lat, item.lng], { icon, interactive: false }).addTo(map);
      }
    }

    for (const id of Object.keys(playerMarkersRef.current)) {
      if (!seen.has(id)) {
        map.removeLayer(playerMarkersRef.current[id]);
        delete playerMarkersRef.current[id];
      }
    }
  }, [me, players, myTeam, playerGeo, radarYaw, spectating, spectateTarget]);

  const recenterAnchor = (e: React.PointerEvent) => {
    e.stopPropagation();
    mapRef.current?.setView([anchorLat, anchorLng], 18, { animate: true });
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
        <div ref={containerRef} className="live-bomb-leaflet h-full w-full" />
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
              : `${distDisplay !== null ? `${distDisplay}m` : "--"} • ±${accDisplay !== null ? Math.round(accDisplay) : "?"}m`}
        </div>
      </div>
    </div>
  );
}
