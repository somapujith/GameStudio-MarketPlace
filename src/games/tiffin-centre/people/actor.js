// A customer (or the rider, the inspector) made of real people: the Person(s) (a family brings its child), each driven by a brain, plus what the game
// shows around them: the patience ring at the feet, the glowing rupee note while paying, steam from the ears when furious, props in the hands.
// It keeps the old procedural customer's API (models/customers.js: setMood, setPatience, setExpression, setSpeaking, lookAt, update, dispose, triangles,
// group, kind) so scene/sync.js treats both alike, and adds what walking people need: setPhase, setMotion, setServed, setPoints, verdict.
//
//   createActor(lib, { kind, seed, role, brain }) -> Actor (group FACES +z, origin between the feet)
import { Group, Quaternion, Vector3 } from 'three';
import { Puffs } from '../models/fx.js';
import { materials } from '../models/util.js';
import { createBasicBrain } from './intents.js';
import { makeProp } from './props.js';
import { createPatienceRing } from './ring.js';
import { B } from './bones.js';
import { PEOPLE_STATS } from './person.js';

const _q = new Quaternion();
const _gq = new Quaternion();
const _v = new Vector3();
const _w = new Vector3();
const MENU = new Vector3(2.7, 2.25, -1.35); // the menu board over the counter, as a customer sees it
const EXPR = { happy: { smile: 1 }, joy: { smile: 1 }, angry: { brow: 1, frown: 0.7 }, sad: { frown: 0.8, brow: -0.3 }, surprised: { brow: -1 }, disgust: { frown: 0.7, brow: 0.5 }, neutral: {} };
const sm = (x) => x * x * (3 - 2 * x);

/** Does the manifest have a child to play the family's kid? */
const hasChild = (lib) => lib.manifest.avatars.some((a) => a.age === 'child' || a.roles.includes('child'));

export function createActor(lib, { kind = 'office', seed = 0, role = null, brain = createBasicBrain, ring = true, name = null } = {}) {
  const r0 = role || kind;
  const group = new Group();
  group.name = name || (r0 === 'inspector' || r0 === 'delivery' ? `official-${r0}` : `customer-${kind}`);
  group.userData.kind = kind;
  const people = [];
  const add = (p, kid, avatarRole) => {
    group.add(p.group);
    const def = p.avatar;
    people.push({
      p, kid, props: {}, held: { right: null, left: null },
      brain: brain({ role: avatarRole, kind, seed: seed * 31 + people.length, sex: def.sex, age: def.age }),
      ctx: { phase: 'wait', mood: 'waiting', patience: 1, served: 0, quality: 'good', speaking: false, leave: null, verdict: null, events: null, t: 0 },
      bite: Math.random() * 3,
    });
  };
  const used = new Set();
  const main = lib.spawn({ role: r0, seed }, { seed });
  used.add(main.avatar.id);
  add(main, false, r0);
  if (kind === 'family' && hasChild(lib)) {
    try {
      const kid = lib.spawn({ role: 'child', seed, avoid: used }, { seed: seed + 1 });
      kid.group.position.set(0.48, 0, 0.06);
      main.group.position.x = -0.16;
      add(kid, true, 'child');
    } catch {
      /* no child loaded: the parent comes alone */
    }
  }
  const height = main.height + 0.04;
  group.userData.height = height;

  // the patience ring (one draw) and the angry steam
  const rg = ring ? createPatienceRing() : null;
  if (rg) {
    rg.mesh.position.y = 0.03;
    group.add(rg.mesh);
  }
  const steamG = new Group();
  group.add(steamG);
  const steam = [
    new Puffs(steamG, materials.steam(), 3, { x: -0.085, y: 0, z: 0, rise: 0.14, size: 0.036, speed: 0.9, drift: 0.03 }),
    new Puffs(steamG, materials.steam(), 3, { x: 0.085, y: 0, z: 0, rise: 0.14, size: 0.036, speed: 0.9, drift: 0.03 }),
  ];

  let mood = 'waiting';
  let patience = 1;
  let phase = 'wait';
  let expr = null;
  let disposed = false;
  let leaveKind = null;
  let verdict = null;
  let served = 0;
  let quality = 'good';
  let events = null;
  let ringZ = 0;
  const carried = { right: null, left: null };
  // world points the people look at / reach for (sync fills them)
  const pts = { cook: new Vector3(0, 1.55, 0), plate: new Vector3(), pay: new Vector3(), hasPlate: false, hasPay: false };

  const propFor = (q, name) => {
    if (!name) return null;
    if (!q.props[name]) q.props[name] = makeProp(name, { seed: seed + people.indexOf(q) });
    return q.props[name];
  };
  const gazePoint = (q, g, out) => {
    const p = q.p;
    p.group.getWorldPosition(_w);
    switch (g) {
      case 'cook':
        return out.copy(pts.cook);
      case 'plate':
        return pts.hasPlate ? out.copy(pts.plate) : out.set(_w.x, 0.95, _w.z + 0.7);
      case 'menu':
        return out.copy(MENU);
      case 'phone': {
        const grip = p.grip('right');
        return grip ? grip.getWorldPosition(out) : out.set(_w.x, 1.1, _w.z + 0.3);
      }
      case 'street':
        group.getWorldQuaternion(_gq);
        return out.set(Math.sin(q.ctx.t * 0.2 + seed) * 4, 1.6, -6).applyQuaternion(_gq).add(_w);
      case 'friend': {
        const other = people.find((x) => x !== q);
        return other ? other.p.bone(B.head)?.getWorldPosition(out) || out.copy(pts.cook) : out.copy(pts.cook);
      }
      case 'up':
        return out.set(_w.x, 4, _w.z + 1);
      case 'down':
        return out.set(_w.x, 0.6, _w.z + 0.8);
      default:
        return null;
    }
  };

  const api = {
    group,
    kind,
    real: true,
    people: people.map((q) => q.p),
    height,
    get mood() {
      return mood;
    },
    // ---- the old customer API
    setMood(m) {
      mood = m || 'waiting';
      expr = null;
    },
    setPatience(f) {
      patience = Math.max(0, Math.min(1, Number(f) || 0));
    },
    setExpression(n) {
      expr = EXPR[n] ? n : null;
    },
    setSpeaking(ms, intensity = 0.7) {
      main.setSpeaking(ms, intensity);
      if (people[1] && Number(ms) > 1500) people[1].p.setSpeaking(ms * 0.3, intensity * 0.6);
    },
    /** The cook's eyes (what they look at by default). */
    lookAt(v) {
      if (v && Number.isFinite(v.x + v.y + v.z)) pts.cook.copy(v);
    },
    // ---- walking people
    /** 'arrive' | 'wait' | 'eat' | 'pay' | 'leave' | 'idle' | 'walk'; `leave` = 'happy' | 'angry' | 'unpaid' when leaving. */
    setPhase(ph, leave = null) {
      phase = ph;
      if (leave) leaveKind = leave;
    },
    get phase() {
      return phase;
    },
    setMotion(speed, turn = 0) {
      for (const q of people) q.p.setMotion({ speed, turn });
    },
    setServed(n, q = 'good') {
      served = n | 0;
      quality = q || 'good';
    },
    setEvents(levels) {
      events = levels;
    },
    /** The plate (eating reaches for it) and where the note is held out over the counter (paying), in world space; null clears. */
    setPoints({ plate = null, pay = null } = {}) {
      if (plate) pts.plate.copy(plate);
      pts.hasPlate = !!plate;
      if (pay) pts.pay.copy(pay);
      pts.hasPay = !!pay;
    },
    /** The ring stays on the spot while the person steps forward to the counter (z offset of the person from the spot, in the group's frame). */
    setRingOffset(z) {
      ringZ = z;
    },
    verdict(pass) {
      verdict = pass ? 'pass' : 'fail';
    },
    /** Something the main person carries whatever the brain wants for that hand (null puts it away): the parcel of a take-away. */
    carry(side, name) {
      carried[side === 'left' ? 'left' : 'right'] = name || null;
    },
    update(dt, t, full = true) {
      if (disposed) return;
      const t0 = PEOPLE_STATS.on ? performance.now() : 0;
      const d = Math.min(0.25, Math.max(0, Number(dt) || 0));
      const ringOn = (phase === 'wait' || phase === 'pay') && (mood === 'waiting' || mood === 'paying');
      for (const q of people) {
        const c = q.ctx;
        c.phase = q.kid && (phase === 'eat' || phase === 'pay') ? 'wait' : phase;
        c.mood = mood;
        c.patience = phase === 'eat' ? 1 : patience;
        c.served = served;
        c.quality = quality;
        c.speaking = q.p.speaking;
        c.leave = leaveKind;
        c.verdict = verdict;
        c.events = events;
        c.t = t;
        const it = q.brain.update(d, c);
        const p = q.p;
        if (it.base) p.setBase(it.base, it.fade);
        if (it.gesture && it.gestureId !== q.gid) {
          q.gid = it.gestureId;
          if (p.state.speed < 0.12) p.gesture(it.gesture, it.fade, it.gestureId);
        }
        // the face: the brain's, or an expression the dialogue asked for
        if (expr) p.setFace({ smile: 0, frown: 0, brow: 0, ...EXPR[expr] });
        else p.setFace(it.face);
        if (full) {
          if (Number.isFinite(it.gazeX) && Number.isFinite(it.gazeY) && Number.isFinite(it.gazeZ)) p.lookAt(_v.set(it.gazeX, it.gazeY, it.gazeZ));
          else p.lookAt(it.gaze ? gazePoint(q, it.gaze, _v) : null);
        }
        // props: the brain's, else what the person carries anyway (a parcel), the main person only
        for (const side of ['right', 'left']) {
          const want = it.props?.[side] || (!q.kid ? carried[side] : null) || null;
          if ((q.held[side]?.name || null) !== want) {
            const prop = propFor(q, want);
            p.hold(side, prop ? prop.group : null);
            q.held[side] = prop;
          }
        }
        // eating: the right hand from the plate to the mouth and back (two-bone IK over the clip); paying: the note held out over the counter
        if (!q.kid && phase === 'eat' && pts.hasPlate && p.state.speed < 0.12) {
          q.bite += d;
          const T = 3.8;
          const k = (q.bite % T) / T;
          // reach the plate 0-.22, lift .22-.4, at the mouth .4-.62, down .62-.8, rest .8-1
          let s = 0;
          if (k < 0.22) s = 0;
          else if (k < 0.4) s = sm((k - 0.22) / 0.18);
          else if (k < 0.62) s = 1;
          else if (k < 0.8) s = 1 - sm((k - 0.62) / 0.18);
          p.mouth(_w);
          _v.copy(pts.plate);
          _v.y += 0.05;
          _v.lerp(_w, s);
          p.reach('right', _v, k > 0.85 ? 0.55 : 1);
        } else if (!q.kid && phase === 'pay' && pts.hasPay) {
          _v.copy(pts.pay);
          _v.y += 0.02 * Math.sin(t * 3);
          p.reach('right', _v, 0.95);
        } else p.reach('right', null);
        if (q.held.right?.name === 'note') q.held.right.setPatience?.(patience);
        p.update(d, t, full);
        // upright props keep the world's up
        if (full) {
          group.getWorldQuaternion(_gq);
          for (const side of ['right', 'left']) {
            const h = q.held[side];
            if (!h) continue;
            if (h.upright && h.group.parent) {
              h.group.parent.getWorldQuaternion(_q);
              h.group.quaternion.copy(_q.invert().multiply(_gq));
            }
            h.update(d, t);
          }
        }
      }
      if (rg) {
        rg.mesh.visible = ringOn;
        if (ringOn) {
          rg.mesh.position.z = -ringZ;
          rg.set(patience, t);
        }
      }
      const angry = mood === 'angry' || (phase === 'wait' && patience < 0.18);
      if (full && (angry || steamG.visible)) {
        const head = main.bone(B.head);
        if (head) {
          head.getWorldPosition(_w);
          group.worldToLocal(_w);
          steamG.position.set(_w.x, _w.y + 0.02, _w.z);
        }
        steam[0].update(t, angry);
        steam[1].update(t, angry, 0.3);
        steamG.visible = angry;
      }
      if (t0) {
        PEOPLE_STATS.ms += performance.now() - t0;
        PEOPLE_STATS.calls += people.length;
      }
    },
    get triangles() {
      return people.reduce((s, q) => s + q.p.triangles, 0);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const q of people) {
        q.p.hold('right', null);
        q.p.hold('left', null);
        for (const pr of Object.values(q.props)) pr?.dispose();
        q.p.dispose();
      }
      rg?.dispose();
      group.removeFromParent();
    },
  };
  return api;
}
