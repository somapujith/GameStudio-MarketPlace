// Review-fix proofs in a real Chrome on a production build, under the site's production CSP (public/_headers, served on the document through CDP Fetch,
// as docs/people/runtime/scripts/csp.mjs does).
//   node rf.mjs --base http://127.0.0.1:5891 --port 9891 --mode csp   [--tier low] [--shot file.jpg]
//     the real hands' and the people's textures are decoded (CSP-safe), fetch(blob:) is refused (the CSP is live)
//   node rf.mjs --base ... --mode stall
//     every people / clip request is held forever (a stalled connection): the game must still start, within the deadline, with procedural people
//   node rf.mjs --base ... --mode quit-ready
//     no stall: play until the street crowd is ready, quit: no exception, no crash screen, the WebGL context lost (the crash fixed first)
//   node rf.mjs --base ... --mode quit
//     the same stall; quit at the "Calling the regulars..." step: the stalled requests are cancelled, the WebGL context is lost, no build step runs after
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_FLAGS, SOFT_FLAGS, launch } from '../../../../scripts/perf/cdp.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const base = args.base || 'http://127.0.0.1:5891';
const mode = args.mode || 'csp';
const tier = args.tier || 'low';
const headers = fs.readFileSync(path.join(root, 'public/_headers'), 'utf8');
const CSP = /Content-Security-Policy:\s*(.+)/.exec(headers)[1].trim();
// --stall all (default): every people / clip file, the manifest included (a dead connection); --stall glb: only the avatar files (the manifest and the
// clips arrive: a connection that dies in the middle of the download)
const STALL = args.stall === 'glb' ? /\/models\/tiffin\/people\/[^/]+\.glb/ : /\/models\/tiffin\/(people|anims)\//;
const HANDS = /\/models\/tiffin\/hands\.glb/;

const c = await launch({ port: +(args.port || 9891), w: 1280, h: 720, gl: args.soft ? SOFT_FLAGS : GPU_FLAGS });
const out = { mode, tier, stall: args.stall || 'all', csp: CSP.slice(0, 60) + '...' };
try {
  await c.send('Network.enable');
  const net = { stalled: [], failed: [], finished: [] };
  const urlOf = new Map();
  c.on((m) => {
    if (m.method === 'Network.requestWillBeSent') urlOf.set(m.params.requestId, m.params.request.url);
    if (m.method === 'Network.loadingFailed') net.failed.push({ url: urlOf.get(m.params.requestId), canceled: !!m.params.canceled, err: m.params.errorText, t: Date.now() });
    if (m.method === 'Network.loadingFinished') net.finished.push({ url: urlOf.get(m.params.requestId), t: Date.now() });
  });
  const patterns = [{ urlPattern: '*/play/tiffin-centre*', requestStage: 'Response' }];
  if (mode === 'stall' || mode === 'quit') patterns.push({ urlPattern: '*/models/tiffin/*', requestStage: 'Request' });
  await c.send('Fetch.enable', { patterns });
  c.on(async (m) => {
    if (m.method !== 'Fetch.requestPaused') return;
    const p = m.params;
    if (p.responseStatusCode === undefined && STALL.test(p.request.url)) {
      net.stalled.push({ url: p.request.url, id: p.requestId, t: Date.now() }); // held: never answered
      return;
    }
    if (p.responseStatusCode === undefined) {
      await c.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
      return;
    }
    try {
      const body = await c.send('Fetch.getResponseBody', { requestId: p.requestId });
      const hs = (p.responseHeaders || []).filter((h) => !/content-security-policy/i.test(h.name));
      hs.push({ name: 'Content-Security-Policy', value: CSP });
      await c.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: p.responseStatusCode || 200, responseHeaders: hs, body: body.body });
    } catch {
      await c.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
    }
  });
  await c.viewport(1280, 720, 1, false);
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('jalebi.tutorial.v1.tiffin-centre', '1'); } catch {}" });
  await c.goto(`${base}/play/tiffin-centre?tcdebug=1`);
  await c.waitFor("!!document.querySelector('.tc-menu-lvl__btn')", 120000);
  await c.ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === '${tier}')?.click(); true`);
  await c.sleep(300);
  await c.ev("document.querySelector('.tc-menu-lvl__btn').click(); true");
  await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 30000);
  if (args.kbps) {
    // a slow connection from here on (the page and its code are already in): `--kbps 3000` ~ a weak 4G / good 3G link, 150 ms latency
    await c.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (+args.kbps * 1000) / 8, uploadThroughput: 750 * 1000 / 8 });
    out.kbps = +args.kbps;
  }
  const t0 = Date.now();
  await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
  const mark = (name) => `(performance.getEntriesByType('mark').find((m) => m.name.startsWith('${name}'))?.startTime ?? null)`;

  if (mode === 'quit-ready') {
    // the crash fixed first (#0): quit AFTER the street crowd is ready (its placeholder was freed): no exception, no crash screen, context lost
    await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug)', 240000);
    const crowdState = 'JSON.stringify((() => { const cr = window.__tiffin.scene.debug.street?.crowd; return cr ? { state: cr.state, ready: cr.ready, failed: cr.failed, stats: cr.stats } : { street: typeof window.__tiffin.scene.debug.street }; })())';
    for (let i = 0; i < 90; i++) {
      const st = JSON.parse(await c.ev(crowdState));
      if (st.ready || st.failed || i % 15 === 0) console.error('crowd', i, JSON.stringify(st).slice(0, 300));
      if (st.ready || st.failed) break;
      await c.sleep(1000);
    }
    const crowd = await c.ev('window.__tiffin.scene.debug.street.crowd.state');
    await c.ev("window.__rfGl = (() => { const cv = document.querySelector('canvas'); return cv ? cv.getContext('webgl2') : null; })(); true");
    const n0 = c.logs.length;
    await c.ev("history.pushState({}, '', '/'); dispatchEvent(new PopStateEvent('popstate')); true");
    await c.sleep(2500);
    out.quitReady = {
      crowd,
      after: await c.ev(`(() => ({ path: location.pathname, crashScreen: !!document.querySelector('.hub-err'), crashText: document.querySelector('.hub-err__title')?.textContent || null, canvasInDom: !!document.querySelector('canvas'), glLost: window.__rfGl ? window.__rfGl.isContextLost() : null }))()`),
      logsAfterQuit: c.logs.slice(n0),
    };
  } else if (mode === 'quit') {
    await c.waitFor(`${mark('tc:step:people')} !== null`, 120000);
    await c.sleep(1500); // well inside the wait for the people (stalled)
    const before = await c.ev(`(() => {
      const cv = document.querySelector('canvas');
      window.__rfGl = cv ? (cv.getContext('webgl2') || cv.getContext('webgl')) : null;
      return { canvas: !!cv, glLost: window.__rfGl ? window.__rfGl.isContextLost() : null, label: document.body.innerText.match(/Calling the regulars[^\\n]*/)?.[0] || null };
    })()`);
    const tQuit = Date.now();
    // quit: client-side navigation to the home page (the game component unmounts: its effect cleanup sets the abort flag)
    await c.ev("history.pushState({}, '', '/'); dispatchEvent(new PopStateEvent('popstate')); true");
    await c.sleep(14000); // longer than the 10 s deadline: an un-aborted build would go on and reveal
    const after = await c.ev(`(() => ({
      path: location.pathname,
      canvasInDom: !!document.querySelector('canvas'),
      glLost: window.__rfGl ? window.__rfGl.isContextLost() : null,
      tiffin: typeof window.__tiffin,
      stepsAfterQuit: performance.getEntriesByType('mark').filter((m) => m.name.startsWith('tc:') && m.startTime > performance.now() - 14000).map((m) => m.name),
    }))()`);
    const stalledUrls = new Set(net.stalled.map((s) => s.url));
    out.quit = {
      before, after,
      stalled: net.stalled.length,
      canceledAfterQuit: net.failed.filter((f) => stalledUrls.has(f.url) && f.t >= tQuit).map((f) => ({ url: f.url.replace(base, ''), canceled: f.canceled, ms: f.t - tQuit })),
      stalledStillOpen: [...stalledUrls].filter((u) => !net.failed.some((f) => f.url === u) && !net.finished.some((f) => f.url === u)).map((u) => u.replace(base, '')),
    };
    // re-enter: a fresh build starts (and, the people still stalled, starts with the procedural ones)
    await c.goto(`${base}/play/tiffin-centre?tcdebug=1`);
    await c.waitFor("!!document.querySelector('.tc-menu-lvl__btn')", 120000);
    await c.ev("document.querySelector('.tc-menu-lvl__btn').click(); true");
    await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 30000);
    const t1 = Date.now();
    await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
    await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug)', 240000);
    out.reenter = { startedMs: Date.now() - t1, people: await c.ev('!!window.__tiffin.scene.debug.people') };
  } else {
    await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug)', 240000);
    out.startMs = Date.now() - t0;
    out.marks = await c.ev(`(() => {
      const ms = performance.getEntriesByType('mark').filter((m) => m.name.startsWith('tc:step:'));
      const at = (n) => ms.find((m) => m.name.startsWith(n))?.startTime ?? null;
      const p0 = at('tc:step:people:0.72');
      const ready = at('tc:step:ready');
      const progress = ms.filter((m) => m.name.startsWith('tc:step:people:')).map((m) => +m.name.split(':')[3]);
      const wait = progress.filter((p) => p <= 0.78); // the wait for the download: 0.72 + 0.06 x its real progress (bytes)
      const after = ms.find((m) => m.name.startsWith('tc:step:people:') && +m.name.split(':')[3] > 0.78)?.startTime ?? null;
      return {
        peopleStepToReadyMs: p0 !== null && ready !== null ? Math.round(ready - p0) : null,
        peopleWaitMs: p0 !== null && after !== null ? Math.round(after - p0) : null,
        peopleSteps: progress.length,
        waitProgress: wait.length ? { first: wait[0], last: wait[wait.length - 1], distinct: new Set(wait).size } : null,
      };
    })()`);
    await c.sleep(2500); // a few frames of play
    out.state = await c.ev(`(() => {
      const d = window.__tiffin.scene.debug;
      const lib = d.people;
      let hands = null;
      const rh = d.gfx.scene.getObjectByName('viewmodel-real-hands');
      if (rh) rh.traverse((o) => {
        if (o.isSkinnedMesh) {
          const m = o.material;
          const px = (t) => (t && t.image ? (t.image.width || 0) + 'x' + (t.image.height || 0) : null);
          hands = { visible: rh.visible, map: px(m.map), normalMap: px(m.normalMap), mapType: m.map?.image?.constructor?.name || null };
        }
      });
      const textured = lib ? lib.loaded().map((id) => [id, lib.entry(id).materials.every((m) => !!(m.map && m.map.image && m.map.image.width > 1))]) : null;
      return fetch(URL.createObjectURL(new Blob(['x']))).then(() => 'allowed', () => 'refused').then((blobFetch) => ({
        realPeople: !!lib, avatars: lib ? lib.loaded().length : 0, allPeopleTextured: textured ? textured.every((x) => x[1]) : null, hands, blobFetch,
        customers: d.sync.actors.customers.size,
        realCustomers: [...d.sync.actors.customers.values()].filter((e) => e.real).length,
      }));
    })()`);
    if (mode === 'stall') out.stalled = { count: net.stalled.length, canceled: net.failed.filter((f) => net.stalled.some((x) => x.url === f.url) && f.canceled).length };
    if (args.shot) {
      await c.ev("document.querySelectorAll('.tc-hud, .tc-hud-layer').forEach((e) => (e.style.visibility = 'hidden')); true");
      await c.sleep(300);
      await c.shot(path.resolve(args.shot), { quality: 85 });
      out.shot = args.shot;
    }
  }
  out.logs = c.logs.filter((l) => /people|hands|CSP|Content Security|refused|Refused|exception|dispose/i.test(l)).slice(0, 12);
  console.log(JSON.stringify(out, null, 1));
} finally {
  c.close();
}
process.exit(0);
