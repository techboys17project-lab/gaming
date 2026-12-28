import asyncio, json, math, os, random, re, time, uuid
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

COOLDOWN, SHIELD, MAX_HP, MAX_AMMO, RELOAD = 0.25, 2.0, 100, 12, 1.2
WEAPONS = {
    "pistol": {"cooldown": 0.25, "reload": 1.2, "body_damage": 20, "head_damage": 40, "body_score": 5, "head_score": -30},
    "sniper": {"cooldown": 1.0,  "reload": 5.0, "body_damage": 45, "head_damage": 80, "body_score": 20, "head_score": -60},
    "burst":  {"cooldown": 0.32, "reload": 1.8, "body_damage": 25, "head_damage": 50, "body_score": 10, "head_score": -35},
    "plasma": {"cooldown": 0.55, "reload": 2.2, "body_damage": 35, "head_damage": 65, "body_score": 15, "head_score": -45},
}
BUY_SECONDS, LIVE_SECONDS, BOMB_TIMER, ROUND_OVER_SECONDS = 8.0, 90.0, 300.0, 5.0
PLANT_SECONDS, DEFUSE_SECONDS = 3.0, 8.0
DURATION = int(os.getenv("MATCH_SECONDS", "180"))
TTL, COLORS = 600, ("cyan", "magenta", "amber", "lime")

_raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:8000")
ALLOWED_ORIGINS = [o.strip().rstrip("/") for o in _raw_origins.split(",") if o.strip()]
ALLOW_ALL_ORIGINS = "*" in ALLOWED_ORIGINS or not ALLOWED_ORIGINS

def origin_allowed(origin: str | None, host: str | None) -> bool:
    # Allow requests without an Origin header (CLI health checks, native tests).
    if not origin or ALLOW_ALL_ORIGINS:
        return True
    clean = origin.rstrip("/")
    if clean in ALLOWED_ORIGINS or clean.startswith(("http://localhost:", "http://127.0.0.1:")):
        return True
    # Always allow same-origin WebSockets (e.g. local uvicorn served via ngrok/LAN).
    return bool(host) and clean.split("://", 1)[-1] == host

class Player:
    def __init__(s, name, color, is_bot=False, team="attackers"):
        s.pub, s.name, s.color, s.ws = uuid.uuid4().hex[:8], name, color, None
        s.is_bot = is_bot
        s.team = team if team in ("attackers", "rescuers") else "attackers"
        s.coins = 0
        s.pos_x = 0.0
        s.pos_y = 0.0
        s.yaw, s.pitch, s.ph = 0.0, 0.0, random.uniform(0, math.tau)
        s.reset()
    def reset(s):
        s.hp, s.ammo, s.score, s.alive = MAX_HP, MAX_AMMO, 0, True
        s.last_fire = s.last_cooldown = s.reload_at = s.respawn_at = s.shield = s.shot = 0.0
        s.shot_weapon = "pistol"

class Room:
    def __init__(s, code):
        s.code, s.players, s.host, s.state, s.mode = code, {}, None, "LOBBY", "coop"
        s.drones, s.wave, s.next_id, s.ends = [], 0, 0, 0.0
        s.bot_seq = 0
        s.duration, s.dirty, s.synced, s.idle = DURATION, True, 0.0, time.time()
        s.reset_bomb()

    def reset_bomb(s):
        s.started = False
        s.round_number = 0
        s.phase = "lobby"
        s.phase_ends_at = 0.0
        s.bomb_status = "unplanted"
        s.plant_progress = 0.0
        s.defuse_progress = 0.0
        s.bomb_expires_at = 0.0
        s.planter_id = None
        s.defuser_id = None
        s.round_wins = {"attackers": 0, "rescuers": 0}
        s.last_winner = None
        s.site_yaw = 0.0
        s.site_pitch = -2.0
        s.radius_meters = 50
        s.spots = []
        s.planted_spot = None
        s.carrier_id = None
        s.last_tick = time.time()

    def generate_spots(s):
        # 3 polar bomb spots (A, B, C) between 30.0m and 50.0m with >= 95 deg separation.
        base_angle = random.uniform(0.0, 360.0)
        angles = [
            base_angle % 360.0,
            (base_angle + random.uniform(100.0, 130.0)) % 360.0,
            (base_angle + random.uniform(225.0, 260.0)) % 360.0,
        ]
        spots = []
        for label, ang in zip(("A", "B", "C"), angles):
            dist = round(random.uniform(30.0, 50.0), 1)
            rad = math.radians(ang)
            spots.append({
                "id": label,
                "distance_m": dist,
                "angle_deg": round(ang, 1),
                "x": round(math.sin(rad) * dist, 1),
                "y": round(-math.cos(rad) * dist, 1),
                "radius_m": 4.0,
            })
        return spots

    def bomb_state(s):
        return {
            "started": s.started,
            "round_number": s.round_number,
            "phase": s.phase,
            "phase_ends_at": s.phase_ends_at,
            "bomb_status": s.bomb_status,
            "plant_progress": round(s.plant_progress, 3),
            "defuse_progress": round(s.defuse_progress, 3),
            "bomb_expires_at": s.bomb_expires_at,
            "wins": dict(s.round_wins),
            "last_winner": s.last_winner,
            "site_yaw": s.site_yaw,
            "site_pitch": s.site_pitch,
            "radius_meters": s.radius_meters,
            "spots": s.spots,
            "planted_spot": s.planted_spot,
            "carrier_id": s.carrier_id,
        }

    def online(s): return [p for p in s.players.values() if p.ws]

    def snapshot(s):
        now = time.time()
        snap = {"type": "state", "code": s.code, "state": s.state, "mode": s.mode, "now": now,
                "left": max(0, s.ends - now), "wave": s.wave, "drones": s.drones,
                "host": s.players[s.host].pub if s.host in s.players else None,
                "players": [{"id": p.pub, "name": p.name, "color": p.color, "team": p.team, "is_bot": p.is_bot,
                    "hp": p.hp, "alive": p.alive, "ammo": p.ammo, "score": p.score, "coins": p.coins,
                    "online": True if p.is_bot else bool(p.ws),
                    "reloading": p.reload_at > 0, "shield": p.shield > now,
                    "yaw": p.yaw, "pitch": p.pitch, "ph": p.ph} for p in s.players.values()]}
        if s.mode == "bomb":
            snap["bomb_state"] = s.bomb_state()
        return snap

    async def send(s, p, msg):
        with suppress(Exception):
            await asyncio.wait_for(p.ws.send_text(json.dumps(msg, separators=(",", ":"))), 1)

    async def broadcast(s):
        s.dirty, s.synced = False, time.time()
        msg = s.snapshot()
        await asyncio.gather(*(s.send(p, msg) for p in s.online()))

    def start(s, mode, duration):
        s.mode = mode if mode in ("coop", "pvp", "bomb") else "coop"
        s.duration = min(600, max(30, duration))
        if s.mode == "bomb":
            # Separate Bomb Mode lifecycle: enter pre-match Attackers vs Rescuers lobby first.
            s.players = {k: p for k, p in s.players.items() if p.ws or p.is_bot}
            for i, p in enumerate(s.players.values()):
                p.reset()
                if p.team not in ("attackers", "rescuers"):
                    p.team = "attackers" if i % 2 == 0 else "rescuers"
            s.state, s.ends, s.wave, s.drones = "LOBBY", 0.0, 0, []
            s.reset_bomb()
            return
        s.players = {k: p for k, p in s.players.items() if p.ws}
        player_list = list(s.players.values())
        count = max(1, len(player_list))
        for i, p in enumerate(player_list):
            p.reset()
            p.team = "attackers" if i % 2 == 0 else "rescuers"
            p.yaw = round(((i / count) * 360.0 + 180.0) % 360.0 - 180.0, 1)
            p.pitch = round(random.uniform(-4, 6), 1)
        s.state, s.ends, s.wave, s.drones = "COUNTDOWN", time.time() + 3, 0, []
        s.reset_bomb()

    def start_bomb_match(s, duration=None):
        if duration is not None:
            s.duration = min(600, max(30, int(duration)))
        s.mode = "bomb"
        s.players = {k: p for k, p in s.players.items() if p.ws or p.is_bot}
        player_list = list(s.players.values())
        count = max(1, len(player_list))
        for i, p in enumerate(player_list):
            p.reset()
            if p.team not in ("attackers", "rescuers"):
                p.team = "attackers" if i % 2 == 0 else "rescuers"
            p.yaw = round(((i / count) * 360.0 + 180.0) % 360.0 - 180.0, 1)
            p.pitch = round(random.uniform(-4, 6), 1)
        s.reset_bomb()
        s.started = True
        s.state, s.ends, s.wave, s.drones = "COUNTDOWN", time.time() + 3, 0, []
        s.dirty = True

    def start_bomb_round(s, now):
        s.round_number += 1
        s.phase = "buy"
        s.phase_ends_at = now + BUY_SECONDS
        s.bomb_status = "unplanted"
        s.plant_progress = 0.0
        s.defuse_progress = 0.0
        s.bomb_expires_at = 0.0
        s.planter_id = None
        s.defuser_id = None
        s.last_winner = None
        s.planted_spot = None
        s.spots = s.generate_spots()
        s.site_yaw = round(((s.spots[0]["angle_deg"] + 180.0) % 360.0) - 180.0, 1)
        for p in s.players.values():
            p.hp, p.ammo, p.alive, p.reload_at, p.respawn_at, p.shield = MAX_HP, MAX_AMMO, True, 0, 0, 0
            p.pos_x, p.pos_y = 0.0, 0.0
        # Pick EXACTLY ONE random carrier from attackers (preferring alive human players).
        human_attackers = [p for p in s.players.values() if p.team == "attackers" and p.alive and not p.is_bot and p.ws]
        bot_attackers = [p for p in s.players.values() if p.team == "attackers" and p.alive]
        pool = human_attackers or bot_attackers
        s.carrier_id = random.choice(pool).pub if pool else None
        s.dirty = True

    async def end_bomb_round(s, winner, status, now):
        s.bomb_status = status
        s.phase = "round_over"
        s.phase_ends_at = now + ROUND_OVER_SECONDS
        s.last_winner = winner
        s.round_wins[winner] += 1
        s.planter_id = None
        s.defuser_id = None
        s.dirty = True
        for p in s.online():
            reward = 150 if p.team == winner else 75
            p.coins += reward
            p.score += 50 if p.team == winner else 15
            await s.send(p, {"type": "round_reward", "winner": winner, "coins": reward, "total_coins": p.coins})
        await s.send_bomb_state()

    async def send_bomb_state(s):
        msg = {"type": "bomb_state", "bomb_state": s.bomb_state(), "now": time.time()}
        await asyncio.gather(*(s.send(p, msg) for p in s.online()))

    def is_ally(s, a, b):
        return a.team == b.team if s.mode == "bomb" else a.color == b.color

    def spawn_wave(s):
        s.wave += 1
        for _ in range(min(12, 2 + s.wave + len(s.online()))):
            s.next_id += 1
            s.drones.append({"id": s.next_id, "yaw": random.uniform(-70, 70) if s.wave < 3 else random.uniform(-180, 180),
                "pitch": random.uniform(-8, 22), "hp": 1 + (s.wave - 1) // 3,
                "ph": random.uniform(0, math.tau), "zap": time.time() + random.uniform(5, 10)})

    def damage(s, p, amount):
        p.hp = max(0, p.hp - amount)
        if not p.hp:
            p.alive = False
            if s.mode != "bomb":
                p.respawn_at = time.time() + 3
        s.dirty = True

    async def tick(s):
        now = time.time()
        dt = max(0.0, min(0.5, now - s.last_tick))
        s.last_tick = now
        if s.state == "COUNTDOWN" and now >= s.ends:
            s.state, s.ends, s.dirty = "PLAYING", now + s.duration, True
            if s.mode == "coop": s.spawn_wave()
            elif s.mode == "bomb": s.start_bomb_round(now)
        if s.state == "PLAYING":
            if now >= s.ends and s.mode != "bomb":
                s.state, s.drones, s.dirty = "RESULTS", [], True
            else:
                for p in s.players.values():
                    if p.reload_at and now >= p.reload_at:
                        p.ammo, p.reload_at, s.dirty = MAX_AMMO, 0, True
                    if p.respawn_at and now >= p.respawn_at and s.mode != "bomb":
                        p.hp, p.ammo, p.alive, p.respawn_at, p.reload_at = MAX_HP, MAX_AMMO, True, 0, 0
                        p.shield, s.dirty = now + SHIELD, True
                if s.mode == "coop":
                    for d in s.drones:
                        if now >= d["zap"]:
                            d["zap"] = now + max(4, 10 - s.wave * 0.5) + random.random() * 3
                            targets = [p for p in s.online() if p.hp and p.shield <= now]
                            if targets:
                                t = random.choice(targets)
                                s.damage(t, 8)
                                await s.send(t, {"type": "damaged"})
                    if not s.drones: s.spawn_wave(); s.dirty = True
                elif s.mode == "bomb":
                    if s.phase == "buy" and now >= s.phase_ends_at:
                        s.phase = "live"
                        s.phase_ends_at = now + LIVE_SECONDS
                        s.dirty = True
                    elif s.phase == "round_over" and now >= s.phase_ends_at:
                        if s.round_wins["attackers"] >= 5 or s.round_wins["rescuers"] >= 5:
                            s.state, s.started, s.phase, s.dirty = "RESULTS", False, "lobby", True
                        else:
                            s.start_bomb_round(now)
                    elif s.phase == "live":
                        # Channeling bomb plant (attackers only)
                        if s.bomb_status == "unplanted" and s.planter_id:
                            pl = s.players.get(s.planter_id)
                            if not pl or not pl.ws or not pl.alive or not pl.hp or pl.team != "attackers":
                                s.planter_id = None
                                s.plant_progress = 0.0
                            else:
                                s.plant_progress = min(1.0, s.plant_progress + dt / PLANT_SECONDS)
                                s.dirty = True
                                if s.plant_progress >= 1.0:
                                    s.bomb_status = "planted"
                                    s.bomb_expires_at = now + BOMB_TIMER
                                    s.planter_id = None
                                    s.carrier_id = None
                                    await s.send_bomb_state()
                        elif s.plant_progress > 0 and s.bomb_status == "unplanted":
                            s.plant_progress = 0.0
                            s.dirty = True

                        # Channeling bomb defuse (rescuers only)
                        if s.bomb_status == "planted" and s.defuser_id:
                            df = s.players.get(s.defuser_id)
                            if not df or not df.ws or not df.alive or not df.hp or df.team != "rescuers":
                                s.defuser_id = None
                                s.defuse_progress = 0.0
                            else:
                                s.defuse_progress = min(1.0, s.defuse_progress + dt / DEFUSE_SECONDS)
                                s.dirty = True
                                if s.defuse_progress >= 1.0:
                                    await s.end_bomb_round("rescuers", "defused", now)
                        elif s.defuse_progress > 0 and s.bomb_status == "planted":
                            s.defuse_progress = 0.0
                            s.dirty = True

                        # Bomb detonation check
                        if s.phase == "live" and s.bomb_status == "planted" and now >= s.bomb_expires_at:
                            await s.end_bomb_round("attackers", "exploded", now)
                        # Live timer expiration (unplanted -> rescuers win)
                        elif s.phase == "live" and s.bomb_status == "unplanted" and now >= s.phase_ends_at:
                            await s.end_bomb_round("rescuers", "unplanted", now)
                        # Elimination checks (humans + bots, only when >= 2 active participants)
                        elif s.phase == "live":
                            active_players = [pl for pl in s.players.values() if pl.ws or pl.is_bot]
                            if len(active_players) >= 2:
                                atk_alive = any(pl.alive and pl.hp > 0 for pl in active_players if pl.team == "attackers")
                                rsc_alive = any(pl.alive and pl.hp > 0 for pl in active_players if pl.team == "rescuers")
                                if not rsc_alive:
                                    await s.end_bomb_round("attackers", s.bomb_status, now)
                                elif not atk_alive and s.bomb_status == "unplanted":
                                    await s.end_bomb_round("rescuers", s.bomb_status, now)
        if s.dirty or (s.state in ("COUNTDOWN", "PLAYING") and now - s.synced >= 1):
            await s.broadcast()

    async def handle(s, pid, p, m):
        a, now = m.get("type"), time.time()
        alive = s.state == "PLAYING" and p.hp > 0 and p.alive
        if a == "ping":
            await s.send(p, {"type": "pong"})
        elif a == "join" and s.state == "LOBBY" and m.get("color") in COLORS:
            p.color, s.dirty = m["color"], True
        elif a == "start_match" and ((s.state == "LOBBY" and pid == s.host) or s.state == "RESULTS"):
            s.start(m.get("mode", s.mode), int(m.get("duration", s.duration))); s.dirty = True
        elif a == "switch_team" and s.state == "LOBBY" and s.mode == "bomb" and not s.started:
            new_team = m.get("team")
            if new_team in ("attackers", "rescuers"):
                tid = m.get("target_id")
                target = None
                if not tid or tid == p.pub or tid == pid:
                    target = p
                elif pid == s.host:
                    target = s.players.get(tid) or next((pl for pl in s.players.values() if pl.pub == tid), None)
                if target:
                    target.team = new_team
                    s.dirty = True
        elif a == "add_bot" and pid == s.host and s.state == "LOBBY" and s.mode == "bomb" and not s.started:
            team = m.get("team")
            if team in ("attackers", "rescuers") and len(s.players) < 16:
                s.bot_seq += 1
                bot_key = f"bot_{uuid.uuid4().hex[:10]}"
                bot_color = "amber" if team == "attackers" else "cyan"
                bot_name = f"Bot {s.bot_seq}"
                s.players[bot_key] = Player(bot_name, bot_color, is_bot=True, team=team)
                s.dirty = True
        elif a == "remove_bot" and pid == s.host and s.state == "LOBBY" and s.mode == "bomb" and not s.started:
            bid = m.get("bot_id") or m.get("target_id")
            if bid:
                key = bid if bid in s.players and s.players[bid].is_bot else next(
                    (k for k, pl in s.players.items() if pl.is_bot and pl.pub == bid), None
                )
                if key:
                    del s.players[key]
                    s.dirty = True
        elif a == "start_bomb_match" and pid == s.host and s.state == "LOBBY" and s.mode == "bomb" and not s.started:
            s.start_bomb_match(m.get("duration", s.duration))
        elif a == "bomb_plant" and s.mode == "bomb":
            active = bool(m.get("active", True))
            if not active:
                if s.planter_id == pid:
                    s.planter_id = None
                    s.plant_progress = 0.0
                    s.dirty = True
                await s.send_bomb_state()
                return
            if s.phase != "live" or s.bomb_status != "unplanted":
                return
            # (a) Strict carrier check
            if p.pub != s.carrier_id:
                await s.send(p, {"type": "bomb_error", "message": "Only the bomb carrier can plant"})
                return
            # (b) Strict alive check
            if not p.alive or p.hp <= 0:
                await s.send(p, {"type": "bomb_error", "message": "Eliminated players cannot plant"})
                return
            # (c) Strict spot distance check (must be inside spot A, B, or C radius)
            if isinstance(m.get("x"), (int, float)) and isinstance(m.get("y"), (int, float)):
                p.pos_x = float(m["x"])
                p.pos_y = float(m["y"])
            inside_spot = None
            for sp in s.spots:
                if math.hypot(p.pos_x - sp["x"], p.pos_y - sp["y"]) <= sp["radius_m"]:
                    inside_spot = sp["id"]
                    break
            if not inside_spot:
                await s.send(p, {"type": "bomb_error", "message": "Must be inside spot A, B, or C"})
                return
            s.planter_id = pid
            s.planted_spot = inside_spot
            s.dirty = True
            await s.send_bomb_state()
        elif a == "bomb_defuse" and alive and s.mode == "bomb":
            active = bool(m.get("active", True))
            if active and s.phase == "live" and s.bomb_status == "planted" and p.team == "rescuers":
                s.defuser_id = pid
                s.dirty = True
            elif not active and s.defuser_id == pid:
                s.defuser_id = None
                s.defuse_progress = 0.0
                s.dirty = True
            await s.send_bomb_state()
        elif a == "fire" and alive:
            weapon = m.get("weapon") if m.get("weapon") in WEAPONS else "pistol"
            cd = WEAPONS[weapon]["cooldown"]
            if p.ammo > 0 and not p.reload_at and now - p.last_fire >= p.last_cooldown:
                p.ammo -= 1; p.last_fire = p.shot = now
                p.shot_weapon = weapon; p.last_cooldown = cd
                s.dirty = True
                raw_tid = m.get("target_id")
                if raw_tid is not None and raw_tid != "":
                    vt = s.players.get(raw_tid) or next((pl for pl in s.players.values() if pl.pub == raw_tid), None)
                    if vt is None or vt is p or s.is_ally(p, vt):
                        p.shot = 0
            else:
                await s.send(p, {"type": "fire_blocked", "weapon": weapon,
                    "retry_ms": max(0, int((p.last_cooldown - (now - p.last_fire)) * 1000))})
        elif a == "reload" and alive and p.ammo < MAX_AMMO and not p.reload_at:
            weapon = m.get("weapon") if m.get("weapon") in WEAPONS else p.shot_weapon
            p.reload_at, s.dirty = now + WEAPONS[weapon]["reload"], True
        elif a == "drone_kill" and alive and s.mode == "coop" and now - p.shot < 0.5:
            d = next((d for d in s.drones if d["id"] == m.get("drone")), None)
            if d:
                p.shot = 0; d["hp"] -= 1; p.score += 10; s.dirty = True
                if d["hp"] <= 0:
                    s.drones.remove(d); p.score += 90
                await s.send(p, {"type": "hit"})
        elif a == "hit_claim" and alive and s.mode in ("pvp", "bomb") and now - p.shot < 0.5:
            if s.mode == "bomb" and s.phase != "live":
                return
            weapon = m.get("weapon") if m.get("weapon") in WEAPONS else p.shot_weapon
            spec = WEAPONS[weapon]
            zone = "head" if m.get("zone") == "head" else "body"
            target_id = m.get("target_id")
            if not target_id:
                return
            t = s.players.get(target_id) or next((pl for pl in s.players.values() if pl.pub == target_id), None)
            if t is None or t is p or (not t.is_bot and not t.ws) or not t.hp or not t.alive or t.shield > now:
                return
            # Friendly Fire Protection: matching team = safe non-damaging event.
            if s.is_ally(p, t):
                p.shot = 0
                await s.send(p, {"type": "friendly_fire", "target_id": t.pub})
                return
            dmg = spec["head_damage"] if zone == "head" else spec["body_damage"]
            delta = spec["head_score"] if zone == "head" else spec["body_score"]
            p.shot = 0; s.damage(t, dmg); p.score += delta; s.dirty = True
            hit_event = {
                "type": "hit",
                "shooter_id": p.pub,
                "target_id": t.pub,
                "weapon": weapon,
                "zone": zone,
                "points_delta": delta,
                "damage": dmg,
                "target_hp": t.hp,
                "scores": {pl.pub: pl.score for pl in s.players.values()},
            }
            await asyncio.gather(*(s.send(pl, hit_event) for pl in s.online()))
            if not t.is_bot:
                await s.send(t, {"type": "damaged", "from": p.pub, "weapon": weapon, "zone": zone, "damage": dmg})

class RoomManager:
    def __init__(s): s.rooms = {}
    async def run(s):
        while True:
            for code, r in list(s.rooms.items()):
                try:
                    if r.online(): r.idle = time.time()
                    elif time.time() - r.idle > TTL:
                        del s.rooms[code]; continue
                    await r.tick()
                except Exception as e:
                    print("tick error", code, e)
            await asyncio.sleep(0.1)

manager = RoomManager()

@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(manager.run())
    yield
    task.cancel()

app = FastAPI(lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if ALLOW_ALL_ORIGINS else ALLOWED_ORIGINS,
    allow_credentials=not ALLOW_ALL_ORIGINS,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

@app.get("/health")
def health(): return {"ok": True, "rooms": len(manager.rooms)}

@app.websocket("/ws/{room_code}")
async def ws_endpoint(ws: WebSocket, room_code: str, player_id: str = "", name: str = "Player", color: str = "cyan"):
    code = room_code.upper()
    if not origin_allowed(ws.headers.get("origin"), ws.headers.get("host")):
        await ws.accept()
        return await ws.close(4003)
    await ws.accept()
    if not re.fullmatch("[A-Z]{4}", code) or not 8 <= len(player_id) <= 64:
        return await ws.close(4000)
    room = manager.rooms.setdefault(code, Room(code))
    p = room.players.get(player_id)
    if not p:
        if len(room.players) >= 16: return await ws.close(4001)
        atk_cnt = sum(1 for pl in room.players.values() if pl.team == "attackers")
        rsc_cnt = sum(1 for pl in room.players.values() if pl.team == "rescuers")
        team = "attackers" if atk_cnt <= rsc_cnt else "rescuers"
        p = room.players[player_id] = Player(name.strip()[:16] or "Player", color if color in COLORS else "cyan", team=team)
    old, p.ws = p.ws, ws
    if old:
        with suppress(Exception): await old.close(4002)
    if room.host not in room.players or not room.players[room.host].ws:
        room.host = player_id
    await room.send(p, {"type": "welcome", "you": p.pub, **({"bomb_state": room.bomb_state()} if room.mode == "bomb" else {})})
    await room.broadcast()
    try:
        while True:
            try:
                m = json.loads(await ws.receive_text())
                await room.handle(player_id, p, m)
                if room.dirty: await room.broadcast()
            except (ValueError, TypeError, AttributeError):
                continue
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        if p.ws is ws:
            p.ws, room.dirty, room.idle = None, True, time.time()
            if room.host == player_id:
                room.host = next((k for k, v in room.players.items() if v.ws), player_id)

dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if dist.exists():
    app.mount("/", StaticFiles(directory=dist, html=True), name="static")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.main:app", host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
