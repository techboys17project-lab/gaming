import { useState } from "react";
import { ArenaTeam, HEX, State } from "../types";

interface Props {
  state: State;
  you: string;
  fullscreen: boolean;
  send(m: object): void;
  onLeave(): void;
  onFullscreen(): void;
}

const TEAMS: { id: ArenaTeam; label: string; accent: string; border: string }[] = [
  { id: "team1", label: "Team 1", accent: "#22d3ee", border: "border-cyan-400/35" },
  { id: "team2", label: "Team 2", accent: "#fbbf24", border: "border-amber-400/35" },
  { id: "team3", label: "Team 3", accent: "#e879f9", border: "border-fuchsia-400/35" },
  { id: "team4", label: "Team 4", accent: "#a3e635", border: "border-lime-400/35" },
];

const MAX_PER_TEAM = 4;

export default function ArenaLobby({ state, you, fullscreen, send, onLeave, onFullscreen }: Props) {
  const [copied, setCopied] = useState(false);
  const host = state.host === you;
  const me = state.players.find(p => p.id === you);
  const myTeam = (me?.team && TEAMS.some(t => t.id === me.team) ? me.team : "team1") as ArenaTeam;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(state.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-slate-950 text-white">
      <img
        src="/lobby-bg.jpg"
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-45 blur-[2px]"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/85 via-slate-950/65 to-slate-950/90" />

      {/* Header */}
      <header className="safe relative z-10 flex items-center justify-between gap-3 border-b border-white/10 bg-slate-950/55 px-4 py-2.5 backdrop-blur-md">
        <div className="leading-none">
          <h1 className="text-lg font-black italic tracking-wide text-white sm:text-xl">
            ARENA <span className="text-red-500">LOBBY</span>
          </h1>
          <div className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.22em] text-slate-400">
            4 Teams • Max 4 Per Team • {state.players.length}/16 Players
          </div>
        </div>

        <div className="flex items-center gap-2">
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

      {/* 2x2 4-Team Grid */}
      <main className="relative z-10 grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 sm:grid-cols-2 sm:p-4">
        {TEAMS.map(t => {
          const members = state.players.filter(p => p.team === t.id);
          const count = typeof state.team_counts?.[t.id] === "number" ? state.team_counts[t.id] : members.length;
          const isFull = count >= MAX_PER_TEAM;
          const isMyTeam = myTeam === t.id;
          return (
            <section
              key={t.id}
              className={`glass flex min-h-0 flex-col gap-2 border ${t.border} bg-slate-950/75 p-3`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ background: t.accent, boxShadow: `0 0 8px ${t.accent}` }}
                  />
                  <h2 className="text-xs font-black uppercase tracking-[0.18em]" style={{ color: t.accent }}>
                    {t.label}
                  </h2>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-black ${
                      isFull ? "bg-rose-500/25 text-rose-300" : "bg-white/10 text-slate-200"
                    }`}
                  >
                    {count}/{MAX_PER_TEAM}
                  </span>
                </div>
                {!isMyTeam && (
                  <button
                    disabled={isFull}
                    onClick={() => send({ type: "switch_team", team: t.id })}
                    className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-white hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isFull ? "Full" : "Join"}
                  </button>
                )}
              </div>

              <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
                {members.map(pl => (
                  <div
                    key={pl.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-900/75 px-2.5 py-1.5 text-xs font-bold"
                    style={{ opacity: pl.online || pl.is_bot ? 1 : 0.45 }}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          background: pl.is_bot ? t.accent : HEX[pl.color],
                          boxShadow: `0 0 6px ${pl.is_bot ? t.accent : HEX[pl.color]}`,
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
                ))}
                {!members.length && (
                  <div className="py-4 text-center text-[10px] font-bold uppercase tracking-widest text-slate-500">
                    Open slots
                  </div>
                )}
              </div>

              {host && !isFull && (
                <button
                  onClick={() => send({ type: "add_bot", team: t.id })}
                  className="w-full rounded-lg border border-dashed border-white/25 bg-white/5 py-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/50 hover:bg-white/10"
                >
                  + Add Bot
                </button>
              )}
            </section>
          );
        })}
      </main>

      {/* Footer */}
      <footer className="safe relative z-10 flex items-center justify-between gap-3 border-t border-white/10 bg-slate-950/65 px-4 py-2.5 backdrop-blur-md">
        <button
          onClick={onLeave}
          className="rounded-lg border border-white/20 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-wider text-slate-200 hover:bg-white/15"
        >
          Leave
        </button>
        {host ? (
          <button
            onClick={() => send({ type: "start_arena_match" })}
            className="rounded-lg bg-red-600 px-6 py-2 text-xs font-black uppercase tracking-[0.2em] text-white shadow-[0_0_20px_rgba(220,38,38,0.5)] transition hover:bg-red-500"
          >
            Start Arena Match
          </button>
        ) : (
          <span className="text-xs font-bold uppercase tracking-widest text-slate-400">
            Waiting for host to start…
          </span>
        )}
      </footer>
    </div>
  );
}
