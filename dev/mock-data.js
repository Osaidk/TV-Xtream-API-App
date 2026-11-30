// Deterministic fake catalog for the simulator. All names are made up.
let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));

const ADJ = ['Silent', 'Golden', 'Broken', 'Hidden', 'Last', 'Midnight', 'Crimson', 'Distant', 'Frozen', 'Electric', 'Lonely', 'Wild', 'Secret', 'Northern', 'Burning', 'Paper', 'Iron', 'Glass', 'Velvet', 'Hollow'];
const NOUN = ['Harbor', 'Signal', 'Garden', 'Empire', 'River', 'Station', 'Promise', 'Frontier', 'Orchard', 'Lantern', 'Compass', 'Tide', 'Kingdom', 'Echo', 'Canyon', 'Horizon', 'Atlas', 'Voyage', 'Summit', 'Mirror'];
const NAMES = ['Ava Moreno', 'Liam Okafor', 'Maya Lindqvist', 'Noah Petrov', 'Zara Haddad', 'Ethan Clarke', 'Lena Novak', 'Omar Rahimi', 'Iris Tanaka', 'Felix Brandt'];
const PLOT_A = ['A retired detective', 'Two estranged siblings', 'A young engineer', 'An unlikely crew', 'A small-town teacher', 'A brilliant chef', 'A rookie pilot', 'An exiled prince'];
const PLOT_B = ['uncovers a secret that could change everything', 'must cross the country before winter', 'gets one last chance at redemption', 'is pulled into a dangerous game', 'tries to save the family business', 'discovers a map to a forgotten city'];
const SHOWS = ['Morning Briefing', 'World Report', 'Market Watch', 'Matchday Live', 'Highlights Tonight', 'The Kitchen Table', 'Wild Planet', 'Late Show', 'Weather Update', 'Cartoon Hour', 'Top 40 Countdown', 'Documentary Hour', 'Evening News', 'Talk of the Town', 'Classic Cinema'];

const LIVE_CATS = [
  ['1', 'News', 'News', 24], ['2', 'Sports', 'Sport', 30], ['3', 'Entertainment', 'Plus', 40], ['4', 'Movies', 'Cinema', 26],
  ['5', 'Kids', 'Kids', 18], ['6', 'Music', 'Music', 16], ['7', 'Documentary', 'Docs', 14], ['8', 'International', 'World', 60],
  ['9', 'Big pack (2,500 channels)', 'Channel', 2500], ['10', 'Test channels', 'Test', 0],
];
const BRANDS = ['Orbit', 'Meridian', 'Nova', 'Prime', 'Vista', 'Metro', 'Aurora', 'Summit', 'Pulse', 'Zenith', 'Harbor', 'Atlas'];
const VOD_CATS = [['101', 'Action'], ['102', 'Comedy'], ['103', 'Drama'], ['104', 'Sci-Fi'], ['105', 'Family'], ['106', 'Documentary']];
const SERIES_CATS = [['201', 'Drama'], ['202', 'Comedy'], ['203', 'Crime'], ['204', 'Kids']];

const SCALE = Number(process.env.MOCK_SCALE || 1); // grow the big categories to stress-test
LIVE_CATS.find((c) => c[0] === '9')[1] = `Big pack (${(2500 * SCALE).toLocaleString('en-US')} channels)`;
LIVE_CATS.find((c) => c[0] === '9')[3] = 2500 * SCALE;
VOD_CATS.push(['199', `Big library (${(3000 * SCALE).toLocaleString('en-US')} movies)`]);

let db = null;
function build(base) {
  seed = 42;
  const img = (kind, id, t) => `${base}/img/${kind}/${id}.svg?t=${encodeURIComponent(t)}`;
  const liveCats = LIVE_CATS.map(([id, name]) => ({ category_id: id, category_name: name, parent_id: 0 }));
  const live = [];
  let num = 1;
  let sid = 1000;
  LIVE_CATS.forEach(([cid, , word, n]) => {
    for (let i = 0; i < n; i++) {
      const name = cid === '9' ? `${pick(BRANDS)} ${word} ${i + 1}` : `${BRANDS[i % BRANDS.length]} ${word}${i >= BRANDS.length ? ' ' + (Math.floor(i / BRANDS.length) + 1) : ''}${i % 5 === 0 ? ' HD' : ''}`;
      const id = sid++;
      live.push({ num: num++, name, stream_type: 'live', stream_id: id, stream_icon: i % 7 === 3 ? '' : img('logo', id, name), epg_channel_id: `ch${id}`,
        added: '1700000000', category_id: cid, custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0 });
    }
  });
  live.push({ num: num++, name: 'Working Test Channel', stream_type: 'live', stream_id: 9001, stream_icon: img('logo', 9001, 'Working Test'), epg_channel_id: '', added: '1700000000', category_id: '10', tv_archive: 0 });
  live.push({ num: num++, name: 'Broken Test Channel (404)', stream_type: 'live', stream_id: 9002, stream_icon: '', epg_channel_id: '', added: '1700000000', category_id: '10', tv_archive: 0, broken: true });

  const vodCats = VOD_CATS.map(([id, name]) => ({ category_id: id, category_name: name, parent_id: 0 }));
  const vod = [];
  let vid = 5000;
  VOD_CATS.forEach(([cid]) => {
    const count = cid === '199' ? 3000 * SCALE : 48;
    for (let i = 0; i < count; i++) {
      const name = `The ${pick(ADJ)} ${pick(NOUN)}`;
      const id = vid++;
      const year = int(1985, 2026);
      vod.push({ num: vod.length + 1, name: `${name} (${year})`, stream_type: 'movie', stream_id: id, stream_icon: i % 11 === 5 ? '' : img('poster', id, name),
        rating: (int(45, 89) / 10).toFixed(1), rating_5based: 0, added: String(1700000000 + id), category_id: cid, container_extension: 'mp4', custom_sid: '', direct_source: '',
        _plot: `${pick(PLOT_A)} ${pick(PLOT_B)}.`, _year: year, _cast: [pick(NAMES), pick(NAMES), pick(NAMES)].join(', '), _dir: pick(NAMES) });
    }
  });

  const seriesCats = SERIES_CATS.map(([id, name]) => ({ category_id: id, category_name: name, parent_id: 0 }));
  const series = [];
  let srid = 7000;
  SERIES_CATS.forEach(([cid, cname]) => {
    for (let i = 0; i < 18; i++) {
      const name = `${pick(ADJ)} ${pick(NOUN)}`;
      const id = srid++;
      series.push({ num: series.length + 1, name, series_id: id, cover: img('poster', id, name), plot: `${pick(PLOT_A)} ${pick(PLOT_B)}.`, cast: [pick(NAMES), pick(NAMES)].join(', '),
        director: pick(NAMES), genre: cname, releaseDate: `${int(2008, 2026)}-0${int(1, 9)}-1${int(0, 9)}`, last_modified: '1700000000', rating: (int(55, 92) / 10).toFixed(1),
        rating_5based: 0, backdrop_path: [img('backdrop', id, name)], youtube_trailer: '', episode_run_time: String(int(22, 58)), category_id: cid,
        _seasons: int(1, 4), _eps: int(6, 10) });
    }
  });
  return { base, liveCats, live, vodCats, vod, seriesCats, series };
}

exports.get = (base) => {
  if (!db || db.base !== base) db = build(base);
  return db;
};

exports.vodInfo = (db, id) => {
  const m = db.vod.find((v) => String(v.stream_id) === String(id));
  if (!m) return null;
  const secs = 5400 + (m.stream_id % 40) * 60;
  return {
    info: { movie_image: m.stream_icon, tmdb_id: '', name: m.name, o_name: m.name, plot: m._plot + ' ' + 'Shot across three continents, it is a story about trust, loss and finding your way home.',
      cast: m._cast, director: m._dir, genre: db.vodCats.find((c) => c.category_id === m.category_id).category_name, releasedate: `${m._year}-05-12`,
      duration_secs: secs, duration: new Date(secs * 1000).toISOString().slice(11, 19), rating: m.rating,
      backdrop_path: [`${db.base}/img/backdrop/${m.stream_id}.svg?t=${encodeURIComponent(m.name)}`] },
    movie_data: { stream_id: m.stream_id, name: m.name, added: m.added, category_id: m.category_id, container_extension: 'mp4' },
  };
};

exports.seriesInfo = (db, id) => {
  const s = db.series.find((x) => String(x.series_id) === String(id));
  if (!s) return null;
  const seasons = [];
  const episodes = {};
  let local = 1;
  const pr = (n) => { let x = s.series_id * 31 + n; x = (x * 1103515245 + 12345) % 2147483648; return x; };
  for (let sn = 1; sn <= s._seasons; sn++) {
    seasons.push({ season_number: sn, name: `Season ${sn}`, episode_count: s._eps, cover: s.cover });
    episodes[sn] = [];
    for (let e = 1; e <= s._eps; e++) {
      const r = pr(sn * 100 + e);
      episodes[sn].push({ id: String(s.series_id * 1000 + local++), episode_num: e, title: `${ADJ[r % ADJ.length]} ${NOUN[(r >> 5) % NOUN.length]}`, container_extension: 'mp4',
        info: { duration_secs: Number(s.episode_run_time) * 60, plot: `${PLOT_A[r % PLOT_A.length]} ${PLOT_B[(r >> 3) % PLOT_B.length]}.`, movie_image: '' }, season: sn });
    }
  }
  return { seasons, info: { name: s.name, cover: s.cover, plot: s.plot, cast: s.cast, director: s.director, genre: s.genre, releaseDate: s.releaseDate, rating: s.rating, backdrop_path: s.backdrop_path }, episodes };
};

exports.epg = (db, streamId, limit) => {
  const id = Number(streamId);
  if (!id || id >= 9000) return [];
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
  const slot = 30 * 60;
  const now = Math.floor(Date.now() / 1000);
  let start = now - (now % slot) - slot * (id % 2);
  const out = [];
  for (let i = 0; i < limit; i++) {
    const len = slot * (1 + ((id + i) % 2));
    const title = SHOWS[(id + i * 7) % SHOWS.length];
    const fmt = (t) => new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 19);
    out.push({ id: String(id * 100 + i), epg_id: String(id), title: b64(title), lang: 'en', start: fmt(start), end: fmt(start + len),
      description: b64(`${title}: ${PLOT_A[(id + i) % PLOT_A.length]} ${PLOT_B[(id + i) % PLOT_B.length]}.`), channel_id: `ch${id}`,
      start_timestamp: String(start), stop_timestamp: String(start + len) });
    start += len;
  }
  return out;
};

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
exports.svg = (kind, id, title) => {
  let h = 0;
  for (const ch of String(id) + title) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const h2 = (h + 50) % 360;
  if (kind === 'logo') {
    const words = title.split(/\s+/).filter(Boolean);
    const ini = ((words[0] || '?')[0] + (words[1] ? words[1][0] : '')).toUpperCase();
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="22" fill="hsl(${h},60%,45%)"/><circle cx="92" cy="28" r="10" fill="#fff" opacity=".35"/><text x="60" y="76" font-family="Arial" font-weight="700" font-size="44" fill="#fff" text-anchor="middle">${esc(ini)}</text></svg>`;
  }
  const w = kind === 'poster' ? 400 : 1280;
  const ht = kind === 'poster' ? 600 : 720;
  const words = title.split(/\s+/);
  const lines = [];
  words.forEach((wd) => { const l = lines[lines.length - 1]; if (l && (l + ' ' + wd).length <= 12) lines[lines.length - 1] = l + ' ' + wd; else lines.push(wd); });
  const fs = kind === 'poster' ? 52 : 80;
  const y0 = ht * 0.62 - (lines.length - 1) * fs * 0.6;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${ht}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},55%,38%)"/><stop offset="1" stop-color="hsl(${h2},60%,14%)"/></linearGradient></defs>` +
    `<rect width="${w}" height="${ht}" fill="url(#g)"/><circle cx="${w * 0.72}" cy="${ht * 0.28}" r="${w * 0.22}" fill="hsl(${h2},70%,70%)" opacity=".25"/>` +
    `<path d="M0 ${ht * 0.8} Q ${w * 0.5} ${ht * 0.62} ${w} ${ht * 0.78} V ${ht} H 0 Z" fill="#000" opacity=".35"/>` +
    lines.map((l, i) => `<text x="${w / 2}" y="${y0 + i * fs * 1.15}" font-family="Georgia,serif" font-weight="700" font-size="${fs}" fill="#fff" text-anchor="middle">${esc(l)}</text>`).join('') + '</svg>';
};
