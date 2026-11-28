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
  // Every play test goes straight to a machine; the select screen has its own test below.
  const q = query.includes('table=') ? query : `${query ? query + '&' : '?'}table=ravenmoor`;
  await p.goto(base + q);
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
  const bank = await s.p.evaluate(async () => {
    const a = window.__pinball.audio;
    for (let i = 0; i < 50 && !a.ready; i++) await new Promise((r) => setTimeout(r, 100));
    return { ready: a.ready, sounds: a.bank.size };
  });
  report('sound bank renders', bank.ready && bank.sounds >= 40, `${bank.sounds} sounds rendered`);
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

// Physics profiles: simulation by default; the DMD opens the menu, whose PHYSICS button switches to arcade.
{
  const s = await page('profile', { width: 393, height: 852 });
  const before = await s.p.evaluate(() => window.__pinball.profile);
  await s.p.touchscreen.tap(196, 50);
  await s.p.waitForSelector('.pause.show');
  await s.p.screenshot({ path: 'shots/phone-menu.png' });
  await s.p.click('button[data-act="profile"]');
  await s.p.waitForURL(/physics=arcade/);
  await s.p.waitForFunction(() => window.__pinball?.world?.balls?.length > 0);
  const after = await s.p.evaluate(() => window.__pinball.profile);
  await s.p.waitForTimeout(2500);
  await s.p.screenshot({ path: 'shots/phone-arcade.png' });
  report('DMD tap -> menu -> arcade physics', before === 'sim' && after === 'arcade', `${before} -> ${after}`);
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

// Machine select: Halcyon is locked until the Warden falls; ?unlock=1 opens it; a saved victory unlocks it for real.
{
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 1, hasTouch: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await p.goto(base);
  await p.waitForSelector('.select');
  const locked = await p.$eval('.cabinet-halcyon', (b) => b.disabled);
  await p.screenshot({ path: 'shots/phone-select-locked.png' });
  await p.click('.cabinet-ravenmoor');
  await p.waitForFunction(() => window.__pinball?.machine === 'ravenmoor');
  report('select: Halcyon locked, Ravenmoor plays', locked, `halcyon disabled ${locked}`);

  // A real save (the Warden defeated) unlocks Halcyon.
  await p.evaluate(() => localStorage.setItem('tethered-pinball:progress:v1', JSON.stringify({ wardenDefeated: true, best: { ravenmoor: 12345678 } })));
  await p.goto(base);
  await p.waitForSelector('.select');
  const open = await p.$eval('.cabinet-halcyon', (b) => !b.disabled);
  await p.screenshot({ path: 'shots/phone-select-unlocked.png' });
  await p.click('.cabinet-halcyon');
  await p.waitForFunction(() => window.__pinball?.machine === 'halcyon' && window.__pinball.world.balls.length > 0);
  await p.keyboard.down('Space');
  await p.waitForTimeout(1100);
  await p.keyboard.up('Space');
  await p.waitForTimeout(900);
  await p.screenshot({ path: 'shots/phone-halcyon.png' });
  const toys = await p.evaluate(() => {
    const w = window.__pinball.world;
    return { discs: w.discs.length, magnets: w.magnets.length, flippers: w.flippers.length };
  });
  report('saved Warden victory unlocks Halcyon', open && toys.discs === 1 && toys.magnets === 1 && toys.flippers === 3, JSON.stringify(toys));
  report('select + Halcyon: no console errors', errors.length === 0, errors.join(' | ') || 'clean');
  await ctx.close();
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
