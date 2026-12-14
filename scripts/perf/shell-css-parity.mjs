// Visual + computed-style parity of two builds of the site, in lockstep (shell-css stream: the root-anchored `:has()` rules
// replaced by <html> flags must not change how any page looks).
//
//   node scripts/perf/shell-css-parity.mjs --a http://127.0.0.1:5848 --b http://127.0.0.1:5849 --out docs/people/shell-css
//        [--ports 9821,9822] [--vps 1536x864,1280x720,390x844m,844x390m] [--routes /,/games,...] [--scenarios out,admin,susp,install]
//        [--only-diff 0] [--gpu] [--quality 58]
//
// Two headless Chromes (SwiftShader by default: deterministic pixels, no GPU lock needed), one per build, driven step by step
// together: same viewport, same route, same mocked API, same seeded clock and Math.random, animations frozen. At every state
// it takes a PNG of each and hashes the computed style of every element (and its ::before / ::after); a mismatching element
// is fetched in full from both and diffed property by property. States per route: the page as loaded, then with a strip in
// the hub's strips slot (`.cj-strips`, where there is one), then with a synthetic online Sheet / ConfirmDialog (`.ho-modal`)
// open. Scenarios: `out` (no API: signed out, offline), `admin` (a staff account: /admin renders the console), `susp`
// (a suspended account: the full-page SuspendedScreen and, on public pages, the strip), `install` (the PWA install card is
// offered: a second visit plus a `beforeinstallprompt`, the hub toasts move above it).
// Writes <out>/<vp>/<scenario>-<route>-<state>.jpg (before | after side by side; a third panel marks the differing pixels when
// there are any) and <out>/parity.json (every pair: pixels that differ, elements whose computed style differs, html classes).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { GPU_FLAGS, SOFT_FLAGS, launch } from './cdp.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const A = String(args.a || 'http://127.0.0.1:5848');
const B = String(args.b || 'http://127.0.0.1:5849');
const OUT = String(args.out || 'docs/people/shell-css');
const PORTS = String(args.ports || '9821,9822').split(',').map(Number);
const QUALITY = +(args.quality || 58);
const ONLY_DIFF = String(args['only-diff'] ?? '0') !== '0'; // save only the pairs that differ
const NO_IMAGES = !!args['no-images']; // numbers only (a noise baseline: the same build against itself)
const VPS = String(args.vps || '1536x864,1280x720,390x844m,844x390m')
  .split(',')
  .map((s) => {
    const m = /^(\d+)x(\d+)(m?)$/.exec(s.trim());
    return { id: s.trim(), w: +m[1], h: +m[2], mobile: !!m[3], dpr: m[3] ? 2 : 1 };
  });
const ROUTES_DEFAULT = ['/', '/games', '/games/tiffin-centre', '/leaderboard', '/profile', '/shop', '/friends', '/search', '/help', '/lobby/zz', '/admin', '/play/tiffin-centre'];
const ROUTES = args.routes ? String(args.routes).split(',') : ROUTES_DEFAULT;
const SCENARIOS = String(args.scenarios || 'out,admin,susp,install').split(',');
// which routes each scenario visits (the rest add nothing new)
const SCENARIO_ROUTES = {
  out: ROUTES,
  admin: ROUTES.filter((r) => ['/', '/profile', '/shop', '/admin', '/leaderboard'].includes(r)),
  susp: ROUTES.filter((r) => ['/', '/help', '/profile'].includes(r)),
  install: ROUTES.filter((r) => ['/', '/games'].includes(r)),
};

const STAFF = { id: 'u-staff', name: 'Ravi', username: 'ravi', avatar: 2, friendCode: 'HYD-7K2Q', isGuest: false, level: 7, xp: 1234, coins: 950, role: 'admin', stats: {}, items: [], equipped: {} };
const ADMIN_ME = { id: 'u-staff', role: 'admin', permissions: ['view', 'moderate', 'announce', 'economy', 'bulk', 'roles'] };

/** Answers every /api request for a scenario (no backend: deterministic pages). */
function apiAnswer(scenario, url) {
  const p = new URL(url).pathname;
  const json = (status, body) => ({ status, body: JSON.stringify(body) });
  if (scenario === 'admin') {
    if (p === '/api/me') return json(200, { user: STAFF });
    if (p === '/api/config') return json(200, {});
    if (p === '/api/admin/me') return json(200, ADMIN_ME);
  }
  if (scenario === 'susp' && p === '/api/me') return json(403, { error: 'Your account is suspended', code: 'banned', reason: 'Parity check' });
  return { status: 502, body: '' }; // "offline": the app's own handling of a missing Worker
}

// Seeded clock and Math.random, so both builds render the same times, countdowns and random picks.
const BOOT = (scenario) => `(() => {
  const T0 = ${Date.UTC(2026, 11, 14, 6, 30, 0)}; const p0 = performance.now(); const R = Date;
  class D extends R { constructor(...a) { if (a.length) super(...a); else super(T0 + (performance.now() - p0)); } static now() { return T0 + (performance.now() - p0); } }
  globalThis.Date = D;
  let s = 0x9e3779b9; Math.random = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  try {
    localStorage.setItem('tour:v1:autoDone', '1'); // no first-run tour over the page (both builds alike)
    if (${JSON.stringify(scenario)} === 'install') { localStorage.setItem('hub.visits.v1', '5'); localStorage.removeItem('hub.install.dismissed.v1'); }
  } catch {}
})();`;

const FREEZE = `(async () => {
  for (const a of document.getAnimations()) {
    try {
      const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null;
      if (t && Number.isFinite(t.endTime)) a.finish(); else { a.pause(); a.currentTime = 0; }
    } catch { try { a.pause(); a.currentTime = 0; } catch {} }
  }
  // two frames, or 1 s: a game held upright freezes every rAF loop of the page (platform/game/orientationFreeze.js)
  await Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), new Promise((r) => setTimeout(r, 1000))]);
  return true;
})()`;

// Computed style of every element (+ ::before / ::after): a hash per element; the full text stays in the page for a detail query.
const SNAP = `(() => {
  const pathOf = (el) => { const parts = []; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { let i = 1; for (let s = e.previousElementSibling; s; s = s.previousElementSibling) i++; parts.push(e.tagName.toLowerCase() + ':' + i); } return parts.reverse().join('/'); };
  // sorted: Chrome lists custom properties in an order that differs between two builds of the same CSS
  const text = (cs, pre = '') => { const o = []; for (let i = 0; i < cs.length; i++) { const p = cs[i]; o.push(pre + p + ':' + cs.getPropertyValue(p) + '\\u0001'); } return o.sort().join('').replace(/url\\("#[^"]*"\\)/g, 'url("#ref")').split(location.origin).join(''); };
  // (the two builds are served from two origins: absolute URLs (images) are compared without it)
  // (SVG paint servers are referenced by ids built from React's useId, a mount-order counter: which lazy chunk lands first
  // shifts them between two builds, so a reference to a paint server inside the page counts as the same value)
  const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
  const full = new Map(); const out = [];
  for (const el of document.querySelectorAll('*')) {
    let s = text(getComputedStyle(el));
    for (const pe of ['::before', '::after']) { const c = getComputedStyle(el, pe); if (c.content && c.content !== 'none' && c.content !== 'normal') s += text(c, pe.slice(2) + '/'); }
    // the element's classes are part of its identity, except <html>, whose new flags are the point of the change
    const k = pathOf(el) + ' ' + (el === document.documentElement ? '' : (el.getAttribute('class') || '').trim().replace(/\\s+/g, '.'));
    full.set(k, s); out.push([k, fnv(s)]);
  }
  window.__parityFull = full;
  return { html: document.documentElement.className, route: document.documentElement.dataset.route || '', n: out.length, hashes: out };
})()`;

// A strip in the hub's strips slot (what a live event / announcement / invite does), and a synthetic online Sheet / ConfirmDialog.
const ADD_STRIP = `(() => { const s = document.querySelector('.cj-strips'); if (!s) return false; const d = document.createElement('div'); d.className = 'parity-strip'; d.textContent = 'A strip (parity check)'; d.style.cssText = 'padding:10px 14px;border-radius:12px;background:#2a6;color:#fff;font:600 14px system-ui'; s.appendChild(d); return true; })()`;
const ADD_MODAL = `(() => {
  const w = document.createElement('div'); w.className = 'ho-modal ho-sheetwrap parity-modal';
  w.innerHTML = '<div class="ho-sheet"><div class="ho-sheet__grab"></div><div class="ho-sheet__head"><h2 class="ho-modal__title">Add a friend</h2><button class="ho-iconbtn">x</button></div><p class="ho-modal__body">Parity check sheet body text.</p><div class="ho-modal__actions"><button class="ho-btn">OK</button></div></div>';
  const b = document.createElement('div'); b.className = 'ho-modal parity-modal';
  b.innerHTML = '<div class="ho-modal__box"><h2 class="ho-modal__title">Leave the table?</h2><p class="ho-modal__body">Confirm dialog body.</p><div class="ho-modal__actions"><button class="ho-btn">Leave</button></div></div>';
  document.body.appendChild(w); document.body.appendChild(b); return true;
})()`;
const ADD_TOASTS = `(() => { const t = document.querySelector('.hh-toasts.xs-toasts'); if (!t) return false; const d = document.createElement('div'); d.className = 'hh-toast hh-toast--info xs-toast'; d.textContent = 'A toast (parity check)'; t.appendChild(d); return true; })()`;

async function settle(c, ms = 2600) {
  await c.waitFor('document.readyState === "complete" && !!document.querySelector("#root > *")', 60000).catch(() => {});
  await c.ev('document.fonts ? document.fonts.ready.then(() => true) : true').catch(() => {});
  await c.sleep(ms);
  await c.ev(`new Promise((r) => { const t0 = performance.now(); const tick = () => { const imgs = [...document.images].filter((i) => i.loading !== 'lazy'); if (imgs.every((i) => i.complete) || performance.now() - t0 > 4000) r(true); else setTimeout(tick, 100); }; tick(); })`).catch(() => {});
  await c.ev(FREEZE).catch(() => {});
}

async function pngOf(c) {
  const r = await c.send('Page.captureScreenshot', { format: 'png' });
  return Buffer.from(r.data, 'base64');
}

async function compare(pa, pb) {
  const [ra, rb] = await Promise.all([sharp(pa).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), sharp(pb).ensureAlpha().raw().toBuffer({ resolveWithObject: true })]);
  if (ra.info.width !== rb.info.width || ra.info.height !== rb.info.height) return { size: true, diff: 1, big: 1, mask: null, info: ra.info };
  const n = ra.info.width * ra.info.height;
  const mask = Buffer.alloc(n * 4);
  let diff = 0;
  let big = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const d = Math.max(Math.abs(ra.data[o] - rb.data[o]), Math.abs(ra.data[o + 1] - rb.data[o + 1]), Math.abs(ra.data[o + 2] - rb.data[o + 2]));
    const g = ra.data[o] * 0.3 + ra.data[o + 1] * 0.59 + ra.data[o + 2] * 0.11;
    if (d > 0) diff++;
    if (d > 24) big++;
    // the before image, dimmed; pixels that differ by more than 24 levels in magenta, the slightest differences in dark blue
    if (d > 24) mask.set([255, 0, 200, 255], o);
    else if (d > 0) mask.set([40, 60, 160, 255], o);
    else mask.set([g * 0.35, g * 0.35, g * 0.35, 255], o);
  }
  return { diff: diff / n, big: big / n, diffPx: diff, mask: diff ? mask : null, info: ra.info };
}

async function savePair(file, pa, pb, cmp) {
  const { width: w, height: h } = cmp.info;
  const panels = [pa, pb];
  if (cmp.mask) panels.push(await sharp(cmp.mask, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer());
  const gap = 8;
  const W = w * panels.length + gap * (panels.length - 1);
  const img = sharp({ create: { width: W, height: h, channels: 3, background: '#ffffff' } }).composite(panels.map((p, i) => ({ input: p, left: i * (w + gap), top: 0 })));
  // keep the files small: phones are shot at dpr 2, halve them
  const scale = w > 1000 && panels.length > 1 ? Math.min(1, 2200 / W) : 1;
  let pipe = img;
  if (scale < 1) pipe = sharp(await img.png().toBuffer()).resize(Math.round(W * scale));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await pipe.jpeg({ quality: QUALITY, mozjpeg: true }).toFile(file);
}

function slug(route) {
  return route === '/' ? 'home' : route.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-');
}

async function styleDiff(ca, cb, sa, sb) {
  const ma = new Map(sa.hashes);
  const mb = new Map(sb.hashes);
  const onlyA = [...ma.keys()].filter((k) => !mb.has(k));
  const onlyB = [...mb.keys()].filter((k) => !ma.has(k));
  const changed = [...ma.keys()].filter((k) => mb.has(k) && ma.get(k) !== mb.get(k));
  const details = [];
  const propCounts = {}; // property -> how many elements differ in it (over every changed element, not just the examples)
  // properties are separated by U+0001: a value can hold ';' (a data: URL)
  const split = (t) => Object.fromEntries(t.split('\u0001').filter(Boolean).map((x) => [x.slice(0, x.indexOf(':')), x.slice(x.indexOf(':') + 1)]));
  for (let i = 0; i < Math.min(changed.length, 3000); i += 150) {
    const keys = JSON.stringify(changed.slice(i, i + 150));
    const q = `(() => { const f = window.__parityFull; return ${keys}.map((k) => f.get(k) || ''); })()`;
    const [fa, fb] = await Promise.all([ca.ev(q), cb.ev(q)]);
    changed.slice(i, i + 150).forEach((k, j) => {
      const pa = split(fa[j]);
      const pb = split(fb[j]);
      const props = [...new Set([...Object.keys(pa), ...Object.keys(pb)])].filter((p) => pa[p] !== pb[p]);
      for (const p of props) propCounts[p] = (propCounts[p] || 0) + 1;
      if (details.length < 40) details.push({ el: k, props: props.slice(0, 12).map((p) => `${p}: ${pa[p]} -> ${pb[p]}`) });
    });
  }
  return { elements: ma.size, changed: changed.length, propCounts, onlyA: onlyA.length, onlyB: onlyB.length, onlyAEx: onlyA.slice(0, 5), onlyBEx: onlyB.slice(0, 5), details };
}

async function main() {
  const gl = args.gpu ? GPU_FLAGS : SOFT_FLAGS;
  const [ca, cb] = await Promise.all(PORTS.map((port) => launch({ port, w: 1600, h: 1000, gl })));
  const results = [];
  const t0 = Date.now();
  let scenarioNow = 'out';
  for (const c of [ca, cb]) {
    await c.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/*', requestStage: 'Request' }] });
    c.on((m) => {
      if (m.method !== 'Fetch.requestPaused') return;
      const ans = apiAnswer(scenarioNow, m.params.request.url);
      c.send('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: ans.status, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from(ans.body).toString('base64') }).catch(() => {});
    });
  }
  let bootIds = [];
  try {
    for (const vp of VPS) {
      await Promise.all([ca, cb].map((c) => c.viewport(vp.w, vp.h, vp.dpr, vp.mobile)));
      for (const scenario of SCENARIOS) {
        scenarioNow = scenario;
        for (const [i, c] of [ca, cb].entries()) {
          if (bootIds[i]) await c.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: bootIds[i] }).catch(() => {});
          bootIds[i] = (await c.send('Page.addScriptToEvaluateOnNewDocument', { source: BOOT(scenario) })).identifier;
        }
        for (const route of SCENARIO_ROUTES[scenario] || []) {
          // a fresh origin state per page: no session (the visit counter, the daily popup) leaks from the previous route
          await Promise.all([ca, cb].map((c) => c.send('Storage.clearDataForOrigin', { origin: (c === ca ? A : B), storageTypes: 'local_storage,session_storage,indexeddb,cache_storage,service_workers' }).catch(() => {})));
          await Promise.all([ca, cb].map((c) => c.goto('about:blank')));
          await Promise.all([[ca, A], [cb, B]].map(([c, base]) => c.goto(base + route)));
          if (scenario === 'install') {
            await Promise.all([ca, cb].map((c) => c.waitFor('document.readyState === "complete"', 30000).catch(() => {})));
            await Promise.all([ca, cb].map((c) => c.ev("window.dispatchEvent(new Event('beforeinstallprompt')), true")));
            await Promise.all([ca, cb].map((c) => c.sleep(3600)));
          }
          await Promise.all([ca, cb].map((c) => settle(c, route.startsWith('/play/') ? 6000 : 2600)));
          const states = ['page'];
          const hasStrips = await ca.ev('!!document.querySelector(".cj-strips")');
          if (hasStrips) states.push('strip');
          if (scenario === 'out' || scenario === 'admin') states.push('modal');
          if (scenario === 'install') states.push('toast');
          for (const state of states) {
            if (state === 'strip') await Promise.all([ca, cb].map((c) => c.ev(ADD_STRIP)));
            if (state === 'modal') await Promise.all([ca, cb].map((c) => c.ev(ADD_MODAL)));
            if (state === 'toast') await Promise.all([ca, cb].map((c) => c.ev(ADD_TOASTS)));
            if (state !== 'page') await Promise.all([ca, cb].map((c) => c.ev(FREEZE).catch(() => {})));
            const [sa, sb] = await Promise.all([ca.ev(SNAP), cb.ev(SNAP)]);
            const [pa, pb] = await Promise.all([pngOf(ca), pngOf(cb)]);
            const cmp = await compare(pa, pb);
            const st = await styleDiff(ca, cb, sa, sb);
            const name = `${scenario}-${slug(route)}-${state}`;
            const file = path.join(OUT, vp.id, `${name}.jpg`);
            if (!NO_IMAGES && (!ONLY_DIFF || cmp.diffPx || st.changed)) await savePair(file, pa, pb, cmp);
            const row = { vp: vp.id, scenario, route, state, pxDiff: +(cmp.diff * 100).toFixed(4), pxBig: +(cmp.big * 100).toFixed(4), diffPx: cmp.diffPx || 0, style: st, htmlA: sa.html, htmlB: sb.html, routeKind: sa.route, file: path.relative(OUT, file).replace(/\\/g, '/') };
            results.push(row);
            console.log(`${vp.id.padEnd(10)} ${name.padEnd(42)} px ${String(row.pxDiff).padStart(8)}%  styles ${st.changed}/${st.elements}${st.changed ? ` (${Object.entries(st.propCounts).map(([k, v]) => `${k} x${v}`).join(', ')})` : ''}${st.onlyA || st.onlyB ? ` dom ${st.onlyA}/${st.onlyB}` : ''}  html[${sb.html}]`);
            for (const d of st.details.slice(0, 4)) console.log(`      ${d.el}\n        ${d.props.join('\n        ')}`);
          }
        }
      }
    }
  } finally {
    ca.close();
    cb.close();
  }
  fs.mkdirSync(OUT, { recursive: true });
  const summary = {
    a: A,
    b: B,
    when: new Date().toISOString(),
    seconds: Math.round((Date.now() - t0) / 1000),
    pairs: results.length,
    pairsWithPixelDiff: results.filter((r) => r.diffPx).length,
    pairsWithStyleDiff: results.filter((r) => r.style.changed).length,
    pairsWithDomDiff: results.filter((r) => r.style.onlyA || r.style.onlyB).length,
  };
  fs.writeFileSync(path.join(OUT, 'parity.json'), JSON.stringify({ summary, results }, null, 1));
  console.log(JSON.stringify(summary));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
