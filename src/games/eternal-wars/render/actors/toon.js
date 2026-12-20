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
import { VIEW_PITCH, VIEW_YAW } from '../../game/config.js';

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
uniform float uKeyGain;
uniform float uMapBias;
uniform vec3 uRimTint;
uniform float uRimEdge;
uniform vec3 uActorKey;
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
  // a negative LOD bias: a painted texture seen ~100 px tall keeps its ink lines instead of averaging into mud
  base *= texture2D(uMap, vUv, uMapBias).rgb;
  #endif
  // grade the paint into the plates: a little more chroma, the darks lifted off black (the plates have no pure blacks in a body)
  float l = dot(base, vec3(0.2126, 0.7152, 0.0722));
  base = max(mix(vec3(l), base, uSat), 0.0);
  base = base * (1.0 - uLift) + uLift * 0.12;

  // three hard bands of the CHARACTER key (from the screen's upper left, toward the eye: the faces we see are mostly lit, the
  // far side falls into the realm's violet), tinted by the realm's light but never recoloured by it (cream stays cream)
  float ndl = dot(N, uActorKey);
  float b1 = band(ndl, 0.02);
  float b2 = band(ndl, 0.4);
  vec3 keyHue = uKeyColor / max(max(uKeyColor.r, uKeyColor.g), max(uKeyColor.b, 1e-3));
  vec3 shadeHue = uShade / max(max(uShade.r, uShade.g), max(uShade.b, 1e-3));
  vec3 litCol = base * mix(vec3(1.0), keyHue, 0.1) * uKeyGain;
  vec3 shadowCol = base * mix(vec3(1.0), shadeHue, 0.5) * 0.56;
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
  float rimSide = clamp(dot(N, uKeyDir) * 0.45 + dot(N, uActorKey) * 0.3 + N.y * 0.35 + 0.1, 0.0, 1.0);
  // the rim in the character's own rim colour (the prince warm white-gold, the enemies a cool teal that no floor has)
  vec3 rimCol = mix(uRimColor * 1.6, uRimTint, 0.8);
  col += rimCol * (base * 1.6 + 0.12) * band(fres, uRimEdge) * band(rimSide, 0.28) * uRim;
  col += rimCol * band(fres, uRimEdge + 0.12) * band(rimSide, 0.42) * uRim * 0.45;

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

// the characters' own key light (world space): from the upper left of the screen and toward the eye of the fixed isometric view
// (game/config.js VIEW_YAW / VIEW_PITCH), so the faces the camera sees read lit and the shadow band takes the far side
export function actorKey(yaw = VIEW_YAW, pitch = VIEW_PITCH) {
  const toEye = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const left = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
  return toEye.multiplyScalar(0.55).add(new THREE.Vector3(0, 0.65, 0)).add(left.multiplyScalar(0.45)).normalize();
}

const SCENE_KEYS = ['uKeyDir', 'uKeyColor', 'uSky', 'uGround', 'uRimColor', 'uInkColor', 'uFogColor', 'uFog', 'uExposure', 'uResolution', 'uVignette', 'uPointPos', 'uPointCol'];

/** The look per kind (texture gain, chroma, rim): the prince pops (warmer, brighter, a stronger rim), Yama stays dark and heavy. */
export const LOOK = Object.freeze({
  // key: the lit band's brightness; rimTint: the rim's own colour; bias: the texture's LOD bias
  default: { gain: 1.25, sat: 1.12, lift: 0.04, rim: 1, ink: 0.85, mid: 0.74, key: 1.12, rimTint: '#ffe2b0', bias: -0.5 },
  // the player: the brightest, cleanest, warmest figure on screen, a white-gold rim
  prince: { rimEdge: 0.58, gain: 1.12, sat: 1.04, lift: 0.03, rim: 1.35, ink: 0.85, mid: 0.8, key: 1.2, rimTint: '#fff0c8', bias: -0.6 },
  // the enemies: a value step above the floor and a cool teal rim (purple skin on a purple floor needs both)
  spear: { rimEdge: 0.52, gain: 1.24, sat: 1.12, lift: 0.04, rim: 1.25, ink: 0.85, mid: 0.76, key: 1.12, rimTint: '#6ff0dc', bias: -0.5 },
  brute: { rimEdge: 0.52, gain: 1.18, sat: 1.1, lift: 0.04, rim: 1.25, ink: 0.85, mid: 0.76, key: 1.1, rimTint: '#6ff0dc', bias: -0.5 },
  dancer: { rimEdge: 0.52, gain: 1.24, sat: 1.12, lift: 0.04, rim: 1.25, ink: 0.85, mid: 0.76, key: 1.12, rimTint: '#6ff0dc', bias: -0.5 },
  yama: { gain: 1.1, sat: 1.05, lift: 0.04, rim: 0.8, ink: 0.85, mid: 0.7, key: 1.08, rimTint: '#ffd9a0', bias: -0.4 },
  weapon: { gain: 1.12, sat: 1.08, lift: 0.03, rim: 1.2, ink: 0.6, mid: 0.76, key: 1.15, rimTint: '#fff0c8', bias: -0.5 },
  standin: { gain: 1.0, sat: 1.08, lift: 0.04, rim: 1, ink: 0.85, mid: 0.74, key: 1.12, rimTint: '#ffe2b0', bias: 0 },
});

/**
 * The toon kit: material(opts) -> a shared toon material. opts: { map, vertexColors, look: key of LOOK | object, color }.
 * scene: a materials.paint() instance whose scene uniforms are shared (null: private defaults, e.g. in tests).
 */
export function createToonKit({ materials = null, points = 8, anisotropy = 4 } = {}) {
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
  const key = { value: actorKey() };
  const cache = new Map();
  const all = new Set();

  function make({ map = null, vertexColors = false, look = 'default', color = '#ffffff', side = THREE.FrontSide } = {}) {
    if (map && anisotropy > 1 && map.anisotropy < anisotropy) {
      map.anisotropy = anisotropy;
      map.needsUpdate = true;
    }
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
      uKeyGain: { value: lk.key ?? 1.1 },
      uMapBias: { value: lk.bias ?? 0 },
      uRimTint: { value: new THREE.Color(lk.rimTint || '#ffe2b0') },
      uRimEdge: { value: lk.rimEdge ?? 0.62 },
      uActorKey: key,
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
    /** Live tuning: tune({ gain, sat, lift, rim, ink, mid, key: [x, y, z] }) on every textured toon material. */
    tune(o = {}) {
      if (Array.isArray(o.key)) key.value.fromArray(o.key).normalize();
      for (const m of all) {
        const u = m.uniforms;
        if (o.gain != null && u.uMap) u.uColor.value.setScalar(o.gain);
        if (o.sat != null) u.uSat.value = o.sat;
        if (o.lift != null) u.uLift.value = o.lift;
        if (o.rim != null) u.uRim.value = o.rim;
        if (o.ink != null) u.uInk.value = o.ink;
        if (o.mid != null) u.uMid.value = o.mid;
        if (o.key != null) u.uKeyGain.value = o.key;
        if (o.bias != null) u.uMapBias.value = o.bias;
        if (o.rimEdge != null) u.uRimEdge.value = o.rimEdge;
      }
    },
    dispose() {
      for (const m of all) m.dispose();
      all.clear();
      cache.clear();
    },
  };
}
