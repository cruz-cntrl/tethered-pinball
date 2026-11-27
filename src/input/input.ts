export type NudgeDir = 'left' | 'right' | 'up';

export interface InputHandlers {
  /** Is a ball waiting on the plunger? Decides whether the plunger touch zone is live. */
  isPlungerArmed(): boolean;
  /** Touch drag: target pull 0..1 (keyboard pulling is reported with `plungerKey`). */
  onPlungerDrag(pull: number): void;
  onPlungerRelease(): void;
  onPlungerTap(): void;
  onNudge(dir: NudgeDir): void;
  onPause(): void;
  onToggleProfile(): void;
}

const KEYS_LEFT = new Set(['KeyZ', 'ShiftLeft', 'ArrowLeft']);
const KEYS_RIGHT = new Set(['KeyM', 'ShiftRight', 'ArrowRight', 'Slash']);
const KEYS_PLUNGER = new Set(['Space', 'ArrowDown', 'Enter']);
const NUDGE_KEYS: Record<string, NudgeDir> = { KeyX: 'left', Period: 'right', ArrowUp: 'up' };

/** Plunger touch zone, as a fraction of the screen (right edge, lower part). */
const PLUNGER_ZONE = { x: 0.76, y: 0.5 };
const PLUNGER_DRAG_FULL = 0.2; // fraction of screen height for a full pull
const TAP_MS = 250;
const TAP_PX = 12;
const NUDGE_SWIPE_PX = 40;
const NUDGE_SWIPE_MS = 300;

interface Touch {
  role: 'left' | 'right' | 'plunger';
  x0: number;
  y0: number;
  t0: number;
  y: number;
}

/** Keyboard + multi-touch input. Flipper state is polled; everything else is pushed through handlers. */
export class Input {
  plungerKey = false;
  private readonly keys = new Set<string>();
  private readonly touches = new Map<number, Touch>();
  private readonly h: InputHandlers;
  private nudgeArmed = true;

  constructor(target: HTMLElement, handlers: InputHandlers) {
    this.h = handlers;
    addEventListener('keydown', (e) => this.keyDown(e));
    addEventListener('keyup', (e) => this.keyUp(e));
    addEventListener('blur', () => this.reset());
    target.addEventListener('pointerdown', (e) => this.pointerDown(e));
    target.addEventListener('pointermove', (e) => this.pointerMove(e));
    target.addEventListener('pointerup', (e) => this.pointerUp(e));
    target.addEventListener('pointercancel', (e) => this.pointerUp(e));
    // Stop iOS from scrolling, zooming or showing callouts while playing.
    target.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get left(): boolean {
    for (const k of KEYS_LEFT) if (this.keys.has(k)) return true;
    for (const t of this.touches.values()) if (t.role === 'left') return true;
    return false;
  }

  get right(): boolean {
    for (const k of KEYS_RIGHT) if (this.keys.has(k)) return true;
    for (const t of this.touches.values()) if (t.role === 'right') return true;
    return false;
  }

  private reset(): void {
    this.keys.clear();
    this.touches.clear();
    if (this.plungerKey) {
      this.plungerKey = false;
      this.h.onPlungerRelease();
    }
  }

  private keyDown(e: KeyboardEvent): void {
    if (KEYS_LEFT.has(e.code) || KEYS_RIGHT.has(e.code) || KEYS_PLUNGER.has(e.code) || e.code in NUDGE_KEYS) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Escape' || e.code === 'KeyP') {
      this.h.onPause();
      return;
    }
    if (e.code === 'KeyF') {
      this.h.onToggleProfile();
      return;
    }
    this.keys.add(e.code);
    if (KEYS_PLUNGER.has(e.code)) this.plungerKey = true;
    const nudge = NUDGE_KEYS[e.code];
    if (nudge) this.h.onNudge(nudge);
  }

  private keyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
    if (KEYS_PLUNGER.has(e.code) && ![...KEYS_PLUNGER].some((k) => this.keys.has(k))) {
      this.plungerKey = false;
      this.h.onPlungerRelease();
    }
  }

  private pointerDown(e: PointerEvent): void {
    const w = innerWidth;
    const hgt = innerHeight;
    const inPlungerZone = e.clientX > w * PLUNGER_ZONE.x && e.clientY > hgt * PLUNGER_ZONE.y;
    const role: Touch['role'] = inPlungerZone && this.h.isPlungerArmed() ? 'plunger' : e.clientX < w / 2 ? 'left' : 'right';
    this.touches.set(e.pointerId, { role, x0: e.clientX, y0: e.clientY, t0: performance.now(), y: e.clientY });
    this.nudgeArmed = true;
  }

  private pointerMove(e: PointerEvent): void {
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    t.y = e.clientY;
    if (t.role === 'plunger') {
      this.h.onPlungerDrag(Math.max(0, Math.min(1, (e.clientY - t.y0) / (innerHeight * PLUNGER_DRAG_FULL))));
      return;
    }
    // Two-finger swipe up = nudge.
    if (this.touches.size >= 2 && this.nudgeArmed) {
      const now = performance.now();
      const swiping = [...this.touches.values()].filter((x) => x.role !== 'plunger' && x.y0 - x.y > NUDGE_SWIPE_PX && now - x.t0 < NUDGE_SWIPE_MS);
      if (swiping.length >= 2) {
        this.nudgeArmed = false;
        this.h.onNudge('up');
      }
    }
  }

  private pointerUp(e: PointerEvent): void {
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    this.touches.delete(e.pointerId);
    if (t.role !== 'plunger') return;
    const dragged = Math.abs(t.y - t.y0) > TAP_PX;
    if (!dragged && performance.now() - t.t0 < TAP_MS) this.h.onPlungerTap();
    else this.h.onPlungerRelease();
  }
}
