import { ctx } from '../ctx.js';
import { esc, art, imgUrl, backdrop, fmtDuration, fmtRuntime } from '../util.js';
import { store } from '../storage.js';
import { hints, spinner, loadImages } from '../ui.js';
import { playVod, toggleFav } from './nav.js';

export class MovieScreen {
  constructor(item) {
    this.cls = 'details';
    this.item = item;
    this.info = null;
    this.btn = 0;
  }

  mount(el) {
    el.innerHTML = '<div class="backdrop"></div><div class="details-body">' + spinner() + '</div>' +
      hints([['ok', 'Select'], ['red', 'Favorite'], ['back', 'Back']]);
    this.load();
  }

  async load() {
    try {
      this.info = await ctx.api.vodInfo(this.item.id);
    } catch (e) {
      this.info = null;
      this.error = e.message;
    }
    // Fall back to list data if the details call fails or returns little.
    this.info = Object.assign({}, this.item, this.info || {});
    if (!this.info.name) this.info.name = this.item.name;
    if (!this.info.poster) this.info.poster = this.item.poster;
    this.render();
  }

  show(first) { if (!first && this.info) this.render(); }

  buttons() {
    const p = store.progress('movie:' + this.item.id);
    const b = [];
    if (p && p.pos > 30 && (!p.dur || p.pos < p.dur * 0.95)) {
      b.push({ id: 'resume', label: '▶ Resume from ' + fmtDuration(p.pos), start: p.pos });
      b.push({ id: 'play', label: 'Play from beginning', start: 0 });
    } else b.push({ id: 'play', label: '▶ Play', start: 0 });
    b.push({ id: 'fav', label: store.isFavorite('movie', this.item.id) ? '★ In favorites' : '☆ Add to favorites' });
    return b;
  }

  render() {
    const i = this.info;
    backdrop(this.el.querySelector('.backdrop'), imgUrl(i.backdrop) || imgUrl(i.poster));
    this.btns = this.buttons();
    this.btn = Math.min(this.btn, this.btns.length - 1);
    const meta = [i.rating ? '★ ' + i.rating : '', i.year, fmtRuntime(i.duration), i.genre]
      .filter(Boolean).map((t, n) => '<span class="pill' + (/^★/.test(t) ? ' rate' : '') + '">' + esc(t) + '</span>').join('');
    this.el.querySelector('.details-body').innerHTML =
      art(i.poster, i.name, 'poster lg') +
      '<div class="details-text"><h1>' + esc(i.name) + '</h1><div class="meta">' + meta + '</div>' +
      (i.plot ? '<p class="plot">' + esc(i.plot) + '</p>' : '') +
      (i.director ? '<p class="credits"><b>Director</b> ' + esc(i.director) + '</p>' : '') +
      (i.cast ? '<p class="credits"><b>Cast</b> ' + esc(i.cast) + '</p>' : '') +
      (this.error ? '<p class="error-msg">Couldn\'t load full details: ' + esc(this.error) + '</p>' : '') +
      '<div class="buttons"></div></div>';
    this.renderButtons();
    loadImages(this.el);
  }

  // Only the buttons change on a key press; the rest of the page (poster, text) stays as drawn.
  renderButtons() {
    this.btns = this.buttons();
    this.btn = Math.min(this.btn, this.btns.length - 1);
    this.el.querySelector('.buttons').innerHTML = this.btns.map((b, n) => '<div class="btn' + (n === 0 ? ' primary' : '') + (n === this.btn ? ' focused' : '') + '">' + esc(b.label) + '</div>').join('');
  }

  key(k) {
    if (!this.btns) return k !== 'back';
    if (k === 'left' || k === 'right') {
      const n = Math.max(0, Math.min(this.btns.length - 1, this.btn + (k === 'left' ? -1 : 1)));
      if (n !== this.btn) {
        const els = this.el.querySelectorAll('.buttons .btn');
        els[this.btn].classList.remove('focused');
        els[n].classList.add('focused');
        this.btn = n;
      }
      return true;
    }
    if (k === 'red') { toggleFav('movie', this.item); this.renderButtons(); return true; }
    if (k === 'enter' || k === 'play' || k === 'playpause') {
      const b = this.btns[k === 'enter' ? this.btn : 0];
      if (b.id === 'fav') { toggleFav('movie', this.item); this.renderButtons(); return true; }
      const meta = { kind: 'movie', id: this.item.id, name: this.info.name, poster: this.info.poster || this.item.poster, ext: this.info.ext || this.item.ext };
      playVod([meta], 0, b.start * 1000);
      return true;
    }
    return k !== 'back';
  }
}
