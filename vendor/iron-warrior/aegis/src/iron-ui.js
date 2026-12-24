import {armorCatalog} from './iron-suits.js';
import {mountMusic} from './iron-music.js';
const by=id=>document.getElementById(id);
let selectSuit,launchSuit;
let mission='flight';
const text=(tag,content,className)=>{const el=document.createElement(tag);el.textContent=content;if(className)el.className=className;return el;};

export function savedSuit(){try{const id=localStorage.getItem('iron-warrior:suit');return Math.max(0,armorCatalog.findIndex(s=>s.id===id));}catch{return 0;}}
export function syncArmory(index){
  const suit=armorCatalog[index];
  if(!suit||!by('iw-suit-title'))return;
  by('iw-suit-title').textContent=suit.title;
  by('iw-suit-role').textContent=suit.role;
  by('iw-suit-description').textContent=suit.description;
  by('iw-max-speed').textContent=Math.round(suit.boost*3.6)+' km/h';
  by('iw-impact').textContent=suit.damage.toFixed(2)+'×';
  by('iw-recharge').textContent=(1/suit.charge).toFixed(1)+' s';
  document.documentElement.style.setProperty('--iw-accent',suit.color);
  const buttons=[...document.querySelectorAll('[data-armor-index]')];
  buttons.forEach((button,i)=>{button.setAttribute('aria-selected',String(i===index));button.tabIndex=i===index?0:-1;});
  buttons[index]?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'nearest',inline:'center'});
  try{localStorage.setItem('iron-warrior:suit',suit.id);}catch{}
}
function readiness(){
  const boot=document.body.dataset.mode==='boot';
  const loading=document.body.classList.contains('iw-suit-loading');
  const failed=document.body.classList.contains('iw-suit-error');
  by('iw-launch').disabled=boot||loading||failed;
  by('iw-launch-label').textContent=boot?'Starting systems':loading?'Loading armor':failed?'Suit unavailable':'Deploy suit';
  by('iw-retry').hidden=!failed;
}
export function mountArmory({select,launch,retry,pause,mode,clearKeys,sound}){
  selectSuit=select;launchSuit=launch;
  const strip=by('iw-suit-strip');
  armorCatalog.forEach((suit,index)=>{
    const button=document.createElement('button');button.type='button';button.role='tab';
    button.dataset.armorIndex=index;button.id='iw-suit-'+suit.id;
    button.setAttribute('aria-controls','iw-suit-info');button.setAttribute('aria-selected','false');
    const image=document.createElement('img');image.src='./thumbnails/'+suit.id+'.jpg';image.alt='';image.loading='lazy';image.draggable=false;
    button.append(image,text('span',suit.title),text('small',String(index+1).padStart(2,'0')));
    button.onclick=()=>selectSuit(index);
    button.onkeydown=event=>{
      let target;
      if(event.key==='ArrowRight')target=(index+1)%armorCatalog.length;
      if(event.key==='ArrowLeft')target=(index+armorCatalog.length-1)%armorCatalog.length;
      if(event.key==='Home')target=0;
      if(event.key==='End')target=armorCatalog.length-1;
      if(target===undefined)return;
      event.preventDefault();event.stopPropagation();selectSuit(target);
      strip.children[target].focus({preventScroll:true});
    };
    strip.append(button);
  });
  by('iw-roster-count').textContent=String(armorCatalog.length).padStart(2,'0')+' FRAMES';
  const descriptions={flight:'An open city. Your suit. No mission timer.',patrol:'Take on street encounters across the city.',invasion:'Find the relays. Break the shield. Close the rift.',course:'Thread the flight gates and race the clock.'};
  document.querySelectorAll('[data-mission]').forEach(button=>{
    button.onclick=()=>{
      mission=button.dataset.mission;
      document.querySelectorAll('[data-mission]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
      by('iw-mission-description').textContent=descriptions[mission];
    };
  });
  by('iw-launch').onclick=()=>launchSuit(mission);
  by('iw-retry').onclick=retry;
  by('iw-strip-prev').onclick=()=>strip.scrollBy({left:-330,behavior:'smooth'});
  by('iw-strip-next').onclick=()=>strip.scrollBy({left:330,behavior:'smooth'});
  by('iw-controls').onclick=()=>by('help').click();
  by('iw-return').onclick=()=>{if(window.parent!==window)window.parent.postMessage({type:'iron-warrior:exit'},location.origin);else location.href='/games/iron-warrior';};
  const credits=by('iw-credits-dialog');
  by('iw-credits').onclick=()=>{clearKeys();if(mode()==='play')pause();credits.showModal();by('iw-credits-close').focus();};
  by('iw-credits-close').onclick=()=>{credits.close();by('iw-credits').focus();};
  credits.addEventListener('keydown',e=>e.stopPropagation());
  credits.addEventListener('click',e=>{if(e.target===credits)credits.close();});
  fetch('./suit-credits.json').then(r=>{if(!r.ok)throw Error('Credits unavailable');return r.json();}).then(items=>{
    const list=by('iw-model-credits');
    for(const item of items){
      const line=text('p',item.title+' — '+item.author+' · '+item.license);
      const link=text('a','Source model');link.href=item.source;link.target='_blank';link.rel='noopener noreferrer';line.append(' ',link);list.append(line);
    }
  }).catch(()=>by('iw-model-credits').append(text('p','Full model credits are included in suit-credits.json.')));
  new MutationObserver(readiness).observe(document.body,{attributes:true,attributeFilter:['class','data-mode']});
  readiness();
  mountMusic({clearKeys});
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
