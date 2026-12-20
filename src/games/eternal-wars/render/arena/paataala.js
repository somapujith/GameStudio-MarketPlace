// Paataala (WORLD agent): the arrival ledge and the combat chambers, drawn from the chamber data (concept art 07 is the target).
// A floating platform of carved tiles with a faded mandala; a parapet with kalasha posts on the sides, a low broken wall on the near (+z)
// side, a tall ruined wall on the far side with a temple gate at every exit (flanked by cobra statues); rivers of molten gold beside the
// platform; ruined pillars, arches and hanging banners beyond; braziers; obstacles and hazards exactly where the data puts them.
// Static stone is merged into one vertex-coloured mesh; gold, flames, lamps, banners and the moving gate parts are a few more draws.
import * as THREE from 'three';
import { prng } from '../textures.js';
import { centroid, offsetPolygon, wallRuns, pointsAlong, insideConvex, sideOf } from './geometry.js';
import { STONE, brazier, brokenPillar, createBuilder, crystals, gateFrame, pillar, rockCluster, rubble, serpent, toppledPillar, urn, wallAlong, banner, kitShapes, place } from './kit.js';
import { buildFloor, createFlames } from './common.js';
import { cliff, goldRect, goldStrip } from './surfaces.js';
import { propPlacer } from './props.js';
import { createGates } from './gates.js';
import { EMBLEMS } from './emblems.gen.js';

const GATE_W = 2.4; // opening width
const GATE_H = 3.3; // opening height
const GAP_W = GATE_W + 1.6; // the gap cut into the wall for a gate (frame included)

/** Is this chamber the arrival ledge (first stop in Paataala)? */
export const isArrival = (ch) => ch.kind === 'arrival' || ch.kind === 'reward' || !!ch.decor?.arrival || /arrival/.test(String(ch.id || ''));

export function buildPaataala(ch, { materials, cfg, lights }) {
  const rnd = prng((ch.seed || 1) * 7 + 3);
  const pal = STONE.paataala;
  const group = new THREE.Group();
  group.name = `paataala:${ch.id}`;
  const stone = createBuilder(rnd);
  const hull = cfg.hull ? createBuilder(prng(99)) : null; // (its own random: the stone layout must not change with the tier)
  const cloth = createBuilder(rnd);
  const flames = createFlames(materials);
  const arrival = isArrival(ch);
  // the pod's models where they have arrived; their procedural stand-ins draw into a builder with its own random stream, so whether a
  // model has arrived never moves anything else in the room (the painted plates are traced from this geometry)
  const props = propPlacer(materials, group, cfg);
  const srnd = prng((ch.seed || 1) * 37 + 5);
  const alt = createBuilder(srnd);
  const poly = ch.floor;
  const c = centroid(poly);
  const xs = poly.map((p) => p.x);
  const zs = poly.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);

  // ---- the floor and the platform under it
  const floor = buildFloor(ch, materials, cfg, {
    realm: 'paataala', size: 2.2, band: 1.0, seed: ch.seed || 1, tint: '#a898b0', bandTint: '#b0a0b8', variation: 0.42,
    medallion: { r: arrival ? 2.4 : 3.0, minR: 1.8 },
  });
  group.add(floor.mesh);
  // the platform's dressed rim course, then the painted cliff falling into the abyss
  const rimPoly = offsetPolygon(poly, 0.6);
  for (const run of wallRuns(rimPoly)) {
    const dx = run.x1 - run.x0;
    const dz = run.z1 - run.z0;
    const len = Math.hypot(dx, dz);
    const ry = Math.atan2(-dz, dx);
    const S = kitShapes();
    stone.add(S.box, { x: (run.x0 + run.x1) / 2 - run.nx * 0.6, y: -0.45, z: (run.z0 + run.z1) / 2 - run.nz * 0.6, ry, sx: len + 0.2, sy: 0.9, sz: 1.2, color: '#2a1c34', ao: false });
    for (const p of pointsAlong(run, 2.4, 0.6)) stone.add(S.box, { x: p.x + run.nx * 0.08, y: -0.75, z: p.z + run.nz * 0.08, ry, sx: 0.5, sy: 1.0, sz: 0.5, color: '#1a1024', ao: false });
  }
  const skirts = [];
  const rock = cliff(offsetPolygon(poly, 0.62), materials, materials.quality, { top: -0.85, course: 0.4, depth: 10, taper: 0.45, jag: 0.45, rnd, tint: '#d8c8e0' });
  if (rock) {
    group.add(rock.mesh);
    skirts.push(rock);
  }

  // ---- walls along the edges, gaps at the exits
  const exits = ch.exits || [];
  const runs = wallRuns(poly, { gaps: exits.map((e) => ({ x: e.x, z: e.z, w: GAP_W })) });
  const sideRuns = [];
  for (const run of runs) {
    if (run.side === 'far') wallAlong(stone, run, { kind: arrival ? 'low' : 'tall', thick: 0.8, pal, rnd, h: arrival ? 0.9 : 2.4 });
    else if (run.side === 'near') wallAlong(stone, run, { kind: 'low', thick: 0.6, pal, rnd });
    else {
      wallAlong(stone, run, { kind: arrival ? 'low' : 'parapet', thick: 0.6, pal, rnd });
      sideRuns.push(run);
    }
  }
  // lamps on some parapet finials
  for (const run of sideRuns) for (const p of pointsAlong(run, 3.2, 0.3)) if (rnd() < 0.5 && !arrival) flames.add(p.x + run.nx * 0.3, 1.62, p.z + run.nz * 0.3, 0.2, { tone: 'teal' }); // naga lamps

  // ---- the gates at the exits (static frames merged; doors, veils and emblems are the gates module's)
  const gateSpecs = [];
  const statueSpots = [];
  for (const e of exits) {
    const gz = e.z - 0.45;
    const f = gateFrame(stone, e.x, gz, { w: GATE_W, oh: GATE_H, pal, rnd, hull });
    // the emblem frame: where this room's painters put the round frame (measured from the plate), else the kit's lintel medallion
    const em = EMBLEMS[ch.plate]?.[e.id];
    const disc = em ? { y: em[0], r: em[1], dx: em[2] } : f.disc || null;
    gateSpecs.push({ exitId: e.id, x: e.x, z: gz - 0.05, w: f.opening.w, h: f.opening.h, disc });
    statueSpots.push({ x: e.x - (GATE_W / 2 + 1.55), z: gz + 0.35 }, { x: e.x + (GATE_W / 2 + 1.55), z: gz + 0.35 });
  }
  // cobras flanking the gates: neighbours closer than 1.7 m become one statue between them
  const merged = [];
  for (const s of statueSpots.sort((a, b) => a.x - b.x)) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(last.x - s.x) < 1.7) {
      last.x = (last.x + s.x) / 2;
      last.n++;
    } else merged.push({ ...s, n: 1 });
  }
  for (const s of merged) props.put('r-statue', { x: s.x, z: s.z, ry: (c.x - s.x) * 0.02, h: 3.3 * 0.85, fit: { w: 1.6, d: 1.6 } }, () => serpent(alt, s.x, s.z, { s: 0.85, pal, rnd: srnd, hull, ry: (c.x - s.x) * 0.02 }));

  // braziers at the outer ends of the far wall (and two more on the arrival ledge)
  const farRuns = runs.filter((r) => r.side === 'far');
  const ends = [];
  if (farRuns.length) {
    const fx = farRuns.flatMap((r) => [r.x0, r.x1]);
    const lo = Math.min(...fx);
    const hi = Math.max(...fx);
    ends.push({ x: lo + 1.0, z: minZ + 1.0 }, { x: hi - 1.0, z: minZ + 1.0 });
  }
  for (const p of ends) {
    if (!insideConvex(poly, p.x, p.z) || blocked(ch, p.x, p.z, 1.2)) continue;
    const fl = { x: p.x, y: 1.6, z: p.z };
    props.put('r-brazier', { x: p.x, z: p.z, h: 1.55, fit: { w: 1.5, d: 1.5 } }, () => brazier(alt, p.x, p.z, { pal, s: 1.2 }));
    flames.add(fl.x, fl.y, fl.z, 0.85, { floor: 0 });
    lights.add({ x: fl.x, y: fl.y + 0.4, z: fl.z, r: 7.5, color: '#ff9a40', intensity: 1.5, flicker: 0.5 });
  }

  // the blessing shrine: the pod's model, or the procedural mandapa; its lamps and light stay either way
  const shrineAt = (x, z) => {
    const g = props.put('r-shrine', { x, z, h: 3.6, fit: { w: 2.6, d: 2.6 } }, () => shrine(alt, x, z, { pal, rnd: srnd, flames, lights, lit: false }));
    shrineLights(x, z, { flames, lights });
    return g;
  };

  // ---- obstacles where the data puts them
  for (const o of ch.obstacles || []) {
    const r = o.r || 0.7;
    switch (o.kind) {
      case 'pillar':
        pillar(stone, o.x, o.z, { h: Math.max(3.2, o.h || 4.2), r: r * 0.62, pal, rnd, hull });
        break;
      case 'rubble':
        props.put('r-ruin', { x: o.x, z: o.z, ry: (o.x * 7 + o.z * 3) % 6.28, h: Math.min(2.4, o.h || 1.8), fit: { w: r * 2.6, d: r * 2.6 } }, () => brokenPillar(alt, o.x, o.z, { h: Math.min(2.4, o.h || 1.8), r: r * 0.6, pal, rnd: srnd, hull }));
        break;
      case 'statue':
        props.put('r-statue', { x: o.x, z: o.z, ry: Math.atan2(c.x - o.x, c.z - o.z), h: 3.3 * Math.max(0.6, r / 0.75), fit: { w: r * 2.2, d: r * 2.2 } }, () => serpent(alt, o.x, o.z, { s: Math.max(0.6, r / 0.75), pal, rnd: srnd, hull, ry: Math.atan2(c.x - o.x, c.z - o.z) }));
        break;
      case 'brazier': {
        const bs = Math.max(0.8, r / 0.45);
        const fl = { x: o.x, y: 1.33 * bs, z: o.z };
        props.put('r-brazier', { x: o.x, z: o.z, h: 1.28 * bs, fit: { w: 1.2 * bs, d: 1.2 * bs } }, () => brazier(alt, o.x, o.z, { pal, s: bs }));
        flames.add(fl.x, fl.y, fl.z, 0.62, { floor: 0 });
        lights.add({ x: fl.x, y: fl.y + 0.4, z: fl.z, r: 6.5, color: '#ff9a40', intensity: 1.15, flicker: 0.5 });
        break;
      }
      case 'shrine':
        shrineAt(o.x, o.z);
        break;
      case 'lily':
        lily(stone, o.x, o.z, r);
        break;
      default:
        pillar(stone, o.x, o.z, { h: o.h || 3.6, r: r * 0.62, pal, rnd, hull });
    }
  }

  // ---- the arrival ledge: Vishasura's dais and the blessing shrine (stations or decor hints)
  const station = (id) => (ch.stations || []).find((s) => s.id === id) || null;
  if (arrival) {
    const vs = station('vishasura') || ch.decor?.vishasura || { x: c.x + (maxX - minX) * 0.22, z: c.z - (maxZ - minZ) * 0.18 };
    vishasuraDais(stone, vs.x, vs.z, { pal, flames, lights });
    const sh = station('shrine') || ch.decor?.shrine;
    if (sh && !(ch.obstacles || []).some((o) => o.kind === 'shrine')) shrineAt(sh.x, sh.z);
    // fallen grandeur: toppled pillars and rubble near the edges of the ledge (not in the way)
    for (const p of [{ x: minX + 2.2, z: c.z - 1 }, { x: maxX - 2.4, z: c.z + 2.5 }]) if (!blocked(ch, p.x, p.z, 2.5) && insideConvex(poly, p.x, p.z)) toppledPillar(stone, p.x, p.z, { pal, rnd, len: 2.6 });
  }
  // a little rubble against the walls inside (pebbles: nothing the prince could snag on)
  for (let i = 0; i < 10; i++) {
    const run = runs[Math.floor(rnd() * runs.length)];
    if (!run || run.side === 'far') continue;
    const t = rnd();
    const x = run.x0 + (run.x1 - run.x0) * t - run.nx * 0.5;
    const z = run.z0 + (run.z1 - run.z0) * t - run.nz * 0.5;
    rubble(stone, x, z, { n: 3, spread: 0.5, pal, rnd, size: 0.16 });
  }

  // ---- density: urns along the far and side walls, glowing crystals at the far walls' foot (teal light pools)
  const glow = createBuilder(rnd);
  const free = (x, z, r) => insideConvex(poly, x, z) && !blocked(ch, x, z, r) && !(floor.layout.medallion && Math.hypot(floor.layout.medallion.x - x, floor.layout.medallion.z - z) < floor.layout.medallion.r + r);
  for (const run of runs) {
    if (run.side === 'near') continue;
    for (const p of pointsAlong(run, 3.1, 0.9)) {
      const x = p.x - run.nx * 0.55;
      const z = p.z - run.nz * 0.55;
      if (!free(x, z, 0.6)) continue;
      const roll = rnd();
      if (roll < 0.42) urn(stone, x, z, { s: 0.85 + rnd() * 0.35, pal, rnd });
      else if (roll < 0.58 && run.side === 'far') {
        const cs = 0.8 + rnd() * 0.3;
        const col = rnd() < 0.6 ? '#3fe0d0' : '#b070ff';
        props.put('r-crystal', { x, z, ry: rnd() * 6.28, h: 1.4 * cs, fit: { w: 1.2, d: 1.2 } }, () => crystals(glow, x, z, { s: cs, color: col, rnd: srnd }));
        lights.add({ x: x - run.nx * 0.6, y: 0.8, z: z - run.nz * 0.6, r: 4.2, color: '#40d8c8', intensity: 0.85, flicker: 0.06 });
      }
    }
  }
  // ---- foreground framing: dark rock formations rising from the abyss beyond the near walls (low: they frame, never hide the floor)
  const rocks = createBuilder(prng((ch.seed || 1) * 5 + 1));
  for (const run of runs) {
    if (run.side !== 'near') continue;
    for (const p of pointsAlong(run, 2.8, -0.6)) {
      const d = 2.6 + rnd() * 1.6;
      rockCluster(rocks, p.x + run.nx * d, p.z + run.nz * d, { s: 0.7 + rnd() * 0.5, y0: -3.2, top: -0.9 + rnd() * 1.2, rnd, hull });
    }
  }

  // ---- hazards (axis-aligned rects): molten gold channels, water, venom
  for (const h of ch.hazards || []) {
    const w = h.x1 - h.x0;
    const d = h.z1 - h.z0;
    const cx = (h.x0 + h.x1) / 2;
    const cz = (h.z0 + h.z1) / 2;
    const S = kitShapes();
    if (h.kind === 'gold') group.add(goldRect(h.x0, h.z0, h.x1, h.z1, 0.025, materials));
    else if (h.kind !== 'edge') {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), h.kind === 'venom' ? materials.water('#9cff6a', '#2f6a1a') : materials.water('#7fe8e0', '#1f6a7a'));
      m.rotation.x = -Math.PI / 2;
      m.position.set(cx, 0.03, cz);
      m.userData.dynamic = true;
      group.add(m);
    }
    // a crusted black lip around the channel, just proud of the floor
    for (const [x, z, sx, sz] of [[cx, h.z0 - 0.06, w + 0.24, 0.12], [cx, h.z1 + 0.06, w + 0.24, 0.12], [h.x0 - 0.06, cz, 0.12, d], [h.x1 + 0.06, cz, 0.12, d]]) stone.add(S.box, { x, y: 0.05, z, sx, sy: 0.1, sz, color: '#1a1020', ao: false });
    if (h.kind === 'gold') {
      const n = Math.max(1, Math.round(Math.max(w, d) / 3.5));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        lights.add({ x: w > d ? h.x0 + w * t : cx, y: 0.5, z: w > d ? cz : h.z0 + d * t, r: 5.5, color: '#ff7a1e', intensity: 1.6, flicker: 0.15 });
      }
    }
  }

  // ---- beyond the parapets: rivers of molten gold and the ruined colonnade (not on the arrival ledge: there the ledge looks over the depths)
  if (!arrival) {
    for (const side of [-1, 1]) {
      // a river of molten gold between the platform's cliff and the outer bank, its banks white-hot
      const x = side < 0 ? minX - 2.0 : maxX + 2.0;
      const pts = [];
      for (let z = minZ - 7; z <= maxZ + 7; z += 0.8) pts.push({ x: x + Math.sin(z * 0.35 + side) * 0.3, z });
      group.add(goldStrip(pts, 2.3, -0.9, materials));
      for (let z = minZ; z <= maxZ; z += 4.0) lights.add({ x: x - side * 0.6, y: 0.3, z, r: 8, color: '#ff7a1e', intensity: 1.9, flicker: 0.12 });
      // the outer bank: a ledge with a colonnade (only on a far side: on a near side it would hide the room), banners from the beams
      const near = sideOf(side, 0) === 'near';
      const bank = side < 0 ? minX - 3.4 : maxX + 3.4;
      const S = kitShapes();
      stone.add(S.box, { x: bank + side * 1.1, y: -0.75, z: (minZ + maxZ) / 2, sx: 2.6, sy: 1.5, sz: maxZ - minZ + 12, color: pal.dark, ao: false });
      const bankRock = cliff(
        [{ x: bank - side * 0.2, z: minZ - 6 }, { x: bank + side * 2.4, z: minZ - 6 }, { x: bank + side * 2.4, z: maxZ + 6 }, { x: bank - side * 0.2, z: maxZ + 6 }],
        materials, materials.quality, { top: -1.5, course: 0.3, depth: 9, taper: 0.3, jag: 0.4, rnd, tint: '#c8b8d0' },
      );
      if (bankRock) {
        group.add(bankRock.mesh);
        skirts.push(bankRock);
      }
      let prev = null;
      for (let z = minZ - 3; z <= maxZ + 4; z += 4.2) {
        const broken = near || rnd() < 0.3;
        if (broken) brokenPillar(stone, bank + side * 0.4, z, { h: near ? 1.0 : 1.6, r: 0.55, pal, rnd, hull });
        else pillar(stone, bank + side * 0.4, z, { h: 5.6, r: 0.55, pal, rnd, hull });
        if (prev && !broken && !prev.broken) {
          stone.add(S.box, { x: bank + side * 0.4, y: 5.75, z: (z + prev.z) / 2, sx: 1.3, sy: 0.55, sz: z - prev.z + 1.2, color: pal.b });
          stone.add(S.box, { x: bank + side * 0.4, y: 6.1, z: (z + prev.z) / 2, sx: 1.45, sy: 0.14, sz: z - prev.z + 1.4, color: pal.trim, jitter: 0.03 });
          if (rnd() < 0.7) banner(cloth, bank + side * 0.4 - side * 0.68, 5.45, (z + prev.z) / 2, { ry: Math.PI / 2, color: rnd() < 0.5 ? pal.cloth : '#7a1f52', trim: pal.trim, h: 1.8 + rnd() * 0.8 });
        }
        prev = { z, broken };
      }
    }
  }
  // the far side beyond the wall: a raised terrace and a second tier of ruins behind the gates (the top of the screen when at the doors)
  {
    const S = kitShapes();
    const zf = minZ - 3.2;
    stone.add(S.box, { x: c.x, y: -0.4, z: zf - 1, sx: maxX - minX + 14, sy: 1.6, sz: 5, color: pal.dark, ao: false });
    for (let x = minX - 4; x <= maxX + 4; x += 3.1) {
      if (exits.some((e) => Math.abs(e.x - x) < 2.4)) continue;
      if (rnd() < 0.35) brokenPillar(stone, x, zf, { h: 2.4, r: 0.55, pal, rnd, hull });
      else pillar(stone, x, zf, { h: 6.2, r: 0.55, pal, rnd, hull });
    }
  }

  // ---- assemble: merged stone, ink hull, cloth, flames
  const stoneGeo = stone.build();
  if (stoneGeo) {
    const m = new THREE.Mesh(stoneGeo, materials.paint({ color: '#ffffff', vertexColors: true, ink: 0.6, brush: 0.5, rim: 1, edges: 0.95 }));
    m.name = 'stone';
    group.add(m);
  }
  const altGeo = alt.build();
  if (altGeo) {
    const m = new THREE.Mesh(altGeo, materials.paint({ color: '#ffffff', vertexColors: true, ink: 0.45, brush: 0.5, rim: 1, edges: 0.7 }));
    m.name = 'stand-ins';
    group.add(m);
  }
  const glowGeo = glow.build();
  if (glowGeo) {
    const m = new THREE.Mesh(glowGeo, materials.paint({ color: '#ffffff', vertexColors: true, emissive: '#1c5a58', rim: 1.8, ink: 0.3, brush: 0.1, halftone: 0.3 }));
    m.name = 'crystals';
    group.add(m);
  }
  const rockGeo = rocks.build();
  if (rockGeo) {
    const m = new THREE.Mesh(rockGeo, materials.paint({ color: '#ffffff', vertexColors: true, ink: 0.8, brush: 0.45, rim: 1.6, halftone: 1, shade: '#2a1a3a' }));
    m.name = 'framing';
    group.add(m);
  }
  const hullGeo = hull?.build();
  if (hullGeo) group.add(new THREE.Mesh(hullGeo, materials.hull(0.04)));
  const clothGeo = cloth.build();
  if (clothGeo) group.add(new THREE.Mesh(clothGeo, materials.paint({ color: '#ffffff', vertexColors: true, side: THREE.DoubleSide, ink: 0.2, brush: 0.5, rim: 0.6 })));
  const fl = flames.build();
  if (fl) group.add(fl);

  const gates = createGates(gateSpecs, materials, lights, { fx: cfg.msaa ? 'full' : 'lite' });
  group.add(gates.group);

  return {
    group,
    floor,
    gates,
    waitsFor: [...props.waitsFor],
    update(dt, time, run, player) {
      gates.update(dt, time, run?.doors || null, player || null);
    },
    dispose() {
      gates.dispose();
      floor.dispose();
      for (const k of skirts) materials.release(k.material);
    },
  };
}

/** Does an obstacle of the chamber sit within `r` of (x, z)? */
function blocked(ch, x, z, r) {
  return (ch.obstacles || []).some((o) => Math.hypot(o.x - x, o.z - z) < r + (o.r || 0.6)) || (ch.exits || []).some((e) => Math.hypot(e.x - x, e.z - z) < r + 2);
}

/** The blessing shrine: a small mandapa (four posts, a domed roof) over an altar with a lotus, two lamps. */
function shrineLights(x, z, { flames, lights }) {
  for (const sx of [-1, 1]) flames.add(x + sx * 0.6, 0.6, z + 0.95, 0.16, { tone: 'candle' });
  lights.add({ x, y: 1.4, z: z + 0.6, r: 5, color: '#ffb060', intensity: 0.8, flicker: 0.3 });
}

function shrine(b, x, z, { pal, rnd, flames, lights, lit = true }) {
  const S = kitShapes();
  const P = place(x, 0, z);
  b.add(S.box, { parent: P, y: 0.15, sx: 2.4, sy: 0.3, sz: 2.4, color: pal.dark });
  b.add(S.box, { parent: P, y: 0.36, sx: 2.1, sy: 0.12, sz: 2.1, color: pal.trim, jitter: 0.03 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(S.cyl8, { parent: P, x: sx * 0.85, y: 1.5, z: sz * 0.85, sx: 0.22, sy: 2.3, sz: 0.22, color: pal.c });
  b.add(S.box, { parent: P, y: 2.72, sx: 2.3, sy: 0.22, sz: 2.3, color: pal.b });
  b.add(S.dome, { parent: P, y: 2.82, sx: 1.9, sy: 1.2, sz: 1.9, color: pal.a });
  b.add(S.kalasha, { parent: P, y: 3.38, s: 0.45, color: pal.trim });
  b.add(S.box, { parent: P, y: 0.75, sx: 0.8, sy: 0.6, sz: 0.8, color: pal.b });
  lily(b, x, z, 0.5, 1.08);
  for (const sx of [-1, 1]) b.add(S.bowl, { parent: P, x: sx * 0.6, y: 0.42, z: 0.95, s: 0.28, color: pal.bronze });
  if (lit) shrineLights(x, z, { flames, lights });
  void rnd;
}

/** A lotus (petals around a golden heart) at (x, z), radius r, height y. */
function lily(b, x, z, r = 0.5, y = 0.05) {
  const S = kitShapes();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.add(S.ball, { x: x + Math.cos(a) * r * 0.55, y: y + 0.08, z: z + Math.sin(a) * r * 0.55, sx: r * 0.4, sy: r * 0.22, sz: r * 0.9, ry: -a + Math.PI / 2, rx: -0.5, color: '#ff8fb8', ao: false });
  }
  b.add(S.ball, { x, y: y + 0.16, z, s: r * 0.4, color: '#f2c55a', ao: false });
}

/** Vishasura's dais: obsidian steps with a violet inlay ring, a great black cobra rearing behind, violet-flamed braziers. */
function vishasuraDais(b, x, z, { pal, flames, lights }) {
  const S = kitShapes();
  const P = place(x, 0, z);
  b.add(S.cyl8, { parent: P, y: 0.12, sx: 3.6, sy: 0.24, sz: 3.6, color: '#2a2034' });
  b.add(S.cyl8, { parent: P, y: 0.33, sx: 2.9, sy: 0.2, sz: 2.9, color: '#3a2c48' });
  const ring = new THREE.TorusGeometry(1.2, 0.045, 5, 32);
  b.add(ring, { parent: P, y: 0.44, rx: Math.PI / 2, color: '#b080ff', ao: false });
  ring.dispose();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.add(S.gem, { parent: P, x: Math.cos(a) * 1.55, y: 0.36, z: Math.sin(a) * 1.55, sx: 0.12, sy: 0.08, sz: 0.12, color: '#b080ff', ao: false });
  }
  serpent(b, x, z - 1.7, { s: 1.15, pal: { ...pal, dark: '#1e1626', trim: '#8a5ad0' }, metal: '#2e2438' });
  for (const sx of [-1, 1]) {
    const bx = x + sx * 1.9;
    const fl = brazier(b, bx, z - 0.6, { pal: { ...pal, bronze: '#4a3460', trim: '#a070e0', dark: '#1e1626' }, s: 0.85, tall: 1.2 });
    flames.add(fl.x, fl.y, fl.z, 0.5, { tone: 'violet', floor: 0 });
    lights.add({ x: fl.x, y: fl.y + 0.3, z: fl.z, r: 5.5, color: '#b070ff', intensity: 1.1, flicker: 0.4 });
  }
}