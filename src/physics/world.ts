import { MATERIALS, NUDGE, PHYSICS, PLUNGER, FLIPPER } from '../config/physics.ts';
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
  e: number;
  mu: number;
  oneWay: boolean;
  tag: string;
}

/** A static circular post. */
export interface Post {
  x: number;
  y: number;
  r: number;
  e: number;
  mu: number;
  tag: string;
}

export class Ball {
  readonly id: number;
  x: number;
  y: number;
  vx = 0;
  vy = 0;
  active = true;
  constructor(id: number, x: number, y: number) {
    this.id = id;
    this.x = x;
    this.y = y;
  }
  get speed(): number {
    return Math.hypot(this.vx, this.vy);
  }
}

/** Reported for every impact above a small threshold. Phase 2+ hangs scoring and sound off this. */
export type HitListener = (tag: string, impactSpeed: number, ball: Ball) => void;
/** Test hook: called after every sub-step with the ball's position before that sub-step. */
export type SubstepListener = (ball: Ball, prevX: number, prevY: number) => void;

const HIT_EVENT_MIN = 0.6;
const GRID_CELL = 0.6;
const GRID_MARGIN = 1;

export class World {
  readonly table: TableDef;
  readonly segments: Segment[] = [];
  readonly posts: Post[] = [];
  readonly flippers: Flipper[];
  readonly plunger: Plunger;
  readonly balls: Ball[] = [];
  readonly R = PHYSICS.ballRadius;
  readonly gravityY = -PHYSICS.g * Math.sin((PHYSICS.slopeDeg * Math.PI) / 180);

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
    for (const w of table.walls) {
      const m = MATERIALS[w.material];
      const pts = w.closed ? [...w.points, w.points[0]] : w.points;
      for (let i = 0; i + 1 < pts.length; i++) {
        this.addSegment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], m.e, m.mu, !!w.oneWay, w.tag ?? 'wall');
      }
    }
    for (const p of table.posts) {
      const m = MATERIALS[p.material];
      this.posts.push({ x: p.x, y: p.y, r: p.r, e: m.e, mu: m.mu, tag: p.tag ?? 'post' });
    }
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

  addBall(x: number, y: number, vx = 0, vy = 0): Ball {
    const b = new Ball(this.nextBallId++, x, y);
    b.vx = vx;
    b.vy = vy;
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
    // Bumping the left side of the cabinet throws the ball to the right, and vice versa.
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
      const potential = f.pressed && f.theta < f.thetaUp ? FLIPPER.upMaxOmega * (f.length + f.r2) : f.tipSpeed;
      surface = Math.max(surface, potential);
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

    b.vy += this.gravityY * h;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0) {
      const k = Math.max(0, sp - PHYSICS.rollingDecel * h) / sp;
      const clamp = sp > PHYSICS.maxSpeed ? PHYSICS.maxSpeed / sp : 1;
      b.vx *= k * clamp;
      b.vy *= k * clamp;
    }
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
      this.resolve(b, nx, ny, R - d, 0, 0, s.e, s.mu, s.tag);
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
      this.resolve(b, nx, ny, rr - d, 0, 0, p.e, p.mu, p.tag);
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
    // Surface velocity at the contact point: omega x r.
    const cx = qx + nx * rr - f.px;
    const cy = qy + ny * rr - f.py;
    const svx = -f.angVel * cy;
    const svy = f.angVel * cx;
    this.resolve(b, nx, ny, reach - d, svx, svy, FLIPPER.restitution, FLIPPER.friction, f.side === 'left' ? 'flipperL' : 'flipperR');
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
    this.resolve(b, nx, ny, this.R - d, 0, p.vy, PLUNGER.restitution, 0.05, 'plunger');
  }

  /** Push the ball out along n and apply an impulse against a surface moving at (svx, svy). */
  private resolve(b: Ball, nx: number, ny: number, pen: number, svx: number, svy: number, e: number, mu: number, tag: string): void {
    b.x += nx * pen;
    b.y += ny * pen;
    const rvx = b.vx - svx;
    const rvy = b.vy - svy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return;
    const restitution = -vn < PHYSICS.restSpeed ? 0 : e;
    const jn = -(1 + restitution) * vn;
    const tx = -ny;
    const ty = nx;
    const vt = rvx * tx + rvy * ty;
    const dvt = vt > 0 ? -Math.min(vt, mu * jn) : Math.min(-vt, mu * jn);
    b.vx += jn * nx + dvt * tx;
    b.vy += jn * ny + dvt * ty;
    if (jn > HIT_EVENT_MIN && this.onHit) this.onHit(tag, -vn, b);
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
        const j2 = (-(1 + PHYSICS.ballBallRestitution) * vn) / 2;
        a.vx -= j2 * nx;
        a.vy -= j2 * ny;
        c.vx += j2 * nx;
        c.vy += j2 * ny;
        if (j2 > HIT_EVENT_MIN) this.onHit?.('ball', -vn, a);
      }
    }
  }

  private addSegment(ax: number, ay: number, bx: number, by: number, e: number, mu: number, oneWay: boolean, tag: string): void {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return;
    this.segments.push({ ax, ay, bx, by, dx, dy, len2: len * len, nx: -dy / len, ny: dx / len, e, mu, oneWay, tag });
  }

  private forCells(x0: number, y0: number, x1: number, y1: number, fn: (cell: number) => void): void {
    const c0 = Math.max(0, Math.floor((x0 + GRID_MARGIN) / GRID_CELL));
    const c1 = Math.min(this.cols - 1, Math.floor((x1 + GRID_MARGIN) / GRID_CELL));
    const r0 = Math.max(0, Math.floor((y0 + GRID_MARGIN) / GRID_CELL));
    const r1 = Math.min(this.rows - 1, Math.floor((y1 + GRID_MARGIN) / GRID_CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * this.cols + c);
  }
}
