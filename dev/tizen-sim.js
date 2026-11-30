// Browser stand-in for the Samsung APIs the app uses, so it runs in a desktop browser:
//   webapis.avplay  -> a <video> element behind the page (hls.js for .m3u8, mpegts.js for .ts)
//   tizen.tvinputdevice / tizen.application -> no-ops
// Only loaded by dev/server.js; never packaged into the TV app.
(function () {
  var video = null, hls = null, ts = null, listener = {}, state = 'NONE', url = null, rect = null;

  // Send other servers' API calls and live streams through the simulator's local relay
  // (dev/server.js) — Chrome blocks reading them directly; the TV doesn't.
  function proxify(u) {
    try {
      var x = new URL(u, location.href);
      if (x.origin === location.origin || (x.protocol !== 'http:' && x.protocol !== 'https:')) return u;
      return '/proxy?url=' + encodeURIComponent(x.href);
    } catch (e) { return u; }
  }
  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) { return realFetch(typeof input === 'string' ? proxify(input) : input, init); };

  function fire(name, arg) { try { if (listener[name]) listener[name](arg); } catch (e) { console.error(e); } }

  function ensureVideo() {
    if (video) return video;
    video = document.createElement('video');
    video.id = 'sim-video';
    video.setAttribute('playsinline', '');
    video.style.cssText = 'position:fixed;left:0;top:0;width:1920px;height:1080px;z-index:-1;background:#000;object-fit:contain';
    document.body.insertBefore(video, document.body.firstChild);
    video.addEventListener('waiting', function () { if (state === 'PLAYING') fire('onbufferingstart'); });
    video.addEventListener('playing', function () { fire('onbufferingcomplete'); });
    video.addEventListener('timeupdate', function () { fire('oncurrentplaytime', Math.floor(video.currentTime * 1000)); });
    video.addEventListener('ended', function () { fire('onstreamcompleted'); });
    applyRect();
    return video;
  }

  // AVPlay coordinates are the app's 1920x1080 space; the whole page is scaled by fitScreen().
  function applyRect() {
    if (!video) return;
    var r = rect || [0, 0, 1920, 1080];
    video.style.left = r[0] + 'px'; video.style.top = r[1] + 'px';
    video.style.width = r[2] + 'px'; video.style.height = r[3] + 'px';
  }

  function teardown() {
    if (hls) { hls.destroy(); hls = null; }
    if (ts) { try { ts.pause(); ts.unload(); ts.detachMediaElement(); ts.destroy(); } catch (e) {} ts = null; }
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); video.style.display = 'none'; }
  }

  function invalid(name) { var e = new Error(name + ' called in state ' + state); e.name = 'InvalidStateError'; throw e; }

  var avplay = {
    open: function (u) { if (state !== 'NONE') invalid('open'); url = u; state = 'IDLE'; listener = {}; },
    close: function () { teardown(); state = 'NONE'; url = null; },
    setListener: function (l) { listener = l || {}; },
    setDisplayRect: function (x, y, w, h) { rect = [x, y, w, h]; applyRect(); },
    setDisplayMethod: function () {},
    setStreamingProperty: function () {},
    getStreamingProperty: function () { return ''; },
    setTimeoutForBuffering: function () {},
    getTotalTrackInfo: function () { return []; },
    setSelectTrack: function () {},
    setSpeed: function (s) { if (video) video.playbackRate = s; },
    getVersion: function () { return 'simulator'; },
    getState: function () { return state; },
    prepare: function () { invalid('prepare (sync, not simulated)'); },
    prepareAsync: function (ok, fail) {
      if (state !== 'IDLE') invalid('prepareAsync');
      var v = ensureVideo(), myUrl = url, done = false;
      v.style.display = '';
      function success() { if (done || url !== myUrl) return; done = true; state = 'READY'; ok && ok(); }
      function error(code, why) {
        if (done || url !== myUrl) return;
        done = true;
        console.warn('[simulator] stream failed:', code, why || '');
        fail && fail(code || 'PLAYER_ERROR_CONNECTION_FAILED');
      }
      // Map library errors to AVPlay-style codes, so a codec problem isn't reported as a connection problem.
      function code(isMedia) { return isMedia ? 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT' : 'PLAYER_ERROR_CONNECTION_FAILED'; }
      v.onloadedmetadata = success;
      v.onerror = function () {
        var e = v.error || {};
        if (!done) error(code(e.code === 3), 'video element error ' + e.code + ' ' + (e.message || ''));
        else if (state !== 'NONE') fire('onerror', 'PLAYER_ERROR_STREAMING_PLAYER');
      };
      if (/\.m3u8(\?|$)/i.test(myUrl) && window.Hls && Hls.isSupported()) {
        hls = new Hls();
        hls.on(Hls.Events.ERROR, function (ev, d) {
          if (!d.fatal) return;
          if (!done) error(code(d.type === 'mediaError'), 'hls.js ' + d.type + ' ' + d.details + (d.response ? ' HTTP ' + d.response.code : ''));
          else fire('onerror', 'PLAYER_ERROR_STREAMING_PLAYER');
        });
        hls.loadSource(proxify(myUrl));
        hls.attachMedia(v);
      } else if (/\.ts(\?|$)/i.test(myUrl) && window.mpegts && mpegts.isSupported()) {
        ts = mpegts.createPlayer({ type: 'mpegts', isLive: true, url: proxify(myUrl) }, { enableStashBuffer: false });
        ts.on(mpegts.Events.ERROR, function (type, detail, info) {
          if (!done) error(code(type === mpegts.ErrorTypes.MEDIA_ERROR), 'mpegts.js ' + type + ' ' + detail + ' ' + JSON.stringify(info || {}));
          else fire('onerror', 'PLAYER_ERROR_CONNECTION_FAILED');
        });
        ts.attachMediaElement(v);
        ts.load();
      } else {
        v.src = myUrl;
      }
      setTimeout(function () { error('PLAYER_ERROR_TIMEOUT', 'no picture after 20 s'); }, 20000);
    },
    play: function () {
      if (state !== 'READY' && state !== 'PAUSED' && state !== 'PLAYING') invalid('play');
      state = 'PLAYING';
      var p = video.play();
      if (p && p.catch) p.catch(function (e) { console.warn('sim play()', e.message); });
    },
    pause: function () { if (state !== 'PLAYING' && state !== 'PAUSED') invalid('pause'); video.pause(); state = 'PAUSED'; },
    stop: function () { if (video) video.pause(); state = 'IDLE'; },
    seekTo: function (ms, ok, fail) {
      if (!video || state === 'NONE' || state === 'IDLE') { fail && fail('InvalidStateError'); return; }
      var once = function () { video.removeEventListener('seeked', once); ok && ok(); };
      video.addEventListener('seeked', once);
      video.currentTime = ms / 1000;
    },
    jumpForward: function (ms) { video.currentTime += ms / 1000; },
    jumpBackward: function (ms) { video.currentTime = Math.max(0, video.currentTime - ms / 1000); },
    getDuration: function () { return video && isFinite(video.duration) ? Math.floor(video.duration * 1000) : 0; },
    getCurrentTime: function () { return video ? Math.floor(video.currentTime * 1000) : 0; },
    suspend: function () { if (video) video.pause(); },
    restore: function () { if (video && state === 'PLAYING') video.play(); },
  };

  // Show the 1920x1080 TV screen scaled to fit the browser window, centred, like a TV picture.
  function fitScreen() {
    var w = window.innerWidth, h = window.innerHeight;
    var s = Math.min(w / 1920, h / 1080);
    var de = document.documentElement;
    de.style.transformOrigin = '0 0';
    de.style.transform = Math.abs(s - 1) < 0.001 ? '' :
      'translate(' + Math.round((w - 1920 * s) / 2) + 'px,' + Math.round((h - 1080 * s) / 2) + 'px) scale(' + s + ')';
  }
  window.addEventListener('resize', fitScreen);
  fitScreen();

  window.webapis = { avplay: avplay, productinfo: { getDuid: function () { return 'SIMULATOR'; }, getModel: function () { return 'Browser simulator'; } } };
  window.tizen = {
    tvinputdevice: { registerKey: function () {}, registerKeyBatch: function () {}, getSupportedKeys: function () { return []; } },
    application: { getCurrentApplication: function () { return { exit: function () {
      window.__appExited = true;
      document.body.innerHTML = '<div style="color:#fff;font:40px Arial;padding:80px">App exited (simulator)</div>';
    } }; } },
  };
})();
