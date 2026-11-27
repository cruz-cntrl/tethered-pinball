import { FLIPPER } from '../config/physics.ts';

const DEG = Math.PI / 180;

/**
 * A flipper is a tapered capsule rotating about its pivot. Internally it is simulated as a left flipper
 * (theta grows when flipping up) and mirrored for the right side, so both sides behave identically.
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
  pressed = false;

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
  }

  /** World angle (radians, CCW from +x). */
  get angle(): number {
    return this.side === 'left' ? this.theta : Math.PI - this.theta;
  }

  /** Fastest surface speed (at the tip), used to pick the sub-step count. */
  get tipSpeed(): number {
    return Math.abs(this.omega) * (this.length + this.r2);
  }

  update(h: number): void {
    if (this.pressed) {
      if (this.theta < this.thetaUp) {
        this.omega = Math.min(this.omega + FLIPPER.upAccel * h, FLIPPER.upMaxOmega);
        this.theta += this.omega * h;
        if (this.theta >= this.thetaUp) {
          this.theta = this.thetaUp;
          this.omega = 0;
        }
      } else {
        this.omega = 0;
      }
    } else if (this.theta > this.thetaRest) {
      this.omega = Math.max(this.omega - FLIPPER.downAccel * h, -FLIPPER.downMaxOmega);
      this.theta += this.omega * h;
      if (this.theta <= this.thetaRest) {
        this.theta = this.thetaRest;
        this.omega = 0;
      }
    } else {
      this.omega = 0;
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
