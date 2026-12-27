let ctx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;
let dryBus: GainNode | null = null;
let wetBus: GainNode | null = null;

type SampleKey = "pistolShot" | "pistolReload" | "sniperShot" | "sniperReload";

const SAMPLE_URLS: Record<SampleKey, string> = {
  pistolShot: "/sfx/pistol-shot.mp3",
  pistolReload: "/sfx/pistol-reload.mp3",
  sniperShot: "/sfx/sniper-shot.mp3",
  sniperReload: "/sfx/sniper-reload.mp3",
};

const buffers: Partial<Record<SampleKey, AudioBuffer>> = {};
let loadingStarted = false;

function preloadSamples(c: AudioContext) {
  if (loadingStarted) return;
  loadingStarted = true;
  (Object.keys(SAMPLE_URLS) as SampleKey[]).forEach(async key => {
    try {
      const res = await fetch(SAMPLE_URLS[key]);
      if (!res.ok) return;
      const arr = await res.arrayBuffer();
      buffers[key] = await c.decodeAudioData(arr);
    } catch {
      // Keep synthesized fallback if fetch/decode fails.
    }
  });
}

function playSample(c: AudioContext, key: SampleKey, gain = 1.0): boolean {
  const buf = buffers[key];
  if (!buf) {
    preloadSamples(c);
    return false;
  }
  const src = c.createBufferSource();
  src.buffer = buf;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(g).connect(c.destination);
  src.start(0);
  return true;
}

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
      const early = i < c.sampleRate * 0.08 ? 1.35 : 1.0;
      const env = Math.pow(1 - t, decay) * early;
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

  preloadSamples(ctx);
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

export const sfx = {
  // Custom uploaded pistol shot effect (/sfx/pistol-shot.mp3) with synth fallback.
  pistol: () => {
    const c = ensure();
    if (!c) return;
    if (playSample(c, "pistolShot", 1.0)) return;
    noiseBurst(c, 0, 0.055, "highpass", 2400, 750, 0.78, 0.6, 0.42);
    noiseBurst(c, 0, 0.135, "bandpass", 1150, 210, 0.85, 0.75, 0.55);
    tone(c, 0, 0.095, 225, 42, 0.68, "triangle", 0.15);
  },

  // Custom uploaded sniper shot effect (/sfx/sniper-shot.mp3) with synth fallback.
  sniper: () => {
    const c = ensure();
    if (!c) return;
    if (playSample(c, "sniperShot", 1.0)) return;
    noiseBurst(c, 0, 0.11, "highpass", 2600, 420, 1.0, 0.55, 0.75);
    noiseBurst(c, 0, 0.28, "lowpass", 2800, 115, 0.98, 0.65, 0.85);
    tone(c, 0, 0.28, 155, 24, 0.88, "sawtooth", 0.22);
  },

  // Crisp bullet hit marker.
  hit: () => {
    const c = ensure();
    if (!c) return;
    noiseBurst(c, 0, 0.032, "bandpass", 3800, 1800, 0.34, 2.6, 0.12);
    tone(c, 0.008, 0.048, 1750, 980, 0.22, "triangle", 0.1);
  },

  // Custom uploaded pistol & sniper reload sounds with synth fallback.
  reload: (weapon: "pistol" | "sniper" = "pistol") => {
    const c = ensure();
    if (!c) return;
    if (weapon === "sniper") {
      if (playSample(c, "sniperReload", 1.0)) return;
      noiseBurst(c, 0, 0.055, "bandpass", 1900, 900, 0.28, 3.2, 0.15);
      noiseBurst(c, 0.38, 0.08, "bandpass", 1150, 580, 0.38, 2.2, 0.18);
      noiseBurst(c, 0.78, 0.065, "bandpass", 2700, 1350, 0.3, 3.6, 0.15);
    } else {
      if (playSample(c, "pistolReload", 1.0)) return;
      noiseBurst(c, 0, 0.048, "bandpass", 2600, 1100, 0.26, 3.4, 0.12);
      noiseBurst(c, 0.48, 0.06, "bandpass", 1450, 760, 0.32, 2.5, 0.15);
      noiseBurst(c, 0.92, 0.048, "bandpass", 2200, 3300, 0.3, 3.6, 0.12);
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
