// Backdrops (WORLD agent): what lies beyond the room. The view is the fixed isometric one (camera.js: orthographic, 30 degrees down, turned
// VIEW_YAW = 45 degrees), so "behind the room" is the FAR DIAGONAL (-x -z), the top of the screen past the two far walls, and "below" shows
// around the room's edges. The scenery is built in a group turned by VIEW_YAW: in that group -z is straight up the screen and +x is screen
// right, whatever the yaw (and the light specs it registers are turned the same way, into world space).
//   Paataala: the depths under the floating chambers (tiers of ruined temples sinking into violet haze, rivers of molten gold far below) and
//             gem crystals hanging on chains beside and behind the room (never on the near side: they would hang across the floor).
//   hall:     the dark floor of the hall running on under the haze, and the far rows of pillars and lamps.
// If the lead's painted backdrops exist (public/art/eternal-wars/backdrops/{hall,paataala}.webp) they hang as a screen-facing plane far behind
// and below the room (its upper part shows above the far walls) and drift at half the camera's pan (update(look)) so it reads as far away.
// The dust motes stay in world space over the room.
import * as THREE from 'three';
import { VIEW_PITCH, VIEW_YAW } from '../../game/config.js';
import { prng } from '../textures.js';
import { createBuilder, kitShapes, pillar, STONE } from '../arena/kit.js';
import { createFlames } from '../arena/common.js';
import { createDust } from './dust.js';

const BACKDROP_URL = (realm) => `/art/eternal-wars/backdrops/${realm}.webp`;

/** Where the painting hangs in the turned group (m): far up-screen and low, tipped to face the camera. Width in m (height keeps its aspect). */
export const PAINTED = Object.freeze({
  hall: Object.freeze({ x: 0, y: -10, z: -32, width: 80 }),
  paataala: Object.freeze({ x: 0, y: -10, z: -32, width: 80 }),
  parallax: 0.5, // 0 = fixed in the world, 1 = fixed on the screen
});

/** Where the hall's dark outer floor ends, up the screen (turned group z, m). */
const HALL_FLOOR_END = -22;

/** The backdrop draws first: the depths at SKY_ORDER, the painting over them at SKY_ORDER + 1, then everything else (renderOrder >= -1). */
export const SKY_ORDER = -1000;

/** A point of the turned (backdrop) group -> world: rotation about +y by `yaw` (three.js convention). */
export function turnToWorld(x, z, yaw = VIEW_YAW, out = { x: 0, z: 0 }) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = x * c + z * s;
  out.z = -x * s + z * c;
  return out;
}
const probed = new Map();
/**
 * Does the painted backdrop exist? A HEAD request (the hub's SPA fallback answers unknown paths with the page itself, 200 text/html, so the
 * content type decides; nothing is logged). Cached per realm; resolves false offline.
 */
export function probeBackdrop(realm, fetchFn = typeof fetch === 'function' ? fetch : null) {
  if (probed.has(realm)) return probed.get(realm);
  const p = !fetchFn
    ? Promise.resolve(false)
    : fetchFn(BACKDROP_URL(realm), { method: 'HEAD' })
        .then((r) => !!r && r.ok && /^image\//.test(r.headers?.get?.('content-type') || ''))
        .catch(() => false);
  probed.set(realm, p);
  return p;
}

const BACK_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const BACK_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uTint;
uniform float uHaze;
uniform float uExposure;
uniform vec3 uFogColor;
uniform vec2 uFade; // (bottom, sides): the share of the height / width over which the edges fade out (0 = a hard edge)
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vec3 c = texture2D(uMap, vUv).rgb * uTint;
  c = mix(c, uFogColor, uHaze);
  float a = 1.0;
  if (uFade.x > 0.0) a *= smoothstep(0.0, uFade.x, vUv.y);
  if (uFade.y > 0.0) a *= smoothstep(0.0, uFade.y, vUv.x) * smoothstep(1.0, 1.0 - uFade.y, vUv.x);
  gl_FragColor = vec4(c * uExposure, a);
  #include <colorspace_fragment>
}
`;
/**
 * An unlit textured plane material for the far scenery (shares the scene exposure and fog colour). `sky: true` makes it a backdrop layer:
 * drawn early in the opaque pass (give the mesh a low renderOrder), no depth test or write, edges faded by `fade` [bottom, sides] and
 * blended over what is already there (the depths), so every piece of geometry draws over it.
 */
function backMaterial(materials, map, { tint = '#ffffff', haze = 0.3, sky = false, fade = [0, 0] } = {}) {
  const mat = new THREE.ShaderMaterial({
    name: sky ? 'ew-backdrop-sky' : 'ew-backdrop',
    uniforms: {
      uMap: { value: map },
      uTint: { value: new THREE.Color(tint) },
      uHaze: { value: haze },
      uFade: { value: new THREE.Vector2(fade[0], fade[1]) },
      uExposure: materials.shared.uExposure,
      uFogColor: materials.shared.uFogColor,
    },
    vertexShader: BACK_VERT,
    fragmentShader: BACK_FRAG,
    depthWrite: !sky,
    depthTest: !sky,
  });
  if (sky) {
    // blended, but kept in the OPAQUE list (transparent objects draw after the room, which would put the painting over it)
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.SrcAlphaFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  }
  return mat;
}

const canvas = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

/** The depths seen from above: violet haze, rivers of gold, faint terraces. */
function depthsTexture(size = 512) {
  const c = canvas(size, size);
  const g = c.getContext('2d');
  const r = prng(41);
  const grd = g.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size * 0.7);
  grd.addColorStop(0, '#3a2350');
  grd.addColorStop(1, '#120a20');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  // terraces: dim stepped blocks
  for (let i = 0; i < 140; i++) {
    g.fillStyle = `rgba(${90 + r() * 50},${60 + r() * 30},${110 + r() * 40},${0.08 + r() * 0.12})`;
    const w = 8 + r() * 40;
    g.fillRect(r() * size, r() * size, w, w * (0.4 + r() * 0.6));
  }
  // rivers of molten gold winding through
  for (let k = 0; k < 5; k++) {
    let x = r() * size;
    let y = 0;
    g.strokeStyle = `rgba(255,${150 + r() * 60},60,0.85)`;
    g.lineWidth = 2 + r() * 4;
    g.beginPath();
    g.moveTo(x, y);
    while (y < size) {
      x += (r() - 0.5) * 40;
      y += 10 + r() * 20;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createBackdrop(realm, { materials, cfg }) {
  // the light sources of the backdrop: the view adds them to the light rig after every chamber change (the rig is cleared then); they are
  // placed in the turned group's space and turned into world space here
  const lightSpecs = [];
  const lights = {
    add(spec) {
      const w = turnToWorld(spec.x || 0, spec.z || 0);
      const out = { ...spec, x: w.x, z: w.z };
      lightSpecs.push(out);
      return out;
    },
  };
  const group = new THREE.Group(); // world space
  group.name = `backdrop:${realm}`;
  const turned = new THREE.Group(); // turned with the view: -z = up the screen
  turned.name = 'backdrop-turned';
  turned.rotation.y = VIEW_YAW;
  group.add(turned);
  const owned = [];
  const textures = [];
  let painted = null;
  let disposed = false;
  const rnd = prng(realm === 'hall' ? 11 : 29);
  const spot = realm === 'hall' ? PAINTED.hall : PAINTED.paataala;
  const sp = Math.sin(VIEW_PITCH);
  const cp = Math.cos(VIEW_PITCH);
  let lookU = 0;
  let lookV = 0;
  const placePainting = () => {
    if (!painted) return;
    // drift with the camera: along screen right (+x) and screen up ((0, cos, -sin) in the turned group); a floor pan of dv moves the view
    // dv * sin(pitch) up the screen
    const k = PAINTED.parallax;
    const up = lookV * sp * k;
    painted.position.set(spot.x + lookU * k, spot.y + up * cp, spot.z - up * sp);
  };

  if (realm === 'hall') buildHallBackdrop(turned, { materials, cfg, rnd, owned });
  else buildPaataalaBackdrop(turned, { materials, cfg, rnd, owned, textures, lights });
  // motes drifting up through the light: embers in Paataala, warm dust in the hall (none on low)
  const dust = createDust(materials, { count: cfg.dust, color: realm === 'hall' ? '#ffd9a0' : '#ff9a5a', rect: realm === 'hall' ? { x0: -15, z0: -12, x1: 15, z1: 11 } : { x0: -13, z0: -10, x1: 13, z1: 10 } });
  if (dust) {
    group.add(dust);
    owned.push(dust.userData.ownMaterial);
  }

  // the lead's painting, if there is one: hung far behind the far walls and low, facing the camera (rotation.x = -pitch in the turned group)
  probeBackdrop(realm === 'hall' ? 'hall' : 'paataala').then((ok) => {
    if (!ok || disposed) return;
    new THREE.TextureLoader().load(BACKDROP_URL(realm === 'hall' ? 'hall' : 'paataala'), (tex) => {
      if (disposed) return tex.dispose();
      tex.colorSpace = THREE.SRGBColorSpace;
      textures.push(tex);
      // dimmed and hazed so it recedes behind the room (the reference keeps everything beyond the floor dark; a bright painting pulls the eye)
      const mat = backMaterial(materials, tex, { tint: '#9890b4', haze: 0.34, sky: true, fade: [0.45, 0.12] });
      owned.push(mat);
      // keep the painting's own proportions (the backdrops are wide panoramas, not 16:9)
      const aspect = tex.image?.width && tex.image?.height ? tex.image.width / tex.image.height : 16 / 9;
      painted = new THREE.Mesh(new THREE.PlaneGeometry(spot.width, spot.width / aspect), mat);
      painted.rotation.x = -VIEW_PITCH;
      painted.name = 'painted-backdrop';
      painted.renderOrder = SKY_ORDER + 1; // after the depths, before everything else (the arena floor is -1); no depth test or write
      placePainting();
      turned.add(painted);
    });
  });

  return {
    group,
    realm,
    lights: lightSpecs,
    /** Per frame: the camera's look point in view space { u, v } (camera.js toView) for the painting's parallax. */
    update(look) {
      if (!look) return;
      lookU = look.u || 0;
      lookV = look.v || 0;
      placePainting();
    },
    dispose() {
      disposed = true;
      group.traverse((o) => o.geometry && !o.userData.sharedGeometry && o.geometry.dispose());
      for (const m of owned) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

function buildPaataalaBackdrop(group, { materials, cfg, rnd, owned, textures, lights }) {
  const S = kitShapes();
  // 1. the depths far below
  const depthTex = depthsTexture(cfg.backdrop >= 2 ? 1024 : 512);
  textures.push(depthTex);
  const depthMat = backMaterial(materials, depthTex, { haze: 0.25 });
  owned.push(depthMat);
  const depths = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), depthMat);
  depths.rotation.x = -Math.PI / 2;
  depths.position.y = -16;
  depths.name = 'depths';
  depths.renderOrder = SKY_ORDER; // the painting is laid over it, then everything else draws on top
  group.add(depths);
  // 2. ruined temples sinking into the haze around the platform (the abyss fog dims them with depth)
  const ruins = createBuilder(rnd);
  const pal = STONE.paataala;
  const n = cfg.backdrop >= 3 ? 70 : cfg.backdrop >= 2 ? 48 : 30;
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 19 + rnd() * 30;
    const x = Math.cos(a) * d * 1.25;
    const z = Math.sin(a) * d;
    if (z > 10 && Math.abs(x) < 18) continue; // not right under the camera
    if (z < -12) continue; // not up the screen behind the room: the painting is there (a tower standing on the hidden depths would float)
    const top = -2.5 - rnd() * 7;
    const w = 2 + rnd() * 5;
    const h = top + 16;
    ruins.add(S.box, { x, y: top - h / 2, z, sx: w, sy: h, sz: w * (0.6 + rnd() * 0.6), ry: rnd() * 0.3, color: rnd() < 0.5 ? pal.a : pal.b, ao: false });
    if (rnd() < 0.55) ruins.add(S.cone4, { x, y: top + w * 0.45, z, sx: w * 0.85, sy: w * 0.9, sz: w * 0.85, ry: Math.PI / 4, color: pal.c, ao: false }); // a shikhara
    else if (rnd() < 0.5) for (const k of [-1, 1]) ruins.add(S.cyl8, { x: x + k * w * 0.35, y: top + 1.2, z, sx: 0.5, sy: 2.4, sz: 0.5, color: pal.c, ao: false });
  }
  group.add(new THREE.Mesh(ruins.build(), materials.paint({ color: '#ffffff', vertexColors: true, ink: 0.4, brush: 0.5, rim: 0.8, halftone: 0.6 })));

  // 3. gem crystals hanging on chains around the room (teal, violet, rose) and their coloured light
  const gems = createBuilder(rnd);
  const chains = createBuilder(rnd);
  // in the turned group (-z up the screen): beside and behind the room only; a gem on the near side would hang across the floor
  const spots = [[-15, -12], [15, -12], [-19, -3], [19, -2], [-21, -9], [21, -8], [0, -19], [-8, -17], [9, -17]];
  const cols = ['#3fe0c8', '#b060ff', '#ff4f9a', '#4fd8ff'];
  spots.forEach(([x, z], i) => {
    const col = cols[i % cols.length];
    const y = 5 + rnd() * 3;
    const s = 0.9 + rnd() * 0.6;
    gems.add(S.gem, { x, y, z, sx: s * 0.75, sy: s * 1.9, sz: s * 0.75, ry: rnd(), color: col, ao: false, jitter: 0.1 });
    gems.add(S.gem, { x: x + 0.5, y: y - 0.4, z: z + 0.2, sx: s * 0.35, sy: s * 0.8, sz: s * 0.35, ry: rnd(), rz: 0.4, color: col, ao: false });
    chains.add(S.cyl6, { x, y: y + s + 9, z, sx: 0.07, sy: 18, sz: 0.07, color: '#3a2a32', ao: false });
    chains.add(S.kalasha, { x, y: y + s * 0.85, z, s: 0.5, color: pal.trim, ao: false });
    if (i < 6) lights.add({ x, y: y - 1, z, r: 9, color: col, intensity: 0.55, flicker: 0.05 });
  });
  group.add(new THREE.Mesh(gems.build(), materials.paint({ color: '#ffffff', vertexColors: true, emissive: '#3a2a50', rim: 2.0, ink: 0, brush: 0.1, halftone: 0.2 })));
  group.add(new THREE.Mesh(chains.build(), materials.paint({ color: '#ffffff', vertexColors: true, ink: 0.2, rim: 0.5 })));

  // (no cavern ceiling: the fixed view never looks up, and from outside its near gems would float over the room)
  // a few flames far below in the ruins (fires of the city)
  const flames = createFlames(materials);
  for (let i = 0; i < 12; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 22 + rnd() * 18;
    flames.add(Math.cos(a) * d * 1.2, -3 - rnd() * 4, Math.sin(a) * d, 0.6);
  }
  const fl = flames.build();
  if (fl) group.add(fl);
}

function buildHallBackdrop(group, { materials, cfg, rnd }) {
  // the hall goes on into the dark: a farther ring of giant pillars (beyond the arena's own colonnades) and a floor
  const b = createBuilder(rnd);
  const S = kitShapes();
  // (in the turned group: -z is up the screen) the floor runs on to HALL_FLOOR_END past the room's far corner (z -14.8), then the painting
  // (endless colonnades) takes over above the far walls; the farther pillars stand only beside the room, never across the painting
  const end = HALL_FLOOR_END;
  b.add(S.box, { y: -0.7, z: (end + 50) / 2, sx: 160, sy: 0.6, sz: 50 - end, color: '#120e18', ao: false });
  const n = cfg.backdrop >= 2 ? 22 : 12;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const a = Math.PI * (1.05 + t * 0.9);
    const x = Math.cos(a) * 34;
    const z = Math.sin(a) * 26 - 6;
    if (z < end + 2) continue;
    pillar(b, x, z, { h: 16, r: 1.2, pal: STONE.hall, rnd, y: -0.4 });
  }
  group.add(new THREE.Mesh(b.build(), materials.paint({ color: '#ffffff', vertexColors: true, ink: 0.4, brush: 0.4, rim: 0.7 })));
}
