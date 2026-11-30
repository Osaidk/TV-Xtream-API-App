// Wrapper around Samsung's AVPlay (webapis.avplay), which renders video on a hardware
// plane *behind* the web page. The page must be transparent wherever video should show.
// Docs: https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html

const ERRORS = {
  PLAYER_ERROR_CONNECTION_FAILED: "Couldn't connect to the stream.",
  PLAYER_ERROR_NOT_SUPPORTED_FILE: "This video format isn't supported by the TV.",
  PLAYER_ERROR_NOT_SUPPORTED_FORMAT: "This video format isn't supported by the TV.",
  PLAYER_ERROR_INVALID_URI: 'The stream address is invalid.',
  PLAYER_ERROR_STREAMING_PLAYER: 'The stream stopped unexpectedly.',
  PLAYER_ERROR_TIMEOUT: 'The stream timed out.',
};

function friendly(err) {
  const name = (err && (err.name || err.message || err)) || '';
  const key = Object.keys(ERRORS).find((k) => String(name).indexOf(k) > -1);
  return key ? ERRORS[key] : 'Playback failed' + (name ? ' (' + name + ')' : '') + '.';
}

export class Player {
  constructor() {
    this.av = window.webapis && window.webapis.avplay;
    this.handlers = {};
    this.gen = 0; // increments on every open(); stale callbacks are ignored
    this.isLive = false;
    this.rect = null;
  }

  on(event, fn) { this.handlers[event] = fn; }
  off() { this.handlers = {}; }
  emit(event, a) { if (this.handlers[event]) this.handlers[event](a); }

  available() { return !!this.av; }

  state() {
    try { return this.av ? this.av.getState() : 'NONE'; } catch (e) { return 'NONE'; }
  }

  // Opens and starts a stream. Resolves when playback has started.
  open(url, opts) {
    opts = opts || {};
    const gen = ++this.gen;
    const av = this.av;
    this.isLive = !!opts.live;
    if (!av) return Promise.reject(new Error('AVPlay is not available on this device.'));
    this.close(true);
    return new Promise((resolve, reject) => {
      const stale = () => gen !== this.gen;
      try {
        av.open(url);
        av.setListener({
          onbufferingstart: () => { if (!stale()) this.emit('buffering', 0); },
          onbufferingprogress: (p) => { if (!stale()) this.emit('buffering', p); },
          onbufferingcomplete: () => { if (!stale()) this.emit('buffering', null); },
          oncurrentplaytime: (ms) => { if (!stale()) this.emit('time', ms); },
          onstreamcompleted: () => { if (!stale()) this.emit('ended'); },
          onerror: (type) => { if (!stale()) this.emit('error', friendly(type)); },
          onevent: () => {},
          onsubtitlechange: () => {},
          ondrmevent: () => {},
        });
        this.applyRect();
        av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX');
        if (this.isLive) {
          try { av.setTimeoutForBuffering(15); } catch (e) { /* not supported on all models */ }
        }
        // The Q70A is a 4K TV: AVPlay needs 4K mode switched on before prepare for UHD streams.
        if (opts.uhd) {
          try { av.setStreamingProperty('SET_MODE_4K', 'TRUE'); } catch (e) { /* not supported */ }
        }
        this.emit('buffering', 0);
        av.prepareAsync(() => {
          if (stale()) return;
          const start = () => {
            if (stale()) return;
            try {
              av.play();
              this.emit('buffering', null);
              resolve();
            } catch (e) {
              reject(new Error(friendly(e)));
            }
          };
          if (opts.startMs > 0) {
            try {
              av.seekTo(Math.floor(opts.startMs), start, start);
            } catch (e) { start(); }
          } else start();
        }, (err) => {
          if (!stale()) reject(new Error(friendly(err)));
        });
      } catch (e) {
        reject(new Error(friendly(e)));
      }
    });
  }

  close(keepGen) {
    if (!keepGen) this.gen++;
    if (!this.av) return;
    try {
      const s = this.av.getState();
      if (s !== 'NONE' && s !== 'IDLE') this.av.stop();
    } catch (e) { /* ignore */ }
    try { this.av.close(); } catch (e) { /* ignore */ }
  }

  play() { try { this.av.play(); } catch (e) { /* ignore */ } }
  pause() { try { this.av.pause(); } catch (e) { /* ignore */ } }
  toggle() {
    const s = this.state();
    if (s === 'PLAYING') this.pause();
    else if (s === 'PAUSED' || s === 'READY') this.play();
    return this.state();
  }

  seekTo(ms) {
    const dur = this.duration();
    ms = Math.max(0, dur ? Math.min(ms, dur - 2000) : ms);
    return new Promise((resolve) => {
      try { this.av.seekTo(Math.floor(ms), resolve, resolve); } catch (e) { resolve(); }
    });
  }

  currentTime() { try { return this.av.getCurrentTime() || 0; } catch (e) { return 0; } }
  duration() { try { return this.av.getDuration() || 0; } catch (e) { return 0; } }

  // Video area in page CSS pixels; null = full screen. AVPlay wants 1920x1080-based coordinates.
  setRect(rect) {
    this.rect = rect;
    this.applyRect();
  }
  applyRect() {
    if (!this.av) return;
    const scale = 1920 / (window.innerWidth || 1920);
    const r = this.rect || { x: 0, y: 0, w: window.innerWidth || 1920, h: window.innerHeight || 1080 };
    try {
      this.av.setDisplayRect(Math.round(r.x * scale), Math.round(r.y * scale), Math.round(r.w * scale), Math.round(r.h * scale));
    } catch (e) { /* only valid while a stream is open */ }
  }

  suspend() { try { this.av.suspend(); } catch (e) { /* ignore */ } }
  restore() { try { this.av.restore(); } catch (e) { /* ignore */ } }
}

export const player = new Player();
