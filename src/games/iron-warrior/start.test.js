import {afterEach,describe,expect,it,vi} from 'vitest';
import {TICK,bootWatch} from './bootWatch.js';
import {room,roomy} from '../../../vendor/iron-warrior/aegis/src/room.js';

const LATE=90000;
function setup(){
  let t=0;const page={unseen:false},calls=[];
  const watch=bootWatch({late:LATE,idle:()=>page.unseen,onLate:()=>calls.push('late'),onBack:()=>calls.push('back'),now:()=>t});
  return {watch,page,calls,run(ms,step=TICK){for(let n=0;n<ms;n+=step){t+=step;watch.tick();}}};
}
describe('Iron Warrior start-up watch',()=>{
  it('reports a boot that stands still for the whole limit, once',()=>{
    const s=setup();s.run(LATE-TICK);expect(s.calls).toEqual([]);s.run(LATE*3);expect(s.calls).toEqual(['late']);
  });
  it('restarts with every sign of progress',()=>{
    const s=setup();for(let i=0;i<5;i++){s.run(LATE-TICK);s.watch.progress();}expect(s.calls).toEqual([]);
  });
  it('leaves an open armory alone, whatever stages are reported after it',()=>{
    // The live bug: "bay" and "Ready" came right after ready, started the clock again, and 90 s later the error covered the game.
    const s=setup();s.watch.progress();s.watch.stop();s.watch.progress();s.watch.progress();s.run(LATE*5);expect(s.calls).toEqual([]);
  });
  it('does not count time in which nobody can see the game',()=>{
    const s=setup();s.run(LATE/2);s.page.unseen=true;s.run(LATE*10);expect(s.calls).toEqual([]);
    s.page.unseen=false;s.run(LATE/2-TICK);expect(s.calls).toEqual([]);s.run(TICK);expect(s.calls).toEqual(['late']);
  });
  it('does not take sleeping timers or one long step for ten minutes of silence',()=>{
    const s=setup();s.run(600000,600000);expect(s.calls).toEqual([]);
  });
  it('takes the message back when progress arrives after it, and can report again',()=>{
    const s=setup();s.run(LATE);s.watch.progress();expect(s.calls).toEqual(['late','back']);s.run(LATE);expect(s.calls).toEqual(['late','back','late']);
  });
  it('keeps the message of a real failure',()=>{
    const s=setup();s.run(LATE);s.watch.stop();s.watch.progress();expect(s.calls).toEqual(['late']);
  });
});
describe('Iron Warrior picture size',()=>{
  afterEach(()=>vi.unstubAllGlobals());
  const size=(w,h)=>{vi.stubGlobal('innerWidth',w);vi.stubGlobal('innerHeight',h);return room();};
  it('never hands out an empty size, not even before the first real one',()=>{
    const {w,h}=size(0,0);expect(roomy()).toBe(false);expect(Math.min(w,h)).toBeGreaterThan(0);
  });
  it('keeps the last real size while the window has none, and follows it back',()=>{
    expect(size(1016,705)).toEqual({w:1016,h:705});
    for(const [w,h] of [[0,0],[1016,0],[0,705],[1016,1]])expect(size(w,h),`${w} x ${h}`).toEqual({w:1016,h:705});
    expect(size(640,360)).toEqual({w:640,h:360});expect(roomy()).toBe(true);
  });
});
