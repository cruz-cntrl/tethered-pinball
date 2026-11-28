import type { DiscDef, DropBankDef, HoleDef, KickbackDef, MagnetDef, Point3, RampDef, SpinnerDef } from '../config/table.ts';
import type { Ball } from './world.ts';

/** One drop target. Its collision segments are disabled while it is down. */
export class DropTarget {
  readonly bank: string;
  readonly index: number;
  /** Centre of the face, half-width, depth, and the face's outward normal (toward the flippers). */
  readonly x: number;
  readonly y: number;
  readonly halfWidth: number;
  readonly depth: number;
  readonly fx: number;
  readonly fy: number;
  /** Corners: face left, face right, back right, back left. */
  readonly corners: [number, number][];
  /** Indices into World.segments. */
  readonly segments: number[] = [];
  down = false;

  constructor(bank: DropBankDef, index: number) {
    const [ax, ay] = bank.a;
    const [bx, by] = bank.b;
    const len = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    this.bank = bank.id;
    this.index = index;
    this.fx = uy; // right-hand normal of a -> b
    this.fy = -ux;
    const w = len / bank.count;
    const x0 = ax + ux * w * index;
    const y0 = ay + uy * w * index;
    const x1 = x0 + ux * w;
    const y1 = y0 + uy * w;
    const bkx = -this.fx * bank.depth;
    const bky = -this.fy * bank.depth;
    this.corners = [[x0, y0], [x1, y1], [x1 + bkx, y1 + bky], [x0 + bkx, y0 + bky]];
    this.x = (x0 + x1) / 2;
    this.y = (y0 + y1) / 2;
    this.halfWidth = w / 2;
    this.depth = bank.depth;
  }
}

export class Spinner {
  readonly id: string;
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  /** Plate angle (radians) and angular speed. */
  angle = 0;
  prevAngle = 0;
  omega = 0;
  /** Whole revolutions completed (scoring counts these). */
  revolutions = 0;

  constructor(def: SpinnerDef) {
    this.id = def.id;
    [this.ax, this.ay] = def.a;
    [this.bx, this.by] = def.b;
  }
}

export class Hole {
  readonly def: HoleDef;
  held: Ball | null = null;
  timer = 0;
  /** Seconds to hold the current ball; rules may extend it (Phase 4). */
  holdFor: number;
  /** A just-ejected ball is ignored until it has left, so it is not re-captured instantly. */
  ignore: Ball | null = null;

  constructor(def: HoleDef) {
    this.def = def;
    this.holdFor = def.holdTime;
  }
}

export class Disc {
  readonly def: DiscDef;
  omega: number;
  angle = 0;
  prevAngle = 0;
  constructor(def: DiscDef) {
    this.def = def;
    this.omega = def.omega;
  }
}

export class Magnet {
  readonly def: MagnetDef;
  /** Rules switch it on to grab; off releases. */
  active = false;
  constructor(def: MagnetDef) {
    this.def = def;
  }
}

export class Kickback {
  readonly def: KickbackDef;
  armed = true;
  /** Animation: seconds since it fired. */
  firedAgo = 99;
  constructor(def: KickbackDef) {
    this.def = def;
  }
}

/**
 * A ramp track sampled densely along its 3D centre line. The ball on a ramp is a point moving along the
 * track (arc length s, speed vs); gravity along the track's local slope drives it.
 */
export class RampTrack {
  readonly def: RampDef;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  /** Arc length at each sample. */
  readonly s: Float64Array;
  /** Unit 3D tangent at each sample. */
  readonly tx: Float64Array;
  readonly ty: Float64Array;
  readonly tz: Float64Array;
  readonly length: number;
  /** Mouth geometry: left/right corners and the entry direction. */
  readonly mouthAx: number;
  readonly mouthAy: number;
  readonly mouthBx: number;
  readonly mouthBy: number;
  readonly dirX: number;
  readonly dirY: number;

  constructor(def: RampDef) {
    this.def = def;
    const pts = catmullRom(def.path, 0.04);
    const n = pts.length;
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    this.z = new Float64Array(n);
    this.s = new Float64Array(n);
    this.tx = new Float64Array(n);
    this.ty = new Float64Array(n);
    this.tz = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      [this.x[i], this.y[i], this.z[i]] = pts[i];
      if (i > 0) this.s[i] = this.s[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.y[i] - this.y[i - 1], this.z[i] - this.z[i - 1]);
    }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      const dx = this.x[b] - this.x[a];
      const dy = this.y[b] - this.y[a];
      const dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dy, dz) || 1;
      this.tx[i] = dx / l;
      this.ty[i] = dy / l;
      this.tz[i] = dz / l;
    }
    this.length = this.s[n - 1];
    const a = (def.mouth.dirDeg * Math.PI) / 180;
    this.dirX = Math.cos(a);
    this.dirY = Math.sin(a);
    const h = def.mouth.width / 2;
    this.mouthAx = def.mouth.x - this.dirY * h;
    this.mouthAy = def.mouth.y + this.dirX * h;
    this.mouthBx = def.mouth.x + this.dirY * h;
    this.mouthBy = def.mouth.y - this.dirX * h;
  }

  /** Sample index at or before arc length s. */
  index(s: number): number {
    let lo = 0;
    let hi = this.s.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.s[mid] <= s) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** Position and tangent at arc length s, written into out (x, y, z, tx, ty, tz). */
  at(s: number, out: Float64Array): void {
    const i = this.index(s);
    const j = Math.min(i + 1, this.s.length - 1);
    const span = this.s[j] - this.s[i];
    const f = span > 0 ? Math.max(0, Math.min(1, (s - this.s[i]) / span)) : 0;
    out[0] = this.x[i] + (this.x[j] - this.x[i]) * f;
    out[1] = this.y[i] + (this.y[j] - this.y[i]) * f;
    out[2] = this.z[i] + (this.z[j] - this.z[i]) * f;
    out[3] = this.tx[i] + (this.tx[j] - this.tx[i]) * f;
    out[4] = this.ty[i] + (this.ty[j] - this.ty[i]) * f;
    out[5] = this.tz[i] + (this.tz[j] - this.tz[i]) * f;
  }
}

/** Centripetal-ish Catmull-Rom through the control points, resampled every `step` units. */
function catmullRom(ctrl: readonly Point3[], step: number): Point3[] {
  const out: Point3[] = [];
  const p = (i: number): Point3 => ctrl[Math.max(0, Math.min(ctrl.length - 1, i))];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = p(i - 1);
    const p1 = p(i);
    const p2 = p(i + 1);
    const p3 = p(i + 2);
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
    const n = Math.max(2, Math.ceil(segLen / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const c = (a: number, b: number, cc: number, d: number): number =>
        0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (-a + 3 * b - 3 * cc + d) * t3);
      out.push([c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1]), Math.max(0, c(p0[2], p1[2], p2[2], p3[2]))]);
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}
