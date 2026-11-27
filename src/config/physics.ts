// All physics tuning lives here. Units: 1 unit = 1 decimetre (10 cm), seconds, radians.
// A real playfield is ~0.51 m x 1.07 m, so the table is ~5.2 x 10.6 units and the ball is to scale.

export const PHYSICS = {
  /** Fixed simulation rate. Each step is further sub-stepped by speed (see substepTravel). */
  hz: 240,
  /** Hard cap on sub-steps per fixed step. */
  maxSubsteps: 32,
  /** Max relative travel per sub-step as a fraction of the ball radius. Keeps fast balls from tunnelling. */
  substepTravel: 0.3,
  /** Playfield incline. Real machines run 6.5 to 7 degrees. */
  slopeDeg: 7,
  /** Gravity in units/s^2 (9.81 m/s^2). The playfield component is g * sin(slope). */
  g: 98.1,
  /** Real pinball: 27 mm diameter. */
  ballRadius: 0.135,
  /** Rolling resistance, units/s^2. */
  rollingDecel: 0.55,
  /** Safety clamp, units/s (7 m/s). */
  maxSpeed: 70,
  /** Impacts slower than this (normal component) are treated as resting contact: no bounce, no jitter. */
  restSpeed: 0.9,
  /** Ball-to-ball restitution (multiball). */
  ballBallRestitution: 0.9,
  /** Ball centre below this y has left the table. */
  drainY: -0.35,
} as const;

/** Surface materials: e = restitution, mu = impact friction (tangential loss proportional to the normal impulse). */
export const MATERIALS = {
  rail: { e: 0.42, mu: 0.08 },
  guide: { e: 0.38, mu: 0.1 },
  rubber: { e: 0.72, mu: 0.14 },
  post: { e: 0.6, mu: 0.12 },
  gate: { e: 0.2, mu: 0.05 },
} as const;
export type MaterialName = keyof typeof MATERIALS;

export const FLIPPER = {
  /** Pivot to tip-centre distance (~3 inch flipper). */
  length: 0.8,
  baseRadius: 0.13,
  tipRadius: 0.065,
  /** Left-flipper angles (the right flipper is mirrored). 0 = pointing toward the centre. */
  restDeg: -30,
  upDeg: 28,
  /** Solenoid stroke: rad/s^2 and rad/s. ~35 ms for the full stroke. */
  upAccel: 3200,
  upMaxOmega: 38,
  /** Return spring. */
  downAccel: 1800,
  downMaxOmega: 26,
  restitution: 0.55,
  friction: 0.12,
} as const;

export const PLUNGER = {
  /** How far the tip travels back at full pull (units). */
  pullTravel: 0.55,
  /** Seconds to reach full pull when holding the key. */
  pullTime: 0.9,
  /** Tip speed at full pull on release (units/s). */
  maxSpeed: 30,
  /** Pull used by a tap (auto-launch). */
  tapPull: 0.85,
  /** The tip overshoots its rest position on release (it compresses the end bumper), so even a ball that
   *  has not settled onto the tip is struck. */
  overtravel: 0.08,
  restitution: 0.1,
} as const;

export const NUDGE = {
  /** Velocity added to every ball, units/s. */
  side: 1.8,
  up: 2.2,
  /** Seconds before another nudge registers. */
  cooldown: 0.45,
} as const;
