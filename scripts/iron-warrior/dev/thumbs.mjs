// Renders the armory roster portraits from the repo's own suit GLBs: one camera, one light rig, one framing, transparent background.
//   node scripts/iron-warrior/dev/thumbs.mjs            all suits -> public/iron-warrior/thumbnails/<id>.webp
//   node scripts/iron-warrior/dev/thumbs.mjs 8,12       only those catalog indexes
// Run it again whenever a suit GLB, its rig or its standing pose changes. It also prints each suit's real standing size.
import fs from 'node:fs';import path from 'node:path';import {build} from 'esbuild';
import {root,serve} from './server.mjs';import {launch,GPU_FLAGS} from '../../perf/cdp.mjs';
const catalog=JSON.parse(fs.readFileSync(path.join(root,'src/games/iron-warrior/suit-catalog.json')));
const list=process.argv[2]?process.argv[2].split(',').map(Number):catalog.map((_,i)=>i);
const out=path.join(root,'public/iron-warrior/thumbnails');fs.mkdirSync(out,{recursive:true});
const built=await build({entryPoints:[path.join(root,'scripts/iron-warrior/dev/thumbs-page.js')],bundle:true,format:'iife',target:'es2022',write:false,absWorkingDir:root,
  alias:{AEGIS:path.join(root,'vendor/iron-warrior/aegis/src'),three:'three-aegis'},define:{__ASSETS19__:'{}',DEBUG:'true',MOTOR_WORKER:'""'}});
const {server,url}=await serve({'/iron-warrior/thumbs.html':'<!doctype html><body><i id="iw-model-status"></i><script src="thumbs.js"></script>','/iron-warrior/thumbs.js':built.outputFiles[0].text});
const c=await launch({port:9400+Math.floor(Math.random()*500),w:600,h:600,gl:GPU_FLAGS});
try{
  await c.goto(url+'/iron-warrior/thumbs.html');await c.waitFor('window.portrait');
  for(const i of list){
    const {data,size}=await c.ev(`window.portrait(${i})`),bytes=Buffer.from(data.split(',')[1],'base64');
    fs.writeFileSync(path.join(out,catalog[i].id+'.webp'),bytes);
    console.log(String(i).padStart(2),catalog[i].id.padEnd(16),'w '+size[0]+'  h '+size[1]+'  d '+size[2],' '+(bytes.length/1024).toFixed(1)+' KiB');
  }
}catch(e){console.log('ERROR',e.message);process.exitCode=1;}
finally{if(c.logs.length)console.log(c.logs.slice(0,8).join('\n'));c.close();server.close();setTimeout(()=>process.exit(),1700);}
