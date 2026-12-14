// Markdown table of lowspec.mjs results (one JSON line per machine run), for the reports.
//   node scripts/perf/lowspec-table.mjs docs/people/perf-floor/lowspec.jsonl [label ...]     (no label: every label, in file order)
import fs from 'node:fs';

const [file, ...labels] = process.argv.slice(2);
if (!file) {
  console.error('usage: node scripts/perf/lowspec-table.mjs <file.jsonl> [label ...]');
  process.exit(2);
}
const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const want = labels.length ? labels : [...new Set(rows.map((r) => r.label))];
const f = (v, d = 1) => (v == null ? '-' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(d)) : String(v));
console.log('| run | M | fps | p50 | p95 | p99 | max ms | >33 | >50 | >100 | start -> end tier@scale | first 10 s fps / p95 | load s | calls | late programs | verdict |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const label of want) {
  // the last run of each (label, machine)
  const by = new Map();
  for (const r of rows) if (r.label === label) by.set(r.machine, r);
  for (const r of [...by.values()].sort((a, b) => String(a.machine).localeCompare(String(b.machine)))) {
    if (r.error) {
      console.log(`| ${label} | ${r.machine} | error: ${r.error.slice(0, 80)} |||||||||||||| - |`);
      continue;
    }
    const w = r.window || {};
    const fi = r.first || {};
    const sw = (r.tierSwitches || []).map((s) => `${s.tier}${s.warm ? ' (warm)' : ` ${s.ms} ms`}`).join(', ');
    console.log(
      `| ${label}${r.nohud ? ' (no HUD)' : ''} | ${r.machine} | ${f(w.fps)} | ${f(w.p50)} | ${f(w.p95)} | ${f(w.p99)} | ${f(w.maxMs)} | ${f(w.over33)} | ${f(w.over50)} | ${f(w.over100)} | ${r.startTier}@${r.startScale} -> ${r.endTier}@${r.endScale}${sw ? ` (switches: ${sw})` : ''} | ${f(fi.fps)} / ${f(fi.p95)} | ${f((r.loadMs || 0) / 1000)} | ${f(r.calls)} | ${f(r.lateProgramsAfterReveal)} | ${r.pass ? 'PASS' : 'FAIL'} |`,
    );
  }
}
