# Build plan

Status key: ☐ to do · ◐ in progress · ☑ done. ⛓ = dependency, ⚠ = blocker.

## Phase 0: Repository + scaffold
- ☑ Interview: theme, style, elements, modes, platform, audio, hosting
- ☑ Design spec (`GAME_DESIGN.md`) and plan (`PLAN.md`)
- ☑ Vite + TypeScript + three.js scaffold, GitHub Pages workflow
- ☑ Repo `cruz-cntrl/tethered-pinball` created, `main` pushed, Pages enabled (Source: GitHub Actions)

## Phase 1: Physics core ⛓ Phase 0 · ☑ complete
- ☑ Fixed 240 Hz loop with speed-adaptive sub-stepping, circle vs segment/post collision, restitution and friction per material
- ☑ Flippers (tapered capsule, angular velocity transfer, hold/catch), plunger with variable strength + tap auto-launch
- ☑ Table geometry as data (`src/config/table.ts`): walls, arch, shooter lane + one-way gate, inlanes, outlanes, slings, drain
- ☑ Debug overlay (`?debug=1`): collision lines, flipper capsules, ball position/speed, sub-steps, FPS, draw calls
- ☑ Keyboard + touch input (flipper halves, plunger drag/tap zone, two-finger nudge), pause, nudge
- ☑ Physics test suite (`npm run test:physics`, gates every deploy) and browser smoke test (`npm run test:shots`)
- ☑ **Exit check:** no tunnelling in 2,500 max-speed shots; live catch, post pass and tap pass all work
- ☑ Realism upgrade (owner request): rolling + spinning ball, skid-to-roll, english, flipper inertia with power/hold coils,
  speed-dependent rubber; Simulation profile (default) + Arcade profile; 36 checks across both profiles

## Phase 2: Playfield elements ⛓ Phase 1 · ☑ complete
- ☑ Pop bumpers (Tesla coils), kicking slingshots (only the rubber between the end posts fires them), rollovers
  (C-H-I-P top lanes, orbit switches, inlanes/outlanes), spinner
- ☑ Drop target banks: 5 zombies (angled) + 3 chip relays, front-hit only, reset that pops a target up under a ball
- ☑ Asylum and Transmitter ramps as 3D tracks (real climb physics: weak shots roll back, off-line shots bounce off);
  left/right orbits with exit curves that keep balls out of the outlanes
- ☑ Mother Transmitter captive ball behind the middle relay, Supply Crate saucer, Cell Lock scoop, kickback
- ☑ Ball search (machine fires its coils when a ball is stranded), gameplay event API for Phase 4
- ☑ Rendering: ramps, targets, inserts, spinner, saucer/scoop, kickback, captive ball, event flashes, DMD ticker
- ☑ Tests: element checks, **shot map** (every major shot makeable from a flipper), **stuck-ball hunt** (5 min of
  3-ball play), both profiles: 76 physics checks + 11 browser checks
- ⚠ Balance note for Phase 4: from a cradle, left orbit, Supply Crate and Mother Transmitter have narrow Simulation
  timing windows (precision shots); widen if playtesting finds them frustrating

## Phase 3: 3D presentation ⛓ Phase 2 (can start in parallel with the art for cabinet and rails)
- ☐ Procedural cabinet, wood, steel, glass, playfield art + inserts
- ☐ Lighting, bloom, insert light-show controller, camera framing for portrait + desktop
- ☐ Quality tiers + auto-drop

## Phase 4: Rules + second machine ⛓ Phase 2
### 4A: Rules engine + Ravenmoor rules · ☑ complete
- ☑ Table-agnostic Game engine: 3 balls, scoring, playfield multiplier, end-of-ball bonus × bonus multiplier,
  ball save, extra balls, tilt (2 warnings), auto-launch for multiball and ball saves, game over, best score
- ☑ Saved progress (localStorage with in-memory fallback): best scores, Warden defeated
- ☑ Ravenmoor rules: skill shot, C-H-I-P lane change → bonus X, SIGNAL → 5 missions at the Supply Crate,
  Chip Storm 3-ball multiball (jackpots, super jackpot), combos → playfield X, kickback relight, extra balls
- ☑ Wizard mode: The Warden (2-ball, 150 HP); defeat → "SIGNAL CUT" + Halcyon Signal Station unlocked
- ☑ Lamps (one instanced draw call), lighting moods, DMD score / HUD / bar
- ☑ Rules tests (`npm run test:rules`, gates deploys) incl. bots playing full games with real physics
### 4B: Machine select + unlock ⛓ 4A · ☑ complete
- ☑ Machine-select screen; Halcyon cabinet locked ("SIGNAL LOST", flickering) until the Warden is defeated
- ☑ Pause menu on a DMD tap (resume, physics profile, restart, machines); `?table=`, `?unlock=1`
### 4C: Halcyon Signal Station table ⛓ 4A · ☑ complete
- ☑ Shared lower third; new upper playfield: Radar Dish (spinning disc), Signal Magnet, upper flipper,
  Generator subway, Antenna ramp, FUSE bank, Array stand-ups, Control Room, capacitor bumpers, A-M-P lanes
- ☑ Physics suite runs every generic check on both machines + Halcyon toy checks, shot map, stuck-ball hunt
### 4D: Halcyon rules + Mother Transmitter ⛓ 4C · ☑ complete
- ☑ Keypad code (Array), Relay Pylon missions (Hold the Line / Static Storm / Magnet Lock), Generator power →
  Overload multiball, combos, kickback, extra balls
- ☑ Final boss: the Mother Transmitter (2-ball, 200 HP, signal pulses grab the ball); defeat is saved
- ☐ Remaining from the original Phase 4 list: 128×32 bitmap DMD font + animations (moved to Phase 6 polish)

## Phase 5: Audio (SFX only) ⛓ Phase 2 · ☑ complete
- ☑ 40 procedural sounds rendered at load (OfflineAudioContext): coils, impacts by surface, targets, holes,
  plunger, drain, knocker, tilt; stingers (jackpots, missions, multiball, bosses, unlock); zombie moan
- ☑ Loops: ball roll (speed-driven, per ball), ramp rattle, Signal Magnet hum, Radar Dish motor
- ☑ Engine: iOS unlock on first touch, stereo pan by ball position, voice limits, compressor, pause/hide
  suspend, SOUND on/off in the menu (saved)
- ☑ `npm run check:audio`: every sound measured in a browser (clipping, level, energy above 300 Hz, loop seams)

## Phase 6: Shell ⛓ Phases 3–4
- ☐ Touch + keyboard input, nudge, left-handed swap
- ☐ Attract mode, tutorial, pause, game over, initials entry, top-10 scores

## Phase 7: Polish + QA ⛓ all
- ☐ Playwright screenshot tests (iPhone portrait WebKit), physics regression tests, a bot that plays the table
- ☐ Performance pass (draw calls, allocations), balance pass, README + decisions log
- ☐ Release on GitHub Pages
