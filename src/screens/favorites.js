import { esc, art } from '../util.js';
import { store } from '../storage.js';
import { VList, hints } from '../ui.js';
import { playLive, openDetails, toggleFav } from './nav.js';

const TABS = [
  { kind: 'live', label: 'Channels', empty: 'No favorite channels yet. In Live TV, press the red button on a channel.' },
  { kind: 'movie', label: 'Movies', empty: 'No favorite movies yet. Press the red button on a movie.' },
  { kind: 'series', label: 'Series', empty: 'No favorite series yet. Press the red button on a series.' },
];

export class FavoritesScreen {
  constructor() {
    this.cls = 'favorites';
    this.tab = 0;
    this.focus = 'list';
  }

  mount(el) {
    el.innerHTML = '<header class="topbar"><div class="title">Favorites</div></header><div class="tabs"></div><div class="fav-list"></div>' +
      hints([['ok', 'Open'], ['red', 'Remove'], ['arrows', 'Switch tab']]);
    this.list = new VList(el.querySelector('.fav-list'), {
      rowHeight: 100,
      render: (it) => art(it.logo || it.poster, it.name, it.kind === 'live' ? 'logo sm' : 'thumb', true) +
        '<span class="name">' + esc(it.name) + '</span><span class="count">' + esc(it.kind === 'live' ? (it.num ? 'CH ' + it.num : '') : it.year || '') + '</span>',
    });
    this.load();
  }

  show(first) { if (!first) this.load(this.list.index); }

  load(index) {
    const t = TABS[this.tab];
    this.list.setEmpty(t.empty);
    this.list.setItems(store.favorites(t.kind), index || 0);
    if (!this.list.items.length && this.focus === 'list') this.focus = 'tabs';
    if (this.list.items.length && this.focus === 'tabs' && index === undefined) this.focus = 'list';
    this.paint();
  }

  paint() {
    this.el.querySelector('.tabs').innerHTML = TABS.map((t, i) =>
      '<div class="tab' + (i === this.tab ? ' on' : '') + (i === this.tab && this.focus === 'tabs' ? ' focused' : '') + '">' + esc(t.label) +
      ' <span class="count">' + store.favorites(t.kind).length + '</span></div>').join('');
    this.list.setActive(this.focus === 'list');
  }

  key(k) {
    if (k === 'left' || k === 'right') {
      const t = this.tab + (k === 'left' ? -1 : 1);
      if (t >= 0 && t < TABS.length) { this.tab = t; this.load(); }
      return true;
    }
    if (this.focus === 'tabs') {
      if (k === 'down' || k === 'enter') { if (this.list.items.length) { this.focus = 'list'; this.paint(); } return true; }
      return k !== 'back';
    }
    if (k === 'up' && this.list.index === 0) { this.focus = 'tabs'; this.paint(); return true; }
    if (this.list.key(k)) return true;
    const it = this.list.item;
    if (!it) return k !== 'back';
    if (k === 'enter') {
      if (it.kind === 'live') playLive(this.list.items, this.list.index);
      else openDetails(it);
      return true;
    }
    if (k === 'red') { toggleFav(it.kind, it); this.load(Math.min(this.list.index, this.list.items.length - 2)); return true; }
    return k !== 'back';
  }
}
