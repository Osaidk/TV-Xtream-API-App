import { ctx } from '../ctx.js';
import { esc, art, imgUrl, fmtRuntime } from '../util.js';
import { store } from '../storage.js';
import { VList, hints, spinner } from '../ui.js';
import { playVod, toggleFav, episodeMeta } from './nav.js';

export class SeriesScreen {
  constructor(item) {
    this.cls = 'details series';
    this.item = item;
    this.focus = 'eps';
  }

  mount(el) {
    el.innerHTML = '<div class="backdrop"></div><div class="series-head">' + spinner() + '</div>' +
      '<div class="series-lists"><div class="col-seasons"></div><div class="col-eps"></div></div>' +
      hints([['ok', 'Play'], ['red', 'Favorite'], ['arrows', 'Seasons / Episodes']]);
    this.seasons = new VList(el.querySelector('.col-seasons'), {
      rowHeight: 76,
      render: (s) => '<span class="name">' + esc(s.name) + '</span><span class="count">' + s.episodes.length + '</span>',
      onFocus: (s) => { this.seasons.selected = this.seasons.index; this.eps.setItems(s.episodes, 0); },
      empty: 'Loading…',
    });
    this.eps = new VList(el.querySelector('.col-eps'), {
      rowHeight: 110,
      render: (e) => {
        const p = store.progress('ep:' + e.id);
        const watched = p && p.dur && p.pos >= p.dur * 0.95;
        const pct = p && p.dur ? Math.min(100, (p.pos / p.dur) * 100) : 0;
        return '<span class="ep-num">' + e.num + '</span><div class="ep-text"><div class="name">' + esc(e.title || 'Episode ' + e.num) +
          (watched ? ' <span class="watched">✓</span>' : '') + '</div><div class="ep-sub">' +
          (e.duration ? fmtRuntime(e.duration) : '') + (e.plot ? ' · ' + esc(e.plot) : '') + '</div>' +
          (pct && !watched ? '<div class="bar"><div style="width:' + pct + '%"></div></div>' : '') + '</div>';
      },
      empty: 'No episodes.',
    });
    this.load();
  }

  async load() {
    try {
      this.info = await ctx.api.seriesInfo(this.item.id);
    } catch (e) {
      this.el.querySelector('.series-head').innerHTML = '<p class="error-msg">' + esc(e.message) + '</p>';
      this.seasons.setEmpty('');
      return;
    }
    const i = this.info;
    if (!i.name) i.name = this.item.name;
    if (!i.poster) i.poster = this.item.poster;
    const bd = imgUrl(i.backdrop) || imgUrl(i.poster);
    this.el.querySelector('.backdrop').style.backgroundImage = bd ? 'url("' + bd.replace(/"/g, '%22') + '")' : '';
    this.renderHead();
    if (!i.seasons.length) {
      this.seasons.setEmpty('No episodes available.');
      this.seasons.setItems([]);
      return;
    }
    // Start on the episode to continue: most recently watched, else first.
    let best = null;
    i.seasons.forEach((s, si) => s.episodes.forEach((e, ei) => {
      const p = store.progress('ep:' + e.id);
      if (p && (!best || p.t > best.t)) best = { t: p.t, si, ei, done: p.dur && p.pos >= p.dur * 0.95 };
    }));
    let si = 0;
    let ei = 0;
    if (best) {
      si = best.si;
      ei = best.ei;
      if (best.done) {
        if (ei + 1 < i.seasons[si].episodes.length) ei++;
        else if (si + 1 < i.seasons.length) { si++; ei = 0; }
      }
    }
    this.seasons.setItems(i.seasons, si);
    this.eps.focus(ei);
    this.setFocus('eps');
  }

  renderHead() {
    const i = this.info;
    const fav = store.isFavorite('series', this.item.id);
    const meta = [i.rating ? '★ ' + i.rating : '', i.year, i.seasons.length + (i.seasons.length === 1 ? ' season' : ' seasons'), i.genre]
      .filter(Boolean).map((t, n) => '<span class="pill' + (/^★/.test(t) ? ' rate' : '') + '">' + esc(t) + '</span>').join('');
    this.el.querySelector('.series-head').innerHTML = art(i.poster, i.name, 'poster md') +
      '<div class="details-text"><h1>' + esc(i.name) + (fav ? ' <span class="fav-inline">★</span>' : '') + '</h1><div class="meta">' + meta + '</div>' +
      (i.plot ? '<p class="plot clamp3">' + esc(i.plot) + '</p>' : '') + '</div>';
  }

  show(first) { if (!first && this.info) { this.eps.render(); } }

  setFocus(f) {
    this.focus = f;
    this.seasons.setActive(f === 'seasons');
    this.eps.setActive(f === 'eps');
  }

  key(k) {
    if (!this.info) return k !== 'back';
    if (k === 'red') { toggleFav('series', this.item); this.renderHead(); return true; }
    if (this.focus === 'seasons') {
      if (this.seasons.key(k)) return true;
      if (k === 'right' || k === 'enter') { this.setFocus('eps'); return true; }
      return k !== 'back';
    }
    if (this.eps.key(k)) return true;
    if (k === 'left') { this.setFocus('seasons'); return true; }
    if ((k === 'enter' || k === 'play' || k === 'playpause') && this.eps.item) {
      const season = this.seasons.item;
      const list = season.episodes.map((e) => episodeMeta(this.info, e));
      const p = store.progress('ep:' + this.eps.item.id);
      const start = p && p.pos > 30 && (!p.dur || p.pos < p.dur * 0.95) ? p.pos * 1000 : 0;
      playVod(list, this.eps.index, start);
      return true;
    }
    return k !== 'back';
  }
}
