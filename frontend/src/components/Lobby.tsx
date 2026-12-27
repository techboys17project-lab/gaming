import { useState } from "react";
import { Color, HEX, Mode, State } from "../types";

interface Props {
  state: State | null;
  you: string;
  room: string;
  name: string;
  color: Color;
  fullscreen: boolean;
  setName(n: string): void;
  setColor(c: Color): void;
  join(c: string): void;
  leave(): void;
  send(m: object): void;
  onFullscreen(): void;
}

const COLOR_LABELS: Record<Color, string> = {
  cyan: "CYAN",
  magenta: "MAGENTA",
  amber: "AMBER",
  lime: "LIME",
};

export default function Lobby(p: Props) {
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<Mode>("coop");
  const [copied, setCopied] = useState(false);

  const create = () => {
    const c = Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(Math.random() * 24)]).join("");
    p.join(c);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(p.room);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable */
    }
  };

  const host = p.state?.host === p.you;
  const teamHex = HEX[p.color];

  return (
    <div className="lobby-bg relative flex h-full w-full flex-col overflow-hidden">
      {/* Subtle tactical grid backdrop */}
      <div className="lobby-grid pointer-events-none absolute inset-0 opacity-70" />

      {/* Top tactical header bar */}
      <header className="safe relative z-10 flex items-center justify-between gap-3 border-b border-slate-700/40 bg-slate-950/45 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <div
            className="grid h-8 w-8 place-items-center rounded-lg border text-sm font-black"
            style={{ borderColor: `${teamHex}88`, background: `${teamHex}22`, color: teamHex }}
          >
            LW
          </div>
          <div className="leading-none">
            <h1 className="text-lg font-black italic tracking-wide text-white sm:text-xl">
              LIGHT WARS <span className="text-cyan-300">AR</span>
            </h1>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
              {p.room ? `ROOM ${p.room}` : "READY TO DEPLOY"}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={p.onFullscreen}
            title={p.fullscreen ? "Exit fullscreen" : "Fullscreen landscape"}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-black uppercase tracking-wider transition ${
              p.fullscreen
                ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
                : "border-amber-400/70 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25"
            }`}
          >
            <span>{p.fullscreen ? "⛶" : "⛶"}</span>
            <span className="hidden sm:inline">{p.fullscreen ? "Full ON" : "Fullscreen"}</span>
          </button>
        </div>
      </header>

      {/* Main content area — clean 2-column tactical layout in landscape */}
      <div className="safe relative z-10 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-5xl flex-col justify-center gap-3 py-1">
          {/* Portrait mobile rotate nudge */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-amber-950/35 px-3 py-2 text-xs text-amber-100 landscape:hidden sm:hidden">
            <span>Best played in <strong>fullscreen landscape</strong>.</span>
            <button
              onClick={p.onFullscreen}
              className="shrink-0 rounded-full bg-amber-400 px-3 py-1 text-[10px] font-black uppercase text-slate-950"
            >
              Rotate / Full
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 landscape:grid-cols-12 md:grid-cols-12">
            {/* LEFT PANEL — Operator Profile & Loadout */}
            <section className="glass flex flex-col justify-between gap-3 p-3.5 sm:p-4 landscape:col-span-6 md:col-span-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">Operator</span>
                  <span
                    className="rounded-full border px-2 py-0.5 text-[10px] font-black uppercase tracking-wider"
                    style={{ borderColor: `${teamHex}88`, color: teamHex, background: `${teamHex}18` }}
                  >
                    {COLOR_LABELS[p.color]} SQUAD
                  </span>
                </div>

                {/* Callsign input */}
                <div className="relative">
                  <input
                    value={p.name}
                    onChange={e => p.setName(e.target.value)}
                    maxLength={16}
                    placeholder="Enter your callsign"
                    className="w-full rounded-xl border border-slate-600/60 bg-slate-950/75 px-3.5 py-2.5 text-base font-bold text-white placeholder-slate-500 outline-none transition focus:border-cyan-400/80"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[10px] text-slate-500">
                    {p.name.length}/16
                  </span>
                </div>

                {/* Squad color swatches */}
                <div className="grid grid-cols-4 gap-2">
                  {(Object.keys(HEX) as Color[]).map(c => {
                    const active = p.color === c;
                    return (
                      <button
                        key={c}
                        aria-label={c}
                        onClick={() => p.setColor(c)}
                        className={`flex flex-col items-center justify-center rounded-xl border-2 py-2 transition ${
                          active ? "scale-[1.03] border-white shadow-lg" : "border-transparent opacity-75 hover:opacity-100"
                        }`}
                        style={{
                          background: `linear-gradient(160deg, ${HEX[c]}33, #020617)`,
                          boxShadow: active ? `0 0 18px ${HEX[c]}55` : undefined,
                        }}
                      >
                        <span className="h-4 w-4 rounded-full border border-white/40" style={{ background: HEX[c] }} />
                        <span className="mt-1 text-[9px] font-black tracking-wider text-slate-200">
                          {COLOR_LABELS[c]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Loadout Preview Strip */}
              <div className="grid grid-cols-2 gap-2 border-t border-slate-700/50 pt-3">
                <div className="flex flex-col items-center rounded-xl border border-slate-700/50 bg-slate-950/55 p-2">
                  <img
                    src="/weapons/pistol.png"
                    alt="Pistol"
                    className="h-12 w-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.65)]"
                  />
                  <div className="mt-1 flex w-full items-center justify-between text-[10px] font-black">
                    <span className="text-slate-200">PISTOL</span>
                    <span className="font-mono text-amber-300">+5 / -30</span>
                  </div>
                </div>
                <div className="flex flex-col items-center rounded-xl border border-slate-700/50 bg-slate-950/55 p-2">
                  <img
                    src="/weapons/sniper.png"
                    alt="Sniper"
                    className="h-12 w-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.65)]"
                  />
                  <div className="mt-1 flex w-full items-center justify-between text-[10px] font-black">
                    <span className="text-slate-200">SNIPER</span>
                    <span className="font-mono text-cyan-300">+20 / -60</span>
                  </div>
                </div>
              </div>
            </section>

            {/* RIGHT PANEL — Deploy / Room Console */}
            <section className="glass flex flex-col justify-between gap-3 p-3.5 sm:p-4 landscape:col-span-6 md:col-span-6">
              {!p.room ? (
                <>
                  <div className="space-y-3">
                    <div className="text-[11px] font-black uppercase tracking-widest text-slate-400">
                      Deploy to Arena
                    </div>

                    <button
                      onClick={create}
                      className="btn w-full rounded-xl bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-400 py-3.5 text-base font-black uppercase tracking-wider text-slate-950 shadow-[0_0_24px_rgba(251,191,36,0.35)] hover:brightness-110"
                    >
                      Create Room
                    </button>

                    <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      <span className="h-px flex-1 bg-slate-700/70" />
                      or join squad
                      <span className="h-px flex-1 bg-slate-700/70" />
                    </div>

                    <div className="flex gap-2">
                      <input
                        value={code}
                        onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
                        maxLength={4}
                        placeholder="CODE"
                        className="min-w-0 flex-1 rounded-xl border border-slate-600/60 bg-slate-950/75 px-3 py-2.5 text-center font-mono text-2xl font-black tracking-[0.28em] text-amber-300 placeholder-slate-600 outline-none focus:border-fuchsia-400/80"
                      />
                      <button
                        disabled={code.length !== 4}
                        onClick={() => p.join(code)}
                        className="btn rounded-xl bg-fuchsia-500 px-6 text-sm font-black uppercase tracking-wider text-white shadow-[0_0_20px_rgba(217,70,239,0.3)] hover:bg-fuchsia-400"
                      >
                        Join
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 border-t border-slate-700/50 pt-3 text-center text-[10px] font-bold text-slate-400">
                    <div className="rounded-lg bg-slate-950/50 py-1.5">
                      <div className="text-xs font-black text-cyan-300">AR + GYRO</div>
                      <div>Real aim</div>
                    </div>
                    <div className="rounded-lg bg-slate-950/50 py-1.5">
                      <div className="text-xs font-black text-amber-300">CO-OP / PvP</div>
                      <div>Up to 16</div>
                    </div>
                    <div className="rounded-lg bg-slate-950/50 py-1.5">
                      <div className="text-xs font-black text-emerald-300">1.0s BOLT</div>
                      <div>Sniper CD</div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-2.5">
                    {/* Room code + copy button */}
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-slate-950/70 px-3.5 py-2">
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Room Code</div>
                        <div className="font-mono text-3xl font-black tracking-[0.26em] text-amber-300">{p.room}</div>
                      </div>
                      <button
                        onClick={copyCode}
                        className="rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-amber-200 hover:bg-amber-400/25"
                      >
                        {copied ? "Copied!" : "Copy"}
                      </button>
                    </div>

                    {/* Squad Roster */}
                    <div className="max-h-28 space-y-1 overflow-y-auto rounded-xl border border-slate-700/50 bg-slate-950/50 p-2">
                      {p.state?.players.map(x => (
                        <div
                          key={x.id}
                          className="flex items-center justify-between rounded-lg bg-slate-900/65 px-2.5 py-1.5 text-xs font-bold"
                          style={{ opacity: x.online ? 1 : 0.45 }}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ background: HEX[x.color], boxShadow: `0 0 8px ${HEX[x.color]}` }}
                            />
                            <span className="text-white">{x.name}</span>
                            {x.id === p.you && <span className="text-[10px] text-cyan-300">(YOU)</span>}
                          </div>
                          <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                            {x.id === p.state?.host ? "HOST" : x.online ? "READY" : "OFFLINE"}
                          </span>
                        </div>
                      )) ?? <div className="py-2 text-center text-xs text-slate-400">Connecting…</div>}
                    </div>

                    {/* Mode Toggle (Host) */}
                    {host && (
                      <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950/65 p-1">
                        {(["coop", "pvp"] as Mode[]).map(m => (
                          <button
                            key={m}
                            onClick={() => setMode(m)}
                            className={`rounded-lg py-2 text-xs font-black uppercase tracking-wider transition ${
                              mode === m
                                ? "bg-fuchsia-500 text-white shadow-[0_0_16px_rgba(217,70,239,0.35)]"
                                : "text-slate-400 hover:text-white"
                            }`}
                          >
                            {m === "coop" ? "Drone Waves" : "PvP Lock-On"}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex gap-2">
                    <button
                      onClick={p.leave}
                      className="btn rounded-xl border border-slate-600/60 bg-slate-900/70 px-4 py-3 text-xs font-black uppercase tracking-wider text-slate-300 hover:border-rose-400/60 hover:text-rose-200"
                    >
                      Leave
                    </button>
                    <button
                      disabled={!host}
                      onClick={() => p.send({ type: "start_match", mode })}
                      className="btn flex-1 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 py-3 text-sm font-black uppercase tracking-wider text-slate-950 shadow-[0_0_24px_rgba(34,211,238,0.35)] hover:brightness-110"
                    >
                      {host ? "Start Match" : "Waiting for Host"}
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
