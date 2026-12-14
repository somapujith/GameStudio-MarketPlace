// The OTHER players' cooks as real people (phase B): a Rocketbox avatar with an apron in the player's colour (a tinted cloth on the pelvis and the
// chest bones), the player's name tag, the work clips at the stations with the right tool in the hand bone, the walk between stations, a cheer.
// Same API as models/avatar.js buildAvatar (POSES semantics kept), so scene/sync.js changes nothing but the factory:
//   createCook(lib, { color, name }) -> { group, pose(), setPose, setHands, setFacing, setLane, setExpression, lookAt, update, dispose, triangles }
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Sprite, SpriteMaterial, Vector3 } from 'three';
import { HANDS_MAX } from '../../../../shared/tiffin-centre/catalog.js';
import { WALK_SPEED } from '../../../../shared/tiffin-centre/movement.js';
import { buildDish } from '../models/dishes.js';
import { nameTagTexture } from '../models/textures.js';
import { makeFarTool } from '../models/toolhost.js';
import { disposeObject } from '../models/util.js';
import { POSES } from '../models/avatar.js';
import { B } from './bones.js';
import { hashOf } from './manifest.js';
import { damp } from './ik.js';
import { PEOPLE_STATS } from './person.js';
import { createBrain } from './brain.js';

const PI = Math.PI;
const TAU = PI * 2;
const wrapPi = (a) => {
  let x = (a + PI) % TAU;
  if (x < 0) x += TAU;
  return x - PI;
};
// the tool in each hand per work pose: [left, right] (models/avatar.js POSE_TOOLS)
const POSE_TOOLS = {
  'work-tawa': [null, 'ladle'],
  'work-steamer': [null, 'spatula'],
  'work-kadai': [null, 'jhara'],
  'work-chai': ['steel-glass', 'chai-kettle'],
  'work-serve': ['plate', 'plate'],
  'work-collect': ['money-box', 'note'],
  'work-discard': ['plate', null],
};
// the clip of each pose (the work clips are generic table work; 'cheer' falls back to a wave until the library has it)
const POSE_CLIP = { idle: 'idle', carry: 'idle', cheer: 'cheer', 'work-chai': 'work_mid', 'work-collect': 'work_mid' };
const HEADING = { 'work-serve': PI, 'work-collect': PI, 'work-discard': PI * 0.72, 'work-tawa': PI - 0.12, 'work-steamer': PI + 0.05, 'work-kadai': PI + 0.1, 'work-chai': PI + 0.18, cheer: PI - 0.5 };

const _v = new Vector3();
const _w = new Vector3();
const _q = new Quaternion();
const _gq = new Quaternion();
const _g = new Vector3();

/** A gently curved cloth panel (w x h metres, bent round the body) as a BufferGeometry, top edge at y = 0. */
function panel(w, h, bend) {
  const nx = 6;
  const pos = [];
  const idx = [];
  for (let j = 0; j <= 1; j++) {
    for (let i = 0; i <= nx; i++) {
      const u = i / nx - 0.5;
      pos.push(u * w, -j * h, -bend * (u * 2) ** 2);
    }
  }
  for (let i = 0; i < nx; i++) idx.push(i, i + nx + 1, i + 1, i + 1, i + nx + 1, i + nx + 2);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** The front of the body at height y (bind pose, avatar space): the largest z of the skin near the middle. */
function frontAt(entry, y, band = 0.06) {
  let best = 0.1;
  entry.template.updateMatrixWorld(true);
  for (const m of entry.meshes) {
    const pa = m.geometry.getAttribute('position');
    for (let i = 0; i < pa.count; i++) {
      _v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld);
      if (Math.abs(_v.y - y) < band && Math.abs(_v.x) < 0.09 && _v.z > best) best = _v.z;
    }
  }
  return best;
}

export function createCook(lib, { color = '#ff8a1f', name = '', brain = createBrain } = {}) {
  const seed = hashOf(`cook:${name}:${color}`) % 100000;
  const p = lib.spawn({ role: 'cook', seed }, { seed });
  const entry = lib.entry(p.avatar.id);
  const group = new Group();
  group.name = 'cook-real';
  const lane = new Group();
  const yawG = new Group();
  group.add(lane);
  lane.add(yawG);
  yawG.add(p.group);

  // the apron: a waist panel on the pelvis, a bib on the upper spine, in the player's colour
  const apronMat = new MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, side: DoubleSide });
  const attach = (boneName, geo, at) => {
    const bone = p.bone(boneName);
    const tb = entry.template.getObjectByName(boneName);
    if (!bone || !tb) return null;
    const mesh = new Mesh(geo, apronMat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    // avatar-space placement -> bone space through the rest pose
    tb.updateWorldMatrix(true, false);
    const local = new Matrix4().copy(tb.matrixWorld).invert().multiply(new Matrix4().makeTranslation(at.x, at.y, at.z));
    local.decompose(mesh.position, mesh.quaternion, mesh.scale);
    bone.add(mesh);
    return mesh;
  };
  const hip = entry.hip;
  const waistZ = frontAt(entry, hip + 0.02) + 0.015;
  const chestZ = frontAt(entry, hip + 0.38) + 0.012;
  const skirt = attach(B.pelvis, panel(0.4, 0.5, 0.06), new Vector3(0, hip + 0.04, waistZ));
  const bib = attach(B.spine2, panel(0.26, 0.34, 0.035), new Vector3(0, hip + 0.48, chestZ));

  // name tag (as models/avatar.js)
  const hexColor = `#${apronMat.color.getHexString()}`;
  const tagMat = new SpriteMaterial({ map: nameTagTexture(name, hexColor), transparent: true, depthTest: false, toneMapped: false });
  const tag = new Sprite(tagMat);
  tag.position.y = p.height + 0.3;
  tag.scale.set(0.95, 0.24, 1);
  tag.renderOrder = 10;
  group.add(tag);

  // tools (far LOD proxies) and carried dishes, held upright in the grips
  const tools = { left: new Map(), right: new Map() };
  const toolFor = (side, id) => {
    let t = tools[side].get(id);
    if (!t) {
      t = makeFarTool(id);
      const holder = new Group();
      holder.add(t.group);
      // tool frame (tools.js): working end -z, up +y; in the fist the handle runs across the palm, the working end out past the little finger
      holder.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0)));
      holder.position.set(0, 0, 0.02);
      t.holder = holder;
      tools[side].set(id, t);
    }
    return t;
  };
  const dishes = [new Group(), new Group()];
  for (const d of dishes) d.scale.setScalar(0.55);
  let pose = 'idle';
  let faceDir = 0;
  let laneTarget = 0;
  let yaw = PI - 0.25;
  let handsKey = '';
  let handCount = 0;
  let lookTarget = null;
  let disposed = false;
  let walking = false;
  const showTools = () => {
    const want = POSE_TOOLS[pose] || [null, null];
    ['left', 'right'].forEach((side, i) => {
      const id = want[i];
      if (handCount > i && !pose.startsWith('work-')) p.hold(side, dishes[i]);
      else p.hold(side, id ? toolFor(side, id).holder : null);
    });
  };
  // the brain (docs/people/brain.md, role 'cook'): the runtime moves the cook; the brain picks the idles between jobs (look_around, wait,
  // wiping the hands ...), the work clip per station, the cheer on a combo, the face and where they look
  let br = null;
  try {
    br = brain ? brain({ role: 'cook', kind: 'cook', seed, sex: p.sex, age: p.avatar.age, hz: lib.knobs?.brainHz || 20 }) : null;
  } catch {
    br = null;
  }
  const ctx = {
    phase: 'idle', mood: 'waiting', patience: 1, served: 0, quality: 'good', speaking: 0, events: { rain: 0, power: 0, cricket: 0, festival: 0 }, companions: [], neighbours: [],
    cook: { x: 0, z: 0 }, self: { x: 0, z: 0, yaw: 0 }, spot: { x: NaN, z: NaN }, exit: { x: NaN, z: NaN }, hasExit: false, t: 0,
    got: [], extra: false, regular: false, parcel: false, outcome: null, verdict: null, speed: 0, work: null, cheer: 0, covered: false,
  };
  let gid = null;
  const applyPose = () => {
    if (walking) {
      p.setMotion({ speed: Math.min(WALK_SPEED, 2.2) });
    } else {
      p.setMotion({ speed: 0 });
      p.setBase(pose.startsWith('work-') ? POSE_CLIP[pose] || 'work_table' : POSE_CLIP[pose] || 'idle', 0.3);
      if (pose === 'cheer') {
        if (br) ctx.cheer++;
        else p.gesture('cheer', 0.3) || p.gesture('wave', 0.3);
      }
    }
    showTools();
  };

  const api = {
    group,
    person: p,
    real: true,
    pose: () => pose,
    setPose(next) {
      const n = POSES.includes(next) ? next : 'idle';
      walking = n === 'walk';
      if (n === pose && !n.startsWith('work-')) return;
      pose = n;
      applyPose();
    },
    setHands(list) {
      const l = Array.isArray(list) ? list.slice(0, HANDS_MAX) : [];
      const key = l.map((d) => `${d && d.dish}:${d && d.q}`).join('|');
      if (key === handsKey) return;
      handsKey = key;
      handCount = l.length;
      for (let i = 0; i < dishes.length; i++) {
        const h = dishes[i];
        while (h.children.length) disposeObject(h.children[h.children.length - 1]);
        const d = l[i];
        if (d && d.dish) {
          try {
            h.add(buildDish(d.dish, d.q || 'good'));
          } catch {
            /* a dish that cannot be built is not shown */
          }
        }
      }
      showTools();
    },
    setFacing(dir) {
      faceDir = dir > 0 ? 1 : dir < 0 ? -1 : 0;
    },
    setLane(z) {
      laneTarget = Number(z) || 0;
    },
    setExpression(n) {
      p.setFace(n === 'happy' ? { smile: 1, frown: 0, brow: 0 } : n === 'angry' ? { smile: 0, frown: 0.6, brow: 1 } : { smile: 0.15, frown: 0, brow: 0 });
    },
    lookAt(v) {
      lookTarget = v && Number.isFinite(v.x + v.y + v.z) ? v.clone() : null;
    },
    update(dt, t, full = true) {
      if (disposed) return;
      const t0 = PEOPLE_STATS.on ? performance.now() : 0;
      const d = Math.min(0.25, Math.max(0, Number(dt) || 0));
      const goal = faceDir !== 0 ? faceDir * (PI / 2) : HEADING[pose] ?? PI - 0.25;
      yaw += wrapPi(goal - yaw) * Math.min(1, d * 10);
      yawG.rotation.y = yaw;
      lane.position.z = damp(lane.position.z, laneTarget, 10, d);
      // carrying: both hands forward at the waist (IK), the dishes upright
      group.updateWorldMatrix(true, false);
      group.getWorldQuaternion(_gq);
      _gq.multiply(_q.setFromAxisAngle(_w.set(0, 1, 0), yaw));
      const carrying = handCount > 0 && !pose.startsWith('work-');
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? 'left' : 'right';
        if (carrying && i < handCount && full) {
          _v.set(i === 0 ? 0.17 : -0.17, p.hip + 0.12, 0.32).applyQuaternion(_gq).add(group.getWorldPosition(_w));
          p.reach(side, _v, 0.9);
        } else p.reach(side, null);
      }
      let gazeOn = false;
      if (br) {
        group.getWorldPosition(_w);
        ctx.phase = walking ? 'walk' : pose.startsWith('work-') ? 'work' : 'idle';
        ctx.work = pose.startsWith('work-') ? pose.slice(5) : null;
        ctx.speed = walking ? WALK_SPEED : 0;
        ctx.self.x = _w.x;
        ctx.self.z = _w.z;
        ctx.self.yaw = yaw;
        ctx.speaking = p.speakingMs;
        ctx.extra = !!lib.extraLoaded?.();
        ctx.t = t;
        const it = br.update(d, ctx);
        if (!walking && it.base) p.setBase(it.base, it.fade);
        if (it.gesture && it.gestureId !== gid) {
          gid = it.gestureId;
          if (!walking) p.gesture(it.gesture, it.fade);
        } else if (!it.gesture) gid = it.gestureId;
        p.setFace(it.face);
        gazeOn = full && !lookTarget && Number.isFinite(it.gazeX) && Number.isFinite(it.gazeY) && Number.isFinite(it.gazeZ);
        if (gazeOn) _g.set(it.gazeX, it.gazeY, it.gazeZ);
      }
      if (full) {
        if (lookTarget) p.lookAt(lookTarget);
        else if (gazeOn) p.lookAt(_g);
        else {
          p.group.getWorldPosition(_v);
          _v.x += Math.sin(yaw) * 1.2;
          _v.z += Math.cos(yaw) * 1.2;
          _v.y = p.height * (pose.startsWith('work-') ? 0.55 : 0.9);
          p.lookAt(_v);
        }
      }
      p.update(d, t, full);
      if (full) {
        for (let i = 0; i < 2; i++) {
          const dg = dishes[i];
          if (!dg.parent) continue;
          dg.parent.getWorldQuaternion(_q);
          dg.quaternion.copy(_q.invert().multiply(_gq));
        }
      }
      if (t0) {
        PEOPLE_STATS.ms += performance.now() - t0;
        PEOPLE_STATS.calls++;
      }
    },
    get triangles() {
      return p.triangles;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      p.hold('left', null);
      p.hold('right', null);
      for (const m of [tools.left, tools.right]) for (const t of m.values()) t.dispose?.();
      for (const d of dishes) while (d.children.length) disposeObject(d.children[0]);
      skirt?.geometry.dispose();
      bib?.geometry.dispose();
      apronMat.dispose();
      tagMat.map?.dispose(); // the name tag's canvas texture is this cook's own (nameTagTexture makes one per call)
      tagMat.dispose();
      p.dispose();
      group.removeFromParent();
    },
  };
  applyPose();
  return api;
}
