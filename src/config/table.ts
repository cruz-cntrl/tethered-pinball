import type { MaterialName } from './physics.ts';

// Table geometry as data: "Ravenmoor Signal". Coordinates are table units (decimetres), origin at the
// bottom-left of the playfield, +y runs up the table toward the backbox, z is height above the playfield.
// The lower playfield is mirrored about MIRROR_X, the centre line of the main playfield (the shooter lane sits
// outside it on the right).
//
// Shot map at the "shot line" (y ~ 4.5 to 5.8), left to right, each lined up with a flipper:
//   left orbit | Asylum ramp | zombie 5-bank (+ Cell Lock behind) | Supply Crate | Transmitter ramp |
//   relay 3-bank (+ Relay Beacon captive ball behind) | right orbit

export type Point = readonly [number, number];
export type Point3 = readonly [number, number, number];

export interface WallDef {
  /** Polyline (or polygon when closed). */
  points: readonly Point[];
  closed?: boolean;
  material: MaterialName;
  /** One-way walls only stop balls on their front side: the left-hand side walking from point to point. */
  oneWay?: boolean;
  /** Only play balls collide (captive balls pass): the bar across the captive ball's mouth. */
  playOnly?: boolean;
  /** Collision tag reported in hit events. */
  tag?: string;
  /** Slingshot kicking face. */
  kick?: boolean;
  /** Stand-up target switch: hits on this wall report a 'standup' event with this id. */
  switchId?: string;
  /** How the renderer draws it. */
  look: 'rail' | 'guide' | 'sling' | 'slingFace' | 'gate' | 'deflector' | 'rampBox' | 'standup' | 'none';
}

export interface PostDef {
  x: number;
  y: number;
  r: number;
  material: MaterialName;
  tag?: string;
  /** Pop bumper: kicks the ball away when touched. */
  kick?: boolean;
  look: 'post' | 'bumper';
}

export interface FlipperDef {
  side: 'left' | 'right';
  x: number;
  y: number;
}

/**
 * A row of drop targets standing side by side along the face line a -> b. The faces look toward the flippers
 * (the right-hand side walking from a to b); the targets extend `depth` behind the line.
 */
export interface DropBankDef {
  id: string;
  label: string;
  count: number;
  a: Point;
  b: Point;
  depth: number;
  /** Enclosed area behind the bank (if any): the bank will not reset while a ball is inside it. */
  behind?: readonly Point[];
}

/** Rollover switch: fires when a ball centre enters the circle. */
export interface RolloverDef {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface SpinnerDef {
  id: string;
  a: Point;
  b: Point;
}

/** Saucer (shallow cup) or scoop: catches a slow ball, holds it, kicks it out. */
export interface HoleDef {
  id: string;
  label: string;
  kind: 'saucer' | 'scoop';
  x: number;
  y: number;
  ejectDeg: number;
  ejectSpeed: number;
  holdTime: number;
  /** Subway: the ball travels under the playfield and is kicked out here instead. */
  subwayTo?: { x: number; y: number; dirDeg: number; speed: number };
}

/** A spinning disc set into the playfield: its moving surface drags the ball through friction. */
export interface DiscDef {
  id: string;
  x: number;
  y: number;
  r: number;
  /** Default spin, rad/s (counter-clockwise positive). Rules may change it. */
  omega: number;
}

/** An electromagnet under the playfield; rules switch it on to grab and hold a ball. */
export interface MagnetDef {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface KickbackDef {
  id: string;
  x: number;
  y: number;
  r: number;
  dirDeg: number;
}

/**
 * A ramp: a mouth on the playfield, then a 3D track (x, y, z) the ball rides until it drops back onto the
 * playfield at the last point. The mouth gets an entrance box (side walls + back) on the playfield, as deep as
 * it takes the track to rise high enough for a ball to roll underneath.
 */
export interface RampDef {
  id: string;
  label: string;
  mouth: { x: number; y: number; dirDeg: number; width: number; depth: number };
  path: readonly Point3[];
  color: number;
}

/** A ball permanently confined to a channel; the play ball hits it through a narrow mouth. */
export interface CaptiveDef {
  id: string;
  label: string;
  x: number;
  /** Resting position of the captive ball's centre. */
  restY: number;
  /** Target switch at the far end of the channel. */
  targetY: number;
}

/** An insert light under the playfield. The rules set each lamp off / on / blinking by id. */
export interface LampDef {
  id: string;
  x: number;
  y: number;
  /** Radius (round) or half-length (arrow). */
  r: number;
  shape: 'round' | 'arrow';
  label?: string;
  color: number;
  /** Arrow direction in degrees (0 = +x). */
  angle?: number;
}

export interface TableDef {
  id: string;
  name: string;
  width: number;
  height: number;
  walls: WallDef[];
  posts: PostDef[];
  flippers: FlipperDef[];
  dropBanks: DropBankDef[];
  rollovers: RolloverDef[];
  spinners: SpinnerDef[];
  holes: HoleDef[];
  kickbacks: KickbackDef[];
  ramps: RampDef[];
  captives: CaptiveDef[];
  discs?: DiscDef[];
  magnets?: MagnetDef[];
  lamps: LampDef[];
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

/** Entrance box of a ramp: side walls and back wall behind the mouth line (the mouth itself stays open). */
export function rampBox(r: RampDef): Point[] {
  const { x, y, dirDeg, width, depth } = r.mouth;
  const a = (dirDeg * Math.PI) / 180;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const qx = dy; // right-hand perpendicular
  const qy = -dx;
  const h = width / 2;
  const L: Point = [x - qx * h, y - qy * h];
  const R: Point = [x + qx * h, y + qy * h];
  // The back is peaked so a ball coming down from above slides off instead of resting on it.
  const peak = depth + h * 1.2;
  return [L, [L[0] + dx * depth, L[1] + dy * depth], [x + dx * peak, y + dy * peak], [R[0] + dx * depth, R[1] + dy * depth], R];
}

// ---------------------------------------------------------------------------------------------------------
// Lower playfield, left side (mirrored for the right).

// The inlane guide runs at the flipper's rest slope and clears the flipper's base circle by ~0.01, so a ball
// rolls from the guide straight onto the flipper (no dead notch at the pivot).
const INLANE_GUIDE: Point[] = [[0.42, 3.35], [0.42, 2.3615], [1.47, 1.7795]];
// Slingshot: lower edge parallel to the guide (0.37-unit inlane for the 0.27 ball). Face = kicking hypotenuse.
const SLING_FACE: Point[] = [[0.85, 3.2], [1.3, 2.304]];
const SLING_BODY: Point[] = [[1.3, 2.304], [0.85, 2.553], [0.85, 3.2]];
// Orbit exit curve: a ball coming down the side wall is turned toward the flippers instead of the outlane.
// Its 45-degree underside sits above the divider post, so a kickback shot up the outlane is turned right over it.
const ORBIT_CURVE: Point[] = [[LEFT, 4.85], [0.15, 4.55], [0.3, 4.33], [0.45, 4.2], [LEFT, 3.8]];

// ---------------------------------------------------------------------------------------------------------
// Ramps

const ASYLUM_RAMP: RampDef = {
  id: 'asylum',
  label: 'ASYLUM RAMP',
  mouth: { x: 0.87, y: 4.55, dirDeg: 90, width: 0.5, depth: 0.75 },
  // Up the ward stairwell, hairpin at the top, back down the left side into the left inlane.
  path: [
    [0.87, 4.55, 0], [0.87, 5.0, 0.2], [0.87, 5.6, 0.42], [0.9, 6.4, 0.62], [1.0, 7.1, 0.75], [0.85, 7.6, 0.82],
    [0.55, 7.75, 0.82], [0.33, 7.4, 0.78], [0.3, 6.5, 0.68], [0.3, 5.5, 0.52], [0.35, 4.7, 0.36], [0.5, 4.05, 0.18],
    [0.61, 3.72, 0.05], [0.635, 3.6, 0],
  ],
  color: 0xb0281c,
};

const TRANSMITTER_RAMP: RampDef = {
  id: 'transmitter',
  label: 'TRANSMITTER RAMP',
  mouth: { x: 3.0, y: 4.55, dirDeg: 90, width: 0.5, depth: 0.75 },
  // Up the antenna catwalk, over the Relay Beacon, back down the right side into the right inlane.
  path: [
    [3.0, 4.55, 0], [3.0, 5.0, 0.2], [3.02, 5.6, 0.42], [3.08, 6.4, 0.62], [3.25, 7.15, 0.75], [3.65, 7.5, 0.8],
    [4.15, 7.45, 0.8], [4.5, 7.0, 0.76], [4.55, 6.2, 0.66], [4.52, 5.3, 0.5], [4.45, 4.5, 0.34], [4.35, 4.0, 0.18],
    [4.26, 3.72, 0.05], [4.235, 3.6, 0],
  ],
  color: 0x1a8c80,
};

// ---------------------------------------------------------------------------------------------------------
// Shot line

// The zombie bank is angled (rising to the left) so a ball landing on its back from above rolls off the right end.
const ZOMBIES: DropBankDef = { id: 'zombies', label: 'TETHERED', count: 5, a: [1.2, 5.1], b: [2.2, 4.9], depth: 0.06 };
// The relay bank's back is the enclosed captive funnel, so it can be level.
// The Relay Beacon sits right behind the relays: knock the middle relay down to expose it.
const RELAYS: DropBankDef = { id: 'relays', label: 'CHIP RELAY', count: 3, a: [3.33, 4.95], b: [3.87, 4.95], depth: 0.06 };
const CAPTIVE_X = 3.6;
const CAPTIVE_HALF = 0.16; // channel inner half-width: 0.32 for the 0.27 ball
const CAPTIVE_MOUTH_Y = RELAYS.a[1] + RELAYS.depth + 0.02;
const CAPTIVE_TOP_Y = 6.3;
const CAPTIVE_POST_R = 0.05;
const TOP_GUIDES = [1.45, 2.0, 2.55, 3.1, 3.65];

const AMBER = 0xff9a30;
const TEAL = 0x30ffe0;
const RED = 0xff4030;
const GREEN = 0x80ff60;
const WHITE = 0xfff4e0;
const arrow = (id: string, x: number, y: number, angle: number, color = AMBER): LampDef => ({ id, x, y, r: 0.16, shape: 'arrow', color, angle });

/**
 * The lower playfield and cabinet shared by every machine (as real machines from one maker share their lower
 * third): rails and arch, shooter lane and gate, inlane guides, slingshots, orbit exit curves.
 */
export const LOWER_WALLS: WallDef[] = [
    // Outer cabinet rails: left wall, the top arch, right wall.
    {
      points: [[LEFT, 0], [LEFT, 8.2], ...ellipseArc(2.6, 8.2, 2.55, 2.2, Math.PI, 0, 48).slice(1), [RIGHT, 0.3]],
      material: 'rail',
      look: 'rail',
    },
    // Shooter lane: inner wall and the floor behind the plunger.
    { points: [[LANE_WALL, 0.3], [LANE_WALL, 8.5]], material: 'rail', look: 'rail' },
    { points: [[LANE_WALL, 0.3], [RIGHT, 0.3]], material: 'rail', look: 'rail' },
    // One-way gate at the top of the shooter lane: lets the ball out, stops it falling back in. Angled so a ball
    // landing on it rolls off onto the playfield.
    { points: [[LANE_WALL, 8.5], [RIGHT, 8.75]], material: 'gate', oneWay: true, tag: 'laneGate', look: 'gate' },

    // Inlane/outlane guides feeding the flippers.
    { points: INLANE_GUIDE, material: 'guide', look: 'guide' },
    { points: mirror(INLANE_GUIDE), material: 'guide', look: 'guide' },

    // Slingshots: rubber body plus a kicking face.
    { points: SLING_BODY, material: 'rubber', tag: 'slingBodyL', look: 'sling' },
    { points: SLING_FACE, material: 'rubber', tag: 'slingL', kick: true, look: 'slingFace' },
    { points: mirror(SLING_BODY), material: 'rubber', tag: 'slingBodyR', look: 'sling' },
    { points: mirror(SLING_FACE), material: 'rubber', tag: 'slingR', kick: true, look: 'slingFace' },

    // Orbit exit curves at the foot of each side wall.
    { points: ORBIT_CURVE, closed: true, material: 'rail', tag: 'orbitCurveL', look: 'deflector' },
    { points: mirror(ORBIT_CURVE), closed: true, material: 'rail', tag: 'orbitCurveR', look: 'deflector' },
];

/** Inlane/outlane divider caps. */
export const LOWER_POSTS: PostDef[] = [
  { x: 0.42, y: 3.35, r: 0.06, material: 'post', look: 'post' },
  { x: 2 * MIRROR_X - 0.42, y: 3.35, r: 0.06, material: 'post', look: 'post' },
];

/** Inlane and outlane switches. */
export const LOWER_ROLLOVERS: RolloverDef[] = [
  { id: 'outlaneL', x: 0.235, y: 2.75, r: 0.12 },
  { id: 'inlaneL', x: 0.635, y: 2.75, r: 0.12 },
  { id: 'inlaneR', x: 2 * MIRROR_X - 0.635, y: 2.75, r: 0.12 },
  { id: 'outlaneR', x: 2 * MIRROR_X - 0.235, y: 2.75, r: 0.12 },
];

export const CABINET = {
  width: W,
  height: H,
  flippers: [
    { side: 'left', x: 1.505, y: 1.6 },
    { side: 'right', x: 2 * MIRROR_X - 1.505, y: 1.6 },
  ] as FlipperDef[],
  plunger: { x0: LANE_WALL + 0.02, x1: RIGHT - 0.02, restY: 0.95 },
  shooterLane: { laneX: LANE_WALL, laneTopY: 8.5 },
  ballStart: [(LANE_WALL + RIGHT) / 2, 0.95 + 0.135 + 0.002] as Point,
};

export const TABLE: TableDef = {
  id: 'ravenmoor',
  name: 'RAVENMOOR SIGNAL',
  width: W,
  height: H,
  walls: [
    ...LOWER_WALLS,

    // Ramp entrance boxes.
    { points: rampBox(ASYLUM_RAMP), material: 'guide', tag: 'rampBox', look: 'rampBox' },
    { points: rampBox(TRANSMITTER_RAMP), material: 'guide', tag: 'rampBox', look: 'rampBox' },
    // Roof from the Transmitter ramp's peak up to the captive channel: seals the space between them, and rises
    // toward the channel so a ball landing on it rolls back off the ramp side.
    { points: [rampBox(TRANSMITTER_RAMP)[2], [CAPTIVE_X - CAPTIVE_HALF, CAPTIVE_MOUTH_Y + 0.75]], material: 'guide', look: 'guide' },
    // Close the slivers between the ramp boxes and the drop banks.
    { points: [[1.12, ZOMBIES.a[1]], ZOMBIES.a], material: 'guide', look: 'guide' },
    { points: [[3.25, RELAYS.a[1] + 0.03], [RELAYS.a[0], RELAYS.a[1] + 0.03]], material: 'guide', look: 'guide' },

    // Relay Beacon: captive channel directly behind the relay bank.
    // Bar across the captive mouth: play balls cannot squeeze between the mouth posts; the captive ball
    // still protrudes past it to be hit.
    { points: [[CAPTIVE_X - CAPTIVE_HALF, CAPTIVE_MOUTH_Y], [CAPTIVE_X + CAPTIVE_HALF, CAPTIVE_MOUTH_Y]], material: 'post', playOnly: true, look: 'none' },
    {
      // Peaked top so nothing can rest on it.
      points: [
        [CAPTIVE_X - CAPTIVE_HALF, CAPTIVE_MOUTH_Y],
        [CAPTIVE_X - CAPTIVE_HALF, CAPTIVE_TOP_Y],
        [CAPTIVE_X, CAPTIVE_TOP_Y + 0.22],
        [CAPTIVE_X + CAPTIVE_HALF, CAPTIVE_TOP_Y],
        [CAPTIVE_X + CAPTIVE_HALF, CAPTIVE_MOUTH_Y],
      ],
      material: 'guide',
      tag: 'captiveChannel',
      look: 'guide',
    },

    // Top lane guides (C-H-I-P lanes between them).
    ...TOP_GUIDES.map((x): WallDef => ({ points: [[x, 8.6], [x, 9.1]], material: 'guide', look: 'guide' })),
  ],
  posts: [
    // Inlane/outlane divider caps.
    { x: 0.42, y: 3.35, r: 0.06, material: 'post', look: 'post' },
    { x: mx(0.42), y: 3.35, r: 0.06, material: 'post', look: 'post' },
    // Tesla-coil pop bumpers.
    { x: 1.85, y: 7.2, r: 0.3, material: 'post', tag: 'bumper1', kick: true, look: 'bumper' },
    { x: 2.8, y: 7.4, r: 0.3, material: 'post', tag: 'bumper2', kick: true, look: 'bumper' },
    { x: 2.4, y: 6.45, r: 0.3, material: 'post', tag: 'bumper3', kick: true, look: 'bumper' },
    // Captive mouth posts: 0.22 apart, narrower than the ball, so the captive ball stays in.
    { x: CAPTIVE_X - CAPTIVE_HALF, y: CAPTIVE_MOUTH_Y, r: CAPTIVE_POST_R, material: 'post', look: 'post' },
    { x: CAPTIVE_X + CAPTIVE_HALF, y: CAPTIVE_MOUTH_Y, r: CAPTIVE_POST_R, material: 'post', look: 'post' },
    // Lane guide tips.
    ...TOP_GUIDES.map((x): PostDef => ({ x, y: 8.6, r: 0.035, material: 'post', look: 'post' })),
  ],
  flippers: [
    { side: 'left', x: 1.505, y: 1.6 },
    { side: 'right', x: mx(1.505), y: 1.6 },
  ],
  dropBanks: [ZOMBIES, RELAYS],
  rollovers: [
    // Top lanes C-H-I-P (skill shot, bonus multiplier).
    { id: 'laneC', x: 1.725, y: 8.85, r: 0.12 },
    { id: 'laneH', x: 2.275, y: 8.85, r: 0.12 },
    { id: 'laneI', x: 2.825, y: 8.85, r: 0.12 },
    { id: 'laneP', x: 3.375, y: 8.85, r: 0.12 },
    // Orbit switches (direction tells a loop from a drop-back).
    { id: 'orbitL', x: 0.32, y: 6.9, r: 0.24 },
    { id: 'orbitR', x: 4.55, y: 6.9, r: 0.24 },
    // Inlanes and outlanes.
    { id: 'outlaneL', x: 0.235, y: 2.75, r: 0.12 },
    { id: 'inlaneL', x: 0.635, y: 2.75, r: 0.12 },
    { id: 'inlaneR', x: mx(0.635), y: 2.75, r: 0.12 },
    { id: 'outlaneR', x: mx(0.235), y: 2.75, r: 0.12 },
  ],
  spinners: [{ id: 'spinner', a: [LEFT, 6.0], b: [0.58, 6.0] }],
  holes: [
    { id: 'crate', label: 'SUPPLY CRATE', kind: 'saucer', x: 2.5, y: 4.7, ejectDeg: -102, ejectSpeed: 9, holdTime: 1.0 },
    // Cell Lock sits behind the zombie bank and kicks up into the Tesla bumpers.
    { id: 'lock', label: 'CELL LOCK', kind: 'scoop', x: 1.7, y: 5.45, ejectDeg: 70, ejectSpeed: 10, holdTime: 1.0 },
  ],
  kickbacks: [{ id: 'kickback', x: 0.235, y: 0.9, r: 0.16, dirDeg: 90 }],
  ramps: [ASYLUM_RAMP, TRANSMITTER_RAMP],
  captives: [
    {
      id: 'beacon',
      label: 'RELAY BEACON',
      x: CAPTIVE_X,
      restY: CAPTIVE_MOUTH_Y + Math.sqrt((0.135 + CAPTIVE_POST_R) ** 2 - CAPTIVE_HALF ** 2),
      targetY: CAPTIVE_TOP_Y - 0.2,
    },
  ],
  lamps: [
    // Top lanes (skill shot, C-H-I-P), inlanes / outlanes, kickback.
    ...['C', 'H', 'I', 'P'].map((l, i): LampDef => ({ id: `lane${l}`, x: 1.725 + i * 0.55, y: 8.62, r: 0.11, shape: 'round', label: l, color: AMBER })),
    { id: 'outlaneL', x: 0.235, y: 2.5, r: 0.09, shape: 'round', color: TEAL },
    { id: 'inlaneL', x: 0.635, y: 2.55, r: 0.09, shape: 'round', color: TEAL },
    { id: 'inlaneR', x: mx(0.635), y: 2.55, r: 0.09, shape: 'round', color: TEAL },
    { id: 'outlaneR', x: mx(0.235), y: 2.5, r: 0.09, shape: 'round', color: TEAL },
    { id: 'kickback', x: 0.235, y: 1.35, r: 0.1, shape: 'round', label: 'K', color: RED },
    // S-I-G-N-A-L above the flippers, mission lamps under it.
    ...['S', 'I', 'G', 'N', 'A', 'L'].map((l, i): LampDef => ({ id: `signal${i}`, x: MIRROR_X + (i - 2.5) * 0.32, y: 3.75, r: 0.13, shape: 'round', label: l, color: AMBER })),
    ...[1, 2, 3, 4, 5].map((n, i): LampDef => ({ id: `mission${i}`, x: MIRROR_X + (i - 2) * 0.3, y: 3.3, r: 0.1, shape: 'round', label: String(n), color: GREEN })),
    { id: 'shootAgain', x: MIRROR_X, y: 2.75, r: 0.13, shape: 'round', label: 'SA', color: RED },
    // Cell Lock lamps behind the zombie bank.
    ...[0, 1, 2].map((i): LampDef => ({ id: `lock${i}`, x: 1.45 + i * 0.25, y: 5.85, r: 0.08, shape: 'round', color: TEAL })),
    // Shot arrows in front of each major shot.
    arrow('arrowOrbitL', 0.36, 5.05, 100),
    arrow('arrowAsylum', 0.87, 4.25, 90, RED),
    arrow('arrowZombies', 1.7, 4.62, 90, GREEN),
    arrow('arrowCrate', 2.5, 4.3, 90, WHITE),
    arrow('arrowTransmitter', 3.0, 4.25, 90, TEAL),
    arrow('arrowBeacon', 3.6, 4.62, 90, TEAL),
    arrow('arrowOrbitR', 4.3, 5.05, 80),
  ],
  plunger: { x0: LANE_WALL + 0.02, x1: RIGHT - 0.02, restY: 0.95 },
  shooterLane: { laneX: LANE_WALL, laneTopY: 8.5 },
  ballStart: [(LANE_WALL + RIGHT) / 2, 0.95 + 0.135 + 0.002],
};

export { MIRROR_X, LEFT, RIGHT, LANE_WALL, mx, mirror, ellipseArc };
