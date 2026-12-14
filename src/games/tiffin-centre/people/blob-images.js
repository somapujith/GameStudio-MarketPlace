// CSP-safe textures for GLTFLoader: images embedded in a GLB are decoded with createImageBitmap(Blob) (off the main thread) instead of GLTFLoader's
// default path, which fetch()es a blob: URL through ImageBitmapLoader. The site's CSP (public/_headers: `connect-src 'self' ...`, no blob:) refuses that
// fetch in production and GLTFLoader swallows the error: the mesh then draws untextured (plain white, no normal map). Used by the people library
// (people/library.js) and the cook's real hands (models/hands-real.js).
//
//   const loader = new GLTFLoader(); registerBlobImages(loader);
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
