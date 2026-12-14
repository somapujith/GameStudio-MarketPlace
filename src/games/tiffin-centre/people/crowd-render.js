// three.js side of the street crowd: ONE material (MeshStandardMaterial + the VAT vertex stage), ONE BatchedMesh holding every avatar's lo mesh
// (one multi-draw call for the whole crowd), the instance-data texture and the colour atlas. The material is made and drawn (on a one-triangle
// placeholder) before the reveal, so its program is linked behind the loading screen; the real mesh, made when the bake is done, reuses it: the
// textures it reads are uniform values, the geometry has the same attributes, nothing that keys a program changes.
import {
  BatchedMesh, BufferAttribute, BufferGeometry, CanvasTexture, DataTexture, FloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4,
  MeshStandardMaterial, NearestFilter, Quaternion, RGBAFormat, Sphere, SRGBColorSpace, Vector3,
} from 'three';
import { VAT_BEGIN, VAT_BEGIN_NORMAL, VAT_PARS } from './crowd-vat.js';

export const INST_W = 64; // instance texture width (2 texels an instance)

function dataTex(w, h, data) {
  const t = new DataTexture(data, w, h, RGBAFormat, FloatType);
  t.magFilter = t.minFilter = NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/**
 * The crowd material and its shared uniforms. `maxInstances` sizes the instance texture (one extra slot for the placeholder).
 * -> { material, uniforms, inst: { tex, data }, setVat(texture), setMap(texture), dispose }
 */
export function createCrowdMaterial({ maxInstances = 32 } = {}) {
  const rows = Math.max(1, Math.ceil(((maxInstances + 1) * 2) / INST_W));
  const instData = new Float32Array(INST_W * rows * 4);
  const instTex = dataTex(INST_W, rows, instData);
  const vat0 = dataTex(1, 1, new Float32Array(4));
  const white = new DataTexture(new Uint8Array([200, 190, 180, 255]), 1, 1, RGBAFormat);
  white.colorSpace = SRGBColorSpace;
  white.needsUpdate = true;
  const uniforms = { vatTex: { value: vat0 }, vatInst: { value: instTex } };
  // no alphaTest: a discard in the shader turns off early depth rejection for the whole crowd (the lo avatars have no alpha primitive, and
  // createRig drops any that would come)
  const material = new MeshStandardMaterial({ map: white, roughness: 0.78, metalness: 0 });
  material.name = 'crowd-vat';
  material.onBeforeCompile = (sh) => {
    sh.uniforms.vatTex = uniforms.vatTex;
    sh.uniforms.vatInst = uniforms.vatInst;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VAT_PARS}`)
      .replace('#include <beginnormal_vertex>', VAT_BEGIN_NORMAL)
      .replace('#include <begin_vertex>', VAT_BEGIN);
  };
  material.customProgramCacheKey = () => 'tc-crowd-vat-1';
  let ownVat = null;
  return {
    material,
    uniforms,
    inst: { tex: instTex, data: instData },
    setVat(tex) {
      if (ownVat && ownVat !== tex) ownVat.dispose();
      ownVat = tex;
      uniforms.vatTex.value = tex;
    },
    setMap(tex) {
      material.map = tex;
    },
    dispose() {
      instTex.dispose();
      vat0.dispose();
      white.dispose();
      ownVat?.dispose();
      if (material.map && material.map !== white) material.map.dispose();
      material.dispose();
    },
  };
}

/** A one-triangle stand-in with the crowd's attributes: drawn before the reveal so the program exists, invisible (all its vertices read texel 0). */
export function placeholderGeometry() {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 0.001, 0, 0, 0, 0.001, 0]), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(6), 2));
  g.setAttribute('vatRef', new BufferAttribute(new Float32Array(9), 3));
  g.setIndex(new BufferAttribute(new Uint32Array([0, 1, 2]), 1));
  return g;
}

/** A BatchedMesh of the crowd: perObjectFrustumCulled (each person is a sphere), no sorting (opaque), no shadow-map casting (the street's blob shadows). */
export function createCrowdMesh(material, geometries, maxInstances) {
  let V = 0;
  let I = 0;
  for (const g of geometries) {
    V += g.attributes.position.count;
    I += g.index.count;
  }
  const mesh = new BatchedMesh(Math.max(1, maxInstances), Math.max(3, V), Math.max(3, I), material);
  mesh.name = 'street-crowd';
  mesh.perObjectFrustumCulled = true;
  mesh.sortObjects = false;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  // drawn after the opaque scene: the batch sorts as one object at the origin (~1.5 m from the eye), so it would be drawn FIRST and every
  // person behind the counter, a cart or a parked scooter would be shaded in full and painted over; drawn last, early depth rejects them
  mesh.renderOrder = 1;
  const ids = geometries.map((g) => mesh.addGeometry(g));
  // the batch culls each person by the sphere of its geometry's stored (first-frame) pose: a little margin for the swinging arms
  for (const id of ids) {
    mesh.getBoundingSphereAt?.(id, new Sphere());
    const s = mesh._geometryInfo?.[id]?.boundingSphere;
    if (s && s.radius > 0) s.radius *= 1.2;
  }
  return { mesh, geometryIds: ids };
}

/**
 * One avatar's crowd geometry: rest positions (the first baked frame, so the bounding spheres are right), normals, atlas UVs, and `vatRef` =
 * (vertex index, vertex count, first texel of the avatar's VAT block). `tiles[k]` = [u0, v0, du, dv] for primitive k (null: keep its UVs in tile 0).
 */
export function avatarGeometry(rig, firstFrame, layoutAvatar, tiles) {
  const V = rig.V;
  const pos = new Float32Array(V * 3);
  for (let v = 0; v < V; v++) {
    pos[v * 3] = firstFrame[v * 4];
    pos[v * 3 + 1] = firstFrame[v * 4 + 1];
    pos[v * 3 + 2] = firstFrame[v * 4 + 2];
  }
  const uv = new Float32Array(V * 2);
  rig.prims.forEach((p, k) => {
    const t = tiles[k] || [0, 0, 1, 1];
    for (let v = p.firstVertex; v < p.firstVertex + p.vertexCount; v++) {
      const u = Math.min(1, Math.max(0, rig.uv[v * 2]));
      const w = Math.min(1, Math.max(0, rig.uv[v * 2 + 1]));
      uv[v * 2] = t[0] + u * t[2];
      uv[v * 2 + 1] = t[1] + w * t[3];
    }
  });
  const ref = new Float32Array(V * 3);
  for (let v = 0; v < V; v++) {
    ref[v * 3] = v;
    ref[v * 3 + 1] = V;
    ref[v * 3 + 2] = layoutAvatar.base;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(rig.normal.slice(), 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setAttribute('vatRef', new BufferAttribute(ref, 3));
  g.setIndex(new BufferAttribute(rig.index.slice(), 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  // the arms swing beyond the first frame's pose: a little margin on the culling sphere
  g.boundingSphere.radius *= 1.15;
  return g;
}

/** The VAT data as a texture (RGBA32F, nearest, no mipmaps: read with texelFetch only). */
export function vatTexture(layout, data) {
  return dataTex(layout.width, layout.height, data);
}

/**
 * The colour atlas: square tiles of `tile` px, `cols` a row, each primitive's base-colour image drawn into its tile (async decode with
 * createImageBitmap, off the main thread). Returns { texture, tiles: Map(imageKey -> [u0, v0, du, dv]) }. Browser only.
 */
export async function buildAtlas(images, { tile = 256, cols = 8, anisotropy = 1 } = {}) {
  const n = Math.max(1, images.length);
  const c = Math.min(cols, n);
  const rows = Math.ceil(n / c);
  const W = c * tile;
  const H = rows * tile;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#9a8a7a';
  ctx.fillRect(0, 0, W, H);
  const bitmaps = await Promise.all(
    images.map((im) =>
      im
        ? createImageBitmap(new Blob([im.bytes], { type: im.mimeType }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: tile, resizeHeight: tile, resizeQuality: 'high' }).catch(() => null)
        : null,
    ),
  );
  const tiles = [];
  const inset = 1 / tile; // half-texel guard against the neighbouring tile at the first mips
  bitmaps.forEach((bm, i) => {
    const x = (i % c) * tile;
    const y = Math.floor(i / c) * tile;
    if (bm) {
      ctx.drawImage(bm, x, y, tile, tile);
      bm.close?.();
    }
    tiles.push([(x + inset * tile) / W, (y + inset * tile) / H, (tile - 2 * inset * tile) / W, (tile - 2 * inset * tile) / H]);
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false; // glTF UVs: (0, 0) is the image's top-left, as drawn
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return { texture, tiles, width: W, height: H };
}

// reused per frame
const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);

/** Instance matrix: at (x, y, z), turned `yaw` about Y (0 = facing +Z), uniform scale. */
export function setPersonMatrix(mesh, id, x, y, z, yaw, scale) {
  _q.setFromAxisAngle(_up, yaw);
  _p.set(x, y, z);
  _s.set(scale, scale, scale);
  _m.compose(_p, _q, _s);
  mesh.setMatrixAt(id, _m);
}
