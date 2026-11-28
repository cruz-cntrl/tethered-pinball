// Audio check: renders the whole procedural sound bank in a real browser and measures every sound.
// Fails on clipping, silence, sounds a phone speaker cannot play (too much energy below 300 Hz), and loops
// that click where they repeat. Needs `npm run preview` running (port 4173).
// Usage: node scripts/audio-check.mjs [baseUrl]
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}?table=ravenmoor`);
await page.waitForFunction(() => window.__pinball?.audio?.ready, null, { timeout: 30000 });

const rows = await page.evaluate(() => {
  // In-page analysis: radix-2 FFT power spectrum over the whole sound.
  function spectrum(x) {
    let n = 1;
    while (n < x.length && n < 65536) n <<= 1;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    // Taper only the last 5% (a Hann window would zero the attack at t = 0, the brightest part of a hit).
    const m = Math.min(n, x.length);
    const taper = Math.max(1, Math.floor(m * 0.05));
    for (let i = 0; i < m; i++) re[i] = x[i] * (i < m - taper ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (i - (m - taper))) / taper));
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < len / 2; k++) {
          const wr = Math.cos(ang * k);
          const wi = Math.sin(ang * k);
          const ur = re[i + k];
          const ui = im[i + k];
          const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
          const vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
          re[i + k] = ur + vr;
          im[i + k] = ui + vi;
          re[i + k + len / 2] = ur - vr;
          im[i + k + len / 2] = ui - vi;
        }
      }
    }
    return { re, im, n };
  }
  const out = [];
  const bank = window.__pinball.audio.bank;
  for (const [name, buf] of bank) {
    const d = buf.getChannelData(0);
    let peak = 0;
    let sum = 0;
    let nan = false;
    for (let i = 0; i < d.length; i++) {
      if (!Number.isFinite(d[i])) nan = true;
      peak = Math.max(peak, Math.abs(d[i]));
      sum += d[i] * d[i];
    }
    const rmsDb = 10 * Math.log10(sum / d.length + 1e-12);
    const { re, im, n } = spectrum(d);
    let total = 0;
    let low = 0;
    let body = 0;
    for (let k = 1; k < n / 2; k++) {
      const f = (k * buf.sampleRate) / n;
      const p = re[k] * re[k] + im[k] * im[k];
      total += p;
      if (f < 300) low += p;
      else if (f <= 2500) body += p;
    }
    out.push({ name, dur: buf.duration, peak, rmsDb, nan, phone: 1 - low / total, body: body / total });
  }
  return out;
});

// Loop seams: the sample where the loop wraps must not jump more than the loop's own sample-to-sample motion.
const seams = await page.evaluate(() => {
  const res = {};
  const bank = window.__pinball.audio.bank;
  for (const name of ['roll', 'rampRoll', 'magnetHum', 'dish']) {
    const buf = bank.get(name);
    const d = buf.getChannelData(0);
    const end = Math.floor(1.0 * buf.sampleRate);
    const diffs = [];
    for (let i = 1; i < end; i++) diffs.push(Math.abs(d[i] - d[i - 1]));
    diffs.sort((a, b) => a - b);
    const p99 = diffs[Math.floor(diffs.length * 0.99)];
    res[name] = Math.abs(d[0] - d[end - 1]) / (p99 || 1e-9);
  }
  return res;
});
await browser.close();

let failures = 0;
console.log('sound              len    peak   RMS dB  >300Hz  300-2.5k');
for (const r of rows.sort((a, b) => a.name.localeCompare(b.name))) {
  const problems = [];
  if (r.nan) problems.push('NaN');
  if (r.peak > 1.0) problems.push('clips');
  if (r.peak < 0.2) problems.push('too quiet');
  if (r.phone < 0.5) problems.push('lost on a phone speaker');
  if (problems.length) failures++;
  console.log(
    `${problems.length ? 'FAIL' : 'ok  '} ${r.name.padEnd(14)} ${r.dur.toFixed(2).padStart(5)}s ${r.peak.toFixed(2).padStart(6)} ${r.rmsDb.toFixed(1).padStart(7)} ${(r.phone * 100).toFixed(0).padStart(6)}% ${(r.body * 100).toFixed(0).padStart(7)}%  ${problems.join(', ')}`,
  );
}
for (const [name, jump] of Object.entries(seams)) {
  const ok = jump < 1.5;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} loop seam ${name.padEnd(10)} jump ${jump.toFixed(2)}x the loop's own 99th-percentile step`);
}
if (errors.length) {
  failures++;
  console.log('page errors:', errors.join(' | '));
}
console.log(failures === 0 ? `\nAll ${rows.length} sounds pass.` : `\n${failures} audio problem(s).`);
process.exitCode = failures === 0 ? 0 : 1;
