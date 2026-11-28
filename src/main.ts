import * as THREE from 'three';
import './styles.css';
import { PHYSICS, PROFILE_LABEL, activeProfile, applyProfile, isProfileName } from './config/physics.ts';
import { World, type PinEvent } from './physics/world.ts';
import { TableView } from './render/tableView.ts';
import { fitCamera } from './render/camera.ts';
import { DebugOverlay } from './render/debug.ts';
import { Input } from './input/input.ts';
import { Dmd } from './ui/dmd.ts';
import { Game } from './game/game.ts';
import { FixedStepper } from './game/stepper.ts';
import { MACHINES, machineById, type Machine } from './tables/index.ts';
import { loadProgress } from './game/progress.ts';
import { PauseMenu, showMachineSelect } from './ui/menus.ts';
import { AudioEngine } from './audio/audio.ts';
import { SoundBridge } from './audio/bridge.ts';
import { loadPrefs, savePrefs } from './ui/prefs.ts';

const params = new URLSearchParams(location.search);
const DEBUG = params.get('debug') === '1';
const DT = 1 / PHYSICS.hz;
const MAX_STEPS_PER_FRAME = 24;

// Physics profile: ?physics=sim (default, real-machine values) or ?physics=arcade (more forgiving).
const requested = params.get('physics');
applyProfile(isProfileName(requested) ? requested : 'sim');
const PROFILE_TEXT = `${PROFILE_LABEL[activeProfile]} PHYSICS`;

/** Reload with changed URL parameters (null removes one). The table is rebuilt from scratch. */
function navigate(changes: Record<string, string | null>): void {
  const next = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) next.delete(k);
    else next.set(k, v);
  }
  location.search = next.toString();
}

function toggleProfile(): void {
  navigate({ physics: activeProfile === 'sim' ? 'arcade' : 'sim' });
}

const app = document.getElementById('app')!;

// Which machine? ?table=<id> plays it if it is unlocked (?unlock=1 unlocks everything for testing, without
// saving); otherwise show the machine-select screen.
const progress = loadProgress();
const unlockAll = params.get('unlock') === '1';
const canPlay = (m: Machine): boolean => unlockAll || m.isUnlocked(progress);
const chosen = machineById(params.get('table'));
if (chosen && canPlay(chosen)) {
  boot(chosen);
} else {
  showMachineSelect(
    app,
    MACHINES.map((m) => ({ machine: m, unlocked: canPlay(m), best: progress.best[m.id] ?? 0, log: campaignLine(m.id) })),
    (m) => navigate({ table: m.id }),
  );
}

/** The machine-select card's progress line. */
function campaignLine(id: string): string {
  const log = progress.campaign[id];
  if (!log) return '';
  if (id === 'ravenmoor') return log.done.length ? `MISSIONS ${log.done.length}/5` : '';
  if (id === 'halcyon') return log.done.length || log.digits ? `PYLONS ${log.done.length}/3 · CODE ${log.digits ?? 0}/4` : '';
  return '';
}

function boot(machine: Machine): void {
  const dmd = new Dmd(app);
  dmd.canvas.title = 'Tap for the menu';

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  app.appendChild(renderer.domElement);

  const TABLE = machine.def;
  const world = new World(TABLE);
  const view = new TableView(renderer, TABLE, world);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  const debug = DEBUG ? new DebugOverlay(view.field, world) : null;
  const game = new Game(world, machine.createRules(params));

  const plungerHint = document.createElement('div');
  plungerHint.className = 'plunger-hint';
  plungerHint.innerHTML = '<span>PULL</span><b>▼</b>';
  app.appendChild(plungerHint);

  // Sound: the bank renders in the background; the first touch or key unlocks audio on iOS.
  const prefs = loadPrefs();
  const audio = new AudioEngine(prefs.muted);
  void audio.load();
  const sound = new SoundBridge(audio, world);
  world.onHit = (tag, speed, ball) => sound.impact(tag, speed, ball);
  game.onCue = (name) => sound.cue(name);

  let paused = false;
  const menu = new PauseMenu(app, PROFILE_LABEL[activeProfile], !prefs.muted, {
    toggleSound: () => {
      prefs.muted = !prefs.muted;
      savePrefs(prefs);
      audio.setMuted(prefs.muted);
      return !prefs.muted;
    },
    resume: () => setPaused(false),
    restart: () => {
      game.start();
      setPaused(false);
    },
    toggleProfile,
    machines: () => navigate({ table: null }),
  });
  // 'click', not 'pointerdown': otherwise the same tap's click lands on the menu backdrop and closes it at once.
  dmd.canvas.addEventListener('click', () => setPaused(true));

  world.onEvent = (e: PinEvent) => {
    view.onEvent(e);
    game.onEvent(e);
    sound.event(e);
  };
  game.start();
  game.message(machine.name, PROFILE_TEXT, 2.2, 1);

  function ballOnPlunger(): boolean {
    return world.playBalls.some((b) => world.isInShooterLane(b) && b.y < TABLE.plunger.restY + 0.6);
  }

  function setPaused(p: boolean): void {
    paused = p;
    menu.open = p;
    audio.setPaused(p);
  }

  const input = new Input(renderer.domElement, {
    isPlungerArmed: ballOnPlunger,
    onPlungerDrag: (pull) => {
      world.plunger.pullTarget = pull;
    },
    onPlungerRelease: () => world.plunger.release(),
    onPlungerTap: () => world.plunger.autoLaunch(),
    onNudge: (dir) => {
      if (paused || game.state !== 'play') return;
      if (world.nudge(dir)) {
        view.kick(0.8);
        game.nudged();
      }
    },
    onPause: () => setPaused(!paused),
    onToggleProfile: toggleProfile,
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setPaused(true);
  });

  // Start a new game from GAME OVER: any tap on the table, or Space / Enter.
  renderer.domElement.addEventListener('pointerdown', () => {
    if (game.state === 'gameover' && !paused) game.start();
  });
  addEventListener('keydown', (e) => {
    if ((e.code === 'Space' || e.code === 'Enter') && game.state === 'gameover' && !paused) game.start();
  });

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
  const stepper = new FixedStepper(DT, MAX_STEPS_PER_FRAME);
  let alpha = 1;
  renderer.setAnimationLoop((now) => {
    const frameDt = Math.min(0.1, (now - last) / 1000);
    last = now;

    if (!paused) {
      const left = input.left && game.flippersEnabled;
      const right = input.right && game.flippersEnabled;
      if (left && !world.leftFlipper.pressed) game.rules.flipperPressed?.(game, 'left');
      if (right && !world.rightFlipper.pressed) game.rules.flipperPressed?.(game, 'right');
      // Upper flippers share their side's button.
      for (const f of world.flippersOn('left')) f.pressed = left;
      for (const f of world.flippersOn('right')) f.pressed = right;
      world.plunger.pulling = input.plungerKey && game.state === 'play';

      alpha = stepper.advance(frameDt, () => world.step(DT));

      world.removeInactive();
      game.update(frameDt);
    }

    plungerHint.classList.toggle('show', ballOnPlunger() && !paused && game.state === 'play');
    const frame = game.display();
    dmd.show(frame.line1, frame.line2, frame.bar);
    view.setLamps(game.lamps);
    view.setMood(game.mood);

    view.sync(world, frameDt, alpha);
    if (!paused) sound.frame();
    renderer.render(view.scene, camera);
    debug?.update(world, frameDt, renderer);
  });

  // Expose for automated tests (Playwright).
  (window as unknown as { __pinball: unknown }).__pinball = {
    audio,
    world,
    input,
    view,
    renderer,
    game,
    machine: machine.id,
    profile: activeProfile,
  };
}
