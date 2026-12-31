import { useEffect, useState } from "react";
import { PUDHERI_BOMB_MAP } from "../data/bombMaps";
import {
  computeCalibrationFromPins,
  getActiveMapConfig,
  loadMapCalibration,
  MAP_CONFIG,
  saveMapCalibration,
} from "../utils/mapSync";
import { HEX, State, Team } from "../types";

interface Props {
  state: State;
  you: string;
  fullscreen: boolean;
  send(m: object): void;
  onLeave(): void;
  onFullscreen(): void;
}

export default function BombLobby({ state, you, fullscreen, send, onLeave, onFullscreen }: Props) {
  const [copied, setCopied] = useState(false);
  const [calOpen, setCalOpen] = useState(false);
  const [calSite, setCalSite] = useState<"A" | "B">("A");
  const [pinA, setPinA] = useState(() => ({
    gps: { ...MAP_CONFIG.anchorGPS },
    pixel: { ...(loadMapCalibration()?.anchorPixel ?? MAP_CONFIG.anchorPixel) },
  }));
  const [pinB, setPinB] = useState(() => ({
    gps: { lat: PUDHERI_BOMB_MAP.sites[1].lat, lng: PUDHERI_BOMB_MAP.sites[1].lng },
    pixel: { x: 804, y: 460 },
  }));
  const [activeCal, setActiveCal] = useState(() => getActiveMapConfig());
  const host = state.host === you;
  const bs = state.bomb_state;
  const isStaging = bs?.phase === "staging";
  const isStagingFailed = bs?.phase === "staging_failed";
  const stagingRemaining = Math.max(0, bs?.staging_remaining_s ?? 0);

  // Stream live GPS pose_update while in BombLobby so players standing in their spawn turn green.
  useEffect(() => {
    if (!("geolocation" in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      pos => {
        const { latitude, longitude, accuracy, heading } = pos.coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
        send({
          type: "pose_update",
          lat: latitude,
          lng: longitude,
          accuracy_m: typeof accuracy === "number" && Number.isFinite(accuracy) ? Math.round(accuracy * 10) / 10 : null,
          heading_deg: typeof heading === "number" && Number.isFinite(heading) ? Math.round(heading * 10) / 10 : 0,
          ts: Date.now(),
        });
      },
      () => {
        /* GPS denied or unavailable */
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 8000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [send]);
  const attackers = state.players.filter(p => (p.team ?? "attackers") === "attackers");
  const rescuers = state.players.filter(p => p.team === "rescuers");
  const slotsOpen = state.players.length < 16;
  const me = state.players.find(p => p.id === you);
  const myTeam: Team = me?.team ?? "attackers";

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(state.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  const renderColumn = (team: Team, title: string, accent: string, borderCls: string, members: typeof state.players) => {
    const other: Team = team === "attackers" ? "rescuers" : "attackers";
    const isMyTeam = myTeam === team;
    return (
      <section className={`glass flex min-h-0 flex-col gap-2.5 border ${borderCls} bg-slate-950/75 p-3.5`}>
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
          <div>
            <h2 className="text-sm font-black uppercase tracking-[0.18em]" style={{ color: accent }}>
              {title}
            </h2>
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              {members.length} / 8 READY
            </div>
          </div>
          {!isMyTeam && (
            <button
              onClick={() => send({ type: "switch_team", team })}
              className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-white hover:bg-white/20"
            >
              Join Team
            </button>
          )}
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
          {members.map(pl => {
            const canMove = host || pl.id === you;
            return (
              <div
                key={pl.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-900/75 px-2.5 py-2 text-xs font-bold"
                style={{ opacity: pl.online || pl.is_bot ? 1 : 0.45 }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      background: pl.is_bot ? accent : HEX[pl.color],
                      boxShadow: `0 0 8px ${pl.is_bot ? accent : HEX[pl.color]}`,
                    }}
                  />
                  <span className="truncate text-white">{pl.name}</span>
                  {pl.id === you && <span className="text-[10px] text-cyan-300">(YOU)</span>}
                  {pl.id === state.host && <span className="text-[10px] text-amber-300">HOST</span>}
                  {pl.is_bot && (
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-slate-300">
                      BOT
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {(isStaging || isStagingFailed) && (
                    pl.in_spawn || pl.is_bot ? (
                      <span
                        title="In spawn zone"
                        className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-black text-emerald-300"
                      >
                        ✓
                      </span>
                    ) : (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-black text-amber-300">
                        {typeof pl.dist_to_spawn_m === "number" ? `${Math.ceil(pl.dist_to_spawn_m)}m` : "NO GPS"}
                      </span>
                    )
                  )}
                  {host && canMove && !isStaging && (
                    <button
                      onClick={() => send({ type: "switch_team", target_id: pl.id, team: other })}
                      title={`Move to ${other}`}
                      className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[9px] font-black uppercase text-slate-300 hover:bg-white/15 hover:text-white"
                    >
                      ⇄
                    </button>
                  )}
                  {host && pl.is_bot && (
                    <button
                      onClick={() => send({ type: "remove_bot", bot_id: pl.id })}
                      title="Remove bot"
                      className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-black text-rose-300 hover:bg-rose-500/30"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {!members.length && (
            <div className="py-6 text-center text-xs font-bold uppercase tracking-widest text-slate-500">
              No players yet
            </div>
          )}
        </div>

        {host && slotsOpen && (
          <button
            onClick={() => send({ type: "add_bot", team })}
            className="w-full rounded-lg border border-dashed border-white/25 bg-white/5 py-2 text-[11px] font-black uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/50 hover:bg-white/10"
          >
            + Add Bot
          </button>
        )}
      </section>
    );
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-slate-950 text-white">
      <img
        src={PUDHERI_BOMB_MAP.imageUrl}
        alt="Operation Pudheri tactical briefing map"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-45"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/85 via-slate-950/55 to-slate-950/90" />

      {/* Top header */}
      <header className="safe relative z-10 flex items-center justify-between gap-3 border-b border-white/10 bg-slate-950/55 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="leading-none">
            <h1 className="text-lg font-black italic tracking-wide text-white sm:text-xl">
              BOMB <span className="text-red-500">MODE</span>
            </h1>
            <div className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.22em] text-slate-400">
              {PUDHERI_BOMB_MAP.name} • 30m / 55m / 150m • Sites A &amp; B • 1-Life
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {host && (
            <button
              onClick={() => setCalOpen(v => !v)}
              className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider transition ${
                calOpen
                  ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                  : "border-white/20 bg-slate-900/75 text-slate-300 hover:border-cyan-400/60"
              }`}
            >
              CALIBRATE MAP (A/B)
            </button>
          )}
          <button
            onClick={copyCode}
            className="flex items-center gap-2 rounded-lg border border-amber-400/45 bg-amber-400/15 px-3 py-1.5 text-xs font-black tracking-[0.22em] text-amber-200 hover:bg-amber-400/25"
          >
            <span className="font-mono">{state.code}</span>
            <span className="text-[9px] tracking-wider opacity-80">{copied ? "COPIED" : "COPY"}</span>
          </button>
          <button
            onClick={onFullscreen}
            title={fullscreen ? "Exit fullscreen" : "Fullscreen landscape"}
            className="rounded-lg border border-white/20 bg-slate-900/75 px-2.5 py-1.5 text-xs font-black text-slate-200 hover:border-amber-400/70"
          >
            ⛶
          </button>
        </div>
      </header>

      {/* Staging / Staging Failed banner */}
      {isStaging && (
        <div className="relative z-10 border-b border-amber-400/40 bg-amber-950/75 px-4 py-2 text-center backdrop-blur-md">
          <div className="font-mono text-sm font-black uppercase tracking-[0.2em] text-amber-200 sm:text-base">
            GET TO YOUR SPAWN — 00:{String(stagingRemaining).padStart(2, "0")}
          </div>
          <div className="mt-0.5 text-[10px] font-bold uppercase tracking-widest text-amber-100/80">
            Attackers (red) &amp; Rescuers (cyan) must reach their 10m spawn zone to go live
          </div>
        </div>
      )}
      {isStagingFailed && (
        <div className="relative z-10 border-b border-rose-500/60 bg-rose-950/85 px-4 py-2 text-center backdrop-blur-md">
          <div className="text-sm font-black uppercase tracking-[0.18em] text-rose-100 sm:text-base">
            MATCH CANCELLED — NOT IN SPAWN
          </div>
          {bs?.spawn_missing && bs.spawn_missing.length > 0 && (
            <div className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-200/90">
              Missing: {bs.spawn_missing.join(", ")}
            </div>
          )}
        </div>
      )}

      {/* Two-team columns */}
      <div className="safe relative z-10 grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto px-4 py-3 landscape:grid-cols-2 sm:grid-cols-2">
        {renderColumn("attackers", "Attackers", "#fbbf24", "border-amber-400/35", attackers)}
        {renderColumn("rescuers", "Rescuers", "#22d3ee", "border-cyan-400/35", rescuers)}
      </div>

      {/* Host-only 2-point map calibration modal (re-solves metersPerPixel & mapRotationRad on-site) */}
      {host && calOpen && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-slate-950/80 p-3 backdrop-blur-sm">
          <div className="glass flex w-full max-w-xl flex-col gap-3 border border-cyan-400/40 bg-slate-950/95 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
                Calibrate Map (Site A / Site B)
              </div>
              <button
                onClick={() => setCalOpen(false)}
                className="rounded border border-white/15 px-2 py-0.5 text-xs font-bold text-slate-300 hover:bg-white/10"
              >
                ✕
              </button>
            </div>
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider">
              <button
                onClick={() => setCalSite("A")}
                className={`rounded px-2.5 py-1 ${calSite === "A" ? "bg-amber-400 text-slate-950" : "bg-white/10 text-slate-300"}`}
              >
                Tap Pin A
              </button>
              <button
                onClick={() => setCalSite("B")}
                className={`rounded px-2.5 py-1 ${calSite === "B" ? "bg-cyan-400 text-slate-950" : "bg-white/10 text-slate-300"}`}
              >
                Tap Pin B
              </button>
              <span className="ml-auto font-mono text-slate-300">
                {activeCal.metersPerPixel.toFixed(4)} m/px • {((activeCal.mapRotationRad * 180) / Math.PI).toFixed(1)}°
              </span>
            </div>
            <div
              className="relative aspect-[16/9] w-full cursor-crosshair overflow-hidden rounded-lg border border-white/15 bg-slate-900"
              onPointerDown={e => {
                const r = e.currentTarget.getBoundingClientRect();
                const px = Math.round(((e.clientX - r.left) / r.width) * MAP_CONFIG.imageWidth);
                const py = Math.round(((e.clientY - r.top) / r.height) * MAP_CONFIG.imageHeight);
                const nextA = calSite === "A" ? { ...pinA, pixel: { x: px, y: py } } : pinA;
                const nextB = calSite === "B" ? { ...pinB, pixel: { x: px, y: py } } : pinB;
                if (calSite === "A") setPinA(nextA);
                else setPinB(nextB);
                const solved = computeCalibrationFromPins(nextA, nextB);
                setActiveCal({ ...MAP_CONFIG, ...solved });
              }}
            >
              <img src={PUDHERI_BOMB_MAP.imageUrl} alt="Calibration preview" className="h-full w-full object-fill opacity-90" />
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-amber-300 bg-amber-400/30 px-1 text-[9px] font-black text-white"
                style={{
                  left: `${(pinA.pixel.x / MAP_CONFIG.imageWidth) * 100}%`,
                  top: `${(pinA.pixel.y / MAP_CONFIG.imageHeight) * 100}%`,
                }}
              >
                A
              </div>
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-cyan-300 bg-cyan-400/30 px-1 text-[9px] font-black text-white"
                style={{
                  left: `${(pinB.pixel.x / MAP_CONFIG.imageWidth) * 100}%`,
                  top: `${(pinB.pixel.y / MAP_CONFIG.imageHeight) * 100}%`,
                }}
              >
                B
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => {
                  saveMapCalibration(null);
                  setActiveCal(MAP_CONFIG);
                  setPinA({ gps: { ...MAP_CONFIG.anchorGPS }, pixel: { ...MAP_CONFIG.anchorPixel } });
                  setPinB({
                    gps: { lat: PUDHERI_BOMB_MAP.sites[1].lat, lng: PUDHERI_BOMB_MAP.sites[1].lng },
                    pixel: { x: 804, y: 460 },
                  });
                }}
                className="rounded-lg border border-white/20 px-3 py-1.5 text-[10px] font-black uppercase text-slate-300 hover:bg-white/10"
              >
                Reset
              </button>
              <button
                onClick={() => {
                  const solved = computeCalibrationFromPins(pinA, pinB);
                  saveMapCalibration(solved);
                  setActiveCal({ ...MAP_CONFIG, ...solved });
                  setCalOpen(false);
                }}
                className="rounded-lg bg-cyan-500 px-4 py-1.5 text-[10px] font-black uppercase text-slate-950 hover:bg-cyan-400"
              >
                Save Calibration
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer actions */}
      <footer className="safe relative z-10 flex items-center justify-between gap-3 border-t border-white/10 bg-slate-950/65 px-4 py-3 backdrop-blur-md">
        <button
          onClick={onLeave}
          className="btn rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-slate-200 hover:border-rose-400/60 hover:text-rose-200"
        >
          Leave Room
        </button>

        <div className="hidden text-center text-[10px] font-bold uppercase tracking-widest text-slate-400 sm:block">
          {state.players.length} / 16 Players • 5:00 Plant • 8s Defuse
        </div>

        <div className="flex items-center gap-2">
          {host && (isStaging || isStagingFailed) && (
            <button
              onClick={() => send({ type: "start_bomb_match", force_start_override: true })}
              title="Indoor/remote testing override"
              className="btn rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-amber-200 hover:bg-amber-500/25"
            >
              Force Start
            </button>
          )}
          <button
            disabled={!host}
            onClick={() => send({ type: "start_bomb_match" })}
            className="btn rounded-xl bg-gradient-to-r from-red-600 to-rose-500 px-8 py-2.5 text-sm font-black uppercase tracking-[0.16em] text-white shadow-[0_0_24px_rgba(220,38,38,0.45)] hover:brightness-110 disabled:opacity-40"
          >
            {!host
              ? "Waiting for Host"
              : isStagingFailed
                ? "RETRY 60s"
                : isStaging
                  ? `STAGING ${stagingRemaining}s`
                  : "Start Match"}
          </button>
        </div>
      </footer>
    </div>
  );
}
