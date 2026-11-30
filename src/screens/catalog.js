// Movies and Series browsers: categories on the left, poster grid on the right.
import { ctx } from '../ctx.js';
import { esc, art, debounce } from '../util.js';
import { store } from '../storage.js';
import { VList, Grid, hints } from '../ui.js';
import { openDetails, toggleFav } from './nav.js';

const FAV = '__fav';
const ALL = '__all';

export class CatalogScreen {
  constructor(kind) {
    this.kind = kind; // 'movie' | 'series'
    this.cls = 'catalog';
    this.focus = 'cats';
    this.reqId = 0;
    this.loaded = null;
  }

  mount(el) {
    const title = this.kind === 'movie' ? 'Movies' : 'Series';
    el.innerHTML =
      '<header class="topbar"><div class="title">' + title + '</div><div class="right"><span class="count-label muted"></span></div></header>' +
      '<div class="cols"><div class="col-cats"></div><div class="col-grid"></div></div>' +
      hints([['ok', 'Details'], ['red', 'Favorite'], ['arrows', 'Move'], ['ch', 'Page']]);
    this.cats = new VList(el.querySelector('.col-cats'), {
      rowHeight: 76,
      render: (c) => '<span class="name">' + esc(c.name) + '</span>' + (c.count != null ? '<span class="count">' + c.count + '</span>' : ''),
      onFocus: () => this.loadSoon(),
      empty: 'Loading…',
    });
    this.grid = new Grid(el.querySelector('.col-grid'), {
      cols: 6, cellW: 225, cellH: 410,
      render: (it) => '<div class="poster-card">' + art(it.poster, it.name, 'poster', true) +
        (store.isFavorite(this.kind, it.id) ? '<span class="fav">★</span>' : '') +
        (it.rating ? '<span class="rating">★ ' + esc(it.rating) + '</span>' : '') +
        '<div class="card-title">' + esc(it.name.replace(/\s*[([]((19|20)\d\d)[)\]]\s*$/, '')) + '</div><div class="card-sub">' + esc(it.year || '') + '</div></div>',
      onFocus: (it, i) => { this.el.querySelector('.count-label').textContent = (i + 1) + ' / ' + this.grid.items.length; },
      empty: 'Loading…',
    });
    this.loadSoon = debounce(() => this.load(), 350);
    this.init();
  }

  unmount() { this.loadSoon.cancel(); }

  async init() {
    let cats;
    try {
      cats = this.kind === 'movie' ? await ctx.api.vodCategories() : await ctx.api.seriesCategories();
    } catch (e) {
      this.cats.setEmpty(e.message);
      this.grid.setEmpty('');
      return;
    }
    this.categories = [{ id: FAV, name: '★ Favorites' }, { id: ALL, name: 'All' }].concat(cats);
    const last = ctx.lastCat[this.kind];
    let ci = this.categories.findIndex((c) => c.id === last);
    if (ci < 0) ci = this.categories.length > 2 ? 2 : 1;
    this.cats.setItems(this.categories, ci);
    this.loadSoon.cancel();
    this.load();
    this.setFocus('cats');
  }

  show(first) {
    if (!first && this.grid) {
      if (this.loaded === FAV) this.load(true);
      else this.grid.render();
    }
  }

  async load(force) {
    const cat = this.cats.item;
    if (!cat || (!force && cat.id === this.loaded)) return;
    const req = ++this.reqId;
    this.cats.selected = this.cats.index;
    this.cats.render();
    this.grid.setEmpty('Loading…');
    this.grid.setItems([]);
    let list;
    try {
      if (cat.id === FAV) list = store.favorites(this.kind);
      else {
        const id = cat.id === ALL ? '' : cat.id;
        list = this.kind === 'movie' ? await ctx.api.vodStreams(id) : await ctx.api.seriesList(id);
      }
    } catch (e) {
      if (req === this.reqId) this.grid.setEmpty(e.message);
      return;
    }
    if (req !== this.reqId) return;
    this.loaded = cat.id;
    ctx.lastCat[this.kind] = cat.id;
    cat.count = list.length;
    this.cats.render();
    this.grid.setEmpty(cat.id === FAV ? 'No favorites yet. Press the red button on a title to add it.' : 'Nothing in this category.');
    this.grid.setItems(list, 0);
    if (!list.length) this.el.querySelector('.count-label').textContent = '';
  }

  setFocus(f) {
    this.focus = f;
    this.cats.setActive(f === 'cats');
    this.grid.setActive(f === 'grid');
  }

  key(k) {
    if (this.focus === 'cats') {
      if (this.cats.key(k)) return true;
      if (k === 'right' || k === 'enter') {
        this.loadSoon.cancel();
        this.load();
        if (this.grid.items.length || this.loaded !== this.cats.item.id) this.setFocus('grid');
        return true;
      }
      return k !== 'back';
    }
    if (this.grid.key(k)) return true;
    if (k === 'left') { this.setFocus('cats'); return true; }
    if (k === 'enter' && this.grid.item) { openDetails(this.grid.item); return true; }
    if (k === 'red' && this.grid.item) {
      toggleFav(this.kind, this.grid.item);
      if (this.loaded === FAV) this.load(true); else this.grid.render();
      return true;
    }
    return k !== 'back';
  }
}
