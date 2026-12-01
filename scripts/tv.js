// Builds the app and puts it on a Samsung TV in developer mode: `npm run tv`.
//   1. builds app/js and app/css (same as `npm run build`)
//   2. copies only the files the TV needs into dist/tv/ and signs them there, so Tizen
//      Studio's leftovers in app/ (.sign/, .project, old .wgt files) never end up in the package
//   3. closes the app on the TV, installs the new package and starts it
//
// Needs Tizen Studio / Tizen SDK with a Samsung certificate profile (see README, "Install it on
// your Samsung TV"). Optional settings:
//   TV_IP=192.168.0.20    connect to this TV first (otherwise the one already connected is used)
//   TV_CERT=myProfile     certificate profile (otherwise the active one in Certificate Manager)
//   TIZEN_HOME=/path      Tizen Studio folder (otherwise ~/tizen-studio or C:\tizen-studio)
//   --no-build            skip step 1
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const win = process.platform === 'win32';
const APP_ID = 'XtrmPlayr1.XtreamPlayer';
const PKG_ID = APP_ID.split('.')[0];
const FILES = ['config.xml', 'index.html', 'icon.png', 'css', 'js'];
const REMOTE_TMP = '/home/owner/share/tmp/sdk_tools/tmp/';

function fail(msg) {
  console.error('\n✗ ' + msg);
  process.exit(1);
}

function step(msg) {
  console.log('\n▸ ' + msg);
}

// Every command gets a time limit: sdb waits forever on a TV that went to standby or left the network.
function run(cmd, args, timeoutMs) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', shell: win && /\.bat$/.test(cmd), timeout: timeoutMs || 60000 });
  const out = (r.stdout || '') + (r.stderr || '');
  if (r.error && r.error.code === 'ETIMEDOUT') return { code: -1, out, timedOut: true };
  if (r.error) fail('Could not run ' + cmd + ': ' + r.error.message);
  return { code: r.status, out };
}

// A TV that was just switched on refuses developer connections for a little while even though it's
// on the network, so keep trying for about half a minute.
function connect(address) {
  for (let i = 0; i < 6; i++) {
    if (i) {
      if (i === 1) console.log('  the TV is not accepting connections yet, retrying for up to 30 s…');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
    }
    const r = run(SDB, ['connect', address], 20000);
    if (!r.timedOut && /connected/i.test(r.out)) return true;
  }
  return false;
}

const NOT_ANSWERING = "The TV isn't answering. Check that it's switched on (not in standby) and on the same network as\n" +
  'this computer. If its address changed, run: TV_IP=<TV address> npm run tv\n' +
  '(the address is in the TV under Settings → General → Network → Network Status → IP Settings).';

// ---------------------------------------------------------------- find Tizen Studio
const home = process.env.TIZEN_HOME || [path.join(os.homedir(), 'tizen-studio'), 'C:\\tizen-studio']
  .find((d) => fs.existsSync(d));
if (!home || !fs.existsSync(home)) {
  fail('Tizen Studio not found. Install it (see README) or set TIZEN_HOME to its folder.');
}
const SDB = path.join(home, 'tools', win ? 'sdb.exe' : 'sdb');
const TIZEN = path.join(home, 'tools', 'ide', 'bin', win ? 'tizen.bat' : 'tizen');
if (!fs.existsSync(SDB) || !fs.existsSync(TIZEN)) fail('Tizen tools not found under ' + home + '.');

// ---------------------------------------------------------------- certificate profile
function activeProfile() {
  const dataDirs = [path.join(os.homedir(), 'tizen-studio-data'), path.join(path.dirname(home), 'tizen-studio-data')];
  for (const d of dataDirs) {
    const f = path.join(d, 'profile', 'profiles.xml');
    if (!fs.existsSync(f)) continue;
    const m = /<profiles[^>]*active="([^"]+)"/.exec(fs.readFileSync(f, 'utf8'));
    if (m) return m[1];
  }
  return null;
}
const cert = process.env.TV_CERT || activeProfile();
if (!cert) fail('No certificate profile found. Create a Samsung certificate in Certificate Manager (see README), or set TV_CERT.');

// ---------------------------------------------------------------- the TV
function devices() {
  return run(SDB, ['devices'], 15000).out.split('\n').slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((p) => p.length >= 3 && p[1] === 'device')
    .map((p) => ({ serial: p[0], name: p[p.length - 1] }));
}

// The last TV installed to, so later runs reconnect to it by themselves (dist/ is not committed).
const LAST_TV = path.join(root, 'dist', '.last-tv');
const lastTv = fs.existsSync(LAST_TV) ? fs.readFileSync(LAST_TV, 'utf8').trim() : '';

step('Finding the TV');
const want = process.env.TV_IP || (devices().length ? '' : lastTv);
if (want) {
  if (!process.env.TV_IP) console.log('  connecting to ' + want + ' (last TV used)');
  if (!connect(want)) fail("Couldn't connect to the TV at " + want + '.\n' + NOT_ANSWERING);
}
let list = devices();
if (!list.length) {
  fail('No TV connected. Check the TV is on with developer mode pointing at this computer, then run\n' +
    '  TV_IP=<TV address> npm run tv\n(the address is in the TV under Settings → General → Network → Network Status → IP Settings).');
}
if (list.length > 1) {
  const pick = want && list.find((d) => d.serial.indexOf(want) === 0);
  if (!pick) fail('More than one device is connected (' + list.map((d) => d.serial).join(', ') + '). Pick one with TV_IP=<address>.');
  list = [pick];
}
const tv = list[0];
const sdb = (args, timeoutMs) => run(SDB, ['-s', tv.serial].concat(args), timeoutMs || 20000);

// sdb keeps listing a TV after it goes to standby, so make sure this one really answers. If it
// doesn't, reconnect once (this also fixes a connection left over from Tizen Studio).
function answers() {
  const r = sdb(['shell', '0', 'is_runnable', APP_ID], 10000);
  return !r.timedOut && r.code === 0 && !/error/i.test(r.out);
}
if (!answers()) {
  console.log('  ' + tv.serial + " isn't answering, reconnecting…");
  run(SDB, ['disconnect', tv.serial], 10000);
  if (!connect(tv.serial.split(':')[0]) || !answers()) fail(NOT_ANSWERING);
}
console.log('  ' + tv.name + ' at ' + tv.serial + ', certificate profile "' + cert + '"');

// ---------------------------------------------------------------- build + package
if (!process.argv.includes('--no-build')) {
  step('Building');
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'build.js')], { stdio: 'inherit' });
  if (r.status !== 0) fail('Build failed.');
}

step('Packaging and signing');
const stage = path.join(root, 'dist', 'tv');
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
for (const f of FILES) fs.cpSync(path.join(root, 'app', f), path.join(stage, f), { recursive: true });
const pkg = run(TIZEN, ['package', '-t', 'wgt', '-s', cert, '--', stage], 120000);
const wgt = fs.readdirSync(stage).find((f) => /\.wgt$/.test(f));
if (pkg.code !== 0 || !wgt) fail('Packaging failed:\n' + pkg.out.trim() + '\n(Is the certificate password saved in Certificate Manager?)');
const local = path.join(stage, 'XtreamPlayer.wgt');
fs.renameSync(path.join(stage, wgt), local);
console.log('  ' + path.relative(root, local) + ' (' + Math.round(fs.statSync(local).size / 1024) + ' KB)');

// ---------------------------------------------------------------- install + launch
step('Installing on the TV');
sdb(['shell', '0', 'kill', PKG_ID]); // a running app can block the install
const remote = REMOTE_TMP + 'XtreamPlayer.wgt';
const push = sdb(['push', local, remote], 60000);
if (push.timedOut) fail(NOT_ANSWERING);
if (push.code !== 0 || /error|fail/i.test(push.out)) fail('Copying the package to the TV failed:\n' + push.out.trim());
const inst = sdb(['shell', '0', 'vd_appinstall', APP_ID, remote], 120000);
if (inst.timedOut) fail(NOT_ANSWERING);
if (!/install completed/i.test(inst.out)) {
  const reason = /reason:\s*(.*)/.exec(inst.out);
  fail('The TV refused the install: ' + (reason ? reason[1].trim() : inst.out.trim()) +
    (/certificate/i.test(inst.out) ? '\nThe certificate must be a Samsung TV certificate that includes this TV (see README).' : ''));
}
console.log('  installed');

step('Starting the app');
const start = run(TIZEN, ['run', '-p', APP_ID, '-t', tv.name], 60000);
if (!/successfully launched/i.test(start.out)) fail('Installed, but starting it failed:\n' + start.out.trim());
fs.writeFileSync(LAST_TV, tv.serial.split(':')[0]);
console.log('\n✓ Xtream Player is running on ' + tv.name + '.');
