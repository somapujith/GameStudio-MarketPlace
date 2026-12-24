import {armorCatalog} from './iron-suits.js';
import {stage,suitBytes} from './iron-hangar.js';
import {loadArmor} from './iron-hero.js';
const by=id=>document.getElementById(id),count=armorCatalog.length,body=document.body;
const calm=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const make=(tag,className,content)=>{const el=document.createElement(tag);if(className)el.className=className;if(content!=null)el.textContent=content;return el;};
const capture=location.hash==='#capture';

// Each row is a ruler with its own range and unit. `less` marks the one figure where a smaller number is the better one.
const SPECS=[
  {name:'Top speed',unit:'km/h',max:600,step:100,digits:0,of:s=>s.boost*3.6},
  {name:'Cruise speed',unit:'km/h',max:200,step:50,digits:0,of:s=>s.cruise*3.6},
  {name:'Strike force',unit:'×',max:2,step:.5,digits:2,of:s=>s.damage},
  {name:'Boost recharge',unit:'s',max:10,step:2,digits:1,less:true,of:s=>1/s.charge},
];
const MISSIONS=[
  {id:'flight',name:'Free flight',text:'The whole city, no timer'},
  {id:'patrol',name:'City patrol',text:'Break up street fights'},
  {id:'invasion',name:'Invasion',text:'Destroy the relays, close the rift'},
  {id:'course',name:'Gate run',text:'Fly the gates against the clock'},
];
let selectSuit=()=>{},launchSuit=()=>{},mode=()=>body.dataset.mode,sound;
let mission=0,target=0,shown=-1,timer=0,pending=false,loaded=0,frame=0;
const rows=[],now=[];

export function savedSuit(){try{const id=localStorage.getItem('iron-warrior:suit');return Math.max(0,armorCatalog.findIndex(s=>s.id===id));}catch{return 0;}}
export async function bootStage(id){
  window.ironBoot?.stage(id);
  // Give the browser one paint, so the stage on screen is the one being built.
  if(!capture)await new Promise(done=>{const end=setTimeout(done,80);requestAnimationFrame(()=>setTimeout(()=>{clearTimeout(end);done();}));});
}

function specRow(spec){
  const row=make('div','iw-spec'),value=make('dd'),figure=make('b'),delta=make('span','iw-delta'),scale=make('div','iw-scale');
  row.append(make('dt','',spec.name),value,scale);value.append(delta,figure,make('small','',spec.unit));
  scale.style.setProperty('--step',spec.step/spec.max*100+'%');
  const fill=make('i','iw-fill'),change=make('i','iw-change'),notch=make('i','iw-notch');scale.append(fill,change,notch);
  rows.push({figure,delta,fill,change,notch});return row;
}
function showSpecs(suit,before){
  const goal=SPECS.map(s=>s.of(suit)),from=now.length?[...now]:goal.map(()=>0),began=performance.now(),length=calm()||capture?0:420;
  SPECS.forEach((spec,i)=>{
    const old=before?spec.of(before):goal[i],diff=goal[i]-old,row=rows[i],better=spec.less?diff<0:diff>0,visible=Math.abs(diff)>=.5*10**-spec.digits;
    row.delta.textContent=visible?(diff>0?'+':'−')+Math.abs(diff).toFixed(spec.digits):'';row.delta.dataset.better=String(better);
    row.fill.style.transform=`scaleX(${Math.min(goal[i],old)/spec.max})`;
    row.change.style.left=Math.min(goal[i],old)/spec.max*100+'%';row.change.style.width=Math.abs(diff)/spec.max*100+'%';row.change.dataset.better=String(better);
    row.notch.style.left=old/spec.max*100+'%';row.notch.hidden=!visible;
  });
  cancelAnimationFrame(frame);
  const tick=t=>{
    const k=length?Math.min(1,Math.max(0,(t-began)/length)):1,e=1-(1-k)**4;
    SPECS.forEach((spec,i)=>{now[i]=from[i]+(goal[i]-from[i])*e;rows[i].figure.textContent=now[i].toFixed(spec.digits);});
    if(k<1)frame=requestAnimationFrame(tick);
  };
  tick(began);
}
function railTo(index,smooth=true){
  const strip=by('iw-suit-strip'),button=strip.children[index];if(!button)return;
  if(strip.scrollWidth>strip.clientWidth+2)strip.scrollTo({left:button.offsetLeft-(strip.clientWidth-button.offsetWidth)/2,behavior:smooth&&!calm()?'smooth':'instant'});
  const mark=by('iw-rail-mark');mark.style.width=button.offsetWidth+'px';mark.style.transform=`translateX(${button.offsetLeft-strip.scrollLeft}px)`;
}
export function syncArmory(index){
  const suit=armorCatalog[index];
  if(!pending)target=index;
  if(!suit||!rows.length||shown===index)return;
  const before=armorCatalog[shown];shown=index;
  by('iw-suit-title').textContent=suit.title.replace(' · ',' ');by('iw-suit-role').textContent=suit.role;by('iw-suit-description').textContent=suit.description;
  document.documentElement.style.setProperty('--iw-accent',suit.color);
  showSpecs(suit,before);
  [...by('iw-suit-strip').children].forEach((button,i)=>{button.setAttribute('aria-selected',String(i===index));button.tabIndex=i===index?0:-1;});
  railTo(index);
  try{localStorage.setItem('iron-warrior:suit',suit.id);}catch{}
}

// The old suit is lifted off first; the download only starts for the suit the player stops on.
export function choose(next){
  if(mode()!=='home')return;
  next=(next+count)%count;
  if(next===target){if(!pending&&body.classList.contains('iw-suit-error'))by('iw-retry').click();return;}
  target=next;loaded=0;
  sound?.init();sound?.click();
  if(!pending){pending=true;stage.depart();sound?.latch(0);}
  stage.select(next);syncArmory(next);readiness();
  clearTimeout(timer);timer=setTimeout(commit,250);
}
function commit(){
  clearTimeout(timer);if(!pending)return;
  pending=false;selectSuit(target);
  // Stepping back to the suit already loaded raises no event, so bring it down ourselves.
  if(!body.classList.contains('iw-suit-loading')&&stage.waiting)stage.replay();
  readiness();
}
const megabytes=n=>(n/1048576).toFixed(1);
function readiness(){
  const boot=mode()==='boot',loading=pending||body.classList.contains('iw-suit-loading'),failed=!loading&&body.classList.contains('iw-suit-error');
  const button=by('iw-launch'),size=suitBytes(target);
  button.disabled=boot||loading||failed;button.classList.toggle('loading',loading);
  button.style.setProperty('--load',loading&&size?Math.min(1,loaded/size):0);
  by('iw-launch-label').textContent=boot?'Starting':loading?'Loading armor':failed?'Suit unavailable':'Deploy';
  by('iw-launch-mission').textContent=loading&&loaded&&size?`${megabytes(Math.min(loaded,size))} / ${megabytes(size)} MB`:MISSIONS[mission].name;
  by('iw-rail-mark').style.setProperty('--load',loading?(size?Math.min(1,loaded/size):0):1);
  by('iw-retry').hidden=!failed;
}
function pickMission(index,focus){
  mission=(index+MISSIONS.length)%MISSIONS.length;
  [...by('iw-missions').children].forEach((b,i)=>{b.setAttribute('aria-checked',String(i===mission));b.tabIndex=i===mission?0:-1;if(focus&&i===mission)b.focus({preventScroll:true});});
  readiness();
}

const doors=()=>by('iw-boot');
function deploy(){
  if(by('iw-launch').disabled)return;
  const go=()=>launchSuit(MISSIONS[mission].id);
  if(calm()||capture)return go();
  // The bay door closes on the armory and opens on the city, which also hides the first heavy city frame.
  const door=doors();door.hidden=false;door.className='shut';door.getBoundingClientRect();door.classList.add('closing');sound?.init();sound?.latch(9);
  setTimeout(()=>{go();requestAnimationFrame(()=>requestAnimationFrame(()=>openDoors(520)));},230);
}
function openDoors(length){
  const door=doors();door.style.setProperty('--open',length+'ms');door.classList.remove('closing');door.classList.add('open');
  setTimeout(()=>{door.hidden=true;door.className='';},length+60);
}
function enter(){
  window.ironBoot?.finish();
  if(capture){doors().hidden=true;return;}
  stage.dark();stage.hold();
  setTimeout(()=>{
    openDoors(calm()?1:900);stage.light();
    setTimeout(()=>{if(stage.waiting&&!pending&&!body.classList.contains('iw-suit-loading'))stage.replay();},calm()?0:620);
  },240);
}

// Tells the bay which part of the window is free of panels.
function measure(){
  if(mode()!=='home')return;
  const wide=body.classList.contains('overview'),box=id=>document.querySelector(id).getBoundingClientRect();
  const left=box('.iw-details'),right=box('.iw-deployment'),roster=box('.iw-roster'),head=box('#menu header');
  stage.insets({left:wide?0:left.right+14,right:wide?innerWidth:right.left-14,top:head.bottom*.72,bottom:roster.top-(innerHeight>520?34:4)});
  railTo(shown,false);
}

function steer(){
  const area=by('inspect'),points=new Map();let travel=0,last=0,velocity=0,spread=0,hovered=-1;
  const hint=by('iw-hint'),touch=matchMedia('(pointer:coarse)').matches,base=touch?'Drag to turn, pinch to zoom, tap a suit to select it':'Drag to turn, scroll to zoom, arrow keys to change suit';
  hint.textContent=base;
  const learned=()=>hint.classList.add('done');
  const over=index=>{if(index===hovered)return;hovered=index;stage.hover(index);area.style.cursor=index<0?'':'pointer';hint.classList.toggle('named',index>=0);hint.textContent=index<0?base:'Select '+armorCatalog[index].title;};
  area.onpointerdown=e=>{points.set(e.pointerId,{x:e.clientX,y:e.clientY});area.setPointerCapture(e.pointerId);travel=points.size>1?Infinity:0;velocity=0;last=e.timeStamp;spread=0;stage.grab(true);};
  area.onpointermove=e=>{
    stage.lean=e.pointerType==='mouse'?e.clientX/innerWidth*2-1:0;
    const p=points.get(e.pointerId);
    if(!p){if(e.pointerType==='mouse')over(stage.pick(e.clientX,e.clientY));return;}
    const dx=e.clientX-p.x;travel+=Math.abs(dx)+Math.abs(e.clientY-p.y);p.x=e.clientX;p.y=e.clientY;
    if(points.size===2){const [a,b]=[...points.values()],d=Math.hypot(a.x-b.x,a.y-b.y);if(spread)stage.zoomBy((d-spread)/220);spread=d;return;}
    if(travel<6)return;
    const angle=dx*.0085,dt=Math.max(4,e.timeStamp-last)/1000;last=e.timeStamp;velocity=velocity*.6+angle/dt*.4;stage.drag(angle,0);learned();
  };
  const lift=e=>{
    if(!points.delete(e.pointerId))return;
    if(points.size)return;
    stage.grab(false);
    if(travel<6){const index=stage.pick(e.clientX,e.clientY);if(index>=0){over(-1);choose(index);}}
    else if(travel<Infinity&&e.timeStamp-last<60)stage.drag(0,Math.max(-9,Math.min(9,velocity)));
  };
  area.onpointerup=lift;area.onpointercancel=lift;area.onlostpointercapture=lift;area.onpointerleave=()=>over(-1);
  area.ondblclick=e=>{if(stage.pick(e.clientX,e.clientY)<0)stage.zoomTo(stage.zoom>.4?0:1);};
  area.addEventListener('wheel',e=>{e.preventDefault();stage.zoomBy(-e.deltaY*(e.deltaMode?.04:.0014));learned();},{passive:false});
}
function keys(event){
  if(mode()!=='home'||event.altKey||event.ctrlKey||event.metaKey||document.querySelector('dialog[open]'))return;
  const key=event.key,focus=document.activeElement,wide=body.classList.contains('overview');
  if(focus?.closest('input,select,#iw-music'))return;
  if(key==='ArrowLeft'||key==='ArrowRight'){choose(target+(key==='ArrowRight'?1:-1));if(focus?.dataset.armorIndex)by('iw-suit-strip').children[target].focus({preventScroll:true});}
  else if((key==='ArrowUp'||key==='ArrowDown')&&!wide)pickMission(mission+(key==='ArrowDown'?1:-1),focus?.dataset.mission);
  else if((key==='Home'||key==='End')&&focus?.dataset.armorIndex){choose(key==='Home'?0:count-1);by('iw-suit-strip').children[target].focus({preventScroll:true});}
  else if(key==='Enter'&&!wide&&(focus?.tagName!=='BUTTON'||focus.dataset.mission||focus.dataset.armorIndex)){if(!event.repeat)deploy();}
  else if(event.code==='KeyY'){if(!event.repeat&&!pending&&!by('iw-launch').disabled)stage.replay();}
  else return;
  event.preventDefault();event.stopImmediatePropagation();
}

export function mountArmory({select,launch,retry,pause,mode:readMode,clearKeys,sound:audio}){
  selectSuit=select;launchSuit=launch;mode=readMode;sound=audio;
  by('iw-specs').append(...SPECS.map(specRow));
  by('iw-suit-strip').append(...armorCatalog.map((suit,index)=>{
    const button=make('button');button.type='button';button.setAttribute('role','tab');button.dataset.armorIndex=index;button.id='iw-suit-'+suit.id;
    button.setAttribute('aria-controls','iw-suit-info');button.setAttribute('aria-selected','false');button.setAttribute('aria-label',suit.title);
    const image=make('img');image.src='./thumbnails/'+suit.id+'.webp';image.alt='';image.draggable=false;image.width=240;image.height=280;
    const label=make('span','',suit.short);label.dataset.mark=suit.mark;
    button.append(image,label);button.onclick=()=>choose(index);return button;
  }));
  by('iw-suit-strip').addEventListener('scroll',()=>{const b=by('iw-suit-strip').children[shown];if(b)by('iw-rail-mark').style.transform=`translateX(${b.offsetLeft-by('iw-suit-strip').scrollLeft}px)`;},{passive:true});
  by('iw-missions').append(...MISSIONS.map((item,i)=>{
    const button=make('button');button.type='button';button.setAttribute('role','radio');button.dataset.mission=item.id;
    button.append(make('b','',item.name),make('span','',item.text));button.onclick=()=>{sound?.init();sound?.click();pickMission(i);};return button;
  }));
  pickMission(0);
  by('iw-launch').onclick=deploy;by('iw-retry').onclick=retry;
  // Controller shoulder buttons, its menu button and its assembly button click these engine controls.
  by('next').onclick=()=>choose(target+1);by('prev').onclick=()=>choose(target-1);
  by('assemble').onclick=()=>{if(!pending&&!by('iw-launch').disabled)stage.replay();};
  const resume=by('start').onclick;by('start').onclick=event=>mode()==='home'?deploy():resume(event);
  by('iw-controls').onclick=()=>by('help').click();
  by('iw-return').onclick=()=>{if(window.parent!==window)window.parent.postMessage({type:'iron-warrior:exit'},location.origin);else location.href='/games/iron-warrior';};
  steer();addEventListener('keydown',keys,true);
  addEventListener('resize',measure);document.fonts?.ready.then(measure);
  addEventListener('iron-warrior:suit-progress',({detail})=>{if(detail.index===target){loaded=detail.loaded;readiness();}});
  addEventListener('iron-warrior:suit-ready',({detail})=>{
    loaded=0;readiness();
    // Have both neighbours ready before the next key press, unless they are large downloads.
    const idle=globalThis.requestIdleCallback||(fn=>setTimeout(fn,200));
    setTimeout(()=>idle(()=>{if(mode()==='home'&&!pending)for(const n of [1,count-1]){const i=(detail.index+n)%count;if(suitBytes(i)<1.5e6)loadArmor(i).catch(()=>{});}}),900);
  });
  stage.contact.add((_,weight)=>{sound?.latch(9);if(weight>1.25)sound?.latch(8);});
  document.addEventListener('close',()=>stage.configure(),true);

  const credits=by('iw-credits-dialog');
  by('iw-credits').onclick=()=>{clearKeys();if(mode()==='play')pause();credits.showModal();by('iw-credits-close').focus();};
  by('iw-credits-close').onclick=()=>{credits.close();by('iw-credits').focus();};
  credits.addEventListener('keydown',e=>e.stopPropagation());
  credits.addEventListener('click',e=>{if(e.target===credits)credits.close();});
  fetch('./suit-credits.json').then(r=>{if(!r.ok)throw Error('Credits unavailable');return r.json();}).then(items=>{
    const list=by('iw-model-credits');
    for(const item of items){
      const line=make('p','',item.title+', '+item.author+' · '+item.license);
      const link=make('a','','Source model');link.href=item.source;link.target='_blank';link.rel='noopener noreferrer';line.append(' ',link);list.append(line);
    }
  }).catch(()=>by('iw-model-credits').append(make('p','','Full model credits are included in suit-credits.json.')));

  let was='boot',wide=false;
  new MutationObserver(()=>{
    const is=body.dataset.mode;readiness();
    if(is!==was){
      if(is==='home'){measure();if(was==='boot')enter();else stage.configure();}
      else if(is==='play'&&was==='home')stage.sleep();
      was=is;
    }
    if(wide!==body.classList.contains('overview')){wide=!wide;measure();}
  }).observe(body,{attributes:true,attributeFilter:['class','data-mode']});
  readiness();
  let externalResume=false;
  addEventListener('message',event=>{
    if(event.source!==parent||event.origin!==location.origin)return;
    if(event.data?.type==='iron-warrior:pause'){
      externalResume=mode()==='play';clearKeys();if(externalResume)pause();sound.suspend?.();
    }else if(event.data?.type==='iron-warrior:resume'&&externalResume){
      externalResume=false;launchSuit('resume');
    }
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden){clearKeys();pause();}});
  parent.postMessage({type:'iron-warrior:ready'},location.origin);
}
