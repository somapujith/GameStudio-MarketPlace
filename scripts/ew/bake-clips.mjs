// Bake the procedural animation (src/games/eternal-wars/render/actors/pose.js) into frame arrays for the 3D models.
// The GPU pod's Blender step (scripts/ew/pod/bl_rig.py) keys these onto a 19-bone skeleton fitted to each generated mesh, so the real
// models move exactly like the procedural stand-ins. Output: JSON { fps, bones, pl, families: { <family>: { <clip>: { loop, frames } } } },
// each frame = the pose array (bone Euler angles YXZ, three.js axes, the model facing +z) + root channels (R_Y, R_Z, R_S, R_P, R_YAW, R_ROLL).
//   node scripts/ew/bake-clips.mjs [out.json]
import fs from 'node:fs';
import { PL, addLayers, clipDur, clipPose, runPhaseRate } from '../../src/games/eternal-wars/render/actors/pose.js';
import { BONES } from '../../src/games/eternal-wars/render/actors/rig.js';

const FPS = 60;
const TAU = Math.PI * 2;
// family -> run speed (m/s, sim/tuning.js) and the design's scale (render/actors/designs.js)
const FAMILIES = {
  hero: { speed: 6.5, scale: 1 },
  spear: { speed: 3.4, scale: 1 },
  brute: { speed: 2.1, scale: 1.3 },
  dancer: { speed: 5.0, scale: 0.96 },
  vishasura: { speed: 3, scale: 1.08 },
  yama: { speed: 2, scale: 1.45 },
  chitra: { speed: 2, scale: 0.97 },
};
const ENEMY = new Set(['spear', 'brute', 'dancer']);

/** One clip: frames over `len` s; `fn(out, t)` writes the pose at time t. Loops drop the last frame (it equals the first). */
function bake(len, loop, fn) {
  const n = Math.max(2, Math.round(len * FPS) + (loop ? 0 : 1));
  const frames = [];
  for (let i = 0; i < n; i++) {
    const t = loop ? (i / n) * len : Math.min(len, i / FPS);
    const out = new Float32Array(PL);
    fn(out, t);
    frames.push(Array.from(out, (v) => Math.round(v * 1e4) / 1e4));
  }
  return { loop, frames };
}

function familyClips(fam, { speed, scale }) {
  const clips = {};
  const shot = (name, clip = name, ex = {}) => {
    const d = ex.dur || clipDur(fam, clip);
    clips[name] = bake(d, false, (o, t) => {
      clipPose(o, fam, clip, t, ex);
      addLayers(o, fam, clip, { time: t });
    });
  };
  clips.idle = bake(4, true, (o, t) => {
    clipPose(o, fam, 'idle', t);
    addLayers(o, fam, 'idle', { time: t });
  });
  const cycle = TAU / runPhaseRate(speed, scale);
  clips.run = bake(cycle, true, (o, t) => {
    clipPose(o, fam, 'run', t);
    addLayers(o, fam, 'run', { phase: (t / cycle) * TAU, amount: 1, time: t });
  });
  clips.talk = bake(3, true, (o, t) => {
    clipPose(o, fam, 'talk', t);
    addLayers(o, fam, 'talk', { time: t, talk: 1 });
  });
  for (const c of ['dash', 'strike1', 'strike2', 'strike3', 'cast', 'hurt', 'rise']) shot(c);
  shot('death', 'dead');
  clips.special = bake(1, true, (o, t) => {
    clipPose(o, fam, 'special', t, { charge: 1 });
    addLayers(o, fam, 'special', { time: t });
  });
  if (ENEMY.has(fam)) {
    for (const c of ['windup', 'attack', 'recover']) shot(c);
    clips.block = bake(1, true, (o, t) => {
      clipPose(o, fam, 'block', t);
      addLayers(o, fam, 'block', { time: t });
    });
  }
  return clips;
}

const families = Object.fromEntries(Object.entries(FAMILIES).map(([f, p]) => [f, familyClips(f, p)]));
const out = process.argv[2] || 'output/ew-clips.json';
fs.mkdirSync(new URL('.', `file:///${out.replace(/\\/g, '/')}`).pathname.replace(/^\/([A-Za-z]:)/, '$1'), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ fps: FPS, bones: BONES, pl: PL, families }));
const count = Object.values(families).reduce((n, c) => n + Object.keys(c).length, 0);
console.log(`baked ${count} clips for ${Object.keys(families).length} families -> ${out}`);
