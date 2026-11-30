// Maps TV remote / keyboard events to logical key names.
// Samsung remote codes: https://developer.samsung.com/smarttv/develop/guides/user-interaction/remote-control.html

const CODES = {
  37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'enter',
  10009: 'back', 27: 'back', 8: 'back',
  10252: 'playpause', 415: 'play', 19: 'pause', 413: 'stop', 417: 'ff', 412: 'rw',
  427: 'chup', 428: 'chdown', 33: 'chup', 34: 'chdown',
  403: 'red', 404: 'green', 405: 'yellow', 406: 'blue',
  457: 'info', 10182: 'exit',
  65376: 'done', 65385: 'cancel', // Tizen on-screen keyboard (IME) Done / Cancel
};

// Desktop keyboard shortcuts for the simulator (ignored while typing).
const LETTERS = { r: 'red', g: 'green', y: 'yellow', b: 'blue', i: 'info', ' ': 'playpause' };

export function keyName(e) {
  const t = e.target;
  const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
  const code = e.keyCode;
  if (typing) {
    // Let the text field handle editing keys itself.
    if (code === 8 || code === 37 || code === 39) return null;
    if (code === 13 || code === 65376) return 'done';
    if (code === 27 || code === 10009 || code === 65385) return 'cancel';
    if (code === 38) return 'up';
    if (code === 40) return 'down';
    return null;
  }
  if (CODES[code]) return CODES[code];
  if (code >= 48 && code <= 57) return 'd' + (code - 48);
  if (code >= 96 && code <= 105) return 'd' + (code - 96);
  if (e.key && LETTERS[e.key.toLowerCase()] && !e.ctrlKey && !e.metaKey) return LETTERS[e.key.toLowerCase()];
  return null;
}

export function registerTvKeys() {
  const keys = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind',
    'ChannelUp', 'ChannelDown', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue', 'Info',
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  try {
    if (window.tizen && tizen.tvinputdevice) {
      if (tizen.tvinputdevice.registerKeyBatch) tizen.tvinputdevice.registerKeyBatch(keys);
      else keys.forEach((k) => { try { tizen.tvinputdevice.registerKey(k); } catch (e) { /* unsupported key */ } });
    }
  } catch (e) {
    // Some models reject the batch if any key is unsupported; fall back to one by one.
    keys.forEach((k) => { try { tizen.tvinputdevice.registerKey(k); } catch (err) { /* ignore */ } });
  }
}
