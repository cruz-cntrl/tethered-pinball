import * as THREE from 'three';
import './styles.css';
import { PHYSICS, PROFILE_LABEL, activeProfile, applyProfile, isProfileName } from './config/physics.ts';
import { TABLE } from './config/table.ts';
import { World } from './physics/world.ts';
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

function ballOnPlunger(): boolean {
  return world.balls.some((b) => b.active && world.isInShooterLane(b) && b.y < TABLE.plunger.restY + 0.6);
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
    if (world.balls.length === 0) {
      serveTimer += frameDt;
      if (serveTimer >= SERVE_DELAY) {
        serveTimer = 0;
        world.serveBall();
      }
    }
  }

  const armed = ballOnPlunger();
  plungerHint.classList.toggle('show', armed && !paused);
  if (world.balls.length === 0) dmd.show('BALL DRAINED', `DRAINS ${drains}`);
  else if (armed) dmd.show('TETHERED PINBALL', Math.floor(now / 2200) % 2 ? PROFILE_TEXT : 'PULL THE PLUNGER');
  else dmd.show('TETHERED PINBALL', PROFILE_TEXT);

  view.sync(world, frameDt);
  renderer.render(view.scene, camera);
  debug?.update(world, frameDt, renderer);
});

// Expose for automated tests (Playwright).
(window as unknown as { __pinball: unknown }).__pinball = { world, input, view, renderer, profile: activeProfile };
