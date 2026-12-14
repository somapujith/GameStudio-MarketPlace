// floor-cpu: writes variant files for cpu-floor.mjs --ab / lowspec.mjs --ab.   node scripts/perf/fc/variants.mjs <set> <out.json>
import fs from 'node:fs';
const hide = (name, test) => ({
  name,
  on: `const L = window.__fcv_${name} = []; window.__tiffin.scene.debug.gfx.scene.traverse((o) => { if (o.visible && (${test})) { o.visible = false; L.push(o); } });`,
  off: `for (const o of window.__fcv_${name} || []) o.visible = true;`,
});
const css = (name, rule) => ({
  name,
  on: `const s = document.createElement('style'); s.id = 'fcv-${name}'; s.textContent = ${JSON.stringify(rule)}; document.head.appendChild(s);`,
  off: `document.getElementById('fcv-${name}')?.remove();`,
});
const SETS = {
  hud: [
    { name: 'base' },
    css('calm', '.tc-hud *, .tc-hud *::before, .tc-hud *::after { animation: none !important; transition: none !important; }'),
    { name: 'nohud', on: "document.querySelectorAll('.tc > *:not(canvas)').forEach((e) => { e.style.display = 'none'; });", off: "document.querySelectorAll('.tc > *:not(canvas)').forEach((e) => { e.style.display = ''; });" },
    hide('nodishes', "/^dish-/.test(o.name || '')"),
    hide('novm', "o.name === 'viewmodel'"),
    hide('nocrowd', "o.name === 'street-crowd'"),
  ],
  // one HUD part at a time hidden (display: none): which part of the HUD's per-frame style / paint cost is whose
  hudparts: [
    { name: 'base' },
    css('nobubbles', '.tc-hud-bubbles { display: none !important; }'),
    css('noedges', '.tc-hud-edge { display: none !important; }'),
    css('norail', '.tc-hud-railbox { display: none !important; }'),
    css('nodock', '.tc-hud-bottom { display: none !important; }'),
    css('noboard', '.tc-hud-board, .tc-hud-status { display: none !important; }'),
    css('notop', '.tc-hud-top { display: none !important; }'),
    { name: 'nohud', on: "document.querySelectorAll('.tc > *:not(canvas)').forEach((e) => { e.style.display = 'none'; });", off: "document.querySelectorAll('.tc > *:not(canvas)').forEach((e) => { e.style.display = ''; });" },
  ],
  walk: [
    { name: 'walk', on: 'window.__tiffin.scene.debug.visibleWalk = true;' },
    { name: 'threewalk', on: 'window.__tiffin.scene.debug.visibleWalk = false;', off: 'window.__tiffin.scene.debug.visibleWalk = true;' },
  ],
};
const set = SETS[process.argv[2]];
if (!set) throw new Error(`unknown set ${process.argv[2]} (${Object.keys(SETS).join(' ')})`);
fs.writeFileSync(process.argv[3], JSON.stringify(set));
