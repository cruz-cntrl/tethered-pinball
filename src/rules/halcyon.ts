import type { PinEvent } from '../physics/world.ts';
import { fmt, type DmdFrame, type Game, type TableRules } from '../game/game.ts';

// Halcyon Signal Station rules ("Cut the Signal"). See GAME_DESIGN.md "Second machine".
//
//   Array stand-ups decode keypad digits (4 lit = 1 digit; 4 digits = the code).
//   Looping both orbits lights a Relay Pylon at the Control Room; three pylon missions use the toys.
//   Clearing the FUSE bank powers the Generator; at full power the Generator scoop starts Overload multiball.
//   Three pylons + the code light the Mother Transmitter at the Control Room: the final boss.

type Shot = 'orbitL' | 'orbitR' | 'antenna' | 'fuses' | 'generator' | 'control' | 'array';

const SCORE = {
  bumper: 7_500,
  sling: 1_000,
  spinnerRev: 2_500,
  lane: 10_000,
  inlane: 10_000,
  outlane: 25_000,
  drop: 15_000,
  bank: 100_000,
  ramp: 200_000,
  orbit: 120_000,
  standup: 25_000,
  digit: 250_000,
  hole: 75_000,
  skillShot: 750_000,
  combo: 150_000,
  jackpot: 750_000,
  jackpotStep: 250_000,
  superJackpot: 3_000_000,
  motherDestroyed: 50_000_000,
} as const;

interface Pylon {
  id: string;
  name: string;
  brief: string;
  seconds: number;
  goal: number;
  reward: number;
}

const PYLONS: Pylon[] = [
  { id: 'north', name: 'PYLON NORTH', brief: 'HOLD THE LINE: ANTENNA x3', seconds: 30, goal: 3, reward: 2_000_000 },
  { id: 'east', name: 'PYLON EAST', brief: 'STATIC STORM: 25 CAPACITORS', seconds: 30, goal: 25, reward: 2_500_000 },
  { id: 'west', name: 'PYLON WEST', brief: 'MAGNET LOCK: ARRAY x4', seconds: 40, goal: 4, reward: 3_000_000 },
];

const LANES = ['A', 'M', 'P'];
const SAFE_LANES = ['outlaneL', 'inlaneL', 'inlaneR', 'outlaneR'];
const COMBO_WINDOW = 3;
const DISH_NORMAL = 9;
const DISH_FAST = 22;
const MOTHER_HEALTH = 200;
const PULSE_EVERY = 20;
const PULSE_LENGTH = 2.5;
const ARROWS: Record<Shot, string> = {
  orbitL: 'arrowOrbitL',
  orbitR: 'arrowOrbitR',
  antenna: 'arrowAntenna',
  fuses: 'arrowFuse',
  generator: 'arrowGenerator',
  control: 'arrowControl',
  array: 'arrowArray',
};
const MOTHER_DAMAGE: Partial<Record<Shot, number>> = { antenna: 15, orbitL: 10, orbitR: 10, generator: 12, fuses: 20, control: 10, array: 6 };

export interface HalcyonOptions {
  /** Start with every pylon and digit done (testing the Mother Transmitter). */
  motherReady?: boolean;
}

export class HalcyonRules implements TableRules {
  readonly tableId = 'halcyon';
  readonly title = 'HALCYON STATION';
  private readonly opts: HalcyonOptions;

  // Per game
  digits = 0;
  array = new Set<number>();
  pylonsDone = new Set<string>();
  pylonIndex = 0;
  orbitsSwept = new Set<string>();
  pylonLit = false;
  power = 0;
  extraBallFromPylons = false;
  extraBallFromSuper = false;
  /** Pylons secured in this game (the extra ball comes from the second of these). */
  pylonsThisGame = 0;
  motherReady = false;
  // Per ball / modes
  lanes = new Set<string>();
  safe = new Set<string>();
  skillLane = 0;
  skillLive = false;
  plungeTime = 0;
  pylon: { def: Pylon; timeLeft: number; progress: number } | null = null;
  overload: { jackpots: number; superLit: boolean } | null = null;
  mother: { health: number; pulseIn: number; pulsing: number; addABall: boolean } | null = null;
  lastShot: { shot: Shot; at: number } | null = null;
  combo = 0;
  private resetAt = new Map<string, number>();

  constructor(opts: HalcyonOptions = {}) {
    this.opts = opts;
  }

  setup(g: Game): void {
    // Pylons and keypad digits are a campaign: logged on the device until the Mother Transmitter falls.
    const ready = !!this.opts.motherReady;
    const log = g.progress.campaign[this.tableId];
    this.digits = ready ? 4 : (log?.digits ?? 0);
    this.pylonsDone = new Set((ready ? PYLONS.map((p) => p.id) : (log?.done ?? [])).filter((id) => PYLONS.some((p) => p.id === id)));
    this.pylonIndex = this.nextPylon();
    this.motherReady = this.pylonsDone.size === PYLONS.length && this.digits === 4;
    this.pylonsThisGame = 0;
    if (this.motherReady) g.message('THE MOTHER TRANSMITTER', 'SHOOT THE CONTROL ROOM', 3, 3);
    else if (this.pylonsDone.size || this.digits) g.message('STATION LOG', `PYLONS ${this.pylonsDone.size}/3  CODE ${this.digits}/4`, 2.5, 3);
    this.array.clear();
    this.orbitsSwept.clear();
    this.pylonLit = false;
    this.power = 0;
    this.extraBallFromPylons = false;
    this.extraBallFromSuper = false;
    this.lanes.clear();
    this.safe.clear();
    for (const k of g.world.kickbacks) k.armed = true;
  }

  ballStart(g: Game): void {
    this.skillLane = Math.floor(Math.random() * LANES.length);
    this.skillLive = true;
    this.plungeTime = g.time;
    this.pylon = null;
    this.overload = null;
    this.mother = null;
    this.combo = 0;
    this.lastShot = null;
    this.setMagnet(g, false);
    this.setDish(g, DISH_NORMAL);
    g.mood = 'normal';
  }

  private setMagnet(g: Game, on: boolean): void {
    for (const m of g.world.magnets) m.active = on;
  }

  private setDish(g: Game, omega: number): void {
    for (const d of g.world.discs) d.omega = omega;
  }

  // ---------------------------------------------------------------------------------------------------------

  event(g: Game, e: PinEvent): void {
    switch (e.type) {
      case 'bumper':
        g.add(SCORE.bumper * (this.pylon?.def.id === 'east' ? 5 : 1));
        g.count('bumpers');
        if (this.pylon?.def.id === 'east') this.pylonProgress(g, 1);
        if (this.mother) this.damage(g, 1, null);
        break;
      case 'sling':
        g.add(SCORE.sling);
        break;
      case 'spinnerRev':
        g.add(SCORE.spinnerRev);
        break;
      case 'rollover':
        this.rollover(g, e);
        break;
      case 'drop':
        g.add(SCORE.drop);
        g.count('targets');
        break;
      case 'bankDown':
        g.add(SCORE.bank);
        this.shot(g, 'fuses');
        this.resetAt.set(e.id, g.time + 1.5);
        break;
      case 'ramp':
        g.add(SCORE.ramp + 25_000 * g.stat('ramps'));
        g.count('ramps');
        this.shot(g, 'antenna');
        break;
      case 'standup':
        this.standup(g, Number(e.id.replace('array', '')));
        break;
      case 'holeEnter':
        g.add(SCORE.hole);
        this.shot(g, e.id === 'generator' ? 'generator' : 'control');
        break;
      case 'kickback':
        g.message('KICKBACK', 'SAVED!', 1.4, 3);
        break;
      default:
        break;
    }
  }

  private rollover(g: Game, e: PinEvent): void {
    const id = e.id;
    if (id.startsWith('lane')) {
      const letter = id.slice(4);
      g.add(SCORE.lane);
      if (this.skillLive) {
        this.skillLive = false;
        if (LANES[this.skillLane] === letter) {
          g.award('SKILL SHOT', SCORE.skillShot, 2, 4);
          g.cue('skillShot');
        }
      }
      this.lanes.add(letter);
      if (this.lanes.size === LANES.length) {
        this.lanes.clear();
        g.bonusX = Math.min(6, g.bonusX + 1);
        g.message('A-M-P COMPLETE', `BONUS ${g.bonusX}X`, 1.8, 3);
      }
      return;
    }
    if ((id === 'orbitL' || id === 'orbitR') && e.ball && e.ball.vy > 0) {
      g.add(SCORE.orbit);
      g.count('orbits');
      this.shot(g, id);
      return;
    }
    if (SAFE_LANES.includes(id)) {
      g.add(id.startsWith('out') ? SCORE.outlane : SCORE.inlane);
      this.safe.add(id);
      if (this.safe.size === SAFE_LANES.length) {
        this.safe.clear();
        const kb = g.world.kickbacks[0];
        if (kb && !kb.armed) {
          kb.armed = true;
          g.message('KICKBACK', 'RELIT', 1.6, 3);
        } else {
          g.award('LANES COMPLETE', 50_000);
        }
      }
    }
  }

  private standup(g: Game, i: number): void {
    g.add(SCORE.standup);
    g.count('standups');
    if (this.pylon?.def.id === 'west') this.pylonProgress(g, 1);
    if (this.mother) this.damage(g, MOTHER_DAMAGE.array!, 'array');
    this.array.add(i);
    if (this.array.size < 4) return;
    this.array.clear();
    this.shot(g, 'array');
    if (this.overload?.superLit) {
      this.overload.superLit = false;
      this.overload.jackpots = 0;
      g.award('SUPER JACKPOT', SCORE.superJackpot, 3, 6);
      g.cue('superJackpot');
      if (!this.extraBallFromSuper) {
        this.extraBallFromSuper = true;
        g.awardExtraBall();
      }
      return;
    }
    if (this.digits < 4) {
      this.digits++;
      const code = '7319'.slice(0, this.digits).padEnd(4, '-');
      g.award(`CODE ${code}`, SCORE.digit, 2, 4);
      g.cue('skillShot');
      if (this.digits === 4) g.message('KEYPAD CODE', 'COMPLETE', 2, 4);
      this.logCampaign(g);
      this.checkMotherReady(g);
    }
  }

  /** A major shot: combos, pylon lighting, modes. */
  private shot(g: Game, shot: Shot): void {
    if (shot !== 'generator' && shot !== 'control') {
      if (this.lastShot && g.time - this.lastShot.at < COMBO_WINDOW) {
        this.combo++;
        g.award(`${this.combo + 1}-WAY COMBO`, SCORE.combo * this.combo, 1.4, 3);
        g.cue('combo');
        if (this.combo === 2 && g.pfx < 5) {
          g.pfx++;
          g.pfxTime = 30;
          g.message(`${g.pfx}X PLAYFIELD`, '30 SECONDS', 2, 4);
        }
      } else {
        this.combo = 0;
      }
      this.lastShot = { shot, at: g.time };
    }

    if (this.mother) {
      this.motherShot(g, shot);
      return;
    }
    if (shot === 'control') {
      this.control(g);
      return;
    }
    if (shot === 'generator') {
      this.generator(g);
      return;
    }
    if (shot === 'fuses' && this.power < 3) {
      this.power++;
      g.message('GENERATOR', this.power === 3 ? 'FULL POWER: SHOOT THE GENERATOR' : `POWER ${this.power} / 3`, 1.8, 3);
    }
    if (this.overload && (shot === 'antenna' || shot === 'orbitR')) {
      const value = SCORE.jackpot + SCORE.jackpotStep * this.overload.jackpots;
      this.overload.jackpots++;
      g.award('JACKPOT', value, 2, 5);
      g.cue('jackpot');
      if (this.overload.jackpots >= 2 && !this.overload.superLit) {
        this.overload.superLit = true;
        g.message('SUPER JACKPOT', 'LIGHT ALL 4 ARRAY TARGETS', 2, 4);
      }
    }
    if (this.pylon?.def.id === 'north' && shot === 'antenna') this.pylonProgress(g, 1);
    // Sweep both orbits to light a pylon.
    if ((shot === 'orbitL' || shot === 'orbitR') && !this.pylonLit && !this.pylon && this.pylonIndex < PYLONS.length) {
      this.orbitsSwept.add(shot);
      if (this.orbitsSwept.size === 2) {
        this.orbitsSwept.clear();
        this.pylonLit = true;
        g.message('ORBITS SWEPT', 'PYLON READY AT CONTROL', 2, 3);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------------
  // Control Room: pylons and the Mother Transmitter

  private control(g: Game): void {
    const hole = g.world.holes.find((h) => h.def.id === 'control');
    if (this.motherReady && !this.pylon && !this.overload) {
      if (hole) hole.holdFor = 3;
      this.startMother(g);
      return;
    }
    if (this.pylonLit && !this.pylon && !this.overload) {
      const def = PYLONS[this.pylonIndex];
      this.pylonLit = false;
      this.pylon = { def, timeLeft: def.seconds, progress: 0 };
      if (hole) hole.holdFor = 2.5;
      g.message(def.name, def.brief, 2.6, 5);
      g.cue('missionStart');
      g.grantBallSave(6);
      if (def.id === 'north') this.setDish(g, DISH_FAST);
      if (def.id === 'east') g.mood = 'storm';
      return;
    }
    g.message('CONTROL ROOM', fmt(SCORE.hole * g.pfx), 1.2, 2);
  }

  private pylonProgress(g: Game, by: number): void {
    const p = this.pylon;
    if (!p) return;
    p.progress += by;
    if (p.progress < p.def.goal) {
      if (p.def.id !== 'east' || p.progress % 5 === 0) g.message(p.def.name, `${p.progress} / ${p.def.goal}`, 1.0, 2);
      return;
    }
    this.endPylon(g);
    this.pylonsDone.add(p.def.id);
    this.pylonIndex = this.nextPylon();
    this.pylonsThisGame++;
    this.logCampaign(g);
    g.count('pylons');
    g.award(`${p.def.name} SECURED`, p.def.reward, 2.6, 6);
    g.cue('missionComplete');
    if (this.pylonsThisGame === 2 && !this.extraBallFromPylons) {
      this.extraBallFromPylons = true;
      g.awardExtraBall();
    }
    this.checkMotherReady(g);
  }

  /** First pylon not yet secured (PYLONS.length when all are). */
  private nextPylon(): number {
    const i = PYLONS.findIndex((p) => !this.pylonsDone.has(p.id));
    return i < 0 ? PYLONS.length : i;
  }

  /** Save secured pylons and decoded digits to the device. */
  private logCampaign(g: Game): void {
    g.progress.campaign[this.tableId] = { done: [...this.pylonsDone], digits: this.digits };
    g.saveProgress();
  }

  private endPylon(g: Game): void {
    this.pylon = null;
    this.setDish(g, DISH_NORMAL);
    this.setMagnet(g, false);
    g.mood = this.overload ? 'storm' : 'normal';
  }

  private checkMotherReady(g: Game): void {
    if (this.pylonsDone.size === PYLONS.length && this.digits === 4 && !this.motherReady && !this.mother) {
      this.motherReady = true;
      g.message('THE MOTHER TRANSMITTER', 'SHOOT THE CONTROL ROOM', 3, 6);
    } else if (this.pylonsDone.size === PYLONS.length && this.digits < 4 && !this.motherReady) {
      g.message('ALL PYLONS SECURED', 'DECODE THE KEYPAD: ARRAY', 2.2, 4);
    }
  }

  private startMother(g: Game): void {
    this.motherReady = false;
    this.mother = { health: MOTHER_HEALTH, pulseIn: PULSE_EVERY, pulsing: 0, addABall: false };
    g.mood = 'boss';
    this.setDish(g, DISH_FAST);
    g.message('THE MOTHER TRANSMITTER', 'CUT THE SIGNAL', 3.2, 7);
    g.cue('bossStart');
    g.addBalls(1, 15);
  }

  private motherShot(g: Game, shot: Shot): void {
    const m = this.mother!;
    if (shot === 'control' && m.addABall) {
      m.addABall = false;
      g.addBalls(1, 8);
      g.message('ADD-A-BALL', '', 1.6, 5);
      g.cue('lock');
      return;
    }
    if (shot === 'array') return; // stand-ups already dealt their damage one by one
    const dmg = MOTHER_DAMAGE[shot] ?? 0;
    if (dmg) this.damage(g, dmg, shot);
  }

  private damage(g: Game, dmg: number, shot: Shot | null): void {
    const m = this.mother;
    if (!m) return;
    m.health = Math.max(0, m.health - dmg);
    g.add(dmg * 60_000);
    if (shot) {
      g.message('MOTHER TRANSMITTER', `-${dmg}`, 0.9, 3, m.health / MOTHER_HEALTH);
      if (m.health > 0) g.cue('bossHit');
    }
    if (m.health > 0) return;
    this.mother = null;
    this.setMagnet(g, false);
    this.setDish(g, DISH_NORMAL);
    g.mood = 'normal';
    g.award('SIGNAL CUT FOREVER', SCORE.motherDestroyed, 4, 9);
    g.cue('bossDefeated');
    const first = !g.progress.motherDestroyed;
    g.progress.motherDestroyed = true;
    g.saveProgress();
    if (first) g.message('THE TETHER IS BROKEN', 'THANK YOU, TECHNICIAN', 5, 8);
    // A new cycle begins.
    this.pylonsDone.clear();
    this.pylonIndex = 0;
    this.digits = 0;
    this.logCampaign(g);
  }

  // ---------------------------------------------------------------------------------------------------------
  // Generator: power and Overload multiball

  private generator(g: Game): void {
    if (this.mother) return;
    if (this.power >= 3 && !this.overload && !this.pylon) {
      this.power = 0;
      this.overload = { jackpots: 0, superLit: false };
      g.mood = 'storm';
      g.message('OVERLOAD', 'MULTIBALL', 3, 7);
      g.cue('multiball');
      g.addBalls(1, 15);
      return;
    }
    g.message('GENERATOR', this.power ? `POWER ${this.power} / 3` : 'CLEAR THE FUSES', 1.2, 2);
  }

  multiballEnded(g: Game): void {
    if (this.overload) {
      this.overload = null;
      g.mood = this.pylon?.def.id === 'east' ? 'storm' : 'normal';
      g.message('OVERLOAD', 'OVER', 1.6, 3);
    }
    if (this.mother) {
      this.mother.addABall = true;
      g.message('MOTHER TRANSMITTER', 'CONTROL: ADD-A-BALL', 2, 4);
    }
  }

  ballEnded(g: Game): void {
    if (this.mother) {
      this.mother = null;
      this.motherReady = true; // she waits at the Control Room
    }
    this.overload = null;
    this.pylon = null;
    this.setMagnet(g, false);
    this.setDish(g, DISH_NORMAL);
    g.mood = 'normal';
  }

  // ---------------------------------------------------------------------------------------------------------

  update(g: Game, dt: number): void {
    const w = g.world;
    const waiting = w.playBalls.some((b) => w.isInShooterLane(b) && b.speed < 0.5);
    if (this.skillLive && waiting) {
      this.skillLane = Math.floor(g.time / 0.7) % LANES.length;
      this.plungeTime = g.time;
    }
    if (this.skillLive && g.time - this.plungeTime > 6) this.skillLive = false;

    for (const [bank, at] of this.resetAt) {
      if (g.time >= at) {
        w.resetBank(bank);
        this.resetAt.delete(bank);
      }
    }
    if (this.combo && this.lastShot && g.time - this.lastShot.at > COMBO_WINDOW) this.combo = 0;

    if (this.pylon) {
      this.pylon.timeLeft -= dt;
      // Magnet Lock: the magnet grabs the ball for a moment whenever it is free, then lets go.
      if (this.pylon.def.id === 'west') this.cycleMagnet(g, 6, 2);
      if (this.pylon.timeLeft <= 0) {
        g.message('PYLON LOST', this.pylon.def.name, 2, 5);
        g.cue('missionFailed');
        this.endPylon(g);
      }
    }
    if (this.mother) {
      // Signal pulse: every 20 s the transmitter's magnet grabs a ball and holds it briefly.
      const m = this.mother;
      if (m.pulsing > 0) {
        m.pulsing -= dt;
        if (m.pulsing <= 0) this.setMagnet(g, false);
      } else {
        m.pulseIn -= dt;
        if (m.pulseIn <= 0) {
          m.pulseIn = PULSE_EVERY;
          m.pulsing = PULSE_LENGTH;
          this.setMagnet(g, true);
          g.message('SIGNAL PULSE', 'THE MOTHER PULLS', 1.6, 4);
          g.cue('warning');
        }
      }
    }
    this.updateLamps(g);
  }

  /** Magnet duty cycle: on for `on` seconds out of every `period`. */
  private cycleMagnet(g: Game, period: number, on: number): void {
    const phase = g.time % period;
    const active = phase < on;
    if (active !== g.world.magnets[0]?.active) this.setMagnet(g, active);
  }

  private updateLamps(g: Game): void {
    LANES.forEach((l, i) => g.setLamp(`lane${l}`, this.skillLive && i === this.skillLane ? 'fast' : this.lanes.has(l) ? 'on' : 'off'));
    for (const s of SAFE_LANES) g.setLamp(s, this.safe.has(s) ? 'on' : 'off');
    g.setLamp('kickback', g.world.kickbacks[0]?.armed ? 'on' : 'off');
    PYLONS.forEach((p, i) => g.setLamp(`pylon${i}`, this.pylonsDone.has(p.id) ? 'on' : this.pylon?.def.id === p.id ? 'fast' : i === this.pylonIndex && this.pylonLit ? 'blink' : 'off'));
    for (let i = 0; i < 4; i++) g.setLamp(`digit${i}`, i < this.digits ? 'on' : i === this.digits && this.array.size > 0 ? 'blink' : 'off');
    for (let i = 0; i < 3; i++) g.setLamp(`power${i}`, i < this.power ? 'on' : 'off');
    g.setLamp('magnet', g.world.magnets[0]?.active ? 'fast' : this.mother ? 'blink' : 'off');

    const arrows = new Map<string, 'off' | 'on' | 'blink' | 'fast'>();
    for (const a of Object.values(ARROWS)) arrows.set(a, 'off');
    if (this.motherReady || this.pylonLit || this.mother?.addABall) arrows.set('arrowControl', 'fast');
    if (this.power >= 3 && !this.overload) arrows.set('arrowGenerator', 'fast');
    if (!this.pylonLit && !this.pylon) for (const o of ['orbitL', 'orbitR'] as Shot[]) if (!this.orbitsSwept.has(o)) arrows.set(ARROWS[o], 'blink');
    if (this.overload) {
      arrows.set('arrowAntenna', 'fast');
      arrows.set('arrowOrbitR', 'fast');
      if (this.overload.superLit) arrows.set('arrowArray', 'fast');
    }
    if (this.pylon) {
      const lit: Shot[] = this.pylon.def.id === 'north' ? ['antenna'] : this.pylon.def.id === 'west' ? ['array'] : [];
      for (const s of lit) arrows.set(ARROWS[s], 'fast');
    }
    if (this.mother) for (const s of Object.keys(MOTHER_DAMAGE) as Shot[]) arrows.set(ARROWS[s], 'blink');
    for (const [id, mode] of arrows) g.setLamp(id, mode);
  }

  hud(g: Game): DmdFrame | null {
    if (this.mother) return { line1: 'MOTHER TRANSMITTER', line2: fmt(g.score), bar: this.mother.health / MOTHER_HEALTH };
    if (this.pylon) {
      const p = this.pylon;
      return { line1: p.def.name, line2: `${Math.min(p.progress, p.def.goal)}/${p.def.goal}  ${Math.ceil(p.timeLeft)}s  ${fmt(g.score)}`, bar: p.timeLeft / p.def.seconds };
    }
    if (this.overload) return { line1: fmt(g.score), line2: this.overload.superLit ? 'SUPER JACKPOT: ARRAY' : 'OVERLOAD: RAMP + RIGHT ORBIT' };
    return null;
  }

  bonus(g: Game): [string, number][] {
    return [
      ['TARGETS', g.stat('targets') * 5_000],
      ['ARRAY', g.stat('standups') * 5_000],
      ['RAMPS', g.stat('ramps') * 30_000],
      ['ORBITS', g.stat('orbits') * 15_000],
      ['CAPACITORS', g.stat('bumpers') * 1_000],
      ['PYLONS', g.stat('pylons') * 400_000],
    ];
  }

  flipperPressed(_g: Game, side: 'left' | 'right'): void {
    const rot = (i: number) => (side === 'right' ? (i + 1) % LANES.length : (i + LANES.length - 1) % LANES.length);
    const moved = new Set<string>();
    for (const l of this.lanes) moved.add(LANES[rot(LANES.indexOf(l))]);
    this.lanes = moved;
  }
}
