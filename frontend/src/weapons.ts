import { Weapon } from "./types";

export interface WeaponSpec {
  id: Weapon;
  label: string;
  description: string;
  price: number;
  cooldown: number;
  reloadMs: number;
  adsZoom: number;
  shake: number;
  flashSize: number;
  bodyScore: number;
  headScore: number;
  bodyDamage: number;
  headDamage: number;
  // Drop custom PNG / MP3 assets here later without changing UI or combat logic.
  imageUrl: string | null;
  adsImageUrl?: string | null;
  fireSoundUrl: string | null;
  reloadSoundUrl: string | null;
}

export const WEAPON_ORDER: Weapon[] = ["pistol", "rifle", "sniper", "burst", "plasma"];

export const WEAPON_STATS: Record<Weapon, WeaponSpec> = {
  pistol: {
    id: "pistol",
    label: "PISTOL",
    description: "Fast semi-auto sidearm",
    price: 0,
    cooldown: 250,
    reloadMs: 1200,
    adsZoom: 1.75,
    shake: 6.5,
    flashSize: 52,
    bodyScore: 5,
    headScore: -30,
    bodyDamage: 20,
    headDamage: 40,
    imageUrl: "/weapons/pistol.png",
    fireSoundUrl: "/sfx/pistol-shot.mp3",
    reloadSoundUrl: "/sfx/pistol-reload.mp3",
  },
  rifle: {
    id: "rifle",
    label: "RIFLE",
    description: "Tactical carbine with ACOG zoom",
    price: 180,
    cooldown: 160,
    reloadMs: 2200,
    adsZoom: 2.2,
    shake: 8.5,
    flashSize: 66,
    bodyScore: 10,
    headScore: -35,
    bodyDamage: 24,
    headDamage: 48,
    imageUrl: "/weapons/rifle-normal.png",
    adsImageUrl: "/weapons/rifle-scope.jpg",
    fireSoundUrl: "/sfx/rifle-fire.mp3",
    reloadSoundUrl: "/sfx/rifle-reload.mp3",
  },
  sniper: {
    id: "sniper",
    label: "SNIPER",
    description: "High-impact 3.0× bolt rifle",
    price: 120,
    cooldown: 1000,
    reloadMs: 5000,
    adsZoom: 3.0,
    shake: 14,
    flashSize: 88,
    bodyScore: 20,
    headScore: -60,
    bodyDamage: 45,
    headDamage: 80,
    imageUrl: "/weapons/sniper.png",
    fireSoundUrl: "/sfx/sniper-shot.mp3",
    reloadSoundUrl: "/sfx/sniper-reload.mp3",
  },
  burst: {
    id: "burst",
    label: "BURST RIFLE",
    description: "Balanced tactical carbine",
    price: 250,
    cooldown: 320,
    reloadMs: 1800,
    adsZoom: 1.85,
    shake: 8,
    flashSize: 64,
    bodyScore: 10,
    headScore: -35,
    bodyDamage: 25,
    headDamage: 50,
    imageUrl: null,
    fireSoundUrl: null,
    reloadSoundUrl: null,
  },
  plasma: {
    id: "plasma",
    label: "PLASMA BLASTER",
    description: "Heavy energy prototype",
    price: 400,
    cooldown: 550,
    reloadMs: 2200,
    adsZoom: 2.0,
    shake: 10,
    flashSize: 72,
    bodyScore: 15,
    headScore: -45,
    bodyDamage: 35,
    headDamage: 65,
    imageUrl: null,
    fireSoundUrl: null,
    reloadSoundUrl: null,
  },
};

export interface GunAnchor {
  mx: number; // muzzle tip X (world canvas coords)
  my: number; // muzzle tip Y
  sx: number; // shell ejection port X
  sy: number; // shell ejection port Y
}

// Preload sprite images for weapons that define imageUrl / adsImageUrl.
const imgCache: Partial<Record<Weapon, HTMLImageElement>> = {};
const adsImgCache: Partial<Record<Weapon, HTMLImageElement>> = {};
for (const id of WEAPON_ORDER) {
  const url = WEAPON_STATS[id].imageUrl;
  if (url) {
    const img = new Image();
    img.src = url;
    imgCache[id] = img;
  }
  const adsUrl = WEAPON_STATS[id].adsImageUrl;
  if (adsUrl) {
    const img = new Image();
    img.src = adsUrl;
    adsImgCache[id] = img;
  }
}

function drawCoverImage(
  g: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  ox = 0,
  oy = 0,
  scale = 1
) {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  if (!iw || !ih) return;
  const base = Math.max(w / iw, h / ih) * scale;
  const dw = iw * base;
  const dh = ih * base;
  g.drawImage(img, (w - dw) / 2 + ox, (h - dh) / 2 + oy, dw, dh);
}

// Draws the Rifle normal transparent PNG viewmodel with recoil kick and sway.
export function drawRifle(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  kick: number,
  swayX = 0,
  swayY = 0
): GunAnchor {
  const img = imgCache.rifle;
  if (img && img.complete && img.naturalWidth > 0) {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = Math.max(w / iw, h / ih) * (1.0 + kick * 0.025);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (w - dw) / 2 + swayX * 0.55;
    const dy = h - dh + swayY * 0.45 + kick * 12;
    g.save();
    g.shadowColor = "rgba(0,0,0,0.45)";
    g.shadowBlur = 16;
    g.drawImage(img, dx, dy, dw, dh);
    g.restore();
    return {
      mx: dx + dw * 0.345,
      my: dy + dh * 0.47,
      sx: dx + dw * 0.62,
      sy: dy + dh * 0.58,
    };
  }
  return drawFallbackWeapon(g, w, h, "burst", kick, 0, swayX, swayY);
}

// Draws the Rifle zoom/ADS ACOG scope image.
export function drawRifleScope(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  adsAmt: number,
  kick = 0
) {
  const img = adsImgCache.rifle;
  if (img && img.complete && img.naturalWidth > 0) {
    g.save();
    g.globalAlpha = Math.max(0, Math.min(1, adsAmt));
    drawCoverImage(g, img, w, h, 0, kick * 8, 1.02 + kick * 0.02);
    g.restore();
  }
}

// Draws the photorealistic M9 tactical pistol viewmodel with recoil kick & ADS raise.
export function drawPistol(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  kick: number,
  adsAmt: number,
  swayX: number,
  swayY: number
): GunAnchor {
  const pistolImg = imgCache.pistol;
  if (!pistolImg || !pistolImg.complete || !pistolImg.naturalWidth) {
    return { mx: w * 0.56, my: h * 0.62, sx: w * 0.62, sy: h * 0.68 };
  }

  const aspect = pistolImg.naturalHeight / pistolImg.naturalWidth;
  const isPortrait = h > w;
  const dw = Math.min(w * (isPortrait ? 0.72 : 0.42), h * 0.78);
  const dh = dw * aspect;

  const x = w - dw * (0.86 + adsAmt * 0.24) + swayX + kick * 10;
  const y = h - dh * (0.88 + adsAmt * 0.14) + swayY + kick * 18;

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

// Centered straight-down iron-sight pistol ADS view (matches classic FPS two-handed ADS aim).
export function drawPistolADS(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  kick: number,
  adsAmt: number,
  swayX: number,
  swayY: number
): GunAnchor {
  const cx = w / 2 + swayX * 0.45;
  const cy = h / 2 + swayY * 0.45;
  const s = Math.max(0.8, Math.min(1.35, Math.min(w, h) / 480));
  const rise = (1 - adsAmt) * 90;
  const recoilY = kick * 24 * s;
  const recoilRot = (Math.random() - 0.5) * kick * 0.02;

  g.save();
  g.translate(cx, cy + rise + recoilY);
  g.scale(s, s);
  g.rotate(recoilRot);

  // Two-handed tactical grip entering symmetrically from the bottom center
  // Left support hand
  const lHand = g.createLinearGradient(-115, 195, -25, 45);
  lHand.addColorStop(0, "#3b2314");
  lHand.addColorStop(0.55, "#6b422a");
  lHand.addColorStop(1, "#8d5b3e");
  g.fillStyle = lHand;
  g.beginPath();
  g.moveTo(-128, 280);
  g.quadraticCurveTo(-92, 130, -52, 62);
  g.quadraticCurveTo(-36, 38, -20, 48);
  g.lineTo(-18, 128);
  g.lineTo(-42, 280);
  g.closePath();
  g.fill();

  // Right shooting hand
  const rHand = g.createLinearGradient(115, 195, 18, 45);
  rHand.addColorStop(0, "#2f1b10");
  rHand.addColorStop(0.5, "#633b24");
  rHand.addColorStop(1, "#8a583b");
  g.fillStyle = rHand;
  g.beginPath();
  g.moveTo(118, 280);
  g.quadraticCurveTo(88, 138, 48, 66);
  g.quadraticCurveTo(28, 40, 12, 54);
  g.lineTo(14, 134);
  g.lineTo(36, 280);
  g.closePath();
  g.fill();

  // Wrapped left thumb resting high along the frame
  g.fillStyle = "#7c4e33";
  g.beginPath();
  g.ellipse(-34, 62, 13, 24, 0.25, 0, Math.PI * 2);
  g.fill();

  // Pistol frame / lower grip shadow
  g.fillStyle = "#090d16";
  g.beginPath();
  g.roundRect(-24, 48, 48, 64, 10);
  g.fill();

  // Back of gunmetal slide (exact straight-down perspective)
  const slideY = -2 + kick * 12;
  const slideGrad = g.createLinearGradient(-24, slideY, 24, slideY);
  slideGrad.addColorStop(0, "#0b1120");
  slideGrad.addColorStop(0.25, "#334155");
  slideGrad.addColorStop(0.5, "#1e293b");
  slideGrad.addColorStop(0.75, "#334155");
  slideGrad.addColorStop(1, "#090d16");
  g.fillStyle = slideGrad;
  g.beginPath();
  g.moveTo(-22, slideY + 52);
  g.lineTo(-20, slideY + 8);
  g.quadraticCurveTo(0, slideY - 6, 20, slideY + 8);
  g.lineTo(22, slideY + 52);
  g.closePath();
  g.fill();

  // Top metallic slide edge highlight
  g.strokeStyle = "rgba(148,163,184,0.45)";
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(-18, slideY + 10);
  g.quadraticCurveTo(0, slideY - 2, 18, slideY + 10);
  g.stroke();

  // Backplate recess + subtle hammer spur
  g.fillStyle = "#020617";
  g.fillRect(-10, slideY + 18, 20, 26);
  g.strokeStyle = "#475569";
  g.lineWidth = 1.2;
  g.strokeRect(-10, slideY + 18, 20, 26);

  // Side serrations / safety wings
  g.fillStyle = "#111827";
  g.fillRect(-26, slideY + 18, 6, 22);
  g.fillRect(20, slideY + 18, 6, 22);

  // Rear iron sights (left & right posts creating crisp sight notch)
  g.fillStyle = "#020617";
  g.fillRect(-20, slideY - 4, 12, 12);
  g.fillRect(8, slideY - 4, 12, 12);

  // Rear night-sight dots
  g.fillStyle = "#e2e8f0";
  g.beginPath();
  g.arc(-14, slideY + 2, 2.0, 0, Math.PI * 2);
  g.arc(14, slideY + 2, 2.0, 0, Math.PI * 2);
  g.fill();

  // Front iron sight post centered dead-on the crosshair target
  g.fillStyle = "#020617";
  g.fillRect(-3, slideY - 6, 6, 11);
  g.fillStyle = "#a3e635";
  g.shadowColor = "#a3e635";
  g.shadowBlur = 8;
  g.beginPath();
  g.arc(0, slideY - 2, 2.1, 0, Math.PI * 2);
  g.fill();
  g.shadowBlur = 0;

  // Warm muzzle glow bouncing over the top of the slide on fire
  if (kick > 0.45) {
    const glow = (kick - 0.45) / 0.55;
    const grad = g.createRadialGradient(0, slideY - 12, 2, 0, slideY - 12, 68);
    grad.addColorStop(0, `rgba(255,220,120,${glow * 0.45})`);
    grad.addColorStop(1, "rgba(255,140,40,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, slideY - 12, 68, 0, Math.PI * 2);
    g.fill();
  }

  const m = g.getTransform();
  g.restore();

  const mxPt = new DOMPoint(0, slideY - 14).matrixTransform(m);
  const sxPt = new DOMPoint(28, slideY + 12).matrixTransform(m);
  return { mx: mxPt.x, my: mxPt.y, sx: sxPt.x, sy: sxPt.y };
}

// Draws the photorealistic MK14 scoped sniper rifle viewmodel with recoil & bolt jolt.
export function drawSniper(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  kick: number,
  boltProg: number,
  swayX: number,
  swayY: number
): GunAnchor {
  const sniperImg = imgCache.sniper;
  if (!sniperImg || !sniperImg.complete || !sniperImg.naturalWidth) {
    return { mx: w * 0.42, my: h * 0.58, sx: w * 0.58, sy: h * 0.65 };
  }

  const aspect = sniperImg.naturalHeight / sniperImg.naturalWidth;
  const isPortrait = h > w;
  const dw = Math.min(w * (isPortrait ? 1.05 : 0.64), h * 1.18);
  const dh = dw * aspect;

  const boltJolt = Math.sin(boltProg * Math.PI) * 10;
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

// Clean stylized fallback viewmodel for expandable weapons (burst / plasma) until custom PNGs are added.
export function drawFallbackWeapon(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  weapon: Weapon,
  kick: number,
  adsAmt: number,
  swayX: number,
  swayY: number
): GunAnchor {
  const custom = imgCache[weapon];
  if (custom && custom.complete && custom.naturalWidth) {
    const aspect = custom.naturalHeight / custom.naturalWidth;
    const dw = Math.min(w * 0.55, h * 0.9);
    const dh = dw * aspect;
    const x = w - dw * 0.88 + swayX + kick * 16;
    const y = h - dh * 0.88 + swayY + kick * 18;
    g.drawImage(custom, x, y, dw, dh);
    return { mx: x + dw * 0.08, my: y + dh * 0.22, sx: x + dw * 0.42, sy: y + dh * 0.3 };
  }

  const accent = weapon === "plasma" ? "#22d3ee" : "#fbbf24";
  const s = Math.max(0.75, Math.min(1.2, Math.min(w, h) / 600));
  const baseX = w * (0.68 - adsAmt * 0.14) + swayX + kick * 14;
  const baseY = h + 12 + swayY + kick * 20;

  g.save();
  g.translate(baseX, baseY);
  g.scale(s, s);
  g.rotate(-0.16 + adsAmt * 0.08 - kick * 0.1);

  g.fillStyle = "#0f172a";
  g.strokeStyle = "#475569";
  g.lineWidth = 2;
  g.fillRect(-26, -240, 52, 250);
  g.strokeRect(-26, -240, 52, 250);

  // Barrel shroud
  g.fillStyle = "#1e293b";
  g.fillRect(-14, -320, 28, 90);

  // Glowing accent strip / energy core
  g.fillStyle = accent;
  g.shadowColor = accent;
  g.shadowBlur = 12;
  g.fillRect(-5, -285, 10, 120);
  g.shadowBlur = 0;

  const m = g.getTransform();
  g.restore();

  const mxPt = new DOMPoint(0, -326).matrixTransform(m);
  const sxPt = new DOMPoint(26, -165).matrixTransform(m);
  return { mx: mxPt.x, my: mxPt.y, sx: sxPt.x, sy: sxPt.y };
}

// Draws the crisp circular mil-dot tactical Sniper Scope lens when scoped in (ADS).
export function drawSniperScope(g: CanvasRenderingContext2D, w: number, h: number, amt: number) {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.43;

  g.save();
  g.globalAlpha = Math.min(1, amt * 1.15);

  g.fillStyle = "rgba(2,6,23,0.96)";
  g.beginPath();
  g.rect(-12, -12, w + 24, h + 24);
  g.arc(cx, cy, r, 0, Math.PI * 2, true);
  g.fill("evenodd");

  const edgeGrad = g.createRadialGradient(cx, cy, r * 0.78, cx, cy, r);
  edgeGrad.addColorStop(0, "rgba(0,0,0,0)");
  edgeGrad.addColorStop(1, "rgba(0,0,0,0.78)");
  g.fillStyle = edgeGrad;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fill();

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

  g.strokeStyle = "rgba(15,23,42,0.9)";
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(cx - r, cy); g.lineTo(cx + r, cy);
  g.moveTo(cx, cy - r); g.lineTo(cx, cy + r);
  g.stroke();

  g.strokeStyle = "#020617";
  g.lineWidth = 4.5;
  g.beginPath();
  g.moveTo(cx - r, cy); g.lineTo(cx - r * 0.44, cy);
  g.moveTo(cx + r * 0.44, cy); g.lineTo(cx + r, cy);
  g.moveTo(cx, cy + r * 0.44); g.lineTo(cx, cy + r);
  g.stroke();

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

  g.fillStyle = "#f43f5e";
  g.shadowColor = "#f43f5e";
  g.shadowBlur = 8;
  g.beginPath();
  g.arc(cx, cy, 2.8, 0, Math.PI * 2);
  g.fill();
  g.shadowBlur = 0;

  g.fillStyle = "rgba(34,211,238,0.85)";
  g.font = "bold 11px monospace";
  g.textAlign = "center";
  g.fillText("3.0×  MIL-DOT", cx, cy + r * 0.72);

  g.restore();
}
