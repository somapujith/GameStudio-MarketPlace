// The painted materials (WORLD agent). Contract (ARCHITECTURE.md "Rendering"), kept stable for the ACTORS agent:
//   createMaterials({ quality }) -> { paint({ color, shade?, halftone?: 0..1, emissive?, rim? }) -> THREE.Material (cached by key),
//                                     glow(color) -> additive material, line(color) -> line material, ground(realm) -> material, dispose() }
// paint() is ONE shader for every opaque surface (render/paint-shader.js): stepped key light, violet shadows with a halftone, warm rim, ink edges,
// brushed world-space texture, the realm's point lights, the abyss fog and the scene exposure. Extra paint options (additive to the contract):
//   ink (0..1, default 0.35), brush (0..1 strength of the brushed texture, default 0.35), map (a THREE.Texture multiplied in, uses the mesh uv),
//   vertexColors (bool: multiply the mesh's color attribute), side (THREE.FrontSide | DoubleSide), transparent + opacity.
// A paint material behaves like a three material for the usual pokes: .color and .emissive are live THREE.Color, .opacity works, .clone() keeps
// the shared lighting. Extra members (WORLD uses them, others may): shared (the shared uniforms), setTier(tier), setPalette(realm), frame(...),
// gold(), water(color), veil(color), flame(), hull(), paintRaw(opts) (uncached: the caller disposes it).
import * as THREE from 'three';
import { PAINT_FRAG, PAINT_VERT } from './paint-shader.js';
import { brushTexture, floorTexture } from './textures.js';
import { tierConfig } from './quality.js';

/** The light and colour of each realm (linear colours are made from these sRGB hex values). */
export const PALETTES = Object.freeze({
  paataala: {
    key: '#ffd2a6', keyI: 1.0, keyDir: [-0.42, 0.82, 0.38], sky: '#7a5592', ground: '#2e1a36', shade: '#9a6fa8', rim: '#ffb276', rimI: 0.55,
    ink: '#1a0f26', fog: '#1d1233', fogA: [0.6, 7], fogD: [48, 90], vignette: 0.55,
  },
  hall: {
    key: '#ffdcb4', keyI: 1.15, keyDir: [-0.3, 0.85, 0.42], sky: '#8c6aa4', ground: '#2a1c34', shade: '#8a6cb0', rim: '#ffc890', rimI: 0.6,
    ink: '#0d0a16', fog: '#1e1226', fogA: [0.5, 6], fogD: [46, 85], vignette: 0.5, exposure: 1.12,
  },
  mahatala: {
    key: '#e8fff4', keyI: 0.95, keyDir: [-0.4, 0.82, 0.4], sky: '#3f8c8c', ground: '#123038', shade: '#3f7f9a', rim: '#ff9c86', rimI: 0.5,
    ink: '#0a1c22', fog: '#0d2a30', fogA: [0.6, 7], fogD: [48, 90], vignette: 0.5,
  },
  svarga: {
    key: '#fff0d8', keyI: 1.05, keyDir: [-0.4, 0.84, 0.36], sky: '#e7c4dc', ground: '#8a6aa0', shade: '#a68ad0', rim: '#ffd9a0', rimI: 0.5,
    ink: '#4a3260', fog: '#e9cfe0', fogA: [0.6, 8], fogD: [50, 95], vignette: 0.4,
  },
});

const lin = (hex) => new THREE.Color(hex); // THREE.Color from a hex string is converted to the linear working space

/** The uniforms every paint material shares (one object each: changing .value changes every material at once). */
function createShared(maxPoints = 8) {
  return {
    uKeyDir: { value: new THREE.Vector3(-0.42, 0.82, 0.38).normalize() },
    uKeyColor: { value: lin('#ffd2a6') },
    uSky: { value: lin('#6e4f93') },
    uGround: { value: lin('#2a1636') },
    uRimColor: { value: lin('#ffb276').multiplyScalar(0.55) },
    uInkColor: { value: lin('#1a0f26') },
    uFogColor: { value: lin('#1d1233') },
    uFog: { value: new THREE.Vector4(0.6, 7, 48, 90) },
    uExposure: { value: 1 },
    uTime: { value: 0 },
    uDot: { value: 5 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uVignette: { value: 0.55 },
    uBrush: { value: null },
    uPointPos: { value: Array.from({ length: maxPoints }, () => new THREE.Vector4(0, -100, 0, 0)) },
    uPointCol: { value: Array.from({ length: maxPoints }, () => new THREE.Color(0, 0, 0)) },
    shadeDefault: { value: lin('#7c63b8') }, // (not a GLSL name: the default uShade object of every paint material that did not set its own)
  };
}

export function createMaterials({ quality = 'medium' } = {}) {
  const cache = new Map();
  const owned = new Set(); // every material made here (cached or not), for setTier / dispose
  let tier = quality;
  let cfg = tierConfig(tier);
  let exposureBase = 1; // the realm's own brightness (palette.exposure)
  const shared = createShared(12);
  let brushTex = null;
  try {
    brushTex = brushTexture();
  } catch {
    brushTex = null; // no canvas (tests): the shader still works with BRUSH 0
  }
  shared.uBrush.value = brushTex;

  const defines = () => ({ POINTS: cfg.points, BRUSH: brushTex ? cfg.brush : 0, HALFTONE: cfg.halftone ? 1 : 0 });
  const get = (key, make) => {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key);
  };
  const keep = (m) => {
    owned.add(m);
    return m;
  };

  /** A paint material, uncached. */
  function paintRaw(opts = {}) {
    const { color = '#ffce94', shade = null, halftone = 1, emissive = null, rim = 1, ink = 0.35, brush = 0.35, map = null, vertexColors = false, side = THREE.FrontSide, transparent = false, opacity = 1, hull = 0, edges = 0, gloss = 0 } = opts;
    const u = {
      uColor: { value: lin(color) },
      uShade: shade ? { value: lin(shade) } : shared.shadeDefault,
      uEmissive: { value: emissive ? lin(emissive) : new THREE.Color(0, 0, 0) },
      uHalftone: { value: halftone },
      uRim: { value: rim },
      uInk: { value: ink },
      uOpacity: { value: opacity },
      uBrushAmt: { value: brush },
      uHull: { value: hull },
      uEdgeInk: { value: edges },
      uGloss: { value: gloss },
    };
    for (const k of Object.keys(shared)) if (k !== 'shadeDefault') u[k] = shared[k];
    if (map) u.uMap = { value: map };
    const d = defines();
    if (map) d.PAINT_MAP = 1;
    if (hull) d.PAINT_HULL = 1;
    if (edges) d.PAINT_EDGES = 1; // needs the geometry's 'edge' attribute (arena/kit.js builders)
    if (gloss) d.PAINT_GLOSS = 1;
    const m = new THREE.ShaderMaterial({
      name: hull ? 'ew-hull' : 'ew-paint',
      uniforms: u,
      vertexShader: PAINT_VERT,
      fragmentShader: PAINT_FRAG,
      defines: d,
      vertexColors,
      side: hull ? THREE.BackSide : side,
      transparent,
      depthWrite: !transparent || opacity >= 1,
    });
    // the usual three material pokes keep working on a shader material
    m.color = u.uColor.value;
    m.emissive = u.uEmissive.value;
    Object.defineProperty(m, 'opacity', { get: () => u.uOpacity.value, set: (v) => (u.uOpacity.value = v), configurable: true });
    m.userData.paint = { ...opts };
    m.clone = () => paintRaw({ ...opts, color: '#' + m.color.getHexString(THREE.SRGBColorSpace), emissive: emissive || m.emissive.getHex() ? '#' + m.emissive.getHexString(THREE.SRGBColorSpace) : null });
    return keep(m);
  }

  const keyOf = (o) => `p:${o.color}:${o.shade}:${o.halftone}:${o.emissive}:${o.rim}:${o.ink}:${o.brush}:${o.map ? o.map.uuid : ''}:${o.vertexColors ? 1 : 0}:${o.side ?? ''}:${o.transparent ? o.opacity : ''}:${o.hull || ''}:${o.edges || ''}:${o.gloss || ''}`;

  /** A shader material that is not lit (burning / glowing things): shares exposure, fog and time with the paint materials. */
  function unlit(name, frag, extra = {}, opts = {}) {
    const u = { ...extra, uExposure: shared.uExposure, uTime: shared.uTime, uFogColor: shared.uFogColor, uFog: shared.uFog, uBrush: shared.uBrush };
    return keep(
      new THREE.ShaderMaterial({
        name,
        uniforms: u,
        vertexShader: UNLIT_VERT,
        fragmentShader: `${UNLIT_PARS}\n${frag}`,
        defines: { BRUSH: brushTex ? 1 : 0, ...(opts.defines || {}) },
        transparent: !!opts.transparent,
        depthWrite: opts.depthWrite ?? !opts.transparent,
        side: opts.side ?? THREE.FrontSide,
        blending: opts.blending ?? THREE.NormalBlending,
      }),
    );
  }

  // the exposure (transition fades) reaches three's own materials through a tiny patch
  const withExposure = (m) => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uExposure = shared.uExposure;
      sh.fragmentShader = `uniform float uExposure;\n${sh.fragmentShader}`.replace('#include <opaque_fragment>', 'outgoingLight *= uExposure;\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'ew-exposure';
    return keep(m);
  };

  const api = {
    get quality() {
      return tier;
    },
    shared,
    paint: (opts = {}) => {
      const o = { color: '#ffce94', ...opts };
      return get(keyOf(o), () => paintRaw(o));
    },
    paintRaw,
    /** Additive (effects only: the world itself never glows). */
    glow: (color = '#ffe998') =>
      get(`g:${color}`, () => withExposure(new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }))),
    line: (color = '#ffce94') => get(`l:${color}`, () => withExposure(new THREE.LineBasicMaterial({ color, fog: false }))),
    /** The default floor of a realm (an arena paints its own per room; this one is a generic 24 x 18 m floor). */
    ground: (realm = 'paataala') =>
      get(`ground:${realm}`, () => {
        let map = null;
        try {
          map = floorTexture({ realm, seed: 3, rect: { x0: -14, z0: -11, x1: 14, z1: 11 }, size: 512, mandala: realm === 'hall' ? null : { x: 0, z: 0, r: 5 } });
        } catch {
          map = null;
        }
        return paintRaw({ color: '#ffffff', map, brush: 0.2, ink: 0, rim: 0 });
      }),
    /** Molten gold: flowing, crusted, unlit (it is the light). */
    gold: () => get('gold', () => unlit('ew-gold', GOLD_FRAG, { uHot: { value: lin('#ffe7a0') }, uMid: { value: lin('#ff9a2a') }, uCrust: { value: lin('#7a2a10') } })),
    /** Luminous water (the pool of rebirth, the silver channels of the hall). */
    water: (color = '#ffe2a8', deep = '#c98a3a') => get(`water:${color}:${deep}`, () => unlit('ew-water', WATER_FRAG, { uHot: { value: lin(color) }, uDeep: { value: lin(deep) } })),
    /** A shimmering portal veil (transparent, not additive). */
    veil: (color = '#9fd8ff') =>
      get(`veil:${color}`, () => unlit('ew-veil', VEIL_FRAG, { uTint: { value: lin(color) }, uOpen: { value: 1 } }, { transparent: true, depthWrite: false, side: THREE.DoubleSide })),
    /** An uncached veil (a gate animates its own uOpen / uTint): release(m) it. */
    veilRaw: (color = '#9fd8ff') => unlit('ew-veil', VEIL_FRAG, { uTint: { value: lin(color) }, uOpen: { value: 1 } }, { transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    /** Painted flames (opaque teardrops that flicker in the vertex shader; per-instance phase from the instance position). */
    flame: () => get('flame', () => unlit('ew-flame', FLAME_FRAG, { uCore: { value: lin('#fff3b0') }, uTip: { value: lin('#ff6a1a') } }, { defines: { FLAME: 1 } })),
    /** The ink outline hull (high tier: backfaces pushed out along the normals). */
    hull: (width = 0.045) => get(`hull:${width}`, () => paintRaw({ color: '#000000', hull: width })),
    setTier(next) {
      tier = next;
      cfg = tierConfig(next);
      const d = defines();
      for (const m of owned) {
        if (m.name !== 'ew-paint' && m.name !== 'ew-hull') continue;
        const md = m.defines;
        if (md.POINTS !== d.POINTS || md.BRUSH !== d.BRUSH || md.HALFTONE !== d.HALFTONE) {
          Object.assign(md, d);
          m.needsUpdate = true;
        }
      }
    },
    setPalette(realm) {
      const p = PALETTES[realm] || PALETTES.paataala;
      shared.uKeyDir.value.set(...p.keyDir).normalize();
      shared.uKeyColor.value.set(p.key).multiplyScalar(p.keyI);
      shared.uSky.value.set(p.sky);
      shared.uGround.value.set(p.ground);
      shared.shadeDefault.value.set(p.shade);
      shared.uRimColor.value.set(p.rim).multiplyScalar(p.rimI);
      shared.uInkColor.value.set(p.ink);
      shared.uFogColor.value.set(p.fog);
      shared.uFog.value.set(p.fogA[0], p.fogA[1], p.fogD[0], p.fogD[1]);
      shared.uVignette.value = p.vignette;
      exposureBase = p.exposure ?? 1;
      return p;
    },
    /** Per frame: time, exposure (0..1), the drawn size in device pixels and the halftone cell in device pixels. */
    frame({ time, exposure, width, height, dot }) {
      if (time != null) shared.uTime.value = time;
      if (exposure != null) shared.uExposure.value = exposure * exposureBase;
      if (width && height) shared.uResolution.value.set(width, height);
      if (dot) shared.uDot.value = dot;
    },
    /** Forget one uncached material (an arena that is torn down). */
    release(m) {
      if (!m) return;
      owned.delete(m);
      m.dispose();
    },
    dispose() {
      for (const m of owned) m.dispose();
      owned.clear();
      cache.clear();
    },
  };
  return api;
}

// ------------------------------------------------------------------------------------------------ unlit shaders (burning, water, veils, flames)

const UNLIT_VERT = /* glsl */ `
#include <common>
#include <batching_pars_vertex>
uniform float uTime;
varying vec3 vWorld;
varying vec2 vUv;
varying float vPhase;
void main() {
  #include <batching_vertex>
  vec3 transformed = position;
  vec4 inst = vec4(0.0);
  #ifdef USE_INSTANCING
  inst = instanceMatrix[3];
  #endif
  vPhase = fract(sin(dot(inst.xz, vec2(12.9898, 78.233))) * 43758.5453);
  #ifdef FLAME
  // a flame licks: the tip sways and stretches, more toward the top
  float k = clamp(position.y, 0.0, 1.0);
  float t = uTime * (6.0 + vPhase * 3.0) + vPhase * 40.0;
  transformed.x += sin(t) * 0.12 * k * k;
  transformed.z += cos(t * 0.8) * 0.08 * k * k;
  transformed.y *= 0.85 + 0.25 * sin(t * 1.3 + 1.0);
  #endif
  vec4 wp = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
  wp = batchingMatrix * wp;
  #endif
  #ifdef USE_INSTANCING
  wp = instanceMatrix * wp;
  #endif
  wp = modelMatrix * wp;
  vWorld = wp.xyz;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const UNLIT_PARS = /* glsl */ `
#include <common>
uniform float uExposure;
uniform float uTime;
uniform vec3 uFogColor;
uniform vec4 uFog;
#if BRUSH > 0
uniform sampler2D uBrush;
float brushAt(vec2 p) { return texture2D(uBrush, p).r; }
float streakAt(vec2 p) { return texture2D(uBrush, p).g; }
#else
float brushAt(vec2 p) { return 0.5 + 0.25 * sin(p.x * 17.0 + sin(p.y * 13.0)); }
float streakAt(vec2 p) { return 0.5 + 0.25 * sin(p.x * 23.0); }
#endif
varying vec3 vWorld;
varying vec2 vUv;
varying float vPhase;
vec4 finish(vec3 col, float a) {
  float fogD = smoothstep(uFog.z, uFog.w, length(cameraPosition - vWorld));
  col = mix(col, uFogColor, fogD) * uExposure;
  vec4 o = vec4(col, a);
  return o;
}
`;

const GOLD_FRAG = /* glsl */ `
uniform vec3 uHot;
uniform vec3 uMid;
uniform vec3 uCrust;
void main() {
  vec2 p = vWorld.xz * 0.18;
  float a = brushAt(p + vec2(0.0, uTime * 0.05));
  float b = brushAt(p * 1.7 + vec2(uTime * 0.021, -uTime * 0.07));
  float n = a * 0.6 + b * 0.4;
  vec3 col = mix(uMid, uHot, smoothstep(0.45, 0.72, n));
  float crust = smoothstep(0.32, 0.22, n);
  col = mix(col, uCrust, crust * 0.85);
  // bright ripples running along the flow
  float rip = smoothstep(0.86, 0.98, sin(vWorld.z * 2.2 + vWorld.x * 0.7 - uTime * 2.4 + n * 6.0) * 0.5 + 0.5);
  col += uHot * rip * 0.35;
  gl_FragColor = finish(col, 1.0);
  #include <colorspace_fragment>
}
`;

const WATER_FRAG = /* glsl */ `
uniform vec3 uHot;
uniform vec3 uDeep;
void main() {
  vec2 p = vWorld.xz * 0.35;
  float a = brushAt(p + vec2(uTime * 0.03, uTime * 0.02));
  float b = brushAt(p * 1.6 - vec2(uTime * 0.025, -uTime * 0.035));
  float caust = smoothstep(0.55, 0.75, a * 0.5 + b * 0.5);
  vec3 col = mix(uDeep, uHot, 0.45 + caust * 0.55);
  float ring = smoothstep(0.9, 1.0, sin(length(vUv - 0.5) * 40.0 - uTime * 2.0) * 0.5 + 0.5);
  col += uHot * ring * 0.18;
  gl_FragColor = finish(col, 1.0);
  #include <colorspace_fragment>
}
`;

const VEIL_FRAG = /* glsl */ `
uniform vec3 uTint;
uniform float uOpen;
void main() {
  float s = streakAt(vec2(vUv.x * 0.7 + uTime * 0.02, vUv.y * 0.35 - uTime * 0.12));
  float s2 = streakAt(vec2(vUv.x * 1.3 - uTime * 0.03, vUv.y * 0.5 - uTime * 0.2));
  float shimmer = smoothstep(0.45, 0.8, s * 0.6 + s2 * 0.4);
  float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x) * smoothstep(0.0, 0.06, vUv.y);
  vec3 col = uTint * (0.55 + shimmer * 0.7);
  float a = (0.45 + shimmer * 0.4) * edge * uOpen;
  gl_FragColor = finish(col, a);
  #include <colorspace_fragment>
}
`;

const FLAME_FRAG = /* glsl */ `
uniform vec3 uCore;
uniform vec3 uTip;
void main() {
  float k = clamp(vUv.y, 0.0, 1.0);
  vec3 col = mix(uCore, uTip, smoothstep(0.15, 0.85, k));
  gl_FragColor = finish(col * 1.1, 1.0);
  #include <colorspace_fragment>
}
`;
