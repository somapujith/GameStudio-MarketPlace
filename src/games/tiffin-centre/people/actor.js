// A customer (or the rider, the inspector) made of real people: the Person(s) (a family brings its child), each driven by a brain (people/brain.js, the
// brain stream's), plus what the game shows around them: the patience ring at the feet, the glowing rupee note while paying, steam from the ears when
// furious, props in the hands.
// It keeps the old procedural customer's API (models/customers.js: setMood, setPatience, setExpression, setSpeaking, lookAt, update, dispose, triangles,
// group, kind) so scene/sync.js treats both alike, and adds what walking people need: setPhase, setPlaces, pose, setServed, setPoints, verdict, carry.
//
// With the real brain (`drives` true) the brain also MOVES the person: it walks the approach from ctx.self to ctx.spot, stands, takes its leave and walks
// to ctx.exit; `actor.pose` ({ x, z, yaw, arrived, done }) is where the main person is, and the caller puts the actor's group there. With the stand-in
// brain (intents.js) the caller moves the group itself (walkpath.js) and tells the actor the speed (setMotion).
//
//   createActor(lib, { kind, seed, role, brain, ring }) -> Actor (group FACES +z, origin between the feet)
import { Group, Quaternion, Vector3 } from 'three';
import { Puffs } from '../models/fx.js';
import { materials } from '../models/util.js';
import { createBrain, setClipDurations } from './brain.js';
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
// the brain's role names for ours
const BRAIN_ROLE = { delivery: 'rider', child: 'family-kid' };
const OUTCOME = { happy: 'paid', angry: 'angry', unpaid: 'unpaid' };
const SIDES = ['right', 'left'];

/** Does the manifest have a child to play the family's kid? */
const hasChild = (lib) => lib.manifest.avatars.some((a) => a.age === 'child' || a.roles.includes('child'));

/** One ctx per person (brain contract): every key present from the start, numbers always numbers (the brain's reads stay monomorphic). */
function makeCtx(events) {
  return {
    phase: 'wait', mood: 'waiting', patience: 1, served: 0, quality: 'good', speaking: 0, events, companions: [], neighbours: [],
    cook: { x: 0, z: 0 }, self: { x: 0, z: 0, yaw: 0 }, spot: { x: NaN, z: NaN }, exit: { x: NaN, z: NaN }, hasExit: false, t: 0,
    got: [], extra: false, regular: false, parcel: false, outcome: null, verdict: null, speed: 0, work: null, cheer: 0, covered: false, leave: null,
  };
}

let durationsFor = null;

export function createActor(lib, { kind = 'office', seed = 0, role = null, brain = createBrain, ring = true, name = null, avoid = null } = {}) {
  // one-shots last as long as the real takes (once per library)
  if (lib.manifest?.clips && durationsFor !== lib.manifest) {
    durationsFor = lib.manifest;
    setClipDurations(lib.manifest.clips);
  }
  const r0 = role || kind;
  const drives = brain === createBrain;
  const group = new Group();
  group.name = name || (r0 === 'inspector' || r0 === 'delivery' ? `official-${r0}` : `customer-${kind}`);
  group.userData.kind = kind;
  const NO_EVENTS = { rain: 0, power: 0, cricket: 0, festival: 0 };
  const people = [];
  const add = (p, kid, avatarRole) => {
    group.add(p.group);
    const def = p.avatar;
    const br = brain({ role: BRAIN_ROLE[avatarRole] || avatarRole, kind: avatarRole === 'child' ? 'family' : kind, seed: seed * 31 + people.length + 1, sex: def.sex, age: def.age, hz: lib.knobs?.brainHz || 20 });
    people.push({ p, kid, props: {}, held: { right: null, left: null }, brain: br, ctx: makeCtx(NO_EVENTS), it: null, bite: (seed % 7) * 0.5, gid: null });
  };
  const used = new Set();
  const main = lib.spawn({ role: r0, seed, avoid }, { seed });
  used.add(main.avatar.id);
  if (avoid) for (const id of avoid) used.add(id);
  add(main, false, r0);
  if (kind === 'family' && hasChild(lib)) {
    try {
      const kid = lib.spawn({ role: 'child', seed, avoid: used }, { seed: seed + 1 });
      kid.group.position.set(0.48, 0, 0.06);
      main.group.position.x = drives ? 0 : -0.16;
      add(kid, true, 'child');
      people[0].ctx.companions.push(people[1].brain);
      people[1].ctx.companions.push(people[0].brain);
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
  steamG.visible = false;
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
  let events = NO_EVENTS;
  let ringZ = 0;
  let cheer = 0;
  let flags = { parcel: false, regular: false };
  const got = [];
  const carried = { right: null, left: null };
  // world points the people look at / reach for (sync fills them)
  const pts = { cook: new Vector3(0, 1.55, 0), plate: new Vector3(), pay: new Vector3(), hasPlate: false, hasPay: false };
  const pose = { x: 0, z: 0, yaw: 0, arrived: false, done: false };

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
      case 'stall':
        return out.set(_w.x * 0.5, 1.1, -1.1);
      default:
        return null;
    }
  };
  const propName = (q, name) => (name === 'bag' && (r0 === 'delivery') ? 'delivery-bag' : name);

  const api = {
    group,
    kind,
    real: true,
    /** True when the brain walks the person (read `pose`); false with the stand-in brain (the caller moves the group). */
    drives,
    people: people.map((q) => q.p),
    height,
    /** The main person's brain (neighbours: sync passes the brains at the next spots to each other). */
    get brain() {
      return people[0].brain;
    },
    get mood() {
      return mood;
    },
    /** Where the brain has the main person now: { x, z, yaw, arrived (at the counter), done (walked off: remove me) }. */
    pose,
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
    /**
     * Where the brain walks from / to (world): `self` { x, z, yaw } the start (read once, at the brain's first update), `spot` { x, z } where they stand at the
     * counter, `exit` { x, z } where they walk off to. The family's child gets its own places beside the parent's.
     */
    setPlaces({ self = null, spot = null, exit = null } = {}) {
      for (let i = 0; i < people.length; i++) {
        const c = people[i].ctx;
        const ox = i ? 0.45 : 0;
        const oz = i ? 0.05 : 0;
        if (self) {
          c.self.x = self.x + (i ? -0.5 * Math.sign((spot?.x ?? self.x) - self.x || 1) : 0);
          c.self.z = self.z - (i ? 0.4 : 0);
          c.self.yaw = self.yaw ?? 0;
        }
        if (spot) {
          c.spot.x = spot.x + ox;
          c.spot.z = spot.z + oz;
        }
        if (exit) {
          c.exit.x = exit.x + ox;
          c.exit.z = exit.z - oz;
          c.hasExit = true;
        }
      }
      if (self) {
        pose.x = self.x;
        pose.z = self.z;
        pose.yaw = self.yaw ?? 0;
      }
    },
    setMotion(speed, turn = 0) {
      for (const q of people) q.p.setMotion({ speed, turn });
    },
    /** How many dishes they have got (`n`), the quality of the last, and the dish ids (drinks: a glass instead of the plate). */
    setServed(n, q = 'good', dishes = null) {
      served = n | 0;
      quality = q || 'good';
      if (dishes) {
        got.length = 0;
        for (const d of dishes) got.push(d);
      }
    },
    setEvents(levels) {
      events = levels || NO_EVENTS;
    },
    /** A take-away (`parcel`), a regular. */
    setFlags(f = {}) {
      flags = { parcel: !!f.parcel, regular: !!f.regular };
    },
    /** The cook's combo / a moment worth a cheer. */
    cheer() {
      cheer++;
    },
    /** The brains at the next spots (the brain chats with them, never fidgets in step with them). */
    setNeighbours(list) {
      const c = people[0].ctx;
      c.neighbours.length = 0;
      if (list) for (const b of list) if (b && b !== people[0].brain) c.neighbours.push(b);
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
    /** The prop the main person holds in a hand now ('glass', 'note' ...), or null. */
    holding(side = 'right') {
      return people[0].held[side === 'left' ? 'left' : 'right']?.name || null;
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
      for (let i = 0; i < people.length; i++) {
        const q = people[i];
        const c = q.ctx;
        const p = q.p;
        c.phase = q.kid && !drives && (phase === 'eat' || phase === 'pay') ? 'wait' : phase === 'arrive' && drives ? 'wait' : phase;
        c.mood = mood;
        c.patience = phase === 'eat' ? 1 : patience;
        c.served = served;
        c.quality = quality;
        c.speaking = drives ? p.speakingMs : p.speaking;
        c.leave = leaveKind;
        c.outcome = leaveKind ? OUTCOME[leaveKind] || 'paid' : null;
        c.verdict = verdict;
        c.events = events;
        c.cook.x = pts.cook.x;
        c.cook.z = pts.cook.z;
        c.got = got;
        c.parcel = flags.parcel;
        c.regular = flags.regular;
        c.cheer = cheer;
        c.extra = !!lib.extraLoaded?.();
        c.t = t;
        const it = q.brain.update(d, c);
        q.it = it;
        // clips: the base (a walk / turn clip while the brain walks), a one-shot gesture once per id
        if (drives) {
          p.setTurn?.(it.base && it.base.startsWith('turn_') ? it.base : null, it.turnDur);
          // (a turn clip the library does not have yet, e.g. turn_180: the feet step on the walk clip while the path turns the body)
          const turnNoClip = it.base && it.base.startsWith('turn_') && !lib.hasClip(p.sex, it.base);
          p.setMotion({ speed: it.speed || 0, turn: turnNoClip ? it.turning || 1 : 0 });
        }
        if (it.base) p.setBase(it.base, it.fade);
        if (it.gesture && it.gestureId !== q.gid) {
          q.gid = it.gestureId;
          if (p.speed < 0.12) p.gesture(it.gesture, it.fade, it.gestureId);
        } else if (!it.gesture) q.gid = it.gestureId;
        // the face: the brain's, or an expression the dialogue asked for
        if (expr) p.setFace({ smile: 0, frown: 0, brow: 0, ...EXPR[expr] });
        else p.setFace(it.face);
        if (full) {
          if (Number.isFinite(it.gazeX) && Number.isFinite(it.gazeY) && Number.isFinite(it.gazeZ)) p.lookAt(_v.set(it.gazeX, it.gazeY, it.gazeZ));
          else p.lookAt(it.gaze ? gazePoint(q, it.gaze, _v) : null);
        }
        // props: the brain's, else what the person carries anyway (a parcel), the main person only
        for (let s = 0; s < 2; s++) {
          const side = SIDES[s];
          const want = propName(q, it.props?.[side] || (!q.kid ? carried[side] : null) || null);
          if ((q.held[side]?.name || null) !== want) {
            const prop = propFor(q, want);
            p.hold(side, prop ? prop.group : null);
            q.held[side] = prop;
          }
        }
        // the right arm: eating (hand plate -> mouth -> plate, the brain's bite cycle or our own), paying (the note held out over the counter)
        const arm = it.arm;
        const eating = arm ? arm.mode === 'eat' : !q.kid && phase === 'eat';
        const paying = arm ? arm.mode === 'pay' : !q.kid && phase === 'pay';
        if (eating && pts.hasPlate && p.speed < 0.12) {
          let s = 0;
          if (arm) s = arm.t;
          else {
            q.bite += d;
            const k = (q.bite % 3.8) / 3.8;
            s = k < 0.22 ? 0 : k < 0.4 ? sm((k - 0.22) / 0.18) : k < 0.62 ? 1 : k < 0.8 ? 1 - sm((k - 0.62) / 0.18) : 0;
          }
          p.mouth(_w);
          _v.copy(pts.plate);
          _v.y += 0.05;
          _v.lerp(_w, s);
          p.reach('right', _v, 1);
        } else if (paying && pts.hasPay) {
          _v.copy(pts.pay);
          _v.y += 0.02 * Math.sin(t * 3);
          p.reach('right', _v, arm ? Math.max(0.05, arm.t) * 0.95 : 0.95);
        } else p.reach('right', null);
        if (q.held.right?.name === 'note') q.held.right.setPatience?.(patience);
      }
      // where the brain has them: the actor's group follows the main person (the caller places it), the child stands where its brain says
      if (drives) {
        const m = people[0].it;
        pose.x = m.x;
        pose.z = m.z;
        pose.yaw = m.yaw;
        pose.arrived = !!m.arrived;
        pose.done = !!m.done && (!people[1] || !!people[1].it?.done);
        for (let i = 1; i < people.length; i++) {
          const k = people[i].it;
          const dx = k.x - m.x;
          const dz = k.z - m.z;
          const c = Math.cos(-m.yaw);
          const s = Math.sin(-m.yaw);
          people[i].p.group.position.set(dx * c + dz * s, 0, -dx * s + dz * c);
          people[i].p.group.rotation.y = k.yaw - m.yaw;
        }
      }
      for (const q of people) {
        q.p.update(d, t, full);
        // upright props keep the world's up
        if (full) {
          group.getWorldQuaternion(_gq);
          for (let s = 0; s < 2; s++) {
            const h = q.held[SIDES[s]];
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

export { createBasicBrain };
