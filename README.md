# TETHERED PINBALL

Two 3D pinball machines set in the **TETHERED** universe. 1944: the Halcyon Signal Corps broadcast
has corrupted and every ball is a recovered control chip. Built for **iPhone Safari (portrait)** and desktop
browsers with **Vite + TypeScript + three.js**. All geometry, textures, DMD art and sound are generated in code.

- Design spec: [`GAME_DESIGN.md`](GAME_DESIGN.md)
- Build plan and status: [`PLAN.md`](PLAN.md)

## Run locally

```bash
npm install
npm run dev       # dev server (also on your LAN: open the printed Network URL on your phone)
npm run build     # type-check + production build into dist/
npm run preview   # serve dist/ on http://localhost:4173
```

URL flags: `?debug=1` draws the collision geometry over the table and shows FPS, draw calls, sub-steps, ball
speed, skid/roll state and spin. `?physics=sim` (default) or `?physics=arcade` picks the physics profile.
`?warden=1` starts a game with all five missions complete (straight to the Warden).
`?table=ravenmoor|halcyon` skips the machine-select screen; `?unlock=1` previews Halcyon without saving an unlock;
`?mother=1` starts Halcyon with the Mother Transmitter ready.

## Machines

| Machine | Unlock | Final boss |
|---|---|---|
| **Ravenmoor Signal** | Always open | The Warden |
| **Halcyon Signal Station** | Defeat the Warden (saved on the device) | The Mother Transmitter |

Progress toward each boss (Ravenmoor missions; Halcyon pylons and keypad digits) is saved between games.

Tap the DMD (score display) for the menu: resume, sound on/off, physics profile, restart, back to the machines.

## Physics profiles

| | Simulation (default) | Arcade |
|---|---|---|
| Slope | 6.5° (real machines run 6–7°) | 7.5° |
| Ball | Rolls at 5/7 g·sin(slope), skids after hard hits, carries spin | Same model, grippier playfield |
| Rubber | Deadens on hard hits | Livelier, near-constant bounce |
| Flippers | Light; a hard shot knocks a raised flipper down | Stiff, hold firm |

Switch in game with **`F`** or **DMD → menu → PHYSICS** (the choice is kept in the URL).

## Tests

```bash
npm run test:physics   # 38 checks x 2 profiles: tunnelling, rolling/spin, flippers, every element, shot map, stuck-ball hunt
npm run test:rules     # rules engine + Ravenmoor rules: scoring, missions, multiball, Warden, unlock, bots playing full games
npm run check:audio    # measures all 40 sounds in a browser: clipping, level, phone-speaker energy, loop seams
npm run test:shots     # browser smoke test (plunge, flippers, touch, profiles, ramp + targets) + screenshots in shots/
```

`test:physics` runs in CI before every deploy, so a physics regression cannot reach the live site.

## Tuning

All physics numbers live in `src/config/physics.ts` and the table layout in `src/config/table.ts`.
Run `npm run test:physics` after any change: it reports launch speeds, flip-shot timing windows and pass timings.

## Deploy (GitHub Pages)

Every push to `main` builds and deploys through `.github/workflows/deploy.yml`.
One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
The site is then served at `https://cruz-cntrl.github.io/tethered-pinball/`.

## Controls

| Action | iPhone | Desktop |
|---|---|---|
| Flippers | Tap left / right half | `Z` / `M` (or Shift, ← →) |
| Plunger | Drag down on the right edge and release (tap = auto-launch) | Hold and release `Space` |
| Nudge | Two-finger swipe up | `X` / `.` / `↑` |
| Menu / pause | Tap the DMD | `Esc` / `P` |
| Physics profile | Menu → PHYSICS | `F` |
