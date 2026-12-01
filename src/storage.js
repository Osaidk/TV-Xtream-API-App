// Persistent state in localStorage (survives app restarts on the TV).
// Values are read from localStorage once and then kept in memory: localStorage is slow on TVs,
// and lists ask "is this a favorite?" for every row they draw.
const P = 'xtp.';
const mem = {};
const favIds = {}; // kind -> { id: true }, rebuilt when that favorites list changes

function get(key, def) {
  if (key in mem) return mem[key] === undefined ? def : mem[key];
  let v;
  try {
    const raw = localStorage.getItem(P + key);
    v = raw == null ? undefined : JSON.parse(raw);
  } catch (e) {
    v = undefined;
  }
  mem[key] = v;
  return v === undefined ? def : v;
}
function set(key, val) {
  mem[key] = val;
  if (key.indexOf('fav.') === 0) delete favIds[key.slice(4)];
  try {
    localStorage.setItem(P + key, JSON.stringify(val));
  } catch (e) { /* storage full or unavailable */ }
}
function remove(key) {
  delete mem[key];
  try { localStorage.removeItem(P + key); } catch (e) { /* ignore */ }
}

export const store = {
  get account() { return get('account', null); },
  set account(a) {
    if (a) set('account', a);
    else { remove('account'); remove('userInfo'); }
  },
  // Last account info from the server, so the app can open instantly and re-check in the background.
  get userInfo() { return get('userInfo', null); },
  set userInfo(u) { set('userInfo', u); },

  settings() {
    const s = get('settings', {});
    return { liveFormat: s.liveFormat || 'ts' };
  },
  setSetting(k, v) {
    const s = get('settings', {});
    s[k] = v;
    set('settings', s);
  },

  // ---- favourites: { live: [item], movie: [item], series: [item] }
  favorites(kind) { return get('fav.' + kind, []); },
  isFavorite(kind, id) {
    let ids = favIds[kind];
    if (!ids) {
      ids = favIds[kind] = {};
      this.favorites(kind).forEach((f) => { ids[f.id] = true; });
    }
    return ids[id] === true;
  },
  toggleFavorite(kind, item) {
    // Copy: the cached list may be the one a screen is showing.
    let list = this.favorites(kind).slice();
    const on = !list.some((f) => String(f.id) === String(item.id));
    if (on) list.unshift(slim(item));
    else list = list.filter((f) => String(f.id) !== String(item.id));
    set('fav.' + kind, list);
    return on;
  },

  // ---- playback progress for movies & episodes
  progress(key) { return get('prog', {})[key] || null; },
  saveProgress(key, posSec, durSec, meta) {
    const all = get('prog', {});
    all[key] = { pos: Math.floor(posSec), dur: Math.floor(durSec), t: Date.now(), meta: meta || (all[key] && all[key].meta) };
    const keys = Object.keys(all);
    if (keys.length > 300) {
      keys.sort((a, b) => all[a].t - all[b].t).slice(0, keys.length - 300).forEach((k) => delete all[k]);
    }
    set('prog', all);
  },
  continueWatching() {
    const all = get('prog', {});
    return Object.keys(all)
      .map((k) => Object.assign({ key: k }, all[k]))
      .filter((p) => p.meta && p.pos > 30 && (!p.dur || p.pos < p.dur * 0.95))
      .sort((a, b) => b.t - a.t)
      .slice(0, 20);
  },

  // ---- recently watched channels
  recentChannels() { return get('recent', []); },
  addRecentChannel(item) {
    const list = get('recent', []).filter((c) => String(c.id) !== String(item.id));
    list.unshift(slim(item));
    set('recent', list.slice(0, 20));
  },

  lastLive() { return get('lastLive', null); },
  setLastLive(v) { set('lastLive', v); },

  clearAll() {
    Object.keys(mem).forEach((k) => { delete mem[k]; });
    Object.keys(favIds).forEach((k) => { delete favIds[k]; });
    Object.keys(localStorage).filter((k) => k.indexOf(P) === 0).forEach((k) => localStorage.removeItem(k));
  },
};

// Keep only the fields needed to show and play an item again.
function slim(item) {
  const o = {};
  ['kind', 'id', 'num', 'name', 'logo', 'poster', 'ext', 'rating', 'year', 'catId'].forEach((k) => {
    if (item[k] !== undefined && item[k] !== '') o[k] = item[k];
  });
  return o;
}
