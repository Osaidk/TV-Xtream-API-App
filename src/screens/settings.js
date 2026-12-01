import { ctx } from '../ctx.js';
import { esc, fmtDate } from '../util.js';
import { store } from '../storage.js';
import { hints, dialog, toast } from '../ui.js';
import { LoginScreen } from './login.js';

export class SettingsScreen {
  constructor() {
    this.cls = 'settings';
    this.idx = 0;
  }

  mount(el) {
    this.render();
  }

  rows() {
    const fmt = store.settings().liveFormat;
    const used = ctx.liveFormat || ctx.api.liveFormat(fmt);
    const name = (f) => (f === 'm3u8' ? 'HLS (.m3u8)' : 'MPEG-TS (.ts)');
    return [
      { id: 'format', label: 'Live stream format', value: name(fmt),
        help: used !== fmt ? 'Your provider only serves ' + name(used) + ' for this account, so that is used instead.' : 'Try HLS if live channels stutter or fail to start.' },
      { id: 'refresh', label: 'Refresh channel and movie lists', value: '', help: 'Reloads categories and lists from your provider.' },
      { id: 'logout', label: 'Sign out', value: '', help: 'Removes your login from this TV.' },
    ];
  }

  render() {
    const a = ctx.api.accountSummary();
    const rows = this.rows();
    this.el.innerHTML = '<header class="topbar"><div class="title">Settings</div></header><div class="settings-body"><div class="settings-list">' +
      rows.map((r, i) => '<div class="setting' + (i === this.idx ? ' focused' : '') + '"><div><div class="label">' + esc(r.label) + '</div><div class="help">' + esc(r.help) +
        '</div></div><div class="value">' + esc(r.value) + (r.id === 'format' ? ' <span class="muted">◀▶</span>' : '') + '</div></div>').join('') +
      '</div><div class="account-card"><h3>Account</h3>' +
      line('Username', a.username) + line('Status', a.status) + line('Expires', a.expires ? fmtDate(a.expires) : 'Never') +
      line('Connections', (a.activeConnections || '0') + ' of ' + (a.maxConnections || '?') + ' in use') +
      line('Server', ctx.api.server) + line('App version', ctx.version) + '</div></div>' +
      hints([['updown', 'Move'], ['ok', 'Change'], ['back', 'Back']]);
  }

  key(k) {
    const rows = this.rows();
    if (k === 'up' || k === 'down') {
      const n = Math.max(0, Math.min(rows.length - 1, this.idx + (k === 'up' ? -1 : 1)));
      if (n !== this.idx) {
        const els = this.el.querySelectorAll('.setting');
        els[this.idx].classList.remove('focused');
        els[n].classList.add('focused');
        this.idx = n;
      }
      return true;
    }
    const r = rows[this.idx];
    if (r.id === 'format' && (k === 'enter' || k === 'left' || k === 'right')) {
      store.setSetting('liveFormat', store.settings().liveFormat === 'ts' ? 'm3u8' : 'ts');
      ctx.liveFormat = null;
      this.render();
      return true;
    }
    if (k === 'enter' && r.id === 'refresh') {
      ctx.api.clearCache();
      toast('Lists will reload from your provider');
      return true;
    }
    if (k === 'enter' && r.id === 'logout') { this.logout(); return true; }
    return k !== 'back';
  }

  async logout() {
    const ok = await dialog(ctx.router, { title: 'Sign out?', message: 'Your favorites and watch progress stay on this TV.', buttons: [{ label: 'Sign out', value: true }, { label: 'Cancel', value: false }], focus: 1 });
    if (ok) {
      const acc = store.account || {};
      store.account = null;
      ctx.api = null;
      ctx.router.replaceAll(new LoginScreen({ account: { server: acc.server, username: acc.username } }));
    }
  }
}

function line(k, v) {
  return '<div class="kv"><span class="muted">' + esc(k) + '</span><span>' + esc(v) + '</span></div>';
}
