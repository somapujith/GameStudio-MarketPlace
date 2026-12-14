// The long frames of a `lowspec.mjs --inject scripts/perf/tf-floor-hitch.probe.js` run, classified by cause (docs/people/floor-hitch.md).
//
//   node scripts/perf/lowspec-hitch.mjs <file.jsonl> <label> [machine A] [--over 50] [--list 100]
//
// Prints the window's stats, the frames over `over` ms grouped by their dominant cause, the programs created after the reveal (with the objects that
// use them), and every frame over `list` ms with its anatomy: the render before it, the gap (other tasks between two frames: the HUD's frame bus, React,
// style, timers, GC), the update sections (and sync.js's parts), uploads / links / blocking GL calls, the scale or tier step, the customers, the tick,
// the long animation frame's scripts.
import fs from 'node:fs';

const pos = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && all[i - 1].startsWith('--')));
const opt = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? +process.argv[i + 1] : d;
};
const [file, label, machine = 'A'] = pos;
if (!file || !label) {
  console.error('usage: node scripts/perf/lowspec-hitch.mjs <file.jsonl> <label> [machine] [--over 50] [--list 100]');
  process.exit(2);
}
const over = opt('over', 50);
const list = opt('list', 100);
const row = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.label === label && r.machine === machine).pop();
if (!row || !row.attrib) {
  console.error(`no attributed row for ${label} / ${machine} in ${file}`);
  process.exit(1);
}
// --first: the first `settle` seconds after the reveal (frames over 100 ms only: lowspec keeps them as attribFirst)
const first = process.argv.includes('--first');
const A = first ? { ...row.attrib, ...(row.attribFirst || { long: [], programs: [] }) } : row.attrib;
const w = first ? row.first : row.window;
if (first) console.log('(the first seconds after the reveal: frames over 100 ms)');

/** The dominant cause of one long frame. */
export function classify(L) {
  if (L.dProgs > 0 || (L.gl.prog || 0) > 20) return 'shader program linked';
  if (L.scale && L.prevRender > 0.6 * L.dt) return 'render-scale step (canvas re-size)';
  if ((L.gc || 0) > 0.4 * L.dt) return 'GC';
  if (L.gap > 0.5 * L.dt) return 'other tasks between frames (HUD frame bus, React, style / layout, timers)';
  if (L.pre > 0.4 * L.dt) return `scene update (${Object.entries(L.secs).filter((e) => typeof e[1] === 'number').sort((a, b) => b[1] - a[1]).map((e) => e[0]).slice(0, 2).join(' + ')})`;
  if (L.prevRender > 0.6 * L.dt) return 'render (draw submission / GPU or driver wait)';
  return 'mixed (render + update + other tasks)';
}

console.log(`${label} ${machine}: ${w.fps} fps, p95 ${w.p95} ms, max ${w.maxMs} ms | frames over 33 / 50 / 100: ${w.over33} / ${w.over50} / ${w.over100} | ${row.startTier}@${row.startScale} -> ${row.endTier}@${row.endScale} | scale steps ${(row.counts?.scaleDown || 0) + (row.counts?.scaleUp || 0)}, tier steps ${(row.counts?.tierDown || 0) + (row.counts?.tierUp || 0)} | programs after the reveal ${row.lateProgramsAfterReveal}`);
console.log(`  per frame (ms): ${JSON.stringify(A.totals)}`);
const by = {};
for (const L of A.long.filter((l) => l.dt > over)) (by[classify(L)] ||= []).push(L.dt);
for (const [c, a] of Object.entries(by).sort((x, y) => y[1].length - x[1].length)) {
  console.log(`  ${String(a.length).padStart(4)} over ${over} ms (${a.filter((x) => x > 100).length} over 100, worst ${Math.max(...a).toFixed(0)} ms): ${c}`);
}
for (const p of A.programs || []) console.log(`  program after the reveal @${p.t}s "${p.name}" used by ${JSON.stringify(p.users)}\n    key ${p.key.slice(0, 160)} ...`);
for (const L of A.long.filter((l) => l.dt > list)) {
  const parts = [`t ${L.t}s`, `${L.dt} ms`, `render ${L.prevRender}`, `gap ${L.gap}`, `update ${L.pre}`];
  if (Object.keys(L.secs).length) parts.push(`sections ${JSON.stringify(L.secs)}`);
  if (Object.keys(L.gl).length) parts.push(`gl ${JSON.stringify(L.gl)}`);
  if (L.dProgs || L.dGeo || L.dTex) parts.push(`programs +${L.dProgs} geometries ${L.dGeo} textures ${L.dTex}`);
  if (L.scale) parts.push(`step ${L.scale}`);
  if (L.dCust) parts.push(`customers ${L.dCust > 0 ? '+' : ''}${L.dCust}`);
  if (L.tick) parts.push(`tick ${L.tick}`);
  if (L.heapDropMB) parts.push(`heap -${L.heapDropMB} MB`);
  console.log(`  - [${classify(L)}] ${parts.join(' | ')}`);
  for (const g of L.bigGl || []) console.log(`      gl call ${JSON.stringify(g)}`);
  for (const m of L.misc || []) console.log(`      ${JSON.stringify(m)}`);
  for (const f of L.loaf || []) console.log(`      LoAF ${f.d} ms: ${f.scripts.map((s) => `${s.type} ${s.fn || s.inv}@${s.url}:${s.pos} ${s.d} ms`).join(' ; ')}`);
}
