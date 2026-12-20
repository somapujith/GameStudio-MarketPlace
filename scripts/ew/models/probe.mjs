// Evaluate expressions in a running Eternal Wars page and print the results (model checks: which actors are real 3D, their clips).
//   node scripts/ew/models/probe.mjs --port 5336 --cdp 9337 '<expr>' ['<expr>' ...]   (each expr may use await; a step(s) helper advances)
import { launch, GPU_FLAGS } from '../../perf/cdp.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  if (i < 0) return d;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const port = Number(opt('port', 5336));
const cdp = Number(opt('cdp', 9337));
const c = await launch({ port: cdp, w: 1280, h: 720, gl: GPU_FLAGS });
try {
  await c.goto(`http://127.0.0.1:${port}/play/eternal-wars?debug`);
  await c.waitFor('!!window.__eternalwars', 120000);
  await c.ev('__eternalwars.ctx.run.toHall && __eternalwars.ctx.run.toHall(), __eternalwars.debug.step(0.2), 1');
  for (const e of args) {
    const r = await c.ev(`(async () => { const step = (s) => __eternalwars.debug.step(s); const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); return JSON.stringify(await (async () => (${e}))()); })()`);
    console.log(`> ${e}\n${r}`);
  }
} finally {
  c.close();
}
