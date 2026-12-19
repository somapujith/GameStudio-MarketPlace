// Headless screenshots of Eternal Wars (any agent): opens /play/eternal-wars?debug on a running vite server and runs steps.
//   node scripts/ew/shot.mjs --port 5311 --cdp 9311 --out <dir> [--gpu] [--w 1280 --h 720] --steps '[{"name":"hall","step":1},{"name":"fight","eval":"__eternalwars.ctx.run.begin()","step":2}]'
// A step: { name?: file name (no shot without it), eval?: JS run in the page, step?: seconds of fixed steps (debug.step), wait?: ms of real time }.
// Before the first step it waits for window.__eternalwars and leaves the title screen (ctx.run.toHall()) unless --title is given.
// Prints the page's console errors at the end. Uses the software rasteriser unless --gpu (screenshots only; frame times mean nothing).
import fs from 'node:fs';
import path from 'node:path';
import { launch, GPU_FLAGS, SOFT_FLAGS } from '../perf/cdp.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);
const port = Number(opt('port', 5173));
const cdp = Number(opt('cdp', 9399));
const out = path.resolve(opt('out', 'output/ew-shots'));
const steps = JSON.parse(opt('steps', '[{"name":"start","step":0.5}]'));
const w = Number(opt('w', 1280));
const h = Number(opt('h', 720));
fs.mkdirSync(out, { recursive: true });

const c = await launch({ port: cdp, w, h, gl: flag('gpu') ? GPU_FLAGS : SOFT_FLAGS });
const errors = [];
try {
  await c.ev("window.__ewErrors = []; addEventListener('error', e => __ewErrors.push(String(e.message))); 1").catch(() => {});
  await c.goto(`http://127.0.0.1:${port}/play/eternal-wars?debug`);
  await c.waitFor('!!window.__eternalwars', 120000);
  await c.ev(`(() => { const o = console.error; window.__ewErrors = window.__ewErrors || []; console.error = (...a) => { window.__ewErrors.push(a.map(String).join(' ')); o(...a); }; return 1; })()`);
  if (!flag('title')) await c.ev('__eternalwars.ctx.run.toHall && __eternalwars.ctx.run.toHall(), __eternalwars.debug.step(0.2), 1');
  for (const s of steps) {
    if (s.eval) await c.ev(`(async () => { ${s.eval.includes('return') ? s.eval : `return (${s.eval})`} })()`).catch((e) => errors.push(`eval failed: ${s.eval}: ${e.message}`));
    if (s.step) await c.ev(`__eternalwars.debug.step(${Number(s.step)}), 1`);
    if (s.wait) await new Promise((r) => setTimeout(r, s.wait));
    if (s.name) {
      const file = path.join(out, `${s.name}.jpg`);
      await c.shot(file);
      console.log('shot', file);
    }
  }
  const pageErrors = await c.ev('JSON.stringify(window.__ewErrors || [])').catch(() => '[]');
  errors.push(...JSON.parse(pageErrors || '[]'));
} finally {
  c.close();
}
console.log(errors.length ? `console errors (${errors.length}):\n${errors.join('\n')}` : 'console errors: none');
