import { MutableRefObject as Ref, useEffect, useRef, useState } from "react";
import HUD from "./HUD";
import SettingsModal from "./SettingsModal";
import ArmoryModal from "./ArmoryModal";
import { ArmoryState } from "../armory";
import { startCamera, stopCamera, wake, unwake } from "../camera";
import { sfx } from "../audio";
import { detectPersonInReticle, warmupPersonDetector } from "../vision/personDetector";
import L from "leaflet";
import { latLngToEnu, PUDHERI_BOMB_MAP, smoothPose } from "../data/bombMaps";
import { DEFAULT_LAYOUT, loadSettings, saveSettings } from "../settings";
import { drawFallbackWeapon, drawPistol, drawPistolADS, drawRifle, drawRifleScope, drawSniper, drawSniperScope, GunAnchor, WEAPON_STATS } from "../weapons";
import { BtnPos, Color, ControlId, HEX, HitEvent, HitZone, HudSettings, Player, State, Weapon } from "../types";

export interface Aim { yaw: number; pitch: number; rawYaw: number; rawPitch: number; yaw0: number; pitch0: number; gyro: boolean; }

interface Props {
  state: State;
  me: Player;
  armory: ArmoryState;
  send(m: object): void;
  aim: Ref<Aim>;
  events: Ref<{ hit: number; damage: number }>;
  offset: Ref<number>;
  lastHit: HitEvent | null;
  onBuyWeapon(w: Weapon): void;
  onEquipWeapon(w: Weapon): void;
  onEarnCoins(amount: number): void;
  onGyro(): void;
  gyroOn: boolean;
  onLeave(): void;
}

interface Shell { x: number; y: number; vx: number; vy: number; rot: number; vr: number; life: number; w: number; h: number; }
interface Smoke { x: number; y: number; vx: number; vy: number; r: number; life: number; maxLife: number; }
interface Tracer { x1: number; y1: number; x2: number; y2: number; life: number; maxLife: number; sniper: boolean; color?: string; }
interface FloatNum { x: number; y: number; text: string; color: string; born: number; dur: number; }
interface PlayerTarget { id: string; friendly: boolean; x: number; bodyY: number; bodyW: number; bodyH: number; headY: number; headR: number; shield: boolean; bearingErr: number; viewW: number; viewH: number; }

interface SoloEnemy {
  id: number;
  kind: "robot" | "zombie";
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  ph: number;
  speed: number;
  dist: number; // 1.0 = far, 0.35 = close lunge (zombies)
  flashUntil: number;
}

interface ProjectedEnemy {
  id: number;
  kind: "robot" | "zombie";
  x: number;
  bodyY: number;
  bodyW: number;
  bodyH: number;
  headY: number;
  headR: number;
}

const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const HUES: Record<Color, [number, number]> = { cyan: [170, 205], magenta: [280, 335], amber: [28, 55], lime: [70, 140] };

// Preload transparent enemy sprites for Single-Player mode.
const zombieImg = new Image();
zombieImg.src = "/enemies/zombie.png"; // 1st image: 150 HP
const robotImg = new Image();
robotImg.src = "/enemies/robot.png";   // 2nd image: 300 HP
// Preload Bomb Mode C4 sprite.
const bombImg = new Image();
bombImg.src = "/assets/bomb.png";

// Local camera/vision helper: ONLY estimates whether a bright colored silhouette sits
// in the upper ("head") or center ("body") reticle band. Never invents a player_id.
function sampleZone(video: HTMLVideoElement, c: HTMLCanvasElement, own: Color, zoom: number): HitZone | null {
  if (!video.videoWidth) return null;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  c.width = 32;
  c.height = 48;
  const sw = (video.videoWidth * 0.08) / zoom;
  const sh = sw * 1.5;
  g.drawImage(video, (video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2, sw, sh, 0, 0, 32, 48);
  const data = g.getImageData(0, 0, 32, 48).data;
  let headHits = 0;
  let bodyHits = 0;
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 32; x++) {
      const i = (y * 32 + x) * 4;
      const r = data[i], gr = data[i + 1], b = data[i + 2];
      const max = Math.max(r, gr, b), d = max - Math.min(r, gr, b);
      if (max < 100 || d / max < 0.5) continue;
      const h = 60 * (max === r ? ((gr - b) / d + 6) % 6 : max === gr ? (b - r) / d + 2 : (r - gr) / d + 4);
      const col = (Object.keys(HUES) as Color[]).find(k => h >= HUES[k][0] && h <= HUES[k][1]);
      if (!col || col === own) continue;
      if (y < 18) headHits++;
      else bodyHits++;
    }
  }
  if (headHits > 110 && headHits >= bodyHits * 0.7) return "head";
  if (bodyHits > 150) return "body";
  return null;
}

function createSoloWave(wave: number, nextId: { current: number }): SoloEnemy[] {
  const list: SoloEnemy[] = [];
  const robotCount = Math.min(5, 1 + Math.floor((wave + 1) / 2));
  const zombieCount = Math.min(8, 2 + wave);
  for (let i = 0; i < robotCount; i++) {
    nextId.current++;
    list.push({
      id: nextId.current,
      kind: "robot",
      yaw: (Math.random() - 0.5) * (wave < 2 ? 90 : 180),
      pitch: -4 + Math.random() * 14,
      hp: 300,
      maxHp: 300,
      ph: Math.random() * Math.PI * 2,
      speed: 0.7 + Math.random() * 0.5 + wave * 0.05,
      dist: 0.92,
      flashUntil: 0,
    });
  }
  for (let i = 0; i < zombieCount; i++) {
    nextId.current++;
    list.push({
      id: nextId.current,
      kind: "zombie",
      yaw: (Math.random() - 0.5) * (wave < 2 ? 100 : 190),
      pitch: -8 + Math.random() * 10,
      hp: 150,
      maxHp: 150,
      ph: Math.random() * Math.PI * 2,
      speed: 0.55 + Math.random() * 0.45,
      dist: 1.05 + Math.random() * 0.25,
      flashUntil: 0,
    });
  }
  return list;
}

export default function ArenaCanvas(props: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const off = useRef(document.createElement("canvas"));
  const live = useRef(props);
  live.current = props;

  const [camOn, setCamOn] = useState(true);
  const [hasCam, setHasCam] = useState(false);
  const [nightVision, setNightVision] = useState(false);
  const [settings, setSettings] = useState<HudSettings>(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [armoryOpen, setArmoryOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [ads, setAds] = useState(false);
  const [weapon, setWeapon] = useState<Weapon>(props.armory.equipped);
  const [bombEquipped, setBombEquipped] = useState(false);
  const [plantHoldProgress, setPlantHoldProgress] = useState(0);
  const plantHoldRaf = useRef<number | null>(null);
  const plantHoldStart = useRef<number | null>(null);
  const [lockedId, setLockedId] = useState<string>("");
  const [spectateId, setSpectateId] = useState<string>("");
  const [reticleZone, setReticleZone] = useState<HitZone>("body");
  const [playerYaw, setPlayerYaw] = useState(0);
  const [bombVisible, setBombVisible] = useState(false);
  const bombVisibleRef = useRef(false);
  const lastVisPush = useRef(0);
  const [friendlyMsg, setFriendlyMsg] = useState<string | null>(null);
  const lastYawPush = useRef(0);
  const lastPoseSend = useRef(0);
  const [soloWave, setSoloWave] = useState(1);
  const [soloScore, setSoloScore] = useState(0);
  const [waveBreak, setWaveBreak] = useState(false);

  // Sync equipped weapon when bought/equipped from Armory modal.
  useEffect(() => {
    setWeapon(props.armory.equipped);
  }, [props.armory.equipped]);

  const cancelPlantHold = () => {
    const wasHolding = plantHoldStart.current !== null || plantHoldRaf.current !== null;
    if (plantHoldRaf.current !== null) {
      cancelAnimationFrame(plantHoldRaf.current);
      plantHoldRaf.current = null;
    }
    plantHoldStart.current = null;
    setPlantHoldProgress(0);
    if (wasHolding) {
      live.current.send({ type: "bomb_plant_cancel", active: false });
    }
  };

  const isBombEquipped =
    bombEquipped &&
    props.state.mode === "bomb" &&
    props.state.bomb_state?.bomb_status === "unplanted" &&
    props.state.bomb_state?.carrier_id === props.me.id &&
    props.me.alive !== false &&
    props.me.hp > 0;

  // Auto-unequip bomb slot once planted, eliminated, or no longer carrier.
  useEffect(() => {
    const bs = props.state.bomb_state;
    const stillCarrier =
      props.state.mode === "bomb" &&
      bs?.bomb_status === "unplanted" &&
      bs?.carrier_id === props.me.id &&
      props.me.alive !== false &&
      props.me.hp > 0;
    if (!stillCarrier && bombEquipped) {
      cancelPlantHold();
      setBombEquipped(false);
    }
    if (!stillCarrier) {
      cancelPlantHold();
    }
  }, [props.state.mode, props.state.bomb_state?.bomb_status, props.state.bomb_state?.carrier_id, props.me.id, props.me.alive, props.me.hp, bombEquipped]);

  useEffect(() => () => cancelPlantHold(), []);

  // Friendly fire guard: teammates (matching team in bomb/arena/pvp, or matching color fallback) are NEVER hostile.
  const isTeammate = (p: Player) =>
    props.state.mode === "bomb" || props.state.mode === "arena" || props.state.mode === "pvp"
      ? p.team === props.me.team
      : p.color === props.me.color;
  const isTeamMode = props.state.mode === "bomb" || props.state.mode === "arena" || props.state.mode === "pvp";
  const selfAlive = props.me.alive !== false && props.me.hp > 0;
  const livingTeammates = isTeamMode
    ? props.state.players.filter(
        p => p.id !== props.me.id && isTeammate(p) && (p.online || p.is_bot) && p.alive !== false && p.hp > 0
      )
    : [];
  const spectateTarget =
    isTeamMode && !selfAlive && livingTeammates.length > 0
      ? livingTeammates.find(p => p.id === spectateId) ?? livingTeammates[0]
      : null;

  // Auto-select first living teammate and auto-advance if the watched teammate dies.
  useEffect(() => {
    if (!isTeamMode || selfAlive) {
      if (spectateId) setSpectateId("");
      return;
    }
    if (!livingTeammates.length) {
      if (spectateId) setSpectateId("");
      return;
    }
    if (!livingTeammates.some(p => p.id === spectateId)) {
      setSpectateId(livingTeammates[0].id);
    }
  }, [isTeamMode, selfAlive, spectateId, livingTeammates.map(p => p.id).join(",")]);

  const cycleSpectate = () => {
    if (!livingTeammates.length) return;
    const idx = livingTeammates.findIndex(p => p.id === spectateTarget?.id);
    setSpectateId(livingTeammates[(idx + 1) % livingTeammates.length].id);
  };

  const hostileOnline = props.state.players.filter(
    p => p.id !== props.me.id && !isTeammate(p) && (p.online || p.is_bot) && p.hp > 0 && p.alive !== false
  );
  const hostileAll = props.state.players.filter(p => p.id !== props.me.id && !isTeammate(p));
  const fallbackCandidates = hostileOnline.length ? hostileOnline : hostileAll;
  const lockedTarget =
    props.state.mode === "pvp" || props.state.mode === "arena" || props.state.mode === "bomb"
      ? fallbackCandidates.find(p => p.id === lockedId) ?? fallbackCandidates[0] ?? null
      : null;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const adsRef = useRef(false);
  adsRef.current = ads;
  const weaponRef = useRef<Weapon>(weapon);
  weaponRef.current = weapon;
  const bombEquippedRef = useRef(false);
  bombEquippedRef.current = bombEquipped;
  const lockedTargetRef = useRef<Player | null>(null);
  lockedTargetRef.current = lockedTarget;
  const zoneRef = useRef<HitZone>("body");
  const lastZoneCheck = useRef(0);
  const playerPos = useRef({ x: 0, y: 0 });
  const playerGeo = useRef<{ lat: number; lng: number } | null>(null);
  const zoomCur = useRef(1);
  const holdTimer = useRef<number | null>(null);
  const modalRef = useRef(false);
  modalRef.current = settingsOpen || editing || armoryOpen;
  const anchorRef = useRef<GunAnchor>({ mx: 300, my: 400, sx: 320, sy: 420 });
  const swayRef = useRef({ x: 0, y: 0, lastYaw: 0, lastPitch: 0 });
  const friendlyTimer = useRef<number | null>(null);
  const soloIdSeq = useRef(0);
  const soloEnemiesRef = useRef<SoloEnemy[]>([]);
  const soloWaveRef = useRef(1);
  const waveBreakRef = useRef(false);
  waveBreakRef.current = waveBreak;
  const soloBreakTimer = useRef<number | null>(null);

  const fx = useRef({
    shot: 0,
    shotCooldown: 0,
    shotWeapon: "pistol" as Weapon,
    ammo: props.me.ammo,
    playerTargets: [] as PlayerTarget[],
    soloProjected: [] as ProjectedEnemy[],
    targetFlash: {} as Record<string, number>,
    floats: [] as FloatNum[],
    shells: [] as Shell[],
    smokes: [] as Smoke[],
    tracers: [] as Tracer[],
  });
  const seenHitId = useRef("");
  const shotSeqRef = useRef(0);
  const lastGpsPush = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  const smoothedPos = useRef<{ x: number; y: number } | null>(null);
  const [selfEnu, setSelfEnu] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [gpsStatus, setGpsStatus] = useState<{ acc: number | null; weak: boolean; stale: boolean; lastOk: number }>({
    acc: null,
    weak: false,
    stale: true,
    lastOk: 0,
  });
  const gpsStatusRef = useRef(gpsStatus);
  gpsStatusRef.current = gpsStatus;
  useEffect(() => { fx.current.ammo = props.me.ammo; }, [props.me]);
  useEffect(() => { saveSettings(settings); }, [settings]);

  // Warm up on-device person detector once in Bomb Mode without blocking UI.
  useEffect(() => {
    if (props.state.mode === "bomb") warmupPersonDetector();
  }, [props.state.mode]);

  // Real-time high-accuracy GPS watchPosition stream (rejects coarse >35m fixes, marks stale after 10s).
  useEffect(() => {
    if (props.state.mode !== "bomb" && props.state.mode !== "arena" && props.state.mode !== "pvp") return;
    if (!("geolocation" in navigator)) return;
    const staleTimer = window.setInterval(() => {
      setGpsStatus(prev => {
        const stale = !prev.lastOk || Date.now() - prev.lastOk > 10000;
        return prev.stale === stale ? prev : { ...prev, stale };
      });
    }, 2000);
    const watchId = navigator.geolocation.watchPosition(
      pos => {
        const { latitude, longitude, accuracy, heading } = pos.coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
        if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return;
        const acc = typeof accuracy === "number" && Number.isFinite(accuracy) ? Math.round(accuracy * 10) / 10 : null;
        if (acc !== null && acc > 35) {
          setGpsStatus(prev => ({ ...prev, acc, weak: true }));
          return;
        }
        const nowTs = Date.now();
        const prev = lastGpsPush.current;
        const anchor = live.current.state.bomb_state?.anchor ?? PUDHERI_BOMB_MAP.anchor;
        const enu = latLngToEnu(latitude, longitude, anchor);
        const sm = smoothPose(smoothedPos.current, {
          east_m: enu.east_m,
          north_m: enu.north_m,
          x: enu.x,
          y: enu.y,
          accuracy_m: acc,
        });
        smoothedPos.current = { x: sm.x, y: sm.y };
        playerGeo.current = { lat: latitude, lng: longitude };
        playerPos.current = { x: sm.x, y: sm.y };
        setGpsStatus({ acc, weak: false, stale: false, lastOk: nowTs });
        if (sm.accepted) {
          setSelfEnu({ x: sm.x, y: sm.y });
        }
        if (prev && !sm.accepted && nowTs - prev.ts < 2500) return;
        lastGpsPush.current = { lat: latitude, lng: longitude, ts: nowTs };
        const headingDeg =
          typeof heading === "number" && Number.isFinite(heading)
            ? heading
            : Math.round(live.current.aim.current.yaw * 10) / 10;
        live.current.send({
          type: "pose_update",
          lat: latitude,
          lng: longitude,
          accuracy_m: acc,
          heading_deg: headingDeg,
          ts: nowTs,
        });
      },
      err => {
        // Explicit fallback when Brave Shields or Safari blocks location permission.
        setGpsStatus(prev => ({
          ...prev,
          stale: true,
          weak: err?.code === 1 ? true : prev.weak,
        }));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
    );
    return () => {
      window.clearInterval(staleTimer);
      navigator.geolocation.clearWatch(watchId);
    };
  }, [props.state.mode]);

  // Initialize solo Robots & Zombies wave when entering Single-Player mode.
  useEffect(() => {
    if (props.state.mode !== "coop") return;
    soloWaveRef.current = 1;
    setSoloWave(1);
    setSoloScore(0);
    setWaveBreak(false);
    soloEnemiesRef.current = createSoloWave(1, soloIdSeq);
    return () => {
      if (soloBreakTimer.current !== null) window.clearTimeout(soloBreakTimer.current);
    };
  }, [props.state.mode]);

  const showFriendlyWarning = (msg = "ALLY • NO DAMAGE") => {
    setFriendlyMsg(msg);
    sfx.friendly();
    if (friendlyTimer.current !== null) window.clearTimeout(friendlyTimer.current);
    friendlyTimer.current = window.setTimeout(() => setFriendlyMsg(null), 1100);
  };

  // Spawn one bare floating damage number (-15, -10, etc.) over the red hit flash — no points pop-ups.
  useEffect(() => {
    const h = props.lastHit;
    if (!h || h.id === seenHitId.current) return;
    seenHitId.current = h.id;
    const now = performance.now();
    fx.current.targetFlash[h.target_id] = now + 260;

    if (h.shooter_id === props.me.id && h.damage > 0) {
      const c = canvas.current;
      const cx = (c?.clientWidth ?? window.innerWidth) / 2;
      const cy = (c?.clientHeight ?? window.innerHeight) / 2;
      const pt = fx.current.playerTargets.find(t => t.id === h.target_id);
      const sx = pt ? pt.x : cx;
      const sy = pt ? (h.zone === "head" ? pt.headY - pt.headR : pt.bodyY - 12) : cy - 26;
      fx.current.floats.push({
        x: sx + (Math.random() - 0.5) * 14,
        y: sy,
        text: `-${h.damage}`,
        color: "#FF3B30",
        born: now,
        dur: 700,
      });
    }
  }, [props.lastHit, props.me.id]);

  const stopAutoFire = () => {
    sfx.stopRifleLoop();
    if (holdTimer.current !== null) {
      window.clearInterval(holdTimer.current);
      holdTimer.current = null;
    }
  };
  useEffect(() => stopAutoFire, []);
  useEffect(() => {
    if (!props.me.hp || settingsOpen || editing || armoryOpen) {
      stopAutoFire();
      if (!props.me.hp) setAds(false);
    }
  }, [props.me.hp, settingsOpen, editing, armoryOpen]);

  useEffect(() => {
    let dead = false;
    const run = async () => {
      if (document.hidden || !camOn) { stopCamera(); setHasCam(false); return; }
      const ok = await startCamera(video.current!);
      if (!dead) setHasCam(ok);
    };
    void run();
    document.addEventListener("visibilitychange", run);
    return () => { dead = true; document.removeEventListener("visibilitychange", run); stopCamera(); };
  }, [camOn]);

  const playing = props.state.state === "PLAYING";
  useEffect(() => {
    if (!playing) return;
    const again = () => void wake();
    again();
    document.addEventListener("visibilitychange", again);
    return () => { document.removeEventListener("visibilitychange", again); unwake(); };
  }, [playing]);

  useEffect(() => {
    const c = canvas.current!, g = c.getContext("2d")!;
    let raf = 0, last = performance.now(), grid = 0;
    const line = (x1: number, y1: number, x2: number, y2: number) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const { state, aim, events, offset, me } = live.current;
      const cfg = settingsRef.current;
      const wep = weaponRef.current;
      const stats = WEAPON_STATS[wep];

      const zTarget = adsRef.current ? stats.adsZoom : 1;
      zoomCur.current += (zTarget - zoomCur.current) * Math.min(1, dt * 14);
      const z = zoomCur.current;
      if (video.current) {
        video.current.style.transform = Math.abs(z - 1) > 0.005 ? `scale(${z.toFixed(3)})` : "";
      }

      const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);

      const a = aim.current, f = (Math.max(w, h) / 2 / Math.tan(35 * Math.PI / 180)) * z, rad = Math.PI / 180;
      const cx = w / 2, cy = h / 2, age = now - fx.current.shot;
      const shotStats = WEAPON_STATS[fx.current.shotWeapon];
      const kickDur = fx.current.shotWeapon === "sniper" ? 240 : 140;
      const kick = Math.max(0, 1 - age / kickDur);
      const shakeAmt = age < (fx.current.shotWeapon === "sniper" ? 160 : 100) ? shotStats.shake : now - events.current.damage < 250 ? 6 : 0;
      const shake = adsRef.current ? shakeAmt * 0.55 : shakeAmt;
      g.save(); g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

      const sw = swayRef.current;
      const dyaw = wrap(a.yaw - sw.lastYaw);
      const dpitch = a.pitch - sw.lastPitch;
      sw.lastYaw = a.yaw; sw.lastPitch = a.pitch;
      sw.x += (Math.max(-18, Math.min(18, -dyaw * 4)) - sw.x) * Math.min(1, dt * 10);
      sw.y += (Math.max(-14, Math.min(14, dpitch * 4)) - sw.y) * Math.min(1, dt * 10);
      const bobX = Math.sin(now * 0.0022) * (adsRef.current ? 1.5 : 4.5);
      const bobY = Math.abs(Math.cos(now * 0.0022)) * (adsRef.current ? 1.5 : 5);

      if (!video.current?.srcObject || !video.current.videoWidth || video.current.paused) {
        g.fillStyle = "#020617"; g.fillRect(-9, -9, w + 18, h + 18);
        grid = (grid + dt * 0.4) % 1;
        const hz = cy + a.pitch * f * rad;
        g.strokeStyle = "#0e7490"; g.lineWidth = 1;
        for (let i = -12; i <= 12; i++) { const x = cx + (i * 80 * z - (a.yaw * 4 * z) % (80 * z)); line(cx + (x - cx) * 0.1, hz, cx + (x - cx) * 5, hz + h); }
        for (let i = 0; i < 10; i++) { const y = hz + h * ((i + grid) / 10) ** 2; line(0, y, w, y); }
      }

      const t = Date.now() / 1000 + offset.current;
      fx.current.playerTargets = [];
      fx.current.soloProjected = [];
      let near: { dy: number; label: string } | null = null;

      // Single-Player Overhaul: Robots & Zombies (replaces old drones).
      if (state.mode === "coop" && state.state === "PLAYING" && !waveBreakRef.current) {
        for (const en of soloEnemiesRef.current) {
          // Robots strafe steadily laterally; Zombies shamble & lunge closer.
          if (en.kind === "robot") {
            en.yaw = wrap(en.yaw + Math.sin(t * en.speed + en.ph) * 24 * dt);
          } else {
            en.yaw = wrap(en.yaw + Math.sin(t * 0.9 + en.ph) * 10 * dt);
            en.dist = Math.max(0.46, en.dist - dt * 0.045);
          }
          const dy = wrap(en.yaw - a.yaw);
          const dp = en.pitch - a.pitch;
          if (!near || Math.abs(dy) < Math.abs(near.dy)) {
            near = { dy, label: en.kind === "robot" ? "ROBOT" : "ZOMBIE" };
          }
          if (Math.abs(dy) > 65 || Math.abs(dp) > 65) continue;

          const x = cx + Math.tan(dy * rad) * f;
          const bodyY = cy - Math.tan(dp * rad) * f;
          const scale = (1 / en.dist) * z;
          const img = en.kind === "robot" ? robotImg : zombieImg;
          const ready = img.complete && img.naturalWidth > 0;
          if (!ready) continue;
          const aspect = img.naturalWidth / img.naturalHeight;
          const sprH = Math.max(96, Math.min(w, h) * (en.kind === "robot" ? 0.34 : 0.28)) * scale;
          const sprW = sprH * aspect;
          const sway = en.kind === "zombie" ? Math.sin(t * 4.2 + en.ph) * 5 : Math.sin(t * 2.0 + en.ph) * 2;
          const topY = bodyY - sprH * 0.5;
          // Hitboxes aligned to each sprite (upper head area vs lower body/torso).
          const bodyW = sprW * (en.kind === "robot" ? 0.72 : 0.56);
          const bodyH = sprH * (en.kind === "robot" ? 0.72 : 0.54);
          const headR = sprW * (en.kind === "robot" ? 0.20 : 0.22);
          const headY = topY + sprH * (en.kind === "robot" ? 0.16 : 0.21);
          const drawBodyY = en.kind === "robot" ? topY + sprH * 0.58 : topY + sprH * 0.64;
          fx.current.soloProjected.push({ id: en.id, kind: en.kind, x: x + sway, bodyY: drawBodyY, bodyW, bodyH, headY, headR });

          const flashed = en.flashUntil > now;
          g.save();
          if (ready) {
            if (flashed) {
              g.shadowColor = "#f43f5e";
              g.shadowBlur = 24;
              g.filter = "brightness(1.45) sepia(1) hue-rotate(-50deg) saturate(4.2)";
            } else {
              g.shadowColor = en.kind === "robot" ? "rgba(34,211,238,0.45)" : "rgba(163,230,53,0.45)";
              g.shadowBlur = 12;
            }
            g.drawImage(img, x + sway - sprW / 2, topY, sprW, sprH);
            g.filter = "none";
          }
          g.shadowBlur = 0;

          // Compact HP bar with exact numeric HP (Zombie 150 / Robot 300)
          const barW = Math.max(58, sprW * 0.68);
          const barY = topY - 12;
          g.fillStyle = "rgba(15,23,42,0.85)";
          g.fillRect(x + sway - barW / 2, barY, barW, 5);
          g.fillStyle = flashed ? "#f43f5e" : en.kind === "robot" ? "#22d3ee" : "#a3e635";
          g.fillRect(x + sway - barW / 2, barY, barW * Math.max(0, en.hp / en.maxHp), 5);
          g.fillStyle = "#f8fafc";
          g.font = "bold 10px system-ui";
          g.textAlign = "center";
          g.fillText(`${en.kind === "robot" ? "ROBOT" : "ZOMBIE"} ${Math.max(0, en.hp)}/${en.maxHp}`, x + sway, barY - 4);
          g.restore();
        }
      }

      // Bomb Mode: minimal Bomb Site ring projected in AR space
      if (state.mode === "bomb" && state.bomb_state) {
        const bs = state.bomb_state;
        const sdy = wrap(bs.site_yaw - a.yaw);
        const sdp = bs.site_pitch - a.pitch;
        if (Math.abs(sdy) <= 68 && Math.abs(sdp) <= 65) {
          const sx = cx + Math.tan(sdy * rad) * f;
          const sy = cy - Math.tan(sdp * rad) * f;
          const sr = Math.max(38, Math.min(w, h) * 0.11) * z;
          const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
          const ringColor =
            bs.bomb_status === "planted"
              ? `rgba(244,63,94,${0.55 + pulse * 0.4})`
              : bs.bomb_status === "defused"
                ? "#34d399"
                : "#fbbf24";
          g.save();
          g.strokeStyle = ringColor;
          g.lineWidth = bs.bomb_status === "planted" ? 3.5 : 2.5;
          g.setLineDash(bs.bomb_status === "planted" ? [] : [8, 6]);
          g.shadowColor = ringColor;
          g.shadowBlur = bs.bomb_status === "planted" ? 20 : 10;
          g.beginPath();
          g.arc(sx, sy, sr, 0, Math.PI * 2);
          g.stroke();
          g.setLineDash([]);
          g.shadowBlur = 0;
          if (bs.bomb_status === "planted" && bombImg.complete && bombImg.naturalWidth > 0) {
            const bSize = sr * 1.15;
            const aspect = bombImg.naturalHeight / bombImg.naturalWidth;
            const bw = bSize;
            const bh = bw * aspect;
            g.drawImage(bombImg, sx - bw / 2, sy - bh / 2, bw, bh);
          }
          g.fillStyle = ringColor;
          g.font = "900 11px system-ui";
          g.textAlign = "center";
          g.fillText(
            bs.bomb_status === "planted" ? "SITE • ARMED" : bs.bomb_status === "defused" ? "SITE • SAFE" : "BOMB SITE A",
            sx,
            sy + sr + 16
          );
          g.restore();
        }
      }

      // PvP, Arena & Bomb room players (with Friendly Fire / Teammate indicator!)
      if (state.mode === "pvp" || state.mode === "arena" || state.mode === "bomb") {
        for (const pl of state.players) {
          if (pl.id === me.id || (!pl.online && !pl.is_bot) || pl.hp <= 0 || pl.alive === false) continue;
          const friendly = state.mode === "bomb" || state.mode === "arena" || state.mode === "pvp" ? pl.team === me.team : pl.color === me.color;
          const baseYaw = pl.yaw ?? 0;
          const basePitch = pl.pitch ?? 0;
          const ph = pl.ph ?? 0;
          const dy = wrap(baseYaw + 10 * Math.sin(t * 0.55 + ph) - a.yaw);
          const dp = basePitch + 3 * Math.sin(t * 0.9 + ph) - a.pitch;
          if (!friendly && (!near || Math.abs(dy) < Math.abs(near.dy))) {
            near = { dy, label: pl.name.toUpperCase() };
          }
          if (Math.abs(dy) > 65 || Math.abs(dp) > 65) continue;
          const x = cx + Math.tan(dy * rad) * f;
          const bodyY = cy - Math.tan(dp * rad) * f;
          const unit = Math.max(26, Math.min(w, h) * 0.085) * z;
          const bodyW = unit * 0.95;
          const bodyH = unit * 1.45;
          const headR = unit * 0.34;
          const headY = bodyY - bodyH * 0.5 - headR * 0.85;
          fx.current.playerTargets.push({ id: pl.id, friendly, x, bodyY, bodyW, bodyH, headY, headR, shield: pl.shield, bearingErr: Math.abs(dy), viewW: w, viewH: h });

          const col = HEX[pl.color];
          const isLocked = !friendly && lockedTargetRef.current?.id === pl.id;
          const flashed = !friendly && (fx.current.targetFlash[pl.id] ?? 0) > now;
          const markerCol = flashed ? "#f43f5e" : friendly ? "#34d399" : pl.shield ? "#38bdf8" : col;
          // No toy/mannequin body shapes — show only minimal tactical overhead marker + thin HP bar.
          // The invisible hitbox in playerTargets above remains active for exact hit verification.
          g.save();
          if (flashed) {
            g.fillStyle = "rgba(244,63,94,0.22)";
            g.fillRect(x - bodyW / 2, headY - headR, bodyW, bodyH + headR * 2);
          }
          const barW = Math.max(46, bodyW * 0.9);
          const barY = headY - headR - 14;
          const tagY = barY - 12;
          // Crisp small diamond indicator above target
          g.fillStyle = markerCol;
          g.beginPath();
          g.moveTo(x, tagY - 7);
          g.lineTo(x + (isLocked ? 5.5 : 4.5), tagY - 2);
          g.lineTo(x, tagY + 3);
          g.lineTo(x - (isLocked ? 5.5 : 4.5), tagY - 2);
          g.closePath();
          g.fill();
          // Thin tactical HP bar
          g.fillStyle = "rgba(2,6,23,0.78)";
          g.fillRect(x - barW / 2, barY, barW, 4);
          g.fillStyle = markerCol;
          g.fillRect(x - barW / 2, barY, barW * Math.max(0, Math.min(1, pl.hp / 100)), 4);
          // Minimal unboxed label
          g.fillStyle = friendly ? "#6ee7b7" : "#f8fafc";
          g.font = "700 11px system-ui";
          g.textAlign = "center";
          g.shadowColor = "rgba(0,0,0,0.85)";
          g.shadowBlur = 4;
          g.fillText(
            friendly ? `${pl.name} [ALLY]` : `${pl.name}${pl.is_bot ? " [BOT]" : ""}${pl.shield ? " [SHD]" : ""}`,
            x,
            barY - 5
          );
          g.restore();
        }
      }

      const hasVisible = fx.current.soloProjected.length > 0 || fx.current.playerTargets.some(p => !p.friendly);
      if (near && !hasVisible) {
        g.fillStyle = "#fbbf24"; g.font = "bold 16px system-ui"; g.textAlign = "center";
        g.fillText(near.dy < 0 ? `◀ ${near.label}` : `${near.label} ▶`, near.dy < 0 ? 72 : w - 72, cy);
      }

      // Periodically update local reticle zone indicator & Rescuer bomb visibility sightline check.
      if (now - lastYawPush.current > 90) {
        lastYawPush.current = now;
        setPlayerYaw(a.yaw);
      }
      if (state.mode === "bomb" && state.bomb_state?.bomb_status === "planted") {
        const bsVis = state.bomb_state;
        const sdy = Math.abs(wrap(bsVis.site_yaw - a.yaw));
        const sdp = Math.abs(bsVis.site_pitch - a.pitch);
        const vis = sdy <= 32 && sdp <= 28;
        if (vis !== bombVisibleRef.current) {
          bombVisibleRef.current = vis;
          setBombVisible(vis);
        }
        if (me.team === "rescuers" && now - lastVisPush.current > 450) {
          lastVisPush.current = now;
          live.current.send({ type: "pose_update", bomb_visible: vis, heading_deg: Math.round(a.yaw * 10) / 10, ts: Date.now() });
        }
      } else if (bombVisibleRef.current) {
        bombVisibleRef.current = false;
        setBombVisible(false);
      }
      if ((state.mode === "bomb" || state.mode === "arena" || state.mode === "pvp") && me.alive !== false && me.hp > 0 && now - lastPoseSend.current > 400) {
        lastPoseSend.current = now;
        live.current.send({
          type: "pose",
          yaw: Math.round(a.yaw * 10) / 10,
          pitch: Math.round(a.pitch * 10) / 10,
          x: playerPos.current.x,
          y: playerPos.current.y,
          ...(playerGeo.current ? { lat: playerGeo.current.lat, lng: playerGeo.current.lng } : {}),
        });
      }
      if (now - lastZoneCheck.current > 120) {
        lastZoneCheck.current = now;
        let nextZone: HitZone | null = null;
        if (state.mode === "pvp" || state.mode === "arena" || state.mode === "bomb") {
          for (const pt of fx.current.playerTargets) {
            if (pt.friendly) continue;
            if (Math.hypot(cx - pt.x, cy - pt.headY) <= pt.headR) { nextZone = "head"; break; }
            if (Math.abs(cx - pt.x) <= pt.bodyW / 2 && Math.abs(cy - pt.bodyY) <= pt.bodyH / 2) { nextZone = "body"; break; }
          }
          if (!nextZone && video.current) {
            nextZone = sampleZone(video.current, off.current, me.color, zoomCur.current);
          }
        } else {
          for (const en of fx.current.soloProjected) {
            if (Math.hypot(cx - en.x, cy - en.headY) <= en.headR) { nextZone = "head"; break; }
            if (Math.abs(cx - en.x) <= en.bodyW / 2 && Math.abs(cy - en.bodyY) <= en.bodyH / 2) { nextZone = "body"; break; }
          }
        }
        const resolved: HitZone = nextZone ?? "body";
        if (resolved !== zoneRef.current) {
          zoneRef.current = resolved;
          setReticleZone(resolved);
        }
      }

      // Bullet tracers & vapor trails
      for (let i = fx.current.tracers.length - 1; i >= 0; i--) {
        const tr = fx.current.tracers[i];
        tr.life -= dt;
        if (tr.life <= 0) { fx.current.tracers.splice(i, 1); continue; }
        const alpha = tr.life / tr.maxLife;
        if (tr.sniper) {
          g.strokeStyle = `rgba(226,232,240,${0.48 * alpha})`;
          g.lineWidth = 4.5 * alpha + 1;
          line(tr.x1, tr.y1, tr.x2, tr.y2);
          if (alpha > 0.65) {
            g.strokeStyle = `rgba(254,240,138,${(alpha - 0.65) / 0.35})`;
            g.lineWidth = 2.5;
            line(tr.x1, tr.y1, tr.x2, tr.y2);
          }
        } else {
          g.strokeStyle = tr.color ? tr.color : `rgba(253,224,71,${alpha * 0.9})`;
          g.lineWidth = 2.4 * alpha;
          line(tr.x1, tr.y1, tr.x2, tr.y2);
          g.strokeStyle = `rgba(255,255,255,${alpha})`;
          g.lineWidth = 1;
          line(tr.x1, tr.y1, tr.x2, tr.y2);
        }
      }

      // Smoke puffs
      for (let i = fx.current.smokes.length - 1; i >= 0; i--) {
        const sm = fx.current.smokes[i];
        sm.life -= dt;
        if (sm.life <= 0) { fx.current.smokes.splice(i, 1); continue; }
        sm.x += sm.vx * dt;
        sm.y += sm.vy * dt;
        sm.r += dt * 36;
        const alpha = (sm.life / sm.maxLife) * 0.36;
        g.fillStyle = `rgba(203,213,225,${alpha})`;
        g.beginPath();
        g.arc(sm.x, sm.y, sm.r, 0, Math.PI * 2);
        g.fill();
      }

      // Brass shell casings
      for (let i = fx.current.shells.length - 1; i >= 0; i--) {
        const sh = fx.current.shells[i];
        sh.life -= dt;
        if (sh.life <= 0) { fx.current.shells.splice(i, 1); continue; }
        sh.vy += 980 * dt;
        sh.x += sh.vx * dt;
        sh.y += sh.vy * dt;
        sh.rot += sh.vr * dt;
        g.save();
        g.translate(sh.x, sh.y);
        g.rotate(sh.rot);
        g.globalAlpha = Math.min(1, sh.life * 2.5);
        g.fillStyle = "#f59e0b";
        g.fillRect(-sh.w / 2, -sh.h / 2, sh.w, sh.h);
        g.fillStyle = "#fef08a";
        g.fillRect(-sh.w / 2, -sh.h / 2, sh.w, sh.h * 0.35);
        g.restore();
      }

      const adsAmt = Math.max(0, Math.min(1, (z - 1) / Math.max(0.1, stats.adsZoom - 1)));
      const sniperScoped = wep === "sniper" && adsAmt > 0.35;
      const rifleScoped = wep === "rifle" && adsAmt > 0.35;

      // First-person weapon viewmodel (or held C4 bomb when carrier selects bomb slot)
      const holdingBomb =
        bombEquippedRef.current &&
        state.mode === "bomb" &&
        state.bomb_state?.bomb_status === "unplanted" &&
        state.bomb_state?.carrier_id === me.id &&
        me.alive !== false &&
        me.hp > 0;
      if (holdingBomb) {
        if (bombImg.complete && bombImg.naturalWidth > 0) {
          const bw = Math.min(w * 0.42, h * 0.52);
          const bh = bw * (bombImg.naturalHeight / bombImg.naturalWidth);
          const bx = cx - bw / 2 + sw.x * 0.7 + bobX;
          const by = h - bh * 0.88 + sw.y * 0.7 + bobY;
          g.save();
          g.shadowColor = "rgba(0,0,0,0.65)";
          g.shadowBlur = 22;
          g.drawImage(bombImg, bx, by, bw, bh);
          g.restore();
        }
        anchorRef.current = { mx: cx, my: h * 0.72, sx: cx, sy: h * 0.72 };
      } else if (rifleScoped) {
        anchorRef.current = { mx: cx, my: h * 0.72, sx: cx + 40, sy: h * 0.72 };
      } else if (!sniperScoped) {
        const boltProg =
          wep === "sniper" && fx.current.shotWeapon === "sniper" && age > 350 && age < 860
            ? Math.max(0, Math.min(1, (age - 350) / 510))
            : 0;
        const gunKick = fx.current.shotWeapon === wep ? kick : 0;
        const anchor =
          wep === "sniper"
            ? drawSniper(g, w, h, gunKick, boltProg, sw.x + bobX, sw.y + bobY)
            : wep === "rifle"
              ? drawRifle(g, w, h, gunKick, sw.x + bobX, sw.y + bobY)
              : wep === "pistol"
                ? adsAmt > 0.35
                  ? drawPistolADS(g, w, h, gunKick, adsAmt, sw.x + bobX, sw.y + bobY)
                  : drawPistol(g, w, h, gunKick, adsAmt, sw.x + bobX, sw.y + bobY)
                : drawFallbackWeapon(g, w, h, wep, gunKick, adsAmt, sw.x + bobX, sw.y + bobY);
        anchorRef.current = anchor;

        if (age < 75 && fx.current.shotWeapon === wep) {
          const fa = 1 - age / 75;
          const fr = shotStats.flashSize * (0.7 + fa * 0.6);
          const { mx, my } = anchor;
          g.save();
          g.translate(mx, my);
          g.rotate((now * 0.05) % Math.PI);
          const fg = g.createRadialGradient(0, 0, 2, 0, 0, fr);
          fg.addColorStop(0, `rgba(255,255,255,${fa})`);
          fg.addColorStop(0.35, wep === "plasma" ? `rgba(34,211,238,${fa * 0.9})` : `rgba(253,224,71,${fa * 0.9})`);
          fg.addColorStop(0.7, wep === "plasma" ? `rgba(56,189,248,${fa * 0.55})` : `rgba(249,115,22,${fa * 0.55})`);
          fg.addColorStop(1, "rgba(249,115,22,0)");
          g.fillStyle = fg;
          g.beginPath();
          g.arc(0, 0, fr, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      } else {
        anchorRef.current = { mx: cx, my: h * 0.88, sx: cx + 40, sy: h * 0.8 };
      }

      if (holdingBomb) {
        // Hide center aim crosshair/reticle while BOMB is equipped.
      } else if (rifleScoped) {
        drawRifleScope(g, w, h, adsAmt, fx.current.shotWeapon === "rifle" ? kick : 0);
      } else if (sniperScoped) {
        drawSniperScope(g, w, h, adsAmt);
      } else {
        if (adsAmt > 0.05) {
          const sr = Math.min(w, h) * 0.38;
          const grad = g.createRadialGradient(cx, cy, sr * 0.85, cx, cy, Math.max(w, h) * 0.72);
          grad.addColorStop(0, "rgba(2,6,23,0)");
          grad.addColorStop(1, `rgba(2,6,23,${0.48 * adsAmt})`);
          g.fillStyle = grad; g.fillRect(-10, -10, w + 20, h + 20);
        }

        const chColor =
          cfg.crosshairColor === "cyan" ? "#22d3ee"
            : cfg.crosshairColor === "lime" ? "#a3e635"
              : cfg.crosshairColor === "team" ? HEX[me.color]
                : "#f8fafc";
        const spread = (age < 120 ? (fx.current.shotWeapon === "sniper" ? 16 : 9) : 0) + (1 - adsAmt) * 5;
        g.strokeStyle = chColor;
        g.fillStyle = chColor;
        g.lineWidth = 2;
        g.shadowColor = "rgba(0,0,0,0.65)";
        g.shadowBlur = 3;

        if (cfg.crosshairStyle === "dot") {
          g.beginPath(); g.arc(cx, cy, adsAmt > 0.5 ? 2.5 : 3.5, 0, Math.PI * 2); g.fill();
          g.beginPath(); g.arc(cx, cy, 11 + spread * 0.7, 0, Math.PI * 2); g.stroke();
        } else if (cfg.crosshairStyle === "brackets") {
          const s = 14 + spread;
          const b = 7;
          line(cx - s, cy - s, cx - s + b, cy - s); line(cx - s, cy - s, cx - s, cy - s + b);
          line(cx + s, cy - s, cx + s - b, cy - s); line(cx + s, cy - s, cx + s, cy - s + b);
          line(cx - s, cy + s, cx - s + b, cy + s); line(cx - s, cy + s, cx - s, cy + s - b);
          line(cx + s, cy + s, cx + s - b, cy + s); line(cx + s, cy + s, cx + s, cy + s - b);
          g.beginPath(); g.arc(cx, cy, 2, 0, Math.PI * 2); g.fill();
        } else {
          const inner = 6 + spread * 0.6;
          const outer = inner + (adsAmt > 0.5 ? 12 : 14);
          line(cx - outer, cy, cx - inner, cy); line(cx + inner, cy, cx + outer, cy);
          line(cx, cy - outer, cx, cy - inner); line(cx, cy + inner, cx, cy + outer);
          g.beginPath(); g.arc(cx, cy, 1.8, 0, Math.PI * 2); g.fill();
        }
        g.shadowBlur = 0;
      }

      // Crisp red X hitmarker at crosshair for ~180ms on every confirmed hit
      if (now - events.current.hit < 180) {
        g.save();
        g.strokeStyle = "#FF3B30";
        g.lineWidth = 3.2;
        g.lineCap = "round";
        g.shadowColor = "rgba(0,0,0,0.75)";
        g.shadowBlur = 4;
        line(cx - 16, cy - 16, cx - 6, cy - 6);
        line(cx + 16, cy - 16, cx + 6, cy - 6);
        line(cx - 16, cy + 16, cx - 6, cy + 6);
        line(cx + 16, cy + 16, cx + 6, cy + 6);
        g.restore();
      }

      // Floating damage-only numbers (-15, -10, -50) drifting up ~40px and fading over ~0.7s above weapon/camera.
      for (let i = fx.current.floats.length - 1; i >= 0; i--) {
        const fn = fx.current.floats[i];
        const elapsed = now - fn.born;
        if (elapsed >= fn.dur) {
          fx.current.floats.splice(i, 1);
          continue;
        }
        const p = elapsed / fn.dur;
        const yOff = p * 40;
        const alpha = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
        g.save();
        g.globalAlpha = Math.max(0, alpha);
        g.font = "900 30px system-ui, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.lineWidth = 4;
        g.strokeStyle = "rgba(0,0,0,0.88)";
        g.strokeText(fn.text, fn.x, fn.y - yOff);
        g.fillStyle = fn.color;
        g.shadowColor = "rgba(255,59,48,0.65)";
        g.shadowBlur = 8;
        g.fillText(fn.text, fn.x, fn.y - yOff);
        g.restore();
      }

      g.restore();
      if (now - events.current.damage < 300) { g.fillStyle = "rgba(244,63,94,.32)"; g.fillRect(0, 0, w, h); }
      raf = requestAnimationFrame(draw);
    };

    const vis = () => { cancelAnimationFrame(raf); if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(draw); } };
    vis();
    document.addEventListener("visibilitychange", vis);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", vis); };
  }, []);

  const selectWeapon = (w: Weapon) => {
    cancelPlantHold();
    setBombEquipped(false);
    if (w === weaponRef.current || !props.armory.owned.includes(w)) return;
    setWeapon(w);
    props.onEquipWeapon(w);
    sfx.switchWeapon();
  };

  const selectBomb = () => {
    const bs = live.current.state.bomb_state;
    const isCarrier =
      live.current.state.mode === "bomb" &&
      bs?.bomb_status === "unplanted" &&
      bs?.carrier_id === live.current.me.id &&
      live.current.me.alive !== false &&
      live.current.me.hp > 0;
    if (!isCarrier) return;
    setAds(false);
    setBombEquipped(true);
    sfx.switchWeapon();
  };

  const cycleTarget = () => {
    const { state, me } = live.current;
    const isAlly = (p: Player) => (state.mode === "bomb" || state.mode === "arena" || state.mode === "pvp" ? p.team === me.team : p.color === me.color);
    const alive = state.players.filter(p => p.id !== me.id && !isAlly(p) && p.online && p.hp > 0);
    const list = alive.length ? alive : state.players.filter(p => p.id !== me.id && !isAlly(p));
    if (!list.length) return;
    const idx = list.findIndex(p => p.id === lockedTargetRef.current?.id);
    setLockedId(list[(idx + 1) % list.length].id);
  };

  const reload = () => {
    const { me, send, state } = live.current;
    if (state.mode === "bomb" && state.bomb_state?.combat_active === false) return;
    if (state.state !== "PLAYING" || me.reloading || fx.current.ammo >= 12) return;
    sfx.reload(weaponRef.current); send({ type: "reload", weapon: weaponRef.current });
  };

  const startNextSoloWave = () => {
    const next = soloWaveRef.current + 1;
    soloWaveRef.current = next;
    setSoloWave(next);
    setWaveBreak(false);
    soloEnemiesRef.current = createSoloWave(next, soloIdSeq);
  };

  const fire = () => {
    const { me, send, state, events, onEarnCoins } = live.current, now = performance.now();
    const wep = weaponRef.current;
    const stats = WEAPON_STATS[wep];
    if (modalRef.current || waveBreakRef.current || bombEquippedRef.current || state.state !== "PLAYING" || !me.hp || me.alive === false || me.reloading) return;
    if (state.mode === "bomb" && state.bomb_state?.combat_active === false) return;
    if (now - fx.current.shot < fx.current.shotCooldown) return;
    if (fx.current.ammo <= 0) { sfx.stopRifleLoop(); sfx.empty(); return reload(); }
    fx.current.ammo--;
    fx.current.shot = now;
    fx.current.shotCooldown = stats.cooldown;
    fx.current.shotWeapon = wep;

    sfx.fire(wep);
    navigator.vibrate?.(wep === "sniper" ? 85 : 35);

    const cx = canvas.current!.clientWidth / 2;
    const cy = canvas.current!.clientHeight / 2;
    const { mx, my, sx, sy } = anchorRef.current;
    fx.current.tracers.push({
      x1: mx, y1: my, x2: cx, y2: cy,
      life: wep === "sniper" ? 0.38 : 0.085,
      maxLife: wep === "sniper" ? 0.38 : 0.085,
      sniper: wep === "sniper",
      color: wep === "plasma" ? "rgba(34,211,238,0.9)" : undefined,
    });
    for (let i = 0; i < (wep === "sniper" ? 4 : 2); i++) {
      fx.current.smokes.push({
        x: mx + (Math.random() - 0.5) * 8,
        y: my + (Math.random() - 0.5) * 8,
        vx: (Math.random() - 0.5) * 32,
        vy: -38 - Math.random() * 44,
        r: wep === "sniper" ? 10 : 6,
        life: wep === "sniper" ? 0.6 : 0.36,
        maxLife: wep === "sniper" ? 0.6 : 0.36,
      });
    }
    const spawnShell = () => {
      if (wep === "plasma") return;
      fx.current.shells.push({
        x: sx, y: sy,
        vx: 150 + Math.random() * 90,
        vy: -220 - Math.random() * 110,
        rot: Math.random() * Math.PI,
        vr: 10 + Math.random() * 12,
        life: 0.75,
        w: wep === "sniper" ? 12 : 8,
        h: wep === "sniper" ? 4.5 : 3.5,
      });
    };
    if (wep === "sniper") window.setTimeout(spawnShell, 420);
    else spawnShell();

    if (state.mode === "coop") {
      send({ type: "fire", weapon: wep });
      // Hit detection against solo Robots & Zombies (head vs body)
      let hitProj: ProjectedEnemy | null = null;
      let hitZone: HitZone = "body";
      for (const pe of fx.current.soloProjected) {
        if (Math.hypot(cx - pe.x, cy - pe.headY) <= pe.headR) {
          hitProj = pe; hitZone = "head"; break;
        }
        if (Math.abs(cx - pe.x) <= pe.bodyW / 2 && Math.abs(cy - pe.bodyY) <= pe.bodyH / 2) {
          hitProj = pe; hitZone = "body"; break;
        }
      }
      if (hitProj) {
        const en = soloEnemiesRef.current.find(e => e.id === hitProj!.id);
        if (en) {
          const dmg = hitZone === "head" ? stats.headDamage : stats.bodyDamage;
          const delta = hitZone === "head" ? stats.headScore : stats.bodyScore;
          en.hp -= dmg;
          en.flashUntil = now + 220;
          events.current.hit = now;
          sfx.hit();
          setSoloScore(prev => prev + delta);
          fx.current.floats.push({
            x: hitProj.x + (Math.random() - 0.5) * 14,
            y: hitZone === "head" ? hitProj.headY - hitProj.headR : hitProj.bodyY - 12,
            text: `-${dmg}`,
            color: "#FF3B30",
            born: now,
            dur: 700,
          });
          if (en.hp <= 0) {
            soloEnemiesRef.current = soloEnemiesRef.current.filter(e => e.id !== en.id);
            const rewardCoins = en.kind === "robot" ? 50 : 25;
            onEarnCoins(rewardCoins);
            if (!soloEnemiesRef.current.length) {
              setWaveBreak(true);
            }
          }
        }
      }
    } else {
      // Strict Reticle + Bearing + Pose Verification — No Phantom Hits:
      // Only select target_id when reticle center (normalized 0..1) is inside/overlapping
      // that opponent's body/head box AND within angular bearing tolerance (<= 22 deg).
      // Disambiguate overlapping opponents using bearing error + reticle error + distance consistency.
      const MAX_BEARING_ERR = 22.0;
      const nx = cx / Math.max(1, canvas.current!.clientWidth);
      const ny = cy / Math.max(1, canvas.current!.clientHeight);
      const haversineM = (lat1: number, lng1: number, lat2: number, lng2: number) => {
        const R = 6371000;
        const p1 = (lat1 * Math.PI) / 180;
        const p2 = (lat2 * Math.PI) / 180;
        const dp = ((lat2 - lat1) * Math.PI) / 180;
        const dl = ((lng2 - lng1) * Math.PI) / 180;
        const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
        return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
      };
      const estimateDist = (pl?: Player): number => {
        if (!pl) return 10.0;
        if (playerGeo.current && typeof pl.lat === "number" && typeof pl.lng === "number") {
          const g = haversineM(playerGeo.current.lat, playerGeo.current.lng, pl.lat, pl.lng);
          if (Number.isFinite(g) && g > 0.1) return Math.max(1.0, Math.min(100.0, Math.round(g * 10) / 10));
        }
        if (typeof pl.pos_x === "number" && typeof pl.pos_y === "number") {
          const d = Math.hypot(playerPos.current.x - pl.pos_x, playerPos.current.y - pl.pos_y);
          if (Number.isFinite(d) && d > 0.1) return Math.max(1.0, Math.min(100.0, Math.round(d * 10) / 10));
        }
        return 10.0;
      };

      let bestTarget: PlayerTarget | null = null;
      let bestZone: HitZone = "body";
      let bestDistM = 10.0;
      let bestScore = Infinity;
      for (const pt of fx.current.playerTargets) {
        if (pt.bearingErr > MAX_BEARING_ERR) continue;
        const vw = Math.max(1, pt.viewW);
        const vh = Math.max(1, pt.viewH);
        const ntx = pt.x / vw;
        const nHeadY = pt.headY / vh;
        const nHeadR = pt.headR / Math.min(vw, vh);
        const nBodyY = pt.bodyY / vh;
        const nBodyHW = (pt.bodyW / 2) / vw;
        const nBodyHH = (pt.bodyH / 2) / vh;
        const headErr = Math.hypot(nx - ntx, ny - nHeadY);
        const inHead = headErr <= nHeadR;
        const inBody = Math.abs(nx - ntx) <= nBodyHW && Math.abs(ny - nBodyY) <= nBodyHH;
        if (!inHead && !inBody) continue;
        const pl = state.players.find(p => p.id === pt.id);
        const distM = estimateDist(pl);
        const reticleErr = inHead ? headErr : Math.hypot(nx - ntx, ny - nBodyY);
        // Combined disambiguation score: reticle overlap + angular bearing error + closer distance preference.
        const score = reticleErr * 100 + pt.bearingErr * 1.5 + distM * 0.15;
        if (score < bestScore) {
          bestScore = score;
          bestTarget = pt;
          bestZone = inHead ? "head" : "body";
          bestDistM = distM;
        }
      }
      if (bestTarget?.friendly) {
        showFriendlyWarning("ALLY • NO DAMAGE");
        return;
      }

      const shotSeq = ++shotSeqRef.current;
      const personDet = state.mode === "bomb" ? detectPersonInReticle(video.current) : null;
      const rawYaw = Math.round(props.aim.current.yaw * 10) / 10;
      const headingDeg = ((rawYaw % 360) + 360) % 360;
      const shotTs = Date.now();
      const hybridMeta = {
        weapon: wep,
        heading_deg: headingDeg,
        lat: playerGeo.current?.lat ?? null,
        lng: playerGeo.current?.lng ?? null,
        accuracy_m: gpsStatusRef.current.acc,
        ts: shotTs,
        ...(personDet
          ? {
              person_in_reticle: personDet.person_in_reticle,
              person_confidence: personDet.confidence,
              person_bbox: personDet.bbox,
              person_source: personDet.source,
            }
          : {}),
      };

      if (bestTarget) {
        send({
          type: "fire_hit",
          shooter_id: me.id,
          target_id: bestTarget.id,
          zone: bestZone,
          client_distance_m: bestDistM,
          shooter_pose: {
            lat: playerGeo.current?.lat ?? null,
            lng: playerGeo.current?.lng ?? null,
            yaw: rawYaw,
          },
          shot_seq: shotSeq,
          ...hybridMeta,
        });
      } else if (state.mode === "bomb" && personDet?.person_in_reticle) {
        // Hybrid Bomb Mode shot: person detected at reticle — let server match enemy by GPS + bearing cone.
        send({
          type: "fire_hit",
          shooter_id: me.id,
          zone: "body",
          shooter_pose: {
            lat: playerGeo.current?.lat ?? null,
            lng: playerGeo.current?.lng ?? null,
            yaw: rawYaw,
          },
          shot_seq: shotSeq,
          ...hybridMeta,
        });
      } else {
        // Missed shot (empty wall/sky/ground): consume ammo & cooldown without any target_id.
        send({ type: "fire", weapon: wep, shot_seq: shotSeq });
      }
    }
  };

  const handleFireDown = () => {
    stopAutoFire();
    const { state, me } = live.current;
    if (
      weaponRef.current === "rifle" &&
      !modalRef.current &&
      !waveBreakRef.current &&
      !bombEquippedRef.current &&
      state.state === "PLAYING" &&
      me.hp > 0 &&
      me.alive !== false &&
      !me.reloading &&
      fx.current.ammo > 0
    ) {
      sfx.startRifleLoop();
    }
    fire();
    holdTimer.current = window.setInterval(fire, 140);
  };

  const handleAdsDown = () => {
    if (settingsRef.current.adsMode === "hold") setAds(true);
    else setAds(v => !v);
  };
  const handleAdsUp = () => {
    if (settingsRef.current.adsMode === "hold") setAds(false);
  };

  useEffect(() => {
    const keyDown = (e: KeyboardEvent) => {
      if (modalRef.current) {
        if (e.code === "Escape") { setSettingsOpen(false); setEditing(false); setArmoryOpen(false); }
        return;
      }
      if (e.code === "Space") { e.preventDefault(); fire(); }
      if (e.code === "KeyR") reload();
      if (e.code === "KeyN") setNightVision(v => !v);
      if (e.code === "KeyB") {
        if (bombEquippedRef.current) setBombEquipped(false);
        else selectBomb();
      }
      if (e.code === "Digit1" && props.armory.owned[0]) selectWeapon(props.armory.owned[0]);
      if (e.code === "Digit2" && props.armory.owned[1]) selectWeapon(props.armory.owned[1]);
      if (e.code === "Digit3" && props.armory.owned[2]) selectWeapon(props.armory.owned[2]);
      if (e.code === "Digit4" && props.armory.owned[3]) selectWeapon(props.armory.owned[3]);
      if (e.code === "Digit5" && props.armory.owned[4]) selectWeapon(props.armory.owned[4]);
      if (e.code === "Tab" || e.code === "KeyT") { e.preventDefault(); cycleTarget(); }
      if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
        if (settingsRef.current.adsMode === "hold") setAds(true);
        else if (!e.repeat) setAds(v => !v);
      }
    };
    const keyUp = (e: KeyboardEvent) => {
      if ((e.code === "ShiftLeft" || e.code === "ShiftRight") && settingsRef.current.adsMode === "hold") setAds(false);
    };
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    return () => { window.removeEventListener("keydown", keyDown); window.removeEventListener("keyup", keyUp); };
  }, [props.armory.owned]);

  const drag = (e: React.PointerEvent) => {
    const a = props.aim.current;
    if (modalRef.current || a.gyro || (e.pointerType !== "mouse" && !e.buttons)) return;
    const base = e.pointerType === "mouse" ? 0.15 : -0.2;
    const zoomScale = adsRef.current ? (weaponRef.current === "sniper" ? 0.36 : 0.62) : 1;
    const s = base * settingsRef.current.sensitivity * zoomScale;
    a.yaw = wrap(a.yaw + e.movementX * s);
    a.pitch = Math.max(-60, Math.min(60, a.pitch - e.movementY * s));
  };

  const recenter = () => {
    const a = props.aim.current;
    a.yaw0 = a.rawYaw; a.pitch0 = a.rawPitch; a.yaw = a.pitch = 0;
    props.send({ type: "recenter" });
  };

  const updateSettings = (patch: Partial<HudSettings>) => setSettings(s => ({ ...s, ...patch }));
  const moveControl = (id: ControlId, pos: BtnPos) => setSettings(s => ({ ...s, layout: { ...s.layout, [id]: pos } }));
  const resetLayout = () => setSettings(s => ({ ...s, layout: DEFAULT_LAYOUT }));

  // Damage-only display on hit (no hit-point feed text).
  const lastHitSummary: string | null = null;

  const bombSpots = props.state.mode === "bomb" ? props.state.bomb_state?.spots ?? [] : [];
  let insideSpot: "A" | "B" | "C" | null = null;
  let nearestSpotDist: number | null = null;
  let distToA: number | null = null;
  let distToB: number | null = null;
  const selfLL = playerGeo.current ? L.latLng(playerGeo.current.lat, playerGeo.current.lng) : null;
  for (const sp of bombSpots) {
    const dist =
      selfLL && typeof sp.lat === "number" && typeof sp.lng === "number"
        ? selfLL.distanceTo(L.latLng(sp.lat, sp.lng))
        : Math.hypot(playerPos.current.x - sp.x, playerPos.current.y - sp.y);
    if (sp.id === "A") distToA = dist;
    if (sp.id === "B") distToB = dist;
    if (nearestSpotDist === null || dist < nearestSpotDist) nearestSpotDist = dist;
    const rad = sp.radius_m || props.state.bomb_state?.spot_radius_m || 1.0;
    if (dist <= rad) insideSpot = sp.id;
  }

  const isInsideBombSpot = () => {
    const spots = live.current.state.mode === "bomb" ? live.current.state.bomb_state?.spots ?? [] : [];
    const fallbackRad = live.current.state.bomb_state?.spot_radius_m || 1.0;
    const curLL = playerGeo.current ? L.latLng(playerGeo.current.lat, playerGeo.current.lng) : null;
    return spots.some(sp => {
      const dist =
        curLL && typeof sp.lat === "number" && typeof sp.lng === "number"
          ? curLL.distanceTo(L.latLng(sp.lat, sp.lng))
          : Math.hypot(playerPos.current.x - sp.x, playerPos.current.y - sp.y);
      return dist <= (sp.radius_m || fallbackRad);
    });
  };

  const isGroundPlantValid = () => {
    // Ground-snap validator: reject sky/air hits or overhead tilts; require downward/ground-plane camera normal.
    const pitch = live.current.aim.current.pitch;
    return Number.isFinite(pitch) && pitch <= -6;
  };

  const handleBombPlant = (active: boolean) => {
    if (!active) {
      cancelPlantHold();
      return;
    }
    const { state, me } = live.current;
    const bs = state.bomb_state;
    const ok =
      state.mode === "bomb" &&
      bs?.phase === "live" &&
      bs?.bomb_status === "unplanted" &&
      bs?.carrier_id === me.id &&
      me.alive !== false &&
      me.hp > 0 &&
      isInsideBombSpot() &&
      isGroundPlantValid();
    if (!ok) {
      cancelPlantHold();
      if (!isGroundPlantValid()) {
        showFriendlyWarning("AIM AT GROUND TO PLANT");
      }
      return;
    }
    if (plantHoldStart.current !== null) return;
    plantHoldStart.current = performance.now();
    setPlantHoldProgress(0);
    live.current.send({
      type: "bomb_plant_start",
      active: true,
      x: playerPos.current.x,
      y: playerPos.current.y,
      ...(playerGeo.current ? { lat: playerGeo.current.lat, lng: playerGeo.current.lng } : {}),
    });
    const step = () => {
      if (plantHoldStart.current === null) return;
      const curBs = live.current.state.bomb_state;
      if (
        curBs?.phase !== "live" ||
        curBs?.bomb_status !== "unplanted" ||
        curBs?.carrier_id !== live.current.me.id ||
        live.current.me.alive === false ||
        live.current.me.hp <= 0 ||
        !isInsideBombSpot()
      ) {
        cancelPlantHold();
        return;
      }
      const p = Math.min(1, (performance.now() - plantHoldStart.current) / 3000);
      setPlantHoldProgress(p);
      if (p < 1) {
        plantHoldRaf.current = requestAnimationFrame(step);
      } else {
        plantHoldRaf.current = null;
      }
    };
    plantHoldRaf.current = requestAnimationFrame(step);
  };

  return (
    <div
      className="relative h-full overflow-hidden"
      onContextMenu={e => e.preventDefault()}
    >
      <video
        ref={video}
        muted
        playsInline
        autoPlay
        style={
          nightVision
            ? { filter: "brightness(1.65) contrast(1.38) saturate(0.28) hue-rotate(88deg) sepia(0.25)" }
            : undefined
        }
        className={`absolute inset-0 h-full w-full origin-center object-cover transition-[filter] duration-200 ${hasCam ? "" : "hidden"}`}
      />
      {/* Night Vision subtle green/cyan phosphor tint & vignette */}
      {nightVision && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(circle at center, rgba(16,185,129,0.08) 0%, rgba(6,78,59,0.32) 72%, rgba(2,6,23,0.72) 100%)",
          }}
        />
      )}
      <canvas
        ref={canvas}
        onPointerMove={drag}
        onPointerDown={e => {
          if (e.button === 2 && !modalRef.current) {
            e.preventDefault();
            handleAdsDown();
          }
        }}
        onPointerUp={e => {
          if (e.button === 2) handleAdsUp();
        }}
        className="absolute inset-0 h-full w-full touch-none"
      />
      <HUD
        state={props.state}
        me={props.me}
        ads={ads}
        editing={editing}
        weapon={weapon}
        ownedWeapons={props.armory.owned}
        bombEquipped={isBombEquipped}
        isBombEquipped={isBombEquipped}
        plantHoldProgress={plantHoldProgress}
        soloWave={soloWave}
        soloScore={soloScore}
        coins={props.armory.coins}
        nightVision={nightVision}
        lockedTarget={lockedTarget}
        targetCount={fallbackCandidates.length}
        reticleZone={reticleZone}
        playerYaw={playerYaw}
        selfEnu={selfEnu}
        playerGeo={playerGeo.current}
        gpsStatus={gpsStatus}
        spectateTarget={spectateTarget}
        spectateCount={livingTeammates.length}
        insideSpot={insideSpot}
        nearestSpotDist={nearestSpotDist}
        distToA={distToA}
        distToB={distToB}
        bombVisible={bombVisible}
        lastHitSummary={lastHitSummary}
        friendlyMsg={friendlyMsg}
        settings={settings}
        onSelectWeapon={selectWeapon}
        onSelectBomb={selectBomb}
        onCycleTarget={cycleTarget}
        onCycleSpectate={cycleSpectate}
        onToggleNightVision={() => setNightVision(v => !v)}
        onOpenArmory={() => { setAds(false); stopAutoFire(); setArmoryOpen(true); }}
        onBombPlant={active => handleBombPlant(active)}
        onBombDefuse={active => {
          if (active && !bombVisibleRef.current) {
            showFriendlyWarning("LOOK AT BOMB TO DEFUSE");
            return;
          }
          props.send({
            type: "bomb_defuse",
            active,
            bomb_visible: bombVisibleRef.current,
            x: playerPos.current.x,
            y: playerPos.current.y,
            ...(playerGeo.current ? { lat: playerGeo.current.lat, lng: playerGeo.current.lng } : {}),
          });
        }}
        onPlayerReady={ready => props.send({ type: "player_ready", ready })}
        onStartRealMatch={(force = false) => props.send({ type: "start_bomb_match", ...(force ? { force_start_override: true } : {}) })}
        onRetryStaging={() => props.send({ type: "retry_staging" })}
        onFireDown={handleFireDown}
        onFireUp={stopAutoFire}
        onAdsDown={handleAdsDown}
        onAdsUp={handleAdsUp}
        onReload={reload}
        onRecenter={recenter}
        onOpenSettings={() => { setAds(false); stopAutoFire(); setSettingsOpen(true); }}
        onMoveControl={moveControl}
        onResetLayout={resetLayout}
        onDoneEditing={() => setEditing(false)}
      />

      {/* Between-wave Armory break overlay in Single-Player */}
      {waveBreak && props.state.mode === "coop" && !armoryOpen && !settingsOpen && (
        <div className="pointer-events-auto fixed inset-0 z-30 grid place-items-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="glass flex w-full max-w-sm flex-col items-center gap-3 p-5 text-center">
            <div className="text-xs font-black uppercase tracking-[0.25em] text-emerald-300">
              Wave {soloWave} Cleared!
            </div>
            <div className="font-mono text-2xl font-black text-amber-300">${props.armory.coins} Coins</div>
            <div className="flex w-full gap-2">
              <button
                onClick={() => setArmoryOpen(true)}
                className="flex-1 rounded-xl border border-amber-400/60 bg-amber-400/15 py-2.5 text-xs font-black uppercase tracking-wider text-amber-200 hover:bg-amber-400/25"
              >
                Armory
              </button>
              <button
                onClick={startNextSoloWave}
                className="flex-1 rounded-xl bg-red-600 py-2.5 text-xs font-black uppercase tracking-wider text-white hover:bg-red-500"
              >
                Next Wave
              </button>
            </div>
          </div>
        </div>
      )}

      {armoryOpen && (
        <ArmoryModal
          armory={props.armory}
          onBuy={props.onBuyWeapon}
          onEquip={props.onEquipWeapon}
          onClose={() => setArmoryOpen(false)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          camera={hasCam}
          gyroOn={props.gyroOn}
          onChange={updateSettings}
          onResetLayout={resetLayout}
          onCustomize={() => { setSettingsOpen(false); setEditing(true); }}
          onGyro={props.onGyro}
          onCamera={() => setCamOn(v => !v)}
          onRecenter={recenter}
          onClose={() => setSettingsOpen(false)}
          onLeave={props.onLeave}
        />
      )}
      {props.state.state === "COUNTDOWN" && !settingsOpen && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-9xl font-black text-cyan-300 [text-shadow:0_0_40px_rgba(34,211,238,0.65)]">
          {Math.ceil(props.state.left)}
        </div>
      )}
      {!props.me.hp && !isTeamMode && !settingsOpen && (
        <div className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-4xl font-black text-rose-400 [text-shadow:0_4px_24px_rgba(0,0,0,0.85)]">
          Down! Respawning…
        </div>
      )}
    </div>
  );
}
