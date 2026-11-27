import type { MaterialName } from './physics.ts';

// Table geometry as data. Coordinates are table units (decimetres), origin at the bottom-left of the playfield,
// +y runs up the table toward the backbox. Everything on the left is mirrored to the right about MIRROR_X,
// the centre line of the main playfield (the shooter lane sits outside it on the right).

export type Point = readonly [number, number];

export interface WallDef {
  /** Polyline (or polygon when closed). */
  points: readonly Point[];
  closed?: boolean;
  material: MaterialName;
  /** One-way walls only stop balls on their front side: the left-hand side walking from point to point. */
  oneWay?: boolean;
  /** Collision tag reported in hit events (slings, gates...). */
  tag?: string;
  /** How the renderer draws it. */
  look: 'rail' | 'guide' | 'sling' | 'gate' | 'deflector';
}

export interface PostDef {
  x: number;
  y: number;
  r: number;
  material: MaterialName;
  tag?: string;
  look: 'post' | 'bumper';
}

export interface FlipperDef {
  side: 'left' | 'right';
  x: number;
  y: number;
}

export interface TableDef {
  width: number;
  height: number;
  walls: WallDef[];
  posts: PostDef[];
  flippers: FlipperDef[];
  plunger: { x0: number; x1: number; restY: number };
  /** Ball is in the shooter lane when x > laneX and y < laneTopY. */
  shooterLane: { laneX: number; laneTopY: number };
  ballStart: Point;
}

const W = 5.2;
const H = 10.6;
const LEFT = 0.05;
const RIGHT = 5.15;
const LANE_WALL = 4.82;
const MIRROR_X = (LEFT + LANE_WALL) / 2; // 2.435

const mx = (x: number): number => 2 * MIRROR_X - x;
const mirror = (pts: readonly Point[]): Point[] => pts.map(([x, y]) => [mx(x), y] as const).reverse();

function ellipseArc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n: number): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

// Lower playfield, left side (mirrored for the right).
// The inlane guide runs at the flipper's rest slope and clears the flipper's base circle by ~0.01, so a ball
// rolls from the guide straight onto the flipper (no dead notch at the pivot).
const INLANE_GUIDE: Point[] = [[0.42, 3.35], [0.42, 2.3615], [1.47, 1.7795]];
// Slingshot: its lower edge runs parallel to the guide, leaving a 0.37-unit inlane for the 0.27 ball.
const SLING: Point[] = [[0.85, 3.2], [1.3, 2.304], [0.85, 2.553]];
const DEFLECTOR: Point[] = [[LEFT, 6.2], [0.6, 5.4], [LEFT, 5.0]];

export const TABLE: TableDef = {
  width: W,
  height: H,
  walls: [
    // Outer cabinet rails: left wall, the top arch, right wall.
    {
      points: [[LEFT, 0], [LEFT, 8.2], ...ellipseArc(2.6, 8.2, 2.55, 2.2, Math.PI, 0, 48).slice(1), [RIGHT, 0.3]],
      material: 'rail',
      look: 'rail',
    },
    // Shooter lane: inner wall and the floor behind the plunger.
    { points: [[LANE_WALL, 0.3], [LANE_WALL, 8.6]], material: 'rail', look: 'rail' },
    { points: [[LANE_WALL, 0.3], [RIGHT, 0.3]], material: 'rail', look: 'rail' },
    // One-way gate at the top of the shooter lane: lets the ball out, stops it falling back in.
    { points: [[LANE_WALL, 8.6], [RIGHT, 8.6]], material: 'gate', oneWay: true, tag: 'laneGate', look: 'gate' },

    // Inlane/outlane guides feeding the flippers.
    { points: INLANE_GUIDE, material: 'guide', look: 'guide' },
    { points: mirror(INLANE_GUIDE), material: 'guide', look: 'guide' },

    // Slingshots (static in Phase 1; Phase 2 makes the inner face kick).
    { points: SLING, closed: true, material: 'rubber', tag: 'slingL', look: 'sling' },
    { points: mirror(SLING), closed: true, material: 'rubber', tag: 'slingR', look: 'sling' },

    // Side deflectors stop orbit balls from running straight down the walls into the outlanes.
    { points: DEFLECTOR, closed: true, material: 'rubber', tag: 'deflectorL', look: 'deflector' },
    { points: mirror(DEFLECTOR), closed: true, material: 'rubber', tag: 'deflectorR', look: 'deflector' },
  ],
  posts: [
    // Inlane/outlane divider caps.
    { x: 0.42, y: 3.35, r: 0.06, material: 'post', look: 'post' },
    { x: mx(0.42), y: 3.35, r: 0.06, material: 'post', look: 'post' },
    // Tesla-coil bumper positions (static placeholders until Phase 2).
    { x: 1.9, y: 7.45, r: 0.3, material: 'post', tag: 'bumper1', look: 'bumper' },
    { x: 3.0, y: 7.65, r: 0.3, material: 'post', tag: 'bumper2', look: 'bumper' },
    { x: 2.45, y: 6.65, r: 0.3, material: 'post', tag: 'bumper3', look: 'bumper' },
  ],
  flippers: [
    { side: 'left', x: 1.505, y: 1.6 },
    { side: 'right', x: mx(1.505), y: 1.6 },
  ],
  plunger: { x0: LANE_WALL + 0.02, x1: RIGHT - 0.02, restY: 0.95 },
  shooterLane: { laneX: LANE_WALL, laneTopY: 8.6 },
  ballStart: [(LANE_WALL + RIGHT) / 2, 0.95 + 0.135 + 0.002],
};

export { MIRROR_X };
