import { MutableRefObject as Ref, useEffect, useRef, useState } from "react";
import HUD from "./HUD";
import SettingsModal from "./SettingsModal";
import { startCamera, stopCamera, wake, unwake } from "../camera";
import { sfx } from "../audio";
import { DEFAULT_LAYOUT, loadSettings, saveSettings } from "../settings";
import { drawPistol, drawSniper, drawSniperScope, GunAnchor, WEAPON_STATS } from "../weapons";
import { BtnPos, Color, ControlId, HEX, HitEvent, HitZone, HudSettings, Player, State, Weapon } from "../types";

export interface Aim { yaw: number; pitch: number; rawYaw: number; rawPitch: number; yaw0: number; pitch0: number; gyro: boolean; }
interface Props { state: State; me: Player; send(m: object): void; aim: Ref<Aim>; events: Ref<{ hit: number; damage: number }>; offset: Ref<number>; lastHit: HitEvent | null; onGyro(): void; onLeave(): void; }

interface Shell { x: number; y: number; vx: number; vy: number; rot: number; vr: number; life: number; w: number; h: number; }
interface Smoke { x: number; y: number; vx: number; vy: number; r: number; life: number; maxLife: number; }
interface Tracer { x1: number; y1: number; x2: number; y2: number; life: number; maxLife: number; sniper: boolean; }
interface FloatNum { x: number; y: number; text: string; color: string; born: number; dur: number; }
interface PlayerTarget { id: string; x: number; bodyY: number; bodyW: number; bodyH: number; headY: number; headR: number; shield: boolean; }

const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const HUES: Record<Color, [number, number]> = { cyan: [170, 205], magenta: [280, 335], amber: [28, 55], lime: [70, 140] };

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

export default function ArenaCanvas(props: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const off = useRef(document.createElement("canvas"));
  const live = useRef(props);
  live.current = props;

  const [camOn, setCamOn] = useState(true);
  const [hasCam, setHasCam] = useState(false);
  const [settings, setSettings] = useState<HudSettings>(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [ads, setAds] = useState(false);
  const [weapon, setWeapon] = useState<Weapon>("pistol");
  const [lockedId, setLockedId] = useState<string>("");
  const [reticleZone, setReticleZone] = useState<HitZone>("body");

  const opponents = props.state.players.filter(p => p.id !== props.me.id && p.online && p.hp > 0);
  const fallbackCandidates = opponents.length ? opponents : props.state.players.filter(p => p.id !== props.me.id);
  const lockedTarget =
    props.state.mode === "pvp"
      ? fallbackCandidates.find(p => p.id === lockedId) ?? fallbackCandidates[0] ?? null
      : null;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const adsRef = useRef(false);
  adsRef.current = ads;
  const weaponRef = useRef<Weapon>("pistol");
  weaponRef.current = weapon;
  const lockedTargetRef = useRef<Player | null>(null);
  lockedTargetRef.current = lockedTarget;
  const zoneRef = useRef<HitZone>("body");
  const lastZoneCheck = useRef(0);
  const zoomCur = useRef(1);
  const holdTimer = useRef<number | null>(null);
  const modalRef = useRef(false);
  modalRef.current = settingsOpen || editing;
  const anchorRef = useRef<GunAnchor>({ mx: 300, my: 400, sx: 320, sy: 420 });
  const swayRef = useRef({ x: 0, y: 0, lastYaw: 0, lastPitch: 0 });

  const fx = useRef({
    shot: 0,
    shotCooldown: 0,
    shotWeapon: "pistol" as Weapon,
    ammo: props.me.ammo,
    targets: [] as { id: number; x: number; y: number; r: number }[],
    playerTargets: [] as PlayerTarget[],
    targetFlash: {} as Record<string, number>,
    floats: [] as FloatNum[],
    shells: [] as Shell[],
    smokes: [] as Smoke[],
    tracers: [] as Tracer[],
  });
  const seenHitId = useRef("");
  useEffect(() => { fx.current.ammo = props.me.ammo; }, [props.me]);
  useEffect(() => { saveSettings(settings); }, [settings]);

  // Spawn one floating raw signed number (+5, +20, -30, -60) per unique hit event id.
  useEffect(() => {
    const h = props.lastHit;
    if (!h || h.id === seenHitId.current) return;
    seenHitId.current = h.id;
    const now = performance.now();
    fx.current.targetFlash[h.target_id] = now + 260;

    if (h.shooter_id === props.me.id) {
      const c = canvas.current;
      const cx = (c?.clientWidth ?? window.innerWidth) / 2;
      const cy = (c?.clientHeight ?? window.innerHeight) / 2;
      const pt = fx.current.playerTargets.find(t => t.id === h.target_id);
      const sx = pt ? pt.x : cx;
      const sy = pt ? (h.zone === "head" ? pt.headY - pt.headR : pt.bodyY - 12) : cy - 26;
      const sign = h.points_delta >= 0 ? "+" : "";
      fx.current.floats.push({
        x: sx + (Math.random() - 0.5) * 16,
        y: sy,
        text: `${sign}${h.points_delta}`,
        color: h.points_delta >= 0 ? "#34d399" : "#f43f5e",
        born: now,
        dur: 900,
      });
    }
  }, [props.lastHit, props.me.id]);

  const stopAutoFire = () => {
    if (holdTimer.current !== null) {
      window.clearInterval(holdTimer.current);
      holdTimer.current = null;
    }
  };
  useEffect(() => stopAutoFire, []);
  useEffect(() => { if (!props.me.hp || settingsOpen || editing) { stopAutoFire(); if (!props.me.hp) setAds(false); } }, [props.me.hp, settingsOpen, editing]);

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

      // Smooth ADS zoom transition for both video feed and AR projection.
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

      // Update gentle weapon sway from aim velocity + breathing bob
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
      fx.current.targets = [];
      fx.current.playerTargets = [];
      let near: { dy: number; label: string } | null = null;
      for (const d of state.drones) {
        const dy = wrap(d.yaw + 12 * Math.sin(t * 0.8 + d.ph) - a.yaw);
        const dp = d.pitch + 6 * Math.sin(t * 1.3 + d.ph) - a.pitch;
        if (!near || Math.abs(dy) < Math.abs(near.dy)) near = { dy, label: "DRONE" };
        if (Math.abs(dy) > 65 || Math.abs(dp) > 65) continue;
        const x = cx + Math.tan(dy * rad) * f, y = cy - Math.tan(dp * rad) * f;
        const r = Math.max(30, Math.min(w, h) * 0.09) * z;
        fx.current.targets.push({ id: d.id, x, y, r });
        g.strokeStyle = d.hp > 1 ? "#fbbf24" : "#e879f9"; g.shadowColor = g.strokeStyle; g.shadowBlur = 16; g.lineWidth = 3;
        g.beginPath(); g.ellipse(x, y, r, r * 0.45, 0, 0, 7); g.stroke();
        g.beginPath(); g.arc(x, y, r * 0.25, 0, 7); g.stroke();
        line(x - r, y - r * 0.55, x - r * 0.5, y - r * 0.25); line(x + r, y - r * 0.55, x + r * 0.5, y - r * 0.25);
        g.shadowBlur = 0;
      }

      if (state.mode === "pvp") {
        for (const pl of state.players) {
          if (pl.id === me.id || !pl.online || pl.hp <= 0) continue;
          const baseYaw = pl.yaw ?? 0;
          const basePitch = pl.pitch ?? 0;
          const ph = pl.ph ?? 0;
          const dy = wrap(baseYaw + 10 * Math.sin(t * 0.55 + ph) - a.yaw);
          const dp = basePitch + 3 * Math.sin(t * 0.9 + ph) - a.pitch;
          if (!near || Math.abs(dy) < Math.abs(near.dy)) near = { dy, label: pl.name.toUpperCase() };
          if (Math.abs(dy) > 65 || Math.abs(dp) > 65) continue;
          const x = cx + Math.tan(dy * rad) * f;
          const bodyY = cy - Math.tan(dp * rad) * f;
          const unit = Math.max(26, Math.min(w, h) * 0.085) * z;
          const bodyW = unit * 0.95;
          const bodyH = unit * 1.45;
          const headR = unit * 0.34;
          const headY = bodyY - bodyH * 0.5 - headR * 0.85;
          fx.current.playerTargets.push({ id: pl.id, x, bodyY, bodyW, bodyH, headY, headR, shield: pl.shield });

          const col = HEX[pl.color];
          const isLocked = lockedTargetRef.current?.id === pl.id;
          const flashed = (fx.current.targetFlash[pl.id] ?? 0) > now;
          g.save();
          g.strokeStyle = flashed ? "#f43f5e" : pl.shield ? "#38bdf8" : col;
          g.fillStyle = flashed ? "rgba(244,63,94,0.45)" : isLocked ? "rgba(15,23,42,0.52)" : "rgba(2,6,23,0.42)";
          g.shadowColor = g.strokeStyle;
          g.shadowBlur = flashed ? 22 : isLocked ? 18 : 12;
          g.lineWidth = isLocked ? 3.5 : 2.5;
          // Body hitbox
          g.beginPath();
          g.roundRect(x - bodyW / 2, bodyY - bodyH / 2, bodyW, bodyH, unit * 0.22);
          g.fill();
          g.stroke();
          // Head hitbox
          g.beginPath();
          g.arc(x, headY, headR, 0, Math.PI * 2);
          g.fill();
          g.stroke();
          g.shadowBlur = 0;

          // Label + HP bar above head
          const barW = bodyW * 1.15;
          const barY = headY - headR - 14;
          g.fillStyle = "rgba(15,23,42,0.8)";
          g.fillRect(x - barW / 2, barY, barW, 5);
          g.fillStyle = pl.shield ? "#38bdf8" : col;
          g.fillRect(x - barW / 2, barY, barW * Math.max(0, Math.min(1, pl.hp / 100)), 5);
          g.fillStyle = "#f8fafc";
          g.font = "bold 12px system-ui";
          g.textAlign = "center";
          g.fillText(`${pl.name}${pl.shield ? " [SHD]" : ""}`, x, barY - 4);
          g.restore();
        }
      }

      const hasVisible = fx.current.targets.length > 0 || fx.current.playerTargets.length > 0;
      if (near && !hasVisible) {
        g.fillStyle = "#fbbf24"; g.font = "bold 16px system-ui"; g.textAlign = "center";
        g.fillText(near.dy < 0 ? `◀ ${near.label}` : `${near.label} ▶`, near.dy < 0 ? 72 : w - 72, cy);
      }

      // Periodically update local reticle zone indicator (projected hitbox first, vision fallback).
      if (state.mode === "pvp" && now - lastZoneCheck.current > 120) {
        lastZoneCheck.current = now;
        let nextZone: HitZone | null = null;
        for (const pt of fx.current.playerTargets) {
          if (Math.hypot(cx - pt.x, cy - pt.headY) <= pt.headR) { nextZone = "head"; break; }
          if (Math.abs(cx - pt.x) <= pt.bodyW / 2 && Math.abs(cy - pt.bodyY) <= pt.bodyH / 2) { nextZone = "body"; break; }
        }
        if (!nextZone && video.current) {
          nextZone = sampleZone(video.current, off.current, me.color, zoomCur.current);
        }
        const resolved: HitZone = nextZone ?? "body";
        if (resolved !== zoneRef.current) {
          zoneRef.current = resolved;
          setReticleZone(resolved);
        }
      }

      // Bullet tracers & sniper vapor trails (replaces old sci-fi lasers!)
      for (let i = fx.current.tracers.length - 1; i >= 0; i--) {
        const tr = fx.current.tracers[i];
        tr.life -= dt;
        if (tr.life <= 0) { fx.current.tracers.splice(i, 1); continue; }
        const alpha = tr.life / tr.maxLife;
        if (tr.sniper) {
          // Lingering supersonic white vapor trail
          g.strokeStyle = `rgba(226,232,240,${0.48 * alpha})`;
          g.lineWidth = 4.5 * alpha + 1;
          line(tr.x1, tr.y1, tr.x2, tr.y2);
          // Bright golden core streak
          if (alpha > 0.65) {
            g.strokeStyle = `rgba(254,240,138,${(alpha - 0.65) / 0.35})`;
            g.lineWidth = 2.5;
            line(tr.x1, tr.y1, tr.x2, tr.y2);
          }
        } else {
          // Crisp fast ballistic pistol tracer streak
          g.strokeStyle = `rgba(253,224,71,${alpha * 0.9})`;
          g.lineWidth = 2.4 * alpha;
          line(tr.x1, tr.y1, tr.x2, tr.y2);
          g.strokeStyle = `rgba(255,255,255,${alpha})`;
          g.lineWidth = 1;
          line(tr.x1, tr.y1, tr.x2, tr.y2);
        }
      }

      // Smoke puffs rising from barrel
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

      // Brass shell casings ejecting with spin & gravity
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

      const adsAmt = Math.max(0, Math.min(1, (z - 1) / (stats.adsZoom - 1)));
      const sniperScoped = wep === "sniper" && adsAmt > 0.35;

      // First-person weapon model (hidden while looking through sniper lens)
      if (!sniperScoped) {
        const boltProg =
          wep === "sniper" && fx.current.shotWeapon === "sniper" && age > 350 && age < 860
            ? Math.max(0, Math.min(1, (age - 350) / 510))
            : 0;
        const gunKick = fx.current.shotWeapon === wep ? kick : 0;
        const anchor =
          wep === "sniper"
            ? drawSniper(g, w, h, gunKick, boltProg, sw.x + bobX, sw.y + bobY)
            : drawPistol(g, w, h, gunKick, adsAmt, sw.x + bobX, sw.y + bobY);
        anchorRef.current = anchor;

        // Muzzle flash burst right at the barrel tip!
        if (age < 75 && fx.current.shotWeapon === wep) {
          const fa = 1 - age / 75;
          const fr = shotStats.flashSize * (0.7 + fa * 0.6);
          const { mx, my } = anchor;
          g.save();
          g.translate(mx, my);
          g.rotate((now * 0.05) % Math.PI);
          const fg = g.createRadialGradient(0, 0, 2, 0, 0, fr);
          fg.addColorStop(0, `rgba(255,255,255,${fa})`);
          fg.addColorStop(0.35, `rgba(253,224,71,${fa * 0.9})`);
          fg.addColorStop(0.7, `rgba(249,115,22,${fa * 0.55})`);
          fg.addColorStop(1, "rgba(249,115,22,0)");
          g.fillStyle = fg;
          g.beginPath();
          g.arc(0, 0, fr, 0, Math.PI * 2);
          g.fill();
          // Jagged muzzle flare spikes
          g.fillStyle = `rgba(254,249,195,${fa * 0.9})`;
          for (let i = 0; i < 6; i++) {
            g.rotate(Math.PI / 3);
            g.beginPath();
            g.moveTo(0, -4);
            g.lineTo(fr * (0.65 + (i % 2) * 0.35), 0);
            g.lineTo(0, 4);
            g.closePath();
            g.fill();
          }
          g.restore();
        }
      } else {
        anchorRef.current = { mx: cx, my: h * 0.88, sx: cx + 40, sy: h * 0.8 };
      }

      // Scope overlay for Sniper ADS, subtle vignette ring for Pistol ADS
      if (sniperScoped) {
        drawSniperScope(g, w, h, adsAmt);
      } else {
        if (adsAmt > 0.05) {
          const sr = Math.min(w, h) * 0.38;
          const grad = g.createRadialGradient(cx, cy, sr * 0.85, cx, cy, Math.max(w, h) * 0.72);
          grad.addColorStop(0, "rgba(2,6,23,0)");
          grad.addColorStop(1, `rgba(2,6,23,${0.48 * adsAmt})`);
          g.fillStyle = grad; g.fillRect(-10, -10, w + 20, h + 20);
        }

        // Crosshair (custom style, color, and tightens during ADS)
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

      // Hit marker
      if (now - events.current.hit < 200) {
        g.strokeStyle = "#f43f5e"; g.lineWidth = 3.5;
        line(cx - 18, cy - 18, cx - 7, cy - 7); line(cx + 18, cy - 18, cx + 7, cy - 7);
        line(cx - 18, cy + 18, cx - 7, cy + 7); line(cx + 18, cy + 18, cx + 7, cy + 7);
      }

      // Floating raw signed score numbers (+5, +20, -30, -60) — unboxed, no pill/badge.
      for (let i = fx.current.floats.length - 1; i >= 0; i--) {
        const fn = fx.current.floats[i];
        const elapsed = now - fn.born;
        if (elapsed >= fn.dur) {
          fx.current.floats.splice(i, 1);
          continue;
        }
        const p = elapsed / fn.dur;
        const yOff = p * 54;
        const alpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
        g.save();
        g.globalAlpha = Math.max(0, alpha);
        g.font = "900 28px system-ui, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillStyle = fn.color;
        g.shadowColor = "rgba(0,0,0,0.8)";
        g.shadowBlur = 6;
        g.shadowOffsetY = 2;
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
    if (w === weaponRef.current) return;
    setWeapon(w);
    sfx.switchWeapon();
  };

  const cycleTarget = () => {
    const { state, me } = live.current;
    const alive = state.players.filter(p => p.id !== me.id && p.online && p.hp > 0);
    const list = alive.length ? alive : state.players.filter(p => p.id !== me.id);
    if (!list.length) return;
    const idx = list.findIndex(p => p.id === lockedTargetRef.current?.id);
    const next = list[(idx + 1) % list.length];
    setLockedId(next.id);
  };

  const reload = () => {
    const { me, send, state } = live.current;
    if (state.state !== "PLAYING" || me.reloading || fx.current.ammo >= 12) return;
    sfx.reload(weaponRef.current); send({ type: "reload", weapon: weaponRef.current });
  };

  const fire = () => {
    const { me, send, state } = live.current, now = performance.now();
    const wep = weaponRef.current;
    const stats = WEAPON_STATS[wep];
    if (modalRef.current || state.state !== "PLAYING" || !me.hp || me.reloading) return;
    if (now - fx.current.shot < fx.current.shotCooldown) return;
    if (fx.current.ammo <= 0) { sfx.empty(); return reload(); }
    fx.current.ammo--;
    fx.current.shot = now;
    fx.current.shotCooldown = stats.cooldown;
    fx.current.shotWeapon = wep;

    // Realistic gunshot audio + haptic kick
    if (wep === "sniper") sfx.sniper();
    else sfx.pistol();
    navigator.vibrate?.(wep === "sniper" ? 85 : 35);

    // Spawn bullet tracer, smoke puffs, and brass shell casing
    const cx = canvas.current!.clientWidth / 2;
    const cy = canvas.current!.clientHeight / 2;
    const { mx, my, sx, sy } = anchorRef.current;
    fx.current.tracers.push({
      x1: mx, y1: my, x2: cx, y2: cy,
      life: wep === "sniper" ? 0.38 : 0.085,
      maxLife: wep === "sniper" ? 0.38 : 0.085,
      sniper: wep === "sniper",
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
    const shellDelay = wep === "sniper" ? 420 : 0;
    const spawnShell = () => {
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
    if (shellDelay) window.setTimeout(spawnShell, shellDelay);
    else spawnShell();

    if (state.mode === "coop") {
      send({ type: "fire", weapon: wep });
      const d = fx.current.targets.find(d => Math.abs(d.x - cx) < d.r && Math.abs(d.y - cy) < d.r * 0.7);
      if (d) send({ type: "drone_kill", drone: d.id });
    } else {
      let targetId: string | undefined;
      let zone: HitZone = zoneRef.current;
      // 1) Direct reticle hit on a projected opponent hitbox
      for (const pt of fx.current.playerTargets) {
        if (Math.hypot(cx - pt.x, cy - pt.headY) <= pt.headR) {
          targetId = pt.id;
          zone = "head";
          break;
        }
        if (Math.abs(cx - pt.x) <= pt.bodyW / 2 && Math.abs(cy - pt.bodyY) <= pt.bodyH / 2) {
          targetId = pt.id;
          zone = "body";
          break;
        }
      }
      // 2) Lock-on fallback from room players (never invent player_id from camera vision)
      if (!targetId && lockedTargetRef.current) {
        targetId = lockedTargetRef.current.id;
        const visionZone = video.current ? sampleZone(video.current, off.current, me.color, zoomCur.current) : null;
        if (visionZone) zone = visionZone;
      }
      send({ type: "fire", weapon: wep, ...(targetId ? { target_id: targetId, zone } : {}) });
      if (targetId) {
        send({ type: "hit_claim", target_id: targetId, weapon: wep, zone });
      }
    }
  };

  const handleFireDown = () => {
    fire();
    stopAutoFire();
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
        if (e.code === "Escape") { setSettingsOpen(false); setEditing(false); }
        return;
      }
      if (e.code === "Space") { e.preventDefault(); fire(); }
      if (e.code === "KeyR") reload();
      if (e.code === "Digit1") selectWeapon("pistol");
      if (e.code === "Digit2") selectWeapon("sniper");
      if (e.code === "KeyQ") selectWeapon(weaponRef.current === "pistol" ? "sniper" : "pistol");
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
  }, []);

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

  const lastHitSummary = (() => {
    const h = props.lastHit;
    if (!h) return null;
    const tName = props.state.players.find(pl => pl.id === h.target_id)?.name ?? "Player";
    const sign = h.points_delta >= 0 ? "+" : "";
    return `${tName} -${h.damage} HP • ${sign}${h.points_delta}`;
  })();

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
        className={`absolute inset-0 h-full w-full origin-center object-cover ${hasCam ? "" : "hidden"}`}
      />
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
        lockedTarget={lockedTarget}
        targetCount={fallbackCandidates.length}
        reticleZone={reticleZone}
        lastHitSummary={lastHitSummary}
        settings={settings}
        onSelectWeapon={selectWeapon}
        onCycleTarget={cycleTarget}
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
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          camera={hasCam}
          gyroOn={props.aim.current.gyro}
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
      {!props.me.hp && !settingsOpen && (
        <div className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-4xl font-black text-rose-400 [text-shadow:0_4px_24px_rgba(0,0,0,0.85)]">
          Down! Respawning…
        </div>
      )}
    </div>
  );
}
