// floor-cpu: every lowspec.mjs row of a jsonl as a markdown table (all runs, not only the last per label / machine).   node scripts/perf/fc/table.mjs <file.jsonl>
import fs from 'node:fs';
const rows = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const f = (v, d = 1) => (v == null ? '-' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(d)) : String(v));
console.log('| run | M | tier asked | fps | mean ms | p50 | p95 | p99 | max ms | >33 | >50 | >100 | start -> end tier@scale | calls | late programs | verdict |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) {
  if (r.error) {
    console.log(`| ${r.label} | ${r.machine} | ${r.tierAsked ?? '-'} | error: ${r.error} |`);
    continue;
  }
  const w = r.window || {};
  console.log(`| ${r.label} | ${r.machine} | ${r.tierAsked} | ${f(w.fps)} | ${f(w.meanMs, 2)} | ${f(w.p50)} | ${f(w.p95)} | ${f(w.p99)} | ${f(w.maxMs)} | ${f(w.over33)} | ${f(w.over50)} | ${f(w.over100)} | ${r.startTier}@${r.startScale} -> ${r.endTier}@${r.endScale} | ${f(r.calls)} | ${f(r.lateProgramsAfterReveal)} | ${r.pass ? 'PASS' : 'FAIL'} |`);
}
