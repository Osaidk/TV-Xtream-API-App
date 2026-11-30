import { ctx } from './ctx.js';
import { keyName, registerTvKeys } from './keys.js';
import { store } from './storage.js';
import { Router, dialog, toast } from './ui.js';
import { player } from './player.js';
import { Xtream } from './xtream.js';
import { LoginScreen } from './screens/login.js';
import { HomeScreen } from './screens/home.js';

function exitApp() {
  player.close();
  try { tizen.application.getCurrentApplication().exit(); } catch (e) { window.close(); }
}

async function confirmExit() {
  const ok = await dialog(ctx.router, { title: 'Exit Xtream Player?', buttons: [{ label: 'Exit', value: true }, { label: 'Cancel', value: false }], focus: 0 });
  if (ok) exitApp();
}

async function boot() {
  registerTvKeys();
  ctx.router = new Router(document.getElementById('screens'), confirmExit);

  document.addEventListener('keydown', (e) => {
    const k = keyName(e);
    if (!k) return;
    e.preventDefault();
    if (k === 'exit') { exitApp(); return; }
    ctx.router.key(k, e);
  });

  // Stop the stream when the app goes to the background (e.g. Home button), resume on return.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) player.suspend();
    else player.restore();
  });

  const acc = store.account;
  if (!acc) {
    ctx.router.push(new LoginScreen());
    return;
  }
  // Fast start: open Home straight away with the saved account info and re-check the login
  // in the background (the provider can be slow to answer).
  const info = store.userInfo;
  if (info) {
    const api = new Xtream(acc);
    api.userInfo = info;
    ctx.api = api;
    ctx.router.push(new HomeScreen());
    api.login().then(() => { store.userInfo = api.userInfo; }, (e) => {
      if (e.code === 'auth' || e.code === 'status') ctx.router.replaceAll(new LoginScreen({ account: acc, error: e.message }));
      else toast("Can't reach your provider right now. Retrying when you open a list.");
    });
    return;
  }
  const splash = document.getElementById('splash');
  splash.classList.add('show');
  try {
    const api = new Xtream(acc);
    await api.login();
    store.userInfo = api.userInfo;
    ctx.api = api;
    ctx.router.push(new HomeScreen());
  } catch (e) {
    ctx.router.push(new LoginScreen({ account: acc, error: e.message }));
  } finally {
    splash.classList.remove('show');
  }
}

window.addEventListener('error', (e) => {
  // Last-resort visibility for unexpected errors on the TV (no console attached).
  console.error(e.error || e.message);
});

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
