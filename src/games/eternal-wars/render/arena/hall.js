// The hall of Yama (WORLD agent), built from chamber.stations (concept art 09): black stone with brass inlay, the glowing pool of rebirth,
// Yama's throne on its dais with the carved water buffalo, Chitragupta's desk under palm-leaf manuscripts, Mayasura's weapon rack with the six
// weapons, the great gate with its shimmering veil (the portal to Paataala), the dormant Wheel of Karma, silver light channels, terraces of
// oil lamps (instanced: one draw for every lamp, one for every flame) and dark pillars receding into the haze.
// Yama and Chitragupta themselves are the ACTORS agent's. Stations missing from the data get a default place (HALL_DEFAULTS).
import * as THREE from 'three';
import { prng } from '../textures.js';
import { centroid, offsetPolygon, pointsAlong, wallRuns } from './geometry.js';
import { STONE, createBuilder, gateFrame, kitShapes, pillar, place, urn } from './kit.js';
import { veilMaterial } from './gate-fx.js';
import { buildFloor, createFlames, createLamps, ribbon, smoothPath } from './common.js';
import { propPlacer } from './props.js';

/** Where a station goes when the chamber does not say (the hall is ~30 x 22 m, centred on 0, the far wall at -z). */
export const HALL_DEFAULTS = Object.freeze({
  pool: { x: 0, z: 5.5, r: 1.6 },
  throne: { x: 0, z: -8, r: 2 },
  desk: { x: 5.2, z: -6.8, r: 1.6 },
  rack: { x: -10.5, z: -1.5, r: 1.6 },
  gate: { x: -8.5, z: -9.6, r: 1.8 },
  wheel: { x: 10.5, z: -1, r: 1.8 },
});
/** Heights a character uses at a station (the ACTORS agent may read them): Yama sits on the throne's seat. */
export const HALL_SEATS = Object.freeze({ throne: 0.95, desk: 0 });

const PAL = STONE.hall;

export function buildHall(ch, { materials, cfg, lights }) {
  const rnd = prng((ch.seed || 1) * 13 + 5);
  const group = new THREE.Group();
  group.name = 'hall';
  const stone = createBuilder(rnd);
  const brass = createBuilder(rnd);
  const cloth = createBuilder(rnd);
  const hull = cfg.hull ? createBuilder(prng(99)) : null; // (its own random: the stone layout must not change with the tier)
  const flames = createFlames(materials);
  const lamps = createLamps(materials, flames);
  const riverLamps = []; // the floating lamps on the river: render/ambient/river.js makes them bob (same random draws as before)
  const poly = ch.floor;
  const c = centroid(poly);
  const xs = poly.map((p) => p.x);
  const zs = poly.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const S = kitShapes();
  const props = propPlacer(materials, group, cfg); // the pod's models where they have arrived, the procedural pieces where not
  // the procedural stand-ins of those models get builders and a random stream of their own: whether a model has arrived never moves
  // anything else in the room (the painted plates are traced from this geometry)
  const srnd = prng((ch.seed || 1) * 29 + 11);
  const sStone = createBuilder(srnd);
  const sBrass = createBuilder(srnd);
  const sCloth = createBuilder(srnd);

  const st = {};
  for (const id of Object.keys(HALL_DEFAULTS)) st[id] = (ch.stations || []).find((s) => s.id === id) || null;
  const gateExit = (ch.exits || [])[0];
  if (!st.gate && gateExit) st.gate = { id: 'gate', x: gateExit.x, z: gateExit.z, r: 1.8 };
  // a default spot that another station already occupies is skipped (the set piece would stand inside it)
  const taken = (d) => (ch.stations || []).some((s) => Math.hypot(s.x - d.x, s.z - d.z) < 3);
  for (const [id, d] of Object.entries(HALL_DEFAULTS)) if (!st[id] && !taken(d)) st[id] = { id, ...d, fallback: true };
  if (!st.pool) st.pool = { id: 'pool', ...(ch.entry || HALL_DEFAULTS.pool), r: 1.6, fallback: true };
  const extra = (ch.stations || []).filter((s) => !(s.id in HALL_DEFAULTS));

  // ---- floor: black stone with brass inlay and the pool's rings
  const pool = st.pool;
  const floor = buildFloor(ch, materials, cfg, {
    realm: 'hall', size: 2.6, band: 1.25, seed: ch.seed || 1, gloss: 0.55, tint: '#8a7c9a', bandTint: '#a898b0', variation: 0.16,
    medallion: { at: { x: c.x, z: c.z - 1.2 }, r: 3.4, minR: 2.2 },
  });
  group.add(floor.mesh);
  // the surrounding floor (outside the walkable area) a step down, and a curb with a brass edge
  stone.add(S.box, { x: c.x - 6, y: -0.35, z: c.z - 6, sx: maxX - minX + 14, sy: 0.5, sz: maxZ - minZ + 14, color: PAL.dark, ao: false });
  const ring = offsetPolygon(poly, 0.25);
  for (const run of wallRuns(ring)) {
    const dx = run.x1 - run.x0;
    const dz = run.z1 - run.z0;
    const len = Math.hypot(dx, dz);
    const ry = Math.atan2(-dz, dx);
    const mx = (run.x0 + run.x1) / 2;
    const mz = (run.z0 + run.z1) / 2;
    stone.add(S.box, { x: mx, y: -0.06, z: mz, ry, sx: len + 0.5, sy: 0.22, sz: 0.5, color: PAL.c, ao: false });
    brass.add(S.box, { x: mx - run.nx * 0.24, y: 0.04, z: mz - run.nz * 0.24, ry, sx: len + 0.4, sy: 0.04, sz: 0.06, color: PAL.trim, ao: false });
    if (run.side !== 'near') for (const p of pointsAlong(run, 1.8, 0.4)) lamps.add(p.x + run.nx * 0.05, p.z + run.nz * 0.05, 1.5, -0.05);
    else for (const p of pointsAlong(run, 3.4, 0.6)) lamps.add(p.x, p.z, 1.2, -0.05);
  }

  // ---- the near sides (bottom of the screen): ghat steps down to the dark river Vaitarani, floating lamps on it, dark mooring posts as
  // silhouettes framing the room (all low: nothing here may hide the floor)
  for (const run of wallRuns(offsetPolygon(poly, 0.5))) {
    if (run.side !== 'near') continue;
    const dx = run.x1 - run.x0;
    const dz = run.z1 - run.z0;
    const len = Math.hypot(dx, dz);
    const ry = Math.atan2(-dz, dx);
    const mx = (run.x0 + run.x1) / 2;
    const mz = (run.z0 + run.z1) / 2;
    for (let k = 0; k < 4; k++) {
      const o = 0.5 + k * 0.55;
      stone.add(S.box, { x: mx + run.nx * o, y: -0.25 - k * 0.22, z: mz + run.nz * o, ry, sx: len + 1.2 + k * 1.1, sy: 0.3, sz: 0.6, color: k % 2 ? PAL.b : PAL.a, ao: false });
    }
    for (const p of pointsAlong(run, 3.2, 0.8)) {
      const d = 3.4 + rnd() * 0.8;
      stone.add(S.box, { x: p.x + run.nx * d, y: -0.2, z: p.z + run.nz * d, sx: 0.42, sy: 1.6, sz: 0.42, ry, color: '#120e18', ao: false });
      brass.add(S.kalasha, { x: p.x + run.nx * d, y: 0.6, z: p.z + run.nz * d, s: 0.34, color: '#6a5030', ao: false });
      for (let i = 0; i < 2; i++) {
        const t = rnd() * 2 - 1;
        riverLamps.push([p.x + run.nx * (2.9 + rnd() * 2.2) + (dx / len) * t * 1.4, -1.18, p.z + run.nz * (2.9 + rnd() * 2.2) + (dz / len) * t * 1.4, 0.7]);
      }
    }
  }
  {
    // the river: dark water below the steps, all around the near sides
    const river = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX + 40, maxZ - minZ + 40), materials.water('#3a2e60', '#0c0a1c'));
    river.rotation.x = -Math.PI / 2;
    river.position.set(c.x, -1.12, c.z);
    river.name = 'vaitarani';
    river.userData.dynamic = true;
    group.add(river);
  }
  // urns with tulsi along the side and far walls, inside the floor
  for (const run of wallRuns(poly)) {
    if (run.side === 'near') continue;
    for (const p of pointsAlong(run, 4.6, 1.6)) {
      const x = p.x - run.nx * 0.7;
      const z = p.z - run.nz * 0.7;
      if ((ch.stations || []).some((st2) => Math.hypot(st2.x - x, st2.z - z) < (st2.r || 1.5) + 1.6) || (ch.exits || []).some((e) => Math.hypot(e.x - x, e.z - z) < 2.6)) continue;
      if (rnd() < 0.55) {
        urn(stone, x, z, { s: 1.0, pal: PAL, rnd, body: '#2a2440' });
        for (let i = 0; i < 5; i++) brass.add(S.ball, { x: x + (rnd() - 0.5) * 0.4, y: 1.25 + rnd() * 0.35, z: z + (rnd() - 0.5) * 0.4, s: 0.32 + rnd() * 0.15, color: rnd() < 0.5 ? '#2f5a2a' : '#3f6a30', ao: false });
      }
    }
  }

  // ---- receding colonnades and lamp terraces beyond the floor (none on the near side: they would hide the room)
  const outer = [2.6, 7.5];
  const cols = [];
  for (const d of outer) {
    for (const run of wallRuns(offsetPolygon(poly, d))) {
      if (run.side === 'near') continue;
      for (const p of pointsAlong(run, d > 5 ? 4.2 : 3.6, 0.8)) {
        cols.push({ x: p.x, z: p.z, y: -0.1, h: d > 5 ? 11 : 8.5, w: d > 5 ? 2.3 : 1.8, r: d > 5 ? 0.85 : 0.65, far: d > 5 });
        // a lamp bracket on each near pillar
        if (d < 5) flames.add(p.x - run.nx * 0.75, 2.6, p.z - run.nz * 0.75, 0.2, { tone: 'candle' });
      }
    }
  }
  props.many('h-pillar', cols, (p) => pillar(sStone, p.x, p.z, { h: p.h, r: p.r, pal: PAL, rnd: srnd, hull: p.far ? null : hull, y: p.y }));
  // far terraces: three steps up behind the far edge, each lined with lamps
  for (let k = 0; k < 3; k++) {
    const z = minZ - 3.8 - k * 1.3;
    const y = 0.2 + k * 0.45;
    stone.add(S.box, { x: c.x, y: y / 2 - 0.1, z: z - 0.65, sx: maxX - minX + 16, sy: y + 0.2, sz: 1.3, color: k % 2 ? PAL.b : PAL.a, ao: false });
    brass.add(S.box, { x: c.x, y: y + 0.01, z: z + 0.02, sx: maxX - minX + 16, sy: 0.04, sz: 0.06, color: PAL.trim, ao: false });
    for (let x = minX - 7; x <= maxX + 7; x += 1.25) {
      const lx = x + (k % 2) * 0.6;
      // none right behind the great gate: seen through the open portal it read as a flame burning inside the doorway
      if (st.gate && Math.abs(lx - st.gate.x) < 3.2) continue;
      lamps.add(lx, z - 0.3, 1.2, y);
    }
  }

  // ---- the stations
  const pr = pool.r || 1.6;
  // the pod's basin is a raised kund (its water 0.57 of its 1.08 m): squashed to a 0.6 m rim, the live water laid on its surface
  const poolProp = props.put('h-pool', { x: pool.x, z: pool.z, ry: 0, w: (pr + 0.75) * 2 - 0.3, h: 0.6 });
  poolBasin(sStone, sBrass, pool, { flames, lamps, lights, materials, group, body: !poolProp, waterY: poolProp ? 0.57 * poolProp.userData.scale.y + 0.01 : 0.14, waterR: poolProp ? 1.45 * poolProp.userData.scale.xz : null });
  if (st.throne) {
    const t = st.throne;
    const tp = props.put('h-throne', { x: t.x, z: t.z - 0.5, y: 0.72, ry: 0, h: 3.5, fit: { w: 3.2, d: 2.6 } });
    throne(stone, brass, cloth, t, { hull, flames, lights, lamps, body: !tp, sb: [sStone, sBrass, sCloth] });
  }
  if (st.desk) {
    const d = st.desk;
    const dp = props.put('h-desk', { x: d.x, z: d.z, ry: faceCentre(d, c) * 0.6, h: 1.4, fit: { w: 3.0, d: 2.4 } });
    desk(stone, sStone, sCloth, d, c, { lamps, lights, body: !dp });
  }
  if (st.rack) {
    const r = st.rack;
    const rp = props.put('h-forge', { x: r.x - 0.6, z: r.z, ry: faceCentre(r, c), h: 3.0, fit: { w: 3.8, d: 3.8 } });
    if (!rp) rack(sStone, sBrass, sCloth, r, c);
  }
  let portal = null;
  if (st.gate) {
    const g = st.gate;
    const gp = props.put('h-gate', { x: g.x, z: g.z - 0.6, ry: 0, h: 7.4, fit: { w: 6.6, d: 2.4 } });
    portal = greatGate(sStone, g, c, { rnd: srnd, hull, flames, lights, lamps, materials, group, body: !gp });
  }
  if (st.wheel) {
    const w = st.wheel;
    const wp = props.put('h-wheel', { x: w.x, z: w.z, ry: faceCentre(w, c), h: 4.0, fit: { w: 4.0, d: 1.6 } });
    if (!wp) wheel(sStone, sBrass, w, c, { hull });
  }
  // lamp pillars (deepastambha) flanking the throne and the pool: tall brass stands with tiers of flames
  for (const lp of [st.throne && { x: st.throne.x - 3.6, z: st.throne.z + 2.6 }, st.throne && { x: st.throne.x + 3.6, z: st.throne.z + 2.6 }].filter(Boolean)) {
    const g = props.put('h-lamp', { x: lp.x, z: lp.z, h: 3.2, fit: { w: 1.4, d: 1.4 } });
    if (g) lights.add({ x: lp.x, y: 2.4, z: lp.z, r: 5, color: '#ffb060', intensity: 0.9, flicker: 0.3 });
  }
  for (const s of extra) {
    if (s.id === 'mirror') mirror(brass, s, c, { materials, group });
  }

  // ---- silver channels of light from the pool to the far corners
  const silver = materials.water('#c8d6f4', '#38446e');
  for (const side of [-1, 1]) {
    const ctrl = [
      { x: pool.x + side * 1.6, z: pool.z - 0.6 },
      { x: pool.x + side * 4.5, z: pool.z - 2.6 },
      { x: c.x + side * (maxX - minX) * 0.22, z: c.z - 1.5 },
      { x: c.x + side * (maxX - minX) * 0.34, z: minZ + 3.2 },
      { x: c.x + side * (maxX - minX) * 0.36, z: minZ - 1.5 },
    ];
    const path = smoothPath(ctrl, 0.5);
    const m = new THREE.Mesh(ribbon(path, 0.42, 0.025), silver);
    m.userData.dynamic = true; // the silver water runs
    group.add(m);
    const lip = ribbon(path, 0.85, 0.012);
    group.add(new THREE.Mesh(lip, materials.paint({ color: '#3a3150', rim: 0, ink: 0, halftone: 0.4, brush: 0.2 })));
    for (let i = 4; i < path.length; i += 9) lights.add({ x: path[i].x, y: 0.5, z: path[i].z, r: 3.2, color: '#cfdcff', intensity: 0.45, flicker: 0.05 });
  }

  // ---- assemble
  const add = (geo, mat, name) => {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    group.add(m);
    return m;
  };
  const stoneMat = materials.paint({ color: '#ffffff', vertexColors: true, ink: 0.6, brush: 0.4, rim: 1.1, edges: 0.95 });
  const brassMat = materials.paint({ color: '#ffffff', vertexColors: true, ink: 0.25, brush: 0.15, rim: 1.5, edges: 0.45 });
  const clothMat = materials.paint({ color: '#ffffff', vertexColors: true, side: THREE.DoubleSide, ink: 0.15, brush: 0.5, rim: 0.6 });
  add(stone.build(), stoneMat, 'stone');
  add(brass.build(), brassMat, 'brass');
  add(cloth.build(), clothMat, 'cloth');
  add(sStone.build(), stoneMat, 'stand-in stone');
  add(sBrass.build(), brassMat, 'stand-in brass');
  add(sCloth.build(), clothMat, 'stand-in cloth');
  if (hull) add(hull.build(), materials.hull(0.04), 'hull');
  lamps.build(group, cfg.lampShare);
  const fl = flames.build();
  if (fl) group.add(fl);

  return {
    group,
    floor,
    stations: st,
    riverLamps,
    waitsFor: [...props.waitsFor],
    update(dt, time) {
      if (portal) portal.material.uniforms.uOpen.value = 0.85 + Math.sin(time * 1.3) * 0.08;
    },
    dispose() {
      floor.dispose();
      if (portal) materials.release(portal.material);
    },
  };
}

const faceCentre = (s, c) => Math.atan2(c.x - s.x, c.z - s.z);

function poolBasin(stone, brass, s, { lamps, lights, materials, group, body = true, waterY = 0.14, waterR = null }) {
  const r = s.r || 1.6;
  if (body) {
    const prof = [[r - 0.05, -0.2], [r, 0.22], [r + 0.12, 0.32], [r + 0.55, 0.3], [r + 0.7, 0.12], [r + 0.75, -0.02]];
    const lathe = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 36);
    stone.add(lathe, { x: s.x, z: s.z, color: '#3a3148', ao: false });
    lathe.dispose();
    const rim = new THREE.TorusGeometry(r + 0.3, 0.07, 6, 40);
    brass.add(rim, { x: s.x, y: 0.33, z: s.z, rx: Math.PI / 2, color: STONE.hall.trim, ao: false });
    rim.dispose();
  }
  const water = new THREE.Mesh(new THREE.CircleGeometry(waterR || r, 36), materials.water('#fff1c8', '#e0a050'));
  water.rotation.x = -Math.PI / 2;
  water.position.set(s.x, waterY, s.z);
  water.name = 'pool';
  water.userData.dynamic = true;
  group.add(water);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.3;
    lamps.add(s.x + Math.cos(a) * (r + 1.15), s.z + Math.sin(a) * (r + 1.15), 1.25, 0);
  }
  lights.add({ x: s.x, y: 1.0, z: s.z, r: 7.5, color: '#ffd8a0', intensity: 1.5, flicker: 0.04 });
}

function throne(stone, brass, cloth, s, { hull, flames, lights, lamps, body = true, sb = null }) {
  const S = kitShapes();
  const P = place(s.x, 0, s.z);
  const T = STONE.hall;
  // the dais: three steps, brass nosings
  [[5.6, 4.6], [4.4, 3.6], [3.2, 2.6]].forEach(([w, d], k) => {
    stone.add(S.box, { parent: P, y: 0.12 + k * 0.24, z: -0.4 + k * -0.1, sx: w, sy: 0.24, sz: d, color: k % 2 ? T.b : T.a });
    brass.add(S.box, { parent: P, y: 0.24 + k * 0.24, z: -0.4 + d / 2 - k * 0.1, sx: w, sy: 0.03, sz: 0.06, color: T.trim, ao: false });
  });
  const top = 0.72;
  // the seat, the arms and the tall back with its arch (prabhavali): the pod's throne replaces them when it has arrived
  if (body) throneBody(...(sb || [stone, brass, cloth]), P, top, hull);
  throneRest(stone, brass, cloth, s, { hull, flames, lights, lamps });
}

function throneBody(stone, brass, cloth, P, top, hull) {
  const S = kitShapes();
  const T = STONE.hall;
  stone.add(S.box, { parent: P, y: top + 0.22, sx: 1.7, sy: 0.44, sz: 1.2, color: '#2a2036' });
  cloth.add(S.box, { parent: P, y: top + 0.47, sx: 1.5, sy: 0.1, sz: 1.05, color: '#8a1d3a', ao: false });
  for (const sx of [-1, 1]) {
    stone.add(S.box, { parent: P, x: sx * 0.92, y: top + 0.62, sx: 0.22, sy: 0.38, sz: 1.1, color: '#2a2036' });
    brass.add(S.ball, { parent: P, x: sx * 0.92, y: top + 0.86, z: 0.5, s: 0.22, color: T.trim, ao: false });
  }
  stone.add(S.box, { parent: P, y: top + 1.55, z: -0.55, sx: 1.9, sy: 2.6, sz: 0.3, color: '#241c30' });
  const arch = new THREE.TorusGeometry(1.15, 0.07, 6, 28, Math.PI * 1.15);
  brass.add(arch, { parent: P, y: top + 1.9, z: -0.38, rz: -Math.PI * 0.075, color: T.trim, ao: false });
  hull?.add(arch, { parent: P, y: top + 1.9, z: -0.38, rz: -Math.PI * 0.075, ao: false });
  arch.dispose();
  brass.add(S.kalasha, { parent: P, y: top + 3.15, z: -0.5, s: 0.6, color: T.trim, ao: false });
}

function throneRest(stone, brass, cloth, s, { hull, flames, lights, lamps }) {
  const S = kitShapes();
  const T = STONE.hall;
  // the canopy pillars and banners behind
  for (const sx of [-1, 1]) {
    pillar(stone, s.x + sx * 2.3, s.z - 1.6, { h: 5.4, r: 0.38, pal: T, hull });
    cloth.add(S.box, { x: s.x + sx * 1.5, y: 3.6, z: s.z - 1.75, sx: 0.8, sy: 2.6, sz: 0.04, color: '#8a1d3a', ao: false });
    cloth.add(S.box, { x: s.x + sx * 1.5, y: 2.36, z: s.z - 1.75, sx: 0.82, sy: 0.14, sz: 0.05, color: T.trim, ao: false });
  }
  // the carved water buffalo, couchant in front of the dais, head toward the hall
  buffalo(stone, brass, s.x - 2.9, s.z + 2.0, { ry: 0.35, hull });
  // lamps on the dais
  for (const sx of [-2.4, -1.4, 1.4, 2.4]) lamps.add(s.x + sx, s.z + 1.7, 0.7, 0.24);
  void flames;
  lights.add({ x: s.x, y: 2.2, z: s.z + 1.2, r: 7, color: '#ffc27a', intensity: 1.1, flicker: 0.2 });
}

function buffalo(stone, brass, x, z, { ry = 0, hull }) {
  const S = kitShapes();
  const P = place(x, 0, z, ry, 1.05);
  const body = '#3a3248';
  const trim = STONE.hall.trim;
  // the plinth, a brass border around its top
  stone.add(S.box, { parent: P, y: 0.22, sx: 2.2, sy: 0.44, sz: 3.4, color: '#1e1828' });
  for (const [bx, bz, w, d] of [[0, 1.68, 2.2, 0.06], [0, -1.68, 2.2, 0.06], [1.08, 0, 0.06, 3.4], [-1.08, 0, 0.06, 3.4]]) brass.add(S.box, { parent: P, x: bx, y: 0.45, z: bz, sx: w, sy: 0.04, sz: d, color: trim, ao: false });
  // the body lying down, the shoulder hump, the head held low and forward
  stone.add(S.ball, { parent: P, y: 0.95, z: -0.35, sx: 1.7, sy: 1.05, sz: 2.5, color: body });
  hull?.add(S.ball, { parent: P, y: 0.95, z: -0.35, sx: 1.7, sy: 1.05, sz: 2.5, ao: false });
  stone.add(S.ball, { parent: P, y: 1.3, z: 0.35, sx: 1.45, sy: 0.95, sz: 1.2, color: body });
  stone.add(S.ball, { parent: P, y: 1.05, z: 1.25, sx: 0.78, sy: 0.72, sz: 0.95, color: body });
  stone.add(S.box, { parent: P, y: 0.86, z: 1.7, sx: 0.56, sy: 0.4, sz: 0.42, color: '#2e2838' });
  for (const sx of [-1, 1]) {
    // a crescent horn sweeping out, back and up from the top of the head
    const pts = [[0.22, 0, 0], [0.6, 0.08, -0.05], [0.95, 0.28, -0.3], [1.08, 0.58, -0.62]].map(([px, py, pz]) => new THREE.Vector3(sx * px, py, pz));
    const horn = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.09, 6, false);
    brass.add(horn, { parent: P, y: 1.38, z: 1.15, color: '#5a4c44', ao: false });
    hull?.add(horn, { parent: P, y: 1.38, z: 1.15, ao: false });
    horn.dispose();
    brass.add(S.cone8, { parent: P, x: sx * 1.09, y: 2.0, z: 0.5, rx: -0.5, sx: 0.17, sy: 0.32, sz: 0.17, color: trim, ao: false });
    stone.add(S.ball, { parent: P, x: sx * 0.42, y: 1.22, z: 1.0, sx: 0.32, sy: 0.16, sz: 0.2, color: body }); // the ears
    stone.add(S.box, { parent: P, x: sx * 0.55, y: 0.55, z: 1.05, sx: 0.32, sy: 0.22, sz: 0.85, color: '#2a2434' }); // folded forelegs
    brass.add(S.ball, { parent: P, x: sx * 0.2, y: 1.15, z: 1.68, s: 0.08, color: trim, ao: false }); // the eyes, gilded
  }
  brass.add(S.torus, { parent: P, y: 1.0, z: 0.95, rx: 0.35, sx: 1.05, sy: 1.05, sz: 0.5, color: trim, ao: false }); // the collar
  brass.add(S.ball, { parent: P, y: 0.7, z: 1.32, s: 0.2, color: trim, ao: false }); // the bell
  brass.add(S.box, { parent: P, y: 1.5, z: -0.1, sx: 1.3, sy: 0.06, sz: 1.6, color: '#8a1d3a', ao: false }); // a saddle cloth
}
function desk(stone, alt, cloth, s, c, { lamps, lights, body = true }) {
  const S = kitShapes();
  const ry = faceCentre(s, c) * 0.6;
  const P = place(s.x, 0, s.z, ry);
  const wood = '#4a2a22';
  stone.add(S.box, { parent: P, y: 0.08, z: -0.5, sx: 3.0, sy: 0.16, sz: 2.4, color: '#2a2234' }); // a low platform
  lamps.add(s.x + 0.9 * Math.cos(ry), s.z + 0.9 * -Math.sin(ry) + 0.3, 0.7, 0.6);
  lights.add({ x: s.x, y: 1.5, z: s.z + 0.6, r: 4.5, color: '#ffbe70', intensity: 0.8, flicker: 0.35 });
  if (!body) return;
  // the desk itself and the manuscripts: stand-ins (their own builders) until the pod's desk arrives
  stone = alt;
  const brass = alt;
  cloth.add(S.box, { parent: P, y: 0.2, z: -0.9, sx: 1.2, sy: 0.12, sz: 0.9, color: '#7a1a34', ao: false }); // the cushion he sits on
  stone.add(S.box, { parent: P, y: 0.55, z: 0.1, sx: 1.9, sy: 0.08, sz: 0.85, color: wood });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) stone.add(S.box, { parent: P, x: sx * 0.85, y: 0.3, z: 0.1 + sz * 0.33, sx: 0.1, sy: 0.46, sz: 0.1, color: wood });
  brass.add(S.box, { parent: P, y: 0.6, z: 0.53, sx: 1.92, sy: 0.04, sz: 0.04, color: STONE.hall.trim, ao: false });
  // palm-leaf manuscripts: bundles (long thin leaves between wooden covers, a red tie) piled on the desk and beside it
  const bundle = (x, y, z, rot) => {
    stone.add(S.box, { parent: P, x, y, z, ry: rot, sx: 0.62, sy: 0.07, sz: 0.14, color: '#d8b46a', jitter: 0.12 });
    stone.add(S.box, { parent: P, x, y: y + 0.045, z, ry: rot, sx: 0.64, sy: 0.02, sz: 0.15, color: wood });
    cloth.add(S.box, { parent: P, x, y: y + 0.01, z, ry: rot, sx: 0.05, sy: 0.1, sz: 0.16, color: '#b02030', ao: false });
  };
  let y = 0.63;
  for (let i = 0; i < 4; i++, y += 0.1) bundle(-0.45, y, 0.15, (i % 2) * 0.2 - 0.1);
  y = 0.63;
  for (let i = 0; i < 2; i++, y += 0.1) bundle(0.5, y, 0.05, i * 0.3);
  for (const [bx, bz, n] of [[1.4, -0.3, 7], [1.5, 0.45, 5], [-1.45, 0.3, 6], [1.0, -1.1, 4]]) {
    let yy = 0.2;
    for (let i = 0; i < n; i++, yy += 0.1) bundle(bx, yy, bz, (i * 0.7) % 0.5);
  }
  // an open leaf and a stylus
  stone.add(S.box, { parent: P, x: 0.05, y: 0.6, z: 0.15, sx: 0.66, sy: 0.01, sz: 0.16, color: '#ecd08a' });
}

/** Mayasura's weapon rack: a brass-capped frame on a red backcloth, the six weapons of the prince's arsenal. */
function rack(stone, brass, cloth, s, c) {
  const S = kitShapes();
  const ry = faceCentre(s, c);
  const P = place(s.x, 0, s.z, ry);
  const wood = '#3a2420';
  const steel = '#c8ccd8';
  const gold = STONE.hall.trim;
  stone.add(S.box, { parent: P, y: 0.12, z: -0.3, sx: 4.6, sy: 0.24, sz: 1.1, color: '#2a2234' });
  for (const sx of [-1, 1]) {
    stone.add(S.box, { parent: P, x: sx * 2.15, y: 1.45, z: -0.45, sx: 0.22, sy: 2.7, sz: 0.22, color: wood });
    brass.add(S.kalasha, { parent: P, x: sx * 2.15, y: 2.8, z: -0.45, s: 0.32, color: gold, ao: false });
  }
  stone.add(S.box, { parent: P, y: 2.55, z: -0.45, sx: 4.5, sy: 0.16, sz: 0.24, color: wood });
  stone.add(S.box, { parent: P, y: 0.6, z: -0.45, sx: 4.5, sy: 0.12, sz: 0.24, color: wood });
  cloth.add(S.box, { parent: P, y: 1.55, z: -0.58, sx: 4.1, sy: 1.85, sz: 0.04, color: '#7a1830', ao: false });
  cloth.add(S.box, { parent: P, y: 0.68, z: -0.57, sx: 4.12, sy: 0.12, sz: 0.05, color: gold, ao: false });
  const at = (i) => -1.75 + i * 0.7;
  const z = -0.42;
  // 1. the Khadga: a straight sword, point up
  brass.add(S.box, { parent: P, x: at(0), y: 1.55, z, sx: 0.09, sy: 1.25, sz: 0.02, color: steel, ao: false });
  brass.add(S.cone4, { parent: P, x: at(0), y: 2.24, z, sx: 0.09, sy: 0.14, sz: 0.02, ry: Math.PI / 4, color: steel, ao: false });
  brass.add(S.box, { parent: P, x: at(0), y: 0.9, z, sx: 0.36, sy: 0.05, sz: 0.06, color: gold, ao: false });
  brass.add(S.cyl6, { parent: P, x: at(0), y: 0.76, z, sx: 0.05, sy: 0.24, sz: 0.05, color: '#5a2a1a', ao: false });
  brass.add(S.ball, { parent: P, x: at(0), y: 0.62, z, s: 0.08, color: gold, ao: false });
  // 2. the mace (gada)
  brass.add(S.cyl6, { parent: P, x: at(1), y: 1.2, z, sx: 0.06, sy: 1.1, sz: 0.06, color: '#6a4a2a', ao: false });
  brass.add(S.ball, { parent: P, x: at(1), y: 1.9, z, s: 0.42, color: gold, ao: false });
  brass.add(S.torus, { parent: P, x: at(1), y: 1.9, z, rx: Math.PI / 2, s: 0.46, sz: 0.5, color: '#a07a30', ao: false });
  brass.add(S.kalasha, { parent: P, x: at(1), y: 2.08, z, s: 0.14, color: gold, ao: false });
  // 3. the bow, strung
  const bow = new THREE.TorusGeometry(0.75, 0.03, 5, 16, Math.PI * 0.62);
  brass.add(bow, { parent: P, x: at(2) - 0.42, y: 1.6, z, rz: -Math.PI * 0.31, color: '#7a4a24', ao: false });
  bow.dispose();
  brass.add(S.cyl6, { parent: P, x: at(2) + 0.0, y: 1.6, z, sx: 0.012, sy: 1.25, sz: 0.012, color: '#e8e0c8', ao: false });
  // 4. the discus (chakra), spokes and a notched rim
  brass.add(S.torus, { parent: P, x: at(3), y: 1.75, z, s: 0.55, sz: 0.35, color: gold, ao: false });
  brass.add(S.cyl12, { parent: P, x: at(3), y: 1.75, z, rx: Math.PI / 2, sx: 0.16, sy: 0.04, sz: 0.16, color: '#ffd77a', ao: false });
  for (let i = 0; i < 6; i++) brass.add(S.box, { parent: P, x: at(3), y: 1.75, z, rz: (i * Math.PI) / 6, sx: 0.5, sy: 0.025, sz: 0.02, color: gold, ao: false });
  // 5. the coiled whip-sword (urumi): a flexible blade coiled in a spiral, with its hilt
  const coil = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const a = t * Math.PI * 2 * 3;
    const rr = 0.08 + t * 0.2;
    coil.push(new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr, 0));
  }
  const urumi = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 60, 0.012, 4, false);
  brass.add(urumi, { parent: P, x: at(4), y: 1.75, z, sz: 1, color: steel, ao: false });
  urumi.dispose();
  brass.add(S.cyl6, { parent: P, x: at(4), y: 1.32, z, sx: 0.05, sy: 0.22, sz: 0.05, color: '#5a2a1a', ao: false });
  brass.add(S.box, { parent: P, x: at(4), y: 1.45, z, sx: 0.18, sy: 0.04, sz: 0.05, color: gold, ao: false });
  // 6. the punch daggers (a pair of katar): an H grip and a broad triangular blade each
  for (const dx of [-0.13, 0.13]) {
    const x = at(5) + dx;
    brass.add(S.cone4, { parent: P, x, y: 1.95, z, ry: Math.PI / 4, sx: 0.12, sy: 0.6, sz: 0.02, color: steel, ao: false });
    for (const ex of [-0.07, 0.07]) brass.add(S.box, { parent: P, x: x + ex, y: 1.5, z, sx: 0.025, sy: 0.32, sz: 0.04, color: gold, ao: false });
    brass.add(S.box, { parent: P, x, y: 1.46, z, sx: 0.14, sy: 0.03, sz: 0.04, color: gold, ao: false });
    brass.add(S.box, { parent: P, x, y: 1.66, z, sx: 0.16, sy: 0.04, sz: 0.05, color: gold, ao: false });
  }
}

/** The great gate: a towering frame of black stone and brass with the shimmering veil of the way down (always awake). */
function greatGate(stone, s, c, { rnd, hull, flames, lights, lamps, materials, group, body = true }) {
  const sc = 1.45;
  const f = body ? gateFrame(stone, s.x, s.z - 0.6, { w: 2.6, oh: 3.4, pal: STONE.hall, rnd, s: sc, hull }) : { opening: { w: 2.6 * sc, h: 3.4 * sc } };
  // the same painted doorway light as the chambers' gates (a deep passage, banded light beyond, rising wisps), always open
  const vm = veilMaterial(materials.shared, '#7fd0e8');
  vm.uniforms.uOpen.value = 1;
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(f.opening.w - 0.1, f.opening.h - 0.1), vm);
  veil.position.set(s.x, f.opening.h / 2, s.z - 0.7);
  veil.name = 'portal';
  veil.userData.dynamic = true;
  group.add(veil);
  for (const sx of [-1, 1]) {
    const x = s.x + sx * (f.opening.w / 2 + 1.7);
    lamps.add(x, s.z + 0.6, 1.6, 0);
    lights.add({ x, y: 1.2, z: s.z + 0.6, r: 4, color: '#ffb060', intensity: 0.6, flicker: 0.4 });
  }
  lights.add({ x: s.x, y: 1.6, z: s.z + 1.2, r: 6.5, color: '#7fd0e8', intensity: 0.9, flicker: 0.08 });
  void flames;
  void c;
  return veil;
}

/** The Wheel of Karma: a great stone wheel standing on a plinth, dormant (still, dull gold). */
function wheel(stone, brass, s, c, { hull }) {
  const S = kitShapes();
  const ry = faceCentre(s, c);
  const P = place(s.x, 0, s.z, ry);
  const R = 1.6;
  stone.add(S.box, { parent: P, y: 0.25, sx: 3.8, sy: 0.5, sz: 1.4, color: '#2a2234' });
  stone.add(S.box, { parent: P, y: 0.62, sx: 1.4, sy: 0.3, sz: 0.9, color: '#322a3e' });
  stone.add(S.torus, { parent: P, y: R + 0.75, s: R * 2, sz: 0.9, color: '#3a3046' });
  hull?.add(S.torus, { parent: P, y: R + 0.75, s: R * 2, sz: 0.9, ao: false });
  brass.add(S.torus, { parent: P, y: R + 0.75, z: 0.06, s: R * 1.62, sz: 0.4, color: '#8a6a30', ao: false });
  for (let i = 0; i < 8; i++) stone.add(S.box, { parent: P, y: R + 0.75, rz: (i * Math.PI) / 8, sx: R * 1.9, sy: 0.12, sz: 0.14, color: '#3a3046' });
  brass.add(S.cyl12, { parent: P, y: R + 0.75, z: 0.06, rx: Math.PI / 2, sx: 0.7, sy: 0.24, sz: 0.7, color: '#8a6a30', ao: false });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    brass.add(S.ball, { parent: P, x: Math.cos(a) * R * 0.96, y: R + 0.75 + Math.sin(a) * R * 0.96, z: 0.12, s: 0.16, color: '#9a7a3a', ao: false });
  }
}

function mirror(brass, s, c, { materials, group }) {
  const S = kitShapes();
  const ry = faceCentre(s, c);
  const P = place(s.x, 0, s.z, ry);
  brass.add(S.box, { parent: P, y: 0.2, sx: 1.4, sy: 0.4, sz: 0.8, color: '#2a2234' });
  brass.add(S.torus, { parent: P, y: 1.9, sx: 1.6, sy: 2.4, sz: 0.5, color: STONE.hall.trim });
  brass.add(S.kalasha, { parent: P, y: 3.25, s: 0.4, color: STONE.hall.trim });
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.62, 24), materials.water('#f6e8ff', '#b88ac8'));
  glass.scale.set(1, 1.5, 1);
  glass.position.set(s.x + Math.sin(ry) * 0.02, 1.9, s.z + Math.cos(ry) * 0.02);
  glass.rotation.y = ry;
  glass.userData.dynamic = true;
  group.add(glass);
}
