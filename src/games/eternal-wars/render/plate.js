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
varying vec3 vWorld;
void main() {
  vec4 c = uPlateMat * vec4(vWorld, 1.0);
  vec2 uv = c.xy / c.w * 0.5 + 0.5;
  vec3 col = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? uOutside : texture2D(uPlate, uv).rgb;
  gl_FragColor = vec4(col * uExposure, 1.0);
  #include <colorspace_fragment>
}
`;

/** The projection material for one plate (shares the scene exposure so transitions still fade it). */
export function plateMaterial(map, matrix, shared) {
  return new THREE.ShaderMaterial({
    name: 'ew-plate',
    uniforms: {
      uPlate: { value: map },
      uPlateMat: { value: matrix },
      uExposure: shared?.uExposure || { value: 1 },
      uOutside: { value: new THREE.Color('#07050c') },
    },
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
    const mat = plateMaterial(plate.tex, matrix, shared);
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
    /** Off: the code-built room shows (plate capture, comparisons). */
    setDisabled(v) {
      disabled = !!v;
      if (disabled) detach();
    },
  };
}
