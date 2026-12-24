// Opens the game inside the site's own wrapper in the ways a browser can hide or squeeze it, and fails on a false error, a GL error,
// a wrong picture size, an armory that does not open or a Deploy that does not fly.
//   node scripts/iron-warrior/build.mjs --debug && node scripts/iron-warrior/dev/hidden-start.mjs [case ...] [--shots outDir]
// The 90 s limit of the wrapper is cut to LIMIT in the test bundle only. About ten seconds a case; all of them take two minutes.
import path from 'node:path';import {createServer} from 'node:net';import {build} from 'esbuild';
import {serve,root} from './server.mjs';import {launch,GPU_FLAGS} from '../../perf/cdp.mjs';
const LIMIT=6000,args=process.argv.slice(2),at=args.indexOf('--shots'),out=at<0?null:path.resolve(args.splice(at,2)[1]);
const file=path.join(root,'src/games/iron-warrior/IronWarriorGame.jsx').replaceAll('\\','/');
const bundle=await build({stdin:{resolveDir:root,loader:'jsx',contents:`import {createRoot} from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';import Game from '${file}';
  createRoot(document.getElementById('root')).render(<MemoryRouter><Game/></MemoryRouter>);`},
  bundle:true,write:false,outdir:path.join(root,'out'),jsx:'automatic',format:'iife',alias:{'@':path.join(root,'src')},define:{'process.env.NODE_ENV':'"production"'},loader:{'.woff':'dataurl','.woff2':'dataurl'},
  plugins:[{name:'short',setup(b){b.onLoad({filter:/IronWarriorGame\.jsx$/},async a=>{
    const text=(await import('node:fs')).readFileSync(a.path,'utf8');if(!text.includes('LATE=90000'))throw Error('LATE=90000 not found');
    return {contents:text.replace('LATE=90000','LATE='+LIMIT),loader:'jsx'};});}}]});
const pick=ext=>bundle.outputFiles.find(f=>f.path.endsWith(ext)).text;
// `stall` holds the engine's download until it is let go: a boot that really hangs.
const host=stall=>`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/wrap.css"><style id="squeeze"></style><body><div id="root"></div><script>window.seen=[];addEventListener('message',e=>{const t=String(e.data?.type);if(t.startsWith('iron-warrior:'))seen.push(t.slice(13))});
  window.go=new Promise(r=>window.release=r);${stall?'':'release();'}</script><script src="/wrap.js"></script></body>`;
const {server,url}=await serve({'/wrap.js':pick('.js'),'/wrap.css':pick('.css'),'/play.html':host(false),'/stall.html':host(true)});
const port=await new Promise(done=>{const s=createServer().listen(0,'127.0.0.1',()=>{const n=s.address().port;s.close(()=>done(n));});});
const main=await launch({port,w:1016,h:795,gl:GPU_FLAGS}),sleep=main.sleep;
// Every texture or buffer asked for with no size. Chrome stops printing GL errors after a while and says nothing at all about 0 x 0.
const ZERO="window.zeros=[];for(const [name,at] of [['texStorage2D',3],['renderbufferStorage',2],['renderbufferStorageMultisample',3]]){const real=WebGL2RenderingContext.prototype[name];WebGL2RenderingContext.prototype[name]=function(...a){if(!(a[at]>0&&a[at+1]>0))zeros.push(name+' '+a[at]+' x '+a[at+1]);return real.apply(this,a)}}";
const HOLD="if(parent!==window){const get=fetch;window.fetch=async(...a)=>{if(String(a[0]).includes('runtime.js'))await parent.go;return get(...a)}}";
const SIZE={zero:'width:0!important;height:0!important',none:'display:none!important',flat:'height:0!important',thin:'width:0!important',line:'height:1px!important'};

/** A second tab, opened behind the first one. */
async function tab(address){
  const {targetId}=await main.send('Target.createTarget',{url:'about:blank',background:true});
  const {webSocketDebuggerUrl}=(await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t=>t.id===targetId);
  const sock=new WebSocket(webSocketDebuggerUrl),wait=new Map(),heard=[];let id=0;await new Promise(r=>sock.onopen=r);
  sock.onmessage=m=>{const d=JSON.parse(m.data);if(d.id){wait.get(d.id)(d);wait.delete(d.id);}else heard.forEach(f=>f(d));};
  const send=(method,params={})=>new Promise((res,rej)=>{wait.set(++id,d=>d.error?rej(Error(JSON.stringify(d.error))):res(d.result));sock.send(JSON.stringify({id,method,params}));});
  await send('Runtime.enable');await send('Page.enable');
  const page={...main,send,on:f=>heard.push(f),
    async ev(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;},
    front:()=>main.send('Target.activateTarget',{targetId}),end:async()=>{sock.close();await main.send('Target.closeTarget',{targetId});}};
  await watch(page);await send('Page.addScriptToEvaluateOnNewDocument',{source:ZERO});await send('Page.navigate',{url:address});return page;
}
let gl={};
async function watch(page){
  page.on(d=>{const text=d.method==='Log.entryAdded'?d.params.entry.text:d.method==='Runtime.exceptionThrown'?'exception '+d.params.exceptionDetails.exception?.description:'';
    if(!/GL|^exception/.test(text))return;const key=text.replace(/^\[[^\]]*\]\s*/,'').slice(0,90);gl[key]=(gl[key]||0)+1;});
  await page.send('Log.enable');
}
await watch(main);await main.send('Page.addScriptToEvaluateOnNewDocument',{source:ZERO+HOLD});
const state=page=>page.ev(`(()=>{const f=document.querySelector('iframe'),w=f.contentWindow,d=w.document,P=w.pilot,c=P?.view.renderer.domElement;return {hidden:document.hidden,size:[w.innerWidth,w.innerHeight],canvas:c?[c.width,c.height]:null,
  mode:d.body?.dataset.mode,last:seen.at(-1),error:document.querySelector('.iron-warrior-door[role=alert] p')?.textContent||'',aspect:P?+P.view.camera.aspect.toFixed(3):0,open:!!d.getElementById('iw-boot')?.hidden,suit:!!P?.hero.ready,fly:!!P?.state().flying,home:P?P.state().time:0}})()`);
async function until(page,ok,ms=45000){const t0=Date.now();let s;for(;;){s=await state(page).catch(()=>null);if(s&&ok(s))return s;if(Date.now()-t0>ms)throw Error('gave up on '+ok+' at '+JSON.stringify(s));await sleep(200);}}
const squeeze=(page,name)=>page.ev(`document.getElementById('squeeze').textContent=${JSON.stringify(name?`iframe{${SIZE[name]}}`:'')}`);
const opened=s=>s.mode==='home'&&s.open&&s.suit&&s.last!=='error';
let failed=0;
const check=(what,ok,got)=>{if(!ok)failed++;console.log('  '+(ok?'ok   ':'FAIL ')+what+(ok?'':'  '+JSON.stringify(got)));};
const fits=s=>s.canvas&&Math.abs(s.canvas[0]/s.canvas[1]-s.size[0]/s.size[1])<.01&&Math.abs(s.aspect-s.size[0]/s.size[1])<.01;
async function shot(page,name){if(!out)return;const {data}=await page.send('Page.captureScreenshot',{format:'jpeg',quality:80});const fs=await import('node:fs');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,name+'.jpg'),Buffer.from(data,'base64'));}
const click=(page,id)=>page.ev(`document.querySelector('iframe').contentDocument.getElementById('${id}').click()`);
async function deploy(page,name){
  await click(page,'iw-launch');const s=await until(page,s=>s.mode==='play');await sleep(800);
  check('Deploy opens the city at the right size',fits(await state(page)),s);await shot(page,name+'-city');
}
const quiet=async(what,page=main)=>{
  const zeros=await page.ev("document.querySelector('iframe').contentWindow.zeros.splice(0)");
  check('no GL error, no empty target '+what,!Object.keys(gl).length&&!zeros.length,{...gl,zeros:[...new Set(zeros)].join(', ')});gl={};};
const start=async(address='/play.html')=>{gl={};await main.goto('about:blank');await main.goto(url+address);await main.waitFor("!!document.querySelector('iframe')");};

const cases={
  // The plain case: a healthy game that is simply left alone for longer than the limit.
  async open(){
    await start();await until(main,opened);await sleep(LIMIT+3000);
    const s=await state(main);check('no error over a running armory',!s.error,s);await quiet('');await deploy(main,'open');
  },
  async tab(){
    gl={};const page=await tab(url+'/play.html');
    try{
      await sleep(LIMIT+5000);const s=await state(page);console.log('  behind another tab:',JSON.stringify(s));
      check('no error while behind another tab',!s.error,s);
      await page.front();check('opens once in front',!!await until(page,s=>!s.hidden&&opened(s)).catch(e=>console.log(e.message)),0);
      await sleep(1500);check('right size',fits(await state(page)),await state(page));await quiet('',page);await shot(page,'tab');await deploy(page,'tab');
    }finally{await page.end();}
  },
  ...Object.fromEntries(Object.keys(SIZE).map(name=>[name,async()=>{
    await start();await squeeze(main,name);await sleep(LIMIT+4000);
    const s=await state(main);check('no error without a size',!s.error,s);await quiet('without a size');
    await squeeze(main,null);await until(main,opened);await sleep(300);check('right size when shown',fits(await state(main)),await state(main));await shot(main,name);
    await deploy(main,name);await quiet('after it is shown');
  }])),
  // Squeezed in the armory, in flight and while paused, then back.
  async shrink(){
    await start();await until(main,opened);
    for(const [where,id] of [['armory',null],['flight','iw-launch'],['pause',null]]){
      if(id){await click(main,id);await until(main,s=>s.mode==='play');await sleep(600);}
      if(where==='pause')await main.ev("document.querySelector('iframe').contentWindow.pilot.pause()");
      for(const name of ['flat','thin','zero']){
        await squeeze(main,name);await sleep(500);await quiet(`${where}, ${name}`);await squeeze(main,null);await sleep(400);const s=await state(main);check(`${where}, ${name}: right size again`,fits(s),s);
      }
      await shot(main,'shrink-'+where);
    }
  },
  // A boot that stands still must still say so, and a late answer takes the message away.
  async stall(){
    await start('/stall.html');const s=await until(main,s=>s.error,LIMIT+6000).catch(()=>null);check('a real stop is reported',/stopped responding/.test(s?.error),s);
    await main.ev('release()');const after=await until(main,s=>opened(s)&&!s.error).catch(e=>console.log(e.message));check('the message goes when the boot goes on',!!after,after);await quiet('');
  },
};
try{for(const name of args.length?args:Object.keys(cases)){console.log(name);try{await cases[name]();}catch(e){failed++;console.log('  FAIL '+e.message.slice(0,400));}}}
finally{main.close();server.close();console.log(failed?failed+' failed':'all passed');setTimeout(()=>process.exit(failed?1:0),1700);}
