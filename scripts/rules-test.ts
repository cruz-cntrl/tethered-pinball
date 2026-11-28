// Headless rules checks: the Game engine + table rules, driven by events and by real physics.
// Run: npm run test:rules
import { PHYSICS, applyProfile } from '../src/config/physics.ts';
import { Game } from '../src/game/game.ts';
import { loadProgress, type KeyValueStore } from '../src/game/progress.ts';
import { World, type PinEvent, type PinEventType } from '../src/physics/world.ts';
import { RavenmoorRules } from '../src/rules/ravenmoor.ts';
import { HalcyonRules } from '../src/rules/halcyon.ts';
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

interface Rig<R = RavenmoorRules> {
  w: World;
  g: Game;
  r: R;
  store: KeyValueStore;
}

function rig(tableId = 'ravenmoor', opts: { wardenReady?: boolean } = {}, store?: KeyValueStore): Rig {
  return makeRig(tableId, new RavenmoorRules(opts), store);
}

function halcyonRig(opts: { motherReady?: boolean } = {}, store?: KeyValueStore): Rig<HalcyonRules> {
  return makeRig('halcyon', new HalcyonRules(opts), store);
}

function makeRig<R extends RavenmoorRules | HalcyonRules>(tableId: string, r: R, given?: KeyValueStore): Rig<R> {
  applyProfile('sim');
  const machine = MACHINES.find((m) => m.id === tableId)!;
  const w = new World(machine.def);
  const store = given ?? memStore();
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
function tick(rg: Rig<RavenmoorRules | HalcyonRules>, s: number, flip = false): void {
  for (let t = 0; t < s; t += DT) {
    if (flip) {
      for (const f of rg.w.flippersOn('left')) f.pressed = rg.g.flippersEnabled && Math.sin(rg.g.time * 7) > 0.2;
      for (const f of rg.w.flippersOn('right')) f.pressed = rg.g.flippersEnabled && Math.cos(rg.g.time * 6) > 0.2;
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

// 12. Halcyon: Array stand-ups decode the keypad (4 lit = 1 digit).
{
  const rg = halcyonRig();
  for (let d = 0; d < 4; d++) for (let i = 0; i < 4; i++) ev(rg.g, 'standup', `array${i}`);
  check('Halcyon: Array decodes 4 digits', rg.r.digits === 4, `digits ${rg.r.digits}`);
}

// 13. Halcyon: sweeping both orbits lights a pylon; the Control Room starts it; its goal secures it.
{
  const rg = halcyonRig();
  const up = () => ({ ball: Object.assign(rg.w.playBalls[0], { vy: 5 }) });
  ev(rg.g, 'rollover', 'orbitL', up());
  ev(rg.g, 'rollover', 'orbitR', up());
  const lit = rg.r.pylonLit;
  ev(rg.g, 'holeEnter', 'control');
  const started = rg.r.pylon?.def.id === 'north' && rg.w.discs[0].omega > 15;
  for (let i = 0; i < 3; i++) ev(rg.g, 'ramp', 'antenna');
  check('Halcyon: orbits -> pylon -> secured', lit && started && rg.r.pylonsDone.has('north'), `lit ${lit}, started (dish fast) ${started}, done ${[...rg.r.pylonsDone]}`);
}

// 14. Halcyon: three FUSE banks power the Generator; the scoop then starts Overload (2 balls).
{
  const rg = halcyonRig();
  for (let i = 0; i < 3; i++) ev(rg.g, 'bankDown', 'fuses');
  ev(rg.g, 'holeEnter', 'generator');
  const on = !!rg.r.overload;
  tick(rg, 4);
  const before = rg.g.score;
  ev(rg.g, 'ramp', 'antenna');
  check('Halcyon: Overload multiball + jackpot', on && rg.w.playBalls.length === 2 && rg.g.score - before >= 900_000, `overload ${on}, balls ${rg.w.playBalls.length}, ramp worth ${rg.g.score - before}`);
}

// 15. Halcyon: the Mother Transmitter: 2-ball fight, signal pulses switch the magnet on, defeat is saved.
{
  const rg = halcyonRig({ motherReady: true });
  ev(rg.g, 'holeEnter', 'control');
  const fighting = !!rg.r.mother;
  rg.g.grantBallSave(999); // nobody is flipping: keep the balls coming back while we wait for the pulse
  tick(rg, 21);
  const pulsed = rg.w.magnets[0].active;
  let shots = 0;
  while (rg.r.mother && shots < 60) {
    ev(rg.g, 'ramp', 'antenna');
    shots++;
  }
  const saved = loadProgress(rg.store).motherDestroyed;
  check('Halcyon: Mother Transmitter fight + pulse', fighting && pulsed, `fight ${fighting}, magnet pulse at 21 s ${pulsed}`);
  check('Halcyon: Mother destroyed + saved', !rg.r.mother && saved, `${shots} ramp shots, saved ${saved}`);
}

// 16. Campaign: missions are saved between games until the Warden falls.
{
  const store = memStore();
  const a = rig('ravenmoor', {}, store);
  a.r.signal = 6;
  ev(a.g, 'holeEnter', 'crate');
  ev(a.g, 'bankDown', 'zombies');
  ev(a.g, 'bankDown', 'zombies');
  const b = rig('ravenmoor', {}, store); // a new game, later
  b.g.update(0.01);
  const kept = b.r.missionsDone.has('barricade') && b.r.missionIndex === 1 && b.g.lamps.get('mission0') === 'on';
  check('campaign: missions carry over to the next game', kept, `done ${[...b.r.missionsDone]}, next mission ${b.r.missionIndex + 1}`);

  // One mission in this game after one logged earlier: no extra ball yet (it needs two in one game).
  b.r.signal = 6;
  ev(b.g, 'holeEnter', 'crate');
  for (let i = 0; i < 8; i++) ev(b.g, 'rollover', i % 2 ? 'orbitL' : 'orbitR', { ball: Object.assign(b.w.playBalls[0], { vy: 5 }) });
  check('campaign: extra ball needs 2 missions in one game', b.r.missionsDone.size === 2 && b.g.extraBalls === 0, `missions ${b.r.missionsDone.size}, extra balls ${b.g.extraBalls}`);

  // Five logged missions: the next game starts with the Warden lit; beating him clears the log for a new cycle.
  store.setItem('tethered-pinball:progress:v1', JSON.stringify({ campaign: { ravenmoor: { done: ['barricade', 'hounds', 'power', 'deadair', 'rewirer'] } } }));
  const c = rig('ravenmoor', {}, store);
  const ready = c.r.wardenReady;
  ev(c.g, 'holeEnter', 'crate');
  for (let i = 0; i < 40 && c.r.warden; i++) ev(c.g, 'ramp', 'asylum');
  const cleared = (loadProgress(store).campaign.ravenmoor?.done.length ?? -1) === 0 && loadProgress(store).wardenDefeated;
  check('campaign: logged missions light the Warden', ready, `Warden ready at game start ${ready}`);
  check('campaign: beating the Warden starts a new log', cleared, `log after victory ${JSON.stringify(loadProgress(store).campaign.ravenmoor)}`);
}

// 17. Halcyon campaign: pylons and keypad digits carry over; all of them light the Mother Transmitter.
{
  const store = memStore();
  const a = halcyonRig({}, store);
  for (let i = 0; i < 4; i++) ev(a.g, 'standup', `array${i}`);
  const up = () => ({ ball: Object.assign(a.w.playBalls[0], { vy: 5 }) });
  ev(a.g, 'rollover', 'orbitL', up());
  ev(a.g, 'rollover', 'orbitR', up());
  ev(a.g, 'holeEnter', 'control');
  for (let i = 0; i < 3; i++) ev(a.g, 'ramp', 'antenna');
  const b = halcyonRig({}, store);
  check('Halcyon campaign carries over', b.r.digits === 1 && b.r.pylonsDone.has('north') && b.r.pylonIndex === 1, `digits ${b.r.digits}, pylons ${[...b.r.pylonsDone]}`);
  store.setItem('tethered-pinball:progress:v1', JSON.stringify({ wardenDefeated: true, campaign: { halcyon: { done: ['north', 'east', 'west'], digits: 4 } } }));
  const c = halcyonRig({}, store);
  check('Halcyon: full log lights the Mother', c.r.motherReady, `Mother ready at game start ${c.r.motherReady}`);
}

// 11. Bots play complete games with real physics on both machines: games must end cleanly, balls never get
//     lost track of.
for (const machineId of ['ravenmoor', 'halcyon']) {
  let games = 0;
  let totalScore = 0;
  let maxSim = 0;
  let stuckGames = 0;
  const events = new Map<string, number>();
  for (let seed = 0; seed < 6; seed++) {
    const rg: Rig<RavenmoorRules | HalcyonRules> = machineId === 'ravenmoor' ? rig() : halcyonRig();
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
  check(`${machineId}: bots finish games cleanly`, games === 6 && stuckGames === 0, `${games}/6 games over, avg score ${Math.round(totalScore / 6).toLocaleString('en-US')}, longest ${maxSim.toFixed(0)} s`);
  console.log(`        busiest events: ${top}`);
}

console.log(failures === 0 ? '\nAll rules checks passed.' : `\n${failures} rules check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
