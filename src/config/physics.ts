// All physics tuning lives here. Units: 1 unit = 1 decimetre (10 cm), seconds, radians; ball mass = 1.
// A real playfield is ~0.51 m x 1.07 m, so the table is ~5.2 x 10.6 units and the ball is to scale.
//
// Two profiles share one physical model (rolling, spinning ball; flipper with real inertia; rubber that
// deadens at speed) and differ only in these numbers:
//   sim    - measured real-machine values. Default.
//   arcade - steeper, grippier, livelier, stiffer flippers: more forgiving.
// Select with ?physics=arcade|sim (the game also toggles it with F or a tap on the DMD).

export interface Material {
  /** Restitution at low impact speed. */
  e: number;
  /** Rubber deadening: effective e = e / (1 + falloff * impactSpeed). 0 = constant. */
  falloff: number;
  /** Coulomb friction between ball and surface (drives spin on impact). */
  mu: number;
}

export const PHYSICS = {
  /** Fixed simulation rate. Each step is further sub-stepped by speed (see substepTravel). */
  hz: 240,
  /** Hard cap on sub-steps per fixed step. */
  maxSubsteps: 32,
  /** Max relative travel per sub-step as a fraction of the ball radius. Keeps fast balls from tunnelling. */
  substepTravel: 0.3,
  /** Playfield incline. Real machines run 6 to 7 degrees. */
  slopeDeg: 6.5,
  /** Gravity in units/s^2 (9.81 m/s^2). */
  g: 98.1,
  /** Real pinball: 27 mm diameter. */
  ballRadius: 0.135,
  /** Ball-playfield sliding friction. Decides how quickly a skidding ball starts to roll. */
  playfieldFriction: 0.15,
  /** Rolling resistance, units/s^2. */
  rollingDecel: 0.25,
  /** Decay rate of spin about the vertical axis, 1/s. */
  spinDecay: 0.8,
  /** Safety clamp, units/s (7 m/s). */
  maxSpeed: 70,
  /** Impacts slower than this (normal component) are treated as resting contact: no bounce, no jitter. */
  restSpeed: 0.9,
  /** Ball-to-ball restitution (multiball). */
  ballBallRestitution: 0.9,
  /** Ball centre below this y has left the table. */
  drainY: -0.35,
};

export const MATERIALS = {
  rail: { e: 0.5, falloff: 0.02, mu: 0.15 },
  guide: { e: 0.45, falloff: 0.02, mu: 0.15 },
  rubber: { e: 0.85, falloff: 0.035, mu: 0.35 },
  post: { e: 0.8, falloff: 0.03, mu: 0.3 },
  gate: { e: 0.2, falloff: 0, mu: 0.05 },
  /** Drop targets: they swing back as they fall, so they return little energy. */
  target: { e: 0.35, falloff: 0.02, mu: 0.2 },
} satisfies Record<string, Material>;
export type MaterialName = keyof typeof MATERIALS;

export const FLIPPER = {
  /** Pivot to tip-centre distance (~3 inch flipper). */
  length: 0.8,
  baseRadius: 0.13,
  tipRadius: 0.065,
  /** Left-flipper angles (the right flipper is mirrored). 0 = pointing toward the centre. */
  restDeg: -30,
  upDeg: 28,
  /** Coil drive: rad/s^2 and the speed it tops out at (back-EMF). ~35 ms for the full stroke.
   *  Reduced 15% from launch tuning after playtesting (owner: shots felt too powerful). */
  upAccel: 4250,
  upMaxOmega: 40.8,
  /** At the top of the stroke the end-of-stroke (EOS) switch cuts to the weak hold coil, so a hard shot can knock
   *  a raised flipper down. If it is pushed more than eosReengageDeg below the stop, full power returns. */
  holdAccel: 700,
  eosReengageDeg: 6,
  /** Return spring. */
  downAccel: 2000,
  downMaxOmega: 30,
  /** Moment of inertia about the pivot (ball mass x units^2). Effective mass at the tip = inertia / 0.64. */
  inertia: 2.0,
  /** Bounce off the rest stop. */
  restBounce: 0.2,
  rubber: { e: 0.8, falloff: 0.04, mu: 0.35 } as Material,
};

export const PLUNGER = {
  /** How far the tip travels back at full pull (units). */
  pullTravel: 0.55,
  /** Seconds to reach full pull when holding the key. */
  pullTime: 0.9,
  /** Tip speed at full pull on release (units/s). */
  maxSpeed: 40,
  /** Pull used by a tap (auto-launch). */
  tapPull: 0.85,
  /** The tip overshoots its rest position on release (it compresses the end bumper), so even a ball that
   *  has not settled onto the tip is struck. */
  overtravel: 0.08,
  restitution: 0.1,
};

export const NUDGE = {
  /** Velocity added to every ball, units/s. */
  side: 1.8,
  up: 2.2,
  /** Seconds before another nudge registers. */
  cooldown: 0.45,
};

/** Active playfield elements (Phase 2). Speeds in units/s (10 u/s = 1 m/s). */
export const ELEMENTS = {
  /** Pop bumper: speed added along the contact normal when the skirt switch closes. */
  bumperKick: 22,
  bumperMin: 0.3,
  /** Slingshot: speed added off the kicking face. */
  slingKick: 18,
  slingMin: 1.2,
  /** Slowest front hit that knocks a drop target down. */
  dropMin: 1.0,
  /** Saucer / scoop: the ball centre must pass within captureRadius, slower than captureSpeed. */
  holeCaptureRadius: 0.11,
  holeCaptureSpeed: 24,
  /** Kickback in the left outlane. */
  kickbackSpeed: 30,
  /** Ramps: extra rolling loss on plastic/wire, entry acceptance cone, speed kept when dropping back to the
   *  playfield, and the bounce off the entrance lip when a shot is too far off-line. */
  rampDrag: 1.2,
  rampAcceptDeg: 50,
  rampExitKeep: 0.9,
  rampRejectBounce: 0.4,
  /** Spinner: radians per unit of crossing speed, friction (1/s), share of ball speed kept passing it. */
  spinnerGain: 5,
  spinnerFriction: 1.4,
  spinnerKeep: 0.97,
  /** Ball search: a free ball that has not moved for this long (away from the flippers and plunger) makes the
   *  machine fire its coils, as real machines do. */
  ballSearchAfter: 3,
  /** Magnet: pull toward the centre (units/s^2 at the rim, rising inward) and damping while held (1/s). */
  magnetPull: 60,
  magnetDamping: 12,
  /** Stand-up targets: slowest hit that registers. */
  standupMin: 0.8,
};

// ---------------------------------------------------------------------------------------------------------
// Profiles

export type ProfileName = 'sim' | 'arcade';
export const PROFILE_LABEL: Record<ProfileName, string> = { sim: 'SIMULATION', arcade: 'ARCADE' };

interface Profile {
  physics: Partial<typeof PHYSICS>;
  materials: Record<MaterialName, Material>;
  flipper: Partial<typeof FLIPPER>;
  plunger: Partial<typeof PLUNGER>;
  elements: Partial<typeof ELEMENTS>;
}

const PROFILES: Record<ProfileName, Profile> = {
  sim: {
    physics: { slopeDeg: 6.5, playfieldFriction: 0.15, rollingDecel: 0.25 },
    materials: {
      rail: { e: 0.5, falloff: 0.02, mu: 0.15 },
      guide: { e: 0.45, falloff: 0.02, mu: 0.15 },
      rubber: { e: 0.85, falloff: 0.035, mu: 0.35 },
      post: { e: 0.8, falloff: 0.03, mu: 0.3 },
      gate: { e: 0.2, falloff: 0, mu: 0.05 },
      target: { e: 0.35, falloff: 0.02, mu: 0.2 },
    },
    elements: { bumperKick: 22, slingKick: 18, slingMin: 1.2, holeCaptureSpeed: 24, rampDrag: 1.2 },
    flipper: { upAccel: 4250, upMaxOmega: 40.8, holdAccel: 700, inertia: 2.0, restBounce: 0.2, rubber: { e: 0.8, falloff: 0.04, mu: 0.35 } },
    plunger: { maxSpeed: 40 },
  },
  arcade: {
    physics: { slopeDeg: 7.5, playfieldFriction: 0.2, rollingDecel: 0.4 },
    materials: {
      rail: { e: 0.42, falloff: 0, mu: 0.08 },
      guide: { e: 0.38, falloff: 0, mu: 0.1 },
      rubber: { e: 0.72, falloff: 0.01, mu: 0.14 },
      post: { e: 0.6, falloff: 0.01, mu: 0.12 },
      gate: { e: 0.2, falloff: 0, mu: 0.05 },
      target: { e: 0.3, falloff: 0, mu: 0.1 },
    },
    elements: { bumperKick: 26, slingKick: 18, slingMin: 2.0, holeCaptureSpeed: 28, rampDrag: 0.8 },
    flipper: { upAccel: 3400, upMaxOmega: 35.7, holdAccel: 2500, inertia: 6.0, restBounce: 0, rubber: { e: 0.55, falloff: 0, mu: 0.12 } },
    plunger: { maxSpeed: 36 },
  },
};

export let activeProfile: ProfileName = 'sim';

/** Switch every tuning table to a profile. Call before constructing a World. */
export function applyProfile(name: ProfileName): void {
  const p = PROFILES[name];
  Object.assign(PHYSICS, p.physics);
  for (const k of Object.keys(p.materials) as MaterialName[]) Object.assign(MATERIALS[k], p.materials[k]);
  Object.assign(FLIPPER, p.flipper);
  Object.assign(PLUNGER, p.plunger);
  Object.assign(ELEMENTS, p.elements);
  activeProfile = name;
}

export function isProfileName(s: string | null): s is ProfileName {
  return s === 'sim' || s === 'arcade';
}
