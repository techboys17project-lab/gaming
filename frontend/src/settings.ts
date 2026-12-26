import { BtnPos, ControlId, HudSettings } from "./types";

const KEY = "lightwars_settings_v1";

export const DEFAULT_LAYOUT: Record<ControlId, BtnPos> = {
  fire: { x: 86, y: 74 },
  ads: { x: 72, y: 63 },
  reload: { x: 71, y: 82 },
  fireLeft: { x: 14, y: 70 },
};

export const DEFAULT_SETTINGS: HudSettings = {
  sensitivity: 1.0,
  adsMode: "toggle",
  leftFire: true,
  crosshairStyle: "cross",
  crosshairColor: "white",
  layout: DEFAULT_LAYOUT,
};

function clampPos(p: any, fallback: BtnPos): BtnPos {
  const x = typeof p?.x === "number" && Number.isFinite(p.x) ? Math.min(93, Math.max(7, p.x)) : fallback.x;
  const y = typeof p?.y === "number" && Number.isFinite(p.y) ? Math.min(92, Math.max(12, p.y)) : fallback.y;
  return { x, y };
}

export function loadSettings(): HudSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const s = JSON.parse(raw);
    return {
      sensitivity: typeof s.sensitivity === "number" ? Math.min(2.5, Math.max(0.4, s.sensitivity)) : 1.0,
      adsMode: s.adsMode === "hold" ? "hold" : "toggle",
      leftFire: typeof s.leftFire === "boolean" ? s.leftFire : true,
      crosshairStyle: ["cross", "dot", "brackets"].includes(s.crosshairStyle) ? s.crosshairStyle : "cross",
      crosshairColor: ["white", "cyan", "lime", "team"].includes(s.crosshairColor) ? s.crosshairColor : "white",
      layout: {
        fire: clampPos(s.layout?.fire, DEFAULT_LAYOUT.fire),
        ads: clampPos(s.layout?.ads, DEFAULT_LAYOUT.ads),
        reload: clampPos(s.layout?.reload, DEFAULT_LAYOUT.reload),
        fireLeft: clampPos(s.layout?.fireLeft, DEFAULT_LAYOUT.fireLeft),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: HudSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch { /* storage unavailable */ }
}
