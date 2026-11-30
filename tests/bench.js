// Performance benchmark under CPU throttling (roughly TV-class CPU).
// Start the simulator with a big catalog first:  MOCK_SCALE=8 node dev/server.js
// Then: node tests/bench.js [label]
const { chromium } = require('playwright');
const APP = 'http://localhost:8080';
const THROTTLE = Number(process.env.THROTTLE || 4);

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const wait = (ms) => page.waitForTimeout(ms);
  const press = async (key, n = 1, gap = 90) => { for (let i = 0; i < n; i++) { await page.keyboard.press(key); await wait(gap); } };
  const metrics = async () => { const m = {}; (await cdp.send('Performance.getMetrics')).metrics.forEach((x) => { m[x.name] = x.value; }); return m; };
  const heapMB = async () => { await cdp.send('HeapProfiler.collectGarbage'); return ((await metrics()).JSHeapUsedSize / 1048576); };
  const out = {};

  // sign in once (unthrottled), then measure a cold start with a saved login
  await page.goto(APP);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('xtp.account', JSON.stringify({ server: 'http://localhost:8081', username: 'demo', password: 'demo' })); });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  const t0 = Date.now();
  await page.reload();
  await page.waitForSelector('.home .tile');
  out.coldStartMs = Date.now() - t0;
  out.bundleKB = Math.round((await page.evaluate(() => fetch('js/app.js').then((r) => r.text()))).length / 1024);

  // per-key latency: time from keydown until the next frame has been produced
  await page.evaluate(() => {
    window.__lat = [];
    document.addEventListener('keydown', () => {
      const t = performance.now();
      requestAnimationFrame(() => setTimeout(() => window.__lat.push(performance.now() - t), 0));
    }, true);
  });
  const lat = async () => {
    const l = await page.evaluate(() => { const a = window.__lat.slice().sort((x, y) => x - y); window.__lat = []; return a; });
    return { avg: +(l.reduce((s, x) => s + x, 0) / l.length).toFixed(1), p95: +l[Math.floor(l.length * 0.95)].toFixed(1) };
  };
  const work = async (fn) => {
    const a = await metrics(); await fn(); const b = await metrics();
    return { scriptMs: Math.round((b.ScriptDuration - a.ScriptDuration) * 1000), layoutStyleMs: Math.round((b.LayoutDuration - a.LayoutDuration + b.RecalcStyleDuration - a.RecalcStyleDuration) * 1000) };
  };

  // Live TV: open the 20k-channel category and hold the down key (remote auto-repeat ≈ 25/s)
  await press('Enter');
  await page.waitForSelector('.col-chans .row');
  await press('ArrowLeft');
  await press('ArrowDown', 8, 60);
  const t1 = Date.now();
  await page.waitForFunction(() => { const c = document.querySelector('.col-cats .row.selected .count'); return c && Number(c.textContent) > 10000; }, null, { timeout: 60000 });
  out.bigCategoryLoadMs = Date.now() - t1;
  await press('ArrowRight');
  await wait(500); await lat();
  out.liveScroll = Object.assign(await work(() => press('ArrowDown', 100, 40)), await lat());
  out.livePage = Object.assign(await work(() => press('PageDown', 30, 60)), await lat());
  out.domNodes = await page.evaluate(() => document.getElementsByTagName('*').length);
  out.heapAfterBigLiveMB = +(await heapMB()).toFixed(1);
  await press('Backspace'); await wait(300);

  // Movies: 24k-movie category, hold down/right through the poster grid
  await press('ArrowRight'); await press('Enter');
  await page.waitForSelector('.col-grid .cell');
  await press('ArrowDown', 6, 60);
  await page.waitForFunction(() => { const c = document.querySelector('.col-cats .row.selected .count'); return c && Number(c.textContent) > 10000; }, null, { timeout: 60000 });
  await press('ArrowRight'); await wait(500); await lat();
  out.gridScroll = Object.assign(await work(async () => { await press('ArrowDown', 40, 40); await press('ArrowRight', 40, 40); }), await lat());
  out.heapAfterBigVodMB = +(await heapMB()).toFixed(1);
  await press('Backspace'); await wait(300);

  // Search: loads the whole catalog
  await press('ArrowRight', 3); await press('Enter');
  await page.waitForFunction(() => /titles/.test(document.querySelector('.search .status').textContent), null, { timeout: 90000 });
  await press('Enter'); await page.keyboard.type('orbit news'); await press('Enter');
  await page.waitForSelector('.results .row');
  out.heapAfterSearchMB = +(await heapMB()).toFixed(1);

  console.log(JSON.stringify({ label: process.argv[2] || '', throttle: THROTTLE, ...out }, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
