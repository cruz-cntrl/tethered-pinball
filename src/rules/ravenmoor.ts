import type { PinEvent } from '../physics/world.ts';
import { fmt, type DmdFrame, type Game, type TableRules } from '../game/game.ts';

// Ravenmoor Signal rules. See GAME_DESIGN.md "Rules".
//
//   SIGNAL letters (ramps, orbits, Relay Beacon, clearing the horde) light a mission at the Supply Crate.
//   Five missions; completing all five lights the Warden. Beating the Warden unlocks Halcyon Signal Station.
//   Clearing the zombie bank lights the Cell Lock; three locks start Chip Storm multiball.

type Shot = 'orbitL' | 'asylum' | 'zombies' | 'crate' | 'transmitter' | 'beacon' | 'orbitR' | 'lock';

const SCORE = {
  bumper: 5_000,
  sling: 1_000,
  spinnerRev: 2_500,
  lane: 10_000,
  inlane: 10_000,
  outlane: 25_000,
  drop: 15_000,
  bank: 100_000,
  ramp: 150_000,
  orbit: 100_000,
  beacon: 200_000,
  hole: 75_000,
  skillShot: 500_000,
  combo: 100_000,
  jackpot: 500_000,
  jackpotStep: 250_000,
  superJackpot: 2_000_000,
  wardenDefeated: 25_000_000,
} as const;

interface Mission {
  id: string;
  name: string;
  brief: string;
  seconds: number;
  reward: number;
}

const MISSIONS: Mission[] = [
  { id: 'barricade', name: 'HOLD THE BARRICADE', brief: 'CLEAR THE HORDE TWICE', seconds: 30, reward: 1_000_000 },
  { id: 'hounds', name: 'HOUND ROUND', brief: 'ORBITS + SPINNER: 8 HOUNDS', seconds: 30, reward: 1_500_000 },
  { id: 'power', name: 'POWER RESTORATION', brief: 'HIT THE RAMPS 4 TIMES', seconds: 40, reward: 2_000_000 },
  { id: 'deadair', name: 'DEAD AIR', brief: 'BEACON > CRATE > BEACON', seconds: 45, reward: 2_500_000 },
  { id: 'rewirer', name: 'THE REWIRER', brief: '4 DIFFERENT SHOTS', seconds: 20, reward: 3_000_000 },
];

const SIGNAL = ['S', 'I', 'G', 'N', 'A', 'L'];
const LANES = ['C', 'H', 'I', 'P'];
const SAFE_LANES = ['outlaneL', 'inlaneL', 'inlaneR', 'outlaneR'];
const COMBO_WINDOW = 3;
const SHOT_ARROWS: Record<Shot, string> = {
  orbitL: 'arrowOrbitL',
  asylum: 'arrowAsylum',
  zombies: 'arrowZombies',
  crate: 'arrowCrate',
  transmitter: 'arrowTransmitter',
  beacon: 'arrowBeacon',
  orbitR: 'arrowOrbitR',
  lock: 'arrowZombies',
};
/** The Warden's health; each major shot deals the damage below (about a dozen shots to win). */
const WARDEN_HEALTH = 150;
const WARDEN_DAMAGE: Partial<Record<Shot, number>> = { asylum: 12, transmitter: 12, orbitL: 10, orbitR: 10, beacon: 15, zombies: 20, crate: 8, lock: 8 };

export interface RavenmoorOptions {
  /** Start the game with all five missions complete (testing the Warden). */
  wardenReady?: boolean;
}

export class RavenmoorRules implements TableRules {
  readonly tableId = 'ravenmoor';
  readonly title = 'RAVENMOOR SIGNAL';
  private readonly opts: RavenmoorOptions;

  // Per-game state
  signal = 0;
  missionsDone = new Set<string>();
  missionIndex = 0;
  locks = 0;
  lockLit = false;
  extraBallFromMissions = false;
  extraBallFromSuper = false;
  /** Missions completed in this game (the extra ball comes from the second of these). */
  missionsThisGame = 0;
  // Per-ball / mode state
  lanes = new Set<string>();
  safe = new Set<string>();
  skillLane = 0;
  skillLive = false;
  plungeTime = 0;
  mission: { def: Mission; timeLeft: number; progress: number; step: number; shots: Set<Shot> } | null = null;
  storm: { jackpots: number; superLit: boolean } | null = null;
  warden: { health: number; addABall: boolean } | null = null;
  wardenReady = false;
  lastShot: { shot: Shot; at: number } | null = null;
  combo = 0;
  private bankResetAt = new Map<string, number>();

  constructor(opts: RavenmoorOptions = {}) {
    this.opts = opts;
  }

  setup(g: Game): void {
    this.signal = 0;
    // Missions are a campaign: completed ones are logged on the device until the Warden falls.
    const logged = this.opts.wardenReady ? MISSIONS.map((m) => m.id) : (g.progress.campaign[this.tableId]?.done ?? []);
    this.missionsDone = new Set(logged.filter((id) => MISSIONS.some((m) => m.id === id)));
    this.missionIndex = this.nextMission();
    this.wardenReady = this.missionsDone.size === MISSIONS.length;
    this.missionsThisGame = 0;
    if (this.wardenReady) g.message('THE WARDEN AWAITS', 'SHOOT THE SUPPLY CRATE', 3, 3);
    else if (this.missionsDone.size) g.message('MISSION LOG', `${this.missionsDone.size} OF ${MISSIONS.length} COMPLETE`, 2.5, 3);
    this.locks = 0;
    this.lockLit = false;
    this.extraBallFromMissions = false;
    this.extraBallFromSuper = false;
    this.mission = null;
    this.storm = null;
    this.warden = null;
    this.lanes.clear();
    this.safe.clear();
    for (const k of g.world.kickbacks) k.armed = true;
  }

  ballStart(g: Game): void {
    this.skillLane = Math.floor(Math.random() * LANES.length);
    this.skillLive = true;
    this.plungeTime = g.time;
    this.mission = null;
    this.storm = null;
    this.warden = null;
    this.combo = 0;
    this.lastShot = null;
    g.mood = 'normal';
  }

  // ---------------------------------------------------------------------------------------------------------

  event(g: Game, e: PinEvent): void {
    switch (e.type) {
      case 'bumper':
        g.add(SCORE.bumper);
        g.count('bumpers');
        if (this.warden) this.damage(g, 1, null);
        break;
      case 'sling':
        g.add(SCORE.sling);
        break;
      case 'spinnerRev':
        g.add(SCORE.spinnerRev);
        g.count('spins');
        break;
      case 'spinner':
        if (this.mission?.def.id === 'hounds') this.missionProgress(g, 1);
        break;
      case 'rollover':
        this.rollover(g, e);
        break;
      case 'drop':
        g.add(SCORE.drop);
        g.count('targets');
        if (this.warden) this.damage(g, 3, null);
        break;
      case 'bankDown':
        g.add(SCORE.bank);
        if (e.id === 'zombies') {
          this.shot(g, 'zombies');
          if (!this.lockLit && !this.storm && !this.warden) {
            this.lockLit = true;
            g.message('HORDE CLEARED', 'CELL LOCK IS LIT', 2, 3);
            g.cue('moan');
          }
          if (this.mission?.def.id === 'barricade') this.missionProgress(g, 1);
          this.bankResetAt.set('zombies', g.time + (this.mission?.def.id === 'barricade' ? 0.5 : 1.5));
        } else {
          g.message('RELAYS DOWN', 'BEACON EXPOSED', 1.6, 2);
          this.bankResetAt.set('relays', g.time + 6);
        }
        break;
      case 'ramp':
        g.add(SCORE.ramp + 25_000 * g.stat('ramps'));
        g.count('ramps');
        this.shot(g, e.id === 'asylum' ? 'asylum' : 'transmitter');
        break;
      case 'captive':
        g.add(SCORE.beacon);
        g.count('beacon');
        this.shot(g, 'beacon');
        break;
      case 'holeEnter':
        g.add(SCORE.hole);
        this.shot(g, e.id === 'crate' ? 'crate' : 'lock');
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
        g.message('C-H-I-P COMPLETE', `BONUS ${g.bonusX}X`, 1.8, 3);
      }
      return;
    }
    if (id === 'orbitL' || id === 'orbitR') {
      if (e.ball && e.ball.vy > 0) {
        g.add(SCORE.orbit);
        g.count('orbits');
        if (this.mission?.def.id === 'hounds') this.missionProgress(g, 2);
        this.shot(g, id);
      }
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

  /** A major shot was made: combos, SIGNAL letters, modes. */
  private shot(g: Game, shot: Shot): void {
    // Combos (shots the ball does not stop at).
    if (shot !== 'crate' && shot !== 'lock') {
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

    if (this.warden) {
      this.wardenShot(g, shot);
      return;
    }
    if (shot === 'crate') {
      this.crate(g);
      return;
    }
    if (shot === 'lock') {
      this.lock(g);
      return;
    }
    if (this.storm && (shot === 'asylum' || shot === 'transmitter')) {
      const value = SCORE.jackpot + SCORE.jackpotStep * this.storm.jackpots;
      this.storm.jackpots++;
      g.award('JACKPOT', value, 2, 5);
      g.cue('jackpot');
      if (this.storm.jackpots >= 2 && !this.storm.superLit) {
        this.storm.superLit = true;
        g.message('SUPER JACKPOT', 'IS LIT AT THE BEACON', 2, 4);
      }
    } else if (this.storm?.superLit && shot === 'beacon') {
      this.storm.superLit = false;
      this.storm.jackpots = 0;
      g.award('SUPER JACKPOT', SCORE.superJackpot, 3, 6);
      g.cue('superJackpot');
      if (!this.extraBallFromSuper) {
        this.extraBallFromSuper = true;
        g.awardExtraBall();
      }
    }
    if (this.mission) this.missionShot(g, shot);
    // SIGNAL letters.
    if (['asylum', 'transmitter', 'orbitL', 'orbitR', 'beacon', 'zombies'].includes(shot) && this.signal < SIGNAL.length && !this.wardenReady) {
      this.signal++;
      if (this.signal === SIGNAL.length) g.message('S-I-G-N-A-L', 'MISSION READY AT CRATE', 2, 3);
    }
  }

  // ---------------------------------------------------------------------------------------------------------
  // Supply Crate: missions and the Warden

  private crate(g: Game): void {
    const hole = g.world.holes.find((h) => h.def.id === 'crate');
    if (this.wardenReady && !this.mission && !this.storm) {
      if (hole) hole.holdFor = 3;
      this.startWarden(g);
      return;
    }
    if (this.signal >= SIGNAL.length && !this.mission && !this.storm && this.missionIndex < MISSIONS.length) {
      const def = MISSIONS[this.missionIndex];
      this.mission = { def, timeLeft: def.seconds, progress: 0, step: 0, shots: new Set() };
      this.signal = 0;
      if (hole) hole.holdFor = 2.5;
      g.message(`MISSION ${this.missionIndex + 1}`, def.name, 2.4, 5);
      g.cue(def.id === 'hounds' ? 'moan' : 'missionStart');
      g.grantBallSave(6);
      if (def.id === 'hounds') g.mood = 'hounds';
      return;
    }
    if (this.mission?.def.id === 'deadair') this.missionShot(g, 'crate');
    else g.message('SUPPLY CRATE', fmt(SCORE.hole * g.pfx), 1.2, 2);
  }

  private missionShot(g: Game, shot: Shot): void {
    const m = this.mission!;
    switch (m.def.id) {
      case 'power':
        if (shot === 'asylum' || shot === 'transmitter') this.missionProgress(g, 1);
        break;
      case 'deadair': {
        const seq: Shot[] = ['beacon', 'crate', 'beacon'];
        if (shot === seq[m.step]) {
          m.step++;
          this.missionProgress(g, 1);
        }
        break;
      }
      case 'rewirer':
        if (shot !== 'crate' && !m.shots.has(shot)) {
          m.shots.add(shot);
          this.missionProgress(g, 1);
        }
        break;
      default:
        break;
    }
  }

  /** First mission not yet completed (MISSIONS.length when all are done). */
  private nextMission(): number {
    const i = MISSIONS.findIndex((m) => !this.missionsDone.has(m.id));
    return i < 0 ? MISSIONS.length : i;
  }

  /** Save completed missions to the device. */
  private logCampaign(g: Game): void {
    g.progress.campaign[this.tableId] = { done: [...this.missionsDone] };
    g.saveProgress();
  }

  private missionGoal(id: string): number {
    return { barricade: 2, hounds: 8, power: 4, deadair: 3, rewirer: 4 }[id] ?? 1;
  }

  private missionProgress(g: Game, by: number): void {
    const m = this.mission;
    if (!m) return;
    m.progress += by;
    const goal = this.missionGoal(m.def.id);
    if (m.progress >= goal) {
      this.missionsDone.add(m.def.id);
      this.missionIndex = this.nextMission();
      this.missionsThisGame++;
      this.logCampaign(g);
      this.mission = null;
      g.mood = this.storm ? 'storm' : 'normal';
      g.count('missions');
      g.award('MISSION COMPLETE', m.def.reward, 2.6, 6);
      g.cue('missionComplete');
      if (this.missionsThisGame === 2 && !this.extraBallFromMissions) {
        this.extraBallFromMissions = true;
        g.awardExtraBall();
      }
      if (this.missionsDone.size === MISSIONS.length) {
        this.wardenReady = true;
        g.message('THE WARDEN AWAITS', 'SHOOT THE SUPPLY CRATE', 3, 6);
      }
    } else {
      g.message(m.def.name, `${Math.min(m.progress, goal)} / ${goal}`, 1.0, 2);
    }
  }

  private startWarden(g: Game): void {
    this.wardenReady = false;
    this.warden = { health: WARDEN_HEALTH, addABall: false };
    g.mood = 'boss';
    g.message('THE WARDEN', 'DESTROY HIS SIGNAL', 3, 7);
    g.cue('bossStart');
    g.addBalls(1, 15);
  }

  private wardenShot(g: Game, shot: Shot): void {
    const w = this.warden!;
    if (shot === 'crate' && w.addABall) {
      w.addABall = false;
      g.addBalls(1, 8);
      g.message('ADD-A-BALL', '', 1.6, 5);
      g.cue('lock');
      return;
    }
    const dmg = WARDEN_DAMAGE[shot] ?? 0;
    if (dmg) this.damage(g, dmg, shot);
  }

  private damage(g: Game, dmg: number, shot: Shot | null): void {
    const w = this.warden;
    if (!w) return;
    w.health = Math.max(0, w.health - dmg);
    g.add(dmg * 50_000);
    if (shot) {
      g.message('THE WARDEN', `-${dmg}`, 0.9, 3, w.health / WARDEN_HEALTH);
      if (w.health > 0) g.cue('bossHit');
    }
    if (w.health > 0) return;
    // Victory.
    this.warden = null;
    g.mood = 'normal';
    g.award('SIGNAL CUT', SCORE.wardenDefeated, 4, 9);
    g.cue('bossDefeated');
    const firstTime = !g.progress.wardenDefeated;
    g.progress.wardenDefeated = true;
    g.saveProgress();
    if (firstTime) {
      g.message('HALCYON STATION', 'UNLOCKED', 5, 8);
      g.cue('unlock');
    }
    // A new cycle of missions begins.
    this.missionsDone.clear();
    this.missionIndex = 0;
    this.logCampaign(g);
    this.signal = 0;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Cell Lock and Chip Storm

  private lock(g: Game): void {
    if (!this.lockLit || this.storm || this.warden) {
      g.message('CELL LOCK', fmt(SCORE.hole * g.pfx), 1.2, 2);
      return;
    }
    this.lockLit = false;
    this.locks++;
    if (this.locks < 3) {
      g.message(`BALL ${this.locks} LOCKED`, 'CLEAR THE HORDE AGAIN', 2, 4);
      g.cue('lock');
      return;
    }
    this.locks = 0;
    this.storm = { jackpots: 0, superLit: false };
    g.mood = 'storm';
    const hole = g.world.holes.find((h) => h.def.id === 'lock');
    if (hole) hole.holdFor = 2.5;
    g.message('CHIP STORM', 'MULTIBALL', 3, 7);
    g.cue('multiball');
    g.addBalls(2, 15);
  }

  multiballEnded(g: Game): void {
    if (this.storm) {
      this.storm = null;
      g.mood = this.mission?.def.id === 'hounds' ? 'hounds' : 'normal';
      g.message('CHIP STORM', 'OVER', 1.6, 3);
    }
    if (this.warden) {
      this.warden.addABall = true;
      g.message('THE WARDEN', 'CRATE: ADD-A-BALL', 2, 4);
    }
  }

  ballEnded(g: Game): void {
    if (this.warden) {
      // The Warden survives; he waits at the crate for the next ball.
      this.warden = null;
      this.wardenReady = true;
    }
    this.storm = null;
    this.mission = null;
    g.mood = 'normal';
  }

  // ---------------------------------------------------------------------------------------------------------

  update(g: Game, dt: number): void {
    const w = g.world;
    // Skill shot lane cycles while the ball waits on the plunger.
    const waiting = w.playBalls.some((b) => w.isInShooterLane(b) && b.speed < 0.5);
    if (this.skillLive && waiting) {
      this.skillLane = Math.floor(g.time / 0.7) % LANES.length;
      this.plungeTime = g.time;
    }
    if (this.skillLive && g.time - this.plungeTime > 6) this.skillLive = false;

    for (const [bank, at] of this.bankResetAt) {
      if (g.time >= at) {
        w.resetBank(bank);
        this.bankResetAt.delete(bank);
      }
    }
    if (this.combo && this.lastShot && g.time - this.lastShot.at > COMBO_WINDOW) this.combo = 0;

    if (this.mission) {
      this.mission.timeLeft -= dt;
      if (this.mission.timeLeft <= 0) {
        g.message('MISSION FAILED', this.mission.def.name, 2, 5);
        g.cue('missionFailed');
        this.mission = null;
        g.mood = this.storm ? 'storm' : 'normal';
      }
    }
    this.updateLamps(g);
  }

  private updateLamps(g: Game): void {
    const blink = (on: boolean, lit = false) => (lit ? 'fast' : on ? 'on' : 'off');
    SIGNAL.forEach((_, i) => g.setLamp(`signal${i}`, i < this.signal ? 'on' : i === this.signal && !this.wardenReady ? 'blink' : 'off'));
    MISSIONS.forEach((m, i) => g.setLamp(`mission${i}`, this.missionsDone.has(m.id) ? 'on' : this.mission?.def.id === m.id ? 'fast' : i === this.missionIndex ? 'blink' : 'off'));
    for (let i = 0; i < 3; i++) g.setLamp(`lock${i}`, i < this.locks ? 'on' : i === this.locks && this.lockLit ? 'blink' : 'off');
    LANES.forEach((l, i) => g.setLamp(`lane${l}`, this.skillLive && i === this.skillLane ? 'fast' : this.lanes.has(l) ? 'on' : 'off'));
    for (const s of SAFE_LANES) g.setLamp(s, this.safe.has(s) ? 'on' : 'off');
    g.setLamp('kickback', g.world.kickbacks[0]?.armed ? 'on' : 'off');

    const arrows = new Map<string, 'off' | 'on' | 'blink' | 'fast'>();
    for (const a of Object.values(SHOT_ARROWS)) arrows.set(a, 'off');
    const crateReady = (this.signal >= SIGNAL.length && !this.mission) || this.wardenReady || this.warden?.addABall;
    arrows.set('arrowCrate', blink(false, !!crateReady));
    if (this.lockLit) arrows.set('arrowZombies', 'blink');
    if (this.storm) {
      arrows.set('arrowAsylum', 'fast');
      arrows.set('arrowTransmitter', 'fast');
      if (this.storm.superLit) arrows.set('arrowBeacon', 'fast');
    }
    if (this.mission) {
      const id = this.mission.def.id;
      const lit: Shot[] =
        id === 'barricade' ? ['zombies'] : id === 'hounds' ? ['orbitL', 'orbitR'] : id === 'power' ? ['asylum', 'transmitter'] : id === 'deadair' ? [(['beacon', 'crate', 'beacon'] as Shot[])[this.mission.step]] : (['orbitL', 'asylum', 'zombies', 'transmitter', 'beacon', 'orbitR'] as Shot[]).filter((s) => !this.mission!.shots.has(s));
      for (const s of lit) arrows.set(SHOT_ARROWS[s], 'blink');
    }
    if (this.warden) for (const s of Object.keys(WARDEN_DAMAGE) as Shot[]) arrows.set(SHOT_ARROWS[s], 'blink');
    for (const [id, mode] of arrows) g.setLamp(id, mode);
  }

  hud(g: Game): DmdFrame | null {
    if (this.warden) return { line1: 'THE WARDEN', line2: fmt(g.score), bar: this.warden.health / WARDEN_HEALTH };
    if (this.mission) {
      const m = this.mission;
      const goal = this.missionGoal(m.def.id);
      return { line1: m.def.name, line2: `${Math.min(m.progress, goal)}/${goal}  ${Math.ceil(m.timeLeft)}s  ${fmt(g.score)}`, bar: m.timeLeft / m.def.seconds };
    }
    if (this.storm) return { line1: fmt(g.score), line2: this.storm.superLit ? 'SUPER JACKPOT: BEACON' : 'CHIP STORM: RAMPS' };
    return null;
  }

  bonus(g: Game): [string, number][] {
    return [
      ['TARGETS', g.stat('targets') * 5_000],
      ['RAMPS', g.stat('ramps') * 25_000],
      ['ORBITS', g.stat('orbits') * 15_000],
      ['TESLA COILS', g.stat('bumpers') * 1_000],
      ['MISSIONS', g.stat('missions') * 250_000],
    ];
  }

  flipperPressed(_g: Game, side: 'left' | 'right'): void {
    // Lane change: rotate collected C-H-I-P lanes (and the skill lane before the plunge).
    const rot = (i: number) => (side === 'right' ? (i + 1) % LANES.length : (i + LANES.length - 1) % LANES.length);
    const moved = new Set<string>();
    for (const l of this.lanes) moved.add(LANES[rot(LANES.indexOf(l))]);
    this.lanes = moved;
    if (this.skillLive) this.skillLane = rot(this.skillLane);
  }
}
