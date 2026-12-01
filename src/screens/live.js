import { ctx } from '../ctx.js';
import { esc, art, fmtClock, debounce } from '../util.js';
import { store } from '../storage.js';
import { VList, hints, loadImages } from '../ui.js';
import { playLive, toggleFav } from './nav.js';

const FAV = '__fav';
const ALL = '__all';

// Channel count for every category, from the full channel list (see Xtream.liveIndex).
export function setCounts(cats, ix) {
  cats.forEach((c) => {
    c.count = c.id === ALL ? ix.all.length : c.id === FAV ? store.favorites('live').length : (ix.by[c.id] || []).length;
  });
}

export function favCount(cats) {
  const f = cats && cats.find((c) => c.id === FAV);
  if (f && f.count != null) f.count = store.favorites('live').length;
}

export class LiveScreen {
  constructor() {
    this.cls = 'live';
    this.focus = 'chans';
    this.channels = [];
    this.loadedCat = null;
    this.reqId = 0;
  }

  mount(el) {
    el.innerHTML =
      '<header class="topbar"><div class="title">Live TV</div><div class="right"><span class="clock"></span></div></header>' +
      '<div class="cols"><div class="col-cats"></div><div class="col-chans"></div><div class="col-info"></div></div>' +
      hints([['ok', 'Watch'], ['red', 'Favorite'], ['arrows', 'Categories / Channels'], ['ch', 'Page']]);
    this.info = el.querySelector('.col-info');
    this.cats = new VList(el.querySelector('.col-cats'), {
      rowHeight: 76,
      render: (c) => '<span class="name">' + esc(c.name) + '</span>' + (c.count != null ? '<span class="count">' + c.count + '</span>' : ''),
      onFocus: () => this.loadSoon(),
      empty: 'Loading…',
    });
    this.chans = new VList(el.querySelector('.col-chans'), {
      rowHeight: 92,
      render: (c) => '<span class="num">' + (c.num || '') + '</span>' + art(c.logo, c.name, 'logo sm') +
        '<span class="name">' + esc(c.name) + '</span>' + (store.isFavorite('live', c.id) ? '<span class="fav">★</span>' : ''),
      onFocus: (c) => this.infoSoon(c),
      empty: 'Loading…',
    });
    this.loadSoon = debounce(() => this.loadCategory(), 350);
    this.infoSoon = debounce((c) => this.showInfo(c), 120);
    this.epgSoon = debounce((c) => this.loadEpg(c), 250);
    this.tick = setInterval(() => { const c = el.querySelector('.clock'); if (c) c.textContent = fmtClock(); }, 10000);
    el.querySelector('.clock').textContent = fmtClock();
    this.init();
  }

  unmount() {
    clearInterval(this.tick);
    this.loadSoon.cancel();
    this.epgSoon.cancel();
    this.infoSoon.cancel();
  }

  async init() {
    let cats;
    try {
      cats = await ctx.api.liveCategories();
    } catch (e) {
      this.cats.setEmpty(e.message);
      this.chans.setEmpty('');
      return;
    }
    this.categories = [{ id: FAV, name: '★ Favorites' }, { id: ALL, name: 'All channels' }].concat(cats);
    const last = store.lastLive();
    let ci = this.categories.findIndex((c) => last && c.id === last.catId);
    if (ci < 0) ci = this.categories.length > 2 ? 2 : 1;
    this.pendingChannel = last ? last.channelId : null;
    this.cats.setItems(this.categories, ci);
    this.loadSoon.cancel();
    this.loadCategory();
    this.setFocus('chans');
    const cats0 = this.categories;
    ctx.api.liveIndex().then((ix) => {
      if (this.categories !== cats0) return;
      setCounts(cats0, ix);
      this.cats.render();
    }, () => { /* counts are optional */ });
  }

  show(first) {
    if (!first && this.chans) {
      // Coming back from the player: favourites may have changed, follow the channel we zapped to.
      const last = store.lastLive();
      // Switched category from the player's channel list: follow it here.
      if (last && last.catId && last.catId !== this.loadedCat && this.categories) {
        const ci = this.categories.findIndex((c) => c.id === last.catId);
        if (ci >= 0) {
          this.pendingChannel = last.channelId;
          this.cats.focus(ci);
          this.loadSoon.cancel();
          this.loadCategory();
          this.setFocus('chans');
          return;
        }
      }
      favCount(this.categories); // favorites may have changed in the player
      this.cats.render();
      if (this.cats.item && this.cats.item.id === FAV) this.loadCategory(true);
      if (last) {
        const i = this.channels.findIndex((c) => c.id === last.channelId);
        if (i >= 0) this.chans.focus(i);
      }
      this.chans.render();
    }
  }

  async loadCategory(force) {
    const cat = this.cats.item;
    if (!cat || (!force && cat.id === this.loadedCat)) return;
    const req = ++this.reqId;
    this.cats.selected = this.cats.index;
    this.cats.render();
    this.chans.setEmpty('Loading…');
    this.chans.setItems([]);
    this.info.innerHTML = '';
    let list;
    try {
      if (cat.id === FAV) list = store.favorites('live');
      else list = await ctx.api.liveStreams(cat.id === ALL ? '' : cat.id);
    } catch (e) {
      if (req === this.reqId) this.chans.setEmpty(e.message);
      return;
    }
    if (req !== this.reqId) return;
    this.loadedCat = cat.id;
    this.channels = list;
    cat.count = list.length;
    this.cats.render();
    let idx = 0;
    if (this.pendingChannel) {
      idx = Math.max(0, list.findIndex((c) => c.id === this.pendingChannel));
      this.pendingChannel = null;
    }
    this.chans.setEmpty(cat.id === FAV ? 'No favorite channels yet. Press the red button on a channel to add it.' : 'No channels in this category.');
    this.chans.setItems(list, idx);
  }

  setFocus(f) {
    this.focus = f;
    this.cats.setActive(f === 'cats');
    this.chans.setActive(f === 'chans');
  }

  showInfo(c) {
    this.info.innerHTML =
      '<div class="info-head">' + art(c.logo, c.name, 'logo lg') + '<div><div class="info-num">' + (c.num ? 'CH ' + c.num : '') + '</div>' +
      '<h2>' + esc(c.name) + '</h2></div></div><div class="epg"><div class="muted">Loading guide…</div></div>';
    loadImages(this.info);
    this.epgSoon(c);
  }

  async loadEpg(c) {
    let list = [];
    try { list = await ctx.api.shortEpg(c.id, 4); } catch (e) { /* guide is optional */ }
    if (this.chans.item !== c) return;
    const box = this.info.querySelector('.epg');
    if (!box) return;
    if (!list.length) {
      box.innerHTML = '<div class="muted">No guide information for this channel.</div>';
      return;
    }
    const now = Date.now() / 1000;
    box.innerHTML = list.slice(0, 3).map((p, i) => {
      const live = p.start <= now && p.end > now;
      const pct = live ? ((now - p.start) / (p.end - p.start)) * 100 : 0;
      return '<div class="prog' + (live ? ' now' : '') + '"><div class="when">' + (live ? 'NOW · ' : '') +
        fmtClock(new Date(p.start * 1000)) + ' – ' + fmtClock(new Date(p.end * 1000)) + '</div>' +
        '<div class="ptitle">' + esc(p.title) + '</div>' +
        (live ? '<div class="bar"><div style="width:' + pct + '%"></div></div>' : '') +
        (i === 0 && p.desc ? '<div class="pdesc">' + esc(p.desc) + '</div>' : '') + '</div>';
    }).join('');
  }

  key(k) {
    if (this.focus === 'cats') {
      if (this.cats.key(k)) return true;
      if (k === 'right' || k === 'enter') {
        this.loadSoon.cancel();
        this.loadCategory();
        if (this.channels.length || this.loadedCat !== this.cats.item.id) this.setFocus('chans');
        return true;
      }
      return k !== 'back';
    }
    if (this.chans.key(k)) return true;
    if (k === 'left') { this.setFocus('cats'); return true; }
    if (k === 'enter' && this.chans.item) {
      store.setLastLive({ catId: this.loadedCat, channelId: this.chans.item.id });
      playLive(this.channels, this.chans.index, this.loadedCat);
      return true;
    }
    if (k === 'red' && this.chans.item) {
      toggleFav('live', this.chans.item);
      favCount(this.categories);
      this.cats.render();
      if (this.loadedCat === FAV) this.loadCategory(true);
      else this.chans.render();
      return true;
    }
    return k !== 'back';
  }
}
