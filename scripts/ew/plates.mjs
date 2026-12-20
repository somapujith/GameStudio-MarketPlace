// Capture the blockout of every catalogue room from its plate pose (render/plate.js), for painting.
//   node scripts/ew/plates.mjs --port 5338 --cdp 9338 --out <dir> [--ids hall,pa-a-d2,...]
// Writes <dir>/<id>.png (2560 x 1440, the code-built room only: no characters, effects, UI or dynamic props) and <dir>/<id>.json
// ({ id, pose, aspect }: copy it next to the painting in public/art/eternal-wars/plates/ — the game projects the painting from it).
import fs from 'node:fs';
import path from 'node:path';
import { launch, GPU_FLAGS } from '../perf/cdp.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const port = Number(opt('port', 5173));
const out = path.resolve(opt('out', 'output/ew-plates'));
const W = 2560;
const H = 1440;
fs.mkdirSync(out, { recursive: true });

const c = await launch({ port: Number(opt('cdp', 9398)), w: W, h: H, gl: GPU_FLAGS });
try {
  await c.goto(`http://127.0.0.1:${port}/play/eternal-wars?debug`);
  await c.waitFor('!!window.__eternalwars', 120000);
  await c.ev('(__eternalwars.ctx.run.toHall && __eternalwars.ctx.run.toHall(), __eternalwars.debug.step(0.5), __eternalwars.debug.quality("high"), 1)');
  const ids = opt('ids', null)?.split(',') || JSON.parse(await c.ev('JSON.stringify(__eternalwars.debug.plate.list())'));
  for (const id of ids) {
    const ok = await c.ev(`(() => { const r = __eternalwars.debug.plate.load(${JSON.stringify(id)}); __eternalwars.debug.step(0.6); return r; })()`);
    if (!ok) {
      console.log('skip (unknown plate)', id);
      continue;
    }
    await c.ev('(__eternalwars.ctx.dialogue && __eternalwars.ctx.dialogue.skip && __eternalwars.ctx.dialogue.skip(), __eternalwars.debug.step(0.4), 1)');
    await c.ev('(__eternalwars.debug.plate.capture(true), __eternalwars.debug.step(0.2), 1)');
    // hide every page element that is not the game canvas (HUD, menus, prompts)
    await c.ev(`(() => { const cv = document.querySelector('canvas'); document.querySelectorAll('body *').forEach((e) => { if (e !== cv && !e.contains(cv)) e.style.visibility = 'hidden'; }); return 1; })()`);
    await new Promise((r) => setTimeout(r, 1200));
    const pose = JSON.parse(await c.ev('JSON.stringify(__eternalwars.debug.plate.pose())'));
    await c.shot(path.join(out, `${id}.png`), { jpeg: false });
    fs.writeFileSync(path.join(out, `${id}.json`), JSON.stringify({ id, pose, aspect: W / H }, null, 1));
    await c.ev(`(() => { document.querySelectorAll('body *').forEach((e) => { e.style.visibility = ''; }); __eternalwars.debug.plate.capture(false); return 1; })()`);
    console.log('captured', id, `zoom ${pose.zoom.toFixed(3)}`);
  }
} finally {
  c.close();
}
