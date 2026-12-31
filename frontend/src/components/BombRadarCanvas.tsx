import { useEffect, useRef, useState } from "react";
import { PUDHERI_BOMB_MAP } from "../data/bombMaps";
import { BombState, Player, Team } from "../types";
import {
  getActiveMapConfig,
  getPlayerMapPixel,
  localMetersToPixel,
} from "../utils/mapSync";

interface Props {
  bs: BombState;
  me: Player;
  players: Player[];
  myTeam: Team;
  selfEnu?: { x: number; y: number };
  gpsStatus?: { acc: number | null; weak: boolean; stale: boolean };
  radarYaw: number;
  spectating: boolean;
  spectateTarget: Player | null;
  headingUp: boolean;
  onToggleHeading(): void;
}

const mapImg = new Image();
mapImg.src = PUDHERI_BOMB_MAP.imageUrl;
const bombIcon = new Image();
bombIcon.src = "/assets/bomb.png";

export default function BombRadarCanvas({
  bs,
  me,
  players,
  myTeam,
  selfEnu,
  gpsStatus,
  radarYaw,
  spectating,
  spectateTarget,
  headingUp,
  onToggleHeading,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [sectorMode, setSectorMode] = useState(false); // false = zoomed 30m TACTICAL default, true = 150m SECTOR overview
  const size = 114;
  const isUploadedOnly = (bs.map_mode ?? PUDHERI_BOMB_MAP.mapMode) === "uploaded_only";
  const isWeakGps = !isUploadedOnly && Boolean(gpsStatus?.weak || (typeof me.accuracy_m === "number" && me.accuracy_m > 35));
  const isStaleGps = !isUploadedOnly && Boolean(gpsStatus?.stale || me.gps_stale);
  const accDisplay = gpsStatus?.acc ?? me.accuracy_m ?? null;
  const distDisplay = typeof me.distance_to_anchor_m === "number" ? me.distance_to_anchor_m : null;
  const outOfPlayZone = !isUploadedOnly && !isWeakGps && !isStaleGps && me.in_play_zone === false;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, devicePixelRatio || 1);
    c.width = Math.round(size * dpr);
    c.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const cfg = getActiveMapConfig();
    const half = size / 2;
    const drawR = half - 5;
    const radiusM = bs.radius_meters || cfg.radius_meters;
    const scanLockM = bs.scan_lock_radius_m || cfg.scan_lock_radius_m;
    const preloadM = bs.preload_radius_m || cfg.preload_radius_m;
    // Default zoomed tactical view frames the 55m operational zone (30m play area prominent); toggle expands to 150m.
    const viewRadiusM = sectorMode ? preloadM : Math.max(radiusM, scanLockM);

    const mapPxPerMeter = 1 / Math.max(1e-6, cfg.metersPerPixel);
    const cropHalfSrc = viewRadiusM * mapPxPerMeter;
    const sx0 = cfg.anchorPixel.x - cropHalfSrc;
    const sy0 = cfg.anchorPixel.y - cropHalfSrc;
    const sSize = cropHalfSrc * 2;
    const scaleToCanvas = (drawR * 2) / sSize;

    const toRadar = (east_m: number, north_m: number) => {
      const pImg = localMetersToPixel(east_m, north_m, { config: cfg });
      return {
        x: half - drawR + (pImg.x - sx0) * scaleToCanvas,
        y: half - drawR + (pImg.y - sy0) * scaleToCanvas,
      };
    };

    const drawHeadingCone = (
      x: number,
      y: number,
      headingDeg: number,
      len: number,
      color: string,
      fillAlpha: string
    ) => {
      const headingRad = ((headingDeg - 90) * Math.PI) / 180;
      const spread = 0.42;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, len, headingRad - spread, headingRad + spread);
      ctx.closePath();
      ctx.fillStyle = fillAlpha;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, 2.9, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.strokeStyle = "rgba(2,6,23,0.9)";
      ctx.lineWidth = 0.9;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, drawR, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = "#07111e";
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    if (headingUp) {
      ctx.translate(half, half);
      ctx.rotate((-radarYaw * Math.PI) / 180);
      ctx.translate(-half, -half);
    }

    // Fixed North-up /assets/pudheri-bomb-map.png zoomed to viewRadiusM (tactical grid fallback if blocked)
    if (mapImg.complete && mapImg.naturalWidth > 0) {
      ctx.globalAlpha = 0.88;
      ctx.drawImage(mapImg, sx0, sy0, sSize, sSize, half - drawR, half - drawR, drawR * 2, drawR * 2);
      ctx.globalAlpha = 1;
    } else {
      ctx.strokeStyle = "rgba(34,211,238,0.12)";
      ctx.lineWidth = 0.7;
      for (let g = 18; g < size; g += 18) {
        ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, size); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(size, g); ctx.stroke();
      }
    }

    ctx.fillStyle = "rgba(2,6,23,0.18)";
    ctx.fillRect(0, 0, size, size);

    // 150m preload (sector view), 55m scan lock, and 30m playable radius rings anchored at Site A
    const anchorPx = toRadar(0, 0);
    if (sectorMode) {
      ctx.setLineDash([2, 2]);
      ctx.strokeStyle = "rgba(148,163,184,0.48)";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(anchorPx.x, anchorPx.y, drawR - 0.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.strokeStyle = "rgba(56,189,248,0.72)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(anchorPx.x, anchorPx.y, (scanLockM / viewRadiusM) * drawR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = outOfPlayZone ? "#f43f5e" : "#fbbf24";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(anchorPx.x, anchorPx.y, (radiusM / viewRadiusM) * drawR, 0, Math.PI * 2);
    ctx.stroke();

    // Attacker & Rescuer 10m spawn circles via getPlayerMapPixel()
    const spawnRadiusM = bs.spawn_radius_m || 10;
    const spawnCirclePx = (spawnRadiusM / viewRadiusM) * drawR;
    const atkGeo = bs.attacker_spawn ?? PUDHERI_BOMB_MAP.spawns.attackers;
    const rscGeo = bs.rescuer_spawn ?? PUDHERI_BOMB_MAP.spawns.rescuers;
    const atkSpawn = getPlayerMapPixel(atkGeo, { config: cfg });
    const rscSpawn = getPlayerMapPixel(rscGeo, { config: cfg });
    const drawSpawn = (pImg: { x: number; y: number }, color: string, fill: string, label: string) => {
      const sx = half - drawR + (pImg.x - sx0) * scaleToCanvas;
      const sy = half - drawR + (pImg.y - sy0) * scaleToCanvas;
      ctx.save();
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(4, spawnCirclePx), 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.1;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.strokeStyle = "rgba(2,6,23,0.9)";
      ctx.lineWidth = 0.8;
      ctx.fillRect(sx - 2, sy - 2, 4, 4);
      ctx.strokeRect(sx - 2, sy - 2, 4, 4);
      ctx.font = "900 5.5px system-ui";
      ctx.textAlign = "center";
      ctx.fillStyle = color;
      ctx.fillText(label, sx, sy - Math.max(5.5, spawnCirclePx + 2));
      ctx.restore();
    };
    drawSpawn(atkSpawn, "#f43f5e", "rgba(244,63,94,0.18)", "ATK");
    drawSpawn(rscSpawn, "#22d3ee", "rgba(34,211,238,0.18)", "RSC");

    // Bomb Sites A & B anchored to their exact roads on the map
    const sites = bs.spots.length ? bs.spots : PUDHERI_BOMB_MAP.sites;
    for (const sp of sites) {
      const pImg =
        typeof sp.lat === "number" && typeof sp.lng === "number"
          ? getPlayerMapPixel({ lat: sp.lat, lng: sp.lng }, { config: cfg })
          : localMetersToPixel(sp.x, -sp.y, { config: cfg });
      const sx = half - drawR + (pImg.x - sx0) * scaleToCanvas;
      const sy = half - drawR + (pImg.y - sy0) * scaleToCanvas;
      const armed = bs.bomb_status === "planted" && bs.planted_spot === sp.id;
      ctx.save();
      ctx.fillStyle = armed ? "rgba(244,63,94,0.45)" : "rgba(2,6,23,0.82)";
      ctx.strokeStyle = armed ? "#f43f5e" : "#fbbf24";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(sx, sy, sectorMode ? 5.6 : 6.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (armed && bombIcon.complete && bombIcon.naturalWidth > 0) {
        const bi = sectorMode ? 9.2 : 11;
        ctx.drawImage(bombIcon, sx - bi / 2, sy - bi / 2, bi, bi);
      } else {
        ctx.fillStyle = "#fff";
        ctx.font = sectorMode ? "900 7px system-ui" : "900 8px system-ui";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(sp.id, sx, sy + 0.4);
      }
      ctx.restore();
    }

    // Live squad players projected via ENU/GPS
    const radarPlayers = players.filter(
      pl => pl.id !== me.id && (pl.online || pl.is_bot) && pl.hp > 0 && pl.alive !== false
    );
    for (const pl of radarPlayers) {
      const ally = pl.team === myTeam;
      const pImg =
        !isUploadedOnly && typeof pl.lat === "number" && typeof pl.lng === "number"
          ? getPlayerMapPixel({ lat: pl.lat, lng: pl.lng }, { config: cfg })
          : localMetersToPixel(pl.pos_x ?? 0, -(pl.pos_y ?? 0), { config: cfg });
      const px = half - drawR + (pImg.x - sx0) * scaleToCanvas;
      const py = half - drawR + (pImg.y - sy0) * scaleToCanvas;
      const headingDeg = pl.latest_pose?.heading_deg ?? pl.yaw ?? 0;
      drawHeadingCone(
        px,
        py,
        headingDeg,
        sectorMode ? 11 : 15,
        ally ? "#22d3ee" : "#f43f5e",
        ally ? "rgba(34,211,238,0.26)" : "rgba(244,63,94,0.26)"
      );
    }

    // Local player / spectated teammate live blip + heading cone (clamped visually only at edge in 30m view)
    const activePlayer = spectating && spectateTarget ? spectateTarget : me;
    const selfImg =
      !isUploadedOnly && typeof activePlayer.lat === "number" && typeof activePlayer.lng === "number"
        ? getPlayerMapPixel({ lat: activePlayer.lat, lng: activePlayer.lng }, { config: cfg })
        : localMetersToPixel(
            spectating && spectateTarget ? (spectateTarget.pos_x ?? 0) : (selfEnu?.x ?? me.pos_x ?? 0),
            -(spectating && spectateTarget ? (spectateTarget.pos_y ?? 0) : (selfEnu?.y ?? me.pos_y ?? 0)),
            { config: cfg }
          );
    let selfX = half - drawR + (selfImg.x - sx0) * scaleToCanvas;
    let selfY = half - drawR + (selfImg.y - sy0) * scaleToCanvas;
    const dxS = selfX - half;
    const dyS = selfY - half;
    const dS = Math.hypot(dxS, dyS);
    if (dS > drawR - 5) {
      selfX = half + (dxS / dS) * (drawR - 5);
      selfY = half + (dyS / dS) * (drawR - 5);
    }
    drawHeadingCone(selfX, selfY, radarYaw, sectorMode ? 16 : 21, "#34d399", "rgba(52,211,153,0.34)");

    ctx.restore();
    ctx.restore();

    ctx.strokeStyle = isWeakGps || isStaleGps ? "rgba(251,191,36,0.85)" : outOfPlayZone ? "rgba(244,63,94,0.88)" : "rgba(148,163,184,0.55)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(half, half, drawR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "rgba(226,232,240,0.9)";
    ctx.font = "900 6.5px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(headingUp ? "HDG" : "N", half, 11);
    ctx.fillText(sectorMode ? `${preloadM}m` : `${radiusM}m/${scanLockM}m`, half, size - 7);
  }, [bs, me, players, myTeam, selfEnu, radarYaw, spectating, spectateTarget, headingUp, sectorMode, outOfPlayZone, isWeakGps, isStaleGps]);

  return (
    <div
      className="pointer-events-auto fixed z-20 flex flex-col items-center gap-1"
      style={{
        left: "max(0.75rem, env(safe-area-inset-left))",
        top: "max(66px, calc(env(safe-area-inset-top) + 54px))",
      }}
    >
      <button
        type="button"
        onPointerDown={e => {
          e.stopPropagation();
          onToggleHeading();
        }}
        title={headingUp ? "Heading-up (tap for North-up)" : "North-up (tap for Heading-up)"}
        className="tac-pill relative overflow-hidden rounded-full p-0.5 shadow-[0_6px_24px_rgba(2,6,23,0.75)]"
        style={{ width: size + 4, height: size + 4 }}
      >
        <canvas ref={canvasRef} style={{ width: size, height: size }} className="block rounded-full" />
      </button>

      {/* Compact radar zoom toggle: 30m TACTICAL vs 150m SECTOR */}
      <button
        type="button"
        onPointerDown={e => {
          e.stopPropagation();
          setSectorMode(v => !v);
        }}
        className="rounded border border-white/20 bg-slate-950/85 px-2 py-0.5 text-[8.5px] font-black uppercase tracking-wider text-cyan-200 backdrop-blur active:bg-cyan-500/25"
      >
        {sectorMode ? "150m SECTOR" : "30m TACTICAL"}
      </button>

      {/* GPS quality / distance readout (makes WEAK_GPS / STALE_GPS obvious) */}
      <div
        className={`pointer-events-none whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[8.5px] font-black uppercase tracking-wider ring-1 ${
          isWeakGps
            ? "bg-amber-950/90 text-amber-200 ring-amber-400/70"
            : isStaleGps
              ? "bg-slate-950/90 text-slate-300 ring-slate-500/70"
              : outOfPlayZone
                ? "bg-rose-950/90 text-rose-200 ring-rose-500/70"
                : "bg-emerald-950/85 text-emerald-200 ring-emerald-500/50"
        }`}
      >
        {isUploadedOnly
          ? `±${accDisplay !== null ? Math.round(accDisplay) : "?"}M • A/B READY`
          : isWeakGps
            ? `WEAK_GPS • ±${accDisplay !== null ? Math.round(accDisplay) : "?"}m`
            : isStaleGps
              ? "STALE_GPS"
              : `${distDisplay !== null ? `${Math.round(distDisplay)}m` : "--"} • ±${accDisplay !== null ? Math.round(accDisplay) : "?"}m`}
      </div>
    </div>
  );
}
