// Headless physics checks for Phase 1. Run: npm run test:physics
// Node runs this TypeScript directly (type stripping), importing the same modules the game uses.
import { PHYSICS } from '../src/config/physics.ts';
import { TABLE } from '../src/config/table.ts';
import { World, type Ball } from '../src/physics/world.ts';
import type { Flipper } from '../src/physics/flipper.ts';

const DT = 1 / PHYSICS.hz;
const R = PHYSICS.ballRadius;
let failures = 0;

function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(34)} ${detail}`);
  if (!ok) failures++;
}

/** Deterministic PRNG so failures reproduce. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(w: World, seconds: number, each?: (t: number) => boolean | void): void {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    w.step(DT);
    if (each && each(i * DT) === true) return;
  }
}

/** Gap between the ball surface and the flipper surface (negative = overlapping). */
function flipperGap(b: Ball, f: Flipper): number {
  const ex = f.tipX - f.px;
  const ey = f.tipY - f.py;
  let t = ((b.x - f.px) * ex + (b.y - f.py) * ey) / (f.length * f.length);
  t = Math.max(0, Math.min(1, t));
  const rr = f.r1 + (f.r2 - f.r1) * t;
  return Math.hypot(b.x - (f.px + ex * t), b.y - (f.py + ey * t)) - rr - R;
}

function isCradled(w: World, b: Ball, f: Flipper): boolean {
  return b.active && b.speed < 0.25 && flipperGap(b, f) < 0.01 && f.theta === f.thetaUp;
}

/** A ball fed down the inlane onto a held flipper, settled. */
function cradled(side: 'left' | 'right'): { w: World; b: Ball; f: Flipper } {
  const w = new World(TABLE);
  const f = side === 'left' ? w.leftFlipper : w.rightFlipper;
  f.pressed = true;
  const x = side === 'left' ? 0.64 : 2 * 2.435 - 0.64;
  const b = w.addBall(x, 3.0, 0, -1.5);
  run(w, 3);
  return { w, b, f };
}

function segmentsCross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

// 1. Tunnelling: thousands of max-speed shots with random flipping. The ball centre must never cross a solid
//    wall and never sink deep into a flipper.
{
  const rand = rng(1944);
  let crossings = 0;
  let deepFlipper = 0;
  let maxSubsteps = 0;
  const shots = 2500;
  for (let i = 0; i < shots; i++) {
    const w = new World(TABLE);
    let x = 0;
    let y = 0;
    // Random free spot in the main playfield.
    for (;;) {
      x = 0.3 + rand() * 4.3;
      y = 1.2 + rand() * 8.4;
      const probe = new World(TABLE);
      const pb = probe.addBall(x, y);
      const ox = x;
      const oy = y;
      probe.step(1e-6);
      if (Math.hypot(pb.x - ox, pb.y - oy) < 1e-6) break;
    }
    const a = rand() * Math.PI * 2;
    const speed = PHYSICS.maxSpeed * (0.6 + rand() * 0.4);
    const b = w.addBall(x, y, Math.cos(a) * speed, Math.sin(a) * speed);
    w.onSubstep = (ball, px, py) => {
      for (const s of w.segments) {
        if (s.oneWay) continue;
        if (segmentsCross(px, py, ball.x, ball.y, s.ax, s.ay, s.bx, s.by)) crossings++;
      }
      for (const f of w.flippers) if (flipperGap(ball, f) < -R * 0.5) deepFlipper++;
    };
    run(w, 1.5, (t) => {
      const k = Math.floor(t * 8);
      w.leftFlipper.pressed = (k + i) % 3 === 0;
      w.rightFlipper.pressed = (k + i * 7) % 4 === 0;
      maxSubsteps = Math.max(maxSubsteps, w.lastSubsteps);
      return !b.active;
    });
  }
  check('no tunnelling (2500 max-speed shots)', crossings === 0 && deepFlipper === 0, `wall crossings ${crossings}, deep flipper contacts ${deepFlipper}, max sub-steps ${maxSubsteps}`);
}

// 2. Plunger: a full plunge reaches the playfield; a weak one falls back into the lane.
{
  const w = new World(TABLE);
  run(w, 0.01);
  const b = w.serveBall();
  run(w, 0.5);
  const rest = Math.abs(b.y - (w.plunger.tipY + R)) < 0.01 && b.speed < 0.05;
  check('ball rests on the plunger', rest, `y ${b.y.toFixed(3)}, speed ${b.speed.toFixed(3)}`);
  w.plunger.pulling = true;
  run(w, 1.2);
  w.plunger.release();
  let launch = 0;
  let escaped = false;
  run(w, 3, () => {
    launch = Math.max(launch, b.speed);
    if (b.x < TABLE.shooterLane.laneX - R && b.y > 6) escaped = true;
  });
  check('full plunge enters the playfield', escaped, `launch speed ${launch.toFixed(1)} u/s (${(launch / 10).toFixed(2)} m/s)`);

  const w2 = new World(TABLE);
  const b2 = w2.serveBall();
  run(w2, 0.3);
  w2.plunger.autoLaunch(0.25);
  let maxY = 0;
  run(w2, 3, () => {
    maxY = Math.max(maxY, b2.y);
  });
  check('weak plunge returns to the lane', w2.isInShooterLane(b2) && b2.active, `peak y ${maxY.toFixed(2)}`);
}

// 3. Live catch: a ball rolling down the inlane comes to rest cradled on a held flipper, on both sides.
for (const side of ['left', 'right'] as const) {
  const { w, b, f } = cradled(side);
  check(`${side} flipper cradles an inlane ball`, isCradled(w, b, f), `speed ${b.speed.toFixed(3)}, gap ${flipperGap(b, f).toFixed(4)}, at (${b.x.toFixed(2)}, ${b.y.toFixed(2)})`);
}

// 3b. Drop catch: a ball falling from the upper playfield onto a held flipper is tamed within a few seconds.
{
  let caught = 0;
  const xs = [1.7, 1.8, 1.9, 2.0];
  for (const x of xs) {
    const w = new World(TABLE);
    w.leftFlipper.pressed = true;
    const b = w.addBall(x, 4.0, 0, -2);
    run(w, 5);
    if (isCradled(w, b, w.leftFlipper)) caught++;
  }
  check('falling ball can be caught', caught >= 2, `${caught}/${xs.length} drops ended cradled`);
}

// 4. Cradle stability: a held ball does not drift, jitter or sink for 10 seconds.
{
  const { w, b, f } = cradled('left');
  const x0 = b.x;
  const y0 = b.y;
  let worstGap = 0;
  run(w, 10, () => {
    worstGap = Math.min(worstGap, flipperGap(b, f));
  });
  const drift = Math.hypot(b.x - x0, b.y - y0);
  check('cradle is stable for 10 s', drift < 0.01 && worstGap > -0.01, `drift ${drift.toFixed(4)}, worst overlap ${(-worstGap).toFixed(4)}`);
}

// 5. Flip shot: from a cradle, drop the flipper and re-flip as the ball rolls down it. Shots must reach the
//    upper playfield (the bumper area) across a usable timing window, like a real cradle separation.
{
  let best = 0;
  const reachUpper: number[] = [];
  for (let ms = 0; ms <= 600; ms += 10) {
    const { w, b, f } = cradled('left');
    f.pressed = false;
    run(w, ms / 1000);
    f.pressed = true;
    let peak = 0;
    run(w, 1.5, () => {
      peak = Math.max(peak, b.y);
    });
    best = Math.max(best, peak);
    if (peak > 6.3) reachUpper.push(ms);
  }
  const window = reachUpper.length ? `${reachUpper[0]}-${reachUpper[reachUpper.length - 1]} ms` : 'none';
  check('flip from cradle reaches upper field', reachUpper.length >= 5, `best peak y ${best.toFixed(2)}, ${reachUpper.length} re-flip delays work (${window})`);
}

// 6. Passes: from a left cradle, drop the flipper, then press it for a moment; the right flipper is held.
//    Tap pass: the ball crosses directly. Post pass: it banks off the right slingshot first.
{
  const tap: string[] = [];
  const post: string[] = [];
  for (let drop = 0; drop <= 400; drop += 10) {
    for (let hold = 10; hold <= 90; hold += 10) {
      const { w, b, f } = cradled('left');
      w.rightFlipper.pressed = true;
      let banked = false;
      w.onHit = (tag) => {
        if (tag === 'slingR') banked = true;
      };
      f.pressed = false;
      run(w, drop / 1000);
      f.pressed = true;
      run(w, hold / 1000);
      f.pressed = false;
      let ok = false;
      run(w, 3, () => {
        if (isCradled(w, b, w.rightFlipper)) {
          ok = true;
          return true;
        }
        return !b.active;
      });
      if (ok) (banked ? post : tap).push(`${drop}/${hold}`);
    }
  }
  check('tap pass works', tap.length >= 1, `${tap.length} timings (drop/hold ms): ${tap.slice(0, 8).join(' ')}`);
  check('post pass works', post.length >= 1, `${post.length} timings (drop/hold ms): ${post.slice(0, 8).join(' ')}`);
}

// 7. Centre drain: a ball dropped down the middle with the flippers down drains.
{
  const w = new World(TABLE);
  const b = w.addBall(2.435, 3.2, 0, -1);
  run(w, 3, () => !b.active);
  check('centre drain', !b.active, `final y ${b.y.toFixed(2)}`);
}

// 8. Multiball sanity: three balls, five simulated minutes of random flipping, nobody leaves the table.
{
  const rand = rng(7);
  const w = new World(TABLE);
  let lost = 0;
  w.onHit = (tag) => {
    if (tag === 'lost') lost++;
  };
  const t0 = performance.now();
  let simulated = 0;
  for (let round = 0; round < 100; round++) {
    w.removeInactive();
    while (w.balls.length < 3) w.addBall(1 + rand() * 2.8, 8 + rand(), (rand() - 0.5) * 30, (rand() - 0.5) * 30);
    run(w, 3, (t) => {
      w.leftFlipper.pressed = Math.sin(t * 9 + round) > 0.3;
      w.rightFlipper.pressed = Math.cos(t * 7 + round) > 0.3;
    });
    simulated += 3;
  }
  const ms = performance.now() - t0;
  check('3-ball multiball, 5 min, no lost balls', lost === 0, `${(ms / simulated).toFixed(2)} ms CPU per simulated second (budget 1000 ms)`);
}

console.log(failures === 0 ? '\nAll physics checks passed.' : `\n${failures} physics check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
