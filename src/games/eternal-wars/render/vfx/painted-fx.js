// Eternal Wars (vfx): the painted combat effects, built from the hand-painted atlas (painted.js) in three draw calls: the floor (decals
// that stay + rings and scorches that come and go), the telegraphs (telegraphs.js) and the air (slashes, hits, bursts, particles).
// createPaintedFx({ root, ctx }) -> { onEvent(type, d), update(sim, run, dt, alpha, player), flakes(...), embers(...), clear(), stats(), dispose() }
//
// What fires what (sim events, ARCHITECTURE.md):
//   swing      a painted crescent per combo step, laid in a plane round the prince (tilted toward the camera), turned along the swing,
//              ~1.25x the reach; strike 2 mirrors it; strike 3 is the heavy double arc. Tinted by the giver of the held strike blessing
//              (the bare Khadga is white-hot gold; Agni keeps the painted fire).
//   hit        a star that pops and is eaten (bigger and doubled for heavy/crit), painted shards flung along the blade, per element
//              (crackle for lightning, spray for water, crystals for shadow); blocked -> steel; the prince hurt -> red.
//   impact     by weight: heavy = a floor shock ring + dust; veryHeavy = a cracked star, a dust ring, a crack that stays, rock chips.
//   cast       per element at the hand (lightning crackle + floor ring, fire bloom frames + embers, water splash + drops, shadow burst +
//              tendril); the projectile itself is painted every frame (vajra, fireball, wave crest, dark crescent, white streak)
//   projectile-end  the fire bloom flipbook + embers + scorch; a lightning strike + ring; a splash + foam ring; crystals + venom + puddle
//   zone       the zone's body on the floor while it lives (scorch + flame tongues, whirlpool + foam, puddle + dark flames, crackle ring)
//   dash       a dust puff left behind + a skid mark;  slam  dust ring, shock ring, a crack that stays, rocks
//   kill       an ink splat and a spray of small spatters thrown away from the blow, ink drops that leave a spatter where they land; all of it
//              stays on the floor until the chamber changes (capped: the oldest fades first);  last-kill  a big painted burst
//   spawn      violet tendrils, smoke and a brief puddle;  chain  painted bolts between the foes;  heal  green twinkles
// Low tier: about half the particles. Reduced motion: no flashes, no overshoot, fewer and shorter effects.
import { FX_ATLAS } from './atlas-index.js';
import { ELEMENTS, GIVER_OF, RAMPS, el } from './catalog.js';
import { envIndex } from './envelope.js';
import { MODE, createPaintedLayer, createPaintedMaterial, loadPaintedTextures, rampLinear } from './painted.js';
import { slashTangent } from './slashes.js';
import { FLAME_KIND, createFlameLayer } from './flames.js';

const TAU = Math.PI * 2;
const FLOOR_Y = 0.022;
/**
 * Size multipliers (tuned against the reference: a hit star ~1.2x the prince's height, a heavy burst ~2x, an explosion or the last kill
 * 3-4x; splats wider than a body). AIR applies to every billboard, BODY to projectiles, BITS to particles. Gameplay-sized floor shapes
 * (zones, the slam) are drawn at their true radius.
 */
/** How far a strike arc's plane leans from the floor toward the camera (0 = flat on the floor, large = facing the screen). */
const SLASH_LEAN = 0.85;
/** How long a death's ink stays on the floor (s): the whole chamber (the decal pool's cap fades the oldest first; a new chamber clears it). */
export const SPLAT_LIFE = 1e5;
const WARM_FRAMES = 12;
export const FX_SCALE = Object.freeze({ air: 1.8, body: 1.65, bits: 1.7, flame: 1.5 });
/** Pool sizes (the low tier spawns about half as much into the same pools). */
export const PAINT_CAPS = Object.freeze({ air: 280, airNow: 40, floor: 48, decals: 220, floorNow: 28 });

// option sets used every frame (trails, motes, ticks): made once
const O = Object.freeze({
  hurtShards: Object.freeze({ speed: 7, life: 0.25, size: 0.36, stretch: 0.03, mode: 1 }),
  trailEmber: Object.freeze({ speed: 0.8, up: 0.8, grav: -1, drag: 2, life: 0.4, size: 0.2 }),
  trailDrop: Object.freeze({ speed: 2, up: 2.5, grav: 12, drag: 0.5, life: 0.45, size: 0.18, mode: 1, die: 1 }),
  trailPuff: Object.freeze({ speed: 0.3, up: 0.4, grav: 0, drag: 2, life: 0.4, size: 0.32 }),
  trailTwinkle: Object.freeze({ speed: 0.2, up: 0, grav: 0, life: 0.18, size: 0.3 }),
  mote: Object.freeze({ speed: 0.3, up: 0.8, grav: -0.5, drag: 1, life: 0.8, size: 0.2 }),
  moteTwinkle: Object.freeze({ speed: 0.3, up: 0.8, grav: -0.5, drag: 1, life: 0.8, size: 0.3 }),
  tick: Object.freeze({ speed: 0, up: 0.6, grav: 0, life: 0.2, size: 0.32 }),
});
const ID = {};
const idOf = (f, k) => (ID[`${f}:${k}`] ??= el(f, k));

export function createPaintedFx({ root, ctx }) {
  const R = {};
  for (const [k, v] of Object.entries(RAMPS)) R[k] = rampLinear(v);
  const E = {
    slash: envIndex('slash'), pop: envIndex('pop'), burst: envIndex('burst'), ring: envIndex('ring'), puff: envIndex('puff'),
    particle: envIndex('particle'), decal: envIndex('decal'), body: envIndex('body'), finale: envIndex('finale'), flip: envIndex('flip'),
  };
  const matAir = createPaintedMaterial({ map: null, erode: null });
  const matFloor = createPaintedMaterial({ map: null, erode: null, floor: true });
  const floor = createPaintedLayer({ material: matFloor, pools: { decals: PAINT_CAPS.decals, floor: PAINT_CAPS.floor }, immediate: PAINT_CAPS.floorNow, renderOrder: 1.5, name: 'ew-paint-floor' }); // over the room's own floor ornaments (renderOrder 1)
  const air = createPaintedLayer({ material: matAir, pools: { air: PAINT_CAPS.air }, immediate: PAINT_CAPS.airNow, renderOrder: 5, name: 'ew-paint-air', onLand: (x, z, vx, vz, w) => stainAt(x, z, vx, vz, w) });
  root.add(floor.mesh, air.mesh);
  // Agni's fire: the same painted flame as the room's braziers (vfx/flames.js), one more draw call, on the effects' clock (it slows with a hit-stop)
  const fire = createFlameLayer({ cap: 72, tier: () => ctx?.quality?.tier || 'medium' });
  root.add(fire.mesh);
  fire.mesh.renderOrder = 4.9; // under the painted air effects (a blast covers the tongues it leaves)
  // short-lived flames an event leaves (a fire blast): x, z, size, born, life, seed
  const bursts = [];
  for (let i = 0; i < 16; i++) bursts.push({ on: false, x: 0, z: 0, s: 1, born: 0, life: 1, seed: 0, glow: false });
  /** A short-lived painted flame on the floor (glow = the flame's big soft halo alone: the light of a blast). */
  function burstFlame(x, z, s, life, delay = 0, glow = false) {
    let b = bursts.find((q) => !q.on);
    if (!b) b = bursts.reduce((o, q) => (q.born < o.born ? q : o), bursts[0]);
    Object.assign(b, { on: true, x, z, s, born: clock + delay, life, seed: rand(), glow });
  }
  const pa = air.pools.air;
  const pan = air.pools.now;
  const pf = floor.pools.floor;
  const pd = floor.pools.decals;
  const pfn = floor.pools.now;
  let ready = false;
  let disposed = false;
  let warm = 0;
  let textures = null;
  loadPaintedTextures(FX_ATLAS, (t) => {
    if (disposed) {
      t?.map.dispose();
      t?.erode.dispose();
      return;
    }
    if (!t) return;
    textures = t;
    for (const m of [matAir, matFloor]) {
      m.uniforms.map.value = t.map;
      m.uniforms.erodeMap.value = t.erode;
    }
    ready = true;
  });

  // ------------------------------------------------------------------ helpers
  let rnd = 0x2545f491;
  const rand = () => {
    rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0;
    return rnd / 4294967296;
  };
  const tier = () => ctx?.quality?.tier || 'medium';
  const reduced = () => !!ctx?.quality?.reducedMotion;
  /** How many of n particles to spawn on this tier / setting. */
  const cnt = (n) => Math.max(1, Math.round(n * (tier() === 'low' ? 0.5 : tier() === 'high' ? 1.15 : 1) * (reduced() ? 0.6 : 1)));
  const lifeK = () => (reduced() ? 0.75 : 1);
  const sizeK = () => (reduced() ? 0.88 : 1);
  let decalSeq = 0;
  const decalY = () => FLOOR_Y + ((decalSeq++ % 12) * 0.0015);

  // one shared pair (no array per call)
  const WH = { w: 0, h: 0 };
  /** w, h (m) of element id with its longer side = size. */
  function fit(id, size) {
    const a = ELEMENTS[id].aspect;
    const s = size * sizeK();
    if (a >= 1) {
      WH.w = s;
      WH.h = s / a;
    } else {
      WH.w = s * a;
      WH.h = s;
    }
    return WH;
  }

  /** A camera-facing painted shape in the air. rot = the screen angle its painted direction should take. */
  function A(id, x, y, z, size, life, env, rot = 0, bias = 1.2) {
    fit(id, size * FX_SCALE.air);
    const i = air.spawn('air', id, MODE.BILL, x, y, z, WH.w, WH.h, life * lifeK(), env);
    pa.rot[i] = rot;
    pa.bias[i] = bias;
    pa.ink[i] = 0.55;
    return i;
  }
  /** Small stars popping round a big one a frame or two later: the stacked look of a heavy blow. */
  function cluster(x, z, n, spread) {
    for (let k = 0; k < cnt(n); k++) {
      const a = rand() * TAU;
      const r = spread * (0.5 + rand() * 0.5);
      const i = A(idOf('impact', rand() < 0.5 ? 1 : 0), x + Math.cos(a) * r, 0.8 + rand() * 0.8, z + Math.sin(a) * r * 0.7, 1.0 + rand() * 0.5, 0.16, E.pop, rand() * TAU);
      pa.age[i] = -(0.025 + rand() * 0.05);
    }
  }
  /** A shape lying on the floor (pool 'floor' or 'decals'); FLOORCAM keeps a perspective-painted shape square to the camera. */
  function F(id, x, z, size, life, env, { pool = 'floor', mode = MODE.FLOOR, rot = 0 } = {}) {
    fit(id, size);
    const i = floor.spawn(pool, id, mode, x, decalY(), z, WH.w, WH.h, life * (pool === 'decals' ? 1 : lifeK()), env);
    const p = pool === 'decals' ? pd : pf;
    p.rot[i] = rot;
    p.ink[i] = 0.6;
    return i;
  }
  /** The screen angle of a direction on the floor; whether it points left on screen (then mirror, so "up" stays up). */
  const ang = (dx, dz) => air.screenAngle(dx, 0, dz);
  /** The floor angle (FLOOR mode) of a world direction on the floor. */
  const floorAng = (dx, dz) => Math.atan2(-dz, dx);
  /** Aim a directional billboard along screen angle a, mirroring instead of turning upside down. */
  function aim(p, i, a) {
    if (Math.cos(a) < 0) {
      p.mirror[i] = -1;
      p.rot[i] = a;
    } else p.rot[i] = a;
  }

  /** Painted particles (greyscale sprites recoloured by a ramp). kind: 'shard'|'drop'|'ember'|'chip'|'flake'|'twinkle'|'puff'. */
  function particles(kind, n, x, y, z, ramp, { speed = 8, dirX = 0, dirZ = 0, spread = 1, up = 2, grav = 9, drag = 2.5, life = 0.3, size = 0.3, stretch = 0, spin = 0, die = 0, mode = MODE.BILL, rise = 0, stain = 0 } = {}) {
    const id = idOf('prim', kind);
    for (let k = 0; k < n; k++) {
      const a = rand() * TAU;
      const s = speed * (0.45 + rand() * 0.75);
      let vx = Math.cos(a) * s;
      let vz = Math.sin(a) * s;
      if (dirX || dirZ) {
        vx = vx * spread + dirX * s;
        vz = vz * spread + dirZ * s;
      }
      const sz = size * FX_SCALE.bits * (0.7 + rand() * 0.6);
      fit(id, sz);
      const i = air.spawn('air', id, mode, x, y, z, WH.w, WH.h, life * (0.6 + rand() * 0.7) * lifeK(), E.particle);
      air.vel('air', i, vx, up * (0.4 + rand()) + rise, vz, grav, drag);
      pa.stretch[i] = stretch;
      pa.spin[i] = spin ? (rand() - 0.5) * 2 * spin : 0;
      pa.rot[i] = rand() * TAU;
      pa.die[i] = die;
      pa.stain[i] = stain;
      pa.bias[i] = 1.0;
      air.ramp('air', i, ramp);
    }
  }

  function strikeGiver() {
    const bl = ctx?.run?.state?.blessings;
    if (!bl) return null;
    for (let i = 0; i < bl.length; i++) if (bl[i] && bl[i].slot === 'strike') return bl[i].giver || null;
    return null;
  }
  /** The recolour of a giver's work (null = keep the painted fire). */
  const giverRamp = (g) => (g === 'agni' ? null : R[g] || R.khadga);

  /**
   * The explosion: a dense cluster of round flat painted blobs with dark ink outlines (the 'blast' flipbook: a hot core, the cluster
   * growing, its biggest with flying chunks, then curling smoke with embers, then wisps), at 12-ish frames a second like a 2D film.
   * size = the frame's longer side (m, before FX_SCALE.air); ramp recolours it (null = the painted fire).
   */
  function blast(x, z, size, life, { y = 1.0, delay = 0, ramp = null, rot = (rand() - 0.5) * 0.4 } = {}) {
    const i = A(idOf('blast', 0), x, y, z, size, life, E.flip, rot, 2.2);
    pa.frames[i] = 8;
    pa.ink[i] = 0.35;
    if (rand() < 0.5) pa.mirror[i] = -1;
    if (delay) pa.age[i] = -delay;
    if (ramp) air.ramp('air', i, ramp);
    return i;
  }

  // ------------------------------------------------------------------ strikes
  const lastSwing = { combo: 1, heavy: false, x: 0, z: 0, fx: 0, fz: 1, t: -9 };
  let clock = 0;
  const SL = { combo1: [0, 0, 6], combo2: [1, 2, 0], heavy: [5, 7] };
  // each weapon's own blow: the big crescent belongs to the blades (the khadga, the gada's swings, the urumi's lashes); a shot or a throw
  // (the dhanush, the chakra) is its projectile and nothing more; a short thrust (the katar's jabs) is a quick streak off the knuckles; a
  // blow that lands as a circle (the gada's smash, the urumi's spin) is a ring on the floor
  function strike(d) {
    const wpn = d.weapon || 'khadga';
    if (d.shape === 'proj') return;
    if (wpn === 'urumi' && d.shape === 'arc') return; // the urumi's own steel ribbons ARE its lash (moves/urumi-blade.js); a crescent hid them
    if (wpn !== 'khadga' && d.shape === 'rect' && !d.dash) return jab(d);
    if (wpn !== 'khadga' && d.shape === 'circle') return ringBlow(d, wpn);
    return blade(d);
  }
  function jab(d) {
    const fx = d.fx || 0;
    const fz = d.fz ?? 1;
    const a = ang(fx, fz);
    const reach = d.range || 1.6;
    const j = A(idOf('slash', 4), d.x + fx * reach * 0.6, 1.05, d.z + fz * reach * 0.6, reach * 0.85, 0.12, E.slash, a, 1.3);
    aim(pa, j, a);
    pa.wipe[j] = 0.85;
    air.ramp('air', j, giverRamp(strikeGiver()));
  }
  function ringBlow(d, wpn) {
    const fx = d.fx || 0;
    const fz = d.fz ?? 1;
    const ahead = d.ahead || 0;
    const r = d.r || 2;
    const cx = d.x + fx * ahead;
    const cz = d.z + fz * ahead;
    if (wpn === 'gada') return bruteSlam({ x: cx, z: cz, r }); // the mace meets the stone: the same crushing blow as the brute's
    // a spin: a ring of the blade's light around him (not the urumi's: its whirling ribbons draw the circle), glints flung out along it
    if (wpn !== 'urumi') F(idOf('impact', 4), cx, cz, r * 2.1, 0.3, E.ring, { mode: MODE.FLOORCAM });
    particles('twinkle', cnt(6), cx, 1.0, cz, R.spark, { speed: 5, up: 0.5, grav: 0, drag: 3, life: 0.25, size: 0.36 });
  }
  function blade(d) {
    const heavy = !!d.heavy || (d.combo || 1) >= 3;
    let fx = d.fx || 0;
    let fz = d.fz ?? 1;
    const l = Math.hypot(fx, fz) || 1;
    fx /= l;
    fz /= l;
    const reach = d.range || (heavy ? 2.5 : 2.1);
    const pick = heavy ? SL.heavy : d.combo === 2 ? SL.combo2 : SL.combo1;
    const k = pick[Math.floor(rand() * pick.length)];
    const id = idOf('slash', k);
    const e = ELEMENTS[id];
    // the plane: halfway between the floor and the screen (its normal = up blended toward the camera), so a swing reads in every
    // direction; P = the facing laid in that plane, Q = N x P = the prince's local +x (the sweep runs -Q -> +Q, strike 2 the other way)
    const cam = air.cam;
    let Nx = -cam.fx * SLASH_LEAN;
    let Ny = 1 - cam.fy * SLASH_LEAN;
    let Nz = -cam.fz * SLASH_LEAN;
    let nl = Math.hypot(Nx, Ny, Nz) || 1;
    Nx /= nl;
    Ny /= nl;
    Nz /= nl;
    const fn = fx * Nx + fz * Nz;
    let Px = fx - fn * Nx;
    let Py = -fn * Ny;
    let Pz = fz - fn * Nz;
    nl = Math.hypot(Px, Py, Pz) || 1;
    Px /= nl;
    Py /= nl;
    Pz /= nl;
    const Qx = Ny * Pz - Nz * Py;
    const Qy = Nz * Px - Nx * Pz;
    const Qz = Nx * Py - Ny * Px;
    const sweep = d.combo === 2 && !heavy ? -1 : 1;
    // size: uniform (the painted stroke keeps its proportions); the longer extent ~2.5x the reach, placed so the bulge reaches ~1.25x
    // the reach in front: the dry-brush tails wrap back round the prince
    const sb = Math.abs(Math.sin(e.dir));
    const cb = Math.abs(Math.cos(e.dir));
    const lat = e.w * sb + e.h * cb;
    const dep = e.w * cb + e.h * sb;
    // (the reference's crescent: about 1.5-2x the hero's height, bold ~130 ms then thinned out by ~190 ms; it was 2.45-2.75x the reach and
    // hid the prince behind it)
    const sx = (reach * (heavy ? 1.95 : 1.65) * sizeK()) / Math.max(lat, dep * 0.8);
    const sy = sx;
    const life = (heavy ? 0.23 : 0.17) * lifeK();
    const ahead = reach * (heavy ? 1.15 : 1.05) - (dep * sx) / 2;
    const cx = d.x + fx * ahead;
    const cz = d.z + fz * ahead;
    const i = air.spawn('air', id, MODE.PLANE, cx, heavy ? 0.8 : 0.95, cz, e.w * sx, e.h * sy, life, E.slash);
    air.axes('air', i, Px, Py, Pz, Qx, Qy, Qz);
    pa.mirror[i] = sweep;
    // it keeps turning a little along the swing while it is eaten from its tail
    pa.rot[i] = -sweep * 0.22;
    pa.spin[i] = sweep * (heavy ? 1.3 : 1.7);
    pa.wipe[i] = 0.75;
    pa.ink[i] = 0.7;
    pa.bias[i] = 1.4;
    const giver = strikeGiver();
    air.ramp('air', i, giverRamp(giver));
    const a = ang(fx, fz);
    if (d.shape === 'rect' || d.dash) {
      // a lunge (the heavy third strike, the dash-strike): a thrust streak driven along the facing on top of the arc
      const j = A(idOf('slash', 4), d.x + fx * reach * 0.75, heavy ? 0.85 : 0.95, d.z + fz * reach * 0.75, reach * (heavy ? 1.55 : 1.3), heavy ? 0.24 : 0.2, E.slash, a, 1.5);
      aim(pa, j, a);
      pa.wipe[j] = 0.8;
      air.ramp('air', j, giverRamp(giver));
      if (d.dash) {
        const k = A(idOf('dust', 0), d.x - fx * 0.5, 0.3, d.z - fz * 0.5, 1.5, 0.4, E.puff, ang(-fx, -fz), 1.0);
        aim(pa, k, ang(-fx, -fz));
      }
    }
    if (heavy && !reduced()) {
      // the heavy blow drags a ring of grit across the floor in front
      F(idOf('impact', 4), d.x + fx * reach * 0.75, d.z + fz * reach * 0.75, reach * 1.8, 0.3, E.ring, { mode: MODE.FLOORCAM });
    }
    if (giver && RIDE[giver]) rideArc(d.x, d.z, fx, fz, reach, sweep, heavy, giver);
  }

  /** A strike blessing's element rides the blade: bits of it strewn along the swing's arc, following the sweep. */
  const RIDE = { indra: 1, agni: 1, varuna: 1, vishasura: 1 };
  function rideArc(x, z, fx, fz, reach, sweep, heavy, giver) {
    const n = cnt(heavy ? 6 : 4);
    const a0 = Math.atan2(fz, fx);
    for (let k = 0; k < n; k++) {
      const u = n > 1 ? k / (n - 1) : 0.5;
      const phi = a0 + (u * 2 - 1) * 1.05 * sweep;
      const ox = Math.cos(phi);
      const oz = Math.sin(phi);
      const px = x + ox * reach * 0.95;
      const pz = z + oz * reach * 0.95;
      const delay = u * 0.07;
      const n0 = pa.n;
      if (giver === 'indra') {
        const b = A(idOf('lightning', rand() < 0.5 ? 0 : 7), px, 1.0, pz, 0.55, 0.13, E.pop, rand() * TAU);
        if (rand() < 0.5) pa.mirror[b] = -1;
        if (k % 2 === 0) particles('twinkle', 1, px, 1.05, pz, R.bolt, O.trailTwinkle);
      } else if (giver === 'agni') {
        particles('ember', 2, px, 0.95, pz, R.ember, { speed: 2.5, dirX: ox, dirZ: oz, spread: 0.7, up: 1.6, grav: -1.5, drag: 2, life: 0.55, size: 0.24 });
      } else if (giver === 'varuna') {
        particles('drop', 2, px, 1.0, pz, R.water, { speed: 4.2, dirX: ox, dirZ: oz, spread: 0.6, up: 2.6, grav: 13, drag: 0.6, life: 0.55, size: 0.2, mode: MODE.VEL, die: 1 });
      } else {
        particles('puff', 1, px, 1.0, pz, R.violet, { speed: 1.0, dirX: ox, dirZ: oz, spread: 0.5, up: 0.6, grav: 0, drag: 2.5, life: 0.45, size: 0.36 });
        if (k % 2) particles('drop', 1, px, 1.0, pz, R.venom, { speed: 3, dirX: ox, dirZ: oz, up: 2, grav: 12, drag: 0.6, life: 0.5, size: 0.17, mode: MODE.VEL, die: 1 });
      }
      for (let q = n0; q < pa.n; q++) pa.age[q] = -delay;
    }
  }

  // ------------------------------------------------------------------ hits
  const tan = { x: 0, z: 0, drop: 0 };
  const ELEMENT_RAMP = { physical: 'spark', fire: 'ember', lightning: 'bolt', water: 'water', shadow: 'violet', venom: 'venom' };
  /** The colour a foe's debris and the embers of its dissolving body take (its own palette). */
  const KIND_RAMP = { spear: 'bronze', brute: 'ember', dancer: 'violet', boss: 'khadga', dummy: 'stone' };
  function hit(d, player) {
    const y = d.target === 'player' ? 1.1 : 1.0;
    if (d.target === 'player') {
      if (d.source === 'zone' || d.source === 'hazard' || d.source === 'status') return;
      const i = A(idOf('impact', 0), d.x, y, d.z, 1.2, 0.16, E.pop, rand() * TAU);
      air.ramp('air', i, R.red);
      particles('shard', cnt(5), d.x, y, d.z, R.red, O.hurtShards);
      return;
    }
    if (d.blocked) {
      const i = A(idOf('impact', 1), d.x, y, d.z, 0.85, 0.14, E.pop, rand() * TAU);
      air.ramp('air', i, R.steel);
      particles('chip', cnt(4), d.x, y, d.z, R.steel, { speed: 6, up: 3, grav: 12, life: 0.4, size: 0.16, spin: 12 });
      particles('twinkle', 1, d.x, y + 0.15, d.z, R.spark, { speed: 0, up: 0, grav: 0, life: 0.18, size: 0.5 });
      return;
    }
    const elem = d.element || 'physical';
    const ramp = R[ELEMENT_RAMP[elem]] || R.spark;
    if (d.source === 'status' || d.source === 'zone' || d.source === 'hazard') {
      // a burn / zone tick: a small flicker, no star (it must not shout over the blows)
      particles('twinkle', 1, d.x, y + (rand() - 0.5) * 0.4, d.z, ramp, O.tick);
      return;
    }
    const big = !!(d.heavy || d.crit);
    // which way the blow travels: along the swing's arc for a strike, away from the prince otherwise
    let ux = d.x - player.x;
    let uz = d.z - player.z;
    const ul = Math.hypot(ux, uz) || 1;
    ux /= ul;
    uz /= ul;
    let bx = ux;
    let bz = uz;
    if (d.source === 'strike' && clock - lastSwing.t < 0.3) {
      slashTangent(lastSwing, d.x, d.z, tan);
      bx = tan.x * 0.85 + ux * 0.4;
      bz = tan.z * 0.85 + uz * 0.4;
      const bl = Math.hypot(bx, bz) || 1;
      bx /= bl;
      bz /= bl;
    }
    const a = ang(bx, bz);
    if (elem === 'lightning') {
      A(idOf('lightning', 6), d.x, y, d.z, big ? 1.6 : 1.15, 0.16, E.pop, rand() * TAU);
    } else if (elem === 'water') {
      const i = A(idOf('water', 3), d.x, y, d.z, big ? 1.6 : 1.2, 0.2, E.pop, a);
      aim(pa, i, a);
    } else if (elem === 'shadow') {
      A(idOf('shadow', 6), d.x, y - 0.1, d.z, big ? 1.6 : 1.2, 0.2, E.pop, 0);
    } else if (big) {
      A(idOf('impact', 7), d.x, y, d.z, 1.75, 0.2, E.pop, rand() * TAU);
    } else if (rand() < 0.5) {
      A(idOf('impact', 1), d.x, y, d.z, 1.15, 0.15, E.pop, rand() * TAU);
    } else {
      A(idOf('impact', 0), d.x, y, d.z, 1.25, 0.15, E.pop, a);
    }
    if (big) {
      const i = A(idOf('impact', 2), d.x + bx * 0.3, y, d.z + bz * 0.3, 2.1, 0.22, E.burst, a);
      if (elem !== 'physical' && elem !== 'fire') air.ramp('air', i, ramp);
    }
    particles('shard', cnt(big ? 7 : 4), d.x, y, d.z, ramp, { speed: big ? 12 : 9, dirX: bx, dirZ: bz, spread: 0.55, up: 2, grav: 8, drag: 3, life: 0.26, size: big ? 0.5 : 0.4, stretch: 0.025, mode: MODE.VEL });
    // ink flung off the foe along the blow: drops that spatter where they land (a heavy blow also sprays the floor at once)
    if (d.target !== 'player') {
      particles('drop', cnt(big ? 4 : 2), d.x, y * 0.9, d.z, R.ink, { speed: big ? 5.5 : 4, dirX: bx * 0.7, dirZ: bz * 0.7, spread: 0.6, up: 2.5, grav: 15, drag: 0.6, life: 1.0, size: 0.2, mode: MODE.VEL, die: 1, stain: 1 });
      if (big) spatter(d.x, d.z, bx, bz, 4, 1.9);
    }
  }

  function impact(d) {
    const w = d.weight;
    if (w === 'heavy') {
      F(idOf('impact', 4), d.x, d.z, 3.4, 0.32, E.ring, { mode: MODE.FLOORCAM });
      cluster(d.x, d.z, 2, 0.9);
    } else if (w === 'veryHeavy') {
      A(idOf('impact', 5), d.x, 1.0, d.z, 2.5, 0.3, E.burst, rand() * TAU, 1.6);
      cluster(d.x, d.z, 3, 1.2);
      F(idOf('impact', 4), d.x, d.z, 5.0, 0.4, E.ring, { mode: MODE.FLOORCAM });
      F(idOf('dust', 1), d.x, d.z, 5.0, 0.55, E.ring, { rot: rand() * TAU });
      F(idOf('dust', 3), d.x, d.z, 3.4, 5, E.decal, { pool: 'decals', rot: rand() * TAU });
      particles('chip', cnt(6), d.x, 0.4, d.z, R.stone, { speed: 6, up: 5, grav: 16, drag: 1, life: 0.6, size: 0.22, spin: 14 });
    }
  }

  // ------------------------------------------------------------------ deaths
  /** An ink splat that stays: a pool under the body, a spatter thrown along the blow (dx, dz), a trail of drops. */
  function inkSplat(x, z, big, dx = 0, dz = 0) {
    const s = big ? 3.6 : 2.6;
    const i = F(idOf('decal', 2), x, z, s, SPLAT_LIFE + rand() * 0.8, E.decal, { pool: 'decals', mode: MODE.FLOORCAM, rot: (rand() - 0.5) * 0.5 });
    if (rand() < 0.5) pd.mirror[i] = -1;
    pd.ink[i] = 0.2;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) {
      const a = rand() * TAU;
      dx = Math.cos(a);
      dz = Math.sin(a);
    } else {
      dx /= l;
      dz /= l;
    }
    // the spatter: the painted splash, inked, its drops pointing along the blow
    const j = F(idOf('impact', 3), x + dx * s * 0.45, z + dz * s * 0.45, s * 1.05, SPLAT_LIFE - 0.5 + rand() * 0.6, E.decal, { pool: 'decals', rot: floorAng(dx, dz) });
    floor.ramp('decals', j, R.inkFloor);
    pd.ink[j] = 0.2;
    // drops flung further out along the blow
    const n = tier() === 'low' ? 2 : 4;
    for (let k = 0; k < n; k++) {
      const r = s * (0.7 + rand() * 0.7);
      const side = (rand() - 0.5) * 0.9;
      const px = x + (dx - dz * side) * r;
      const pz = z + (dz + dx * side) * r;
      F(idOf('decal', 2), px, pz, 0.35 + rand() * 0.45, SPLAT_LIFE - 1 + rand(), E.decal, { pool: 'decals', mode: MODE.FLOORCAM, rot: rand() * TAU });
    }
  }
  /** A flying ink drop hit the floor: it leaves a spatter there, thrown along its flight (a streak when it was fast). */
  let stainsThisFrame = 0;
  function stainAt(x, z, vx, vz, w) {
    if (stainsThisFrame++ > 10) return;
    const sp = Math.hypot(vx, vz);
    const rot = sp > 0.3 ? floorAng(vx, vz) : rand() * TAU;
    const fast = sp > 2.2;
    const size = Math.min(0.75, (fast ? 0.42 : 0.3) + w * 0.7 + rand() * 0.15);
    const j = F(idOf('prim', fast && rand() < 0.5 ? 'drop' : 'blot'), x, z, size, SPLAT_LIFE, E.decal, { pool: 'decals', rot });
    floor.ramp('decals', j, R.inkFloor);
    pd.ink[j] = 0.15;
  }
  /**
   * The spray of a blow: n small ink spatters strewn across the floor in a cone away from it (dx, dz), the far ones a beat later (as if
   * thrown), each thrown along its own line. They stay with the chamber's other ink.
   */
  function spatter(x, z, dx, dz, n, reach) {
    let l = Math.hypot(dx, dz);
    if (l < 1e-3) {
      const a = rand() * TAU;
      dx = Math.cos(a);
      dz = Math.sin(a);
      l = 1;
    }
    const a0 = Math.atan2(dz / l, dx / l);
    for (let k = 0; k < cnt(n); k++) {
      const g = (rand() + rand() + rand() - 1.5) * 1.1; // a bell: most go straight along the blow
      const a = a0 + g;
      const f = 0.22 + Math.pow(rand(), 0.75) * 0.78;
      const dist = reach * f;
      const ux = Math.cos(a);
      const uz = Math.sin(a);
      const small = f > 0.6;
      const size = (small ? 0.2 + rand() * 0.25 : 0.35 + rand() * 0.4) * (reach / 2.6);
      const j = F(idOf('prim', small && rand() < 0.45 ? 'drop' : 'blot'), x + ux * dist, z + uz * dist, size, SPLAT_LIFE, E.decal, { pool: 'decals', rot: floorAng(ux, uz) });
      floor.ramp('decals', j, R.inkFloor);
      pd.ink[j] = 0.15;
      pd.age[j] = -dist / 11; // lands as if thrown
    }
  }
  function kill(d, player) {
    const big = !!d.boss || d.kind === 'brute';
    const dx = player ? d.x - player.x : 0;
    const dz = player ? d.z - player.z : 0;
    inkSplat(d.x, d.z, big, dx, dz);
    spatter(d.x, d.z, dx, dz, big ? 12 : 8, big ? 3.4 : 2.6);
    A(idOf('impact', 3), d.x, 0.9, d.z, big ? 2.0 : 1.5, 0.24, E.pop, ang(dx, dz), 1.4);
    // a brief white flash at the heart of it, debris of the foe's own colour
    const fl = A(idOf('impact', 7), d.x, 1.0, d.z, big ? 1.9 : 1.3, big ? 0.18 : 0.12, E.pop, rand() * TAU, 1.8);
    air.ramp('air', fl, R.flash);
    const kr = R[KIND_RAMP[d.kind]] || R.ember;
    particles('chip', cnt(big ? 7 : 4), d.x, 0.9, d.z, kr, { speed: 5, dirX: (dx / (Math.hypot(dx, dz) || 1)) * 0.4, dirZ: (dz / (Math.hypot(dx, dz) || 1)) * 0.4, up: 4.5, grav: 16, drag: 0.8, life: 0.75, size: 0.2, spin: 14 });
    const l = Math.hypot(dx, dz) || 1;
    particles('drop', cnt(big ? 12 : 8), d.x, 0.9, d.z, R.ink, { speed: big ? 6 : 4.5, dirX: (dx / l) * 0.6, dirZ: (dz / l) * 0.6, spread: 0.8, up: 4, grav: 15, drag: 0.6, life: 1.2, size: 0.24, mode: MODE.VEL, die: 1, stain: 1 });
  }
  function lastKill(d) {
    const big = reduced() ? 0.8 : 1;
    // the room's last foe goes up in a great painted burst: a blob cluster, two more off it, the white star flash, a gold ring
    burstFlame(d.x, d.z, 2.4 * big, 0.8, 0, true);
    blast(d.x, d.z, 3.8 * big, 1.0, { y: 1.45 });
    for (let k = 0; k < (tier() === 'low' ? 1 : 2); k++) {
      const a = rand() * TAU;
      blast(d.x + Math.cos(a) * 1.3, d.z + Math.sin(a) * 1.0, 2.0 * big, 0.8, { y: 1.5 + rand() * 0.6, delay: 0.08 + k * 0.09 });
    }
    A(idOf('impact', 7), d.x, 1.1, d.z, 3.4 * big, 0.3, E.finale, rand() * TAU, 2.6);
    const r = F(idOf('slash', 3), d.x, d.z, 9.5 * big, 0.75, E.ring, { rot: rand() * TAU });
    floor.ramp('floor', r, R.khadga);
    pf.spin[r] = 2.2;
    F(idOf('dust', 1), d.x, d.z, 7.5 * big, 0.85, E.ring, { rot: rand() * TAU });
    particles('shard', cnt(16), d.x, 1.0, d.z, R.spark, { speed: 15, up: 3, grav: 6, drag: 2.5, life: 0.5, size: 0.6, stretch: 0.02, mode: MODE.VEL });
    particles('twinkle', cnt(6), d.x, 1.2, d.z, R.spark, { speed: 4, up: 3, grav: 0, drag: 2, life: 0.7, size: 0.45, spin: 4 });
  }

  // ------------------------------------------------------------------ movement
  function dash(d) {
    const fx = d.fx || 0;
    const fz = d.fz ?? 1;
    // the puff is kicked back (its painted motion points away from the dash), the skid lies along the dash
    const a = ang(-fx, -fz);
    const i = A(idOf('dust', 0), d.x - fx * 0.2, 0.35, d.z - fz * 0.2, 1.7, 0.5, E.puff, a, 1.0);
    aim(pa, i, a);
    F(idOf('dust', 6), d.x + fx * 0.8, d.z + fz * 0.8, 3.2, 1.4, E.decal, { rot: floorAng(fx, fz) });
    particles('puff', cnt(3), d.x, 0.2, d.z, R.dust, { speed: 1.6, dirX: -fx, dirZ: -fz, spread: 0.6, up: 0.5, grav: 0, drag: 3, life: 0.55, size: 0.42 });
  }
  function slam(d) {
    const r = d.r || 2;
    const full = (d.charge ?? 0) >= 0.95;
    F(idOf('dust', 1), d.x, d.z, r * 2.3, 0.6, E.ring, { rot: rand() * TAU });
    F(idOf('impact', 4), d.x, d.z, r * 2.1, 0.35, E.ring, { mode: MODE.FLOORCAM });
    F(rand() < 0.5 ? idOf('dust', 3) : idOf('decal', 0), d.x, d.z, r * 1.6, 6, E.decal, { pool: 'decals', rot: rand() * TAU });
    A(idOf('dust', 2), d.x, 0.7, d.z, 1.9, 0.38, E.burst, ang(0, -1), 1.6);
    A(idOf('dust', 7), d.x, 0.5, d.z, 2.4, 0.6, E.puff, rand() < 0.5 ? 0.6 : 2.5, 1.6);
    if (full) {
      A(idOf('impact', 5), d.x, 0.9, d.z, 2.4, 0.26, E.burst, rand() * TAU, 1.8);
      blast(d.x, d.z, r * 0.9, 0.6, { y: 0.5, ramp: R.slamDust });
    }
    particles('chip', cnt(8), d.x, 0.4, d.z, R.stone, { speed: 6, up: 6, grav: 18, drag: 0.8, life: 0.7, size: 0.24, spin: 14 });
  }
  /** The brute's mace lands: a cluster of stone-dust blobs bursts over the circle, a dust ring runs out, the floor cracks (it stays). */
  function bruteSlam(d) {
    const r = d.r || 2.5;
    blast(d.x, d.z, r * 0.95, 0.62, { y: 0.55, ramp: R.slamDust });
    const c = A(idOf('impact', 7), d.x, 0.6, d.z, r * 0.8, 0.1, E.pop, rand() * TAU, 1.8);
    air.ramp('air', c, R.fireCore);
    F(idOf('dust', 1), d.x, d.z, r * 2.3, 0.6, E.ring, { rot: rand() * TAU });
    F(idOf('impact', 4), d.x, d.z, r * 2.2, 0.35, E.ring, { mode: MODE.FLOORCAM });
    F(idOf('dust', 3), d.x, d.z, r * 1.4, SPLAT_LIFE, E.decal, { pool: 'decals', rot: rand() * TAU });
    particles('chip', cnt(8), d.x, 0.4, d.z, R.stone, { speed: 6, up: 6, grav: 18, drag: 0.8, life: 0.7, size: 0.24, spin: 14 });
  }
  function special(d) {
    const fx = d.fx || 0;
    const fz = d.fz ?? 1;
    const a = ang(fx, fz);
    // each special its own way: the slam's lunge (the khadga, the gada) below; a burst is a ring of glints round the prince; a volley or a
    // thrown wheel is the flash of the release (their arrows and wheel are projectiles)
    if (d.kind === 'burst') {
      F(idOf('impact', 4), d.x, d.z, 4.6, 0.32, E.ring, { mode: MODE.FLOORCAM });
      for (let k = 0; k < 6; k++) {
        const b = a + (k / 6) * TAU;
        const j = A(idOf('slash', 4), d.x + Math.sin(b) * 1.1, 1.0, d.z + Math.cos(b) * 1.1, 1.3, 0.14, E.slash, b, 1.3);
        aim(pa, j, b);
        pa.wipe[j] = 0.85;
        air.ramp('air', j, giverRamp(strikeGiver()));
      }
      return;
    }
    if (d.kind === 'volley' || d.kind === 'wheel') {
      const c = A(idOf('impact', 7), d.x + fx * 0.8, 1.2, d.z + fz * 0.8, 0.9, 0.12, E.pop, rand() * TAU, 1.6);
      air.ramp('air', c, giverRamp(strikeGiver()));
      return;
    }
    const i = A(idOf('slash', 4), d.x + fx * 1.4, 0.9, d.z + fz * 1.4, 3.2, 0.26, E.slash, a, 1.4);
    aim(pa, i, a);
    pa.wipe[i] = 0.8;
    air.ramp('air', i, giverRamp(strikeGiver()));
    const j = A(idOf('dust', 0), d.x - fx * 0.3, 0.3, d.z - fz * 0.3, 1.5, 0.45, E.puff, ang(-fx, -fz), 1.0);
    aim(pa, j, ang(-fx, -fz));
  }

  // ------------------------------------------------------------------ casts and their projectiles
  function cast(d) {
    const fx = d.fx || 0;
    const fz = d.fz ?? 1;
    const hx = d.x + fx * 0.65;
    const hz = d.z + fz * 0.65;
    const a = ang(fx, fz);
    switch (d.kind) {
      case 'lightning': {
        A(idOf('lightning', 6), hx, 1.25, hz, 1.2, 0.16, E.pop, rand() * TAU);
        const r = F(idOf('lightning', 3), d.x, d.z, 3.8, 0.36, E.ring, { rot: rand() * TAU });
        pf.spin[r] = 3;
        for (let k = 0; k < (tier() === 'low' ? 1 : 2); k++) {
          const b = A(idOf('lightning', rand() < 0.5 ? 0 : 7), hx + (rand() - 0.5) * 0.6, 1.3, hz + (rand() - 0.5) * 0.6, 1.3, 0.12, E.pop, a + (rand() - 0.5) * 1.4);
          if (rand() < 0.5) pa.mirror[b] = -1;
        }
        break;
      }
      case 'fire': {
        const i = A(idOf('fire', 0), hx, 1.2, hz, 1.5, 0.22, E.flip, rand() * TAU);
        pa.frames[i] = 4;
        particles('ember', cnt(5), hx, 1.2, hz, R.ember, { speed: 2.5, dirX: fx, dirZ: fz, spread: 0.8, up: 1.5, grav: -1.5, drag: 2, life: 0.5, size: 0.2 });
        break;
      }
      case 'wave': {
        A(idOf('water', 1), d.x + fx * 0.9, 0.0, d.z + fz * 0.9, 1.7, 0.36, E.burst, 0, 1.4);
        particles('drop', cnt(6), hx, 1.0, hz, R.water, { speed: 5, dirX: fx, dirZ: fz, spread: 0.7, up: 3, grav: 12, drag: 0.8, life: 0.5, size: 0.2, mode: MODE.VEL, die: 1 });
        break;
      }
      case 'shadow': {
        A(idOf('shadow', 0), hx, 1.2, hz, 1.4, 0.22, E.pop, rand() * TAU);
        A(idOf('shadow', 1), d.x, 0.2, d.z, 1.5, 0.55, E.puff, 0, 1.0);
        particles('puff', cnt(3), hx, 1.0, hz, R.violet, { speed: 1.5, up: 0.8, grav: 0, drag: 3, life: 0.5, size: 0.4 });
        break;
      }
      default: {
        const i = A(idOf('impact', 0), hx, 1.25, hz, 1.0, 0.14, E.pop, a);
        aim(pa, i, a);
        break;
      }
    }
  }

  function projectileEnd(d) {
    if (d.kind === 'spear') return;
    const x = d.x;
    const z = d.z;
    switch (d.kind) {
      case 'fire': {
        // tongues of the painted fire left burning on the scorch once the blast has cleared
        burstFlame(x, z, 0.85, 0.9, 0.34);
        for (let k = 0; k < (tier() === 'low' ? 1 : 3); k++) {
          const a = rand() * TAU;
          burstFlame(x + Math.cos(a) * 1.1, z + Math.sin(a) * 0.85, 0.45 + rand() * 0.2, 0.6 + rand() * 0.3, 0.38 + k * 0.06);
        }
        // the explosion: a cluster of painted fire blobs, two smaller ones bursting off it a beat later, and its light
        burstFlame(x, z, 2.0, 0.6, 0, true);
        blast(x, z, 3.8, 0.78, { y: 1.45 });
        for (let k = 0; k < (tier() === 'low' ? 1 : 2); k++) {
          const a = rand() * TAU;
          blast(x + Math.cos(a) * 1.0, z + Math.sin(a) * 0.8, 1.6 + rand() * 0.3, 0.62, { y: 1.3 + rand() * 0.5, delay: 0.05 + k * 0.07 });
        }
        // the white-hot flash for the first frames
        const c = A(idOf('impact', 7), x, 1.0, z, 2.2, 0.12, E.pop, rand() * TAU, 2.4);
        air.ramp('air', c, R.fireCore);
        particles('ember', cnt(10), x, 0.8, z, R.ember, { speed: 4.5, up: 3.5, grav: -0.8, drag: 2.2, life: 0.9, size: 0.22, spin: 6 });
        particles('chip', cnt(5), x, 0.6, z, R.ink, { speed: 6, up: 5, grav: 16, drag: 0.8, life: 0.7, size: 0.2, spin: 14 });
        const s = F(idOf('decal', 1), x, z, 4.0, SPLAT_LIFE, E.decal, { pool: 'decals', rot: rand() * TAU });
        floor.tint('decals', s, 1.0, 0.62, 0.48);
        F(idOf('impact', 4), x, z, 4.2, 0.3, E.ring, { mode: MODE.FLOORCAM });
        break;
      }
      case 'lightning': {
        A(idOf('lightning', 2), x, 0.0, z, 2.7, 0.22, E.pop, 0, 1.6);
        const r = F(idOf('lightning', 3), x, z, 3.4, 0.3, E.ring, { rot: rand() * TAU });
        pf.spin[r] = -4;
        const s = F(idOf('decal', 1), x, z, 2.0, 3, E.decal, { pool: 'decals', rot: rand() * TAU });
        floor.tint('decals', s, 0.7, 0.75, 1.0);
        break;
      }
      case 'wave': {
        A(idOf('water', 1), x, 0.0, z, 2.1, 0.42, E.burst, 0, 1.6);
        F(idOf('water', 5), x, z, 4.4, 0.6, E.ring, { mode: MODE.FLOORCAM });
        particles('drop', cnt(8), x, 0.8, z, R.water, { speed: 5, up: 4, grav: 13, drag: 0.6, life: 0.55, size: 0.22, mode: MODE.VEL, die: 1 });
        break;
      }
      case 'shadow': {
        A(idOf('shadow', 6), x, 0.9, z, 1.7, 0.3, E.burst, 0, 1.6);
        A(idOf('shadow', 2), x, 0.0, z, 1.4, 0.45, E.burst, 0, 1.6);
        F(idOf('shadow', 5), x, z, 2.8, 5, E.decal, { pool: 'decals', mode: MODE.FLOORCAM });
        particles('drop', cnt(5), x, 1.0, z, R.venom, { speed: 2.5, up: 2, grav: 12, drag: 0.6, life: 0.6, size: 0.2, mode: MODE.VEL, die: 1 });
        break;
      }
      default:
        A(idOf('impact', 1), x, 1.1, z, 0.95, 0.14, E.pop, rand() * TAU);
    }
  }

  // projectile bodies, keyed by id (born time + trail timer)
  const projSlots = [];
  for (let i = 0; i < 24; i++) projSlots.push({ id: null, born: 0, trail: 0, used: false });
  function projSlot(id) {
    let free = null;
    for (const s of projSlots) {
      if (s.id === id) return s;
      if (s.id === null && !free) free = s;
    }
    if (free) {
      free.id = id;
      free.born = clock;
      free.trail = 0;
    }
    return free;
  }
  function drawProjectiles(list, alpha, dt) {
    for (const s of projSlots) s.used = false;
    if (list) {
      for (let k = 0; k < list.length; k++) {
        const pr = list[k];
        if (pr.owner === 'enemy' && pr.kind === 'spear') continue;
        const s = projSlot(pr.id);
        if (!s) continue;
        s.used = true;
        const x = pr.px != null ? pr.px + (pr.x - pr.px) * alpha : pr.x;
        const z = pr.pz != null ? pr.pz + (pr.z - pr.pz) * alpha : pr.z;
        const sp = Math.hypot(pr.vx || 0, pr.vz || 0) || 1;
        const dx = (pr.vx || 0) / sp;
        const dz = (pr.vz || 1) / sp;
        const a = ang(dx, dz);
        const age = clock - s.born;
        s.trail += dt;
        const y = 1.15;
        if (pr.owner === 'enemy') {
          body(idOf('impact', 0), x, y, z, 0.9, age, a, R.red);
          continue;
        }
        switch (pr.kind) {
          case 'lightning': {
            body(idOf('lightning', 4), x, y, z, 1.25, age, a, null);
            const j = body(idOf('lightning', 6), x, y, z, 0.95, age, rand() * TAU, null, false);
            if (j >= 0 && rand() < 0.5) pan.mirror[j] = -1;
            if (s.trail > 0.045) {
              s.trail = 0;
              const b = A(idOf('lightning', rand() < 0.5 ? 0 : 7), x - dx * 0.6, y, z - dz * 0.6, 0.8, 0.1, E.pop, a + (rand() - 0.5) * 1.2);
              if (rand() < 0.5) pa.mirror[b] = -1;
            }
            break;
          }
          case 'fire': {
            // the fireball: a painted flame streaming back from the ball, the ball's painted core on it
            const fs = zoneSeed(pr.id);
            fire.halo(x, y - 0.35, z, 0.5, fs, FLAME_KIND.agni, 0.8);
            fire.flame(x, y - 0.1, z, 0.62, fs, FLAME_KIND.agni, a + Math.PI / 2, 1.6);
            body(idOf('fire', 2), x, y, z, 0.9, age, age * 9, null, false);
            if (s.trail > 0.03) {
              s.trail = 0;
              particles('ember', 1, x - dx * 0.3, y, z - dz * 0.3, R.ember, O.trailEmber);
            }
            break;
          }
          case 'wave': {
            body(idOf('water', 0), x, 0.75, z, 2.0, age, a, null);
            if (s.trail > 0.05) {
              s.trail = 0;
              particles('drop', 1, x - dx * 0.5, 0.9, z - dz * 0.5, R.water, O.trailDrop);
            }
            break;
          }
          case 'shadow': {
            body(idOf('shadow', 4), x, y, z, 1.35, age, a, null);
            if (s.trail > 0.04) {
              s.trail = 0;
              particles('puff', 1, x - dx * 0.4, y, z - dz * 0.4, R.violet, O.trailPuff);
            }
            break;
          }
          default: {
            body(idOf('slash', 4), x - dx * 0.3, y, z - dz * 0.3, 1.5, age, a, R.khadga);
            if (s.trail > 0.035) {
              s.trail = 0;
              particles('twinkle', 1, x - dx * 0.6, y, z - dz * 0.6, R.spark, O.trailTwinkle);
            }
          }
        }
      }
    }
    for (const s of projSlots) if (!s.used) s.id = null;
  }
  /** One frame of a projectile body (immediate instance in the air). */
  function body(id, x, y, z, size, age, a, ramp, turn = true) {
    const p = pan;
    if (p.n >= p.cap) return -1;
    fit(id, size * FX_SCALE.body);
    const i = air.spawn('now', id, MODE.BILL, x, y, z, WH.w, WH.h, 1e6, E.body);
    p.age[i] = age;
    p.bias[i] = 1.2;
    p.ink[i] = 0.5;
    if (turn) aim(p, i, a);
    else p.rot[i] = a;
    if (ramp) air.ramp('now', i, ramp);
    return i;
  }

  function drawBursts() {
    for (const b of bursts) {
      if (!b.on) continue;
      const age = clock - b.born;
      if (age < 0) continue;
      if (age >= b.life) {
        b.on = false;
        continue;
      }
      // up fast, then down: the tongues collapse into the scorch
      if (b.glow) {
        // the blast's light: a big soft glow that flares and dies
        const g = Math.min(1, age / 0.05) * Math.pow(1 - age / b.life, 1.6);
        fire.halo(b.x, 0.2, b.z, b.s, b.seed, FLAME_KIND.agni, g * 1.6);
        continue;
      }
      const k = Math.min(1, age / 0.12) * (1 - Math.pow(age / b.life, 2.2));
      fire.flame(b.x, 0.05, b.z, b.s * (0.6 + 0.5 * k), b.seed, FLAME_KIND.agni, 0, 1.4, Math.min(1, k * 1.6));
    }
  }

  // zones: their body on the floor (and a few flames) driven by the zone's own clock
  const zoneSeed = (id) => {
    let h = 2166136261;
    const s = String(id);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0) / 4294967296;
  };
  function zoneFloor(id, x, z, size, t, life, mode, rot, spin) {
    const p = pfn;
    if (p.n >= p.cap) return -1;
    fit(id, size);
    const i = floor.spawn('now', id, mode, x, FLOOR_Y + 0.012, z, WH.w, WH.h, life, E.body);
    p.age[i] = t;
    p.rot[i] = rot;
    p.spin[i] = spin;
    p.ink[i] = 0.6;
    return i;
  }
  function zoneFlame(id, x, z, size, t, life, k, ramp) {
    const p = pan;
    if (p.n >= p.cap) return -1;
    const wob = 1 + 0.08 * Math.sin(t * 11 + k * 2.1);
    fit(id, size * FX_SCALE.flame);
    const i = air.spawn('now', id, MODE.BILL, x, 0.0, z, WH.w * wob, WH.h * (2 - wob), life, E.body);
    p.age[i] = t;
    p.bias[i] = 1.0;
    p.ink[i] = 0.5;
    if (ramp) air.ramp('now', i, ramp);
    return i;
  }
  function drawZones(list) {
    if (!list) return;
    for (let k = 0; k < list.length; k++) {
      const zn = list[k];
      const t = zn.t || 0;
      const life = zn.life || 1;
      const r = zn.r || 1.5;
      const seed = zoneSeed(zn.id);
      const short = life < 0.6; // a dash burst: no lingering body
      switch (zn.kind) {
        case 'fire': {
          const s = zoneFloor(idOf('decal', 1), zn.x, zn.z, r * 2.2, t, life, MODE.FLOOR, seed * TAU, 0);
          if (s >= 0) floor.tint('now', s, 1.0, 0.55, 0.4);
          // the burning ground: painted flames (the braziers' own) rising across it, swelling in and dying down with the zone
          const k = Math.min(1, t / 0.22) * Math.min(1, Math.max(0, (life - t) / 0.45));
          if (k <= 0.02) break;
          const nF = tier() === 'low' ? 2 : short ? 2 : 4;
          for (let j = 0; j < nF; j++) {
            const a = seed * TAU + (j / nF) * TAU;
            const d = r * (j === 0 ? 0.1 : 0.55);
            const fx = zn.x + Math.cos(a) * d;
            const fz = zn.z + Math.sin(a) * d * 0.8;
            const sz = (j === 0 ? 0.9 : 0.6) * Math.min(1.4, r / 1.5) * k;
            if (j === 0) fire.halo(fx, 0.05, fz, sz, (seed + j * 0.31) % 1, FLAME_KIND.agni, k);
            fire.flame(fx, 0.05, fz, sz, (seed + j * 0.31) % 1, FLAME_KIND.agni, 0, 1, 1);
            if (j === 0 && !short) fire.embers(fx, 0.05, fz, sz, seed, tier() === 'low' ? 2 : 4, 1);
          }
          break;
        }
        case 'water':
          if (!short) zoneFloor(idOf('water', 2), zn.x, zn.z, r * 2, t, life, MODE.FLOOR, seed * TAU, -2.2);
          zoneFloor(idOf('water', 5), zn.x, zn.z, r * 2.2, t, life, MODE.FLOORCAM, 0, 0);
          break;
        case 'shadow':
        case 'venom':
          zoneFloor(idOf('shadow', 5), zn.x, zn.z, r * 2.1, t, life, MODE.FLOORCAM, 0, 0);
          if (zn.kind === 'shadow' && !short) {
            for (let j = 0; j < 2; j++) {
              const a = seed * TAU + j * Math.PI;
              zoneFlame(idOf('shadow', 7), zn.x + Math.cos(a) * r * 0.45, zn.z + Math.sin(a) * r * 0.35, 0.9, t + j * 0.2, life, j, null);
            }
          }
          break;
        case 'lightning': {
          zoneFloor(idOf('lightning', 3), zn.x, zn.z, r * 2, t, life, MODE.FLOOR, seed * TAU, 3.5);
          break;
        }
        case 'quake':
          zoneFloor(idOf('dust', 3), zn.x, zn.z, r * 2, t, life, MODE.FLOOR, seed * TAU, 0);
          break;
        default:
          break;
      }
    }
  }
  function zoneEvent(d) {
    const r = d.r || 1.5;
    if ((d.life || 1) < 0.6) {
      // the short burst a dash leaves (water / shadow dash)
      if (d.kind === 'water') {
        A(idOf('water', 1), d.x, 0, d.z, r * 1.2, 0.4, E.burst, 0, 1.4);
        particles('drop', cnt(6), d.x, 0.7, d.z, R.water, { speed: 5, up: 3.5, grav: 13, drag: 0.6, life: 0.5, size: 0.2, mode: MODE.VEL, die: 1 });
      } else if (d.kind === 'shadow') {
        A(idOf('shadow', 0), d.x, 0.8, d.z, r * 1.3, 0.28, E.burst, rand() * TAU, 1.4);
      }
    } else if (d.kind === 'fire' && d.owner === 'player') {
      particles('ember', cnt(4), d.x, 0.3, d.z, R.ember, { speed: 2, up: 2, grav: -1, drag: 2, life: 0.6, size: 0.2 });
    }
  }

  function chain(d) {
    let from = d.from;
    const list = d.to || [];
    for (let k = 0; k < list.length; k++) {
      const to = list[k];
      if (!from || !to) continue;
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const cam = air.cam;
      const sx = dx * cam.rx + dz * cam.rz;
      const sy = dx * cam.ux + dz * cam.uz;
      const len = Math.hypot(sx, sy);
      if (len > 0.2) {
        const id = idOf('lightning', 5);
        const i = air.spawn('air', id, MODE.BILL, (from.x + to.x) / 2, 1.1, (from.z + to.z) / 2, len * 1.08, Math.min(1.8, Math.max(0.9, len / ELEMENTS[id].aspect)), 0.2 * lifeK(), E.pop);
        pa.rot[i] = Math.atan2(sy, sx);
        pa.bias[i] = 1.4;
        pa.ink[i] = 0.5;
        if (rand() < 0.5) pa.mirror[i] = -1;
      }
      A(idOf('lightning', 6), to.x, 1.05, to.z, 0.9, 0.15, E.pop, rand() * TAU);
      from = to;
    }
  }

  function spawnFx(d) {
    A(idOf('shadow', 1), d.x, 0.1, d.z, 1.7, 0.7, E.puff, 0, 1.0);
    F(idOf('shadow', 5), d.x, d.z, 2.3, 1.1, E.decal, { mode: MODE.FLOORCAM });
    particles('puff', cnt(5), d.x, 0.25, d.z, R.violet, { speed: 1.8, up: 1.2, grav: 0, drag: 2.5, life: 0.6, size: 0.45 });
  }

  // ------------------------------------------------------------------ the event switch
  function onEvent(type, d, player) {
    switch (type) {
      case 'swing':
        strike(d);
        if (d.gallery !== true) Object.assign(lastSwing, { combo: d.combo || 1, heavy: !!d.heavy, x: d.x, z: d.z, fx: d.fx || 0, fz: d.fz ?? 1, t: clock });
        break;
      case 'hit':
        hit(d, player);
        break;
      case 'impact':
        impact(d);
        break;
      case 'kill':
        kill(d, player);
        break;
      case 'last-kill':
        lastKill(d);
        break;
      case 'dash':
        dash(d);
        break;
      case 'slam':
        slam(d);
        break;
      case 'enemy-attack':
        if (d.attack === 'slam') bruteSlam(d);
        break;
      case 'special':
        special(d);
        break;
      case 'cast':
        cast(d);
        break;
      case 'projectile-end':
        projectileEnd(d);
        break;
      case 'zone':
        zoneEvent(d);
        break;
      case 'chain':
        chain(d);
        break;
      case 'spawn':
        spawnFx(d);
        break;
      case 'player-dead':
        inkSplat(d.x, d.z, true);
        particles('ember', cnt(10), d.x, 0.4, d.z, R.ember, { speed: 1.5, up: 2, grav: -0.6, drag: 1.5, life: 1.0, size: 0.22 });
        break;
      default:
        break;
    }
  }

  return {
    get ready() {
      return ready;
    },
    onEvent,
    /** The dissolving body of a dying enemy sheds ink flakes (n this frame). */
    flakes(x, y0, y1, z, n, r = 0.3) {
      for (let k = 0; k < n; k++) {
        const id = idOf('prim', 'flake');
        fit(id, 0.16 + rand() * 0.12);
        const i = air.spawn('air', id, MODE.BILL, x + (rand() - 0.5) * 2 * r, y0 + rand() * (y1 - y0), z + (rand() - 0.5) * 2 * r, WH.w, WH.h, (0.6 + rand() * 0.5) * lifeK(), E.particle);
        air.vel('air', i, (rand() - 0.5) * 0.5, 0.5 + rand(), (rand() - 0.5) * 0.5, -0.3, 0.8);
        pa.spin[i] = (rand() - 0.5) * 10;
        pa.rot[i] = rand() * TAU;
        air.ramp('air', i, R.ink);
      }
    },
    /** The ramp name of a foe kind's own colour (its debris, the embers of its dissolving body). */
    kindRamp: (kind) => KIND_RAMP[kind] || 'ember',
    /** Small rising embers / motes in a ramp ('ember', 'heal', 'violet', ...). */
    motes(x, y0, y1, z, n, r = 0.3, ramp = 'ember', kind = 'ember') {
      for (let k = 0; k < n; k++) {
        particles(kind, 1, x + (rand() - 0.5) * 2 * r, y0 + rand() * (y1 - y0), z + (rand() - 0.5) * 2 * r, R[ramp] || R.ember, kind === 'twinkle' ? O.moteTwinkle : O.mote);
      }
    },
    /** A collect burst in a colour (reward pickups). */
    collect(x, z, hex) {
      const ramp = rampLinear({ mid: hex, hot: '#fffbe6' });
      const i = A(idOf('impact', 1), x, 0.9, z, 1.2, 0.22, E.pop, rand() * TAU);
      air.ramp('air', i, ramp);
      particles('twinkle', cnt(8), x, 0.8, z, ramp, { speed: 4, up: 4, grav: 3, drag: 1.5, life: 0.6, size: 0.35, spin: 4 });
    },
    update(sim, dt, alpha, camera) {
      clock += dt;
      stainsThisFrame = 0;
      floor.setCamera(camera);
      air.setCamera(camera);
      floor.step(dt);
      air.step(dt);
      fire.setTime(clock);
      fire.begin();
      drawBursts();
      drawProjectiles(sim?.projectiles, alpha, dt);
      drawZones(sim?.zones);
      fire.end();
      const red = reduced();
      floor.commit(ready, red);
      air.commit(ready, red);
      if (ready && warm < WARM_FRAMES) {
        // draw the (empty) layers for a few frames once the atlas is in: the program compiles and the textures upload now, not on the
        // first blow of the fight
        warm++;
        floor.mesh.visible = true;
        air.mesh.visible = true;
      }
    },
    clear() {
      floor.clear();
      air.clear();
      for (const s of projSlots) s.id = null;
      for (const b of bursts) b.on = false;
    },
    stats() {
      return { ready, air: air.count(), floor: floor.count(), fire: fire.count(), drawCalls: (air.count() ? 1 : 0) + (floor.count() ? 1 : 0) + (fire.count() ? 1 : 0) };
    },
    /** Debug: spawn one element anywhere (family, key, x, z, size, life, 'air'|'floor'|'floorcam'). */
    show(family, key, x = 0, z = 0, size = 2, life = 2, where = 'air') {
      const id = idOf(family, key);
      if (where === 'air') return A(id, x, 1, z, size, life, E.burst, 0);
      return F(id, x, z, size, life, E.decal, { mode: where === 'floorcam' ? MODE.FLOORCAM : MODE.FLOOR });
    },
    dispose() {
      disposed = true;
      floor.dispose();
      air.dispose();
      fire.dispose();
      matAir.dispose();
      matFloor.dispose();
      if (textures) {
        textures.map.dispose();
        textures.erode.dispose();
      }
    },
  };
}

export { GIVER_OF };
