// STAND-IN (lead) until the WORLD agent replaces it: a plain renderer, a fixed overhead camera that follows the player,
// a floor polygon, obstacle cylinders and door blocks. Keeps the createView contract of ARCHITECTURE.md "Rendering".
import * as THREE from 'three';
import { createMaterials } from './materials.js';
import { createActors } from './actors/index.js';
import { createVfx } from './vfx/index.js';

const CAM_OFFSET = new THREE.Vector3(0, 17, 12.5); // high, from +z: the far wall (-z) is the top of the screen

export function createView({ canvas, ctx }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#18152f');
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 200);
  scene.add(new THREE.HemisphereLight('#ffce94', '#18152f', 1.2));
  const sun = new THREE.DirectionalLight('#ffe998', 1.6);
  sun.position.set(-6, 14, 8);
  scene.add(sun);

  const materials = createMaterials({ quality: ctx.quality.tier });
  const actors = createActors({ scene, materials, ctx });
  const vfx = createVfx({ scene, materials, ctx });
  const offEvents = ctx.on((type, data) => vfx.onEvent(type, data));
  let arena = null;
  const look = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ndc = new THREE.Vector2();
  const hit = new THREE.Vector3();

  function buildArena(ch) {
    const g = new THREE.Group();
    const shape = new THREE.Shape(ch.floor.map((p) => new THREE.Vector2(p.x, -p.z)));
    const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), materials.ground(ch.realm));
    floor.rotation.x = -Math.PI / 2; // shape (x, -z) in its plane -> world (x, 0, z)
    g.add(floor);
    for (const o of ch.obstacles || []) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(o.r, o.r * 1.1, o.h || 2.5, 10), materials.paint({ color: '#8a6a8a' }));
      m.position.set(o.x, (o.h || 2.5) / 2, o.z);
      g.add(m);
    }
    for (const h of ch.hazards || []) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(h.x1 - h.x0, h.z1 - h.z0), materials.paint({ color: '#ffb000', emissive: '#a05000' }));
      m.rotation.x = -Math.PI / 2;
      m.position.set((h.x0 + h.x1) / 2, 0.02, (h.z0 + h.z1) / 2);
      g.add(m);
    }
    for (const e of ch.exits || []) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3, 0.6), materials.paint({ color: '#c9a25a' }));
      m.position.set(e.x, 1.5, e.z);
      g.add(m);
    }
    return g;
  }

  const view = {
    scene,
    camera,
    renderer,
    materials,
    governor: null,
    gpuTimer: null,
    setChamber(ch) {
      if (arena) {
        scene.remove(arena);
        arena.traverse((o) => o.geometry?.dispose());
      }
      arena = buildArena(ch);
      scene.add(arena);
      const p = ctx.sim?.state?.player;
      if (p) look.set(p.x, 0, p.z);
    },
    resize(w, h) {
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    },
    screenToGround(sx, sy) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      return ray.ray.intersectPlane(plane, hit) ? { x: hit.x, z: hit.z } : null;
    },
    render(alpha, dt) {
      const st = ctx.sim?.state;
      if (st) {
        const p = st.player;
        const x = p.px + (p.x - p.px) * alpha;
        const z = p.pz + (p.z - p.pz) * alpha;
        look.lerp(new THREE.Vector3(x, 0, z), 1 - Math.exp(-dt * 6));
        actors.update(st, alpha, dt);
        vfx.update(st, ctx.run?.state, alpha, dt);
      }
      camera.position.copy(look).add(CAM_OFFSET);
      camera.lookAt(look);
      renderer.render(scene, camera);
    },
    dispose() {
      offEvents();
      actors.dispose();
      vfx.dispose();
      materials.dispose();
      renderer.dispose();
    },
  };
  return view;
}
