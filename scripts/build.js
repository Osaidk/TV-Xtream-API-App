// Builds the TV app into app/ in two flavours; index.html picks one at start-up:
//   modern  js/app.js + css/app.css                 Samsung TVs 2018+ (Tizen 4.0+, Chromium 56+),
//                                                   incl. the Q70A. Small and fast.
//   legacy  js/app.legacy.js + css/app.legacy.css   Samsung TVs 2015–2017 (Tizen 2.3–3.0: old
//                                                   WebKit / Chromium 47). ES5 + polyfills,
//                                                   CSS without variables, with -webkit- prefixes.
// `node scripts/build.js` = minified; `--debug` = readable, for Tizen Studio's debugger.
const esbuild = require('esbuild');
const babel = require('@babel/core');
const { transform: cssTransform } = require('lightningcss');
const acorn = require('acorn');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const debug = process.argv.includes('--debug');
const out = (p) => path.join(root, 'app', p);
const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(1) + ' KB';

async function modern() {
  const r = await esbuild.build({
    entryPoints: [path.join(root, 'src/main.js')],
    bundle: true, format: 'iife', target: ['chrome56'], legalComments: 'none', minify: !debug, write: false,
  });
  fs.writeFileSync(out('js/app.js'), r.outputFiles[0].text);
  return r.outputFiles[0].text;
}

async function legacy() {
  // 1. bundle the app (modern syntax)
  const bundled = await esbuild.build({
    entryPoints: [path.join(root, 'src/legacy.js')],
    bundle: true, format: 'esm', target: ['es2020'], legalComments: 'none', write: false,
  });
  // 2. lower to ES5 and add the polyfills the code actually uses
  const lowered = babel.transformSync(bundled.outputFiles[0].text, {
    babelrc: false, configFile: false, sourceType: 'module', compact: false,
    presets: [['@babel/preset-env', {
      targets: { chrome: '38', safari: '7' }, // oldest engines on 2015 Tizen TVs
      useBuiltIns: 'usage', corejs: '3.39', modules: false, bugfixes: true,
      // Skip polyfills the app never needs (binary data, newer proposals) or that old TVs already
      // handle well enough natively; they would otherwise double the size.
      exclude: [
        /^es\.typed-array\./, /^es\.array-buffer\./, 'es.data-view', /^esnext\./, /^web\.dom-exception\./,
        'es.error.cause', 'es.error.to-string', /^es\.regexp\./, /^es\.string\.(replace|replace-all|search|split|trim)$/,
        'es.number.constructor', 'es.number.to-fixed', 'es.json.stringify', 'web.atob', 'web.self',
        // URL itself is only used by thumbs.js, which old TVs skip (no createImageBitmap); URLSearchParams stays.
        /^web\.url(\.|$)/,
        'es.date.to-json', 'es.date.to-primitive', 'es.symbol.to-primitive', /^es\.array\.(concat|every|filter|for-each|index-of|join|map|push|slice|some|sort|unshift)$/,
      ],
    }]],
  }).code;
  // 3. bundle the polyfills in, as a plain ES5 script
  const final = await esbuild.build({
    stdin: { contents: lowered, resolveDir: root, sourcefile: 'legacy-lowered.js' },
    bundle: true, format: 'iife', target: ['es5'], legalComments: 'none', minify: !debug, write: false,
  });
  const code = final.outputFiles[0].text;
  // Guard: fail the build if anything newer than ES5 slipped through.
  acorn.parse(code, { ecmaVersion: 5 });
  fs.writeFileSync(out('js/app.legacy.js'), code);
  return code;
}

function legacyCss() {
  let css = fs.readFileSync(out('css/app.css'), 'utf8');
  // Old engines don't know CSS variables: put the :root values in directly.
  const vars = {};
  const rootBlock = /:root\s*\{([^}]*)\}/.exec(css);
  if (rootBlock) rootBlock[1].replace(/--([\w-]+)\s*:\s*([^;]+);/g, (m, k, v) => { vars[k] = v.trim(); });
  css = css.replace(/var\(--([\w-]+)\)/g, (m, k) => {
    if (!(k in vars)) throw new Error('Unknown CSS variable --' + k);
    return vars[k];
  });
  // Add -webkit- prefixes (flexbox, transforms, transitions, animations) for old WebKit/Chromium.
  const res = cssTransform({
    filename: 'app.legacy.css', code: Buffer.from(css), minify: !debug,
    targets: { safari: 7 << 16, chrome: 38 << 16 },
  });
  const text = '/* Generated from app.css by scripts/build.js for Samsung TVs 2015–2017. Edit app.css instead. */\n' + res.code.toString();
  fs.writeFileSync(out('css/app.legacy.css'), text);
  return text;
}

(async () => {
  const m = await modern();
  const l = await legacy();
  const c = legacyCss();
  console.log(`modern  app/js/app.js         ${kb(m)}`);
  console.log(`legacy  app/js/app.legacy.js  ${kb(l)}   app/css/app.legacy.css ${kb(c)}`);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
