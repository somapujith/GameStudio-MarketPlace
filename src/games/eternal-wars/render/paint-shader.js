// The painted look (WORLD agent): one shader for every opaque surface of the game, so the whole frame reads as one painting.
// Stepped ("toon") key light with a brushed, wobbly terminator; shadows that turn toward the realm's violet / indigo instead of going black;
// a screen-space halftone dot pattern in the shadow side; a warm rim; an ink darkening at grazing angles; a brushed procedural texture in
// world space; up to POINTS warm point lights (braziers, molten gold, lamps); an abyss fog below the floor and a distance haze; the scene
// exposure (transitions fade it); a soft vignette. No bloom, no glow halo: emissive only adds the colour of what really burns.
// Works on plain, instanced, batched, skinned and morphed meshes (three's own vertex chunks) and with vertex / instance colours.

export const PAINT_VERT = /* glsl */ `
#include <common>
#include <batching_pars_vertex>
#include <color_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
varying vec3 vWorld;
varying vec3 vNormalW;
#ifdef PAINT_MAP
varying vec2 vUv;
#endif
#ifdef PAINT_EDGES
attribute vec2 edge;
varying vec2 vEdge;
#endif
#ifdef PAINT_HULL
uniform float uHull;
#endif
void main() {
  #include <color_vertex>
  #include <morphinstance_vertex>
  #include <morphcolor_vertex>
  #include <batching_vertex>
  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #ifdef PAINT_HULL
  transformed += normalize(objectNormal) * uHull;
  #endif
  #include <project_vertex>
  #include <logdepthbuf_vertex>
  #include <clipping_planes_vertex>
  vec4 wp = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
  wp = batchingMatrix * wp;
  #endif
  #ifdef USE_INSTANCING
  wp = instanceMatrix * wp;
  #endif
  vWorld = (modelMatrix * wp).xyz;
  vNormalW = normalize(inverseTransformDirection(transformedNormal, viewMatrix));
  #ifdef PAINT_MAP
  vUv = uv;
  #endif
  #ifdef PAINT_EDGES
  vEdge = edge;
  #endif
}
`;

export const PAINT_FRAG = /* glsl */ `
#include <common>
#include <color_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
uniform vec3 uColor;
uniform vec3 uShade;
uniform vec3 uEmissive;
uniform float uHalftone;
uniform float uRim;
uniform float uInk;
uniform float uOpacity;
uniform float uBrushAmt;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uRimColor;
uniform vec3 uInkColor;
uniform vec3 uFogColor;
uniform vec4 uFog;
uniform float uExposure;
uniform float uDot;
uniform vec2 uResolution;
uniform float uVignette;
#if POINTS > 0
uniform vec4 uPointPos[POINTS];
uniform vec3 uPointCol[POINTS];
#endif
#if BRUSH > 0
uniform sampler2D uBrush;
#endif
#ifdef PAINT_MAP
uniform sampler2D uMap;
varying vec2 vUv;
#endif
#ifdef PAINT_EDGES
varying vec2 vEdge;
uniform float uEdgeInk;
#endif
#ifdef PAINT_GLOSS
uniform float uGloss;
#endif
varying vec3 vWorld;
varying vec3 vNormalW;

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
  #ifdef PAINT_HULL
  vec3 col = uInkColor;
  #else
  vec3 base = uColor;
  #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
  base *= vColor.rgb;
  #endif
  #ifdef PAINT_MAP
  base *= texture2D(uMap, vUv).rgb;
  #endif

  // brushed texture in world space (one sample top-down, or two blended by the slope)
  float br = 0.5;
  #if BRUSH == 1
  br = texture2D(uBrush, vWorld.xz * 0.21 + vec2(vWorld.y * 0.13, vWorld.y * 0.07)).r;
  #elif BRUSH == 2
  vec3 an = abs(N);
  float top = texture2D(uBrush, vWorld.xz * 0.21).r;
  float side = texture2D(uBrush, vec2(vWorld.x * an.z + vWorld.z * an.x, vWorld.y * 1.3) * 0.27).g;
  br = mix(side, top, smoothstep(0.45, 0.8, an.y));
  #endif
  base *= 1.0 + (br - 0.5) * uBrushAmt;

  // stepped key light: three bands, the terminator wobbles with the brush like a painted edge
  float ndl = dot(N, uKeyDir) + (br - 0.5) * 0.22;
  float lit = smoothstep(-0.02, 0.05, ndl) * 0.5 + smoothstep(0.38, 0.46, ndl) * 0.5;
  vec3 hemi = mix(uGround, uSky, N.y * 0.5 + 0.5);
  // the shadow side turns toward the realm's violet instead of going black (warm light, cool shadow)
  vec3 shadowCol = base * (uShade * 2.0 + hemi * 0.6);
  vec3 litCol = base * (uKeyColor + hemi * 0.3);
  vec3 col = mix(shadowCol, litCol, lit);

  // warm point lights (braziers, molten gold, lamps): soft, wrapped
  #if POINTS > 0
  for (int i = 0; i < POINTS; i++) {
    vec4 pp = uPointPos[i];
    vec3 d = pp.xyz - vWorld;
    float dl = length(d);
    float f = clamp(1.0 - dl / max(pp.w, 1e-3), 0.0, 1.0);
    f *= f;
    float nd = clamp(dot(N, d / max(dl, 1e-3)) * 0.6 + 0.4, 0.0, 1.0);
    col += base * uPointCol[i] * (f * nd);
    #ifdef PAINT_GLOSS
    // a painted streak of the lamp on a polished floor
    col += uPointCol[i] * f * pow(max(dot(reflect(-d / max(dl, 1e-3), N), V), 0.0), 14.0) * uGloss;
    #endif
  }
  #endif

  // warm rim on the silhouettes, stronger on the lit side
  float fres = 1.0 - clamp(dot(N, V), 0.0, 1.0);
  col += uRimColor * smoothstep(0.58, 0.86, fres) * uRim * (0.35 + 0.65 * lit);

  #if HALFTONE > 0
  // screen-space halftone in the shadow side: dots grow as the light fades
  float sh = ((1.0 - lit) * 0.8 + 0.12) * uHalftone;
  vec2 g = mat2(0.7071, -0.7071, 0.7071, 0.7071) * (gl_FragCoord.xy / uDot);
  float rad = 0.46 * sqrt(sh);
  float dm = 1.0 - smoothstep(rad - 0.1, rad + 0.1, length(fract(g) - 0.5));
  col = mix(col, col * uShade * 0.8, dm * sh * 0.6);
  #endif

  // ink at grazing angles (the painted dark edge of a form)
  col = mix(col, uInkColor, smoothstep(0.8, 0.97, fres) * uInk * 0.8);
  #ifdef PAINT_EDGES
  // inked block edges: the faces' own uv edges, a constant ~1 px line on screen
  vec2 fw = max(fwidth(vEdge), vec2(1e-5));
  vec2 de = min(vEdge, 1.0 - vEdge) / fw;
  col = mix(col, uInkColor, (1.0 - smoothstep(0.5, 1.7, min(de.x, de.y))) * uEdgeInk);
  #endif
  col += uEmissive;
  #endif

  // the abyss below the floor and the distance haze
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
