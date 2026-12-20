// Eternal Wars world flames: close-up frame strips (vfx agent). Loads a painted room, zooms the camera onto a flame and grabs N frames of a
// small screen window round it (real time, `gap` ms apart), so a flame's motion can be judged frame by frame.
//   node scripts/ew/fx/flame-strip.mjs --port 5342 --cdp 9342 --room pa-arrival-d1 --at 6,1.6,-7 --zoom 3.2 --frames 8 --gap 90 \
//        --box 260,360 --out <dir> --name brazier [--quality high] [--gpu]
// Writes <dir>/<name>-0.png .. <name>-(N-1).png (the window is centred on the flame, lifted by a third of its height).
import fs from 'node:fs';
import path from 'node:path';
import { GPU_FLAGS, SOFT_FLAGS, launch } from '../../perf/cdp.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] != null ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);
const port = Number(opt('port', 5342));
const cdp = Number(opt('cdp', 9342));
const room = opt('room', 'pa-arrival-d1');
const [ax, ay, az] = String(opt('at', '6,1.6,-7')).split(',').map(Number);
const zoom = Number(opt('zoom', 3.2));
const frames = Number(opt('frames', 8));
const gap = Number(opt('gap', 90));
const [bw, bh] = String(opt('box', '260,360')).split(',').map(Number);
const out = path.resolve(opt('out', 'output/ew-flames'));
const name = opt('name', 'flame');
const quality = opt('quality', 'high');
const W = Number(opt('w', 1600));
const H = Number(opt('h', 900));
fs.mkdirSync(out, { recursive: true });

const c = await launch({ port: cdp, w: W, h: H, gl: flag('soft') ? SOFT_FLAGS : GPU_FLAGS });
try {
  await c.viewport(W, H, 1, false);
  await c.goto(`http://127.0.0.1:${port}/play/eternal-wars?debug`);
  await c.waitFor('!!(window.__eternalwars && window.__eternalwars.debug && window.__eternalwars.debug.plate)', 120000);
  await c.ev('__eternalwars.ctx.run.toHall && __eternalwars.ctx.run.toHall(), __eternalwars.debug.step(0.2), 1');
  await c.sleep(600);
  await c.ev(`(() => { const W = __eternalwars; W.debug.plate.load(${JSON.stringify(room)}); W.debug.world.quality(${JSON.stringify(quality)}); return 1; })()`);
  await c.sleep(1500);
  // close any conversation the room opened, then frame the flame
  for (let i = 0; i < 6; i++) {
    await c.ev(`(() => { const W = __eternalwars; if (W.ctx.state.menu === 'dialogue') W.ctx.emit && W.ctx.emit('menu:back', { name: 'dialogue' }); return W.ctx.state.menu || ''; })()`);
    await c.sleep(150);
  }
  await c.ev(`(() => { const W = __eternalwars; const p = W.ctx.sim.state.player; p.x = p.px = ${ax - 2.2}; p.z = p.pz = ${az - 2.2}; W.debug.world.view.cinematic({ point: { x: ${ax}, z: ${az} }, zoom: ${zoom}, letterbox: false }); return 1; })()`);
  await c.sleep(2200);
  const s = await c.ev(`(() => { const o = __eternalwars.debug.world.view.worldToScreen(${ax}, ${ay}, ${az}, {}); return { x: o.x, y: o.y }; })()`);
  const clip = { x: Math.min(W - bw, Math.max(0, Math.round(s.x - bw / 2))), y: Math.min(H - bh, Math.max(0, Math.round(s.y - bh * 0.7))), width: bw, height: bh, scale: 1 };
  for (let i = 0; i < frames; i++) {
    const r = await c.send('Page.captureScreenshot', { format: 'png', clip });
    fs.writeFileSync(path.join(out, `${name}-${i}.png`), Buffer.from(r.data, 'base64'));
    await c.sleep(gap);
  }
  const full = await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
  fs.writeFileSync(path.join(out, `${name}-full.jpg`), Buffer.from(full.data, 'base64'));
  console.log(JSON.stringify({ room, at: [ax, ay, az], screen: s, clip, frames }));
  const errs = c.logs.filter((l) => !/GL Driver|GPU stall|ReadPixels|AudioContext|api\/(config|me)|Failed to load resource/.test(l));
  console.log(errs.length ? `console: ${errs.length}\n${errs.slice(0, 8).join('\n')}` : 'console errors: none');
} finally {
  c.close();
}
process.exit(0);
