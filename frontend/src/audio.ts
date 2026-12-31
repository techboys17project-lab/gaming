import { Weapon } from "./types";
import { WEAPON_STATS } from "./weapons";

let ctx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;
let masterGain: GainNode | null = null;
let dryBus: GainNode | null = null;
let wetBus: GainNode | null = null;

const buffers: Record<string, AudioBuffer> = {};
const loading = new Set<string>();
const lastPlayedAt: Record<string, number> = {};
let activeVoices = 0;
const MAX_VOICES = 8;
let rifleLoopSrc: AudioBufferSourceNode | null = null;
let rifleLoopGain: GainNode | null = null;

function canPlay(key: string, cooldownMs: number): boolean {
  if (activeVoices >= MAX_VOICES) return false;
  const now = performance.now();
  const prev = lastPlayedAt[key] ?? 0;
  if (now - prev < cooldownMs) return false;
  lastPlayedAt[key] = now;
  return true;
}

function trackVoice(src: AudioScheduledSourceNode, onDone?: () => void) {
  activeVoices++;
  src.onended = () => {
    activeVoices = Math.max(0, activeVoices - 1);
    onDone?.();
  };
}

function loadUrl(c: AudioContext, url: string) {
  if (buffers[url] || loading.has(url)) return;
  loading.add(url);
  fetch(url)
    .then(r => (r.ok ? r.arrayBuffer() : null))
    .then(arr => (arr ? c.decodeAudioData(arr) : null))
    .then(buf => {
      if (buf) buffers[url] = buf;
    })
    .catch(() => {
      /* fallback synth remains active */
    });
}

function preloadSamples(c: AudioContext) {
  (Object.keys(WEAPON_STATS) as Weapon[]).forEach(w => {
    const spec = WEAPON_STATS[w];
    if (spec.fireSoundUrl) loadUrl(c, spec.fireSoundUrl);
    if (spec.reloadSoundUrl) loadUrl(c, spec.reloadSoundUrl);
  });
}

function playUrl(c: AudioContext, url: string | null, gain = 0.85, cooldownKey = "sfx", cooldownMs = 55): boolean {
  if (!url || !masterGain) return false;
  const buf = buffers[url];
  if (!buf) {
    loadUrl(c, url);
    return false;
  }
  if (!canPlay(cooldownKey, cooldownMs)) return true;
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = buf;
  const g = c.createGain();
  const endT = t + Math.max(0.05, buf.duration);
  // Short fade-in/out envelope eliminates Safari click/pop static.
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.005);
  g.gain.setValueAtTime(gain, Math.max(t + 0.006, endT - 0.02));
  g.gain.exponentialRampToValueAtTime(0.0001, endT);
  src.connect(g).connect(masterGain);
  trackVoice(src);
  src.start(t);
  return true;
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

  if (!noiseBuf) {
    const len = Math.floor(ctx.sampleRate * 0.8);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  if (!masterGain || !dryBus || !wetBus) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.16;

    masterGain = ctx.createGain();
    masterGain.gain.value = 0.82;
    masterGain.connect(comp).connect(ctx.destination);

    dryBus = ctx.createGain();
    dryBus.gain.value = 0.9;
    dryBus.connect(masterGain);

    // Subtle filtered reverb bus (no aggressive waveshaper boosting Safari noise floor)
    const convolver = ctx.createConvolver();
    convolver.buffer = makeReverbIR(ctx, 0.7, 3.2);
    const wetFilter = ctx.createBiquadFilter();
    wetFilter.type = "lowpass";
    wetFilter.frequency.value = 2200;

    wetBus = ctx.createGain();
    wetBus.gain.value = 0.25;
    wetBus.connect(convolver).connect(wetFilter).connect(masterGain);
  }

  preloadSamples(ctx);
  return ctx;
}

async function ensureRunning(): Promise<AudioContext | null> {
  const c = ensure();
  if (!c) return null;
  if (c.state !== "running") {
    try {
      await c.resume();
    } catch {
      return null;
    }
  }
  return c.state === "running" ? c : null;
}

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
  }
  const c = ensure();
  if (c && c.state !== "running") {
    void c.resume().catch(() => {});
  }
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
  wetAmt = 0.2
) {
  if (!noiseBuf || !dryBus || !wetBus || activeVoices >= MAX_VOICES) return;
  const t = c.currentTime + delay;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const offset = Math.random() * 0.25;

  const filter = c.createBiquadFilter();
  filter.type = filterType;
  filter.Q.setValueAtTime(q, t);
  filter.frequency.setValueAtTime(freqStart, t);
  filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);

  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gainPeak * 0.85, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  src.connect(filter).connect(g);
  g.connect(dryBus);
  if (wetAmt > 0) {
    const wg = c.createGain();
    wg.gain.value = wetAmt;
    g.connect(wg).connect(wetBus);
  }

  trackVoice(src);
  src.start(t, offset, dur + 0.025);
}

function tone(
  c: AudioContext,
  delay: number,
  dur: number,
  from: number,
  to: number,
  gainPeak: number,
  type: OscillatorType = "sine",
  wetAmt = 0.08
) {
  if (!dryBus || !wetBus || activeVoices >= MAX_VOICES) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  // Ramp up from near-zero to prevent Safari hard-step click/pop.
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gainPeak * 0.85, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(dryBus);
  if (wetAmt > 0) {
    const wg = c.createGain();
    wg.gain.value = wetAmt;
    g.connect(wg).connect(wetBus);
  }
  trackVoice(o);
  o.start(t);
  o.stop(t + dur + 0.03);
}

export const sfx = {
  startRifleLoop: () => {
    void ensureRunning().then(c => {
      if (!c || !masterGain || rifleLoopSrc) return;
      const url = WEAPON_STATS.rifle.fireSoundUrl;
      if (!url) return;
      const buf = buffers[url];
      if (!buf) {
        loadUrl(c, url);
        return;
      }
      const t = c.currentTime;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.85, t + 0.01);
      src.connect(g).connect(masterGain);
      rifleLoopSrc = src;
      rifleLoopGain = g;
      trackVoice(src, () => {
        if (rifleLoopSrc === src) {
          rifleLoopSrc = null;
          rifleLoopGain = null;
        }
      });
      src.start(t);
    });
  },
  stopRifleLoop: () => {
    const src = rifleLoopSrc;
    const g = rifleLoopGain;
    rifleLoopSrc = null;
    rifleLoopGain = null;
    if (!src) return;
    try {
      if (g && ctx) {
        const t = ctx.currentTime;
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);
        src.stop(t + 0.025);
      } else {
        src.stop();
      }
    } catch {
      /* already stopped */
    }
  },
  fire: (weapon: Weapon) => {
    void ensureRunning().then(c => {
      if (!c) return;
      if (weapon === "rifle" && rifleLoopSrc) return;
      if (playUrl(c, WEAPON_STATS[weapon].fireSoundUrl, 0.85, `fire_${weapon}`, 60)) return;
      if (!canPlay(`fire_syn_${weapon}`, 65)) return;
      if (weapon === "sniper") {
        noiseBurst(c, 0, 0.11, "highpass", 2600, 420, 0.85, 0.55, 0.45);
        noiseBurst(c, 0, 0.28, "lowpass", 2800, 115, 0.82, 0.65, 0.5);
        tone(c, 0, 0.28, 155, 24, 0.72, "sawtooth", 0.14);
      } else if (weapon === "burst") {
        noiseBurst(c, 0, 0.06, "bandpass", 1500, 320, 0.7, 0.9, 0.25);
        tone(c, 0, 0.07, 240, 58, 0.45, "triangle", 0.08);
        noiseBurst(c, 0.055, 0.06, "bandpass", 1500, 320, 0.65, 0.9, 0.25);
      } else if (weapon === "plasma") {
        tone(c, 0, 0.18, 920, 120, 0.48, "sawtooth", 0.2);
        noiseBurst(c, 0, 0.12, "bandpass", 2200, 400, 0.42, 1.6, 0.2);
      } else {
        noiseBurst(c, 0, 0.055, "highpass", 2400, 750, 0.68, 0.6, 0.25);
        noiseBurst(c, 0, 0.135, "bandpass", 1150, 210, 0.72, 0.75, 0.35);
        tone(c, 0, 0.095, 225, 42, 0.56, "triangle", 0.1);
      }
    });
  },
  pistol: () => sfx.fire("pistol"),
  sniper: () => sfx.fire("sniper"),

  hit: () => {
    void ensureRunning().then(c => {
      if (!c || !canPlay("hit", 50)) return;
      noiseBurst(c, 0, 0.032, "bandpass", 3800, 1800, 0.28, 2.6, 0.08);
      tone(c, 0.006, 0.048, 1750, 980, 0.2, "triangle", 0.06);
    });
  },

  friendly: () => {
    void ensureRunning().then(c => {
      if (!c || !canPlay("friendly", 180)) return;
      tone(c, 0, 0.08, 420, 320, 0.15, "sine", 0.04);
    });
  },

  reload: (weapon: Weapon = "pistol") => {
    void ensureRunning().then(c => {
      if (!c) return;
      if (playUrl(c, WEAPON_STATS[weapon].reloadSoundUrl, 0.85, "reload", 250)) return;
      if (!canPlay("reload_syn", 250)) return;
      noiseBurst(c, 0, 0.05, "bandpass", 2400, 1100, 0.22, 3.2, 0.08);
      noiseBurst(c, 0.45, 0.06, "bandpass", 1450, 760, 0.26, 2.5, 0.1);
      noiseBurst(c, 0.88, 0.05, "bandpass", 2200, 3300, 0.24, 3.5, 0.08);
    });
  },

  empty: () => {
    void ensureRunning().then(c => {
      if (!c || !canPlay("empty", 120)) return;
      tone(c, 0, 0.026, 1350, 480, 0.18, "square", 0.04);
    });
  },

  switchWeapon: () => {
    void ensureRunning().then(c => {
      if (!c || !canPlay("switch", 90)) return;
      noiseBurst(c, 0, 0.045, "bandpass", 2100, 1100, 0.18, 3.2, 0.08);
      tone(c, 0.04, 0.036, 680, 360, 0.1, "triangle", 0.04);
    });
  },

  count: () => {
    void ensureRunning().then(c => {
      if (!c || !canPlay("count", 200)) return;
      tone(c, 0, 0.13, 660, 620, 0.14, "sine", 0.06);
    });
  },

  damage: () => {
    void ensureRunning().then(c => {
      if (!c || !canPlay("damage", 160)) return;
      noiseBurst(c, 0, 0.18, "lowpass", 620, 95, 0.38, 0.8, 0.14);
      tone(c, 0, 0.24, 150, 38, 0.36, "sawtooth", 0.1);
    });
  },
};
