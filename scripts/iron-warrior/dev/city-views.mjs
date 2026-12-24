// Repeatable before/after pictures and GPU timings of the city and its effects.
//   node scripts/iron-warrior/build.mjs --debug
//   node scripts/iron-warrior/dev/city-views.mjs outDir [--only=street,hover] [--bench] [--preset=ultra] [--size=1280x720] [--eval=js run once, P is window.pilot] [--runtime=other/runtime.js to compare two builds]
// Random numbers are seeded and the game is stepped at a fixed 60 Hz, so two runs show the same instant.
// --bench renders each still view repeatedly and prints the median GPU time (timer query) and the submit+finish time, under the shared bench lock.
import path from 'node:path';import fs from 'node:fs';
import {serve} from './server.mjs';import {launch,GPU_FLAGS} from '../../perf/cdp.mjs';import {withBenchLock} from '../../perf/lock.mjs';
const args=process.argv.slice(2),flag=(n,d)=>args.find(a=>a.startsWith('--'+n+'='))?.slice(n.length+3)??d;
const out=path.resolve(args.find(a=>!a.startsWith('--'))||'output/city'),bench=args.includes('--bench'),only=flag('only','').split(',').filter(Boolean);
const [w,h]=flag('size','1280x720').split('x').map(Number),preset=flag('preset','ultra');
const seed=`(()=>{let s=9176423;Math.random=()=>((s=Math.imul(s^s>>>15,s|1)+0x6d2b79f5|0,(s^s>>>14)>>>0)/4294967296)})()`;
// still views: [camera x,y,z, look x,y,z, weather, dusk]
const stills={
  street:[3,1.8,322,-38,12,250,'clear',0],
  asphalt:[2,1.7,300,-6,-1,276,'clear',0],
  avenue:[-9,2.2,300,-60,9,292,'clear',0],
  rooftop:[0,60,330,34,38,262,'clear',0],
  facade:[-20,24,300,-46,26,262,'clear',0],
  high:[120,260,420,-120,20,60,'clear',0],
  river:[-60,4,70,-300,14,-40,'clear',0],
  bridge:[0,26,170,-14,18,-60,'clear',0],
  pier:[-166,31,-1030,-192,11,-1123,'clear',0],
  dusk:[0,60,330,34,38,262,'clear',1],
  duskwest:[0,60,330,-60,44,230,'clear',1],
  duskstreet:[3,1.8,322,-38,12,250,'clear',1],
  rain:[3,1.8,322,-38,12,250,'rain',0],
  storm:[0,60,330,34,38,262,'rain',1],
  mist:[0,60,330,-60,44,230,'mist',0],
};
const {server,url}=await serve(flag('runtime')?{'/iron-warrior/runtime.js':fs.readFileSync(flag('runtime'))}:{});
const c=await launch({port:9000+Math.floor(Math.random()*900),w,h:h+90,gl:GPU_FLAGS});
const p=e=>c.ev(`(async()=>{const P=window.pilot;return (${e})})()`);
// Only every sixth simulated frame is drawn (and always the last one): the game state is identical and a run takes a fraction of the time.
const step=s=>c.ev(`(()=>{const P=window.pilot,n=Math.round(${s}*60),draw=P.view.render;try{for(let i=0;i<n;i++){P.view.render=(n-1-i)%6?t=>P.view.weather.update(t):draw;P.step(1/60)}}finally{P.view.render=draw}return n})()`);
const shot=n=>c.shot(path.join(out,n+'.jpg'),{quality:88});
const want=n=>!only.length||only.includes(n);
const hud=on=>c.ev(`(()=>{let s=document.getElementById('cv-hide');if(!s){s=document.createElement('style');s.id='cv-hide';document.head.append(s)}s.textContent=${on}?'':'body>*:not(canvas):not(#game):not(main){visibility:hidden!important}canvas{visibility:visible!important}'})()`);
async function place(x,y,z,yaw,pitch,fly=true){
  await p(`(P.fx.clear(),P.keys.clear(),P.pos.set(${x},${y},${z}),P.vel.set(0,0,0),P.setFly(${fly}),P.look(${yaw},${pitch}))`);
}
const set=(weather,dusk)=>p(`(P.view.weather.set('${weather}',true),P.view.sunset(!!${dusk}))`);
const cam=(v)=>p(`(P.view.camera.fov=61,P.view.camera.updateProjectionMatrix(),P.view.camera.position.set(${v[0]},${v[1]},${v[2]}),P.view.camera.lookAt(${v[3]},${v[4]},${v[5]}),P.view.camera.updateMatrixWorld(),P.hero.root.visible=false,P.view.shadow(),P.view.render(P.state().time+1,P.view.camera.position,0,0,P.vel),0)`);
// effects: placed pilot, then a scripted action; each returns the pictures it needs.
const effects={
  async deck(){await p('(P.reset(true),0)');await step(.6);await shot('deck');},
  async launch(){await p('(P.reset(true),0)');await step(.4);await p("(P.keys.add('KeyW'),P.keys.add('ShiftLeft'))");await step(1.1);await shot('launch-a');await step(.45);await shot('launch-b');},
  async hover(){await place(0,60,320,-.575,-.1);await step(2);await shot('hover');},
  async cruise(){await place(0,60,320,-.575,-.02);await step(.4);await p("P.keys.add('KeyW')");await step(1.2);await shot('cruise');},
  async boost(){await place(0,120,420,0,-.02);await step(.4);await p("(P.keys.add('KeyW'),P.keys.add('ShiftLeft'))");await step(1.5);await shot('boost');},
  async side(){await place(0,120,420,0,-.02);await step(.4);await p("(P.keys.add('KeyW'),P.keys.add('ShiftLeft'))");await step(1.5);
    await p(`(()=>{const V=P.pos.clone(),c=P.view.camera;c.position.copy(V).add({x:4.2,y:1.2,z:1.5});c.lookAt(V.x,V.y+.8,V.z+1);c.updateMatrixWorld();P.view.render(P.state().time,P.pos,.6,0,P.vel)})()`);await shot('side');},
  async jets(){await place(0,60,320,-.575,-.1);await step(1.5);
    await p(`(()=>{const V=P.pos.clone(),c=P.view.camera;c.position.copy(V).add({x:1.3,y:.15,z:1.4});c.fov=45;c.updateProjectionMatrix();c.lookAt(V.x,V.y+.35,V.z);c.updateMatrixWorld();P.view.render(P.state().time,P.pos,0,0,P.vel)})()`);await shot('jets');},
  async pulse(){await place(-20,30,300,.6,-.05);await step(1);await c.ev(`document.querySelector('canvas').dispatchEvent(new MouseEvent('mousedown',{button:0}))`);await step(.13);await shot('pulse-a');await step(.05);await shot('pulse-b');await c.ev(`dispatchEvent(new MouseEvent('mouseup',{button:0}))`);},
  async beam(){await place(-20,30,300,.6,-.05);await step(1);await c.ev(`document.querySelector('canvas').dispatchEvent(new MouseEvent('mousedown',{button:2}))`);await step(.35);await shot('beam-a');await step(.6);await shot('beam-b');await c.ev(`dispatchEvent(new MouseEvent('mouseup',{button:2}))`);await step(.4);await shot('beam-c');},
  async chest(){await place(-20,30,300,.6,-.05);await step(1);await p("P.actions.startAction('chest')");await step(.7);await shot('chest-a');await step(.25);await shot('chest-b');},
  async salvo(){await place(-20,30,300,.6,-.05);await step(1);await p("P.actions.startAction('salvo')");await step(.55);await shot('salvo-a');await step(.3);await shot('salvo-b');},
  async flame(){await place(-24,26,290,.6,-.05);await step(1);await p("P.actions.startAction('flame')");await step(.5);await shot('flame');},
  async shock(){await place(0,1,320,-.575,-.05);await step(.6);await p("(P.fx.wave(P.pos.clone(),18),P.fx.hit(P.pos.clone().add({x:4,y:0,z:-8}),{x:0,y:1,z:0},1),0)");await step(.12);await shot('shock');},
  async collapse(){await place(-10,24,330,.5,-.06);await step(.6);
    await p(`(()=>{const d=P.pos.clone().set(-Math.sin(.5),-.06,-Math.cos(.5)).normalize(),h=P.trace(P.pos.clone(),d,300);const q=h.point;for(let i=0;i<14;i++)P.breakAt(q.clone().add({x:(i%4-1.5)*5,y:(i%3)*3,z:(i>>2)*-4}),7,d);P.debris.hit(q,h.normal,2);return q.toArray()})()`);
    await step(.35);await shot('collapse-a');await step(1.2);await shot('collapse-b');await step(1.8);await shot('collapse-c');},
  async landing(){await place(0,26,320,-.575,-.2);await step(.3);await p("P.keys.add('KeyC')");await step(.35);await shot('landing-a');await step(.12);await shot('landing-b');await step(.25);await shot('landing-c');},
  async water(){await place(-160,-3.4,0,1.57,0);await p("(P.keys.add('KeyW'),P.keys.add('ShiftLeft'))");await step(.8);await shot('water');},
};
try{
  await c.viewport(w,h);
  await c.send('Page.addScriptToEvaluateOnNewDocument',{source:seed});
  await c.goto(url+'/iron-warrior/index.html#capture');
  await c.waitFor("window.pilot&&document.body.dataset.mode==='home'",90000);
  await c.ev(`(async()=>{const o=document.querySelector('#opt-preset');return 0})()`);
  await p('P.play()');await step(.4);
  await c.ev(`(()=>{const P=window.pilot,L={low:[60,0,0,0,0,false,false],medium:[75,1,0,1,1,false,true],high:[90,2,2,1,2,true,true],ultra:[100,3,4,2,2,true,true]}['${preset}'];const v={preset:'${preset}'};['resolution','shadows','aa','reflections','clouds','occlusion','bloom'].forEach((k,i)=>v[k]=L[i]);P.view.configure(v);P.fx.quality('${preset}');P.hero.quality?.('${preset}')})()`);
  if(flag('eval'))await p(flag('eval'));
  const run=async()=>{
    const table={};
    await hud(false);
    for(const [name,v] of Object.entries(stills)){
      if(!want(name))continue;
      await place(v[0],Math.max(v[1],.03),v[2],0,0);await set(v[6],v[7]);await step(.5);await cam(v);
      if(!bench){await shot(name);continue}
      table[name]=await c.ev(`(async()=>{
        const P=window.pilot,r=P.view.renderer,gl=r.getContext(),x=gl.getExtension('EXT_disjoint_timer_query_webgl2'),t0=P.state().time+1,px=new Uint8Array(4),gpu=[],wall=[];
        const one=(i,q)=>{const a=performance.now();if(q)gl.beginQuery(x.TIME_ELAPSED_EXT,q);P.view.shadow();P.view.render(t0+i/60,P.view.camera.position,0,0,P.vel);if(q)gl.endQuery(x.TIME_ELAPSED_EXT);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);return performance.now()-a};
        for(let i=0;i<20;i++)one(i);
        for(let i=20;i<100;i++){const q=x&&gl.createQuery();wall.push(one(i,q));if(q){for(let k=0;k<200&&!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE);k++)await new Promise(d=>setTimeout(d,0));if(!gl.getParameter(x.GPU_DISJOINT_EXT))gpu.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6);gl.deleteQuery(q)}}
        const m=a=>{a.sort((p,q)=>p-q);return a.length?+a[a.length>>1].toFixed(2):null};const g=[...gpu];
        return {gpu:m(gpu),p25:g.sort((a,b)=>a-b)[g.length>>2]?.toFixed(2),wall:m(wall),calls:P.view.scene.userData.frameInfo?.calls,tris:P.view.scene.userData.frameInfo?.triangles}})()`);
      console.log(name.padEnd(11),JSON.stringify(table[name]));
    }
    await hud(true);await p('(P.hero.root.visible=true,0)');
    if(bench){const mean=k=>(Object.values(table).reduce((s,t)=>s+ +t[k],0)/Object.keys(table).length).toFixed(2);console.log('mean gpu',mean('gpu'),'p25',mean('p25'),'wall',mean('wall'));fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'bench-'+preset+'.json'),JSON.stringify(table,null,1));return}
    await set('clear',1);
    for(const [name,fn] of Object.entries(effects))if(want(name))try{await p('(P.fx.clear(),0)');await fn()}catch(e){console.log('EFFECT FAILED',name,e.message)}
  };
  if(bench)await withBenchLock(run);else await run();
  const seen=[...new Set(c.logs)];if(seen.length)console.log(seen.slice(0,12).join('\n'));
}finally{c.close();server.close()}
