import { ctx } from '../ctx.js';
import { esc, icons, art, fmtClock, fmtDate, fmtDuration } from '../util.js';
import { store } from '../storage.js';
import { hints, loadImages } from '../ui.js';
import { LiveScreen } from './live.js';
import { CatalogScreen } from './catalog.js';
import { FavoritesScreen } from './favorites.js';
import { SearchScreen } from './search.js';
import { SettingsScreen } from './settings.js';
import { playLive, playVod, resumeEpisode } from './nav.js';

const TILES = [
  { id: 'live', label: 'Live TV', sub: 'Channels & guide', icon: 'live', open: () => new LiveScreen() },
  { id: 'movies', label: 'Movies', sub: 'Films on demand', icon: 'movie', open: () => new CatalogScreen('movie') },
  { id: 'series', label: 'Series', sub: 'Shows & episodes', icon: 'series', open: () => new CatalogScreen('series') },
  { id: 'favorites', label: 'Favorites', sub: 'Your saved picks', icon: 'star', open: () => new FavoritesScreen() },
  { id: 'search', label: 'Search', sub: 'Find anything', icon: 'search', open: () => new SearchScreen() },
  { id: 'settings', label: 'Settings', sub: 'Account & playback', icon: 'settings', open: () => new SettingsScreen() },
];
const ROW_W = 1792; // visible width of a row

export class HomeScreen {
  constructor() {
    this.cls = 'home';
    this.row = 0;
    this.cols = [0, 0, 0];
  }

  mount(el) {
    const acc = ctx.api.accountSummary();
    el.innerHTML =
      '<header class="topbar home-top"><div class="title"><span class="logo-mark sm">▶</span><div><div class="greet">' + greeting() + '</div>' +
      '<div class="today">' + esc(new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })) + '</div></div></div>' +
      '<div class="right"><span class="acct"><span class="acct-dot"></span>' + esc(acc.username) +
      (acc.expires ? ' · Expires ' + esc(fmtDate(acc.expires)) : '') + '</span><span class="clock"></span></div></header>' +
      '<div class="home-rows"></div>' +
      hints([['arrows', 'Move'], ['ok', 'Open'], ['back', 'Exit']]);
    this.rowsEl = el.querySelector('.home-rows');
    this.tick = setInterval(() => this.clock(), 10000);
    this.clock();
    // Load the channel categories and the full channel list in the background, so Live TV opens
    // with every category's channel count already there. Waits a moment so Home draws first.
    const api = ctx.api;
    this.prefetch = setTimeout(() => {
      api.liveCategories().catch(() => {});
      api.liveIndex().catch(() => {});
    }, 800);
  }

  clock() {
    const c = this.el.querySelector('.clock');
    if (c) c.textContent = fmtClock();
  }

  show() {
    this.build();
    this.render();
  }

  unmount() { clearInterval(this.tick); clearTimeout(this.prefetch); }

  build() {
    this.rows = [{ title: '', type: 'tiles', items: TILES }];
    const cont = store.continueWatching();
    if (cont.length) this.rows.push({ title: 'Continue watching', type: 'continue', items: cont });
    const recent = store.recentChannels();
    if (recent.length) this.rows.push({ title: 'Recent channels', type: 'channels', items: recent });
    this.row = Math.min(this.row, this.rows.length - 1);
  }

  // Builds the rows once per visit. Moving around only changes two class names and a strip's
  // position (refocus), so a key press never rebuilds cards or reloads their pictures.
  render() {
    this.rowsEl.innerHTML = this.rows.map((r) => {
      const w = rowWidth(r);
      const cards = r.items.map((it) => {
        if (r.type === 'tiles') {
          return '<div class="tile t-' + it.id + '" style="width:' + (w - 24) + 'px"><div class="tile-icon">' + icons[it.icon] + '</div>' +
            '<div class="tile-label">' + esc(it.label) + '</div><div class="tile-sub">' + esc(it.sub) + '</div></div>';
        }
        if (r.type === 'continue') {
          const m = it.meta;
          const pct = it.dur ? Math.min(100, (it.pos / it.dur) * 100) : 0;
          const title = m.kind === 'episode' ? m.seriesName : m.name;
          const sub = m.kind === 'episode' ? 'S' + m.season + ' E' + m.num + (m.title ? ' · ' + m.title : '') : fmtDuration(Math.max(0, it.dur - it.pos)) + ' left';
          return '<div class="wide-card" style="width:' + (w - 24) + 'px">' + art(m.poster, title, 'wide') +
            '<div class="bar"><div style="width:' + pct + '%"></div></div><div class="card-title">' + esc(title) + '</div><div class="card-sub">' + esc(sub) + '</div></div>';
        }
        return '<div class="logo-card" style="width:' + (w - 24) + 'px">' + art(it.logo, it.name, 'logo') + '<div class="card-title">' + esc(it.name) + '</div></div>';
      }).join('');
      return '<section class="hrow ' + r.type + '">' + (r.title ? '<h3>' + esc(r.title) + '</h3>' : '') +
        '<div class="strip">' + cards + '</div></section>';
    }).join('');
    loadImages(this.rowsEl);
    this.strips = this.rowsEl.querySelectorAll('.strip');
    this.offs = [];
    this.focused = null;
    this.rows.forEach((r, ri) => this.place(ri));
    this.refocus();
  }

  // Scroll a row so its selected card stays in view.
  place(ri) {
    const r = this.rows[ri];
    const w = rowWidth(r);
    const col = Math.min(this.cols[ri] || 0, r.items.length - 1);
    const perView = Math.floor(ROW_W / w);
    const off = Math.max(0, Math.min(col - perView + 2, r.items.length - perView)) * w;
    if (off !== this.offs[ri]) {
      this.offs[ri] = off;
      this.strips[ri].style.transform = 'translateX(' + -off + 'px)';
    }
  }

  refocus() {
    const r = this.rows[this.row];
    const col = Math.min(this.cols[this.row] || 0, r.items.length - 1);
    const card = this.strips[this.row].children[col];
    if (card === this.focused) return;
    if (this.focused) this.focused.classList.remove('focused');
    card.classList.add('focused');
    this.focused = card;
  }

  key(k) {
    const r = this.rows[this.row];
    if (k === 'left' || k === 'right') {
      const c = (this.cols[this.row] || 0) + (k === 'left' ? -1 : 1);
      if (c >= 0 && c < r.items.length) { this.cols[this.row] = c; this.place(this.row); this.refocus(); }
      return true;
    }
    if (k === 'up' || k === 'down') {
      const n = this.row + (k === 'up' ? -1 : 1);
      if (n >= 0 && n < this.rows.length) { this.row = n; this.refocus(); }
      return true;
    }
    if (k === 'enter') {
      const it = r.items[this.cols[this.row] || 0];
      if (r.type === 'tiles') ctx.router.push(it.open());
      else if (r.type === 'channels') playLive(r.items, this.cols[this.row] || 0);
      else if (r.type === 'continue') {
        const m = it.meta;
        if (m.kind === 'episode') resumeEpisode(m, it.pos);
        else playVod([m], 0, it.pos * 1000);
      }
      return true;
    }
    return false;
  }
}

function rowWidth(r) {
  return r.type === 'tiles' ? 296 : r.type === 'continue' ? 380 : 250;
}

function greeting() {
  const h = new Date().getHours();
  return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening';
}
