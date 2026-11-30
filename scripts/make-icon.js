// Renders app/icon.png (512x512) from inline SVG.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 512, height: 512 } });
  await p.setContent(`<html><body style="margin:0;background:transparent">
  <svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f8cff"/><stop offset="1" stop-color="#8a5cff"/></linearGradient></defs>
    <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#g)"/>
    <rect x="112" y="150" width="288" height="200" rx="28" fill="none" stroke="#fff" stroke-width="22"/>
    <path d="M226 205 L306 250 L226 295 Z" fill="#fff"/>
    <path d="M196 380 H316" stroke="#fff" stroke-width="22" stroke-linecap="round"/>
  </svg></body></html>`);
  await p.screenshot({ path: path.join(__dirname, '../app/icon.png'), omitBackground: true });
  await b.close();
})();
