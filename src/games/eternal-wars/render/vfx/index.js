// Eternal Wars (ACTORS): the effects. createVfx({ scene, materials, ctx }) -> { onEvent(type, data), update(sim, run, alpha, dt), dispose() }.
// Slash ribbons (heavier on the third strike), telegraphs from enemy.telegraph (red floor circles / lines / cones filling as t goes 0..1),
// projectiles (the Asura spear, the cast bolts), zones, chain lightning, hit sparks + impact stars, death embers, heal glow, spawn smoke,
// the special's shockwave and the reward pickups. Everything is pooled and drawn in a handful of draw calls: one InstancedMesh per
// particle family, a fixed set of ribbon / telegraph / projectile meshes. Glows stay small and crisp (no big halos).
// The dash after-images live with the characters (render/actors/ghosts.js), which own the skeletons they freeze.
// Feel (feel.js, numbers.js, bars.js, slashes.js): hit-stop / last-kill time-scale, rumble and the ink vignette; painted damage numbers;
// enemy health bars; an ink slash along the swing across every struck foe; deaths burst into ink (droplets, a floor splat, ash flakes).
// World effects run on the presentation time-scale (they slow with a hit-stop); numbers, bars and the vignette run in screen time.
import * as THREE from 'three';
import { rotYFor } from '../../game/config.js';
import { sharedFor } from '../actors/shared.js';
import { createPool, remaining, spawn, stepPool } from './pool.js';
import { SHAPE_FLOATS, swingArc, writeTelegraph } from './shapes.js';
import { createPickups, pickupColour } from './pickups.js';
import { createFeel } from './feel.js';
import { createNumberLayer } from './numbers.js';
import { createBarLayer } from './bars.js';
import { createSlashes, slashTangent } from './slashes.js';

const ELEMENT = { physical: '#ffd9a0', fire: '#ff7a2e', lightning: '#bfe3ff', water: '#3fe0d0', shadow: '#b070ff', venom: '#9be05a', bolt: '#bfe3ff', wave: '#3fe0d0', quake: '#e0b070' };
const CAPS = { low: 110, medium: 220, high: 320 };
const TAU = Math.PI * 2;
const EMPTY = Object.freeze([]);
const SEG_FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 'size', 'r', 'g', 'b', 'born'];
const TRAIL = { up: 0.6, life: 0.22, size: 0.05, grav: 0 };
const col = new THREE.Color();
const rgb = (hex) => {
  col.set(hex);
  return col;
};

export function createVfx({ scene, materials, ctx }) {
  const shared = sharedFor(ctx);
  const geos = [];
  const mats = [];
  const keepG = (g) => (geos.push(g), g);
  const keepM = (m) => (mats.push(m), m);
  const root = new THREE.Group();
  root.name = 'ew-vfx';
  scene.add(root);
  const tier = () => ctx?.quality?.tier || 'medium';
  const reduced = () => !!ctx?.quality?.reducedMotion;

  /** A clone of the painted glow with our blending (so the WORLD's look still applies), cached by key. */
  const fxCache = new Map();
  function fxMat(color, { additive = true, opacity = 1, vertexColors = false, side = THREE.FrontSide } = {}) {
    const key = `${color}|${additive}|${opacity}|${vertexColors}|${side}`;
    if (fxCache.has(key)) return fxCache.get(key);
    // the painted glow when it is a plain basic material (instancing, vertex colours and opacity all work on it), else our own
    const base = materials.glow(color);
    const m = keepM(base?.isMeshBasicMaterial ? base.clone() : new THREE.MeshBasicMaterial({ color }));
    m.transparent = true;
    m.depthWrite = false;
    m.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    m.opacity = opacity;
    m.vertexColors = vertexColors;
    m.side = side;
    if (vertexColors && m.color) m.color.set('#ffffff');
    m.needsUpdate = true;
    fxCache.set(key, m);
    return m;
  }

  // ------------------------------------------------------------------ particle families (one draw call each)
  function family(geometry, material, cap, mode) {
    const pool = createPool(cap);
    const mesh = new THREE.InstancedMesh(keepG(geometry), material, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, rgb('#ffffff'));
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    root.add(mesh);
    return { pool, mesh, mode, cap };
  }
  const octa = new THREE.OctahedronGeometry(1, 0);
  const sparks = family(octa, fxMat('#ffffff'), CAPS.high, 'streak'); // sparks, embers, motes (additive: colour = brightness)
  const puffs = family(new THREE.IcosahedronGeometry(1, 1), materials.paint({ color: '#46345a' }), 64, 'puff'); // painted smoke
  const dust = family(new THREE.IcosahedronGeometry(1, 1), materials.paint({ color: '#c9b29c' }), 40, 'puff');
  const starGeo = new THREE.BufferGeometry();
  {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const r = i % 2 ? 0.28 : 1;
      pts.push(Math.cos(a) * r, Math.sin(a) * r, 0);
    }
    const pos = [];
    for (let i = 0; i < 8; i++) pos.push(0, 0, 0, pts[i * 3], pts[i * 3 + 1], 0, pts[((i + 1) % 8) * 3], pts[((i + 1) % 8) * 3 + 1], 0);
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    starGeo.computeVertexNormals();
  }
  const stars = family(starGeo, fxMat('#ffffff', { side: THREE.DoubleSide }), 24, 'star');
  const ringGeo = new THREE.RingGeometry(0.86, 1, 40);
  ringGeo.rotateX(-Math.PI / 2);
  const rings = family(ringGeo, fxMat('#ffffff', { side: THREE.DoubleSide }), 24, 'ring');
  const bolts = family(new THREE.BoxGeometry(1, 1, 1), fxMat('#ffffff'), 72, 'segment'); // chain lightning segments
  // ink: droplets flung by a death and the ash flakes a dissolving body sheds (opaque, dark instance colours)
  const ink = family(octa, keepM(new THREE.MeshBasicMaterial({ color: '#ffffff' })), 140, 'streak');
  // ink splats on the floor under a death (an irregular blob, turned at random; they shrink away)
  const splatGeo = new THREE.BufferGeometry();
  {
    const pts = [0, 0, 0];
    const idx = [];
    const N = 28;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * TAU;
      const r = 0.78 + 0.14 * Math.sin(a * 3 + 0.4) + 0.08 * Math.sin(a * 7 + 1.3) + (i % 5 === 0 ? 0.16 : 0);
      pts.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      if (i > 0) idx.push(0, i + 1, i);
    }
    splatGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    splatGeo.setIndex(idx);
  }
  const splatMat = keepM(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  const splats = family(splatGeo, splatMat, 24, 'splat');
  splats.mesh.renderOrder = 1;
  const families = [sparks, puffs, dust, stars, rings, bolts, ink, splats];
  const feel = createFeel({ ctx, root });
  const numbers = createNumberLayer({ ctx, root, anchors: shared.anchors });
  const bars = createBarLayer({ ctx, root, anchors: shared.anchors });
  const slashes = createSlashes({ root, ctx });

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const camQ = new THREE.Quaternion();

  function drawFamily(f) {
    const p = f.pool;
    const mesh = f.mesh;
    const cam = ctx?.view?.camera;
    if (cam && f.mode === 'star') cam.getWorldQuaternion(camQ);
    for (let i = 0; i < p.n; i++) {
      const k = remaining(p, i);
      const age = p.age[i];
      let size = p.size[i] * (1 + p.grow[i] * age);
      v3.set(p.x[i], p.y[i], p.z[i]);
      if (f.mode === 'streak') {
        const sp = Math.hypot(p.vx[i], p.vy[i], p.vz[i]);
        if (sp > 0.3 && p.stretch[i] > 0) {
          dir.set(p.vx[i] / sp, p.vy[i] / sp, p.vz[i] / sp);
          q.setFromUnitVectors(up, dir);
          s3.set(size * 0.5, size * (1 + sp * p.stretch[i]), size * 0.5);
        } else {
          q.setFromAxisAngle(up, p.spin[i] * age);
          s3.setScalar(size);
        }
        s3.multiplyScalar(0.35 + 0.65 * k);
      } else if (f.mode === 'puff') {
        const swell = Math.sin(Math.PI * Math.min(1, age / p.life[i])) ;
        q.identity();
        s3.setScalar(size * (0.3 + swell));
      } else if (f.mode === 'star') {
        q.copy(camQ);
        size *= 1 - (1 - k) * (1 - k);
        q.multiply(tmpQ.setFromAxisAngle(zAxis, p.spin[i] * age));
        s3.setScalar(size);
      } else if (f.mode === 'ring') {
        q.identity();
        s3.set(size, 1, size);
      } else if (f.mode === 'splat') {
        // spreads in 0.12 s, lies there, then dries away (shrinks) over the last third of its life
        q.setFromAxisAngle(up, p.spin[i]);
        const sp = Math.min(1, 0.45 + (age / 0.12) * 0.55) * Math.min(1, k / 0.35);
        s3.set(size * sp, 1, size * sp);
      } else {
        // segment: x,y,z = start, vx,vy,vz = end (static)
        dir.set(p.vx[i] - p.x[i], p.vy[i] - p.y[i], p.vz[i] - p.z[i]);
        const len = dir.length() || 0.001;
        dir.multiplyScalar(1 / len);
        q.setFromUnitVectors(zAxis, dir);
        v3.set((p.x[i] + p.vx[i]) / 2, (p.y[i] + p.vy[i]) / 2, (p.z[i] + p.vz[i]) / 2);
        s3.set(size, size, len);
      }
      m4.compose(v3, q, s3);
      mesh.setMatrixAt(i, m4);
      const fade = f.mode === 'puff' || f.mode === 'splat' ? 1 : f.mode === 'segment' ? (Math.sin(age * 90 + i) > -0.3 ? k : k * 0.3) : k;
      col.setRGB(p.r[i] * fade, p.g[i] * fade, p.b[i] * fade);
      mesh.setColorAt(i, col);
    }
    mesh.count = p.n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  const tmpQ = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);

  // the segment family ignores physics: zero its motion by giving it no velocity integration (we store the end in v*)
  function stepSegments(dt) {
    const p = bolts.pool;
    let i = 0;
    while (i < p.n) {
      p.age[i] += dt;
      if (p.age[i] >= p.life[i]) {
        p.n--;
        if (i !== p.n) for (const k of SEG_FIELDS) p[k][i] = p[k][p.n];
        continue;
      }
      i++;
    }
  }

  // ------------------------------------------------------------------ emitters
  let rnd = 0x9e3779b9;
  const rand = () => {
    // a tiny LCG: effects must not use the sim's rng (determinism) and Math.random is fine but this is cheaper and seeded
    rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0;
    return rnd / 4294967296;
  };
  const scaleN = (n) => Math.max(1, Math.round(n * (tier() === 'low' ? 0.45 : tier() === 'high' ? 1.25 : 1)));

  function burstSparks(x, y, z, hex, n, speed = 7, { up: upv = 2, life = 0.32, size = 0.075, grav = 9, stretch = 0.1, dirX = 0, dirZ = 0, spread = 1 } = {}) {
    const c = rgb(hex);
    const cr = c.r;
    const cg = c.g;
    const cb = c.b;
    for (let i = 0; i < scaleN(n); i++) {
      const a = rand() * TAU;
      const s = speed * (0.45 + rand() * 0.75);
      let vx = Math.cos(a) * s;
      let vz = Math.sin(a) * s;
      if (dirX || dirZ) {
        vx = vx * spread + dirX * s;
        vz = vz * spread + dirZ * s;
      }
      spawn(sparks.pool, x, y, z, vx, upv * (0.5 + rand()), vz, life * (0.6 + rand() * 0.6), size * (0.7 + rand() * 0.6), cr, cg, cb, 0, 3, grav, stretch, 0);
    }
  }
  function embers(x, y0, y1, z, n, r = 0.3, hex = '#ff8a3a') {
    const c = rgb(hex);
    for (let i = 0; i < n; i++) {
      spawn(sparks.pool, x + (rand() - 0.5) * 2 * r, y0 + rand() * (y1 - y0), z + (rand() - 0.5) * 2 * r, (rand() - 0.5) * 0.6, 0.8 + rand() * 1.2, (rand() - 0.5) * 0.6, 0.7 + rand() * 0.6, 0.05 + rand() * 0.035, c.r, c.g * (0.7 + rand() * 0.3), c.b, -0.4, 0.8, -0.5, 0, 4 + rand() * 6);
    }
  }
  function smoke(x, z, n, r = 0.6, { size = 0.2, rise = 0.6, life = 0.8, fam = puffs } = {}) {
    for (let i = 0; i < n; i++) {
      const a = rand() * TAU;
      const d = r * (0.3 + rand() * 0.7);
      spawn(fam.pool, x + Math.cos(a) * d, 0.15 + rand() * 0.3, z + Math.sin(a) * d, Math.cos(a) * 0.8, rise * (0.5 + rand()), Math.sin(a) * 0.8, life * (0.7 + rand() * 0.5), size * (0.7 + rand() * 0.6), 1, 1, 1, 0.6, 2.5, 0, 0, 0);
    }
  }
  const INK_HEX = '#160b20';
  /** A death bursts into ink: droplets flung out and up (they fall and skid), a splat under the body, a few small ones around. */
  function inkBurst(x, z, big = false) {
    const c = rgb(INK_HEX);
    const cr = c.r;
    const cg = c.g;
    const cb = c.b;
    const n = scaleN(big ? 16 : 10);
    for (let i = 0; i < n; i++) {
      const a = rand() * TAU;
      const sp = (big ? 6 : 4.6) * (0.35 + rand() * 0.8);
      spawn(ink.pool, x + Math.cos(a) * 0.2, 0.6 + rand() * 0.9, z + Math.sin(a) * 0.2, Math.cos(a) * sp, 1.2 + rand() * 3.6, Math.sin(a) * sp, 0.3 + rand() * 0.3, 0.045 + rand() * 0.06, cr, cg, cb, 0, 1.4, 15, 0.07, 0);
    }
    splat(x, z, big ? 0.85 : 0.6, 1.3);
    const m = tier() === 'low' ? 2 : 3;
    for (let i = 0; i < m; i++) {
      const a = rand() * TAU;
      const d = (big ? 1.1 : 0.85) * (0.6 + rand() * 0.6);
      splat(x + Math.cos(a) * d, z + Math.sin(a) * d, 0.1 + rand() * 0.14, 1.0 + rand() * 0.3);
    }
  }
  function splat(x, z, r, life) {
    const c = rgb(INK_HEX);
    spawn(splats.pool, x, 0.03, z, 0, 0, 0, life, r, c.r, c.g, c.b, 0, 0, 0, 0, rand() * TAU);
  }
  /** Ash flakes rising off a dissolving body (dark, spinning, slow). */
  function inkFlakes(x, y0, y1, z, n, r = 0.3) {
    const c = rgb(INK_HEX);
    for (let i = 0; i < n; i++) {
      spawn(ink.pool, x + (rand() - 0.5) * 2 * r, y0 + rand() * (y1 - y0), z + (rand() - 0.5) * 2 * r, (rand() - 0.5) * 0.5, 0.5 + rand() * 1.0, (rand() - 0.5) * 0.5, 0.6 + rand() * 0.5, 0.035 + rand() * 0.035, c.r, c.g, c.b, -0.3, 0.8, -0.4, 0, 4 + rand() * 6);
    }
  }
  function star(x, y, z, hex, size = 0.5, life = 0.14) {
    const c = rgb(hex);
    spawn(stars.pool, x, y, z, 0, 0, 0, life, size, c.r, c.g, c.b, 0, 0, 0, 0, (rand() - 0.5) * 6);
  }
  function ring(x, z, hex, r0 = 0.3, grow = 8, life = 0.35, y = 0.05) {
    const c = rgb(hex);
    spawn(rings.pool, x, y, z, 0, 0, 0, life, r0, c.r, c.g, c.b, grow, 0, 0, 0, 0);
  }
  function zigzag(ax, ay, az, bx, by, bz, hex, life = 0.2, n = 6, jitter = 0.35) {
    const c = rgb(hex);
    let px = ax;
    let py = ay;
    let pz = az;
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const j = i === n ? 0 : jitter;
      const nx = ax + (bx - ax) * f + (rand() - 0.5) * j;
      const ny = ay + (by - ay) * f + (rand() - 0.5) * j * 0.6;
      const nz = az + (bz - az) * f + (rand() - 0.5) * j;
      spawn(bolts.pool, px, py, pz, nx, ny, nz, life, 0.05, c.r, c.g, c.b);
      px = nx;
      py = ny;
      pz = nz;
    }
  }

  // ------------------------------------------------------------------ slash ribbons
  const RIB_N = 22;
  const ribMat = fxMat('#ffffff', { vertexColors: true, side: THREE.DoubleSide });
  const ribbons = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array((RIB_N + 1) * 2 * 3);
    const c = new Float32Array((RIB_N + 1) * 2 * 3);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(c, 3).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let k = 0; k < RIB_N; k++) {
      const a = k * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    g.setIndex(idx);
    keepG(g);
    const mesh = new THREE.Mesh(g, ribMat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 5;
    root.add(mesh);
    ribbons.push({ mesh, pos, c, g, age: 0, arc: null, x: 0, z: 0, yaw: 0, follow: false, inner: [0, 0, 0], outer: [0, 0, 0] });
  }
  let ribNext = 0;
  function startRibbon(d) {
    const r = ribbons[ribNext];
    ribNext = (ribNext + 1) % ribbons.length;
    r.arc = swingArc(d.combo || 1, !!d.heavy);
    r.age = 0;
    r.x = d.x;
    r.z = d.z;
    r.yaw = rotYFor(d.fx || 0, d.fz || 1);
    r.follow = d.gallery !== true;
    const heavy = r.arc.heavy;
    const inner = rgb(heavy ? '#ff5a1a' : '#e0182e');
    r.inner[0] = inner.r;
    r.inner[1] = inner.g;
    r.inner[2] = inner.b;
    const outer = rgb(heavy ? '#ffe2a0' : '#ff6a5a');
    r.outer[0] = outer.r;
    r.outer[1] = outer.g;
    r.outer[2] = outer.b;
    r.mesh.visible = true;
    r.landed = false;
  }
  const easeOut = (t) => 1 - (1 - t) * (1 - t);
  function updateRibbon(r, dt, px, pz) {
    if (!r.arc) return;
    r.age += dt;
    const a = r.arc;
    const p = (r.age - a.delay) / a.dur;
    const tailLag = a.heavy ? 0.45 : 0.6;
    const fadeT = 0.14;
    if (p < 0) {
      r.mesh.visible = false;
      return;
    }
    if (p > 1 + tailLag + fadeT / a.dur) {
      r.mesh.visible = false;
      r.arc = null;
      return;
    }
    if (a.heavy && !r.landed && p >= 0.95) {
      r.landed = true;
      // the third strike lands: a ring and cracks of light on the floor in front
      const cx = (r.follow ? px : r.x) + Math.sin(r.yaw) * 1.4;
      const cz = (r.follow ? pz : r.z) + Math.cos(r.yaw) * 1.4;
      ring(cx, cz, '#ffcf7a', 0.25, 9, 0.3);
      burstSparks(cx, 0.15, cz, '#ffd58a', 10, 6, { up: 3, life: 0.35 });
    }
    r.mesh.visible = true;
    const head = Math.min(1, easeOut(Math.min(1, p)));
    const tail = Math.max(0, Math.min(1, easeOut(Math.max(0, (p - tailLag) / (1 - tailLag * 0.4)))));
    const fade = p > 1 ? Math.max(0, 1 - (p - 1) * (a.dur / fadeT) * 0.5) : 1;
    const ox = r.follow ? px : r.x;
    const oz = r.follow ? pz : r.z;
    const cy = Math.cos(r.yaw);
    const sy = Math.sin(r.yaw);
    for (let k = 0; k <= RIB_N; k++) {
      const f = k / RIB_N; // 0 tail .. 1 head
      const along = tail + (head - tail) * f;
      const ang = a.a0 + (a.a1 - a.a0) * along;
      const y = a.y0 + (a.y1 - a.y0) * along;
      const width = (a.r1 - a.r0) * (0.25 + 0.75 * Math.sin(Math.PI * Math.min(1, f * 1.15)));
      const ri = a.r1 - width;
      const lx = Math.sin(ang);
      const lz = Math.cos(ang);
      // local (lx, lz) -> world: rotate by yaw
      const wx = lx * cy + lz * sy;
      const wz = -lx * sy + lz * cy;
      const o = k * 6;
      r.pos[o] = ox + wx * ri;
      r.pos[o + 1] = y - 0.05;
      r.pos[o + 2] = oz + wz * ri;
      r.pos[o + 3] = ox + wx * a.r1;
      r.pos[o + 4] = y + 0.05;
      r.pos[o + 5] = oz + wz * a.r1;
      const b = Math.pow(f, 1.3) * fade;
      r.c[o] = r.inner[0] * b * 0.8;
      r.c[o + 1] = r.inner[1] * b * 0.8;
      r.c[o + 2] = r.inner[2] * b * 0.8;
      r.c[o + 3] = r.outer[0] * b;
      r.c[o + 4] = r.outer[1] * b;
      r.c[o + 5] = r.outer[2] * b;
    }
    r.g.attributes.position.needsUpdate = true;
    r.g.attributes.color.needsUpdate = true;
  }

  // ------------------------------------------------------------------ telegraphs (one edge + one fill mesh per slot)
  const teleEdge = fxMat('#ff4040', { additive: false, opacity: 0.85 });
  const teleFill = fxMat('#ff3030', { additive: false, opacity: 0.28 });
  const teleHot = fxMat('#ff6040', { additive: false, opacity: 0.5 });
  const teles = [];
  for (let i = 0; i < 12; i++) {
    const mk = (mat) => {
      const g = new THREE.BufferGeometry();
      const arr = new Float32Array(SHAPE_FLOATS);
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3).setUsage(THREE.DynamicDrawUsage));
      g.setDrawRange(0, 0);
      keepG(g);
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false;
      m.renderOrder = 2;
      return { m, g, arr };
    };
    const group = new THREE.Group();
    const edge = mk(teleEdge);
    const fill = mk(teleFill);
    group.add(fill.m, edge.m);
    group.visible = false;
    root.add(group);
    teles.push({ group, edge, fill, id: null, used: false, res: { edge: 0, fill: 0 } });
  }
  function drawTelegraph(e) {
    const tg = e.telegraph;
    let slot = null;
    for (const s of teles) if (s.id === e.id) slot = s;
    if (!slot) for (const s of teles) if (!s.used && s.id === null) slot = s;
    if (!slot) for (const s of teles) if (!s.used) slot = s;
    if (!slot) return;
    slot.id = e.id;
    slot.used = true;
    writeTelegraph(tg, slot.edge.arr, slot.fill.arr, slot.res);
    slot.edge.g.setDrawRange(0, slot.res.edge);
    slot.fill.g.setDrawRange(0, slot.res.fill);
    slot.edge.g.attributes.position.needsUpdate = true;
    slot.fill.g.attributes.position.needsUpdate = true;
    slot.fill.m.material = (tg.t || 0) > 0.82 ? teleHot : teleFill;
    slot.group.position.set(tg.x ?? e.x, 0.04, tg.z ?? e.z);
    slot.group.rotation.y = tg.shape === 'circle' ? 0 : rotYFor(tg.fx ?? e.fx ?? 0, tg.fz ?? e.fz ?? 1);
    slot.group.visible = true;
  }

  // ------------------------------------------------------------------ projectiles and zones (keyed by id)
  const spearShaft = keepG(new THREE.CylinderGeometry(0.025, 0.025, 1.7, 5).rotateX(Math.PI / 2));
  const spearHead = keepG(new THREE.ConeGeometry(0.07, 0.3, 4).rotateX(Math.PI / 2).translate(0, 0, 0.98));
  const boltGeo = keepG(new THREE.OctahedronGeometry(0.2, 0).scale(0.8, 0.8, 2.2));
  const projs = [];
  for (let i = 0; i < 16; i++) {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(spearShaft, materials.paint({ color: '#5a3a24' }));
    const head = new THREE.Mesh(spearHead, materials.paint({ color: '#dfe5ee' }));
    const bolt = new THREE.Mesh(boltGeo, fxMat('#ffffff'));
    g.add(shaft, head, bolt);
    g.visible = false;
    root.add(g);
    projs.push({ g, shaft, head, bolt, id: null, used: false, trail: 0, kind: '' });
  }
  const zoneGeoFill = keepG(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2));
  const zoneGeoRing = keepG(new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2));
  const zones = [];
  for (let i = 0; i < 10; i++) {
    const g = new THREE.Group();
    const fill = new THREE.Mesh(zoneGeoFill, fxMat('#ffffff', { additive: false, opacity: 0.22 }));
    const edge = new THREE.Mesh(zoneGeoRing, fxMat('#ffffff', { opacity: 0.8 }));
    g.add(fill, edge);
    g.visible = false;
    root.add(g);
    zones.push({ g, fill, edge, id: null, used: false });
  }

  // ------------------------------------------------------------------ pickups
  const pickups = createPickups({ scene: root, materials });
  let lastReward = null;
  let lastRewardTaken = false;

  // ------------------------------------------------------------------ state from events
  let healT = 0;
  let healX = 0;
  let healZ = 0;
  const playerPos = { x: 0, z: 0 };

  let clock = 0; // screen seconds (for pairing hits with their swing)
  const lastSwing = { combo: 1, heavy: false, x: 0, z: 0, fx: 0, fz: 1, t: -9 };
  const tan = { x: 0, z: 0, drop: 0 };
  const TICKS = { status: 1, zone: 1, hazard: 1 };

  function onEvent(type, d = {}) {
    try {
      feel.onEvent(type, d);
    } catch (err) {
      console.error('[eternal-wars] feel failed', err);
    }
    switch (type) {
      case 'swing':
        startRibbon(d);
        if (d.gallery !== true) Object.assign(lastSwing, { combo: d.combo || 1, heavy: !!d.heavy, x: d.x, z: d.z, fx: d.fx || 0, fz: d.fz || 1, t: clock });
        break;
      case 'hit': {
        if (d.gallery !== true) numbers.hit(d);
        const y = d.target === 'player' ? 1.1 : 1.0;
        if (d.target === 'player') {
          if (TICKS[d.source]) break;
          burstSparks(d.x, y, d.z, '#ff3b4a', 10, 6);
          star(d.x, y, d.z, '#ff6070', 0.35);
          break;
        }
        if (d.blocked) {
          burstSparks(d.x, y, d.z, '#ffd24a', 12, 8, { up: 3 });
          ring(d.x, d.z, '#ffd24a', 0.2, 5, 0.22, 0.9);
          star(d.x, y, d.z, '#ffe9a0', 0.35);
          break;
        }
        const hex = ELEMENT[d.element] || ELEMENT.physical;
        if (TICKS[d.source]) {
          // a burn / zone tick: a small flicker, no slash, no star (it must not shout over the blows)
          burstSparks(d.x, y, d.z, hex, 3, 3, { life: 0.22 });
          break;
        }
        const big = d.heavy || d.crit;
        // which way the blow travels: along the swing's arc for a strike, away from the prince otherwise
        let ux = d.x - playerPos.x;
        let uz = d.z - playerPos.z;
        const ul = Math.hypot(ux, uz) || 1;
        ux /= ul;
        uz /= ul;
        if (d.source === 'strike' && clock - lastSwing.t < 0.3) {
          slashTangent(lastSwing, d.x, d.z, tan);
          const drop = tan.drop * 0.5 + (rand() - 0.5) * 0.25;
          slashes.spawn(d.x - tan.x * 0.1, 1.05, d.z - tan.z * 0.1, tan.x, drop, tan.z, big ? 2.6 : 1.95, big);
          burstSparks(d.x, y, d.z, hex, big ? 16 : 10, big ? 10 : 8, { up: 2.4, dirX: tan.x * 0.9 + ux * 0.45, dirZ: tan.z * 0.9 + uz * 0.45, spread: 0.45 });
        } else {
          burstSparks(d.x, y, d.z, hex, big ? 16 : 9, big ? 9 : 7, { dirX: ux * 0.8, dirZ: uz * 0.8, spread: 0.7 });
        }
        star(d.x, y, d.z, big ? '#fff3d0' : hex, big ? 0.6 : 0.4, big ? 0.15 : 0.11);
        if (big) ring(d.x, d.z, hex, 0.3, 7, 0.28);
        break;
      }
      case 'kill': {
        const big = !!d.boss || d.kind === 'brute';
        inkBurst(d.x, d.z, big);
        star(d.x, 1.0, d.z, '#ffffff', big ? 0.95 : 0.7, 0.12);
        embers(d.x, 0.3, 1.5, d.z, scaleN(4), 0.35);
        if (d.boss) ring(d.x, d.z, '#ffcf7a', 0.5, 10, 0.6);
        break;
      }
      case 'dash':
        smoke(d.x, d.z, scaleN(4), 0.3, { size: 0.07, rise: 0.3, life: 0.4, fam: dust });
        burstSparks(d.x, 0.3, d.z, '#ff5367', 6, 4, { up: 0.5, dirX: -(d.fx || 0), dirZ: -(d.fz || 0), spread: 0.5, life: 0.25 });
        break;
      case 'cast': {
        const hex = ELEMENT[d.kind] || ELEMENT.bolt;
        const hx = d.x + (d.fx || 0) * 0.6;
        const hz = d.z + (d.fz || 0) * 0.6;
        star(hx, 1.45, hz, hex, 0.5, 0.15);
        burstSparks(hx, 1.45, hz, hex, 8, 5, { up: 1, dirX: d.fx || 0, dirZ: d.fz || 0, spread: 0.6, life: 0.25 });
        break;
      }
      case 'special': {
        const k = 0.6 + 0.4 * Math.min(1, d.charge ?? 1);
        ring(d.x + (d.fx || 0) * 0.7, d.z + (d.fz || 0) * 0.7, '#ffcf7a', 0.4, 14 * k, 0.45);
        ring(d.x, d.z, '#ff8a3a', 0.3, 9 * k, 0.35);
        burstSparks(d.x + (d.fx || 0) * 0.7, 0.2, d.z + (d.fz || 0) * 0.7, '#ffd58a', 22, 10 * k, { up: 3.5, life: 0.45 });
        star(d.x + (d.fx || 0) * 0.7, 0.5, d.z + (d.fz || 0) * 0.7, '#fff3d0', 0.7, 0.16);
        break;
      }
      case 'heal':
        healT = 0.7;
        ring(playerPos.x, playerPos.z, '#b9f27a', 0.3, 3.5, 0.5);
        numbers.heal(d.amount, playerPos.x, playerPos.z);
        break;
      case 'spawn':
        smoke(d.x, d.z, scaleN(12), 0.6);
        ring(d.x, d.z, '#9a6cff', 0.2, 4, 0.5);
        embers(d.x, 0.1, 0.6, d.z, scaleN(5), 0.4, '#b98cff');
        break;
      case 'chain': {
        const hex = ELEMENT[d.element] || ELEMENT.lightning;
        let from = d.from;
        for (const to of d.to || []) {
          if (!from || !to) continue;
          zigzag(from.x, 1.1, from.z, to.x, 1.1, to.z, hex);
          burstSparks(to.x, 1.0, to.z, hex, 4, 4, { life: 0.2 });
          from = to;
        }
        break;
      }
      case 'zone':
        ring(d.x, d.z, ELEMENT[d.kind] || '#ffffff', 0.3, (d.r || 1.5) * 2.5, 0.35);
        break;
      case 'player-dead':
        embers(d.x, 0.2, 1.4, d.z, scaleN(16), 0.4, '#ffb070');
        break;
      case 'chamber':
        clear();
        break;
      default:
        break;
    }
  }
  shared.fx = onEvent;

  function clear() {
    for (const f of families) f.pool.n = 0;
    numbers.clear();
    bars.clear();
    slashes.clear();
    for (const r of ribbons) {
      r.arc = null;
      r.mesh.visible = false;
    }
    for (const s of teles) {
      s.id = null;
      s.group.visible = false;
    }
  }

  // ------------------------------------------------------------------ per frame
  let emberAcc = 0;
  let debugDone = false;
  function update(sim, run, alpha = 1, dtIn = 1 / 60) {
    // screen time for what is read (numbers, bars, the vignette); the presentation time-scale for the world's effects
    const rdt = Math.min(Math.max(dtIn || 0, 0), 0.1);
    const ts = ctx?.feel?.scale ?? 1;
    const dt = rdt * (Number.isFinite(ts) ? Math.max(0, Math.min(1, ts)) : 1);
    clock += rdt;
    if (!debugDone && typeof window !== 'undefined' && window.__eternalwars?.debug && window.__eternalwars.ctx === ctx) {
      debugDone = true;
      window.__eternalwars.debug.vfx = { fire: onEvent, stats: () => api.stats(), clear, feel: () => feel.state(), numbers: numbers.nums, bars: bars.bars };
    }
    const tr = tier();
    const cap = CAPS[tr] || CAPS.medium;
    sparks.pool.cap = Math.min(sparks.cap, cap);
    const p = sim?.player;
    if (p) {
      const px = p.px != null ? p.px + (p.x - p.px) * alpha : p.x;
      const pz = p.pz != null ? p.pz + (p.z - p.pz) * alpha : p.z;
      if (Number.isFinite(px) && Number.isFinite(pz)) {
        playerPos.x = px;
        playerPos.z = pz;
      }
    }
    // ribbons follow the player through a lunge
    for (const r of ribbons) updateRibbon(r, dt, playerPos.x, playerPos.z);

    // telegraphs and dying embers from the sim's enemies and the debug gallery
    for (const s of teles) s.used = false;
    emberAcc += dt * (tr === 'low' ? 14 : 28);
    const emberN = Math.floor(emberAcc);
    emberAcc -= emberN;
    scanEmberN = emberN;
    scanAlpha = alpha;
    scan(sim?.enemies);
    if (shared.galleryOn) scan(shared.gallery);
    for (const s of teles) {
      if (!s.used) {
        s.group.visible = false;
        s.id = null;
      }
    }
    updateRest(sim, run, alpha, dt, tr);
    slashes.update(dt);
    // what the player reads: hidden in cinematics, dialogue and transitions
    const hidden = !!ctx?.view?.cinematicActive || ctx?.state?.menu === 'dialogue' || !!ctx?.state?.transition;
    numbers.update(rdt, p ? playerPos : null, hidden);
    bars.update(sim?.enemies, rdt, hidden, { elite: ctx?.state?.chamber?.kind === 'elite', alpha });
    feel.update(rdt);
  }

  let scanEmberN = 0;
  let scanAlpha = 1;
  function scan(list) {
    const emberN = scanEmberN;
    const alpha = scanAlpha;
    {
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.telegraph && e.alive !== false && e.galleryClip !== 'dead') drawTelegraph(e);
        if (e.alive === false && (e.dying || 0) < 0.85 && emberN > 0) {
          const x = e.px != null ? e.px + (e.x - e.px) * alpha : e.x;
          const z = e.pz != null ? e.pz + (e.z - e.pz) * alpha : e.z;
          // the body dissolves into ink: mostly dark ash flakes, a few embers in it
          const top = 1.4 * (1 - (e.dying || 0) * 0.6);
          const nEmber = emberN > 2 ? 1 : 0;
          inkFlakes(x, 0.2, top, z, emberN - nEmber, 0.3);
          if (nEmber) embers(x, 0.2, top, z, nEmber, 0.3);
        }
      }
    }
  }

  function updateRest(sim, run, alpha, dt, tr) {

    // projectiles
    for (const s of projs) s.used = false;
    for (const pr of sim?.projectiles || EMPTY) {
      let slot = null;
      for (const s of projs) if (s.id === pr.id) slot = s;
      if (!slot) for (const s of projs) if (s.id === null) slot = s;
      if (!slot) continue;
      const fresh = slot.id !== pr.id;
      slot.id = pr.id;
      slot.used = true;
      const x = pr.px != null ? pr.px + (pr.x - pr.px) * alpha : pr.x;
      const z = pr.pz != null ? pr.pz + (pr.z - pr.pz) * alpha : pr.z;
      const isSpear = pr.owner === 'enemy' && (pr.kind === 'spear' || !ELEMENT[pr.kind]);
      if (fresh) {
        slot.kind = pr.kind;
        slot.shaft.visible = isSpear;
        slot.head.visible = isSpear;
        slot.bolt.visible = !isSpear;
        const hex = pr.owner === 'enemy' && !isSpear ? '#ff5a4a' : ELEMENT[pr.kind] || ELEMENT.bolt;
        slot.bolt.material = fxMat(hex);
        slot.hex = hex;
      }
      slot.g.position.set(x, isSpear ? 1.2 : 1.15, z);
      slot.g.rotation.set(0, rotYFor(pr.vx || 0, pr.vz || 1), 0);
      slot.g.visible = true;
      if (!isSpear) {
        slot.bolt.rotation.z += dt * 18;
        slot.trail += dt;
        if (slot.trail > 0.025) {
          slot.trail = 0;
          burstSparks(x, 1.15, z, slot.hex, 2, 1.2, TRAIL);
        }
      }
    }
    for (const s of projs) {
      if (!s.used) {
        s.g.visible = false;
        s.id = null;
      }
    }

    // zones
    for (const s of zones) s.used = false;
    for (const zn of sim?.zones || EMPTY) {
      let slot = null;
      for (const s of zones) if (s.id === zn.id) slot = s;
      if (!slot) for (const s of zones) if (s.id === null) slot = s;
      if (!slot) continue;
      if (slot.id !== zn.id) {
        const hex = ELEMENT[zn.kind] || '#ffffff';
        slot.fill.material = fxMat(hex, { additive: false, opacity: 0.22 });
        slot.edge.material = fxMat(hex, { opacity: 0.8 });
        slot.hex = hex;
      }
      slot.id = zn.id;
      slot.used = true;
      const life = zn.life || 1;
      const k = Math.min(1, (zn.t || 0) / 0.2) * Math.min(1, Math.max(0, (life - (zn.t || 0)) / 0.3));
      const r = (zn.r || 1.5) * (0.6 + 0.4 * k);
      slot.g.position.set(zn.x, 0.035, zn.z);
      slot.g.scale.set(r, 1, r);
      slot.edge.scale.setScalar(1 + Math.sin((zn.t || 0) * 8) * 0.03);
      slot.g.visible = k > 0.01;
      if (rand() < dt * 18 * k) {
        const a = rand() * TAU;
        const d = rand() * r;
        if (zn.kind === 'lightning') zigzag(zn.x + Math.cos(a) * d, 0.05, zn.z + Math.sin(a) * d, zn.x + Math.cos(a) * d, 1.2, zn.z + Math.sin(a) * d, slot.hex, 0.1, 3, 0.25);
        else embers(zn.x + Math.cos(a) * d, 0.05, 0.3, zn.z + Math.sin(a) * d, 1, 0.1, slot.hex);
      }
    }
    for (const s of zones) {
      if (!s.used) {
        s.g.visible = false;
        s.id = null;
      }
    }

    // heal motes
    if (healT > 0) {
      healT -= dt;
      if (rand() < dt * 40) embers(playerPos.x, 0.1, 1.2, playerPos.z, 1, 0.45, '#c8f58a');
    }

    // the reward pickup (and its collect burst)
    const reward = run?.reward || null;
    if (reward && reward === lastReward && reward.taken && !lastRewardTaken) {
      const hex = pickupColour(reward.kind, reward.giver);
      burstSparks(reward.x, 0.8, reward.z, hex, 18, 5, { up: 4, life: 0.6, grav: 3 });
      ring(reward.x, reward.z, hex, 0.3, 6, 0.4);
      star(reward.x, 0.9, reward.z, hex, 0.7, 0.2);
    }
    lastReward = reward;
    lastRewardTaken = !!reward?.taken;
    pickups.update(reward, dt);
    if (reward && !reward.taken && rand() < dt * 6) {
      const hex = pickupColour(reward.kind, reward.giver);
      embers(reward.x, 0.3, 0.9, reward.z, 1, 0.3, hex);
    }

    // particles
    const red = reduced();
    for (const f of families) {
      if (f === bolts) stepSegments(dt);
      else stepPool(f.pool, red ? dt * 1.4 : dt);
      drawFamily(f);
    }
  }

  const api = {
    onEvent,
    update,
    /** Debug: fire an effect by event name with a payload (window.__eternalwars.debug.vfx.fire('hit', {...})). */
    fire: onEvent,
    /** Debug: the feel state (time-scale, last-kill sequence, vignette). */
    feel: () => feel.state(),
    stats() {
      let calls = 0;
      for (const f of families) if (f.mesh.count) calls++;
      if (slashes.count()) calls += 2;
      for (const r of ribbons) if (r.mesh.visible) calls++;
      for (const s of teles) if (s.group.visible) calls += 2;
      for (const s of projs) if (s.g.visible) calls += 1;
      for (const s of zones) if (s.g.visible) calls += 2;
      return { drawCalls: calls, particles: families.map((f) => f.pool.n) };
    },
    dispose() {
      if (shared.fx === onEvent) shared.fx = null;
      feel.dispose();
      numbers.dispose();
      bars.dispose();
      slashes.dispose();
      pickups.dispose();
      scene.remove(root);
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      if (typeof window !== 'undefined' && window.__eternalwars?.debug?.vfx && window.__eternalwars.ctx === ctx) delete window.__eternalwars.debug.vfx;
    },
  };
  return api;
}
