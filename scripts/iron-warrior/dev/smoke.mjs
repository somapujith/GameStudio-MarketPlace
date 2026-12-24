// Plays all four modes with simple bots and fails on a console error, NaN, or a mode that does not start, end or clean up.
//   node scripts/iron-warrior/build.mjs --debug && node scripts/iron-warrior/dev/smoke.mjs [--shots outDir]
// Runs stepped at 60 Hz, about a minute. Most frames skip the draw call, so this checks the simulation, not the picture.
import path from 'node:path';
import {serve} from './server.mjs';import {launch,GPU_FLAGS} from '../../perf/cdp.mjs';
import {installBots} from './bots.mjs';
const out=process.argv.includes('--shots')?process.argv[process.argv.indexOf('--shots')+1]:null;
const {server,url}=await serve();
const c=await launch({port:9400+Math.floor(Math.random()*400),w:960,h:630,gl:GPU_FLAGS});
let failed=0;
const run=async(name,body,ok)=>{
  const t0=Date.now();let got;
  try{got=await c.ev(`(()=>{const P=window.pilot,B=window.bots;${body}})()`);}catch(e){got='threw '+e.message.slice(0,300);}
  const pass=typeof got!=='string'&&ok(got);if(!pass)failed++;
  console.log((pass?'ok   ':'FAIL ')+name.padEnd(34)+String(Date.now()-t0).padStart(6)+' ms  '+JSON.stringify(got));
  if(out){await c.ev('window.bots.frame()');await c.shot(path.join(path.resolve(out),name.replace(/\W+/g,'-')+'.jpg'),{quality:80});}
};
try{
  await c.viewport(960,540,1,false);
  await c.goto(url+'/iron-warrior/index.html#capture');
  await c.waitFor("window.pilot&&document.body.dataset.mode==='home'",90000);
  await installBots(c);
  await run('free flight: tower launch',"P.play();B.step(1);B.hold(['KeyW','ShiftLeft'],2);const {flying,speed,suit}=P.state();return {flying,speed,suit}",s=>s.flying&&s.speed>40);
  await run('free flight: every ability',"return B.abilities()",r=>r.missing.length===0);
  await run('free flight: ride the coaster',"return B.ride()",r=>r.boarded&&r.left&&r.flying);
  await run('gate run: finish',"P.pause();document.getElementById('course').click();return B.course(120)",r=>r.finished&&r.end?.outcome==='won'&&r.end.seconds>10);
  await run('patrol: clear a call',"P.menu();document.getElementById('patrol').click();return B.patrol(75,1)",r=>r.kills>=3);
  await run('patrol: knocked out, retry',"P.actions.hurt(1);for(let i=0;i<90&&!P.actions.dead;i++){P.actions.hurt(30,null);B.step(.3)}const dead=P.actions.dead,end=B.end;B.step(.5);document.getElementById('retry').click();B.step(.3);return {dead,end,again:P.actions.incidents.active&&!P.actions.dead}",r=>r.dead&&r.again&&r.end?.outcome==='lost');
  await run('invasion: fight',"P.pause();document.getElementById('invasion').click();return B.invasion(45)",r=>r.units>0&&(r.kills>0||r.links<6));
  await run('invasion: win',"return B.win()",r=>r.phase==='won'&&r.end?.outcome==='won');
  await run('skyport: fight, back to the city',"P.pause();document.getElementById('meridian').click();return B.skyport(30)",r=>r.visited&&r.enemies<5);
  await run('menu, other suit, deploy',"P.pause();P.menu();B.step(.2);const clean=!P.invasion.active&&!P.actions.incidents.active&&!P.course.active&&document.body.className.replace('iw-suit-loading','').trim()==='';return {clean}",r=>r.clean);
  await c.ev(`document.querySelector('[data-armor-index="8"]').click()`);await c.waitFor('window.pilot.hero.ready&&window.pilot.hero.selected===8',60000);
  await run('hulkbuster in the city',"P.play();B.step(1);B.hold(['KeyW','ShiftLeft'],2);const {flying,speed,suit}=P.state();return {flying,speed,suit}",s=>s.flying&&s.suit===8);
  const errs=await c.ev('window.bots.errors');
  if(errs.length||c.logs.some(l=>/^\[(error|exception|assert)/.test(l))){failed++;console.log('FAIL console:',errs,c.logs.slice(0,10));}
}catch(e){failed++;console.log('FAIL',e.message);}
finally{c.close();server.close();console.log(failed?failed+' failed':'all passed');setTimeout(()=>process.exit(failed?1:0),1700);}
