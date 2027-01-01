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

const DEFAULT_ANCHOR: { lat: number; lng: number } = { lat: 13.0846, lng: 79.6283 };

function createPlayerIcon(color: string, headingDeg: number, isSelf: boolean): L.DivIcon {
  const size = isSelf ? 24 : 18;
  return L.divIcon({
    className: "live-bomb-marker",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="position:relative;width:${size}px;height:${size}px;transform:rotate(${headingDeg}deg);">
      <div style="position:absolute;left:50%;top:50%;width:0;height:0;border-left:${isSelf ? 6 : 4}px solid transparent;border-right:${isSelf ? 6 : 4}px solid transparent;border-bottom:${isSelf ? 12 : 9}px solid ${color}66;transform:translate(-50%,-100%);"></div>
      <div style="position:absolute;left:50%;top:50%;width:${isSelf ? 9 : 7}px;height:${isSelf ? 9 : 7}px;border-radius:9999px;background:${color};border:1.5px solid #020617;transform:translate(-50%,-50%);box-shadow:0 0 8px ${color};"></div>
    </div>`,
  });
}

function createSiteIcon(label: string, armed: boolean): L.DivIcon {
  const bg = armed ? "rgba(244,63,94,0.92)" : "rgba(2,6,23,0.86)";
  const border = armed ? "#f43f5e" : "#fbbf24";
  const content = armed
    ? `<img src="/assets/bomb.png" alt="${label}" style="width:12px;height:12px;object-fit:contain;" />`
    : `<span style="color:#fff;font:900 8.5px system-ui;line-height:1;">${label}</span>`;
  return L.divIcon({
    className: "live-bomb-marker",
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    html: `<div style="position:relative;width:24px;height:24px;display:grid;place-items:center;">
      <div style="position:absolute;inset:0;border:1px dashed ${border};border-radius:9999px;opacity:.92;"></div>
      <div style="position:absolute;left:50%;top:0;width:1px;height:4px;background:${border};transform:translateX(-50%);"></div>
      <div style="position:absolute;left:50%;bottom:0;width:1px;height:4px;background:${border};transform:translateX(-50%);"></div>
      <div style="position:absolute;top:50%;left:0;height:1px;width:4px;background:${border};transform:translateY(-50%);"></div>
      <div style="position:absolute;top:50%;right:0;height:1px;width:4px;background:${border};transform:translateY(-50%);"></div>
      <div style="width:14px;height:14px;border-radius:9999px;background:${bg};border:1.5px solid ${border};display:grid;place-items:center;box-shadow:0 0 8px ${border}88;">${content}</div>
    </div>`,
  });
}

function createSpawnIcon(label: string, color: string): L.DivIcon {
  return L.divIcon({
    className: "live-bomb-marker",
    iconSize: [28, 12],
    iconAnchor: [14, 6],
    html: `<div style="font:900 7px system-ui;color:${color};background:rgba(2,6,23,0.84);border:1px solid ${color};border-radius:4px;padding:1px 3px;text-align:center;letter-spacing:.06em;">${label}</div>`,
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
  const playerMarkersRef = useRef<Record<string, L.Marker>>({});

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
      ? L.latLng(playerGeo.lat, playerGeo.lng).distanceTo(L.latLng(siteA.lat, siteA.lng))
      : null;
  const distToB =
    playerGeo && siteB && typeof siteB.lat === "number" && typeof siteB.lng === "number"
      ? L.latLng(playerGeo.lat, playerGeo.lng).distanceTo(L.latLng(siteB.lat, siteB.lng))
      : null;

  // Initialize Leaflet map once with OpenStreetMap tiles & dark tactical filter.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [anchorLat, anchorLng],
      zoom: 17,
      minZoom: 15,
      maxZoom: 21,
      zoomControl: false,
      attributionControl: false,
      dragging: true,
      scrollWheelZoom: false,
      doubleClickZoom: false,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 21,
      maxNativeZoom: 19,
    }).addTo(map);
    const tilePane = map.getPane("tilePane");
    if (tilePane) {
      tilePane.style.filter = "invert(1) hue-rotate(180deg) brightness(0.72) contrast(1.12) saturate(0.45)";
    }
    ringsRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const timer = window.setTimeout(() => map.invalidateSize(), 150);
    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      ringsRef.current = null;
      playerMarkersRef.current = {};
    };
  }, []);

  // Re-draw 150m outer boundary, 1.0m Site A & B rings, and 10m ATK/RSC spawn zones.
  useEffect(() => {
    const group = ringsRef.current;
    if (!group) return;
    group.clearLayers();

    // 150m outer boundary circle
    L.circle([anchorLat, anchorLng], {
      radius: mapRadiusM,
      color: "rgba(148,163,184,0.55)",
      weight: 1.5,
      dashArray: "6 5",
      fillColor: "rgba(15,23,42,0.18)",
      fillOpacity: 0.25,
    }).addTo(group);

    // Team spawn zones (10m radius)
    const atkSpawn = bs.attacker_spawn ?? { ...PUDHERI_BOMB_MAP.spawns.attackers, radius_m: 10 };
    const rscSpawn = bs.rescuer_spawn ?? { ...PUDHERI_BOMB_MAP.spawns.rescuers, radius_m: 10 };
    L.circle([atkSpawn.lat, atkSpawn.lng], {
      radius: atkSpawn.radius_m || 10,
      color: "rgba(244,63,94,0.75)",
      weight: 1.5,
      dashArray: "3 3",
      fillColor: "rgba(244,63,94,0.14)",
      fillOpacity: 0.35,
    }).addTo(group);
    L.marker([atkSpawn.lat, atkSpawn.lng], {
      icon: createSpawnIcon("ATK", "#fb7185"),
      interactive: false,
    }).addTo(group);

    L.circle([rscSpawn.lat, rscSpawn.lng], {
      radius: rscSpawn.radius_m || 10,
      color: "rgba(34,211,238,0.75)",
      weight: 1.5,
      dashArray: "3 3",
      fillColor: "rgba(34,211,238,0.14)",
      fillOpacity: 0.35,
    }).addTo(group);
    L.marker([rscSpawn.lat, rscSpawn.lng], {
      icon: createSpawnIcon("RSC", "#22d3ee"),
      interactive: false,
    }).addTo(group);

    // Sites A & B (1.0m pinpoint rings + reticle markers)
    for (const site of activeSites) {
      if (typeof site.lat !== "number" || typeof site.lng !== "number") continue;
      const armed = bs.bomb_status === "planted" && bs.planted_spot === site.id;
      const r = typeof site.radius_m === "number" ? site.radius_m : spotRadiusM;
      L.circle([site.lat, site.lng], {
        radius: r,
        color: armed ? "#f43f5e" : "#fbbf24",
        weight: armed ? 2.5 : 2,
        fillColor: armed ? "#f43f5e" : "#fbbf24",
        fillOpacity: armed ? 0.32 : 0.22,
      }).addTo(group);
      L.marker([site.lat, site.lng], {
        icon: createSiteIcon(site.id, armed),
        interactive: false,
        zIndexOffset: 200,
      }).addTo(group);
    }
  }, [anchorLat, anchorLng, mapRadiusM, spotRadiusM, bs.spots, bs.bomb_status, bs.planted_spot, bs.attacker_spawn, bs.rescuer_spawn]);

  // Keep player markers updated smoothly via setLatLng (separated into ATTACKERS vs RESCUERS colors).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = playerMarkersRef.current;
    const activeIds = new Set<string>();

    for (const pl of players) {
      if (pl.alive === false) continue;
      const isSelf = pl.id === me.id;
      const lat = isSelf && playerGeo ? playerGeo.lat : pl.lat;
      const lng = isSelf && playerGeo ? playerGeo.lng : pl.lng;
      if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      activeIds.add(pl.id);
      const isAttacker = (pl.team ?? "attackers") === "attackers";
      const isWatched = spectating && spectateTarget?.id === pl.id;
      const color = isSelf
        ? myTeam === "attackers" ? "#fb7185" : "#22d3ee"
        : isWatched
          ? "#a3e635"
          : isAttacker
            ? "#f43f5e"
            : "#22d3ee";
      const headingDeg = isSelf ? radarYaw : (typeof pl.yaw === "number" ? pl.yaw : 0);
      const icon = createPlayerIcon(color, headingDeg, isSelf || isWatched);

      const existing = markers[pl.id];
      if (existing) {
        existing.setLatLng([lat, lng]);
        existing.setIcon(icon);
      } else {
        markers[pl.id] = L.marker([lat, lng], {
          icon,
          interactive: false,
          zIndexOffset: isSelf ? 400 : 300,
        }).addTo(map);
      }
    }

    for (const id of Object.keys(markers)) {
      if (!activeIds.has(id)) {
        markers[id].remove();
        delete markers[id];
      }
    }
  }, [players, me.id, myTeam, playerGeo, radarYaw, spectating, spectateTarget?.id]);

  const handleRecenter = () => {
    mapRef.current?.setView([anchorLat, anchorLng], 17, { animate: true });
  };

  return (
    <div className="relative h-36 w-36 overflow-hidden rounded-xl border border-white/20 bg-slate-950/90 shadow-lg backdrop-blur">
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute left-1.5 top-1 z-[500] flex items-center gap-1 rounded bg-slate-950/80 px-1.5 py-0.5 text-[7px] font-black tracking-wider text-white/80">
        <span>N</span>
        <span className="text-white/40">•</span>
        <span>{Math.round(mapRadiusM)}M</span>
      </div>
      <button
        type="button"
        onClick={handleRecenter}
        className="pointer-events-auto absolute right-1 top-1 z-[500] rounded bg-slate-950/80 px-1.5 py-0.5 text-[7px] font-black tracking-wider text-cyan-300 border border-white/15 hover:bg-slate-900"
      >
        ANCHOR
      </button>
      <div className="pointer-events-none absolute inset-x-1 bottom-1 z-[500] flex flex-col gap-0.5">
        {(isWeakGps || isStaleGps) && (
          <div className="rounded bg-rose-950/90 px-1.5 py-0.5 text-center text-[7px] font-black tracking-wider text-rose-200 border border-rose-400/40">
            {isWeakGps ? "WEAK GPS" : "STALE GPS"}{accDisplay !== null ? ` ±${Math.round(accDisplay)}M` : ""}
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
