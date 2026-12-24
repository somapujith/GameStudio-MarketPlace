// Runs before the game. Downloads runtime.js itself so the bar counts real bytes, then follows the engine through its build stages.
// Each stage owns a share of the scale; the scale's marks sit where the stages change over.
const STAGES=[['download','Downloading game files',25],['light','Loading sky and light',33],['armor','Fitting the first suit',8],['city','Building the city',12],['ground','Laying streets and harbor',9],['life','Filling the city',5],['bay','Opening the suit bay',8]];
const by=id=>document.getElementById(id),root=by('iw-boot'),scale=by('iw-boot-scale'),bar=scale.firstElementChild;
const total=STAGES.reduce((n,s)=>n+s[2],0),start=new Map();
STAGES.reduce((n,s)=>{start.set(s[0],n/total);if(n){const mark=document.createElement('b');mark.style.left=n/total*100+'%';scale.append(mark);}return n+s[2];},0);
let at=0,stage=0;
const mb=n=>(n/1048576).toFixed(1);
function show(value,label){
  at=Math.max(at,Math.min(1,value));bar.style.transform=`scaleX(${at})`;
  const percent=Math.round(at*100);by('iw-boot-value').textContent=percent+'%';scale.setAttribute('aria-valuenow',percent);
  if(label)by('iw-boot-label').textContent=label;
  if(parent!==window)parent.postMessage({type:'iron-warrior:boot',progress:at},location.origin);
}
window.ironBoot={
  stage(id){const i=STAGES.findIndex(s=>s[0]===id);if(i<stage)return;stage=i;show(start.get(id),STAGES[i][1]);},
  part(fraction,label){show(start.get(STAGES[stage][0])+STAGES[stage][2]/total*Math.min(1,fraction),label);},
  finish(){show(1,'Ready');},
};
by('iw-boot-exit').onclick=()=>{if(parent!==window)parent.postMessage({type:'iron-warrior:exit'},location.origin);else location.href='/games/iron-warrior';};
async function download(){
  const {runtime,bytes}=root.dataset,size=+bytes;
  window.ironBoot.stage('download');
  try{
    const response=await fetch(runtime);if(!response.ok||!response.body)throw Error(response.status);
    const reader=response.body.getReader();let got=0;
    for(;;){const {done,value}=await reader.read();if(done)break;got+=value.length;window.ironBoot.part(got/size,`Downloading game files, ${mb(got)} of ${mb(size)} MB`);}
  }catch{ /* The script element below makes its own request and reports a real failure. */ }
  // The page must be complete before the engine looks up its controls. The bytes come from the browser cache.
  if(document.readyState==='loading')await new Promise(done=>document.addEventListener('DOMContentLoaded',done,{once:true}));
  const script=document.createElement('script');script.src=runtime;
  script.onerror=()=>{by('iw-boot-label').textContent='The game files could not be downloaded.';parent.postMessage({type:'iron-warrior:error',message:'The game files could not be downloaded.'},location.origin);};
  document.body.append(script);
}
download();
