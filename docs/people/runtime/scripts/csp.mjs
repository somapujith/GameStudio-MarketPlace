// Does the game load its real people under the production CSP (public/_headers)? Serves the page with that header through CDP Fetch interception.
//   node csp.mjs --base http://127.0.0.1:5813 [--soft]
import fs from 'node:fs';
import { GPU_FLAGS, SOFT_FLAGS, launch } from 'file:///A:/Coding/Projects/GameHub-wt/people-runtime/scripts/perf/cdp.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const base = args.base || 'http://127.0.0.1:5813';
const headers = fs.readFileSync('A:/Coding/Projects/GameHub-wt/people-runtime/public/_headers', 'utf8');
const CSP = /Content-Security-Policy:\s*(.+)/.exec(headers)[1].trim();
const c = await launch({ port: +(args.port || 9813), w: 960, h: 540, gl: args.soft ? SOFT_FLAGS : GPU_FLAGS });
try {
  await c.send('Fetch.enable', { patterns: [{ urlPattern: '*/play/tiffin-centre*', requestStage: 'Response' }] });
  c.on(async (m) => {
    if (m.method !== 'Fetch.requestPaused') return;
    const p = m.params;
    try {
      const body = await c.send('Fetch.getResponseBody', { requestId: p.requestId });
      const hs = (p.responseHeaders || []).filter((h) => !/content-security-policy/i.test(h.name));
      hs.push({ name: 'Content-Security-Policy', value: CSP });
      await c.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: p.responseStatusCode || 200, responseHeaders: hs, body: body.body });
    } catch (e) {
      await c.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
    }
  });
  await c.viewport(960, 540, 1, false);
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('jalebi.tutorial.v1.tiffin-centre', '1'); } catch {}" });
  await c.goto(`${base}/play/tiffin-centre?tcdebug=1`);
  await c.waitFor("!!document.querySelector('.tc-menu-lvl__btn')", 120000);
  await c.ev("[...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === 'low')?.click(); true");
  await c.sleep(300);
  await c.ev("document.querySelector('.tc-menu-lvl__btn').click(); true");
  await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 30000);
  await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
  await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug)', 240000);
  const r = await c.ev(`(() => {
    const lib = window.__tiffin.scene.debug.people;
    let blobFetch = 'untested';
    return fetch(URL.createObjectURL(new Blob(['x']))).then(() => 'allowed', () => 'refused').then((bf) => {
      blobFetch = bf;
      const textured = lib ? lib.loaded().map((id) => { const e = lib.entry(id); return [id, e.materials.map((m) => !!(m.map && m.map.image && m.map.image.width > 1))]; }) : null;
      const wp = window.__tiffin.scene.debug.gfx.scene.getObjectByName('warm-people');
      return { warmPeopleVisible: wp ? wp.visible : 'none', csp: document.querySelector('meta[http-equiv]') ? 'meta' : 'header', real: !!lib, stats: lib && lib.stats, textured, blobFetch };
    });
  })()`);
  console.log(JSON.stringify({ ...r, logs: c.logs.filter((l) => /Content Security|CSP|refused|Refused/i.test(l)).slice(0, 6) }, null, 1));
} finally {
  c.close();
}
process.exit(0);
