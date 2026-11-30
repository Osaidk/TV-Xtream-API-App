// Browser stand-in for the Samsung APIs the app uses, so it runs in a desktop browser:
//   webapis.avplay  -> a <video> element behind the page (hls.js for .m3u8, mpegts.js for .ts)
//   tizen.tvinputdevice / tizen.application -> no-ops
// Only loaded by dev/server.js; never packaged into the TV app.
(function () {
  var video = null, hls = null, ts = null, listener = {}, state = 'NONE', url = null, rect = null;

  function fire(name, arg) { try { if (listener[name]) listener[name](arg); } catch (e) { console.error(e); } }

  function ensureVideo() {
    if (video) return video;
    video = document.createElement('video');
    video.id = 'sim-video';
    video.setAttribute('playsinline', '');
    video.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;z-index:-1;background:#000;object-fit:contain';
    document.body.insertBefore(video, document.body.firstChild);
    video.addEventListener('waiting', function () { if (state === 'PLAYING') fire('onbufferingstart'); });
    video.addEventListener('playing', function () { fire('onbufferingcomplete'); });
    video.addEventListener('timeupdate', function () { fire('oncurrentplaytime', Math.floor(video.currentTime * 1000)); });
    video.addEventListener('ended', function () { fire('onstreamcompleted'); });
    applyRect();
    return video;
  }

  function applyRect() {
    if (!video) return;
    if (!rect) { video.style.left = '0'; video.style.top = '0'; video.style.width = '100%'; video.style.height = '100%'; return; }
    var s = (window.innerWidth || 1920) / 1920;
    video.style.left = rect[0] * s + 'px'; video.style.top = rect[1] * s + 'px';
    video.style.width = rect[2] * s + 'px'; video.style.height = rect[3] * s + 'px';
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
      function error(code) { if (done || url !== myUrl) return; done = true; fail && fail(code || 'PLAYER_ERROR_CONNECTION_FAILED'); }
      v.onloadedmetadata = success;
      v.onerror = function () { if (!done) error(); else if (state !== 'NONE') fire('onerror', 'PLAYER_ERROR_STREAMING_PLAYER'); };
      if (/\.m3u8(\?|$)/i.test(myUrl) && window.Hls && Hls.isSupported()) {
        hls = new Hls();
        hls.on(Hls.Events.ERROR, function (ev, d) { if (d.fatal) { if (!done) error(); else fire('onerror', 'PLAYER_ERROR_STREAMING_PLAYER'); } });
        hls.loadSource(myUrl);
        hls.attachMedia(v);
      } else if (/\.ts(\?|$)/i.test(myUrl) && window.mpegts && mpegts.isSupported()) {
        ts = mpegts.createPlayer({ type: 'mpegts', isLive: true, url: myUrl }, { enableStashBuffer: false });
        ts.on(mpegts.Events.ERROR, function () { if (!done) error(); else fire('onerror', 'PLAYER_ERROR_CONNECTION_FAILED'); });
        ts.attachMediaElement(v);
        ts.load();
      } else {
        v.src = myUrl;
      }
      setTimeout(function () { error('PLAYER_ERROR_TIMEOUT'); }, 20000);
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

  window.webapis = { avplay: avplay, productinfo: { getDuid: function () { return 'SIMULATOR'; }, getModel: function () { return 'Browser simulator'; } } };
  window.tizen = {
    tvinputdevice: { registerKey: function () {}, registerKeyBatch: function () {}, getSupportedKeys: function () { return []; } },
    application: { getCurrentApplication: function () { return { exit: function () {
      window.__appExited = true;
      document.body.innerHTML = '<div style="color:#fff;font:40px Arial;padding:80px">App exited (simulator)</div>';
    } }; } },
  };
})();
