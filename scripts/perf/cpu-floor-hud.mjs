// Tiffin Centre HUD parity shots: the SAME shift state rendered by two builds, so a HUD change can be proven to show the same content.
//
//   node scripts/perf/cpu-floor-hud.mjs --capture save.json --base http://127.0.0.1:5816 --port 9819 [--level 12] [--seconds 25] [--soft]
//   node scripts/perf/cpu-floor-hud.mjs --shot out.png --save save.json --base http://127.0.0.1:5816 --port 9819 [--w 1536 --h 864 --dpr 1.25] [--soft]
//   node scripts/perf/cpu-floor-hud.mjs --diff a.png b.png [--out diff.png]
//
// capture: plays a busy practice shift (rain + festival forced, the queue kept full, the engine's bot acting), pauses it (the session writes its own autosave),
//          and stores that save (localStorage `jalebi.save.v1.tiffin-centre.shift`) in a file.
// shot:    puts the save back, opens the game, presses Continue (the shift resumes PAUSED, at exactly the saved state), hides the 3D canvas and the pause
//          card, waits for the HUD to settle and takes a PNG of the HUD over a flat background.
// diff:    pixel difference of two shots (sharp, already a dependency): mean absolute error, the share of pixels off by more than 8 / 32 levels.
// Layout only: SwiftShader (--soft) is fine and needs no GPU lock.
import fs from 'node:fs';
import path from 'node:path';
import { GPU_FLAGS, SOFT_FLAGS, launch } from './cdp.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const base = String(args.base || 'http://127.0.0.1:5816');
const port = +(args.port || 9819);
const W = +(args.w || 1536);
const H = +(args.h || 864);
const DPR = +(args.dpr || 1.25);
const level = +(args.level ?? 12);
const SHIFT_KEY = 'jalebi.save.v1.tiffin-centre.shift';
const PROGRESS = JSON.stringify({ best: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [String(i + 1), { stars: 3, earned: 2000 }])) });

async function open(c, preload) {
  await c.viewport(W, H, DPR, false);
  await c.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { if (!sessionStorage.getItem('cf-init')) { sessionStorage.setItem('cf-init', '1'); localStorage.setItem('jalebi.tutorial.v1.tiffin-centre', '1'); localStorage.setItem('jalebi.progress.v1.tiffin-centre', ${JSON.stringify(PROGRESS)}); localStorage.setItem('jalebi.tiffin.gfx.v1', 'lite'); ${preload ? `localStorage.setItem(${JSON.stringify(SHIFT_KEY)}, ${JSON.stringify(preload)});` : ''} } } catch {}`,
  });
  await c.goto(`${base}/play/tiffin-centre?tcdebug=1`);
}

if (args.diff) {
  const sharp = (await import('sharp')).default;
  const [a, b] = [String(args.diff), String(process.argv[process.argv.indexOf('--diff') + 2])];
  const ra = await sharp(a).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const rb = await sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (ra.info.width !== rb.info.width || ra.info.height !== rb.info.height) throw new Error('sizes differ');
  const n = ra.data.length;
  let sum = 0;
  let over8 = 0;
  let over32 = 0;
  const px = n / 3;
  const d = Buffer.alloc(n);
  for (let i = 0; i < n; i += 3) {
    const m = Math.max(Math.abs(ra.data[i] - rb.data[i]), Math.abs(ra.data[i + 1] - rb.data[i + 1]), Math.abs(ra.data[i + 2] - rb.data[i + 2]));
    sum += m;
    if (m > 8) over8++;
    if (m > 32) over32++;
    d[i] = d[i + 1] = d[i + 2] = Math.min(255, m * 4);
  }
  if (args.out) await sharp(d, { raw: { width: ra.info.width, height: ra.info.height, channels: 3 } }).jpeg({ quality: 72 }).toFile(String(args.out));
  console.log(JSON.stringify({ a, b, mae: +(sum / px).toFixed(3), over8Pct: +((over8 / px) * 100).toFixed(3), over32Pct: +((over32 / px) * 100).toFixed(3) }));
  process.exit(0);
}

const c = await launch({ port, w: W, h: H, gl: args.soft ? SOFT_FLAGS : GPU_FLAGS });
try {
  if (args.capture) {
    await open(c, null);
    await c.waitFor("!!document.querySelector('.tc-menu-lvl__btn')", 90000);
    await c.ev(`document.querySelector('[aria-describedby="tc-lvl-${level}-d"]').click(); true`);
    await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 30000);
    await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
    await c.waitFor('!!(window.__tiffin && window.__tiffin.session && window.__tiffin.session.status === "playing")', 240000);
    await c.sleep(1500);
    await c.ev(`(() => { const T = window.__tiffin; const s = T.session;
      window.__cfBusy = setInterval(() => { const st = s.state; if (!st || s.status !== 'playing') return; for (const id of ['rain', 'festival']) if (!st.events.some((e) => e.id === id)) st.events.push({ id, until: 1e9 });
        const active = st.customers.filter((x) => x.st !== 'left').length; if (active < st.cfg.spots && st.schedule.length && st.schedule[0].at > st.tick) st.schedule[0].at = st.tick; }, 1000);
      window.__cfBot = setInterval(() => { try { const st = s.state; if (st && s.status === 'playing' && T.bot) { const a = T.bot(st, s.meId); if (a) s.dispatch(a); } } catch {} }, 2500);
      return true; })()`);
    await c.sleep(+(args.seconds ?? 25) * 1000);
    const save = await c.ev(`(() => { clearInterval(window.__cfBusy); clearInterval(window.__cfBot); window.__tiffin.session.pause(); return localStorage.getItem(${JSON.stringify(SHIFT_KEY)}); })()`);
    if (!save) throw new Error('no save was written');
    fs.mkdirSync(path.dirname(path.resolve(String(args.capture))), { recursive: true });
    fs.writeFileSync(String(args.capture), save);
    const st = JSON.parse(save).state;
    console.log(JSON.stringify({ saved: String(args.capture), bytes: save.length, tick: st?.tick, customers: st?.customers?.filter((x) => x.st !== 'left').length, events: st?.events?.map((e) => e.id) }));
  } else if (args.shot) {
    const save = fs.readFileSync(String(args.save), 'utf8');
    await open(c, save);
    await c.waitFor("!!document.querySelector('.tc-menu-resume__actions .tc-menu-btn--primary')", 90000);
    await c.ev("document.querySelector('.tc-menu-resume__actions .tc-menu-btn--primary').click(); true");
    await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.session && window.__tiffin.session.status === "paused" && document.querySelector(".tc-hud"))', 240000);
    // the flat background: no 3D, no pause card, no animation that could catch a different frame
    await c.ev(`(() => { const s = document.createElement('style'); s.textContent = 'canvas { visibility: hidden !important; } .tc-menu-pause { display: none !important; } *, *::before, *::after { animation-play-state: paused !important; animation-delay: -0.25s !important; transition: none !important; caret-color: transparent !important; }'; document.head.appendChild(s); return true; })()`);
    await c.sleep(+(args.wait ?? 3) * 1000);
    const r = await c.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(path.resolve(String(args.shot))), { recursive: true });
    fs.writeFileSync(String(args.shot), Buffer.from(r.data, 'base64'));
    if (args.jpg) await c.shot(String(args.jpg));
    console.log(JSON.stringify({ shot: String(args.shot), status: await c.ev('window.__tiffin.session.status'), tick: await c.ev('window.__tiffin.session.state.tick'), errors: c.logs.filter((l) => !/GL Driver|GPU stall|ReadPixels|AudioContext|api\/(config|me)|Failed to load resource/.test(l)).slice(0, 5) }));
  }
} finally {
  c.close();
}
process.exit(0);
