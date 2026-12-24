// Contact sheet of suits x poses x views, straight from the source modules (no game build needed).
//   node scripts/iron-warrior/dev/sheet.mjs out.jpg [suits=0,1,..] [poses=rest,hover,cruise,fire,beam,run,stand] [views=0.38 (radians, 0 = behind, 3.14 = front)] [camera distance]
import path from 'node:path';import {build} from 'esbuild';
import {root,serve} from './server.mjs';import {launch,GPU_FLAGS} from '../../perf/cdp.mjs';
const [out,suits='0,1,2,3',poses='rest,hover,cruise,fire,beam,run',views='0.38',far='']=process.argv.slice(2);
const built=await build({entryPoints:[path.join(root,'scripts/iron-warrior/dev/sheet-page.js')],bundle:true,format:'iife',target:'es2022',write:false,absWorkingDir:root,
  alias:{AEGIS:path.join(root,'vendor/iron-warrior/aegis/src'),three:'three-aegis'},define:{__ASSETS19__:'{}',DEBUG:'true',MOTOR_WORKER:'""'}});
const {server,url}=await serve({'/iron-warrior/sheet.html':'<!doctype html><body><i id="iw-model-status"></i><script src="sheet.js"></script>','/iron-warrior/sheet.js':built.outputFiles[0].text});
const list=suits.split(',').map(Number),P=poses.split(','),V=views.split(',').map(Number);
const c=await launch({port:9400+Math.floor(Math.random()*500),w:1400,h:900,gl:GPU_FLAGS});
try{
  await c.viewport(P.length*V.length*230+20,list.length*300+20);
  await c.goto(url+'/iron-warrior/sheet.html');await c.waitFor('window.loaded');
  console.log((await c.ev(`window.sheet(${JSON.stringify(list)},${JSON.stringify({poses:P,views:V,far:+far||0})})`)).join(' '));
  await c.shot(path.resolve(out),{quality:82});
}catch(e){console.log('ERROR',e.message);process.exitCode=1;}
finally{if(c.logs.length)console.log(c.logs.slice(0,8).join('\n'));c.close();server.close();setTimeout(()=>process.exit(),1700);}
