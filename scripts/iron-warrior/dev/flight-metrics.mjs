// Flight and ground handling numbers for every suit. Drives motion() directly, so it needs a debug build.
//   node scripts/iron-warrior/build.mjs --debug
//   node scripts/iron-warrior/dev/play.mjs scripts/iron-warrior/dev/flight-metrics.mjs outDir
// Prints one row per suit, then the same moves at 30, 60 and 144 Hz. Times in s, distances in m, speeds in m/s.
// SUITS=0,8 limits the run to those suits.
const measure=`(()=>{
  const P=window.pilot,{keys,pos,vel}=P,V=()=>Math.hypot(vel.x,vel.y,vel.z),H=()=>Math.hypot(vel.x,vel.z);
  const r=n=>n==null?null:Math.round(n*100)/100;
  window.flightMetrics=(rate=60)=>{
    const m={};
    const run=(sec,f)=>{const n=Math.round(sec*rate);for(let i=1;i<=n;i++){P.motion(1/rate);if(f?.(i/rate)===true)return i/rate}return null};
    const start=(y=330,pitch=0)=>{keys.clear();P.reset();keys.clear();pos.set(500,y,820);vel.set(0,0,0);P.setFly(true);P.look(0,pitch);run(.4)};
    start();keys.add('KeyW');
    const top=[];run(6,t=>{top.push([t,V()])});m.cruise=r(top.at(-1)[1]);
    m.toCruise=r(top.find(([,v])=>v>=.9*m.cruise)?.[0]);m.at025=r(top.find(([t])=>t>=.25)?.[1]);
    const z0=pos.z,y0=pos.y;let low=y0;keys.clear();
    m.stopTime=r(run(9,()=>{low=Math.min(low,pos.y);return V()<1.2}));m.stopDist=r(z0-pos.z);
    run(2,()=>{low=Math.min(low,pos.y)});m.stopDip=r(y0-low);
    start();keys.add('KeyW');run(1.5);keys.add('ShiftLeft');const b=[];run(4.5,t=>{b.push([t,V()])});
    m.boost=r(Math.max(...b.map(x=>x[1])));m.toBoost=r(b.find(([,v])=>v>=.9*m.boost)?.[0]);
    const z1=pos.z;keys.clear();m.boostStopTime=r(run(12,()=>V()<1.2));m.boostStopDist=r(z1-pos.z);
    // 90 degrees of yaw over .75 s: tightest radius of the travelled arc, speed lost, time to settle on the new heading.
    for(const name of ['cruise','boost']){
      start();keys.add('KeyW');run(1.5);if(name==='boost'){keys.add('ShiftLeft');run(1.6)}
      const v0=V();let last=Math.atan2(-vel.x,-vel.z),radius=1e9,slow=v0,lag=null;
      run(3,t=>{const yaw=Math.min(Math.PI/2,t/.75*Math.PI/2);P.look(yaw,0);
        const h=Math.atan2(-vel.x,-vel.z),d=Math.atan2(Math.sin(h-last),Math.cos(h-last));last=h;
        if(Math.abs(d)>1e-5)radius=Math.min(radius,H()/rate/Math.abs(d));slow=Math.min(slow,V());if(lag==null&&t>.75&&yaw-h<.17)lag=t-.75});
      m[name+'Radius']=r(radius);m[name+'TurnLoss']=r(1-slow/v0);m[name+'TurnLag']=r(lag);
    }
    start(420,-.9);keys.add('KeyW');run(3);m.dive=r(V());
    start(120,.9);keys.add('KeyW');run(3);m.climb=r(V());
    // Hover for six seconds with no input: how far the suit wanders.
    start();const h0=pos.clone();let sway=0,drop=0;run(6,()=>{sway=Math.max(sway,pos.distanceTo(h0));drop=Math.max(drop,h0.y-pos.y)});m.hoverSway=r(sway);m.hoverDrop=r(drop);
    // Ground run on the open street.
    start();pos.set(0,.021,320);P.setFly(false);P.look(-.575,0);vel.set(0,0,0);run(.2);
    keys.add('KeyW');const g=[];run(1.6,t=>{g.push([t,H()])});m.run=r(g.at(-1)[1]);m.toRun=r(g.find(([,v])=>v>=.9*m.run)?.[0]);
    keys.add('ShiftLeft');run(1.6);m.sprint=r(H());const p0=pos.clone();keys.clear();m.sprintStop=r(run(3,()=>H()<.3));m.sprintStopDist=r(p0.distanceTo(pos));
    // Same scripted path at any rate: accelerate, boost, turn, release.
    start();const s0=pos.clone();keys.add('KeyW');run(2);keys.add('ShiftLeft');run(1.5,t=>{P.look(t*.8,0)});keys.clear();run(2);
    m.path=[r(pos.x-s0.x),r(pos.y-s0.y),r(pos.z-s0.z)];keys.clear();
    return m;
  };
})()`;
export default async({c,p,suit})=>{
  const n=await c.ev(`document.querySelectorAll('[data-armor-index]').length`),rows=[];
  for(const i of process.env.SUITS?process.env.SUITS.split(',').map(Number):[...Array(n).keys()]){
    await p('(P.menu(),1)');await suit(i);await p('(P.play(),1)');await c.ev(measure);
    rows.push({suit:i,...await c.ev('flightMetrics(60)')});
  }
  const keys=Object.keys(rows[0]).filter(k=>k!=='path');
  for(const k of keys)console.log(k.padEnd(16)+rows.map(r=>String(r[k]).padStart(8)).join(''));
  for(const hz of [30,60,144])console.log(hz+' Hz path x,y,z',JSON.stringify((await c.ev(`flightMetrics(${hz})`)).path));
};
