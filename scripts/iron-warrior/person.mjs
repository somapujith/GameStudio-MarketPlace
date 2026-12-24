// The man in the suit: node scripts/iron-warrior/person.mjs tony_stark.glb   (needs Blender; set BLENDER to its path)
// person.py adds the skeleton, then the textures are shrunk and the geometry quantized into public/iron-warrior/pilot.glb.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../..'),win=process.platform==='win32';
const input=path.resolve(process.argv[2]??path.join(root,'tony_stark.glb')),target=path.join(root,'public/iron-warrior/pilot.glb');
const blender=process.env.BLENDER??(win?'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe':'blender');
const temp=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'iw-person-')),'rigged.glb');
const run=(cmd,args,shell=false)=>{const r=spawnSync(cmd,args,{encoding:'utf8',shell,cwd:root});if(r.status!==0)throw Error((r.stdout||'')+(r.stderr||r.error?.message||''));return r.stdout;};
console.log(run(blender,['-b','--factory-startup','--python-exit-code','1','-P',path.join(here,'person.py'),'--',input,temp]).split(/\r?\n/).filter(l=>/triangles|^total|^(Thumb|Index|Middle|Ring|Pinky)/.test(l)).join('\n'));
run(win?'npx.cmd':'npx',['--yes','--package','@gltf-transform/cli','gltf-transform','optimize',temp,target,'--compress','quantize','--simplify','false','--flatten','false','--join','false','--palette','false','--texture-compress','webp','--texture-size','2048'],win);
fs.rmSync(path.dirname(temp),{recursive:true});
console.log(path.relative(root,target),Math.round(fs.statSync(target).size/1024)+' KB');
