// Build the held weapons: cut out of the approved sheets and inflated into painted meshes (weapon_mesh.py, Python + SciPy), then
// Blender (bl_weapon.py: weld, decimate, one WEBP texture) and meshopt, into public/models/eternal-wars/weapons/<id>.glb.
//   node scripts/ew/models/build-weapons.mjs [--src <assets-source/eternal-wars>] [--blender <blender.exe>] [--preview <dir>] [id ...]
// weapons.json: each weapon's crop of its sheet, its grip, length and thickness. render/actors/held.js holds them in the hand sockets.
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
const src = opt('src', 'A:/Coding/Projects/GameHub/assets-source/eternal-wars');
const blender = opt('blender', 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe');
const preview = opt('preview', null);
const cfgPath = path.join(here, 'weapons.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
// a weapon may also have its own file, weapons.d/<id>.json = { "<id>": { ... } } (parallel work never edits one shared file)
const dDir = path.join(here, 'weapons.d');
if (fs.existsSync(dDir)) for (const f of fs.readdirSync(dDir).filter((x) => x.endsWith('.json'))) Object.assign(cfg.weapons, JSON.parse(fs.readFileSync(path.join(dDir, f), 'utf8')));
const ids = args.length ? args : Object.keys(cfg.weapons);
const outDir = path.join(root, 'public/models/eternal-wars/weapons');
fs.mkdirSync(outDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-weapons-'));
const mergedCfg = path.join(tmp, 'weapons.json');
fs.writeFileSync(mergedCfg, JSON.stringify(cfg));
for (const id of ids) {
  if (!cfg.weapons[id]) throw new Error(`no ${id} in weapons.json or weapons.d/`);
  console.log(execFileSync('python', [path.join(here, 'weapon_mesh.py'), mergedCfg, id, src, tmp], { encoding: 'utf8' }).trim().split('\n').pop());
  const mid = path.join(tmp, `${id}.glb`);
  const pv = preview ? [path.join(preview, `${id}-pv.png`)] : [];
  const log = execFileSync(blender, ['-b', '-P', path.join(here, 'bl_weapon.py'), '--', tmp, id, mid, String(cfg.weapons[id].tris || cfg.tris), ...pv], { encoding: 'utf8', maxBuffer: 64 << 20 });
  for (const line of log.split('\n')) if (/^WEAPON/.test(line)) console.log(`  ${line.trim()}`);
  const out = path.join(outDir, `${id}.glb`);
  execFileSync('npx', ['-y', '@gltf-transform/cli@4.5.1', 'meshopt', mid, out, '--level', 'medium'], { stdio: 'inherit', shell: true });
  // the site's CSP refuses meshopt's WebAssembly: keep the quantisation and reordering, undo the compression (lossless)
  execFileSync('node', [path.join(process.cwd(), 'scripts/ew/models/unmeshopt.mjs'), out], { stdio: 'inherit' });
  console.log(`  ${id}: ${(fs.statSync(out).size / 1024).toFixed(1)} KiB`);
}
fs.rmSync(tmp, { recursive: true, force: true });
