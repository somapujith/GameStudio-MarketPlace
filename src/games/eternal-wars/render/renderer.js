// The Eternal Wars WebGL renderer (WORLD agent). Draws only: the shared frame governor (platform/gfx, wired in view.js) decides the tier and the
// render scale, and this wrapper carries them out cheaply.
//  - The canvas is made WITHOUT antialiasing, so a tier step never needs a new context.
//  - low: straight to the canvas. medium / high: into an MSAA target (x2 / x4), then one blit to the canvas (linear -> sRGB there).
//  - A governor scale below 1 draws into a SUB-RECTANGLE of a target allocated once (platform/gfx dynamicRes): a scale step reallocates nothing.
//  - The target is half-float where the GPU can render to it (the painted darks band in 8 bits), else 8-bit.
// gfx.render(scene, camera), gfx.setTier(tier), gfx.setScale(s), gfx.resize(w, h), gfx.drawSize (device px actually drawn), gfx.cost, gfx.dispose().
import * as THREE from 'three';
import { createBlit, createDynamicRes } from '@/platform/gfx';
import { needsTarget, pixelRatioFor, tierConfig } from './quality.js';

export class WebglUnsupported extends Error {
  constructor(message = 'WebGL 2 is not available') {
    super(message);
    this.name = 'WebglUnsupported';
  }
}

export function createGfx(canvas, { tier = 'medium' } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false });
  } catch (err) {
    throw new WebglUnsupported(err?.message);
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // the paint shader is its own tone: ACES would wash out the painted palette
  renderer.info.autoReset = false; // the loop resets it once per frame (the blit is part of the frame)
  renderer.setClearColor('#120c1e', 1);

  const ext = renderer.extensions;
  const halfFloat = !!(ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'));
  const maxSamples = renderer.capabilities.maxSamples || 0;
  let cfg = tierConfig(tier);
  let width = 2;
  let height = 2;
  let pr = 1;
  let target = null;
  let targetKey = '';
  let lost = false;
  const dyn = createDynamicRes({ scale: 1, min: 0.5 });
  const blit = createBlit(dyn, { fragment: 'gl_FragColor = linearToOutputTexel(vec4(texture2D(tSrc, dynUv(vUv)).rgb, 1.0));' });
  const drawSize = { w: 2, h: 2 };
  const cost = { calls: 0, triangles: 0, programs: 0, geometries: 0, textures: 0, path: 'direct', samples: 0 };
  const size = new THREE.Vector2();

  const view = () => ({ w: width, h: height, dpr: (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1 });

  function ensureTarget() {
    const samples = Math.min(cfg.msaa || 0, maxSamples);
    renderer.getDrawingBufferSize(size);
    const key = `${size.x}x${size.y}:${samples}`;
    if (target && key === targetKey) return target;
    target?.dispose();
    target = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples,
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    targetKey = key;
    return target;
  }

  function applySize() {
    const want = pixelRatioFor(cfg, view());
    if (want !== pr) {
      pr = want;
      renderer.setPixelRatio(pr);
    }
    renderer.getSize(size);
    if (size.x !== width || size.y !== height) renderer.setSize(width, height, false);
  }

  const onLost = (e) => {
    e.preventDefault();
    lost = true;
  };
  const onRestored = () => {
    lost = false;
    target?.dispose();
    target = null;
    targetKey = '';
  };
  canvas.addEventListener('webglcontextlost', onLost, false);
  canvas.addEventListener('webglcontextrestored', onRestored, false);

  const gfx = {
    renderer,
    caps: { halfFloat, maxSamples, webgl2: !!renderer.capabilities.isWebGL2 },
    get tier() {
      return tier;
    },
    get cfg() {
      return cfg;
    },
    get scale() {
      return dyn.scale;
    },
    get pixelRatio() {
      return pr;
    },
    get lost() {
      return lost;
    },
    /** The size actually drawn this frame, in device pixels (the halftone and the vignette use it). */
    drawSize,
    cost,
    setTier(next) {
      tier = next;
      cfg = tierConfig(next);
      applySize();
    },
    setScale(s) {
      dyn.setScale(s);
      return dyn.scale;
    },
    resize(w, h) {
      width = Math.max(2, Math.floor(w));
      height = Math.max(2, Math.floor(h));
      applySize();
    },
    render(scene, camera) {
      if (lost) return;
      renderer.getDrawingBufferSize(size);
      if (!needsTarget(cfg, dyn.scale)) {
        cost.path = 'direct';
        cost.samples = 0;
        drawSize.w = size.x;
        drawSize.h = size.y;
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
      } else {
        const rt = ensureTarget();
        const used = dyn.apply(rt);
        drawSize.w = used.w;
        drawSize.h = used.h;
        cost.path = 'target';
        cost.samples = rt.samples;
        renderer.setRenderTarget(rt);
        renderer.render(scene, camera);
        blit.render(renderer, rt);
      }
      const info = renderer.info;
      cost.calls = info.render.calls;
      cost.triangles = info.render.triangles;
      cost.programs = info.programs ? info.programs.length : 0;
      cost.geometries = info.memory.geometries;
      cost.textures = info.memory.textures;
    },
    /** Build every program the scene needs now (behind a transition / at load), not when it first appears. */
    warm(scene, camera) {
      // (the program variant depends on where it draws: a target is linear, the canvas sRGB)
      try {
        renderer.setRenderTarget(needsTarget(cfg, dyn.scale) ? ensureTarget() : null);
        renderer.compile(scene, camera);
      } catch (err) {
        console.warn('[eternal-wars] shader warm-up failed', err);
      } finally {
        renderer.setRenderTarget(null);
      }
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', onLost, false);
      canvas.removeEventListener('webglcontextrestored', onRestored, false);
      target?.dispose();
      blit.dispose();
      renderer.dispose();
    },
  };
  return gfx;
}
