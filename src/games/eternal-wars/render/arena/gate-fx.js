// The gates' small effects (WORLD / lead): everything that makes a door opening read as a heavy, magical event, drawn in the painted look.
//   - createGateParticles(): two pooled THREE.Points (2 draw calls for every gate of a room): painted dust puffs and falling grit (normal
//     blend) and sparks, seal shards and drifting motes (additive). Sizes are in world metres (an orthographic camera: px = m x scale).
//   - sealTexture(): the sealing yantra, hand-inked on a canvas once (outer rings, lotus petals, the six-pointed shatkona, the bindu).
//   - veilMaterial() / rampMaterial(): the open doorway (a painted light beyond, rising wisps, the light leaking round the jambs) and
//     the ramp of light that spills from it down onto the floor.
// Pure timing lives in doorLeafAngle() (unit-tested): the leaves shudder, the latch pops, they swing heavy and slam into the stops (the
// grind's thud at 1.35 s), rebound and settle.
import * as THREE from 'three';

/** The opening of a leaf (radians, 0 = shut) at t seconds after its unlock. Pure. */
export const DOOR = Object.freeze({ unlock: 0.42, slam: 1.35, open: 1.62, pop: 0.045, latch: 0.2, rebound: 0.075 });
export function doorLeafAngle(t, D = DOOR) {
  if (t <= 0) return 0;
  if (t < D.unlock) {
    // the bolt strains (a decaying rattle), then the latch lets go with a small inward pop
    const shudder = Math.sin(t * 57) * 0.018 * (1 - t / D.unlock) * Math.min(1, t / 0.05);
    const k = Math.min(1, Math.max(0, (t - D.latch) / 0.1));
    return Math.max(0, shudder + D.pop * k * k * (3 - 2 * k));
  }
  if (t < D.slam) {
    // heavy: slow to start, gathering speed until it strikes the stops
    const u = (t - D.unlock) / (D.slam - D.unlock);
    return D.pop + (D.open - D.pop) * (1 - Math.cos((u * Math.PI) / 2));
  }
  // the rebound off the stops, damped
  const r = t - D.slam;
  return D.open - D.rebound * Math.exp(-6 * r) * Math.abs(Math.sin(r * 13));
}

// ------------------------------------------------------------------------------------------------------------- textures (drawn once)
const mkCanvas = (w, h) => {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  return null;
};
let rs = 7;
const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);

let atlasTex = null;
/** A 2 x 2 atlas (128 px cells): 0 a painted dust puff, 1 a mote / spark, 2 a seal shard, 3 a pebble of grit. */
function particleAtlas() {
  if (atlasTex) return atlasTex;
  const S = 128;
  const c = mkCanvas(S * 2, S * 2);
  if (!c) return (atlasTex = new THREE.Texture());
  const g = c.getContext('2d');
  rs = 11;
  // 0: dust puff: overlapping soft lobes, a lighter top, a faint ink edge on one side (a brushed cloud, not a gaussian)
  g.save();
  g.translate(S / 2, S / 2);
  for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * 18;
    const r = 22 + rnd() * 18;
    const gr = g.createRadialGradient(Math.cos(a) * d, Math.sin(a) * d, 0, Math.cos(a) * d, Math.sin(a) * d, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.55)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0.32)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = 'rgba(60,40,70,0.28)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(4, 6, 40, 0.3, 1.9);
  g.stroke();
  g.restore();
  // 1: mote / spark: a hot core, a soft halo and a faint four-point glint
  g.save();
  g.translate(S + S / 2, S / 2);
  let gr = g.createRadialGradient(0, 0, 0, 0, 0, 56);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, 56, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.5)';
  for (let k = 0; k < 2; k++) {
    g.rotate(Math.PI / 2);
    g.beginPath();
    g.moveTo(-60, 0);
    g.quadraticCurveTo(0, -3, 60, 0);
    g.quadraticCurveTo(0, 3, -60, 0);
    g.fill();
  }
  g.restore();
  // 2: shard: a sliver of the seal's light, bright edge, a little ink tail
  g.save();
  g.translate(S / 2, S + S / 2);
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.shadowColor = 'rgba(255,255,255,0.9)';
  g.shadowBlur = 10;
  g.beginPath();
  g.moveTo(0, -50);
  g.lineTo(13, 18);
  g.lineTo(-4, 44);
  g.lineTo(-12, 10);
  g.closePath();
  g.fill();
  g.restore();
  // 3: pebble: a dark chipped stone with a lit top edge and an ink outline
  g.save();
  g.translate(S + S / 2, S + S / 2);
  g.beginPath();
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 30 + rnd() * 14;
    if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.fillStyle = 'rgba(120,95,120,1)';
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(20,10,26,1)';
  g.stroke();
  g.beginPath();
  g.arc(-4, -6, 20, Math.PI * 1.05, Math.PI * 1.75);
  g.strokeStyle = 'rgba(235,205,190,0.9)';
  g.lineWidth = 5;
  g.stroke();
  g.restore();
  atlasTex = new THREE.CanvasTexture(c);
  atlasTex.colorSpace = THREE.SRGBColorSpace;
  return atlasTex;
}

let sealTex = null;
/** The sealing yantra (white on transparent; tinted by the material), inked twice with a tremor so it reads hand-drawn. */
export function sealTexture() {
  if (sealTex) return sealTex;
  const S = 256;
  const c = mkCanvas(S, S);
  if (!c) return (sealTex = new THREE.Texture());
  const g = c.getContext('2d');
  rs = 29;
  g.translate(S / 2, S / 2);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const pass = (blur, alpha, width) => {
    g.shadowColor = `rgba(255,255,255,${alpha})`;
    g.shadowBlur = blur;
    g.strokeStyle = `rgba(255,255,255,${alpha})`;
    g.fillStyle = `rgba(255,255,255,${alpha})`;
    g.lineWidth = width;
    const j = () => (rnd() - 0.5) * 2.2;
    for (const r of [118, 108]) {
      g.beginPath();
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const rr = r + j() * 0.4;
        if (i === 0) g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        else g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.stroke();
    }
    // eight lotus petals between the rings and the star
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const px = -sa;
      const py = ca;
      g.beginPath();
      g.moveTo(ca * 64 + px * 20 + j(), sa * 64 + py * 20 + j());
      g.quadraticCurveTo(ca * 92 + px * 22, sa * 92 + py * 22, ca * 104 + j(), sa * 104 + j());
      g.quadraticCurveTo(ca * 92 - px * 22, sa * 92 - py * 22, ca * 64 - px * 20 + j(), sa * 64 - py * 20 + j());
      g.stroke();
    }
    // the shatkona: two triangles
    for (const off of [-Math.PI / 2, Math.PI / 2]) {
      g.beginPath();
      for (let i = 0; i <= 3; i++) {
        const a = off + (i / 3) * Math.PI * 2;
        const x = Math.cos(a) * 60 + j();
        const y = Math.sin(a) * 60 + j();
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.beginPath();
    g.arc(0, 0, 9, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      g.beginPath();
      g.arc(Math.cos(a) * 113, Math.sin(a) * 113, 2.4, 0, Math.PI * 2);
      g.fill();
    }
  };
  pass(18, 0.45, 9); // the glow
  pass(0, 1, 4); // the ink
  pass(0, 0.6, 2.4); // a second, trembling hand
  sealTex = new THREE.CanvasTexture(c);
  sealTex.colorSpace = THREE.SRGBColorSpace;
  return sealTex;
}

// ------------------------------------------------------------------------------------------------------------- particles
const PVERT = /* glsl */ `
attribute float aSize;
attribute vec4 aColor;
attribute float aRot;
attribute float aCell;
uniform float uViewH;
varying vec4 vColor;
varying float vRot;
varying float vCell;
void main() {
  vColor = aColor;
  vRot = aRot;
  vCell = aCell;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * projectionMatrix[1][1] * uViewH * 0.5;
}
`;
const PFRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uExposure;
varying vec4 vColor;
varying float vRot;
varying float vCell;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float c = cos(vRot);
  float s = sin(vRot);
  p = mat2(c, -s, s, c) * p + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) discard;
  vec2 cell = vec2(mod(vCell, 2.0), floor(vCell / 2.0));
  vec4 t = texture2D(uAtlas, (cell + vec2(p.x, 1.0 - p.y)) * 0.5);
  if (t.a * vColor.a < 0.004) discard;
  gl_FragColor = vec4(t.rgb * vColor.rgb * uExposure, t.a * vColor.a);
  #include <colorspace_fragment>
}
`;

/**
 * Pooled painted particles for the gates: { group, emit(p), update(dt), dispose() }. emit({ glow, x, y, z, vx, vy, vz, life, size0,
 * size1, color (THREE.Color, linear), alpha, gravity, drag, rot, spin, cell, fadeIn, floor }) - glow puts it in the additive layer.
 * A particle that reaches y < floor dies (grit lands); with `puff` it leaves a small dust puff where it lands.
 */
export function createGateParticles(shared, { dust = 180, glow = 260 } = {}) {
  const group = new THREE.Group();
  group.name = 'gate-particles';
  const viewH = { value: 1080 };
  const layers = [makeLayer(dust, false), makeLayer(glow, true)];
  for (const l of layers) group.add(l.points);

  function makeLayer(n, additive) {
    const pos = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const col = new Float32Array(n * 4);
    const rot = new Float32Array(n);
    const cell = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aRot', new THREE.BufferAttribute(rot, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aCell', new THREE.BufferAttribute(cell, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      name: additive ? 'ew-gate-glow' : 'ew-gate-dust',
      uniforms: { uAtlas: { value: particleAtlas() }, uExposure: shared?.uExposure || { value: 1 }, uViewH: viewH },
      vertexShader: PVERT,
      fragmentShader: PFRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = additive ? 6 : 4;
    points.userData.dynamic = true;
    points.onBeforeRender = (renderer) => {
      viewH.value = renderer.getDrawingBufferSize(tmpV).y || 1080;
    };
    // the particle state (struct of arrays; no allocation per frame)
    const S = {
      n,
      live: 0,
      x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n),
      vx: new Float32Array(n), vy: new Float32Array(n), vz: new Float32Array(n),
      age: new Float32Array(n), life: new Float32Array(n), s0: new Float32Array(n), s1: new Float32Array(n),
      r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n),
      grav: new Float32Array(n), drag: new Float32Array(n), rot: new Float32Array(n), spin: new Float32Array(n),
      cell: new Float32Array(n), fade: new Float32Array(n), floor: new Float32Array(n), puff: new Uint8Array(n),
    };
    return { points, geo, mat, pos, size, col, rotA: rot, cellA: cell, S };
  }

  const tmpV = new THREE.Vector2();
  const landed = []; // (pooled) landings that leave a puff
  const api = {
    group,
    emit(p) {
      const L = layers[p.glow ? 1 : 0];
      const S = L.S;
      let i = S.live;
      if (i >= S.n) {
        // full: replace the oldest-by-share
        let best = 0;
        let bv = -1;
        for (let k = 0; k < S.n; k++) {
          const v = S.age[k] / S.life[k];
          if (v > bv) {
            bv = v;
            best = k;
          }
        }
        i = best;
      } else S.live++;
      S.x[i] = p.x;
      S.y[i] = p.y;
      S.z[i] = p.z;
      S.vx[i] = p.vx || 0;
      S.vy[i] = p.vy || 0;
      S.vz[i] = p.vz || 0;
      S.age[i] = 0;
      S.life[i] = p.life || 1;
      S.s0[i] = p.size0 ?? 0.2;
      S.s1[i] = p.size1 ?? S.s0[i];
      const c = p.color;
      S.r[i] = c ? c.r : 1;
      S.g[i] = c ? c.g : 1;
      S.b[i] = c ? c.b : 1;
      S.a[i] = p.alpha ?? 1;
      S.grav[i] = p.gravity || 0;
      S.drag[i] = p.drag || 0;
      S.rot[i] = p.rot ?? Math.random() * Math.PI * 2;
      S.spin[i] = p.spin || 0;
      S.cell[i] = p.cell || 0;
      S.fade[i] = p.fadeIn || 0;
      S.floor[i] = p.floor ?? -50;
      S.puff[i] = p.puff ? 1 : 0;
    },
    update(dt) {
      landed.length = 0;
      for (const L of layers) {
        const S = L.S;
        for (let i = 0; i < S.live; ) {
          S.age[i] += dt;
          if (S.age[i] >= S.life[i] || S.y[i] < S.floor[i]) {
            if (S.puff[i] && S.y[i] < S.floor[i]) landed.push(S.x[i], S.z[i]);
            // swap-remove with the last live particle
            const j = --S.live;
            for (let q = 0; q < KEYS.length; q++) S[KEYS[q]][i] = S[KEYS[q]][j];
            continue;
          }
          const k = Math.max(0, 1 - S.drag[i] * dt);
          S.vx[i] *= k;
          S.vz[i] *= k;
          S.vy[i] = S.vy[i] * k - S.grav[i] * dt;
          S.x[i] += S.vx[i] * dt;
          S.y[i] += S.vy[i] * dt;
          S.z[i] += S.vz[i] * dt;
          S.rot[i] += S.spin[i] * dt;
          i++;
        }
        for (let i = 0; i < S.live; i++) {
          const u = S.age[i] / S.life[i];
          L.pos[i * 3] = S.x[i];
          L.pos[i * 3 + 1] = S.y[i];
          L.pos[i * 3 + 2] = S.z[i];
          L.size[i] = S.s0[i] + (S.s1[i] - S.s0[i]) * u;
          const fin = S.fade[i] > 0 ? Math.min(1, S.age[i] / S.fade[i]) : 1;
          const fout = 1 - u * u;
          L.col[i * 4] = S.r[i];
          L.col[i * 4 + 1] = S.g[i];
          L.col[i * 4 + 2] = S.b[i];
          L.col[i * 4 + 3] = S.a[i] * fin * fout;
          L.rotA[i] = S.rot[i];
          L.cellA[i] = S.cell[i];
        }
        L.geo.setDrawRange(0, S.live);
        if (S.live) {
          for (const name of ['position', 'aSize', 'aColor', 'aRot', 'aCell']) L.geo.attributes[name].needsUpdate = true;
        }
      }
      // grit that landed kicks up a little dust
      for (let i = 0; i < landed.length; i += 2) {
        for (let k = 0; k < 2; k++) {
          api.emit({ x: landed[i], y: 0.06, z: landed[i + 1], vx: (Math.random() - 0.5) * 0.6, vy: 0.25, vz: (Math.random() - 0.5) * 0.6, life: 0.5, size0: 0.12, size1: 0.3, color: DUST, alpha: 0.5, drag: 3, cell: 0 });
        }
      }
    },
    get live() {
      return layers[0].S.live + layers[1].S.live;
    },
    dispose() {
      for (const L of layers) {
        L.geo.dispose();
        L.mat.dispose();
      }
    },
  };
  return api;
}
const DUST = new THREE.Color('#cdb8c4');
const KEYS = Object.freeze(['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 's0', 's1', 'r', 'g', 'b', 'a', 'grav', 'drag', 'rot', 'spin', 'cell', 'fade', 'floor', 'puff']);

// ------------------------------------------------------------------------------------------------------------- the doorway's light
const VVERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const VEIL = /* glsl */ `
uniform vec3 uTint;
uniform vec3 uDeep;
uniform float uOpen;
uniform float uNear;
uniform float uFlash;
uniform float uTime;
uniform float uExposure;
uniform sampler2D uBrush;
varying vec2 vUv;
void main() {
  float x = vUv.x - 0.5;
  float y = vUv.y;
  // a dark passage in the reward's deep colour, deeper toward the top; the light lies beyond it, low and central, in painted bands
  vec3 col = uDeep * (0.22 + 0.3 * (1.0 - y));
  float src = exp(-pow(x * 3.4, 2.0) - pow((y - 0.2) * 3.2, 2.0));
  float band = floor(src * 4.0 + 0.3) / 4.0;
  src = mix(src, band, 0.6);
  col += uTint * src * 0.95 + vec3(1.0) * pow(src, 5.0) * 0.4;
  // wisps rising out of the light, brushed
  float br = texture2D(uBrush, vec2(vUv.x * 0.7 + uTime * 0.015, vUv.y * 0.35 - uTime * 0.11)).g;
  float br2 = texture2D(uBrush, vec2(vUv.x * 1.3 - uTime * 0.025, vUv.y * 0.55 - uTime * 0.19)).g;
  float wisp = smoothstep(0.52, 0.86, br * 0.6 + br2 * 0.4) * smoothstep(0.0, 0.25, y) * (1.0 - 0.6 * y);
  col += uTint * wisp * 0.3;
  // the light leaking round the jambs and under the lintel, and along the threshold
  float rim = smoothstep(0.4, 0.5, abs(x)) * 0.7 + smoothstep(0.9, 1.0, y) * 0.5 + smoothstep(0.06, 0.0, y) * 0.6;
  col += uTint * rim * 0.45;
  col *= 1.0 + uNear * 0.5 + uFlash * 1.4;
  // the reveal: the light grows out of the seam as the leaves part
  float reveal = clamp(uOpen * 1.35 - abs(x) * 1.5 + 0.12, 0.0, 1.0);
  gl_FragColor = vec4(col * uExposure, reveal * 0.96);
  #include <colorspace_fragment>
}
`;
const RAMP = /* glsl */ `
uniform vec3 uTint;
uniform float uOpen;
uniform float uNear;
uniform float uFlash;
uniform float uTime;
uniform float uExposure;
varying vec2 vUv;
void main() {
  float across = 1.0 - pow(abs(vUv.x - 0.5) * 2.0, 2.0);
  float along = (1.0 - vUv.y) * smoothstep(0.08, 0.3, vUv.y); // born just outside the doorway, so it never washes the doorway itself
  // shafts through the dust, drifting
  float rays = 0.5 + 0.5 * sin(vUv.x * 21.0 + sin(uTime * 0.5) * 1.7) * sin(vUv.x * 9.0 - uTime * 0.31 + vUv.y * 2.0);
  rays = smoothstep(0.15, 0.95, rays);
  float a = across * along * (0.35 + 0.65 * rays) * uOpen * 0.2 * (1.0 + uNear * 0.6 + uFlash * 1.5);
  gl_FragColor = vec4(uTint * uExposure, a);
  #include <colorspace_fragment>
}
`;
function lightMaterial(frag, shared, color, additive) {
  return new THREE.ShaderMaterial({
    name: additive ? 'ew-gate-ramp' : 'ew-gate-veil',
    uniforms: {
      uTint: { value: new THREE.Color(color) },
      uDeep: { value: deepOf(new THREE.Color(color)) },
      uOpen: { value: 0 },
      uNear: { value: 0 },
      uFlash: { value: 0 },
      uTime: shared?.uTime || { value: 0 },
      uExposure: shared?.uExposure || { value: 1 },
      uBrush: shared?.uBrush || { value: null },
    },
    vertexShader: VVERT,
    fragmentShader: frag,
    transparent: true,
    // the doorway's light is a surface: it writes depth so nothing BEHIND it (the hall's far lamp rows, a flame in the next room) paints
    // over it; the additive ramp does not, it is light in the air
    depthWrite: !additive,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}
const hsl = { h: 0, s: 0, l: 0 };
/** The deep colour of a tint (the passage's shadow): its hue, saturated, dark; a pale tint (Indra's white-blue) gets a real blue. */
export function deepOf(tint, out = new THREE.Color()) {
  tint.getHSL(hsl);
  return out.setHSL(hsl.h, Math.max(hsl.s, 0.7), 0.22);
}
export const veilMaterial = (shared, color = '#ffe7a0') => lightMaterial(VEIL, shared, color, false);
export const rampMaterial = (shared, color = '#ffe7a0') => lightMaterial(RAMP, shared, color, true);

/** The ramp of light from the top of a doorway (w x h) down onto the floor in front of it: a widening quad, uv.y 0 at the door. */
export function rampGeometry(w, h, reach = 3.6) {
  const g = new THREE.BufferGeometry();
  const top = h * 0.92;
  const pos = new Float32Array([-w * 0.42, top, -0.1, w * 0.42, top, -0.1, -w * 1.05, 0.03, reach, w * 1.05, 0.03, reach]);
  const uv = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  g.computeVertexNormals();
  return g;
}
