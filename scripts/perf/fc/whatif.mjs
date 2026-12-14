// floor-cpu: writes the what-if variants for lowspec.mjs --ab (each `on` holds the governor at min@0.5, as machine B's Auto run sits).
import fs from 'node:fs';
const HOLD = "const D = window.__tiffin.scene.debug; D.gfx.holdAdaptation(1e6); if (D.gfx.scale !== 0.5) D.gfx.setScale(0.5); window.__fc = window.__fc || {};";
const hide = (name, test) => ({
  name,
  on: `${HOLD} const L = window.__fc['${name}'] = []; D.gfx.scene.traverse((o) => { if (o.visible && (${test})) { o.visible = false; L.push(o); } });`,
  off: `for (const o of window.__fc['${name}'] || []) o.visible = true;`,
});
const V = [
  { name: 'base', on: HOLD },
  {
    name: 'noparked',
    on: `${HOLD} const L = window.__fc.np = []; for (const o of D.gfx.scene.children) { if (o.name === 'warm-people' || o.name === 'avatar') { L.push([o, o.updateMatrixWorld]); o.updateMatrixWorld = function () {}; } } D.gfx.scene.traverse((o) => { if (o.name === 'warm-actors') { L.push([o, o.updateMatrixWorld]); o.updateMatrixWorld = function () {}; } });`,
    off: 'for (const [o, f] of window.__fc.np || []) o.updateMatrixWorld = f;',
  },
  { name: 'scenenoauto', on: `${HOLD} D.gfx.scene.matrixAutoUpdate = false;`, off: 'window.__tiffin.scene.debug.gfx.scene.matrixAutoUpdate = true;' },
  hide('nodishes', "/^dish-/.test(o.name || '')"),
  hide('noweather', "o.parent && o.parent.name === 'weather'"),
  hide('novm', "o.name === 'viewmodel'"),
  hide('nohud', 'false'),
  hide('nostreet', "o.name === 'street'"),
];
// nohud: everything over the canvas
V[6].on += " document.querySelectorAll('.tc > *:not(canvas)').forEach((e) => { e.style.display = 'none'; });";
V[6].off = "document.querySelectorAll('.tc > *:not(canvas)').forEach((e) => { e.style.display = ''; });";
fs.writeFileSync(process.argv[2], JSON.stringify(V));
