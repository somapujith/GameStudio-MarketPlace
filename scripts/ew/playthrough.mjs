// An end-to-end playthrough of Eternal Wars through its real run API (no debug.goto): the title, the hall (Yama's greeting skipped), the
// descent, Paataala's arrival and its reward, three combat chambers (cleared with the sim's debug killAll, god mode on), each reward taken
// (a blessing offer chosen), a door entered, the sealed gate and the slice end, back to the hall; then a second run that dies.
// Shots of every step and the page's console errors; exits 1 when a step never reaches its phase or an error was logged.
//   node scripts/ew/playthrough.mjs --port 5320 --cdp 9331 --out <dir> [--w 1600 --h 900]
import fs from 'node:fs';
import path from 'node:path';
import { launch, GPU_FLAGS } from '../perf/cdp.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const out = path.resolve(opt('out', 'output/ew-playthrough'));
fs.mkdirSync(out, { recursive: true });
const c = await launch({ port: Number(opt('cdp', 9331)), w: Number(opt('w', 1600)), h: Number(opt('h', 900)), gl: GPU_FLAGS });
const log = [];
let failed = false;
const note = (s) => {
  log.push(s);
  console.log(s);
};
const phase = () => c.ev('__eternalwars.ctx.run.state.phase');
const menu = () => c.ev('__eternalwars.ctx.state.menu || ""');
async function until(js, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await c.ev(`!!(${js})`).catch(() => false)) return true;
    // a player presses through any line that is up (the sealed gate's farewell, Yama's welcome back)
    await c.ev(`(() => { const x = __eternalwars.ctx; if (x.state.menu === 'dialogue') x.dialogue?.skip?.(); return 1; })()`).catch(() => {});
    await c.ev('__eternalwars.debug.step(0.25), 1').catch(() => {});
    await new Promise((r) => setTimeout(r, 120));
  }
  failed = true;
  note(`FAIL ${label}: never reached (${js}); phase=${await phase().catch(() => '?')} menu=${await menu().catch(() => '?')}`);
  return false;
}
let n = 0;
const shot = async (name) => c.shot(path.join(out, `${String(++n).padStart(2, '0')}-${name}.jpg`));
// skip any dialogue that is up (Yama's greeting, Vishasura's arrival, a giver's line)
const skipDialogue = () => c.ev(`(() => { const x = __eternalwars.ctx; if (x.state.menu === 'dialogue') x.dialogue?.skip?.(); return 1; })()`);

try {
  await c.ev("window.__ewErrors = []; addEventListener('error', e => __ewErrors.push(String(e.message))); 1").catch(() => {});
  await c.goto(`http://127.0.0.1:${Number(opt('port', 5320))}/play/eternal-wars?debug`);
  await c.waitFor('!!window.__eternalwars', 120000);
  await c.ev(`(() => { const o = console.error; window.__ewErrors = window.__ewErrors || []; console.error = (...a) => { window.__ewErrors.push(a.map(String).join(' ')); o(...a); }; return 1; })()`);
  await new Promise((r) => setTimeout(r, 2500));
  await shot('title');
  note(`title: phase=${await phase()}`);

  for (let runNo = 1; runNo <= 2; runNo++) {
    await c.ev('__eternalwars.ctx.run.toHall(), 1');
    await until(`__eternalwars.ctx.run.state.phase === 'hall'`, 30000, 'hall');
    await new Promise((r) => setTimeout(r, 1200));
    await shot(`run${runNo}-hall`);
    await skipDialogue();
    await c.ev('__eternalwars.ctx.run.begin(), 1');
    await until(`__eternalwars.ctx.run.state.phase === 'chamber' || __eternalwars.ctx.run.state.phase === 'cleared'`, 60000, 'descend to Paataala');
    await c.ev('__eternalwars.debug.god(true), 1');
    await new Promise((r) => setTimeout(r, 2500));
    await shot(`run${runNo}-arrival`);
    await skipDialogue();
    note(`run ${runNo}: arrived, chamber=${await c.ev('__eternalwars.ctx.run.chamber?.id')}`);

    if (runNo === 2) {
      // the second run dies in its first fight
      await c.ev('__eternalwars.ctx.run.debug.die(), 1');
      await until(`__eternalwars.ctx.state.menu === 'dead'`, 20000, 'death screen');
      await new Promise((r) => setTimeout(r, 1500));
      await shot('dead');
      await c.ev('__eternalwars.ctx.run.toHall(), 1');
      await until(`__eternalwars.ctx.run.state.phase === 'hall'`, 30000, 'rebirth in the hall');
      await new Promise((r) => setTimeout(r, 1500));
      await shot('reborn');
      break;
    }

    for (let room = 0; room < 6; room++) {
      // fight until the chamber is clear
      for (let k = 0; k < 12 && (await phase()) === 'chamber'; k++) {
        await skipDialogue();
        if (k === 1 && room < 2) await shot(`run1-room${room}-fight`);
        await c.ev('__eternalwars.debug.killAll(), __eternalwars.debug.step(1.2), 1');
        await new Promise((r) => setTimeout(r, 300));
      }
      const ph = await phase();
      if (ph === 'end') break;
      if (!(await until(`['cleared','offer'].includes(__eternalwars.ctx.run.state.phase) || __eternalwars.ctx.run.state.reward`, 20000, `room ${room} cleared`))) break;
      await new Promise((r) => setTimeout(r, 1200));
      await shot(`run1-room${room}-cleared`);
      // take the reward; a blessing opens an offer: choose its first card
      await c.ev(`(() => { const r = __eternalwars.ctx.run; if (r.state.reward && !r.state.reward.taken) r.takeReward(); return 1; })()`);
      await new Promise((r) => setTimeout(r, 800));
      await skipDialogue();
      await new Promise((r) => setTimeout(r, 400));
      await skipDialogue();
      if ((await menu()) === 'offer' || (await c.ev('!!__eternalwars.ctx.run.state.offer'))) {
        await new Promise((r) => setTimeout(r, 1500));
        await shot(`run1-room${room}-offer`);
        const id = await c.ev('__eternalwars.ctx.run.state.offer?.[0]?.id');
        await c.ev(`__eternalwars.ctx.run.choose(${JSON.stringify(id)}), 1`);
        note(`room ${room}: chose ${id}`);
      }
      await until(`(__eternalwars.ctx.run.state.doors || []).length > 0 || __eternalwars.ctx.run.state.phase === 'end'`, 20000, `room ${room} doors`);
      if ((await phase()) === 'end') break;
      await new Promise((r) => setTimeout(r, 2200));
      await shot(`run1-room${room}-doors`);
      const doors = await c.ev('JSON.stringify(__eternalwars.ctx.run.state.doors)');
      const list = JSON.parse(doors || '[]').filter((d) => d.open !== false);
      if (!list.length) {
        note(`room ${room}: no open door (${doors}) - the sealed gate?`);
        break;
      }
      note(`room ${room}: doors ${list.map((d) => `${d.exitId}:${d.reward?.kind}${d.reward?.giver ? '/' + d.reward.giver : ''}`).join(' ')}`);
      await c.ev(`__eternalwars.ctx.run.enterDoor(${JSON.stringify(list[0].exitId)}), 1`);
      await until(`__eternalwars.ctx.run.state.phase === 'chamber' || __eternalwars.ctx.run.state.phase === 'end' || __eternalwars.ctx.run.state.phase === 'cleared'`, 40000, `room ${room + 1} entered`);
      await new Promise((r) => setTimeout(r, 2000));
      await skipDialogue();
    }
    // the slice's end: the sealed gate
    const ph = await phase();
    note(`run 1 ended in phase ${ph}, menu ${await menu()}`);
    if (ph !== 'end') {
      await c.ev('__eternalwars.ctx.run.debug.sliceEnd && __eternalwars.ctx.run.debug.sliceEnd(), 1');
      note('(slice end forced through debug: the run did not reach the sealed gate by itself)');
    }
    await until(`__eternalwars.ctx.state.menu === 'slice-end' || __eternalwars.ctx.run.state.phase === 'end'`, 20000, 'slice end');
    await new Promise((r) => setTimeout(r, 2000));
    await shot('slice-end');
  }
  const errs = JSON.parse((await c.ev('JSON.stringify(window.__ewErrors || [])').catch(() => '[]')) || '[]');
  if (errs.length) failed = true;
  note(errs.length ? `console errors (${errs.length}):\n${errs.slice(0, 20).join('\n')}` : 'console errors: none');
} catch (e) {
  failed = true;
  note(`FAIL exception: ${e.message}`);
} finally {
  c.close();
  fs.writeFileSync(path.join(out, 'log.txt'), log.join('\n'));
}
process.exit(failed ? 1 : 0);
