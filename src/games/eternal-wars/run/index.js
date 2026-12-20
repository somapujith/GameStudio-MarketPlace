// The run (RUN agent): run flow, chambers, doors, rewards, blessings, the hall, dialogue, the weapon rack, meta progress and saving.
// installRun(ctx) wires the pure parts (run.js, chambers.js, rewards.js, blessings.js, forge.js, dialogue.js) to the game through
// flow.js (one ctx.addSystem). Contracts: ARCHITECTURE.md "The run", "Dialogue", "The hall", "SLICE 1".
//
// ---------------------------------------------------------------- snapshot keys (~10 Hz, merged into the UI snapshot)
//   phase        'title'|'hall'|'chamber'|'cleared'|'offer'|'dead'|'end'   ('end' = the slice-end sequence at the sealed gate)
//   realm        'hall'|'paataala'      realmName  'Hall of Yama'|'Paataala'
//   depth        chamber number in the realm: 0 = the arrival (Vishasura + first shrine), 1..3 = the combat chambers
//   chambers     combat chambers cleared this run
//   gold         gold this run (lost at the end of the run)          runGems  the same number (old contract name)
//   punya        Punya the player has: banked + earned this run      runPunya  earned this run (banked when it ends)
//   ashtadhatu   Ashtadhatu the player has: banked + this run        runAshtadhatu  this run
//   blessings    [{ id, giver, side, element, kind, slot, pair, name, text, rarity, level }]
//   embers       [emberId]   forge embers taken this run
//   offer        null | [card]: card = { id, giver, side, element, kind, slot, name, text, rarity, level, power, replaces }
//                (soma cards add levelTo; forge cards have giver 'mayasura', side 'forge', kind 'ember')
//   offerKind    null | 'blessing' | 'soma' | 'forge'   what the cards on screen are (menu 'offer' is open while there is one)
//   reward       null | { kind, type, giver?, side?, element?, elite, x, z, taken, amount }   the pickup in a cleared chamber
//   doors        [{ exitId, reward: { kind, type, giver?, side?, element?, elite } }]   open exits (empty until the reward is taken);
//                reward.kind 'deva'|'asura' (blessing) | 'lotus'|'punya'|'gold'|'soma'|'forge'|'ashtadhatu' | 'sealed' (slice end)
//   elite        true in an elite chamber
//   wave         { index (waves spawned), total }
//   summary      null | { reason: 'dead'|'slice-end'|'abandon', realm, realmName, depth, chambers, kills, time, distance, punya,
//                ashtadhatu, gold, blessings: [{id,name,giver,side,rarity,level}], embers: [names], score, bankedPunya, bankedAshtadhatu }
//   kills, time  this run (seconds of play)
//   forge        { weapons: [{ id, name, text, price, unlocked, equipped, playable, soon }], ashtadhatu, equipped }
//   dialogue     null | { id, speaker, name, portrait, text, index, total }   (portrait = 'yama'|'chitragupta'|'vishasura'|'prince')
//   meta         { punya, ashtadhatu, upgrades, records: { runs, deaths, victories, sliceClears, bestDepth, bestTime, kills }, forge }
//   The "Press E" prompt is the core `prompt` key: id 'run', texts like 'Speak with Yama', 'Descend to Paataala',
//   "Mayasura's forge", 'The Wheel of Karma', 'Speak with Vishasura', "Accept Agni's blessing", 'Pick the lotus',
//   'Enter: Gold', 'Enter: Indra's blessing (elite, double reward)', 'Approach the sealed gate'.
//
// ---------------------------------------------------------------- menus this part opens
//   'dialogue' (ctx.dialogue: next() / skip(); Esc skips), 'offer' (ctx.run.choose(id)), 'rack' (ctx.run.equip / unlock;
//   ctx.closeMenu() to leave; Esc closes it), 'dead' (the summary; the UI calls ctx.run.toHall()).
//
// ---------------------------------------------------------------- ctx.run (UI and debug)
//   toHall()        title -> the hall; from the death screen -> 'rebirth' -> the pool; during a run -> abandon it (banked) -> the hall
//   begin()         descend from the hall to Paataala (the gate station does this on E)
//   choose(id)      pick a card of the offer      takeReward()   take the placed reward      enterDoor(exitId)
//   equip(id) / unlock(id) -> { ok, reason?: 'soon'|'cost'|'locked'|'owned'|'unknown' } (slice 1: only the Khadga; others toast 'Coming soon')
//   mods()          the sim modifiers         state / meta / chamber / hall          buyUpgrade() -> false (no Wheel yet)
//   debug           { goto(realm, depth), give(blessingId), die(), clear(), reward(type, giver), offer(giver), dialogue(id), sliceEnd(), state() }
//
// ---------------------------------------------------------------- events
//   run:begin {realm}  run:realm {realm,name}  run:wave {index,total}  run:cleared {depth,chambers,punya,gold}
//   run:reward-ready {reward}  run:reward {kind,type,amount,x,z}  run:offer {offer,kind,giver}  run:blessing {blessing,replaced}
//   run:soma {blessing}  run:ember {ember}  run:doors {doors}  run:door {exitId,reward,label}  run:dead {summary}  run:end {summary}
//   run:hall {from}  run:rise {x,z} (the prince rises from the pool)  run:saved {result}  hall:station {id}  meta {meta}
//   forge {action,id,ok,reason}  dialogue:start {id,total,speakers}  dialogue:line {..line}  dialogue:end {id,skipped}  heal {amount,hp,x,z}
import { REALMS } from '../game/config.js';
import { createRun } from './run.js';
import { createDialogue } from './dialogue.js';
import { createFlow } from './flow.js';

export { createRun } from './run.js';
export { hallChamber, arrivalChamber, combatChamber, octagon } from './chambers.js';

const SPEAKER_STATION = { yama: 'throne', chitragupta: 'desk', vishasura: 'vishasura' };

export function installRun(ctx) {
  const rng = typeof ctx.rng?.fork === 'function' ? ctx.rng.fork('run') : ctx.rng;
  const run = createRun({ rng, emit: ctx.emit, save: ctx.save });

  const focus = (speaker) => {
    const st = SPEAKER_STATION[speaker];
    const s = st && ctx.state.chamber?.stations?.find((x) => x.id === st);
    const p = ctx.sim?.state?.player;
    return s ? { x: s.x, z: s.z } : { x: p?.x ?? 0, z: p?.z ?? 0 };
  };
  const cinematic = (arg) => {
    try {
      ctx.view?.cinematic?.(arg);
    } catch (err) {
      console.error('[eternal-wars] view.cinematic failed', err);
    }
  };
  const dialogue = createDialogue({
    save: ctx.save,
    emit: ctx.emit,
    openMenu: (name) => ctx.openMenu(name),
    closeMenu: () => ctx.closeMenu(),
    menu: () => ctx.state.menu,
    runs: () => run.meta.records.runs,
    vars: () => ({
      runs: run.meta.records.runs,
      deaths: run.meta.records.deaths,
      kills: run.meta.records.kills,
      bestDepth: run.meta.records.bestDepth,
      punya: run.meta.punya,
    }),
    onLine: (line) => cinematic({ target: focus(line.speaker), zoom: 1.35, letterbox: true }),
    onEnd: () => cinematic(null),
  });
  ctx.dialogue = dialogue;

  const flow = createFlow(ctx, run, dialogue);
  const pureEquip = run.equip;
  const pureUnlock = run.unlock;
  Object.assign(run, {
    begin: flow.descend,
    toHall: flow.toHall,
    choose: flow.choose,
    takeReward: flow.takeReward,
    enterDoor: flow.enterDoor,
    debug: flow.debug,
    equip(id) {
      const res = pureEquip(id);
      if (res.reason === 'soon') ctx.toast('Coming soon', { tone: 'info' });
      else if (res.reason === 'locked') ctx.toast('Unlock it at the forge first', { tone: 'bad' });
      else if (res.ok) ctx.sim?.setMods?.(run.mods());
      return res;
    },
    unlock(id) {
      const res = pureUnlock(id);
      if (res.reason === 'soon') ctx.toast('Coming soon', { tone: 'info' });
      else if (res.reason === 'cost') ctx.toast('Not enough Ashtadhatu', { tone: 'bad' });
      else if (res.ok) ctx.toast('Mayasura forges it for you', { tone: 'gold' });
      return res;
    },
  });
  ctx.run = run;
  ctx.addSystem(flow.system);

  ctx.addSnapshot(() => {
    const s = run.state;
    const runPunya = Math.floor(s.punya);
    return {
      phase: s.phase,
      realm: s.realm,
      realmName: REALMS[ctx.state.chamber?.realm || s.realm]?.name || '', // the chamber on screen (not yet the next one mid-transition)
      depth: s.depth,
      chambers: s.chambers,
      gold: s.gold,
      runGems: s.gold,
      punya: run.meta.punya + runPunya,
      runPunya,
      ashtadhatu: run.meta.ashtadhatu + s.ashtadhatu,
      runAshtadhatu: s.ashtadhatu,
      blessings: s.blessings,
      embers: s.embers,
      offer: s.offer,
      offerKind: s.offerKind,
      reward: s.reward,
      doors: s.doors,
      elite: s.elite,
      wave: flow.wave(),
      summary: s.summary,
      kills: s.kills,
      time: Math.floor(s.time),
      forge: run.forge(),
      dialogue: dialogue.current,
      meta: run.meta,
    };
  });

  run.state.phase = 'title';
  ctx.loadChamber(run.hall);
  ctx.sim?.setMods?.(run.mods());
  return {
    dispose() {
      flow.system.dispose();
    },
  };
}
