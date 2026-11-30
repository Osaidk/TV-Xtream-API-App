import { ctx } from '../ctx.js';
import { esc } from '../util.js';
import { store } from '../storage.js';
import { Xtream, parseServerInput } from '../xtream.js';
import { HomeScreen } from './home.js';

const FIELDS = ['server', 'username', 'password'];

export class LoginScreen {
  constructor(opts) {
    opts = opts || {};
    this.cls = 'login';
    this.account = opts.account || {};
    this.error = opts.error || '';
    this.idx = 0;
    this.busy = false;
  }

  mount(el) {
    const a = this.account;
    el.innerHTML =
      '<div class="login-wrap">' +
      '<div class="brand"><div class="logo-mark">▶</div><div><h1>Xtream Player</h1><p>for Samsung Smart TV</p></div></div>' +
      '<div class="login-card">' +
      '<h2>Sign in</h2><p class="muted">Enter the details from your IPTV provider.</p>' +
      field('server', 'Server URL', 'url', 'http://provider.example:8080', a.server) +
      field('username', 'Username', 'text', '', a.username) +
      field('password', 'Password', 'password', '', a.password) +
      '<div class="btn primary wide" data-i="3">Sign in</div>' +
      '<div class="error-msg">' + esc(this.error) + '</div>' +
      '<p class="tip">Tip: paste your full M3U link (…/get.php?username=…&amp;password=…) into Server URL and the other fields fill in.</p>' +
      '</div></div>';
    this.inputs = FIELDS.map((f) => el.querySelector('#f-' + f));
    this.inputs[0].addEventListener('input', () => this.autofill());
    this.inputs.forEach((inp, i) => inp.addEventListener('focus', () => { this.idx = i; this.paint(); }));
    this.paint();
  }

  autofill() {
    const p = parseServerInput(this.inputs[0].value);
    if (p.username && p.password) {
      this.inputs[0].value = p.server;
      this.inputs[1].value = p.username;
      this.inputs[2].value = p.password;
    }
  }

  paint() {
    this.el.querySelectorAll('[data-i]').forEach((n) => n.classList.toggle('focused', Number(n.getAttribute('data-i')) === this.idx));
  }

  setError(msg) {
    this.el.querySelector('.error-msg').textContent = msg || '';
  }

  key(k) {
    if (this.busy) return true;
    const typing = document.activeElement && document.activeElement.tagName === 'INPUT';
    if (k === 'up' || k === 'down') {
      if (typing) document.activeElement.blur();
      this.idx = Math.max(0, Math.min(3, this.idx + (k === 'up' ? -1 : 1)));
      this.paint();
      return true;
    }
    if (k === 'done') {
      document.activeElement.blur();
      if (this.idx === 0) this.autofill();
      this.idx = Math.min(3, this.idx + 1);
      this.paint();
      return true;
    }
    if (k === 'cancel') {
      document.activeElement.blur();
      return true;
    }
    if (k === 'enter') {
      if (this.idx < 3) this.inputs[this.idx].focus(); // opens the TV's on-screen keyboard
      else this.submit();
      return true;
    }
    return k === 'back' ? false : true;
  }

  async submit() {
    const acc = {
      server: parseServerInput(this.inputs[0].value).server,
      username: this.inputs[1].value.trim(),
      password: this.inputs[2].value,
    };
    if (!acc.server || !acc.username || !acc.password) {
      this.setError('Please fill in the server URL, username and password.');
      return;
    }
    this.busy = true;
    const btn = this.el.querySelector('.btn');
    btn.textContent = 'Signing in…';
    this.setError('');
    try {
      const api = new Xtream(acc);
      await api.login();
      store.account = acc;
      store.userInfo = api.userInfo;
      ctx.api = api;
      this.busy = false;
      ctx.router.replaceAll(new HomeScreen());
    } catch (e) {
      this.busy = false;
      btn.textContent = 'Sign in';
      this.setError(e.message || 'Sign in failed.');
    }
  }
}

function field(name, label, type, placeholder, value) {
  const i = FIELDS.indexOf(name);
  return '<label class="field" data-i="' + i + '"><span>' + esc(label) + '</span>' +
    '<input id="f-' + name + '" type="' + type + '" placeholder="' + esc(placeholder) + '" value="' + esc(value || '') +
    '" autocomplete="off" autocapitalize="off" spellcheck="false"></label>';
}
