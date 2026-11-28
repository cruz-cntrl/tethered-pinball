// Headless physics checks. Run: npm run test:physics
// Node runs this TypeScript directly (type stripping), importing the same modules the game uses.
// Every check runs under both physics profiles (sim and arcade).
import { PHYSICS, PROFILE_LABEL, activeProfile, applyProfile, type ProfileName } from '../src/config/physics.ts';
import { TABLE, type TableDef } from '../src/config/table.ts';
import { HALCYON } from '../src/config/halcyon.ts';
import { World, segmentsCross, type Ball, type PinEvent } from '../src/physics/world.ts';
import type { Flipper } from '../src/physics/flipper.ts';
import { FixedStepper, lerp } from '../src/game/stepper.ts';

const DT = 1 / PHYSICS.hz;
const R = PHYSICS.ballRadius;
let failures = 0;

function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(38)} ${detail}`);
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

/** Outer walls plus one plain post: open space for unit physics checks. */
const OPEN: TableDef = {
  ...TABLE,
  walls: [TABLE.walls[0]],
  posts: [{ x: 2.4, y: 6.0, r: 0.3, material: 'post', tag: 'testPost', look: 'post' }],
  dropBanks: [],
  rollovers: [],
  spinners: [],
  holes: [],
  kickbacks: [],
  ramps: [],
  captives: [],
};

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
/** The table the suite is currently testing. */
let CURRENT: TableDef = TABLE;

function cradled(side: 'left' | 'right'): { w: World; b: Ball; f: Flipper } {
  const w = new World(CURRENT);
  const f = side === 'left' ? w.leftFlipper : w.rightFlipper;
  f.pressed = true;
  const x = side === 'left' ? 0.64 : 2 * 2.435 - 0.64;
  const b = w.addBall(x, 3.0, 0, -1.5);
  run(w, 3);
  return { w, b, f };
}


function suite(): void {
  const TABLE = CURRENT;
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
      w.onSubstep = (ball, px, py, jumped) => {
        if (jumped || ball !== b) return;
        for (const s of w.segments) {
          if (s.oneWay || !s.enabled) continue;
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
      if (peak > 4.4) reachUpper.push(ms);
    }
    const window = reachUpper.length ? `${reachUpper[0]}-${reachUpper[reachUpper.length - 1]} ms` : 'none';
    check('flip from cradle reaches shot line', reachUpper.length >= 10, `best peak y ${best.toFixed(2)}, ${reachUpper.length} re-flip delays work (${window})`);
  }

  // 6. Passes: from a left cradle, drop the flipper, then press it for a moment; the right flipper is held.
  //    Tap pass: the ball crosses directly. Post pass: it banks off the right slingshot first.
  {
    const tap: string[] = [];
    const post: string[] = [];
    for (let drop = 0; drop <= 700; drop += 10) {
      for (let hold = 10; hold <= 90; hold += 10) {
        const { w, b, f } = cradled('left');
        w.rightFlipper.pressed = true;
        let banked = false;
        w.onHit = (tag) => {
          if (tag === 'slingR' || tag === 'slingBodyR') banked = true;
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
      while (w.playBalls.length < 3) w.addBall(1 + rand() * 2.8, 8 + rand(), (rand() - 0.5) * 30, (rand() - 0.5) * 30);
      run(w, 3, (t) => {
        w.leftFlipper.pressed = Math.sin(t * 9 + round) > 0.3;
        w.rightFlipper.pressed = Math.cos(t * 7 + round) > 0.3;
      });
      simulated += 3;
    }
    const ms = performance.now() - t0;
    check('3-ball multiball, 5 min, no lost balls', lost === 0, `${(ms / simulated).toFixed(2)} ms CPU per simulated second (budget 1000 ms)`);
  }


  // R1. Rolling: a ball rolling from rest accelerates at 5/7 g sin(slope) (a solid sphere), not g sin(slope).
  {
    const w = new World(OPEN);
    const b = w.addBall(1.1, 5.0);
    const T = 0.25;
    run(w, T);
    const measured = (Math.abs(b.vy) + PHYSICS.rollingDecel * T) / T;
    const expected = (5 / 7) * PHYSICS.g * Math.sin((PHYSICS.slopeDeg * Math.PI) / 180);
    check('rolling accel = 5/7 g sin(slope)', Math.abs(measured / expected - 1) < 0.02 && b.slip < 1e-3, `${measured.toFixed(2)} vs ${expected.toFixed(2)} u/s^2, slip ${b.slip.toFixed(4)}`);
  }

  // R2. Skid to roll: a ball struck with no spin skids, then grips and rolls at 5/7 of its speed.
  {
    const w = new World(OPEN);
    const b = w.addBall(1.0, 5.0, 4, 0, false);
    let gripAt = -1;
    run(w, 0.3, (t) => {
      if (gripAt < 0 && b.slip < 1e-3) gripAt = t;
    });
    const ratio = b.vx / 4;
    check('skid then roll at 5/7 speed', gripAt > 0 && Math.abs(ratio - 5 / 7) < 0.03, `grips after ${(gripAt * 1000).toFixed(0)} ms, keeps ${(ratio * 100).toFixed(1)}% of speed (theory 71.4%)`);
  }

  // R3. Flipper inertia: a hard ball knocks a held flipper down for a moment; the coil brings it back.
  {
    const w = new World(TABLE);
    const f = w.leftFlipper;
    f.pressed = true;
    run(w, 0.1);
    const mx = f.px + f.dirX * 0.5 - f.dirY * 0.4;
    const my = f.py + f.dirY * 0.5 + f.dirX * 0.4;
    w.addBall(mx, my, 0, -25);
    let minTheta = f.theta;
    let backAt = -1;
    run(w, 0.4, (t) => {
      minTheta = Math.min(minTheta, f.theta);
      if (backAt < 0 && minTheta < f.thetaUp - 1e-3 && f.theta === f.thetaUp) backAt = t;
    });
    const dip = ((f.thetaUp - minTheta) * 180) / Math.PI;
    if (activeProfile === 'sim') {
      check('held flipper gives way, recovers', dip > 0.2 && backAt > 0 && backAt < 0.15, `dips ${dip.toFixed(1)} deg, back at the stop after ${(backAt * 1000).toFixed(0)} ms`);
    } else {
      // Arcade flippers are deliberately stiff: they may not visibly give way, but must hold the stop.
      check('held flipper holds the stop', f.theta === f.thetaUp, `dips ${dip.toFixed(2)} deg (stiff by design)`);
    }
  }

  // R4. Rubber deadens at speed: a bumper returns a smaller share of a hard hit than of a soft one.
  {
    const bounce = (v: number): number => {
      const w = new World(OPEN);
      const post = w.posts.find((p) => p.tag === 'testPost')!;
      const b = w.addBall(post.x, post.y - post.r - w.R - 0.3, 0, v);
      let out = 0;
      run(w, 0.3, () => {
        if (b.vy < 0) {
          out = -b.vy;
          return true;
        }
      });
      return out / v;
    };
    const soft = bounce(5);
    const hard = bounce(30);
    check('rubber deadens on hard hits', hard < soft, `restitution ${soft.toFixed(2)} at 0.5 m/s, ${hard.toFixed(2)} at 3 m/s`);
  }

  // R5. English: a glancing hit on rubber puts vertical-axis spin on the ball.
  {
    const w = new World(OPEN);
    const post = w.posts.find((p) => p.tag === 'testPost')!;
    const b = w.addBall(post.x + 0.25, post.y - 0.9, 0, 12);
    let spin = 0;
    run(w, 0.2, () => {
      spin = Math.max(spin, Math.abs(b.wz));
    });
    check('glancing rubber hit adds spin', spin > 5, `${((spin * 60) / (2 * Math.PI)).toFixed(0)} rpm about the vertical axis`);
  }


  // ======================================================================================================
  // Phase 2: playfield elements

  /** Run until a matching event or timeout; returns the event (or null). */
  function until(w: World, seconds: number, match: (e: PinEvent) => boolean, each?: (t: number) => void): PinEvent | null {
    let found: PinEvent | null = null;
    const prev = w.onEvent;
    w.onEvent = (e) => {
      prev?.(e);
      if (!found && match(e)) found = e;
    };
    run(w, seconds, (t) => {
      each?.(t);
      return found !== null;
    });
    w.onEvent = prev;
    return found;
  }

  // E1. Pop bumper: a ball rolling gently into a Tesla coil is fired away faster than it arrived.
  {
    const w = new World(TABLE);
    const post = w.posts.find((p) => p.kick)!;
    const b = w.addBall(post.x, post.y - post.r - w.R - 0.2, 0, 2);
    const e = until(w, 0.5, (x) => x.type === 'bumper');
    run(w, 0.01);
    check('pop bumper kicks', !!e && b.speed > 15, `in at 0.2 m/s, out at ${(b.speed / 10).toFixed(2)} m/s`);
  }

  // E2. Slingshot: a ball rolling onto the kicking face is fired back across the table.
  {
    const w = new World(TABLE);
    const b = w.addBall(1.6, 3.2, -1.5, -2.5);
    const e = until(w, 1.0, (x) => x.type === 'sling');
    run(w, 0.01);
    check('slingshot kicks', !!e && b.speed > 12, `${e ? e.id : 'no kick'}, out at ${(b.speed / 10).toFixed(2)} m/s`);
  }

  // E3. Drop targets: a front hit knocks one down; a hit from behind does not; a dropped target lets balls through.
  {
    const bankId = TABLE.dropBanks[0].id;
    const w = new World(TABLE);
    const t = w.bankTargets(bankId)[1];
    const b = w.addBall(t.x + t.fx * 0.6, t.y + t.fy * 0.6, -t.fx * 8, -t.fy * 8);
    const front = until(w, 0.5, (x) => x.type === 'drop');
    const w2 = new World(TABLE);
    const t2 = w2.bankTargets(bankId)[1];
    w2.addBall(t2.x - t2.fx * (t2.depth + 0.5), t2.y - t2.fy * (t2.depth + 0.5), t2.fx * 8, t2.fy * 8);
    const back = until(w2, 0.5, (x) => x.type === 'drop');
    run(w, 0.4);
    check('drop target: front hit drops it', !!front && t.down && !back, `front ${front ? front.id : 'none'}, from behind ${back ? 'DROPPED (wrong)' : 'stays up'}`);
    void b;
    // Two neighbours down leave a ball-sized gap; a ball fired at it goes through (clean table, no stray balls).
    {
      const wg = new World(TABLE);
      const [ta, tb] = [wg.bankTargets(bankId)[1], wg.bankTargets(bankId)[2]];
      for (const x of [ta, tb]) {
        x.down = true;
        x.segments.forEach((k) => (wg.segments[k].enabled = false));
      }
      const gx = (ta.x + tb.x) / 2;
      const gy = (ta.y + tb.y) / 2;
      const thru = wg.addBall(gx + ta.fx * 0.6, gy + ta.fy * 0.6, -ta.fx * 8, -ta.fy * 8);
      let maxIn = -1;
      run(wg, 0.3, () => {
        maxIn = Math.max(maxIn, -((thru.x - gx) * ta.fx + (thru.y - gy) * ta.fy));
      });
      check('dropped targets let the ball through', maxIn > 0.3, `ball got ${maxIn.toFixed(2)} past the gap`);
    }
    void b;
    // Bank reset waits for a ball sitting in the way.
    for (const x of w.bankTargets(bankId)) {
      if (!x.down) {
        const bb = w.addBall(x.x, x.y - 0.5, 0, 9);
        void bb;
      }
    }
    const all = until(w, 1.5, (x) => x.type === 'bankDown');
    for (const x of w.playBalls) x.active = false; // table quiet, so nothing re-drops a target
    w.removeInactive();
    w.resetBank(bankId);
    run(w, 0.2);
    const up = w.bankTargets(bankId).every((x) => !x.down);
    check('bank goes down and resets', !!all && up, `${all ? 'bank down event' : 'no bank event'}, reset ${up ? 'complete' : 'pending'}`);
    // A ball resting where a target rises: the reset waits, then pops the target up and shoves the ball clear.
    const w3 = new World(TABLE);
    const t3 = w3.bankTargets(bankId)[1];
    t3.down = true;
    t3.segments.forEach((k) => (w3.segments[k].enabled = false));
    const sitter = w3.addBall(t3.x, t3.y);
    w3.resetBank(bankId);
    let poppedAt = -1;
    run(w3, 2, (tt) => {
      if (poppedAt < 0 && !t3.down) poppedAt = tt;
    });
    const clearOf = Math.hypot(sitter.x - t3.x, sitter.y - t3.y) > t3.halfWidth;
    check('reset pops a target under a resting ball', poppedAt > 0 && poppedAt < 1.3 && clearOf, `popped after ${poppedAt.toFixed(2)} s, ball ${clearOf ? 'shoved clear' : 'NOT clear'}`);
  }

  // E4. Ramps: a firm shot rides the ramp to its inlane; a weak one rolls back out; an off-line one bounces off.
  for (const ramp of TABLE.ramps) {
    const m = ramp.mouth;
    const make = (speed: number, angleDeg: number): { w: World; b: Ball; e: PinEvent | null } => {
      const w = new World(TABLE);
      const a = ((m.dirDeg + angleDeg) * Math.PI) / 180;
      const b = w.addBall(m.x - Math.cos(a) * 0.6, m.y - Math.sin(a) * 0.6, Math.cos(a) * speed, Math.sin(a) * speed);
      const e = until(w, 4, (x) => (x.type === 'ramp' || x.type === 'rampFail' || x.type === 'rampReject') && x.id === ramp.id);
      return { w, b, e };
    };
    let minMake = 0;
    for (let v = 5; v <= 40; v += 0.5) {
      if (make(v, 0).e?.type === 'ramp') {
        minMake = v;
        break;
      }
    }
    const firm = make(30, 0);
    const exitOk = firm.e?.type === 'ramp' && Math.abs(firm.b.x - ramp.path[ramp.path.length - 1][0]) < 0.3;
    const weak = make(minMake - 2, 0);
    const off = make(25, 60);
    check(`${ramp.id} ramp: firm shot rides to the inlane`, !!exitOk, `needs ${(minMake / 10).toFixed(2)} m/s at the mouth; exits at (${firm.b.x.toFixed(2)}, ${firm.b.y.toFixed(2)})`);
    check(`${ramp.id} ramp: weak shot rolls back`, weak.e?.type === 'rampFail' && weak.b.y < m.y, `${weak.e?.type ?? 'nothing'} at ${((minMake - 2) / 10).toFixed(2)} m/s`);
    let entered = false;
    {
      const w = new World(TABLE);
      const a = ((m.dirDeg + 60) * Math.PI) / 180;
      w.addBall(m.x - Math.cos(a) * 0.6, m.y - Math.sin(a) * 0.6, Math.cos(a) * 25, Math.sin(a) * 25);
      entered = !!until(w, 2, (x) => x.type === 'rampEnter');
    }
    check(`${ramp.id} ramp: off-line shot rejected`, !entered, `60 deg off-line: ${off.e?.type === 'rampReject' ? 'bounced off the lip' : 'hit the entrance post'}, never entered`);
  }

  // E5. Saucer and scoop: a ball that arrives slowly is caught, held, then kicked out; a fast ball skims over.
  for (const hole of TABLE.holes) {
    const w = new World(TABLE);
    if (hole.id === 'lock') for (const t of w.bankTargets('zombies')) t.down = true, t.segments.forEach((i) => (w.segments[i].enabled = false));
    const b = w.addBall(hole.x, hole.y - 0.5, 0, 4);
    const caught = until(w, 1, (x) => x.type === 'holeEnter' && x.id === hole.id);
    const t0 = w.time;
    const ejected = until(w, 3, (x) => x.type === 'holeEject' && x.id === hole.id);
    const held = w.time - t0;
    run(w, 0.3);
    const away = Math.hypot(b.x - hole.x, b.y - hole.y) > 0.3;
    const w2 = new World(TABLE);
    if (hole.id === 'lock') for (const t of w2.bankTargets('zombies')) t.down = true, t.segments.forEach((i) => (w2.segments[i].enabled = false));
    w2.addBall(hole.x, hole.y - 0.6, 0, 30);
    const skim = until(w2, 0.05, (x) => x.type === 'holeEnter'); // first pass only
    check(`${hole.id} ${hole.kind}: catch, hold, eject`, !!caught && !!ejected && away && !skim, `held ${held.toFixed(2)} s, ejected ${away ? 'clear' : 'NOT clear'}; 3 m/s ball ${skim ? 'CAUGHT (wrong)' : 'skims over'}`);
  }

  // E6. Relay Beacon (Ravenmoor): with the relays down, a shot through the funnel drives the captive ball to its
  //     target; across 300 random hits the captive ball never leaves its channel.
  if (TABLE.id === 'ravenmoor') {
    const rand = rng(77);
    let hits = 0;
    let escaped = 0;
    for (let i = 0; i < 300; i++) {
      const w = new World(TABLE);
      for (const t of w.bankTargets('relays')) {
        t.down = true;
        t.segments.forEach((k) => (w.segments[k].enabled = false));
      }
      const cap = w.balls.find((x) => x.captive)!;
      const c = TABLE.captives[0];
      const sp = 6 + rand() * 40;
      const a = ((70 + rand() * 40) * Math.PI) / 180;
      w.addBall(c.x + (rand() - 0.5) * 0.3, 4.4, Math.cos(a) * sp, Math.sin(a) * sp);
      if (until(w, 2, (x) => x.type === 'captive')) hits++;
      run(w, 1);
      if (Math.abs(cap.x - c.x) > 0.17 || cap.y < c.restY - 0.05 || cap.y > 6.35) escaped++;
    }
    check('captive ball: hit registers, never escapes', hits > 30 && escaped === 0, `${hits}/300 random shots reached the target, ${escaped} escapes`);
  }

  // E7. Spinner: a ball up the left orbit spins it.
  {
    const w = new World(TABLE);
    let revs = 0;
    w.onEvent = (e) => {
      if (e.type === 'spinnerRev') revs++;
    };
    w.addBall(0.3, 5.3, 0, 22);
    run(w, 3);
    check('spinner spins', revs >= 3, `${revs} revolutions from a 2.2 m/s orbit shot`);
  }

  // E8. Kickback: an armed kickback returns an outlane ball to play.
  {
    const w = new World(TABLE);
    const kx = TABLE.kickbacks[0].x;
    const b = w.addBall(kx, 2.4, 0, -1);
    const k = until(w, 2, (x) => x.type === 'kickback');
    let peak = 0;
    let out = false;
    run(w, 1.5, () => {
      peak = Math.max(peak, b.y);
      if (b.y > 2.5 && Math.abs(b.x - kx) > 0.35) out = true; // back over the divider, out of the outlane
    });
    check('kickback saves the outlane', !!k && peak > 3.6 && out, `peak y ${peak.toFixed(2)}, ball ${out ? 'returned to play' : 'still in the outlane'}`);
  }

  // H. Halcyon Signal Station toys.
  if (TABLE.id === 'halcyon') {
    // H1. Radar Dish: a ball rolled across the spinning dish is dragged sideways; a stopped dish lets it run true.
    const across = (omega: number): number => {
      const w = new World(TABLE);
      w.discs[0].omega = omega;
      const d = TABLE.discs![0];
      const b = w.addBall(d.x + 0.25, d.y - d.r - 0.15, 0, 4.5);
      run(w, 0.35);
      return b.x - (d.x + 0.25);
    };
    const still = across(0);
    const spun = across(TABLE.discs![0].omega);
    check('Radar Dish drags the ball', Math.abs(spun - still) > 0.05, `sideways drift ${still.toFixed(3)} stopped vs ${spun.toFixed(3)} spinning`);

    // H2. Signal Magnet: switched on, it catches a passing ball and holds it; switched off, it lets go.
    {
      const w = new World(TABLE);
      const m = w.magnets[0];
      m.active = true;
      const b = w.addBall(m.def.x + 0.2, m.def.y - 0.35, -1, 2.5);
      run(w, 2.5);
      const held = Math.hypot(b.x - m.def.x, b.y - m.def.y) < 0.08 && b.speed < 0.2;
      m.active = false;
      run(w, 1);
      const released = Math.hypot(b.x - m.def.x, b.y - m.def.y) > 0.3;
      check('Signal Magnet catches, holds, releases', held && released, `held ${held}, released ${released}`);
    }

    // H3. Generator subway: the scoop sends the ball under the playfield onto the upper flipper.
    // H4. From there the upper flipper can hit the Array stand-ups.
    {
      const hole = TABLE.holes.find((h) => h.id === 'generator')!;
      const delivered = (): { w: World; b: Ball; ok: boolean } => {
        const w = new World(TABLE);
        const b = w.addBall(hole.x, hole.y - 0.5, 0, 4);
        until(w, 1, (x) => x.type === 'holeEnter');
        until(w, 2, (x) => x.type === 'holeEject');
        const up = w.flippers[2];
        let touched = false;
        run(w, 1.2, () => {
          if (w.flipperGap(b, up) < 0.01) touched = true;
        });
        return { w, b, ok: touched };
      };
      check('Generator subway feeds the upper flipper', delivered().ok, 'ball lands on the upper flipper');
      let hits = 0;
      for (let ms = 0; ms <= 900; ms += 10) {
        const w = new World(TABLE);
        w.addBall(hole.x, hole.y - 0.5, 0, 4);
        until(w, 1, (x) => x.type === 'holeEnter');
        until(w, 2, (x) => x.type === 'holeEject');
        const up = w.flippers[2];
        run(w, ms / 1000);
        up.pressed = true;
        if (until(w, 2, (x) => x.type === 'standup', (t) => { if (t > 0.3) up.pressed = false; })) hits++;
      }
      check('upper flipper hits the Array', hits >= 3, `${hits} flip timings hit an Array target`);
    }
  }

  // E9. Shot map: from a cradle on each flipper, drop and re-flip at every timing; record what each flip hits
  //     first. Every major shot must be makeable, and the windows show how hard each one is.
  {
    const majors = (e: PinEvent): string | null => {
      if (e.type === 'rollover' && e.id === 'orbitL' && e.ball && e.ball.vy > 0) return 'left orbit';
      if (e.type === 'rollover' && e.id === 'orbitR' && e.ball && e.ball.vy > 0) return 'right orbit';
      if (e.type === 'rampEnter') return ({ asylum: 'Asylum ramp', transmitter: 'Transmitter ramp', antenna: 'Antenna ramp' } as Record<string, string>)[e.id] ?? e.id;
      if (e.type === 'drop') return ({ zombies: 'zombie targets', relays: 'relay targets', fuses: 'FUSE targets' } as Record<string, string>)[e.id.split(':')[0]];
      if (e.type === 'holeEnter') return ({ crate: 'Supply Crate', lock: 'Cell Lock', generator: 'Generator', control: 'Control Room' } as Record<string, string>)[e.id];
      if (e.type === 'captive') return 'Relay Beacon';
      if (e.type === 'standup') return 'Array';
      return null;
    };
    const shots = new Map<string, string[]>();
    const tally = (prep: (w: World) => void, label: string): void => {
      for (const side of ['left', 'right'] as const) {
        for (let ms = 120; ms <= 760; ms += 8) {
          const { w, f } = cradled(side);
          prep(w);
          f.pressed = false;
          run(w, ms / 1000);
          f.pressed = true;
          const e = until(w, 2.5, (x) => majors(x) !== null, (t) => {
            if (t > 0.3) f.pressed = false;
          });
          if (!e) continue;
          const name = majors(e)!;
          if (label && name !== label) continue;
          const key = `${name}|${side}`;
          if (!shots.has(key)) shots.set(key, []);
          shots.get(key)!.push(`${ms}`);
        }
      }
    };
    tally(() => {}, '');
    const dropBank = (id: string) => (w: World) => {
      for (const t of w.bankTargets(id)) {
        t.down = true;
        t.segments.forEach((k) => (w.segments[k].enabled = false));
      }
    };
    let required: string[];
    if (TABLE.id === 'ravenmoor') {
      tally(dropBank('relays'), 'Relay Beacon');
      tally(dropBank('zombies'), 'Cell Lock');
      required = ['left orbit', 'Asylum ramp', 'zombie targets', 'Supply Crate', 'Transmitter ramp', 'relay targets', 'right orbit', 'Relay Beacon', 'Cell Lock'];
    } else {
      required = ['left orbit', 'Generator', 'Antenna ramp', 'FUSE targets', 'Control Room', 'right orbit'];
    }
    const missing: string[] = [];
    for (const shot of required) {
      const l = shots.get(`${shot}|left`)?.length ?? 0;
      const r = shots.get(`${shot}|right`)?.length ?? 0;
      if (l + r === 0) missing.push(shot);
      console.log(`        ${shot.padEnd(20)} left flipper ${String(l).padStart(2)} timings · right flipper ${String(r).padStart(2)} timings`);
    }
    check('every major shot is makeable', missing.length === 0, missing.length ? `missing: ${missing.join(', ')}` : `${required.length}/${required.length} shots`);
  }

  // E10. No stuck balls: five minutes of random 3-ball play with the machine's ball search active (as on a real
  //      machine). No ball may stay stranded for 6 s; ball searches should be rare.
  {
    const rand = rng(2026);
    const w = new World(TABLE);
    const stuck: string[] = [];
    const resets: string[] = [];
    w.onEvent = (e) => {
      if (e.type === 'bankDown') resets.push(e.id);
    };
    const searchSpots: string[] = [];
    const prevSearch = w.ballSearch.bind(w);
    w.ballSearch = () => {
      for (const b of w.balls) if (w.isStranded(b) && searchSpots.length < 6) searchSpots.push(`(${b.x.toFixed(2)}, ${b.y.toFixed(2)})`);
      prevSearch();
    };
    const still = new Map<Ball, number>();
    for (let round = 0; round < 100; round++) {
      w.removeInactive();
      while (w.playBalls.length < 3) {
        const x = 0.8 + rand() * 3.3;
        const y = 6 + rand() * 3;
        if (TABLE.id === 'ravenmoor' && x > 3.3 && x < 3.95 && y < 6.6) continue; // inside the sealed captive channel
        w.addBall(x, y, (rand() - 0.5) * 20, (rand() - 0.5) * 20);
      }
      run(w, 3, (t) => {
        for (const f of w.flippersOn('left')) f.pressed = Math.sin(t * 7 + round * 1.3) > 0.2;
        for (const f of w.flippersOn('right')) f.pressed = Math.cos(t * 6 + round * 0.7) > 0.2;
        while (resets.length) w.resetBank(resets.pop()!);
        for (const b of w.playBalls) {
          if (!w.isStranded(b)) {
            still.delete(b);
            continue;
          }
          const s0 = (still.get(b) ?? 0) + DT;
          still.set(b, s0);
          if (s0 > 6 && stuck.length < 5) {
            stuck.push(`(${b.x.toFixed(2)}, ${b.y.toFixed(2)})`);
            b.active = false;
          }
        }
      });
    }
    check('no stuck balls in 5 min of 3-ball play', stuck.length === 0, (stuck.length ? `stuck at ${stuck.join(' ')}; ` : '') + `ball search fired ${w.ballSearches}x${searchSpots.length ? ' at ' + searchSpots.join(' ') : ''}`);
  }
}

for (const profile of ['sim', 'arcade'] as ProfileName[]) {
  applyProfile(profile);
  for (const table of [TABLE, HALCYON]) {
    CURRENT = table;
    console.log(`\n=== ${table.name} · ${PROFILE_LABEL[profile]} physics ===`);
    suite();
  }
}


// Smooth rendering: with realistic iPhone frame timing (60 Hz, jitter, a dropped frame) the number of 240 Hz
// steps per frame varies, so drawing the latest step makes a fast ball jump back and forth. Interpolating
// between the last two steps keeps every frame's movement in line with the ball's real speed.
{
  applyProfile('sim');
  const PX = 71; // screen pixels per table unit, iPhone portrait
  const measure = (interpolate: boolean): number => {
    // An empty table (no flippers either), so nothing but gravity and rolling changes the ball's motion.
    const w = new World({ ...TABLE, walls: [], posts: [], flippers: [], dropBanks: [], rollovers: [], spinners: [], holes: [], kickbacks: [], ramps: [], captives: [], lamps: [] });
    const b = w.addBall(2.4, 0.5, 4, 30);
    const clock = new FixedStepper(DT, 24);
    const rand = rng(3);
    let worst = 0;
    let lastX = b.x;
    let lastY = b.y;
    for (let i = 0; i < 20; i++) {
      const frame = i === 9 ? 1 / 30 : 1 / 60 + (rand() - 0.5) * 0.002;
      const alpha = clock.advance(frame, () => w.step(DT));
      const x = interpolate ? lerp(b.px, b.x, alpha) : b.x;
      const y = interpolate ? lerp(b.py, b.y, alpha) : b.y;
      const moved = Math.hypot(x - lastX, y - lastY);
      const expected = b.speed * frame;
      if (i > 0) worst = Math.max(worst, Math.abs(moved - expected) * PX);
      lastX = x;
      lastY = y;
    }
    return worst;
  };
  const raw = measure(false);
  const smooth = measure(true);
  console.log('\n=== Rendering ===');
  check('interpolated motion is smooth', smooth < 1, `worst frame-to-frame error ${smooth.toFixed(2)} px (was ${raw.toFixed(1)} px without interpolation)`);
}

console.log(failures === 0 ? '\nAll physics checks passed.' : `\n${failures} physics check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
