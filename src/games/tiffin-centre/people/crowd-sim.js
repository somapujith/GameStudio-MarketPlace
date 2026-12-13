// The street crowd's behaviour: where every pedestrian is, where they are going and which animation they play. Pure JS (no three.js), seeded,
// allocation-free per frame, unit-tested. Layers (game-ai skill: perceive -> decide -> path -> steer -> animate):
//   decide   a small state machine per person: walk / approach a spot / stand there / leave, wait at the kerb / cross the road in two halves
//   path     a footpath lane (z) pushed round the obstacles that stand on the footpath (poles, trees, carts, parked scooters)
//   steer    speed towards the cruise speed (~1 m/s^2), lateral speed limited, a slower person ahead is followed or passed
//   animate  a clip per state; locomotion phase advances with the ground speed (crowd-vat.js cycleRate: no foot sliding); cross-fades of 0.35 s
//
//   const sim = createCrowdSim({ count, avatars: [{ sex, age, clips: Set }], seed, traffic: { clearAhead(x, z0, z1, seconds) } })
//   sim.update(dt, { hour, rain, density })   then read sim.agents[i]: { x, z, yaw, v, scale, avatar, on, anim: { a, pa, b, pb, w }, umbrella, ... }
export const PATHS = {
  near: { z0: -5.95, z1: -4.8, kerb: -6.25 },
  far: { z0: -16.72, z1: -15.98, kerb: -15.95 },
};
export const ROAD = { nearKerb: -6.35, farKerb: -15.85, mid: -11.1, zebraX: -8.0 };
export const WRAP_X = 36;

// things that stand on the footpaths (x, z, radius): mirrors street.js (poles, lamp, trees, carts, parked scooters, crates at the kirana)
export const OBSTACLES = [
  // near footpath
  [-9, -6.2, 0.2], [11.5, -6.2, 0.2], [-22, -6.2, 0.2], [26, -6.2, 0.2], [5.4, -6.15, 0.15],
  [-15.5, -5.7, 0.4], [14.2, -5.6, 0.4], [-26, -5.7, 0.4],
  [8.2, -4.2, 0.95], [-12.5, -4.4, 0.95], [-5.4, -4.1, 0.5],
  [2.3, -4.7, 0.75], [3.0, -4.5, 0.75], [-3.9, -4.9, 0.75], [-11.2, -4.6, 0.75], [8.8, -5.0, 0.75], [14, -4.9, 0.75],
  // far footpath
  [-4, -16.1, 0.2], [16, -16.1, 0.2], [-9.5, -16.5, 0.4], [21, -16.6, 0.4],
  [-15.6, -16.5, 0.75], [-14.6, -16.5, 0.5], [-13.6, -16.5, 0.35], [19.6, -16.5, 0.75], [20.6, -16.5, 0.5], [21.9, -16.5, 0.35],
];

// places people stop at: a spot to stand on, the way they face (yaw: 0 = +z, pi = -z), the clips they may play there
export const SPOTS = [
  { id: 'panipuri-a', path: 'near', x: 7.55, z: -5.0, yaw: 0.35, clips: ['talk', 'idle', 'listen'] },
  { id: 'panipuri-b', path: 'near', x: 8.85, z: -5.05, yaw: -0.35, clips: ['idle', 'look_around', 'listen'] },
  { id: 'thela', path: 'near', x: -12.0, z: -5.2, yaw: 0.2, clips: ['idle', 'talk', 'wait'] },
  { id: 'kirana-w', path: 'far', x: -13.0, z: -16.62, yaw: Math.PI, clips: ['talk', 'idle', 'wait'] },
  { id: 'kirana-e', path: 'far', x: 22.6, z: -16.62, yaw: Math.PI, clips: ['idle', 'talk', 'phone_text'] },
  { id: 'medical-w', path: 'far', x: -10.4, z: -16.66, yaw: Math.PI, clips: ['wait', 'idle', 'phone_text'] },
  { id: 'medical-e', path: 'far', x: 30.2, z: -16.66, yaw: Math.PI, clips: ['wait', 'idle'] },
  { id: 'sweets', path: 'far', x: -5.4, z: -16.66, yaw: Math.PI, clips: ['idle', 'talk'] },
  { id: 'mobile', path: 'far', x: 15.2, z: -16.66, yaw: Math.PI, clips: ['phone_text', 'idle', 'talk'] },
  { id: 'chat-far', path: 'far', x: 2.0, z: -16.45, yaw: 2.2, clips: ['talk', 'listen', 'idle'], social: true },
  { id: 'paper', path: 'far', x: 33.5, z: -16.5, yaw: Math.PI - 0.6, clips: ['newspaper', 'idle'], elder: true },
];

// which clips stand in for a missing one
const FALLBACK = {
  walk_talk: ['walk'],
  walk_phone: ['walk'],
  walk_umbrella: ['walk'],
  walk_slow: ['walk'],
  walk_fast: ['walk'],
  listen: ['idle', 'talk'],
  look_around: ['idle', 'wait'],
  wait: ['idle', 'idle2'],
  phone_text: ['idle', 'wait'],
  newspaper: ['idle', 'wait'],
  talk: ['idle'],
  idle2: ['idle'],
  idle: ['wait'],
};

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The lane z a person keeps at `x` on `path`: their preferred z pushed clear of the obstacles near x (smoothly, over ~2 m before and after). */
export function laneZ(path, x, zPref, obstacles = OBSTACLES, body = 0.32) {
  const P = PATHS[path];
  let z = zPref;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (o[1] < P.z0 - 1.2 || o[1] > P.z1 + 1.2) continue;
    const c = o[2] + body;
    const dx = Math.abs(x - o[0]);
    if (dx > c + 2) continue;
    const w = smooth(1 - (dx - c * 0.6) / 2);
    if (w <= 0) continue;
    const dz = z - o[1];
    if (Math.abs(dz) >= c) continue;
    // pass on the side with room (the footpath edge decides), the side the person is already on when both have room
    const up = o[1] + c;
    const down = o[1] - c;
    const upOk = up <= P.z1 + 0.05;
    const downOk = down >= P.z0 - 0.05;
    const target = upOk && downOk ? (dz >= 0 ? up : down) : upOk ? up : downOk ? down : dz >= 0 ? Math.min(up, P.z1) : Math.max(down, P.z0);
    z += (target - z) * w;
  }
  return clamp(z, P.z0, P.z1);
}

const resolved = new WeakMap(); // has -> Map(name -> clip): the fallback search allocates, the crowd asks every frame

/** The first available clip of `name` and its fallbacks for an avatar whose baked clips are `has` (a Set or an object with the names). */
export function resolveClip(has, name) {
  if (has && typeof has === 'object') {
    let m = resolved.get(has);
    if (!m) resolved.set(has, (m = new Map()));
    let r = m.get(name);
    if (r === undefined) m.set(name, (r = resolveClipSlow(has, name)));
    return r;
  }
  return resolveClipSlow(has, name);
}

function resolveClipSlow(has, name) {
  const ok = (n) => (has instanceof Set ? has.has(n) : !!has?.[n]);
  if (ok(name)) return name;
  const seen = new Set([name]);
  const queue = [...(FALLBACK[name] || [])];
  while (queue.length) {
    const n = queue.shift();
    if (seen.has(n)) continue;
    seen.add(n);
    if (ok(n)) return n;
    queue.push(...(FALLBACK[n] || []));
  }
  return ok('walk') ? 'walk' : null;
}

/** People on the street by hour: thin at night, busy in the morning and evening (0.2 .. 1). */
export function densityAt(hour) {
  const h = ((hour % 24) + 24) % 24;
  const morning = smooth(1 - Math.abs(h - 9.5) / 3);
  const evening = smooth(1 - Math.abs(h - 18.5) / 3.5);
  const night = smooth((h - 22) / 1.5) + smooth((5.5 - h) / 1.5);
  return clamp(0.55 + 0.45 * Math.max(morning, evening) - 0.5 * Math.min(1, night), 0.2, 1);
}

export function createCrowdSim({ count, avatars, seed = 2026, traffic = null, fade = 0.35, clipInfo = null } = {}) {
  const rnd = mulberry(seed);
  const N = Math.max(0, count | 0);
  const A = avatars?.length ? avatars : [{ sex: 'm', age: 'adult', clips: new Set(['walk', 'idle']) }];
  // clipInfo(avatarIndex, clipName) -> { speed, dur, loop } (from the baked layout); a default walk when absent (tests)
  const info = clipInfo || ((_, n) => (n.startsWith('walk') ? { speed: 1.25, dur: 1.1, loop: true } : { speed: 0, dur: 4, loop: true }));
  const agents = [];
  const spotsTaken = new Map();
  let hourNow = 12;
  let rainNow = 0;
  let densityNow = 1;
  let crossCount = 0;
  let started = false;

  const usage = new Array(A.length).fill(0);
  // the least used avatar that fits (never `avoid`: two friends are never twins); an elder counts as busier than he is when a grown-up is
  // wanted, so elders stay a few on the street
  const pickAvatar = (want, avoid = -1) => {
    let best = -1;
    let bestScore = Infinity;
    for (let i = 0; i < A.length; i++) {
      const a = A[i];
      if (i === avoid && A.length > 1) continue;
      if (want === 'child' && a.age !== 'child') continue;
      if (want === 'adult' && a.age === 'child') continue;
      if (want === 'elder' && a.age !== 'elder' && a.age !== 'adult') continue;
      const elderTax = want === 'adult' && a.age === 'elder' ? 1 + usage[i] * 2 : 0;
      const score = usage[i] + rnd() * 0.9 + (want === 'elder' && a.age !== 'elder' ? 0.5 : 0) + elderTax;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best < 0) best = Math.floor(rnd() * A.length);
    return best;
  };

  function cruiseFor(a) {
    const age = A[a.avatar].age;
    if (age === 'child') return 1.2 + rnd() * 0.3;
    if (age === 'elder') return 0.85 + rnd() * 0.2;
    return 0.95 + rnd() * 0.5;
  }

  function setAvatar(a, want, avoid = -1) {
    if (a.avatar >= 0) usage[a.avatar]--;
    a.avatar = pickAvatar(want, avoid);
    usage[a.avatar]++;
    a.has = A[a.avatar].clips;
    a.scale = 0.96 + rnd() * 0.08;
    a.vCruise = cruiseFor(a);
  }

  function newAgent(i) {
    const a = {
      id: i, avatar: -1, has: null, on: true, path: 'near', dir: 1, x: 0, z: 0, yaw: 0, v: 0, vCruise: 1.2, zPref: 0, scale: 1,
      state: 'walk', timer: 0, spot: null, group: -1, leader: -1, slot: 0, crossStage: 0, waited: 0,
      want: 'walk', gait: 'walk', spawns: 0, seenSpawn: 0, onceClip: null, onceCool: 0, crossTo: null, dodge: 0, follow: Infinity, anim: { a: 'walk', pa: 0, b: 'walk', pb: 0, w: 1 }, umbrella: 0, umbrellaIdx: 0, phaseOff: rnd(), talker: false, kid: false,
    };
    return a;
  }

  function placeWalker(a, { x = null, path = null, dir = null } = {}) {
    a.path = path || (rnd() < 0.62 ? 'near' : 'far');
    a.dir = dir ?? (rnd() < 0.5 ? -1 : 1);
    const P = PATHS[a.path];
    // keep left-ish by direction (with spread): oncoming people use the other half of the footpath
    const half = (P.z1 - P.z0) / 2;
    const side = a.dir > 0 ? 1 : 0;
    a.zPref = P.z0 + side * half + (0.15 + rnd() * 0.7) * half;
    a.x = x ?? -WRAP_X + rnd() * 2 * WRAP_X;
    a.z = laneZ(a.path, a.x, a.zPref);
    a.yaw = a.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    a.v = a.vCruise;
    a.state = 'walk';
    a.spot = null;
    a.timer = 4 + rnd() * 20; // until the next decision (stop somewhere, cross)
  }

  // ---- build the population: walkers, a few pairs, people standing at spots ----------------------------------------------------------------------------
  for (let i = 0; i < N; i++) agents.push(newAgent(i));
  for (let i = 0; i < N; i++) {
    const a = agents[i];
    setAvatar(a, 'adult');
    placeWalker(a);
    a.anim.pa = a.anim.pb = a.phaseOff;
  }
  // pairs: every 5th person walks with the one before it (same path, direction, speed), side by side, talking
  for (let i = 4; i < N; i += 5) {
    const f = agents[i];
    const l = agents[i - 1];
    f.leader = l.id;
    l.group = f.group = l.id;
    f.path = l.path;
    f.dir = l.dir;
    f.vCruise = l.vCruise = Math.min(l.vCruise, 1.25);
    f.x = l.x - l.dir * 0.15;
    f.talker = true;
    if (f.avatar === l.avatar) setAvatar(f, 'adult', l.avatar);
    f.vCruise = l.vCruise;
  }
  // a few stand at spots from the start (the street is never a conveyor belt)
  {
    const standers = Math.min(SPOTS.length, Math.round(N * 0.18));
    for (let k = 0, i = 0; k < standers && i < N; i++) {
      const a = agents[(i * 7 + 3) % N];
      if (a.leader >= 0 || a.group >= 0 || a.state !== 'walk') continue;
      const s = SPOTS[(k * 5 + 2) % SPOTS.length];
      if (spotsTaken.has(s.id)) continue;
      if (s.elder) setAvatar(a, 'elder');
      a.path = s.path;
      a.x = s.x;
      a.z = s.z;
      a.yaw = s.yaw;
      a.v = 0;
      enterStand(a, s, 6 + rnd() * 30);
      k++;
    }
  }

  function chooseClip(a, list) {
    return resolveClip(a.has, list[Math.floor(rnd() * list.length)]);
  }

  function enterStand(a, s, seconds) {
    a.state = 'stand';
    a.spot = s;
    spotsTaken.set(s.id, a.id);
    a.timer = seconds;
    a.want = chooseClip(a, s.clips);
  }

  function leaveSpot(a) {
    if (a.spot && spotsTaken.get(a.spot.id) === a.id) spotsTaken.delete(a.spot.id);
    a.spot = null;
  }

  function respawn(a) {
    // off the end of the street: come back as somebody else, from either end
    leaveSpot(a);
    const hourKids = (hourNow > 7.5 && hourNow < 9.3) || (hourNow > 15 && hourNow < 16.6);
    const kid = a.leader < 0 && hourKids && rnd() < 0.45 && A.some((x) => x.age === 'child');
    setAvatar(a, kid ? 'child' : rnd() < 0.15 ? 'elder' : 'adult');
    a.kid = kid;
    const dir = rnd() < 0.5 ? -1 : 1;
    placeWalker(a, { x: -dir * (WRAP_X - rnd() * 2), dir, path: a.path === 'road' ? (rnd() < 0.6 ? 'near' : 'far') : a.path });
    a.spawns++;
    a.on = rnd() < densityNow;
    a.crossStage = 0;
  }

  // ---- decisions ---------------------------------------------------------------------------------------------------------------------------------------
  function decide(a) {
    if (a.leader >= 0) return; // a follower does what the leader does
    if (!a.on) {
      a.timer = 5;
      return;
    }
    const r = rnd();
    // stop at a free spot ahead on this footpath (within 4 .. 22 m)
    if (r < 0.45) {
      let best = null;
      let bestD = Infinity;
      for (const s of SPOTS) {
        if (s.path !== a.path || spotsTaken.has(s.id)) continue;
        if (s.elder && A[a.avatar].age !== 'elder') continue;
        const d = (s.x - a.x) * a.dir;
        if (d > 4 && d < 22 && d < bestD) {
          bestD = d;
          best = s;
        }
      }
      if (best) {
        a.state = 'approach';
        a.spot = best;
        spotsTaken.set(best.id, a.id);
        return;
      }
    }
    // cross the road at the zebra (someone on either footpath heading towards it)
    if (r < 0.75 && crossCount < 2 && a.group < 0) {
      const d = (ROAD.zebraX - a.x) * a.dir;
      if (d > 3 && d < 18) {
        a.state = 'toKerb';
        crossCount++;
        return;
      }
    }
    a.timer = 6 + rnd() * 18;
  }

  /** walk or walk_fast by the ground speed (hysteresis: up past 1.3x the walk's own speed, down below 1.15x). */
  function gait(a) {
    const w = info(a.avatar, 'walk');
    const f = info(a.avatar, 'walk_fast');
    if (!w || !f || !(w.speed > 0)) return 'walk';
    const r = a.v / w.speed;
    a.gait = a.gait === 'walk_fast' ? (r < 1.15 ? 'walk' : 'walk_fast') : r > 1.3 ? 'walk_fast' : 'walk';
    return a.gait;
  }

  // ---- per frame ---------------------------------------------------------------------------------------------------------------------------------------
  // Everybody moves the way they face, at a.v: the walk cycle is timed from a.v, so the planted foot stays put (a person who slid sideways to
  // change lane would skate). Steering only turns: towards the lane (at most ~20 degrees off the footpath), towards a spot.
  function drive(a, dt, yawWant, vWant, turnRate = 3) {
    const err = turnTo(a, yawWant, dt, turnRate);
    // a big turn is made slowly (a person turns on the spot rather than walking a wide arc)
    const vCap = vWant * Math.max(0.25, Math.cos(Math.min(err, Math.PI / 2)));
    const acc = vCap > a.v ? 1.0 : 1.8;
    a.v += clamp(vCap - a.v, -acc * dt, acc * dt);
    if (a.v < 0) a.v = 0;
    a.x += Math.sin(a.yaw) * a.v * dt;
    a.z += Math.cos(a.yaw) * a.v * dt;
  }

  function steerAlong(a, dt, vWant) {
    const zt = laneZ(a.path, a.x + a.dir * 0.8, a.zPref + a.dodge);
    const slope = clamp((zt - a.z) * 1.4, -0.36, 0.36); // dz per metre along the footpath
    drive(a, dt, Math.atan2(a.dir, slope), vWant, 2.5);
  }

  function turnTo(a, yaw, dt, rate = 2.5) {
    const d = wrapAngle(yaw - a.yaw);
    a.yaw = wrapAngle(a.yaw + clamp(d, -rate * dt, rate * dt));
    return Math.abs(d);
  }

  function moveTo(a, dt, tx, tz, vMax) {
    const dx = tx - a.x;
    const dz = tz - a.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) {
      // the last few centimetres: settle (no turning on a point)
      a.v = Math.max(0, a.v - 2 * dt);
      const k = Math.min(1, dt * 3);
      a.x += dx * k;
      a.z += dz * k;
      return d;
    }
    const vWant = Math.min(vMax, Math.sqrt(2 * 1.1 * Math.max(0, d - 0.03)));
    drive(a, dt, Math.atan2(dx, dz), vWant, 3);
    return d;
  }

  function separate(dt) {
    // people on the same footpath within 2.5 m ahead / behind and closer than 0.6 m sideways step aside (only sideways: no pushing back)
    for (let i = 0; i < N; i++) agents[i].dodge *= Math.max(0, 1 - dt * 0.8);
    for (let i = 0; i < N; i++) {
      const a = agents[i];
      if (!a.on || a.state !== 'walk' || a.leader >= 0) continue;
      for (let j = i + 1; j < N; j++) {
        const b = agents[j];
        if (!b.on || b.path !== a.path || b.state !== 'walk' || b.leader >= 0 || a.group >= 0 && a.group === b.group) continue;
        const dx = b.x - a.x;
        if (Math.abs(dx) > 2.6) continue;
        const dz = b.z - a.z;
        if (Math.abs(dz) > 0.62) continue;
        const push = (0.62 - Math.abs(dz)) * (1 - Math.abs(dx) / 2.6);
        const s = dz >= 0 ? 1 : -1;
        if (a.dir !== b.dir) {
          // oncoming: both keep to their side
          a.dodge = clamp(a.dodge - s * push * 1.5 * dt * 4, -0.6, 0.6);
          b.dodge = clamp(b.dodge + s * push * 1.5 * dt * 4, -0.6, 0.6);
        } else {
          // same way: the one behind follows (slows to the one ahead) or passes when the leader is much slower
          const behind = dx * a.dir > 0 ? a : b;
          const ahead = behind === a ? b : a;
          if (ahead.v < behind.vCruise - 0.15) behind.dodge = clamp(behind.dodge + (behind === a ? -s : s) * push * dt * 4, -0.6, 0.6);
          else behind.follow = Math.min(behind.follow, ahead.v);
        }
      }
    }
  }

  function update(dt, env = {}) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    if (env.hour !== undefined) hourNow = env.hour;
    rainNow = env.rain || 0;
    densityNow = env.density ?? densityAt(hourNow);
    if (!started) {
      // the hour is known now: thin the street to its density (a night street does not start full and empty out as people wrap round)
      started = true;
      for (const a of agents) if (a.leader < 0) a.on = a.state === 'stand' ? rnd() < Math.max(0.4, densityNow) : rnd() < densityNow;
    }
    for (let i = 0; i < N; i++) agents[i].follow = Infinity;
    separate(dt);
    for (let i = 0; i < N; i++) {
      const a = agents[i];
      if (a.leader >= 0) continue;
      stepLeader(a, dt);
    }
    for (let i = 0; i < N; i++) {
      const a = agents[i];
      if (a.leader >= 0) stepFollower(a, agents[a.leader], dt);
    }
    for (let i = 0; i < N; i++) animate(agents[i], dt);
  }

  function stepLeader(a, dt) {
    const hurry = 1 + 0.25 * rainNow;
    switch (a.state) {
      case 'walk': {
        steerAlong(a, dt, Math.min(a.vCruise * hurry, a.follow));
        a.timer -= dt;
        if (a.timer <= 0) decide(a);
        if (a.x > WRAP_X || a.x < -WRAP_X) respawn(a);
        a.want = rainNow > 0.3 ? 'walk_umbrella' : a.talker || a.group >= 0 ? 'walk_talk' : gait(a);
        break;
      }
      case 'approach': {
        const s = a.spot;
        // walk along the lane until ~1.5 m before the spot, then head straight onto it
        const ahead = (s.x - a.x) * a.dir;
        if (ahead > 1.6) {
          steerAlong(a, dt, Math.min(a.vCruise, Math.max(0.55, ahead * 0.5)));
          a.want = 'walk';
        } else {
          const d = moveTo(a, dt, s.x, s.z, 0.7);
          a.want = 'walk';
          if (d < 0.06 && a.v < 0.08) {
            a.v = 0;
            enterStand(a, s, 6 + rnd() * 16);
          }
        }
        break;
      }
      case 'stand': {
        a.v = 0;
        turnTo(a, a.spot ? a.spot.yaw : a.yaw, dt, 2);
        a.timer -= dt;
        // a long stand changes what the person does now and then (idle -> phone -> look around)
        if (a.spot && a.timer > 2 && rnd() < dt / 9) a.want = chooseClip(a, a.spot.clips);
        if (a.timer <= 0) {
          leaveSpot(a);
          a.state = 'walk';
          a.dir = rnd() < 0.7 ? a.dir || 1 : -a.dir || -1;
          const P = PATHS[a.path];
          a.zPref = clamp(a.z, P.z0, P.z1);
          a.timer = 8 + rnd() * 20;
        }
        break;
      }
      case 'toKerb': {
        const P = PATHS[a.path];
        const kx = ROAD.zebraX + (a.path === 'near' ? -0.6 : 0.6) + (a.id % 3) * 0.35;
        const ahead = (kx - a.x) * a.dir;
        if (ahead > 1.4) {
          steerAlong(a, dt, a.vCruise);
          a.want = 'walk';
        } else {
          const d = moveTo(a, dt, kx, P.kerb, 0.8);
          a.want = 'walk';
          if (d < 0.08) {
            a.state = 'kerb';
            a.crossTo = a.path === 'near' ? 'far' : 'near';
            a.v = 0;
            a.waited = 0;
            a.crossStage = 0;
          }
        }
        break;
      }
      case 'kerb': {
        // face the road, look both ways, go when the half of the road in front is clear for long enough to cross it
        const toFar = a.crossTo === 'far';
        turnTo(a, toFar ? Math.PI : 0, dt, 2.2);
        a.waited += dt;
        a.want = a.waited < 1.2 ? 'idle' : 'look_around';
        const z0 = a.z;
        const z1 = ROAD.mid;
        const secs = Math.abs(z1 - z0) / 1.45 + 1.2;
        const clear = !traffic || traffic.clearAhead(a.x, Math.min(z0, z1), Math.max(z0, z1), secs);
        if (a.waited > 1.5 && clear) {
          a.state = 'cross';
          a.crossStage = 1;
          a.path = 'road';
          a.waited = 0;
        } else if (a.waited > 35) {
          // gives up and walks on
          crossCount = Math.max(0, crossCount - 1);
          a.state = 'walk';
          a.path = toFar ? 'near' : 'far';
          a.timer = 10 + rnd() * 10;
          const P = PATHS[a.path];
          a.zPref = (P.z0 + P.z1) / 2;
          a.yaw = a.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        }
        break;
      }
      case 'cross': {
        // stage 1: kerb -> the centre line; stage 2 (after a wait if the far half is busy): centre -> the far kerb
        const goingFar = a.crossTo === 'far';
        const zEnd = a.crossStage === 1 ? ROAD.mid + (goingFar ? 0.25 : -0.25) : goingFar ? PATHS.far.kerb - 0.15 : PATHS.near.kerb + 0.15;
        const d = moveTo(a, dt, a.x, zEnd, 1.45 * (1 + 0.15 * rainNow));
        a.want = 'walk_fast';
        if (d < 0.1) {
          if (a.crossStage === 1) {
            const z0 = ROAD.mid;
            const z1 = goingFar ? ROAD.farKerb : ROAD.nearKerb;
            const clear = !traffic || traffic.clearAhead(a.x, Math.min(z0, z1), Math.max(z0, z1), Math.abs(z1 - z0) / 1.45 + 1);
            a.waited += dt;
            if (clear || a.waited > 20) {
              a.crossStage = 2;
              a.waited = 0;
            } else {
              a.v = 0;
              a.want = 'look_around';
            }
          } else {
            crossCount = Math.max(0, crossCount - 1);
            a.path = goingFar ? 'far' : 'near';
            const P = PATHS[a.path];
            a.zPref = P.z0 + rnd() * (P.z1 - P.z0);
            a.dir = rnd() < 0.5 ? -1 : 1;
            a.state = 'walk';
            a.crossStage = 0;
            a.timer = 12 + rnd() * 15;
          }
        }
        break;
      }
      default:
        a.state = 'walk';
    }
  }

  function stepFollower(a, l, dt) {
    a.on = l.on;
    a.path = l.path;
    a.dir = l.dir;
    a.state = l.state === 'stand' ? 'stand' : 'walk';
    if (l.state === 'stand' || (l.state === 'approach' && l.v < 0.3)) {
      // stand next to the leader, facing them a little: a chat
      const side = l.path === 'far' ? 1 : -1;
      const tx = l.x + Math.cos(l.yaw) * 0.62 * side;
      const tz = l.z - Math.sin(l.yaw) * 0.62 * side;
      const d = moveTo(a, dt, tx, tz, 0.8);
      if (d < 0.1 && a.v < 0.05) {
        a.v = 0;
        turnTo(a, Math.atan2(l.x - a.x, l.z - a.z) * 0.6 + l.yaw * 0.4, dt, 2);
      }
      a.want = d < 0.15 ? (l.want === 'talk' ? 'listen' : 'talk') : 'walk';
      return;
    }
    if (l.path === 'road' || l.state === 'kerb' || l.state === 'toKerb' || l.state === 'cross') {
      a.on = false; // (pairs never cross: the leader's state machine skips crossing for groups)
    }
    // walk at the leader's side: same x (a little behind), 0.55 m towards the shops; matched speed, steering only by turning (see drive)
    const P = PATHS[l.path] || PATHS.near;
    const tz = clamp(l.z + (l.path === 'near' ? 0.55 : -0.55), P.z0, P.z1);
    const tx = l.x - l.dir * 0.1;
    const ex = (tx - a.x) * l.dir;
    if (a.seenSpawn !== l.spawns || Math.abs(a.x - l.x) > 4 || Math.abs(a.z - tz) > 1.5) {
      // the leader came back on the street as somebody new (or the pair got split): the friend comes along, at its side
      if (a.seenSpawn !== l.spawns) {
        // the friend of a schoolkid is a schoolkid, the friend of a grown-up a grown-up
        setAvatar(a, l.kid ? 'child' : 'adult', l.avatar);
        a.kid = l.kid;
      }
      a.seenSpawn = l.spawns;
      a.x = tx;
      a.z = tz;
      a.yaw = l.yaw;
      a.v = l.v;
      a.spawns++;
    }
    const vWant = clamp(l.v + ex * 0.8, 0, l.v + 0.4);
    const slope = clamp((tz - a.z) * 1.4, -0.36, 0.36);
    drive(a, dt, Math.atan2(l.dir, slope), vWant, 2.5);
    a.want = rainNow > 0.3 ? 'walk_umbrella' : 'walk_talk';
  }

  // ---- animation: the wanted clip, cross-faded; locomotion phase from the ground speed ------------------------------------------------------------------
  function rateOf(a, clip) {
    const c = info(a.avatar, clip);
    if (!c) return 0;
    if (c.speed > 0) {
      // a person scaled by s takes strides s times as long: the cycle advances v / (speed * dur * s) a second (no foot sliding)
      const stride = c.speed * c.dur * (a.scale || 1);
      return stride > 1e-4 ? a.v / stride : 0;
    }
    return 1 / Math.max(0.2, c.dur);
  }

  function animate(a, dt) {
    const an = a.anim;
    let want = resolveClip(a.has, a.want) || an.a;
    // a one-shot (look_around) plays once, then its fallback holds for a while before it may play again
    if (a.onceCool > 0) a.onceCool -= dt;
    if (want === an.a && info(a.avatar, want)?.loop === false && an.pa >= 1) {
      a.onceClip = want;
      a.onceCool = 5 + rnd() * 5;
    }
    if (a.onceCool > 0 && want === a.onceClip) want = resolveClip(a.has, FALLBACK[want]?.[0] || 'idle') || want;
    if (want !== an.a) {
      // start a cross-fade: the current clip becomes B and keeps playing under the fade
      an.b = an.a;
      an.pb = an.pa;
      an.a = want;
      const c = info(a.avatar, want);
      const loco = c && c.speed > 0;
      // a new locomotion clip starts in step with the old one (both are cycles from the same contact), a gesture or idle from a random place
      an.pa = loco && info(a.avatar, an.b)?.speed > 0 ? an.pb : c && c.loop === false ? 0 : a.phaseOff + rnd() * 0.5;
      an.w = 0;
    }
    an.pa += dt * rateOf(a, an.a);
    if (an.w < 1) {
      an.pb += dt * rateOf(a, an.b);
      an.w = Math.min(1, an.w + dt / fade);
    }
    const umbr = rainNow > 0.25 && (a.state !== 'stand' || a.spot?.path === 'near') ? 1 : 0;
    a.umbrella += clamp(umbr - a.umbrella, -dt * 1.5, dt * 1.5);
  }

  return {
    agents,
    update,
    get spotsTaken() {
      return spotsTaken;
    },
    /** People on the road now (for the traffic to yield to): [{ x, z }] written into `out`. */
    crossers(out = []) {
      out.length = 0;
      for (const a of agents) if (a.on && a.path === 'road') out.push(a);
      return out;
    },
    stats() {
      const by = {};
      for (const a of agents) by[a.state] = (by[a.state] || 0) + 1;
      return { count: N, states: by, crossing: crossCount };
    },
  };
}
