import { FLIPPER } from '../config/physics.ts';

const DEG = Math.PI / 180;

/**
 * A flipper is a tapered capsule rotating about its pivot, with real rotational inertia: the coil drives it,
 * the return spring pulls it back, and balls push on it (a hard shot knocks a held flipper down for a moment).
 * Internally it is simulated as a left flipper (theta grows when flipping up) and mirrored for the right side.
 */
export class Flipper {
  readonly side: 'left' | 'right';
  readonly px: number;
  readonly py: number;
  readonly length = FLIPPER.length;
  readonly r1 = FLIPPER.baseRadius;
  readonly r2 = FLIPPER.tipRadius;
  readonly thetaRest = FLIPPER.restDeg * DEG;
  readonly thetaUp = FLIPPER.upDeg * DEG;

  /** Left-equivalent angle and angular velocity. */
  theta: number;
  omega = 0;
  /** World angle at the start of the current step (render interpolation). */
  prevAngle = 0;
  pressed = false;
  /** End-of-stroke switch open: the flipper reached the top and is on the weak hold coil. */
  onHold = false;

  // Cached per sub-step: world-space direction, tip position and signed angular velocity.
  dirX = 1;
  dirY = 0;
  tipX = 0;
  tipY = 0;
  angVel = 0;

  constructor(side: 'left' | 'right', px: number, py: number) {
    this.side = side;
    this.px = px;
    this.py = py;
    this.theta = this.thetaRest;
    this.refresh();
    this.prevAngle = this.angle;
  }

  /** World angle (radians, CCW from +x). */
  get angle(): number {
    return this.side === 'left' ? this.theta : Math.PI - this.theta;
  }

  /** Fastest surface speed (at the tip), used to pick the sub-step count. */
  get tipSpeed(): number {
    return Math.abs(this.omega) * (this.length + this.r2);
  }

  /** Apply a change in world-space angular velocity (from a ball impulse). */
  addAngularVelocity(dWorld: number): void {
    this.omega += this.side === 'left' ? dWorld : -dWorld;
    this.angVel = this.side === 'left' ? this.omega : -this.omega;
  }

  update(h: number): void {
    // Drive: the coil accelerates up to its top speed; the spring pulls back down. Ball impulses can push
    // omega past these limits; the drive only ever adds speed in its own direction.
    if (!this.pressed) this.onHold = false;
    else if (this.onHold && this.theta < this.thetaUp - FLIPPER.eosReengageDeg * DEG) this.onHold = false;
    if (this.pressed) {
      const accel = this.onHold ? FLIPPER.holdAccel : FLIPPER.upAccel;
      if (this.omega < FLIPPER.upMaxOmega) this.omega = Math.min(this.omega + accel * h, FLIPPER.upMaxOmega);
    } else if (this.omega > -FLIPPER.downMaxOmega) {
      this.omega = Math.max(this.omega - FLIPPER.downAccel * h, -FLIPPER.downMaxOmega);
    }
    this.theta += this.omega * h;

    if (this.theta >= this.thetaUp) {
      // End-of-stroke stop: dead stop (the hold coil keeps it there).
      this.theta = this.thetaUp;
      if (this.omega > 0) this.omega = 0;
      if (this.pressed) this.onHold = true;
    } else if (this.theta <= this.thetaRest) {
      this.theta = this.thetaRest;
      if (this.omega < 0) this.omega = this.pressed ? 0 : -this.omega * FLIPPER.restBounce;
      if (Math.abs(this.omega) < 0.5) this.omega = 0;
    }
    this.refresh();
  }

  private refresh(): void {
    const a = this.angle;
    this.dirX = Math.cos(a);
    this.dirY = Math.sin(a);
    this.tipX = this.px + this.dirX * this.length;
    this.tipY = this.py + this.dirY * this.length;
    this.angVel = this.side === 'left' ? this.omega : -this.omega;
  }
}
