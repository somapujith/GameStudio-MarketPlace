// Eternal Wars (RIG): build the full character rigs (bl_build.py) and their proof renders (bl_render.py).
//   node scripts/ew/rig/build.mjs --src <dir holding final/ and final2/ from the GPU pod> [--clips <ew-clips.json>] [--rigs <dir>]
//                                 [--paint <dir>] [--renders <dir>] [--blender <exe>] [kind ...]
// --clips defaults to a fresh bake of the procedural animation (scripts/ew/bake-clips.mjs). Each kind gives <rigs>/<kind>.blend
// (mesh + Rigify control rig + game skeleton + every game clip as an editable action) and, with --renders, its proof sheets.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  if (i < 0) return d;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const src = opt('src', null);
if (!src) throw new Error('--src <dir with final/ and final2/> is required');
const rigs = opt('rigs', 'A:/Coding/Projects/GameHub/assets-source/eternal-wars/characters/rigs');
const paint = opt('paint', 'A:/Coding/Projects/GameHub/assets-source/eternal-wars/characters/painted');
const renders = opt('renders', null);
const blender = opt('blender', 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe');
let clips = opt('clips', null);
const cfg = JSON.parse(fs.readFileSync(path.join(here, 'kinds.json'), 'utf8'));
const kinds = args.length ? args : Object.keys(cfg.kinds);
fs.mkdirSync(rigs, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-rig-'));
if (!clips) {
  clips = path.join(tmp, 'ew-clips.json');
  execFileSync('node', [path.join(root, 'scripts/ew/bake-clips.mjs'), clips], { stdio: 'inherit' });
}
const summary = {};
for (const kind of kinds) {
  const out = path.join(rigs, `${kind}.blend`);
  const log = execFileSync(blender, ['-b', '--factory-startup', '-P', path.join(here, 'bl_build.py'), '--', '--kinds', path.join(here, 'kinds.json'), '--kind', kind, '--src', src, '--clips', clips, '--out', out, '--paint', paint], {
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  });
  for (const line of log.split('\n')) if (/^\[.*(FIT|MESH|RIGIFY|SKELETON|WEIGHTS|ARMS|RETARGET|CHECK|STRETCH|SAVED)/.test(line)) console.log(`  ${kind}: ${line.trim()}`);
  const rep = log.split('\n').find((l) => l.startsWith('REPORT '));
  if (!rep) throw new Error(`${kind}: build failed\n${log.slice(-4000)}`);
  summary[kind] = JSON.parse(rep.slice(7));
  if (renders) {
    execFileSync(blender, ['-b', '--factory-startup', '-P', path.join(here, 'bl_render.py'), '--', out, renders], { encoding: 'utf8', maxBuffer: 64 << 20 });
    console.log(`  ${kind}: renders in ${renders}`);
  }
}
fs.writeFileSync(path.join(rigs, 'build-report.json'), JSON.stringify(summary, null, 2));
fs.rmSync(tmp, { recursive: true, force: true });
for (const [k, r] of Object.entries(summary)) {
  const worst = Object.values(r.check).reduce((m, c) => Math.max(m, c[1]), 0);
  console.log(`${k}: ${r.skeleton_bones} game bones (${r.deform_bones} deform), ${r.rig_bones} rig bones (${r.controls} controls), ${r.tris} tris, ${r.clips.length} clips, worst retarget error ${worst} deg`);
}
