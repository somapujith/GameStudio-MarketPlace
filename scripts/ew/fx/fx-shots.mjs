// Eternal Wars painted-effects screenshots (vfx agent): like scripts/ew/shot.mjs, but the steps come from a JSON file and eval results print.
//   node scripts/ew/fx/fx-shots.mjs --port 5334 --cdp 9334 --out <dir> --steps <file.json> [--gpu] [--w 1280 --h 720]
// A step: { name?: shot file name, eval?: JS run in the page (its value is printed when `print` is true), step?: seconds (debug.step),
//           wait?: ms of real time, crop?: [x, y, w, h] (also writes <name>-crop.png at 2x) }.
// Useful in evals: __eternalwars.debug.vfx.freeze(true) stops the effects' clock; debug.vfx.tick(s) advances it by exactly s on the next
// frame; debug.vfx.fire(type, payload) fires an effect; debug.vfx.show(family, key, x, z, size, life, 'air'|'floor'|'floorcam').
import fs from 'node:fs';
import path from 'node:path';
import { launch, GPU_FLAGS, SOFT_FLAGS } from '../../perf/cdp.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);
const port = Number(opt('port', 5334));
const cdp = Number(opt('cdp', 9334));
const out = path.resolve(opt('out', 'output/ew-fx'));
const steps = JSON.parse(fs.readFileSync(opt('steps'), 'utf8'));
const w = Number(opt('w', 1280));
const h = Number(opt('h', 720));
fs.mkdirSync(out, { recursive: true });

const c = await launch({ port: cdp, w, h, gl: flag('gpu') ? GPU_FLAGS : SOFT_FLAGS });
const errors = [];
try {
  await c.goto(`http://127.0.0.1:${port}/play/eternal-wars?debug`);
  await c.waitFor('!!window.__eternalwars', 120000);
  await c.ev(`(() => { window.__ewErrors = []; addEventListener('error', e => __ewErrors.push(String(e.message))); const o = console.error; console.error = (...a) => { window.__ewErrors.push(a.map(String).join(' ')); o(...a); }; return 1; })()`);
  await c.ev('__eternalwars.ctx.run.toHall && __eternalwars.ctx.run.toHall(), __eternalwars.debug.step(0.2), 1');
  for (const s of steps) {
    if (s.eval) {
      const code = `(async () => { ${s.eval.includes('return') ? s.eval : `return (${s.eval})`} })().then((v) => JSON.stringify(v ?? null))`;
      const v = await c.ev(code).catch((e) => {
        errors.push(`eval failed: ${s.eval}: ${e.message}`);
        return null;
      });
      if (s.print) console.log(`> ${s.print === true ? s.eval.slice(0, 60) : s.print}:`, v);
    }
    if (s.step) await c.ev(`__eternalwars.debug.step(${Number(s.step)}), 1`);
    if (s.wait) await new Promise((r) => setTimeout(r, s.wait));
    if (s.name) {
      const file = path.join(out, `${s.name}.jpg`);
      await c.shot(file, { quality: 90 });
      console.log('shot', file);
    }
  }
  const pageErrors = await c.ev('JSON.stringify(window.__ewErrors || [])').catch(() => '[]');
  errors.push(...JSON.parse(pageErrors || '[]'));
} finally {
  c.close();
}
console.log(errors.length ? `console errors (${errors.length}):\n${errors.join('\n')}` : 'console errors: none');
