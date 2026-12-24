// Frame time, draw calls, triangles, GPU time, video memory and garbage of the real game, scene by scene, on the real GPU.
// Needs a debug build (node scripts/iron-warrior/build.mjs --debug).
//   node scripts/iron-warrior/dev/bench.mjs [--dir public] [--size 1920x1080] [--dpr 1] [--cpu 1] [--preset auto|low|medium|high|ultra] [--fixed]
//        [--scenes armory,hulkbuster,deck,hover,streets,patrol,invasion] [--rounds 3] [--seconds 5] [--leak 60] [--shots dir] [--label name] [--out file.jsonl] [--paced]
// --dir     another built copy of public/ to compare with (it must contain iron-warrior/)
// --fixed   adaptive quality off, so two builds draw the same picture; without it the numbers are what a first-time player gets
// --leak N  after the scenes, N s of patrol: heap after a full collection at both ends, and the allocation rate
// --paced   keep vsync and the game's own frame caps (default: every cap off, so a frame time is the real cost of the frame)
// --passes  split every frame by render target (viewport size): draws, triangles and GPU ms of shadows, mirrors, main view and post effects
// --ab f.json  what costs what: [{"name","on","off"}] (js, P = window.pilot) are switched on and off by turns in one page, in the first of --scenes
// Every round is a fresh Chrome profile holding the machine-wide bench lock. Medians over the rounds are printed; each round is one JSON line in --out.
import fs from 'node:fs';import path from 'node:path';import net from 'node:net';
import {serve,root} from './server.mjs';import {launch,GPU_FLAGS} from '../../perf/cdp.mjs';import {withBenchLock} from '../../perf/lock.mjs';
const args=Object.fromEntries(process.argv.slice(2).reduce((all,a,i,v)=>{if(a.startsWith('--'))all.push([a.slice(2),v[i+1]&&!v[i+1].startsWith('--')?v[i+1]:true]);return all;},[]));
const [w,h]=String(args.size||'1920x1080').split('x').map(Number),dpr=+(args.dpr||1),rounds=+(args.rounds||3),seconds=+(args.seconds||5);
const preset=args.preset||'auto',dir=path.resolve(root,args.dir||'public'),label=args.label||path.basename(dir);
const scenes=String(args.scenes||'armory,deck,hover,streets,patrol,invasion').split(',');
const recorder=passes=>`(()=>{
 const G=window.__bench={on:false,frames:[],cpu:[],draws:0,tris:0,calls:[],triangles:[],gpu:[],long:[],alloc:0,tex:0,buf:0,shaders:0,programs:[]};
 const P=WebGL2RenderingContext.prototype,wrap=(n,f)=>{const o=P[n];if(o)P[n]=function(...a){f.apply(this,a);return o.apply(this,a);};};
 const tri=(m,n)=>m===4?n/3:m===5||m===6?n-2:0;
 wrap('drawElements',(m,n)=>{G.draws++;G.tris+=tri(m,n);});wrap('drawArrays',(m,f,n)=>{G.draws++;G.tris+=tri(m,n);});
 wrap('drawElementsInstanced',(m,n,t,o,i)=>{G.draws++;G.tris+=tri(m,n)*i;});wrap('drawArraysInstanced',(m,f,n,i)=>{G.draws++;G.tris+=tri(m,n)*i;});
 const px=f=>({34842:8,34836:16,35056:4,35898:4,36012:4,33190:4,33189:2,35907:4,32856:4,33321:1,33323:2,33325:2,33327:4,36013:8,33326:4}[f]||4);
 const bound={},texSize=new Map(),bufSize=new Map(),rbSize=new Map();
 const key=t=>t===3553?t:t===32879?t:t===35866?t:34067;
 const put=(map,o,id,v,f)=>{if(!o)return;const m=map.get(o)||{};G[f]+=v-(m[id]||0);m[id]=v;map.set(o,m);};
 const drop=(map,o,f)=>{const m=map.get(o);if(m){for(const v of Object.values(m))G[f]-=v;map.delete(o);}};
 wrap('bindTexture',(t,o)=>{bound[t]=o;});wrap('bindBuffer',(t,o)=>{bound['b'+t]=o;});wrap('bindRenderbuffer',(t,o)=>{bound.rb=o;});
 wrap('texStorage2D',(t,l,f,x,y)=>{let s=0;for(let i=0;i<l;i++)s+=Math.max(1,x>>i)*Math.max(1,y>>i)*px(f);put(texSize,bound[key(t)],'s',s*(t===34067?6:1),'tex');});
 wrap('texStorage3D',(t,l,f,x,y,z)=>put(texSize,bound[t],'s',x*y*z*px(f)*(l>1?1.33:1),'tex'));
 wrap('texImage2D',(t,l,f,...r)=>{const s=r.length===3?r[2]:null,x=s?s.width:r[0],y=s?s.height:r[1];put(texSize,bound[key(t)],t+':'+l,x*y*px(f),'tex');});
 wrap('deleteTexture',o=>drop(texSize,o,'tex'));
 wrap('renderbufferStorageMultisample',(t,s,f,x,y)=>put(rbSize,bound.rb,'s',x*y*px(f)*Math.max(1,s),'tex'));
 wrap('renderbufferStorage',(t,f,x,y)=>put(rbSize,bound.rb,'s',x*y*px(f),'tex'));wrap('deleteRenderbuffer',o=>drop(rbSize,o,'tex'));
 const bd=P.bufferData;P.bufferData=function(t,d,...r){put(bufSize,this.getParameter(t===34963?34965:t===35345?35368:34964),'s',typeof d==='number'?d:d?.byteLength||0,'buf');return bd.call(this,t,d,...r);};
 wrap('deleteBuffer',o=>drop(bufSize,o,'buf'));
 wrap('linkProgram',()=>{G.shaders++;if(G.on)G.programs.push(Math.round(performance.now()));});
 let gl,ext,pending=[];const gc=HTMLCanvasElement.prototype.getContext;
 HTMLCanvasElement.prototype.getContext=function(k,...a){const c=gc.call(this,k,...a);if(k==='webgl2'&&this.id==='game'&&c&&!gl){gl=c;ext=c.getExtension('EXT_disjoint_timer_query_webgl2');}return c;};
 new PerformanceObserver(l=>{for(const e of l.getEntries())G.long.push([Math.round(e.startTime),Math.round(e.duration)]);}).observe({type:'longtask',buffered:true});
 let view='',seg=null,segs=[];
 if(${passes}){
  G.passes={};wrap('viewport',(x,y,a,b)=>{view=a+'x'+b;});
  const flush=()=>{if(seg){gl.endQuery(ext.TIME_ELAPSED_EXT);if(G.draws>seg.d){seg.n=G.draws-seg.d;seg.t=G.tris-seg.t0;segs.push(seg);}else gl.deleteQuery(seg.q);seg=null;}};
  wrap('bindFramebuffer',()=>{if(!G.on||!ext||segs.length>400)return;flush();const q=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,q);seg={q,d:G.draws,t0:G.tris};});
  for(const n of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced'])wrap(n,()=>{if(seg&&!seg.k)seg.k=view;});
  G.flush=()=>{flush();while(segs.length&&gl.getQueryParameter(segs[0].q,gl.QUERY_RESULT_AVAILABLE)){const e=segs.shift(),m=G.passes[e.k]??={n:0,draws:0,tris:0,ms:0};m.n++;m.draws+=e.n;m.tris+=e.t;m.ms+=gl.getQueryParameter(e.q,gl.QUERY_RESULT)/1e6;gl.deleteQuery(e.q);}};
 }
 const raf=requestAnimationFrame.bind(window);let last=0,heap=0;
 window.requestAnimationFrame=f=>raf(t=>{
  const before=G.draws,tb=G.tris,t0=performance.now();let q;
  if(G.on&&ext&&!G.flush&&pending.length<8){q=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,q);}
  f(t);if(G.flush)G.flush();if(q){gl.endQuery(ext.TIME_ELAPSED_EXT);if(G.draws>before)pending.push(q);else gl.deleteQuery(q);}
  if(G.draws===before)return;
  const t1=performance.now();
  if(G.on){if(last)G.frames.push(t0-last);G.cpu.push(t1-t0);G.calls.push(G.draws-before);G.triangles.push(G.tris-tb);
   const m=performance.memory?.usedJSHeapSize||0;if(heap&&m>heap)G.alloc+=m-heap;heap=m;
   while(pending.length&&gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)){const p=pending.shift();if(!gl.getParameter(ext.GPU_DISJOINT_EXT))G.gpu.push(gl.getQueryParameter(p,gl.QUERY_RESULT)/1e6);gl.deleteQuery(p);}}
  last=t0;});
 G.start=()=>{G.frames=[];G.cpu=[];G.calls=[];G.triangles=[];G.gpu=[];G.long=[];G.programs=[];G.alloc=heap=last=0;if(G.passes)G.passes={};G.t=performance.now();G.on=true;};
 G.stop=()=>{G.on=false;const s=(performance.now()-G.t)/1000,q=(a,p)=>{const b=[...a].sort((x,y)=>x-y);return b.length?+b[Math.min(b.length-1,Math.floor(b.length*p))].toFixed(1):0;};
  const st=window.pilot.state(),c=document.getElementById('game');
  return {fps:+(G.frames.length/s).toFixed(1),p10:q(G.frames,.1),p50:q(G.frames,.5),p95:q(G.frames,.95),p99:q(G.frames,.99),max:q(G.frames,1),cpu:q(G.cpu,.5),cpu95:q(G.cpu,.95),gpu:q(G.gpu,.5),
   calls:q(G.calls,.5),ktris:Math.round(q(G.triangles,.5)/1000),texMB:Math.round(G.tex/1048576),bufMB:Math.round(G.buf/1048576),allocMBs:+(G.alloc/1048576/s).toFixed(1),
   long:G.long.length,longest:Math.max(0,...G.long.map(l=>l[1])),programs:G.programs.length,scale:+(st.scale??1).toFixed(2),level:st.level,buffer:c.width+'x'+c.height,mode:st.mode,speed:Math.round(st.speed),...(G.passes?{passes:Object.fromEntries(Object.entries(G.passes).map(([k,m])=>[k,{perFrame:+(m.n/G.frames.length).toFixed(2),draws:Math.round(m.draws/m.n),ktris:Math.round(m.tris/m.n/1000),ms:+(m.ms/m.n).toFixed(2),msPerFrame:+(m.ms/G.frames.length).toFixed(2)}]))}:{})};};
})()`;
const drive={
 armory:'0',
 hulkbuster:`document.querySelector('[data-armor-index="8"]').click()`,
 deck:'P.play()',
 hover:'(P.play(),P.setFly(true),P.pos.set(0,60,320),P.vel.set(0,0,0),P.look(-.575,-.1))',
 streets:`(P.play(),window.__loop=setInterval(()=>{if(P.pos.z<-60||P.pos.y>60||P.state().speed<25){P.setFly(true);P.pos.set(0,13,330);P.look(0,0);P.vel.set(0,0,-80);}P.keys.add('KeyW');P.keys.add('ShiftLeft');},1200),P.setFly(true),P.pos.set(0,13,330),P.look(0,0))`,
 patrol:`(P.play(false,true,true),window.__loop=setInterval(()=>{const c=document.getElementById('game');c.dispatchEvent(new MouseEvent('mousedown',{button:0}));},400))`,
 invasion:`(P.play(false,true,false,false,true),window.__loop=setInterval(()=>{const c=document.getElementById('game');c.dispatchEvent(new MouseEvent('mousedown',{button:0}));},400))`};
const flags=args.paced?GPU_FLAGS.filter(f=>!/vsync|frame-rate/.test(f)):GPU_FLAGS;
// Asks the system for a port nobody uses: other benchmarks and browsers may be running.
const freePort=()=>new Promise((done,fail)=>{const probe=net.createServer();probe.once('error',fail).listen(0,'127.0.0.1',()=>{const {port}=probe.address();probe.close(()=>done(port));});});
async function round(n){
 const {server,url,sent}=await serve({},dir);
 const c=await launch({port:await freePort(),w,h:h+90,gl:[...flags,'--enable-precise-memory-info','--js-flags=--expose-gc']});
 const p=e=>c.ev(`(async()=>{const P=window.pilot;const r=(${e});return typeof r==='object'?0:r;})()`);
 const result={label,preset,round:n,scenes:{}};
 try{
  await c.viewport(w,h,dpr,false);
  await c.send('Page.addScriptToEvaluateOnNewDocument',{source:recorder(!!args.passes)+(preset==='auto'&&!args.fixed?'':`;localStorage.setItem('iron-warrior.settings.32',${JSON.stringify(JSON.stringify({video:videoFor(preset)}))})`)});
  if(+args.cpu>1)await c.send('Emulation.setCPUThrottlingRate',{rate:+args.cpu});
  const t0=Date.now();await c.goto(url+'/iron-warrior/index.html'+(args.paced?'':'#uncapped'));
  await c.waitFor("document.body.dataset.mode==='error'||window.pilot&&document.body.dataset.mode==='home'",180000);
  result.load=await c.ev(`({ms:Math.round(performance.now()),long:__bench.long.map(l=>l[1]).sort((a,b)=>b-a).slice(0,6)})`);result.load.seen=Date.now()-t0;result.load.MB=+(sent()/1048576).toFixed(1);
  await c.sleep(5000);result.load.settledMB=+(sent()/1048576).toFixed(1);
  if(args.ab){
   const list=[{name:'base',on:'0',off:'0'},...JSON.parse(fs.readFileSync(args.ab,'utf8'))],got=list.map(()=>[]);
   await p(drive[scenes[0]]);await c.sleep(4000);
   for(let k=0;k<4;k++)for(let i=0;i<list.length;i++){await p(list[i].on);await c.sleep(700);await c.ev('__bench.start()');await c.sleep(1500);got[i].push(await c.ev('__bench.stop()'));await p(list[i].off);}
   const m=(a,k)=>a.map(x=>x[k]).sort((x,y)=>x-y)[Math.floor(a.length/2)];
   console.log('ab',scenes[0]);list.forEach((v,i)=>console.log('  '+v.name.padEnd(22),['p50','gpu','cpu','calls','ktris','buffer'].map(k=>k+' '+m(got[i],k)).join('  ')));
   return result;
  }
  for(const s of scenes){
   await p(drive[s]);await c.sleep(s==='armory'?500:s==='hulkbuster'?9000:3000);
   await c.ev('__bench.start()');await c.sleep(seconds*1000);
   result.scenes[s]=await c.ev('__bench.stop()');
   if(args.shots)await c.shot(path.join(path.resolve(args.shots),`${label}-${s}.jpg`),{quality:84});
   await p(`(clearInterval(window.__loop),P.keys.clear(),dispatchEvent(new MouseEvent('mouseup',{button:0})),0)`);
  }
  if(args.leak){
   await p(drive.patrol);await c.sleep(3000);
   const heap=()=>c.ev('(gc(),gc(),performance.memory.usedJSHeapSize)');
   const a=await heap();await c.ev('__bench.start()');await c.sleep(+args.leak*1000);const s=await c.ev('__bench.stop()'),b=await heap();
   result.leak={seconds:+args.leak,startMB:+(a/1048576).toFixed(1),growthMB:+((b-a)/1048576).toFixed(2),allocMBs:s.allocMBs,long:s.long,longest:s.longest,p99:s.p99,texMB:s.texMB};
  }
  if(args.profile){await p(drive[args.profile]);await c.sleep(2500);result.profile=await c.cpuProfile(5000,40);}
 }catch(e){result.error=e.message;}
 finally{result.logs=c.logs.slice(0,6);c.close();server.close();}
 return result;
}
function videoFor(name){
 const v={low:[60,0,0,0,0,false,false],medium:[75,1,0,1,1,false,true],high:[90,2,2,1,2,true,true],ultra:[100,3,4,2,2,true,true]}[name==='auto'?'ultra':name];
 return {preset:name==='auto'?'ultra':name,...Object.fromEntries(['resolution','shadows','aa','reflections','clouds','occlusion','bloom'].map((k,i)=>[k,v[i]])),limit:60,adaptive:!args.fixed,meter:false,...(args.video?JSON.parse(args.video):{})};
}
const all=[];
for(let n=0;n<rounds;n++){
 const r=await withBenchLock(()=>round(n));all.push(r);
 if(args.out)fs.appendFileSync(args.out,JSON.stringify(r)+'\n');
 if(r.error||r.logs.length)console.log('round',n,r.error||'',r.logs.join(' | ').slice(0,700));
 if(r.profile)console.log(r.profile.map(f=>`${String(f.ms).padStart(8)} ms ${String(f.pct).padStart(5)}%  ${f.fn}`).join('\n'));
}
const mid=a=>{const b=a.filter(v=>v!==undefined).sort((x,y)=>x-y);return b[Math.floor(b.length/2)];};
const cols=['fps','p10','p50','p95','p99','max','cpu','cpu95','gpu','calls','ktris','texMB','bufMB','allocMBs','long','longest','programs','scale'];
console.log(`${label}: ${preset}${args.fixed?' fixed':''}, ${w}x${h}@${dpr}, cpu/${args.cpu||1}, ${all.length} round(s), medians`);
console.log('load ms',mid(all.map(r=>r.load?.ms)),'MB',mid(all.map(r=>r.load?.MB)),'then',mid(all.map(r=>r.load?.settledMB)),'long tasks',JSON.stringify(all[0].load?.long));
console.log('scene'.padEnd(10)+cols.map(c=>c.padStart(9)).join('')+'  buffer');
if(!args.ab)for(const s of scenes){const g=all.map(r=>r.scenes[s]).filter(Boolean);if(g.length)console.log(s.padEnd(10)+cols.map(c=>String(mid(g.map(x=>x[c]))).padStart(9)).join('')+'  '+g[0].buffer+' '+(g[0].level??''));}
if(args.passes)for(const s of scenes){const g=all[0].scenes[s];if(!g)continue;console.log(s,'passes by viewport');for(const [k,m] of Object.entries(g.passes).sort((a,b)=>b[1].msPerFrame-a[1].msPerFrame))console.log('  '+k.padEnd(12),JSON.stringify(m));}
if(args.leak)console.log('leak',JSON.stringify(all.map(r=>r.leak)));
process.exit(0);
