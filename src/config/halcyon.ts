import {
  CABINET,
  LOWER_POSTS,
  LOWER_ROLLOVERS,
  LOWER_WALLS,
  MIRROR_X,
  LEFT,
  mx,
  rampBox,
  type DropBankDef,
  type LampDef,
  type PostDef,
  type RampDef,
  type TableDef,
  type WallDef,
} from './table.ts';

// "Halcyon Signal Station": the second machine, unlocked by defeating the Warden on Ravenmoor Signal.
// The Halcyon Signal Corps transmitter complex where the broadcast began. Same cabinet and lower third as
// Ravenmoor (as real machines from one maker share them); a new upper playfield built around four toys:
//
//   Radar Dish       a spinning disc in the centre that drags the ball sideways
//   Signal Magnet    an electromagnet under the transmitter that grabs and holds the ball (rules switch it)
//   Upper flipper    mid-left, fed by the Generator subway, aimed at the Array and the magnet
//   Generator scoop  sends the ball through a subway to the upper flipper
//
// Shot line (left to right): left orbit + spinner | Generator scoop | Antenna ramp | FUSE bank (Radar Dish
// behind) | Control Room saucer | right orbit. Upper: Array stand-ups, A-M-P top lanes, 2 capacitor bumpers.

const AMBER = 0xff9a30;
const TEAL = 0x30ffe0;
const RED = 0xff4030;
const GREEN = 0x80ff60;
const WHITE = 0xfff4e0;
const VIOLET = 0xc070ff;
const arrow = (id: string, x: number, y: number, angle: number, color = AMBER): LampDef => ({ id, x, y, r: 0.16, shape: 'arrow', color, angle });

const ANTENNA_RAMP: RampDef = {
  id: 'antenna',
  label: 'ANTENNA RAMP',
  mouth: { x: 1.6, y: 4.6, dirDeg: 100, width: 0.46, depth: 0.7 },
  // Up past the upper flipper, across the top over the transmitter, down the right side to the right inlane.
  path: [
    [1.6, 4.6, 0], [1.53, 5.05, 0.2], [1.47, 5.65, 0.42], [1.46, 6.4, 0.62], [1.6, 7.25, 0.78], [2.1, 7.95, 0.86],
    [2.9, 8.25, 0.9], [3.6, 8.3, 0.9], [4.2, 7.95, 0.86], [4.5, 7.2, 0.78], [4.55, 6.2, 0.66], [4.52, 5.3, 0.5],
    [4.45, 4.5, 0.34], [4.35, 4.0, 0.18], [4.26, 3.72, 0.05], [4.235, 3.6, 0],
  ],
  color: 0x9a40ff,
};

// FUSE bank angled (rising to the left) so a ball on its back rolls off the right end.
const FUSES: DropBankDef = { id: 'fuses', label: 'FUSE', count: 3, a: [2.0, 5.08], b: [2.6, 4.92], depth: 0.06 };

/** Back-left corner of the first FUSE target. */
function fuseBackLeft(): readonly [number, number] {
  const [ax, ay] = FUSES.a;
  const [bx, by] = FUSES.b;
  const l = Math.hypot(bx - ax, by - ay);
  // Behind the face line = the left-hand side walking from a to b.
  return [ax - ((by - ay) / l) * FUSES.depth, ay + ((bx - ax) / l) * FUSES.depth];
}

// Array: four stand-up targets on a line facing down-left, toward the upper flipper and the left flipper.
const ARRAY_A = [2.95, 8.25] as const;
const ARRAY_DIR = (-35 * Math.PI) / 180;
const ARRAY_W = 0.2;
const ARRAY_DEPTH = 0.05;
function arrayTargets(): WallDef[] {
  const ux = Math.cos(ARRAY_DIR);
  const uy = Math.sin(ARRAY_DIR);
  const bx = -uy * ARRAY_DEPTH; // behind = left-hand side of the face line
  const by = ux * ARRAY_DEPTH;
  return [0, 1, 2, 3].map((i) => {
    const x0 = ARRAY_A[0] + ux * ARRAY_W * i;
    const y0 = ARRAY_A[1] + uy * ARRAY_W * i;
    const x1 = x0 + ux * (ARRAY_W - 0.01);
    const y1 = y0 + uy * (ARRAY_W - 0.01);
    return {
      points: [[x0, y0], [x1, y1], [x1 + bx, y1 + by], [x0 + bx, y0 + by]],
      closed: true,
      material: 'post',
      switchId: `array${i}`,
      tag: `array${i}`,
      look: 'standup',
    } satisfies WallDef;
  });
}

const TOP_GUIDES = [1.3, 1.9, 2.5, 3.1];

export const HALCYON: TableDef = {
  id: 'halcyon',
  name: 'HALCYON SIGNAL STATION',
  width: CABINET.width,
  height: CABINET.height,
  walls: [
    ...LOWER_WALLS,
    { points: rampBox(ANTENNA_RAMP), material: 'guide', tag: 'rampBox', look: 'rampBox' },
    // Roof from the ramp box's back corner to the FUSE bank's back: seals the V-pocket between them.
    { points: [rampBox(ANTENNA_RAMP)[3], fuseBackLeft()], material: 'guide', look: 'guide' },
    ...arrayTargets(),
    ...TOP_GUIDES.map((x): WallDef => ({ points: [[x, 8.65], [x, 9.15]], material: 'guide', look: 'guide' })),
  ],
  posts: [
    ...LOWER_POSTS,
    // Capacitor pop bumpers.
    { x: 3.2, y: 6.55, r: 0.28, material: 'post', tag: 'cap1', kick: true, look: 'bumper' },
    { x: 3.75, y: 7.15, r: 0.28, material: 'post', tag: 'cap2', kick: true, look: 'bumper' },
    ...TOP_GUIDES.map((x): PostDef => ({ x, y: 8.65, r: 0.035, material: 'post', look: 'post' })),
  ],
  flippers: [...CABINET.flippers, { side: 'left', x: 0.78, y: 6.8 }],
  dropBanks: [FUSES],
  rollovers: [
    { id: 'laneA', x: 1.6, y: 8.9, r: 0.12 },
    { id: 'laneM', x: 2.2, y: 8.9, r: 0.12 },
    { id: 'laneP', x: 2.8, y: 8.9, r: 0.12 },
    { id: 'orbitL', x: 0.3, y: 7.7, r: 0.24 },
    { id: 'orbitR', x: 4.5, y: 6.9, r: 0.24 },
    ...LOWER_ROLLOVERS,
  ],
  spinners: [{ id: 'spinner', a: [LEFT, 6.0], b: [0.58, 6.0] }],
  holes: [
    {
      id: 'generator',
      label: 'GENERATOR',
      kind: 'scoop',
      x: 1.0,
      y: 4.95,
      ejectDeg: 90,
      ejectSpeed: 0,
      holdTime: 0.8,
      // Under the playfield to the upper flipper.
      subwayTo: { x: 0.66, y: 7.45, dirDeg: -55, speed: 2.2 },
    },
    { id: 'control', label: 'CONTROL ROOM', kind: 'saucer', x: 3.15, y: 4.85, ejectDeg: -113, ejectSpeed: 9, holdTime: 1.0 },
  ],
  kickbacks: [{ id: 'kickback', x: mx(0.235), y: 0.9, r: 0.16, dirDeg: 90 }],
  ramps: [ANTENNA_RAMP],
  captives: [],
  // ~1.4 turns a second, like real spinning discs; rules can speed it up.
  discs: [{ id: 'dish', x: 2.3, y: 6.25, r: 0.5, omega: 9 }],
  magnets: [{ id: 'transmitter', x: 2.6, y: 7.75, r: 0.42 }],
  lamps: [
    ...['A', 'M', 'P'].map((l, i): LampDef => ({ id: `lane${l}`, x: 1.6 + i * 0.6, y: 8.45, r: 0.11, shape: 'round', label: l, color: AMBER })),
    { id: 'outlaneL', x: 0.235, y: 2.5, r: 0.09, shape: 'round', color: TEAL },
    { id: 'inlaneL', x: 0.635, y: 2.55, r: 0.09, shape: 'round', color: TEAL },
    { id: 'inlaneR', x: mx(0.635), y: 2.55, r: 0.09, shape: 'round', color: TEAL },
    { id: 'outlaneR', x: mx(0.235), y: 2.5, r: 0.09, shape: 'round', color: TEAL },
    { id: 'kickback', x: mx(0.235), y: 1.35, r: 0.1, shape: 'round', label: 'K', color: RED },
    { id: 'shootAgain', x: MIRROR_X, y: 2.75, r: 0.13, shape: 'round', label: 'SA', color: RED },
    // Relay pylons (missions) and the four keypad digits (Array).
    ...[0, 1, 2].map((i): LampDef => ({ id: `pylon${i}`, x: MIRROR_X + (i - 1) * 0.42, y: 3.8, r: 0.14, shape: 'round', label: 'P', color: RED })),
    ...[0, 1, 2, 3].map((i): LampDef => ({ id: `digit${i}`, x: MIRROR_X + (i - 1.5) * 0.3, y: 3.32, r: 0.1, shape: 'round', label: '#', color: TEAL })),
    // Generator power level by the scoop; the magnet lamp under the transmitter.
    ...[0, 1, 2].map((i): LampDef => ({ id: `power${i}`, x: 0.8 + i * 0.2, y: 5.38, r: 0.07, shape: 'round', color: GREEN })),
    { id: 'magnet', x: 2.6, y: 7.75, r: 0.22, shape: 'round', label: 'M', color: VIOLET },
    // Shot arrows.
    arrow('arrowOrbitL', 0.36, 5.05, 100),
    arrow('arrowGenerator', 1.0, 4.58, 95, GREEN),
    arrow('arrowAntenna', 1.62, 4.25, 100, VIOLET),
    arrow('arrowFuse', 2.3, 4.6, 90, GREEN),
    arrow('arrowControl', 3.15, 4.45, 90, WHITE),
    arrow('arrowOrbitR', 4.45, 5.0, 85),
    arrow('arrowArray', 2.85, 7.8, 55, TEAL),
  ],
  plunger: CABINET.plunger,
  shooterLane: CABINET.shooterLane,
  ballStart: CABINET.ballStart,
};
