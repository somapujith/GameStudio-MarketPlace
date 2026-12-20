// Eternal Wars (vfx): the PAINTED EFFECT layer. Textured quads cut from one atlas of hand-painted shapes (render/vfx/atlas-index.js),
// drawn with ONE material in a handful of draw calls (one instanced mesh per layer: the floor decals, the air effects).
//
// The material: colour straight from the painted texture (premultiplied, alpha blended: no additive glow); an alpha-EROSION dissolve
// (a baked distance + noise field per element, the threshold animated by the envelope, render/vfx/envelope.js) so a shape breaks up from
// its edges and thin parts inward, with an optional dark ink rim on the eaten edge; a white-hot FLASH on birth that spares the ink
// outlines; an optional RECOLOUR (the paint's lightness mapped ink -> mid -> hot) so one painted slash serves every giver.
// Each instance carries its own axes (CPU-built): camera-facing billboards, billboards turned along their velocity, decals lying on the
// floor (turned freely, or kept square to the camera for shapes painted already in perspective) and free planes (the strike arcs).
// Everything lives in fixed pools (structure of arrays, render/vfx/soa.js) and one interleaved instance buffer: no per-frame allocation.
import * as THREE from 'three';
import { ELEMENTS, packTables } from './catalog.js';
import { ENV_LIST, envelope, flipFrame } from './envelope.js';
import { alloc, clearSoA, createSoA, free, oldestLasting } from './soa.js';

export const MODE = Object.freeze({ BILL: 0, VEL: 1, FLOOR: 2, FLOORCAM: 3, PLANE: 4 });
const STRIDE = 28;
const FIELDS = [
  'x', 'y', 'z', 'vx', 'vy', 'vz', 'grav', 'drag', 'age', 'life', 'w', 'h', 'rot', 'spin', 'mode', 'el', 'frames', 'mirror', 'bias', 'env',
  'wipe', 'ink', 'stretch', 'mr', 'mg', 'mb', 'rc', 'hr', 'hg', 'hb', 'alpha', 'px', 'py', 'pz', 'qx', 'qy', 'qz', 'die', 'flip', 'stain',
];
const T = packTables();

const VERT = /* glsl */ `
attribute vec4 a0; // position xyz, depth bias toward the camera (m)
attribute vec4 a1; // U axis (image +x, scaled), wipe
attribute vec4 a2; // V axis (image +y up, scaled), ink rim
attribute vec4 a3; // uv rect u0 v0 u1 v1 (v from the top)
attribute vec4 a4; // ramp mid (linear rgb), recolour 0..1
attribute vec4 a5; // ramp hot or tint (linear rgb), alpha
attribute vec4 a6; // flash, erode threshold, -, -
varying vec2 vUv;
varying vec2 vLocal;
varying vec4 vMid;
varying vec4 vHot;
varying vec2 vFx;
varying float vWipe;
varying float vInk;
void main() {
  vec3 w = a0.xyz + a1.xyz * position.x + a2.xyz * position.y;
  vec4 mv = viewMatrix * vec4(w, 1.0);
  mv.z += a0.w;
  gl_Position = projectionMatrix * mv;
  vLocal = position.xy + 0.5;
  vUv = vec2(mix(a3.x, a3.z, vLocal.x), mix(a3.w, a3.y, vLocal.y));
  vMid = a4;
  vHot = a5;
  vFx = a6.xy;
  vWipe = a1.w;
  vInk = a2.w;
}`;

const FRAG = /* glsl */ `
uniform sampler2D map;
uniform sampler2D erodeMap;
uniform vec3 inkColor;
uniform vec3 hotColor;
varying vec2 vUv;
varying vec2 vLocal;
varying vec4 vMid;
varying vec4 vHot;
varying vec2 vFx;
varying float vWipe;
varying float vInk;
void main() {
  vec4 tex = texture2D(map, vUv); // premultiplied, linear
  float er = texture2D(erodeMap, vUv).r;
  // a wipe: the dissolve also runs along the element (a slash is eaten from its tail)
  float ramp = vWipe >= 0.0 ? vLocal.x : 1.0 - vLocal.x;
  er = mix(er, er * 0.4 + ramp * 0.6, abs(vWipe));
  const float soft = 0.05;
  float cut = vFx.y * (1.0 + soft) - soft; // threshold 0 -> nothing cut, 1 -> everything
  float keep = smoothstep(cut, cut + soft, er);
  float a = tex.a * keep * vHot.a;
  if (a < 0.004) discard;
  vec3 s = tex.rgb / max(tex.a, 0.004);
  float L = sqrt(max(dot(s, vec3(0.2126, 0.7152, 0.0722)), 0.0));
  vec3 rc = mix(mix(inkColor, vMid.rgb, smoothstep(0.07, 0.46, L)), vHot.rgb, smoothstep(0.6, 0.98, L));
  vec3 col = mix(s * vHot.rgb, rc, vMid.a);
  // the eaten edge turns to ink
  float rim = (1.0 - smoothstep(cut, cut + 0.16, er)) * step(0.001, vFx.y);
  col = mix(col, inkColor, rim * vInk);
  // white-hot on birth, the ink outline stays dark
  float inkness = 1.0 - smoothstep(0.06, 0.22, L);
  col = mix(col, hotColor, vFx.x * (1.0 - inkness));
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}`;

/** The painted-effect material (one program, shared by every layer; a floor copy adds a polygon offset). */
export function createPaintedMaterial({ map, erode, floor = false }) {
  const m = new THREE.ShaderMaterial({
    name: floor ? 'ew-painted-floor' : 'ew-painted',
    uniforms: {
      map: { value: map },
      erodeMap: { value: erode },
      inkColor: { value: new THREE.Color('#160b20') },
      hotColor: { value: new THREE.Color('#fff7e2') },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    fog: false,
  });
  if (floor) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
  }
  return m;
}

/** Linear-light ramp colours for a { mid, hot } pair (Float32Array(6)); null stays null (keep the paint). */
export function rampLinear(ramp) {
  if (!ramp) return null;
  const c = new THREE.Color();
  const out = new Float32Array(6);
  c.set(ramp.mid);
  out[0] = c.r;
  out[1] = c.g;
  out[2] = c.b;
  c.set(ramp.hot);
  out[3] = c.r;
  out[4] = c.g;
  out[5] = c.b;
  return out;
}

/** Decals start to fade (oldest first, 0.8 s) once the decal pool is within this many slots of its cap: a burst never hard-recycles one. */
export const DECAL_SLACK = 24;

/**
 * A layer: one instanced mesh, several pools (drawn in the order given), plus an immediate pool refilled every frame (bodies driven by
 * the sim: projectiles, zones). createPaintedLayer({ material, pools: { name: cap }, immediate: cap, renderOrder, name, onLand }).
 * onLand(x, z, vx, vz, size, el): a falling instance marked `stain` hit the floor (it leaves a mark there).
 */
export function createPaintedLayer({ material, pools, immediate = 32, renderOrder = 5, name = 'ew-painted', onLand = null }) {
  const P = {};
  const order = [];
  let cap = immediate;
  for (const [k, c] of Object.entries(pools)) {
    P[k] = createSoA(c, FIELDS);
    order.push(P[k]);
    cap += c;
  }
  const now = createSoA(immediate, FIELDS);
  now.immediate = true;
  P.now = now;
  order.push(now);

  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  const arr = new Float32Array(cap * STRIDE);
  const ib = new THREE.InstancedInterleavedBuffer(arr, STRIDE, 1);
  ib.setUsage(THREE.DynamicDrawUsage);
  for (let k = 0; k < 7; k++) geo.setAttribute(`a${k}`, new THREE.InterleavedBufferAttribute(ib, 4, k * 4));
  geo.instanceCount = 0;
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  mesh.name = name;
  mesh.visible = false;

  // camera basis, refreshed per frame
  const cam = { rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: -1, frx: 1, frz: 0, ffx: 0, ffz: -1 };
  const env = { scale: 1, erode: 0, flash: 0, alpha: 1 };
  let reduced = false;

  /** A new instance in pool `pool`: element id, mode, position, size (m), life (s), envelope index. Returns its slot. */
  function spawn(pool, elId, mode, x, y, z, w, h, life, envId) {
    const p = P[pool];
    if (p === P.decals && p.n >= p.cap - Math.min(DECAL_SLACK, p.cap >> 2)) {
      // the oldest decal still lying there starts to fade (0.8 s) before the pool has to recycle anything
      const o = oldestLasting(p, 0.8);
      if (o >= 0) p.life[o] = p.age[o] + 0.8;
    }
    const i = alloc(p);
    p.el[i] = elId;
    p.mode[i] = mode;
    p.x[i] = x;
    p.y[i] = y;
    p.z[i] = z;
    p.w[i] = w;
    p.h[i] = h;
    p.life[i] = life > 0 ? life : 0.2;
    p.env[i] = envId;
    p.mirror[i] = 1;
    p.frames[i] = 1;
    p.hr[i] = p.hg[i] = p.hb[i] = 1;
    p.alpha[i] = 1;
    p.flip[i] = 1;
    return i;
  }

  function step(dt) {
    for (let o = 0; o < order.length; o++) {
      const p = order[o];
      if (p.immediate) continue;
      let i = 0;
      while (i < p.n) {
        const age = (p.age[i] += dt);
        if (age >= p.life[i]) {
          free(p, i);
          continue;
        }
        if (age > 0 && (p.vx[i] || p.vy[i] || p.vz[i] || p.grav[i])) {
          const d = p.drag[i] > 0 ? Math.exp(-p.drag[i] * dt) : 1;
          p.vx[i] *= d;
          p.vz[i] *= d;
          p.vy[i] = p.vy[i] * d - p.grav[i] * dt;
          p.x[i] += p.vx[i] * dt;
          p.y[i] += p.vy[i] * dt;
          p.z[i] += p.vz[i] * dt;
          if (p.grav[i] > 0 && p.y[i] < 0.04) {
            if (p.stain[i] && onLand) onLand(p.x[i], p.z[i], p.vx[i], p.vz[i], p.w[i], p.el[i]);
            if (p.die[i]) {
              free(p, i);
              continue;
            }
            p.y[i] = 0.04;
            p.vy[i] *= -0.25;
            p.vx[i] *= 0.45;
            p.vz[i] *= 0.45;
            p.spin[i] *= 0.5;
          }
        }
        i++;
      }
    }
  }

  function writeAll() {
    let n = 0;
    for (let o = 0; o < order.length; o++) {
      const p = order[o];
      for (let i = 0; i < p.n; i++) n = writeOne(p, i, n);
    }
    return n;
  }

  function writeOne(p, i, n) {
    const age = p.age[i];
    if (age < 0) return n; // born later (a stacked burst)
    const life = p.life[i];
    envelope(ENV_LIST[p.env[i] | 0] || ENV_LIST[0], age, life, env, reduced);
    let id = p.el[i] | 0;
    const frames = p.frames[i] | 0;
    if (frames > 1) id += flipFrame(age, life * (p.flip[i] || 1), frames);
    const uv = id * 4;
    const mode = p.mode[i] | 0;
    // base axes: P = image +x at rot 0, Q = image +y (up)
    let Px;
    let Py;
    let Pz;
    let Qx;
    let Qy;
    let Qz;
    let theta = p.rot[i] + p.spin[i] * age;
    let w = p.w[i];
    let h = p.h[i];
    if (mode === MODE.FLOOR) {
      Px = 1; Py = 0; Pz = 0; Qx = 0; Qy = 0; Qz = -1;
    } else if (mode === MODE.FLOORCAM) {
      Px = cam.frx; Py = 0; Pz = cam.frz; Qx = cam.ffx; Qy = 0; Qz = cam.ffz;
      h /= T.OBL[id] || 1;
    } else if (mode === MODE.PLANE) {
      Px = p.px[i]; Py = p.py[i]; Pz = p.pz[i]; Qx = p.qx[i]; Qy = p.qy[i]; Qz = p.qz[i];
    } else {
      Px = cam.rx; Py = cam.ry; Pz = cam.rz; Qx = cam.ux; Qy = cam.uy; Qz = cam.uz;
      if (mode === MODE.VEL) {
        const vx = p.vx[i];
        const vy = p.vy[i];
        const vz = p.vz[i];
        const sx = vx * cam.rx + vy * cam.ry + vz * cam.rz;
        const sy = vx * cam.ux + vy * cam.uy + vz * cam.uz;
        const sp = Math.sqrt(sx * sx + sy * sy);
        if (sp > 0.05) theta = Math.atan2(sy, sx);
        w *= 1 + sp * p.stretch[i];
      }
    }
    const mirror = p.mirror[i] < 0 ? -1 : 1;
    theta += mirror < 0 ? T.DIR[id] - Math.PI : -T.DIR[id];
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const sc = env.scale;
    const uw = w * sc * mirror;
    const vh = h * sc;
    const Ux = (Px * c + Qx * s) * uw;
    const Uy = (Py * c + Qy * s) * uw;
    const Uz = (Pz * c + Qz * s) * uw;
    const Vx = (Qx * c - Px * s) * vh;
    const Vy = (Qy * c - Py * s) * vh;
    const Vz = (Qz * c - Pz * s) * vh;
    // the pivot sits on the position
    const ou = T.PIV[id * 2] - 0.5;
    const ov = 0.5 - T.PIV[id * 2 + 1];
    const o = n * STRIDE;
    arr[o] = p.x[i] - Ux * ou - Vx * ov;
    arr[o + 1] = p.y[i] - Uy * ou - Vy * ov;
    arr[o + 2] = p.z[i] - Uz * ou - Vz * ov;
    arr[o + 3] = p.bias[i];
    arr[o + 4] = Ux;
    arr[o + 5] = Uy;
    arr[o + 6] = Uz;
    arr[o + 7] = p.wipe[i];
    arr[o + 8] = Vx;
    arr[o + 9] = Vy;
    arr[o + 10] = Vz;
    arr[o + 11] = p.ink[i];
    arr[o + 12] = T.UV[uv];
    arr[o + 13] = T.UV[uv + 1];
    arr[o + 14] = T.UV[uv + 2];
    arr[o + 15] = T.UV[uv + 3];
    arr[o + 16] = p.mr[i];
    arr[o + 17] = p.mg[i];
    arr[o + 18] = p.mb[i];
    arr[o + 19] = p.rc[i];
    arr[o + 20] = p.hr[i];
    arr[o + 21] = p.hg[i];
    arr[o + 22] = p.hb[i];
    arr[o + 23] = p.alpha[i] * env.alpha;
    arr[o + 24] = env.flash;
    arr[o + 25] = env.erode;
    arr[o + 26] = 0;
    arr[o + 27] = 0;
    return n + 1;
  }

  return {
    mesh,
    pools: P,
    cam,
    spawn,
    /** Recolour slot i of pool `pool` with a linear ramp (rampLinear) or keep the paint (null) with an optional tint. */
    ramp(pool, i, lin, amount = 1) {
      const p = P[pool];
      if (!lin) {
        p.rc[i] = 0;
        return;
      }
      p.mr[i] = lin[0];
      p.mg[i] = lin[1];
      p.mb[i] = lin[2];
      p.hr[i] = lin[3];
      p.hg[i] = lin[4];
      p.hb[i] = lin[5];
      p.rc[i] = amount;
    },
    tint(pool, i, r, g, b) {
      const p = P[pool];
      p.hr[i] = r;
      p.hg[i] = g;
      p.hb[i] = b;
    },
    vel(pool, i, vx, vy, vz, grav = 0, drag = 0) {
      const p = P[pool];
      p.vx[i] = vx;
      p.vy[i] = vy;
      p.vz[i] = vz;
      p.grav[i] = grav;
      p.drag[i] = drag;
    },
    axes(pool, i, px, py, pz, qx, qy, qz) {
      const p = P[pool];
      p.px[i] = px;
      p.py[i] = py;
      p.pz[i] = pz;
      p.qx[i] = qx;
      p.qy[i] = qy;
      p.qz[i] = qz;
    },
    /** Refresh the camera basis (call once per frame before update). */
    setCamera(camera) {
      if (!camera) return;
      const e = camera.matrixWorld.elements;
      cam.rx = e[0]; cam.ry = e[1]; cam.rz = e[2];
      cam.ux = e[4]; cam.uy = e[5]; cam.uz = e[6];
      cam.fx = -e[8]; cam.fy = -e[9]; cam.fz = -e[10];
      let l = Math.hypot(cam.rx, cam.rz) || 1;
      cam.frx = cam.rx / l;
      cam.frz = cam.rz / l;
      l = Math.hypot(cam.fx, cam.fz);
      if (l < 1e-4) {
        // looking straight down: "away from the camera" on the floor is the camera's up
        l = Math.hypot(cam.ux, cam.uz) || 1;
        cam.ffx = cam.ux / l;
        cam.ffz = cam.uz / l;
      } else {
        cam.ffx = cam.fx / l;
        cam.ffz = cam.fz / l;
      }
    },
    /** The screen angle (radians, counter-clockwise from screen-right) of a world direction. */
    screenAngle(dx, dy, dz) {
      return Math.atan2(dx * cam.ux + dy * cam.uy + dz * cam.uz, dx * cam.rx + dy * cam.ry + dz * cam.rz);
    },
    step,
    /** Write every live instance into the GPU buffer, then clear the immediate pool. */
    commit(ready, reducedMotion = false) {
      reduced = !!reducedMotion;
      const n = ready ? writeAll() : 0;
      clearSoA(now);
      geo.instanceCount = n;
      mesh.visible = n > 0;
      if (n > 0) {
        ib.clearUpdateRanges();
        ib.addUpdateRange(0, n * STRIDE);
        ib.needsUpdate = true;
      }
      return n;
    },
    count: () => geo.instanceCount,
    live() {
      let n = 0;
      for (const p of order) n += p.n;
      return n;
    },
    clear(keepDecals = false) {
      for (const p of order) if (!(keepDecals && p === P.decals)) clearSoA(p);
    },
    dispose() {
      mesh.removeFromParent();
      quad.dispose();
      geo.dispose();
    },
  };
}

/** Load the atlas (colour, sRGB, premultiplied, no flip) and the erosion map (one channel, linear). Calls back with both, or with null. */
export function loadPaintedTextures({ url, erode }, done) {
  let map = null;
  let ero = null;
  let failed = false;
  const finish = () => {
    if (failed) return;
    if (map && ero) done({ map, erode: ero });
  };
  const fail = (err) => {
    if (failed) return;
    failed = true;
    console.error('[eternal-wars] fx atlas failed to load', err);
    done(null);
  };
  const setup = (tex, srgb) => {
    tex.flipY = false;
    tex.premultiplyAlpha = false;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = srgb ? 4 : 1;
    tex.needsUpdate = true;
    return tex;
  };
  const load = (src, srgb, cb) => {
    if (typeof createImageBitmap === 'function' && typeof fetch === 'function') {
      // fetch + createImageBitmap with no premultiply and no colour conversion: the bytes reach the GPU exactly as the slicer wrote them
      fetch(src)
        .then((r) => {
          if (!r.ok) throw new Error(`${r.status} ${src}`);
          return r.blob();
        })
        .then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'none' }))
        .then((bmp) => cb(setup(new THREE.Texture(bmp), srgb)))
        .catch(fail);
    } else {
      new THREE.TextureLoader().load(src, (t) => cb(setup(t, srgb)), undefined, fail);
    }
  };
  load(url, true, (t) => {
    map = t;
    finish();
  });
  load(erode, false, (t) => {
    t.format = THREE.RedFormat;
    ero = t;
    finish();
  });
}

/** Debug: every element of the atlas (id, family, key). */
export const atlasElements = () => ELEMENTS.map((e) => ({ id: e.id, family: e.family, key: e.key }));
