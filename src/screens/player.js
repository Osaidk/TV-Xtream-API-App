// Full-screen playback for live channels and movies/episodes.
import { ctx } from '../ctx.js';
import { esc, art, fmtClock, fmtDuration, debounce } from '../util.js';
import { store } from '../storage.js';
import { toast, loadImages } from '../ui.js';
import { player } from '../player.js';
import { toggleFav } from './nav.js';
import { ChannelList } from './channel-list.js';

const OSD_MS = 5000;
const LIVE_RETRIES = [1500, 4000]; // automatic reconnect delays for live streams

export class PlayerScreen {
  constructor(opts) {
    this.cls = 'player';
    this.mode = opts.mode; // 'live' | 'vod'
    this.list = opts.list;
    this.index = opts.index || 0;
    this.catId = opts.catId || null; // live: category the list came from, if any
    this.startMs = opts.startMs || 0;
    this.retries = 0;
    this.seekTarget = null;
    this.seekStreak = 0;
    this.lastSave = 0;
    this.digits = '';
  }

  get item() { return this.list[this.index]; }
  get live() { return this.mode === 'live'; }
  progressKey(it) { it = it || this.item; return (it.kind === 'episode' ? 'ep:' : 'movie:') + it.id; }

  mount(el) {
    el.innerHTML =
      '<div class="osd osd-top"><div class="osd-titles"><div class="osd-title"></div><div class="osd-sub"></div></div><div class="clock"></div></div>' +
      '<div class="osd osd-bottom"></div>' +
      '<div class="center-state"></div>' +
      '<div class="num-entry"></div>';
    this.top = el.querySelector('.osd-top');
    this.bottom = el.querySelector('.osd-bottom');
    this.center = el.querySelector('.center-state');
    this.numEl = el.querySelector('.num-entry');
    this.openSoon = debounce(() => this.open(), 350);
    this.seekSoon = debounce(() => this.applySeek(), 700);
    this.numSoon = debounce(() => this.commitNumber(), 1500);
    player.on('buffering', (p) => this.setBuffering(p));
    player.on('time', (ms) => { this.lastTime = ms; });
    player.on('ended', () => this.onEnded());
    player.on('error', (msg) => this.onError(msg));
    this.ui = setInterval(() => this.updateUi(), 1000);
    if (this.live) {
      this.chlist = new ChannelList(el, {
        playing: () => this.item,
        onTune: (list, index, catId) => this.tune(list, index, catId),
      });
    }
  }

  show(first) {
    document.body.classList.add('playing');
    player.setRect(null);
    if (first) this.open();
  }

  hide() {
    this.saveProgress(true);
    document.body.classList.remove('playing');
    player.close();
    player.off();
  }

  unmount() {
    clearInterval(this.ui);
    clearTimeout(this.osdTimer);
    clearTimeout(this.retryTimer);
    this.openSoon.cancel();
    this.seekSoon.cancel();
    this.numSoon.cancel();
    if (this.chlist) this.chlist.destroy();
  }

  // ------------------------------------------------------------- playback
  async open() {
    const it = this.item;
    clearTimeout(this.retryTimer);
    this.error = null;
    this.ended = false;
    this.paused = false;
    this.seekTarget = null;
    this.lastTime = 0;
    this.renderOsd();
    this.showOsd();
    let url;
    if (this.live) {
      this.format = this.forceFormat || ctx.liveFormat || ctx.api.liveFormat(store.settings().liveFormat);
      url = ctx.api.liveUrl(it.id, this.format);
      store.addRecentChannel(it);
      store.setLastLive(Object.assign({}, store.lastLive() || {}, { channelId: it.id }));
      this.loadEpg(it);
    } else {
      url = it.kind === 'episode' ? ctx.api.episodeUrl(it.id, it.ext) : ctx.api.movieUrl(it.id, it.ext);
    }
    const target = it;
    try {
      await player.open(url, { live: this.live, startMs: this.startMs, uhd: /(^|[^a-z0-9])(4k|uhd|2160p?)([^a-z0-9]|$)/i.test(it.name) });
      if (target !== this.item) return;
      if (this.live && this.forceFormat) ctx.liveFormat = this.forceFormat; // the other format worked: keep it
      this.startMs = 0;
      this.retries = 0;
      this.playingAt = Date.now();
      this.setBuffering(null);
      this.renderOsd();
      this.showOsd();
    } catch (e) {
      if (target === this.item) this.onError(e.message);
    }
  }

  onError(msg) {
    // Some providers refuse one live format (often .ts) but serve the other: try it once, and if it
    // works keep using it for the rest of this session.
    if (this.live && !this.triedOther) {
      this.triedOther = true;
      this.forceFormat = this.format === 'ts' ? 'm3u8' : 'ts';
      this.center.innerHTML = '<div class="spinner"></div>';
      this.open();
      return;
    }
    if (this.live && this.retries < LIVE_RETRIES.length) {
      this.center.innerHTML = '<div class="spinner"></div><div class="state-text">Reconnecting…</div>';
      this.retryTimer = setTimeout(() => this.open(), LIVE_RETRIES[this.retries++]);
      return;
    }
    this.error = msg;
    player.close();
    this.center.innerHTML = '<div class="error-panel"><h2>Can\'t play ' + esc(this.titleText()) + '</h2><p>' + esc(msg) + '</p>' +
      '<p class="muted">OK: try again' + (this.live ? ' · ▲▼: other channel' : '') + ' · ↩: back</p></div>';
    this.showOsd(true);
  }

  onEnded() {
    if (this.live) { this.onError('The stream ended.'); return; }
    const it = this.item;
    const dur = player.duration() / 1000;
    store.saveProgress(this.progressKey(it), dur || 1, dur || 1, it);
    this.ended = true;
    if (this.index + 1 < this.list.length) {
      this.index++;
      this.startMs = 0;
      toast('Playing next: ' + this.titleText());
      this.open();
    } else {
      ctx.router.pop();
    }
  }

  saveProgress(force) {
    if (this.live || this.ended || this.error) return;
    const pos = player.currentTime() / 1000;
    const dur = player.duration() / 1000;
    if (pos < 5) return;
    if (!force && Date.now() - this.lastSave < 10000) return;
    this.lastSave = Date.now();
    store.saveProgress(this.progressKey(), pos, dur, this.item);
  }

  setBuffering(p) {
    if (this.error) return;
    this.buffering = p !== null && p !== undefined;
    if (this.buffering) this.center.innerHTML = '<div class="spinner"></div>' + (p > 0 ? '<div class="state-text">' + p + '%</div>' : '');
    else if (!this.paused) this.center.innerHTML = '';
  }

  // ------------------------------------------------------------- live helpers
  zap(delta) {
    if (this.list.length < 2) return;
    this.tuneIndex((this.index + delta + this.list.length) % this.list.length);
  }

  // From the channel list: possibly a different category's list.
  tune(list, index, catId) {
    const same = list[index] && list[index].id === this.item.id;
    this.list = list;
    this.catId = catId;
    store.setLastLive({ catId, channelId: list[index].id });
    if (same) { this.index = index; this.renderOsd(); this.showOsd(); return; }
    this.tuneIndex(index);
  }

  tuneIndex(i) {
    this.index = i;
    this.retries = 0;
    this.triedOther = false;
    this.forceFormat = null;
    player.close();
    this.center.innerHTML = '<div class="spinner"></div>';
    this.error = null;
    this.epg = null;
    this.renderOsd();
    this.showOsd();
    this.openSoon();
  }

  async loadEpg(it) {
    this.epg = null;
    try {
      const list = await ctx.api.shortEpg(it.id, 2);
      if (it === this.item) { this.epg = list; this.renderOsd(); }
    } catch (e) { /* optional */ }
  }

  typeDigit(d) {
    if (this.digits.length >= 4) return;
    this.digits += d;
    this.numEl.textContent = this.digits;
    this.numEl.classList.add('show');
    this.numSoon();
  }

  commitNumber() {
    const n = Number(this.digits);
    this.digits = '';
    this.numEl.classList.remove('show');
    const i = this.list.findIndex((c) => c.num === n);
    if (i < 0) { toast('Channel ' + n + ' not in this list'); return; }
    if (i !== this.index) this.zap(i - this.index);
  }

  // ------------------------------------------------------------- vod helpers
  seekBy(sec) {
    const dur = player.duration();
    if (!dur) return;
    const base = this.seekTarget !== null ? this.seekTarget : player.currentTime();
    this.seekStreak++;
    this.seekTarget = Math.max(0, Math.min(dur - 2000, base + sec * 1000));
    this.renderOsd();
    this.showOsd();
    this.seekSoon();
  }

  async applySeek() {
    const t = this.seekTarget;
    this.seekStreak = 0;
    if (t === null) return;
    await player.seekTo(t);
    this.seekTarget = null;
    this.renderOsd();
    this.saveProgress(true);
  }

  togglePause() {
    const s = player.toggle();
    this.paused = s === 'PAUSED';
    this.center.innerHTML = this.paused ? '<div class="state-icon">❚❚</div>' : '';
    this.renderOsd();
    this.showOsd(this.paused);
  }

  // ------------------------------------------------------------- OSD
  titleText() {
    const it = this.item;
    if (this.live) return it.name;
    return it.kind === 'episode' ? it.seriesName : it.name;
  }

  renderOsd() {
    const it = this.item;
    this.top.querySelector('.osd-title').textContent = this.titleText();
    this.top.querySelector('.osd-sub').textContent = this.live
      ? (it.num ? 'CH ' + it.num : '')
      : it.kind === 'episode' ? 'Season ' + it.season + ' · Episode ' + it.num + (it.title ? ' · ' + it.title : '') : (it.year || '');
    this.top.querySelector('.clock').textContent = fmtClock();
    if (this.live) this.renderLiveBar(); else this.renderVodBar();
  }

  renderLiveBar() {
    const it = this.item;
    const now = Date.now() / 1000;
    const cur = this.epg && this.epg.find((p) => p.start <= now && p.end > now);
    const next = this.epg && this.epg.find((p) => p.start >= now);
    const pct = cur ? ((now - cur.start) / (cur.end - cur.start)) * 100 : 0;
    this.bottom.innerHTML = '<div class="live-bar">' + art(it.logo, it.name, 'logo md') +
      '<div class="live-text"><div class="live-name"><span class="live-dot">● LIVE</span>' + (it.num ? '<span class="chnum">' + it.num + '</span>' : '') + esc(it.name) +
      (store.isFavorite('live', it.id) ? ' <span class="fav-inline">★</span>' : '') + '</div>' +
      (cur ? '<div class="now">' + esc(cur.title) + '<span class="muted"> ' + fmtClock(new Date(cur.start * 1000)) + ' – ' + fmtClock(new Date(cur.end * 1000)) + '</span></div>' +
        '<div class="bar"><div style="width:' + pct + '%"></div></div>' : '<div class="now muted">No guide information</div>') +
      (next ? '<div class="next"><span class="muted">Next ' + fmtClock(new Date(next.start * 1000)) + '</span> ' + esc(next.title) + '</div>' : '') +
      '</div><div class="osd-keys muted">OK Channel list · ▲▼ Channel · 0-9 Number · <span class="k-red-dot"></span> Favorite</div></div>';
    loadImages(this.bottom);
  }

  renderVodBar() {
    const dur = player.duration();
    const cur = this.seekTarget !== null ? this.seekTarget : player.currentTime();
    const pct = dur ? (cur / dur) * 100 : 0;
    this.bottom.innerHTML = '<div class="vod-bar"><div class="vod-state">' + (this.paused ? '▶' : '❚❚') + '</div>' +
      '<div class="vod-progress"><div class="track"><div class="fill" style="width:' + pct + '%"></div><div class="knob" style="left:' + pct + '%"></div></div>' +
      '<div class="times"><span>' + fmtDuration(cur / 1000) + (this.seekTarget !== null ? ' <span class="seek-delta">' + seekLabel(this.seekTarget - player.currentTime()) + '</span>' : '') +
      '</span><span>' + (dur ? '-' + fmtDuration((dur - cur) / 1000) : '') + '</span></div></div>' +
      '<div class="osd-keys muted">◀▶ Seek · OK Pause</div></div>';
  }

  showOsd(sticky) {
    this.el.classList.add('osd-on');
    clearTimeout(this.osdTimer);
    if (!sticky) this.osdTimer = setTimeout(() => this.hideOsd(), OSD_MS);
  }

  hideOsd() {
    if (this.error || this.paused || this.seekTarget !== null) return;
    this.el.classList.remove('osd-on');
  }

  updateUi() {
    if (this.el.classList.contains('osd-on')) {
      if (this.live) this.top.querySelector('.clock').textContent = fmtClock();
      else this.renderVodBar();
    }
    this.saveProgress(false);
  }

  // ------------------------------------------------------------- keys
  key(k) {
    if (this.chlist && this.chlist.isOpen) return this.chlist.key(k);
    if (k === 'back') {
      if (this.digits) { this.digits = ''; this.numEl.classList.remove('show'); this.numSoon.cancel(); return true; }
      return false; // router pops; hide() saves progress
    }
    if (k === 'stop') { ctx.router.pop(); return true; }
    if (k === 'info') {
      if (this.el.classList.contains('osd-on')) this.el.classList.remove('osd-on'); else { this.renderOsd(); this.showOsd(); }
      return true;
    }
    if (this.error && k === 'enter') { this.retries = 0; this.triedOther = false; this.forceFormat = null; this.open(); return true; }

    if (this.live) {
      if (k === 'up' || k === 'chup') { this.zap(-1); return true; }
      if (k === 'down' || k === 'chdown') { this.zap(1); return true; }
      if (/^d\d$/.test(k)) { this.typeDigit(k.slice(1)); return true; }
      if (k === 'red') { toggleFav('live', this.item); this.renderOsd(); this.showOsd(); return true; }
      if (k === 'enter' || k === 'left') {
        this.el.classList.remove('osd-on');
        this.chlist.open(this.list, this.index, this.catId);
        return true;
      }
      if (k === 'right') { this.renderOsd(); this.showOsd(); return true; }
      return true;
    }

    if (k === 'enter' || k === 'playpause' || k === 'play' || k === 'pause') {
      if (k === 'play' && !this.paused) return true;
      if (k === 'pause' && this.paused) return true;
      this.togglePause();
      return true;
    }
    if (k === 'left' || k === 'right') {
      const step = this.seekStreak < 4 ? 10 : this.seekStreak < 10 ? 30 : 60;
      this.seekBy(k === 'left' ? -step : step);
      return true;
    }
    if (k === 'rw' || k === 'ff') { this.seekBy(k === 'rw' ? -60 : 60); return true; }
    if (k === 'up' || k === 'down') { this.renderOsd(); this.showOsd(); return true; }
    return true;
  }
}

function seekLabel(ms) {
  const s = Math.round(ms / 1000);
  return (s >= 0 ? '+' : '-') + fmtDuration(Math.abs(s));
}
