/**
 * Fixed-timestep clock ("fix your timestep"). Physics advances in exact steps; the renderer draws at
 * `alpha` (0..1) of the way from the previous step to the current one, so on-screen motion is smooth even
 * though each frame contains a varying number of steps (3, 4 or 5 at 240 Hz on a 60 Hz screen).
 */
export class FixedStepper {
  readonly dt: number;
  readonly maxSteps: number;
  private acc = 0;

  constructor(dt: number, maxSteps: number) {
    this.dt = dt;
    this.maxSteps = maxSteps;
  }

  /** Run as many whole steps as `frameDt` allows; returns the interpolation factor for rendering. */
  advance(frameDt: number, step: () => void): number {
    this.acc += frameDt;
    let n = 0;
    // The tiny epsilon stops float drift from turning an exact 4-step frame into 3 then 5.
    while (this.acc >= this.dt - 1e-9 && n < this.maxSteps) {
      step();
      this.acc -= this.dt;
      n++;
    }
    if (n === this.maxSteps) this.acc = 0; // device too slow: drop time rather than spiral
    this.acc = Math.max(0, this.acc);
    return Math.min(1, this.acc / this.dt);
  }
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
