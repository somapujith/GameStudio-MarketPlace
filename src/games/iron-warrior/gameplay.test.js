import {describe,it,expect,vi} from 'vitest';
import {Vector3} from 'three';
import {ironProfiles,armorCatalog} from '../../../vendor/iron-warrior/aegis/src/iron-suits.js';
import {externalPause} from '../../../vendor/iron-warrior/aegis/src/external-pause.js';
import {patrolRamp,patrolCalls,patrolSquad,invasionRamp,bounty} from '../../../vendor/iron-warrior/aegis/src/ramp33.js';
import {runTracker,courseMedal,describeRun,clock} from '../../../vendor/iron-warrior/aegis/src/run33.js';
import {deflect} from '../../../vendor/iron-warrior/aegis/src/altitude36.js';

const memory=()=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),data};};

describe('suit capabilities',()=>{
  it('gives every suit in the catalog a complete, sane profile',()=>{
    expect(ironProfiles).toHaveLength(armorCatalog.length);
    for(const p of ironProfiles){
      for(const flag of ['heavy','sport','twin','rotary'])expect(p[flag],p.id+' '+flag).toBeTypeOf('boolean');
      for(const n of ['armor','guard','gauntlet','mass','agility','run','sprint','voice','color','cruise','boost','damage','charge'])expect(Number.isFinite(p[n]),p.id+' '+n).toBe(true);
      expect(p.heavy&&p.sport,p.id).toBe(false);
      expect(p.boost).toBeGreaterThan(p.cruise);
    }
  });
  it('trades speed for plating instead of making one suit best at everything',()=>{
    const by=id=>ironProfiles.find(p=>p.id===id),fastest=[...ironProfiles].sort((a,b)=>b.boost-a.boost)[0];
    expect(by('hulkbuster')).toMatchObject({heavy:true});
    expect(by('hulkbuster').armor).toBeLessThan(by('mark-7').armor);
    expect(fastest.armor).toBeGreaterThan(1);
    expect(by('mark-18').rotary).toBe(true);
    expect(by('mark-7-light').twin).toBe(false);
  });
});

describe('pause from the page around the game',()=>{
  const setup=start=>{
    const state={mode:start};
    const pause=vi.fn(()=>{state.mode='pause';}),resume=vi.fn(()=>{state.mode='play';});
    return {state,pause,resume,outer:externalPause({mode:()=>state.mode,pause,resume})};
  };
  it('resumes a run it interrupted, also after repeated pause messages',()=>{
    const {state,outer}=setup('play');
    outer.pause();outer.pause();outer.pause();
    expect(state.mode).toBe('pause');
    outer.resume();
    expect(state.mode).toBe('play');
  });
  it('keeps a pause the player asked for',()=>{
    const {state,outer,resume}=setup('pause');
    outer.pause();outer.resume();
    expect(state.mode).toBe('pause');expect(resume).not.toHaveBeenCalled();
  });
  it('never starts a run from the armory',()=>{
    const {state,outer,resume}=setup('play');
    outer.pause();state.mode='home';outer.resume();
    expect(resume).not.toHaveBeenCalled();
    outer.resume();expect(state.mode).toBe('home');
  });
  it('pauses again when the player resumes behind the gate',()=>{
    const {state,outer}=setup('pause');
    outer.pause();state.mode='play';outer.pause();
    expect(state.mode).toBe('pause');
    outer.resume();expect(state.mode).toBe('play');
  });
});

describe('difficulty ramps',()=>{
  it('starts a patrol gently, gets harder and levels off',()=>{
    const waves=Array.from({length:20},(_,i)=>patrolRamp(i+1));
    for(let i=1;i<waves.length;i++){
      for(const key of ['health','damage','attackers','reinforcements'])expect(waves[i][key]).toBeGreaterThanOrEqual(waves[i-1][key]);
      expect(waves[i].pace).toBeLessThanOrEqual(waves[i-1].pace);
    }
    expect(waves[0].attackers).toBe(1);
    expect(waves[19]).toEqual(waves[10]);
  });
  it('keeps heavy calls out of the first waves and never repeats a call',()=>{
    expect(patrolCalls(2)).not.toContain('hunt');
    expect(patrolCalls(5,false,'hunt')).not.toContain('hunt');
    expect(patrolCalls(5,true)).toEqual(['sky']);
  });
  it('only sends opponents that have a bounty, six at most',()=>{
    for(let wave=1;wave<16;wave++)for(const event of ['sweep','hold','hunt','siege','sky']){
      const squad=patrolSquad(event,wave);
      expect(squad.length).toBeLessThanOrEqual(6);
      for(const role of squad)expect(bounty[role]).toBeGreaterThan(0);
    }
    expect(patrolSquad('hunt',9)).toContain('warden');
  });
  it('lets the invasion fleet open cautiously and press in the last stand',()=>{
    expect(invasionRamp(0).damage).toBeLessThan(invasionRamp(200).damage);
    expect(invasionRamp(0).delay).toBeGreaterThan(invasionRamp(200).delay);
    expect(invasionRamp(200,true).damage).toBeGreaterThan(invasionRamp(200).damage);
  });
});

describe('run results',()=>{
  it('awards gate run medals by time',()=>{
    expect(courseMedal(40)).toBe('gold');expect(courseMedal(55)).toBe('silver');
    expect(courseMedal(80)).toBe('bronze');expect(courseMedal(200)).toBe('');expect(courseMedal(0)).toBe('');
  });
  it('saves the best gate run with splits and only replaces it with a faster one',()=>{
    const store=memory(),a=runTracker(store);
    a.begin('course','mark-7');expect(a.split(5)).toBeNull();a.split(12);
    expect(a.finish('won',40)).toMatchObject({record:true,medal:'gold',previous:null});
    const b=runTracker(store);
    b.begin('course');expect(b.split(4)).toBe(-1);expect(b.split(13)).toBe(1);
    expect(b.finish('won',50)).toMatchObject({record:false,best:{seconds:40}});
    b.begin('course');expect(b.finish('left').record).toBe(false);
    expect(runTracker(store).best('course').seconds).toBe(40);
  });
  it('scores patrols that end in a knock-out, but not a lost invasion',()=>{
    const t=runTracker(memory());
    t.begin('patrol');t.kill(100);t.kill(220);t.wave(1);t.wave(1);t.shot(true);t.shot(false);
    expect(t.finish('lost')).toMatchObject({score:570,kills:2,waves:1,accuracy:.5,record:true});
    t.begin('invasion');t.kill(1500);
    expect(t.finish('lost')).toMatchObject({record:false,medal:'',best:null});
  });
  it('ignores events outside a run and a second finish',()=>{
    const t=runTracker(memory());
    t.kill(100);t.hurt(4);expect(t.finish('won')).toBeNull();
    t.begin('patrol');t.finish('lost');expect(t.finish('lost')).toBeNull();
  });
  it('survives broken or blocked storage',()=>{
    const broken={getItem:()=>'{"course":{"seconds":"x"}}',setItem(){throw Error('full');}};
    const t=runTracker(broken);expect(t.best('course')).toBeNull();
    t.begin('course');expect(t.finish('won',30).record).toBe(true);
    expect(runTracker({getItem(){throw Error('no');}}).best('patrol')).toBeNull();
    expect(runTracker(null).best('patrol')).toBeNull();
  });
  it('describes a run in at most two lines',()=>{
    const t=runTracker(null);t.begin('course');
    expect(describeRun(t.finish('won',30.5))).toEqual(['30.50 s','Gold, new best']);
    expect(describeRun(null)).toEqual([]);expect(clock(125)).toBe('2:05');
  });
});

describe('rift barrier',()=>{
  it('pushes the pilot out of the aperture and leaves the rest of the sky open',()=>{
    const portal=new Vector3(-62,535,0),p=new Vector3(-62,534,0),v=new Vector3(0,60,0);
    expect(deflect(p,v,portal,1)).toBe(true);
    expect(Number.isFinite(p.length()+v.length())).toBe(true);
    expect(deflect(new Vector3(300,535,0),v,portal,1)).toBe(false);
  });
});
