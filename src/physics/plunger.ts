import { PLUNGER } from '../config/physics.ts';

/**
 * Spring plunger in the shooter lane. Its tip is a horizontal face the ball rests on. Pulling moves the tip
 * down; releasing drives it back up at a speed proportional to the pull, and the ball takes that speed.
 */
export class Plunger {
  readonly x0: number;
  readonly x1: number;
  readonly restY: number;

  /** 0..1 */
  pull = 0;
  tipY: number;
  /** Tip position at the start of the current step (render interpolation). */
  prevTipY: number;
  /** Upward tip speed while releasing, else 0. */
  vy = 0;
  /** Keyboard-style pulling: pull grows with time while true. */
  pulling = false;
  /** Touch-style pulling: pull follows this value when not null. */
  pullTarget: number | null = null;
  private releasing = false;
  private releaseSpeed = 0;

  constructor(x0: number, x1: number, restY: number) {
    this.x0 = x0;
    this.x1 = x1;
    this.restY = restY;
    this.tipY = restY;
    this.prevTipY = restY;
  }

  get isReleasing(): boolean {
    return this.releasing;
  }

  release(): void {
    this.pulling = false;
    this.pullTarget = null;
    if (this.pull < 0.02 || this.releasing) {
      this.pull = 0;
      return;
    }
    this.releasing = true;
    this.releaseSpeed = PLUNGER.maxSpeed * this.pull;
  }

  /** Instant pull-and-release (tap to launch). */
  autoLaunch(pull: number = PLUNGER.tapPull): void {
    if (this.releasing) return;
    this.pull = pull;
    this.tipY = this.restY - pull * PLUNGER.pullTravel;
    this.release();
  }

  update(h: number): void {
    if (this.releasing) {
      this.vy = this.releaseSpeed;
      this.tipY += this.vy * h;
      if (this.tipY >= this.restY + PLUNGER.overtravel) {
        this.tipY = this.restY;
        this.vy = 0;
        this.pull = 0;
        this.releasing = false;
      }
      return;
    }
    this.vy = 0;
    if (this.pullTarget !== null) {
      // Follow the finger, but no faster than the spring could be drawn back.
      const step = (h / PLUNGER.pullTime) * 3;
      this.pull += Math.max(-step, Math.min(step, this.pullTarget - this.pull));
    } else if (this.pulling) {
      this.pull = Math.min(1, this.pull + h / PLUNGER.pullTime);
    }
    this.tipY = this.restY - this.pull * PLUNGER.pullTravel;
  }
}
