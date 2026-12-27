import { Weapon } from "./types";

export const WEAPON_STATS: Record<
  Weapon,
  {
    label: string;
    cooldown: number;
    reloadMs: number;
    adsZoom: number;
    shake: number;
    flashSize: number;
    bodyScore: number;
    headScore: number;
    bodyDamage: number;
    headDamage: number;
  }
> = {
  pistol: {
    label: "PISTOL",
    cooldown: 250,
    reloadMs: 1200,
    adsZoom: 1.5,
    shake: 6.5,
    flashSize: 52,
    bodyScore: 5,
    headScore: -30,
    bodyDamage: 20,
    headDamage: 40,
  },
  sniper: {
    label: "SNIPER",
    cooldown: 2000,
    reloadMs: 5000,
    adsZoom: 3.0,
    shake: 14,
    flashSize: 88,
    bodyScore: 20,
    headScore: -60,
    bodyDamage: 45,
    headDamage: 80,
  },
};

export interface GunAnchor {
  mx: number; // muzzle tip X (world canvas coords)
  my: number; // muzzle tip Y
  sx: number; // shell ejection port X
  sy: number; // shell ejection port Y
}

// Preloaded photorealistic transparent FPS weapon viewmodel sprites.
const pistolImg = new Image();
pistolImg.src = "/weapons/pistol.png";
const sniperImg = new Image();
sniperImg.src = "/weapons/sniper.png";

// Draws the photorealistic M9 tactical pistol viewmodel with recoil kick & ADS raise.
export function drawPistol(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  kick: number, // 0..1 recoil kick
  adsAmt: number, // 0..1 ADS transition
  swayX: number,
  swayY: number
): GunAnchor {
  if (!pistolImg.complete || !pistolImg.naturalWidth) {
    return { mx: w * 0.56, my: h * 0.62, sx: w * 0.62, sy: h * 0.68 };
  }

  const iw = pistolImg.naturalWidth; // 621
  const ih = pistolImg.naturalHeight; // 411
  const aspect = ih / iw;

  // Responsive FPS sizing: looks bold on both mobile portrait & desktop landscape.
  const isPortrait = h > w;
  const dw = Math.min(w * (isPortrait ? 0.72 : 0.42), h * 0.78);
  const dh = dw * aspect;

  // Anchor bottom-right corner slightly off-screen so sleeve never floats mid-air.
  const x = w - dw * (0.86 + adsAmt * 0.24) + swayX + kick * 10;
  const y = h - dh * (0.88 + adsAmt * 0.14) + swayY + kick * 18;

  // Pivot around the wrist/grip area so recoil pitches the muzzle upward realistically.
  const px = x + dw * 0.68;
  const py = y + dh * 0.78;

  g.save();
  g.translate(px, py);
  g.rotate(-kick * 0.15 + adsAmt * 0.03);
  g.scale(1 + adsAmt * 0.08, 1 + adsAmt * 0.08);
  g.translate(-px, -py);

  g.shadowColor = "rgba(0,0,0,0.5)";
  g.shadowBlur = 18;
  g.drawImage(pistolImg, x, y, dw, dh);
  g.shadowBlur = 0;

  // Warm barrel light bounce when firing
  if (kick > 0.45) {
    const glow = (kick - 0.45) / 0.55;
    const gx = x + dw * 0.06;
    const gy = y + dh * 0.12;
    const grad = g.createRadialGradient(gx, gy, 2, gx, gy, dw * 0.35);
    grad.addColorStop(0, `rgba(255,190,85,${glow * 0.32})`);
    grad.addColorStop(1, "rgba(255,140,40,0)");
    g.fillStyle = grad;
    g.fillRect(x, y, dw, dh);
  }

  const m = g.getTransform();
  g.restore();

  const mxPt = new DOMPoint(x + dw * 0.025, y + dh * 0.075).matrixTransform(m);
  const sxPt = new DOMPoint(x + dw * 0.25, y + dh * 0.14).matrixTransform(m);
  return { mx: mxPt.x, my: mxPt.y, sx: sxPt.x, sy: sxPt.y };
}

// Draws the photorealistic MK14 scoped sniper rifle viewmodel with recoil & bolt jolt.
export function drawSniper(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  kick: number, // 0..1 recoil kick
  boltProg: number, // 0..1 bolt cycle progress
  swayX: number,
  swayY: number
): GunAnchor {
  if (!sniperImg.complete || !sniperImg.naturalWidth) {
    return { mx: w * 0.42, my: h * 0.58, sx: w * 0.58, sy: h * 0.65 };
  }

  const iw = sniperImg.naturalWidth; // 960
  const ih = sniperImg.naturalHeight; // 454
  const aspect = ih / iw;

  const isPortrait = h > w;
  const dw = Math.min(w * (isPortrait ? 1.05 : 0.64), h * 1.18);
  const dh = dw * aspect;

  // Bolt cycle subtle mechanical jolt
  const boltJolt = Math.sin(boltProg * Math.PI) * 10;

  // Anchor slightly past bottom-right so stock & camo sleeve run seamlessly off-screen.
  const x = w - dw * 0.90 + swayX + kick * 24 + boltJolt * 0.5;
  const y = h - dh * 0.86 + swayY + kick * 22 + boltJolt;

  const px = x + dw * 0.72;
  const py = y + dh * 0.78;

  g.save();
  g.translate(px, py);
  g.rotate(-kick * 0.09 + Math.sin(boltProg * Math.PI) * 0.025);
  g.translate(-px, -py);

  g.shadowColor = "rgba(0,0,0,0.55)";
  g.shadowBlur = 22;
  g.drawImage(sniperImg, x, y, dw, dh);
  g.shadowBlur = 0;

  if (kick > 0.45) {
    const glow = (kick - 0.45) / 0.55;
    const gx = x + dw * 0.09;
    const gy = y + dh * 0.24;
    const grad = g.createRadialGradient(gx, gy, 4, gx, gy, dw * 0.34);
    grad.addColorStop(0, `rgba(255,205,100,${glow * 0.36})`);
    grad.addColorStop(1, "rgba(255,140,40,0)");
    g.fillStyle = grad;
    g.fillRect(x, y, dw, dh);
  }

  const m = g.getTransform();
  g.restore();

  const mxPt = new DOMPoint(x + dw * 0.068, y + dh * 0.215).matrixTransform(m);
  const sxPt = new DOMPoint(x + dw * 0.47, y + dh * 0.30).matrixTransform(m);
  return { mx: mxPt.x, my: mxPt.y, sx: sxPt.x, sy: sxPt.y };
}

// Draws the crisp circular mil-dot tactical Sniper Scope lens when scoped in (ADS).
export function drawSniperScope(g: CanvasRenderingContext2D, w: number, h: number, amt: number) {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.43;

  g.save();
  g.globalAlpha = Math.min(1, amt * 1.15);

  // Dark opaque scope housing outside lens
  g.fillStyle = "rgba(2,6,23,0.96)";
  g.beginPath();
  g.rect(-12, -12, w + 24, h + 24);
  g.arc(cx, cy, r, 0, Math.PI * 2, true);
  g.fill("evenodd");

  // Inner edge shadow inside lens
  const edgeGrad = g.createRadialGradient(cx, cy, r * 0.78, cx, cy, r);
  edgeGrad.addColorStop(0, "rgba(0,0,0,0)");
  edgeGrad.addColorStop(1, "rgba(0,0,0,0.78)");
  g.fillStyle = edgeGrad;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fill();

  // Scope outer metallic ring
  g.strokeStyle = "#1e293b";
  g.lineWidth = 12;
  g.beginPath();
  g.arc(cx, cy, r + 5, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = "rgba(148,163,184,0.35)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.stroke();

  // Fine crosshair lines across lens
  g.strokeStyle = "rgba(15,23,42,0.9)";
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(cx - r, cy); g.lineTo(cx + r, cy);
  g.moveTo(cx, cy - r); g.lineTo(cx, cy + r);
  g.stroke();

  // Bold outer stadia bars
  g.strokeStyle = "#020617";
  g.lineWidth = 4.5;
  g.beginPath();
  g.moveTo(cx - r, cy); g.lineTo(cx - r * 0.44, cy);
  g.moveTo(cx + r * 0.44, cy); g.lineTo(cx + r, cy);
  g.moveTo(cx, cy + r * 0.44); g.lineTo(cx, cy + r);
  g.stroke();

  // Mil-dot hash marks for rangefinding
  g.strokeStyle = "rgba(15,23,42,0.92)";
  g.fillStyle = "rgba(15,23,42,0.95)";
  g.lineWidth = 1.6;
  const step = r * 0.1;
  for (let i = 1; i <= 4; i++) {
    const d = step * i;
    const tick = i % 2 === 0 ? 5 : 3;
    g.beginPath();
    g.moveTo(cx - d, cy - tick); g.lineTo(cx - d, cy + tick);
    g.moveTo(cx + d, cy - tick); g.lineTo(cx + d, cy + tick);
    g.moveTo(cx - tick, cy + d); g.lineTo(cx + tick, cy + d);
    g.moveTo(cx - tick, cy - d); g.lineTo(cx + tick, cy - d);
    g.stroke();
  }

  // Crisp illuminated red center dot
  g.fillStyle = "#f43f5e";
  g.shadowColor = "#f43f5e";
  g.shadowBlur = 8;
  g.beginPath();
  g.arc(cx, cy, 2.8, 0, Math.PI * 2);
  g.fill();
  g.shadowBlur = 0;

  // Lens readout
  g.fillStyle = "rgba(34,211,238,0.85)";
  g.font = "bold 11px monospace";
  g.textAlign = "center";
  g.fillText("3.0×  MIL-DOT", cx, cy + r * 0.72);

  g.restore();
}
