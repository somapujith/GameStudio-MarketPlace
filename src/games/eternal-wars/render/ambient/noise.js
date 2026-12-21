// A small tiling value-noise texture for the ambient layers (ambient lead): the river's strokes and the mist sample it instead of hashing
// noise per pixel (cheaper on an integrated GPU). R: 8 noise cells per tile, G: 16, B: 4 (the same smooth value noise as the shaders' vn()).
// Made once, on first use, from code (no file: the hub's CSP allows it either way). The pure part (noiseTile) is tested.
import * as THREE from 'three';

const S = 128;

/** One channel of tiling smooth value noise: `cells` cells across a size x size tile, values 0..255. Pure. */
export function noiseTile(size, cells, seed) {
  const g = new Float32Array(cells * cells);
  let a = (seed * 2654435761) >>> 0 || 1;
  for (let i = 0; i < g.length; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    g[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const out = new Uint8Array(size * size);
  const k = cells / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = x * k;
      const fy = y * k;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      let ux = fx - ix;
      let uy = fy - iy;
      ux = ux * ux * (3 - 2 * ux);
      uy = uy * uy * (3 - 2 * uy);
      const at = (cx, cy) => g[(cy % cells) * cells + (cx % cells)];
      const v0 = at(ix, iy) * (1 - ux) + at(ix + 1, iy) * ux;
      const v1 = at(ix, iy + 1) * (1 - ux) + at(ix + 1, iy + 1) * ux;
      out[y * size + x] = Math.round((v0 * (1 - uy) + v1 * uy) * 255);
    }
  }
  return out;
}

let tex = null;
/** The shared noise texture (RGBA, repeat-wrapped, mipmapped). */
export function noiseTexture() {
  if (tex) return tex;
  const r = noiseTile(S, 8, 11);
  const g = noiseTile(S, 16, 23);
  const b = noiseTile(S, 4, 37);
  const data = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    data[i * 4] = r[i];
    data[i * 4 + 1] = g[i];
    data[i * 4 + 2] = b[i];
    data[i * 4 + 3] = 255;
  }
  tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}
