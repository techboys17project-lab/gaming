import { BombState, HitEvent, HitZone, Mode, Weapon } from "./types";
export type { BombState, HitEvent };

export interface FirePayload {
  type: "fire";
  weapon: Weapon;
  target_id?: string;
  zone?: HitZone;
}

export interface HitClaimPayload {
  type: "hit_claim";
  target_id: string;
  weapon: Weapon;
  zone: HitZone;
}

function buildWsUrl(code: string, query: string): string {
  const raw = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  if (raw) {
    let base = raw.replace(/\/+$/, "").replace(/\/ws$/i, "");
    if (base.startsWith("https://")) base = "wss://" + base.slice(8);
    else if (base.startsWith("http://")) base = "ws://" + base.slice(7);
    else if (!base.startsWith("wss://") && !base.startsWith("ws://")) {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      base = `${proto}://${base}`;
    }
    return `${base}/ws/${code}?${query}`;
  }
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${window.location.host}/ws/${code}?${query}`;
}

export class Net {
  private ws?: WebSocket;
  private ping?: number;
  private timer?: number;
  private tries = 0;
  private hitSeq = 0;
  private closed = false;

  constructor(
    private code: string,
    private query: () => string,
    private onMsg: (m: any) => void,
    private onStatus: (s: string) => void
  ) {
    this.connect();
  }

  private connect() {
    const ws = (this.ws = new WebSocket(buildWsUrl(this.code, this.query())));
    ws.onopen = () => {
      this.tries = 0;
      this.onStatus("");
      this.ping = window.setInterval(() => this.send({ type: "ping" }), 15000);
    };
    ws.onmessage = e => {
      const msg = JSON.parse(e.data);
      if (msg?.type === "hit" && typeof msg.points_delta === "number") {
        const hit: HitEvent = {
          id: `${Date.now()}-${++this.hitSeq}`,
          shooter_id: String(msg.shooter_id ?? ""),
          target_id: String(msg.target_id ?? ""),
          weapon: (["pistol", "sniper", "burst", "plasma"].includes(msg.weapon) ? msg.weapon : "pistol") as Weapon,
          zone: msg.zone === "head" ? "head" : "body",
          points_delta: msg.points_delta,
          damage: typeof msg.damage === "number" ? msg.damage : 0,
          target_hp: typeof msg.target_hp === "number" ? msg.target_hp : 0,
          scores: msg.scores && typeof msg.scores === "object" ? msg.scores : {},
        };
        this.onMsg({ ...msg, ...hit });
        return;
      }
      this.onMsg(msg);
    };
    ws.onclose = e => {
      clearInterval(this.ping);
      if (this.closed) return;
      if (e.code >= 4000) {
        return this.onStatus(
          e.code === 4001 ? "Room is full."
            : e.code === 4002 ? "Opened in another tab."
              : e.code === 4003 ? "Origin not allowed."
                : "Invalid room."
        );
      }
      this.onStatus(this.tries === 0 ? "Waking server…" : "Reconnecting…");
      this.timer = window.setTimeout(() => this.connect(), Math.min(8000, 500 * 2 ** this.tries++));
    };
  }

  send(m: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  sendFire(weapon: Weapon, target_id?: string, zone?: HitZone) {
    const payload: FirePayload = {
      type: "fire",
      weapon,
      ...(target_id ? { target_id } : {}),
      ...(zone ? { zone } : {}),
    };
    this.send(payload);
  }

  sendHitClaim(target_id: string, weapon: Weapon, zone: HitZone) {
    const payload: HitClaimPayload = { type: "hit_claim", target_id, weapon, zone };
    this.send(payload);
  }

  sendStartMatch(mode: Mode) {
    this.send({ type: "start_match", mode });
  }

  sendBombPlant(active: boolean) {
    this.send({ type: "bomb_plant", active });
  }

  sendBombDefuse(active: boolean) {
    this.send({ type: "bomb_defuse", active });
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    clearInterval(this.ping);
    this.ws?.close();
  }
}
