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

## Phase 4: DMD + rules engine ⛓ Phase 2
- ☐ Replace the Phase 2 house rules in `main.ts` (auto bank reset, kickback re-arm, DMD ticker)
- ☐ 128×32 DMD renderer, font, animation system
- ☐ Scoring, skill shot, combos, multipliers, bonus count
- ☐ Missions 1–5, Chip Storm multiball, jackpots, ball save, extra balls, tilt
- ☐ Warden wizard mode

## Phase 5: Audio (SFX only) ⛓ Phase 2
- ☐ OfflineAudioContext SFX bank, ball-roll loop, iOS audio unlock, phone-speaker mix check

## Phase 6: Shell ⛓ Phases 3–4
- ☐ Touch + keyboard input, nudge, left-handed swap
- ☐ Attract mode, tutorial, pause, game over, initials entry, top-10 scores

## Phase 7: Polish + QA ⛓ all
- ☐ Playwright screenshot tests (iPhone portrait WebKit), physics regression tests, a bot that plays the table
- ☐ Performance pass (draw calls, allocations), balance pass, README + decisions log
- ☐ Release on GitHub Pages
