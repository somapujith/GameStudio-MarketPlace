// WebGL renderer for the street stall: sRGB output, physically based lights, a procedural sky (sky.js) that doubles as image-based light, and a
// post pipeline (post.js) on medium and high: bloom, depth of field and occlusion (high), filmic tone map, daypart grade, FXAA / MSAA, grain and
// vignette.
//
// This file only DRAWS. What decides the resolution and the tier at run time is the shared frame governor (src/platform/gfx/governor.js), wired in index.js
// through createAdaptiveQuality + createLoop; it talks to this wrapper through two calls:
//   * `setScale(s)`: the render scale. On the tiers with a post pipeline it is free: every target is allocated once at its full size and the scene and the passes
//     render into the `s x s` sub-rect of them (post.js, gfx dynamicRes.js), so a step is a viewport and a few uniforms, never a setSize, never a recompile. The
//     direct tiers (min / lite / low) never re-size the canvas either (docs/people/floor-hitch.md: a re-size of the drawing buffer held the frame that followed
//     for 180 to 450 ms on the dev laptop's iGPU, every step): below scale 1 the scene is drawn into the bottom-left sub-rect of the canvas, copied into a
//     texture (one copyTexSubImage2D of the sub-rect) and stretched over the whole canvas by one quad (createUpscaler); at scale 1 it draws straight to the
//     canvas as before. The quad's program is linked with the scene's and the path is drawn once behind the loading screen (the first render of a direct tier);
//   * `setQuality(tier, reason, scale)`: a tier change (rebuilds the pipeline; the caller hides the shader compiles behind a held frame, see index.js).
// Point sprites are sized in pixels: with a dynamic scale every PointsMaterial size (and the steam shader's pixel factor) is multiplied by the scale so a halo keeps
// the same size on screen whatever the render resolution.
// A lost WebGL context pauses rendering and is rebuilt on restore; a context that cannot be created at all throws an error tagged `code: 'webgl'` (TiffinGame shows
// the "WebGL" status screen). The whole thing disposes cleanly.
import {
  AgXToneMapping, BufferGeometry, Float32BufferAttribute, FramebufferTexture, GLSL3, LinearFilter, Mesh, NoToneMapping, OrthographicCamera, PCFShadowMap,
  PerspectiveCamera, RawShaderMaterial, RGBFormat, Scene, SRGBColorSpace, Vector2, Vector4, WebGLRenderer,
} from 'three';
import { createDynamicRes } from '../../../platform/gfx/dynamicRes.js';
import { probeBrowser } from './capabilities.js';
import { QUALITY, applyDeviceTweaks, shadowEveryFor, tierIndex } from './quality.js';
import { createSky } from './sky.js';
import { createPost } from './post.js';
import { programSort, skipDarkLights } from './gfx-tweaks.js';

// the applier (light-apply.js) is built from the bare WebGLRenderer, so it finds the sky and the post pipeline through this registry
const registry = new WeakMap();
export const attachmentsOf = (renderer) => registry.get(renderer) || null;

/** A WebGL2 context could not be created (blocked, out of contexts, no GPU, WebGL disabled). */
export class WebglUnavailableError extends Error {
  constructor(message, cause) {
    super(message || 'WebGL is not available');
    this.name = 'WebglUnavailableError';
    this.code = 'webgl';
    if (cause) this.cause = cause;
  }
}

/** new WebGLRenderer with one retry on a plainer context request (some drivers refuse high-performance / antialias requests). */
function makeRenderer(canvas, q) {
  let statusMessage = '';
  const onFail = (e) => {
    statusMessage = e?.statusMessage || statusMessage;
  };
  canvas.addEventListener?.('webglcontextcreationfailed', onFail, false);
  try {
    const cfg = QUALITY[q];
    const attempts = [
      { canvas, antialias: !!cfg.nativeAA, powerPreference: q === 'lite' || q === 'min' ? 'default' : 'high-performance', alpha: false, stencil: false },
      { canvas, antialias: false, powerPreference: 'default', alpha: false, stencil: false, depth: true },
    ];
    let last = null;
    for (const attrs of attempts) {
      try {
        return new WebGLRenderer(attrs);
      } catch (err) {
        last = err;
      }
    }
    throw new WebglUnavailableError(statusMessage || last?.message || 'Error creating WebGL context.', last);
  } finally {
    canvas.removeEventListener?.('webglcontextcreationfailed', onFail, false);
  }
}

/**
 * The point-sprite sizes at a render scale: every PointsMaterial (the glow halos, the dust, the rain) keeps `userData.tcBaseSize`, the size it was made with, and is
 * set to `base * scale`. Idempotent and allocation-free once the materials are known; returns how many it touched. `scene.traverse` is the whole scan.
 */
export function applyPointScale(root, scale) {
  let n = 0;
  root.traverse((o) => {
    if (!o.isPoints) return;
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of ms) {
      if (!m || !m.isPointsMaterial) continue;
      if (m.userData.tcBaseSize === undefined) m.userData.tcBaseSize = m.size;
      const want = m.userData.tcBaseSize * scale;
      if (Math.abs(m.size - want) > 1e-9) {
        m.size = want;
        n++;
      }
    }
  });
  return n;
}

const UPSCALE_VERT = `precision highp float;
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
// the copied pixels are already tone-mapped and display-encoded (the scene drew them into the canvas): a raw shader passes them through untouched
const UPSCALE_FRAG = `precision highp float;
uniform sampler2D map;
uniform vec2 uvScale;
uniform vec2 uvMax;
in vec2 vUv;
out vec4 outColor;
void main() {
  outColor = vec4(texture(map, min(vUv * uvScale, uvMax)).rgb, 1.0);
}`;

/**
 * The direct tiers' dynamic resolution without a canvas re-size: `present(subW, subH)` copies the bottom-left subW x subH pixels of the canvas (where the
 * scene was just drawn) into a texture the size of the drawing buffer and stretches them over the whole canvas with one triangle (bilinear). One program
 * (RawShaderMaterial: no light, fog or colour-space variants), one texture (RGB8, made at the drawing buffer's size, re-made only when that changes).
 * `compile(rawCompile)` links the program with the scene's (behind the loading screen). The renderer's state cache stays coherent (state.bindTexture).
 */
export function createUpscaler(renderer) {
  const gl = renderer.getContext();
  const geo = new BufferGeometry();
  // (three components: the renderer's sort reads the bounding sphere of every drawn geometry; a 2D position made it NaN and logged an error)
  geo.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geo.computeBoundingSphere();
  const mat = new RawShaderMaterial({
    name: 'tc-upscale',
    glslVersion: GLSL3,
    vertexShader: UPSCALE_VERT,
    fragmentShader: UPSCALE_FRAG,
    uniforms: { map: { value: null }, uvScale: { value: new Vector2(1, 1) }, uvMax: { value: new Vector2(1, 1) } },
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = 'tc-upscale';
  const scene = new Scene();
  scene.add(mesh);
  scene.matrixWorldAutoUpdate = false;
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let tex = null;
  const ensure = (w, h) => {
    if (tex && tex.image.width === w && tex.image.height === h && renderer.properties.get(tex).__webglTexture) return;
    if (!tex || tex.image.width !== w || tex.image.height !== h) {
      tex?.dispose();
      tex = new FramebufferTexture(w, h);
      tex.format = RGBFormat; // the canvas has no alpha: an RGB copy target is valid whatever the drawing buffer's own format
      // three r187 maps RGB + unsigned byte to the UNSIZED `RGB`, which texStorage2D refuses: the target got no storage, every copy into it failed
      // (INVALID_VALUE) and the quad stretched black over the canvas. The sized format is named explicitly.
      tex.internalFormat = 'RGB8';
      tex.minFilter = LinearFilter;
      tex.magFilter = LinearFilter;
      tex.generateMipmaps = false;
      mat.uniforms.map.value = tex;
    }
    renderer.initTexture(tex); // (also after a context restore: the renderer forgot every texture)
  };
  return {
    scene,
    camera,
    material: mat,
    /** Links the program now (rawCompile: the renderer's own compile, no target bound). */
    compile(compileFn) {
      try {
        (compileFn || renderer.compile.bind(renderer))(scene, camera);
      } catch {
        /* linked on its first draw */
      }
    },
    /** The scene is in the bottom-left subW x subH pixels of a bufW x bufH canvas: stretch it over the canvas (the viewport is the full canvas again after). */
    present(subW, subH, bufW, bufH, cssW, cssH) {
      ensure(bufW, bufH);
      const st = renderer.state;
      st.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      st.bindTexture(gl.TEXTURE_2D, renderer.properties.get(tex).__webglTexture, gl.TEXTURE0);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, subW, subH);
      st.unbindTexture();
      mat.uniforms.uvScale.value.set(subW / bufW, subH / bufH);
      mat.uniforms.uvMax.value.set((subW - 0.5) / bufW, (subH - 0.5) / bufH);
      renderer.setViewport(0, 0, cssW, cssH);
      const ac = renderer.autoClear;
      renderer.autoClear = false;
      try {
        renderer.render(scene, camera);
      } finally {
        renderer.autoClear = ac;
      }
    },
    /** The copy target's size (0 x 0 before the first present). */
    get size() { return tex ? { w: tex.image.width, h: tex.image.height } : { w: 0, h: 0 }; },
    dispose() {
      tex?.dispose();
      tex = null;
      geo.dispose();
      mat.dispose();
    },
  };
}

export function createRenderer(canvas, { quality = 'medium', onQuality, onScale, onContextLost, onContextRestored } = {}) {
  let undoTweaks = () => {};
  try {
    undoTweaks = applyDeviceTweaks(probeBrowser()); // forced 'high' on an integrated GPU: FXAA instead of 4x MSAA (see quality.js deviceTweaks)
  } catch {
    /* no probe: the table stays as designed */
  }
  const releaseLightSkip = skipDarkLights(); // before the first program compiles: a dark point light costs a distance test, not a PBR evaluation
  let renderer;
  try {
    renderer = makeRenderer(canvas, quality);
  } catch (err) {
    releaseLightSkip();
    undoTweaks();
    throw err;
  }
  const sorter = programSort(renderer); // opaque draws grouped by shader program: far fewer program switches (and lighting uniform uploads) per frame
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.setClearColor(0x10131c, 1);

  const scene = new Scene();
  // first person: the cook's eyes at (x, 1.55, 0) looking -z. The rig sets the real fov; near is small because the hands live right in front of the lens.
  const camera = new PerspectiveCamera(74, 1, 0.08, 700);
  camera.position.set(0, 1.55, 0);

  let q = quality;
  let width = 2;
  let height = 2;
  let lost = false;
  let scale = 1; // the render scale the governor asked for (1 = the tier's full resolution)
  renderer.info.autoReset = false; // the post passes render several times a frame: count the whole frame, reset it ourselves in render()
  // compile() / compileAsync() bind the HDR scene target when the tier has post and nothing else is bound: the output colour space is part of the program key, so
  // programs compiled against the canvas (as the loader does) are never used by the frame and the real ones would compile mid-shift
  const rawCompile = renderer.compile.bind(renderer);
  const rawCompileAsync = renderer.compileAsync?.bind(renderer);
  for (const name of ['compile', 'compileAsync']) {
    const orig = renderer[name]?.bind(renderer);
    if (!orig) continue;
    renderer[name] = (...args) => {
      const rt = QUALITY[q]?.post ? post.sceneTarget : null;
      if (!rt || renderer.getRenderTarget()) return orig(...args);
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(rt);
      try {
        return orig(...args);
      } finally {
        renderer.setRenderTarget(prev);
      }
    };
  }
  const listeners = new Set();
  const scaleListeners = new Set();
  const lastTier = { from: null, reason: '' };

  const dyn = createDynamicRes({ scale: 1, min: 0.25 });
  const sky = createSky({ clouds: QUALITY[q].clouds, stars: QUALITY[q].stars });
  scene.add(sky.mesh);
  const post = createPost(renderer, scene, camera, { dyn });

  // the direct tiers' resolution below 1: the scene in a sub-rect of the canvas, stretched by one quad (no canvas re-size: see the head comment)
  const up = createUpscaler(renderer);
  up.compile(rawCompile);
  let upWarm = false; // the copy target, the quad's first draw: paid on the first render of a direct tier (behind the loading screen)
  const vp = new Vector4();
  const bufSize = new Vector2();

  const dpr = () => (typeof devicePixelRatio === 'number' && devicePixelRatio > 0 && devicePixelRatio) || 1;
  let pr = 1; // the canvas pixel ratio: the tier's, capped by the device's (every tier: the render scale never re-sizes the canvas)
  let builtPr = 0;
  let builtW = 0;
  let builtH = 0;
  let shadowDirty = true; // the shadow map is (re)drawn on the next frame
  let shadowTick = 0;
  let shadowInterval = 1;
  let dtAvg = 1 / 60; // smoothed frame time: decides how often the shadow map is redrawn (see render())
  let pointFrames = 0;

  /** The scale that applies to the PICTURE: the render scale on every tier (the picture is drawn into that sub-rect of a full-size target or canvas). */
  const viewScaleOf = () => scale;
  const syncPoints = () => {
    const vs = viewScaleOf();
    renderer.tcViewScale = vs; // read by the steam shader (models/shaders/steam.js)
    applyPointScale(scene, vs);
  };

  // only touch the canvas when its size really changes (a resize of the drawing buffer reallocates the swap chain AND clears it: the picture goes blank until the
  // next draw, which is why a tier change that is still compiling its shaders keeps the old size until `commitCanvas`)
  let canvasPending = false;
  const sizeCanvas = () => {
    canvasPending = false;
    if (pr !== builtPr || width !== builtW || height !== builtH) {
      renderer.setPixelRatio(pr);
      renderer.setSize(width, height, false);
      builtPr = pr;
      builtW = width;
      builtH = height;
    }
  };

  const build = (deferCanvas = false) => {
    const cfg = QUALITY[q];
    pr = Math.max(0.25, Math.min(cfg.pixelRatio, dpr()));
    if (deferCanvas) canvasPending = true;
    else sizeCanvas();
    shadowDirty = true;
    renderer.shadowMap.enabled = cfg.shadow > 0;
    renderer.toneMapping = cfg.post ? NoToneMapping : AgXToneMapping; // with post the pipeline tone-maps; without it the materials do
    sky.setTier(cfg.clouds, cfg.stars);
    dyn.setScale(cfg.post ? scale : 1);
    if (cfg.post) post.build(cfg, width, height, pr);
    else post.release(); // a tier without post keeps none of the HDR / bloom / FXAA targets (8 to 30 MB at 1080p)
    syncPoints();
  };

  /**
   * Gives back GPU memory that the current tier does not need (a memory warning, see index.js): the post targets of a tier without post, the shadow map of a tier without
   * shadows, the render lists. Everything is made again on demand; nothing visible changes.
   */
  const releaseMemory = () => {
    const cfg = QUALITY[q];
    if (!cfg.post) post.release();
    renderer.renderLists?.dispose?.(); // (the sun's shadow map lives on the light: light-apply.js releases it when a tier has no shadows)
    return { post: !!cfg.post };
  };

  // A window re-size comes from a ResizeObserver, which runs AFTER this frame's draw and before the paint: re-sizing the drawing buffer there clears it and the
  // compositor showed a blank (clear-colour) frame on every resize step (a window being dragged: a flicker per step). The buffer is re-sized at the start of the
  // next draw instead (the old picture, stretched, is what shows for that one frame). The post targets and the camera follow at once.
  const resize = (w, h) => {
    width = Math.max(2, Math.floor(w));
    height = Math.max(2, Math.floor(h));
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    build(true);
  };

  /**
   * The renderer-level state a lit program's key carries: three does not notice a change of the shadow map's (on / off, type) by itself; tone mapping and
   * the output colour space it does, they are included to stay on the safe side.
   */
  const programState = () => `${renderer.shadowMap.enabled ? 1 : 0}|${renderer.shadowMap.type}|${renderer.toneMapping}|${renderer.outputColorSpace}`;

  /**
   * A tier change: everything the new tier's shaders depend on is set NOW (tone mapping, shadows, the post targets, the lights through the change listeners), so the
   * programs can be compiled for it; with `{ defer: true }` the canvas keeps its size (and so its last picture) until `commitCanvas()`: index.js hides the compiles
   * of a tier switch behind a held frame instead of freezing the page.
   */
  const setQuality = (next, reason = '', nextScale, { defer = false } = {}) => {
    if (next === q || !QUALITY[next]) return;
    lastTier.from = q;
    lastTier.reason = reason;
    q = next;
    if (nextScale > 0) scale = Math.max(0.25, Math.min(1, nextScale));
    const keyed = programState();
    build(defer);
    // shadow / tone mapping change the shaders: every material is re-evaluated on its next draw. A switch that changes neither (min <-> lite, the floor's
    // usual step: one program family) needs none of that (a changed light set is noticed by three itself, through the lights' state version)
    if (programState() !== keyed) {
      scene.traverse((o) => {
        const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of ms) m.needsUpdate = true;
      });
    }
    for (const fn of listeners) fn(q);
    onQuality?.(q, reason);
  };

  /**
   * The render scale (0.25 to 1). Free on every tier: a viewport and a few uniforms, never a setSize, never a target re-creation, never a program change (the
   * post tiers draw into a sub-rect of their full-size targets, the direct tiers into a sub-rect of the canvas, stretched by the upscaler). The governor's rungs
   * are followed exactly: a rounded scale the governor does not know about made its "did the step help?" check misread the result.
   * Returns true when the scale changed.
   */
  const setScale = (s) => {
    const next = Math.max(0.25, Math.min(1, s));
    if (Math.abs(next - scale) < 1e-4) return false;
    scale = next;
    if (QUALITY[q].post) dyn.setScale(scale);
    syncPoints();
    for (const fn of scaleListeners) fn(scale);
    onScale?.(scale);
    return true;
  };

  /** Applies the canvas size a deferred tier change was holding back (a no-op when there is none). */
  const commitCanvas = () => {
    if (canvasPending) sizeCanvas();
  };

  let clock = 0;
  const render = (dt) => {
    if (lost) return;
    if (canvasPending) sizeCanvas(); // a draw always goes to a canvas of the size the pipeline was built for
    clock += dt;
    sorter.tick();
    renderer.info.reset();
    sky.follow(camera);
    // the shadow map of the static stall does not need redrawing at the full frame rate: when frames are already late it is refreshed every 2nd / 3rd frame
    // (the sun moves in hours, the casters that move are a few people; one frame of lag is a centimetre)
    const sm = QUALITY[q];
    if (sm.shadow > 0) {
      if (dt > 0 && dt < 0.5) dtAvg += (dt - dtAvg) * 0.05;
      renderer.shadowMap.autoUpdate = false;
      shadowInterval = shadowEveryFor(sm, dtAvg, shadowInterval);
      if (shadowDirty || ++shadowTick >= shadowInterval) {
        renderer.shadowMap.needsUpdate = true;
        shadowDirty = false;
        shadowTick = 0;
      }
    }
    // materials made after the last scan (the rain, an event's glow) get their sprite size within a second
    if (scale < 1 - 1e-4 && ++pointFrames >= 60) {
      pointFrames = 0;
      applyPointScale(scene, scale);
    }
    if (sm.post) post.render(dt);
    else if (scale < 1 - 1e-4 || !upWarm) renderScaled();
    else renderer.render(scene, camera);
  };
  /**
   * A direct tier below scale 1: the scene into the bottom-left sub-rect of the canvas, then the upscaler stretches it over the whole canvas. Also run once at
   * scale 1 on the first render of a direct tier (the copy target is made and the quad drawn behind the loading screen; the picture is the same).
   */
  const renderScaled = () => {
    renderer.getDrawingBufferSize(bufSize);
    const bw = bufSize.x;
    const bh = bufSize.y;
    const subW = Math.max(1, Math.min(bw, Math.floor(bw * scale)));
    const subH = Math.max(1, Math.min(bh, Math.floor(bh * scale)));
    const p = renderer.getPixelRatio();
    // (+0.25 px: three rounds or floors the css viewport x pixel ratio; either gives exactly subW x subH)
    renderer.setViewport(0, 0, (subW + 0.25) / p, (subH + 0.25) / p);
    try {
      renderer.render(scene, camera);
      renderer.getCurrentViewport(vp);
      up.present(Math.min(bw, vp.z) | 0, Math.min(bh, vp.w) | 0, bw, bh, width, height);
      upWarm = true;
    } finally {
      renderer.setViewport(0, 0, width, height);
    }
  };

  const onLost = (e) => {
    e.preventDefault(); // lets the browser restore the context
    lost = true;
    onContextLost?.();
  };
  const onRestored = () => {
    lost = false;
    shadowDirty = true;
    builtPr = 0; // the drawing buffer is new
    builtW = 0;
    upWarm = false; // (the copy target is made again on the next render)
    sky.markEnvDirty();
    build();
    onContextRestored?.();
  };
  canvas.addEventListener('webglcontextlost', onLost, false);
  canvas.addEventListener('webglcontextrestored', onRestored, false);

  const dispose = () => {
    canvas.removeEventListener('webglcontextlost', onLost, false);
    canvas.removeEventListener('webglcontextrestored', onRestored, false);
    scene.remove(sky.mesh);
    post.dispose();
    up.dispose();
    sky.dispose();
    registry.delete(renderer);
    sorter.dispose();
    releaseLightSkip();
    undoTweaks();
    renderer.dispose();
    listeners.clear();
    scaleListeners.clear();
  };

  build();
  const api = {
    renderer,
    scene,
    camera,
    sky,
    post,
    dyn,
    resize,
    render,
    dispose,
    setQuality,
    commitCanvas,
    releaseMemory,
    setScale,
    /** The renderer's own compile functions, without the "bind the HDR target" wrapper (a caller that binds its own target, post.prelink, needs these). */
    rawCompile,
    rawCompileAsync,
    /** Where the depth of field focuses, in metres from the eye (the nearest customer). */
    setFocus: (d) => post.setFocus(d),
    onChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onScaleChange: (fn) => {
      scaleListeners.add(fn);
      return () => scaleListeners.delete(fn);
    },
    /** Replaced by index.js with the governor's hold; a no-op until then (tests, tooling that builds a bare renderer). */
    holdAdaptation() {},
    get quality() { return q; },
    get cfg() { return QUALITY[q]; },
    get size() { return { w: width, h: height }; },
    get lost() { return lost; },
    get time() { return clock; },
    /** The render scale in force (1 = full). */
    get scale() { return scale; },
    /** Device pixels per css pixel of the PICTURE that is rendered (tier ratio x scale): what the old resolution scaler changed. */
    get pixelRatio() { return pr * scale; },
    /** The canvas's own pixel ratio (the allocation: it never moves with the render scale). */
    get canvasRatio() { return pr; },
    /** Scale that applies to the picture (point sprite sizes, particle pixel factors): the render scale, on every tier. */
    get viewScale() { return viewScaleOf(); },
    /** The direct tiers' upscaler (tooling: its program, its copy target's size). */
    get upscaler() { return up; },
    get lastDowngrade() { return lastTier; },
    get tierIndex() { return tierIndex(q); },
  };
  registry.set(renderer, api);
  return api;
}
