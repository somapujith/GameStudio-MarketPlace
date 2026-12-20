// The gates of every painted room plate, for the emblem finder (scripts/ew/emblems.py): opens the game on a running vite server, loads
// each plate's room, waits for its painting, and prints one JSON line per plate: { id, matrix (the plate camera's world -> clip, column
// major), width, height, gates: [{ exitId, x, z, w, h }] }.
//   node scripts/ew/emblem-probe.mjs --port 5320 --cdp 9331 > out.jsonl
import { launch, GPU_FLAGS } from '../perf/cdp.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const c = await launch({ port: Number(opt('cdp', 9399)), w: 1280, h: 720, gl: GPU_FLAGS });
try {
  await c.goto(`http://127.0.0.1:${Number(opt('port', 5173))}/play/eternal-wars?debug`);
  await c.waitFor('!!window.__eternalwars', 120000);
  await c.ev('__eternalwars.ctx.run.toHall && __eternalwars.ctx.run.toHall(), __eternalwars.debug.step(0.2), 1');
  const ids = await c.ev('JSON.stringify(__eternalwars.debug.plate.list())').then(JSON.parse);
  for (const id of ids) {
    await c.ev(`__eternalwars.debug.plate.load(${JSON.stringify(id)}), 1`);
    await c.waitFor(`__eternalwars.debug.plate.active === ${JSON.stringify(id)} && !!__eternalwars.debug.plate.projection()`, 60000).catch(() => null);
    const out = await c.ev(`(() => {
      const d = __eternalwars.debug;
      const pr = d.plate.projection();
      if (!pr) return 'null';
      const gates = [];
      d.world.view.scene.traverse((o) => { if (o.userData && o.userData.gate) gates.push({ ...o.userData.gate, x: o.position.x, z: o.position.z }); });
      return JSON.stringify({ id: ${JSON.stringify(id)}, ...pr, gates });
    })()`);
    console.log(out);
  }
} finally {
  c.close();
}
