// Frame strip of one walker seen from a fixed side camera, the crowd stepped by exact time steps (a planted foot must not move on screen).
//   node crowd-strip.mjs --base http://127.0.0.1:5814 [--crowdbase ...] --out dir [--frames 8] [--step 0.1] [--gpu] [--tier medium]
import { fileURLToPath } from 'node:url';
import nodePath from 'node:path';
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
import fs from 'node:fs';
import path from 'node:path';
const repo = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '../../../..').replace(/\\/g, '/');
const { GPU_FLAGS, SOFT_FLAGS, launch } = await import(`file:///${repo}/scripts/perf/cdp.mjs`);
const { withBenchLock } = await import(`file:///${repo}/scripts/perf/lock.mjs`);
const base = args.base || 'http://127.0.0.1:5814';
const out = String(args.out || 'strip');
const N = +(args.frames || 8);
const STEP = +(args.step || 0.1);
const W = 960;
const H = 540;
fs.mkdirSync(out, { recursive: true });
async function run() {
  const c = await launch({ port: +(args.port || 9814), w: W, h: H, gl: args.gpu ? GPU_FLAGS : SOFT_FLAGS });
  try {
    await c.viewport(W, H, 1, false);
    const q = args.crowdbase ? `&tccrowdbase=${encodeURIComponent(args.crowdbase)}` : '';
    await c.goto(`${base}/play/tiffin-centre?tcdebug=1${q}`);
    await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Start tutorial/.test(b.textContent))", 180000);
    await c.ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === '${args.tier || 'medium'}')?.click(); true`);
    await c.sleep(300);
    await c.ev("[...document.querySelectorAll('button')].filter((b) => /Start tutorial/.test(b.textContent)).pop().click(); true");
    await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug)', 300000);
    await c.waitFor("window.__tiffin.scene.debug.street.crowd.state === 'ready'", 120000);
    // freeze the crowd (it moves only when we step it), pick a walker on the near footpath, put a camera beside its path
    const info = await c.ev(`(() => {
      const sc = window.__tiffin.scene; const g = sc.debug.gfx; g.holdAdaptation(1e9); try { sc.debug.governor.hold(1e9); } catch {} g.setScale(1);
      sc.debug.setHour(${+(args.hour || 11)});
      document.querySelectorAll('.tc > *:not(canvas)').forEach((e) => { e.style.visibility = 'hidden'; });
      const cr = sc.debug.street.crowd; const orig = cr.update;
      window.__stepDt = 0; cr.update = (dt, t, env) => { const d = window.__stepDt; window.__stepDt = 0; return orig(d, t, env); };
      const ag = cr.sim.agents;
      let best = null; for (const a of ag) if (a.on && a.state === 'walk' && a.path === 'near' && a.leader < 0 && a.group < 0 && Math.abs(a.x) < 9 && (!best || Math.abs(a.x) < Math.abs(best.x))) best = a;
      if (!best || ${!!args.place}) {
        // put a walker on the near footpath, in front of the stall, walking +x (deterministic subject for the proof)
        best = ag.find((a) => a.leader < 0 && a.group < 0 && a.state === 'walk') || ag[0];
        best.on = true; best.path = 'near'; best.x = ${+(args.px || -3)}; best.z = -5.45; best.zPref = -5.45; best.dodge = 0; best.dir = 1; best.yaw = Math.PI / 2; best.timer = 1e9; best.v = best.vCruise;
        if (${args.avatar !== undefined ? +args.avatar : -1} >= 0) best.avatar = ${args.avatar !== undefined ? +args.avatar : 0};
        for (const o of ag) if (o !== best && o.path === 'near' && Math.abs(o.x - best.x) < 8) o.on = false;
      }
      window.__w = best;
      // the camera: 3.6 m off the path on the road side, knee height, looking square at the path, fixed
      const cam = g.camera; for (const ch of cam.children) ch.visible = false; const D = ${+(args.dist || 2.6)}; const ox = best.x + best.dir * ${+(args.lead || 0.9)}; const oz = best.z - D;
      const orender = g.render.bind(g);
      g.render = (dt) => { for (const ch of cam.children) ch.visible = false; cam.position.set(ox, ${+(args.camy || 0.7)}, oz); cam.lookAt(ox, ${+(args.camy || 0.7)} - 0.15, best.z); cam.updateMatrixWorld(); return orender(dt); };
      return { id: best.id, x: best.x, z: best.z, dir: best.dir, v: best.v, avatar: best.avatar, debug: cr.debug ? cr.debug() : null };
    })()`);
    await c.sleep(1500);
    const camInfo = await c.ev(`(() => { const cam = window.__tiffin.scene.debug.gfx.camera; cam.updateMatrixWorld(); return { P: Array.from(cam.projectionMatrix.elements), V: Array.from(cam.matrixWorldInverse.elements) }; })()`);
    const rows = [];
    for (let k = 0; k < N; k++) {
      const st = await c.ev(`(() => { const a = window.__w; const f = window.__tiffin.scene.debug.street.crowd.solesOf(a.id); return { x: +a.x.toFixed(4), z: +a.z.toFixed(4), v: +a.v.toFixed(3), clip: a.anim.a, phase: +a.anim.pa.toFixed(4), state: a.state, soles: f }; })()`);
      rows.push(st);
      await c.sleep(700);
      await c.shot(path.join(out, `f${k}.png`), { jpeg: false });
      await c.ev(`window.__stepDt = ${STEP}; true`);
      await c.sleep(700);
    }
    // slide of the planted sole vertices between consecutive steps (world metres): a vertex within 1 cm of the ground in both steps
    const slides = [];
    for (let k = 1; k < rows.length; k++) {
      for (const side of ['left', 'right']) {
        const A = new Map(rows[k - 1].soles[side].map((r) => [r[0], r]));
        const lo = Math.min(...rows[k].soles[side].map((r) => r[2]), ...rows[k - 1].soles[side].map((r) => r[2]));
        const d = [];
        for (const r of rows[k].soles[side]) {
          const p = A.get(r[0]);
          if (!p || r[2] > lo + 0.01 || p[2] > lo + 0.01) continue;
          d.push(Math.hypot(r[1] - p[1], r[3] - p[3]));
        }
        if (d.length >= 3) slides.push({ step: k, side, n: d.length, slideCm: +((d.reduce((a, b) => a + b, 0) / d.length) * 100).toFixed(2), bodyCm: +(Math.hypot(rows[k].x - rows[k - 1].x, rows[k].z - rows[k - 1].z) * 100).toFixed(1) });
      }
    }
    // the same with each foot's sole centroid (what the eye reads as "the foot"), per step: displacement and height
    const cents = [];
    for (let k = 0; k < rows.length; k++) {
      const c = {};
      for (const side of ['left', 'right']) {
        const L = rows[k].soles[side];
        const m = [1, 2, 3].map((j) => L.reduce((a, r) => a + r[j], 0) / Math.max(1, L.length));
        c[side] = m;
      }
      cents.push(c);
    }
    const centroidSteps = [];
    for (let k = 1; k < rows.length; k++) {
      const o = { step: k };
      for (const side of ['left', 'right']) {
        const a = cents[k - 1][side];
        const b = cents[k][side];
        o[side] = { moveCm: +(Math.hypot(b[0] - a[0], b[2] - a[2]) * 100).toFixed(2), yCm: +(b[1] * 100).toFixed(1) };
      }
      o.bodyCm = +(Math.hypot(rows[k].x - rows[k - 1].x, rows[k].z - rows[k - 1].z) * 100).toFixed(1);
      centroidSteps.push(o);
    }
    for (const r of rows) delete r.soles;
    // screen position (pixels) of each foot centroid with the fixed camera
    const proj = (p) => {
      const m = (M, v) => [0, 1, 2, 3].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r] * v[3]);
      const c = m(camInfo.P, m(camInfo.V, [p[0], p[1], p[2], 1]));
      return [((c[0] / c[3]) * 0.5 + 0.5) * W, (1 - ((c[1] / c[3]) * 0.5 + 0.5)) * H];
    };
    const screen = cents.map((c) => ({ left: proj(c.left), right: proj(c.right), ly: c.left[1], ry: c.right[1] }));
    return { info, rows, slides, centroidSteps, screen };
  } finally {
    c.close();
  }
}
const res = args.gpu ? await withBenchLock(run, { maxWaitMs: 60 * 60 * 1000 }) : await run();
console.log(JSON.stringify(res, null, 1));
process.exit(0);
