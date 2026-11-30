import { ctx } from '../ctx.js';
import { esc, art, debounce } from '../util.js';
import { VList, hints } from '../ui.js';
import { playLive, openDetails } from './nav.js';

const LABEL = { live: 'Channel', movie: 'Movie', series: 'Series' };
const MAX = 300;

export class SearchScreen {
  constructor() {
    this.cls = 'search';
    this.focus = 'input';
    this.catalog = null;
  }

  mount(el) {
    el.innerHTML = '<header class="topbar"><div class="title">Search</div><div class="right muted status"></div></header>' +
      '<label class="search-box focused"><span class="icon">⌕</span><input id="q" type="text" placeholder="Channels, movies, series…" autocomplete="off" spellcheck="false"></label>' +
      '<div class="results"></div>' + hints([['ok', 'Type / Open'], ['updown', 'Move']]);
    this.input = el.querySelector('#q');
    this.box = el.querySelector('.search-box');
    this.status = el.querySelector('.status');
    this.list = new VList(el.querySelector('.results'), {
      rowHeight: 96,
      render: (it) => art(it.logo || it.poster, it.name, it.kind === 'live' ? 'logo sm' : 'thumb', true) + '<span class="name">' + esc(it.name) + '</span>' +
        '<span class="badge b-' + it.kind + '">' + LABEL[it.kind] + '</span>',
      empty: 'Type to search across all channels, movies and series.',
    });
    this.run = debounce(() => this.search(), 300);
    this.input.addEventListener('input', () => this.run());
    this.loadCatalog();
  }

  unmount() { this.run.cancel(); }

  async loadCatalog() {
    this.status.textContent = 'Loading catalog…';
    const safe = (p) => p.catch(() => []);
    const r = await Promise.all([safe(ctx.api.liveStreams('')), safe(ctx.api.vodStreams('')), safe(ctx.api.seriesList(''))]);
    this.catalog = r[0].concat(r[1], r[2]).map((it) => ({ it, key: it.name.toLowerCase() }));
    this.status.textContent = this.catalog.length.toLocaleString() + ' titles';
    this.search();
  }

  search() {
    const q = this.input.value.trim().toLowerCase();
    if (!q) { this.list.setEmpty('Type to search across all channels, movies and series.'); this.list.setItems([]); return; }
    if (!this.catalog) { this.list.setEmpty('Loading catalog…'); this.list.setItems([]); return; }
    const terms = q.split(/\s+/);
    const out = [];
    for (let i = 0; i < this.catalog.length && out.length < MAX; i++) {
      const c = this.catalog[i];
      if (terms.every((t) => c.key.indexOf(t) > -1)) out.push(c.it);
    }
    // Titles starting with the query first.
    out.sort((a, b) => (b.name.toLowerCase().indexOf(q) === 0) - (a.name.toLowerCase().indexOf(q) === 0));
    this.list.setEmpty('No results for “' + this.input.value.trim() + '”.');
    this.list.setItems(out, 0);
    this.status.textContent = out.length >= MAX ? 'Showing first ' + MAX + ' results' : out.length + ' result' + (out.length === 1 ? '' : 's');
  }

  setFocus(f) {
    this.focus = f;
    this.box.classList.toggle('focused', f === 'input');
    this.list.setActive(f === 'list');
  }

  key(k) {
    if (this.focus === 'input') {
      if (k === 'enter') { this.input.focus(); return true; }
      if (k === 'done' || k === 'down') {
        this.input.blur();
        this.run.cancel();
        this.search();
        if (this.list.items.length) this.setFocus('list');
        return true;
      }
      if (k === 'cancel') { this.input.blur(); return true; }
      return k !== 'back';
    }
    if (k === 'up' && this.list.index === 0) { this.setFocus('input'); return true; }
    if (this.list.key(k)) return true;
    if (k === 'enter' && this.list.item) {
      const it = this.list.item;
      if (it.kind === 'live') {
        const chans = this.list.items.filter((x) => x.kind === 'live');
        playLive(chans, chans.indexOf(it));
      } else openDetails(it);
      return true;
    }
    return k !== 'back';
  }
}
