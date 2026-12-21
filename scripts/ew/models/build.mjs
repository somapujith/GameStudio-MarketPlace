// Build the web character models: Blender (bl_web.py: weld, held props rigid, one painted texture) then meshopt (gltf-transform),
// into public/models/eternal-wars/<kind>.glb. The rigged takes come from the GPU pod (copy /workspace/final{,2}/<id>/ into --src).
//   node scripts/ew/models/build.mjs --src <dir holding final/ and final2/> [--blender <blender.exe>] [--debug <dir>] [kind ...]
// models.json picks the take of each kind (src), its props and texture settings. Prints a size summary of every output.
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
const blender = opt('blender', 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe');
const debug = opt('debug', null);
// the hand-painted colour textures (scripts/ew/models/paint_project.py): <kind>-color.png, used when models.json says "painted": true
const paintDir = opt('paint', 'A:/Coding/Projects/GameHub/assets-source/eternal-wars/characters/painted');
if (!src) throw new Error('--src <dir with final/ and final2/> is required');
const cfgPath = path.join(here, 'models.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const kinds = args.length ? args : Object.keys(cfg.kinds);
const outDir = path.join(root, 'public/models/eternal-wars');
fs.mkdirSync(outDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-models-'));
for (const kind of kinds) {
  const k = cfg.kinds[kind];
  if (!k) throw new Error(`no ${kind} in models.json`);
  const input = path.join(src, k.src);
  const mid = path.join(tmp, `${kind}.glb`);
  const out = path.join(outDir, `${kind}.glb`);
  const paint = k.painted ? [path.join(paintDir, `${kind}-color.png`)] : [];
  const log = execFileSync(blender, ['-b', '-P', path.join(here, 'bl_web.py'), '--', input, mid, cfgPath, kind, debug || '-', ...paint], { encoding: 'utf8', maxBuffer: 64 << 20 });
  for (const line of log.split('\n')) if (/^(WELD|DECIMATE|PROP|CLEAN|STRETCH|TEXTURE|PAINTED|EXPORTED|EXPORT option)/.test(line)) console.log(`  ${kind}: ${line.trim()}`);
  execFileSync('npx', ['-y', '@gltf-transform/cli@4.5.1', 'meshopt', mid, out, '--level', 'medium'], { stdio: 'inherit', shell: true });
  // the site's CSP refuses meshopt's WebAssembly: keep the quantisation and reordering, undo the compression (lossless)
  execFileSync('node', [path.join(process.cwd(), 'scripts/ew/models/unmeshopt.mjs'), out], { stdio: 'inherit' });
  console.log(execFileSync('node', [path.join(here, 'inspect-glb.mjs'), out], { encoding: 'utf8' }).split('\n').filter((l) => /KiB|mesh /.test(l)).join('\n'));
}
fs.rmSync(tmp, { recursive: true, force: true });
