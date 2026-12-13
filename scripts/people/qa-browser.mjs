#!/usr/bin/env node
// Browser QA of the people assets in three.js 0.187 (the game's loader path): GLTFLoader + SkeletonUtils.clone + AnimationMixer with
// the clips of the separate libraries, rendered by headless Chrome. The test page is generated into output/playwright/people-qa/
// (git-ignored) and must be served by a vite dev server started FROM THIS WORKTREE (PowerShell):
//   npx vite --port 5811 --strictPort
//   node scripts/people/qa-browser.mjs [--port 5811] [--cdp 9811] [--out docs/people/assets] [--tier hi|lo] [--shots walk:0.3,talk:2]
// Writes screenshots + a JSON report (skinned bounds per avatar and clip, unbound tracks, console errors). Exit 1 on a failed check.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, GPU_FLAGS } from '../perf/cdp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const PORT = +arg('--port', 5811), CDP = +arg('--cdp', 9811), TIER = arg('--tier', 'hi');
const OUT = path.resolve(ROOT, arg('--out', 'docs/people/assets'));
const SHOTS = arg('--shots', 'walk:0.0,walk:0.3,walk:0.6,idle:1.0,talk:2.0,wave:1.2,nod:1.0,drink:1.5,turn_l90:1.2,work_table:2.0,look_around:2.0,wait:2.0,turn_r90:1.2')
  .split(',').map((s) => { const [clip, t] = s.split(':'); return { clip, t: +t }; });
const VIEWS = arg('--views', 'front,side').split(',');

const PAGE = path.join(ROOT, 'output', 'playwright', 'people-qa');
fs.mkdirSync(PAGE, { recursive: true });
fs.writeFileSync(path.join(PAGE, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><title>people qa</title>
<style>html,body{margin:0;background:#9ab}canvas{display:block}#lbl{position:fixed;left:8px;top:6px;font:14px monospace;color:#012}</style></head>
<body><div id="lbl"></div><script type="module" src="./main.js"></script></body></html>`);
fs.writeFileSync(path.join(PAGE, 'main.js'), `
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
const P = new URLSearchParams(location.search), tier = P.get('tier') || 'hi', base = '/models/tiffin/';
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(1200, 700); renderer.setPixelRatio(1); renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9aabbb);
scene.add(new THREE.HemisphereLight(0xffffff, 0x665544, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(2, 5, 4); sun.castShadow = true;
sun.shadow.camera.left = -4; sun.shadow.camera.right = 4; sun.shadow.camera.top = 4; sun.shadow.camera.bottom = -1; scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 8), new THREE.MeshStandardMaterial({ color: 0xb8a88a }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const grid = new THREE.GridHelper(14, 28, 0x445566, 0x778899); grid.position.y = 0.002; scene.add(grid);
// +Z arrow: the direction every avatar must face
scene.add(new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-3.2, 0.02, 0), 1, 0xcc2222, 0.2, 0.1));
const cam = new THREE.PerspectiveCamera(30, 1200 / 700, 0.1, 50);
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
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  scene.add(root);
  const mixer = new THREE.AnimationMixer(root);
  people.push({ av, root, mixer, action: null, mesh: root.getObjectByProperty('isSkinnedMesh', true) });
}
const unbound = [];
const origWarn = console.warn;
console.warn = (...a) => { if (String(a[0]).includes('No target node')) unbound.push(String(a[0]).slice(0, 160)); origWarn(...a); };
window.pose = (clip, t, view) => {
  const out = [];
  for (const p of people) {
    const c = libs[p.av.sex][clip];
    if (!c) { out.push({ id: p.av.id, missing: true }); continue; }
    p.mixer.stopAllAction();
    p.action = p.mixer.clipAction(c); p.action.reset().play();
    p.mixer.setTime(Math.min(t, c.duration));
    p.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(p.root, true);
    const s = box.getSize(new THREE.Vector3());
    const nose = p.root.getObjectByName('Bip01_MNose').getWorldPosition(new THREE.Vector3());
    const head = p.root.getObjectByName('Bip01_Head').getWorldPosition(new THREE.Vector3());
    const lt = p.root.getObjectByName('Bip01_L_Toe0').getWorldPosition(new THREE.Vector3());
    const rt = p.root.getObjectByName('Bip01_R_Toe0').getWorldPosition(new THREE.Vector3());
    out.push({ id: p.av.id, sex: p.av.sex, dur: +c.duration.toFixed(3), size: s.toArray().map((v) => +v.toFixed(3)),
      minY: +box.min.y.toFixed(3), faceZ: +(nose.z - head.z).toFixed(3), toesY: [+lt.y.toFixed(3), +rt.y.toFixed(3)],
      toesZ: [+(lt.z - p.root.position.z).toFixed(3), +(rt.z - p.root.position.z).toFixed(3)] });
  }
  const span = Math.max(2.6, people.length * 1.2);
  const dist = span / (2 * Math.tan(THREE.MathUtils.degToRad(15))) * 0.62 + 2;
  if (view === 'side') { cam.position.set(dist, 1.1, 0.6); cam.lookAt(0, 0.95, 0); }
  else if (view === 'face') { cam.position.set(0, 1.62, 3.2); cam.lookAt(0, 1.55, 0); }
  else { cam.position.set(0, 1.15, dist); cam.lookAt(0, 0.92, 0); }
  document.getElementById('lbl').textContent = clip + ' t=' + t + ' ' + view + ' ' + tier;
  renderer.render(scene, cam);
  return out;
};
const rest = people.map((p) => { const b = new THREE.Box3().setFromObject(p.root, true); return { id: p.av.id, size: b.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3)), minY: +b.min.y.toFixed(3) }; });
window.__qa = { ready: true, rest, unbound, tex: people.map((p) => ({ id: p.av.id, maps: [].concat(p.mesh.material).map((m) => !!m.map && !!m.map.image) })),
  clips: Object.fromEntries(Object.entries(libs).map(([s, l]) => [s, Object.keys(l)])), info: renderer.info.programs?.length };
`);

const c = await launch({ port: CDP, w: 1200, h: 700, gl: GPU_FLAGS });
const report = { tier: TIER, poses: [], errors: [] };
try {
  await c.viewport(1200, 700, 1);
  await c.goto(`http://localhost:${PORT}/output/playwright/people-qa/index.html?tier=${TIER}${arg('--ids', '') ? '&ids=' + arg('--ids') : ''}`);
  await c.waitFor('window.__qa && window.__qa.ready', 90000);
  report.qa = await c.ev('window.__qa');
  fs.mkdirSync(OUT, { recursive: true });
  for (const s of SHOTS) for (const v of VIEWS) {
    const r = await c.ev(`window.pose(${JSON.stringify(s.clip)}, ${s.t}, ${JSON.stringify(v)})`);
    await c.sleep(120);
    const file = path.join(OUT, `qa-${TIER}-${s.clip}-${String(s.t).replace('.', '_')}-${v}.jpg`);
    await c.shot(file, { quality: 80 });
    report.poses.push({ ...s, view: v, file: path.relative(ROOT, file).replaceAll('\\', '/'), people: r });
  }
} finally {
  report.logs = c.logs;
  c.close();
}
// checks: textures on, no unbound tracks, sizes sane (no exploded vertices), faces +Z, feet on the ground
const fail = (m) => report.errors.push(m);
for (const t of report.qa.tex) if (!t.maps.every(Boolean)) fail(`${t.id}: material without colour map`);
if (report.qa.unbound.length) fail(`unbound tracks: ${report.qa.unbound.slice(0, 3).join(' | ')}`);
for (const p of report.poses) for (const q of p.people) {
  if (q.missing) { fail(`${q.id}: clip ${p.clip} missing`); continue; }
  if (q.size[1] < 1.0 || q.size[1] > 2.3 || q.size[0] > 2.0 || q.size[2] > 2.0) fail(`${q.id} ${p.clip}@${p.t}: skinned bounds ${q.size} (exploded?)`);
  if (q.minY < -0.08 || q.minY > 0.15) fail(`${q.id} ${p.clip}@${p.t}: lowest point ${q.minY} (feet off the ground?)`);
  if (!/^(turn|look_around)/.test(p.clip) && q.faceZ < 0.03) fail(`${q.id} ${p.clip}@${p.t}: not facing +Z (${q.faceZ})`);
}
for (const l of report.logs) if (/error|exception/i.test(l)) fail(l);
fs.writeFileSync(path.join(OUT, `qa-${TIER}.json`), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ rest: report.qa.rest, clips: report.qa.clips, tex: report.qa.tex, unbound: report.qa.unbound.length }, null, 0));
for (const p of report.poses.filter((x) => x.view === VIEWS[0])) console.log(p.clip, p.t, p.people.map((q) => `${q.id}:h${q.size[1]} minY${q.minY} face${q.faceZ}`).join('  '));
console.log(report.errors.length ? 'FAIL\n' + report.errors.join('\n') : 'browser QA passed');
process.exit(report.errors.length ? 1 : 0);
