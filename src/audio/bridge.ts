import type { Ball, PinEvent, World } from '../physics/world.ts';
import type { AudioEngine } from './audio.ts';
import type { SoundName } from './synth.ts';

const CUES = new Set<string>([
  'gameStart', 'gameOver', 'knocker', 'tilt', 'warning', 'ballSaved', 'skillShot', 'combo', 'jackpot', 'superJackpot',
  'missionStart', 'missionComplete', 'missionFailed', 'multiball', 'lock', 'moan', 'bossStart', 'bossHit',
  'bossDefeated', 'unlock',
]);

/**
 * Turns physics and game activity into sound: impacts by surface and speed, element events, flipper coils,
 * the plunger, rule cues, and the continuous loops (ball roll, ramp rattle, magnet hum, dish motor).
 */
export class SoundBridge {
  private readonly audio: AudioEngine;
  private readonly world: World;
  private readonly width: number;
  private flipperState = new Map<number, boolean>();
  private plungerReleasing = false;

  constructor(audio: AudioEngine, world: World) {
    this.audio = audio;
    this.world = world;
    this.width = world.table.width;
  }

  /** Stereo position from the ball's x (kept narrow: phones have little stereo spread). */
  private pan(b: Ball | null): number {
    return b ? ((b.x / this.width) * 2 - 1) * 0.6 : 0;
  }

  /** Raw impacts reported by the physics. */
  impact(tag: string, speed: number, ball: Ball): void {
    if (tag === 'drain' || tag === 'lost') return;
    const level = Math.min(1, speed / 18);
    if (level < 0.06) return;
    let name: SoundName;
    if (tag === 'ball') name = 'clack';
    else if (tag.startsWith('flipper') || tag.startsWith('sling') || tag.startsWith('deflector') || tag === 'post' || tag === 'testPost') name = 'rubber';
    else if (tag.startsWith('bumper') || tag.startsWith('cap') || tag.startsWith('array') || tag.includes(':')) return; // their own events play
    else if (tag === 'plunger') return;
    else name = 'wall';
    this.audio.play(name, { gain: 0.25 + level * 0.75, rate: 0.9 + level * 0.25, pan: this.pan(ball) });
  }

  /** Element events. */
  event(e: PinEvent): void {
    const pan = this.pan(e.ball);
    const map: Partial<Record<PinEvent['type'], SoundName>> = {
      bumper: 'bumper',
      sling: 'sling',
      drop: 'drop',
      bankReset: 'reset',
      spinnerRev: 'spin',
      rollover: 'rollover',
      holeEnter: 'holeEnter',
      holeEject: 'eject',
      kickback: 'eject',
      standup: 'standup',
      drain: 'drain',
      ballSearch: 'reset',
      ramp: 'holeEnter',
    };
    const name = map[e.type];
    if (!name) return;
    const rate = e.type === 'spinnerRev' ? 0.9 + Math.min(0.4, e.speed / 120) : e.type === 'ramp' ? 1.3 : 1;
    this.audio.play(name, { gain: e.type === 'kickback' ? 1.3 : 1, rate, pan });
  }

  /** Rule cues from the Game. */
  cue(name: string): void {
    if (CUES.has(name)) this.audio.play(name as SoundName, { gain: 1 });
  }

  /** Once per frame: flipper coils, the plunger and the loops. */
  frame(): void {
    const w = this.world;
    w.flippers.forEach((f, i) => {
      const was = this.flipperState.get(i) ?? false;
      if (f.pressed !== was) {
        const pan = ((f.px / this.width) * 2 - 1) * 0.5;
        this.audio.play(f.pressed ? 'flipperUp' : 'flipperDown', { gain: f.pressed ? 1 : 0.6, pan, rate: i >= 2 ? 1.15 : 1 });
        this.flipperState.set(i, f.pressed);
      }
    });
    if (w.plunger.isReleasing && !this.plungerReleasing) this.audio.play('plunger', { gain: 0.6 + w.plunger.pull * 0.5, pan: 0.7 });
    this.plungerReleasing = w.plunger.isReleasing;

    const keep = new Set<string>();
    for (const b of w.balls) {
      if (!b.active || b.captive) continue;
      // Two loops per ball, cross-faded as it moves between the playfield and a ramp.
      const roll = `ball${b.id}:roll`;
      const rattle = `ball${b.id}:ramp`;
      keep.add(roll);
      keep.add(rattle);
      const sp = b.speed;
      const onField = !b.ramp && !b.held;
      this.audio.loop(roll, 'roll', onField ? Math.min(0.7, (sp / 25) ** 0.8) : 0, 0.6 + Math.min(1.2, sp / 20), this.pan(b));
      this.audio.loop(rattle, 'rampRoll', b.ramp ? Math.min(0.9, sp / 18) : 0, 0.8 + Math.min(0.6, sp / 40), this.pan(b));
    }
    for (const m of w.magnets) {
      const key = `magnet${m.def.id}`;
      keep.add(key);
      this.audio.loop(key, 'magnetHum', m.active ? 0.55 : 0, 1, 0);
    }
    for (const d of w.discs) {
      const key = `dish${d.def.id}`;
      keep.add(key);
      this.audio.loop(key, 'dish', Math.min(0.5, Math.abs(d.omega) / 30), 0.6 + Math.abs(d.omega) / 25, 0);
    }
    this.audio.pruneLoops(keep);
  }
}
