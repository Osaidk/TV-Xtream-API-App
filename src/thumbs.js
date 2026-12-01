// Shrinks provider pictures to the size they're shown at, once, and keeps the small copy.
//
// Why: TVs decode pictures on the CPU while drawing. Providers send posters around 640x900 and
// logos up to 512x512, so a 195x292 poster costs ~35 ms to decode on a 2021 Q70A, and a grid row
// coming into view (6 posters) held up the next frame by 200–400 ms. The TV also doesn't keep
// big decoded pictures around, so scrolling back decoded them all again. A shrunk copy decodes
// in ~1–2 ms and stays small in memory.
//
// How: fetch the picture, decode it with createImageBitmap (off the main thread), draw it at the
// display size on a canvas, encode that (JPEG, or PNG for logos that need transparency) and show it
// through a blob: URL. Up to MAX copies are kept (least recently used dropped first).
// TVs without createImageBitmap (2015–2016) or pictures that can't be fetched use the original.

// Display box per art class (from css/app.css), with a little extra for the focus zoom.
// cover: fills the box (posters); contain: fits inside it (logos, which have transparency).
const BOXES = {
  'poster': [212, 316, 'cover'],
  'poster md': [216, 324, 'cover'],
  'thumb': [56, 84, 'cover'],
  'wide': [380, 182, 'cover'],
  'logo sm': [52, 52, 'contain'],
  'logo': [88, 88, 'contain'],
  'logo md': [100, 100, 'contain'],
  'logo lg': [128, 128, 'contain'],
  // shown at 32% opacity under a gradient, so half resolution looks the same
  'backdrop': [960, 540, 'cover'],
};
const MAX = 400;
const WORKERS = 2;

const supported = typeof createImageBitmap === 'function' && typeof fetch === 'function' &&
  typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' &&
  typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.toBlob === 'function';

const done = new Map(); // key -> { src, blob } (blob: true when src is an object URL we own)
const jobs = []; // newest last: the rows you just scrolled to are done first
const queued = {}; // key -> job
let running = 0;

const keyOf = (url, cls) => cls + '|' + url;

// The picture to show right away, if it's ready (or if there's nothing to shrink).
export function ready(url, cls) {
  if (!supported || !BOXES[cls]) return url;
  const k = keyOf(url, cls);
  const hit = done.get(k);
  if (!hit) return null;
  done.delete(k); // most recently used goes last
  done.set(k, hit);
  return hit.src;
}

// Shrink in the background, then show it in img (unless img has left the page by then).
export function request(img, url, cls) {
  const now = ready(url, cls);
  if (now) { img.src = now; return; }
  const k = keyOf(url, cls);
  let job = queued[k];
  if (!job) {
    job = queued[k] = { k, url, cls, imgs: [] };
    jobs.push(job);
  } else {
    jobs.splice(jobs.indexOf(job), 1);
    jobs.push(job);
  }
  job.imgs.push(img);
  pump();
}

function pump() {
  while (running < WORKERS && jobs.length) {
    const job = jobs.pop();
    delete queued[job.k];
    const imgs = job.imgs.filter((i) => document.body.contains(i));
    if (!imgs.length) continue; // scrolled away before its turn
    running++;
    shrink(job.url, BOXES[job.cls]).then((r) => r, () => null).then((r) => {
      running--;
      remember(job.k, r ? { src: r, blob: true } : { src: job.url, blob: false });
      const src = r || job.url;
      imgs.forEach((i) => { if (!i.getAttribute('src')) i.src = src; });
      pump();
    });
  }
}

function remember(k, entry) {
  done.set(k, entry);
  if (done.size > MAX) {
    const oldest = done.keys().next().value;
    const e = done.get(oldest);
    done.delete(oldest);
    if (e.blob) URL.revokeObjectURL(e.src);
  }
}

function shrink(url, box) {
  return fetch(url, { credentials: 'omit' })
    .then((res) => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.blob();
    })
    .then((blob) => createImageBitmap(blob))
    .then((bmp) => {
      const W = box[0], H = box[1];
      const s = box[2] === 'cover' ? Math.max(W / bmp.width, H / bmp.height) : Math.min(W / bmp.width, H / bmp.height);
      if (s >= 0.8) { // already about the right size: keep the original
        if (bmp.close) bmp.close();
        return null;
      }
      const w = Math.max(1, Math.round(bmp.width * s));
      const h = Math.max(1, Math.round(bmp.height * s));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'medium';
      g.drawImage(bmp, 0, 0, w, h);
      if (bmp.close) bmp.close();
      const type = box[2] === 'cover' ? 'image/jpeg' : 'image/png';
      return new Promise((resolve) => c.toBlob((b) => resolve(b ? URL.createObjectURL(b) : null), type, 0.86));
    });
}
