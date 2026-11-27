# TETHERED PINBALL

A 3D pinball table set in the **TETHERED** universe. 1944, Ravenmoor Asylum, the Halcyon Signal Corps broadcast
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

## Deploy (GitHub Pages)

Every push to `main` builds and deploys through `.github/workflows/deploy.yml`.
One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
The site is then served at `https://cruz-cntrl.github.io/tethered-pinball/`.

## Controls

| Action | iPhone | Desktop |
|---|---|---|
| Flippers | Tap left / right half | `Z` / `M` (or Shift, ← →) |
| Plunger | Drag down and release | Hold and release `Space` |
| Nudge | Two-finger swipe up | `X` / `.` / `↑` |
