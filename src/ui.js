// UI building blocks: virtualised list & grid (only visible rows are in the DOM, so
// categories with thousands of channels stay fast on TV hardware), router, dialogs, toasts.
import { esc } from './util.js';
import { request } from './thumbs.js';

// Shared engine for VList / Grid, tuned for TV CPUs:
//  - only rows in view exist in the DOM, and they are reused while scrolling (no innerHTML rebuilds)
//  - scrolling moves one container with a transform
//  - repaints are batched to one per animation frame, so holding a key never builds a backlog
//  - images load only after scrolling settles (already-seen images show immediately)
class Virtual {
  constructor(el, opts, cls) {
    this.el = el;
    this.renderItem = opts.render;
    this.onFocus = opts.onFocus || null;
    this.emptyText = opts.empty || 'Nothing here';
    this.items = [];
    this.index = 0;
    this.first = 0; // first visible line (row of items)
    this.active = false;
    this.selected = -1;
    this.nodes = {}; // index -> element
    this.raf = 0;
    this.settle = 0;
    el.classList.add(cls);
    el.innerHTML = '<div class="v-inner"></div><div class="v-empty empty"></div><div class="scrollbar"><div></div></div>';
    this.inner = el.children[0];
    this.emptyEl = el.children[1];
    this.bar = el.children[2].firstChild;
    this.height = 0;
  }

  get item() { return this.items[this.index]; }
  viewHeight() { return this.height || (this.height = this.el.clientHeight) || 800; }

  setItems(items, index) {
    this.items = items || [];
    this.index = Math.max(0, Math.min(index || 0, this.items.length - 1));
    this.first = 0;
    this.clear();
    this.paint();
    if (this.onFocus && this.items.length) this.onFocus(this.item, this.index);
  }
  setActive(a) { if (a !== this.active) { this.active = a; this.el.classList.toggle('active', a); this.paint(); } }
  setEmpty(text) { this.emptyText = text; }

  focus(i) {
    if (!this.items.length) return false;
    i = Math.max(0, Math.min(i, this.items.length - 1));
    if (i === this.index) return false;
    this.index = i;
    this.schedule();
    if (this.onFocus) this.onFocus(this.item, i);
    return true;
  }
  move(d) { return this.focus(this.index + d); }

  // Re-render row contents (e.g. a favorite star changed), keeping position.
  render() { this.clear(); this.paint(); }

  clear() {
    this.inner.innerHTML = '';
    this.nodes = {};
  }
  schedule() {
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); });
  }

  paint() {
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    const n = this.items.length;
    // The empty/loading message only changes when the list empties or its text changes, so it's
    // only rewritten then (writing it on every key press would cost a style and layout pass).
    const emptyKey = n ? '' : this.emptyText;
    if (emptyKey !== this.emptyKey) {
      this.emptyKey = emptyKey;
      this.emptyEl.style.display = n ? 'none' : '';
      // While loading, show static placeholder shapes (no shimmer animation: nothing to repaint).
      const loading = this.emptyText === 'Loading…';
      this.emptyEl.className = 'v-empty ' + (loading ? 'skel' : 'empty');
      if (n) this.emptyEl.textContent = '';
      else if (loading) this.emptyEl.innerHTML = this.skeleton();
      else this.emptyEl.textContent = this.emptyText;
    }
    if (!n) { this.clear(); this.showBar(false); return; }
    const L = this.layout();
    const start = L.first * L.per;
    const end = Math.min(n, (L.first + L.vis + 1) * L.per);
    let added = false;
    // drop rows that scrolled out
    for (const k in this.nodes) {
      if (k < start || k >= end) { this.inner.removeChild(this.nodes[k]); delete this.nodes[k]; }
    }
    // add rows that scrolled in; update state classes on the rest
    let frag = null;
    for (let i = start; i < end; i++) {
      let node = this.nodes[i];
      const cls = this.baseCls + (i === this.index ? (this.active ? ' focused' : ' current') : '') + (i === this.selected ? ' selected' : '');
      if (!node) {
        node = document.createElement('div');
        node.style.cssText = this.position(i);
        node.innerHTML = this.renderItem(this.items[i], i);
        node.className = cls;
        this.nodes[i] = node;
        (frag || (frag = document.createDocumentFragment())).appendChild(node);
        added = true;
      } else if (node.className !== cls) node.className = cls;
    }
    if (frag) this.inner.appendChild(frag);
    const y = -L.first * L.lineH;
    if (y !== this.y) { this.y = y; this.inner.style.transform = 'translate3d(0,' + y + 'px,0)'; }
    this.paintBar(L);
    if (added) {
      clearTimeout(this.settle);
      this.settle = setTimeout(() => loadImages(this.inner), 160);
    }
  }

  paintBar(L) {
    const lines = Math.ceil(this.items.length / L.per);
    const show = lines > L.vis;
    this.showBar(show);
    if (!show) return;
    const H = this.viewHeight();
    const h = Math.round(Math.max(40, (L.vis / lines) * H));
    if (h !== this.barH) { this.barH = h; this.bar.style.height = h + 'px'; }
    const y = Math.round((L.first / (lines - L.vis)) * (H - h));
    if (y !== this.barY) { this.barY = y; this.bar.style.transform = 'translate3d(0,' + y + 'px,0)'; }
  }

  showBar(show) {
    if (show !== this.barShown) { this.barShown = show; this.bar.parentNode.style.display = show ? '' : 'none'; }
  }
}

export class VList extends Virtual {
  constructor(el, opts) {
    super(el, opts, 'vlist');
    this.rowH = opts.rowHeight;
    this.baseCls = 'row';
  }
  visibleRows() { return Math.max(1, Math.floor(this.viewHeight() / this.rowH)); }
  layout() {
    const vis = this.visibleRows();
    const n = this.items.length;
    // Keep a row of context above/below the focused row while scrolling.
    if (this.index < this.first + 1) this.first = this.index - 1;
    if (this.index > this.first + vis - 2) this.first = this.index - vis + 2;
    this.first = Math.max(0, Math.min(this.first, n - vis));
    return { first: this.first, vis, per: 1, lineH: this.rowH };
  }
  position(i) { return 'top:' + i * this.rowH + 'px;height:' + this.rowH + 'px'; }
  skeleton() {
    let html = '';
    for (let i = 0; i < this.visibleRows(); i++) {
      html += '<div class="skel-row" style="top:' + i * this.rowH + 'px;height:' + this.rowH + 'px"><i></i><b style="width:' + (40 + ((i * 37) % 45)) + '%"></b></div>';
    }
    return html;
  }
  key(k) {
    const page = this.visibleRows() - 1;
    if (k === 'up') return this.move(-1);
    if (k === 'down') return this.move(1);
    if (k === 'chup') return this.move(-page) || true;
    if (k === 'chdown') return this.move(page) || true;
    return false;
  }
}

export class Grid extends Virtual {
  constructor(el, opts) {
    super(el, opts, 'grid');
    this.cols = opts.cols;
    this.cellW = opts.cellW;
    this.cellH = opts.cellH;
    this.baseCls = 'cell';
  }
  visibleRows() { return Math.max(1, Math.floor(this.viewHeight() / this.cellH)); }
  layout() {
    const vis = this.visibleRows();
    const rows = Math.ceil(this.items.length / this.cols);
    const row = Math.floor(this.index / this.cols);
    if (row < this.first) this.first = row;
    if (row > this.first + vis - 1) this.first = row - vis + 1;
    this.first = Math.max(0, Math.min(this.first, rows - vis));
    return { first: this.first, vis, per: this.cols, lineH: this.cellH };
  }
  skeleton() {
    let html = '';
    for (let i = 0; i < this.cols * this.visibleRows(); i++) {
      html += '<div class="skel-cell" style="left:' + (i % this.cols) * this.cellW + 'px;top:' + Math.floor(i / this.cols) * this.cellH + 'px;width:' + this.cellW + 'px"><i></i><b></b></div>';
    }
    return html;
  }
  position(i) {
    return 'left:' + (i % this.cols) * this.cellW + 'px;top:' + Math.floor(i / this.cols) * this.cellH + 'px;width:' + this.cellW + 'px;height:' + this.cellH + 'px';
  }
  // Returns false when the move would leave the grid (so the caller can move focus elsewhere).
  key(k) {
    const c = this.index % this.cols;
    const n = this.items.length;
    if (k === 'left') return c > 0 ? this.focus(this.index - 1) : false;
    if (k === 'right') return c < this.cols - 1 && this.index + 1 < n ? this.focus(this.index + 1) : false;
    if (k === 'up') return this.index - this.cols >= 0 ? this.focus(this.index - this.cols) : false;
    if (k === 'down') {
      if (this.index + this.cols < n) return this.focus(this.index + this.cols);
      const lastRow = Math.floor((n - 1) / this.cols);
      return Math.floor(this.index / this.cols) < lastRow ? this.focus(n - 1) : false;
    }
    const page = this.cols * Math.max(1, this.visibleRows() - 1);
    if (k === 'chup') { this.focus(this.index - page); return true; }
    if (k === 'chdown') { this.focus(this.index + page); return true; }
    return false;
  }
}

// Start loading the pictures waiting in a container (<img data-src>), shrunk to their display size.
export function loadImages(root) {
  const imgs = root.querySelectorAll('img[data-src]');
  for (let i = 0; i < imgs.length; i++) {
    const src = imgs[i].getAttribute('data-src');
    imgs[i].removeAttribute('data-src');
    request(imgs[i], src, imgs[i].getAttribute('data-fit') || '');
  }
}

// ---------------------------------------------------------------- router
// Screens: { mount(el), unmount(), show(), hide(), key(name) -> handled? }
export class Router {
  constructor(root, onEmptyBack) {
    this.root = root;
    this.stack = [];
    this.modal = null;
    this.onEmptyBack = onEmptyBack;
  }
  get top() { return this.stack[this.stack.length - 1]; }

  push(screen) {
    if (this.top) this.hide(this.top);
    const el = document.createElement('div');
    el.className = 'screen ' + (screen.cls || '');
    this.root.appendChild(el);
    screen.el = el;
    screen.router = this;
    this.stack.push(screen);
    screen.mount(el);
    if (screen.show) screen.show(true);
    return screen;
  }
  hide(s) {
    if (s.hide) s.hide();
    s.el.style.display = 'none';
  }
  pop() {
    const s = this.stack.pop();
    if (!s) return;
    if (s.hide) s.hide();
    if (s.unmount) s.unmount();
    s.el.remove();
    if (this.top) {
      this.top.el.style.display = '';
      if (this.top.show) this.top.show(false);
    }
  }
  replaceAll(screen) {
    while (this.stack.length) {
      const s = this.stack.pop();
      if (s.hide) s.hide();
      if (s.unmount) s.unmount();
      s.el.remove();
    }
    return this.push(screen);
  }

  key(k, e) {
    if (this.modal) return this.modal.key(k, e);
    const top = this.top;
    if (top && top.key(k, e)) return true;
    if (k === 'back') {
      if (this.stack.length > 1) this.pop();
      else if (this.onEmptyBack) this.onEmptyBack();
      return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------- dialog
export function dialog(router, opts) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'modal';
    const buttons = opts.buttons || [{ label: 'OK', value: true }];
    let idx = opts.focus || 0;
    const render = () => {
      el.innerHTML = '<div class="modal-box"><h2>' + esc(opts.title || '') + '</h2>' +
        (opts.message ? '<p>' + esc(opts.message) + '</p>' : '') +
        '<div class="buttons">' + buttons.map((b, i) => '<div class="btn' + (i === idx ? ' focused' : '') + '">' + esc(b.label) + '</div>').join('') +
        '</div></div>';
    };
    const close = (v) => {
      router.modal = null;
      el.remove();
      resolve(v);
    };
    render();
    document.getElementById('overlay').appendChild(el);
    router.modal = {
      key(k) {
        if (k === 'left' || k === 'up') { idx = Math.max(0, idx - 1); render(); }
        else if (k === 'right' || k === 'down') { idx = Math.min(buttons.length - 1, idx + 1); render(); }
        else if (k === 'enter') close(buttons[idx].value);
        else if (k === 'back') close(opts.cancelValue === undefined ? null : opts.cancelValue);
        return true;
      },
    };
  });
}

// ---------------------------------------------------------------- toast
let toastTimer = null;
export function toast(msg, ms) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms || 2500);
}

export function hints(list) {
  return '<div class="hints">' + list.map((h) => '<span class="hint"><i class="k k-' + h[0] + '">' + esc(keyLabel(h[0])) + '</i>' + esc(h[1]) + '</span>').join('') + '</div>';
}
function keyLabel(k) {
  const labels = { ok: 'OK', back: '↩', red: '', green: '', yellow: '', blue: '', arrows: '◀▶', updown: '▲▼', ch: 'CH', num: '0-9', play: '⏯' };
  return k in labels ? labels[k] : k;
}

export function spinner() {
  return '<div class="spinner"></div>';
}
