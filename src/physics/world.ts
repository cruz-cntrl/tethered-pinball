import { ELEMENTS, MATERIALS, NUDGE, PHYSICS, PLUNGER, FLIPPER, type Material } from '../config/physics.ts';
import type { TableDef } from '../config/table.ts';
import { Flipper } from './flipper.ts';
import { Plunger } from './plunger.ts';
import { Disc, DropTarget, Hole, Kickback, Magnet, RampTrack, Spinner } from './elements.ts';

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
  /** Disabled segments (dropped targets) are ignored. */
  enabled: boolean;
  /** Slingshot kicking face. */
  kick: boolean;
  target: DropTarget | null;
  /** Ignored by captive balls. */
  playOnly: boolean;
  /** Stand-up target switch id ('' when not a switch). */
  switchId: string;
}

/** A static circular post (or pop bumper when kick is set). */
export interface Post {
  x: number;
  y: number;
  r: number;
  mat: Material;
  tag: string;
  kick: boolean;
}

/**
 * The ball is a solid steel sphere (mass 1, I = 2/5 m R^2) with full spin: wx, wy roll it across the
 * playfield, wz is "english" about the vertical axis that rails and rubbers grab.
 */
export class Ball {
  readonly id: number;
  x: number;
  y: number;
  /** Height above the playfield (ramps). */
  z = 0;
  vx = 0;
  vy = 0;
  wx = 0;
  wy = 0;
  wz = 0;
  active = true;
  /** A captive ball lives in its channel forever and is never a play ball. */
  captive = false;
  /** Riding a ramp: track, arc length and speed along it. */
  ramp: RampTrack | null = null;
  s = 0;
  vs = 0;
  /** Sitting in a saucer or scoop. */
  held: Hole | null = null;
  /** Rollover / target switches the ball is currently over (edge-triggered events). */
  readonly inside = new Set<string>();
  /** Seconds this ball has been sitting still somewhere it should not (ball search). */
  stillTime = 0;
  /** Position at the start of the current step (render interpolation). */
  px: number;
  py: number;
  pz = 0;
  constructor(id: number, x: number, y: number) {
    this.id = id;
    this.x = x;
    this.y = y;
    this.px = x;
    this.py = y;
  }
  /** After a teleport (subway): draw it at the new spot instead of sliding it across the table. */
  snap(): void {
    this.px = this.x;
    this.py = this.y;
    this.pz = this.z;
  }
  get speed(): number {
    return this.ramp ? Math.abs(this.vs) : Math.hypot(this.vx, this.vy);
  }
  /** Speed of the contact patch over the playfield: 0 when rolling, > 0 when skidding. */
  get slip(): number {
    return Math.hypot(this.vx - PHYSICS.ballRadius * this.wy, this.vy + PHYSICS.ballRadius * this.wx);
  }
  /** On the playfield and free to move (not held, not on a ramp). */
  get free(): boolean {
    return this.active && !this.held && !this.ramp;
  }
}

export type PinEventType =
  | 'bumper'
  | 'sling'
  | 'drop'
  | 'bankDown'
  | 'bankReset'
  | 'rollover'
  | 'spinner'
  | 'spinnerRev'
  | 'holeEnter'
  | 'holeEject'
  | 'rampEnter'
  | 'ramp'
  | 'rampFail'
  | 'rampReject'
  | 'captive'
  | 'kickback'
  | 'ballSearch'
  | 'standup'
  | 'drain';

/** Gameplay events (scoring, lights and sound hang off these). */
export interface PinEvent {
  type: PinEventType;
  id: string;
  ball: Ball | null;
  /** Impact or travel speed where meaningful, else 0. */
  speed: number;
}

/** Raw impacts above a small threshold, plus 'drain' / 'lost'. */
export type HitListener = (tag: string, impactSpeed: number, ball: Ball) => void;
/** Test hook: after every sub-step, with the position before it. `jumped` = moved by rule, not by motion. */
export type SubstepListener = (ball: Ball, prevX: number, prevY: number, jumped: boolean) => void;

const HIT_EVENT_MIN = 0.6;
const GRID_CELL = 0.6;
const GRID_MARGIN = 1;
/** Inverse moment of inertia factor for a solid sphere of mass 1: 1 / (2/5 R^2) = 5 / (2 R^2). */
const SPHERE_K = 2.5;
const PLUNGER_MAT: Material = { e: 0.1, falloff: 0, mu: 0.05 };
const FRONT_HIT = 0.5;
const rampScratch = new Float64Array(6);

export class World {
  readonly table: TableDef;
  readonly segments: Segment[] = [];
  readonly posts: Post[] = [];
  readonly flippers: Flipper[];
  readonly plunger: Plunger;
  readonly balls: Ball[] = [];
  readonly dropTargets: DropTarget[] = [];
  readonly spinners: Spinner[];
  readonly holes: Hole[];
  readonly kickbacks: Kickback[];
  readonly ramps: RampTrack[];
  readonly discs: Disc[];
  readonly magnets: Magnet[];
  readonly R = PHYSICS.ballRadius;
  readonly gravityY: number;
  readonly normalG: number;

  onHit: HitListener | null = null;
  onEvent: ((e: PinEvent) => void) | null = null;
  onSubstep: SubstepListener | null = null;
  /** Sub-steps used by the last fixed step (debug readout). */
  lastSubsteps = 1;
  time = 0;
  /** How many times ball search has fired. */
  ballSearches = 0;

  private nextBallId = 1;
  private nudgeCooldown = 0;
  private readonly pendingReset = new Map<DropTarget, number>();
  /** Debounce for stand-up switches. */
  private readonly switchTimes = new Map<string, number>();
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
        this.addSegment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], MATERIALS[w.material], !!w.oneWay, w.tag ?? 'wall', !!w.kick, null, !!w.playOnly, w.switchId ?? '');
      }
    }
    for (const bank of table.dropBanks) {
      for (let i = 0; i < bank.count; i++) {
        const t = new DropTarget(bank, i);
        const c = [...t.corners, t.corners[0]];
        for (let k = 0; k < 4; k++) {
          t.segments.push(this.segments.length);
          this.addSegment(c[k][0], c[k][1], c[k + 1][0], c[k + 1][1], MATERIALS.target, false, `${bank.id}:${i}`, false, t);
        }
        this.dropTargets.push(t);
      }
    }
    for (const p of table.posts) {
      this.posts.push({ x: p.x, y: p.y, r: p.r, mat: MATERIALS[p.material], tag: p.tag ?? 'post', kick: !!p.kick });
    }
    this.flippers = table.flippers.map((f) => new Flipper(f.side, f.x, f.y));
    this.plunger = new Plunger(table.plunger.x0, table.plunger.x1, table.plunger.restY);
    this.spinners = table.spinners.map((s) => new Spinner(s));
    this.holes = table.holes.map((h) => new Hole(h));
    this.kickbacks = table.kickbacks.map((k) => new Kickback(k));
    this.ramps = table.ramps.map((r) => new RampTrack(r));
    this.discs = (table.discs ?? []).map((d) => new Disc(d));
    this.magnets = (table.magnets ?? []).map((m) => new Magnet(m));
    for (const c of table.captives) {
      const b = this.addBall(c.x, c.restY);
      b.captive = true;
    }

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

  /** Every flipper on one side (the upper flipper shares its side's button). */
  flippersOn(side: 'left' | 'right'): Flipper[] {
    return this.flippers.filter((f) => f.side === side);
  }

  get leftFlipper(): Flipper {
    return this.flippers[0];
  }
  get rightFlipper(): Flipper {
    return this.flippers[1];
  }
  /** Balls in play (not captive balls). */
  get playBalls(): Ball[] {
    return this.balls.filter((b) => b.active && !b.captive);
  }

  /** Adds a ball. By default it is rolling (spin matches velocity), like a ball that has been on the table. */
  addBall(x: number, y: number, vx = 0, vy = 0, rolling = true): Ball {
    const b = new Ball(this.nextBallId++, x, y);
    b.vx = vx;
    b.vy = vy;
    if (rolling) this.setRolling(b);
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
    return b.free && b.x > this.table.shooterLane.laneX && b.y < this.table.shooterLane.laneTopY;
  }

  /** Raise every target in a bank (waits for any ball sitting where a target would pop up). */
  resetBank(bankId: string): void {
    for (const t of this.dropTargets) if (t.bank === bankId && t.down && !this.pendingReset.has(t)) this.pendingReset.set(t, 0);
  }

  bankTargets(bankId: string): DropTarget[] {
    return this.dropTargets.filter((t) => t.bank === bankId);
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
      if (!b.free || this.isInShooterLane(b)) continue;
      b.vx += vx;
      b.vy += vy;
    }
    return true;
  }

  /** Advance one fixed step (normally 1 / PHYSICS.hz). */
  step(dt: number): void {
    // Remember where everything was, so the renderer can draw between steps.
    for (const b of this.balls) {
      b.px = b.x;
      b.py = b.y;
      b.pz = b.z;
    }
    for (const f of this.flippers) f.prevAngle = f.angle;
    this.plunger.prevTipY = this.plunger.tipY;
    for (const s of this.spinners) s.prevAngle = s.angle;
    for (const d of this.discs) d.prevAngle = d.angle;
    this.time += dt;
    this.nudgeCooldown = Math.max(0, this.nudgeCooldown - dt);
    this.updateHoles(dt);
    this.updateSpinners(dt);
    this.updateResets(dt);
    for (const k of this.kickbacks) k.firedAgo += dt;
    for (const d of this.discs) d.angle += d.omega * dt;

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
    // A bumper, sling or kickback can add this much speed part-way through the step.
    surface = Math.max(surface, ELEMENTS.bumperKick, ELEMENTS.slingKick, ELEMENTS.kickbackSpeed);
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
    this.watchForStuckBalls(dt);
  }

  /** Is this ball sitting still somewhere a player cannot free it (not cradled, not on the plunger)? */
  isStranded(b: Ball): boolean {
    if (!b.free || b.captive || b.speed > 0.05 || this.isInShooterLane(b)) return false;
    for (const f of this.flippers) if (this.flipperGap(b, f) < 0.03) return false;
    return true;
  }

  private watchForStuckBalls(dt: number): void {
    let search = false;
    for (const b of this.balls) {
      if (!this.isStranded(b)) {
        b.stillTime = 0;
        continue;
      }
      b.stillTime += dt;
      if (b.stillTime >= ELEMENTS.ballSearchAfter) search = true;
    }
    if (search) this.ballSearch();
  }

  /**
   * Ball search, as real machines do when no switch has closed for a while: pulse every coil. Drop targets
   * next to a stranded ball pop up (shoving it clear), bumpers fire at any ball touching them, saucers eject.
   */
  ballSearch(): void {
    this.ballSearches++;
    for (const b of this.balls) {
      if (!this.isStranded(b)) continue;
      b.stillTime = 0;
      for (const t of this.dropTargets) {
        if (t.down && Math.hypot(b.x - t.x, b.y - t.y) < t.halfWidth + t.depth + this.R + 0.05) this.pendingReset.set(t, 1);
      }
      for (const p of this.posts) {
        if (!p.kick) continue;
        const dx = b.x - p.x;
        const dy = b.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d < p.r + this.R + 0.05) {
          b.vx += (dx / d) * ELEMENTS.bumperKick;
          b.vy += (dy / d) * ELEMENTS.bumperKick;
        }
      }
    }
    for (const hole of this.holes) if (hole.held) hole.timer = hole.holdFor;
    this.updateResets(0);
    this.emit('ballSearch', 'ballSearch', null, 0);
  }

  /** Gap between the ball surface and the flipper surface (negative = overlapping). */
  flipperGap(b: Ball, f: Flipper): number {
    const ex = f.tipX - f.px;
    const ey = f.tipY - f.py;
    let t = ((b.x - f.px) * ex + (b.y - f.py) * ey) / (f.length * f.length);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const rr = f.r1 + (f.r2 - f.r1) * t;
    return Math.hypot(b.x - (f.px + ex * t), b.y - (f.py + ey * t)) - rr - this.R;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Ball motion

  private integrate(b: Ball, h: number): void {
    const prevX = b.x;
    const prevY = b.y;
    if (b.held) {
      this.onSubstep?.(b, prevX, prevY, true);
      return;
    }
    if (b.ramp) {
      this.rideRamp(b, h);
      this.onSubstep?.(b, prevX, prevY, true);
      return;
    }
    const R = this.R;

    b.vy += this.gravityY * h;

    // Magnets pull toward their centre, harder near it, with damping so a caught ball settles and is held.
    for (const m of this.magnets) {
      if (!m.active) continue;
      const dx = m.def.x - b.x;
      const dy = m.def.y - b.y;
      const d = Math.hypot(dx, dy);
      if (d > m.def.r) continue;
      // Strongest just outside the core, fading linearly to zero at the centre (like a real coil's field), so a
      // caught ball settles instead of chattering across the middle.
      const core = 0.12;
      const pull = ELEMENTS.magnetPull * (1 + 2 * (1 - d / m.def.r)) * Math.min(1, d / core);
      const damp = Math.max(0, 1 - ELEMENTS.magnetDamping * h);
      if (d > 1e-6) {
        b.vx += (dx / d) * pull * h;
        b.vy += (dy / d) * pull * h;
      }
      b.vx *= damp;
      b.vy *= damp;
      b.wx *= damp;
      b.wy *= damp;
    }

    // A spinning disc moves the surface under the ball: slip is measured against that moving surface.
    let surfX = 0;
    let surfY = 0;
    for (const disc of this.discs) {
      const rx = b.x - disc.def.x;
      const ry = b.y - disc.def.y;
      if (rx * rx + ry * ry > disc.def.r * disc.def.r) continue;
      surfX = -disc.omega * ry;
      surfY = disc.omega * rx;
    }

    // Playfield contact. The contact patch slips at u = v + w x (-R z). Friction (capped by mu * N) pushes u
    // toward zero; on a sphere an impulse J changes u by 7/2 J, so J = -2/7 u removes the slip exactly. This
    // one rule gives skid-then-roll after hits and the 5/7 g sin(slope) acceleration of a rolling ball.
    const ux = b.vx - R * b.wy - surfX;
    const uy = b.vy + R * b.wx - surfY;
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
    let pinched = false;
    for (const f of this.flippers) pinched = this.collideFlipper(b, f) || pinched;
    if (pinched) {
      // A ball squeezed between a flipper and a wall: resolve both again so neither push wins outright.
      this.collideStatics(b);
      for (const f of this.flippers) this.collideFlipper(b, f);
    }
    this.collidePlunger(b);

    let jumped = false;
    if (!b.captive) {
      jumped = this.checkRampMouths(b, prevX, prevY);
      if (!b.ramp) {
        this.checkSpinners(b, prevX, prevY);
        this.checkRollovers(b);
        jumped = this.checkHoles(b) || jumped;
        this.checkKickbacks(b);
      }
    } else {
      this.checkCaptive(b);
    }

    if (b.y < PHYSICS.drainY) {
      b.active = false;
      this.onHit?.('drain', 0, b);
      this.emit('drain', 'drain', b, 0);
    } else if (b.x < -GRID_MARGIN || b.x > this.table.width + GRID_MARGIN || b.y > this.table.height + GRID_MARGIN) {
      // Should never happen; guarded so a physics bug cannot leave a ball lost forever.
      b.active = false;
      this.onHit?.('lost', 0, b);
    }
    this.onSubstep?.(b, prevX, prevY, jumped);
  }

  private setRolling(b: Ball): void {
    b.wy = b.vx / this.R;
    b.wx = -b.vy / this.R;
  }

  private emit(type: PinEventType, id: string, ball: Ball | null, speed: number): void {
    this.onEvent?.({ type, id, ball, speed });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Collisions

  private collideStatics(b: Ball): void {
    const cx = Math.floor((b.x + GRID_MARGIN) / GRID_CELL);
    const cy = Math.floor((b.y + GRID_MARGIN) / GRID_CELL);
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return;
    const cell = cy * this.cols + cx;
    const R = this.R;

    for (const i of this.cellSegs[cell]) {
      const s = this.segments[i];
      if (!s.enabled || (s.playOnly && b.captive)) continue;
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
      const impact = this.resolve(b, nx, ny, R - d, 0, 0, s.mat, s.tag, null, 0, 0);
      // Slings fire only when the rubber between the end posts is struck; the rigid posts never fire them.
      if (s.kick && impact > ELEMENTS.slingMin && t > 0.12 && t < 0.88) {
        b.vx += nx * ELEMENTS.slingKick;
        b.vy += ny * ELEMENTS.slingKick;
        this.emit('sling', s.tag, b, impact);
      } else if (s.target && impact > ELEMENTS.dropMin && nx * s.target.fx + ny * s.target.fy > FRONT_HIT) {
        this.knockDown(s.target, b, impact);
      } else if (s.switchId && impact > ELEMENTS.standupMin) {
        const last = this.switchTimes.get(s.switchId) ?? -1;
        if (this.time - last > 0.25) {
          this.switchTimes.set(s.switchId, this.time);
          this.emit('standup', s.switchId, b, impact);
        }
      }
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
      const impact = this.resolve(b, nx, ny, rr - d, 0, 0, p.mat, p.tag, null, 0, 0);
      if (p.kick && impact > ELEMENTS.bumperMin) {
        b.vx += nx * ELEMENTS.bumperKick;
        b.vy += ny * ELEMENTS.bumperKick;
        this.emit('bumper', p.tag, b, impact);
      }
    }
  }

  private collideFlipper(b: Ball, f: Flipper): boolean {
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
    if (d2 >= reach * reach) return false;
    const d = Math.sqrt(d2) || 1e-9;
    nx /= d;
    ny /= d;
    // Contact point relative to the pivot, and the flipper surface velocity there (omega x r).
    const cx = qx + nx * rr - f.px;
    const cy = qy + ny * rr - f.py;
    const svx = -f.angVel * cy;
    const svy = f.angVel * cx;
    this.resolve(b, nx, ny, reach - d, svx, svy, FLIPPER.rubber, f.side === 'left' ? 'flipperL' : 'flipperR', f, cx, cy);
    return true;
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
   * Returns the impact speed (0 when the ball was already separating).
   */
  private resolve(b: Ball, nx: number, ny: number, pen: number, svx: number, svy: number, mat: Material, tag: string, body: Flipper | null, cx: number, cy: number): number {
    b.x += nx * pen;
    b.y += ny * pen;
    const rvx = b.vx - svx;
    const rvy = b.vy - svy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return 0;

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
    return impact;
  }

  private collideBalls(): void {
    const R2 = 2 * this.R;
    for (let i = 0; i < this.balls.length; i++) {
      const a = this.balls[i];
      if (!a.free) continue;
      for (let j = i + 1; j < this.balls.length; j++) {
        const c = this.balls[j];
        if (!c.free) continue;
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

  // ---------------------------------------------------------------------------------------------------------
  // Elements

  private knockDown(t: DropTarget, b: Ball, impact: number): void {
    if (t.down) return;
    t.down = true;
    for (const i of t.segments) this.segments[i].enabled = false;
    this.emit('drop', `${t.bank}:${t.index}`, b, impact);
    if (this.dropTargets.every((x) => x.bank !== t.bank || x.down)) this.emit('bankDown', t.bank, b, impact);
  }

  /**
   * Raise pending targets. A bank with an enclosed area behind it waits until that area is empty (the ball rolls
   * out through the gap). A ball resting where a target would rise delays it for up to a second; after that the
   * target pops up anyway and shoves the ball clear, as a real reset coil does.
   */
  private updateResets(dt: number): void {
    if (this.pendingReset.size === 0) return;
    const clear = this.R + 0.02;
    for (const [t, waited] of this.pendingReset) {
      const def = this.table.dropBanks.find((b) => b.id === t.bank)!;
      if (def.behind && this.balls.some((b) => b.free && pointInPolygon(b.x, b.y, def.behind!))) continue;
      const near = this.balls.filter((b) => b.free && Math.hypot(b.x - t.x, b.y - t.y) < t.halfWidth + t.depth + clear);
      if (near.length && waited < 1) {
        this.pendingReset.set(t, waited + dt);
        continue;
      }
      for (const b of near) {
        const side = (b.x - t.x) * t.fx + (b.y - t.y) * t.fy > 0 ? 1 : -1;
        const out = side > 0 ? this.R + 0.01 : t.depth + this.R + 0.01;
        b.x = t.x + t.fx * side * out;
        b.y = t.y + t.fy * side * out;
        b.vx += t.fx * side * 2;
        b.vy += t.fy * side * 2;
      }
      t.down = false;
      for (const i of t.segments) this.segments[i].enabled = true;
      this.pendingReset.delete(t);
      if (![...this.pendingReset.keys()].some((x) => x.bank === t.bank)) this.emit('bankReset', t.bank, null, 0);
    }
  }

  /** Ramp mouths: a ball crossing a mouth line inward either climbs the ramp or bounces off the lip. */
  private checkRampMouths(b: Ball, px: number, py: number): boolean {
    for (const r of this.ramps) {
      if (!segmentsCross(px, py, b.x, b.y, r.mouthAx, r.mouthAy, r.mouthBx, r.mouthBy)) continue;
      const along = b.vx * r.dirX + b.vy * r.dirY;
      if (along <= 0) continue;
      const sp = Math.hypot(b.vx, b.vy);
      if (along / sp >= Math.cos((ELEMENTS.rampAcceptDeg * Math.PI) / 180)) {
        b.ramp = r;
        b.s = 0.001;
        b.vs = along; // the sideways part of the velocity is lost against the ramp walls
        b.wx = b.wy = b.wz = 0;
        this.emit('rampEnter', r.def.id, b, along);
      } else {
        const k = (1 + ELEMENTS.rampRejectBounce) * along;
        b.vx -= k * r.dirX;
        b.vy -= k * r.dirY;
        b.x = px;
        b.y = py;
        this.emit('rampReject', r.def.id, b, along);
      }
      return true;
    }
    return false;
  }

  /** Ride the ramp: gravity along the local 3D slope (rolling factor 5/7) minus ramp drag. */
  private rideRamp(b: Ball, h: number): void {
    const r = b.ramp!;
    const t = rampScratch;
    r.at(b.s, t);
    const along = (this.gravityY * t[4] - this.normalG * t[5]) * (5 / 7);
    b.vs += (along - Math.sign(b.vs) * ELEMENTS.rampDrag) * h;
    b.s += b.vs * h;

    if (b.s >= r.length) {
      r.at(r.length, t);
      const lxy = Math.hypot(t[3], t[4]) || 1;
      b.x = t[0];
      b.y = t[1];
      b.z = 0;
      b.vx = (b.vs * t[3] * ELEMENTS.rampExitKeep) / lxy;
      b.vy = (b.vs * t[4] * ELEMENTS.rampExitKeep) / lxy;
      b.ramp = null;
      this.setRolling(b);
      this.emit('ramp', r.def.id, b, b.vs);
      return;
    }
    if (b.s <= 0) {
      // Not enough speed: it rolled back down and out of the mouth.
      b.x = r.def.mouth.x - r.dirX * 0.01;
      b.y = r.def.mouth.y - r.dirY * 0.01;
      b.z = 0;
      b.vx = b.vs * r.dirX;
      b.vy = b.vs * r.dirY;
      b.ramp = null;
      this.setRolling(b);
      this.emit('rampFail', r.def.id, b, 0);
      return;
    }
    r.at(b.s, t);
    b.x = t[0];
    b.y = t[1];
    b.z = t[2];
    b.vx = b.vs * t[3];
    b.vy = b.vs * t[4];
  }

  private checkSpinners(b: Ball, px: number, py: number): void {
    for (const sp of this.spinners) {
      if (!segmentsCross(px, py, b.x, b.y, sp.ax, sp.ay, sp.bx, sp.by)) continue;
      // Normal to the spinner line; the plate spins in the direction the ball passes.
      const lx = sp.bx - sp.ax;
      const ly = sp.by - sp.ay;
      const l = Math.hypot(lx, ly);
      const cross = (b.vx * -ly + b.vy * lx) / l;
      sp.omega += Math.sign(cross) * Math.abs(cross) * ELEMENTS.spinnerGain;
      b.vx *= ELEMENTS.spinnerKeep;
      b.vy *= ELEMENTS.spinnerKeep;
      this.emit('spinner', sp.id, b, Math.abs(cross));
    }
  }

  private updateSpinners(dt: number): void {
    for (const sp of this.spinners) {
      if (sp.omega === 0) continue;
      const before = Math.floor(Math.abs(sp.angle) / (Math.PI * 2));
      sp.angle += sp.omega * dt;
      sp.omega *= Math.max(0, 1 - ELEMENTS.spinnerFriction * dt);
      const decel = 3 * dt;
      sp.omega = Math.abs(sp.omega) <= decel ? 0 : sp.omega - Math.sign(sp.omega) * decel;
      const after = Math.floor(Math.abs(sp.angle) / (Math.PI * 2));
      for (let i = before; i < after; i++) {
        sp.revolutions++;
        this.emit('spinnerRev', sp.id, null, Math.abs(sp.omega));
      }
      // Settle the plate flat once it stops (it hangs vertically between spins).
      if (sp.omega === 0) sp.angle = Math.round(sp.angle / Math.PI) * Math.PI;
    }
  }

  private checkRollovers(b: Ball): void {
    for (const r of this.table.rollovers) {
      const inside = (b.x - r.x) ** 2 + (b.y - r.y) ** 2 < r.r * r.r;
      if (inside && !b.inside.has(r.id)) {
        b.inside.add(r.id);
        this.emit('rollover', r.id, b, b.speed);
      } else if (!inside && b.inside.has(r.id)) {
        b.inside.delete(r.id);
      }
    }
  }

  private checkHoles(b: Ball): boolean {
    const cr = ELEMENTS.holeCaptureRadius;
    for (const hole of this.holes) {
      const d2 = (b.x - hole.def.x) ** 2 + (b.y - hole.def.y) ** 2;
      if (hole.ignore === b) {
        if (d2 > (cr * 4) ** 2) hole.ignore = null;
        continue;
      }
      if (hole.held || d2 > cr * cr) continue;
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > ELEMENTS.holeCaptureSpeed) continue; // too fast: it skims over the cup
      hole.held = b;
      hole.timer = 0;
      hole.holdFor = hole.def.holdTime;
      b.held = hole;
      b.x = hole.def.x;
      b.y = hole.def.y;
      b.vx = b.vy = b.wx = b.wy = b.wz = 0;
      this.emit('holeEnter', hole.def.id, b, sp);
      return true;
    }
    return false;
  }

  private updateHoles(dt: number): void {
    for (const hole of this.holes) {
      const b = hole.held;
      if (!b) continue;
      hole.timer += dt;
      if (hole.timer < hole.holdFor) continue;
      const sub = hole.def.subwayTo;
      const a = ((sub ? sub.dirDeg : hole.def.ejectDeg) * Math.PI) / 180;
      const speed = sub ? sub.speed : hole.def.ejectSpeed;
      b.held = null;
      if (sub) {
        // Through the subway: out at the far end.
        b.x = sub.x;
        b.y = sub.y;
        b.snap();
      }
      b.vx = Math.cos(a) * speed;
      b.vy = Math.sin(a) * speed;
      // The kicker strikes the ball: it leaves skidding, with no roll yet.
      b.wx = b.wy = b.wz = 0;
      hole.held = null;
      hole.ignore = b;
      this.emit('holeEject', hole.def.id, b, hole.def.ejectSpeed);
    }
  }

  private checkKickbacks(b: Ball): void {
    for (const k of this.kickbacks) {
      if (!k.armed) continue;
      if ((b.x - k.def.x) ** 2 + (b.y - k.def.y) ** 2 > k.def.r * k.def.r) continue;
      const a = (k.def.dirDeg * Math.PI) / 180;
      b.vx = Math.cos(a) * ELEMENTS.kickbackSpeed;
      b.vy = Math.sin(a) * ELEMENTS.kickbackSpeed;
      b.wx = b.wy = b.wz = 0;
      k.armed = false;
      k.firedAgo = 0;
      this.emit('kickback', k.def.id, b, ELEMENTS.kickbackSpeed);
    }
  }

  private checkCaptive(b: Ball): void {
    for (const c of this.table.captives) {
      if (Math.abs(b.x - c.x) > 0.3) continue;
      if (b.y >= c.targetY && !b.inside.has(c.id)) {
        b.inside.add(c.id);
        this.emit('captive', c.id, b, b.speed);
      } else if (b.y < c.targetY - 0.3) {
        b.inside.delete(c.id);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------------

  private addSegment(ax: number, ay: number, bx: number, by: number, mat: Material, oneWay: boolean, tag: string, kick: boolean, target: DropTarget | null, playOnly = false, switchId = ''): void {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return;
    this.segments.push({ ax, ay, bx, by, dx, dy, len2: len * len, nx: -dy / len, ny: dx / len, mat, oneWay, tag, enabled: true, kick, target, playOnly, switchId });
  }

  private forCells(x0: number, y0: number, x1: number, y1: number, fn: (cell: number) => void): void {
    const c0 = Math.max(0, Math.floor((x0 + GRID_MARGIN) / GRID_CELL));
    const c1 = Math.min(this.cols - 1, Math.floor((x1 + GRID_MARGIN) / GRID_CELL));
    const r0 = Math.max(0, Math.floor((y0 + GRID_MARGIN) / GRID_CELL));
    const r1 = Math.min(this.rows - 1, Math.floor((y1 + GRID_MARGIN) / GRID_CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * this.cols + c);
  }
}

export function pointInPolygon(x: number, y: number, poly: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function segmentsCross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  return d1 * d2 < 0 && d3 * d4 < 0;
}
