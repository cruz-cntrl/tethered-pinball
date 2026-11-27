import { MATERIALS, NUDGE, PHYSICS, PLUNGER, FLIPPER, type Material } from '../config/physics.ts';
import type { TableDef } from '../config/table.ts';
import { Flipper } from './flipper.ts';
import { Plunger } from './plunger.ts';

/** A static line segment collider (walls are polylines of these). */
export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  dx: number;
  dy: number;
  len2: number;
  /** Unit left-hand normal (front side for one-way segments). */
  nx: number;
  ny: number;
  mat: Material;
  oneWay: boolean;
  tag: string;
}

/** A static circular post. */
export interface Post {
  x: number;
  y: number;
  r: number;
  mat: Material;
  tag: string;
}

/**
 * The ball is a solid steel sphere (mass 1, I = 2/5 m R^2) with full spin: wx, wy roll it across the
 * playfield, wz is "english" about the vertical axis that rails and rubbers grab.
 */
export class Ball {
  readonly id: number;
  x: number;
  y: number;
  vx = 0;
  vy = 0;
  wx = 0;
  wy = 0;
  wz = 0;
  active = true;
  constructor(id: number, x: number, y: number) {
    this.id = id;
    this.x = x;
    this.y = y;
  }
  get speed(): number {
    return Math.hypot(this.vx, this.vy);
  }
  /** Speed of the contact patch over the playfield: 0 when rolling, > 0 when skidding. */
  get slip(): number {
    return Math.hypot(this.vx - PHYSICS.ballRadius * this.wy, this.vy + PHYSICS.ballRadius * this.wx);
  }
}

/** Reported for every impact above a small threshold. Phase 2+ hangs scoring and sound off this. */
export type HitListener = (tag: string, impactSpeed: number, ball: Ball) => void;
/** Test hook: called after every sub-step with the ball's position before that sub-step. */
export type SubstepListener = (ball: Ball, prevX: number, prevY: number) => void;

const HIT_EVENT_MIN = 0.6;
const GRID_CELL = 0.6;
const GRID_MARGIN = 1;
/** Inverse moment of inertia factor for a solid sphere of mass 1: 1 / (2/5 R^2) = 5 / (2 R^2). */
const SPHERE_K = 2.5;
const PLUNGER_MAT: Material = { e: 0.1, falloff: 0, mu: 0.05 };

export class World {
  readonly table: TableDef;
  readonly segments: Segment[] = [];
  readonly posts: Post[] = [];
  readonly flippers: Flipper[];
  readonly plunger: Plunger;
  readonly balls: Ball[] = [];
  readonly R = PHYSICS.ballRadius;
  readonly gravityY: number;
  readonly normalG: number;

  onHit: HitListener | null = null;
  onSubstep: SubstepListener | null = null;
  /** Sub-steps used by the last fixed step (debug readout). */
  lastSubsteps = 1;
  time = 0;

  private nextBallId = 1;
  private nudgeCooldown = 0;
  // Uniform grid broad-phase over static colliders: per cell, indices into segments / posts.
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellSegs: number[][];
  private readonly cellPosts: number[][];

  constructor(table: TableDef) {
    this.table = table;
    const slope = (PHYSICS.slopeDeg * Math.PI) / 180;
    this.gravityY = -PHYSICS.g * Math.sin(slope);
    this.normalG = PHYSICS.g * Math.cos(slope);
    for (const w of table.walls) {
      const pts = w.closed ? [...w.points, w.points[0]] : w.points;
      for (let i = 0; i + 1 < pts.length; i++) {
        this.addSegment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], MATERIALS[w.material], !!w.oneWay, w.tag ?? 'wall');
      }
    }
    for (const p of table.posts) this.posts.push({ x: p.x, y: p.y, r: p.r, mat: MATERIALS[p.material], tag: p.tag ?? 'post' });
    this.flippers = table.flippers.map((f) => new Flipper(f.side, f.x, f.y));
    this.plunger = new Plunger(table.plunger.x0, table.plunger.x1, table.plunger.restY);

    this.cols = Math.ceil((table.width + 2 * GRID_MARGIN) / GRID_CELL);
    this.rows = Math.ceil((table.height + 2 * GRID_MARGIN) / GRID_CELL);
    this.cellSegs = Array.from({ length: this.cols * this.rows }, () => []);
    this.cellPosts = Array.from({ length: this.cols * this.rows }, () => []);
    const pad = this.R + 0.05;
    this.segments.forEach((s, i) => {
      this.forCells(Math.min(s.ax, s.bx) - pad, Math.min(s.ay, s.by) - pad, Math.max(s.ax, s.bx) + pad, Math.max(s.ay, s.by) + pad, (c) => this.cellSegs[c].push(i));
    });
    this.posts.forEach((p, i) => {
      const r = p.r + pad;
      this.forCells(p.x - r, p.y - r, p.x + r, p.y + r, (c) => this.cellPosts[c].push(i));
    });
  }

  get leftFlipper(): Flipper {
    return this.flippers[0];
  }
  get rightFlipper(): Flipper {
    return this.flippers[1];
  }

  /** Adds a ball. By default it is rolling (spin matches velocity), like a ball that has been on the table. */
  addBall(x: number, y: number, vx = 0, vy = 0, rolling = true): Ball {
    const b = new Ball(this.nextBallId++, x, y);
    b.vx = vx;
    b.vy = vy;
    if (rolling) {
      b.wy = vx / this.R;
      b.wx = -vy / this.R;
    }
    this.balls.push(b);
    return b;
  }

  /** Spawns a ball resting on the plunger. */
  serveBall(): Ball {
    return this.addBall(this.table.ballStart[0], this.plunger.tipY + this.R + 0.002);
  }

  removeInactive(): void {
    for (let i = this.balls.length - 1; i >= 0; i--) if (!this.balls[i].active) this.balls.splice(i, 1);
  }

  isInShooterLane(b: Ball): boolean {
    return b.x > this.table.shooterLane.laneX && b.y < this.table.shooterLane.laneTopY;
  }

  /** Bump the cabinet. Returns false while the nudge is cooling down. */
  nudge(dir: 'left' | 'right' | 'up'): boolean {
    if (this.nudgeCooldown > 0) return false;
    this.nudgeCooldown = NUDGE.cooldown;
    // Bumping the left side of the cabinet throws the ball to the right, and vice versa. The table moves under
    // the ball, so it changes the ball's velocity but not its spin: the ball skids briefly, as on a real machine.
    const vx = dir === 'left' ? NUDGE.side : dir === 'right' ? -NUDGE.side : 0;
    const vy = dir === 'up' ? NUDGE.up : NUDGE.up * 0.35;
    for (const b of this.balls) {
      if (!b.active || this.isInShooterLane(b)) continue;
      b.vx += vx;
      b.vy += vy;
    }
    return true;
  }

  /** Advance one fixed step (normally 1 / PHYSICS.hz). */
  step(dt: number): void {
    this.time += dt;
    this.nudgeCooldown = Math.max(0, this.nudgeCooldown - dt);

    // Pick the sub-step count from the fastest relative motion this step could contain.
    let fastest = 0;
    for (const b of this.balls) if (b.active) fastest = Math.max(fastest, b.speed);
    let surface = Math.abs(this.plunger.vy);
    if (this.plunger.pulling || this.plunger.pullTarget !== null) surface = Math.max(surface, PLUNGER.maxSpeed * 0.1);
    for (const f of this.flippers) {
      // A flipper starting its stroke this step reaches full speed within it.
      const potential = f.pressed && f.theta < f.thetaUp ? FLIPPER.upMaxOmega * (f.length + f.r2) : 0;
      surface = Math.max(surface, potential, f.tipSpeed);
    }
    if (this.plunger.isReleasing) surface = Math.max(surface, PLUNGER.maxSpeed);
    const travel = (fastest + surface + Math.abs(this.gravityY) * dt) * dt;
    const n = Math.min(PHYSICS.maxSubsteps, Math.max(1, Math.ceil(travel / (PHYSICS.substepTravel * this.R))));
    this.lastSubsteps = n;
    const h = dt / n;

    for (let s = 0; s < n; s++) {
      for (const f of this.flippers) f.update(h);
      this.plunger.update(h);
      for (const b of this.balls) if (b.active) this.integrate(b, h);
      if (this.balls.length > 1) this.collideBalls();
    }
  }

  private integrate(b: Ball, h: number): void {
    const prevX = b.x;
    const prevY = b.y;
    const R = this.R;

    b.vy += this.gravityY * h;

    // Playfield contact. The contact patch slips at u = v + w x (-R z). Friction (capped by mu * N) pushes u
    // toward zero; on a sphere an impulse J changes u by 7/2 J, so J = -2/7 u removes the slip exactly. This
    // one rule gives skid-then-roll after hits and the 5/7 g sin(slope) acceleration of a rolling ball.
    const ux = b.vx - R * b.wy;
    const uy = b.vy + R * b.wx;
    const u = Math.hypot(ux, uy);
    if (u > 1e-9) {
      const maxJ = PHYSICS.playfieldFriction * this.normalG * h;
      const scale = Math.min((2 / 7) * u, maxJ) / u;
      const jx = -ux * scale;
      const jy = -uy * scale;
      b.vx += jx;
      b.vy += jy;
      b.wx += (SPHERE_K / R) * jy;
      b.wy -= (SPHERE_K / R) * jx;
    }

    // Rolling resistance slows velocity and roll together, so a rolling ball stays rolling.
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0) {
      const k = Math.max(0, sp - PHYSICS.rollingDecel * h) / sp;
      const clamp = sp > PHYSICS.maxSpeed ? PHYSICS.maxSpeed / sp : 1;
      b.vx *= k * clamp;
      b.vy *= k * clamp;
      b.wx *= k * clamp;
      b.wy *= k * clamp;
    }
    b.wz *= Math.max(0, 1 - PHYSICS.spinDecay * h);

    b.x += b.vx * h;
    b.y += b.vy * h;

    this.collideStatics(b);
    for (const f of this.flippers) this.collideFlipper(b, f);
    this.collidePlunger(b);

    if (b.y < PHYSICS.drainY) {
      b.active = false;
      this.onHit?.('drain', 0, b);
    } else if (b.x < -GRID_MARGIN || b.x > this.table.width + GRID_MARGIN || b.y > this.table.height + GRID_MARGIN) {
      // Should never happen; guarded so a physics bug cannot leave a ball lost forever.
      b.active = false;
      this.onHit?.('lost', 0, b);
    }
    this.onSubstep?.(b, prevX, prevY);
  }

  private collideStatics(b: Ball): void {
    const cx = Math.floor((b.x + GRID_MARGIN) / GRID_CELL);
    const cy = Math.floor((b.y + GRID_MARGIN) / GRID_CELL);
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return;
    const cell = cy * this.cols + cx;
    const R = this.R;

    for (const i of this.cellSegs[cell]) {
      const s = this.segments[i];
      let t = ((b.x - s.ax) * s.dx + (b.y - s.ay) * s.dy) / s.len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = s.ax + t * s.dx;
      const qy = s.ay + t * s.dy;
      let nx = b.x - qx;
      let ny = b.y - qy;
      const d2 = nx * nx + ny * ny;
      if (d2 >= R * R) continue;
      if (s.oneWay) {
        const side = (b.x - s.ax) * s.nx + (b.y - s.ay) * s.ny;
        if (side <= 0 || b.vx * s.nx + b.vy * s.ny >= 0) continue;
      }
      const d = Math.sqrt(d2);
      if (d < 1e-9) {
        nx = s.nx;
        ny = s.ny;
      } else {
        nx /= d;
        ny /= d;
      }
      this.resolve(b, nx, ny, R - d, 0, 0, s.mat, s.tag, null, 0, 0);
    }

    for (const i of this.cellPosts[cell]) {
      const p = this.posts[i];
      let nx = b.x - p.x;
      let ny = b.y - p.y;
      const rr = p.r + R;
      const d2 = nx * nx + ny * ny;
      if (d2 >= rr * rr) continue;
      const d = Math.sqrt(d2) || 1e-9;
      nx /= d;
      ny /= d;
      this.resolve(b, nx, ny, rr - d, 0, 0, p.mat, p.tag, null, 0, 0);
    }
  }

  private collideFlipper(b: Ball, f: Flipper): void {
    // Closest point on the pivot-to-tip axis, radius interpolated along it (tapered capsule).
    const ex = f.tipX - f.px;
    const ey = f.tipY - f.py;
    let t = ((b.x - f.px) * ex + (b.y - f.py) * ey) / (f.length * f.length);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = f.px + ex * t;
    const qy = f.py + ey * t;
    const rr = f.r1 + (f.r2 - f.r1) * t;
    let nx = b.x - qx;
    let ny = b.y - qy;
    const reach = rr + this.R;
    const d2 = nx * nx + ny * ny;
    if (d2 >= reach * reach) return;
    const d = Math.sqrt(d2) || 1e-9;
    nx /= d;
    ny /= d;
    // Contact point relative to the pivot, and the flipper surface velocity there (omega x r).
    const cx = qx + nx * rr - f.px;
    const cy = qy + ny * rr - f.py;
    const svx = -f.angVel * cy;
    const svy = f.angVel * cx;
    this.resolve(b, nx, ny, reach - d, svx, svy, FLIPPER.rubber, f.side === 'left' ? 'flipperL' : 'flipperR', f, cx, cy);
  }

  private collidePlunger(b: Ball): void {
    const p = this.plunger;
    if (b.x < p.x0 - this.R || b.x > p.x1 + this.R) return;
    const qx = b.x < p.x0 ? p.x0 : b.x > p.x1 ? p.x1 : b.x;
    let nx = b.x - qx;
    let ny = b.y - p.tipY;
    if (ny < -this.R * 0.5) return; // below the tip face: not ours
    const d2 = nx * nx + ny * ny;
    if (d2 >= this.R * this.R) return;
    const d = Math.sqrt(d2) || 1e-9;
    nx /= d;
    ny /= d;
    PLUNGER_MAT.e = PLUNGER.restitution;
    this.resolve(b, nx, ny, this.R - d, 0, p.vy, PLUNGER_MAT, 'plunger', null, 0, 0);
  }

  /**
   * Contact between the ball and a surface whose normal (toward the ball) is n, moving at (svx, svy).
   * `body` is a flipper when the surface can be pushed back; (cx, cy) is then the contact point relative to
   * its pivot. Normal impulse uses both masses; the tangential impulse is Coulomb friction acting on the
   * contact-point slip, which includes the ball's vertical-axis spin, so rubbers and rails put spin on it.
   */
  private resolve(b: Ball, nx: number, ny: number, pen: number, svx: number, svy: number, mat: Material, tag: string, body: Flipper | null, cx: number, cy: number): void {
    b.x += nx * pen;
    b.y += ny * pen;
    const rvx = b.vx - svx;
    const rvy = b.vy - svy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return;

    const impact = -vn;
    const e = impact < PHYSICS.restSpeed ? 0 : mat.e / (1 + mat.falloff * impact);
    // Effective inverse mass along n: ball (1) plus the flipper's rotational term (r x n)^2 / I.
    const rn = cx * ny - cy * nx;
    const invBody = body ? (rn * rn) / FLIPPER.inertia : 0;
    const jn = ((1 + e) * impact) / (1 + invBody);

    // Tangential slip at the contact point: (v - s).t - R wz, with t = (-ny, nx).
    const tx = -ny;
    const ty = nx;
    const slip = rvx * tx + rvy * ty - this.R * b.wz;
    // An impulse Jt along t changes the slip by 7/2 Jt (ball translation + spin); cap by mu * jn.
    let jt = -(2 / 7) * slip;
    const maxJt = mat.mu * jn;
    if (jt > maxJt) jt = maxJt;
    else if (jt < -maxJt) jt = -maxJt;

    b.vx += jn * nx + jt * tx;
    b.vy += jn * ny + jt * ty;
    b.wz -= (SPHERE_K / this.R) * jt;

    if (body) {
      // Equal and opposite impulse on the flipper, as torque about its pivot.
      const rt = cx * ty - cy * tx;
      body.addAngularVelocity(-(jn * rn + jt * rt) / FLIPPER.inertia);
    }
    if (jn > HIT_EVENT_MIN && this.onHit) this.onHit(tag, impact, b);
  }

  private collideBalls(): void {
    const R2 = 2 * this.R;
    for (let i = 0; i < this.balls.length; i++) {
      const a = this.balls[i];
      if (!a.active) continue;
      for (let j = i + 1; j < this.balls.length; j++) {
        const c = this.balls[j];
        if (!c.active) continue;
        let nx = c.x - a.x;
        let ny = c.y - a.y;
        const d2 = nx * nx + ny * ny;
        if (d2 >= R2 * R2) continue;
        const d = Math.sqrt(d2) || 1e-9;
        nx /= d;
        ny /= d;
        const push = (R2 - d) / 2;
        a.x -= nx * push;
        a.y -= ny * push;
        c.x += nx * push;
        c.y += ny * push;
        const vn = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
        if (vn >= 0) continue;
        // Polished steel on steel: near-frictionless, so spin is not exchanged.
        const j2 = (-(1 + PHYSICS.ballBallRestitution) * vn) / 2;
        a.vx -= j2 * nx;
        a.vy -= j2 * ny;
        c.vx += j2 * nx;
        c.vy += j2 * ny;
        if (j2 > HIT_EVENT_MIN) this.onHit?.('ball', -vn, a);
      }
    }
  }

  private addSegment(ax: number, ay: number, bx: number, by: number, mat: Material, oneWay: boolean, tag: string): void {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return;
    this.segments.push({ ax, ay, bx, by, dx, dy, len2: len * len, nx: -dy / len, ny: dx / len, mat, oneWay, tag });
  }

  private forCells(x0: number, y0: number, x1: number, y1: number, fn: (cell: number) => void): void {
    const c0 = Math.max(0, Math.floor((x0 + GRID_MARGIN) / GRID_CELL));
    const c1 = Math.min(this.cols - 1, Math.floor((x1 + GRID_MARGIN) / GRID_CELL));
    const r0 = Math.max(0, Math.floor((y0 + GRID_MARGIN) / GRID_CELL));
    const r1 = Math.min(this.rows - 1, Math.floor((y1 + GRID_MARGIN) / GRID_CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * this.cols + c);
  }
}
