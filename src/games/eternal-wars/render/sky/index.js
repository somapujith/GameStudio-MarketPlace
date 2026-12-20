// Backdrops (WORLD agent): what lies beyond the room. The camera looks down at 52 degrees, so "beyond" is mostly BELOW and at the top of the
// screen past the far wall:
//   Paataala: the depths under the floating chambers (tiers of ruined temples sinking into violet haze, rivers of molten gold far below),
//             gem crystals hanging on chains around the room, and high above (seen only when the camera rises out of it in the descent) the
//             cavern ceiling studded with gems.
//   hall:     the dark floor of the hall running on under the haze, and the far rows of pillars and lamps.
// If the lead's painted backdrops exist (public/art/eternal-wars/backdrops/{hall,paataala}.webp) they are hung as the far plane.
import * as THREE from 'three';
import { prng } from '../textures.js';
import { createBuilder, kitShapes, pillar, STONE } from '../arena/kit.js';
import { createFlames } from '../arena/common.js';
import { createDust } from './dust.js';

const BACKDROP_URL = (realm) => `/art/eternal-wars/backdrops/${realm}.webp`;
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
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vec3 c = texture2D(uMap, vUv).rgb * uTint;
  c = mix(c, uFogColor, uHaze);
  gl_FragColor = vec4(c * uExposure, 1.0);
  #include <colorspace_fragment>
}
`;
/** An unlit textured plane material for the far scenery (shares the scene exposure and fog colour). */
function backMaterial(materials, map, { tint = '#ffffff', haze = 0.3 } = {}) {
  return new THREE.ShaderMaterial({
    name: 'ew-backdrop',
    uniforms: { uMap: { value: map }, uTint: { value: new THREE.Color(tint) }, uHaze: { value: haze }, uExposure: materials.shared.uExposure, uFogColor: materials.shared.uFogColor },
    vertexShader: BACK_VERT,
    fragmentShader: BACK_FRAG,
    depthWrite: true,
  });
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
  // the light sources of the backdrop: the view adds them to the light rig after every chamber change (the rig is cleared then)
  const lightSpecs = [];
  const lights = { add: (spec) => (lightSpecs.push(spec), spec) };
  const group = new THREE.Group();
  group.name = `backdrop:${realm}`;
  const owned = [];
  const textures = [];
  let painted = null;
  let disposed = false;
  const rnd = prng(realm === 'hall' ? 11 : 29);

  if (realm === 'hall') buildHallBackdrop(group, { materials, cfg, rnd, owned });
  else buildPaataalaBackdrop(group, { materials, cfg, rnd, owned, textures, lights });
  // motes drifting up through the light: embers in Paataala, warm dust in the hall (none on low)
  const dust = createDust(materials, { count: cfg.dust, color: realm === 'hall' ? '#ffd9a0' : '#ff9a5a', rect: realm === 'hall' ? { x0: -15, z0: -12, x1: 15, z1: 11 } : { x0: -13, z0: -10, x1: 13, z1: 10 } });
  if (dust) {
    group.add(dust);
    owned.push(dust.userData.ownMaterial);
  }

  // the lead's painting, if there is one: hung far behind the far wall, tipped back toward the camera
  probeBackdrop(realm === 'hall' ? 'hall' : 'paataala').then((ok) => {
    if (!ok || disposed) return;
    new THREE.TextureLoader().load(BACKDROP_URL(realm === 'hall' ? 'hall' : 'paataala'), (tex) => {
      if (disposed) return tex.dispose();
      tex.colorSpace = THREE.SRGBColorSpace;
      textures.push(tex);
      const mat = backMaterial(materials, tex, { haze: 0.18 });
      owned.push(mat);
      // keep the painting's own proportions (the backdrops are wide panoramas, not 16:9)
      const aspect = tex.image?.width && tex.image?.height ? tex.image.width / tex.image.height : 16 / 9;
      painted = new THREE.Mesh(new THREE.PlaneGeometry(96, 96 / aspect), mat);
      painted.position.set(0, -4, -42);
      painted.rotation.x = -0.45;
      painted.name = 'painted-backdrop';
      group.add(painted);
    });
  });

  return {
    group,
    realm,
    lights: lightSpecs,
    update() {},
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
  const spots = [[-15, -12], [15, -12], [-17, 0], [17, 1], [-14, 10], [14, 11], [0, -17], [-8, -16], [9, -16]];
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

  // 4. the cavern ceiling high above: rock and gem clusters (only the descent's rising camera sees it)
  const ceil = createBuilder(rnd);
  // a dome: the cap of a sphere (radius R, centre yc) whose rim hangs at ~18 m and whose crown is at ~40 m; seen from inside (winding reversed)
  const R = 30;
  const yc = 10;
  const rock = new THREE.SphereGeometry(R, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.42);
  const ix = rock.index.array;
  for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
  const nr = rock.attributes.normal.array;
  for (let i = 0; i < nr.length; i++) nr[i] = -nr[i];
  ceil.add(rock, { y: yc, z: -4, color: '#2a1838', ao: false });
  rock.dispose();
  for (let i = 0; i < cfg.gems; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * R * 0.92;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d - 4;
    const y = yc + Math.sqrt(Math.max(0, R * R - d * d)) - 0.3;
    const col = cols[Math.floor(rnd() * cols.length)];
    const s = 0.8 + rnd() * 1.6;
    ceil.add(S.gem, { x, y: y - s * 0.6, z, sx: s * 0.6, sy: s * 1.7, sz: s * 0.6, rx: (rnd() - 0.5) * 0.6, rz: (rnd() - 0.5) * 0.6, color: col, ao: false });
    // stalactites between
    if (rnd() < 0.6) ceil.add(S.cone8, { x: x + 2, y: y - 2.5, z: z + 1, sx: 1.2, sy: 5, sz: 1.2, rx: Math.PI, color: '#3a2448', ao: false });
  }
  const ceiling = new THREE.Mesh(ceil.build(), materials.paint({ color: '#ffffff', vertexColors: true, emissive: '#2a1a40', rim: 1.4, ink: 0.3, brush: 0.4 }));
  ceiling.name = 'cavern-ceiling';
  group.add(ceiling);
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
  b.add(S.box, { y: -0.7, z: -10, sx: 160, sy: 0.6, sz: 120, color: '#120e18', ao: false });
  const n = cfg.backdrop >= 2 ? 22 : 12;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const a = Math.PI * (1.05 + t * 0.9);
    const x = Math.cos(a) * 34;
    const z = Math.sin(a) * 26 - 6;
    pillar(b, x, z, { h: 16, r: 1.2, pal: STONE.hall, rnd, y: -0.4 });
  }
  group.add(new THREE.Mesh(b.build(), materials.paint({ color: '#ffffff', vertexColors: true, ink: 0.4, brush: 0.4, rim: 0.7 })));
}
