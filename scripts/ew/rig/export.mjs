// Eternal Wars (RIG): character rigs (.blend) -> the game's GLBs, in one command. Blender bakes every action of the control rig onto
// the game skeleton (bl_export.py), then gltf-transform compresses it with meshopt like scripts/ew/models/build.mjs does.
//   node scripts/ew/rig/export.mjs [--rigs <dir of <kind>.blend>] [--out <dir>] [--blender <exe>] [--paint <dir>]
//                                  [--map taunt=special] [--only idle,run] [--skip special] [kind ...]
// Defaults: --rigs A:/Coding/Projects/GameHub/assets-source/eternal-wars/characters/rigs, --out <rigs>/export, every <kind>.blend there.
// The output is a drop-in for public/models/eternal-wars/<kind>.glb (same clip names, the 19 game bones by name, hand sockets).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  if (i < 0) return d;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const rigs = opt('rigs', 'A:/Coding/Projects/GameHub/assets-source/eternal-wars/characters/rigs');
const out = opt('out', path.join(rigs, 'export'));
const blender = opt('blender', 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe');
const paint = opt('paint', null);
const map = opt('map', null);
const only = opt('only', null);
const skip = opt('skip', null);
const kinds = args.length ? args : fs.readdirSync(rigs).filter((f) => f.endsWith('.blend')).map((f) => f.slice(0, -6));
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-rig-export-'));
for (const kind of kinds) {
  const blend = path.join(rigs, `${kind}.blend`);
  const mid = path.join(tmp, `${kind}.glb`);
  const dst = path.join(out, `${kind}.glb`);
  const extra = [...(paint ? ['--paint', paint] : []), ...(map ? ['--map', map] : []), ...(only ? ['--only', only] : []), ...(skip ? ['--skip', skip] : [])];
  const log = execFileSync(blender, ['-b', '--factory-startup', '-P', path.join(here, 'bl_export.py'), '--', blend, mid, '--kinds', path.join(here, 'kinds.json'), ...extra], {
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  });
  for (const line of log.split('\n')) if (/^(TEXTURE|EXPORTED|Error|Traceback)/.test(line)) console.log(`  ${kind}: ${line.trim()}`);
  if (!fs.existsSync(mid)) throw new Error(`${kind}: blender wrote no glb\n${log.slice(-3000)}`);
  execFileSync('npx', ['-y', '@gltf-transform/cli@4.5.1', 'meshopt', mid, dst, '--level', 'medium'], { stdio: 'inherit', shell: true });
  // the site's CSP refuses meshopt's WebAssembly: keep the quantisation and reordering, undo the compression (lossless)
  execFileSync('node', [path.join(process.cwd(), 'scripts/ew/models/unmeshopt.mjs'), dst], { stdio: 'inherit' });
  console.log(execFileSync('node', [path.join(here, '../models/inspect-glb.mjs'), dst], { encoding: 'utf8' }).split('\n').filter((l) => /KiB|mesh |skin/.test(l)).join('\n'));
}
fs.rmSync(tmp, { recursive: true, force: true });
