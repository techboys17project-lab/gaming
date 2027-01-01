import asyncio, json, math, os, random, re, time, urllib.parse, urllib.request, uuid
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

PUDHERI_MAP_ID = "pudheri_periyapalaiyathu_30m"
DEFAULT_ANCHOR = {"lat": 13.0846, "lng": 79.6283}
OVERPASS_URL = "https://overpass-api.de/api/interpreter"
SPOT_MIN_M, SPOT_MAX_M, SPOT_RADIUS_M, SPOT_MIN_SEP_M = 12.0, 150.0, 1.0, 14.0
MAP_RADIUS_M, SCAN_LOCK_RADIUS_M, PRELOAD_RADIUS_M = 150.0, 150.0, 150.0
SPAWN_RADIUS_M, STAGING_SECONDS = 10.0, 60.0

def pudheri_spawns(anchor: dict) -> dict:
    lat0 = float(anchor.get("lat", DEFAULT_ANCHOR["lat"]))
    lng0 = float(anchor.get("lng", DEFAULT_ANCHOR["lng"]))
    atk_lat, atk_lng = meters_to_latlng(lat0, lng0, 10.0, -48.0)
    rsc_lat, rsc_lng = meters_to_latlng(lat0, lng0, -18.0, 2.0)
    return {
        "attacker_spawn": {"lat": atk_lat, "lng": atk_lng, "x": 10.0, "y": -48.0, "radius_m": SPAWN_RADIUS_M},
        "rescuer_spawn": {"lat": rsc_lat, "lng": rsc_lng, "x": -18.0, "y": 2.0, "radius_m": SPAWN_RADIUS_M},
    }

def pudheri_sites(anchor: dict) -> list[dict]:
    lat0 = float(anchor.get("lat", DEFAULT_ANCHOR["lat"]))
    lng0 = float(anchor.get("lng", DEFAULT_ANCHOR["lng"]))
    b_lat, b_lng = meters_to_latlng(lat0, lng0, -24.0, -14.0)
    return [
        {
            "id": "A",
            "name": "periyapalaiyathu amman",
            "lat": round(lat0, 7),
            "lng": round(lng0, 7),
            "x": 0.0,
            "y": 0.0,
            "z": 0.0,
            "distance_m": 0.0,
            "angle_deg": 0.0,
            "radius_m": SPOT_RADIUS_M,
            "radius": SPOT_RADIUS_M,
            "on_road": True,
        },
        {
            "id": "B",
            "name": "Volleyball Ground",
            "lat": b_lat,
            "lng": b_lng,
            "x": -24.0,
            "y": -14.0,
            "z": -14.0,
            "distance_m": round(math.hypot(-24.0, -14.0), 1),
            "angle_deg": round((math.degrees(math.atan2(-24.0, 14.0))) % 360.0, 1),
            "radius_m": SPOT_RADIUS_M,
            "radius": SPOT_RADIUS_M,
            "on_road": True,
        },
    ]

TRIAL_WALK_TARGET_M = 15.0

def meters_to_latlng(lat0: float, lng0: float, x_m: float, y_m: float) -> tuple[float, float]:
    # Radar convention: +x = East (m), +y/+z = South (m)
    dlat = -y_m / 111320.0
    cos_lat = max(0.01, math.cos(math.radians(lat0)))
    dlng = x_m / (111320.0 * cos_lat)
    return round(lat0 + dlat, 7), round(lng0 + dlng, 7)

def latlng_to_meters(lat0: float, lng0: float, lat: float, lng: float) -> tuple[float, float]:
    cos_lat = max(0.01, math.cos(math.radians(lat0)))
    x_m = (lng - lng0) * 111320.0 * cos_lat
    y_m = -(lat - lat0) * 111320.0
    return x_m, y_m

def _build_spot(label: str, lat0: float, lng0: float, x_m: float, y_m: float, on_road: bool, lat: float | None = None, lng: float | None = None) -> dict:
    dist = round(math.hypot(x_m, y_m), 1)
    ang = round((math.degrees(math.atan2(x_m, -y_m))) % 360.0, 1)
    slat, slng = (round(lat, 7), round(lng, 7)) if lat is not None and lng is not None else meters_to_latlng(lat0, lng0, x_m, y_m)
    rx, ry = round(x_m, 1), round(y_m, 1)
    return {
        "id": label,
        "lat": slat,
        "lng": slng,
        "x": rx,
        "y": ry,
        "z": ry,
        "distance_m": dist,
        "angle_deg": ang,
        "radius_m": SPOT_RADIUS_M,
        "radius": SPOT_RADIUS_M,
        "on_road": on_road,
    }

def _fallback_road_spots(anchor: dict, existing: list[dict] | None = None, round_seed: int = 1) -> list[dict]:
    # Deterministic fallback road-center segments at 12-30m (>= 100 deg separation).
    lat0, lng0 = float(anchor["lat"]), float(anchor["lng"])
    chosen: list[dict] = list(existing) if existing else []
    rng = random.Random(f"{lat0:.5f}:{lng0:.5f}:{round_seed}")
    base_angle = rng.uniform(0.0, 360.0)
    fallback_candidates = []
    for offset in (0.0, 118.0, 236.0, 60.0, 178.0, 296.0):
        ang = (base_angle + offset + rng.uniform(-10.0, 10.0)) % 360.0
        dist = rng.uniform(14.0, 28.0)
        rad = math.radians(ang)
        fallback_candidates.append((math.sin(rad) * dist, -math.cos(rad) * dist))
    labels = ("A", "B", "C")
    for x_m, y_m in fallback_candidates:
        if len(chosen) >= 3:
            break
        if all(math.hypot(x_m - sp["x"], y_m - sp["y"]) >= SPOT_MIN_SEP_M for sp in chosen):
            chosen.append(_build_spot(labels[len(chosen)], lat0, lng0, x_m, y_m, on_road=False))
    while len(chosen) < 3:
        ang = (base_angle + len(chosen) * 120.0) % 360.0
        dist = 22.0
        rad = math.radians(ang)
        chosen.append(_build_spot(labels[len(chosen)], lat0, lng0, math.sin(rad) * dist, -math.cos(rad) * dist, on_road=False))
    return chosen

def fetch_road_center_spots(anchor: dict, round_seed: int = 1) -> list[dict]:
    lat0, lng0 = float(anchor.get("lat", DEFAULT_ANCHOR["lat"])), float(anchor.get("lng", DEFAULT_ANCHOR["lng"]))
    query = f'[out:json][timeout:2];way(around:40,{lat0:.6f},{lng0:.6f})["highway"];out geom;'
    candidates: list[tuple[float, float, float, float, int]] = []
    try:
        data = urllib.parse.urlencode({"data": query}).encode("utf-8")
        req = urllib.request.Request(
            OVERPASS_URL,
            data=data,
            headers={"User-Agent": "WarzoneAR-BombMode/1.0"},
        )
        with urllib.request.urlopen(req, timeout=1.8) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        for el in payload.get("elements", []):
            geom = el.get("geometry") or []
            wid = int(el.get("id", 0))
            for i in range(len(geom) - 1):
                p1, p2 = geom[i], geom[i + 1]
                mlat = (float(p1["lat"]) + float(p2["lat"])) * 0.5
                mlng = (float(p1["lon"]) + float(p2["lon"])) * 0.5
                x_m, y_m = latlng_to_meters(lat0, lng0, mlat, mlng)
                dist = math.hypot(x_m, y_m)
                if SPOT_MIN_M <= dist <= SPOT_MAX_M:
                    candidates.append((x_m, y_m, mlat, mlng, wid))
    except Exception:
        candidates = []

    if candidates:
        rng = random.Random(f"{lat0:.5f}:{lng0:.5f}:{round_seed}:osm")
        rng.shuffle(candidates)
        chosen: list[dict] = []
        used_ways: set[int] = set()
        labels = ("A", "B", "C")
        # First pass: prefer distinct road ways with >= SPOT_MIN_SEP_M separation.
        for x_m, y_m, mlat, mlng, wid in candidates:
            if len(chosen) >= 3:
                break
            if wid in used_ways:
                continue
            if all(math.hypot(x_m - sp["x"], y_m - sp["y"]) >= SPOT_MIN_SEP_M for sp in chosen):
                used_ways.add(wid)
                chosen.append(_build_spot(labels[len(chosen)], lat0, lng0, x_m, y_m, on_road=True, lat=mlat, lng=mlng))
        # Second pass: allow same way if distinct ways weren't enough.
        if len(chosen) < 3:
            for x_m, y_m, mlat, mlng, _wid in candidates:
                if len(chosen) >= 3:
                    break
                if all(math.hypot(x_m - sp["x"], y_m - sp["y"]) >= SPOT_MIN_SEP_M for sp in chosen):
                    chosen.append(_build_spot(labels[len(chosen)], lat0, lng0, x_m, y_m, on_road=True, lat=mlat, lng=mlng))
        if len(chosen) >= 3:
            return chosen
        return _fallback_road_spots(anchor, existing=chosen, round_seed=round_seed)

    return _fallback_road_spots(anchor, round_seed=round_seed)

def pistol_range_damage(distance_m: float) -> int:
    d = max(0.0, float(distance_m)) if math.isfinite(distance_m) else 10.0
    if d <= 5.0:
        return 15
    if d <= 10.0:
        return 10
    return max(1, round(10.0 - (d - 10.0) * 0.25))

def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp * 0.5) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl * 0.5) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))

def enu_bearing_deg(east_m: float, north_m: float) -> float:
    return (math.degrees(math.atan2(east_m, north_m)) + 360.0) % 360.0

def angle_diff_deg(a: float, b: float) -> float:
    return abs((a - b + 180.0) % 360.0 - 180.0)

COOLDOWN, SHIELD, MAX_HP, MAX_AMMO, RELOAD = 0.25, 2.0, 100, 12, 1.2
WEAPONS = {
    "pistol": {"cooldown": 0.25, "reload": 1.2, "body_damage": 20, "head_damage": 40, "body_score": 5, "head_score": -30},
    "rifle":  {"cooldown": 0.16, "reload": 2.2, "body_damage": 24, "head_damage": 48, "body_score": 10, "head_score": -35},
    "sniper": {"cooldown": 1.0,  "reload": 5.0, "body_damage": 45, "head_damage": 80, "body_score": 20, "head_score": -60},
    "burst":  {"cooldown": 0.32, "reload": 1.8, "body_damage": 25, "head_damage": 50, "body_score": 10, "head_score": -35},
    "plasma": {"cooldown": 0.55, "reload": 2.2, "body_damage": 35, "head_damage": 65, "body_score": 15, "head_score": -45},
}
BUY_SECONDS, LIVE_SECONDS, BOMB_TIMER, ROUND_OVER_SECONDS = 8.0, 90.0, 300.0, 5.0
PLANT_SECONDS, DEFUSE_SECONDS = 3.0, 8.0
DURATION = int(os.getenv("MATCH_SECONDS", "180"))
TTL, COLORS = 600, ("cyan", "magenta", "amber", "lime")
ARENA_TEAMS = ("team1", "team2", "team3", "team4")
ARENA_TEAM_MAX = 4
ARENA_TEAM_COLOR = {"team1": "cyan", "team2": "amber", "team3": "magenta", "team4": "lime"}
VALID_TEAMS = ("attackers", "rescuers", *ARENA_TEAMS)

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
        s.team = team if team in VALID_TEAMS else "attackers"
        s.coins = 0
        s.pos_x = 0.0
        s.pos_y = 0.0
        s.pose_lat = None
        s.pose_lng = None
        s.pose_accuracy_m = None
        s.pose_heading_deg = None
        s.pose_updated_at = 0.0
        s.bomb_visible = False
        s.bomb_visible_at = 0.0
        s.trial_walked_m = 0.0
        s.trial_last_lat = None
        s.trial_last_lng = None
        s.latest_pose = None
        s.yaw, s.pitch, s.ph = 0.0, 0.0, random.uniform(0, math.tau)
        s.reset()
    def reset(s):
        s.hp, s.ammo, s.score, s.alive = MAX_HP, MAX_AMMO, 0, True
        s.ready = bool(getattr(s, "is_bot", False))
        s.trial_walked_m = TRIAL_WALK_TARGET_M if bool(getattr(s, "is_bot", False)) else 0.0
        s.trial_last_lat = None
        s.trial_last_lng = None
        s.killer_id = None
        s.last_fire = s.last_cooldown = s.reload_at = s.respawn_at = s.shield = s.shot = 0.0
        s.shot_weapon = "pistol"

class Room:
    def __init__(s, code):
        s.code, s.players, s.host, s.state, s.mode = code, {}, None, "LOBBY", "coop"
        s.drones, s.wave, s.next_id, s.ends = [], 0, 0, 0.0
        s.bot_seq = 0
        s.arena_started = False
        s.duration, s.dirty, s.synced, s.idle = DURATION, True, 0.0, time.time()
        s.anchor = dict(DEFAULT_ANCHOR)
        s.reset_bomb()

    def reset_bomb(s):
        s.started = False
        s.combat_active = False
        s.round_number = 0
        s.phase = "lobby"
        s.phase_ends_at = 0.0
        s.staging_ends_at = 0.0
        s.staging_last_tick = 0.0
        s.spawn_missing = []
        s.bomb_status = "unplanted"
        s.plant_progress = 0.0
        s.plant_started_at = 0.0
        s.defuse_progress = 0.0
        s.bomb_expires_at = 0.0
        s.planter_id = None
        s.defuser_id = None
        s.round_wins = {"attackers": 0, "rescuers": 0}
        s.last_winner = None
        s.site_yaw = 0.0
        s.site_pitch = -2.0
        s.map_id = PUDHERI_MAP_ID
        s.map_mode = "gps_anchored"
        s.map_radius_m = MAP_RADIUS_M
        s.radius_meters = int(MAP_RADIUS_M)
        s.spot_radius_m = SPOT_RADIUS_M
        s.scan_lock_radius_m = int(SCAN_LOCK_RADIUS_M)
        s.preload_radius_m = int(PRELOAD_RADIUS_M)
        s.override_anchor = False
        s.hybrid_gps_fallback = False
        s.spots = pudheri_sites(s.anchor)
        s.planted_spot = None
        s.carrier_id = None
        s._spots_task = None
        s.last_tick = time.time()

    def _ensure_bomb_defaults(s):
        if not isinstance(getattr(s, "anchor", None), dict) or "lat" not in s.anchor or "lng" not in s.anchor:
            s.anchor = dict(DEFAULT_ANCHOR)
        if not isinstance(getattr(s, "spots", None), list):
            s.spots = []
        if not isinstance(getattr(s, "round_wins", None), dict):
            s.round_wins = {"attackers": 0, "rescuers": 0}
        s.round_wins.setdefault("attackers", 0)
        s.round_wins.setdefault("rescuers", 0)
        if getattr(s, "bomb_status", None) not in ("unplanted", "planted", "defused", "exploded"):
            s.bomb_status = "unplanted"
        if getattr(s, "phase", None) not in ("lobby", "trial_staging", "staging_failed", "buy", "live", "round_over"):
            s.phase = "lobby"
        s.round_number = int(getattr(s, "round_number", 0) or 0)
        s.carrier_id = getattr(s, "carrier_id", None) or None
        s.planted_spot = getattr(s, "planted_spot", None) or None

    def _spot_distance_m(s, p, sp: dict) -> float:
        if (
            p.pose_lat is not None
            and p.pose_lng is not None
            and isinstance(sp.get("lat"), (int, float))
            and isinstance(sp.get("lng"), (int, float))
        ):
            return haversine_m(p.pose_lat, p.pose_lng, float(sp["lat"]), float(sp["lng"]))
        return math.hypot(p.pos_x - float(sp.get("x", 0.0)), p.pos_y - float(sp.get("y", 0.0)))

    def _is_inside_spot(s, x: float, y: float, lat: float | None = None, lng: float | None = None) -> str | None:
        for sp in (s.spots or []):
            rad = float(sp.get("radius_m", sp.get("radius", SPOT_RADIUS_M)) or SPOT_RADIUS_M)
            if (
                lat is not None
                and lng is not None
                and isinstance(sp.get("lat"), (int, float))
                and isinstance(sp.get("lng"), (int, float))
            ):
                if haversine_m(lat, lng, float(sp["lat"]), float(sp["lng"])) <= rad:
                    return sp.get("id")
            else:
                sx = sp.get("x")
                sy = sp.get("y")
                if isinstance(sx, (int, float)) and isinstance(sy, (int, float)):
                    if math.hypot(x - sx, y - sy) <= rad:
                        return sp.get("id")
        return None

    def generate_spots(s):
        return _fallback_road_spots(s.anchor, round_seed=s.round_number or 1)

    def _player_zone_metrics(s, p) -> tuple[float | None, bool, bool]:
        if p.pose_lat is None or p.pose_lng is None:
            return None, False, False
        dist = haversine_m(p.pose_lat, p.pose_lng, s.anchor["lat"], s.anchor["lng"])
        map_r = float(getattr(s, "map_radius_m", MAP_RADIUS_M) or MAP_RADIUS_M)
        in_map = dist <= map_r
        return round(dist, 2), in_map, in_map

    def _player_spawn_metrics(s, p) -> tuple[float | None, bool]:
        if p.is_bot:
            return 0.0, True
        if p.pose_lat is None or p.pose_lng is None:
            return None, False
        spawns = pudheri_spawns(s.anchor)
        target = spawns["attacker_spawn"] if p.team == "attackers" else spawns["rescuer_spawn"]
        dist = haversine_m(p.pose_lat, p.pose_lng, target["lat"], target["lng"])
        return round(dist, 1), dist <= SPAWN_RADIUS_M

    def _player_trial_metrics(s, p) -> tuple[float, float, bool, bool]:
        if p.is_bot:
            return TRIAL_WALK_TARGET_M, TRIAL_WALK_TARGET_M, True, True
        _dist, in_sp = s._player_spawn_metrics(p)
        walked = round(float(getattr(p, "trial_walked_m", 0.0) or 0.0), 1)
        walk_ok = walked >= TRIAL_WALK_TARGET_M
        trial_ready = bool(in_sp and walk_ok and getattr(p, "ready", False))
        return walked, TRIAL_WALK_TARGET_M, in_sp, trial_ready

    def _trial_gate_summary(s) -> tuple[bool, bool, bool, list[str]]:
        active = [pl for pl in s.players.values() if pl.ws or pl.is_bot]
        if not active:
            return False, False, False, []
        atk_list = [pl for pl in active if pl.team == "attackers"]
        rsc_list = [pl for pl in active if pl.team == "rescuers"]
        missing: list[str] = []
        atk_ok = bool(atk_list)
        rsc_ok = bool(rsc_list)
        for pl in active:
            walked, target_m, in_sp, t_ready = s._player_trial_metrics(pl)
            if not t_ready:
                rem = max(0.0, round(target_m - walked, 1))
                detail = f"{pl.name} ({rem:.0f}m)" if rem > 0 else f"{pl.name} (zone/ready)"
                missing.append(detail)
                if pl.team == "attackers":
                    atk_ok = False
                elif pl.team == "rescuers":
                    rsc_ok = False
        return atk_ok, rsc_ok, (atk_ok and rsc_ok), missing

    def _spawn_ready_summary(s) -> tuple[bool, list[str]]:
        _atk, _rsc, ready_all, missing = s._trial_gate_summary()
        return ready_all, missing

    def bomb_state(s):
        s._ensure_bomb_defaults()
        now = time.time()
        spawns = pudheri_spawns(s.anchor)
        atk_ok, rsc_ok, ready_all, missing = s._trial_gate_summary()
        staging_ends = float(getattr(s, "staging_ends_at", 0.0) or 0.0)
        staging_rem = max(0, math.ceil(staging_ends - now)) if s.phase == "trial_staging" and staging_ends > 0 else 0
        return {
            "started": bool(getattr(s, "started", False)),
            "combat_active": bool(getattr(s, "combat_active", False)),
            "map_id": getattr(s, "map_id", PUDHERI_MAP_ID),
            "map_mode": "gps_anchored",
            "round_number": s.round_number,
            "phase": s.phase,
            "phase_ends_at": float(getattr(s, "phase_ends_at", 0.0) or 0.0),
            "staging_ends_at": staging_ends,
            "staging_remaining_s": staging_rem,
            "spawn_radius_m": SPAWN_RADIUS_M,
            "trial_walk_target_m": TRIAL_WALK_TARGET_M,
            "attacker_trial_complete": atk_ok,
            "rescuer_trial_complete": rsc_ok,
            "attacker_spawn": spawns["attacker_spawn"],
            "rescuer_spawn": spawns["rescuer_spawn"],
            "spawn_ready_all": ready_all,
            "spawn_missing": missing,
            "bomb_status": s.bomb_status,
            "plant_progress": round(float(getattr(s, "plant_progress", 0.0) or 0.0), 3),
            "defuse_progress": round(float(getattr(s, "defuse_progress", 0.0) or 0.0), 3),
            "bomb_expires_at": float(getattr(s, "bomb_expires_at", 0.0) or 0.0),
            "wins": dict(s.round_wins),
            "last_winner": getattr(s, "last_winner", None),
            "site_yaw": float(getattr(s, "site_yaw", 0.0) or 0.0),
            "site_pitch": float(getattr(s, "site_pitch", -2.0) or -2.0),
            "map_radius_m": float(getattr(s, "map_radius_m", MAP_RADIUS_M) or MAP_RADIUS_M),
            "spot_radius_m": float(getattr(s, "spot_radius_m", SPOT_RADIUS_M) or SPOT_RADIUS_M),
            "radius_meters": float(getattr(s, "map_radius_m", MAP_RADIUS_M) or MAP_RADIUS_M),
            "scan_lock_radius_m": float(getattr(s, "map_radius_m", MAP_RADIUS_M) or MAP_RADIUS_M),
            "preload_radius_m": float(getattr(s, "preload_radius_m", PRELOAD_RADIUS_M) or PRELOAD_RADIUS_M),
            "override_anchor": bool(getattr(s, "override_anchor", False)),
            "hybrid_gps_fallback": bool(getattr(s, "hybrid_gps_fallback", False)),
            "anchor": dict(s.anchor),
            "spots": list(s.spots),
            "planted_spot": s.planted_spot,
            "carrier_id": s.carrier_id,
        }

    def online(s): return [p for p in s.players.values() if p.ws]

    def snapshot(s):
        now = time.time()
        players_payload = []
        for p in s.players.values():
            dist_m, in_scan, in_play = s._player_zone_metrics(p)
            spawn_dist_m, in_spawn = s._player_spawn_metrics(p)
            walked_m, target_m, in_trial_zone, trial_ready = s._player_trial_metrics(p)
            gps_stale = (
                False
                if p.is_bot
                else (p.pose_lat is None or p.pose_lng is None or (now - float(p.pose_updated_at or 0.0)) > 10.0)
            )
            players_payload.append({
                "id": p.pub, "name": p.name, "color": p.color, "team": p.team, "is_bot": p.is_bot,
                "hp": p.hp, "alive": p.alive, "killer_id": p.killer_id, "ammo": p.ammo, "score": p.score, "coins": p.coins,
                "online": True if p.is_bot else bool(p.ws),
                "reloading": p.reload_at > 0, "shield": p.shield > now,
                "yaw": p.yaw, "pitch": p.pitch, "pos_x": round(p.pos_x, 2), "pos_y": round(p.pos_y, 2),
                "lat": p.pose_lat, "lng": p.pose_lng,
                "accuracy_m": p.pose_accuracy_m,
                "pose_updated_at": p.pose_updated_at,
                "latest_pose": p.latest_pose,
                "gps_stale": gps_stale,
                "distance_to_anchor_m": dist_m,
                "in_scan_lock": in_scan,
                "in_play_zone": in_play,
                "dist_to_spawn_m": spawn_dist_m,
                "in_spawn": in_spawn,
                "trial_walked_m": walked_m,
                "trial_target_m": target_m,
                "in_trial_zone": in_trial_zone,
                "trial_ready": trial_ready,
                "ready": True if p.is_bot else bool(getattr(p, "ready", False)),
                "ph": p.ph,
            })
        snap = {"type": "state", "code": s.code, "state": s.state, "mode": s.mode, "now": now,
                "left": max(0, s.ends - now), "wave": s.wave, "drones": s.drones,
                "host": s.players[s.host].pub if s.host in s.players else None,
                "players": players_payload}
        if s.mode == "bomb":
            snap["bomb_state"] = s.bomb_state()
        elif s.mode in ("arena", "pvp"):
            snap["arena_started"] = bool(getattr(s, "arena_started", False))
            snap["team_counts"] = {t: sum(1 for pl in s.players.values() if pl.team == t) for t in ARENA_TEAMS}
        return snap

    async def send(s, p, msg):
        with suppress(Exception):
            await asyncio.wait_for(p.ws.send_text(json.dumps(msg, separators=(",", ":"))), 1)

    async def broadcast(s):
        s.dirty, s.synced = False, time.time()
        msg = s.snapshot()
        await asyncio.gather(*(s.send(p, msg) for p in s.online()))

    def _team_count(s, team: str) -> int:
        return sum(1 for pl in s.players.values() if pl.team == team)

    def _pick_open_arena_team(s) -> str | None:
        counts = [(s._team_count(t), t) for t in ARENA_TEAMS]
        counts.sort(key=lambda item: (item[0], ARENA_TEAMS.index(item[1])))
        if counts and counts[0][0] < ARENA_TEAM_MAX:
            return counts[0][1]
        return None

    def start(s, mode, duration):
        if mode == "pvp":
            mode = "arena"
        s.mode = mode if mode in ("coop", "arena", "bomb") else "coop"
        s.duration = min(600, max(30, duration))
        if s.mode == "bomb":
            # Separate Bomb Mode lifecycle: enter pre-match Attackers vs Rescuers lobby first.
            s.arena_started = False
            s.players = {k: p for k, p in s.players.items() if p.ws or p.is_bot}
            for i, p in enumerate(s.players.values()):
                p.reset()
                if p.team not in ("attackers", "rescuers"):
                    p.team = "attackers" if i % 2 == 0 else "rescuers"
            s.state, s.ends, s.wave, s.drones = "LOBBY", 0.0, 0, []
            s.reset_bomb()
            return
        if s.mode == "arena":
            # Dedicated 4-team pre-match Arena lobby (max 4 per team, 16 total).
            s.arena_started = False
            s.players = {k: p for k, p in s.players.items() if p.ws or p.is_bot}
            # Preserve existing valid arena teams within cap; reassign overflow.
            used = {t: 0 for t in ARENA_TEAMS}
            overflow = []
            for p in s.players.values():
                p.reset()
                if p.team in ARENA_TEAMS and used[p.team] < ARENA_TEAM_MAX:
                    used[p.team] += 1
                    p.color = ARENA_TEAM_COLOR[p.team]
                else:
                    overflow.append(p)
            for p in overflow:
                t = min(ARENA_TEAMS, key=lambda name: used[name])
                p.team = t
                p.color = ARENA_TEAM_COLOR[t]
                used[t] += 1
            s.state, s.ends, s.wave, s.drones = "LOBBY", 0.0, 0, []
            s.reset_bomb()
            return
        s.arena_started = False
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

    def start_arena_match(s, duration=None):
        if duration is not None:
            s.duration = min(600, max(30, int(duration)))
        s.mode = "arena"
        s.players = {k: p for k, p in s.players.items() if p.ws or p.is_bot}
        player_list = list(s.players.values())
        count = max(1, len(player_list))
        for i, p in enumerate(player_list):
            p.reset()
            if p.team not in ARENA_TEAMS:
                p.team = ARENA_TEAMS[i % len(ARENA_TEAMS)]
            p.color = ARENA_TEAM_COLOR[p.team]
            p.yaw = round(((i / count) * 360.0 + 180.0) % 360.0 - 180.0, 1)
            p.pitch = round(random.uniform(-4, 6), 1)
        s.reset_bomb()
        s.arena_started = True
        s.state, s.ends, s.wave, s.drones = "COUNTDOWN", time.time() + 3, 0, []
        s.dirty = True

    def start_bomb_match(s, duration=None, force_start_override=False):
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
        now = time.time()
        s.started = True
        if force_start_override:
            s.combat_active = True
            s.phase = "buy"
            s.state, s.ends, s.wave, s.drones = "COUNTDOWN", now + 3, 0, []
        else:
            s.combat_active = False
            s.phase = "trial_staging"
            s.staging_ends_at = now + STAGING_SECONDS
            s.staging_last_tick = now
            s.spots = pudheri_sites(s.anchor)
            s.state, s.ends, s.wave, s.drones = "PLAYING", 0.0, 0, []
        s.dirty = True

    async def _upgrade_spots_from_overpass(s, anchor: dict, round_num: int):
        try:
            osm_spots = await asyncio.wait_for(
                asyncio.to_thread(fetch_road_center_spots, anchor, round_num),
                timeout=2.2,
            )
            if (
                s.mode == "bomb"
                and s.round_number == round_num
                and s.bomb_status == "unplanted"
                and s.planter_id is None
                and isinstance(osm_spots, list)
                and len(osm_spots) >= 3
            ):
                s.spots = osm_spots
                if s.spots and isinstance(s.spots[0].get("angle_deg"), (int, float)):
                    s.site_yaw = round(((s.spots[0]["angle_deg"] + 180.0) % 360.0) - 180.0, 1)
                s.dirty = True
                await s.send_bomb_state()
        except Exception:
            pass

    async def start_bomb_round(s, now):
        s._ensure_bomb_defaults()
        s.round_number += 1
        s.combat_active = True
        s.phase = "buy"
        s.phase_ends_at = now + BUY_SECONDS
        s.bomb_status = "unplanted"
        s.plant_progress = 0.0
        s.plant_started_at = 0.0
        s.defuse_progress = 0.0
        s.bomb_expires_at = 0.0
        s.planter_id = None
        s.defuser_id = None
        s.last_winner = None
        s.planted_spot = None
        # Lock Pudheri active sites A (periyapalaiyathu amman) & B (Volleyball Ground).
        s.map_id = PUDHERI_MAP_ID
        s.spots = pudheri_sites(s.anchor)
        s.site_yaw = round(((s.spots[0]["angle_deg"] + 180.0) % 360.0) - 180.0, 1)
        if s._spots_task and not s._spots_task.done():
            s._spots_task.cancel()
        s._spots_task = None
        for p in s.players.values():
            p.hp, p.ammo, p.alive, p.killer_id, p.reload_at, p.respawn_at, p.shield = MAX_HP, MAX_AMMO, True, None, 0, 0, 0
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
        return a.team == b.team if s.mode in ("bomb", "arena", "pvp") else a.color == b.color

    def spawn_wave(s):
        s.wave += 1
        for _ in range(min(12, 2 + s.wave + len(s.online()))):
            s.next_id += 1
            s.drones.append({"id": s.next_id, "yaw": random.uniform(-70, 70) if s.wave < 3 else random.uniform(-180, 180),
                "pitch": random.uniform(-8, 22), "hp": 1 + (s.wave - 1) // 3,
                "ph": random.uniform(0, math.tau), "zap": time.time() + random.uniform(5, 10)})

    def damage(s, p, amount, killer_id=None):
        p.hp = max(0, p.hp - amount)
        if not p.hp:
            p.alive = False
            if killer_id:
                p.killer_id = killer_id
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
            elif s.mode == "bomb": await s.start_bomb_round(now)
        if s.state == "PLAYING":
            if now >= s.ends and s.mode != "bomb":
                s.state, s.drones, s.dirty = "RESULTS", [], True
            else:
                for p in s.players.values():
                    if p.reload_at and now >= p.reload_at:
                        p.ammo, p.reload_at, s.dirty = MAX_AMMO, 0, True
                    if p.respawn_at and now >= p.respawn_at and s.mode != "bomb":
                        p.hp, p.ammo, p.alive, p.killer_id, p.respawn_at, p.reload_at = MAX_HP, MAX_AMMO, True, None, 0, 0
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
                    if s.phase == "trial_staging":
                        atk_ok, rsc_ok, ready_all, missing = s._trial_gate_summary()
                        if now >= float(getattr(s, "staging_ends_at", 0.0) or 0.0):
                            if ready_all:
                                s.combat_active = True
                                s.phase = "live"
                                s.round_number = max(1, s.round_number)
                                s.phase_ends_at = now + LIVE_SECONDS
                                s.staging_ends_at = 0.0
                                s.dirty = True
                                await s.start_bomb_round(now)
                                s.phase = "live"
                                s.phase_ends_at = now + LIVE_SECONDS
                                gate_msg = {
                                    "type": "trial_gate_result",
                                    "ok": True,
                                    "team": "all",
                                    "code": "TRIAL_COMPLETE",
                                    "message": "BOTH SQUADS READY — MATCH LIVE",
                                    "attacker_ready": True,
                                    "rescuer_ready": True,
                                    "remaining_m": 0.0,
                                    "missing": [],
                                }
                                await asyncio.gather(*(s.send(pl, gate_msg) for pl in s.online()))
                            else:
                                s.combat_active = False
                                s.phase = "staging_failed"
                                s.spawn_missing = missing
                                s.staging_ends_at = 0.0
                                s.dirty = True
                                text = f"TRIAL INCOMPLETE: {', '.join(missing)}" if missing else "TRIAL INCOMPLETE — PLAYERS NOT READY"
                                err_msg = {
                                    "type": "spawn_error",
                                    "message": text,
                                    "missing": missing,
                                }
                                gate_msg = {
                                    "type": "trial_gate_result",
                                    "ok": False,
                                    "team": "all",
                                    "code": "TRIAL_TIMEOUT",
                                    "message": text,
                                    "attacker_ready": atk_ok,
                                    "rescuer_ready": rsc_ok,
                                    "remaining_m": 0.0,
                                    "missing": missing,
                                }
                                await asyncio.gather(*(s.send(pl, err_msg) for pl in s.online()))
                                await asyncio.gather(*(s.send(pl, gate_msg) for pl in s.online()))
                        elif now - float(getattr(s, "staging_last_tick", 0.0) or 0.0) >= 1.0:
                            s.staging_last_tick = now
                            s.dirty = True
                    elif s.phase == "buy" and now >= s.phase_ends_at:
                        s.combat_active = True
                        s.phase = "live"
                        s.phase_ends_at = now + LIVE_SECONDS
                        s.dirty = True
                    elif s.phase == "round_over" and now >= s.phase_ends_at:
                        if s.round_wins["attackers"] >= 5 or s.round_wins["rescuers"] >= 5:
                            s.state, s.started, s.phase, s.dirty = "RESULTS", False, "lobby", True
                        else:
                            await s.start_bomb_round(now)
                    elif s.phase == "live":
                        # Channeling bomb plant (attackers only, strict 3.0s server-validated hold)
                        if s.bomb_status == "unplanted" and s.planter_id:
                            pl = s.players.get(s.planter_id)
                            still_inside = bool(pl and s._is_inside_spot(pl.pos_x, pl.pos_y))
                            if not pl or not pl.ws or not pl.alive or not pl.hp or pl.team != "attackers" or pl.pub != s.carrier_id or not still_inside:
                                s.planter_id = None
                                s.plant_progress = 0.0
                                s.plant_started_at = 0.0
                                s.dirty = True
                            else:
                                elapsed = max(0.0, now - s.plant_started_at) if s.plant_started_at else 0.0
                                s.plant_progress = min(1.0, elapsed / PLANT_SECONDS)
                                s.dirty = True
                                if elapsed >= PLANT_SECONDS:
                                    s.bomb_status = "planted"
                                    s.bomb_expires_at = now + BOMB_TIMER
                                    s.planter_id = None
                                    s.plant_started_at = 0.0
                                    s.carrier_id = None
                                    planted_msg = {
                                        "type": "bomb_planted",
                                        "message": "The bomb has been planted",
                                        "spot": s.planted_spot,
                                        "bomb_state": s.bomb_state(),
                                        "now": now,
                                    }
                                    plant_res = {
                                        "type": "plant_result",
                                        "ok": True,
                                        "team": "attackers",
                                        "code": "PLANTED",
                                        "message": "The bomb has been planted",
                                        "attacker_ready": True,
                                        "rescuer_ready": True,
                                        "remaining_m": 0.0,
                                        "spot": s.planted_spot,
                                    }
                                    await asyncio.gather(*(s.send(p, planted_msg) for p in s.online()))
                                    await asyncio.gather(*(s.send(p, plant_res) for p in s.online()))
                        elif (s.plant_progress > 0 or s.plant_started_at > 0) and s.bomb_status == "unplanted":
                            s.plant_progress = 0.0
                            s.plant_started_at = 0.0
                            s.dirty = True

                        # Channeling bomb defuse (rescuers only; require fresh bomb_visible sightline)
                        if s.bomb_status == "planted" and s.defuser_id:
                            df = s.players.get(s.defuser_id)
                            vis_ok = bool(
                                df
                                and getattr(df, "bomb_visible", False)
                                and (now - float(getattr(df, "bomb_visible_at", 0.0) or 0.0)) <= 1.5
                            )
                            if not df or not df.ws or not df.alive or not df.hp or df.team != "rescuers" or not vis_ok:
                                s.defuser_id = None
                                s.defuse_progress = 0.0
                                s.dirty = True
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

    async def _handle_switch_team(s, pid, p, m):
        if s.state != "LOBBY":
            return
        is_bomb_lobby = s.mode == "bomb" and not s.started
        is_arena_lobby = s.mode in ("arena", "pvp") and not getattr(s, "arena_started", False)
        if not (is_bomb_lobby or is_arena_lobby):
            return
        valid = ("attackers", "rescuers") if is_bomb_lobby else ARENA_TEAMS
        new_team = m.get("team")
        if new_team not in valid:
            return
        tid = m.get("target_id")
        target = None
        if not tid or tid == p.pub or tid == pid:
            target = p
        elif pid == s.host:
            target = s.players.get(tid) or next((pl for pl in s.players.values() if pl.pub == tid), None)
        if not target:
            return
        if is_arena_lobby and target.team != new_team and s._team_count(new_team) >= ARENA_TEAM_MAX:
            await s.send(p, {"type": "room_error", "message": "Team is full (4/4)"})
            return
        target.team = new_team
        if is_arena_lobby:
            target.color = ARENA_TEAM_COLOR[new_team]
        s.dirty = True

    async def _handle_add_bot(s, pid, p, m):
        if pid != s.host or s.state != "LOBBY":
            return
        is_bomb_lobby = s.mode == "bomb" and not s.started
        is_arena_lobby = s.mode in ("arena", "pvp") and not getattr(s, "arena_started", False)
        if not (is_bomb_lobby or is_arena_lobby):
            return
        valid = ("attackers", "rescuers") if is_bomb_lobby else ARENA_TEAMS
        team = m.get("team")
        if team not in valid or len(s.players) >= 16:
            return
        if is_arena_lobby and s._team_count(team) >= ARENA_TEAM_MAX:
            await s.send(p, {"type": "room_error", "message": "Team is full (4/4)"})
            return
        s.bot_seq += 1
        bot_key = f"bot_{uuid.uuid4().hex[:10]}"
        bot_color = ("amber" if team == "attackers" else "cyan") if is_bomb_lobby else ARENA_TEAM_COLOR[team]
        s.players[bot_key] = Player(f"Bot {s.bot_seq}", bot_color, is_bot=True, team=team)
        s.dirty = True

    async def _handle_remove_bot(s, pid, _p, m):
        if pid != s.host or s.state != "LOBBY":
            return
        is_bomb_lobby = s.mode == "bomb" and not s.started
        is_arena_lobby = s.mode in ("arena", "pvp") and not getattr(s, "arena_started", False)
        if not (is_bomb_lobby or is_arena_lobby):
            return
        bid = m.get("bot_id") or m.get("target_id")
        if not bid:
            return
        key = bid if bid in s.players and s.players[bid].is_bot else next(
            (k for k, pl in s.players.items() if pl.is_bot and pl.pub == bid), None
        )
        if key:
            del s.players[key]
            s.dirty = True

    async def _handle_start_arena_match(s, pid, _p, m):
        if pid != s.host or s.state != "LOBBY" or s.mode not in ("arena", "pvp") or getattr(s, "arena_started", False):
            return
        s.start_arena_match(m.get("duration", s.duration))

    async def _handle_start_bomb_match(s, pid, _p, m):
        if pid != s.host or s.mode != "bomb":
            return
        force = bool(m.get("force_start_override"))
        if s.state == "LOBBY" and not s.started:
            anc = m.get("anchor")
            if isinstance(anc, dict):
                lat, lng = anc.get("lat"), anc.get("lng")
                if (isinstance(lat, (int, float)) and isinstance(lng, (int, float))
                        and math.isfinite(lat) and math.isfinite(lng)
                        and -90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
                    s.anchor = {"lat": round(float(lat), 7), "lng": round(float(lng), 7)}
            s.start_bomb_match(m.get("duration", s.duration), force_start_override=force)
        elif s.state == "PLAYING" and s.phase in ("trial_staging", "staging_failed"):
            atk_ok, rsc_ok, ready_all, missing = s._trial_gate_summary()
            if ready_all or force:
                now = time.time()
                await s.start_bomb_round(now)
                s.combat_active = True
                s.phase = "live"
                s.phase_ends_at = now + LIVE_SECONDS
                s.staging_ends_at = 0.0
                s.dirty = True
                gate_msg = {
                    "type": "trial_gate_result",
                    "ok": True,
                    "team": "all",
                    "code": "FORCE_OVERRIDE" if (force and not ready_all) else "TRIAL_COMPLETE",
                    "message": "MATCH LIVE",
                    "attacker_ready": atk_ok,
                    "rescuer_ready": rsc_ok,
                    "remaining_m": 0.0,
                    "missing": [],
                }
                await asyncio.gather(*(s.send(pl, gate_msg) for pl in s.online()))
            else:
                text = f"TRIAL INCOMPLETE — Waiting for: {', '.join(missing)}"
                await s.send(_p, {
                    "type": "trial_gate_result",
                    "ok": False,
                    "team": _p.team,
                    "code": "TRIAL_INCOMPLETE",
                    "message": text,
                    "attacker_ready": atk_ok,
                    "rescuer_ready": rsc_ok,
                    "remaining_m": 0.0,
                    "missing": missing,
                })
                await s.send(_p, {"type": "spawn_error", "message": text, "missing": missing})

    async def _handle_player_ready(s, p, m):
        if s.mode != "bomb" or s.phase != "trial_staging":
            return
        atk_ok, rsc_ok, _ready_all, _missing = s._trial_gate_summary()
        want = bool(m.get("ready", True))
        walked, target_m, in_sp, _t_ready = s._player_trial_metrics(p)
        rem = max(0.0, round(target_m - walked, 1))
        if want:
            if walked < target_m:
                msg = f"TRIAL INCOMPLETE — WALK {rem:.0f}M MORE"
                await s.send(p, {
                    "type": "trial_status",
                    "ok": False,
                    "team": p.team,
                    "code": "WALK_INCOMPLETE",
                    "message": msg,
                    "attacker_ready": atk_ok,
                    "rescuer_ready": rsc_ok,
                    "remaining_m": rem,
                })
                await s.send(p, {"type": "spawn_error", "message": msg})
                return
            if not in_sp:
                msg = "Move inside your 10m spawn zone first"
                await s.send(p, {
                    "type": "trial_status",
                    "ok": False,
                    "team": p.team,
                    "code": "OUT_OF_SPAWN_ZONE",
                    "message": msg,
                    "attacker_ready": atk_ok,
                    "rescuer_ready": rsc_ok,
                    "remaining_m": rem,
                })
                await s.send(p, {"type": "spawn_error", "message": msg})
                return
        p.ready = want
        atk_ok, rsc_ok, ready_all, _missing = s._trial_gate_summary()
        s.dirty = True
        await s.send(p, {
            "type": "trial_status",
            "ok": True,
            "team": p.team,
            "code": "READY" if want else "UNREADY",
            "message": "READY AT ZONE" if want else "UNREADY",
            "attacker_ready": atk_ok,
            "rescuer_ready": rsc_ok,
            "remaining_m": 0.0 if want else rem,
        })
        await s.send_bomb_state()
        if ready_all:
            now = time.time()
            await s.start_bomb_round(now)
            s.combat_active = True
            s.phase = "live"
            s.phase_ends_at = now + LIVE_SECONDS
            s.staging_ends_at = 0.0
            s.dirty = True
            gate_msg = {
                "type": "trial_gate_result",
                "ok": True,
                "team": "all",
                "code": "TRIAL_COMPLETE",
                "message": "BOTH SQUADS READY — MATCH LIVE",
                "attacker_ready": True,
                "rescuer_ready": True,
                "remaining_m": 0.0,
                "missing": [],
            }
            await asyncio.gather(*(s.send(pl, gate_msg) for pl in s.online()))

    async def _handle_retry_staging(s, pid):
        if pid != s.host or s.mode != "bomb" or s.phase not in ("trial_staging", "staging_failed"):
            return
        now = time.time()
        s.combat_active = False
        s.phase = "trial_staging"
        s.staging_ends_at = now + STAGING_SECONDS
        s.staging_last_tick = now
        s.spawn_missing = []
        for pl in s.players.values():
            pl.ready = bool(pl.is_bot)
            pl.trial_walked_m = TRIAL_WALK_TARGET_M if pl.is_bot else 0.0
            pl.trial_last_lat = pl.pose_lat
            pl.trial_last_lng = pl.pose_lng
        s.dirty = True
        await s.send_bomb_state()

    async def _handle_bomb_plant(s, pid, p, m, active: bool, now: float):
        if s.mode != "bomb":
            return
        s._ensure_bomb_defaults()
        atk_ok, rsc_ok, _ra, _ms = s._trial_gate_summary()
        if not active:
            if s.planter_id == pid:
                s.planter_id = None
                s.plant_progress = 0.0
                s.plant_started_at = 0.0
                s.dirty = True
            await s.send_bomb_state()
            return
        if s.phase != "live" or s.bomb_status != "unplanted":
            return
        if p.pub != s.carrier_id:
            msg = "Only the bomb carrier can plant"
            await s.send(p, {"type": "plant_result", "ok": False, "team": p.team, "code": "NOT_CARRIER", "message": msg, "attacker_ready": atk_ok, "rescuer_ready": rsc_ok, "remaining_m": 0.0})
            await s.send(p, {"type": "bomb_error", "message": msg})
            return
        if not p.alive or p.hp <= 0:
            msg = "Eliminated players cannot plant"
            await s.send(p, {"type": "plant_result", "ok": False, "team": p.team, "code": "ELIMINATED", "message": msg, "attacker_ready": atk_ok, "rescuer_ready": rsc_ok, "remaining_m": 0.0})
            await s.send(p, {"type": "bomb_error", "message": msg})
            return
        # Ground/road lock validation: bomb must never float in mid-air or snap to sky/rooftops.
        if m.get("ground_snapped") is not True:
            msg = "ROAD/GROUND LOCK REQUIRED"
            await s.send(p, {"type": "plant_result", "ok": False, "team": p.team, "code": "GROUND_LOCK_REQUIRED", "message": msg, "attacker_ready": atk_ok, "rescuer_ready": rsc_ok, "remaining_m": 0.0})
            await s.send(p, {"type": "bomb_error", "message": msg})
            return
        # GPS freshness & accuracy guard (skip only when host override_anchor is active).
        if not getattr(s, "override_anchor", False):
            gps_age = now - float(p.pose_updated_at or 0.0)
            if p.pose_lat is None or p.pose_lng is None or gps_age > 10.0:
                msg = "GPS STALE — WAIT FOR FIX"
                await s.send(p, {"type": "plant_result", "ok": False, "team": p.team, "code": "GPS_STALE", "message": msg, "attacker_ready": atk_ok, "rescuer_ready": rsc_ok, "remaining_m": 0.0})
                await s.send(p, {"type": "bomb_error", "message": msg})
                return
            if p.pose_accuracy_m is not None and p.pose_accuracy_m > 35.0:
                msg = "WEAK GPS (>35M) — MOVE TO OPEN ROAD"
                await s.send(p, {"type": "plant_result", "ok": False, "team": p.team, "code": "WEAK_GPS", "message": msg, "attacker_ready": atk_ok, "rescuer_ready": rsc_ok, "remaining_m": 0.0})
                await s.send(p, {"type": "bomb_error", "message": msg})
                return
        plant_lat, plant_lng = p.pose_lat, p.pose_lng
        if isinstance(m.get("lat"), (int, float)) and isinstance(m.get("lng"), (int, float)):
            plant_lat, plant_lng = float(m["lat"]), float(m["lng"])
            p.pos_x, p.pos_y = latlng_to_meters(s.anchor["lat"], s.anchor["lng"], plant_lat, plant_lng)
        elif isinstance(m.get("x"), (int, float)) and isinstance(m.get("y"), (int, float)):
            p.pos_x = float(m["x"])
            p.pos_y = float(m["y"])
            plant_lat, plant_lng = None, None
        inside_spot = s._is_inside_spot(p.pos_x, p.pos_y, lat=plant_lat, lng=plant_lng)
        if not inside_spot:
            s.planter_id = None
            s.plant_progress = 0.0
            s.plant_started_at = 0.0
            msg = "Must be within 1.0m of site A or B"
            await s.send(p, {"type": "plant_result", "ok": False, "team": p.team, "code": "OUT_OF_SITE_RADIUS", "message": msg, "attacker_ready": atk_ok, "rescuer_ready": rsc_ok, "remaining_m": 1.0})
            await s.send(p, {"type": "bomb_error", "message": msg})
            return
        if s.planter_id != pid or s.plant_started_at <= 0:
            s.plant_started_at = now
            s.plant_progress = 0.0
        s.planter_id = pid
        s.planted_spot = inside_spot
        s.dirty = True
        await s.send(p, {"type": "plant_result", "ok": True, "team": p.team, "code": "PLANTING", "message": f"Planting at Site {inside_spot}...", "attacker_ready": atk_ok, "rescuer_ready": rsc_ok, "remaining_m": 0.0, "spot": inside_spot})
        await s.send_bomb_state()

    async def _handle_bomb_defuse(s, pid, p, m, now: float | None = None):
        if now is None:
            now = time.time()
        if s.mode != "bomb" or not (s.state == "PLAYING" and p.hp > 0 and p.alive):
            return
        s._ensure_bomb_defaults()
        atk_ok, rsc_ok, _ra, _ms = s._trial_gate_summary()
        active = bool(m.get("active", True))
        if active and s.phase == "live" and s.bomb_status == "planted" and p.team == "rescuers":
            if isinstance(m.get("bomb_visible"), bool):
                p.bomb_visible = m["bomb_visible"]
                p.bomb_visible_at = now if p.bomb_visible else 0.0
            defuse_lat, defuse_lng = p.pose_lat, p.pose_lng
            if isinstance(m.get("lat"), (int, float)) and isinstance(m.get("lng"), (int, float)):
                defuse_lat, defuse_lng = float(m["lat"]), float(m["lng"])
                p.pos_x, p.pos_y = latlng_to_meters(s.anchor["lat"], s.anchor["lng"], defuse_lat, defuse_lng)
            elif isinstance(m.get("x"), (int, float)) and isinstance(m.get("y"), (int, float)):
                p.pos_x = float(m["x"])
                p.pos_y = float(m["y"])
                defuse_lat, defuse_lng = None, None
            target_spot = next((sp for sp in s.spots if sp.get("id") == s.planted_spot), None)
            if target_spot and not getattr(s, "override_anchor", False):
                if (
                    defuse_lat is not None
                    and defuse_lng is not None
                    and isinstance(target_spot.get("lat"), (int, float))
                    and isinstance(target_spot.get("lng"), (int, float))
                ):
                    defuse_dist = haversine_m(defuse_lat, defuse_lng, float(target_spot["lat"]), float(target_spot["lng"]))
                else:
                    defuse_dist = math.hypot(p.pos_x - target_spot["x"], p.pos_y - target_spot["y"])
                if defuse_dist > float(target_spot.get("radius_m", SPOT_RADIUS_M) or SPOT_RADIUS_M):
                    msg = f"Move within 1.0m of site {s.planted_spot} to defuse"
                    await s.send(p, {"type": "defuse_result", "ok": False, "team": p.team, "code": "OUT_OF_SITE_RADIUS", "message": msg, "attacker_ready": atk_ok, "rescuer_ready": rsc_ok, "remaining_m": round(defuse_dist, 1)})
                    await s.send(p, {"type": "bomb_error", "message": msg})
                    return
            # Visual confirmation gate: bomb must be visibly confirmed within the last 1.5s.
            vis_age = now - float(getattr(p, "bomb_visible_at", 0.0) or 0.0)
            if not getattr(p, "bomb_visible", False) or vis_age > 1.5:
                msg = "LOOK AT BOMB TO DEFUSE"
                await s.send(p, {"type": "defuse_result", "ok": False, "team": p.team, "code": "SIGHTLINE_REQUIRED", "message": msg, "attacker_ready": atk_ok, "rescuer_ready": rsc_ok, "remaining_m": 0.0})
                await s.send(p, {"type": "bomb_error", "message": msg})
                return
            s.defuser_id = pid
            s.dirty = True
            await s.send(p, {"type": "defuse_result", "ok": True, "team": p.team, "code": "DEFUSING", "message": "Defusing bomb...", "attacker_ready": atk_ok, "rescuer_ready": rsc_ok, "remaining_m": 0.0})
        elif not active and s.defuser_id == pid:
            s.defuser_id = None
            s.defuse_progress = 0.0
            s.dirty = True
            await s.send(p, {"type": "defuse_result", "ok": False, "team": p.team, "code": "DEFUSE_CANCELLED", "message": "Defuse cancelled", "attacker_ready": atk_ok, "rescuer_ready": rsc_ok, "remaining_m": 0.0})
        await s.send_bomb_state()

    async def _handle_hit(s, pid, p, m, now: float):
        if not (s.state == "PLAYING" and p.hp > 0 and p.alive and s.mode in ("pvp", "arena", "bomb")):
            return
        if s.mode == "bomb" and s.phase != "live":
            return
        # Allow fire_hit directly when within weapon cooldown, or hit/hit_claim following fire.
        is_direct = m.get("type") == "fire_hit"
        weapon = m.get("weapon") if m.get("weapon") in WEAPONS else p.shot_weapon
        spec = WEAPONS[weapon]
        if is_direct:
            if p.ammo <= 0 or p.reload_at or now - p.last_fire < p.last_cooldown:
                return
        elif now - p.shot >= 0.5:
            return
        target_id = m.get("target_id")
        if not isinstance(target_id, str) or not target_id:
            return
        # Strict exact-ID lookup; abort on missing, self-hit, dead, offline (non-bot), or friendly fire.
        t = s.players.get(target_id)
        if t is None:
            t = next((pl for pl in s.players.values() if pl.pub == target_id), None)
        if t is None or t is p or t.pub == p.pub or (not t.is_bot and not t.ws) or not t.hp or not t.alive or t.shield > now:
            return
        if s.is_ally(p, t):
            p.shot = 0
            await s.send(p, {"type": "friendly_fire", "target_id": t.pub})
            return
        if is_direct:
            p.ammo -= 1
            p.last_fire = now
            p.shot_weapon = weapon
            p.last_cooldown = spec["cooldown"]
        # Update shooter pose if provided on fire_hit.
        sp = m.get("shooter_pose")
        if isinstance(sp, dict):
            slat, slng, syaw = sp.get("lat"), sp.get("lng"), sp.get("yaw")
            if (isinstance(slat, (int, float)) and isinstance(slng, (int, float))
                    and math.isfinite(slat) and math.isfinite(slng)
                    and -90.0 <= slat <= 90.0 and -180.0 <= slng <= 180.0):
                p.pose_lat = round(float(slat), 7)
                p.pose_lng = round(float(slng), 7)
                p.pose_updated_at = now
            if isinstance(syaw, (int, float)) and math.isfinite(syaw):
                p.yaw = round(float(syaw), 1)
        zone = "head" if m.get("zone") == "head" else "body"
        raw_dist = m.get("client_distance_m", m.get("distance_m"))
        if isinstance(raw_dist, (int, float)) and math.isfinite(raw_dist):
            client_dist_m = max(1.0, min(100.0, float(raw_dist)))
        else:
            client_dist_m = 10.0
        # Verify distance against server-stored GPS poses when both are recent.
        shooter_has_gps = p.pose_lat is not None and p.pose_lng is not None and (now - p.pose_updated_at) <= 30.0
        target_has_gps = t.pose_lat is not None and t.pose_lng is not None and (now - t.pose_updated_at) <= 30.0
        if shooter_has_gps and target_has_gps:
            server_dist_m = haversine_m(p.pose_lat, p.pose_lng, t.pose_lat, t.pose_lng)
            tolerance = max(6.0, 0.4 * server_dist_m)
            if abs(server_dist_m - client_dist_m) > tolerance:
                p.shot = 0
                await s.send(p, {
                    "type": "hit_rejected",
                    "reason": "distance_mismatch",
                    "shot_seq": m.get("shot_seq"),
                    "server_dist_m": round(server_dist_m, 1),
                    "client_distance_m": round(client_dist_m, 1),
                })
                return
            dist_m = max(1.0, min(100.0, server_dist_m))
        else:
            dist_m = client_dist_m
        if weapon == "pistol":
            dmg = pistol_range_damage(dist_m)
        else:
            dmg = spec["head_damage"] if zone == "head" else spec["body_damage"]
        p.shot = 0
        hp_before = t.hp
        s.damage(t, dmg, killer_id=p.pub)
        hp_after = t.hp
        s.dirty = True
        hit_event = {
            "type": "hit_confirm",
            "event_id": uuid.uuid4().hex[:12],
            "shot_seq": m.get("shot_seq"),
            "shooter_id": p.pub,
            "target_id": t.pub,
            "killer_id": p.pub if not t.alive else None,
            "weapon": weapon,
            "zone": zone,
            "distance_m": round(dist_m, 1),
            "damage": dmg,
            "hp_before": hp_before,
            "hp_after": hp_after,
            "target_hp": hp_after,
            "target_alive": t.alive,
        }
        await asyncio.gather(*(s.send(pl, hit_event) for pl in s.online()))
        if not t.is_bot:
            await s.send(t, {"type": "damaged", "from": p.pub, "weapon": weapon, "zone": zone, "damage": dmg})

    async def handle(s, pid, p, m):
        if not isinstance(m, dict):
            return
        a, now = m.get("type"), time.time()
        alive = s.state == "PLAYING" and p.hp > 0 and p.alive
        if a == "ping":
            await s.send(p, {"type": "pong"})
        elif a == "join" and s.state == "LOBBY" and m.get("color") in COLORS:
            p.color, s.dirty = m["color"], True
        elif a == "start_match" and ((s.state == "LOBBY" and pid == s.host) or s.state == "RESULTS"):
            s.start(m.get("mode", s.mode), int(m.get("duration", s.duration))); s.dirty = True
        elif a == "switch_team":
            await s._handle_switch_team(pid, p, m)
        elif a == "add_bot":
            await s._handle_add_bot(pid, p, m)
        elif a == "remove_bot":
            await s._handle_remove_bot(pid, p, m)
        elif a == "set_anchor" and pid == s.host and s.mode == "bomb":
            # Host override_anchor is kept strictly for indoor/remote testing.
            if m.get("override_anchor"):
                lat, lng = m.get("lat"), m.get("lng")
                if (isinstance(lat, (int, float)) and isinstance(lng, (int, float))
                        and math.isfinite(lat) and math.isfinite(lng)
                        and -90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
                    s.anchor = {"lat": round(float(lat), 7), "lng": round(float(lng), 7)}
                    s.override_anchor = True
                    s.spots = pudheri_sites(s.anchor)
                    s.dirty = True
                    await s.send_bomb_state()
        elif a == "set_hybrid_fallback" and pid == s.host and s.mode == "bomb":
            s.hybrid_gps_fallback = bool(m.get("enabled", False))
            s.dirty = True
            await s.send_bomb_state()
        elif a == "start_bomb_match":
            await s._handle_start_bomb_match(pid, p, m)
        elif a == "player_ready":
            await s._handle_player_ready(p, m)
        elif a == "retry_staging":
            await s._handle_retry_staging(pid)
        elif a == "start_arena_match":
            await s._handle_start_arena_match(pid, p, m)
        elif a == "bomb_plant_start":
            await s._handle_bomb_plant(pid, p, m, active=True, now=now)
        elif a == "bomb_plant_cancel":
            await s._handle_bomb_plant(pid, p, m, active=False, now=now)
        elif a == "bomb_plant":
            await s._handle_bomb_plant(pid, p, m, active=bool(m.get("active", True)), now=now)
        elif a == "bomb_defuse":
            await s._handle_bomb_defuse(pid, p, m)
        elif a in ("pose", "pose_update"):
            if isinstance(m.get("yaw"), (int, float)) and math.isfinite(m["yaw"]):
                p.yaw = round(float(m["yaw"]), 1)
            if isinstance(m.get("heading_deg"), (int, float)) and math.isfinite(m["heading_deg"]):
                p.pose_heading_deg = round(float(m["heading_deg"]), 1)
                p.yaw = p.pose_heading_deg
            if isinstance(m.get("pitch"), (int, float)) and math.isfinite(m["pitch"]):
                p.pitch = round(max(-89.0, min(89.0, float(m["pitch"]))), 1)
            if isinstance(m.get("x"), (int, float)) and math.isfinite(m["x"]):
                p.pos_x = round(float(m["x"]), 2)
            if isinstance(m.get("y"), (int, float)) and math.isfinite(m["y"]):
                p.pos_y = round(float(m["y"]), 2)
            acc_val = None
            if isinstance(m.get("accuracy_m"), (int, float)) and math.isfinite(m["accuracy_m"]):
                acc_val = round(max(0.0, float(m["accuracy_m"])), 1)
            if isinstance(m.get("bomb_visible"), bool):
                p.bomb_visible = m["bomb_visible"]
                p.bomb_visible_at = now if p.bomb_visible else 0.0
                if not p.bomb_visible and s.defuser_id == pid:
                    s.defuser_id = None
                    s.defuse_progress = 0.0
                    s.dirty = True
            lat, lng = m.get("lat"), m.get("lng")
            if (isinstance(lat, (int, float)) and isinstance(lng, (int, float))
                    and math.isfinite(lat) and math.isfinite(lng)
                    and -90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
                # Reject coarse IP/cached fixes (>35m accuracy) so they never overwrite a valid pose.
                if acc_val is not None and acc_val > 35.0:
                    return
                new_lat = round(float(lat), 7)
                new_lng = round(float(lng), 7)
                # Guard against impossible GPS jumps (>500m in <2s) unless this is the player's first fix.
                if p.pose_lat is not None and p.pose_lng is not None and p.pose_updated_at > 0:
                    dt_fix = now - p.pose_updated_at
                    jump_m = haversine_m(p.pose_lat, p.pose_lng, new_lat, new_lng)
                    if dt_fix < 2.0 and jump_m > 500.0:
                        return
                p.pose_accuracy_m = acc_val
                p.pose_lat = new_lat
                p.pose_lng = new_lng
                p.pos_x, p.pos_y = latlng_to_meters(s.anchor["lat"], s.anchor["lng"], p.pose_lat, p.pose_lng)
                # Accumulate validated GPS walk distance during Bomb Mode trial_staging (ignore jitter <1m & jumps >150m).
                if s.mode == "bomb" and s.phase == "trial_staging" and not p.is_bot:
                    prev_lat = getattr(p, "trial_last_lat", None)
                    prev_lng = getattr(p, "trial_last_lng", None)
                    if prev_lat is not None and prev_lng is not None:
                        step_m = haversine_m(prev_lat, prev_lng, new_lat, new_lng)
                        if 1.0 <= step_m <= 150.0:
                            p.trial_walked_m = round(float(getattr(p, "trial_walked_m", 0.0) or 0.0) + step_m, 1)
                            p.trial_last_lat = new_lat
                            p.trial_last_lng = new_lng
                    else:
                        p.trial_last_lat = new_lat
                        p.trial_last_lng = new_lng
                    walked_m, target_m, in_sp, _t_ready = s._player_trial_metrics(p)
                    atk_ok, rsc_ok, _ra, _ms = s._trial_gate_summary()
                    rem_m = max(0.0, round(target_m - walked_m, 1))
                    await s.send(p, {
                        "type": "trial_status",
                        "ok": walked_m >= target_m and in_sp,
                        "team": p.team,
                        "code": "TRIAL_OK" if (walked_m >= target_m and in_sp) else ("WALK_INCOMPLETE" if walked_m < target_m else "OUT_OF_SPAWN_ZONE"),
                        "message": (
                            f"TRIAL INCOMPLETE — WALK {rem_m:.0f}M MORE"
                            if walked_m < target_m
                            else ("READY — TAP READY AT ZONE" if in_sp else "MOVE TO 10M SPAWN ZONE")
                        ),
                        "attacker_ready": atk_ok,
                        "rescuer_ready": rsc_ok,
                        "remaining_m": rem_m,
                        "trial_walked_m": walked_m,
                        "trial_target_m": target_m,
                    })
                p.latest_pose = {
                    "lat": p.pose_lat,
                    "lng": p.pose_lng,
                    "accuracy_m": p.pose_accuracy_m,
                    "heading_deg": p.pose_heading_deg if p.pose_heading_deg is not None else p.yaw,
                    "ts": m.get("ts") if isinstance(m.get("ts"), (int, float)) else int(now * 1000),
                }
                p.pose_updated_at = now
                s.dirty = True
            elif a == "pose":
                p.pose_updated_at = now
        elif a == "fire" and alive:
            if s.mode == "bomb" and not getattr(s, "combat_active", True):
                return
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
            if s.mode == "bomb" and not getattr(s, "combat_active", True):
                return
            weapon = m.get("weapon") if m.get("weapon") in WEAPONS else p.shot_weapon
            p.reload_at, s.dirty = now + WEAPONS[weapon]["reload"], True
        elif a == "drone_kill" and alive and s.mode == "coop" and now - p.shot < 0.5:
            d = next((d for d in s.drones if d["id"] == m.get("drone")), None)
            if d:
                p.shot = 0; d["hp"] -= 1; p.score += 10; s.dirty = True
                if d["hp"] <= 0:
                    s.drones.remove(d); p.score += 90
                await s.send(p, {"type": "hit"})
        elif a in ("hit", "hit_claim", "fire_hit"):
            await s._handle_hit(pid, p, m, now)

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
        if room.mode in ("arena", "pvp"):
            team = room._pick_open_arena_team()
            if not team:
                return await ws.close(4001)
            p_color = ARENA_TEAM_COLOR[team]
        else:
            atk_cnt = sum(1 for pl in room.players.values() if pl.team == "attackers")
            rsc_cnt = sum(1 for pl in room.players.values() if pl.team == "rescuers")
            team = "attackers" if atk_cnt <= rsc_cnt else "rescuers"
            p_color = color if color in COLORS else "cyan"
        p = room.players[player_id] = Player(name.strip()[:16] or "Player", p_color, team=team)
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
