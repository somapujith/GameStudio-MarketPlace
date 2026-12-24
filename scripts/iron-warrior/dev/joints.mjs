// One region of every suit: as supplied (2 views), fitted display copy (2 views), worn in the armory over a few seconds (4 views).
//   node scripts/iron-warrior/dev/joints.mjs out.jpg [suits=0,1,..] [region=head|body|shoulder|hand|hips|feet]
import path from 'node:path';import {build} from 'esbuild';
import {root,serve} from './server.mjs';import {launch,GPU_FLAGS} from '../../perf/cdp.mjs';
const [out,suits='0,1,2,3',side='head']=process.argv.slice(2),list=suits.split(',').map(Number);
const built=await build({entryPoints:[path.join(root,'scripts/iron-warrior/dev/joints-page.js')],bundle:true,format:'iife',target:'es2022',write:false,absWorkingDir:root,
  alias:{AEGIS:path.join(root,'vendor/iron-warrior/aegis/src'),three:'three-aegis'},define:{__ASSETS19__:'{}',DEBUG:'true',MOTOR_WORKER:'""'}});
const {server,url}=await serve({'/iron-warrior/joints.html':'<!doctype html><body><i id="iw-model-status"></i><script src="joints.js"></script>','/iron-warrior/joints.js':built.outputFiles[0].text});
const c=await launch({port:9400+Math.floor(Math.random()*500),w:1100,h:900,gl:GPU_FLAGS});
try{
  await c.viewport(8*240+20,list.length*250+20);
  await c.goto(url+'/iron-warrior/joints.html');await c.waitFor('window.loaded');
  await c.ev(`window.joints(${JSON.stringify(list)},'${side}')`);
  await c.shot(path.resolve(out),{quality:82});
}catch(e){console.log('ERROR',e.message);process.exitCode=1;}
finally{if(c.logs.length)console.log(c.logs.slice(0,8).join('\n'));c.close();server.close();setTimeout(()=>process.exit(),1700);}
