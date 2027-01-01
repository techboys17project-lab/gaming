import { BombSpot, BombState, HitEvent, HitZone, Mode, Team, Weapon } from "./types";
export type { BombSpot, BombState, HitEvent };

function parseBombState(raw: any): BombState | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const spots: BombSpot[] = Array.isArray(raw.spots)
    ? raw.spots
        .filter((sp: any) => sp && (sp.id === "A" || sp.id === "B" || sp.id === "C"))
        .map((sp: any) => ({
          id: sp.id,
          ...(typeof sp.name === "string" && sp.name ? { name: sp.name } : {}),
          ...(typeof sp.lat === "number" ? { lat: sp.lat } : {}),
          ...(typeof sp.lng === "number" ? { lng: sp.lng } : {}),
          distance_m: Number(sp.distance_m) || 0,
          angle_deg: Number(sp.angle_deg) || 0,
          x: Number(sp.x) || 0,
          y: Number(sp.y) || 0,
          z: typeof sp.z === "number" ? sp.z : Number(sp.y) || 0,
          radius_m: Number(sp.radius_m) || Number(sp.radius) || 1.0,
          radius: Number(sp.radius) || Number(sp.radius_m) || 1.0,
          ...(typeof sp.on_road === "boolean" ? { on_road: sp.on_road } : {}),
        }))
    : [];
  const anchor =
    raw.anchor && typeof raw.anchor.lat === "number" && typeof raw.anchor.lng === "number"
      ? { lat: raw.anchor.lat, lng: raw.anchor.lng }
      : undefined;
  const phase =
    raw.phase === "trial_staging" ||
    raw.phase === "staging_failed" ||
    raw.phase === "buy" ||
    raw.phase === "live" ||
    raw.phase === "round_over" ||
    raw.phase === "lobby"
      ? raw.phase
      : "lobby";
  const last_winner: Team | null =
    raw.last_winner === "attackers" || raw.last_winner === "rescuers" ? raw.last_winner : null;
  return {
    started: Boolean(raw.started),
    combat_active: typeof raw.combat_active === "boolean" ? raw.combat_active : true,
    ...(typeof raw.map_id === "string" && raw.map_id ? { map_id: raw.map_id } : {}),
    map_mode: raw.map_mode === "uploaded_only" ? "uploaded_only" : "gps_anchored",
    round_number: Number(raw.round_number) || 0,
    phase,
    phase_ends_at: Number(raw.phase_ends_at) || 0,
    staging_ends_at: Number(raw.staging_ends_at) || 0,
    staging_remaining_s: Number(raw.staging_remaining_s) || 0,
    spawn_radius_m: Number(raw.spawn_radius_m) || 10,
    trial_walk_target_m: Number(raw.trial_walk_target_m) || 15,
    attacker_trial_complete: Boolean(raw.attacker_trial_complete),
    rescuer_trial_complete: Boolean(raw.rescuer_trial_complete),
    ...(raw.attacker_spawn && typeof raw.attacker_spawn.lat === "number" ? { attacker_spawn: raw.attacker_spawn } : {}),
    ...(raw.rescuer_spawn && typeof raw.rescuer_spawn.lat === "number" ? { rescuer_spawn: raw.rescuer_spawn } : {}),
    spawn_ready_all: Boolean(raw.spawn_ready_all),
    spawn_missing: Array.isArray(raw.spawn_missing) ? raw.spawn_missing.map(String) : [],
    bomb_status:
      raw.bomb_status === "planted" || raw.bomb_status === "defused" || raw.bomb_status === "exploded"
        ? raw.bomb_status
        : "unplanted",
    plant_progress: Number(raw.plant_progress) || 0,
    defuse_progress: Number(raw.defuse_progress) || 0,
    bomb_expires_at: Number(raw.bomb_expires_at) || 0,
    wins: {
      attackers: Number(raw.wins?.attackers) || 0,
      rescuers: Number(raw.wins?.rescuers) || 0,
    },
    last_winner,
    site_yaw: Number(raw.site_yaw) || 0,
    site_pitch: Number(raw.site_pitch) || 0,
    map_radius_m: Number(raw.map_radius_m) || Number(raw.preload_radius_m) || 150,
    spot_radius_m: Number(raw.spot_radius_m) || 1.0,
    radius_meters: Number(raw.map_radius_m) || Number(raw.radius_meters) || 150,
    scan_lock_radius_m: Number(raw.scan_lock_radius_m) || Number(raw.map_radius_m) || 150,
    preload_radius_m: Number(raw.preload_radius_m) || 150,
    override_anchor: Boolean(raw.override_anchor),
    ...(anchor ? { anchor } : {}),
    spots,
    planted_spot: raw.planted_spot === "A" || raw.planted_spot === "B" || raw.planted_spot === "C" ? raw.planted_spot : null,
    carrier_id: typeof raw.carrier_id === "string" && raw.carrier_id ? raw.carrier_id : null,
  };
}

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
  private seenHitIds = new Set<string>();
  private seenHitOrder: string[] = [];
  private closed = false;
  private hadOpen = false;

  constructor(
    private code: string,
    private query: () => string,
    private onMsg: (m: any) => void,
    private onStatus: (s: string) => void
  ) {
    this.connect();
  }

  private rememberHit(id: string): boolean {
    if (this.seenHitIds.has(id)) return false;
    this.seenHitIds.add(id);
    this.seenHitOrder.push(id);
    if (this.seenHitOrder.length > 200) {
      const oldest = this.seenHitOrder.shift();
      if (oldest) this.seenHitIds.delete(oldest);
    }
    return true;
  }

  private normalizeMode(raw: any): Mode {
    if (raw === "pvp") return "arena";
    return raw === "bomb" || raw === "arena" || raw === "coop" ? raw : "coop";
  }

  private connect() {
    const ws = (this.ws = new WebSocket(buildWsUrl(this.code, this.query())));
    ws.onopen = () => {
      const isReconnect = this.hadOpen;
      this.hadOpen = true;
      this.tries = 0;
      this.onStatus("");
      if (isReconnect) {
        this.send({ type: "ping" });
      }
      this.ping = window.setInterval(() => this.send({ type: "ping" }), 15000);
    };
    ws.onmessage = e => {
      let msg: any;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "state") {
        const mode = this.normalizeMode(msg.mode);
        const players = Array.isArray(msg.players)
          ? msg.players.map((pl: any) => ({
              id: String(pl?.id ?? ""),
              name: String(pl?.name ?? "Player"),
              color: ["cyan", "magenta", "amber", "lime"].includes(pl?.color) ? pl.color : "cyan",
              team: ["attackers", "rescuers", "team1", "team2", "team3", "team4"].includes(pl?.team) ? pl.team : undefined,
              is_bot: Boolean(pl?.is_bot),
              hp: typeof pl?.hp === "number" ? pl.hp : 0,
              alive: typeof pl?.alive === "boolean" ? pl.alive : (Number(pl?.hp) || 0) > 0,
              killer_id: typeof pl?.killer_id === "string" && pl.killer_id ? pl.killer_id : null,
              ammo: typeof pl?.ammo === "number" ? pl.ammo : 0,
              score: typeof pl?.score === "number" ? pl.score : 0,
              coins: typeof pl?.coins === "number" ? pl.coins : 0,
              online: Boolean(pl?.online || pl?.is_bot),
              reloading: Boolean(pl?.reloading),
              shield: Boolean(pl?.shield),
              yaw: typeof pl?.yaw === "number" && Number.isFinite(pl.yaw) ? pl.yaw : 0,
              pitch: typeof pl?.pitch === "number" && Number.isFinite(pl.pitch) ? pl.pitch : 0,
              pos_x: typeof pl?.pos_x === "number" && Number.isFinite(pl.pos_x) ? pl.pos_x : 0,
              pos_y: typeof pl?.pos_y === "number" && Number.isFinite(pl.pos_y) ? pl.pos_y : 0,
              lat: typeof pl?.lat === "number" && Number.isFinite(pl.lat) ? pl.lat : null,
              lng: typeof pl?.lng === "number" && Number.isFinite(pl.lng) ? pl.lng : null,
              accuracy_m:
                typeof pl?.accuracy_m === "number" && Number.isFinite(pl.accuracy_m)
                  ? pl.accuracy_m
                  : typeof pl?.latest_pose?.accuracy_m === "number"
                    ? pl.latest_pose.accuracy_m
                    : null,
              pose_updated_at: typeof pl?.pose_updated_at === "number" ? pl.pose_updated_at : 0,
              latest_pose:
                pl?.latest_pose &&
                typeof pl.latest_pose.lat === "number" &&
                typeof pl.latest_pose.lng === "number"
                  ? pl.latest_pose
                  : null,
              gps_stale: Boolean(pl?.gps_stale),
              distance_to_anchor_m:
                typeof pl?.distance_to_anchor_m === "number" && Number.isFinite(pl.distance_to_anchor_m)
                  ? pl.distance_to_anchor_m
                  : null,
              in_scan_lock: Boolean(pl?.in_scan_lock),
              in_play_zone: Boolean(pl?.in_play_zone),
              dist_to_spawn_m:
                typeof pl?.dist_to_spawn_m === "number" && Number.isFinite(pl.dist_to_spawn_m)
                  ? pl.dist_to_spawn_m
                  : null,
              in_spawn: Boolean(pl?.in_spawn ?? pl?.is_bot),
              trial_walked_m: typeof pl?.trial_walked_m === "number" && Number.isFinite(pl.trial_walked_m) ? pl.trial_walked_m : 0,
              trial_target_m: typeof pl?.trial_target_m === "number" && Number.isFinite(pl.trial_target_m) ? pl.trial_target_m : 15,
              in_trial_zone: Boolean(pl?.in_trial_zone ?? pl?.in_spawn ?? pl?.is_bot),
              trial_ready: Boolean(pl?.trial_ready ?? pl?.is_bot),
              ready: Boolean(pl?.ready ?? pl?.is_bot),
              ph: typeof pl?.ph === "number" ? pl.ph : 0,
            }))
          : [];
        const bomb_state = mode === "bomb" ? parseBombState(msg.bomb_state) : undefined;
        const arena_started = mode === "arena" ? Boolean(msg.arena_started) : undefined;
        const team_counts =
          mode === "arena" && msg.team_counts && typeof msg.team_counts === "object"
            ? msg.team_counts
            : undefined;
        this.onMsg({
          ...msg,
          mode,
          players,
          drones: mode === "coop" && Array.isArray(msg.drones) ? msg.drones : [],
          bomb_state,
          ...(arena_started !== undefined ? { arena_started } : {}),
          ...(team_counts ? { team_counts } : {}),
        });
        return;
      }
      if (msg.type === "bomb_state" || msg.type === "bomb_planted" || msg.type === "welcome") {
        const bomb_state = parseBombState(msg.bomb_state);
        this.onMsg({ ...msg, ...(bomb_state ? { bomb_state } : {}) });
        return;
      }
      if ((msg.type === "hit" || msg.type === "hit_confirm" || msg.type === "damage_event") && typeof msg.damage === "number") {
        const eventId =
          typeof msg.event_id === "string" && msg.event_id
            ? msg.event_id
            : `${Date.now()}-${++this.hitSeq}`;
        if (!this.rememberHit(eventId)) return;
        const hpAfter =
          typeof msg.hp_after === "number"
            ? msg.hp_after
            : typeof msg.target_hp === "number"
              ? msg.target_hp
              : 0;
        const hit: HitEvent = {
          id: eventId,
          shooter_id: String(msg.shooter_id ?? ""),
          target_id: String(msg.target_id ?? ""),
          killer_id: typeof msg.killer_id === "string" && msg.killer_id ? msg.killer_id : null,
          weapon: (["pistol", "rifle", "sniper", "burst", "plasma"].includes(msg.weapon) ? msg.weapon : "pistol") as Weapon,
          zone: msg.zone === "head" ? "head" : "body",
          ...(typeof msg.distance_m === "number" ? { distance_m: msg.distance_m } : {}),
          ...(typeof msg.shot_seq === "number" ? { shot_seq: msg.shot_seq } : {}),
          damage: msg.damage,
          ...(typeof msg.hp_before === "number" ? { hp_before: msg.hp_before } : {}),
          hp_after: hpAfter,
          target_hp: hpAfter,
          ...(typeof msg.target_alive === "boolean" ? { target_alive: msg.target_alive } : {}),
        };
        this.onMsg({ ...msg, ...hit, type: "hit" });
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

  sendBombPlant(active: boolean, x?: number, y?: number) {
    this.send({ type: active ? "bomb_plant_start" : "bomb_plant_cancel", active, ...(typeof x === "number" && typeof y === "number" ? { x, y } : {}) });
  }

  sendBombPlantStart(x?: number, y?: number) {
    this.send({ type: "bomb_plant_start", active: true, ...(typeof x === "number" && typeof y === "number" ? { x, y } : {}) });
  }

  sendBombPlantCancel() {
    this.send({ type: "bomb_plant_cancel", active: false });
  }

  sendBombDefuse(active: boolean) {
    this.send({ type: "bomb_defuse", active });
  }

  sendSetAnchor(lat: number, lng: number, override_anchor = false) {
    this.send({ type: "set_anchor", lat, lng, override_anchor });
  }

  sendPoseUpdate(payload: {
    lat: number;
    lng: number;
    accuracy_m: number | null;
    heading_deg: number;
    ts: number;
  }) {
    if (!Number.isFinite(payload.lat) || !Number.isFinite(payload.lng)) return;
    if (Math.abs(payload.lat) > 90 || Math.abs(payload.lng) > 180) return;
    if (typeof payload.accuracy_m === "number" && Number.isFinite(payload.accuracy_m) && payload.accuracy_m > 35) return;
    this.send({ type: "pose_update", ...payload });
  }

  sendSwitchTeam(team: Team, target_id?: string) {
    this.send({ type: "switch_team", team, ...(target_id ? { target_id } : {}) });
  }

  sendAddBot(team: Team) {
    this.send({ type: "add_bot", team });
  }

  sendRemoveBot(bot_id: string) {
    this.send({ type: "remove_bot", bot_id });
  }

  sendStartBombMatch() {
    this.send({ type: "start_bomb_match" });
  }

  sendStartArenaMatch() {
    this.send({ type: "start_arena_match" });
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    clearInterval(this.ping);
    this.ws?.close();
  }
}
