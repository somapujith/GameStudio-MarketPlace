import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const vendor=path.join(root,'vendor/iron-warrior/aegis');
const out=path.join(root,'public/iron-warrior');
const debug=process.argv.includes('--debug');
const read=p=>fs.readFileSync(path.join(vendor,p),'utf8');
fs.mkdirSync(out,{recursive:true});
// Models, light probes, sounds and textures ship as separate binary files next to the engine. The names carry a content
// hash, so a browser keeps them for good and a deploy only downloads what changed. [url, bytes on the wire] goes into the engine.
const dataDir=path.join(out,'data'),kept=new Set();fs.mkdirSync(dataDir,{recursive:true});
function emit(name,bytes,ext='bin'){
  const file=`${name}.${crypto.createHash('sha256').update(bytes).digest('hex').slice(0,10)}.${ext}`,to=path.join(dataDir,file);
  kept.add(file);if(!fs.existsSync(to))fs.writeFileSync(to,bytes);
  return ['./data/'+file,bytes.length];
}
const gzip=bytes=>zlib.gzipSync(bytes,{level:9});
const definitions={};
for(const key of ['titan','astoria','street','tower','wardrobe','district20','architecture21','vehicles21','people21','rig23'])
  definitions[key]=emit(key,gzip(fs.readFileSync(path.join(vendor,'models/glb',key+'.glb'))));
// The generated modules keep their data as base64 in source form. The bundle gets the location of the same bytes instead.
const pack=(name,items)=>{
  const parts=Object.entries(items).map(([k,v])=>[k,Buffer.from(v,'base64')]),index={};
  let at=0;for(const [k,bytes] of parts){index[k]=[at,bytes.length];at+=bytes.length;}
  return {file:emit(name,gzip(Buffer.concat(parts.map(p=>p[1])))),index};
};
const js=contents=>({contents,loader:'js'});
const packed={name:'packed-data',setup(b){
  b.onLoad({filter:/[\\/]src[\\/]lighting\.js$/},async a=>{
    const {lightProbes}=await import(pathToFileURL(a.path));
    return js('export const lightProbes='+JSON.stringify(lightProbes.map(([w,h,hdr,data],i)=>[w,h,hdr,emit('light-'+i,Buffer.from(data,'base64'))])));
  });
  b.onLoad({filter:/fleet33-data\.js$/},async a=>{
    const {file,index}=pack('fleet',(await import(pathToFileURL(a.path))).hulls);
    return js(`export const file=${JSON.stringify(file)},index=${JSON.stringify(index)}`);
  });
  b.onLoad({filter:/bank31\.json$/},a=>js('export default '+JSON.stringify(pack('sounds',JSON.parse(fs.readFileSync(a.path))))));
}};
const motors=await build({absWorkingDir:root,entryPoints:[path.join(vendor,'src/audio24/warm32.js')],bundle:true,format:'iife',platform:'browser',target:'es2022',write:false,minify:true});
await build({absWorkingDir:root,entryPoints:[path.join(vendor,'src/main.js')],bundle:true,format:'iife',platform:'browser',target:'es2022',legalComments:'inline',outfile:path.join(out,'runtime.js'),minifyWhitespace:true,minifySyntax:true,minifyIdentifiers:!debug,alias:{three:'three-aegis'},plugins:[packed],
  define:{__ASSETS19__:JSON.stringify(definitions),MOTOR_WORKER:JSON.stringify(motors.outputFiles[0].text),DEBUG:String(debug)}});
const asset=file=>emit(path.parse(file).name,fs.readFileSync(path.join(vendor,'src/textures',file)),path.extname(file).slice(1))[0];
let css=['style.css','sl/controls.css','cockpit.css','settings32.css','invasion33.css','update33.css','touch33.css','iron-armory.css'].map(p=>read('src/'+p)).join('\n');
for(const [token,name,weight] of [['UI_FONT','oxanium',600],['DISPLAY_FONT','barlow-condensed',800]]){
  css=css.replace(token,'data:font/woff2;base64,'+fs.readFileSync(path.join(root,'node_modules/@fontsource',name,'files',`${name}-latin-${weight}-normal.woff2`)).toString('base64'));
}
fs.writeFileSync(path.join(out,'runtime.css'),css);
let html=read('src/index.html').replace('<title>AEGIS</title>','<title>Iron Warrior · Jalebi Games</title>');
html=html.replace('aria-label="AEGIS"','aria-label="Iron Warrior"').replace('aria-label="Aegis field"','aria-label="Reactor shield"');
html=html.replace('<style>/*STYLE*/</style>','<link rel="stylesheet" href="./runtime.css"><link rel="icon" href="/favicon.svg">');
html=html.replace('<!--WORDMARK-->','IRON WARRIOR');
html=html.replace('<span>AEGIS</span>','<div class="iw-brand-copy"><span>IRON WARRIOR</span><small>JALEBI GAMES / ARMOR SYSTEMS</small></div>');
html=html.replace('<div class="tools">','<div class="tools iw-top-tools"><button id="iw-return" type="button" aria-label="Return to Jalebi Games">← Jalebi Games</button>');
html=html.replace('</main>',read('src/iron-armory.html')+'\n</main>');
html=html.replace('<div id="error" hidden></div>',`<div id="error" hidden></div><div id="iw-boot" role="status"><i></i><strong>IRON WARRIOR</strong><span>POWERING UP THE ARMORY</span></div>
<dialog id="iw-credits-dialog" aria-labelledby="iw-credits-title"><button type="button" id="iw-credits-close">Close</button><h2 id="iw-credits-title">Iron Warrior credits</h2>
<p>Integrated into Jalebi Games with a new workshop armory, supplied armor models, animated suit adapters, and a revised selection interface.</p>
<p><a href="https://github.com/Mnilax/aegis" target="_blank" rel="noopener noreferrer">AEGIS</a> by <a href="https://x.com/mnilax" target="_blank" rel="noopener noreferrer">Mnilax</a>. City, flight, combat, audio and original engine systems. <a href="./AEGIS-LICENSE.txt" target="_blank" rel="noopener">AEGIS Attribution License 1.0</a>.</p>
<p class="iw-credits-note">Game-specific suit statistics and workshop layout are adaptations for Iron Warrior. The supplied community models retain their original author credits and licenses. No endorsement is implied.</p><div id="iw-model-credits"></div>
<p>Three.js · MIT. Oxanium and Barlow Condensed · SIL Open Font License. Sky and asphalt maps · Poly Haven CC0. Audio and original component notices: <a href="./THIRD-PARTY-NOTICES.txt" target="_blank" rel="noopener">full credits</a>.</p></dialog>`);
html=html.replace('SKY_TEXTURE',asset('clouds.jpg')).replace('ASPHALT_TEXTURES',JSON.stringify(['Diffuse','nor_gl','Rough'].map(n=>asset('asphalt-'+n+'.webp'))));
html=html.replace(/<script>\s*\{[\s\S]*?<\/script>\s*<script>[\s\S]*?<\/script>/,'<script src="./runtime.js" defer></script>');
// Start the large downloads with the page instead of after the engine has been parsed and run.
html=html.replace('</head>',[...kept].filter(f=>!/^(fleet|sounds)/.test(f)).map(f=>`<link rel="preload" href="./data/${f}" as="${f.endsWith('.bin')?'fetch" crossorigin':'image"'}>`).join('')+'</head>');
for(const old of fs.readdirSync(dataDir))if(!kept.has(old))fs.rmSync(path.join(dataDir,old));
if(/\/\*STYLE\*\/|\/\/!GAME|__ASSETS19__|<script>/.test(html))throw Error('Unresolved or inline executable script in game HTML');
fs.writeFileSync(path.join(out,'index.html'),html);
fs.copyFileSync(path.join(vendor,'LICENSE'),path.join(out,'AEGIS-LICENSE.txt'));
const notices=[read('CREDITS.md'),read('src/sl/LICENSE'),read('src/audio24/CREDITS.md'),fs.readFileSync(path.join(root,'node_modules/three/LICENSE'),'utf8')];
for(const name of ['oxanium','barlow-condensed'])notices.push(fs.readFileSync(path.join(root,'node_modules/@fontsource',name,'LICENSE'),'utf8'));
fs.writeFileSync(path.join(out,'THIRD-PARTY-NOTICES.txt'),notices.join('\n\n'));
const catalog=JSON.parse(fs.readFileSync(path.join(root,'src/games/iron-warrior/suit-catalog.json')));
const thumbs=path.join(out,'thumbnails');fs.mkdirSync(thumbs,{recursive:true});
for(const suit of catalog){
  const preview=path.join(root,'assets-source/iron-man/references/previews',suit.sourceId+'.jpg');
  const dest=path.join(thumbs,suit.id+'.jpg');
  if(fs.existsSync(preview))fs.copyFileSync(preview,dest);
  else if(!fs.existsSync(dest))throw Error('Missing supplied model preview: '+suit.id);
  if(!fs.existsSync(path.join(out,'suits',suit.id+'.glb')))throw Error('Missing prepared suit '+suit.id+'. Run npm run assets:iron-warrior.');
}
const sizes=['runtime.js','runtime.css','index.html',...[...kept].map(f=>'data/'+f)].map(p=>[p,Math.round(fs.statSync(path.join(out,p)).size/1024)]);
console.log('Iron Warrior built:',sizes.map(([n,s])=>n+' '+s+' KiB').join(', '));
