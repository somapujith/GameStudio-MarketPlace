// The hands of every suit at rest: palm, both sides and fingertips, with the finger joints marked. Prints joint positions in mm.
//   node scripts/iron-warrior/dev/hands.mjs out.jpg [suits=0,1,..] [side 1 = right, 0 = left]
import path from 'node:path';import {build} from 'esbuild';
import {root,serve} from './server.mjs';import {launch,GPU_FLAGS} from '../../perf/cdp.mjs';
const [out,suits='0,1,2,3',side='1']=process.argv.slice(2),list=suits.split(',').map(Number);
const built=await build({entryPoints:[path.join(root,'scripts/iron-warrior/dev/hands-page.js')],bundle:true,format:'iife',target:'es2022',write:false,absWorkingDir:root,
  alias:{AEGIS:path.join(root,'vendor/iron-warrior/aegis/src'),three:'three-aegis'},define:{__ASSETS19__:'{}',DEBUG:'true',MOTOR_WORKER:'""'}});
const {server,url}=await serve({'/iron-warrior/hands.html':'<!doctype html><body><i id="iw-model-status"></i><script src="hands.js"></script>','/iron-warrior/hands.js':built.outputFiles[0].text});
const c=await launch({port:9400+Math.floor(Math.random()*500),w:1100,h:900,gl:GPU_FLAGS});
try{
  await c.viewport(4*260,list.length*300);
  await c.goto(url+'/iron-warrior/hands.html');await c.waitFor('window.loaded');
  console.log((await c.ev(`window.hands(${JSON.stringify(list)},${side})`)).join('\n'));
  await c.shot(path.resolve(out),{quality:82});
}catch(e){console.log('ERROR',e.message);process.exitCode=1;}
finally{if(c.logs.length)console.log(c.logs.slice(0,8).join('\n'));c.close();server.close();setTimeout(()=>process.exit(),1700);}
