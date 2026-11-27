import * as THREE from 'three';
import './styles.css';
import { PHYSICS, PROFILE_LABEL, activeProfile, applyProfile, isProfileName } from './config/physics.ts';
import { TABLE } from './config/table.ts';
import { World, type PinEvent } from './physics/world.ts';
import { TableView } from './render/tableView.ts';
import { fitCamera } from './render/camera.ts';
import { DebugOverlay } from './render/debug.ts';
import { Input } from './input/input.ts';
import { Dmd } from './ui/dmd.ts';

const params = new URLSearchParams(location.search);
const DEBUG = params.get('debug') === '1';
const DT = 1 / PHYSICS.hz;
const MAX_STEPS_PER_FRAME = 24;
const SERVE_DELAY = 0.9;

// Physics profile: ?physics=sim (default, real-machine values) or ?physics=arcade (more forgiving).
const requested = params.get('physics');
applyProfile(isProfileName(requested) ? requested : 'sim');
const PROFILE_TEXT = `${PROFILE_LABEL[activeProfile]} PHYSICS`;

/** Reload with the other profile (the table is rebuilt from the new numbers). */
function toggleProfile(): void {
  const next = new URLSearchParams(location.search);
  next.set('physics', activeProfile === 'sim' ? 'arcade' : 'sim');
  location.search = next.toString();
}

const app = document.getElementById('app')!;
const dmd = new Dmd(app);
dmd.canvas.title = 'Tap to switch between simulation and arcade physics';
dmd.canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  toggleProfile();
});

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
app.appendChild(renderer.domElement);

const world = new World(TABLE);
const view = new TableView(renderer, TABLE, world);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
const debug = DEBUG ? new DebugOverlay(view.field, world) : null;

const plungerHint = document.createElement('div');
plungerHint.className = 'plunger-hint';
plungerHint.innerHTML = '<span>PULL</span><b>▼</b>';
app.appendChild(plungerHint);

const pauseOverlay = document.createElement('div');
pauseOverlay.className = 'pause';
pauseOverlay.textContent = 'PAUSED';
app.appendChild(pauseOverlay);

let paused = false;
let serveTimer = 0;
let drains = 0;

world.serveBall();
world.onHit = (tag) => {
  if (tag === 'drain' || tag === 'lost') drains++;
};

// Phase 2 house rules until the Phase 4 rules engine: banks reset 1.5 s after they are cleared, the kickback
// re-arms for every new ball, and the DMD names what you just hit.
const pendingResets: { bank: string; at: number }[] = [];
let ticker: { line1: string; line2: string; until: number } | null = null;
const spinCount = { n: 0, at: 0 };
function announce(line1: string, line2 = '', seconds = 1.6): void {
  ticker = { line1, line2, until: performance.now() + seconds * 1000 };
}
world.onEvent = (e: PinEvent) => {
  view.onEvent(e);
  const now = performance.now();
  switch (e.type) {
    case 'bankDown':
      pendingResets.push({ bank: e.id, at: world.time + 1.5 });
      announce(e.id === 'zombies' ? 'HORDE CLEARED' : 'RELAYS OPEN', e.id === 'zombies' ? 'CELL LOCK EXPOSED' : 'HIT THE TRANSMITTER');
      break;
    case 'drop': {
      const [bank] = e.id.split(':');
      const down = world.bankTargets(bank).filter((t) => t.down).length;
      const total = world.bankTargets(bank).length;
      announce(bank === 'zombies' ? 'TETHERED DOWN' : 'CHIP RELAY', `${down} / ${total}`, 1.2);
      break;
    }
    case 'ramp':
      announce(e.id === 'asylum' ? 'ASYLUM RAMP' : 'TRANSMITTER RAMP', 'MADE IT!');
      break;
    case 'rampFail':
      announce('TOO WEAK', 'RAMP ROLLED BACK', 1.0);
      break;
    case 'holeEnter':
      announce(e.id === 'crate' ? 'SUPPLY CRATE' : 'CELL LOCK', e.id === 'crate' ? 'RESUPPLYING...' : 'BALL SECURED', 1.2);
      break;
    case 'captive':
      announce('MOTHER', 'TRANSMITTER HIT');
      break;
    case 'kickback':
      announce('KICKBACK!', 'SAVED', 1.2);
      break;
    case 'spinnerRev':
      spinCount.n = now - spinCount.at < 1500 ? spinCount.n + 1 : 1;
      spinCount.at = now;
      announce('SPINNER', `x${spinCount.n}`, 1.0);
      break;
    case 'rollover':
      if (e.id.startsWith('lane')) announce(`LANE ${e.id.slice(4)}`, 'C-H-I-P', 0.9);
      else if (e.id.startsWith('orbit') && e.ball && e.ball.vy > 0) announce(e.id === 'orbitL' ? 'LEFT ORBIT' : 'RIGHT ORBIT', '', 0.9);
      break;
    case 'bumper':
      if (!ticker || ticker.until < now) announce('TESLA COIL', '', 0.5);
      break;
    case 'ballSearch':
      announce('BALL SEARCH', '', 1.0);
      break;
    default:
      break;
  }
};

function ballOnPlunger(): boolean {
  return world.playBalls.some((b) => world.isInShooterLane(b) && b.y < TABLE.plunger.restY + 0.6);
}

function setPaused(p: boolean): void {
  paused = p;
  pauseOverlay.classList.toggle('show', p);
}

const input = new Input(renderer.domElement, {
  isPlungerArmed: ballOnPlunger,
  onPlungerDrag: (pull) => {
    world.plunger.pullTarget = pull;
  },
  onPlungerRelease: () => world.plunger.release(),
  onPlungerTap: () => world.plunger.autoLaunch(),
  onNudge: (dir) => {
    if (!paused && world.nudge(dir)) view.kick(0.8);
  },
  onPause: () => setPaused(!paused),
  onToggleProfile: toggleProfile,
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setPaused(true);
});
pauseOverlay.addEventListener('pointerdown', () => setPaused(false));

function resize(): void {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h);
  const portrait = h > w;
  const dmdBottom = dmd.canvas.getBoundingClientRect().bottom;
  fitCamera(camera, view.framePoints, portrait ? 22 : 34, w, h, { top: dmdBottom + 6, bottom: 6, side: 6 });
}
addEventListener('resize', resize);
resize();
// The DMD's size settles after layout; refit once more.
requestAnimationFrame(resize);

let last = performance.now();
let acc = 0;
renderer.setAnimationLoop((now) => {
  const frameDt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (!paused) {
    world.leftFlipper.pressed = input.left;
    world.rightFlipper.pressed = input.right;
    world.plunger.pulling = input.plungerKey;

    acc += frameDt;
    let steps = 0;
    while (acc >= DT && steps < MAX_STEPS_PER_FRAME) {
      world.step(DT);
      acc -= DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) acc = 0; // device too slow: drop time rather than spiral

    world.removeInactive();
    for (let i = pendingResets.length - 1; i >= 0; i--) {
      if (world.time >= pendingResets[i].at) {
        world.resetBank(pendingResets[i].bank);
        pendingResets.splice(i, 1);
      }
    }
    if (world.playBalls.length === 0) {
      serveTimer += frameDt;
      if (serveTimer >= SERVE_DELAY) {
        serveTimer = 0;
        world.serveBall();
        for (const k of world.kickbacks) k.armed = true;
      }
    }
  }

  const armed = ballOnPlunger();
  plungerHint.classList.toggle('show', armed && !paused);
  if (world.playBalls.length === 0) dmd.show('BALL DRAINED', `DRAINS ${drains}`);
  else if (ticker && ticker.until > now) dmd.show(ticker.line1, ticker.line2);
  else if (armed) dmd.show('TETHERED PINBALL', Math.floor(now / 2200) % 2 ? PROFILE_TEXT : 'PULL THE PLUNGER');
  else dmd.show('TETHERED PINBALL', PROFILE_TEXT);

  view.sync(world, frameDt);
  renderer.render(view.scene, camera);
  debug?.update(world, frameDt, renderer);
});

// Expose for automated tests (Playwright).
(window as unknown as { __pinball: unknown }).__pinball = { world, input, view, renderer, profile: activeProfile };
