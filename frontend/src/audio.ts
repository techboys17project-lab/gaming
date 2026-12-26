let ctx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;
let dryBus: GainNode | null = null;
let wetBus: GainNode | null = null;

function makeSoftClipCurve(amount = 2.4): Float32Array<ArrayBuffer> {
  const n = 1024;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

function makeReverbIR(c: AudioContext, seconds = 1.15, decay = 2.8): AudioBuffer {
  const len = Math.floor(c.sampleRate * seconds);
  const ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // Early reflection bursts + smooth outdoor decay tail
      const early = i < c.sampleRate * 0.08 ? 1.35 : 1.0;
      const env = Math.pow(1 - t, decay) * early;
      // Slight low-pass darkening over distance
      const prev = i > 0 ? data[i - 1] : 0;
      const white = (Math.random() * 2 - 1) * env;
      data[i] = prev * (0.28 + t * 0.52) + white * (0.72 - t * 0.52);
    }
  }
  return ir;
}

function ensure(): AudioContext | null {
  if (!ctx) return null;
  if (ctx.state !== "running") void ctx.resume();

  if (!noiseBuf) {
    const len = Math.floor(ctx.sampleRate * 1.4);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  if (!dryBus || !wetBus) {
    // Master chain: Warm Soft-Clip Saturation -> Tight Compressor -> Output
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 8;
    comp.attack.value = 0.002;
    comp.release.value = 0.14;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSoftClipCurve(2.2);
    shaper.oversample = "2x";

    const master = ctx.createGain();
    master.gain.value = 0.92;

    shaper.connect(comp).connect(master).connect(ctx.destination);

    dryBus = ctx.createGain();
    dryBus.gain.value = 1.0;
    dryBus.connect(shaper);

    const convolver = ctx.createConvolver();
    convolver.buffer = makeReverbIR(ctx, 1.25, 2.7);
    const wetFilter = ctx.createBiquadFilter();
    wetFilter.type = "lowpass";
    wetFilter.frequency.value = 2600;

    wetBus = ctx.createGain();
    wetBus.gain.value = 0.55;
    wetBus.connect(convolver).connect(wetFilter).connect(shaper);
  }
  return ctx;
}

export function unlock() {
  ctx ??= new (window.AudioContext || (window as any).webkitAudioContext)();
  ensure();
}

function noiseBurst(
  c: AudioContext,
  delay: number,
  dur: number,
  filterType: BiquadFilterType,
  freqStart: number,
  freqEnd: number,
  gainPeak: number,
  q = 0.8,
  wetAmt = 0.35
) {
  if (!noiseBuf || !dryBus || !wetBus) return;
  const t = c.currentTime + delay;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  // Slightly randomize playback offset so rapid shots never sound robotic!
  const offset = Math.random() * 0.4;

  const filter = c.createBiquadFilter();
  filter.type = filterType;
  filter.Q.setValueAtTime(q, t);
  filter.frequency.setValueAtTime(freqStart, t);
  filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);

  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gainPeak, t + 0.0018);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  src.connect(filter).connect(g);
  g.connect(dryBus);
  if (wetAmt > 0) {
    const wg = c.createGain();
    wg.gain.value = wetAmt;
    g.connect(wg).connect(wetBus);
  }

  src.start(t, offset, dur + 0.03);
}

function tone(
  c: AudioContext,
  delay: number,
  dur: number,
  from: number,
  to: number,
  gainPeak: number,
  type: OscillatorType = "sine",
  wetAmt = 0.12
) {
  if (!dryBus || !wetBus) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  g.gain.setValueAtTime(gainPeak, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(dryBus);
  if (wetAmt > 0) {
    const wg = c.createGain();
    wg.gain.value = wetAmt;
    g.connect(wg).connect(wetBus);
  }
  o.start(t);
  o.stop(t + dur + 0.03);
}

function brassClink(c: AudioContext, delay: number, vol = 0.065) {
  const f = 4100 + Math.random() * 700;
  tone(c, delay, 0.045, f, f * 0.94, vol, "sine", 0.25);
  tone(c, delay, 0.032, f * 1.62, f * 1.54, vol * 0.55, "triangle", 0.2);
}

export const sfx = {
  // Punchy 9mm/.45 semi-auto pistol crack with blowback slide, echo, and brass casing tink.
  pistol: () => {
    const c = ensure();
    if (!c) return;
    // Instant supersonic whip crack
    noiseBurst(c, 0, 0.055, "highpass", 2400, 750, 0.78, 0.6, 0.42);
    // Main gunpowder blast
    noiseBurst(c, 0, 0.135, "bandpass", 1150, 210, 0.85, 0.75, 0.55);
    // Low body air-punch
    noiseBurst(c, 0, 0.09, "lowpass", 480, 120, 0.65, 0.9, 0.3);
    // Tight chamber kick
    tone(c, 0, 0.095, 225, 42, 0.68, "triangle", 0.15);
    // Crisp metallic slide blowback double-click
    noiseBurst(c, 0.042, 0.032, "bandpass", 3900, 2400, 0.22, 3.8, 0.08);
    noiseBurst(c, 0.082, 0.028, "bandpass", 3100, 1900, 0.18, 3.4, 0.08);
    // Subtle bouncing brass shell casing
    brassClink(c, 0.39, 0.045);
    brassClink(c, 0.51, 0.026);
  },

  // Heavy AWM/Kar98k bolt-action sniper thunder: massive crack, sub boom, valley echo & bolt cycle.
  sniper: () => {
    const c = ensure();
    if (!c) return;
    // Deafening supersonic crack
    noiseBurst(c, 0, 0.11, "highpass", 2600, 420, 1.0, 0.55, 0.75);
    // Explosive cannon blast
    noiseBurst(c, 0, 0.28, "lowpass", 2800, 115, 0.98, 0.65, 0.85);
    noiseBurst(c, 0.01, 0.19, "bandpass", 920, 180, 0.78, 0.7, 0.7);
    // Chest-thumping sub recoil shockwave
    tone(c, 0, 0.28, 155, 24, 0.88, "sawtooth", 0.22);
    tone(c, 0, 0.24, 96, 26, 0.76, "sine", 0.18);
    // Distant outdoor valley slap echo
    noiseBurst(c, 0.21, 0.32, "bandpass", 780, 190, 0.34, 0.7, 0.9);
    // Crisp 4-part bolt-action cycle
    noiseBurst(c, 0.43, 0.04, "bandpass", 3100, 1900, 0.24, 4.2, 0.15); // lift handle
    noiseBurst(c, 0.51, 0.07, "bandpass", 1750, 920, 0.28, 2.8, 0.18);  // pull bolt back
    brassClink(c, 0.62, 0.065);                                         // ejected casing clink
    noiseBurst(c, 0.72, 0.06, "bandpass", 1250, 2350, 0.25, 3.2, 0.15); // push bolt forward
    tone(c, 0.80, 0.04, 680, 310, 0.2, "square", 0.1);                  // bolt lock
  },

  // Crisp PUBG-style bullet hit marker (armor tick + quick harmonic confirm).
  hit: () => {
    const c = ensure();
    if (!c) return;
    noiseBurst(c, 0, 0.032, "bandpass", 3800, 1800, 0.34, 2.6, 0.12);
    tone(c, 0.008, 0.048, 1750, 980, 0.22, "triangle", 0.1);
  },

  // Weapon-specific magazine eject, heavy slam, and slide/bolt rack.
  reload: (weapon: "pistol" | "sniper" = "pistol") => {
    const c = ensure();
    if (!c) return;
    if (weapon === "sniper") {
      noiseBurst(c, 0, 0.055, "bandpass", 1900, 900, 0.28, 3.2, 0.15);
      noiseBurst(c, 0.38, 0.08, "bandpass", 1150, 580, 0.38, 2.2, 0.18);
      tone(c, 0.39, 0.065, 250, 82, 0.26, "triangle", 0.1);
      noiseBurst(c, 0.78, 0.065, "bandpass", 2700, 1350, 0.3, 3.6, 0.15);
      noiseBurst(c, 0.96, 0.072, "bandpass", 1450, 2500, 0.34, 3.4, 0.15);
    } else {
      noiseBurst(c, 0, 0.048, "bandpass", 2600, 1100, 0.26, 3.4, 0.12);
      noiseBurst(c, 0.48, 0.06, "bandpass", 1450, 760, 0.32, 2.5, 0.15);
      tone(c, 0.49, 0.05, 310, 105, 0.22, "triangle", 0.1);
      noiseBurst(c, 0.92, 0.048, "bandpass", 2200, 3300, 0.3, 3.6, 0.12);
      noiseBurst(c, 1.04, 0.052, "bandpass", 3500, 1650, 0.34, 3.2, 0.12);
    }
  },

  empty: () => {
    const c = ensure();
    if (!c) return;
    tone(c, 0, 0.026, 1350, 480, 0.2, "square", 0.08);
  },

  switchWeapon: () => {
    const c = ensure();
    if (!c) return;
    noiseBurst(c, 0, 0.045, "bandpass", 2100, 1100, 0.2, 3.2, 0.12);
    tone(c, 0.04, 0.036, 680, 360, 0.12, "triangle", 0.08);
  },

  count: () => {
    const c = ensure();
    if (!c) return;
    tone(c, 0, 0.13, 660, 620, 0.16, "sine", 0.12);
  },

  damage: () => {
    const c = ensure();
    if (!c) return;
    noiseBurst(c, 0, 0.18, "lowpass", 620, 95, 0.48, 0.8, 0.25);
    tone(c, 0, 0.24, 150, 38, 0.46, "sawtooth", 0.18);
  },
};
