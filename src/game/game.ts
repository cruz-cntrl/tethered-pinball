import { PLUNGER } from '../config/physics.ts';
import type { PinEvent, World } from '../physics/world.ts';
import { loadProgress, saveProgress, type KeyValueStore, type Progress } from './progress.ts';

export type LampMode = 'off' | 'on' | 'blink' | 'fast';
/** Lighting mood the table view applies (normal play, a red Hound Round, multiball, the boss fight). */
export type Mood = 'normal' | 'hounds' | 'storm' | 'boss';

export interface DmdFrame {
  line1: string;
  line2: string;
  /** Optional 0..1 bar under the text (boss health, mission timer). */
  bar?: number;
}

/**
 * A table's rules. The Game owns the machine (balls, score, bonus, ball save, tilt, extra balls, multiball
 * launching, display); the rules decide what each switch is worth and run the modes.
 */
export interface TableRules {
  readonly tableId: string;
  readonly title: string;
  /** New game. */
  setup(g: Game): void;
  /** Each new ball (not called for a ball save). */
  ballStart(g: Game): void;
  event(g: Game, e: PinEvent): void;
  update(g: Game, dt: number): void;
  /** What the DMD shows when no message is up; null = score. */
  hud(g: Game): DmdFrame | null;
  /** End-of-ball bonus lines (label, points), before the bonus multiplier. */
  bonus(g: Game): [string, number][];
  /** Flipper button pressed (lane change). */
  flipperPressed?(g: Game, side: 'left' | 'right'): void;
  /** Ball count dropped to one during a multiball. */
  multiballEnded?(g: Game): void;
  /** Every ball has drained (before bonus). */
  ballEnded?(g: Game): void;
}

interface Message {
  frame: DmdFrame;
  until: number;
  priority: number;
}

export type GameState = 'play' | 'bonus' | 'gameover';

export interface GameOptions {
  ballsPerGame?: number;
  /** Seconds of ball save after the first switch of each ball. */
  ballSave?: number;
  store?: KeyValueStore;
}

/** Points with thousands separators, as a DMD shows them. */
export function fmt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export class Game {
  readonly world: World;
  readonly rules: TableRules;
  readonly progress: Progress;
  readonly ballsPerGame: number;
  readonly ballSaveTime: number;
  private readonly store: KeyValueStore | undefined;

  state: GameState = 'play';
  score = 0;
  ball = 1;
  extraBalls = 0;
  bonusX = 1;
  /** Playfield multiplier and its remaining time. */
  pfx = 1;
  pfxTime = 0;
  /** Seconds of ball save left (counts down once armed). */
  ballSave = 0;
  ballSaveArmed = false;
  tiltWarnings = 0;
  tilted = false;
  mood: Mood = 'normal';
  readonly lamps = new Map<string, LampMode>();
  /** Per-game counters rules use for bonus and goals. */
  readonly stats = new Map<string, number>();
  /** Time since the game started (seconds). */
  time = 0;
  /** True from the last ball draining until the new game starts. */
  newBest = false;
  /** Sound cues (stingers, knocker, tilt...); the audio layer listens. */
  onCue: ((name: string) => void) | null = null;

  private messages: Message[] = [];
  private launchQueue = 0;
  /** Seconds until the plunger fires an auto-launched ball, or null. */
  private fireIn: number | null = null;
  private tiltMeter = 0;
  private bonusLines: [string, number][] = [];
  private bonusIndex = 0;
  private bonusTimer = 0;
  private bonusTotal = 0;

  constructor(world: World, rules: TableRules, opts: GameOptions = {}) {
    this.world = world;
    this.rules = rules;
    this.ballsPerGame = opts.ballsPerGame ?? 3;
    this.ballSaveTime = opts.ballSave ?? 10;
    this.store = opts.store;
    this.progress = loadProgress(opts.store);
  }

  get flippersEnabled(): boolean {
    return this.state === 'play' && !this.tilted;
  }

  /** Balls in play, including balls waiting to be auto-launched. */
  get ballsInPlay(): number {
    return this.world.playBalls.length + this.launchQueue;
  }

  get best(): number {
    return this.progress.best[this.rules.tableId] ?? 0;
  }

  start(): void {
    this.state = 'play';
    this.score = 0;
    this.ball = 1;
    this.extraBalls = 0;
    this.time = 0;
    this.newBest = false;
    this.stats.clear();
    this.lamps.clear();
    this.messages = [];
    this.mood = 'normal';
    this.launchQueue = 0;
    this.fireIn = null;
    for (const b of this.world.playBalls) b.active = false;
    this.world.removeInactive();
    this.rules.setup(this);
    this.startBall();
    this.message('PLAYER 1', `BALL 1 OF ${this.ballsPerGame}`, 1.8, 1);
    this.cue('gameStart');
  }

  // ---------------------------------------------------------------------------------------------------------
  // Scoring and display

  cue(name: string): void {
    this.onCue?.(name);
  }

  stat(key: string): number {
    return this.stats.get(key) ?? 0;
  }

  count(key: string, by = 1): number {
    const v = this.stat(key) + by;
    this.stats.set(key, v);
    return v;
  }

  /** Add points (scaled by the playfield multiplier). Nothing scores once tilted. */
  add(points: number): number {
    if (this.tilted || this.state !== 'play') return 0;
    const p = Math.round(points * this.pfx);
    this.score += p;
    return p;
  }

  /** Add points and show them. */
  award(title: string, points: number, seconds = 1.6, priority = 2): void {
    const p = this.add(points);
    this.message(title, p ? fmt(p) : '', seconds, priority);
  }

  message(line1: string, line2 = '', seconds = 1.6, priority = 1, bar?: number): void {
    // A new message replaces any of equal or lower priority.
    this.messages = this.messages.filter((m) => m.priority > priority);
    this.messages.push({ frame: { line1, line2, bar }, until: this.time + seconds, priority });
  }

  setLamp(id: string, mode: LampMode): void {
    this.lamps.set(id, mode);
  }

  /** The frame the DMD should show now. */
  display(): DmdFrame {
    if (this.state === 'gameover') {
      const blink = Math.floor(this.time * 1.2) % 2 === 0;
      return blink
        ? { line1: 'GAME OVER', line2: this.newBest ? `NEW BEST ${fmt(this.score)}` : fmt(this.score) }
        : { line1: this.rules.title, line2: 'PRESS START' };
    }
    if (this.state === 'bonus') {
      if (this.bonusIndex < this.bonusLines.length) {
        const [label, pts] = this.bonusLines[this.bonusIndex];
        return { line1: 'BONUS', line2: `${label} ${fmt(pts)}` };
      }
      return { line1: `TOTAL BONUS x${this.bonusX}`, line2: fmt(this.bonusTotal) };
    }
    const top = this.messages.filter((m) => m.until > this.time).sort((a, b) => b.priority - a.priority)[0];
    if (top) return top.frame;
    const hud = this.rules.hud(this);
    if (hud) return hud;
    const extras = [`BALL ${this.ball}`];
    if (this.pfx > 1) extras.push(`${this.pfx}X PLAYFIELD`);
    else if (this.extraBalls) extras.push('SHOOT AGAIN');
    return { line1: fmt(this.score), line2: extras.join('  ') };
  }

  // ---------------------------------------------------------------------------------------------------------
  // Balls

  /** Put extra balls into play: each is served to the plunger and launched automatically. */
  addBalls(n: number, ballSaveSeconds = 0): void {
    this.launchQueue += n;
    if (ballSaveSeconds > 0) this.grantBallSave(ballSaveSeconds);
  }

  grantBallSave(seconds: number): void {
    this.ballSave = Math.max(this.ballSave, seconds);
    this.ballSaveArmed = true;
  }

  awardExtraBall(): void {
    this.extraBalls++;
    this.message('EXTRA BALL', 'SHOOT AGAIN', 2.5, 4);
    this.cue('knocker');
  }

  private startBall(): void {
    this.tilted = false;
    this.tiltWarnings = 0;
    this.tiltMeter = 0;
    this.pfx = 1;
    this.pfxTime = 0;
    this.bonusX = 1;
    this.ballSave = this.ballSaveTime;
    this.ballSaveArmed = false;
    this.world.serveBall();
    this.rules.ballStart(this);
  }

  private launchOne(): void {
    // Serve to the plunger and fire it once the lane is clear.
    const inLane = this.world.playBalls.some((b) => this.world.isInShooterLane(b));
    if (inLane || this.world.plunger.isReleasing) return;
    this.world.serveBall();
    this.launchQueue--;
    this.fireIn = 0.35;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Tilt

  /** Called for every nudge that registered. Too many too fast: warnings, then tilt. */
  nudged(): void {
    if (this.state !== 'play' || this.tilted) return;
    this.tiltMeter += 1;
    if (this.tiltMeter >= 2.2) {
      this.tiltMeter = 0;
      this.tiltWarnings++;
      if (this.tiltWarnings >= 3) {
        this.tilted = true;
        this.ballSave = 0;
        for (const k of this.world.kickbacks) k.armed = false;
        this.messages = [];
        this.message('TILT', '', 99, 9);
        this.cue('tilt');
      } else {
        this.message('DANGER', this.tiltWarnings === 2 ? 'DANGER' : '', 1.5, 8);
        this.cue('warning');
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------------
  // Events and time

  onEvent(e: PinEvent): void {
    if (e.type === 'drain') {
      this.onDrain();
      return;
    }
    if (this.state !== 'play') return;
    // Ball save starts counting at the first switch after the plunge (shooter lane rollovers excluded).
    if (!this.ballSaveArmed && e.type !== 'bumper' && e.ball && !this.world.isInShooterLane(e.ball)) this.ballSaveArmed = true;
    if (this.tilted) return;
    this.rules.event(this, e);
  }

  private onDrain(): void {
    if (this.state !== 'play') return;
    if (this.ballSave > 0 && !this.tilted) {
      // Ball save: put it straight back.
      this.launchQueue++;
      this.message('BALL SAVED', '', 1.8, 5);
      this.cue('ballSaved');
      return;
    }
    const left = this.ballsInPlay;
    if (left === 1) this.rules.multiballEnded?.(this);
    if (left > 0) return;
    this.endBall();
  }

  private endBall(): void {
    this.rules.ballEnded?.(this);
    this.messages = [];
    this.state = 'bonus';
    this.bonusLines = this.tilted ? [] : this.rules.bonus(this).filter(([, p]) => p > 0);
    this.bonusIndex = 0;
    this.bonusTimer = 0;
    this.bonusTotal = this.bonusLines.reduce((s, [, p]) => s + p, 0) * this.bonusX;
  }

  private finishBonus(): void {
    this.score += this.bonusTotal;
    this.state = 'play';
    if (this.extraBalls > 0) {
      this.extraBalls--;
      this.startBall();
      this.message('SHOOT AGAIN', 'SAME PLAYER', 2, 4);
      return;
    }
    this.ball++;
    if (this.ball > this.ballsPerGame) {
      this.ball = this.ballsPerGame;
      this.gameOver();
      return;
    }
    this.startBall();
    this.message(`BALL ${this.ball}`, '', 1.5, 1);
  }

  private gameOver(): void {
    this.state = 'gameover';
    this.mood = 'normal';
    this.lamps.clear();
    if (this.score > this.best) {
      this.newBest = true;
      this.progress.best[this.rules.tableId] = this.score;
    }
    this.saveProgress();
    this.cue('gameOver');
  }

  saveProgress(): void {
    saveProgress(this.progress, this.store);
  }

  update(dt: number): void {
    this.time += dt;
    if (this.state === 'bonus') {
      this.bonusTimer += dt;
      const per = 0.7;
      if (this.bonusTimer >= per) {
        this.bonusTimer = 0;
        this.bonusIndex++;
        if (this.bonusIndex > this.bonusLines.length) this.finishBonus();
      }
      return;
    }
    if (this.state !== 'play') return;

    if (this.ballSaveArmed && this.ballSave > 0) this.ballSave = Math.max(0, this.ballSave - dt);
    this.tiltMeter = Math.max(0, this.tiltMeter - dt * 0.6);
    if (this.pfxTime > 0) {
      this.pfxTime -= dt;
      if (this.pfxTime <= 0) {
        this.pfx = 1;
        this.message('PLAYFIELD', 'MULTIPLIER ENDED', 1.2, 1);
      }
    }
    // Auto-launch queued balls (multiball, ball saves): serve, let it settle, fire.
    if (this.fireIn !== null) {
      this.fireIn -= dt;
      if (this.fireIn <= 0) {
        this.fireIn = null;
        this.world.plunger.autoLaunch(PLUNGER.tapPull);
      }
    } else if (this.launchQueue > 0) {
      this.launchOne();
    }
    this.setLamp('shootAgain', this.extraBalls > 0 ? 'on' : this.ballSave > 0 && this.ballSaveArmed ? 'blink' : this.ballSave > 0 ? 'on' : 'off');
    this.rules.update(this, dt);
  }
}
