#!/usr/bin/env node
// Browser QA of the people assets in three.js 0.187 (the game's loader path): GLTFLoader + SkeletonUtils.clone + one AnimationMixer
// per avatar playing the clips of the separate libraries, rendered by headless Chrome (real GPU). The test page is generated into
// output/playwright/people-qa/ (git-ignored) and must be served by a vite dev server started FROM THIS WORKTREE (PowerShell):
//   npx vite --port 5811 --strictPort
//   node scripts/people/qa-browser.mjs [--mode rows|lineup|strip|hands] [--tier hi|lo] [--ids a,b] [--out dir] [--port 5811] [--cdp 9811]
//     rows    every avatar side by side, posed at --shots clip:t pairs, --views front,side   (+ the numeric checks below)
//     lineup  contact sheet: every avatar alone in its cell, front + 3/4 view, --clip idle --t 1
//     strip   one avatar (--ids x), one cell per --shots clip:t, --views front
//     hands   hands.glb posed like --ids (default cook-tee, the same source) playing --clip at --t: first-person, front, the body
// The pelvis of avatars whose hip differs from the library rig is scaled by avatar.hip / manifest.rig.hip[sex] after the mixer
// update, as the runtime does (children). Checks (rows): textures on, no unbound tracks, skinned bounds sane (no exploded vertices),
// lowest point on y = 0, faces +Z. Exit 1 on a failed check.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, GPU_FLAGS } from '../perf/cdp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const PORT = +arg('--port', 5811), CDP = +arg('--cdp', 9811), TIER = arg('--tier', 'hi'), MODE = arg('--mode', 'rows');
const OUT = path.resolve(ROOT, arg('--out', 'output/playwright/people-qa/shots'));
const IDS = arg('--ids', '');
const SHOTS = arg('--shots', 'walk:0.0,walk:0.3,walk:0.6,idle:1.0,talk:2.0,wave:1.2,nod:1.0,drink:1.5,turn_l90:1.2,work_table:2.0,look_around:2.0,wait:2.0,turn_r90:1.2')
  .split(',').map((s) => { const [clip, t] = s.split(':'); return { clip, t: +t }; });
const VIEWS = arg('--views', 'front,side').split(',');
const PREFIX = arg('--prefix', `qa-${TIER}`);

const PAGE = path.join(ROOT, 'output', 'playwright', 'people-qa');
fs.mkdirSync(PAGE, { recursive: true });
fs.writeFileSync(path.join(PAGE, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><title>people qa</title>
<style>html,body{margin:0;background:#9ab;overflow:hidden}canvas{display:block}#lbl{position:fixed;left:8px;top:6px;font:14px monospace;color:#012}
.cell{position:fixed;font:12px monospace;color:#012;background:#fff8;padding:1px 4px}</style></head>
<body><div id="lbl"></div><div id="cells"></div><script type="module" src="./main.js"></script></body></html>`);
fs.writeFileSync(path.join(PAGE, 'main.js'), `
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
const P = new URLSearchParams(location.search), tier = P.get('tier') || 'hi', base = '/models/tiffin/';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.shadowMap.enabled = true; renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9aabbb);
scene.add(new THREE.HemisphereLight(0xffffff, 0x665544, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(...(P.get('rake') ? [6, 2, 1] : [2, 5, 4])); sun.castShadow = true;
sun.shadow.camera.left = -7; sun.shadow.camera.right = 7; sun.shadow.camera.top = 4; sun.shadow.camera.bottom = -1; scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 10), new THREE.MeshStandardMaterial({ color: 0xb8a88a }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const grid = new THREE.GridHelper(20, 40, 0x445566, 0x778899); grid.position.y = 0.002; scene.add(grid);
const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-3.2, 0.02, 0), 1, 0xcc2222, 0.2, 0.1); scene.add(arrow);
const cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.05, 50);
const loader = new GLTFLoader();
const man = await (await fetch(base + 'people/manifest.json')).json();
const libs = {};
for (const [lib, bySex] of Object.entries(man.libs)) for (const [sex, file] of Object.entries(bySex)) {
  const g = await loader.loadAsync(base + file); libs[sex] = libs[sex] || {};
  for (const c of g.animations) libs[sex][c.name] = c;
}
const people = [];
const avs = man.avatars.filter((a) => !P.get('ids') || P.get('ids').split(',').includes(a.id));
let x = -(avs.length - 1) * 0.6;
for (const av of avs) {
  const g = await loader.loadAsync(base + av.files[tier]);
  const root = clone(g.scene); root.position.x = x; x += 1.2;
  root.traverse((o) => { if (o.isMesh) { o.castShadow = P.get('shadow') !== '0'; o.frustumCulled = false;
    if (P.get('nflip')) [].concat(o.material).forEach((m) => m.normalScale && (m.normalScale.y = -1));
    if (P.get('nflat')) [].concat(o.material).forEach((m) => { m.normalMap = null; m.needsUpdate = true; });
    if (P.get('normals')) o.material = new THREE.MeshNormalMaterial(); if (P.get('uv')) o.material = new THREE.MeshBasicMaterial({ map: o.material.map }); } });
  scene.add(root);
  people.push({ av, root, home: root.position.x, mixer: new THREE.AnimationMixer(root), mesh: root.getObjectByProperty('isSkinnedMesh', true),
    pelvis: root.getObjectByName('Bip01_Pelvis') });
}
let hands = null;
if (P.get('hands')) { const g = await loader.loadAsync(base + man.hands); hands = g.scene; scene.add(hands); hands.visible = false; }
const unbound = [];
const origWarn = console.warn;
console.warn = (...a) => { if (String(a[0]).includes('No target node')) unbound.push(String(a[0]).slice(0, 160)); origWarn(...a); };
function posePerson(p, clip, t) {
  const c = libs[p.av.sex][clip];
  if (!c) return null;
  p.mixer.stopAllAction();
  p.mixer.clipAction(c).reset().play();
  p.mixer.setTime(Math.min(t, c.duration));
  const k = p.av.hip / man.rig.hip[p.av.sex];          // what the runtime does for avatars whose hip differs from the library rig
  if (Math.abs(k - 1) > 0.02) p.pelvis.position.multiplyScalar(k);
  const jaw = +(P.get('jaw') || 0);                    // face-bone check: open the jaw like the runtime's speech would
  if (jaw) p.root.getObjectByName('Bip01_MJaw').rotateZ(jaw);
  p.root.updateMatrixWorld(true);
  return c;
}
function measure(p, c) {
  const box = new THREE.Box3().setFromObject(p.root, true);
  const s = box.getSize(new THREE.Vector3());
  const w = (n) => p.root.getObjectByName(n).getWorldPosition(new THREE.Vector3());
  const nose = w('Bip01_MNose'), head = w('Bip01_Head'), lt = w('Bip01_L_Toe0'), rt = w('Bip01_R_Toe0');
  return { id: p.av.id, sex: p.av.sex, dur: +c.duration.toFixed(3), size: s.toArray().map((v) => +v.toFixed(3)),
    minY: +box.min.y.toFixed(3), faceZ: +(nose.z - head.z).toFixed(3), toesY: [+lt.y.toFixed(3), +rt.y.toFixed(3)] };
}
function frame(view, span, h = 1.8) {
  const dist = Math.max(span, h) / (2 * Math.tan(THREE.MathUtils.degToRad(15))) * 0.62 + 1.6;
  if (view === 'side') { cam.position.set(dist, h * 0.6, 0.6); cam.lookAt(0, h * 0.52, 0); }
  else if (view === 'q3') { cam.position.set(dist * 0.62, h * 0.62, dist * 0.78); cam.lookAt(0, h * 0.52, 0); }
  else if (view === 'face') { cam.position.set(0, 1.62, 3.2); cam.lookAt(0, 1.55, 0); }
  else if (view === 'back') { cam.position.set(0, h * 0.6, -dist); cam.lookAt(0, h * 0.52, 0); }
  else { cam.position.set(0, h * 0.62, dist); cam.lookAt(0, h * 0.5, 0); }
}
window.pose = (clip, t, view) => {
  const out = [];
  renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
  for (const p of people) { p.root.visible = true; p.root.position.x = p.home; const c = posePerson(p, clip, t); out.push(c ? measure(p, c) : { id: p.av.id, missing: true }); }
  cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
  frame(view, Math.max(2.6, people.length * 1.2));
  document.getElementById('lbl').textContent = clip + ' t=' + t + ' ' + view + ' ' + tier;
  renderer.render(scene, cam);
  return out;
};
function cells(list, cols, cw, ch, draw) {
  const rows = Math.ceil(list.length / cols);
  renderer.setSize(cols * cw, rows * ch);
  renderer.setScissorTest(true);
  const labels = document.getElementById('cells'); labels.innerHTML = '';
  list.forEach((item, i) => {
    const cx = (i % cols) * cw, cy = Math.floor(i / cols) * ch;
    renderer.setViewport(cx, rows * ch - cy - ch, cw, ch); renderer.setScissor(cx, rows * ch - cy - ch, cw, ch);
    cam.aspect = cw / ch; cam.updateProjectionMatrix();
    const label = draw(item);
    renderer.render(scene, cam);
    const d = document.createElement('div'); d.className = 'cell'; d.style.left = cx + 3 + 'px'; d.style.top = cy + 3 + 'px'; d.textContent = label; labels.appendChild(d);
  });
  document.getElementById('lbl').textContent = '';
  return { w: cols * cw, h: rows * ch };
}
window.lineup = (clip, t, cols, cw, ch, views) => {
  arrow.visible = false;
  const list = [];
  for (const p of people) for (const v of views) list.push({ p, v });
  return cells(list, cols, cw, ch, ({ p, v }) => {
    for (const q of people) q.root.visible = q === p;
    p.root.position.x = 0; posePerson(p, clip, t);
    if (v === 'head') {
      const hd = p.root.getObjectByName('Bip01_Head').getWorldPosition(new THREE.Vector3());
      cam.position.set(hd.x + 0.12, hd.y + 0.1, hd.z + 0.75); cam.lookAt(hd.x, hd.y + 0.08, hd.z);
    } else frame(v, 0, 1.85);
    return p.av.id + (v === 'front' ? '' : ' ' + v) + (p.av.skin === 'recoloured' ? ' *' : '');
  });
};
window.strip = (id, shots, view, cols, cw, ch) => {
  const p = people.find((q) => q.av.id === id);
  for (const q of people) q.root.visible = q === p;
  p.root.position.x = 0;
  return cells(shots, cols, cw, ch, ({ clip, t }) => { posePerson(p, clip, t); frame(view, 0, 1.85); return clip + ' ' + t + 's'; });
};
window.handsView = (cw, ch, clip, t) => {
  // pose the hands like a full avatar of the same source playing a clip: the root bones (UpperArm) take the avatar bone's world
  // transform, the rest copy the local rotations (same bone lengths); then look from the avatar's eyes
  const p = people[0];
  posePerson(p, clip, t); p.root.position.x = 0; p.root.updateMatrixWorld(true);
  hands.updateMatrixWorld(true);
  const m = new THREE.Matrix4();
  hands.traverse((b) => {
    if (!b.isBone) return;
    const src = p.root.getObjectByName(b.name);
    if (!src) return;
    if (!b.parent.isBone) { m.copy(b.parent.matrixWorld).invert().multiply(src.matrixWorld); m.decompose(b.position, b.quaternion, b.scale); }
    else b.quaternion.copy(src.quaternion);
  });
  hands.updateMatrixWorld(true);
  const eye = p.root.getObjectByName('Bip01_Head').getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.08, 0.08));
  const views = [['first-person', eye, eye.clone().add(new THREE.Vector3(0, -0.75, 0.42)), false], ['front', new THREE.Vector3(0, 1.4, 2.0), new THREE.Vector3(0, 1.1, 0.2), false],
    ['with body', new THREE.Vector3(0.9, 1.6, 1.6), new THREE.Vector3(0, 1.1, 0.2), true]];
  arrow.visible = false;
  return cells(views, 3, cw, ch, ([name, pos, at, body]) => { p.root.visible = body; hands.visible = !body; cam.position.copy(pos); cam.lookAt(at); return 'hands ' + name + ' (' + clip + ' ' + t + 's)'; });
};
window.__qa = { ready: true, unbound, tex: people.map((p) => ({ id: p.av.id, maps: [].concat(p.mesh.material).map((m) => !!m.map && !!m.map.image) })),
  clips: Object.fromEntries(Object.entries(libs).map(([s, l]) => [s, Object.keys(l)])) };
`);

// a previous run's Chrome may still be shutting down: wait (up to 15 s) for the debug port to be free
for (let i = 0; i < 60; i++) {
  try { await fetch(`http://127.0.0.1:${CDP}/json/version`, { signal: AbortSignal.timeout(500) }); } catch { break; }
  await new Promise((r) => setTimeout(r, 250));
}
const W = MODE === 'rows' ? 1200 : 2000, H = MODE === 'rows' ? 700 : 1400;
const c = await launch({ port: CDP, w: W, h: H, gl: GPU_FLAGS });
const report = { tier: TIER, mode: MODE, poses: [], errors: [] };
const fail = (m) => report.errors.push(m);
try {
  await c.viewport(W, H, 1);
  const q = `tier=${TIER}${arg('--debug', '') ? arg('--debug').split(',').map((k) => '&' + k + '=1').join('') : ''}${arg('--shadow', '') ? '&shadow=' + arg('--shadow') : ''}${arg('--jaw', '') ? '&jaw=' + arg('--jaw') : ''}${MODE === 'hands' ? '&hands=1&ids=' + (IDS || 'cook-tee') : IDS ? '&ids=' + IDS : ''}`;
  await c.goto(`http://localhost:${PORT}/output/playwright/people-qa/index.html?${q}`);
  await c.waitFor('window.__qa && window.__qa.ready', 120000);
  report.qa = await c.ev('window.__qa');
  fs.mkdirSync(OUT, { recursive: true });
  const shotTo = async (name, size) => {
    if (size) { await c.viewport(size.w, size.h, 1); await c.sleep(150); }
    const file = path.join(OUT, name);
    await c.shot(file, { quality: 82 });
    return path.relative(ROOT, file).replaceAll('\\', '/');
  };
  if (MODE === 'rows') {
    for (const s of SHOTS) for (const v of VIEWS) {
      const r = await c.ev(`window.pose(${JSON.stringify(s.clip)}, ${s.t}, ${JSON.stringify(v)})`);
      await c.sleep(100);
      report.poses.push({ ...s, view: v, file: await shotTo(`${PREFIX}-${s.clip}-${String(s.t).replace('.', '_')}-${v}.jpg`), people: r });
    }
    for (const t of report.qa.tex) if (!t.maps.every(Boolean)) fail(`${t.id}: material without colour map`);
    if (report.qa.unbound.length) fail(`unbound tracks: ${report.qa.unbound.slice(0, 3).join(' | ')}`);
    for (const p of report.poses) for (const x of p.people) {
      if (x.missing) { fail(`${x.id}: clip ${p.clip} missing`); continue; }
      if (x.size[1] < 0.9 || x.size[1] > 2.3 || x.size[0] > 2.0 || x.size[2] > 2.0) fail(`${x.id} ${p.clip}@${p.t}: skinned bounds ${x.size} (exploded?)`);
      if (x.minY < -0.08 || x.minY > 0.15) fail(`${x.id} ${p.clip}@${p.t}: lowest point ${x.minY} (feet off the ground?)`);
      if (!/^(turn|look_around)/.test(p.clip) && x.faceZ < 0.03) fail(`${x.id} ${p.clip}@${p.t}: not facing +Z (${x.faceZ})`);
    }
  } else if (MODE === 'lineup') {
    const cols = +arg('--cols', 10), cw = +arg('--cw', 190), ch = +arg('--ch', 300);
    const views = arg('--views', 'front,q3').split(',');
    const size = await c.ev(`window.lineup(${JSON.stringify(arg('--clip', 'idle'))}, ${+arg('--t', 1)}, ${cols}, ${cw}, ${ch}, ${JSON.stringify(views)})`);
    report.file = await shotTo(`${PREFIX}-lineup.jpg`, size);
  } else if (MODE === 'strip') {
    const cols = +arg('--cols', 6), cw = +arg('--cw', 260), ch = +arg('--ch', 340);
    const size = await c.ev(`window.strip(${JSON.stringify(IDS.split(',')[0])}, ${JSON.stringify(SHOTS)}, ${JSON.stringify(VIEWS[0])}, ${cols}, ${cw}, ${ch})`);
    report.file = await shotTo(`${PREFIX}-strip-${IDS.split(',')[0]}.jpg`, size);
  } else if (MODE === 'hands') {
    const size = await c.ev(`window.handsView(500, 400, ${JSON.stringify(arg('--clip', 'work_table'))}, ${+arg('--t', 2)})`);
    report.file = await shotTo(`${PREFIX}-hands.jpg`, size);
  }
} finally {
  report.logs = c.logs;
  c.close();
}
for (const l of report.logs) if (/error|exception/i.test(l)) fail(l);
fs.writeFileSync(path.join(OUT, `${PREFIX}-${MODE}.json`), JSON.stringify(report, null, 1));
if (MODE === 'rows') {
  console.log(JSON.stringify({ clips: Object.fromEntries(Object.entries(report.qa.clips).map(([k, v]) => [k, v.length])), unbound: report.qa.unbound.length }));
  for (const p of report.poses.filter((x) => x.view === VIEWS[0])) console.log(p.clip, p.t, p.people.map((q) => `${q.id}:h${q.size?.[1]} minY${q.minY} face${q.faceZ}`).join('  '));
} else console.log(report.file);
console.log(report.errors.length ? 'FAIL\n' + report.errors.join('\n') : `browser QA (${MODE}) passed`);
process.exit(report.errors.length ? 1 : 0);
