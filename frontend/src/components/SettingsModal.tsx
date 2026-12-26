import { AdsMode, CrosshairColor, CrosshairStyle, HudSettings } from "../types";

interface Props {
  settings: HudSettings;
  camera: boolean;
  gyroOn: boolean;
  onChange(patch: Partial<HudSettings>): void;
  onResetLayout(): void;
  onCustomize(): void;
  onGyro(): void;
  onCamera(): void;
  onRecenter(): void;
  onClose(): void;
  onLeave(): void;
}

const STYLES: { id: CrosshairStyle; label: string }[] = [
  { id: "cross", label: "Cross" },
  { id: "dot", label: "Dot" },
  { id: "brackets", label: "Scope" },
];
const COLORS: { id: CrosshairColor; label: string; swatch: string }[] = [
  { id: "white", label: "White", swatch: "#f8fafc" },
  { id: "cyan", label: "Cyan", swatch: "#22d3ee" },
  { id: "lime", label: "Green", swatch: "#a3e635" },
  { id: "team", label: "Team", swatch: "linear-gradient(135deg,#22d3ee,#e879f9,#fbbf24)" },
];

export default function SettingsModal(p: Props) {
  const { settings } = p;
  return (
    <div
      className="fixed inset-0 z-40 grid place-items-center bg-slate-950/65 p-4 backdrop-blur-sm"
      onPointerDown={e => { e.stopPropagation(); if (e.target === e.currentTarget) p.onClose(); }}
    >
      <div className="glass max-h-[88vh] w-full max-w-md overflow-y-auto p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between border-b border-slate-700/60 pb-2.5">
          <div>
            <h2 className="text-lg font-black tracking-wide text-amber-300">SETTINGS</h2>
            <p className="text-[11px] text-slate-400">Controls, crosshair &amp; sensor options</p>
          </div>
          <button
            onClick={p.onClose}
            aria-label="Close settings"
            className="grid h-9 w-9 place-items-center rounded-full border border-slate-600/60 bg-slate-800/70 text-lg font-bold text-slate-200 hover:bg-slate-700"
          >
            ✕
          </button>
        </div>

        <div className="space-y-4 text-sm">
          {/* Quick Actions */}
          <section className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Sensors &amp; Feed</div>
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={p.onGyro}
                className={`rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
                  p.gyroOn
                    ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-200"
                    : "border-slate-600/50 bg-slate-800/60 text-slate-200 hover:bg-slate-700/70"
                }`}
              >
                {p.gyroOn ? "Gyro ON" : "Enable Gyro"}
              </button>
              <button
                onClick={p.onCamera}
                className={`rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
                  p.camera
                    ? "border-emerald-400/70 bg-emerald-500/20 text-emerald-200"
                    : "border-slate-600/50 bg-slate-800/60 text-slate-200 hover:bg-slate-700/70"
                }`}
              >
                Cam {p.camera ? "ON" : "OFF"}
              </button>
              <button
                onClick={() => { p.onRecenter(); p.onClose(); }}
                className="rounded-xl border border-slate-600/50 bg-slate-800/60 px-2 py-2.5 text-xs font-bold text-slate-200 hover:bg-slate-700/70"
              >
                Recenter
              </button>
            </div>
          </section>

          {/* Controls */}
          <section className="space-y-3 rounded-xl border border-slate-700/50 bg-slate-900/45 p-3">
            <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Controls</div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold">
                <span className="text-slate-200">Aim Sensitivity</span>
                <span className="font-mono text-amber-300">{settings.sensitivity.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.5}
                step={0.1}
                value={settings.sensitivity}
                onChange={e => p.onChange({ sensitivity: Number(e.target.value) })}
                className="h-2 w-full cursor-pointer accent-amber-400"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200">Aim / Scope Mode</span>
              <div className="flex gap-1 rounded-lg bg-slate-800/80 p-0.5">
                {(["toggle", "hold"] as AdsMode[]).map(m => (
                  <button
                    key={m}
                    onClick={() => p.onChange({ adsMode: m })}
                    className={`rounded-md px-3 py-1 text-xs font-bold capitalize transition ${
                      settings.adsMode === m ? "bg-cyan-400 text-slate-950" : "text-slate-300"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-200">Left Fire Button</div>
                <div className="text-[11px] text-slate-400">Second trigger on the left side</div>
              </div>
              <button
                onClick={() => p.onChange({ leftFire: !settings.leftFire })}
                aria-pressed={settings.leftFire}
                className={`h-7 w-12 rounded-full p-0.5 transition ${settings.leftFire ? "bg-amber-400" : "bg-slate-700"}`}
              >
                <div
                  className={`h-6 w-6 rounded-full bg-white shadow transition-transform ${
                    settings.leftFire ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </section>

          {/* Crosshair */}
          <section className="space-y-2.5 rounded-xl border border-slate-700/50 bg-slate-900/45 p-3">
            <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Crosshair</div>
            <div className="grid grid-cols-3 gap-1.5">
              {STYLES.map(st => (
                <button
                  key={st.id}
                  onClick={() => p.onChange({ crosshairStyle: st.id })}
                  className={`rounded-lg border py-1.5 text-xs font-bold transition ${
                    settings.crosshairStyle === st.id
                      ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                      : "border-slate-700 bg-slate-800/60 text-slate-300"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {COLORS.map(c => (
                <button
                  key={c.id}
                  onClick={() => p.onChange({ crosshairColor: c.id })}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-bold transition ${
                    settings.crosshairColor === c.id
                      ? "border-white bg-slate-700/80 text-white"
                      : "border-slate-700 bg-slate-800/50 text-slate-300"
                  }`}
                >
                  <span className="h-3 w-3 rounded-full border border-black/40" style={{ background: c.swatch }} />
                  {c.label}
                </button>
              ))}
            </div>
          </section>

          {/* HUD Layout */}
          <section className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Button Layout</div>
            <div className="flex gap-2">
              <button
                onClick={p.onCustomize}
                className="flex-1 rounded-xl border border-amber-400/70 bg-amber-400/15 py-2.5 text-xs font-black tracking-wide text-amber-300 hover:bg-amber-400/25"
              >
                MOVE BUTTONS
              </button>
              <button
                onClick={p.onResetLayout}
                className="rounded-xl border border-slate-600/60 bg-slate-800/70 px-4 py-2.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
              >
                Reset
              </button>
            </div>
          </section>

          {/* Footer actions */}
          <div className="flex gap-2 border-t border-slate-700/60 pt-3">
            <button
              onClick={p.onLeave}
              className="rounded-xl border border-rose-500/60 bg-rose-500/15 px-4 py-2.5 text-xs font-black text-rose-300 hover:bg-rose-500/25"
            >
              Leave Match
            </button>
            <button
              onClick={p.onClose}
              className="flex-1 rounded-xl bg-cyan-400 py-2.5 text-xs font-black tracking-wide text-slate-950 hover:bg-cyan-300"
            >
              Resume
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
