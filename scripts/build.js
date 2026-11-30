// Bundles src/ into app/js/app.js for the Samsung Q70A (2021, Tizen 6.0, Chromium 76).
// `node scripts/build.js` = minified for the TV; `--debug` = readable, for Tizen Studio's debugger.
const esbuild = require('esbuild');
const path = require('path');

esbuild.build({
  entryPoints: [path.join(__dirname, '../src/main.js')],
  outfile: path.join(__dirname, '../app/js/app.js'),
  bundle: true,
  format: 'iife',
  target: ['chrome76'],
  legalComments: 'none',
  minify: !process.argv.includes('--debug'),
  logLevel: 'info',
}).catch(() => process.exit(1));
