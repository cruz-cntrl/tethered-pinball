// Procedural sound bank. Every sound is rendered at load time with an OfflineAudioContext from layered tones,
// filtered noise and envelopes: no samples, no 8-bit bleeps. Mixed for phone speakers: each impact carries a
// 300 Hz - 2.5 kHz "body" (an iPhone speaker reproduces almost nothing below ~300 Hz), with the low thump
// on top for headphones.

export const SAMPLE_RATE = 44100;

type Ctx = OfflineAudioContext;

interface Recipe {
  /** Seconds. */
  dur: number;
  /** Loops get their tail cross-faded into the head so they repeat without a click. */
  loop?: boolean;
  /** Peak level after normalisation (relative loudness inside the bank). */
  peak: number;
  build(c: Ctx, out: AudioNode): void;
}

// ---------------------------------------------------------------------------------------------------------
// Building blocks

let seed = 20261128;
function rand(): number {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}

/** A noise buffer source: white, pink-ish or brown. */
function noise(c: Ctx, dur: number, color: 'white' | 'pink' | 'brown' = 'white'): AudioBufferSourceNode {
  const len = Math.max(1, Math.ceil(dur * c.sampleRate));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = rand() * 2 - 1;
    if (color === 'white') d[i] = w;
    else if (color === 'pink') {
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    } else {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
  }
  const src = c.createBufferSource();
  src.buffer = buf;
  return src;
}

/** Exponential-decay envelope from `peak` at t0 (after an `attack`) to silence at t0 + dur. */
function envGain(c: Ctx, t0: number, attack: number, dur: number, peak: number, dest: AudioNode): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + Math.max(0.001, attack));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(attack + 0.002, dur));
  g.connect(dest);
  return g;
}

/** A tone with an exponential pitch glide and decay. */
function tone(c: Ctx, type: OscillatorType, f0: number, f1: number, t0: number, dur: number, peak: number, dest: AudioNode, attack = 0.002): OscillatorNode {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
  o.connect(envGain(c, t0, attack, dur, peak, dest));
  o.start(t0);
  o.stop(t0 + dur + 0.02);
  return o;
}

/** A filtered noise burst. */
function burst(c: Ctx, type: BiquadFilterType, freq: number, q: number, t0: number, dur: number, peak: number, dest: AudioNode, color: 'white' | 'pink' | 'brown' = 'white', attack = 0.001): void {
  const n = noise(c, dur + 0.05, color);
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  n.connect(f);
  f.connect(envGain(c, t0, attack, dur, peak, dest));
  n.start(t0);
}

/** Metallic ring: a cluster of inharmonic partials. */
function ring(c: Ctx, base: number, t0: number, dur: number, peak: number, dest: AudioNode): void {
  for (const [ratio, amp] of [[1, 1], [1.47, 0.6], [2.09, 0.45], [2.56, 0.3], [3.9, 0.18]] as const) {
    tone(c, 'sine', base * ratio, base * ratio * 0.995, t0, dur * (1 - ratio * 0.08), peak * amp, dest);
  }
}

/** A soft-clipping stage: turns a low thump into harmonics a phone speaker can play. */
function drive(c: Ctx, amount: number, dest: AudioNode): WaveShaperNode {
  const ws = c.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  ws.curve = curve;
  ws.connect(dest);
  return ws;
}

/**
 * A low thump voiced for phone speakers: the fundamental (felt on headphones) is driven into harmonics, and a
 * "bark" at three times the pitch carries the hit where an iPhone speaker can actually play it.
 */
function thump(c: Ctx, f0: number, f1: number, t0: number, dur: number, peak: number, dest: AudioNode): void {
  tone(c, 'sine', f0, f1, t0, dur * 0.8, peak * 0.3, drive(c, 6, dest));
  tone(c, 'triangle', f0 * 3, f1 * 3, t0, dur * 0.8, peak * 0.75, dest);
  tone(c, 'sine', f0 * 5, f1 * 5, t0, dur * 0.5, peak * 0.3, dest);
}

/** A detuned saw "brass" voice through a swelling low-pass: chords for stingers (not chiptune squares). */
function brass(c: Ctx, freq: number, t0: number, dur: number, peak: number, dest: AudioNode): void {
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.Q.value = 1.2;
  f.frequency.setValueAtTime(400, t0);
  f.frequency.exponentialRampToValueAtTime(2600, t0 + Math.min(0.12, dur * 0.3));
  f.frequency.exponentialRampToValueAtTime(700, t0 + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + 0.03);
  g.gain.setValueAtTime(peak, t0 + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  f.connect(g);
  g.connect(dest);
  for (const det of [-7, 0, 6]) {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = freq;
    o.detune.value = det;
    o.connect(f);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
}

/** Short radio static (the Halcyon broadcast). */
function stat(c: Ctx, t0: number, dur: number, peak: number, dest: AudioNode): void {
  const n = noise(c, dur + 0.05);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1800;
  bp.Q.value = 0.7;
  const trem = c.createGain();
  const lfo = c.createOscillator();
  lfo.type = 'square';
  lfo.frequency.value = 23;
  const depth = c.createGain();
  depth.gain.value = 0.5;
  lfo.connect(depth);
  depth.connect(trem.gain);
  trem.gain.value = 0.5;
  n.connect(bp);
  bp.connect(trem);
  trem.connect(envGain(c, t0, 0.01, dur, peak, dest));
  n.start(t0);
  lfo.start(t0);
  lfo.stop(t0 + dur + 0.05);
}

// Stingers sit an octave up (A4 = 0): their roots must land where a phone speaker plays.
const NOTE = (semis: number): number => 440 * Math.pow(2, semis / 12);

// ---------------------------------------------------------------------------------------------------------
// The bank

export const RECIPES: Record<string, Recipe> = {
  // Flipper solenoid: a hard clack, a thump and the bracket ringing.
  flipperUp: {
    dur: 0.28,
    peak: 0.95,
    build(c, o) {
      burst(c, 'bandpass', 2600, 1.4, 0, 0.018, 1, o);
      thump(c, 150, 70, 0, 0.09, 0.9, o);
      tone(c, 'triangle', 520, 300, 0, 0.06, 0.45, o);
      ring(c, 1150, 0.004, 0.16, 0.12, o);
    },
  },
  flipperDown: {
    dur: 0.12,
    peak: 0.45,
    build(c, o) {
      burst(c, 'bandpass', 1600, 1.2, 0, 0.012, 1, o);
      tone(c, 'triangle', 380, 250, 0, 0.05, 0.5, o);
    },
  },
  // Pop bumper: the coil fires (thump + clack) and the Tesla coil arcs.
  bumper: {
    dur: 0.32,
    peak: 0.95,
    build(c, o) {
      thump(c, 170, 80, 0, 0.08, 0.8, o);
      burst(c, 'bandpass', 2100, 1.3, 0, 0.02, 0.8, o);
      tone(c, 'sawtooth', 1400, 260, 0.004, 0.11, 0.25, o);
      stat(c, 0.01, 0.22, 0.4, o);
    },
  },
  // Slingshot: rubber thwack plus solenoid.
  sling: {
    dur: 0.25,
    peak: 0.85,
    build(c, o) {
      burst(c, 'bandpass', 1100, 0.7, 0, 0.035, 1, o, 'pink');
      thump(c, 220, 110, 0, 0.08, 0.5, o);
      tone(c, 'triangle', 640, 420, 0.005, 0.09, 0.45, o);
    },
  },
  // Ball on a steel rail: a bright tick and a short ring.
  wall: {
    dur: 0.14,
    peak: 0.7,
    build(c, o) {
      burst(c, 'highpass', 2500, 0.8, 0, 0.008, 0.7, o);
      ring(c, 2200, 0, 0.1, 0.25, o);
      tone(c, 'triangle', 900, 700, 0, 0.03, 0.35, o);
    },
  },
  // Ball on rubber: a dull thud.
  rubber: {
    dur: 0.12,
    peak: 0.6,
    build(c, o) {
      tone(c, 'sine', 420, 230, 0, 0.06, 0.8, o);
      burst(c, 'lowpass', 900, 0.7, 0, 0.025, 0.6, o, 'pink');
    },
  },
  // Steel on steel (multiball).
  clack: {
    dur: 0.1,
    peak: 0.7,
    build(c, o) {
      ring(c, 3100, 0, 0.07, 0.4, o);
      burst(c, 'bandpass', 4200, 1.5, 0, 0.006, 0.8, o);
      tone(c, 'triangle', 1200, 900, 0, 0.02, 0.3, o);
    },
  },
  // Drop target falling.
  drop: {
    dur: 0.22,
    peak: 0.8,
    build(c, o) {
      burst(c, 'bandpass', 1300, 1.0, 0, 0.02, 1, o);
      thump(c, 140, 90, 0.01, 0.1, 0.5, o);
      burst(c, 'bandpass', 700, 1.0, 0.012, 0.08, 0.6, o, 'pink');
      tone(c, 'triangle', 600, 420, 0, 0.04, 0.4, o);
    },
  },
  // Bank reset coil: a heavy clunk with a rattle.
  reset: {
    dur: 0.35,
    peak: 0.85,
    build(c, o) {
      thump(c, 120, 60, 0, 0.12, 0.9, o);
      burst(c, 'bandpass', 1100, 1.0, 0, 0.03, 0.8, o);
      for (let i = 0; i < 4; i++) burst(c, 'bandpass', 2000 + i * 300, 2, 0.04 + i * 0.035, 0.015, 0.25, o);
    },
  },
  // One spinner revolution: a light tick.
  spin: {
    dur: 0.05,
    peak: 0.4,
    build(c, o) {
      burst(c, 'bandpass', 3200, 2.0, 0, 0.006, 1, o);
      tone(c, 'triangle', 1500, 1300, 0, 0.015, 0.4, o);
    },
  },
  rollover: {
    dur: 0.06,
    peak: 0.35,
    build(c, o) {
      burst(c, 'bandpass', 2200, 2.0, 0, 0.008, 1, o);
      tone(c, 'sine', 700, 600, 0, 0.02, 0.3, o);
    },
  },
  // Stand-up target: a firm plastic tock.
  standup: {
    dur: 0.15,
    peak: 0.7,
    build(c, o) {
      tone(c, 'triangle', 760, 520, 0, 0.05, 0.8, o);
      burst(c, 'bandpass', 1800, 1.2, 0, 0.015, 0.7, o);
      thump(c, 180, 120, 0, 0.05, 0.4, o);
    },
  },
  // Ball dropping into a saucer / scoop.
  holeEnter: {
    dur: 0.4,
    peak: 0.8,
    build(c, o) {
      thump(c, 110, 70, 0, 0.12, 0.45, o);
      burst(c, 'bandpass', 650, 0.8, 0, 0.1, 0.8, o, 'pink');
      tone(c, 'triangle', 520, 380, 0, 0.06, 0.4, o);
      for (let i = 0; i < 3; i++) burst(c, 'bandpass', 1400, 1.5, 0.06 + i * 0.05, 0.02, 0.3 / (i + 1), o);
    },
  },
  // Kicker firing the ball out (saucer, scoop, kickback).
  eject: {
    dur: 0.3,
    peak: 0.95,
    build(c, o) {
      burst(c, 'lowpass', 2200, 0.9, 0, 0.03, 1, o);
      burst(c, 'bandpass', 900, 1.0, 0, 0.05, 0.6, o);
      thump(c, 160, 70, 0, 0.12, 0.6, o);
      ring(c, 880, 0.005, 0.18, 0.2, o);
    },
  },
  // Plunger: the spring releases and the rod slams the stop.
  plunger: {
    dur: 0.45,
    peak: 0.85,
    build(c, o) {
      const vib = c.createOscillator();
      vib.frequency.value = 38;
      const vibAmt = c.createGain();
      vibAmt.gain.value = 40;
      vib.connect(vibAmt);
      const spring = tone(c, 'triangle', 340, 240, 0, 0.35, 0.4, o);
      vibAmt.connect(spring.frequency);
      vib.start(0);
      vib.stop(0.4);
      burst(c, 'lowpass', 1500, 0.8, 0.02, 0.04, 0.9, o, 'pink');
      thump(c, 130, 70, 0.02, 0.1, 0.7, o);
    },
  },
  // A ball leaving the playfield.
  drain: {
    dur: 0.6,
    peak: 0.8,
    build(c, o) {
      thump(c, 95, 50, 0, 0.25, 0.9, o);
      burst(c, 'bandpass', 500, 0.9, 0, 0.3, 0.6, o, 'pink');
      ring(c, 460, 0.05, 0.4, 0.12, o);
      tone(c, 'triangle', 660, 440, 0.02, 0.35, 0.35, o);
    },
  },
  // The knocker: extra ball.
  knocker: {
    dur: 0.5,
    peak: 1,
    build(c, o) {
      thump(c, 90, 55, 0, 0.18, 1, o);
      burst(c, 'lowpass', 1200, 0.9, 0, 0.04, 1, o, 'pink');
      tone(c, 'triangle', 240, 200, 0, 0.3, 0.5, o);
      ring(c, 610, 0.003, 0.35, 0.2, o);
    },
  },
  tilt: {
    dur: 1.0,
    peak: 0.8,
    build(c, o) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1600;
      f.connect(envGain(c, 0, 0.01, 0.95, 1, o));
      for (const fr of [220, 330, 494]) {
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = fr;
        osc.connect(f);
        osc.start(0);
        osc.stop(1);
      }
    },
  },
  warning: {
    dur: 0.35,
    peak: 0.6,
    build(c, o) {
      for (let i = 0; i < 2; i++) tone(c, 'sawtooth', 330, 320, i * 0.15, 0.1, 0.25, drive(c, 1.5, o));
    },
  },

  // ---- Stingers (short, layered: brass chords, chimes, static) --------------------------------------------
  skillShot: {
    dur: 0.9,
    peak: 0.8,
    build(c, o) {
      [0, 4, 7, 12].forEach((s, i) => brass(c, NOTE(s + 12), i * 0.06, 0.5, 0.18, o));
      ring(c, 1760, 0.24, 0.6, 0.12, o);
    },
  },
  combo: {
    dur: 0.4,
    peak: 0.6,
    build(c, o) {
      brass(c, NOTE(7 + 12), 0, 0.14, 0.25, o);
      brass(c, NOTE(12 + 12), 0.09, 0.25, 0.25, o);
    },
  },
  jackpot: {
    dur: 1.3,
    peak: 0.95,
    build(c, o) {
      stat(c, 0, 0.18, 0.5, o);
      [0, 4, 7].forEach((s) => brass(c, NOTE(s), 0.12, 0.45, 0.16, o));
      [5, 9, 12].forEach((s) => brass(c, NOTE(s), 0.5, 0.75, 0.16, o));
      thump(c, 110, 55, 0.12, 0.3, 0.6, o);
    },
  },
  superJackpot: {
    dur: 2.0,
    peak: 1,
    build(c, o) {
      stat(c, 0, 0.25, 0.6, o);
      [0, 4, 7].forEach((s) => brass(c, NOTE(s), 0.15, 0.4, 0.15, o));
      [2, 5, 9].forEach((s) => brass(c, NOTE(s), 0.5, 0.4, 0.15, o));
      [4, 7, 11, 16].forEach((s) => brass(c, NOTE(s), 0.85, 1.1, 0.13, o));
      thump(c, 90, 45, 0.85, 0.5, 0.7, o);
      ring(c, 1320, 0.85, 1.0, 0.1, o);
    },
  },
  missionStart: {
    dur: 1.5,
    peak: 0.85,
    build(c, o) {
      stat(c, 0, 0.35, 0.6, o);
      brass(c, NOTE(-12), 0.25, 1.2, 0.25, o);
      brass(c, NOTE(-5), 0.25, 1.2, 0.18, o);
      tone(c, 'sine', 880, 880, 0.3, 0.12, 0.2, o);
      tone(c, 'sine', 880, 880, 0.5, 0.12, 0.2, o);
    },
  },
  missionComplete: {
    dur: 1.6,
    peak: 0.95,
    build(c, o) {
      [-5, 0, 4].forEach((s) => brass(c, NOTE(s), 0, 0.35, 0.15, o));
      [0, 4, 7, 12].forEach((s) => brass(c, NOTE(s), 0.35, 1.2, 0.14, o));
      ring(c, 1046, 0.35, 1.1, 0.1, o);
    },
  },
  missionFailed: {
    dur: 1.1,
    peak: 0.7,
    build(c, o) {
      [0, 3].forEach((s) => brass(c, NOTE(s - 5), 0, 0.4, 0.17, o));
      [-1, 2].forEach((s) => brass(c, NOTE(s - 7), 0.35, 0.7, 0.17, o));
      stat(c, 0.5, 0.4, 0.3, o);
    },
  },
  // Multiball: an air-raid siren rising and falling over the alarm bell.
  multiball: {
    dur: 1.8,
    peak: 0.95,
    build(c, o) {
      const s = c.createOscillator();
      s.type = 'sawtooth';
      s.frequency.setValueAtTime(380, 0);
      for (let i = 0; i < 3; i++) {
        s.frequency.exponentialRampToValueAtTime(900, i * 0.55 + 0.3);
        s.frequency.exponentialRampToValueAtTime(420, i * 0.55 + 0.55);
      }
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 2200;
      s.connect(f);
      f.connect(envGain(c, 0, 0.05, 1.75, 0.5, o));
      s.start(0);
      s.stop(1.8);
      for (let i = 0; i < 8; i++) ring(c, 1250, i * 0.2, 0.18, 0.12, o);
    },
  },
  lock: {
    dur: 0.8,
    peak: 0.85,
    build(c, o) {
      thump(c, 120, 60, 0, 0.15, 0.8, o);
      burst(c, 'bandpass', 900, 1.2, 0, 0.05, 0.7, o);
      [0, 7].forEach((s, i) => brass(c, NOTE(s), 0.1 + i * 0.12, 0.45, 0.2, o));
    },
  },
  ballSaved: {
    dur: 0.8,
    peak: 0.7,
    build(c, o) {
      ring(c, 988, 0, 0.5, 0.25, o);
      ring(c, 1318, 0.16, 0.6, 0.25, o);
    },
  },
  gameStart: {
    dur: 1.2,
    peak: 0.8,
    build(c, o) {
      stat(c, 0, 0.3, 0.5, o);
      [0, 7, 12].forEach((s, i) => brass(c, NOTE(s - 12), 0.2 + i * 0.12, 0.7, 0.2, o));
    },
  },
  gameOver: {
    dur: 1.8,
    peak: 0.8,
    build(c, o) {
      [7, 3, 0, -5].forEach((s, i) => brass(c, NOTE(s), i * 0.25, 0.6, 0.2, o));
      stat(c, 1.0, 0.7, 0.35, o);
    },
  },
  // Bosses.
  bossStart: {
    dur: 2.4,
    peak: 1,
    build(c, o) {
      stat(c, 0, 0.6, 0.7, o);
      const n = noise(c, 2.4, 'pink');
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3;
      bp.frequency.setValueAtTime(300, 0.3);
      bp.frequency.exponentialRampToValueAtTime(1400, 1.6);
      bp.frequency.exponentialRampToValueAtTime(500, 2.3);
      n.connect(bp);
      bp.connect(envGain(c, 0.3, 0.6, 2.35, 0.7, drive(c, 2.5, o)));
      n.start(0);
      brass(c, NOTE(-17), 0.4, 1.9, 0.25, o);
      brass(c, NOTE(-16), 0.4, 1.9, 0.2, o); // a semitone rub: menace
      thump(c, 70, 40, 0.4, 0.8, 0.8, o);
    },
  },
  bossHit: {
    dur: 0.45,
    peak: 0.9,
    build(c, o) {
      ring(c, 520, 0, 0.35, 0.3, o);
      thump(c, 130, 60, 0, 0.15, 0.8, o);
      stat(c, 0.02, 0.2, 0.5, o);
    },
  },
  bossDefeated: {
    dur: 3.2,
    peak: 1,
    build(c, o) {
      stat(c, 0, 0.8, 0.8, o);
      thump(c, 80, 30, 0, 1.0, 1, o);
      [0, 4, 7].forEach((s) => brass(c, NOTE(s), 0.9, 0.5, 0.14, o));
      [5, 9, 12].forEach((s) => brass(c, NOTE(s), 1.3, 0.5, 0.14, o));
      [7, 12, 16, 19].forEach((s) => brass(c, NOTE(s), 1.7, 1.4, 0.12, o));
      ring(c, 1568, 1.7, 1.4, 0.12, o);
    },
  },
  unlock: {
    dur: 1.6,
    peak: 0.85,
    build(c, o) {
      [12, 16, 19, 24, 28].forEach((s, i) => ring(c, NOTE(s), i * 0.1, 0.9, 0.12, o));
      brass(c, NOTE(0), 0.4, 1.1, 0.18, o);
    },
  },
  // Zombie moan accent (the horde cleared, the Hound Round): a formant-filtered groan.
  moan: {
    dur: 1.2,
    peak: 0.7,
    build(c, o) {
      const src = c.createOscillator();
      src.type = 'sawtooth';
      src.frequency.setValueAtTime(110, 0);
      src.frequency.linearRampToValueAtTime(95, 0.6);
      src.frequency.linearRampToValueAtTime(82, 1.15);
      const env = envGain(c, 0, 0.25, 1.15, 0.6, o);
      for (const [f, q] of [[600, 6], [1040, 7], [2250, 8]] as const) {
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(f, 0);
        bp.frequency.linearRampToValueAtTime(f * 0.8, 1.1);
        bp.Q.value = q;
        src.connect(bp);
        bp.connect(env);
      }
      src.start(0);
      src.stop(1.2);
    },
  },

  // ---- Loops ------------------------------------------------------------------------------------------------
  // Ball rolling on the playfield: low rumble with a mid "grain" (pitch and level follow the ball's speed).
  roll: {
    dur: 1.0,
    loop: true,
    peak: 0.6,
    build(c, o) {
      const n = noise(c, 1.2, 'brown');
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 500;
      const rumble = c.createGain();
      rumble.gain.value = 0.35;
      n.connect(lp);
      lp.connect(rumble);
      rumble.connect(o);
      const g = noise(c, 1.2, 'pink');
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 950;
      bp.Q.value = 1.2;
      const gg = c.createGain();
      gg.gain.value = 1.4;
      g.connect(bp);
      bp.connect(gg);
      gg.connect(o);
      n.start(0);
      g.start(0);
    },
  },
  // Ball on a wire/plastic ramp: a rattling chatter.
  rampRoll: {
    dur: 1.0,
    loop: true,
    peak: 0.55,
    build(c, o) {
      const n = noise(c, 1.2, 'pink');
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400;
      bp.Q.value = 0.8;
      n.connect(bp);
      bp.connect(o);
      n.start(0);
      for (let t = 0; t < 1.1; t += 0.028 + rand() * 0.02) burst(c, 'highpass', 3000, 0.7, t, 0.006, 0.5 * rand() + 0.2, o);
    },
  },
  // Signal Magnet energised: mains hum with harmonics a phone can play.
  magnetHum: {
    dur: 1.0,
    loop: true,
    peak: 0.5,
    build(c, o) {
      [120, 240, 360, 480, 600, 720].forEach((f, i) => {
        const osc = c.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        const g = c.createGain();
        g.gain.value = [0.12, 0.3, 0.45, 0.35, 0.3, 0.2][i];
        osc.connect(g);
        g.connect(o);
        osc.start(0);
        osc.stop(1.2);
      });
      const n = noise(c, 1.2);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2400;
      bp.Q.value = 4;
      const g = c.createGain();
      g.gain.value = 0.15;
      n.connect(bp);
      bp.connect(g);
      g.connect(o);
      n.start(0);
    },
  },
  // Radar Dish motor: a whirring drone (rate follows the dish speed).
  dish: {
    dur: 1.0,
    loop: true,
    peak: 0.4,
    build(c, o) {
      const n = noise(c, 1.2, 'pink');
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 700;
      bp.Q.value = 2;
      const trem = c.createGain();
      trem.gain.value = 0.6;
      const lfo = c.createOscillator();
      lfo.frequency.value = 12; // twelve whirs a second; a whole number per loop keeps the seam clean
      const depth = c.createGain();
      depth.gain.value = 0.4;
      lfo.connect(depth);
      depth.connect(trem.gain);
      n.connect(bp);
      bp.connect(trem);
      trem.connect(o);
      n.start(0);
      lfo.start(0);
      lfo.stop(1.2);
      tone(c, 'triangle', 330, 330, 0, 1.2, 0.15, o, 0.05);
    },
  },
};

export type SoundName = keyof typeof RECIPES;

const LOOP_FADE = 0.08;

/** Render every recipe. Runs before any user gesture (offline contexts are not subject to autoplay rules). */
export async function renderBank(make: (channels: number, length: number, rate: number) => OfflineAudioContext): Promise<Map<string, AudioBuffer>> {
  const out = new Map<string, AudioBuffer>();
  await Promise.all(
    Object.entries(RECIPES).map(async ([name, r]) => {
      const extra = r.loop ? LOOP_FADE : 0.02;
      const c = make(1, Math.ceil((r.dur + extra) * SAMPLE_RATE), SAMPLE_RATE);
      // Phone voicing for the whole bank: trim the deep lows ~12 dB (headphones still get them).
      const shelf = c.createBiquadFilter();
      shelf.type = 'lowshelf';
      shelf.frequency.value = 260;
      shelf.gain.value = -12;
      shelf.connect(c.destination);
      const master = c.createGain();
      master.connect(shelf);
      r.build(c, master);
      const buf = await c.startRendering();
      finish(buf, r);
      out.set(name, buf);
    }),
  );
  return out;
}

/** Normalise to the recipe's peak, fade the tail, and make loops seamless. */
function finish(buf: AudioBuffer, r: Recipe): void {
  const d = buf.getChannelData(0);
  let max = 0;
  for (let i = 0; i < d.length; i++) {
    if (!Number.isFinite(d[i])) d[i] = 0;
    max = Math.max(max, Math.abs(d[i]));
  }
  const k = max > 0 ? r.peak / max : 0;
  for (let i = 0; i < d.length; i++) d[i] *= k;
  const fade = Math.floor(LOOP_FADE * buf.sampleRate);
  if (r.loop) {
    // Cross-fade the extra tail into the head (equal power): sample `dur` loops back to sample 0 seamlessly.
    const n = Math.floor(r.dur * buf.sampleRate);
    for (let i = 0; i < fade && n + i < d.length; i++) {
      const t = i / fade;
      d[i] = d[i] * Math.sin((t * Math.PI) / 2) + d[n + i] * Math.cos((t * Math.PI) / 2);
    }
  } else {
    const tail = Math.min(fade, d.length);
    for (let i = 0; i < tail; i++) d[d.length - 1 - i] *= i / tail;
  }
}
