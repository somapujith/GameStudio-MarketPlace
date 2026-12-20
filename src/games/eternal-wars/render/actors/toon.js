// Eternal Wars (ACTORS): the characters' own look, so they read as DRAWN INTO the hand-painted room plates rather than as 3D models
// standing on a painting. Cel shading in hard bands (shadow / mid / lit, each edge one anti-aliased pixel wide, never a gradient), the
// realm's violet shade on the shadow side (the plates' low-key palette), a hard warm rim on the lit silhouette (the lava / lamp light of
// the plates), an ink band where the form turns away (the interior contour lines a hand-inked figure has), no specular, no halftone.
// The colour comes from the hand-painted texture (its own ink lines and painted folds) or the stand-ins' vertex colours.
// The scene uniforms (key light, shade, rim colour, ink colour, point lights, fog, exposure, vignette) are SHARED with the WORLD's paint
// materials (taken from one materials.paint() instance), so a realm change, a transition fade or a brazier lights the characters too.
// One material per texture (kinds share it); skinned and plain meshes; vertex colours (USE_COLOR) for the stand-ins and props.
import * as THREE from 'three';
import { PAINT_VERT } from '../paint-shader.js';

export const TOON_FRAG = /* glsl */ `
#include <common>
#include <color_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
uniform vec3 uColor;
uniform vec3 uShade;
uniform vec3 uEmissive;
uniform float uRim;
uniform float uInk;
uniform float uSat;
uniform float uLift;
uniform float uMid;
uniform float uOpacity;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uRimColor;
uniform vec3 uInkColor;
uniform vec3 uFogColor;
uniform vec4 uFog;
uniform float uExposure;
uniform vec2 uResolution;
uniform float uVignette;
#if POINTS > 0
uniform vec4 uPointPos[POINTS];
uniform vec3 uPointCol[POINTS];
#endif
#ifdef PAINT_MAP
uniform sampler2D uMap;
varying vec2 vUv;
#endif
varying vec3 vWorld;
varying vec3 vNormalW;

// a hard step at edge, anti-aliased over about one screen pixel
float band(float x, float edge) {
  float w = max(fwidth(x), 1e-4) * 0.7;
  return smoothstep(edge - w, edge + w, x);
}

void main() {
  #include <clipping_planes_fragment>
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vNormalW);
  #ifdef DOUBLE_SIDED
  N = gl_FrontFacing ? N : -N;
  #endif
  vec3 toCam = cameraPosition - vWorld;
  float camDist = length(toCam);
  vec3 V = toCam / max(camDist, 1e-4);

  vec3 base = uColor;
  #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
  base *= vColor.rgb;
  #endif
  #ifdef PAINT_MAP
  base *= texture2D(uMap, vUv).rgb;
  #endif
  // grade the paint into the plates: a little more chroma, the darks lifted off black (the plates have no pure blacks in a body)
  float l = dot(base, vec3(0.2126, 0.7152, 0.0722));
  base = max(mix(vec3(l), base, uSat), 0.0);
  base = base * (1.0 - uLift) + uLift * 0.12;

  // three hard bands of the key light: shadow (the realm's violet), mid, lit (warm)
  float ndl = dot(N, uKeyDir);
  float b1 = band(ndl, -0.05);
  float b2 = band(ndl, 0.42);
  vec3 hemi = mix(uGround, uSky, N.y * 0.5 + 0.5);
  vec3 shadowCol = base * (uShade * 1.55 + hemi * 0.35);
  vec3 litCol = base * (uKeyColor * 1.02 + hemi * 0.12);
  vec3 midCol = mix(shadowCol, litCol, uMid);
  vec3 col = mix(shadowCol, mix(midCol, litCol, b2), b1);

  // the plates' warm lights (braziers, lava, lamps): two hard steps of their reach
  #if POINTS > 0
  for (int i = 0; i < POINTS; i++) {
    vec4 pp = uPointPos[i];
    vec3 d = pp.xyz - vWorld;
    float dl = length(d);
    float f = clamp(1.0 - dl / max(pp.w, 1e-3), 0.0, 1.0);
    float facing = dot(N, d / max(dl, 1e-3));
    float lit = band(facing, 0.05) * (step(0.12, f) * 0.45 + step(0.45, f) * 0.55);
    col += base * uPointCol[i] * lit * 0.8;
  }
  #endif

  // a hard warm rim on the silhouette, on the side the light comes from (and the top): the characters' edge catches the lamplight
  float fres = 1.0 - clamp(dot(N, V), 0.0, 1.0);
  float rimSide = clamp(dot(N, uKeyDir) * 0.6 + N.y * 0.5 + 0.15, 0.0, 1.0);
  col += uRimColor * base * 2.2 * band(fres, 0.64) * band(rimSide, 0.3) * uRim;
  col += uRimColor * band(fres, 0.74) * band(rimSide, 0.45) * uRim * 0.35;

  // ink where the form turns away from the eye: the interior contour lines of an inked figure
  col = mix(col, uInkColor, band(fres, 0.88) * uInk);
  col += uEmissive;

  float fogA = smoothstep(uFog.x, uFog.y, -vWorld.y);
  float fogD = smoothstep(uFog.z, uFog.w, camDist);
  col = mix(col, uFogColor, max(fogA, fogD));
  col *= uExposure;
  vec2 q = gl_FragCoord.xy / uResolution - 0.5;
  col *= 1.0 - dot(q, q) * uVignette;
  gl_FragColor = vec4(col, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SCENE_KEYS = ['uKeyDir', 'uKeyColor', 'uSky', 'uGround', 'uRimColor', 'uInkColor', 'uFogColor', 'uFog', 'uExposure', 'uResolution', 'uVignette', 'uPointPos', 'uPointCol'];

/** The look per kind (texture gain, chroma, rim): the prince pops (warmer, brighter, a stronger rim), Yama stays dark and heavy. */
export const LOOK = Object.freeze({
  default: { gain: 1.3, sat: 1.12, lift: 0.06, rim: 1, ink: 0.85, mid: 0.62 },
  prince: { gain: 1.45, sat: 1.18, lift: 0.05, rim: 1.25, ink: 0.85, mid: 0.66 },
  yama: { gain: 1.1, sat: 1.05, lift: 0.04, rim: 0.8, ink: 0.85, mid: 0.6 },
  weapon: { gain: 1.25, sat: 1.1, lift: 0.04, rim: 1.1, ink: 0.6, mid: 0.66 },
  standin: { gain: 1.0, sat: 1.05, lift: 0.04, rim: 1, ink: 0.85, mid: 0.62 },
});

/**
 * The toon kit: material(opts) -> a shared toon material. opts: { map, vertexColors, look: key of LOOK | object, color }.
 * scene: a materials.paint() instance whose scene uniforms are shared (null: private defaults, e.g. in tests).
 */
export function createToonKit({ materials = null, points = 8 } = {}) {
  let scene = null;
  try {
    const ref = materials?.paint?.({ color: '#ffffff' });
    if (ref?.uniforms?.uKeyDir) scene = ref.uniforms;
  } catch {
    scene = null;
  }
  const npoints = scene?.uPointPos?.value?.length ?? 0;
  const own = {
    uKeyDir: { value: new THREE.Vector3(-0.42, 0.82, 0.38).normalize() },
    uKeyColor: { value: new THREE.Color('#ffd2a6') },
    uSky: { value: new THREE.Color('#6e4f93') },
    uGround: { value: new THREE.Color('#2a1636') },
    uRimColor: { value: new THREE.Color('#ffb276').multiplyScalar(0.55) },
    uInkColor: { value: new THREE.Color('#1a0f26') },
    uFogColor: { value: new THREE.Color('#1d1233') },
    uFog: { value: new THREE.Vector4(0.6, 7, 48, 90) },
    uExposure: { value: 1 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uVignette: { value: 0.55 },
    uPointPos: { value: [] },
    uPointCol: { value: [] },
  };
  const shade = scene?.uShade ?? { value: new THREE.Color('#7c63b8') };
  const cache = new Map();
  const all = new Set();

  function make({ map = null, vertexColors = false, look = 'default', color = '#ffffff', side = THREE.FrontSide } = {}) {
    const lk = typeof look === 'string' ? LOOK[look] || LOOK.default : { ...LOOK.default, ...look };
    const u = {
      uColor: { value: new THREE.Color(color).multiplyScalar(map ? lk.gain : 1) },
      uShade: shade,
      uEmissive: { value: new THREE.Color(0, 0, 0) },
      uRim: { value: lk.rim },
      uInk: { value: lk.ink },
      uSat: { value: lk.sat },
      uLift: { value: lk.lift },
      uMid: { value: lk.mid },
      uOpacity: { value: 1 },
    };
    for (const k of SCENE_KEYS) u[k] = scene?.[k] ?? own[k];
    if (map) u.uMap = { value: map };
    const defines = { POINTS: Math.min(points, npoints) };
    if (map) defines.PAINT_MAP = 1;
    const m = new THREE.ShaderMaterial({ name: 'ew-toon', uniforms: u, vertexShader: PAINT_VERT, fragmentShader: TOON_FRAG, defines, vertexColors, side });
    m.color = u.uColor.value;
    m.emissive = u.uEmissive.value;
    m.userData.toon = lk;
    all.add(m);
    return m;
  }

  return {
    /** A shared toon material for a texture (or vertex colours) and a look. */
    material(opts = {}) {
      const lk = typeof opts.look === 'string' ? opts.look : JSON.stringify(opts.look || 'default');
      const key = `${opts.map ? opts.map.uuid : 'nomap'}:${opts.vertexColors ? 1 : 0}:${lk}:${opts.color || ''}`;
      if (!cache.has(key)) cache.set(key, make(opts));
      return cache.get(key);
    },
    materials: () => [...all],
    /** Live tuning: tune({ gain, sat, lift, rim, ink, mid }) on every textured toon material. */
    tune(o = {}) {
      for (const m of all) {
        const u = m.uniforms;
        if (o.gain != null && u.uMap) u.uColor.value.setScalar(o.gain);
        if (o.sat != null) u.uSat.value = o.sat;
        if (o.lift != null) u.uLift.value = o.lift;
        if (o.rim != null) u.uRim.value = o.rim;
        if (o.ink != null) u.uInk.value = o.ink;
        if (o.mid != null) u.uMid.value = o.mid;
      }
    },
    dispose() {
      for (const m of all) m.dispose();
      all.clear();
      cache.clear();
    },
  };
}
