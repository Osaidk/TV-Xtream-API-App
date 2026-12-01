// Xtream Codes API client.
import { num, b64 } from './util.js';

const TIMEOUT = 25000;

// Accepts "host:port", "http://host:port/", or a full M3U link like
// http://host:port/get.php?username=U&password=P&type=m3u_plus
export function parseServerInput(input) {
  let s = String(input || '').trim();
  if (!s) return { server: '' };
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  const out = {};
  const q = s.indexOf('?');
  if (q > -1) {
    const params = new URLSearchParams(s.slice(q + 1));
    if (params.get('username')) out.username = params.get('username');
    if (params.get('password')) out.password = params.get('password');
    s = s.slice(0, q);
  }
  s = s.replace(/\/(get|player_api|xmltv|panel_api)\.php$/i, '').replace(/\/+$/, '');
  out.server = s;
  return out;
}

function withTimeout(promise, ms) {
  // AbortController is not available on older Tizen (Chromium 56), so race a timer.
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new XtreamError('The server took too long to respond.', 'timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export class XtreamError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

const arr = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v).map((k) => v[k]) : []);
const str = (v) => (v == null ? '' : String(v));
const yearOf = (...vals) => {
  for (const v of vals) {
    const m = /(19|20)\d\d/.exec(str(v));
    if (m) return m[0];
  }
  return '';
};
const rating = (v) => {
  const n = num(v, 0);
  return n > 0 ? (Math.round(n * 10) / 10).toFixed(1) : '';
};

export function normLive(s) {
  return {
    kind: 'live',
    id: str(s.stream_id),
    num: num(s.num, 0),
    name: str(s.name).trim() || 'Channel ' + s.stream_id,
    logo: str(s.stream_icon),
    catId: str(s.category_id),
  };
}
export function normMovie(s) {
  return {
    kind: 'movie',
    id: str(s.stream_id),
    name: str(s.name).trim(),
    poster: str(s.stream_icon || s.cover),
    rating: rating(s.rating),
    ext: str(s.container_extension) || 'mp4',
    catId: str(s.category_id),
    year: yearOf(s.year, s.releasedate, s.name),
  };
}
export function normSeries(s) {
  return {
    kind: 'series',
    id: str(s.series_id),
    name: str(s.name).trim(),
    poster: str(s.cover),
    rating: rating(s.rating),
    catId: str(s.category_id),
    year: yearOf(s.releaseDate, s.release_date, s.year),
  };
}
function normCat(c) {
  return { id: str(c.category_id), name: str(c.category_name).trim() || 'Untitled' };
}

const LISTS = { kind: 'list', n: 8 };
const DETAILS = { kind: 'details', n: 20 };
const GUIDE = { kind: 'epg', n: 150 };

export class Xtream {
  constructor(account) {
    this.server = account.server;
    this.username = account.username;
    this.password = account.password;
    this.cache = new Map(); // LRU of *normalized* results; raw server JSON is never kept
    this.userInfo = null;
    this.serverInfo = null;
  }

  url(params) {
    const q = ['username=' + encodeURIComponent(this.username), 'password=' + encodeURIComponent(this.password)];
    Object.keys(params || {}).forEach((k) => {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') q.push(k + '=' + encodeURIComponent(params[k]));
    });
    return this.server + '/player_api.php?' + q.join('&');
  }

  request(params) {
    return withTimeout(fetch(this.url(params), { credentials: 'omit' }), TIMEOUT)
      .catch((e) => {
        if (e instanceof XtreamError) throw e;
        throw new XtreamError("Can't reach the server. Check the address and your internet connection.", 'network');
      })
      .then((res) => {
        if (res.status === 401 || res.status === 403) throw new XtreamError('The server rejected this login.', 'auth');
        if (!res.ok) throw new XtreamError('Server error (HTTP ' + res.status + ').', 'http');
        return res.json().catch(() => {
          throw new XtreamError("The server didn't return valid data. Is this an Xtream Codes server?", 'parse');
        });
      });
  }

  // Memoize a normalized result. Big lists are the main memory cost on a TV, so only the
  // most recently used ones are kept (Map iteration order = insertion order = LRU).
  cached(key, ttlMs, max, fn) {
    const hit = this.cache.get(key);
    if (hit && (!ttlMs || Date.now() - hit.t < ttlMs)) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit.p;
    }
    const entry = { p: fn(), t: Date.now(), kind: max.kind };
    this.cache.set(key, entry);
    entry.p.catch(() => { if (this.cache.get(key) === entry) this.cache.delete(key); });
    let count = 0;
    this.cache.forEach((e) => { if (e.kind === max.kind) count++; });
    for (const [k, e] of this.cache) {
      if (count <= max.n) break;
      if (e.kind === max.kind && k !== key) { this.cache.delete(k); count--; }
    }
    return entry.p;
  }

  clearCache() {
    this.cache.clear();
    this.liveIdx = null;
  }

  async login() {
    const data = await this.request({});
    const u = data && data.user_info;
    if (!u) throw new XtreamError("The server didn't return account info. Is this an Xtream Codes server?", 'parse');
    if (num(u.auth, 0) !== 1) throw new XtreamError('Wrong username or password.', 'auth');
    const status = str(u.status);
    if (status && status.toLowerCase() !== 'active') throw new XtreamError('This account is ' + status.toLowerCase() + '.', 'status');
    this.userInfo = u;
    this.serverInfo = data.server_info || {};
    return data;
  }

  accountSummary() {
    const u = this.userInfo || {};
    const exp = num(u.exp_date, 0);
    return {
      username: str(u.username || this.username),
      status: str(u.status || 'Active'),
      expires: exp ? new Date(exp * 1000) : null,
      maxConnections: str(u.max_connections || ''),
      activeConnections: str(u.active_cons || ''),
      formats: arr(u.allowed_output_formats).map(str),
    };
  }

  list(action, params, norm) {
    return this.cached(action + ':' + (params.category_id || ''), 0, LISTS, () =>
      this.request(Object.assign({ action }, params)).then((l) => arr(l).map(norm)));
  }

  liveCategories() { return this.list('get_live_categories', {}, normCat); }
  vodCategories() { return this.list('get_vod_categories', {}, normCat); }
  seriesCategories() { return this.list('get_series_categories', {}, normCat); }
  // Every channel in one request, grouped by category. Fetched once in the background at start-up:
  // it gives each category's channel count up front, and opening a category is then just a
  // lookup (no request per category). Kept outside the LRU so browsing movies can't evict it.
  liveIndex() {
    if (!this.liveIdx) {
      const p = this.liveIdx = this.request({ action: 'get_live_streams' }).then((l) => {
        const all = arr(l).map(normLive);
        const by = {};
        for (let i = 0; i < all.length; i++) (by[all[i].catId] || (by[all[i].catId] = [])).push(all[i]);
        return { all, by };
      });
      p.catch(() => { if (this.liveIdx === p) this.liveIdx = null; });
    }
    return this.liveIdx;
  }
  // Falls back to asking for the one category if the full list can't be loaded (e.g. it times out).
  liveStreams(catId) {
    return this.liveIndex().then((ix) => (catId ? ix.by[catId] || [] : ix.all),
      () => this.list('get_live_streams', { category_id: catId }, normLive));
  }
  vodStreams(catId) { return this.list('get_vod_streams', { category_id: catId }, normMovie); }
  seriesList(catId) { return this.list('get_series', { category_id: catId }, normSeries); }

  vodInfo(id) {
    return this.cached('vod:' + id, 0, DETAILS, () => this.request({ action: 'get_vod_info', vod_id: id }).then((d) => this.parseVod(d, id)));
  }

  parseVod(d, id) {
    const i = (d && d.info) || {};
    const m = (d && d.movie_data) || {};
    const backdrop = arr(i.backdrop_path)[0] || '';
    return {
      kind: 'movie',
      id: str(m.stream_id || id),
      name: str(m.name || i.name).trim(),
      poster: str(i.movie_image || i.cover_big),
      backdrop: str(backdrop || i.movie_image),
      plot: str(i.plot || i.description),
      cast: str(i.cast || i.actors),
      director: str(i.director),
      genre: str(i.genre),
      year: yearOf(i.releasedate, i.release_date, i.year),
      duration: num(i.duration_secs, 0),
      rating: rating(i.rating),
      ext: str(m.container_extension) || 'mp4',
    };
  }

  seriesInfo(id) {
    return this.cached('series:' + id, 0, DETAILS, () => this.request({ action: 'get_series_info', series_id: id }).then((d) => this.parseSeries(d, id)));
  }

  parseSeries(d, id) {
    const i = (d && d.info) || {};
    const eps = (d && d.episodes) || {};
    // `episodes` is usually an object keyed by season number, but some panels return an array of arrays.
    const bySeason = {};
    arr(eps).forEach((list, idx) => {
      arr(list).forEach((e) => {
        const sn = num(e.season, num(Object.keys(eps)[idx], idx + 1));
        (bySeason[sn] = bySeason[sn] || []).push({
          kind: 'episode',
          id: str(e.id),
          num: num(e.episode_num, 0),
          season: sn,
          title: str(e.title).trim(),
          ext: str(e.container_extension) || 'mp4',
          duration: num(e.info && e.info.duration_secs, 0),
          plot: str(e.info && e.info.plot),
          image: str(e.info && e.info.movie_image),
        });
      });
    });
    const seasonMeta = {};
    arr(d && d.seasons).forEach((s) => { seasonMeta[num(s.season_number, 0)] = s; });
    const seasons = Object.keys(bySeason).map(Number).sort((a, b) => a - b).map((n) => ({
      num: n,
      name: (seasonMeta[n] && str(seasonMeta[n].name).trim()) || 'Season ' + n,
      episodes: bySeason[n].sort((a, b) => a.num - b.num),
    }));
    return {
      kind: 'series',
      id: str(id),
      name: str(i.name).trim(),
      poster: str(i.cover),
      backdrop: str(arr(i.backdrop_path)[0] || i.cover),
      plot: str(i.plot),
      cast: str(i.cast),
      director: str(i.director),
      genre: str(i.genre),
      year: yearOf(i.releaseDate, i.release_date),
      rating: rating(i.rating),
      seasons,
    };
  }

  shortEpg(streamId, limit) {
    limit = limit || 4;
    // One request serves both the list panel (4 entries) and the player OSD (2).
    return this.cached('epg:' + streamId, 5 * 60 * 1000, GUIDE, () =>
      this.request({ action: 'get_short_epg', stream_id: streamId, limit: 4 }).then((d) => this.parseEpg(d)))
      .then((list) => { const now = Date.now() / 1000; return list.filter((e) => e.end > now).slice(0, limit); });
  }

  parseEpg(d) {
    return arr(d && d.epg_listings)
      .map((e) => ({
        title: b64(e.title),
        desc: b64(e.description),
        start: num(e.start_timestamp, Date.parse(str(e.start).replace(' ', 'T')) / 1000),
        end: num(e.stop_timestamp, Date.parse(str(e.end).replace(' ', 'T')) / 1000),
      }))
      .filter((e) => e.title)
      .sort((a, b) => a.start - b.start);
  }

  // Live format to request: the user's choice, unless the provider says this account doesn't allow it
  // (requesting a disallowed format gets refused with HTTP 403).
  liveFormat(preferred) {
    const allowed = this.accountSummary().formats.map((f) => f.toLowerCase());
    if (!allowed.length || allowed.indexOf(preferred) > -1) return preferred;
    if (allowed.indexOf('m3u8') > -1) return 'm3u8';
    if (allowed.indexOf('ts') > -1) return 'ts';
    return preferred;
  }

  liveUrl(id, ext) { return this.streamUrl('live', id, ext || 'ts'); }
  movieUrl(id, ext) { return this.streamUrl('movie', id, ext || 'mp4'); }
  episodeUrl(id, ext) { return this.streamUrl('series', id, ext || 'mp4'); }
  streamUrl(type, id, ext) {
    return this.server + '/' + type + '/' + encodeURIComponent(this.username) + '/' + encodeURIComponent(this.password) + '/' + id + '.' + ext;
  }
}
