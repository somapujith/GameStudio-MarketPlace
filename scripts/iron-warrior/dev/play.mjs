// Drives the real game (needs a debug build: node scripts/iron-warrior/build.mjs --debug) and takes screenshots.
//   node scripts/iron-warrior/dev/play.mjs steps.mjs outDir [WxH] [--phone]
// steps.mjs: export default async ({c,p,shot,step,suit,url})=>{...}
//   p('expr')  evaluates with P = window.pilot (pos, vel, keys, hero, view, state(), setFly, look(yaw,pitch), play(route,renew,patrol,practice,invade), reset ...)
//   step(sec)  advances the game deterministically at 60 Hz (the page is opened with #capture, so nothing moves on its own)
//   suit(i)    selects suit i in the armory and waits for it; shot('name') saves outDir/name.jpg
// Pass --dir=folder to drive another built copy of public/.
// Pass --live to run in real time (no #capture) for frame-time or real-input checks.
import path from 'node:path';import {createServer} from 'node:net';import {pathToFileURL} from 'node:url';
import {serve} from './server.mjs';import {launch,GPU_FLAGS} from '../../perf/cdp.mjs';
const args=process.argv.slice(2),flags=args.filter(a=>a.startsWith('--')),[steps,out,size='1280x720']=args.filter(a=>!a.startsWith('--'));
const [w,h]=size.split('x').map(Number),phone=flags.includes('--phone'),live=flags.includes('--live');
const copy=flags.find(f=>f.startsWith('--dir='))?.slice(6);
const {server,url}=await serve({},copy&&path.resolve(copy));
const port=await new Promise(done=>{const s=createServer().listen(0,'127.0.0.1',()=>{const n=s.address().port;s.close(()=>done(n));});});
const c=await launch({port,w,h:h+90,gl:GPU_FLAGS});
const p=e=>c.ev(`(async()=>{const P=window.pilot;return (${e})})()`);
const api={c,p,url,
  shot:n=>c.shot(path.join(path.resolve(out),n+'.jpg'),{quality:84}),
  step:s=>c.ev(`(()=>{const n=Math.round(${s}*60);for(let i=0;i<n;i++)window.pilot.step(1/60);return n})()`),
  async suit(i){await c.ev(`document.querySelector('[data-armor-index="${i}"]').click()`);await c.waitFor(`window.pilot.hero.selected===${i}&&window.pilot.hero.ready`,60000);}};
try{
  await c.viewport(w,h,phone?2:1,phone);
  await c.goto(url+'/iron-warrior/index.html'+(live?'':'#capture'));
  await c.waitFor("window.pilot&&document.body.dataset.mode==='home'",90000);
  await (await import(pathToFileURL(path.resolve(steps)))).default(api);
}catch(e){console.log('ERROR',e.message);process.exitCode=1;}
finally{if(c.logs.length)console.log(c.logs.slice(0,12).join('\n'));c.close();server.close();setTimeout(()=>process.exit(),1700);}
