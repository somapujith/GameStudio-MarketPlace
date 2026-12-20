// Painted room plates (lead). A catalogue room's 3D layout is captured from a fixed orthographic pose (platePose), painted as finished
// art, and the painting is projected back onto the room's geometry from that same pose. Orthographic + one fixed view angle means the
// projection lines up wherever the game camera scrolls (parallel rays: panning never reveals anything the plate did not see), and
// characters and effects, which are not projected, still pass behind pillars and walls through the depth buffer.
//   public/art/eternal-wars/plates/<id>.webp            the painting (16:9)
//   public/art/eternal-wars/plates/<id>.json            { id, pose: { x, y, z, zoom, dist, pitch, yaw }, aspect }
// Anything that changes per visit (doors, reward emblems, lit shrines, animated flames) is marked mesh.userData.dynamic by the arena
// builders and keeps its own material; transparent / additive meshes are never projected.
import * as THREE from 'three';
import { CAM, fromView, groundExtents, lookRange, posePosition, viewBoundsOf, viewHalf } from './camera.js';

export const PLATE_ASPECT = 16 / 9;
const plateUrl = (id, ext) => `/art/eternal-wars/plates/${id}.${ext}`;

/**
 * The pose a room's plate is captured from: centred on everything the game camera can ever show of the room (any screen from 4:3 to
 * 21:9, at the room zoom, clamped like the rig clamps it) and zoomed so all of it fits a 16:9 frame. Pure.
 */
export function platePose(floor, roomZoom = CAM.zoom, m = CAM) {
  const vb = viewBoundsOf(floor, m.yaw);
  if (!vb) return null;
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const aspect of [4 / 3, 16 / 9, 21 / 9]) {
    const ext = groundExtents({ aspect, zoom: roomZoom, pitch: m.pitch, m });
    const r = lookRange(vb, ext, m);
    u0 = Math.min(u0, r.minU - ext.half);
    u1 = Math.max(u1, r.maxU + ext.half);
    v0 = Math.min(v0, r.minV - ext.near);
    v1 = Math.max(v1, r.maxV + ext.far);
  }
  const pad = 1.03;
  const halfW = ((u1 - u0) / 2) * pad;
  const halfH = ((v1 - v0) / 2) * Math.sin(m.pitch) * pad; // floor depth -> screen height
  const { w, h } = viewHalf(PLATE_ASPECT, m);
  const c = fromView((u0 + u1) / 2, (v0 + v1) / 2, m.yaw);
  return { x: c.x, y: 0, z: c.z, zoom: Math.min(w / halfW, h / halfH), dist: m.dist, pitch: m.pitch, yaw: m.yaw };
}

/** An orthographic camera exactly like the game camera at `pose` (the rig's frustum maths), for projecting a plate. */
export function plateCamera(pose, aspect = PLATE_ASPECT, m = CAM) {
  const cam = new THREE.OrthographicCamera();
  const { w, h } = viewHalf(aspect, m);
  cam.left = -w;
  cam.right = w;
  cam.top = h;
  cam.bottom = -h;
  cam.near = m.near;
  cam.far = m.far;
  cam.zoom = pose.zoom;
  cam.updateProjectionMatrix();
  const p = posePosition(pose);
  cam.position.set(p.x, p.y, p.z);
  cam.lookAt(pose.x, pose.y, pose.z);
  cam.updateMatrixWorld(true);
  return cam;
}

const VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 p = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
  #endif
  vec4 wp = modelMatrix * p;
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const FRAG = /* glsl */ `
uniform sampler2D uPlate;
uniform mat4 uPlateMat;
uniform float uExposure;
uniform vec3 uOutside;
uniform vec4 uGrade; // x: the room's own light (low key), y: saturation, z: the point lights' gain, w: vignette (times uVignette)
uniform vec3 uShade; // the colour the unlit stone sinks toward (cool, so the warm lights read)
uniform vec2 uGlow; // the painting's self-lit parts (lava, flames, glowing crystals, polished gold) keep their light: max channel lo..hi
uniform vec2 uResolution;
uniform float uVignette;
#if POINTS > 0
uniform vec4 uPointPos[POINTS];
uniform vec3 uPointCol[POINTS];
#endif
varying vec3 vWorld;
void main() {
  vec4 c = uPlateMat * vec4(vWorld, 1.0);
  vec2 uv = c.xy / c.w * 0.5 + 0.5;
  vec3 col = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? uOutside : texture2D(uPlate, uv).rgb;
  // the grade: the painting sinks into a low-key room, a little less saturated; light comes back from the sources
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float mx = max(col.r, max(col.g, col.b));
  float sat = mx > 1e-4 ? (mx - min(col.r, min(col.g, col.b))) / mx : 0.0;
  float glow = smoothstep(uGlow.x, uGlow.y, mx) * smoothstep(0.25, 0.55, sat);
  vec3 g = mix(vec3(l), col, uGrade.y);
  vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(N, cameraPosition - vWorld) < 0.0) N = -N;
  vec3 light = uShade * uGrade.x;
  #if POINTS > 0
  for (int i = 0; i < POINTS; i++) {
    vec4 pp = uPointPos[i];
    vec3 d = pp.xyz - vWorld;
    float dl = length(d);
    float f = clamp(1.0 - dl / max(pp.w, 1e-3), 0.0, 1.0);
    f *= f;
    float nd = clamp(dot(N, d / max(dl, 1e-3)) * 0.55 + 0.45, 0.0, 1.0);
    light += uPointCol[i] * (f * nd * uGrade.z);
  }
  #endif
  vec3 outc = mix(g * min(light, vec3(1.45)), col * 1.08, glow);
  vec2 q = gl_FragCoord.xy / uResolution - 0.5;
  outc *= 1.0 - dot(q, q) * uVignette * uGrade.w;
  gl_FragColor = vec4(outc * uExposure, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * The grade of each realm's plates (the reference's low-key rooms: dark stone, the light sources paint pools of colour, the figures pop):
 * ambient = the room's own light, sat = saturation kept, gain = the point lights, vignette = times the realm's vignette, shade = the colour
 * the unlit stone sinks toward, glow = the max channel above which the painting's own light (lava, flames, crystals) is kept.
 */
export const PLATE_GRADE = Object.freeze({
  paataala: Object.freeze({ ambient: 0.46, sat: 0.74, gain: 1.5, vignette: 0.85, shade: '#bcb6ec', glow: [0.55, 0.92] }),
  hall: Object.freeze({ ambient: 0.54, sat: 0.78, gain: 1.4, vignette: 0.85, shade: '#c2bce8', glow: [0.55, 0.92] }),
});

/** The projection material for one plate (shares the scene exposure so transitions still fade it, and the point lights). */
export function plateMaterial(map, matrix, shared, realm = 'paataala') {
  const gr = PLATE_GRADE[realm] || PLATE_GRADE.paataala;
  const points = shared?.uPointPos?.value?.length || 0;
  return new THREE.ShaderMaterial({
    name: 'ew-plate',
    uniforms: {
      uPlate: { value: map },
      uPlateMat: { value: matrix },
      uExposure: shared?.uExposure || { value: 1 },
      uOutside: { value: new THREE.Color('#07050c') },
      uGrade: { value: new THREE.Vector4(gr.ambient, gr.sat, gr.gain, gr.vignette) },
      uShade: { value: new THREE.Color(gr.shade) },
      uGlow: { value: new THREE.Vector2(gr.glow[0], gr.glow[1]) },
      uResolution: shared?.uResolution || { value: new THREE.Vector2(1920, 1080) },
      uVignette: shared?.uVignette || { value: 1 },
      ...(points ? { uPointPos: shared.uPointPos, uPointCol: shared.uPointCol } : {}),
    },
    defines: { POINTS: points },
    vertexShader: VERT,
    fragmentShader: FRAG,
  });
}

/** Should this object take the plate? Static, opaque, normally blended meshes only. */
export function takesPlate(o) {
  if (!o.isMesh || o.isSkinnedMesh || o.userData?.dynamic) return false;
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  return mats.every((m) => m && !m.transparent && (m.blending ?? THREE.NormalBlending) === THREE.NormalBlending && m.visible !== false);
}

/**
 * The plate manager of the view: attach(chamber, groups) projects the room's painting when one exists (a HEAD probe: the dev server
 * answers missing files with index.html), detach() restores every material. One plate at a time.
 */
export function createPlates({ scene, shared, tier = () => 'medium' }) {
  const cache = new Map(); // id -> Promise<{ tex, pose, aspect } | null>
  let active = null; // { id, swaps: [[mesh, material]], far, mat, hidden: [[obj, visible]] }
  let want = null;
  let disabled = false;

  // one plate in memory at a time (a 3840 x 2160 painting is ~45 MB of GPU memory with mipmaps); the low tier loads the 1920 copy
  function evictExcept(key) {
    for (const [k, pr] of cache) {
      if (k === key) continue;
      cache.delete(k);
      pr.then((p) => p?.tex?.dispose());
    }
  }

  function load(id) {
    const lo = tier() === 'low';
    const key = lo ? `${id}-lo` : id;
    if (!cache.has(key)) {
      cache.set(
        key,
        (async () => {
          try {
            if (typeof fetch !== 'function') return null;
            const head = await fetch(plateUrl(id, 'webp'), { method: 'HEAD' });
            if (!head.ok || !/^image\//.test(head.headers.get('content-type') || '')) return null;
            const meta = await (await fetch(plateUrl(id, 'json'))).json();
            const tex = await new THREE.TextureLoader().loadAsync(plateUrl(lo ? `${id}-lo` : id, 'webp')).catch(() => (lo ? new THREE.TextureLoader().loadAsync(plateUrl(id, 'webp')) : null));
            if (!tex) return null;
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = 4;
            return { tex, pose: meta.pose, aspect: meta.aspect || PLATE_ASPECT };
          } catch {
            return null;
          }
        })(),
      );
    }
    return cache.get(key);
  }

  function detach() {
    if (!active) return;
    for (const [mesh, mat] of active.swaps) mesh.material = mat;
    for (const [obj, vis] of active.hidden) obj.visible = vis;
    if (active.far) {
      scene.remove(active.far);
      active.far.geometry.dispose();
    }
    active.mat.dispose();
    active = null;
  }

  async function attach(chamber, { arena, backdrop } = {}) {
    detach();
    const id = chamber?.plate || null;
    want = id;
    if (!id || disabled) return false;
    evictExcept(tier() === 'low' ? `${id}-lo` : id);
    const plate = await load(id);
    if (!plate || want !== id || disabled) return false;
    const cam = plateCamera(plate.pose, plate.aspect);
    const matrix = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const mat = plateMaterial(plate.tex, matrix, shared, chamber?.realm || (id === 'hall' ? 'hall' : 'paataala'));
    const swaps = [];
    arena?.group?.traverse((o) => {
      if (takesPlate(o)) {
        swaps.push([o, o.material]);
        o.material = mat;
      }
    });
    // the painted abyss behind the room: a far plane square to the view, projected like everything else; the 3D backdrop is hidden
    const hidden = [];
    if (backdrop?.group) {
      hidden.push([backdrop.group, backdrop.group.visible]);
      backdrop.group.visible = false;
    }
    const { w, h } = viewHalf(plate.aspect);
    const far = new THREE.Mesh(new THREE.PlaneGeometry((w * 2.4) / plate.pose.zoom, (h * 2.4) / plate.pose.zoom), mat);
    far.name = 'plate-far';
    far.quaternion.copy(cam.quaternion);
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    far.position.set(plate.pose.x, plate.pose.y, plate.pose.z).addScaledVector(dir, 45);
    far.renderOrder = -10;
    scene.add(far);
    active = { id, swaps, far, mat, hidden };
    return true;
  }

  return {
    attach,
    detach,
    load,
    get active() {
      return active?.id || null;
    },
    /** The active plate's projection (world -> clip of the plate camera) and its image size, for tools. */
    get projection() {
      if (!active?.mat) return null;
      const img = active.mat.uniforms.uPlate.value?.image;
      return { matrix: active.mat.uniforms.uPlateMat.value.elements.slice(), width: img?.width || 0, height: img?.height || 0 };
    },
    /** Tune the active plate's grade live (debug): { ambient, sat, gain, vignette, shade, glow: [lo, hi] }. */
    setGrade(g = {}) {
      const u = active?.mat?.uniforms;
      if (!u) return false;
      const v = u.uGrade.value;
      v.set(g.ambient ?? v.x, g.sat ?? v.y, g.gain ?? v.z, g.vignette ?? v.w);
      if (g.shade) u.uShade.value.set(g.shade);
      if (g.glow) u.uGlow.value.set(g.glow[0], g.glow[1]);
      return true;
    },
    /** Off: the code-built room shows (plate capture, comparisons). */
    setDisabled(v) {
      disabled = !!v;
      if (disabled) detach();
    },
  };
}
