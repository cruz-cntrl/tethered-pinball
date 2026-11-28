# TETHERED PINBALL — design spec

**Pitch:** A spin-off pinball table set in the TETHERED universe. 1944: Project TETHER's neural-control
broadcast has corrupted, and the Tethered are rising. You are the last Halcyon technician at Ravenmoor,
working a requisitioned Signal Corps pinball machine. Every ball is a recovered control chip. Cut the signal.

Platform: **iPhone Safari portrait** + desktop browsers. Hosted on **GitHub Pages**.
Stack: **Vite + TypeScript + three.js**. Everything (geometry, textures, DMD art, sound) is **procedural**.
No downloaded art or audio files.

## Interview decisions (locked)

| Area | Decision |
|---|---|
| Theme | TETHERED spin-off: dark-industrial 1944 horror, Halcyon propaganda, glowing chips |
| Visuals | Polished 3D (three.js): tilted table camera, bloom, metal and glass materials |
| Platform | iPhone portrait + desktop |
| Playfield | Bumpers, slingshots, ramps, orbits, drop targets, spinners, captive ball, kickout saucer |
| Modes | Story missions → wizard mode, multiball, ball save + extra balls, combos + multipliers |
| Display | Animated orange dot-matrix display (DMD) above the table |
| Physics | **Simulation** (real-machine values, default) with an **Arcade** profile (forgiving); rolling, spinning ball; flipper inertia; nudge + tilt |
| Audio | **SFX only**, procedural, mixed for phone speakers. No music |
| Replay | Local top-10 high scores with initials, attract mode + first-play tutorial |
| Hosting | GitHub Pages via GitHub Actions |

## Table: "Ravenmoor Signal"

```
 ┌───────────────────────────────────────┐
 │        C   H   I   P   (top lanes)      │  ← skill shot / bonus multiplier
 │  ╭───╮    ◉   ◉                ╭───╮   │  ← Tesla-coil pop bumpers
 │  │ A │       ◉          ┌──┐  │ T │   │     Asylum (red) and Transmitter (teal)
 │  │ S │ (spinner)        │MT│  │ X │   │     ramps loop back to their own inlane
 │ orbit│   ◎ lock         │◍ │  │   │orbit│  MT = Mother Transmitter captive ball
 │  │ ▼ │ ▮▮▮▮▮  ◎crate  ▼ ▮▮▮ │   │   │P│  ▮ = drop targets (5 zombies, 3 relays)
 │   ╲ ◣ sling            sling ◢ ╱      │L│
 │  out│in  ╲ flipper  flipper ╱  in│out │ │
 └───────────────────────────────────────┘
```

| Element | TETHERED flavour | Function |
|---|---|---|
| 3 pop bumpers | Tesla coils, flash on hit | Kick the ball away (2.2 m/s) |
| 2 slingshots | Riveted steel kickers, white rubber | Kick when the rubber between the posts is struck |
| Top lanes C-H-I-P | Chip socket rollovers | Skill shot on plunge; complete set = bonus multiplier (Phase 4) |
| Left orbit + spinner | Ventilation duct | Loops round the arch; the spinner counts revolutions |
| Right orbit | Corridor loop | Loops round the arch the other way |
| Asylum Ramp (left) | Ward stairwell hairpin | Climbs, hairpins, returns to the left inlane |
| Transmitter Ramp (right) | Antenna catwalk | Climbs over the Mother Transmitter, returns to the right inlane |
| 5-bank drop targets | Tethered zombie silhouettes | Angled bank; clearing it exposes the Cell Lock |
| 3-bank drop targets | Chip relays | The middle relay guards the Mother Transmitter |
| Captive ball | The Mother Transmitter | Hit it up its channel to the target switch |
| Saucer | Supply Crate | Catches a ball, holds it, kicks it to the left flipper; starts missions (Phase 4) |
| Scoop | Cell Lock | Behind the zombies; holds the ball, kicks it up into the bumpers; locks (Phase 4) |
| Inlanes / outlanes | Halcyon rollovers | Lane switches; left outlane kickback |
| Kickback | Rescue piston | Fires an outlane ball back into play when armed |

## Rules

- **Skill shot:** plunge into the lit (cycling) C-H-I-P lane for 500k. Flippers change lanes; C-H-I-P = bonus X up to 6X.
- **Missions** (lit by spelling SIGNAL with ramps and orbits, then started at the Supply Crate):
  1. *Hold the Barricade:* clear the drop targets twice in 30 s.
  2. *Hound Round:* red table lighting; hit orbits and spinner, every hit adds a hound kill.
  3. *Power Restoration:* hit both ramps 3× to restore power (the table lights up section by section).
  4. *Dead Air:* hit the Relay Beacon → saucer → Relay Beacon, dialling the frequency on the DMD.
  5. *Rewirer:* hit 4 different shots in a combo chain within 20 s.
- **Wizard mode, The Warden:** after all 5 missions. 2-ball fight, 150 health on a DMD bar; every major shot deals
  damage. Defeating him awards "SIGNAL CUT" (25M) and **unlocks Halcyon Signal Station** (saved on the device).
- **Campaign:** completed missions are saved on the device between games until the Warden is beaten (the
  machine-select card shows "MISSIONS n/5"). Halcyon saves pylons and keypad digits the same way.
- **Chip Storm multiball:** 3 locks → 3 balls. Ramps = Jackpot (escalating), captive ball = Super Jackpot.
- **Ball save:** 10 s from the first switch of each ball. Multiball adds its own save. Kickback relit by all 4 inlane/outlane lanes.
- **Extra balls:** at the 2nd mission complete and the first Chip Storm Super Jackpot. One at a time, max 1 banked.
- **Combos:** consecutive major shots within 3 s. Playfield multiplier 2×–5× (lit by combos, 30 s timer).
- **End-of-ball bonus:** counted on the DMD (targets, bumpers, missions) × the bonus multiplier.
- **Nudge / tilt:** 2 warnings, then tilt (ball lost, no bonus).

## Second machine: Halcyon Signal Station (unlocked by defeating the Warden)

The source of the broadcast: the Halcyon Signal Corps transmitter complex. Same cabinet and lower third as
Ravenmoor; a new upper playfield built around four toys.

| Element | Function |
|---|---|
| **Radar Dish** | Spinning disc in the centre (9 rad/s, 22 in modes): drags any ball crossing it |
| **Signal Magnet** | Under the transmitter; the rules switch it on to grab and hold the ball |
| **Upper flipper** | Mid-left, fed by the Generator subway, aimed at the Array and the magnet |
| **Generator scoop** | Subway to the upper flipper; starts Overload multiball at full power |
| Antenna ramp | Climbs past the upper flipper, crosses the top, returns to the right inlane |
| FUSE bank (3) | Each clear raises Generator power (3 = Overload ready) |
| Array stand-ups (4) | Light all four to decode a keypad digit |
| Control Room saucer | Starts Relay Pylon missions and the final boss |
| Left / right orbits | Loop both to light a pylon; jackpot shot in Overload |
| A-M-P top lanes, 2 capacitor bumpers, right-outlane kickback | |

**Rules ("Cut the Signal"):**
- **Keypad code:** 4 Array lights = 1 digit (250k); 4 digits = the code.
- **Relay Pylons** (lit by looping both orbits, started at the Control Room): *North: Hold the Line* (dish at full
  speed; Antenna ramp ×3, 30 s), *East: Static Storm* (capacitors 5×; 25 hits, 30 s), *West: Magnet Lock* (the magnet
  grabs the ball every 6 s; Array ×4, 40 s). Extra ball after the second pylon.
- **Overload multiball:** FUSE bank ×3 → Generator scoop → 2 balls; jackpots at the Antenna ramp and right orbit;
  2 jackpots light the super jackpot on the Array (extra ball the first time).
- **Final boss, the Mother Transmitter:** 3 pylons + the code → Control Room. 2-ball fight, 200 health on the DMD,
  the dish at full speed, and a **signal pulse** every 20 s that switches the magnet on to grab a ball. Defeating her:
  "SIGNAL CUT FOREVER" (50M), saved on the device.

## Controls

| Action | iPhone (portrait) | Desktop |
|---|---|---|
| Left flipper | Tap / hold left half of screen | `Z`, `Left Shift`, `←` |
| Right flipper | Tap / hold right half | `M`, `Right Shift`, `→` |
| Plunger | Drag down on the plunger, release (or tap for auto-launch) | Hold `Space` / `↓`, release |
| Nudge | Two-finger swipe up | `X` (left), `.` (right), `↑` |
| Pause | Pause button (top corner, away from flipper zones) | `Esc` / `P` |

Touch targets ≥ 64 px. Flipper zones cover the bottom 60 % of each half. Respect the safe-area insets.

## Presentation

- **Camera:** fixed, tilted (~22° playfield incline, ~55° camera pitch), framed so the full table fits portrait,
  with a subtle shake on bumper hits and tilt.
- **DMD:** 128×32 virtual dots rendered to a canvas, amber on black, at the top of the screen in portrait.
  Shows score, ball, mission text, animations (zombie walk cycle, Tesla arcs, Warden).
- **Lighting:** inserts under the playfield glow when lit; general illumination flickers during Hound Round;
  red shift for wizard mode. Bloom on chips, inserts and Tesla arcs.
- **Style:** worn wood cabinet, riveted steel rails, glass reflection, 1944 Halcyon propaganda art on the playfield.
- **Fonts:** Black Ops One + Special Elite (bundled, same as TETHERED).

## Audio (SFX only)

40 sounds rendered at load with an OfflineAudioContext from layered tones, filtered noise and envelopes (no
samples, no 8-bit timbres), mixed for phone speakers: every sound keeps at least half its energy above 300 Hz.

| Group | Sounds |
|---|---|
| Mechanics | flipper coil up / down, plunger spring, bumper coil + Tesla arc, slingshot, drop target, bank reset, kicker eject, scoop / saucer catch, knocker, drain, tilt buzzer, danger warning |
| Ball | rail tick, rubber thud, ball-on-ball clack, spinner tick, rollover click, stand-up tock; loops: rolling (pitch and level follow speed), ramp rattle |
| Toys | Signal Magnet hum, Radar Dish motor (loops) |
| Stingers | skill shot, combo, jackpot, super jackpot, mission start / complete / failed, multiball siren, ball locked, ball saved, game start / over, boss start / hit / defeated, machine unlocked, zombie moan |

Sounds pan with the ball's position, overlapping copies are limited per sound, and everything passes a gentle
compressor. Audio unlocks on the first touch (iOS) and suspends while paused. SOUND on/off lives in the menu.

## Physics (technical decision)

Custom 2D physics on the playfield plane, fixed **240 Hz** with speed-adaptive sub-stepping, so the ball never
tunnels at high speed. Ramps and habitrails (Phase 2) are elevated 3D paths with entry/exit gates.

The ball is a **solid steel sphere with full spin**: it rolls at 5/7 g·sin(slope), skids after hard hits until
playfield friction makes it grip, and picks up english (vertical-axis spin) from rubbers and rails, which
changes how it comes off the next surface. Flippers are **rigid bodies with inertia**, driven by a power coil
that hands over to a weak hold coil at end of stroke (a hard shot knocks a raised flipper down). Rubber
restitution **falls off with impact speed**.

Two profiles share that model: **Simulation** (default; real-machine numbers: 6.5° slope, real friction,
deadening rubber, light flippers) and **Arcade** (7.5°, grippier, livelier rubber, stiff flippers).
Switch with `?physics=sim|arcade`, the `F` key, or a tap on the DMD. All numbers live in `src/config/physics.ts`.

## Progression and menus

- Attract mode: DMD cycles title, high scores and "PRESS START", and the table runs a light show.
- First-play tutorial overlay: flippers, plunger, nudge (dismissable, remembered).
- Game over: 3-letter initials entry (flipper buttons cycle letters, plunger confirms), top-10 table in localStorage.
- Pause menu: resume, restart, sound volume, flipper-zone left-handed swap, how to play.

## Performance budgets (iPhone 16)

60 fps, ≤ 80 draw calls, ≤ 250k tris, no per-frame allocations, quality tiers with auto-drop (bloom off on Low).
