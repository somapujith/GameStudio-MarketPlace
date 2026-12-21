// Frame strips of Eternal Wars UI motion (UI motion agent): records the screen while a UI beat plays and writes a timestamped sheet.
//   node scripts/ew/motion-cap.mjs --port 5381 --cdp 9381 --out <dir> [--w 1600 --h 900] [--title] [--rate 1] --clips '[...]'
// A clip: { name, setup?: JS run first (not recorded), settle?: ms after setup, eval: JS that starts the beat, rec: ms to record,
//           cols?: sheet columns, every?: keep one frame in N, crop?: [x, y, w, h] in CSS px (a part of the screen only) }.
// --rate slows every CSS / Web Animations animation (Animation.setPlaybackRate), so 0.25 records a beat 4x slower; the labels
// are in ANIMATION time (real ms * rate). In Chrome it also slows the page's animation clock (requestAnimationFrame timestamps),
// so rAF-driven beats slow down with it; setTimeout timers do not. Don't stack another slow-motion switch on top of it.
// Output: <out>/<name>/NNNN.jpg plus <out>/<name>.jpg (the sheet, each frame labelled with its ms after `eval`).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch } from '../perf/cdp.mjs';

// NOT perf's GPU_FLAGS: with vsync and the frame-rate limit off, headless Chrome's screencast sends ~1 frame and a screenshot takes ~5 s.
// With plain flags the screencast runs at ~45-50 fps.
const FLAGS = ['--use-angle=d3d11', '--ignore-gpu-blocklist'];
let listening = false;
let sink = () => {};

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);
const port = Number(opt('port', 5173));
const cdpPort = Number(opt('cdp', 9399));
const out = path.resolve(opt('out', 'output/ew-motion'));
const clips = JSON.parse(opt('clips', '[]'));
const w = Number(opt('w', 1600));
const h = Number(opt('h', 900));
const rate = Number(opt('rate', 1));
fs.mkdirSync(out, { recursive: true });

const c = await launch({ port: cdpPort, w, h, gl: FLAGS });
const run = (js) => c.ev(`(async () => { ${js.includes('return') ? js : `return (${js})`} })()`);
try {
  await c.viewport(w, h, 1);
  await c.goto(`http://127.0.0.1:${port}/play/eternal-wars?debug`);
  await c.waitFor('!!window.__eternalwars', 120000);
  if (!flag('title')) {
    await run('__eternalwars.ctx.run.toHall && __eternalwars.ctx.run.toHall(), 1');
    await c.sleep(1500);
  }
  await c.send('Animation.enable');
  for (const clip of clips) {
    if (clip.setup) await run(clip.setup).catch((e) => console.log('setup failed', clip.name, e.message));
    await c.sleep(clip.settle ?? 600);
    const dir = path.join(out, clip.name);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const frames = [];
    const recMs = clip.rec ?? 1200;
    const onFrame = (m) => {
      if (m.method !== 'Page.screencastFrame') return;
      frames.push({ t: performance.now(), data: m.params.data });
      c.send('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
    };
    if (!listening) {
      c.on((m) => sink(m));
      listening = true;
    }
    sink = onFrame;
    await c.send('Animation.setPlaybackRate', { playbackRate: rate });
    await c.send('Page.startScreencast', { format: 'jpeg', quality: 72, everyNthFrame: 1 });
    await c.sleep(150); // the screencast's first frames
    const t0 = performance.now();
    await run(clip.eval).catch((e) => console.log('eval failed', clip.name, e.message));
    await c.sleep(Math.max(0, recMs - (performance.now() - t0)));
    await c.send('Page.stopScreencast');
    sink = () => {};
    await c.send('Animation.setPlaybackRate', { playbackRate: 1 });
    const kept = frames.filter((f) => f.t >= t0 - 40);
    const every = Math.max(1, clip.every ?? 1);
    const list = [];
    kept.forEach((f, i) => {
      if (i % every) return;
      const ms = Math.round((f.t - t0) * rate);
      const file = path.join(dir, `${String(list.length).padStart(4, '0')}_${ms}ms.jpg`);
      fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
      list.push(file);
    });
    console.log(`${clip.name}: ${kept.length} frames (${list.length} kept) over ${recMs} ms real`);
    try {
      execFileSync('python', [path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), 'motion-sheet.py'), dir, `${dir}.jpg`, String(clip.cols ?? 6), JSON.stringify(clip.crop || null)], { stdio: 'inherit' });
    } catch (e) {
      console.log('sheet failed', e.message);
    }
  }
  console.log(c.logs.length ? `console: ${c.logs.join('\n')}` : 'console errors: none');
} finally {
  c.close();
}
