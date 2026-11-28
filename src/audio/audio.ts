import { RECIPES, renderBank, type SoundName } from './synth.ts';

interface PlayOpts {
  /** 0..1 (and a little above for emphasis). */
  gain?: number;
  /** Playback rate (pitch); 1 = as rendered. */
  rate?: number;
  /** -1 (left) .. 1 (right). */
  pan?: number;
}

/** How many copies of a sound may overlap, and the minimum gap between triggers (seconds). */
const LIMITS: Partial<Record<SoundName, [number, number]>> = {
  wall: [4, 0.02],
  rubber: [4, 0.02],
  clack: [3, 0.03],
  spin: [3, 0.015],
  rollover: [3, 0.03],
  bumper: [3, 0.04],
  sling: [2, 0.05],
};

interface Loop {
  src: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode | null;
}

/**
 * Plays the procedural bank. The AudioContext is created up front and resumed by the first touch or key
 * (iOS Safari requires a user gesture). Everything goes through a master gain and a gentle compressor.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private voices = new Map<string, number[]>();
  private loops = new Map<string, Loop>();
  private muted = false;
  ready = false;

  constructor(muted: boolean) {
    this.muted = muted;
    const AC = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
      (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC({ latencyHint: 'interactive' });
    } catch {
      this.ctx = null;
      return;
    }
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;
    comp.connect(this.ctx.destination);
    this.master = this.ctx.createGain();
    this.master.gain.value = muted ? 0 : 0.9;
    this.master.connect(comp);
    // iOS: unlock on the first gesture (and again if the OS suspends us).
    const unlock = (): void => {
      void this.ctx?.resume();
    };
    for (const ev of ['pointerdown', 'touchend', 'keydown']) addEventListener(ev, unlock, { capture: true, passive: true });
  }

  /** Render the bank (offline; safe before any gesture). */
  async load(): Promise<void> {
    if (!this.ctx) return;
    const OAC = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext ??
      (globalThis as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!OAC) return;
    this.buffers = await renderBank((ch, len, rate) => new OAC(ch, len, rate));
    this.ready = true;
  }

  get bank(): ReadonlyMap<string, AudioBuffer> {
    return this.buffers;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.03);
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** Suspend while paused / hidden (silences loops too). */
  setPaused(p: boolean): void {
    if (!this.ctx) return;
    if (p) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  play(name: SoundName, opts: PlayOpts = {}): void {
    const ctx = this.ctx;
    const buf = this.buffers.get(name);
    if (!ctx || !buf || !this.master || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const [maxVoices, gap] = LIMITS[name] ?? [4, 0.01];
    const live = (this.voices.get(name) ?? []).filter((end) => end > now);
    if (live.length >= maxVoices) return;
    const lastStart = (this.voices.get(`${name}:t`) ?? [-1])[0];
    if (now - lastStart < gap) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const rate = opts.rate ?? 1;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = Math.max(0, Math.min(1.5, opts.gain ?? 1));
    src.connect(g);
    this.route(g, opts.pan ?? 0);
    src.start(now);
    live.push(now + buf.duration / rate);
    this.voices.set(name, live);
    this.voices.set(`${name}:t`, [now]);
  }

  /**
   * Continuous sounds (ball roll per ball, ramp rattle, magnet hum, dish motor): call every frame with the
   * level you want; a level of 0 silences (and eventually frees) the loop.
   */
  loop(key: string, name: SoundName, level: number, rate = 1, pan = 0): void {
    const ctx = this.ctx;
    const buf = this.buffers.get(name);
    if (!ctx || !buf || !this.master) return;
    let l = this.loops.get(key);
    if (!l) {
      if (level <= 0.001) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = RECIPES[name].dur;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      const p = this.route(gain, pan);
      src.start();
      l = { src, gain, pan: p };
      this.loops.set(key, l);
    }
    const t = ctx.currentTime;
    l.gain.gain.setTargetAtTime(this.muted ? 0 : Math.min(1, level), t, 0.04);
    l.src.playbackRate.setTargetAtTime(rate, t, 0.05);
    l.pan?.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.05);
  }

  /** Stop loops whose keys are not in `keep` (balls that drained). */
  pruneLoops(keep: Set<string>): void {
    for (const [k, l] of this.loops) {
      if (keep.has(k)) continue;
      l.gain.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.03);
      l.src.stop(this.ctx!.currentTime + 0.2);
      this.loops.delete(k);
    }
  }

  private route(node: AudioNode, pan: number): StereoPannerNode | null {
    const ctx = this.ctx!;
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p);
      p.connect(this.master!);
      return p;
    }
    node.connect(this.master!);
    return null;
  }
}
