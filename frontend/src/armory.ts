import { Weapon } from "./types";

const KEY = "warzone_armory_v1";

export interface ArmoryState {
  coins: number;
  owned: Weapon[];
  equipped: Weapon;
}

export const DEFAULT_ARMORY: ArmoryState = {
  coins: 200,
  owned: ["pistol"],
  equipped: "pistol",
};

const VALID: Weapon[] = ["pistol", "rifle", "sniper", "burst", "plasma"];

export function loadArmory(): ArmoryState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_ARMORY;
    const data = JSON.parse(raw);
    const owned = Array.isArray(data.owned)
      ? Array.from(new Set(["pistol", ...data.owned.filter((w: any): w is Weapon => VALID.includes(w))])) as Weapon[]
      : (["pistol"] as Weapon[]);
    const equipped: Weapon = VALID.includes(data.equipped) && owned.includes(data.equipped) ? data.equipped : "pistol";
    const coins = typeof data.coins === "number" && Number.isFinite(data.coins) ? Math.max(0, Math.floor(data.coins)) : 200;
    return { coins, owned, equipped };
  } catch {
    return DEFAULT_ARMORY;
  }
}

export function saveArmory(state: ArmoryState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable */
  }
}

export function addCoins(delta: number): ArmoryState {
  const cur = loadArmory();
  const next: ArmoryState = { ...cur, coins: Math.max(0, Math.floor(cur.coins + delta)) };
  saveArmory(next);
  return next;
}
