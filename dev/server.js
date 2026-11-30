// Simulator server (Node, no dependencies):
//   :8080  serves the TV app with simulated Samsung APIs injected (AVPlay → <video>)
//          + /proxy?url=…  relay so the app can use a REAL provider from Chrome (see below)
//   :8081  a fake Xtream Codes provider with generated channels, movies, series, EPG and test streams
// Login for the fake provider: server http://localhost:8081, username demo, password demo
//
// Why the relay: Chrome won't let a web page read data or streams from another server unless that
// server allows it (CORS), and IPTV servers usually don't. The TV has no such restriction. In the
// simulator, API calls and live streams go through this local relay instead. Both servers only listen
// on 127.0.0.1, so nothing else on your network can use the relay.
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const data = require('./mock-data');

const ROOT = path.join(__dirname, '..');
const APP_PORT = Number(process.env.APP_PORT || 8080);
const API_PORT = Number(process.env.API_PORT || 8081);
const DELAY = Number(process.env.DELAY || 120); // simulated network latency (ms)
const USER = 'demo';
const FORMATS = (process.env.MOCK_FORMATS || 'm3u8,ts').split(','); // e.g. MOCK_FORMATS=m3u8 to emulate an HLS-only account
const PASS = 'demo';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.mp4': 'video/mp4', '.ts': 'video/mp2t', '.m3u8': 'application/vnd.apple.mpegurl', '.xml': 'application/xml' };

function sendFile(req, res, file, extraHeaders) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('Not found'); return; }
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const headers = Object.assign({ 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' }, extraHeaders || {});
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Number(range[2]) : st.size - 1;
      res.writeHead(206, Object.assign(headers, { 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 }));
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, Object.assign(headers, { 'Content-Length': st.size }));
      fs.createReadStream(file).pipe(res);
    }
  });
}

// ------------------------------------------------------------------ relay for real providers
const CORS_ALL = { 'Access-Control-Allow-Origin': '*' };
const PLAYLIST_MAX = 5 * 1024 * 1024;

function proxyUrl(target) {
  return '/proxy?url=' + encodeURIComponent(target);
}

// HLS playlists list their segments by (often relative) URL: point every one at the relay too.
function rewritePlaylist(text, base) {
  const abs = (x) => proxyUrl(new URL(x, base).href);
  return text.split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (!t) return line;
    if (t[0] === '#') return line.replace(/URI="([^"]+)"/g, (m, uri) => 'URI="' + abs(uri) + '"');
    return abs(t);
  }).join('\n');
}

function relay(target, req, res, hops) {
  let u;
  try { u = new URL(target); } catch (e) { res.writeHead(400, CORS_ALL); res.end('Bad URL'); return; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') { res.writeHead(400, CORS_ALL); res.end('Only http(s)'); return; }
  // Some providers only accept certain players; try e.g. RELAY_UA="VLC/3.0.20 LibVLC/3.0.20" npm run dev
  const headers = { 'User-Agent': process.env.RELAY_UA || req.headers['user-agent'] || 'Mozilla/5.0', Accept: '*/*' };
  if (req.headers.range) headers.Range = req.headers.range;
  const up = (u.protocol === 'https:' ? https : http).request(u, { method: 'GET', headers }, (ur) => {
    // Providers commonly redirect live streams to another server; follow here so Chrome never sees it.
    if ([301, 302, 303, 307, 308].indexOf(ur.statusCode) > -1 && ur.headers.location && hops < 6) {
      ur.resume();
      relay(new URL(ur.headers.location, u).href, req, res, hops + 1);
      return;
    }
    const type = ur.headers['content-type'] || '';
    // Log host + status only: the path contains your username and password.
    const what = /player_api\.php/.test(u.pathname) ? 'api' : (u.pathname.match(/\.(\w+)$/) || [, 'stream'])[1];
    if (what !== 'api' || ur.statusCode >= 400) console.log(`relay  ${ur.statusCode}  ${u.host}  ${what}  ${type || ''}`);
    if (ur.statusCode >= 400) {
      // Show the server's own explanation, if it sent one (e.g. "max connections reached").
      let body = '';
      ur.on('data', (c) => { if (body.length < 300) body += c.toString('utf8'); });
      ur.on('end', () => {
        const text = body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
        if (text) console.log(`       server says: ${text}`);
        if (ur.statusCode === 403 && what === 'ts') console.log('       tip: in the app, Settings → Live stream format → HLS, or check Connections in Settings.');
        res.writeHead(ur.statusCode, CORS_ALL);
        res.end(body);
      });
      return;
    }
    const out = Object.assign({ 'Content-Type': type || 'application/octet-stream', 'Cache-Control': 'no-cache' }, CORS_ALL);
    const playlist = ur.statusCode < 400 && (/mpegurl/i.test(type) || /\.m3u8(\?|$)/i.test(u.pathname));
    if (playlist) {
      const chunks = [];
      let size = 0;
      ur.on('data', (c) => { size += c.length; if (size <= PLAYLIST_MAX) chunks.push(c); });
      ur.on('end', () => {
        const body = rewritePlaylist(Buffer.concat(chunks).toString('utf8'), u.href);
        res.writeHead(ur.statusCode, out);
        res.end(body);
      });
      return;
    }
    ['content-length', 'content-range', 'accept-ranges'].forEach((h) => { if (ur.headers[h]) out[h] = ur.headers[h]; });
    res.writeHead(ur.statusCode, out);
    ur.pipe(res);
  });
  up.setTimeout(20000, () => up.destroy(new Error('timed out')));
  up.on('error', (e) => {
    console.log(`relay  ERROR  ${u.host}  ${e.message}`);
    if (!res.headersSent) res.writeHead(502, CORS_ALL);
    res.end();
  });
  // Channel changed or player closed: drop the upstream connection right away, so it doesn't
  // count against the provider's connection limit.
  res.on('close', () => up.destroy());
  up.end();
}

// ------------------------------------------------------------------ app server
const appServer = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/proxy') return relay(url.searchParams.get('url') || '', req, res, 0);
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (p === '/index.html') {
    let html = fs.readFileSync(path.join(ROOT, 'app/index.html'), 'utf8');
    html = html.replace('<script src="$WEBAPIS/webapis/webapis.js"></script>',
      '<style>#av-player{visibility:hidden}html{background:#000}</style><script src="/sim/hls.min.js"></script><script src="/sim/mpegts.js"></script><script src="/sim/tizen-sim.js"></script>');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(html);
    return;
  }
  const sim = {
    '/sim/hls.min.js': 'node_modules/hls.js/dist/hls.min.js',
    '/sim/mpegts.js': 'node_modules/mpegts.js/dist/mpegts.js',
    '/sim/tizen-sim.js': 'dev/tizen-sim.js',
  };
  if (sim[p]) return sendFile(req, res, path.join(ROOT, sim[p]));
  const file = path.normalize(path.join(ROOT, 'app', p));
  if (!file.startsWith(path.join(ROOT, 'app'))) { res.writeHead(403); res.end(); return; }
  sendFile(req, res, file);
});
listen(appServer, APP_PORT, () => console.log(`TV app simulator:  http://localhost:${APP_PORT}`));

// ------------------------------------------------------------------ fake Xtream provider
const CORS = { 'Access-Control-Allow-Origin': '*' };
function json(res, obj) {
  setTimeout(() => {
    res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, CORS));
    res.end(JSON.stringify(obj));
  }, DELAY);
}
const byCat = (list, cat) => (cat ? list.filter((x) => x.category_id === cat) : list);

const apiServer = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const q = url.searchParams;
  const base = `http://${req.headers.host}`;
  const db = data.get(base);

  if (p === '/player_api.php') {
    const ok = q.get('username') === USER && q.get('password') === PASS;
    const action = q.get('action');
    if (!action) {
      return json(res, ok ? {
        user_info: { username: USER, password: PASS, message: 'Welcome to the simulator', auth: 1, status: 'Active', exp_date: String(Math.floor(Date.UTC(2027, 5, 30) / 1000)),
          is_trial: '0', active_cons: '0', created_at: '1700000000', max_connections: '2', allowed_output_formats: FORMATS },
        server_info: { url: req.headers.host.split(':')[0], port: String(API_PORT), https_port: '', server_protocol: 'http', rtmp_port: '', timezone: 'UTC',
          timestamp_now: Math.floor(Date.now() / 1000), time_now: new Date().toISOString().replace('T', ' ').slice(0, 19) },
      } : { user_info: { auth: 0 } });
    }
    if (!ok) return json(res, { user_info: { auth: 0 } });
    const cat = q.get('category_id');
    switch (action) {
      case 'get_live_categories': return json(res, db.liveCats);
      case 'get_live_streams': return json(res, byCat(db.live, cat));
      case 'get_vod_categories': return json(res, db.vodCats);
      case 'get_vod_streams': return json(res, byCat(db.vod, cat));
      case 'get_series_categories': return json(res, db.seriesCats);
      case 'get_series': return json(res, byCat(db.series, cat));
      case 'get_vod_info': return json(res, data.vodInfo(db, q.get('vod_id')) || []);
      case 'get_series_info': return json(res, data.seriesInfo(db, q.get('series_id')) || []);
      case 'get_short_epg': return json(res, { epg_listings: data.epg(db, q.get('stream_id'), Number(q.get('limit') || 4)) });
      default: return json(res, []);
    }
  }

  // Images: /img/{poster|backdrop|logo}/{id}.svg?t=Title
  let m = /^\/img\/(poster|backdrop|logo)\/([\w-]+)\.svg$/.exec(p);
  if (m) {
    res.writeHead(200, Object.assign({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=3600' }, CORS));
    res.end(data.svg(m[1], m[2], q.get('t') || ''));
    return;
  }

  // Streams: /live|movie|series/{user}/{pass}/{id}.{ext}
  m = /^\/(live|movie|series)\/([^/]+)\/([^/]+)\/(\d+)\.(\w+)$/.exec(p);
  if (m) {
    const [, type, u, pw, id, ext] = m;
    if (decodeURIComponent(u) !== USER || decodeURIComponent(pw) !== PASS) { res.writeHead(403, CORS); res.end(); return; }
    if (type === 'live') {
      const ch = db.live.find((c) => String(c.stream_id) === id);
      if (!ch || ch.broken) { res.writeHead(404, CORS); res.end(); return; }
      if (FORMATS.indexOf(ext) < 0 || process.env.MOCK_REFUSE === ext) { res.writeHead(403, CORS); res.end('Output format not allowed'); return; }
      const v = (Number(id) % 3) + 1;
      if (ext === 'm3u8') {
        res.writeHead(302, Object.assign({ Location: `/media/hls${v}/index.m3u8` }, CORS));
        res.end();
        return;
      }
      return sendFile(req, res, path.join(__dirname, `media/live${v}.ts`), CORS);
    }
    return sendFile(req, res, path.join(__dirname, 'media/movie.mp4'), CORS);
  }
  if (p.startsWith('/media/')) {
    const file = path.normalize(path.join(__dirname, p));
    if (!file.startsWith(path.join(__dirname, 'media'))) { res.writeHead(403); res.end(); return; }
    return sendFile(req, res, file, CORS);
  }
  res.writeHead(404, CORS);
  res.end('Not found');
});
listen(apiServer, API_PORT, () => console.log(`Fake Xtream server: http://localhost:${API_PORT}  (user: ${USER} / pass: ${PASS})`));
console.log('Press Ctrl+C (or Ctrl+Z) to stop.');

// ------------------------------------------------------------------ start / stop
function listen(server, port, ready) {
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.error(`\nPort ${port} is already in use, probably by a simulator that is still running`);
      console.error('(for example one paused with Ctrl+Z). Stop it, then run this again:');
      console.error(`  macOS/Linux:  kill $(lsof -ti tcp:${port})`);
      console.error(`  Windows:      netstat -ano | findstr :${port}   then   taskkill /PID <pid> /F\n`);
    } else console.error(e);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', ready);
}

// Stop for real on Ctrl+C, and also on Ctrl+Z: in a terminal Ctrl+Z only pauses a program,
// which would keep ports 8080/8081 and any relayed provider streams open in the background.
let stopping = false;
function stop(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`\nStopping simulator (${signal})…`);
  [appServer, apiServer].forEach((s) => {
    s.close();
    if (s.closeAllConnections) s.closeAllConnections(); // also ends open live-stream relays
  });
  process.exit(0);
}
['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGTSTP'].forEach((sig) => {
  try { process.on(sig, () => stop(sig)); } catch (e) { /* signal not available on this OS */ }
});
