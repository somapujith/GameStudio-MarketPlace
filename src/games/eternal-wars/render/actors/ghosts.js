// Eternal Wars (ACTORS): dash after-images, coral ghosts of the prince (sash included) frozen in the pose of the moment they were left.
// A small pool of skinned meshes sharing the prince's geometry (the stand-in's or the real model's: the pool follows it); each owns a skeleton of free bones (not in the scene) whose world
// matrices are copied from the live skeleton when it spawns, so the renderer skins it in that frozen pose.
import * as THREE from 'three';

export function createGhosts({ scene, materials, count = 6, color = '#ff5367' }) {
  const pool = [];
  let geometry = null;
  let ready = false;

  function ensure(geo, inverses, n) {
    if (ready && geo === geometry) return;
    // first use, or the prince's real model replaced the stand-in: (re)build the pool on this geometry and skeleton
    if (ready) release();
    ready = true;
    geometry = geo;
    const base = materials.glow(color);
    for (let i = 0; i < count; i++) {
      const bones = [];
      for (let b = 0; b < n; b++) {
        const bone = new THREE.Bone();
        bone.matrixAutoUpdate = false;
        bone.matrixWorldAutoUpdate = false;
        bones.push(bone);
      }
      const skeleton = new THREE.Skeleton(bones, inverses);
      const mat = base.clone();
      mat.transparent = true;
      mat.depthWrite = false;
      mat.blending = THREE.AdditiveBlending;
      const mesh = new THREE.SkinnedMesh(geometry, mat);
      mesh.bind(skeleton, new THREE.Matrix4());
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 2;
      mesh.name = 'ew-dash-ghost';
      scene.add(mesh);
      pool.push({ mesh, bones, skeleton, mat, life: 0, max: 0.24 });
    }
  }

  function release() {
    for (const g of pool) {
      scene.remove(g.mesh);
      g.mat.dispose();
      g.skeleton.dispose();
    }
    pool.length = 0;
    next = 0;
  }

  let next = 0;
  return {
    /** Leave a ghost of a live skeleton and its geometry (the stand-in's merged geometry or the real model's). */
    spawn(liveSkeleton, geo, strength = 1) {
      ensure(geo, liveSkeleton.boneInverses, liveSkeleton.bones.length);
      const g = pool[next];
      next = (next + 1) % pool.length;
      const live = liveSkeleton.bones;
      for (let i = 0; i < live.length; i++) g.bones[i].matrixWorld.copy(live[i].matrixWorld);
      g.life = g.max;
      g.strength = strength;
      g.mesh.visible = true;
    },
    update(dt) {
      for (const g of pool) {
        if (g.life <= 0) continue;
        g.life -= dt;
        if (g.life <= 0) {
          g.mesh.visible = false;
          continue;
        }
        const k = g.life / g.max;
        g.mat.opacity = 0.4 * k * k * (g.strength ?? 1);
      }
    },
    clear() {
      for (const g of pool) {
        g.life = 0;
        g.mesh.visible = false;
      }
    },
    dispose() {
      release();
    },
  };
}
