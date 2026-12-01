// Small helpers shared across the app. Runs on Samsung TVs 2015+ (see scripts/build.js).
import { ready } from './thumbs.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
}

// Only allow http(s) image URLs from the provider; anything else is dropped.
export function imgUrl(u) {
  if (!u || typeof u !== 'string') return '';
  u = u.trim();
  return /^https?:\/\//i.test(u) ? u : '';
}

export function $(sel, root) {
  return (root || document).querySelector(sel);
}

export function num(v, d) {
  const n = Number(v);
  return isFinite(n) ? n : d === undefined ? 0 : d;
}

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}

export function fmtDuration(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
}

// 6720 -> "1h 52m", 2700 -> "45 min"
export function fmtRuntime(sec) {
  sec = Math.floor(sec || 0);
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h ? h + 'h ' + m + 'm' : m + ' min';
}

export function fmtClock(d) {
  d = d || new Date();
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}

export function fmtDate(d) {
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

// Xtream EPG titles/descriptions are base64 encoded UTF-8.
export function b64(s) {
  if (!s) return '';
  try {
    return decodeURIComponent(escape(atob(s)));
  } catch (e) {
    return String(s);
  }
}

export function debounce(fn, ms) {
  let t = null;
  const d = function () {
    const args = arguments;
    clearTimeout(t);
    t = setTimeout(() => fn.apply(null, args), ms);
  };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function initials(name) {
  const words = String(name || '?').replace(/[\s\-_.,:;|/()[\]{}!?'"&+*#@]+/g, ' ').trim().split(' ');
  return ((words[0] || '?')[0] + (words[1] ? words[1][0] : '')).toUpperCase();
}

// Stable pleasant colour from a string, used for placeholder art.
export function hue(str) {
  let h = 0;
  str = String(str || '');
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
  return h;
}

export function placeholder(name, cls) {
  return '<div class="ph ' + (cls || '') + '" style="background:hsl(' + hue(name) + ',35%,26%)">' + esc(initials(name)) + '</div>';
}

// <img> with an initials tile underneath (covers missing/broken/slow provider images).
// The picture is shown at once if a shrunk copy is ready (see thumbs.js); otherwise it's left in
// data-src for loadImages() in ui.js, which lists call when scrolling stops and other screens call
// right after drawing, so key presses are never slowed by downloads or decodes.
export function art(url, name, cls) {
  const u = imgUrl(url);
  if (!u) return placeholder(name, cls);
  const now = ready(u, cls || '');
  return '<div class="art ' + (cls || '') + '">' + placeholder(name, cls) +
    '<img ' + (now ? 'src="' + esc(now) + '"' : 'data-src="' + esc(u) + '" data-fit="' + esc(cls || '') + '"') +
    ' alt="" decoding="async" onload="this.parentNode.className+=\' ok\'" onerror="this.remove()"></div>';
}

// Full-screen backdrop behind movie/series details, shrunk like other pictures (thumbs.js):
// part of it is redrawn on every button press, and providers send it at full HD or larger.
export function backdrop(el, url) {
  el.innerHTML = url ? '<img data-src="' + esc(url) + '" data-fit="backdrop" alt="" decoding="async" onerror="this.remove()">' : '';
}

export const icons = {
  live: '<svg viewBox="0 0 24 24"><path d="M21 6h-7.6l3.3-3.3-.7-.7L12 6 8 2l-.7.7L10.6 6H3a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2zm0 13H3V8h18v11z"/></svg>',
  movie: '<svg viewBox="0 0 24 24"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V4h-4z"/></svg>',
  series: '<svg viewBox="0 0 24 24"><path d="M4 6H2v14a2 2 0 0 0 2 2h14v-2H4V6zm16-4H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-8 12.5v-9l6 4.5-6 4.5z"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 17.3l6.2 3.7-1.6-7 5.4-4.7-7.2-.6L12 2 9.2 8.7 2 9.3l5.4 4.7-1.6 7z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><path d="M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 9.5 16a6.5 6.5 0 0 0 4.2-1.6l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z"/></svg>',
  settings: '<svg viewBox="0 0 24 24"><path d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.3 7.3 0 0 0-1.7-1L15 3.3h-4l-.4 2.6a7.3 7.3 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.2 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1l.4 2.6h4l.4-2.6c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5-2.2-1.6zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>',
};
