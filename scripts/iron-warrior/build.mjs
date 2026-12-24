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
const catalog=JSON.parse(fs.readFileSync(path.join(root,'src/games/iron-warrior/suit-catalog.json')));
const suitBytes={};
for(const suit of catalog){
  const file=path.join(out,'suits',suit.id+'.glb');
  if(!fs.existsSync(file))throw Error('Missing prepared suit '+suit.id+'. Run npm run assets:iron-warrior.');
  if(!fs.existsSync(path.join(out,'thumbnails',suit.id+'.webp')))throw Error('Missing portrait '+suit.id+'. Run node scripts/iron-warrior/dev/thumbs.mjs.');
  suitBytes[suit.id]=fs.statSync(file).size;
}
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
for(const key of ['titan','astoria','street','wardrobe','district20','architecture21','vehicles21','people21','rig23'])
  definitions[key]=emit(key,gzip(fs.readFileSync(path.join(vendor,'models/glb',key+'.glb'))));
const tower=emit('tower',gzip(fs.readFileSync(path.join(vendor,'models/tower.bin'))));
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
  define:{__ASSETS19__:JSON.stringify(definitions),__TOWER36__:JSON.stringify(tower),__SUIT_BYTES__:JSON.stringify(suitBytes),MOTOR_WORKER:JSON.stringify(motors.outputFiles[0].text),DEBUG:String(debug)}});
await build({absWorkingDir:root,entryPoints:[path.join(vendor,'src/iron-boot.js')],bundle:true,format:'iife',platform:'browser',target:'es2022',outfile:path.join(out,'boot.js'),minify:true});
const runtimeBytes=fs.statSync(path.join(out,'runtime.js')).size;
const asset=file=>emit(path.parse(file).name,fs.readFileSync(path.join(vendor,'src/textures',file)),path.extname(file).slice(1))[0];
let css=['style.css','sl/controls.css','cockpit.css','settings32.css','invasion33.css','touch33.css','iron-armory.css','iron-music.css','dock36.css'].map(p=>read('src/'+p)).join('\n');
for(const [token,name,weight] of [['UI_FONT','oxanium',600],['DISPLAY_FONT','barlow-condensed',800],['COND_MEDIUM','barlow-condensed',500],['COND_SEMIBOLD','barlow-condensed',600]]){
  css=css.replace(token,'data:font/woff2;base64,'+fs.readFileSync(path.join(root,'node_modules/@fontsource',name,'files',`${name}-latin-${weight}-normal.woff2`)).toString('base64'));
}
fs.writeFileSync(path.join(out,'runtime.css'),css);
let html=read('src/index.html').replace('<title>AEGIS</title>','<title>Iron Warrior · Jalebi Games</title>');
html=html.replace('aria-label="AEGIS"','aria-label="Iron Warrior"').replace('aria-label="Aegis field"','aria-label="Reactor shield"');
html=html.replace('<style>/*STYLE*/</style>','<link rel="stylesheet" href="./runtime.css"><link rel="icon" href="/favicon.svg">');
html=html.replace('<!--WORDMARK-->','IRON WARRIOR');
html=html.replace('<span>AEGIS</span>','<div class="iw-brand-copy"><span>IRON WARRIOR</span><small>Jalebi Games</small></div>');
html=html.replace('<div class="tools">','<div class="tools iw-top-tools"><button id="iw-controls" type="button" title="Flight manual [H]"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h7l1 1.5L13 5h7v13h-7l-1 1.5-1-1.5H4zM12 6.5v12"/></svg><span>Flight manual</span></button><button id="iw-credits" type="button" title="Credits"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11v6M12 7.2v.1"/><circle cx="12" cy="12" r="8.5"/></svg><span>Credits</span></button><button id="iw-return" type="button" aria-label="Back to Jalebi Games" title="Back to Jalebi Games"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H5m6-6-6 6 6 6"/></svg><span>Jalebi Games</span></button>');
html=html.replace('</main>',read('src/iron-armory.html')+'\n</main>');
html=html.replace('<div id="error" hidden></div>',`<div id="error" hidden></div><div id="iw-boot" data-runtime="./runtime.js" data-bytes="${runtimeBytes}"><i class="iw-door"></i><i class="iw-door"></i><div class="iw-boot-panel"><strong>Iron Warrior</strong><div id="iw-boot-scale" role="progressbar" aria-label="Loading Iron Warrior" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div><p><span id="iw-boot-label">Opening the armory</span><output id="iw-boot-value">0%</output></p><button id="iw-boot-exit" type="button">Back to Jalebi Games</button></div></div><script src="./boot.js"></script>
<dialog id="iw-credits-dialog" aria-labelledby="iw-credits-title"><button type="button" id="iw-credits-close">Close</button><h2 id="iw-credits-title">Iron Warrior credits</h2>
<p>Integrated into Jalebi Games with a new workshop armory, supplied armor models, animated suit adapters, and a revised selection interface.</p>
<p><a href="https://github.com/Mnilax/aegis" target="_blank" rel="noopener noreferrer">AEGIS</a> by <a href="https://x.com/mnilax" target="_blank" rel="noopener noreferrer">Mnilax</a>. City, flight, combat, audio and original engine systems. <a href="./AEGIS-LICENSE.txt" target="_blank" rel="noopener">AEGIS Attribution License 1.0</a>.</p>
<p class="iw-credits-note">Game-specific suit statistics and workshop layout are adaptations for Iron Warrior. The supplied community models retain their original author credits and licenses. No endorsement is implied.</p><div id="iw-model-credits"></div>
<p>Pilot figure · <a href="https://sketchfab.com/3d-models/tony-stark-86c267264a2e4903b8c2bcc1b972cb74" target="_blank" rel="noopener noreferrer">Tony Stark</a> by <a href="https://sketchfab.com/Nathang30" target="_blank" rel="noopener noreferrer">Nathang30</a>, <a href="./PILOT-LICENSE.txt" target="_blank" rel="noopener noreferrer">CC BY-NC-SA 4.0</a>, rigged and retouched. Three.js · MIT. Oxanium and Barlow Condensed · SIL Open Font License. Sky and asphalt maps · Poly Haven CC0. Audio and original component notices: <a href="./THIRD-PARTY-NOTICES.txt" target="_blank" rel="noopener">full credits</a>.</p></dialog>`);
html=html.replace('SKY_TEXTURE',asset('clouds.jpg')).replace('ASPHALT_TEXTURES',JSON.stringify(['Diffuse','nor_gl','Rough'].map(n=>asset('asphalt-'+n+'.webp'))));
html=html.replace(/<script>\s*\{[\s\S]*?<\/script>\s*<script>[\s\S]*?<\/script>/,'');
// Start the large downloads with the page instead of after the engine has been parsed and run.
html=html.replace('</head>',[...kept].filter(f=>!/^(fleet|sounds)/.test(f)).map(f=>`<link rel="preload" href="./data/${f}" as="${f.endsWith('.bin')?'fetch':'image'}"${f.endsWith('.jpg')?'':' crossorigin'}>`).join('')+'</head>');
for(const old of fs.readdirSync(dataDir))if(!kept.has(old))fs.rmSync(path.join(dataDir,old));
if(/\/\*STYLE\*\/|\/\/!GAME|__ASSETS19__|<script>/.test(html))throw Error('Unresolved or inline executable script in game HTML');
fs.writeFileSync(path.join(out,'index.html'),html);
fs.copyFileSync(path.join(vendor,'LICENSE'),path.join(out,'AEGIS-LICENSE.txt'));
const notices=[read('CREDITS.md'),read('src/sl/LICENSE'),read('src/audio24/CREDITS.md'),fs.readFileSync(path.join(root,'node_modules/three/LICENSE'),'utf8')];
for(const name of ['oxanium','barlow-condensed'])notices.push(fs.readFileSync(path.join(root,'node_modules/@fontsource',name,'LICENSE'),'utf8'));
fs.writeFileSync(path.join(out,'THIRD-PARTY-NOTICES.txt'),notices.join('\n\n'));
const sizes=['boot.js','runtime.js','runtime.css','index.html',...[...kept].map(f=>'data/'+f)].map(p=>[p,Math.round(fs.statSync(path.join(out,p)).size/1024)]);
console.log('Iron Warrior built:',sizes.map(([n,s])=>n+' '+s+' KiB').join(', '));
