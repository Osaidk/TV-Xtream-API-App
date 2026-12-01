// Channel list shown over live video (OK or ◀ while watching). The video keeps playing full screen;
// the panel is a plain semi-opaque layer (no blur) and the lists are the same virtualized lists as
// the Live TV screen, so it stays smooth with very large categories.
import { ctx } from '../ctx.js';
import { esc, art, fmtClock, debounce } from '../util.js';
import { store } from '../storage.js';
import { VList } from '../ui.js';
import { toggleFav } from './nav.js';
import { setCounts, favCount } from './live.js';

const FAV = '__fav';
const ALL = '__all';
const IDLE_MS = 10000;

export class ChannelList {
  // opts.playing(): the channel on screen; opts.onTune(list, index, catId): switch to a channel
  constructor(parent, opts) {
    this.opts = opts;
    this.isOpen = false;
    this.focus = 'chans';
    this.items = [];
    this.catId = null;
    this.reqId = 0;
    const el = this.el = document.createElement('div');
    el.className = 'chlist';
    el.innerHTML =
      '<div class="chl-cats"><div class="chl-head">Categories</div><div class="chl-catlist"></div></div>' +
      '<div class="chl-main"><div class="chl-head"><span class="chl-title"></span><span class="chl-count"></span></div>' +
      '<div class="chl-chans"></div><div class="chl-now"></div>' +
      '<div class="chl-keys">OK Watch · ◀ Categories · <span class="k-red-dot"></span> Favorite · ↩ Close</div></div>';
    parent.appendChild(el);
    this.title = el.querySelector('.chl-title');
    this.count = el.querySelector('.chl-count');
    this.now = el.querySelector('.chl-now');
    this.chans = new VList(el.querySelector('.chl-chans'), {
      rowHeight: 84,
      render: (c) => {
        const on = this.opts.playing() && c.id === this.opts.playing().id;
        return '<span class="num">' + (c.num || '') + '</span>' + art(c.logo, c.name, 'logo sm') +
          '<span class="name">' + esc(c.name) + '</span>' + (store.isFavorite('live', c.id) ? '<span class="fav">★</span>' : '') +
          (on ? '<span class="playing">● LIVE</span>' : '');
      },
      onFocus: (c) => this.nowSoon(c),
      empty: 'Loading…',
    });
    this.cats = new VList(el.querySelector('.chl-catlist'), {
      rowHeight: 72,
      render: (c) => '<span class="name">' + esc(c.name) + '</span>' + (c.count != null ? '<span class="count">' + c.count + '</span>' : ''),
      empty: 'Loading…',
    });
    this.nowSoon = debounce((c) => this.showNow(c), 300);
  }

  open(list, index, catId) {
    this.items = list;
    this.catId = catId || null;
    this.setFocus('chans');
    this.el.classList.add('open');
    this.isOpen = true;
    this.chans.setEmpty('No channels.');
    this.chans.setItems(list, index);
    this.header();
    this.touch();
    this.ensureCats().then(() => this.header());
  }

  // Category names (cached by the API client), needed for the header and the category column.
  ensureCats() {
    if (this.categories) return Promise.resolve();
    return Promise.all([ctx.api.liveCategories(), ctx.api.liveIndex().catch(() => null)]).then(([cats, ix]) => {
      // Copies, so counts set here don't leak into the Live TV screen's category objects.
      this.categories = [{ id: FAV, name: '★ Favorites' }, { id: ALL, name: 'All channels' }].concat(cats.map((c) => Object.assign({}, c)));
      if (ix) setCounts(this.categories, ix);
    }, (e) => { this.cats.setEmpty(e.message); });
  }

  close() {
    this.isOpen = false;
    this.el.classList.remove('open', 'with-cats');
    clearTimeout(this.idle);
    this.nowSoon.cancel();
  }

  destroy() {
    this.close();
    this.el.remove();
  }

  // Close by itself after a while without key presses.
  touch() {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close(), IDLE_MS);
  }

  header() {
    const cat = this.categories && this.categories.find((c) => c.id === this.catId);
    this.title.textContent = cat ? cat.name : 'Channels';
    this.count.textContent = this.items.length ? this.items.length.toLocaleString() : '';
  }

  setFocus(f) {
    this.focus = f;
    this.chans.setActive(f === 'chans');
    this.cats.setActive(f === 'cats');
  }

  async showCats() {
    this.el.classList.add('with-cats');
    this.setFocus('cats');
    await this.ensureCats();
    if (!this.categories) return;
    favCount(this.categories);
    this.header();
    const i = this.categories.findIndex((c) => c.id === this.catId);
    this.cats.selected = i;
    this.cats.setItems(this.categories, Math.max(0, i));
  }

  async loadCat(cat) {
    const req = ++this.reqId;
    this.catId = cat.id;
    this.cats.selected = this.cats.index;
    this.cats.render();
    this.setFocus('chans');
    this.el.classList.remove('with-cats');
    this.items = [];
    this.chans.setEmpty('Loading…');
    this.chans.setItems([]);
    this.header();
    let list;
    try {
      list = cat.id === FAV ? store.favorites('live') : await ctx.api.liveStreams(cat.id === ALL ? '' : cat.id);
    } catch (e) {
      if (req === this.reqId) this.chans.setEmpty(e.message);
      return;
    }
    if (req !== this.reqId) return;
    this.items = list;
    const playing = this.opts.playing();
    const at = playing ? list.findIndex((c) => c.id === playing.id) : -1;
    this.chans.setEmpty(cat.id === FAV ? 'No favorite channels yet.' : 'No channels in this category.');
    this.chans.setItems(list, Math.max(0, at));
    this.header();
  }

  async showNow(c) {
    this.now.innerHTML = '';
    let list = [];
    try { list = await ctx.api.shortEpg(c.id, 2); } catch (e) { /* guide is optional */ }
    if (!this.isOpen || this.chans.item !== c) return;
    const now = Date.now() / 1000;
    const cur = list.find((p) => p.start <= now && p.end > now);
    const next = list.find((p) => p.start >= now);
    if (!cur && !next) { this.now.innerHTML = '<div class="muted">No guide information</div>'; return; }
    this.now.innerHTML =
      (cur ? '<div class="chl-prog"><span class="when">NOW ' + fmtClock(new Date(cur.start * 1000)) + '</span>' + esc(cur.title) + '</div>' +
        '<div class="bar"><div style="width:' + ((now - cur.start) / (cur.end - cur.start)) * 100 + '%"></div></div>' : '') +
      (next ? '<div class="chl-prog next"><span class="when">' + fmtClock(new Date(next.start * 1000)) + '</span>' + esc(next.title) + '</div>' : '');
  }

  key(k) {
    this.touch();
    if (this.focus === 'cats') {
      if (this.cats.key(k)) return true;
      if ((k === 'enter' || k === 'right') && this.cats.item) { this.loadCat(this.cats.item); return true; }
      if (k === 'back' || k === 'left') {
        if (k === 'back') { this.el.classList.remove('with-cats'); this.setFocus('chans'); }
        return true;
      }
      return true;
    }
    if (this.chans.key(k)) return true;
    if (k === 'enter' && this.chans.item) {
      const list = this.items;
      const index = this.chans.index;
      this.close();
      this.opts.onTune(list, index, this.catId);
      return true;
    }
    if (k === 'left') { this.showCats(); return true; }
    if (k === 'red' && this.chans.item) { toggleFav('live', this.chans.item); this.chans.render(); return true; }
    if (k === 'back' || k === 'right' || k === 'info') { this.close(); return true; }
    return true; // swallow other keys while the list is open
  }
}
