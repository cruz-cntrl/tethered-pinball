# Build plan

Status key: ☐ to do · ◐ in progress · ☑ done. ⛓ = dependency, ⚠ = blocker.

## Phase 0: Repository + scaffold
- ☑ Interview: theme, style, elements, modes, platform, audio, hosting
- ☑ Design spec (`GAME_DESIGN.md`) and plan (`PLAN.md`)
- ☑ Vite + TypeScript + three.js scaffold, GitHub Pages workflow
- ☐ ⚠ **Owner:** create the empty repo `cruz-cntrl/tethered-pinball` on GitHub
- ☐ ⛓ (after the repo exists) Push `main` and enable Pages (Settings → Pages → Source: **GitHub Actions**)

## Phase 1: Physics core ⛓ Phase 0
- ☐ Fixed 240 Hz loop, swept circle vs segment/arc collision, restitution and friction per material
- ☐ Flippers (capsule, angular velocity transfer, hold/catch), plunger with variable strength
- ☐ Table geometry as data (`src/config/table.ts`): walls, lanes, outlanes, drain
- ☐ Debug overlay (`?debug=1`): collision lines, ball velocity, FPS
- **Exit check:** the ball never tunnels at max speed; live catch, post pass and tap pass all work

## Phase 2: Playfield elements ⛓ Phase 1
- ☐ Pop bumpers, slingshots, rollovers, spinner
- ☐ Drop target banks (5 + 3) with reset
- ☐ Ramps / orbits as elevated paths with gates
- ☐ Captive ball, Supply Crate saucer, Cell Lock scoop, kickback

## Phase 3: 3D presentation ⛓ Phase 2 (can start in parallel with the art for cabinet and rails)
- ☐ Procedural cabinet, wood, steel, glass, playfield art + inserts
- ☐ Lighting, bloom, insert light-show controller, camera framing for portrait + desktop
- ☐ Quality tiers + auto-drop

## Phase 4: DMD + rules engine ⛓ Phase 2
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
