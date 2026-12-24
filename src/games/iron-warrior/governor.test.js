import {describe,it,expect} from 'vitest';
import {governor,levels,levelFor,levelFrom} from '../../../vendor/iron-warrior/aegis/src/governor.js';

const auto={preset:'auto',adaptive:true,limit:60,resolution:100};
/** A machine that needs `cost(level)` seconds for a picture, on a 60 Hz screen. */
function play(g,seconds,cost){
  for(let t=0;t<seconds;){const dt=Math.ceil(cost(g)*60-1e-6)/60;g.tick(dt);t+=dt;}
}
describe('Iron Warrior quality governor',()=>{
  it('guesses a start level from the graphics chip and corrects it by one step at most',()=>{
    expect(levelFor('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))')).toBe(0);
    expect(levelFor('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)')).toBe(1);
    expect(levelFor('ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)')).toBe(2);
    expect(levelFor('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)')).toBe(5);
    expect(levelFrom(1,1)).toBe(2);expect(levelFrom(5,60)).toBe(4);
  });
  it('steps down until the frame rate holds and then stays there',()=>{
    const seen=[],g=governor({start:5,apply:l=>seen.push(l)});g.choose(auto);
    const cost=()=>[.009,.012,.015,.022,.03,.045][g.level];
    play(g,40,cost);expect(g.level).toBe(2);
    const changes=seen.length;play(g,300,cost);
    // Now and then it tries the next level, always further apart.
    expect(seen.length-changes).toBeLessThan(9);
  });
  it('climbs when there is room and never leaves the ladder',()=>{
    const g=governor({start:0,apply(){}});g.choose(auto);
    play(g,120,()=>.008);expect(g.level).toBe(levels.length-1);
    play(g,60,()=>.2);expect(g.level).toBe(0);
  });
  it('gives the picture back when less detail brings no speed',()=>{
    const g=governor({start:5,apply(){}});g.choose(auto);
    play(g,30,()=>.025);expect(g.level).toBe(5);
  });
  it('only scales the resolution of a chosen preset, and nothing when adaptive quality is off',()=>{
    const seen=[],g=governor({start:3,apply:(l,s)=>seen.push([l,s])});
    g.choose({preset:'high',adaptive:true,limit:60,resolution:90});play(g,20,h=>.05*h.scale);
    expect(seen.every(([l])=>l===-1)).toBe(true);expect(g.scale).toBeLessThan(1);expect(g.scale*90).toBeGreaterThanOrEqual(50);
    g.choose({preset:'high',adaptive:false,limit:60,resolution:90});play(g,20,()=>.1);expect(g.scale).toBe(1);
  });
  it('paces pictures to a rate that the display can show evenly',()=>{
    for(const [hz,limit,shown] of [[60,60,60],[144,60,72],[120,60,60],[60,30,30],[75,60,75],[144,0,144]]){
      const g=governor({apply(){}});let n=0;
      for(let i=0;i<hz*4;i++)if(g.due(i*1000/hz,limit)&&i>=hz*2)n++;
      expect(Math.abs(n/2-shown),hz+' Hz at '+limit).toBeLessThanOrEqual(1);
    }
  });
});
