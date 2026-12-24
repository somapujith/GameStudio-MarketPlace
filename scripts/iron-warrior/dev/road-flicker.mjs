// How much the street crawls and flickers while the camera moves, against a 16-sample reference of the very same frame.
//   node scripts/iron-warrior/build.mjs --debug
//   node scripts/iron-warrior/dev/road-flicker.mjs [outDir] [--level=2] [--views=walk,low] [--size=1280x720] [--wet] [--eval=js run once, P is window.pilot] [--runtime=other/runtime.js]
// The simulation stands still; only the camera (and the shadow map that follows it) moves along each path.
//   alias    mean distance from the reference on the road, in 8-bit steps: jagged or blurred paint, noise
//   flicker  mean change of that distance from one frame to the next: what the eye sees as crawling
//   hot      share of road pixels that jump by more than 12 steps between two frames
//   edges    flicker over everything that is not road
// With outDir, name.png is the view and name-heat.png shows where it flickers (yellow on the road, red elsewhere).
import path from 'node:path';import fs from 'node:fs';
import {serve} from './server.mjs';import {launch,GPU_FLAGS} from '../../perf/cdp.mjs';
const args=process.argv.slice(2),flag=(n,d)=>args.find(a=>a.startsWith('--'+n+'='))?.slice(n.length+3)??d;
const out=args.find(a=>!a.startsWith('--')),only=flag('views','').split(',').filter(Boolean),level=+flag('level','2');
const [w,h]=flag('size','1280x720').split('x').map(Number);
// [eye x,y,z, look x,y,z, metres per frame along the view]
const views={
  walk:[2,2.4,330,-3,1,300,.07],low:[1,13,350,0,4,300,.6],cross:[-14,3,296,40,0,262,.12],
  hover:[0,60,330,-6,0,260,.05],high:[40,210,420,-60,0,240,1.2],bridge:[3,20,150,0,14,90,.4],
};
const {server,url}=await serve(flag('runtime')?{'/iron-warrior/runtime.js':fs.readFileSync(flag('runtime'))}:{});
const c=await launch({port:9000+Math.floor(Math.random()*900),w,h:h+90,gl:GPU_FLAGS});
const p=e=>c.ev(`(async()=>{const P=window.pilot;return (${e})})()`);
try{
  await c.viewport(w,h);
  await c.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{let s=9176423;Math.random=()=>((s=Math.imul(s^s>>>15,s|1)+0x6d2b79f5|0,(s^s>>>14)>>>0)/4294967296)})()`});
  await c.goto(url+'/iron-warrior/index.html#capture');
  await c.waitFor("window.pilot&&document.body.dataset.mode==='home'",90000);
  await p('P.play()');
  await c.ev(`(()=>{const P=window.pilot;for(let i=0;i<20;i++)P.step(1/60);P.quality.level=${level};P.view.weather.set('${args.includes('--wet')?'rain':'clear'}',true);P.view.sunset(false);P.pos.set(0,60,330);P.setFly(true);for(let i=0;i<30;i++)P.step(1/60);P.hero.root.visible=false})()`);
  if(flag('eval'))await p(flag('eval'));
  for(const [name,v] of Object.entries(views)){
    if(only.length&&!only.includes(name))continue;
    const r=await c.ev(`(async()=>{
      const P=window.pilot,V=P.view,cam=V.camera,gl=V.renderer.getContext(),W=gl.drawingBufferWidth,H=gl.drawingBufferHeight,v=${JSON.stringify(v)};
      const len=Math.hypot(v[3]-v[0],v[4]-v[1],v[5]-v[2]),dir=[(v[3]-v[0])/len,(v[4]-v[1])/len*.2,(v[5]-v[2])/len];
      const px=new Uint8Array(W*H*4),luma=()=>{gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,px);const a=new Float32Array(W*H);for(let i=0;i<a.length;i++)a[i]=.3*px[i*4]+.59*px[i*4+1]+.11*px[i*4+2];return a};
      let T=P.state().time+1;const where=P.pos.clone();
      const place=k=>{cam.fov=61;cam.position.set(v[0]+dir[0]*v[6]*k,v[1]+dir[1]*v[6]*k,v[2]+dir[2]*v[6]*k);cam.lookAt(v[3]+dir[0]*v[6]*k,v[4]+dir[1]*v[6]*k,v[5]+dir[2]*v[6]*k);cam.updateProjectionMatrix();cam.updateMatrixWorld();where.copy(cam.position)};
      const draw=()=>{V.render(T,where,0,0,P.vel);return luma()};
      place(0);V.shadow();for(let i=0;i<3;i++){T+=.2;draw()}
      const mats=new Set([P.city.pavement,P.city.deckRoad].filter(Boolean));
      const base=draw();for(const m of mats)m.emissive.setRGB(-9,-9,-9);const lit=draw();for(const m of mats)m.emissive.setRGB(0,0,0);
      const road=base.map((x,i)=>lit[i]<2&&x>5?1:0),halton=(i,b)=>{let f=1,r=0;while(i){f/=b;r+=f*(i%b);i=Math.floor(i/b)}return r};
      const heat=new Float32Array(W*H);let prev,alias=0,flick=0,hot=0,edge=0,n=0,m=0;
      for(let k=0;k<7;k++){
        place(k);V.shadow();T+=.2;const a=draw(),ref=new Float32Array(a.length);
        for(let j=0;j<16;j++){cam.setViewOffset(W,H,halton(j+1,2)-.5,halton(j+1,3)-.5,W,H);cam.updateProjectionMatrix();const b=draw();for(let i=0;i<b.length;i++)ref[i]+=b[i]/16}
        cam.clearViewOffset();
        const e=a.map((x,i)=>x-ref[i]);
        for(let i=0;i<e.length;i++){if(road[i])alias+=Math.abs(e[i]);if(prev){const d=Math.abs(e[i]-prev[i]);heat[i]+=d;if(road[i]){flick+=d;n++;if(d>12)hot++}else{edge+=d;m++}}}
        prev=e;
      }
      let map;if(${!!out}){const k=document.createElement('canvas');k.width=W;k.height=H;const x=k.getContext('2d'),im=x.createImageData(W,H);for(let i=0;i<heat.length;i++){const j=((H-1-(i/W|0))*W+i%W)*4,q=Math.min(255,heat[i]*4);im.data[j]=q;im.data[j+1]=road[i]?q:0;im.data[j+2]=road[i]?40:0;im.data[j+3]=255}x.putImageData(im,0,0);map=k.toDataURL('image/png')}
      place(0);draw();
      return {map,size:W+'x'+H,road:+(road.reduce((a,b)=>a+b,0)/road.length).toFixed(2),alias:+(alias/n*6/7).toFixed(2),flicker:+(flick/n).toFixed(2),hot:+(hot/n*100).toFixed(2),edges:+(edge/m).toFixed(2)}})()`);
    if(r.map)fs.mkdirSync(out,{recursive:true}),fs.writeFileSync(path.join(out,name+'-heat.png'),Buffer.from(r.map.split(',')[1],'base64'));delete r.map;
    console.log(name.padEnd(8),JSON.stringify(r));
    if(out){await c.ev(`(()=>{const s=document.createElement('style');s.textContent='body>*:not(canvas):not(#game):not(main){visibility:hidden!important}canvas{visibility:visible!important}';document.head.append(s);const V=window.pilot.view;V.render(window.pilot.state().time+9,V.camera.position,0,0,window.pilot.vel)})()`);await c.shot(path.join(path.resolve(out),name+'.png'));}
  }
  if(c.logs.length)console.log([...new Set(c.logs)].slice(0,8).join('\n'));
}catch(e){console.log('ERROR',e.message);process.exitCode=1}
finally{c.close();server.close();setTimeout(()=>process.exit(),1200)}
