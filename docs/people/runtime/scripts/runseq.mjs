// node runseq.mjs <jobs.json> <log>   -- runs perf scripts sequentially under ONE bench-lock hold (each with --no-lock)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const REPO = 'A:/Coding/Projects/GameHub-wt/people-runtime';
const { withBenchLock } = await import(pathToFileURL(path.join(REPO, 'scripts/perf/lock.mjs')).href);
const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const log = process.argv[3];
const w = (s) => fs.appendFileSync(log, s);
const exec = (args) => new Promise((resolve) => {
  const child = spawn(process.execPath, [...args, '--no-lock'], { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PERF_OUT: path.resolve(log) + '.jsonl' } });
  child.stdout.on('data', (d) => w(d));
  child.stderr.on('data', (d) => w(d));
  child.on('exit', (code) => resolve(code));
  child.on('error', (e) => { w(String(e)); resolve(-1); });
});
await withBenchLock(async () => {
  for (const [i, j] of jobs.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, 8000)); // the previous Chrome lets go of the debug port
    const t0 = Date.now();
    w(`\n=== job ${i + 1}/${jobs.length}: ${j.join(' ')}\n`);
    const code = await exec(j);
    w(`=== exit ${code} in ${((Date.now() - t0) / 1000).toFixed(1)} s\n`);
  }
}, { maxWaitMs: 240 * 60 * 1000 });
w('\n=== ALL DONE\n');
