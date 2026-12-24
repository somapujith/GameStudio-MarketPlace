import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resmooth } from './resmooth.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const catalog=JSON.parse(fs.readFileSync(path.join(root,'src/games/iron-warrior/suit-catalog.json')));
const output=path.join(root,'public/iron-warrior/suits');
fs.mkdirSync(output,{recursive:true});
const credits=[];
for(const suit of catalog){
  const input=path.join(root,'assets-source/iron-man/incoming',suit.file);
  const target=path.join(output,suit.id+'.glb');
  if(!fs.existsSync(input))throw Error('Missing supplied suit: '+input);
  const data=fs.readFileSync(input);
  const json=JSON.parse(data.subarray(20,20+data.readUInt32LE(12)).toString());
  credits.push({id:suit.id,title:suit.title,...json.asset?.extras,modifications:'Compressed geometry and WebP textures for browser delivery; normalized and fitted to the game animation rig at runtime.'});
  if(fs.existsSync(target)&&!process.argv.includes('--force'))continue;
  const args=['--yes','--package','@gltf-transform/cli','gltf-transform','optimize',input,target,'--compress','quantize',...(suit.simplify?['--simplify','true','--simplify-ratio','0','--simplify-error',String(suit.simplify)]:['--simplify','false']),'--flatten','false','--join','false','--palette','false','--texture-compress','webp','--texture-size','2048'];
  const result=spawnSync(process.platform==='win32'?'npx.cmd':'npx',args,{stdio:'inherit',shell:process.platform==='win32'});
  if(result.status!==0)throw Error('Asset preparation failed: '+suit.id);
  if(suit.id==='mark-4-studio')resmooth(target);
  if(fs.statSync(target).size>=25*1024*1024)throw Error('Asset exceeds static hosting limit: '+suit.id);
}
// The home tower is prepared by tower.py, so its credit is kept here.
credits.push({id:'tower',title:'Avengers Tower 001',author:'Leo.Leung (https://sketchfab.com/Leo.Leung)',license:'CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)',source:'https://sketchfab.com/3d-models/avengers-tower-001-7b0df24b9fb84637b5e090883720c3bc',modifications:'Hidden faces removed, windows refitted and given a glass shader, new materials, a street lobby and landing lights added.'});
fs.writeFileSync(path.join(root,'public/iron-warrior/suit-credits.json'),JSON.stringify(credits,null,2));
console.log('Prepared '+catalog.length+' supplied suits.');
