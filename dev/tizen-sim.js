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

  // Readable codec names, with the exact codec string after them.
  function codecName(c) {
    c = String(c || '');
    var name = /^(avc1|avc3)/i.test(c) ? 'H.264' : /^(hvc1|hev1)/i.test(c) ? 'HEVC (H.265)' : /^mp4a\.40/i.test(c) ? 'AAC'
      : /^(mp3|mp4a\.6b|mp4a\.69)/i.test(c) ? 'MPEG audio (MP2/MP3)' : /ac-3/i.test(c) ? 'AC-3 (Dolby)' : /ec-3/i.test(c) ? 'E-AC-3 (Dolby)' : '';
    return name ? name + ' (' + c + ')' : c;
  }
  // Print to Chrome's console and to the terminal running the simulator (dev/server.js /sim-log).
  function simLog(msg) {
    console.log('[simulator] ' + msg);
    try { realFetch('/sim-log', { method: 'POST', body: msg }).catch(function () {}); } catch (e) { /* ignore */ }
  }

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

  function detach() {
    if (hls) { hls.destroy(); hls = null; }
    if (ts) { try { ts.pause(); ts.unload(); ts.detachMediaElement(); ts.destroy(); } catch (e) {} ts = null; }
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
  }
  function teardown() {
    detach();
    if (video) video.style.display = 'none';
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
      var v = ensureVideo(), myUrl = url, done = false, converting = false, switched = false, timer = null;
      var fmt = {}, reported = false; // the stream's format, reported once it has played for a second
      var isHls = /\.m3u8(\?|$)/i.test(myUrl) && window.Hls && Hls.isSupported();
      var isTs = !isHls && /\.ts(\?|$)/i.test(myUrl) && window.mpegts && mpegts.isSupported();
      v.style.display = '';
      function current() { return url === myUrl && state !== 'NONE'; }
      function success() { if (done || !current()) return; done = true; clearTimeout(timer); state = 'READY'; ok && ok(); }
      function error(code, why) {
        if (done || !current()) return;
        done = true;
        clearTimeout(timer);
        console.warn('[simulator] stream failed:', code, why || '');
        fail && fail(code || 'PLAYER_ERROR_CONNECTION_FAILED');
      }
      function watchdog(ms) {
        clearTimeout(timer);
        timer = setTimeout(function () { error('PLAYER_ERROR_TIMEOUT', 'no picture after ' + ms / 1000 + ' s'); }, ms);
      }
      // Map library errors to AVPlay-style codes, so a codec problem isn't reported as a connection problem.
      function code(isMedia) { return isMedia ? 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT' : 'PLAYER_ERROR_CONNECTION_FAILED'; }

      // Chrome can't decode this live stream's audio or video (AC-3, E-AC-3, MP2, HEVC, MPEG-2…); the TV can.
      // Play it again once through dev/server.js, which converts only what Chrome can't play.
      // Returns false when that isn't possible or was already tried, so the caller reports the error.
      function convert(why) {
        if (converting || !current() || !(isHls || isTs)) return false;
        converting = true;
        console.warn('[simulator] Chrome can\'t decode this stream (' + why + '). Converting it with ffmpeg on your computer; the TV plays it as is.');
        if (!done) watchdog(30000); // probing + starting ffmpeg takes a few seconds
        // Switch on the next tick: this usually runs inside hls.js/mpegts.js's own event handlers,
        // and destroying a player from inside its handler breaks it.
        setTimeout(function () {
          if (!current()) return;
          detach();
          switched = true;
          fmt = {};
          reported = false;
          startTs('/transcode?url=' + encodeURIComponent(new URL(myUrl, location.href).href), true);
        }, 0);
        return true;
      }

      function startTs(src, converted) {
        var p = ts = mpegts.createPlayer({ type: 'mpegts', isLive: true, url: src }, { enableStashBuffer: false });
        p.on(mpegts.Events.ERROR, function (type, detail, info) {
          if (p !== ts || (converting && !converted)) return; // an earlier source, being replaced
          var media = type === mpegts.ErrorTypes.MEDIA_ERROR;
          var why = 'mpegts.js ' + type + ' ' + detail + ' ' + JSON.stringify(info || {});
          if (media && convert(why)) return;
          if (converted) why += ' (conversion failed; the simulator terminal shows ffmpeg\'s message)';
          if (!done) error(converted ? 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT' : code(media), why);
          else { console.warn('[simulator] stream stopped:', why); fire('onerror', 'PLAYER_ERROR_CONNECTION_FAILED'); }
        });
        // Audio in a format mpegts.js doesn't recognise is dropped without an error: picture, no sound.
        p.on(mpegts.Events.MEDIA_INFO, function (mi) {
          if (p !== ts || !mi) return;
          fmt = { v: mi.videoCodec, a: mi.audioCodec, fps: mi.fps, rate: mi.audioSampleRate, ch: mi.audioChannelCount };
          if (!converted && mi.hasVideo && !mi.hasAudio) convert('no sound: audio format not supported');
        });
        p.attachMediaElement(v);
        p.load();
      }

      v.onloadedmetadata = function () {
        if (!current() || (converting && !switched)) return;
        // mpegts.js silently drops video it can't handle (MPEG-2), leaving sound with no picture.
        // (A radio channel also has no picture; converting it is harmless.)
        if (isTs && v.videoWidth === 0 && convert('no picture: video format not supported')) return;
        if (state === 'PLAYING' && v.paused) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
        success();
      };
      // Report the format once the stream has really played for a second (a format Chrome can't decode
      // can fail just after it starts, and is then converted and reported again).
      v.ontimeupdate = function () {
        if (reported || v.currentTime < 1 || !current() || (converting && !switched)) return;
        reported = true;
        report();
      };
      function report() {
        var host = '';
        try { host = new URL(myUrl, location.href).host; } catch (e) { /* keep empty */ }
        var ext = (myUrl.match(/\.(\w+)(\?|$)/) || [, '?'])[1];
        var parts = [switched ? 'converted for Chrome (the convert line shows the original)' : isHls ? 'HLS (.m3u8)' : isTs ? 'MPEG-TS (.ts)' : 'file (.' + ext + ')'];
        parts.push(v.videoWidth ? 'video ' + (fmt.v ? codecName(fmt.v) + ' ' : '') + v.videoWidth + 'x' + v.videoHeight + (fmt.fps ? ' ' + Math.round(fmt.fps) + ' fps' : '') : 'no video');
        if (fmt.a) parts.push('audio ' + codecName(fmt.a) + (fmt.rate ? ' ' + fmt.rate / 1000 + ' kHz' : '') + (fmt.ch ? ' ' + (fmt.ch === 1 ? 'mono' : fmt.ch === 2 ? 'stereo' : fmt.ch + ' channels') : ''));
        simLog('format  ' + host + '  ' + parts.join(', '));
      }
      v.onerror = function () {
        var e = v.error || {};
        if (!current() || (converting && !switched)) return;
        var why = 'video element error ' + e.code + ' ' + (e.message || '');
        // 3 = can't decode, 4 = format not supported. MP2 audio fails this way a moment after starting.
        if ((e.code === 3 || e.code === 4) && convert(why)) return;
        if (!done) error(code(e.code === 3), why);
        else fire('onerror', 'PLAYER_ERROR_STREAMING_PLAYER');
      };
      if (isHls) {
        hls = new Hls();
        hls.on(Hls.Events.ERROR, function (ev, d) {
          if (!d.fatal || converting) return;
          var why = 'hls.js ' + d.type + ' ' + d.details + (d.response ? ' HTTP ' + d.response.code : '');
          if (d.type === 'mediaError' && convert(why)) return;
          if (!done) error(code(d.type === 'mediaError'), why);
          else fire('onerror', 'PLAYER_ERROR_STREAMING_PLAYER');
        });
        // hls.js drops audio Chrome can't decode (AC-3, E-AC-3) without an error: picture, no sound.
        // (Only when the playlist has no separate audio tracks, which would arrive on their own.)
        hls.on(Hls.Events.BUFFER_CODECS, function (ev, tracks) {
          var av = tracks && tracks.audiovideo;
          if (tracks) fmt = { v: (tracks.video || av || {}).codec, a: (tracks.audio || {}).codec };
          if (tracks && tracks.video && !tracks.audio && !tracks.audiovideo && !(hls && hls.audioTracks.length)) {
            convert('no sound: audio format not supported');
          }
        });
        hls.loadSource(proxify(myUrl));
        hls.attachMedia(v);
      } else if (isTs) {
        startTs(proxify(myUrl), false);
      } else {
        // Movies and episodes also go through the relay, so the provider sees the TV (not Chrome) and
        // the terminal logs them. The relay passes Range requests on, so seeking still works.
        v.src = proxify(myUrl);
      }
      watchdog(20000);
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
