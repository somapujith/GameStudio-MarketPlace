// CSP-safe glTF loading for every game (moved here from tiffin-centre/people/blob-images.js, which re-exports it).
// - Textures: images embedded in a GLB are decoded with createImageBitmap(Blob) (off the main thread) instead of GLTFLoader's default path,
//   which fetch()es a blob: URL through ImageBitmapLoader. The site's CSP (public/_headers: `connect-src 'self' ...`, no blob:) refuses that
//   fetch in production and GLTFLoader swallows the error: the mesh then draws untextured (plain white, no normal map).
// - Meshopt: its decoder is WebAssembly, which the CSP refuses too (no 'wasm-unsafe-eval'). Ship GLBs without EXT_meshopt_compression
//   (scripts/ew/models/unmeshopt.mjs undoes it losslessly); parseGlb imports the decoder only for a file that still uses it.
//
//   const loader = new GLTFLoader(); registerBlobImages(loader);      or      const gltf = await parseGlb(arrayBuffer, baseUrl);
import { Texture } from 'three';

/** GLTFLoader plugin: decode embedded images with createImageBitmap(Blob), keep GLTFLoader's own path otherwise (external URIs, KTX2, no createImageBitmap). */
export class BlobImagePlugin {
  constructor(parser) {
    this.parser = parser;
    this.name = 'TC_blob_images';
    const orig = parser.loadImageSource.bind(parser);
    const cache = parser.sourceCache;
    parser.loadImageSource = (sourceIndex, loader) => {
      const def = parser.json.images?.[sourceIndex];
      if (!def || def.bufferView === undefined || typeof createImageBitmap !== 'function' || loader?.isKTX2Loader) return orig(sourceIndex, loader);
      if (cache[sourceIndex] !== undefined) return cache[sourceIndex].then((t) => t.clone());
      const p = parser.getDependency('bufferView', def.bufferView).then((view) => {
        const blob = new Blob([view], { type: def.mimeType || 'image/png' });
        return createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then((bmp) => {
          const t = new Texture(bmp);
          t.needsUpdate = true;
          t.userData.mimeType = def.mimeType;
          return t;
        });
      });
      cache[sourceIndex] = p;
      return p;
    };
  }
}

/** Register the plugin on a GLTFLoader (returns the loader). */
export const registerBlobImages = (loader) => loader.register((parser) => new BlobImagePlugin(parser));

/** Does a GLB (ArrayBuffer) declare this extension? Reads only its JSON chunk. */
export function glbUses(buf, ext) {
  try {
    const dv = new DataView(buf);
    const len = dv.getUint32(12, true);
    return new TextDecoder().decode(new Uint8Array(buf, 20, len)).includes(`"${ext}"`);
  } catch {
    return false;
  }
}

/** Parse a GLB ArrayBuffer with the CSP-safe texture path (and meshopt only when the file needs it). Resolves the gltf or null; never rejects. */
export async function parseGlb(buf, base = '') {
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const loader = registerBlobImages(new GLTFLoader());
    if (glbUses(buf, 'EXT_meshopt_compression')) {
      const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
      loader.setMeshoptDecoder(MeshoptDecoder);
    }
    return await new Promise((resolve) => loader.parse(buf, base, resolve, () => resolve(null)));
  } catch {
    return null;
  }
}
