import {
  DEFAULT_EQ_BANDS,
  KitConfig,
  PAD_MAPS,
  PadConfig,
  PadMapId,
  PatchConfig,
  PlaybackMode,
  ProjectData,
  SampleAsset,
} from '../types/studio';
import { arrayBufferToBase64, encodeWav, extractPeaks } from './wavUtils';

const SAMPLE_RATE = 44100;

interface SynthPreset {
  id: string;
  name: string;
  color: string;
  synth: () => Float32Array;
}

function makeNoise(): number {
  return Math.random() * 2 - 1;
}

function tanhDrive(x: number, amount = 1.4): number {
  return Math.tanh(x * amount);
}

/**
 * High-quality procedural percussion & melodic synthesizer producing crisp PCM waveforms.
 */
function synthKick(baseFreq = 54, punchFreq = 165, duration = 0.45, sub = false): Float32Array {
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const pitchEnv = Math.exp(-t * (sub ? 22 : 34));
    const freq = baseFreq + (punchFreq - baseFreq) * pitchEnv;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const amp = Math.exp(-t * (sub ? 4.2 : 7.8));
    const click = Math.exp(-t * 180) * makeNoise() * 0.25;
    out[i] = tanhDrive((Math.sin(phase) * 0.95 + click) * amp, sub ? 1.6 : 1.35);
  }
  return out;
}

function synthSnare(toneFreq = 190, duration = 0.28, tight = false): Float32Array {
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  let phase = 0;
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const freq = toneFreq + 110 * Math.exp(-t * 45);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const body = Math.sin(phase) * Math.exp(-t * (tight ? 28 : 18)) * 0.55;
    const noise = makeNoise();
    lp = lp * 0.35 + noise * 0.65;
    const snareWire = (noise - lp * 0.4) * Math.exp(-t * (tight ? 19 : 11)) * 0.72;
    out[i] = tanhDrive(body + snareWire, 1.3);
  }
  return out;
}

function synthHat(open = false, bright = true): Float32Array {
  const duration = open ? 0.52 : 0.095;
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  const ratios = [1, 1.342, 1.231, 1.653, 1.952, 2.152];
  const base = bright ? 420 : 320;
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    let metal = 0;
    for (const r of ratios) {
      metal += Math.sin(2 * Math.PI * base * r * t) > 0 ? 1 : -1;
    }
    metal = (metal / ratios.length) * 0.55 + makeNoise() * 0.45;
    hp = 0.88 * (hp + metal - prev);
    prev = metal;
    const amp = Math.exp(-t * (open ? 6.2 : 42));
    out[i] = Math.max(-1, Math.min(1, hp * amp * 0.85));
  }
  return out;
}

function synthCrash(duration = 1.25): Float32Array {
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  const freqs = [310, 468, 623, 812, 1140, 1520];
  let prev = 0;
  let hp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    let s = makeNoise() * 0.65;
    for (const f of freqs) {
      s += Math.sin(2 * Math.PI * f * t + Math.sin(2 * Math.PI * 19 * t) * 0.6) * 0.12;
    }
    hp = 0.91 * (hp + s - prev);
    prev = s;
    const amp = Math.exp(-t * 2.5) * (1 - Math.exp(-t * 240));
    out[i] = tanhDrive(hp * amp * 0.85, 1.15);
  }
  return out;
}

function synthTom(startFreq = 165, endFreq = 82, duration = 0.38): Float32Array {
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const freq = endFreq + (startFreq - endFreq) * Math.exp(-t * 16);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const amp = Math.exp(-t * 8.2);
    const stick = Math.exp(-t * 140) * makeNoise() * 0.22;
    out[i] = tanhDrive((Math.sin(phase) * 0.9 + stick) * amp, 1.2);
  }
  return out;
}

function synthTablaNa(fundamental = 310, duration = 0.36): Float32Array {
  // Crisp harmonic Tabla Na / Ta with characteristic syahi partials (1, 1.98, 2.98, 4.02)
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const attack = 1 - Math.exp(-t * 500);
    const f1 = Math.sin(2 * Math.PI * fundamental * t) * Math.exp(-t * 10);
    const f2 = Math.sin(2 * Math.PI * fundamental * 1.99 * t) * Math.exp(-t * 12) * 0.68;
    const f3 = Math.sin(2 * Math.PI * fundamental * 2.98 * t) * Math.exp(-t * 17) * 0.42;
    const f4 = Math.sin(2 * Math.PI * fundamental * 4.02 * t) * Math.exp(-t * 24) * 0.22;
    const slap = makeNoise() * Math.exp(-t * 135) * 0.25;
    out[i] = tanhDrive((f1 + f2 + f3 + f4 + slap) * attack * 0.72, 1.2);
  }
  return out;
}

function synthTablaTin(fundamental = 285, duration = 0.55): Float32Array {
  // Resonant open Tabla Tin / Tun ring
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const attack = 1 - Math.exp(-t * 420);
    const f1 = Math.sin(2 * Math.PI * fundamental * t) * Math.exp(-t * 4.8);
    const f2 = Math.sin(2 * Math.PI * fundamental * 2.0 * t) * Math.exp(-t * 6.5) * 0.65;
    const f3 = Math.sin(2 * Math.PI * fundamental * 3.01 * t) * Math.exp(-t * 10) * 0.3;
    const finger = makeNoise() * Math.exp(-t * 160) * 0.16;
    out[i] = tanhDrive((f1 + f2 + f3 + finger) * attack * 0.68, 1.15);
  }
  return out;
}

function synthBayanGe(baseFreq = 78, duration = 0.58): Float32Array {
  // Expressive Bayan Ge (pitch bend up then down modulation)
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const glide = baseFreq * (1 + 0.55 * Math.exp(-t * 14) + 0.18 * Math.sin(Math.PI * Math.min(1, t / 0.28)));
    phase += (2 * Math.PI * glide) / SAMPLE_RATE;
    const harmonic = Math.sin(phase * 2) * 0.25 * Math.exp(-t * 9);
    const amp = Math.exp(-t * 4.6) * (1 - Math.exp(-t * 180));
    out[i] = tanhDrive((Math.sin(phase) + harmonic) * amp * 0.92, 1.35);
  }
  return out;
}

function synthClap(duration = 0.26): Float32Array {
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  let bp = 0;
  const bursts = [0, 0.011, 0.022, 0.034];
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    let env = 0;
    for (let b = 0; b < bursts.length; b++) {
      const dt = t - bursts[b];
      if (dt >= 0) {
        env += Math.exp(-dt * (b === bursts.length - 1 ? 14 : 90)) * (b === bursts.length - 1 ? 1 : 0.7);
      }
    }
    bp = bp * 0.6 + makeNoise() * 0.4;
    out[i] = tanhDrive(bp * Math.min(1.2, env) * 0.85, 1.3);
  }
  return out;
}

function synthBell(freq = 1480, duration = 0.65): Float32Array {
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const partials =
      Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 4.5) * 0.6 +
      Math.sin(2 * Math.PI * freq * 2.756 * t) * Math.exp(-t * 6.5) * 0.35 +
      Math.sin(2 * Math.PI * freq * 5.404 * t) * Math.exp(-t * 9.5) * 0.2;
    out[i] = tanhDrive(partials * (1 - Math.exp(-t * 600)) * 0.8, 1.1);
  }
  return out;
}

function synthCowbell(freq1 = 540, freq2 = 800, duration = 0.26): Float32Array {
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const sq1 = Math.sin(2 * Math.PI * freq1 * t) > 0 ? 1 : -1;
    const sq2 = Math.sin(2 * Math.PI * freq2 * t) > 0 ? 1 : -1;
    const amp = Math.exp(-t * 16) * 0.5 + Math.exp(-t * 45) * 0.4;
    out[i] = tanhDrive((sq1 + sq2) * 0.32 * amp, 1.2);
  }
  return out;
}

function synthShaker(duration = 0.16): Float32Array {
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const n = makeNoise();
    hp = 0.86 * (hp + n - prev);
    prev = n;
    const env = Math.sin(Math.PI * Math.min(1, t / duration)) * Math.exp(-t * 8);
    out[i] = Math.max(-1, Math.min(1, hp * env * 1.1));
  }
  return out;
}

function synthConga(freq = 210, slap = false, duration = 0.34): Float32Array {
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const f = freq + (slap ? 180 : 60) * Math.exp(-t * 32);
    phase += (2 * Math.PI * f) / SAMPLE_RATE;
    const skin = Math.sin(phase) * Math.exp(-t * (slap ? 14 : 9));
    const pop = slap ? makeNoise() * Math.exp(-t * 95) * 0.45 : 0;
    out[i] = tanhDrive((skin + pop) * 0.82, 1.25);
  }
  return out;
}

function synthStab(freqs = [261.63, 329.63, 392.0, 493.88], duration = 0.55): Float32Array {
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    let sum = 0;
    for (const f of freqs) {
      sum += Math.sin(2 * Math.PI * f * t) * 0.55 + Math.sin(4 * Math.PI * f * t) * 0.25;
    }
    const env = (1 - Math.exp(-t * 90)) * Math.exp(-t * 4.5);
    out[i] = tanhDrive((sum / freqs.length) * env * 0.9, 1.2);
  }
  return out;
}

function synthRimshot(duration = 0.09): Float32Array {
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const click = Math.sin(2 * Math.PI * 1650 * t) * Math.exp(-t * 95) * 0.6;
    const wood = Math.sin(2 * Math.PI * 460 * t) * Math.exp(-t * 55) * 0.7;
    out[i] = tanhDrive(click + wood, 1.4);
  }
  return out;
}

const KIT_RECIPES: Array<{
  id: string;
  name: string;
  category: string;
  accentColor: string;
  pads: SynthPreset[];
}> = [
  {
    id: 'kit-tabla',
    name: 'Tabla & Indian Live',
    category: 'Indian Percussion',
    accentColor: '#f59e0b',
    pads: [
      { id: 'builtin-tabla-na', name: 'Tabla Na', color: '#f59e0b', synth: () => synthTablaNa(330, 0.34) },
      { id: 'builtin-tabla-tin', name: 'Tabla Tin', color: '#fb923c', synth: () => synthTablaTin(295, 0.55) },
      { id: 'builtin-tabla-tun', name: 'Tabla Tun', color: '#fbbf24', synth: () => synthTablaTin(240, 0.62) },
      { id: 'builtin-bayan-ge', name: 'Bayan Ge', color: '#ef4444', synth: () => synthBayanGe(76, 0.6) },
      { id: 'builtin-dholak-na', name: 'Dholak Na', color: '#ec4899', synth: () => synthConga(290, true, 0.28) },
      { id: 'builtin-dholak-bass', name: 'Dholak Duggi', color: '#a855f7', synth: () => synthBayanGe(92, 0.45) },
      { id: 'builtin-manjira', name: 'Manjira', color: '#eab308', synth: () => synthBell(2350, 0.65) },
      { id: 'builtin-ghungroo', name: 'Ghungroo', color: '#10b981', synth: () => synthShaker(0.18) },
      { id: 'builtin-tabla-ke', name: 'Tabla Ke', color: '#f97316', synth: () => synthRimshot(0.08) },
      { id: 'builtin-ghatam', name: 'Ghatam', color: '#06b6d4', synth: () => synthTom(210, 125, 0.35) },
      { id: 'builtin-kanjira', name: 'Kanjira Slap', color: '#3b82f6', synth: () => synthConga(340, true, 0.22) },
      { id: 'builtin-tanpura', name: 'Sa-Pa Drone', color: '#8b5cf6', synth: () => synthStab([130.81, 196.0, 261.63], 0.95) },
      { id: 'builtin-dhol-boom', name: 'Dhol Boom', color: '#dc2626', synth: () => synthKick(58, 145, 0.48, true) },
      { id: 'builtin-dhol-stick', name: 'Dhol Tilli', color: '#14b8a6', synth: () => synthSnare(260, 0.2, true) },
      { id: 'builtin-temple-bell', name: 'Temple Bell', color: '#facc15', synth: () => synthBell(1120, 0.85) },
      { id: 'builtin-tabla-te', name: 'Tabla Te', color: '#f43f5e', synth: () => synthTablaNa(410, 0.16) },
    ],
  },
  {
    id: 'kit-western',
    name: 'Western Acoustic',
    category: 'Acoustic Drums',
    accentColor: '#06b6d4',
    pads: [
      { id: 'builtin-ac-kick', name: 'Kick Punch', color: '#ef4444', synth: () => synthKick(54, 168, 0.42, false) },
      { id: 'builtin-ac-snare', name: 'Snare Crack', color: '#06b6d4', synth: () => synthSnare(195, 0.28, false) },
      { id: 'builtin-ac-chh', name: 'Closed Hat', color: '#eab308', synth: () => synthHat(false, true) },
      { id: 'builtin-ac-ohh', name: 'Open Hat', color: '#f59e0b', synth: () => synthHat(true, true) },
      { id: 'builtin-ac-tom1', name: 'High Tom', color: '#3b82f6', synth: () => synthTom(185, 105, 0.34) },
      { id: 'builtin-ac-tom2', name: 'Mid Tom', color: '#6366f1', synth: () => synthTom(145, 78, 0.38) },
      { id: 'builtin-ac-tom3', name: 'Floor Tom', color: '#8b5cf6', synth: () => synthTom(105, 58, 0.46) },
      { id: 'builtin-ac-crash', name: 'Crash Cymbal', color: '#10b981', synth: () => synthCrash(1.2) },
      { id: 'builtin-ac-rim', name: 'Rimshot', color: '#ec4899', synth: () => synthRimshot(0.09) },
      { id: 'builtin-ac-clap', name: 'Studio Clap', color: '#f43f5e', synth: () => synthClap(0.24) },
      { id: 'builtin-ac-ride', name: 'Ride Bell', color: '#14b8a6', synth: () => synthBell(960, 0.7) },
      { id: 'builtin-ac-cowbell', name: 'Cowbell', color: '#f97316', synth: () => synthCowbell(560, 845, 0.25) },
      { id: 'builtin-ac-tamb', name: 'Tambourine', color: '#84cc16', synth: () => synthShaker(0.2) },
      { id: 'builtin-ac-kick2', name: 'Double Kick', color: '#dc2626', synth: () => synthKick(62, 195, 0.32, false) },
      { id: 'builtin-ac-snare2', name: 'Ghost Snare', color: '#22d3ee', synth: () => synthSnare(230, 0.16, true) },
      { id: 'builtin-ac-splash', name: 'Splash', color: '#34d399', synth: () => synthCrash(0.65) },
    ],
  },
  {
    id: 'kit-808',
    name: 'Electronic 808 Stage',
    category: 'Electronic / EDM',
    accentColor: '#a855f7',
    pads: [
      { id: 'builtin-808-sub', name: '808 Sub', color: '#a855f7', synth: () => synthKick(44, 140, 0.65, true) },
      { id: 'builtin-808-snare', name: '808 Snare', color: '#ec4899', synth: () => synthSnare(175, 0.24, true) },
      { id: 'builtin-808-clap', name: '808 Clap', color: '#f43f5e', synth: () => synthClap(0.28) },
      { id: 'builtin-808-chh', name: '808 CHH', color: '#06b6d4', synth: () => synthHat(false, false) },
      { id: 'builtin-808-ohh', name: '808 OHH', color: '#22d3ee', synth: () => synthHat(true, false) },
      { id: 'builtin-808-cow', name: '808 Cowbell', color: '#f59e0b', synth: () => synthCowbell(540, 800, 0.3) },
      { id: 'builtin-808-tom', name: '808 Synth Tom', color: '#6366f1', synth: () => synthTom(240, 85, 0.34) },
      { id: 'builtin-808-stab', name: 'Chord Stab', color: '#10b981', synth: () => synthStab([261.63, 311.13, 392.0, 466.16], 0.55) },
      { id: 'builtin-808-rim', name: '808 Rim', color: '#f97316', synth: () => synthRimshot(0.07) },
      { id: 'builtin-808-zap', name: 'Laser Zap', color: '#3b82f6', synth: () => synthTom(720, 65, 0.25) },
      { id: 'builtin-808-boom', name: 'Bass Drop', color: '#dc2626', synth: () => synthKick(38, 120, 0.85, true) },
      { id: 'builtin-808-crash', name: 'Synth Crash', color: '#14b8a6', synth: () => synthCrash(1.1) },
      { id: 'builtin-808-shaker', name: '909 Shaker', color: '#84cc16', synth: () => synthShaker(0.14) },
      { id: 'builtin-808-stab2', name: 'Minor Pad Hit', color: '#8b5cf6', synth: () => synthStab([220.0, 261.63, 329.63, 392.0], 0.68) },
      { id: 'builtin-808-bell', name: 'FM Bell', color: '#eab308', synth: () => synthBell(880, 0.6) },
      { id: 'builtin-808-perc', name: 'Electro Perc', color: '#fb7185', synth: () => synthConga(310, true, 0.2) },
    ],
  },
  {
    id: 'kit-carnatic',
    name: 'Carnatic & Folk',
    category: 'World Percussion',
    accentColor: '#10b981',
    pads: [
      { id: 'builtin-mrid-hi', name: 'Mridangam Tha', color: '#10b981', synth: () => synthTablaNa(275, 0.32) },
      { id: 'builtin-mrid-gumki', name: 'Mridangam Thom', color: '#ef4444', synth: () => synthBayanGe(72, 0.55) },
      { id: 'builtin-thavil-beat', name: 'Thavil Bass', color: '#f59e0b', synth: () => synthKick(68, 160, 0.42, true) },
      { id: 'builtin-thavil-stick', name: 'Thavil Kuchi', color: '#06b6d4', synth: () => synthRimshot(0.1) },
      { id: 'builtin-folk-ghatam', name: 'Ghatam Gum', color: '#3b82f6', synth: () => synthTom(220, 110, 0.3) },
      { id: 'builtin-folk-kanjira', name: 'Kanjira', color: '#ec4899', synth: () => synthConga(330, true, 0.22) },
      { id: 'builtin-folk-bell', name: 'Talam Bell', color: '#eab308', synth: () => synthBell(1920, 0.6) },
      { id: 'builtin-folk-duff', name: 'Duff Frame', color: '#a855f7', synth: () => synthConga(145, false, 0.38) },
      { id: 'builtin-folk-shaker', name: 'Jalra', color: '#84cc16', synth: () => synthShaker(0.16) },
      { id: 'builtin-folk-dandiya', name: 'Dandiya', color: '#f97316', synth: () => synthCowbell(920, 1280, 0.14) },
      { id: 'builtin-folk-harm', name: 'Shruti C', color: '#8b5cf6', synth: () => synthStab([261.63, 392.0], 0.85) },
      { id: 'builtin-folk-harm2', name: 'Shruti G', color: '#6366f1', synth: () => synthStab([196.0, 293.66], 0.85) },
      { id: 'builtin-folk-mrid-na', name: 'Mridangam Nam', color: '#14b8a6', synth: () => synthTablaTin(265, 0.48) },
      { id: 'builtin-folk-clap', name: 'Folk Clap', color: '#f43f5e', synth: () => synthClap(0.22) },
      { id: 'builtin-folk-tom', name: 'Udukkai', color: '#22d3ee', synth: () => synthTom(290, 165, 0.26) },
      { id: 'builtin-folk-crash', name: 'Jhanj', color: '#fbbf24', synth: () => synthCrash(0.95) },
    ],
  },
  {
    id: 'kit-latin',
    name: 'Latin & Afro Percussion',
    category: 'Latin / Salsa',
    accentColor: '#ec4899',
    pads: [
      { id: 'builtin-lat-conga-o', name: 'Conga Open', color: '#ec4899', synth: () => synthConga(215, false, 0.36) },
      { id: 'builtin-lat-conga-s', name: 'Conga Slap', color: '#f43f5e', synth: () => synthConga(265, true, 0.25) },
      { id: 'builtin-lat-bongo-h', name: 'Bongo High', color: '#f59e0b', synth: () => synthConga(345, false, 0.24) },
      { id: 'builtin-lat-bongo-l', name: 'Bongo Low', color: '#fb923c', synth: () => synthConga(250, false, 0.28) },
      { id: 'builtin-lat-timbale', name: 'Timbale', color: '#06b6d4', synth: () => synthSnare(290, 0.24, true) },
      { id: 'builtin-lat-agogo-h', name: 'Agogo High', color: '#eab308', synth: () => synthCowbell(880, 1320, 0.22) },
      { id: 'builtin-lat-agogo-l', name: 'Agogo Low', color: '#facc15', synth: () => synthCowbell(620, 930, 0.26) },
      { id: 'builtin-lat-surdo', name: 'Surdo Bass', color: '#ef4444', synth: () => synthKick(55, 110, 0.52, true) },
      { id: 'builtin-lat-claves', name: 'Claves', color: '#10b981', synth: () => synthCowbell(1950, 2150, 0.1) },
      { id: 'builtin-lat-maraca', name: 'Maraca', color: '#84cc16', synth: () => synthShaker(0.14) },
      { id: 'builtin-lat-cabasa', name: 'Cabasa', color: '#14b8a6', synth: () => synthShaker(0.22) },
      { id: 'builtin-lat-crash', name: 'Splash', color: '#3b82f6', synth: () => synthCrash(0.8) },
      { id: 'builtin-lat-cow', name: 'Cha-Cha Bell', color: '#f97316', synth: () => synthCowbell(520, 780, 0.28) },
      { id: 'builtin-lat-rim', name: 'Cascara', color: '#8b5cf6', synth: () => synthRimshot(0.08) },
      { id: 'builtin-lat-clap', name: 'Palmas', color: '#fb7185', synth: () => synthClap(0.2) },
      { id: 'builtin-lat-stab', name: 'Salsa Brass', color: '#a855f7', synth: () => synthStab([293.66, 369.99, 440.0], 0.42) },
    ],
  },
];

const PATCH_VARIATIONS: Array<{
  name: string;
  pitchOffset: number;
  volumeScale: number;
  reverbSend: number;
  delaySend: number;
  lowGain: number;
  highGain: number;
  mode?: PlaybackMode;
}> = [
  { name: 'Patch 1 • Live Main', pitchOffset: 0, volumeScale: 1.0, reverbSend: 0.12, delaySend: 0, lowGain: 1.5, highGain: 1.0 },
  { name: 'Patch 2 • Tight Dry', pitchOffset: 1, volumeScale: 1.0, reverbSend: 0.0, delaySend: 0, lowGain: -1.5, highGain: 2.0 },
  { name: 'Patch 3 • Deep Sub', pitchOffset: -2, volumeScale: 1.05, reverbSend: 0.18, delaySend: 0, lowGain: 5.5, highGain: -1.0 },
  { name: 'Patch 4 • Bright Stage', pitchOffset: 2, volumeScale: 1.0, reverbSend: 0.16, delaySend: 0.05, lowGain: 0, highGain: 4.5 },
  { name: 'Patch 5 • Hall Echo', pitchOffset: 0, volumeScale: 0.95, reverbSend: 0.48, delaySend: 0.28, lowGain: 1.0, highGain: 1.5 },
  { name: 'Patch 6 • Tuned +5', pitchOffset: 5, volumeScale: 0.98, reverbSend: 0.15, delaySend: 0.1, lowGain: 0, highGain: 2.0 },
  { name: 'Patch 7 • Loop Groove', pitchOffset: 0, volumeScale: 0.92, reverbSend: 0.18, delaySend: 0.12, lowGain: 1.5, highGain: 1.0, mode: 'loop' },
  { name: 'Patch 8 • Reverse FX', pitchOffset: 0, volumeScale: 0.96, reverbSend: 0.35, delaySend: 0.25, lowGain: 0, highGain: 2.5, mode: 'reverse' },
];

let cachedSamples: Record<string, SampleAsset> | null = null;

/**
 * Generate & cache all built-in factory SampleAssets (real encoded PCM WAVs).
 */
export function buildFactorySampleAssets(): Record<string, SampleAsset> {
  if (cachedSamples) return cachedSamples;
  const map: Record<string, SampleAsset> = {};

  for (const recipe of KIT_RECIPES) {
    for (const preset of recipe.pads) {
      if (map[preset.id]) continue;
      const mono = preset.synth();
      const wavBuffer = encodeWav([mono, mono], SAMPLE_RATE);
      map[preset.id] = {
        id: preset.id,
        name: preset.name,
        mimeType: 'audio/wav',
        sampleRate: SAMPLE_RATE,
        duration: mono.length / SAMPLE_RATE,
        channels: 2,
        wavBase64: arrayBufferToBase64(wavBuffer),
        peaks: extractPeaks([mono], 128),
      };
    }
  }

  cachedSamples = map;
  return map;
}

export function createPadConfig(
  index: number,
  preset: SynthPreset,
  baseMidiNote = 31,
  overrides: Partial<PadConfig> = {},
): PadConfig {
  const eqBands = DEFAULT_EQ_BANDS();
  return {
    index,
    id: `pad-${index}-${Math.random().toString(36).slice(2, 7)}`,
    name: preset.name,
    midiNote: baseMidiNote + index,
    sampleId: preset.id,
    sampleName: `${preset.name}.wav`,
    sourceType: 'builtin',
    playbackMode: 'one-shot',
    volume: 1.0,
    pitch: 0,
    pan: 0,
    reverbSend: 0.1,
    delaySend: 0,
    drive: 0,
    eqEnabled: true,
    eqBands,
    trimStart: 0,
    trimEnd: 1,
    fadeIn: 0,
    fadeOut: 0.01,
    mute: false,
    solo: false,
    chokeGroup: 0,
    color: preset.color,
    ...overrides,
  };
}

export function createEmptyPatch(
  name: string,
  padMap: PadMapId,
  sourcePads?: PadConfig[],
): PatchConfig {
  const def = PAD_MAPS[padMap];
  const fallbackPresets = KIT_RECIPES[0].pads;
  const pads: PadConfig[] = [];
  for (let i = 0; i < def.padCount; i++) {
    const prev = sourcePads?.[i];
    if (prev) {
      pads.push({
        ...prev,
        index: i,
        midiNote: def.baseMidiNote + i,
        eqBands: prev.eqBands.map((b) => ({ ...b })),
      });
    } else {
      const preset = fallbackPresets[i % fallbackPresets.length];
      pads.push(createPadConfig(i, preset, def.baseMidiNote));
    }
  }
  return {
    id: `patch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    padMap,
    pads,
  };
}

export function createFactoryKits(defaultMap: PadMapId = '8-basic'): KitConfig[] {
  const mapDef = PAD_MAPS[defaultMap];
  return KIT_RECIPES.map((recipe) => {
    const patches: PatchConfig[] = PATCH_VARIATIONS.map((variant, pIdx) => {
      const pads: PadConfig[] = [];
      for (let i = 0; i < mapDef.padCount; i++) {
        const preset = recipe.pads[i % recipe.pads.length];
        const eqBands = DEFAULT_EQ_BANDS();
        eqBands[0].gain = variant.lowGain;
        eqBands[3].gain = variant.highGain;
        // Slight stereo panning spread on hats/toms/percussion for wide live stage feel
        const defaultPan = i === 0 || i === 3 ? 0 : ((i % 2 === 0 ? -1 : 1) * 0.16);
        pads.push(
          createPadConfig(i, preset, mapDef.baseMidiNote, {
            pitch: variant.pitchOffset,
            volume: variant.volumeScale,
            pan: defaultPan,
            reverbSend: variant.reverbSend,
            delaySend: variant.delaySend,
            eqBands,
            playbackMode: variant.mode ?? 'one-shot',
          }),
        );
      }
      return {
        id: `${recipe.id}-patch-${pIdx + 1}`,
        name: variant.name,
        padMap: defaultMap,
        pads,
      };
    });

    return {
      id: recipe.id,
      name: recipe.name,
      category: recipe.category,
      accentColor: recipe.accentColor,
      activePatchIndex: 0,
      patches,
    };
  });
}

export function createDefaultProject(): ProjectData {
  const now = Date.now();
  return {
    id: `proj-${now}`,
    name: 'Live Stage Octapad Set',
    createdAt: now,
    updatedAt: now,
    activeKitIndex: 0,
    kits: createFactoryKits('8-basic'),
    masterVolume: 0.9,
    mixerEnabled: true,
  };
}
