// The run state machine (RUN agent). PURE: no ctx, no sim, no three, no DOM, no Math.random / Date.now. The flow (flow.js)
// sequences it against the sim, the transitions and the menus; this file only decides what happens and keeps the numbers.
//
// Slice 1: hall -> Paataala arrival (depth 0: Vishasura + the first blessing shrine) -> 3 combat chambers (depth 1..3)
// -> the sealed gate -> back to the hall. Death at any point banks Punya and Ashtadhatu and returns to the hall.
import BAL from '../data/balance.json';
import { REALMS } from '../game/config.js';
import { arrivalChamber, combatChamber, hallChamber } from './chambers.js';
import { arrivalPlate, pickRoom, plateId } from './rooms.js';
import { BY_ID, applySoma, makeOffer, modsFor, pickGiver, somaOffer, takeBlessing } from './blessings.js';
import { chamberPay, makeDoorReward, rewardAmount, rewardLabel, rollDoorCount, rollDoors } from './rewards.js';
import { emberById, emberOffer, emberParts, equipWeapon, forgeSnapshot, unlockWeapon } from './forge.js';

export const SLICE = Object.freeze({ realm: 'paataala', realmIndex: 0, chambers: 3 });
const REALM_CFG = BAL.run.realms;

export function defaultMeta() {
  return {
    punya: 0,
    ashtadhatu: 0,
    upgrades: { health: 0, dash: 0, gem: 0, damage: 0 },
    records: { runs: 0, deaths: 0, victories: 0, sliceClears: 0, bestDepth: 0, bestTime: 0, kills: 0 },
    forge: { unlocked: ['khadga'], equipped: 'khadga' },
  };
}

const num = (v, d = 0) => (Number.isFinite(v) && v >= 0 ? v : d);

/** Meta progress read back from the save (always well-formed, whatever is stored). */
export function loadMeta(save) {
  const m = defaultMeta();
  const raw = save?.get?.('meta', null);
  if (!raw || typeof raw !== 'object') return m;
  m.punya = num(raw.punya);
  m.ashtadhatu = num(raw.ashtadhatu);
  for (const k of Object.keys(m.records)) m.records[k] = num(raw.records?.[k]);
  for (const k of Object.keys(m.upgrades)) m.upgrades[k] = num(raw.upgrades?.[k]);
  const unlocked = Array.isArray(raw.forge?.unlocked) ? raw.forge.unlocked.filter((x) => typeof x === 'string') : [];
  m.forge.unlocked = [...new Set(['khadga', ...unlocked])];
  m.forge.equipped = m.forge.unlocked.includes(raw.forge?.equipped) ? raw.forge.equipped : 'khadga';
  return m;
}

function idleState() {
  return {
    phase: 'title',
    realm: 'hall',
    realmIndex: 0,
    depth: 0,
    doors: [],
    reward: null,
    offer: null,
    offerKind: null,
    blessings: [],
    embers: [],
    gold: 0,
    punya: 0,
    ashtadhatu: 0,
    kills: 0,
    startedAt: 0,
    time: 0,
    distance: 0,
    chambers: 0,
    inRun: false,
    elite: false,
    pity: 0,
    forgesRun: 0,
    forgesRealm: 0,
    summary: null,
  };
}

/** Score for the solo run API: 100 a chamber, 10 a foe, 500 for reaching the sealed gate. */
export function runScore({ chambers = 0, kills = 0, reason = 'dead' } = {}) {
  return chambers * 100 + kills * 10 + (reason === 'slice-end' ? 500 : 0);
}

export function createRun({ rng, emit = () => {}, save = null } = {}) {
  if (!rng) throw new Error('createRun needs an rng');
  const meta = loadMeta(save);
  const state = idleState();
  let forgeCache = null;
  const hall = hallChamber();

  const persist = () => {
    save?.set?.('meta', meta);
    forgeCache = null;
    emit('meta', { meta });
  };
  const seed = () => rng.int(1, 0x7fffffff);
  const realmCfg = () => REALM_CFG[state.realmIndex] || REALM_CFG[0];

  const run = {
    state,
    meta,
    hall,
    /** The chamber the prince is in (or about to enter). */
    chamber: hall,
    get realmName() {
      return REALMS[state.realm]?.name || '';
    },

    /** Leave the run state for the hall (after the summary). Run-only currencies were banked by finish(). */
    toHallState() {
      const summary = state.summary;
      Object.assign(state, idleState(), { phase: 'hall', summary });
      run.chamber = hall;
      return hall;
    },

    /** Start a run: the Paataala arrival with the first blessing shrine (balance.json run.first_reward). */
    startRun() {
      Object.assign(state, idleState(), { phase: 'chamber', realm: SLICE.realm, realmIndex: SLICE.realmIndex, depth: 0, inRun: true });
      meta.records.runs += 1;
      persist();
      const giver = pickGiver(rng);
      const arrivalDoors = rollDoorCount(rng);
      const ch = arrivalChamber(seed(), { doors: arrivalDoors, reward: makeDoorReward('blessing', { giver }), plate: arrivalPlate(arrivalDoors) });
      run.chamber = ch;
      emit('run:begin', { realm: state.realm });
      return ch;
    },

    /** The chamber is clear: pay the chamber Punya and gold (combat only) and place its reward. */
    clearChamber() {
      if (state.phase !== 'chamber') return false;
      const ch = run.chamber;
      state.phase = 'cleared';
      if (ch.kind === 'combat' || ch.kind === 'elite') {
        const pay = chamberPay(rng, state.realmIndex);
        state.chambers += 1;
        state.punya += pay.punya;
        state.gold += pay.gold;
        emit('run:cleared', { depth: state.depth, chambers: state.chambers, punya: pay.punya, gold: pay.gold });
      }
      if (ch.reward) {
        const at = ch.rewardAt || { x: 0, z: 0 };
        state.reward = { ...ch.reward, x: at.x, z: at.z, taken: false, amount: rewardAmount(rng, ch.reward.type, state.realmIndex, ch.reward.elite) };
        emit('run:reward-ready', { reward: state.reward });
      }
      return true;
    },

    /**
     * Take the placed reward. hp / maxHp: the prince's health now. -> { kind: 'offer' } (a choice is on screen),
     * { kind: 'heal', hp, amount } (the caller sets the sim's health), { kind: 'gain', type, amount } or null.
     */
    collectReward({ hp = 0, maxHp = 100 } = {}) {
      const r = state.reward;
      if (!r || r.taken || state.offer || state.phase !== 'cleared') return null;
      let offer = null;
      if (r.type === 'blessing') offer = makeOffer(rng, { giver: r.giver, depth: state.depth, held: state.blessings, rolls: r.elite ? BAL.run.elite.blessing_rarity_rolls : 1 });
      else if (r.type === 'soma') offer = somaOffer(state.blessings, r.amount || 1);
      else if (r.type === 'forge') offer = emberOffer(rng, state.embers, meta.forge.equipped);
      if (offer) {
        if (!offer.length) return run.markTaken({ kind: 'gain', type: r.type, amount: 0 });
        state.offer = offer;
        state.offerKind = r.type === 'blessing' ? 'blessing' : r.type;
        state.phase = 'offer';
        emit('run:offer', { offer, kind: state.offerKind, giver: r.giver || null });
        return { kind: 'offer' };
      }
      if (r.type === 'lotus') {
        const amount = Math.round(maxHp * (r.amount || BAL.economy.lotus_heal));
        return run.markTaken({ kind: 'heal', type: 'lotus', hp: Math.min(maxHp, hp + amount), amount });
      }
      if (r.type === 'punya') state.punya += r.amount;
      else if (r.type === 'gold') state.gold += r.amount;
      else if (r.type === 'ashtadhatu') state.ashtadhatu += r.amount;
      return run.markTaken({ kind: 'gain', type: r.type, amount: r.amount });
    },

    markTaken(result) {
      if (state.reward) state.reward = { ...state.reward, taken: true };
      emit('run:reward', { kind: state.reward?.kind, type: state.reward?.type, amount: result?.amount ?? state.reward?.amount ?? 0, x: state.reward?.x, z: state.reward?.z });
      return result;
    },

    /** Pick a card of the offer on screen. Returns the card (null when it is not on offer). */
    chooseCard(id) {
      const card = state.offer?.find((c) => c.id === id);
      if (!card) return null;
      const kind = state.offerKind;
      if (kind === 'blessing') {
        state.blessings = takeBlessing(state.blessings, card);
        emit('run:blessing', { blessing: state.blessings.find((b) => b.id === id) || card, replaced: card.replaces || null });
      } else if (kind === 'soma') {
        state.blessings = applySoma(state.blessings, id, state.reward?.amount || 1);
        emit('run:soma', { blessing: state.blessings.find((b) => b.id === id) });
      } else if (kind === 'forge') {
        state.embers = [...state.embers, id];
        state.forgesRun += 1;
        state.forgesRealm += 1;
        emit('run:ember', { ember: card });
      }
      state.offer = null;
      state.offerKind = null;
      state.phase = 'cleared';
      run.markTaken({ amount: 1 });
      return card;
    },

    /** Debug / fallback: add a blessing without an offer. */
    giveBlessing(id, rarity = 'common') {
      const it = BY_ID[id];
      if (!it) return false;
      state.blessings = takeBlessing(state.blessings, { id, rarity });
      emit('run:blessing', { blessing: state.blessings.find((b) => b.id === id) });
      return true;
    },

    /** Open the exits: roll the door rewards (rules of rewards.js), or the sealed gate after the slice's last chamber. */
    openDoors({ hpFrac = 1 } = {}) {
      const ch = run.chamber;
      if (state.depth >= SLICE.chambers) {
        const gate = ch.exits.find((e) => e.sealed) || ch.exits[0];
        state.doors = gate ? [{ exitId: gate.id, reward: { kind: 'sealed', type: 'sealed', elite: false } }] : [];
      } else {
        const { rewards, pity } = rollDoors(rng, {
          k: ch.exits.length,
          hpFrac,
          hasBlessing: state.blessings.length > 0,
          nextIndex: state.depth + 1,
          forgesRun: state.forgesRun,
          forgesRealm: state.forgesRealm,
          realmIndex: state.realmIndex,
          pity: state.pity,
          realm: realmCfg(),
        });
        state.pity = pity;
        state.doors = ch.exits.map((e, i) => ({ exitId: e.id, reward: rewards[i] })).filter((d) => d.reward);
      }
      emit('run:doors', { doors: state.doors });
      return state.doors;
    },

    /** Go through a door: the next combat chamber (null for a sealed or unknown door). */
    nextChamber(exitId) {
      const door = state.doors.find((d) => d.exitId === exitId);
      if (!door || door.reward.type === 'sealed') return null;
      state.depth += 1;
      const last = state.depth >= SLICE.chambers;
      const doors = last ? 1 : rollDoorCount(rng);
      // a room from the realm's painted catalogue (run/rooms.js); the fights inside still come from the run's seed
      const room = pickRoom(rng, state.realm, state.lastRoom);
      state.lastRoom = room.id;
      const ch = combatChamber(seed(), {
        realm: state.realm,
        depth: state.depth,
        elite: !!door.reward.elite,
        doors,
        last,
        reward: { ...door.reward },
        layoutSeed: room.layoutSeed,
        gold: room.gold,
        plate: plateId(room, { doors, last }),
      });
      run.chamber = ch;
      state.phase = 'chamber';
      state.elite = !!door.reward.elite;
      state.doors = [];
      state.reward = null;
      emit('run:door', { exitId, reward: door.reward, label: rewardLabel(door.reward) });
      return ch;
    },

    /** Debug: jump straight into combat chamber `depth` (a blessing behind it). */
    jumpTo(depth) {
      if (!state.inRun) run.startRun();
      state.depth = Math.max(1, Math.min(SLICE.chambers, depth)) - 1;
      state.doors = [{ exitId: 'a', reward: makeDoorReward('blessing', { giver: pickGiver(rng) }) }];
      state.phase = 'cleared';
      return run.nextChamber('a');
    },

    addKill() {
      if (state.inRun) state.kills += 1;
    },

    /** Advance the run clock (seconds of play) and the metres run. */
    tick(dt, metres = 0) {
      if (!state.inRun) return;
      state.time += dt;
      state.distance += metres;
    },

    /** End the run: bank Punya and Ashtadhatu, update the records, save. reason: 'dead' | 'slice-end' | 'abandon'. */
    finish(reason = 'dead') {
      if (!state.inRun) return state.summary;
      const punya = Math.round(state.punya);
      const ashtadhatu = Math.round(state.ashtadhatu);
      meta.punya += punya;
      meta.ashtadhatu += ashtadhatu;
      const r = meta.records;
      if (reason === 'dead') r.deaths += 1;
      if (reason === 'slice-end') {
        r.sliceClears += 1;
        r.bestTime = r.bestTime ? Math.min(r.bestTime, Math.round(state.time)) : Math.round(state.time);
      }
      r.kills += state.kills;
      r.bestDepth = Math.max(r.bestDepth, state.chambers);
      const summary = {
        reason,
        realm: state.realm,
        realmName: run.realmName,
        depth: state.depth,
        chambers: state.chambers,
        kills: state.kills,
        time: Math.round(state.time),
        distance: Math.round(state.distance),
        punya,
        ashtadhatu,
        gold: state.gold,
        blessings: state.blessings.map((b) => ({ id: b.id, name: b.name, giver: b.giver, side: b.side, rarity: b.rarity, level: b.level })),
        embers: state.embers.map((id) => emberById(id)?.name || id),
        score: runScore({ chambers: state.chambers, kills: state.kills, reason }),
        bankedPunya: meta.punya,
        bankedAshtadhatu: meta.ashtadhatu,
      };
      state.summary = summary;
      state.inRun = false;
      state.offer = null;
      state.offerKind = null;
      persist();
      return summary;
    },

    /** The sim modifiers for what the prince holds now. */
    mods() {
      const m = modsFor(state.blessings, emberParts(state.embers));
      m.weapon = meta.forge.equipped;
      return m;
    },

    /** The rack snapshot (cached until something changes). */
    forge() {
      if (!forgeCache) forgeCache = forgeSnapshot(meta);
      return forgeCache;
    },
    equip(id) {
      const res = equipWeapon(meta, id);
      if (res.ok) persist();
      emit('forge', { action: 'equip', id, ...res });
      return res;
    },
    unlock(id) {
      const res = unlockWeapon(meta, id);
      if (res.ok) persist();
      emit('forge', { action: 'unlock', id, ...res });
      return res;
    },
    /** The Wheel of Karma is not in slice 1. */
    buyUpgrade: () => false,
  };
  return run;
}
