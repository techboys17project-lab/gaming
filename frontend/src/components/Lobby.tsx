import { useEffect, useRef, useState } from "react";
import { loadAvatar, processAvatarFile, saveAvatar } from "../avatar";
import { loadSettings, saveSettings } from "../settings";
import { AdsMode, Color, CrosshairColor, CrosshairStyle, HEX, HudSettings, Mode, State } from "../types";

interface Props {
  state: State | null;
  you: string;
  room: string;
  name: string;
  color: Color;
  coins: number;
  fullscreen: boolean;
  setName(n: string): void;
  setColor(c: Color): void;
  join(c: string, autoCoop?: boolean): void;
  leave(): void;
  send(m: object): void;
  onOpenArmory(): void;
  onFullscreen(): void;
}

type MenuTab = "solo" | "multi" | "profile" | "settings";

const COLOR_LABELS: Record<Color, string> = {
  cyan: "CYAN",
  magenta: "MAGENTA",
  amber: "AMBER",
  lime: "LIME",
};

const CH_STYLES: { id: CrosshairStyle; label: string }[] = [
  { id: "cross", label: "Cross" },
  { id: "dot", label: "Dot" },
  { id: "brackets", label: "Scope" },
];

const CH_COLORS: { id: CrosshairColor; label: string; swatch: string }[] = [
  { id: "white", label: "White", swatch: "#f8fafc" },
  { id: "cyan", label: "Cyan", swatch: "#22d3ee" },
  { id: "lime", label: "Green", swatch: "#a3e635" },
  { id: "team", label: "Team", swatch: "linear-gradient(135deg,#22d3ee,#e879f9,#fbbf24)" },
];

const makeCode = () =>
  Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(Math.random() * 24)]).join("");

const SoloIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden="true">
    <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" />
  </svg>
);

const MultiIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" strokeLinecap="round" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" strokeLinecap="round" />
  </svg>
);

const ProfileIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5" aria-hidden="true">
    <circle cx="12" cy="8" r="4" />
    <path d="M4 20a8 8 0 0 1 16 0" strokeLinecap="round" />
  </svg>
);

const GearIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
    <circle cx="12" cy="12" r="3" />
    <path
      d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const TargetIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-6 w-6" aria-hidden="true">
    <circle cx="12" cy="12" r="7" />
    <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
    <path d="M12 2v4M12 18v4M2 12h4M18 12h4" strokeLinecap="round" />
  </svg>
);

export default function Lobby(p: Props) {
  const [tab, setTab] = useState<MenuTab>(p.room ? "multi" : "solo");
  const [panelOpen, setPanelOpen] = useState<boolean>(Boolean(p.room));
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<Mode>("coop");
  const [copied, setCopied] = useState(false);
  const [settings, setSettings] = useState<HudSettings>(() => loadSettings());
  const [avatar, setAvatar] = useState<string | null>(() => loadAvatar());
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    if (p.room) {
      setTab("multi");
      setPanelOpen(true);
    }
  }, [p.room]);

  const host = p.state?.host === p.you;
  const teamHex = HEX[p.color];

  const selectTab = (next: MenuTab) => {
    setTab(next);
    if (next === "solo") {
      setPanelOpen(false);
    } else {
      setPanelOpen(true);
    }
  };

  const handlePlay = () => {
    if (p.room) {
      if (host) p.send({ type: "start_match", mode });
      else {
        setTab("multi");
        setPanelOpen(true);
      }
      return;
    }
    if (tab === "multi") {
      setPanelOpen(true);
      return;
    }
    // Single Player quick launch: create solo room and auto-start drone waves.
    p.join(makeCode(), true);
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

  const updateSettings = (patch: Partial<HudSettings>) => setSettings(s => ({ ...s, ...patch }));

  const onPhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await processAvatarFile(file);
      setAvatar(url);
      saveAvatar(url);
    } catch {
      /* ignore invalid file */
    }
    e.target.value = "";
  };

  const clearAvatar = () => {
    setAvatar(null);
    saveAvatar(null);
  };

  const menuItems: { id: MenuTab; label: string; icon: JSX.Element }[] = [
    { id: "solo", label: "SINGLE PLAYER", icon: <SoloIcon /> },
    { id: "multi", label: "MULTIPLAYER", icon: <MultiIcon /> },
    { id: "profile", label: "PROFILE", icon: <ProfileIcon /> },
    { id: "settings", label: "SETTINGS", icon: <GearIcon /> },
  ];

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-950 text-white">
      {/* Full-bleed cinematic tactical backdrop */}
      <img
        src="/lobby-bg.jpg"
        alt=""
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover object-center transition-all duration-300 ${
          avatar ? "blur-[2px] brightness-75 saturate-90" : ""
        }`}
      />
      {/* Custom uploaded operator portrait replacing the right-side lobby hero */}
      {avatar && !panelOpen && (
        <div className="pointer-events-none absolute bottom-0 right-[6%] top-[10%] z-[1] hidden w-[min(42vw,360px)] items-end justify-center sm:flex">
          <div className="relative h-full w-full overflow-hidden rounded-t-3xl border border-white/15 bg-slate-950/35 shadow-[0_0_60px_rgba(0,0,0,0.65)]">
            <img
              src={avatar}
              alt="Custom operator"
              className="h-full w-full object-cover object-top"
              style={{
                filter: "contrast(1.08) saturate(0.95)",
                maskImage: "linear-gradient(180deg, rgba(0,0,0,1) 72%, rgba(0,0,0,0) 100%)",
                WebkitMaskImage: "linear-gradient(180deg, rgba(0,0,0,1) 72%, rgba(0,0,0,0) 100%)",
              }}
            />
            <div
              className="absolute inset-0"
              style={{
                boxShadow: `inset 0 0 40px rgba(2,6,23,0.65), inset 0 -4px 0 ${teamHex}`,
              }}
            />
            <div className="absolute bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/20 bg-slate-950/75 px-3.5 py-1 text-xs font-black uppercase tracking-[0.2em] text-white backdrop-blur-md">
              {p.name || "PLAYER"}
            </div>
          </div>
        </div>
      )}
      {/* Left-side smoky gradient so menu text stays razor-sharp */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(90deg, rgba(2,6,23,0.92) 0%, rgba(2,6,23,0.70) 34%, rgba(2,6,23,0.18) 65%, rgba(2,6,23,0.35) 100%)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: "linear-gradient(180deg, rgba(2,6,23,0.45) 0%, transparent 25%, transparent 75%, rgba(2,6,23,0.68) 100%)" }}
      />

      {/* Main layout */}
      <div className="safe relative z-10 flex h-full w-full flex-col justify-between px-5 py-4 sm:px-8 sm:py-5">
        {/* TOP ROW: Title + Top-right operator/fullscreen pills */}
        <header className="flex items-start justify-between gap-3">
          <div className="leading-none">
            <h1 className="text-4xl font-black italic tracking-tighter text-white drop-shadow-[0_6px_22px_rgba(0,0,0,0.75)] sm:text-5xl">
              WAR<span className="text-red-500">ZONE</span>
            </h1>
            <div className="mt-1 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.26em] text-slate-300/85">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
              {p.room ? `ROOM ${p.room}` : "AR TACTICAL SHOOTER"}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Coins + Armory Store button (like Warzone top-right) */}
            <button
              onClick={p.onOpenArmory}
              title="Open Armory / Gun Store"
              className="flex items-center gap-1.5 rounded-md border border-amber-400/50 bg-slate-950/70 px-2.5 py-1.5 text-xs font-black backdrop-blur-md transition hover:border-amber-300 hover:bg-amber-400/15"
            >
              <span className="grid h-4 w-4 place-items-center rounded-full bg-amber-400 text-[10px] font-black text-slate-950">
                $
              </span>
              <span className="font-mono text-amber-200">{p.coins}</span>
              <span className="ml-0.5 text-[10px] uppercase tracking-wider text-slate-300">Armory</span>
            </button>

            {/* Compact operator pill */}
            <button
              onClick={() => selectTab("profile")}
              className="flex items-center gap-2 rounded-md border border-white/15 bg-slate-950/65 px-2.5 py-1.5 text-xs font-bold backdrop-blur-md transition hover:border-white/35"
            >
              {avatar ? (
                <img
                  src={avatar}
                  alt=""
                  className="h-5 w-5 rounded-full border object-cover object-top"
                  style={{ borderColor: teamHex }}
                />
              ) : (
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ background: teamHex, boxShadow: `0 0 8px ${teamHex}` }}
                />
              )}
              <span className="max-w-[96px] truncate uppercase tracking-wider text-slate-100">
                {p.name || "PLAYER"}
              </span>
            </button>

            {/* Fullscreen toggle */}
            <button
              onClick={p.onFullscreen}
              title={p.fullscreen ? "Exit fullscreen" : "Enter fullscreen landscape"}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-black uppercase tracking-wider backdrop-blur-md transition ${
                p.fullscreen
                  ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                  : "border-white/20 bg-slate-950/65 text-slate-200 hover:border-amber-400/70 hover:text-amber-200"
              }`}
            >
              ⛶
            </button>
          </div>
        </header>

        {/* MIDDLE ROW: Left vertical Warzone menu + Optional right translucent drawer */}
        <div className="my-auto flex items-center justify-between gap-4 py-2">
          {/* Left vertical navigation menu */}
          <nav className="flex w-60 max-w-full flex-col sm:w-64">
            {menuItems.map(item => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => selectTab(item.id)}
                  className={`group relative flex items-center gap-3.5 border-b border-white/10 px-4 py-3 text-left transition first:border-t ${
                    active
                      ? "bg-gradient-to-r from-red-600/30 via-white/10 to-transparent text-white"
                      : "text-slate-300/85 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  {/* Signature red vertical active indicator */}
                  <span
                    className={`absolute left-0 top-1 bottom-1 w-1 rounded-full transition-opacity ${
                      active ? "bg-red-500 opacity-100 shadow-[0_0_12px_rgba(239,68,68,0.9)]" : "opacity-0"
                    }`}
                  />
                  <span className={active ? "text-white" : "text-slate-300/80 group-hover:text-white"}>
                    {item.icon}
                  </span>
                  <span className="text-sm font-black tracking-[0.14em]">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right translucent drawer (opens for Multiplayer, Profile, or Settings) */}
          {panelOpen && tab !== "solo" && (
            <aside className="max-h-[62vh] w-full max-w-sm overflow-y-auto rounded-xl border border-white/15 bg-slate-950/80 p-4 shadow-2xl backdrop-blur-xl">
              <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2">
                <h2 className="text-xs font-black uppercase tracking-[0.2em] text-red-400">
                  {tab === "multi"
                    ? "Multiplayer With Friends"
                    : tab === "profile"
                      ? "Operator Profile"
                      : "Game Settings"}
                </h2>
                <button
                  onClick={() => setPanelOpen(false)}
                  aria-label="Close panel"
                  className="grid h-7 w-7 place-items-center rounded-md border border-white/15 text-xs font-bold text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  ✕
                </button>
              </div>

              {/* MULTIPLAYER PANEL */}
              {tab === "multi" && (
                <div className="space-y-3">
                  {!p.room ? (
                    <>
                      <button
                        onClick={() => p.join(makeCode(), false)}
                        className="w-full rounded-lg bg-red-600 py-2.5 text-xs font-black uppercase tracking-[0.18em] text-white shadow-[0_0_18px_rgba(220,38,38,0.45)] transition hover:bg-red-500"
                      >
                        Create Room
                      </button>

                      <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                        <span className="h-px flex-1 bg-white/10" />
                        join with code
                        <span className="h-px flex-1 bg-white/10" />
                      </div>

                      <div className="flex gap-2">
                        <input
                          value={code}
                          onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
                          maxLength={4}
                          placeholder="CODE"
                          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-slate-900/90 px-3 py-2 text-center font-mono text-xl font-black tracking-[0.26em] text-amber-300 placeholder-slate-500 outline-none focus:border-red-500"
                        />
                        <button
                          disabled={code.length !== 4}
                          onClick={() => p.join(code, false)}
                          className="rounded-lg bg-white px-5 text-xs font-black uppercase tracking-wider text-slate-950 transition hover:bg-slate-200 disabled:opacity-40"
                        >
                          Join
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-400/35 bg-slate-900/80 px-3 py-2">
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Room Code</div>
                          <div className="font-mono text-2xl font-black tracking-[0.24em] text-amber-300">{p.room}</div>
                        </div>
                        <button
                          onClick={copyCode}
                          className="rounded-md border border-amber-400/50 bg-amber-400/15 px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-amber-200 hover:bg-amber-400/25"
                        >
                          {copied ? "Copied!" : "Copy"}
                        </button>
                      </div>

                      <div className="max-h-28 space-y-1 overflow-y-auto">
                        {p.state?.players.map(x => (
                          <div
                            key={x.id}
                            className="flex items-center justify-between rounded-md bg-white/5 px-2.5 py-1.5 text-xs font-bold"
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
                              {x.id === p.state?.host ? "HOST" : x.online ? "READY" : "OFF"}
                            </span>
                          </div>
                        )) ?? <div className="py-2 text-center text-xs text-slate-400">Connecting…</div>}
                      </div>

                      {host && (
                        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-900/90 p-1">
                          {(["coop", "pvp", "bomb"] as Mode[]).map(m => (
                            <button
                              key={m}
                              onClick={() => setMode(m)}
                              className={`rounded-md py-1.5 text-[10px] font-black uppercase tracking-wider transition ${
                                mode === m ? "bg-red-600 text-white" : "text-slate-400 hover:text-white"
                              }`}
                            >
                              {m === "coop" ? "Solo Waves" : m === "pvp" ? "PvP" : "Bomb"}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex gap-2">
                        <button
                          onClick={p.leave}
                          className="rounded-lg border border-white/15 bg-white/5 px-3.5 py-2 text-[11px] font-black uppercase tracking-wider text-slate-200 hover:border-red-400/60 hover:text-red-200"
                        >
                          Leave
                        </button>
                        <button
                          disabled={!host}
                          onClick={() => p.send({ type: "start_match", mode })}
                          className="flex-1 rounded-lg bg-red-600 py-2 text-xs font-black uppercase tracking-[0.14em] text-white transition hover:bg-red-500 disabled:opacity-40"
                        >
                          {host ? "Start Match" : "Waiting for Host"}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* PROFILE PANEL */}
              {tab === "profile" && (
                <div className="space-y-3">
                  {/* Custom Operator Photo Upload */}
                  <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-900/70 p-2.5">
                    <div
                      className="grid h-16 w-14 shrink-0 place-items-center overflow-hidden rounded-lg border-2 bg-slate-950"
                      style={{ borderColor: teamHex }}
                    >
                      {avatar ? (
                        <img src={avatar} alt="Operator preview" className="h-full w-full object-cover object-top" />
                      ) : (
                        <ProfileIcon />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="text-[10px] font-black uppercase tracking-widest text-slate-300">
                        Lobby Operator Photo
                      </div>
                      <input
                        ref={fileRef}
                        type="file"
                        accept="image/*"
                        onChange={onPhotoPick}
                        className="hidden"
                      />
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => fileRef.current?.click()}
                          className="rounded-md bg-red-600 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-white hover:bg-red-500"
                        >
                          {avatar ? "Change" : "Upload Photo"}
                        </button>
                        {avatar && (
                          <button
                            onClick={clearAvatar}
                            className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] font-bold uppercase text-slate-300 hover:text-white"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      Callsign
                    </label>
                    <div className="relative">
                      <input
                        value={p.name}
                        onChange={e => p.setName(e.target.value)}
                        maxLength={16}
                        placeholder="Enter your name"
                        className="w-full rounded-lg border border-white/15 bg-slate-900/90 px-3 py-2 text-sm font-bold text-white placeholder-slate-500 outline-none focus:border-red-500"
                      />
                      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[10px] text-slate-500">
                        {p.name.length}/16
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      Squad Color
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {(Object.keys(HEX) as Color[]).map(c => {
                        const active = p.color === c;
                        return (
                          <button
                            key={c}
                            aria-label={c}
                            onClick={() => p.setColor(c)}
                            className={`flex flex-col items-center rounded-lg border-2 py-2 transition ${
                              active ? "border-white" : "border-transparent opacity-70 hover:opacity-100"
                            }`}
                            style={{ background: `linear-gradient(160deg, ${HEX[c]}33, #020617)` }}
                          >
                            <span className="h-4 w-4 rounded-full" style={{ background: HEX[c] }} />
                            <span className="mt-1 text-[9px] font-black text-slate-200">{COLOR_LABELS[c]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* SETTINGS PANEL */}
              {tab === "settings" && (
                <div className="space-y-3 text-xs">
                  <div>
                    <div className="mb-1 flex justify-between font-bold">
                      <span className="text-slate-200">Aim Sensitivity</span>
                      <span className="font-mono text-amber-300">{settings.sensitivity.toFixed(1)}×</span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={2.5}
                      step={0.1}
                      value={settings.sensitivity}
                      onChange={e => updateSettings({ sensitivity: Number(e.target.value) })}
                      className="h-2 w-full cursor-pointer accent-red-500"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-200">Scope Mode</span>
                    <div className="flex gap-1 rounded-md bg-slate-900 p-0.5">
                      {(["toggle", "hold"] as AdsMode[]).map(m => (
                        <button
                          key={m}
                          onClick={() => updateSettings({ adsMode: m })}
                          className={`rounded px-2.5 py-1 text-[10px] font-black uppercase ${
                            settings.adsMode === m ? "bg-red-600 text-white" : "text-slate-400"
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-200">Left Fire Button</span>
                    <button
                      onClick={() => updateSettings({ leftFire: !settings.leftFire })}
                      className={`h-6 w-11 rounded-full p-0.5 transition ${settings.leftFire ? "bg-red-600" : "bg-slate-700"}`}
                    >
                      <div
                        className={`h-5 w-5 rounded-full bg-white transition-transform ${
                          settings.leftFire ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  <div>
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">Crosshair</div>
                    <div className="grid grid-cols-3 gap-1">
                      {CH_STYLES.map(st => (
                        <button
                          key={st.id}
                          onClick={() => updateSettings({ crosshairStyle: st.id })}
                          className={`rounded-md border py-1 text-[10px] font-black uppercase ${
                            settings.crosshairStyle === st.id
                              ? "border-red-500 bg-red-600/25 text-white"
                              : "border-white/10 bg-slate-900/70 text-slate-400"
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                    <div className="mt-1.5 grid grid-cols-4 gap-1">
                      {CH_COLORS.map(c => (
                        <button
                          key={c.id}
                          onClick={() => updateSettings({ crosshairColor: c.id })}
                          className={`flex items-center justify-center gap-1 rounded-md border py-1 text-[10px] font-bold ${
                            settings.crosshairColor === c.id
                              ? "border-white bg-white/15 text-white"
                              : "border-white/10 bg-slate-900/70 text-slate-400"
                          }`}
                        >
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.swatch }} />
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={p.onFullscreen}
                    className="w-full rounded-lg border border-white/15 bg-white/5 py-2 text-[11px] font-black uppercase tracking-wider text-slate-200 hover:border-amber-400/60 hover:text-amber-200"
                  >
                    {p.fullscreen ? "Exit Fullscreen" : "Fullscreen Landscape"}
                  </button>
                </div>
              )}
            </aside>
          )}
        </div>

        {/* BOTTOM ROW: Signature angled red PLAY CTA button */}
        <footer className="flex items-end justify-between gap-3">
          <button
            onClick={handlePlay}
            disabled={Boolean(p.room && !host)}
            className="group relative flex items-center gap-3 overflow-hidden bg-gradient-to-r from-red-600 via-red-500 to-rose-500 px-10 py-3.5 text-xl font-black italic tracking-[0.12em] text-white shadow-[0_8px_32px_rgba(220,38,38,0.55)] transition hover:brightness-110 active:scale-95 disabled:opacity-50"
            style={{ clipPath: "polygon(8% 0%, 100% 0%, 92% 100%, 0% 100%)" }}
          >
            <TargetIcon />
            <span>
              {p.room
                ? host
                  ? "START"
                  : "WAITING"
                : tab === "multi"
                  ? "MULTIPLAYER"
                  : "PLAY"}
            </span>
          </button>

          <div className="hidden text-right text-[10px] font-bold uppercase tracking-widest text-slate-300/70 sm:block">
            {tab === "solo" ? "Solo Drone Waves" : p.room ? `In Room ${p.room}` : "Squad Ready"}
          </div>
        </footer>
      </div>
    </div>
  );
}
