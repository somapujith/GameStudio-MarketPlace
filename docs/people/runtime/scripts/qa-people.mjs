// Proof shots of the real people (Tiffin Centre, practice level 1, real GPU, takes the bench lock):
//   node qa-people.mjs --base http://127.0.0.1:5813 --out <dir> [--tier medium] [--only stall,strips,inspector] [--soft --no-lock]
// stall-*: the cook's own view at 09:00 / 13:00 / 19:30 and in the rain with the customers the game brings;
// strip-*: six frames each, staged with sync.peopleDebug (outside the game state), fixed side cameras, fixed time steps:
//   walk-in (feet planted), eat (hand plate -> mouth), pay (note over the counter), leave-happy (wave, walk off), leave-angry, family;
// inspector-*: the game's own inspector event forced on, his walk-in and the verdict.
import fs from 'node:fs';
import path from 'node:path';
import { GPU_FLAGS, SOFT_FLAGS, launch } from 'file:///A:/Coding/Projects/GameHub-wt/people-runtime/scripts/perf/cdp.mjs';
import { withBenchLock } from 'file:///A:/Coding/Projects/GameHub-wt/people-runtime/scripts/perf/lock.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const base = args.base || 'http://127.0.0.1:5813';
const out = String(args.out || 'qa-people');
const tier = args.tier && args.tier !== true ? String(args.tier) : 'medium';
const only = String(args.only || 'stall,strips,inspector').split(',');
const W = +(args.w || 1280);
const H = +(args.h || 720);
const query = args.query && args.query !== true ? `&${args.query}` : '';
fs.mkdirSync(out, { recursive: true });

const save = (name, dataUrl) => {
  const f = path.join(out, `${name}.jpg`);
  fs.writeFileSync(f, Buffer.from(dataUrl.split(',')[1], 'base64'));
  return f;
};

async function run() {
  const c = await launch({ port: +(args.port || 9813), w: W, h: H, gl: args.soft ? SOFT_FLAGS : GPU_FLAGS });
  const files = [];
  try {
    await c.viewport(W, H, 1, false);
    await c.send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('jalebi.tutorial.v1.tiffin-centre', '1'); } catch {}" });
    await c.goto(`${base}/play/tiffin-centre?tcdebug=1${query}`);
    await c.waitFor("!!document.querySelector('.tc-menu-lvl__btn')", 120000);
    await c.ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === '${tier}')?.click(); true`);
    await c.sleep(300);
    await c.ev("document.querySelector('.tc-menu-lvl__btn').click(); true");
    await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 30000);
    await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
    await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug)', 240000);
    await c.sleep(3000);
    await c.ev(`(() => {
      const sc = window.__tiffin.scene; const g = sc.debug.gfx;
      g.holdAdaptation(1e9); try { sc.debug.governor.hold(1e9); } catch {}
      g.setScale(1);
      document.querySelectorAll('.tc > *:not(canvas)').forEach((e) => { e.style.visibility = 'hidden'; });
      window.__qaEvents = [];
      const orig = sc.setState.bind(sc);
      sc.setState = (s, t) => orig(s && window.__qaEvents.length ? { ...s, events: [...(s.events || []).filter((e) => !window.__qaEvents.includes(e.id)), ...window.__qaEvents.map((id) => ({ id, until: 1e9 }))] } : s, t);
      return true;
    })()`);
    const real = await c.ev('!!window.__tiffin.scene.debug.sync.peopleDebug');
    console.log('real people:', real);
    const shot = async (name) => {
      const f = path.join(out, `${name}.jpg`);
      await c.shot(f, { quality: 74 });
      files.push(f);
    };
    // ---- the stall at several hours, and in the rain, with whoever the game brings
    if (only.includes('stall')) {
      for (const [name, hour, rain] of [['stall-h9', 9, false], ['stall-h13', 13, false], ['stall-h19_5', 19.5, false], ['stall-rain13', 13, true]]) {
        await c.ev(`window.__qaEvents = ${rain ? "['rain']" : '[]'}; window.__tiffin.scene.debug.setHour(${hour}); true`);
        const t0 = Date.now();
        while (Date.now() - t0 < 45000) {
          const n = await c.ev("[...window.__tiffin.scene.debug.sync.actors.customers.values()].filter((e) => e.phase === 'stand').length");
          if (n >= 2) break;
          await c.sleep(1000);
        }
        await c.sleep(rain ? 4000 : 1500);
        await shot(name);
      }
      await c.ev("window.__qaEvents = []; window.__tiffin.scene.debug.setHour(10.5); true");
    }
    // ---- the inspector: the game's own event, forced on
    if (only.includes('inspector') && real) {
      await c.ev("window.__qaEvents = ['inspector']; true");
      await c.sleep(1200);
      await shot('inspector-walk');
      await c.sleep(4500);
      await shot('inspector-stand');
      await c.ev("window.__tiffin.scene.handleEvents([{ type: 'inspector', pass: false, fine: 40 }]); true");
      await c.sleep(900);
      await shot('inspector-fail');
      await c.ev("window.__qaEvents = []; true");
      await c.sleep(2500);
    }
    // ---- staged strips
    if (only.includes('strips') && real) {
      const r = await c.ev(`(async () => {
        const sc = window.__tiffin.scene; const d = sc.debug; const sync = d.sync; const P = sync.peopleDebug; const cam = d.camera; const gfx = d.gfx;
        const T = cam.position.constructor; // Vector3
        sc.stop();
        d.rig.update = () => {};
        d.setHour(10.5);
        sync.actors.customers.forEach((e) => { e.holder.visible = false; e.plates.visible = false; });
        const hideGame = () => sync.actors.customers.forEach((e) => { e.holder.visible = false; e.plates.visible = false; });
        const L = P.layout;
        const scene3 = gfx.scene;
        const G = sync.peopleDebug.root.constructor; // Group
        const group = new G(); group.name = 'qa-stage'; scene3.add(group);
        let t = 0;
        const frame = (n, dt, each) => { for (let i = 0; i < n; i++) { t += dt; each && each(dt, t); d.step(dt); hideGame(); } };
        const grab = () => gfx.renderer.domElement.toDataURL('image/jpeg', 0.9);
        const strip = async (urls, cols = 3) => {
          const imgs = await Promise.all(urls.map((u) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = u; })));
          const w = imgs[0].width, h = imgs[0].height, tw = 640, th = Math.round((tw * h) / w);
          const rows = Math.ceil(imgs.length / cols);
          const cv = document.createElement('canvas'); cv.width = tw * cols; cv.height = th * rows;
          const g = cv.getContext('2d');
          imgs.forEach((im, i) => g.drawImage(im, (i % cols) * tw, Math.floor(i / cols) * th, tw, th));
          return cv.toDataURL('image/jpeg', 0.74);
        };
        const look = (px, py, pz, tx, ty, tz, fov = 45) => { cam.position.set(px, py, pz); cam.fov = fov; cam.updateProjectionMatrix(); cam.lookAt(tx, ty, tz); cam.updateMatrixWorld(); };
        const res = {};
        const sx = L.spotX(2); const sz = L.spotZ;
        const holderOf = (a) => { const h = new G(); h.add(a.group); group.add(h); return h; };
        // 1. walk-in: from the street to the spot, the walk clip matched to the ground speed
        {
          const a = P.createActor({ kind: 'student', seed: 11 }); const h = holderOf(a);
          a.setPlaces({ self: { x: sx + 2.8, z: sz - 2.6, yaw: Math.atan2(-2.8, 2.6) }, spot: { x: sx, z: sz + 0.4 }, exit: { x: sx + 7.5, z: sz - 3.4 } });
          a.setMood('waiting'); a.setPhase('arrive'); a.setPatience(1);
          // foot sliding: the horizontal speed of a foot while it is down (its toe within 6 cm of the ground), every frame of the walk
          const pp = a.people[0]; const feet = ['Bip01_L_Toe0', 'Bip01_R_Toe0'].map((n) => ({ b: pp.bone(n), prev: null }));
          const slide = []; const speeds = [];
          const drive = (dt, tt) => {
            a.lookAt(new T(0, 1.55, 0)); a.update(dt, tt); h.position.set(a.pose.x, 0, a.pose.z); h.rotation.y = a.pose.yaw;
            h.updateMatrixWorld(true);
            for (const f of feet) {
              const w = f.b.getWorldPosition(new T());
              if (f.prev && w.y < 0.06 && f.prev.y < 0.06) slide.push(Math.hypot(w.x - f.prev.x, w.z - f.prev.z) / dt);
              f.prev = w;
            }
            speeds.push(pp.speed);
          };
          t = 0;
          look(sx + 3.6, 1.05, sz + 1.6, sx + 1.2, 0.75, sz - 1.2, 40);
          const urls = [];
          const toes = [];
          for (const at of [0.8, 1.4, 2.0, 2.6, 3.2, 3.8]) { frame(Math.round((at - t) * 60), 1 / 60, drive); urls.push(grab()); }
          res.walk = await strip(urls); res.walkDur = t;
          slide.sort((x, y) => x - y);
          res.footSlide = { samples: slide.length, median: +(slide[slide.length >> 1] || 0).toFixed(3), p90: +(slide[Math.floor(slide.length * 0.9)] || 0).toFixed(3), maxBodySpeed: +Math.max(...speeds).toFixed(2) };
          // feet: the ground-contact check: toe heights while walking
          h.removeFromParent(); a.dispose();
        }
        // 2. eat: stepped up to the counter, the right hand plate -> mouth
        {
          const a = P.createActor({ kind: 'uncle', seed: 12 }); const h = holderOf(a);
          a.setPlaces({ self: { x: sx, z: sz + 0.4, yaw: 0 }, spot: { x: sx, z: sz + 0.4 }, exit: { x: sx + 7.5, z: sz - 3.4 } });
          h.position.set(sx, 0, sz + 0.4);
          const plate = P.dish('masala_dosa', 'good'); plate.scale.setScalar(0.8); plate.position.set(sx - 0.05, P.counterY(), P.PLATE_Z); group.add(plate);
          const pp = new T(sx - 0.05, P.counterY() + 0.02, P.PLATE_Z);
          a.setMood('eating'); a.setPhase('eat'); a.setServed(1, 'good', ['masala_dosa']); a.setPoints({ plate: pp }); a.lookAt(new T(0, 1.55, 0));
          t = 0; frame(60, 1 / 60, (dt, tt) => a.update(dt, tt));
          look(sx + 1.25, 1.45, sz + 1.55, sx, 1.25, sz + 0.4, 42);
          const urls = [];
          for (let i = 0; i < 6; i++) { frame(38, 1 / 60, (dt, tt) => a.update(dt, tt)); urls.push(grab()); }
          res.eat = await strip(urls);
          // 3. pay: the note held out over the counter
          a.setMood('paying'); a.setPhase('pay'); a.setPatience(0.7); a.setPoints({ pay: new T(sx - 0.12, P.counterY() + 0.24, L.counterZ + 0.04) });
          plate.visible = false;
          const urls2 = [];
          look(sx + 0.3, 1.5, -0.3, sx, 1.2, sz + 0.4, 50);
          for (let i = 0; i < 3; i++) { frame(30, 1 / 60, (dt, tt) => a.update(dt, tt)); urls2.push(grab()); }
          look(sx + 1.8, 1.3, sz + 1.0, sx, 1.15, sz + 0.5, 42);
          for (let i = 0; i < 3; i++) { frame(30, 1 / 60, (dt, tt) => a.update(dt, tt)); urls2.push(grab()); }
          res.pay = await strip(urls2);
          h.removeFromParent(); plate.removeFromParent(); a.dispose();
        }
        // 4. / 5. leave happy (a wave, then the walk off) and angry (the stomp, the frown, the steam, a brisk walk off)
        for (const kind of ['happy', 'angry']) {
          const a = P.createActor({ kind: kind === 'happy' ? 'family' : 'uncle', seed: 13 }); const h = holderOf(a);
          a.setPlaces({ self: { x: sx, z: sz + 0.4, yaw: 0 }, spot: { x: sx, z: sz + 0.4 }, exit: { x: sx + 7.5, z: sz - 3.4 } });
          h.position.set(sx, 0, sz + 0.4);
          a.setMood('waiting'); a.setPhase('wait'); a.setPatience(kind === 'angry' ? 0.05 : 0.9); a.lookAt(new T(0, 1.55, 0));
          t = 0; frame(60, 1 / 60, (dt, tt) => a.update(dt, tt));
          a.setMood(kind === 'angry' ? 'angry' : 'happy'); a.setPhase('leave', kind);
          const t0 = t;
          const drive = (dt, tt) => { a.update(dt, tt); h.position.set(a.pose.x, 0, a.pose.z); h.rotation.y = a.pose.yaw; };
          look(sx - 1.2, 1.55, sz + 2.4, sx + 1.4, 1.0, sz - 1.2, 50);
          const urls = [];
          for (const at of [0.5, 1.2, 2.0, 2.8, 3.6, 4.4]) { frame(Math.round((t0 + at - t) * 60), 1 / 60, drive); urls.push(grab()); }
          res[kind] = await strip(urls);
          h.removeFromParent(); a.dispose();
        }
        // 6. the family (with the child when the library has one) and the rider at the counter, front view
        {
          const fam = P.createActor({ kind: 'family', seed: 21 }); const h1 = holderOf(fam); h1.position.set(L.spotX(1), 0, sz);
          const rid = P.createActor({ kind: 'delivery', role: 'delivery', seed: 22, ring: false }); const h2 = holderOf(rid); h2.position.set(L.spotX(3), 0, sz);
          const un = P.createActor({ kind: 'student', seed: 23 }); const h3 = holderOf(un); h3.position.set(L.spotX(4), 0, sz);
          for (const [a, hh] of [[fam, h1], [rid, h2], [un, h3]]) { const p0 = hh.position; a.setPlaces({ self: { x: p0.x, z: sz, yaw: 0 }, spot: { x: p0.x, z: sz }, exit: { x: p0.x + 7, z: sz - 3.4 } }); a.setMood('waiting'); a.setPhase('wait'); a.setPatience(0.8); a.lookAt(new T(0, 1.55, 0)); }
          t = 0; frame(90, 1 / 60, (dt, tt) => { fam.update(dt, tt); rid.update(dt, tt); un.update(dt, tt); });
          look(0.2, 1.55, 0.2, 0.2, 1.2, sz, 62);
          const u1 = grab();
          look(L.spotX(1) + 0.4, 1.5, sz + 1.5, L.spotX(1), 1.35, sz, 38);
          const u2 = grab();
          res.family = await strip([u1, u2], 2);
          res.familyPeople = fam.people.length;
          for (const a of [fam, rid, un]) a.dispose();
        }
        // 7. phase B: another player's cook (apron in the player's colour, the tool of the work pose in the hand, carrying a plate)
        {
          const ck = P.createCook({ color: '#12908e', name: 'Ravi' }); const hc = new G(); hc.add(ck.group); group.add(hc);
          hc.position.set(0.9, 0, 0.1);
          ck.setPose('work-tawa');
          t = 0; frame(90, 1 / 60, (dt, tt) => ck.update(dt, tt));
          look(2.2, 1.7, 1.9, 0.9, 1.0, 0.0, 45);
          const u1 = grab();
          ck.setPose('idle'); ck.setHands([{ dish: 'masala_dosa', q: 'good' }, { dish: 'irani_chai', q: 'good' }]); ck.setFacing(0);
          frame(60, 1 / 60, (dt, tt) => ck.update(dt, tt));
          const u2 = grab();
          ck.setPose('walk'); ck.setFacing(1);
          frame(40, 1 / 60, (dt, tt) => { ck.update(dt, tt); hc.position.x += dt * 1.2; });
          const u3 = grab();
          res.cook = await strip([u1, u2, u3], 3);
          ck.dispose(); hc.removeFromParent();
        }
        group.removeFromParent();
        return res;
      })()`);
      for (const [k, v] of Object.entries(r)) if (typeof v === 'string' && v.startsWith('data:')) files.push(save(`strip-${k}`, v));
      console.log('walk path s', r.walkDur, 'family people', r.familyPeople, 'foot slide (m/s while down)', JSON.stringify(r.footSlide));
    }
    const errs = c.logs.filter((l) => !/GL Driver|GPU stall|ReadPixels|AudioContext|api\/(config|me)|Failed to load resource/.test(l));
    if (errs.length) console.log('page errors:', errs.slice(0, 8).join('\n'));
  } finally {
    c.close();
  }
  return files;
}

const files = args['no-lock'] ? await run() : await withBenchLock(run, { maxWaitMs: 90 * 60 * 1000 });
console.log(JSON.stringify(files));
process.exit(0);
