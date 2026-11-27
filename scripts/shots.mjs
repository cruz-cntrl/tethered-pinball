// Browser smoke test: renders the table at phone and desktop sizes, plays a plunge and a few flips through
// real keyboard events, and fails on any console error. Needs `npm run preview` running (port 4173).
// Usage: node scripts/shots.mjs [baseUrl]
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

// Resolved like require() so a globally installed Playwright works too.
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] ?? 'http://localhost:4173/';
mkdirSync('shots', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let failures = 0;

async function page(name, viewport, query = '') {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: viewport.width < 600 });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await p.goto(base + query);
  await p.waitForFunction(() => window.__pinball?.world?.balls?.length > 0);
  await p.waitForTimeout(600);
  return { p, ctx, errors, name };
}

function report(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(36)} ${detail}`);
  if (!ok) failures++;
}

// Phone portrait: idle frame, then a full keyboard plunge.
{
  const s = await page('phone', { width: 393, height: 852 });
  await s.p.screenshot({ path: 'shots/phone-serve.png' });
  await s.p.keyboard.down('Space');
  await s.p.waitForTimeout(1100);
  await s.p.keyboard.up('Space');
  await s.p.waitForTimeout(700);
  await s.p.screenshot({ path: 'shots/phone-launch.png' });
  const left = await s.p.evaluate(() => {
    const { world } = window.__pinball;
    return world.balls.some((b) => b.active && !world.isInShooterLane(b)) || world.balls.length === 0;
  });
  report('plunge launches the ball (keyboard)', left, 'ball left the shooter lane');
  // Flip both flippers and check they move.
  await s.p.keyboard.down('KeyZ');
  await s.p.keyboard.down('KeyM');
  await s.p.waitForTimeout(150);
  const up = await s.p.evaluate(() => window.__pinball.world.flippers.map((f) => f.theta === f.thetaUp));
  await s.p.screenshot({ path: 'shots/phone-flippers-up.png' });
  await s.p.keyboard.up('KeyZ');
  await s.p.keyboard.up('KeyM');
  report('flippers respond to keys', up.every(Boolean), `left ${up[0]}, right ${up[1]}`);
  report('phone: no console errors', s.errors.length === 0, s.errors.join(' | ') || 'clean');
  await s.ctx.close();
}

// Phone portrait touch: tap in the plunger zone auto-launches; tapping halves moves flippers.
{
  const s = await page('touch', { width: 393, height: 852 });
  await s.p.touchscreen.tap(370, 760);
  await s.p.waitForTimeout(800);
  const launched = await s.p.evaluate(() => {
    const { world } = window.__pinball;
    return world.balls.every((b) => !world.isInShooterLane(b));
  });
  report('touch tap auto-launches', launched, 'plunger zone tap');
  report('touch: no console errors', s.errors.length === 0, s.errors.join(' | ') || 'clean');
  await s.ctx.close();
}

// Physics profiles: simulation by default; tapping the DMD switches to arcade (and the URL remembers it).
{
  const s = await page('profile', { width: 393, height: 852 });
  const before = await s.p.evaluate(() => window.__pinball.profile);
  await s.p.touchscreen.tap(196, 50);
  await s.p.waitForURL(/physics=arcade/);
  await s.p.waitForFunction(() => window.__pinball?.world?.balls?.length > 0);
  const after = await s.p.evaluate(() => window.__pinball.profile);
  await s.p.waitForTimeout(2500);
  await s.p.screenshot({ path: 'shots/phone-arcade.png' });
  report('default is simulation; DMD tap -> arcade', before === 'sim' && after === 'arcade', `${before} -> ${after}`);
  report('profile: no console errors', s.errors.length === 0, s.errors.join(' | ') || 'clean');
  await s.ctx.close();
}

// Phase 2 elements in the real game: a ramp shot completes and a drop target falls, with no errors.
{
  const s = await page('elements', { width: 393, height: 852 });
  const result = await s.p.evaluate(async () => {
    const { world } = window.__pinball;
    const seen = new Set();
    const prev = world.onEvent;
    world.onEvent = (e) => {
      prev?.(e);
      seen.add(e.type);
    };
    const m = world.table.ramps[0].mouth;
    world.addBall(m.x, m.y - 0.5, 0, 30);
    const t = world.bankTargets('zombies')[1];
    world.addBall(t.x, t.y - 0.6, 0, 10);
    await new Promise((r) => setTimeout(r, 1500));
    return [...seen];
  });
  await s.p.screenshot({ path: 'shots/phone-elements.png' });
  report('ramp + drop target work in game', result.includes('ramp') && result.includes('drop'), result.join(', '));
  report('elements: no console errors', s.errors.length === 0, s.errors.join(' | ') || 'clean');
  await s.ctx.close();
}

// Desktop and debug views.
{
  const s = await page('desktop', { width: 1280, height: 800 });
  await s.p.screenshot({ path: 'shots/desktop.png' });
  report('desktop: no console errors', s.errors.length === 0, s.errors.join(' | ') || 'clean');
  await s.ctx.close();
}
{
  const s = await page('debug', { width: 393, height: 852 }, '?debug=1');
  await s.p.screenshot({ path: 'shots/phone-debug.png' });
  report('debug: no console errors', s.errors.length === 0, s.errors.join(' | ') || 'clean');
  await s.ctx.close();
}

await browser.close();
console.log(failures === 0 ? '\nAll browser checks passed. Screenshots in shots/.' : `\n${failures} browser check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
