// Headless rules checks: the Game engine + table rules, driven by events and by real physics.
// Run: npm run test:rules
import { PHYSICS, applyProfile } from '../src/config/physics.ts';
import { Game } from '../src/game/game.ts';
import { loadProgress, type KeyValueStore } from '../src/game/progress.ts';
import { World, type PinEvent, type PinEventType } from '../src/physics/world.ts';
import { RavenmoorRules } from '../src/rules/ravenmoor.ts';
import { MACHINES } from '../src/tables/index.ts';

const DT = 1 / PHYSICS.hz;
let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(40)} ${detail}`);
  if (!ok) failures++;
}

function memStore(): KeyValueStore {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

interface Rig {
  w: World;
  g: Game;
  r: RavenmoorRules;
  store: KeyValueStore;
}

function rig(tableId = 'ravenmoor', opts: { wardenReady?: boolean } = {}): Rig {
  applyProfile('sim');
  const machine = MACHINES.find((m) => m.id === tableId)!;
  const w = new World(machine.def);
  const r = new RavenmoorRules(opts);
  const store = memStore();
  const g = new Game(w, r, { store });
  w.onEvent = (e) => g.onEvent(e);
  g.start();
  return { w, g, r, store };
}

/** Inject a gameplay event as if the physics produced it. */
function ev(g: Game, type: PinEventType, id: string, extra: Partial<PinEvent> = {}): void {
  const ball = g.world.playBalls[0] ?? null;
  if (ball && ball.y < 3) {
    // Events come from balls on the playfield: move the test ball out of the shooter lane.
    ball.x = 2.4;
    ball.y = 5.5;
  }
  g.onEvent({ type, id, ball, speed: 5, ...extra });
}

/** Advance game time (and physics) by `s` seconds. */
function tick(rg: Rig, s: number, flip = false): void {
  for (let t = 0; t < s; t += DT) {
    if (flip) {
      rg.w.leftFlipper.pressed = rg.g.flippersEnabled && Math.sin(rg.g.time * 7) > 0.2;
      rg.w.rightFlipper.pressed = rg.g.flippersEnabled && Math.cos(rg.g.time * 6) > 0.2;
    }
    rg.w.step(DT);
    rg.w.removeInactive();
    rg.g.update(DT);
  }
}

/** Drain every play ball. */
function drainAll(g: Game): void {
  for (const b of g.world.playBalls) {
    b.active = false;
    g.world.removeInactive();
    g.onEvent({ type: 'drain', id: 'drain', ball: b, speed: 0 });
  }
}

// 1. Basic scoring and the playfield multiplier.
{
  const { g } = rig();
  ev(g, 'bumper', 'bumper1');
  ev(g, 'sling', 'slingL');
  check('bumper + sling score', g.score === 6_000, `score ${g.score}`);
}

// 2. Skill shot: the lit top lane on the plunge.
{
  const rg = rig();
  rg.r.skillLane = 2;
  rg.r.skillLive = true;
  ev(rg.g, 'rollover', 'laneI');
  check('skill shot', rg.g.score === 510_000, `score ${rg.g.score}`);
}

// 3. SIGNAL lights a mission; the crate starts it; completing it pays out.
{
  const rg = rig();
  for (let i = 0; i < 6; i++) ev(rg.g, 'ramp', i % 2 ? 'asylum' : 'transmitter');
  const ready = rg.r.signal === 6;
  ev(rg.g, 'holeEnter', 'crate');
  const started = rg.r.mission?.def.id === 'barricade';
  ev(rg.g, 'bankDown', 'zombies');
  ev(rg.g, 'bankDown', 'zombies');
  check('SIGNAL -> mission 1 -> complete', ready && started && rg.r.missionsDone.has('barricade'), `ready ${ready}, started ${started}, done ${[...rg.r.missionsDone]}`);
}

// 4. A mission times out.
{
  const rg = rig();
  rg.r.signal = 6;
  ev(rg.g, 'holeEnter', 'crate');
  tick(rg, 31);
  check('mission fails on timeout', rg.r.mission === null && rg.r.missionsDone.size === 0, `missions done ${rg.r.missionsDone.size}`);
}

// 5. The second mission completed awards an extra ball.
{
  const rg = rig();
  rg.r.signal = 6;
  ev(rg.g, 'holeEnter', 'crate');
  ev(rg.g, 'bankDown', 'zombies');
  ev(rg.g, 'bankDown', 'zombies');
  rg.r.signal = 6;
  ev(rg.g, 'holeEnter', 'crate');
  for (let i = 0; i < 4; i++) ev(rg.g, 'rollover', i % 2 ? 'orbitL' : 'orbitR', { ball: Object.assign(rg.w.playBalls[0], { vy: 5 }) });
  check('2 missions -> extra ball', rg.r.missionsDone.size === 2 && rg.g.extraBalls === 1, `missions ${rg.r.missionsDone.size}, extra balls ${rg.g.extraBalls}`);
}

// 6. Chip Storm: three locks start a 3-ball multiball; ramps score jackpots.
{
  const rg = rig();
  rg.w.playBalls[0].x = 2.4;
  rg.w.playBalls[0].y = 6;
  for (let i = 0; i < 3; i++) {
    ev(rg.g, 'bankDown', 'zombies');
    ev(rg.g, 'holeEnter', 'lock');
  }
  const storm = !!rg.r.storm;
  tick(rg, 4);
  const balls = rg.w.playBalls.length;
  const before = rg.g.score;
  ev(rg.g, 'ramp', 'asylum');
  const jackpot = rg.g.score - before;
  check('3 locks -> Chip Storm, 3 balls', storm && balls === 3, `storm ${storm}, balls in play ${balls}`);
  check('jackpot during Chip Storm', jackpot >= 650_000, `ramp worth ${jackpot}`);
}

// 7. The Warden: all missions done -> crate starts the fight (2 balls); shots deplete his health; victory
//    unlocks Halcyon Signal Station and the unlock is saved.
{
  const rg = rig('ravenmoor', { wardenReady: true });
  ev(rg.g, 'holeEnter', 'crate');
  const fighting = !!rg.r.warden;
  tick(rg, 4);
  const balls = rg.w.playBalls.length;
  let shots = 0;
  while (rg.r.warden && shots < 40) {
    ev(rg.g, 'ramp', shots % 2 ? 'asylum' : 'transmitter');
    shots++;
  }
  const saved = loadProgress(rg.store).wardenDefeated;
  check('Warden: fight starts as 2-ball', fighting && balls === 2, `fight ${fighting}, balls ${balls}`);
  check('Warden defeated -> Halcyon unlocked + saved', !rg.r.warden && rg.g.progress.wardenDefeated && saved, `${shots} ramp shots, saved ${saved}`);
}

// 8. Ball save: a drain inside the save window puts the ball back.
{
  const rg = rig();
  ev(rg.g, 'bumper', 'bumper1');
  ev(rg.g, 'sling', 'slingL'); // arms the ball save
  drainAll(rg.g);
  tick(rg, 2);
  check('ball save returns the ball', rg.g.ball === 1 && rg.g.ballsInPlay === 1 && rg.g.state === 'play', `ball ${rg.g.ball}, in play ${rg.g.ballsInPlay}`);
}

// 9. Drain without a save: bonus x multiplier, then ball 2; after ball 3, game over and the best score saved.
{
  const rg = rig();
  rg.g.ballSave = 0;
  for (let i = 0; i < 10; i++) ev(rg.g, 'drop', 'zombies:0');
  rg.g.bonusX = 2;
  const before = rg.g.score;
  drainAll(rg.g);
  const inBonus = rg.g.state === 'bonus';
  tick(rg, 6);
  const bonus = rg.g.score - before;
  check('end-of-ball bonus x multiplier', inBonus && bonus === 10 * 5_000 * 2 && rg.g.ball === 2, `bonus ${bonus}, now ball ${rg.g.ball}`);
  for (let b = 0; b < 2; b++) {
    rg.g.ballSave = 0;
    drainAll(rg.g);
    tick(rg, 6);
  }
  check('game over after 3 balls, best saved', rg.g.state === 'gameover' && loadProgress(rg.store).best.ravenmoor === rg.g.score, `state ${rg.g.state}, best ${loadProgress(rg.store).best.ravenmoor}`);
}

// 10. Tilt: too many nudges -> warnings, then tilt (no scoring, flippers dead, no bonus).
{
  const rg = rig();
  for (let i = 0; i < 12 && !rg.g.tilted; i++) rg.g.nudged();
  const s = rg.g.score;
  ev(rg.g, 'bumper', 'bumper1');
  check('tilt after repeated nudges', rg.g.tilted && !rg.g.flippersEnabled && rg.g.score === s, `warnings ${rg.g.tiltWarnings}, tilted ${rg.g.tilted}`);
}

// 11. Bots play complete games with real physics: games must end cleanly, balls never get lost track of.
{
  let games = 0;
  let totalScore = 0;
  let maxSim = 0;
  let stuckGames = 0;
  const events = new Map<string, number>();
  for (let seed = 0; seed < 6; seed++) {
    const rg = rig();
    const prev = rg.w.onEvent!;
    rg.w.onEvent = (e) => {
      prev(e);
      events.set(e.type, (events.get(e.type) ?? 0) + 1);
    };
    let t = 0;
    let idleNoBalls = 0;
    while (rg.g.state !== 'gameover' && t < 1200) {
      // Plunge whatever waits in the lane (with varied strength), flip on a rhythm.
      const waiting = rg.w.playBalls.find((b) => rg.w.isInShooterLane(b) && b.speed < 0.2);
      if (waiting && !rg.w.plunger.isReleasing && Math.random() < 0.02) rg.w.plunger.autoLaunch(0.5 + Math.random() * 0.5);
      tick(rg, 0.25, true);
      t += 0.25;
      if (rg.g.state === 'play' && rg.g.ballsInPlay === 0) idleNoBalls += 0.25;
    }
    if (idleNoBalls > 3 || rg.g.state !== 'gameover') stuckGames++;
    games += rg.g.state === 'gameover' ? 1 : 0;
    totalScore += rg.g.score;
    maxSim = Math.max(maxSim, t);
  }
  const top = [...events.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${v}`).join(', ');
  check('bots finish games cleanly', games === 6 && stuckGames === 0, `${games}/6 games over, avg score ${Math.round(totalScore / 6).toLocaleString('en-US')}, longest ${maxSim.toFixed(0)} s`);
  console.log(`        busiest events: ${top}`);
}

console.log(failures === 0 ? '\nAll rules checks passed.' : `\n${failures} rules check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
