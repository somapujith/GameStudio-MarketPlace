// The painted surfaces of a room (WORLD agent): the tile floor, the ornamental border band and its corner rosettes, inset panels, the mandala
// medallion, the scattered floor decals, molten gold channels and the cliff under a platform. Textures are the painted webp files of
// public/art/eternal-wars/surfaces/ (scripts/ew/surf/process.py), loaded once per page and tier; until a file has arrived its material shows a
// flat placeholder of the right average colour (the programs are the same, so nothing recompiles when it lands).
// Draw calls: floor 1, band 1, rosettes + panels 1, medallion 1, decals 1, cliff 1, gold 1 per channel.
import * as THREE from 'three';
import { bandCorners, bandStrips, cliffSkirt, DECALS, lavaRect, lavaStrip, medallionSpot, panelSpots, scatterDecals, tileGrid } from './layout.js';

const BASE = '/art/eternal-wars/surfaces/';
/** Average colours (process.py prints them): the placeholders while a file loads. */
const AVG = { 'floor-paataala': '#714260', 'floor-hall': '#5b3e4a', cliff: '#5e2d63', 'band-paataala': '#4a2a40', 'band-hall': '#30263a', mandala: '#00000000', decals: '#00000000', ornaments: '#00000000' };

/** Per tier: low-resolution files, how many decals / panels, whether the cliff and medallion are drawn. */
export const SURF = Object.freeze({
  low: { lo: true, decals: 7, panels: 2, rosettes: true },
  medium: { lo: false, decals: 14, panels: 4, rosettes: true },
  high: { lo: false, decals: 20, panels: 4, rosettes: true },
});
export const surfConfig = (tier) => SURF[tier] || SURF.medium;

const cache = new Map(); // url -> { tex, ready }
let loader = null;
function placeholder(hex) {
  const c = new THREE.Color(hex.slice(0, 7));
  const a = hex.length > 7 ? parseInt(hex.slice(7, 9), 16) : 255;
  const t = new THREE.DataTexture(new Uint8Array([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), a]), 1, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
/**
 * A painted surface texture by name ('floor-paataala', 'cliff', ...): { tex (a placeholder until loaded), ready, then(fn) }. `fn(tex)` runs
 * when the real texture is there (at once if it already is). Cached for the page; never disposed (shared by every room).
 */
export function surface(name, lo = false) {
  const url = `${BASE}${name}${lo ? '-lo' : ''}.webp`;
  let e = cache.get(url);
  if (!e) {
    e = { tex: placeholder(AVG[name] || '#808080'), ready: false, waiters: [] };
    e.then = (fn) => (e.ready ? fn(e.tex) : e.waiters.push(fn));
    cache.set(url, e);
    if (typeof document !== 'undefined') {
      // decoded off the main thread where the browser can (an ImageBitmap is uploaded without a decode stall), else the plain loader
      const bitmaps = typeof createImageBitmap === 'function';
      loader = loader || (bitmaps ? new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' }) : new THREE.TextureLoader());
      loader.load(
        url,
        (img) => {
          const t = img.isTexture ? img : new THREE.Texture(img);
          if (!img.isTexture) t.flipY = false; // the bitmap is decoded already flipped
          t.needsUpdate = true;
          t.colorSpace = THREE.SRGBColorSpace;
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = 4;
          t.generateMipmaps = true;
          t.minFilter = THREE.LinearMipmapLinearFilter;
          e.tex = t;
          e.ready = true;
          for (const fn of e.waiters.splice(0)) fn(t);
        },
        undefined,
        () => console.warn('[eternal-wars] surface missing', url),
      );
    }
  }
  return e;
}
/** Start loading every surface a realm uses (call early: the hall preloads Paataala's too). */
export function preloadSurfaces(tier) {
  const lo = surfConfig(tier).lo;
  for (const n of ['floor-hall', 'floor-paataala', 'band-hall', 'band-paataala', 'cliff', 'mandala', 'decals', 'ornaments']) surface(n, lo);
}
/** A material made with a surface's current texture (the placeholder or the painting), then switched to the painting when it arrives. */
function withSurface(name, lo, make, slot = 'uMap') {
  const s = surface(name, lo);
  const m = make(s.tex);
  s.then((t) => {
    if (m.uniforms[slot]) m.uniforms[slot].value = t;
  });
  return m;
}

const geo = (positions, uvs, indices, extra = {}) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  for (const [k, [arr, n]] of Object.entries(extra)) g.setAttribute(k, new THREE.Float32BufferAttribute(arr, n));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
};

/**
 * The painted tile floor over the chamber's polygon (a fan; the tiles are laid in world space by the shader). opts: { realm, size (m per tile),
 * band (m), tint, gloss }. Returns { mesh, material, grid }.
 */
export function tileFloor(ch, materials, tier, { realm = 'paataala', size = 2.2, band = 1, tint = '#ffffff', gloss = 0, variation = 0.2 } = {}) {
  const poly = ch.floor;
  const n = poly.length;
  let cx = 0;
  let cz = 0;
  for (const p of poly) {
    cx += p.x / n;
    cz += p.z / n;
  }
  const pos = [cx, 0, cz];
  for (const p of poly) pos.push(p.x, 0, p.z);
  const idx = [];
  const a = poly[0];
  const b = poly[1];
  const ccw = (a.x - cx) * (b.z - cz) - (a.z - cz) * (b.x - cx) < 0;
  for (let i = 0; i < n; i++) {
    const j = ((i + 1) % n) + 1;
    if (ccw) idx.push(0, i + 1, j);
    else idx.push(0, j, i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  const grid = tileGrid(poly, size, band);
  const lo = surfConfig(tier).lo;
  const material = withSurface(
    realm === 'hall' ? 'floor-hall' : 'floor-paataala',
    lo,
    (tex) => materials.paintRaw({ color: '#ffffff', brush: 0.1, ink: 0, rim: 0, halftone: 0, gloss, room: true, floor: { tiles: tex, size, origin: grid.origin, mirrorY: realm === 'hall', tint, variation } }),
    'uTiles',
  );
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'floor';
  mesh.renderOrder = -2;
  return { mesh, material, grid };
}

/** The ornamental border band along the floor's edges (one mesh, mitred strips). Returns { mesh, material }. */
export function borderBand(ch, materials, tier, { realm = 'paataala', width = 1, repeat = null, y = 0.008, tint = '#ffffff' } = {}) {
  const strips = bandStrips(ch.floor, width);
  const R = repeat || width * 8; // metres per texture width (the texture is 8 : 1)
  const pos = [];
  const uv = [];
  const idx = [];
  for (const s of strips) {
    const k = pos.length / 3;
    pos.push(s.a.x, y, s.a.z, s.b.x, y, s.b.z, s.ib.x, y, s.ib.z, s.ia.x, y, s.ia.z);
    uv.push(s.ua / R, 0, s.ub / R, 0, s.uib / R, 1, s.uia / R, 1);
    // outer a -> b, inner b -> a: face up whichever way the polygon winds
    const cr = (s.b.x - s.a.x) * (s.ib.z - s.a.z) - (s.b.z - s.a.z) * (s.ib.x - s.a.x);
    if (cr < 0) idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    else idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
  }
  const g = geo(pos, uv, idx);
  const material = withSurface(realm === 'hall' ? 'band-hall' : 'band-paataala', surfConfig(tier).lo, (tex) =>
    materials.paintRaw({ color: tint, map: tex, brush: 0.1, ink: 0, rim: 0, halftone: 0.5, room: true }),
  );
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'band';
  mesh.renderOrder = -1;
  return { mesh, material };
}

/** One instanced mesh of flat atlas quads (decals, rosettes, panels). items: [{ x, z, size, rot, cell: [u0, v0, du, dv], tone, alpha, y }]. */
function atlasQuads(items, materials, name, lo, { renderOrder = 1, name: meshName = 'quads' } = {}) {
  if (!items.length) return null;
  const plane = new THREE.PlaneGeometry(1, 1);
  plane.rotateX(-Math.PI / 2);
  const g = new THREE.InstancedBufferGeometry();
  g.index = plane.index;
  g.setAttribute('position', plane.getAttribute('position'));
  g.setAttribute('normal', plane.getAttribute('normal'));
  g.setAttribute('uv', plane.getAttribute('uv'));
  const atlas = new Float32Array(items.length * 4);
  const tone = new Float32Array(items.length * 4);
  items.forEach((it, i) => {
    atlas.set(it.cell, i * 4);
    tone.set([it.tone ?? 1, it.tone ?? 1, it.tone ?? 1, it.alpha ?? 1], i * 4);
  });
  g.setAttribute('aAtlas', new THREE.InstancedBufferAttribute(atlas, 4));
  g.setAttribute('aTone', new THREE.InstancedBufferAttribute(tone, 4));
  const material = withSurface(name, lo, (tex) => materials.paintRaw({ color: '#ffffff', map: tex, alpha: true, atlas: true, transparent: true, brush: 0.08, ink: 0, rim: 0, halftone: 0.5, room: true }));
  material.depthWrite = false;
  const mesh = new THREE.InstancedMesh(g, material, items.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  items.forEach((it, i) => {
    q.setFromAxisAngle(up, it.rot || 0);
    m.compose(new THREE.Vector3(it.x, it.y ?? 0.02, it.z), q, new THREE.Vector3(it.size, 1, it.size));
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.name = meshName;
  mesh.renderOrder = renderOrder;
  mesh.frustumCulled = false;
  plane.dispose();
  return { mesh, material };
}

/**
 * The floor's ornaments: the mandala medallion, inset panels on whole tiles, rosettes on the band's corners and the scattered decals.
 * Returns { meshes: [...], materials: [...], medallion, panels, decals } (the layout, for the caller to keep props off them).
 */
export function floorOrnaments(ch, materials, tier, { grid, realm = 'paataala', band = 1, rnd = Math.random, medallion = {}, decals = true, medTone = 0.7, ornTone = 0.85, decalTone = 0.72 } = {}) {
  const cfg = surfConfig(tier);
  const out = { meshes: [], materials: [], medallion: null, panels: [], decals: [] };
  // the medallion
  const med = medallion === null ? null : medallionSpot(ch, { r: 3, minR: 1.8, inset: band + 0.4, ...medallion });
  if (med) {
    const q = atlasQuads([{ x: med.x, z: med.z, size: med.r * 2, rot: 0, cell: [0, 0, 1, 1], y: 0.012, tone: medTone }], materials, 'mandala', cfg.lo, { renderOrder: 1, name: 'medallion' });
    out.meshes.push(q.mesh);
    out.materials.push(q.material);
    out.medallion = med;
  }
  // rosettes on the band's corners + inset panels (one draw: the ornaments atlas [panel | rosette])
  const orn = [];
  if (cfg.rosettes) for (const c of bandCorners(ch.floor, band, 1.55)) orn.push({ x: c.x, z: c.z, size: c.size, rot: 0, cell: [0.5, 0, 0.5, 1], y: 0.016, tone: ornTone });
  const panels = panelSpots(ch, grid, { count: cfg.panels, band, medallion: med, rnd });
  for (const p of panels) orn.push({ x: p.x, z: p.z, size: p.size * 0.96, rot: 0, cell: [0, 0, 0.5, 1], y: 0.014, tone: ornTone });
  const oq = atlasQuads(orn, materials, 'ornaments', cfg.lo, { renderOrder: 2, name: 'ornaments' });
  if (oq) {
    out.meshes.push(oq.mesh);
    out.materials.push(oq.material);
  }
  out.panels = panels;
  // the decals (atlas 4 x 2; v counts from the bottom of the image)
  if (decals) {
    const list = scatterDecals(ch, { count: cfg.decals, rnd, band, medallion: med, realm, avoid: panels });
    const items = list.map((d) => {
      const col = d.kind % 4;
      const row = Math.floor(d.kind / 4);
      return { x: d.x, z: d.z, size: d.size, rot: d.rot, tone: d.tone * decalTone, alpha: DECALS[d.kind] === 'ink' ? 0.9 : 1, cell: [col / 4, (1 - row) / 2, 0.25, 0.5], y: 0.02 };
    });
    const dq = atlasQuads(items, materials, 'decals', cfg.lo, { renderOrder: 3, name: 'decals' });
    if (dq) {
      out.meshes.push(dq.mesh);
      out.materials.push(dq.material);
    }
    out.decals = list;
  }
  return out;
}

/** A molten gold channel along a polyline (width m, at height y): one mesh with the `bank` attribute. */
export function goldStrip(points, width, y, materials) {
  const s = lavaStrip(points, width, y);
  const g = geo(s.positions, s.uvs, s.indices, { bank: [s.banks, 1] });
  const m = new THREE.Mesh(g, materials.gold());
  m.name = 'gold';
  m.userData.dynamic = true; // it flows
  return m;
}
/** A molten gold pool filling an axis-aligned rect. */
export function goldRect(x0, z0, x1, z1, y, materials) {
  const s = lavaRect(x0, z0, x1, z1, y);
  const g = geo(s.positions, s.uvs, s.indices, { bank: [s.banks, 1] });
  const m = new THREE.Mesh(g, materials.gold());
  m.name = 'gold';
  m.userData.dynamic = true;
  return m;
}

/** The painted cliff under a platform's outline (see layout.cliffSkirt for opts). Returns { mesh, material }. */
export function cliff(poly, materials, tier, opts = {}) {
  const s = cliffSkirt(poly, opts);
  if (!s.indices.length) return null;
  const g = geo(s.positions, s.uvs, s.indices);
  const material = withSurface('cliff', surfConfig(tier).lo, (tex) => materials.paintRaw({ color: opts.tint || '#ffffff', map: tex, brush: 0.2, ink: 0.35, rim: 0.6, halftone: 0.8 }));
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'cliff';
  return { mesh, material };
}
