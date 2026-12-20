// The painted look (WORLD agent): one shader for every opaque surface of the game, so the whole frame reads as one painting.
// Stepped ("toon") key light with a brushed, wobbly terminator; shadows that turn toward the realm's violet / indigo instead of going black;
// a screen-space halftone dot pattern in the shadow side; a warm rim; an ink darkening at grazing angles; a brushed procedural texture in
// world space; up to POINTS warm point lights (braziers, molten gold, lamps); an abyss fog below the floor and a distance haze; the scene
// exposure (transitions fade it); a soft vignette. No bloom, no glow halo: emissive only adds the colour of what really burns.
// Works on plain, instanced, batched, skinned and morphed meshes (three's own vertex chunks) and with vertex / instance colours.
// Surface options (defines, set by materials.paintRaw):
//   PAINT_FLOOR  the painted tile floor: a 3 x 3 sheet of interchangeable cells laid in world space, every tile a hashed cell of the sheet,
//                mirrored, with its own tone (some tiles worn darker); a bevel shade along the joints. textureGrad keeps the mipmaps seamless.
//   PAINT_ROOM   the room vignette: darker toward the edges of the floor polygon (shared uRoomEdge planes), for everything that lies on the floor.
//   PAINT_ALPHA  the map's alpha is the coverage (decals, medallions); PAINT_ATLAS: per-instance uv rect (attribute aAtlas) + tone (aTone).
//   PAINT_GRADE  a map pulled toward the realm (luma x tint, amount): imported models sit in the palette.
// The point lights fall off in soft-edged bands (uPool.x) and add a little of their own colour (uPool.y): warm pools on dark stone.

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
#ifdef PAINT_ATLAS
attribute vec4 aAtlas;
attribute vec4 aTone;
varying vec4 vTone;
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
  #ifdef PAINT_ATLAS
  vUv = uv * aAtlas.zw + aAtlas.xy;
  vTone = aTone;
  #endif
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
uniform vec4 uPool; // band (0..1), the light's own colour added, gain, unused
#if POINTS > 0
uniform vec4 uPointPos[POINTS];
uniform vec3 uPointCol[POINTS];
#endif
#ifdef PAINT_FLOOR
uniform sampler2D uTiles;
uniform vec4 uTile;      // tile size (m), grid origin x, z, 1 = cells may also mirror top-to-bottom
uniform vec4 uFloorTone; // rgb tint, per-tile variation
#endif
#ifdef PAINT_ROOM
uniform vec4 uRoomEdge[8]; // outward normal x, z, offset (inside: dot(n, p) < offset), 1 = in use
uniform vec4 uRoomFade;    // width (m), strength, contact width (m), contact strength
#endif
#ifdef PAINT_ATLAS
varying vec4 vTone;
#endif
#ifdef PAINT_GRADE
uniform vec4 uGrade; // rgb the map's luma is tinted with, amount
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

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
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
  #ifdef PAINT_HULL
  vec3 col = uInkColor;
  #else
  vec3 base = uColor;
  float alpha = uOpacity;
  #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
  base *= vColor.rgb;
  #endif
  #ifdef PAINT_MAP
  vec4 texel = texture2D(uMap, vUv);
  #ifdef PAINT_GRADE
  float tl = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
  texel.rgb = mix(texel.rgb, tl * uGrade.rgb * 1.6, uGrade.a);
  #endif
  base *= texel.rgb;
  #ifdef PAINT_ALPHA
  alpha *= texel.a;
  #endif
  #ifdef PAINT_ATLAS
  base *= vTone.rgb;
  alpha *= vTone.a;
  #endif
  #ifdef PAINT_ALPHA
  if (alpha < 0.02) discard;
  #endif
  #endif
  #ifdef PAINT_FLOOR
  {
    // the tile under this point, a hashed cell of the sheet (any cell fits next to any other), mirrored by the hash
    vec2 g = (vWorld.xz - uTile.yz) / uTile.x;
    vec2 cell = floor(g);
    vec2 f = g - cell;
    float h1 = hash12(cell + 0.37);
    float h2 = hash12(cell * 1.73 + 11.1);
    float h3 = hash12(cell * 0.71 + 27.9);
    float h4 = hash12(cell * 2.31 + 5.3);
    float k = floor(h1 * 8.999);
    vec2 src = vec2(mod(k, 3.0), floor(k / 3.0));
    f.x = mix(f.x, 1.0 - f.x, step(0.5, h2));
    f.y = mix(f.y, 1.0 - f.y, step(0.5, h3) * uTile.w);
    vec2 duvx = dFdx(g) / 3.0;
    vec2 duvy = dFdy(g) / 3.0;
    vec3 tile = textureGrad(uTiles, (src + clamp(f, 0.002, 0.998)) / 3.0, duvx, duvy).rgb;
    // its own tone: lighter / darker, a few worn darker, a hint of the shade colour on some
    float tone = 1.0 + (h4 - 0.5) * uFloorTone.a - step(0.88, h2 * 0.5 + h4 * 0.5) * 0.14;
    tile *= tone * uFloorTone.rgb;
    // a painted bevel along the joints: the edge that faces the key light catches it, the other falls into shade
    vec2 e = min(f, 1.0 - f);
    float nearJ = 1.0 - smoothstep(0.0, 0.07, min(e.x, e.y));
    vec2 side = vec2(f.x < 0.5 ? -1.0 : 1.0, f.y < 0.5 ? -1.0 : 1.0);
    vec2 en = e.x < e.y ? vec2(side.x, 0.0) : vec2(0.0, side.y);
    float facing = dot(en, normalize(uKeyDir.xz + 1e-4));
    tile *= 1.0 + nearJ * (facing > 0.0 ? 0.18 : -0.38);
    base *= tile;
  }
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
  // low key: the shadow side sinks toward the realm's deep violet (values in the bottom third), the key light is the exception
  vec3 shadowCol = base * (uShade * 1.15 + hemi * 0.32);
  vec3 litCol = base * (uKeyColor + hemi * 0.22);
  vec3 col = mix(shadowCol, litCol, lit);

  // warm point lights (braziers, molten gold, lamps): soft, wrapped
  #if POINTS > 0
  for (int i = 0; i < POINTS; i++) {
    vec4 pp = uPointPos[i];
    vec3 d = pp.xyz - vWorld;
    float dl = length(d);
    float f = clamp(1.0 - dl / max(pp.w, 1e-3), 0.0, 1.0);
    f *= f;
    // painted pools: the falloff in three soft-edged bands, the band edges wobble with the brush
    float fq = max(f * 3.0 + (br - 0.5) * 0.35, 0.0);
    float fb = (floor(fq) + smoothstep(0.82, 1.0, fract(fq))) / 3.0;
    f = mix(f, fb, uPool.x) * step(1e-4, f); // (never negative: outside its reach a light adds nothing)
    float nd = clamp(dot(N, d / max(dl, 1e-3)) * 0.6 + 0.4, 0.0, 1.0);
    col += (base + uPool.y) * uPointCol[i] * (f * nd * uPool.z);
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
  col = mix(col, uInkColor, smoothstep(0.7, 0.93, fres) * uInk);
  #ifdef PAINT_EDGES
  // inked block edges: the faces' own uv edges, a constant ~1 px line on screen
  vec2 fw = max(fwidth(vEdge), vec2(1e-5));
  vec2 de = min(vEdge, 1.0 - vEdge) / fw;
  col = mix(col, uInkColor, (1.0 - smoothstep(0.9, 2.1, min(de.x, de.y))) * uEdgeInk);
  #endif
  col += uEmissive;
  #endif

  #ifdef PAINT_ROOM
  {
    // distance to the nearest edge of the floor polygon: darker toward the walls (a soft fade and a tight contact shadow)
    float ed = 1e4;
    for (int i = 0; i < 8; i++) {
      vec4 pl = uRoomEdge[i];
      ed = min(ed, mix(1e4, pl.z - dot(pl.xy, vWorld.xz), pl.w));
    }
    ed = max(ed, 0.0);
    float fade = (1.0 - smoothstep(0.0, uRoomFade.x, ed)) * uRoomFade.y + (1.0 - smoothstep(0.0, uRoomFade.z, ed)) * uRoomFade.w;
    col *= 1.0 - clamp(fade, 0.0, 0.85);
  }
  #endif

  // the abyss below the floor and the distance haze
  float fogA = smoothstep(uFog.x, uFog.y, -vWorld.y);
  float fogD = smoothstep(uFog.z, uFog.w, camDist);
  col = mix(col, uFogColor, max(fogA, fogD));
  col *= uExposure;
  vec2 q = gl_FragCoord.xy / uResolution - 0.5;
  col *= 1.0 - dot(q, q) * uVignette;
  #ifdef PAINT_HULL
  float alpha = uOpacity;
  #endif
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
