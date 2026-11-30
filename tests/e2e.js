// End-to-end run of the TV app in the simulator, driven only by "remote" keys.
// Usage: npm test            (starts the simulator server itself if it isn't running)
//        SHOT_SCALE=2 npm test for high-resolution screenshots
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');

// LEGACY=1 or --legacy runs the 2015–2017 build (ES5 + polyfills) instead of the modern one.
const APP = 'http://localhost:8080' + (process.env.LEGACY || process.argv.includes('--legacy') ? '/?legacy=1' : '');
const SHOTS = path.join(__dirname, '..', 'screenshots');
const SCALE = Number(process.env.SHOT_SCALE || 1);
const failures = [];
const passes = [];
function check(cond, msg) { (cond ? passes : failures).push(msg); console.log((cond ? '  ✓ ' : '  ✗ ') + msg); }

function up() {
  return new Promise((res) => http.get(APP, (r) => { r.resume(); res(true); }).on('error', () => res(false)));
}

(async () => {
  let server = null;
  if (!(await up())) {
    server = spawn(process.execPath, [path.join(__dirname, '..', 'dev', 'server.js')], { stdio: 'ignore' });
    for (let i = 0; i < 50 && !(await up()); i++) await new Promise((r) => setTimeout(r, 100));
  }
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: SCALE });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|404|MediaSource|mpegts|NetworkError|Hls/i.test(m.text())) errors.push('console: ' + m.text());
  });

  const wait = (ms) => page.waitForTimeout(ms);
  const press = async (key, n = 1, gap = 90) => { for (let i = 0; i < n; i++) { await page.keyboard.press(key); await wait(gap); } };
  const shot = async (name) => {
    const file = path.join(SHOTS, name + (SCALE > 1 ? '.jpg' : '.png'));
    await page.screenshot(SCALE > 1 ? { path: file, type: 'jpeg', quality: 82 } : { path: file });
  };
  const text = (sel) => page.$eval(sel, (e) => e.textContent.trim()).catch(() => '');
  const videoTime = () => page.evaluate(() => { const v = document.getElementById('sim-video'); return v && !v.paused ? v.currentTime : -1; });
  const waitPlaying = async (min = 1, timeout = 10000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) { if ((await videoTime()) >= min) return true; await wait(200); }
    return false;
  };
  const homeTile = async (i) => {
    await page.waitForSelector('.home .tile');
    await press('ArrowUp', 3, 40);
    await press('ArrowLeft', 6, 40);
    await press('ArrowRight', i, 60);
    await press('Enter');
  };

  try {
    console.log('Login');
    await page.goto(APP);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector('.login-card');
    await press('Enter'); await page.keyboard.type('localhost:8081'); await press('Enter');
    await press('Enter'); await page.keyboard.type('demo'); await press('Enter');
    await press('Enter'); await page.keyboard.type('wrong'); await press('Enter');
    await press('Enter');
    await page.waitForFunction(() => document.querySelector('.error-msg').textContent.length > 0);
    check((await text('.error-msg')).includes('Wrong username or password'), 'wrong password shows a clear error');
    await shot('01-login-error');
    await press('ArrowUp'); await press('Enter');
    await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.type('demo'); await press('Enter');
    await press('Enter');
    await page.waitForSelector('.home .tile', { timeout: 5000 });
    check((await page.$$('.home .tile')).length === 6, 'signed in, home shows 6 tiles');
    await shot('02-home');

    console.log('Live TV');
    await homeTile(0);
    await page.waitForSelector('.col-chans .row');
    check((await text('.col-cats .row.selected .name')) === 'News', 'opens on first real category (News)');
    await press('ArrowDown', 2);
    await page.waitForSelector('.col-info .prog.now', { timeout: 4000 });
    check(true, 'guide (now/next) shows for focused channel');
    const favName = await text('.col-chans .row.focused .name');
    await press('r');
    check((await page.$('.col-chans .row.focused .fav')) !== null, 'red button marks channel ' + favName + ' as favorite');
    await wait(2600); // let the toast fade
    await shot('03-live-tv');
    await press('Enter');
    check(await waitPlaying(1), 'live channel plays (MPEG-TS via AVPlay stand-in)');
    check(await page.evaluate(() => document.body.classList.contains('playing')), 'page is transparent over the video plane');
    await shot('04-player-live');
    await press('ArrowDown');
    await wait(600);
    check(await waitPlaying(1), 'channel down zaps to the next channel and plays');
    check((await text('.osd-title')) === 'Prime News', 'OSD shows the new channel (Prime News)');
    await press('1'); await press('2');
    await wait(2200);
    check(await waitPlaying(1), 'typing 1-2 on the remote tunes channel 12');
    const ch12 = await text('.osd-title');

    console.log('Channel list in the player');
    await press('Enter');
    await page.waitForSelector('.chlist.open .chl-chans .row.focused');
    check((await text('.chlist .row.focused .name')) === ch12, 'OK opens the channel list on the playing channel');
    check((await page.$('.chlist .row.focused .playing')) !== null, 'the playing channel is marked LIVE');
    await press('ArrowDown', 2);
    const pick = await text('.chlist .row.focused .name');
    await wait(500);
    await shot('04b-player-channel-list');
    await press('Enter');
    await wait(600);
    check((await page.$('.chlist.open')) === null && (await waitPlaying(1)) && (await text('.osd-title')) === pick, 'OK on another channel switches to it (' + pick + ')');
    await press('Enter');
    await page.waitForSelector('.chlist.open');
    await press('ArrowLeft');
    await page.waitForSelector('.chlist.with-cats .chl-catlist .row.focused');
    check((await text('.chl-catlist .row.focused .name')) === 'News', '◀ opens categories on the current one (News)');
    await press('ArrowDown'); await press('Enter');
    await page.waitForFunction(() => document.querySelector('.chl-title').textContent === 'Sports' && document.querySelector('.chl-chans .row.focused'));
    const sport = await text('.chlist .row.focused .name');
    await press('Enter');
    await wait(600);
    check(await waitPlaying(1), 'switching category inside the player works (' + sport + ')');
    await press('Backspace');
    await page.waitForSelector('.live .col-chans .row.focused');
    await wait(800);
    check((await text('.col-cats .row.selected .name')) === 'Sports' && (await text('.col-chans .row.focused .name')) === sport,
      'back in Live TV, it follows the category and channel you ended on');

    console.log('Large category');
    await press('ArrowLeft');
    await press('ArrowDown', 7, 40);
    await page.waitForFunction(() => document.querySelector('.col-cats .row.selected .count') && document.querySelector('.col-cats .row.selected .count').textContent === '2500', null, { timeout: 8000 });
    await press('ArrowRight');
    const t0 = Date.now();
    await press('PageDown', 25, 20);
    await press('ArrowDown', 40, 20);
    const per = (Date.now() - t0) / 65;
    const rows = await page.$$eval('.col-chans .row', (r) => r.length);
    check(rows < 20, '2,500-channel list keeps only ' + rows + ' rows in the page');
    check(per < 60, 'scrolling stays responsive (' + per.toFixed(0) + ' ms per key press incl. 20 ms gap)');

    console.log('Broken stream');
    await press('ArrowLeft'); await press('ArrowDown');
    await wait(900);
    await press('ArrowRight'); await press('ArrowDown'); await press('Enter');
    await page.waitForSelector('.error-panel', { timeout: 20000 });
    check((await text('.error-panel h2')).includes('Broken Test Channel'), 'a dead stream retries, then shows an error instead of hanging');
    await shot('05-player-error');
    await press('Backspace'); await press('Backspace');

    console.log('Movies');
    await homeTile(1);
    await page.waitForSelector('.col-grid .cell');
    await press('ArrowRight', 3);
    await shot('06-movies');
    const movieName = await text('.col-grid .cell.focused .card-title');
    await press('Enter');
    await page.waitForSelector('.details-text h1');
    await wait(500);
    check((await text('.details-text h1')).startsWith(movieName), 'details open for ' + movieName);
    await shot('07-movie-details');
    await press('Enter');
    check(await waitPlaying(1), 'movie plays (MP4)');
    await press('ArrowRight', 6, 120);
    await wait(250);
    await shot('08-player-movie-seek');
    await wait(1500);
    check((await videoTime()) > 55, 'right arrow x6 seeks forward a minute');
    await press('Backspace');
    await page.waitForSelector('.details-text .btn');
    check((await text('.details-text .btn')).startsWith('▶ Resume from'), 'details now offer "Resume from …"');
    await press('Backspace'); await press('Backspace');
    await page.waitForSelector('.home .wide-card');
    check(true, 'home shows the movie under Continue watching');
    await shot('09-home-continue');

    console.log('Series');
    await homeTile(2);
    await page.waitForSelector('.col-grid .cell');
    await press('ArrowRight'); await press('Enter');
    await page.waitForSelector('.col-eps .row');
    await wait(400);
    await press('ArrowDown');
    await shot('10-series');
    await press('Enter');
    check(await waitPlaying(1), 'episode plays');
    check((await text('.osd-sub')).startsWith('Season 1 · Episode 2'), 'OSD shows season and episode');
    await press('Backspace'); await press('Backspace'); await press('Backspace');

    console.log('Search');
    await homeTile(4);
    await page.waitForFunction(() => /titles/.test(document.querySelector('.search .status').textContent), null, { timeout: 8000 });
    await press('Enter'); await page.keyboard.type('orbit'); await press('Enter');
    await page.waitForSelector('.results .row.focused');
    check((await page.$$('.results .row')).length > 3, 'search finds channels/titles for "orbit"');
    await shot('11-search');
    await press('Backspace');

    console.log('Favorites');
    await homeTile(3);
    await page.waitForSelector('.fav-list .row');
    check((await text('.fav-list .row .name')) === favName, 'favorites list has ' + favName);
    await shot('12-favorites');
    await press('Backspace');

    console.log('Settings + HLS');
    await homeTile(5);
    await page.waitForSelector('.setting');
    await press('Enter');
    check((await text('.setting.focused .value')).startsWith('HLS'), 'live format switches to HLS');
    await shot('13-settings');
    await press('Backspace');
    await homeTile(0);
    await page.waitForSelector('.col-chans .row.focused');
    await press('ArrowUp'); // Live TV reopens on the last channel (the broken one); pick the working one above it
    check((await text('.col-chans .row.focused .name')) === 'Working Test Channel', 'Live TV reopens where you left off');
    await press('Enter');
    check(await waitPlaying(1), 'live channel plays over HLS (.m3u8)');
    await press('Backspace'); await press('Backspace');

    console.log('Exit + restart');
    await page.waitForSelector('.home .tile');
    await press('Backspace');
    await page.waitForSelector('.modal');
    await shot('14-exit-dialog');
    await press('ArrowRight'); await press('Enter');
    check((await page.$('.modal')) === null, 'cancel closes the exit dialog');
    await page.reload();
    await page.waitForSelector('.home .tile', { timeout: 5000 });
    check(true, 'app restart signs in automatically from saved login');

    console.log('Sign out');
    await homeTile(5);
    await page.waitForSelector('.setting');
    await press('ArrowDown', 2); await press('Enter');
    await page.waitForSelector('.modal');
    await press('ArrowLeft'); await press('Enter');
    await page.waitForSelector('.login-card');
    check((await page.$eval('#f-server', (e) => e.value)) === 'http://localhost:8081', 'sign out returns to login with server prefilled');
  } catch (e) {
    failures.push('crashed: ' + e.message.split('\n')[0]);
    console.log('  ✗ ' + e.message);
    await shot('zz-failure').catch(() => {});
  }

  check(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  if (server) server.kill();
  console.log('\n' + passes.length + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})();
