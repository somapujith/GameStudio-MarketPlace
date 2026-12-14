// The street's vehicles and passers-by as merged, vertex-coloured geometry for ONE shared body material and ONE shared lamp material (the street
// draws all of them in two BatchedMesh multi-draws: scene/street-batch.js). Parts painted '#ffffff' take the per-instance tint (tintMask below),
// everything else keeps its own colour. Vehicles face +x (front = +x, their right side = +z), origin on the ground in the middle of the wheelbase.
//
//   V.traffic(detail)  the moving traffic, per type: { bodies: { variant: geometry }, lights: { run, brake, indL, indR }, wheel, wheels: [[x, y, z]],
//                      seats: { rider | passenger | pillion: [x, y, z] } } plus riders: { ride, cycle, pillion, passenger } (seated people, pelvis at the
//                      origin, shirts tinted). detail 0: low (wheels baked into the body, no small parts), 1: medium (spinning wheels), 2: high.
//   V.auto() / bike(rider) / car() / bus() / bicycle()   one merged body (wheels baked) + its lamps: the parked scooters and older callers
//   V.walkerTorso() / walkerLeg()                        the instanced pedestrians' parts
//
// Real sizes (m): Bajaj RE auto-rickshaw 2.65 x 1.30 x 1.74, Activa-style scooter 1.80 x 0.70 x 1.15, 100 cc commuter motorbike 2.00 x 0.74 x 1.08,
// hatchback 3.60 x 1.55 x 1.52, TSRTC city bus 11.0 x 2.5 x 3.0, roadster bicycle 1.75 x 0.6 x 1.1.
import {
  BoxGeometry, CapsuleGeometry, CatmullRomCurve3, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Shape, ShaderChunk, SphereGeometry,
  SRGBColorSpace, TorusGeometry, Matrix4, Quaternion, Euler, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _a = new Vector3();
const _b = new Vector3();
const _up = new Vector3(0, 1, 0);
const PI = Math.PI;

/**
 * The per-instance tint reaches only the parts painted white (uv.x = 1): skin, glass, tyres and liveries keep their own colour. Works for an
 * InstancedMesh (instanceColor) and for a BatchedMesh (getBatchingColor); one program per material as before.
 */
export function tintMask(material) {
  material.onBeforeCompile = (sh) => {
    const chunk = ShaderChunk.color_vertex
      .replace('vColor.rgb *= instanceColor.rgb;', 'vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, uv.x );')
      .replace('vColor *= getBatchingColor( getIndirectIndex( gl_DrawID ) );', 'vColor.rgb *= mix( vec3( 1.0 ), getBatchingColor( getIndirectIndex( gl_DrawID ) ).rgb, uv.x );');
    sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', chunk);
  };
  material.customProgramCacheKey = () => 'tc-tintmask2';
  return material;
}

/** Triangles of a (non-indexed or indexed) geometry. */
export const trianglesOf = (g) => (g ? (g.index ? g.index.count : g.attributes.position.count) / 3 : 0);

export function createVehicleKit(k) {
  let DET = 2; // the detail level of what is being built right now
  const sg = (a, b, c) => (DET <= 0 ? a : DET === 1 ? b : c);

  /** a primitive transformed into place and painted: place(list, geometry, colour, [x,y,z], [rx,ry,rz], [sx,sy,sz]) or a Matrix4 as `pos` */
  const place = (list, g0, hex, pos, rot = [0, 0, 0], scl = [1, 1, 1]) => {
    // mergeGeometries wants every geometry indexed or none: RoundedBoxGeometry is not indexed, so everything is
    const g = g0.index ? g0.toNonIndexed() : g0;
    if (pos && pos.isMatrix4) g.applyMatrix4(pos);
    else {
      _e.set(rot[0], rot[1], rot[2], 'YXZ');
      _q.setFromEuler(_e);
      _m.compose(_a.set(pos[0], pos[1], pos[2]), _q, _b.set(scl[0], scl[1], scl[2]));
      g.applyMatrix4(_m);
    }
    k.paint(g, hex);
    // uv.x = 1 marks the parts the instance tint reaches (painted white), 0 the rest
    const n = g.attributes.position.count;
    const uv = new Float32Array(n * 2);
    if (hex.toLowerCase() === '#ffffff') for (let i = 0; i < n; i++) uv[i * 2] = 1;
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    list.push(g);
    return g;
  };
  // Big panels get softened edges (a vehicle of hard-edged cubes reads as a toy brick); small bits stay sharp. Merged and batched: triangles, never a draw call.
  const box = (l, w, h, d, hex, pos, rot, scl) => {
    const m = Math.min(w, h, d);
    place(l, m >= 0.18 && DET > 0 ? new RoundedBoxGeometry(w, h, d, 1, Math.min(0.12, m * 0.3)) : new BoxGeometry(w, h, d), hex, pos, rot, scl);
  };
  /** a box with an explicit corner radius (0 or detail 0: sharp) */
  const rbox = (l, w, h, d, r, hex, pos, rot, scl) => {
    const rr = Math.min(r, Math.min(w, h, d) / 2 - 1e-3);
    place(l, rr > 0.004 && DET > 0 ? new RoundedBoxGeometry(w, h, d, 1, rr) : new BoxGeometry(w, h, d), hex, pos, rot, scl);
  };
  const cyl = (l, rt, rb, h, seg, hex, pos, rot, scl) => place(l, new CylinderGeometry(rt, rb, h, seg), hex, pos, rot, scl);
  const sph = (l, r, hex, pos, scl, ws = sg(7, 10, 12), hs = sg(5, 7, 9)) => place(l, new SphereGeometry(r, ws, hs), hex, pos, [0, 0, 0], scl);
  const cap = (l, r, len, hex, pos, rot, scl) => place(l, new CapsuleGeometry(r, len, sg(1, 2, 3), sg(6, 8, 10)), hex, pos, rot, scl);
  /** a rod (cylinder or capsule) from a to b */
  const rod = (l, a, b, r, hex, { seg = sg(5, 6, 8), round = false } = {}) => {
    _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = _a.length();
    if (len < 1e-5) return;
    const g = round ? new CapsuleGeometry(r, Math.max(1e-3, len), sg(1, 2, 2), seg) : new CylinderGeometry(r, r, len, seg);
    _q.setFromUnitVectors(_up, _a.normalize());
    _m.compose(_b.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _q, new Vector3(1, 1, 1));
    place(l, g, hex, _m);
  };
  /** a limb: two rods with rounded ends through a joint */
  const limb = (l, a, j, b, r0, r1, hexA, hexB = hexA) => {
    rod(l, a, j, r0, hexA, { round: true });
    rod(l, j, b, r1, hexB, { round: true });
  };
  /** half a ring over a wheel (a mudguard / arch): centre, radius, tube, width across, colour */
  const guard = (l, x, y, z, R, t, w, hex, arc = PI) => place(l, new TorusGeometry(R, t, sg(3, 4, 5), sg(6, 10, 14), arc), hex, [x, y, z], [0, 0, (PI - arc) / 2], [1, 1, w / (2 * t)]);

  /**
   * A side profile (points [x, y], smoothed into a closed curve) extruded `depth` across z, centred, with rounded edges. `taper(x, y)` scales z
   * (a nose narrower than the dash, a tumblehome); `sharp` keeps the points as corners. Smooth normals.
   */
  const ext = (l, pts, depth, hex, { pos = [0, 0, 0], rot = [0, 0, 0], bevel = 0.04, taper = null, sharp = false, n = sg(2, 3, 3), straight = 0 } = {}) => {
    let outline;
    if (straight > 0) pts = densify(pts, straight);
    if (sharp) outline = pts.map((p) => new Vector2(p[0], p[1]));
    else {
      const c = new CatmullRomCurve3(pts.map((p) => new Vector3(p[0], p[1], 0)), true, 'centripetal');
      // samples per control segment (dense where the control points are: arches, noses), not per metre
      outline = c.getPoints(pts.length * n).slice(0, -1).map((p) => new Vector2(p.x, p.y));
    }
    const b = DET > 0 ? Math.min(bevel, depth / 3) : 0;
    const g0 = new ExtrudeGeometry(new Shape(outline), {
      depth: depth - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 1, steps: 1,
    });
    g0.translate(0, 0, -(depth - 2 * b) / 2);
    if (taper) {
      const p = g0.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * taper(p.getX(i), p.getY(i)));
    }
    g0.deleteAttribute('normal');
    g0.deleteAttribute('uv');
    const m = mergeVertices(g0, 1e-4);
    m.computeVertexNormals();
    const g = m.toNonIndexed();
    g0.dispose();
    m.dispose();
    return place(l, g, hex, pos, rot);
  };
  /** extra points on long straight edges, so the smoothing curve keeps them straight (a bus' sill must not sag between its wheels) */
  const densify = (pts, maxLen) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      out.push(a);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const m = Math.floor(len / maxLen);
      for (let j = 1; j < m; j++) out.push([a[0] + ((b[0] - a[0]) * j) / m, a[1] + ((b[1] - a[1]) * j) / m]);
    }
    return out;
  };
  const ss = (t) => {
    const x = t < 0 ? 0 : t > 1 ? 1 : t;
    return x * x * (3 - 2 * x);
  };

  const SKIN = ['#b98660', '#a8744e', '#8a5a3a', '#c4966c'];
  const BLK = '#19191b';
  const DARK = '#2a2a2e';
  const GREY = '#5a5e62';
  const CHROME = '#c3c8cc';
  const GLASS = '#22303a';
  const VINYL = '#2b211d';
  const TYRE = '#141414';
  /** Contact shading baked into the vertex colours: the lower part of a vehicle is darker (grounded, in the shade under the body), the roof as painted. */
  const grounded = (g, top = 1.1) => {
    const pos = g.attributes.position.array;
    const col = g.attributes.color && g.attributes.color.array;
    if (!col) return g;
    for (let i = 0, n = pos.length / 3; i < n; i++) {
      const t = Math.min(1, Math.max(0, (pos[i * 3 + 1] - 0.08) / top));
      const f = 0.66 + 0.34 * t * t * (3 - 2 * t);
      col[i * 3] *= f;
      col[i * 3 + 1] *= f;
      col[i * 3 + 2] *= f;
    }
    g.attributes.color.needsUpdate = true;
    return g;
  };
  /** Repaint: every vertex of colour `from` (sRGB hex) becomes `to` (the second auto livery is the first one repainted, not built again). */
  const repaint = (g, pairs) => {
    const col = g.attributes.color.array;
    const c = new Color();
    const P = pairs.map(([a, b]) => [c.setStyle(a, SRGBColorSpace).toArray(), c.setStyle(b, SRGBColorSpace).toArray()]);
    for (let i = 0; i < col.length; i += 3) {
      for (const [f, t] of P) {
        if (Math.abs(col[i] - f[0]) < 1e-6 && Math.abs(col[i + 1] - f[1]) < 1e-6 && Math.abs(col[i + 2] - f[2]) < 1e-6) {
          col[i] = t[0];
          col[i + 1] = t[1];
          col[i + 2] = t[2];
          break;
        }
      }
    }
    return g;
  };
  const mergeList = (list, ground = 0) => (list.length ? (ground ? grounded(k.merge(list), ground) : k.merge(list)) : null);

  // --- wheels -----------------------------------------------------------------------------------------------------------------------------------------
  /**
   * A wheel centred on the origin, axle along z (symmetric, so the same geometry serves both sides), with features that show it turning: wheel nuts,
   * spokes or alloy arms in a lighter colour than the rim. R radius, w tyre width.
   */
  const wheelParts = (l, x, y, z, R, w, { rim = '#8e949a', spokes = 0, arms = 0, nuts = 5, hub = '#5f6468' } = {}) => {
    const t = Math.min(w / 2, R * 0.28);
    place(l, new TorusGeometry(R - t, t, sg(4, 6, 8), sg(8, 14, 20)), TYRE, [x, y, z], [0, 0, 0], [1, 1, w / (2 * t)]);
    const rr = R - t * 1.25;
    if (spokes) {
      place(l, new TorusGeometry(rr, 0.012, 3, sg(10, 16, 24)), rim, [x, y, z]);
      cyl(l, R * 0.12, R * 0.12, w * 0.9, sg(6, 8, 10), hub, [x, y, z], [PI / 2, 0, 0]);
      if (DET > 0) for (let i = 0; i < spokes; i++) box(l, 0.006, rr * 2, 0.006, '#d4d8dc', [x, y, z], [0, 0, (i * PI) / spokes + (i % 2 ? 0.08 : -0.08)]);
    } else {
      cyl(l, rr, rr, w * 0.82, sg(8, 12, 16), rim, [x, y, z], [PI / 2, 0, 0]);
      if (DET > 0) {
        cyl(l, R * 0.2, R * 0.2, w * 0.92, sg(6, 8, 10), hub, [x, y, z], [PI / 2, 0, 0]);
        for (let i = 0; i < arms; i++) box(l, 0.035 * R / 0.3, rr * 1.7, w * 0.86, '#c9ced2', [x, y, z], [0, 0, (i * PI) / arms]);
        if (!arms) {
          for (let i = 0; i < nuts; i++) {
            const a = (i / nuts) * PI * 2;
            cyl(l, R * 0.05, R * 0.05, w * 0.96, 5, '#d0d4d8', [x + Math.cos(a) * R * 0.34, y + Math.sin(a) * R * 0.34, z], [PI / 2, 0, 0]);
          }
        }
      }
    }
  };
  const WHEEL = {
    auto: { R: 0.215, w: 0.12, o: { rim: '#3c3f42', nuts: 4, hub: '#8a8f94' } },
    scooter: { R: 0.22, w: 0.1, o: { rim: '#3a3d40', arms: 5 } },
    moto: { R: 0.3, w: 0.085, o: { rim: '#b8bdc2', spokes: 12 } },
    car: { R: 0.28, w: 0.17, o: { rim: '#9aa0a6', nuts: 4, hub: '#c6cbd0' } },
    bus: { R: 0.5, w: 0.28, o: { rim: '#b9bcbf', nuts: 8, hub: '#6e7276' } },
    bicycle: { R: 0.34, w: 0.04, o: { rim: '#a9aeb3', spokes: 14 } },
  };
  const wheelGeo = (type) => {
    const W = WHEEL[type];
    const l = [];
    wheelParts(l, 0, 0, 0, W.R, W.w, W.o);
    return k.merge(l);
  };

  // --- seated people (riders, pillions, passengers): pelvis at the origin, facing +x; shirts painted white take the tint ------------------------------
  const person = (l, { hand = [0.72, 0.17, 0.3], knee = [0.36, 0.02, 0.14], foot = [0.3, -0.52, 0.15], lean = 0.16, helmet = true, skin = SKIN[1], legs = '#2a2a34', hair = '#141210', footDown = 0 } = {}) => {
    const sh = '#ffffff';
    cap(l, 0.12, 0.14, legs, [0, 0.04, 0], [PI / 2, 0, 0]); // hips
    cap(l, 0.15, 0.26, sh, [Math.sin(lean) * 0.3, 0.33, 0], [0, 0, -lean], [1, 1, 0.74]); // torso
    const sx = Math.sin(lean) * 0.52;
    cap(l, 0.068, 0.26, sh, [sx, 0.52, 0], [PI / 2, 0, 0]); // shoulders
    cyl(l, 0.048, 0.052, 0.09, sg(5, 6, 8), skin, [sx + 0.02, 0.62, 0]);
    sph(l, 0.105, skin, [sx + 0.03, 0.73, 0], [0.95, 1.08, 0.9]);
    if (helmet) {
      sph(l, 0.13, '#1c1d20', [sx + 0.02, 0.77, 0], [1.08, 0.9, 0.98]);
      if (DET > 0) box(l, 0.05, 0.07, 0.17, '#0c1014', [sx + 0.13, 0.74, 0], [0, 0, -0.2]); // visor
    } else sph(l, 0.11, hair, [sx + 0.015, 0.76, 0], [1, 0.72, 0.98]);
    for (const s of [-1, 1]) {
      const sh0 = [sx, 0.5, s * 0.18];
      const hd = [hand[0], hand[1], s * hand[2]];
      const el = [(sh0[0] + hd[0]) / 2 - 0.02, (sh0[1] + hd[1]) / 2 - 0.08, s * (0.18 + hand[2]) / 2 + s * 0.04];
      limb(l, sh0, el, hd, 0.048, 0.04, sh, skin);
      sph(l, 0.042, skin, hd, [1, 0.8, 1], 6, 4);
      const hp = [0.02, 0.02, s * 0.1];
      // footDown (the seat height): stopped, the left foot reaches for the road beside the vehicle
      const down = footDown > 0 && s < 0;
      const kn = down ? [0.2, -0.28, -0.26] : [knee[0], knee[1], s * knee[2]];
      const ft = down ? [0.12, -footDown + 0.06, -0.33] : [foot[0], foot[1], s * foot[2]];
      limb(l, hp, kn, ft, 0.075, 0.058, legs);
      box(l, 0.2, 0.07, 0.09, '#1a1714', [ft[0] + 0.05, ft[1] - 0.03, ft[2]]); // shoe
    }
  };
  /** a woman riding pillion side-saddle (both legs on the left, the kerb side), saree / salwar tinted, hand on the rider's shoulder */
  const sidesaddle = (l) => {
    const sh = '#ffffff';
    const skin = SKIN[3];
    cap(l, 0.13, 0.12, sh, [0, 0.05, -0.02], [PI / 2, 0, 0]);
    cap(l, 0.14, 0.24, sh, [0, 0.33, -0.02], [0.12, 0, 0], [1, 1, 0.78]);
    cap(l, 0.062, 0.24, sh, [0, 0.52, -0.02], [PI / 2, 0, 0]);
    cyl(l, 0.046, 0.05, 0.09, sg(5, 6, 8), skin, [0.01, 0.61, -0.03]);
    sph(l, 0.1, skin, [0.02, 0.72, -0.04], [0.95, 1.08, 0.9]);
    sph(l, 0.106, '#141210', [0.0, 0.75, -0.04], [1.02, 0.78, 1]);
    if (DET > 0) sph(l, 0.06, '#141210', [-0.09, 0.7, -0.04]); // the bun
    // the dupatta over a shoulder
    if (DET > 0) box(l, 0.04, 0.4, 0.16, sh, [-0.1, 0.4, 0.1], [0.1, 0, 0.15]);
    // legs to the left, under the saree: a skirt from the hips down
    limb(l, [0.02, 0.02, -0.1], [0.08, 0.02, -0.42], [0.1, -0.42, -0.44], 0.1, 0.085, sh);
    limb(l, [0.02, 0.02, 0.02], [0.12, 0.02, -0.38], [0.16, -0.42, -0.36], 0.09, 0.08, sh);
    box(l, 0.18, 0.06, 0.08, '#3a2418', [0.17, -0.46, -0.42]);
    box(l, 0.18, 0.06, 0.08, '#3a2418', [0.23, -0.46, -0.34]);
    // a hand on the rider's shoulder, the other in her lap
    limb(l, [0.02, 0.5, 0.17], [0.12, 0.38, 0.22], [0.3, 0.52, 0.12], 0.042, 0.036, sh, skin);
    limb(l, [0.02, 0.5, -0.19], [0.06, 0.3, -0.24], [0.12, 0.12, -0.2], 0.042, 0.036, sh, skin);
  };
  const riderGeos = () => {
    const ride = [];
    person(ride, {});
    const cycle = [];
    person(cycle, { hand: [0.6, 0.07, 0.27], knee: [0.34, -0.06, 0.12], foot: [0.18, -0.6, 0.12], lean: 0.08, helmet: false, skin: SKIN[2], legs: '#d9d3c2' });
    const pillion = [];
    sidesaddle(pillion);
    const passenger = [];
    person(passenger, { hand: [0.32, 0.02, 0.16], knee: [0.42, 0.02, 0.14], foot: [0.46, -0.46, 0.15], lean: -0.05, helmet: false, skin: SKIN[0] });
    // the same riders at a standstill, left foot down on the road (the vehicle leans onto it: traffic-sim.js)
    const rideStop = [];
    person(rideStop, { footDown: 0.88 });
    const cycleStop = [];
    person(cycleStop, { hand: [0.6, 0.07, 0.27], knee: [0.34, -0.06, 0.12], foot: [0.18, -0.6, 0.12], lean: 0.08, helmet: false, skin: SKIN[2], legs: '#d9d3c2', footDown: 0.96 });
    return {
      ride: mergeList(ride, 0.9), cycle: mergeList(cycle, 0.9), pillion: mergeList(pillion, 0.9), passenger: mergeList(passenger, 0.9),
      rideStop: mergeList(rideStop, 0.9), cycleStop: mergeList(cycleStop, 0.9),
    };
  };

  // --- the vehicles ----------------------------------------------------------------------------------------------------------------------------------
  /** lamps: run (head + tail, always lit, brighter at night), brake, indicators left / right */
  const lampSet = () => ({ run: [], brake: [], indL: [], indR: [] });
  const AMBER = '#ffa424';
  const HEAD = '#fff2c0';
  const TAIL = '#ff2a14';
  const STOP = '#ff1a0c';

  /** Bajaj RE style auto-rickshaw: livery 'yb' (yellow body, black canopy) or 'gy' (green body, yellow canopy). Wheels at x = +0.99 (front) and -0.99 (rear, z +-0.58). */
  const AUTO_LIVERY = { yb: ['#f0bb14', '#161616'], gy: ['#1f7a3c', '#f0bb14'] };
  function buildAuto(livery, L, b) {
    const [BODY, TOP] = AUTO_LIVERY[livery];
    // chassis, engine and floor
    rbox(b, 1.95, 0.1, 1.16, 0.03, BLK, [-0.22, 0.36, 0]);
    rbox(b, 0.78, 0.2, 0.8, 0.04, DARK, [-0.82, 0.38, 0]);
    // the rear tub: low at the passenger seat, high quarters at the back
    ext(b, [[-1.3, 0.45], [-1.34, 0.7], [-1.27, 0.93], [-1.02, 0.96], [-0.86, 0.68], [-0.5, 0.64], [-0.1, 0.63], [-0.06, 0.45]], 1.3, BODY, { bevel: 0.05 });
    // the nose: a curved cowl in front of the driver, narrowing to the headlamp
    ext(b, [[0.42, 0.42], [0.78, 0.45], [0.86, 0.54], [1.18, 0.58], [1.3, 0.74], [1.29, 0.92], [1.17, 1.05], [0.9, 1.1], [0.62, 1.1], [0.44, 1.0]], 1.02, BODY, {
      bevel: 0.05, taper: (x) => 1 - 0.4 * ss((x - 0.55) / 0.75),
    });
    // the rear seat (bench + backrest) and the driver's seat
    rbox(b, 0.5, 0.12, 1.12, 0.04, VINYL, [-0.55, 0.7, 0]);
    rbox(b, 0.11, 0.42, 1.12, 0.04, VINYL, [-0.95, 1.04, 0], [0, 0, 0.12]);
    rbox(b, 0.32, 0.1, 0.42, 0.03, VINYL, [0.02, 0.66, 0]);
    // the windscreen and its frame
    box(b, 0.03, 0.56, 1.0, GLASS, [0.66, 1.37, 0], [0, 0, 0.35]);
    if (DET > 0) box(b, 0.035, 0.6, 1.06, BLK, [0.672, 1.37, 0], [0, 0, 0.35], [1, 1, 1]);
    // the canopy: an arched hood on pillars, rolled-up side curtains, the rear canvas
    const arch = [];
    const N = sg(6, 9, 12);
    for (let i = 0; i <= N; i++) {
      const a = PI - (i / N) * PI;
      arch.push([Math.cos(a) * 0.7, 1.47 + Math.sin(a) * 0.27]);
    }
    for (let i = N; i >= 0; i--) {
      const a = PI - (i / N) * PI;
      arch.push([Math.cos(a) * 0.66, 1.47 + Math.sin(a) * 0.235]);
    }
    ext(b, arch, 1.96, TOP, { pos: [-0.36, 0, 0], rot: [0, PI / 2, 0], bevel: 0.015, sharp: true });
    box(b, 0.04, 0.62, 1.34, TOP, [-1.32, 1.2, 0], [0, 0, -0.04]);
    if (DET > 0) {
      box(b, 0.045, 0.16, 0.5, GLASS, [-1.33, 1.3, 0], [0, 0, -0.04]);
      for (const s of [-1, 1]) cyl(b, 0.035, 0.035, 1.5, sg(5, 6, 8), TOP, [-0.48, 1.44, s * 0.69], [0, 0, PI / 2]);
    }
    for (const s of [-1, 1]) {
      rod(b, [0.63, 1.06, s * 0.45], [0.57, 1.47, s * 0.66], 0.018, BLK);
      rod(b, [-0.12, 0.62, s * 0.64], [-0.12, 1.47, s * 0.67], 0.018, BLK);
      rod(b, [-1.28, 0.9, s * 0.64], [-1.28, 1.47, s * 0.67], 0.018, BLK);
      if (DET > 0) rod(b, [-0.95, 1.0, s * 0.66], [-0.2, 1.0, s * 0.66], 0.012, CHROME); // grab rail
    }
    // the driver: khaki uniform, hands on the bars
    const kh = '#b39b66';
    cap(b, 0.155, 0.28, kh, [0.12, 1.0, 0], [0, 0, -0.12], [1, 1, 0.78]);
    cap(b, 0.065, 0.28, kh, [0.15, 1.2, 0], [PI / 2, 0, 0]);
    cyl(b, 0.048, 0.05, 0.08, 6, SKIN[2], [0.17, 1.29, 0]);
    sph(b, 0.103, SKIN[2], [0.18, 1.39, 0], [0.95, 1.08, 0.9]);
    sph(b, 0.106, '#121110', [0.165, 1.425, 0], [1, 0.7, 0.98]);
    for (const s of [-1, 1]) {
      limb(b, [0.14, 1.18, s * 0.19], [0.36, 1.06, s * 0.27], [0.55, 1.03, s * 0.3], 0.046, 0.038, kh, SKIN[2]);
      limb(b, [0.06, 0.72, s * 0.1], [0.36, 0.78, s * 0.14], [0.42, 0.46, s * 0.14], 0.07, 0.055, '#2c2c33');
    }
    // steering: column, bar, grips, the meter with its flag on the left
    rod(b, [0.66, 0.98, 0], [0.86, 0.58, 0], 0.022, BLK);
    rod(b, [0.55, 1.03, -0.34], [0.55, 1.03, 0.34], 0.013, BLK);
    if (DET > 0) {
      rbox(b, 0.12, 0.1, 0.09, 0.02, BLK, [0.62, 1.16, -0.36]);
      rod(b, [0.6, 1.2, -0.41], [0.6, 1.44, -0.41], 0.007, CHROME);
      box(b, 0.006, 0.08, 0.13, '#c8201a', [0.6, 1.4, -0.48]);
      box(b, 0.008, 0.025, 0.13, '#f2f2ee', [0.6, 1.4, -0.48]);
    }
    if (DET > 1) {
      for (const s of [-1, 1]) {
        rod(b, [0.62, 1.1, s * 0.5], [0.66, 1.34, s * 0.6], 0.006, BLK);
        rbox(b, 0.02, 0.07, 0.11, 0.01, BLK, [0.66, 1.36, s * 0.61]);
      }
    }
    // the headlamp rim, the mudguards, the spare wheel and the yellow commercial plate at the back
    cyl(b, 0.095, 0.095, 0.07, sg(8, 12, 16), CHROME, [1.29, 0.84, 0], [0, 0, PI / 2]);
    guard(b, 0.99, 0.215, 0, 0.255, 0.025, 0.15, BLK);
    for (const s of [-1, 1]) guard(b, -0.99, 0.215, s * 0.58, 0.255, 0.025, 0.16, BLK);
    if (DET > 0) {
      cyl(b, 0.2, 0.2, 0.1, sg(8, 12, 16), TYRE, [-1.4, 0.74, 0], [0, 0, PI / 2]);
      cyl(b, 0.1, 0.1, 0.11, sg(6, 8, 10), GREY, [-1.4, 0.74, 0], [0, 0, PI / 2]);
      box(b, 0.012, 0.1, 0.3, '#e6d04a', [-1.32, 0.52, 0]);
      cyl(b, 0.028, 0.028, 0.3, 6, '#7a776f', [-1.28, 0.3, 0.42], [0, 0, PI / 2]); // exhaust
    }
    // lamps
    cyl(L.run, 0.074, 0.074, 0.02, sg(8, 12, 14), HEAD, [1.33, 0.84, 0], [0, 0, PI / 2]);
    for (const s of [-1, 1]) {
      box(L.run, 0.02, 0.07, 0.12, TAIL, [-1.35, 0.8, s * 0.5]);
      box(L.brake, 0.02, 0.09, 0.15, STOP, [-1.365, 0.8, s * 0.5]);
      const ind = s < 0 ? L.indL : L.indR;
      box(ind, 0.05, 0.045, 0.06, AMBER, [1.2, 0.98, s * 0.3]);
      box(ind, 0.02, 0.05, 0.07, AMBER, [-1.35, 0.9, s * 0.52]);
    }
    return { wheels: [[0.99, 0.215, 0], [-0.99, 0.215, -0.58], [-0.99, 0.215, 0.58]], seats: { passenger: [-0.58, 0.72, 0] } };
  }

  /** Activa-style scooter: step-through floor, leg shield, bulbous rear body; painted parts take the tint. Wheels at x = +-0.62. */
  function buildScooter(L, b) {
    const C = '#ffffff';
    ext(b, [[0.36, 0.36], [0.45, 0.6], [0.48, 0.86], [0.48, 0.98], [0.6, 0.98], [0.68, 0.74], [0.75, 0.54], [0.64, 0.45], [0.5, 0.4]], 0.42, C, {
      bevel: 0.05, taper: (x, y) => 1 - 0.22 * ss((y - 0.45) / 0.5),
    });
    rbox(b, 0.52, 0.06, 0.34, 0.02, DARK, [0.08, 0.34, 0]);
    ext(b, [[-0.1, 0.36], [-0.16, 0.56], [-0.3, 0.74], [-0.74, 0.77], [-0.96, 0.73], [-1.02, 0.62], [-0.88, 0.47], [-0.5, 0.36]], 0.4, C, {
      bevel: 0.07, taper: (x) => 1 - 0.32 * ss((-x - 0.6) / 0.42),
    });
    rbox(b, 0.68, 0.09, 0.3, 0.04, '#1b1b1e', [-0.47, 0.82, 0], [0, 0, 0.03]);
    rbox(b, 0.2, 0.15, 0.5, 0.05, C, [0.54, 1.03, 0]);
    for (const s of [-1, 1]) {
      cyl(b, 0.017, 0.017, 0.1, 6, BLK, [0.52, 1.03, s * 0.3], [PI / 2, 0, 0]);
      if (DET > 1) {
        rod(b, [0.5, 1.08, s * 0.22], [0.47, 1.27, s * 0.27], 0.005, BLK);
        rbox(b, 0.015, 0.06, 0.1, 0.008, BLK, [0.47, 1.29, s * 0.28]);
      }
    }
    rod(b, [0.6, 0.62, 0.06], [0.62, 0.22, 0.06], 0.022, GREY);
    if (DET > 0) rod(b, [0.6, 0.62, -0.06], [0.62, 0.22, -0.06], 0.022, GREY);
    guard(b, 0.62, 0.22, 0, 0.255, 0.022, 0.12, C, PI * 0.7);
    if (DET > 0) {
      box(b, 0.012, 0.08, 0.2, '#f0f0ee', [-1.02, 0.6, 0], [0, 0, 0.1]);
      cyl(b, 0.04, 0.035, 0.36, sg(6, 8, 10), CHROME, [-0.58, 0.29, 0.18], [0, 0, PI / 2]);
    }
    if (DET > 1) rod(b, [-0.62, 0.86, 0.13], [-0.92, 0.84, 0.1], 0.008, CHROME);
    box(L.run, 0.04, 0.08, 0.16, HEAD, [0.64, 1.03, 0]);
    box(L.run, 0.03, 0.05, 0.14, TAIL, [-1.02, 0.7, 0]);
    box(L.brake, 0.03, 0.065, 0.17, STOP, [-1.035, 0.7, 0]);
    for (const s of [-1, 1]) {
      const ind = s < 0 ? L.indL : L.indR;
      box(ind, 0.04, 0.035, 0.05, AMBER, [0.62, 1.0, s * 0.2]);
      box(ind, 0.03, 0.035, 0.05, AMBER, [-1.0, 0.71, s * 0.13]);
    }
    return { wheels: [[0.62, 0.22, 0], [-0.62, 0.22, 0]], seats: { rider: [-0.27, 0.86, 0], pillion: [-0.7, 0.88, 0] } };
  }

  /** 100 cc commuter motorbike: tank and side panels take the tint, spoked wheels at x = +-0.64. */
  function buildMoto(L, b) {
    const C = '#ffffff';
    ext(b, [[0.04, 0.79], [0.12, 0.93], [0.35, 0.99], [0.55, 0.95], [0.58, 0.83], [0.4, 0.75]], 0.3, C, { bevel: 0.06, taper: (x, y) => 1 - 0.25 * ss((y - 0.76) / 0.22) });
    rbox(b, 0.72, 0.08, 0.27, 0.035, '#141416', [-0.3, 0.88, 0]);
    rbox(b, 0.32, 0.18, 0.28, 0.04, C, [-0.16, 0.7, 0]);
    rbox(b, 0.34, 0.26, 0.24, 0.03, '#7c8084', [0.12, 0.43, 0]);
    cyl(b, 0.08, 0.08, 0.2, sg(6, 8, 12), '#7c8084', [0.26, 0.6, 0], [0, 0, -0.5]);
    if (DET > 1) for (let i = 0; i < 4; i++) cyl(b, 0.1, 0.1, 0.012, 10, '#8a8e92', [0.23 + i * 0.022, 0.55 + i * 0.04, 0], [0, 0, -0.5]);
    rod(b, [0.55, 0.94, 0], [0.3, 0.4, 0], 0.022, BLK);
    rod(b, [0.55, 0.92, 0], [-0.3, 0.84, 0], 0.02, BLK);
    for (const s of [-1, 1]) {
      rod(b, [0.02, 0.36, s * 0.1], [-0.64, 0.3, s * 0.1], 0.018, BLK);
      rod(b, [0.53, 0.98, s * 0.09], [0.65, 0.3, s * 0.09], 0.02, CHROME);
      if (DET > 0) rod(b, [-0.5, 0.8, s * 0.12], [-0.62, 0.32, s * 0.12], 0.016, CHROME);
      cyl(b, 0.017, 0.017, 0.11, 6, BLK, [0.5, 1.07, s * 0.34], [PI / 2, 0, 0]);
      if (DET > 1) {
        rod(b, [0.5, 1.1, s * 0.27], [0.48, 1.3, s * 0.32], 0.005, BLK);
        sph(b, 0.04, CHROME, [0.48, 1.32, s * 0.33], [0.6, 1, 1], 8, 6);
      }
    }
    rod(b, [0.5, 1.07, -0.3], [0.5, 1.07, 0.3], 0.012, BLK);
    cyl(b, 0.09, 0.08, 0.11, sg(8, 12, 14), BLK, [0.67, 0.97, 0], [0, 0, PI / 2]);
    // exhaust along the right
    rod(b, [0.32, 0.45, 0.12], [0.12, 0.26, 0.16], 0.024, CHROME, { round: true });
    rod(b, [0.12, 0.26, 0.16], [-0.35, 0.3, 0.17], 0.024, CHROME, { round: true });
    cyl(b, 0.045, 0.04, 0.46, sg(6, 8, 10), CHROME, [-0.6, 0.34, 0.18], [0, 0, PI / 2 - 0.08]);
    if (DET > 0) rbox(b, 0.62, 0.1, 0.02, 0.01, BLK, [-0.3, 0.33, -0.12]); // chain guard
    guard(b, 0.64, 0.3, 0, 0.33, 0.02, 0.1, C, PI * 0.6);
    guard(b, -0.64, 0.3, 0, 0.34, 0.02, 0.11, BLK, PI * 0.55);
    if (DET > 0) box(b, 0.012, 0.08, 0.2, '#f0f0ee', [-0.98, 0.6, 0], [0, 0, 0.15]);
    cyl(L.run, 0.075, 0.075, 0.02, sg(8, 12, 14), HEAD, [0.73, 0.97, 0], [0, 0, PI / 2]);
    box(L.run, 0.03, 0.05, 0.12, TAIL, [-0.98, 0.78, 0]);
    box(L.brake, 0.03, 0.065, 0.15, STOP, [-0.995, 0.78, 0]);
    for (const s of [-1, 1]) {
      const ind = s < 0 ? L.indL : L.indR;
      box(ind, 0.05, 0.035, 0.04, AMBER, [0.6, 0.93, s * 0.17]);
      box(ind, 0.05, 0.035, 0.04, AMBER, [-0.92, 0.79, s * 0.15]);
    }
    return { wheels: [[0.64, 0.3, 0], [-0.64, 0.3, 0]], seats: { rider: [-0.2, 0.9, 0], pillion: [-0.58, 0.92, 0] } };
  }

  /** A small hatchback (Alto / WagonR / i10 class): body and roof take the tint. Wheels at x = +-1.18, z = +-0.64. */
  function buildCar(L, b) {
    const C = '#ffffff';
    const arch = (x) => {
      const o = [];
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * PI;
        o.push([x + Math.cos(a) * 0.34, 0.3 + Math.sin(a) * 0.33]);
      }
      return o;
    };
    const lower = [[-1.78, 0.3], [-1.84, 0.62], [-1.79, 0.96], [-1.6, 1.0], [0.9, 1.0], [1.56, 0.87], [1.81, 0.74], [1.84, 0.5], [1.78, 0.3], ...arch(1.18), ...arch(-1.18)];
    ext(b, lower, 1.54, C, { bevel: 0.09, straight: 0.45, n: sg(1, 2, 2), taper: (x, y) => (1 - 0.07 * ss((Math.abs(x) - 1.35) / 0.5)) * (1 - 0.05 * ss((y - 0.8) / 0.2)) });
    rbox(b, 3.0, 0.2, 1.08, 0.05, BLK, [0, 0.38, 0]);
    ext(b, [[0.94, 0.98], [0.3, 1.43], [-1.22, 1.45], [-1.62, 1.06], [-1.67, 0.98]], 1.36, GLASS, {
      bevel: 0.05, taper: (x, y) => 1 - 0.13 * ss((y - 0.98) / 0.47),
    });
    // the roof panel sits ON the glass (body colour), with the pillars that frame the windows
    rbox(b, 1.62, 0.07, 1.2, 0.035, C, [-0.47, 1.47, 0]);
    rbox(b, 0.09, 0.46, 1.3, 0.02, C, [-0.3, 1.2, 0]);
    if (DET > 0) for (const s of [-1, 1]) rod(b, [-1.62, 1.04, s * 0.67], [-1.2, 1.42, s * 0.6], 0.05, C); // C-pillars
    if (DET > 0) for (const s of [-1, 1]) rod(b, [0.92, 1.0, s * 0.66], [0.3, 1.44, s * 0.58], 0.035, C); // A-pillars
    // bumpers, grille, plates, mirrors
    rbox(b, 0.14, 0.2, 1.48, 0.06, C, [1.79, 0.44, 0]);
    rbox(b, 0.14, 0.22, 1.48, 0.06, C, [-1.79, 0.46, 0]);
    box(b, 0.03, 0.1, 0.72, '#1d1d20', [1.85, 0.6, 0]);
    box(b, 0.03, 0.08, 0.9, '#1d1d20', [1.86, 0.36, 0]);
    if (DET > 0) {
      box(b, 0.012, 0.1, 0.34, '#f2f2f0', [1.87, 0.45, 0]);
      box(b, 0.012, 0.1, 0.34, '#f2f2f0', [-1.86, 0.66, 0]);
      for (const s of [-1, 1]) rbox(b, 0.12, 0.08, 0.14, 0.03, C, [0.82, 1.07, s * 0.82]);
    }
    if (DET > 1) {
      for (const s of [-1, 1]) {
        box(b, 0.12, 0.02, 0.01, '#2a2a2c', [0.25, 0.9, s * 0.775]);
        box(b, 0.12, 0.02, 0.01, '#2a2a2c', [-0.85, 0.9, s * 0.775]);
        box(b, 0.006, 0.55, 0.01, '#3a3a3e', [-0.32, 0.7, s * 0.775]);
      }
    }
    for (const s of [-1, 1]) {
      box(L.run, 0.05, 0.11, 0.3, HEAD, [1.76, 0.8, s * 0.52], [0, 0, -0.55]);
      box(L.run, 0.05, 0.22, 0.12, TAIL, [-1.83, 0.86, s * 0.64]);
      box(L.brake, 0.05, 0.24, 0.14, STOP, [-1.845, 0.86, s * 0.64]);
      const ind = s < 0 ? L.indL : L.indR;
      box(ind, 0.05, 0.06, 0.12, AMBER, [1.76, 0.72, s * 0.7]);
      box(ind, 0.04, 0.06, 0.1, AMBER, [-1.84, 0.73, s * 0.66]);
      box(ind, 0.08, 0.03, 0.02, AMBER, [1.28, 0.84, s * 0.775]);
    }
    box(L.brake, 0.03, 0.035, 0.3, STOP, [-1.6, 1.44, 0], [0, 0, 0.7]);
    return { wheels: [[1.18, 0.28, -0.64], [1.18, 0.28, 0.64], [-1.18, 0.28, -0.64], [-1.18, 0.28, 0.64]], seats: {} };
  }

  /** TSRTC city bus: RTC red (tinted) below and above a dark window band, a cream belt, doors on the left (kerb) side. Wheels at x = +-2.9. */
  function buildBus(L, b) {
    const C = '#ffffff';
    const arch = (x) => {
      const o = [];
      for (let i = 0; i <= 7; i++) {
        const a = (i / 7) * PI;
        o.push([x + Math.cos(a) * 0.64, 0.42 + Math.sin(a) * 0.66]);
      }
      return o;
    };
    ext(b, [[-5.5, 0.42], [-5.54, 1.0], [-5.5, 1.64], [5.5, 1.64], [5.55, 1.0], [5.5, 0.42], ...arch(2.9), ...arch(-2.9)], 2.5, C, { bevel: 0.1, straight: 0.9, n: sg(1, 2, 2) });
    rbox(b, 9.6, 0.3, 1.9, 0.05, BLK, [0, 0.55, 0]);
    rbox(b, 11.04, 0.14, 2.54, 0.04, '#ebe4cf', [0, 1.66, 0]);
    rbox(b, 10.92, 0.95, 2.46, 0.06, GLASS, [0, 2.2, 0]);
    const nP = sg(5, 9, 9);
    for (let i = 0; i < nP; i++) box(b, 0.12, 0.95, 2.5, C, [-4.95 + (i * 9.7) / (nP - 1), 2.2, 0]);
    rbox(b, 11.0, 0.3, 2.5, 0.08, C, [0, 2.8, 0]);
    rbox(b, 10.7, 0.12, 2.3, 0.05, '#cfccc2', [0, 2.98, 0]);
    if (DET > 1) {
      box(b, 0.8, 0.1, 0.8, '#a9a69c', [-1.6, 3.06, 0]);
      box(b, 0.8, 0.1, 0.8, '#a9a69c', [2.0, 3.06, 0]);
    }
    // front: windscreen, destination board, grille, bumper, mirrors
    box(b, 0.06, 1.15, 2.32, GLASS, [5.51, 2.08, 0], [0, 0, -0.05]);
    box(b, 0.1, 0.3, 2.0, BLK, [5.5, 2.78, 0]);
    box(b, 0.04, 0.36, 1.2, '#2a2a2a', [5.54, 1.0, 0]);
    rbox(b, 0.22, 0.3, 2.44, 0.06, '#202224', [5.56, 0.56, 0]);
    rbox(b, 0.22, 0.3, 2.44, 0.06, '#202224', [-5.56, 0.56, 0]);
    box(b, 0.04, 0.6, 1.9, GLASS, [-5.52, 2.25, 0]);
    if (DET > 0) {
      box(b, 0.04, 0.4, 1.6, BLK, [-5.53, 1.05, 0]);
      for (const s of [-1, 1]) {
        rod(b, [5.4, 2.55, s * 1.2], [5.75, 2.5, s * 1.42], 0.02, BLK);
        rbox(b, 0.06, 0.34, 0.16, 0.02, BLK, [5.78, 2.32, s * 1.44]);
      }
      // the doors on the kerb side (left, -z): front ahead of the wheel, the other mid-way
      for (const x of [4.15, -1.2]) {
        box(b, 0.98, 2.0, 0.04, '#1a232a', [x, 1.55, -1.26]);
        box(b, 0.04, 2.0, 0.05, '#2e2e30', [x, 1.55, -1.265]);
      }
      box(b, 1.2, 0.16, 0.012, '#ebe4cf', [0.5, 1.2, 1.258]); // the logo panel
      box(b, 1.2, 0.16, 0.012, '#ebe4cf', [1.6, 1.2, -1.258]);
    }
    if (DET > 1) {
      box(b, 0.04, 0.9, 0.05, '#2e2e30', [-5.55, 1.8, 0.9]); // ladder
      box(b, 0.04, 0.9, 0.05, '#2e2e30', [-5.55, 1.8, 0.6]);
      box(b, 0.05, 0.05, 1.0, '#2e2e30', [5.56, 1.55, 0.25], [0.3, 0, 0]); // wipers
    }
    for (const x of [2.9, -2.9]) for (const s of [-1, 1]) guard(b, x, 0.5, s * 1.04, 0.58, 0.05, 0.32, BLK);
    for (const s of [-1, 1]) {
      box(L.run, 0.06, 0.16, 0.36, HEAD, [5.6, 0.82, s * 0.92]);
      box(L.run, 0.06, 0.2, 0.22, TAIL, [-5.58, 0.95, s * 1.0]);
      box(L.brake, 0.06, 0.22, 0.26, STOP, [-5.6, 0.95, s * 1.0]);
      const ind = s < 0 ? L.indL : L.indR;
      box(ind, 0.06, 0.1, 0.14, AMBER, [5.58, 1.02, s * 1.12]);
      box(ind, 0.06, 0.1, 0.14, AMBER, [-5.58, 1.2, s * 1.0]);
      box(ind, 0.14, 0.06, 0.02, AMBER, [3.4, 1.3, s * 1.265]);
    }
    box(L.run, 0.04, 0.2, 1.7, '#ffb040', [5.56, 2.78, 0]); // the lit route board
    for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) box(L.run, 0.6, 0.5, 0.02, '#c8d8e0', [i * 1.3 + 0.2, 2.15, s * 1.2]); // interior light through the windows
    return { wheels: [[2.9, 0.5, -1.03], [2.9, 0.5, 1.03], [-2.9, 0.5, -1.03], [-2.9, 0.5, 1.03]], seats: {} };
  }

  /** The roadster bicycle (black, a carrier, a brown saddle). Wheels at x = +0.53 / -0.52. */
  function buildBicycle(L, b) {
    const F = '#1c1c1e';
    const r = 0.016;
    rod(b, [-0.06, 0.36, 0], [-0.17, 0.88, 0], r, F);
    rod(b, [-0.15, 0.83, 0], [0.42, 0.85, 0], r, F);
    rod(b, [0.42, 0.8, 0], [-0.06, 0.36, 0], r, F);
    rod(b, [0.44, 0.92, 0], [0.42, 0.78, 0], r * 1.3, F);
    for (const s of [-1, 1]) {
      rod(b, [-0.06, 0.36, s * 0.05], [-0.52, 0.34, s * 0.06], r * 0.8, F);
      rod(b, [-0.17, 0.85, s * 0.03], [-0.52, 0.34, s * 0.06], r * 0.8, F);
      rod(b, [0.43, 0.8, s * 0.04], [0.53, 0.34, s * 0.05], r * 0.9, F);
    }
    rod(b, [0.44, 0.92, 0], [0.42, 1.04, 0], r, F);
    rod(b, [0.42, 1.04, -0.28], [0.42, 1.04, 0.28], 0.012, '#a6abb0');
    if (DET > 0) for (const s of [-1, 1]) rod(b, [0.42, 1.04, s * 0.28], [0.3, 1.05, s * 0.3], 0.012, '#a6abb0');
    rbox(b, 0.22, 0.06, 0.14, 0.03, '#5a3a24', [-0.2, 0.92, 0]);
    rbox(b, 0.38, 0.03, 0.16, 0.01, F, [-0.52, 0.72, 0]);
    rod(b, [-0.36, 0.72, 0], [-0.52, 0.34, 0], 0.01, F);
    guard(b, -0.52, 0.34, 0, 0.37, 0.012, 0.05, F, PI * 0.6);
    guard(b, 0.53, 0.34, 0, 0.37, 0.012, 0.05, F, PI * 0.5);
    if (DET > 0) {
      rbox(b, 0.5, 0.1, 0.02, 0.01, F, [-0.3, 0.37, 0.075]); // chain guard
      cyl(b, 0.1, 0.1, 0.02, 10, F, [-0.06, 0.36, 0.06], [PI / 2, 0, 0]);
    }
    box(L.run, 0.02, 0.05, 0.08, TAIL, [-0.72, 0.72, 0]);
    box(L.run, 0.04, 0.05, 0.05, HEAD, [0.5, 0.86, 0]);
    return { wheels: [[0.53, 0.34, 0], [-0.52, 0.34, 0]], seats: { rider: [-0.2, 0.96, 0] } };
  }

  const BUILD = { auto: buildAuto, scooter: buildScooter, moto: buildMoto, car: buildCar, bus: buildBus, bicycle: buildBicycle };
  const VARIANTS = { auto: ['yb', 'gy'], scooter: ['std'], moto: ['std'], car: ['std'], bus: ['std'], bicycle: ['std'] };
  const TOP = { auto: 1.1, scooter: 0.9, moto: 0.9, car: 1.1, bus: 1.6, bicycle: 0.9 };

  /** One vehicle type at a detail level: bodies per variant (wheels baked at detail 0), the lamps, the wheel geometry and where the wheels / seats are. */
  function buildType(type, detail) {
    DET = detail;
    const out = { bodies: {}, lights: null, wheel: null, wheels: [], seats: {} };
    const b = [];
    const L = lampSet();
    const first = VARIANTS[type][0];
    const info = type === 'auto' ? buildAuto(first, L, b) : BUILD[type](L, b);
    if (detail === 0) for (const w of info.wheels) wheelParts(b, w[0], w[1], w[2], WHEEL[type].R, WHEEL[type].w, WHEEL[type].o);
    const merged = k.merge(b);
    for (const v of VARIANTS[type]) {
      // the other liveries are the first one repainted (two colours swapped: body and canopy), then shaded
      const g = v === first ? merged : k.T(repaint(merged.clone(), [[AUTO_LIVERY[first][0], AUTO_LIVERY[v][0]], [AUTO_LIVERY[first][1], AUTO_LIVERY[v][1]]]));
      out.bodies[v] = g;
    }
    for (const v of VARIANTS[type]) grounded(out.bodies[v], TOP[type]);
    out.lights = { run: mergeList(L.run), brake: mergeList(L.brake), indL: mergeList(L.indL), indR: mergeList(L.indR) };
    out.wheels = detail === 0 ? [] : info.wheels;
    out.seats = info.seats;
    if (detail > 0) out.wheel = wheelGeo(type);
    DET = 2;
    return out;
  }

  const cache = new Map();
  const make = {
    /** Every traffic type at a detail level (0 low, 1 medium, 2 high) and the seated riders: built once per detail. */
    traffic(detail = 2) {
      const d = Math.max(0, Math.min(2, Math.round(detail)));
      if (!cache.has(d)) {
        const types = {};
        for (const t of Object.keys(BUILD)) types[t] = buildType(t, d);
        DET = d;
        const riders = riderGeos();
        DET = 2;
        cache.set(d, { detail: d, types, riders, wheelR: Object.fromEntries(Object.entries(WHEEL).map(([t, w]) => [t, w.R])) });
      }
      return cache.get(d);
    },
    // --- the older one-geometry-per-vehicle API (wheels baked; a rider baked on the moving bike) ---------------------------------------------------
    auto() {
      const t = buildType('auto', 0);
      return { body: t.bodies.yb, lights: t.lights.run };
    },
    /** a scooter; rider = false: parked on its side stand (leaning a little), no lamps lit but a red reflector */
    bike(rider = true) {
      DET = 2;
      const b = [];
      const L = lampSet();
      const info = buildScooter(L, b);
      for (const w of info.wheels) wheelParts(b, w[0], w[1], w[2], WHEEL.scooter.R, WHEEL.scooter.w, WHEEL.scooter.o);
      if (rider) {
        const r = [];
        person(r, {});
        for (const g of r) g.translate(info.seats.rider[0], info.seats.rider[1], info.seats.rider[2]);
        b.push(...r);
      }
      let body = mergeList(b, TOP.scooter);
      let lights = rider ? mergeList(L.run) : null;
      if (!rider) {
        body.applyMatrix4(new Matrix4().makeRotationX(-0.13)); // on the side stand, leaning to its left
        const ref = [];
        box(ref, 0.02, 0.04, 0.08, '#a8180c', [-1.02, 0.7, 0]);
        lights = mergeList(ref);
        lights.applyMatrix4(new Matrix4().makeRotationX(-0.13));
      }
      for (const key of Object.keys(L)) if (!(rider && key === 'run')) for (const g of L[key]) g.dispose();
      return { body, lights };
    },
    car() {
      const t = buildType('car', 0);
      return { body: t.bodies.std, lights: t.lights.run };
    },
    bus() {
      const t = buildType('bus', 0);
      return { body: t.bodies.std, lights: t.lights.run };
    },
    bicycle() {
      const t = buildType('bicycle', 0);
      return { body: t.bodies.std, lights: t.lights.run };
    },
    /** one pedestrian is built from three instanced parts: upper body (tint), left leg, right leg (pivot at the hip) */
    walkerTorso() {
      DET = 2;
      const b = [];
      place(b, new CylinderGeometry(0.2, 0.15, 0.56, 10), '#ffffff', [0, 1.2, 0], [0, 0, 0], [1, 1, 0.72]); // shirt
      place(b, new CapsuleGeometry(0.075, 0.3, 3, 8), '#ffffff', [0, 1.46, 0], [0, 0, Math.PI / 2], [1, 1, 1.0]); // shoulders
      cyl(b, 0.15, 0.17, 0.18, 10, '#26262c', [0, 0.9, 0], [0, 0, 0], [1, 1, 0.75]); // hips
      cyl(b, 0.05, 0.06, 0.08, 8, SKIN[0], [0, 1.52, 0]);
      place(b, new SphereGeometry(0.108, 10, 8), SKIN[0], [0, 1.64, 0], [0, 0, 0], [0.92, 1.1, 1.0]);
      place(b, new SphereGeometry(0.112, 10, 8), '#1a1612', [0, 1.675, -0.012], [0, 0, 0], [0.95, 0.8, 1.0]);
      place(b, new CapsuleGeometry(0.05, 0.3, 3, 8), '#ffffff', [0.0, 1.27, 0.235], [0, 0, 0.05]);
      place(b, new CapsuleGeometry(0.05, 0.3, 3, 8), '#ffffff', [0.0, 1.27, -0.235], [0, 0, -0.05]);
      place(b, new CapsuleGeometry(0.04, 0.2, 3, 8), SKIN[0], [0.02, 1.02, 0.245], [0, 0, 0.05]);
      place(b, new CapsuleGeometry(0.04, 0.2, 3, 8), SKIN[0], [-0.02, 1.02, -0.245], [0, 0, -0.05]);
      return { body: k.merge(b), lights: null };
    },
    walkerLeg() {
      DET = 2;
      const b = [];
      place(b, new CapsuleGeometry(0.075, 0.62, 3, 8), '#ffffff', [0, -0.4, 0]);
      cyl(b, 0.065, 0.07, 0.07, 8, '#202020', [0.04, -0.82, 0]);
      return { body: k.merge(b), lights: null };
    },
  };
  return make;
}
