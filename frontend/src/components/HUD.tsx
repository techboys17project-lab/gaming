import { useRef, useState } from "react";
import { enuToRadarPx, PUDHERI_BOMB_MAP } from "../data/bombMaps";
import { BtnPos, ControlId, HEX, HitZone, HudSettings, Player, State, Weapon } from "../types";
import { WEAPON_STATS } from "../weapons";

interface Props {
  state: State;
  me: Player;
  ads: boolean;
  editing: boolean;
  weapon: Weapon;
  ownedWeapons: Weapon[];
  bombEquipped: boolean;
  isBombEquipped?: boolean;
  plantHoldProgress: number;
  soloWave: number;
  soloScore: number;
  coins: number;
  nightVision: boolean;
  lockedTarget: Player | null;
  targetCount: number;
  reticleZone: HitZone;
  playerYaw: number;
  selfEnu?: { x: number; y: number };
  spectateTarget: Player | null;
  spectateCount: number;
  insideSpot: "A" | "B" | "C" | null;
  nearestSpotDist: number | null;
  lastHitSummary: string | null;
  friendlyMsg: string | null;
  settings: HudSettings;
  onSelectWeapon(w: Weapon): void;
  onSelectBomb(): void;
  onCycleTarget(): void;
  onCycleSpectate(): void;
  onToggleNightVision(): void;
  onOpenArmory(): void;
  onBombPlant(active: boolean, x?: number, y?: number): void;
  onBombDefuse(active: boolean): void;
  onFireDown(): void;
  onFireUp(): void;
  onAdsDown(): void;
  onAdsUp(): void;
  onReload(): void;
  onRecenter(): void;
  onOpenSettings(): void;
  onMoveControl(id: ControlId, pos: BtnPos): void;
  onResetLayout(): void;
  onDoneEditing(): void;
}

const GearIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
    <circle cx="12" cy="12" r="3.2" />
    <path
      d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const RecenterIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
    <circle cx="12" cy="12" r="5" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3" strokeLinecap="round" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
  </svg>
);

const NvgIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
    <circle cx="7.5" cy="13" r="3.5" />
    <circle cx="16.5" cy="13" r="3.5" />
    <path d="M11 13h2M4 11l2-4h12l2 4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export default function HUD(p: Props) {
  const { state, me, settings, editing } = p;
  const t = Math.ceil(state.left);
  const dragging = useRef<ControlId | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [failedTiles, setFailedTiles] = useState<Record<string, boolean>>({});
  const [headingUp, setHeadingUp] = useState(false);

  const posStyle = (id: ControlId) => ({
    left: `${settings.layout[id].x}%`,
    top: `${settings.layout[id].y}%`,
    transform: "translate(-50%, -50%)",
  });

  const startDrag = (id: ControlId) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragging.current = id;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onDrag = (id: ControlId) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!editing || dragging.current !== id || !rootRef.current) return;
    e.stopPropagation();
    const r = rootRef.current.getBoundingClientRect();
    const x = Math.min(93, Math.max(7, ((e.clientX - r.left) / r.width) * 100));
    const y = Math.min(92, Math.max(12, ((e.clientY - r.top) / r.height) * 100));
    p.onMoveControl(id, { x, y });
  };

  const endDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!editing) return;
    e.stopPropagation();
    dragging.current = null;
  };

  const hpPct = Math.max(0, Math.min(100, me.hp));
  const lowHp = hpPct > 0 && hpPct <= 30;
  const teamColor = HEX[me.color];
  const displayScore = state.mode === "coop" ? p.soloScore : me.score;
  const isBomb = state.mode === "bomb" && Boolean(state.bomb_state);
  const isTeamMode = state.mode === "bomb" || state.mode === "arena" || state.mode === "pvp";
  const bs = state.bomb_state;
  const isAlive = me.alive !== false && me.hp > 0;
  const spectating = isTeamMode && !isAlive;
  const radarYaw = spectating && p.spectateTarget ? (p.spectateTarget.yaw ?? 0) : p.playerYaw;
  const radarCenterX = spectating && p.spectateTarget ? (p.spectateTarget.pos_x ?? 0) : 0;
  const radarCenterY = spectating && p.spectateTarget ? (p.spectateTarget.pos_y ?? 0) : 0;
  const myTeam = me.team ?? "attackers";
  const serverNow = Date.now() / 1000;
  const bombLeft = bs && bs.bomb_status === "planted" ? Math.max(0, bs.bomb_expires_at - serverNow) : 0;
  const phaseLeft = bs ? Math.max(0, bs.phase_ends_at - serverNow) : 0;
  const isCarrier = isBomb && Boolean(bs?.carrier_id) && me.id === bs?.carrier_id && bs?.bomb_status === "unplanted" && isAlive;
  const holdingBomb = isCarrier && Boolean(p.isBombEquipped ?? p.bombEquipped);
  const carrierPlayer = isBomb && bs?.carrier_id ? state.players.find(pl => pl.id === bs.carrier_id) : null;
  const canPlant = isCarrier && bs?.phase === "live" && Boolean(p.insideSpot);
  const canDefuse = isBomb && bs?.phase === "live" && bs.bomb_status === "planted" && myTeam === "rescuers" && isAlive;
  const plantRingPct = Math.max(0, Math.min(1, holdingBomb ? Math.max(p.plantHoldProgress, bs?.plant_progress ?? 0) : bs?.plant_progress ?? 0));
  const ringR = 44;
  const ringC = 2 * Math.PI * ringR;

  return (
    <div ref={rootRef} className={`pointer-events-none absolute inset-0 overflow-hidden ${lowHp ? "low-hp" : ""}`}>
      {/* Top tactical bar */}
      <div className="safe absolute inset-x-0 top-0 flex items-start justify-between gap-2">
        {/* Player HP */}
        <div className="tac-pill min-w-[120px] max-w-[164px] overflow-hidden px-2.5 py-1.5">
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-black tracking-wide">
            <span className="truncate" style={{ color: teamColor }}>
              {me.name}
            </span>
            <span className="font-mono text-white">
              {me.shield ? "SHD" : `${hpPct}`}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-800/90">
            <div
              className="h-full rounded-full transition-all duration-150"
              style={{
                width: `${hpPct}%`,
                background: me.shield ? "#38bdf8" : lowHp ? "#fb7185" : teamColor,
                boxShadow: lowHp ? "0 0 10px #fb7185" : undefined,
              }}
            />
          </div>
        </div>

        {/* Center Match Timer + Mode/Wave/Bomb Round Score */}
        <div className="tac-pill flex items-center gap-2 px-3 py-1.5 text-center">
          {isBomb && bs ? (
            <>
              <span className="font-mono text-xs font-black uppercase text-amber-300">
                ATK {bs.wins.attackers}
              </span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-black uppercase tracking-wider text-slate-200">
                {myTeam === "attackers" ? "ATTACKER" : "RESCUER"}
              </span>
              <span className="font-mono text-xs font-black uppercase text-cyan-300">
                {bs.wins.rescuers} RSC
              </span>
            </>
          ) : (
            <>
              <span className="font-mono text-lg font-black leading-none text-white">
                {Math.floor(t / 60)}:{String(t % 60).padStart(2, "0")}
              </span>
              <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-300">
                {state.mode === "coop" ? `W${p.soloWave}` : state.mode === "arena" ? "ARENA" : "PvP"}
              </span>
            </>
          )}
        </div>

        {/* Score + Coins + Night Vision + Recenter + Settings */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <div className="tac-pill px-2.5 py-1 text-right">
            <div className="text-[9px] font-bold uppercase tracking-widest text-slate-400">
              {state.mode === "coop" ? `$${p.coins}` : "Pts"}
            </div>
            <div className="font-mono text-base font-black leading-none text-amber-300">{displayScore}</div>
          </div>
          <button
            onPointerDown={e => { e.stopPropagation(); p.onToggleNightVision(); }}
            aria-label="Toggle Night Vision"
            aria-pressed={p.nightVision}
            title="Night Vision"
            className={`tac-btn h-10 w-10 border ${
              p.nightVision
                ? "border-emerald-400 bg-emerald-500/25 text-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.45)]"
                : "border-slate-400/30 bg-slate-950/60 text-slate-100 hover:border-emerald-400/60 hover:text-emerald-300"
            }`}
          >
            <NvgIcon />
          </button>
          <button
            onPointerDown={e => { e.stopPropagation(); p.onRecenter(); }}
            aria-label="Recenter aim"
            title="Recenter aim"
            className="tac-btn h-10 w-10 border border-slate-400/30 bg-slate-950/60 text-slate-100 hover:border-cyan-400/60 hover:text-cyan-300"
          >
            <RecenterIcon />
          </button>
          <button
            onPointerDown={e => { e.stopPropagation(); p.onOpenSettings(); }}
            aria-label="Open settings"
            title="Settings"
            className="tac-btn h-10 w-10 border border-slate-400/30 bg-slate-950/60 text-slate-100 hover:border-amber-400/60 hover:text-amber-300"
          >
            <GearIcon />
          </button>
        </div>
      </div>

      {/* Layout editor banner */}
      {editing && (
        <div className="pointer-events-auto fixed left-1/2 top-16 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-400/70 bg-slate-950/85 px-3 py-1.5 shadow-xl backdrop-blur">
          <span className="text-xs font-bold text-amber-200">Drag buttons</span>
          <button
            onPointerDown={e => { e.stopPropagation(); p.onResetLayout(); }}
            className="rounded-full border border-slate-600 px-2.5 py-1 text-[11px] font-bold text-slate-200"
          >
            Reset
          </button>
          <button
            onPointerDown={e => { e.stopPropagation(); p.onDoneEditing(); }}
            className="rounded-full bg-amber-400 px-3 py-1 text-[11px] font-black text-slate-950"
          >
            Done
          </button>
        </div>
      )}

      {/* Bomb Mode: planted countdown, buy-phase Armory reminder, and round winner banner */}
      {!editing && isBomb && bs && (
        <div className="pointer-events-auto absolute left-1/2 top-16 flex -translate-x-1/2 flex-col items-center gap-1.5">
          {bs.bomb_status === "planted" && bs.phase === "live" && (
            <div className="pointer-events-none flex items-center gap-2 rounded-full border border-red-500/80 bg-red-950/75 px-3.5 py-1 text-xs font-black tracking-widest text-red-200 shadow-[0_0_20px_rgba(239,68,68,0.45)] animate-pulse">
              <img src="/assets/bomb.png" alt="Armed bomb" className="h-5 w-5 shrink-0 object-contain drop-shadow-[0_0_6px_rgba(244,63,94,0.85)]" />
              <span>BOMB</span>
              <span className="font-mono text-sm text-white">
                {Math.floor(Math.ceil(bombLeft) / 60)}:{String(Math.ceil(bombLeft) % 60).padStart(2, "0")}
              </span>
            </div>
          )}
          {bs.phase === "buy" && (
            <div className="flex items-center gap-2 rounded-full border border-amber-400/60 bg-slate-950/80 px-3 py-1 text-[11px] font-black tracking-wider text-amber-200 backdrop-blur">
              <span>BUY PHASE • {Math.ceil(phaseLeft)}s</span>
              <button
                onPointerDown={e => { e.preventDefault(); e.stopPropagation(); p.onOpenArmory(); }}
                className="rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-black text-slate-950"
              >
                Armory
              </button>
            </div>
          )}
          {bs.phase === "round_over" && (
            <div className="pointer-events-none rounded-full border border-white/20 bg-slate-950/80 px-3.5 py-1 text-xs font-black uppercase tracking-widest text-white backdrop-blur">
              {bs.last_winner === "attackers" ? "Attackers Win" : "Rescuers Win"}
              {bs.bomb_status === "exploded" ? " • Exploded" : bs.bomb_status === "defused" ? " • Defused" : ""}
            </div>
          )}
          {/* Minimal Bomb Carrier status message (clean bomb icon, no boxy border or pill) */}
          {bs.bomb_status === "unplanted" && bs.phase !== "round_over" && isAlive && (
            isCarrier ? (
              <div className="pointer-events-none flex items-center gap-1.5 text-xs font-black uppercase tracking-[0.2em] text-amber-300 [text-shadow:0_2px_8px_rgba(0,0,0,0.9)]">
                <img src="/assets/bomb.png" alt="Bomb" className="h-6 w-6 shrink-0 object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]" />
                <span>YOU HAVE BOMB</span>
              </div>
            ) : myTeam === "attackers" && carrierPlayer ? (
              <div className="pointer-events-none text-[11px] font-bold tracking-wide text-slate-200 [text-shadow:0_2px_6px_rgba(0,0,0,0.9)]">
                Bomb: {carrierPlayer.name}
              </div>
            ) : null
          )}
        </div>
      )}

      {/* ADS active pill + Night Vision tag + PvP/Arena Locked Target badge */}
      {!editing && (p.ads || p.nightVision || ((state.mode === "pvp" || state.mode === "arena" || state.mode === "bomb") && p.lockedTarget)) && (
        <div className="pointer-events-auto absolute left-1/2 top-24 flex -translate-x-1/2 items-center gap-1.5">
          {p.nightVision && (
            <div className="pointer-events-none rounded-full border border-emerald-400/50 bg-emerald-950/60 px-2 py-0.5 text-[9px] font-black tracking-widest text-emerald-300">
              NVG ON
            </div>
          )}
          {p.ads && (
            <div className="pointer-events-none rounded-full border border-cyan-400/50 bg-cyan-950/50 px-2.5 py-0.5 text-[10px] font-black tracking-widest text-cyan-200">
              {WEAPON_STATS[p.weapon].adsZoom.toFixed(1)}×
            </div>
          )}
          {(state.mode === "pvp" || state.mode === "arena" || state.mode === "bomb") && p.lockedTarget && (
            <button
              onPointerDown={e => { e.preventDefault(); e.stopPropagation(); p.onCycleTarget(); }}
              title="Tap to cycle target (Tab / T)"
              className="flex items-center gap-1.5 rounded-full border bg-slate-950/75 px-2.5 py-0.5 text-[11px] font-bold backdrop-blur-md"
              style={{ borderColor: HEX[p.lockedTarget.color] }}
            >
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ background: HEX[p.lockedTarget.color], boxShadow: `0 0 8px ${HEX[p.lockedTarget.color]}` }}
              />
              <span className="max-w-[90px] truncate text-white">{p.lockedTarget.name}</span>
              <span className="font-mono text-[10px] text-slate-300">{p.lockedTarget.hp}</span>
              <span
                className={`rounded px-1 text-[9px] font-black uppercase ${
                  p.reticleZone === "head" ? "bg-rose-500/30 text-rose-200" : "bg-amber-400/20 text-amber-200"
                }`}
              >
                {p.reticleZone}
              </span>
              {p.targetCount > 1 && <span className="text-[10px] text-cyan-300">⟳</span>}
            </button>
          )}
        </div>
      )}

      {/* Minimal unboxed single-line last-hit or friendly-fire message */}
      {!editing && (p.friendlyMsg || ((state.mode === "pvp" || state.mode === "bomb") && p.lastHitSummary)) && (
        <div
          className={`pointer-events-none absolute left-1/2 top-32 -translate-x-1/2 whitespace-nowrap text-xs font-bold tracking-wide [text-shadow:0_2px_6px_rgba(0,0,0,0.85)] ${
            p.friendlyMsg ? "text-emerald-300" : "text-slate-100"
          }`}
        >
          {p.friendlyMsg ?? p.lastHitSummary}
        </div>
      )}

      {/* Bomb Mode: Carrier outside A/B prompt (PLANT button hidden until inside a spot) */}
      {!editing && isCarrier && bs?.phase === "live" && !p.insideSpot && (
        <div className="pointer-events-none absolute bottom-32 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs font-bold tracking-wide text-amber-200 [text-shadow:0_2px_8px_rgba(0,0,0,0.9)]">
          Move to A/B to plant{p.nearestSpotDist !== null ? ` • ${Math.ceil(p.nearestSpotDist)}m` : ""}
        </div>
      )}

      {/* Bomb Mode: Single thumb-friendly PLANT / DEFUSE hold button (hidden when holdingBomb since circular right-side PLANT replaces FIRE) */}
      {!editing && ((!holdingBomb && canPlant) || canDefuse) && bs && (
        <button
          onPointerDown={e => {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.setPointerCapture?.(e.pointerId);
            if (canPlant) p.onBombPlant(true);
            else p.onBombDefuse(true);
          }}
          onPointerUp={e => {
            e.stopPropagation();
            if (canPlant) p.onBombPlant(false);
            else p.onBombDefuse(false);
          }}
          onPointerCancel={() => {
            if (canPlant) p.onBombPlant(false);
            else p.onBombDefuse(false);
          }}
          className={`tac-btn pointer-events-auto absolute bottom-28 left-1/2 h-14 min-w-[144px] -translate-x-1/2 overflow-hidden rounded-full border-2 px-5 text-xs font-black uppercase tracking-[0.2em] ${
            canPlant
              ? "border-amber-400 bg-amber-950/75 text-amber-200 shadow-[0_0_24px_rgba(251,191,36,0.35)]"
              : "border-cyan-400 bg-cyan-950/75 text-cyan-200 shadow-[0_0_24px_rgba(34,211,238,0.35)]"
          }`}
        >
          <span
            className="absolute inset-y-0 left-0 transition-all duration-100"
            style={{
              width: `${Math.round((canPlant ? bs.plant_progress : bs.defuse_progress) * 100)}%`,
              background: canPlant ? "rgba(251,191,36,0.4)" : "rgba(34,211,238,0.4)",
            }}
          />
          <span className="relative z-10">
            {canPlant
              ? bs.plant_progress > 0
                ? `PLANTING ${Math.round(bs.plant_progress * 100)}%`
                : "HOLD PLANT"
              : bs.defuse_progress > 0
                ? `DEFUSING ${Math.round(bs.defuse_progress * 100)}%`
                : "HOLD DEFUSE"}
          </span>
        </button>
      )}

      {/* Top-left fixed-frame Bomb Mode radar: /assets/pudheri-bomb-map.png anchored at center (North-up default, tap to toggle heading-up) */}
      {!editing && isBomb && bs && (() => {
        const radiusM = bs.radius_meters || PUDHERI_BOMB_MAP.radius_meters;
        const scanLockM = bs.scan_lock_radius_m || PUDHERI_BOMB_MAP.scan_lock_radius_m;
        const preloadM = bs.preload_radius_m || PUDHERI_BOMB_MAP.preload_radius_m;
        const size = 108;
        const half = size / 2;
        const maxR = half - 8;
        const sites = bs.spots.length ? bs.spots : PUDHERI_BOMB_MAP.sites;
        const scanRingR = Math.min(maxR, (scanLockM / preloadM) * maxR);
        const playRingR = Math.min(maxR, (radiusM / preloadM) * maxR);
        const activeSelfX = spectating && p.spectateTarget ? (p.spectateTarget.pos_x ?? 0) : (p.selfEnu?.x ?? me.pos_x ?? 0);
        const activeSelfY = spectating && p.spectateTarget ? (p.spectateTarget.pos_y ?? 0) : (p.selfEnu?.y ?? me.pos_y ?? 0);
        const selfPt = enuToRadarPx(activeSelfX, activeSelfY, preloadM, half, maxR);
        const radarPlayers = state.players.filter(pl => pl.id !== me.id && (pl.online || pl.is_bot) && pl.hp > 0 && pl.alive !== false);
        const mapRot = headingUp ? -radarYaw : 0;
        const selfConeRot = headingUp ? 0 : radarYaw;
        const outOfPlayZone = me.in_play_zone === false;
        return (
          <div
            className="pointer-events-auto fixed left-3 top-[66px] z-20 flex flex-col items-center gap-1"
          >
            <button
              type="button"
              onPointerDown={e => {
                e.stopPropagation();
                setHeadingUp(v => !v);
              }}
              title={headingUp ? "Heading-up (tap for North-up)" : "North-up (tap for Heading-up)"}
              className="tac-pill relative rounded-full p-1 shadow-[0_6px_24px_rgba(2,6,23,0.75)]"
              style={{ width: size + 8, height: size + 8 }}
            >
              <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full overflow-visible">
                <defs>
                  <clipPath id="bomb-radar-clip">
                    <circle cx={half} cy={half} r={maxR} />
                  </clipPath>
                </defs>
                {/* Fixed dark base */}
                <circle cx={half} cy={half} r={maxR} fill="#07111e" />
                <g transform={`rotate(${mapRot} ${half} ${half})`}>
                  {/* Fixed Pudheri briefing map locked to anchor */}
                  <g clipPath="url(#bomb-radar-clip)">
                    <image
                      href={PUDHERI_BOMB_MAP.imageUrl}
                      x={half - maxR * 1.48}
                      y={half - maxR * 1.05}
                      width={maxR * 2.96}
                      height={maxR * 2.1}
                      preserveAspectRatio="xMidYMid slice"
                      opacity={failedTiles["pudheri"] ? 0 : 0.78}
                      onError={() => setFailedTiles(prev => (prev["pudheri"] ? prev : { ...prev, pudheri: true }))}
                    />
                    <circle cx={half} cy={half} r={maxR} fill="rgba(2,6,23,0.22)" />
                  </g>
                  {/* 150m preload, 55m scan lock, and 30m playable radius rings */}
                  <circle cx={half} cy={half} r={maxR} fill="none" stroke="rgba(148,163,184,0.45)" strokeWidth="1" strokeDasharray="2 2" />
                  <circle cx={half} cy={half} r={scanRingR} fill="none" stroke="rgba(56,189,248,0.68)" strokeWidth="1" />
                  <circle cx={half} cy={half} r={playRingR} fill="none" stroke={outOfPlayZone ? "#f43f5e" : "#fbbf24"} strokeWidth="1.25" />
                  {/* Bomb sites A & B locked to anchor ENU */}
                  {sites.map(sp => {
                    const { px: sx, py: sy } = enuToRadarPx(sp.x, sp.y, preloadM, half, maxR);
                    const armed = bs.bomb_status === "planted" && bs.planted_spot === sp.id;
                    const fill = armed ? "#f43f5e" : "#fbbf24";
                    return (
                      <g key={sp.id}>
                        {armed && (
                          <circle cx={sx} cy={sy} r="10" fill="none" stroke="#f43f5e" strokeWidth="2" className="animate-ping" />
                        )}
                        <circle cx={sx} cy={sy} r="6.2" fill={armed ? "rgba(244,63,94,0.4)" : "rgba(2,6,23,0.78)"} stroke={fill} strokeWidth="1.35" />
                        {armed ? (
                          <image href="/assets/bomb.png" x={sx - 5.5} y={sy - 5.5} width="11" height="11" preserveAspectRatio="xMidYMid meet" />
                        ) : (
                          <text x={sx} y={sy + 2.8} textAnchor="middle" fill="#fff" fontSize="7.6" fontWeight="900">
                            {sp.id}
                          </text>
                        )}
                      </g>
                    );
                  })}
                  {/* Live squad players moving smoothly on the fixed map */}
                  {radarPlayers.map(pl => {
                    const ally = pl.team === myTeam;
                    const { px, py } = enuToRadarPx(pl.pos_x ?? 0, pl.pos_y ?? 0, preloadM, half, maxR);
                    const pyaw = pl.latest_pose?.heading_deg ?? pl.yaw ?? 0;
                    return (
                      <g key={pl.id} transform={`translate(${px}, ${py}) rotate(${pyaw})`}>
                        <path d="M 0 0 L -5 -11 A 12 12 0 0 1 5 -11 Z" fill={ally ? "rgba(34,211,238,0.22)" : "rgba(244,63,94,0.22)"} />
                        <circle r={ally ? 2.6 : 2.8} fill={ally ? "#22d3ee" : "#f43f5e"} stroke="rgba(2,6,23,0.9)" strokeWidth="0.9" />
                      </g>
                    );
                  })}
                  {/* Local player / spectated teammate live blip + heading cone */}
                  <g transform={`translate(${selfPt.px}, ${selfPt.py}) rotate(${headingUp ? radarYaw : selfConeRot})`}>
                    <path d="M 0 0 L -8 -18 A 20 20 0 0 1 8 -18 Z" fill="rgba(52,211,153,0.28)" />
                    <polygon points="0,-5.5 3.6,3.8 0,1.8 -3.6,3.8" fill="#34d399" stroke="rgba(2,6,23,0.9)" strokeWidth="0.6" />
                  </g>
                </g>
                {/* Orientation label */}
                <text x={half} y={9} textAnchor="middle" fill="rgba(226,232,240,0.8)" fontSize="6.5" fontWeight="900">
                  {headingUp ? "HDG" : "N"}
                </text>
                <text x={half} y={size - 1.5} textAnchor="middle" fill="rgba(226,232,240,0.88)" fontSize="6.4" fontWeight="700">
                  {radiusM}/{scanLockM}/{preloadM}m
                </text>
              </svg>
            </button>
            {outOfPlayZone && (
              <div className="pointer-events-none whitespace-nowrap rounded bg-rose-950/90 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-rose-200 ring-1 ring-rose-500/70">
                OUT OF 30M ZONE
              </div>
            )}
          </div>
        );
      })()}

      {/* Team-mode: Minimal unboxed SPECTATING overlay with teammate cycle button */}
      {!editing && spectating && (
        <div className="pointer-events-none fixed inset-x-0 top-1/3 z-20 flex flex-col items-center gap-2 text-center">
          <div className="text-2xl font-black uppercase tracking-[0.22em] text-slate-100 [text-shadow:0_4px_18px_rgba(0,0,0,0.9)]">
            {p.spectateTarget ? `SPECTATING: ${p.spectateTarget.name}` : "SPECTATING"}
          </div>
          <div className="text-xs font-bold uppercase tracking-widest text-slate-300/90 [text-shadow:0_2px_8px_rgba(0,0,0,0.9)]">
            {isBomb
              ? bs?.bomb_status === "planted"
                ? "Bomb planted • Awaiting round end"
                : p.spectateTarget
                  ? "Eliminated • Watching teammate"
                  : "Eliminated • Waiting for next round"
              : p.spectateTarget
                ? "Respawning…"
                : "Eliminated"}
          </div>
          {p.spectateCount > 1 && (
            <button
              onPointerDown={e => {
                e.preventDefault();
                e.stopPropagation();
                p.onCycleSpectate();
              }}
              className="pointer-events-auto mt-1 rounded-full border border-emerald-400/60 bg-slate-950/75 px-4 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-emerald-300 backdrop-blur active:bg-emerald-500/30"
            >
              NEXT
            </button>
          )}
        </div>
      )}

      {/* Right-thumb FIRE button — replaced by circular PLANT hold button with 3s progress ring while BOMB is equipped */}
      {!spectating && (holdingBomb ? (
        <button
          style={posStyle("fire")}
          disabled={!editing && !canPlant}
          onPointerDown={
            editing
              ? startDrag("fire")
              : e => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!canPlant) return;
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  p.onBombPlant(true);
                }
          }
          onPointerMove={onDrag("fire")}
          onPointerUp={editing ? endDrag : e => { e.stopPropagation(); p.onBombPlant(false); }}
          onPointerCancel={editing ? endDrag : () => p.onBombPlant(false)}
          onPointerLeave={editing ? endDrag : () => p.onBombPlant(false)}
          aria-label="Hold to plant bomb"
          className={`tac-btn pointer-events-auto absolute h-24 w-24 border-2 ${
            editing
              ? "edit-ring bg-amber-400/20 text-amber-200"
              : canPlant
                ? plantRingPct > 0
                  ? "border-red-400/90 bg-red-950/65 text-red-100 shadow-[0_0_32px_rgba(239,68,68,0.55)]"
                  : "border-amber-300/90 bg-slate-950/60 text-amber-200 shadow-[0_0_26px_rgba(251,191,36,0.35)] active:bg-amber-500/30"
                : "border-slate-500/40 bg-slate-950/45 text-slate-400 opacity-50"
          }`}
        >
          {/* 3-second circular progress ring */}
          <svg viewBox="0 0 96 96" className="pointer-events-none absolute inset-0 h-full w-full -rotate-90">
            <circle cx="48" cy="48" r={ringR} fill="none" stroke="rgba(148,163,184,0.22)" strokeWidth="4.5" />
            {plantRingPct > 0 && (
              <circle
                cx="48"
                cy="48"
                r={ringR}
                fill="none"
                stroke={plantRingPct > 0.72 ? "#ef4444" : "#fbbf24"}
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={ringC}
                strokeDashoffset={ringC * (1 - plantRingPct)}
              />
            )}
          </svg>
          <div className="relative z-10 flex flex-col items-center gap-0.5">
            <img src="/assets/bomb.png" alt="Bomb" className="h-9 w-9 object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]" />
            <span className="text-[9px] font-black tracking-widest">
              {plantRingPct > 0 ? `${Math.round(plantRingPct * 100)}%` : "PLANT"}
            </span>
          </div>
        </button>
      ) : (
      <button
        style={posStyle("fire")}
        disabled={!editing && !isAlive}
        onPointerDown={
          editing
            ? startDrag("fire")
            : e => {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.setPointerCapture?.(e.pointerId);
                p.onFireDown();
              }
        }
        onPointerMove={onDrag("fire")}
        onPointerUp={editing ? endDrag : e => { e.stopPropagation(); p.onFireUp(); }}
        onPointerCancel={editing ? endDrag : () => p.onFireUp()}
        aria-label="Fire"
        className={`tac-btn pointer-events-auto absolute h-24 w-24 overflow-hidden rounded-full border-0 bg-transparent p-0 transition-transform active:scale-95 ${
          editing
            ? "edit-ring"
            : "drop-shadow-[0_4px_18px_rgba(251,191,36,0.4)] active:drop-shadow-[0_0_24px_rgba(251,191,36,0.8)]"
        }`}
      >
        <img
          src="/assets/btn-fire.png"
          alt="Fire"
          draggable={false}
          className="pointer-events-none h-full w-full select-none object-contain"
        />
      </button>
      ))}

      {/* Optional Left-side FIRE button (PUBG dual-trigger style — hidden while spectating or holding bomb) */}
      {!spectating && !holdingBomb && (settings.leftFire || editing) && (
        <button
          style={{ ...posStyle("fireLeft"), opacity: settings.leftFire ? 1 : 0.4 }}
          disabled={!editing && !me.hp}
          onPointerDown={
            editing
              ? startDrag("fireLeft")
              : e => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  p.onFireDown();
                }
          }
          onPointerMove={onDrag("fireLeft")}
          onPointerUp={editing ? endDrag : e => { e.stopPropagation(); p.onFireUp(); }}
          onPointerCancel={editing ? endDrag : () => p.onFireUp()}
          aria-label="Left fire"
          className={`tac-btn pointer-events-auto absolute h-[74px] w-[74px] overflow-hidden rounded-full border-0 bg-transparent p-0 transition-transform active:scale-95 ${
            editing
              ? "edit-ring"
              : "drop-shadow-[0_4px_14px_rgba(251,191,36,0.35)] active:drop-shadow-[0_0_20px_rgba(251,191,36,0.75)]"
          }`}
        >
          <img
            src="/assets/btn-fire.png"
            alt="Left fire"
            draggable={false}
            className="pointer-events-none h-full w-full select-none object-contain"
          />
          {editing && (
            <span className="absolute inset-x-0 bottom-1 text-center text-[8px] font-black text-amber-200 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
              L-FIRE
            </span>
          )}
        </button>
      )}

      {/* AIM / ADS Scope button (hidden while spectating or holding bomb) */}
      {!spectating && !holdingBomb && (
      <button
        style={posStyle("ads")}
        disabled={!editing && !isAlive}
        onPointerDown={
          editing
            ? startDrag("ads")
            : e => {
                e.preventDefault();
                e.stopPropagation();
                p.onAdsDown();
              }
        }
        onPointerMove={onDrag("ads")}
        onPointerUp={editing ? endDrag : e => { e.stopPropagation(); p.onAdsUp(); }}
        onPointerCancel={editing ? endDrag : () => p.onAdsUp()}
        aria-label="Aim scope"
        aria-pressed={p.ads}
        className={`tac-btn pointer-events-auto absolute h-[68px] w-[68px] overflow-hidden rounded-full border-0 bg-transparent p-0 transition-transform active:scale-95 ${
          editing
            ? "edit-ring"
            : p.ads
              ? "ring-2 ring-amber-300/90 drop-shadow-[0_0_22px_rgba(251,191,36,0.75)]"
              : "drop-shadow-[0_4px_14px_rgba(0,0,0,0.65)]"
        }`}
      >
        <img
          src="/assets/btn-aim.png"
          alt="Aim"
          draggable={false}
          className="pointer-events-none h-full w-full select-none object-contain"
        />
      </button>
      )}

      {/* RELOAD button (hidden while spectating or holding bomb) */}
      {!spectating && !holdingBomb && (
      <button
        style={posStyle("reload")}
        disabled={!editing && !isAlive}
        onPointerDown={
          editing
            ? startDrag("reload")
            : e => {
                e.preventDefault();
                e.stopPropagation();
                p.onReload();
              }
        }
        onPointerMove={onDrag("reload")}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        aria-label="Reload"
        className={`tac-btn pointer-events-auto absolute h-[62px] w-[62px] overflow-visible rounded-full border-0 bg-transparent p-0 transition-transform active:scale-95 ${
          editing
            ? "edit-ring"
            : me.reloading
              ? "drop-shadow-[0_0_20px_rgba(34,211,238,0.75)]"
              : me.ammo === 0
                ? "ring-2 ring-rose-400/90 drop-shadow-[0_0_18px_rgba(244,63,94,0.75)]"
                : "drop-shadow-[0_4px_14px_rgba(0,0,0,0.65)]"
        }`}
      >
        <img
          src="/assets/btn-reload.png"
          alt="Reload"
          draggable={false}
          className={`pointer-events-none h-full w-full select-none rounded-full object-contain ${me.reloading ? "animate-spin" : ""}`}
        />
        {!editing && (
          <span className="absolute -bottom-1 -right-1 rounded-full border border-slate-700 bg-slate-950 px-1.5 text-[9px] font-black text-amber-300">
            {me.ammo}
          </span>
        )}
      </button>
      )}

      {/* Bottom-center Weapon Switch + Ammo pip bar (hidden while spectating; ammo readout hidden while BOMB is equipped) */}
      {!spectating && (
      <div className="safe pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5">
        {!holdingBomb && (
        <div className="tac-pill flex flex-col items-center gap-1 px-3.5 py-1.5">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-cyan-300">
              {WEAPON_STATS[p.weapon].label}
            </span>
            <span className={`font-mono text-base font-black leading-none ${me.ammo <= 3 ? "text-rose-400" : "text-white"}`}>
              {me.reloading ? "RELOAD" : me.ammo}
            </span>
            {!me.reloading && <span className="font-mono text-[11px] font-bold text-slate-400">/ 12</span>}
          </div>
          <div className="flex gap-1">
            {Array.from({ length: 12 }, (_, i) => (
              <span
                key={i}
                className={`h-2 w-1.5 rounded-[2px] transition-colors ${
                  me.reloading
                    ? "animate-pulse bg-cyan-400/50"
                    : i < me.ammo
                      ? me.ammo <= 3
                        ? "bg-rose-400"
                        : "bg-amber-300"
                      : "bg-slate-700/80"
                }`}
              />
            ))}
          </div>
        </div>
        )}
        {!editing && (p.ownedWeapons.length > 1 || isCarrier) && (
          <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-slate-400/25 bg-slate-950/65 p-1 backdrop-blur-md">
            {p.ownedWeapons.map((w, idx) => (
              <button
                key={w}
                onPointerDown={e => { e.preventDefault(); e.stopPropagation(); p.onSelectWeapon(w); }}
                className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider transition ${
                  !p.bombEquipped && p.weapon === w
                    ? "bg-amber-400 text-slate-950 shadow-[0_0_12px_rgba(251,191,36,0.45)]"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                <span className="hidden text-[9px] opacity-65 md:inline">{idx + 1}</span>
                {w === "burst" ? "BURST" : w === "plasma" ? "PLASMA" : w.toUpperCase()}
              </button>
            ))}
            {isCarrier && (
              <button
                onPointerDown={e => { e.preventDefault(); e.stopPropagation(); p.onSelectBomb(); }}
                className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider transition ${
                  p.bombEquipped
                    ? "bg-red-500 text-white shadow-[0_0_12px_rgba(239,68,68,0.6)]"
                    : "text-amber-300 hover:text-white"
                }`}
              >
                <img src="/assets/bomb.png" alt="" className="h-3.5 w-3.5 object-contain" />
                <span>BOMB</span>
              </button>
            )}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
