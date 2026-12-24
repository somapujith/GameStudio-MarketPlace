import {signals,objective} from './hud-link.js'

// Helmet instruments. Two arcs sit on one circle around the pilot's view:
// speed and boost on the left, altitude and armor on the right. Scales roll
// behind a fixed caret, reserves drain along the inner arc, and the horizon
// line lies on the real horizon. Anything that moves every frame is a single
// transform on its own small layer. Text, classes and arc lengths are written
// only when the value on screen changes.
const {PI,min,max,abs,round,ceil,floor,sin,cos,tan,atan2,hypot,exp}=Math
const clamp=(v,a,b)=>v<a?a:v>b?b:v
const by=id=>document.getElementById(id)
const deg=180/PI

// One HUD pixel is the CSS length --u. R is the radius of the shared circle.
const R=520,OPEN=.27,STEP=.1,UNIT=50
const COMPASS=4,VIEW=46
const LOW=30,REARM=.28,REFILL=.245
const keysFor=['LMB','RMB','1','2','3','4','5','6','Q','X']
const slotIds=['pulse','laser','coreSkill','swarmSkill','burnSkill','sweepSkill','fieldSkill','tetherSkill','burst','rift']

const f1=v=>v.toFixed(1)
// side is -1 for the left arc and 1 for the right one. a grows upwards.
const at=(side,a,r=R)=>f1(-side*(R-r*cos(a)))+' '+f1(-r*sin(a))
const curve=(side,a,b,r)=>'M'+at(side,a,r)+'A'+r+' '+r+' 0 0 '+(side<0?1:0)+' '+at(side,b,r)
const tick=(side,a,r,len)=>'M'+at(side,a,r)+'L'+at(side,a,r+len)
// Every stroke carries its own dark casing. That keeps one thin line legible
// on white cloud and in the tunnel without a panel behind it.
const line=(d,cls='',width=1.5)=>'<path class="case" d="'+d+'" stroke-width="'+(width+2.6)+'"/><path class="'+cls+'" d="'+d+'" stroke-width="'+width+'"/>'

function tapeArt(side){
 let out=''
 for(let i=-4;i<=4;i++){
   const a=i*STEP
   let small=''
   for(let k=1;k<5;k++)small+=tick(side,a+k*STEP/5,R,6)
   out+='<g data-i="'+i+'">'+line(tick(side,a,R,13))+line(small,'soft')+
     '<text x="'+f1(-side*(R-(R+20)*cos(a)))+'" y="'+f1(-(R+20)*sin(a))+'" transform="rotate('+f1(-side*a*deg)+' '+at(side,a,R+20).replace(' ',',')+')"></text></g>'
 }
 return out
}
function gauge(root,side){
 const box=side<0?'-80 -210 130 420':'-50 -210 130 420'
 const inner=R-19
 const window=document.createElement('div')
 window.className='window'
 window.innerHTML='<svg class="tape" viewBox="'+box+'">'+tapeArt(side)+'</svg><svg class="band" viewBox="'+box+'"><path/></svg>'
 const fixed=document.createElement('div')
 fixed.className='fixed'
 fixed.innerHTML='<svg viewBox="'+box+'">'+line(curve(side,-OPEN,OPEN,R),'soft')+
   '<path class="caret" d="M'+(side<0?'4 0 L12 -5 L12 5Z':'-4 0 L-12 -5 L-12 5Z')+'"/></svg><i class="trend"></i>'
 const store=document.createElement('div')
 store.className='store'
 store.innerHTML='<svg viewBox="'+box+'">'+line(curve(side,-OPEN,OPEN,inner),'track',4)+
   (side<0?'':'<path class="lost" pathLength="100" d="'+curve(side,-OPEN,OPEN,inner)+'"/>')+'<path class="fill" pathLength="100" d="'+curve(side,-OPEN,OPEN,inner)+'"/>'+
   line(tick(side,-OPEN+2*OPEN*(side<0?REARM:LOW/100),inner-6,12),'limit')+'</svg>'
 root.prepend(window,fixed,store)
 return {root,side,store,
   tape:window.firstChild,band:window.lastChild,bandPath:window.lastChild.firstChild,trend:fixed.lastChild,
   groups:[...window.firstChild.querySelectorAll('g')].map(g=>({g,i:+g.dataset.i,text:g.querySelector('text')})),
   fill:store.querySelector('.fill'),lost:store.querySelector('.lost'),
   base:NaN,turn:NaN,bandTurn:NaN,level:NaN,ghost:NaN,lean:NaN}
}
// Roll the scale to v. The ticks repeat every UNIT, so only the labels change
// when a boundary passes, never on an ordinary frame.
function roll(g,v,bandFrom){
 const base=floor(v/UNIT),turn=round(g.side*(v/UNIT-base)*STEP*deg*200)/200
 if(turn!==g.turn){g.turn=turn;g.tape.style.transform='rotate('+turn+'deg)'}
 if(base!==g.base){
   g.base=base
   for(const {g:node,i,text} of g.groups){
     const n=(base+i)*UNIT
     node.style.visibility=n<0?'hidden':''
     if(n>=0)text.textContent=n
   }
 }
 const b=round(-g.side*clamp((bandFrom-v)/UNIT*STEP,-1.2,.4)*deg*200)/200
 if(b!==g.bandTurn){g.bandTurn=b;g.band.style.transform='rotate('+b+'deg)'}
}
function reserve(g,v){
 const n=round(v*200)/2
 if(n!==g.level){g.level=n;g.fill.style.strokeDasharray=n+' 101'}
}
function trend(g,v){
 const n=round(clamp(v,-64,64))
 if(n!==g.lean){g.lean=n;g.trend.style.transform='scaleY('+(-n/64)+')'}
}

function compassArt(){
 let marks='',small='',names=''
 for(let d=-60;d<=420;d+=10){
   const x=(d+60)*COMPASS,n=(d+360)%360,major=n%30===0
   if(major)marks+='M'+x+' 24v9'
   else small+='M'+x+' 28v5'
   if(major)names+='<text x="'+x+'" y="16"'+(n%90?'':' class="cardinal"')+'>'+(n%90?String(n).padStart(3,'0'):'NESW'[n/90])+'</text>'
 }
 return '<div class="window"><svg class="strip" viewBox="0 0 '+480*COMPASS+' 36">'+line(marks)+line(small,'soft')+names+'</svg></div>'
}

export function makeHud({camera}){
 const root=by('hud')
 const speed=gauge(by('speedo'),-1),height=gauge(by('altimeter'),1)
 const compass=by('compass');compass.insertAdjacentHTML('afterbegin',compassArt())
 const strip=compass.querySelector('.strip'),goal=compass.querySelector('.goal'),marks=[...compass.querySelectorAll('.place')]
 const place=by('place'),reticle=by('reticle'),attitude=by('attitude'),status=by('status'),prompt=by('launch'),hints=by('hints')
 const km=by('km'),alt=by('alt'),stance=by('stance'),boostText=by('boostText'),armorText=by('hpText'),vignette=by('vignette')
 const armorBox=height.store,pitchText=by('pitch')
 const wings=[...reticle.querySelectorAll('i')],cross=reticle.querySelector('.hit')
 const wedge='<svg viewBox="-120 -120 240 240">'+line('M'+f1(-98*sin(.34))+' '+f1(-98*cos(.34))+'A98 98 0 0 1 '+f1(98*sin(.34))+' '+f1(-98*cos(.34)),'',5)+line('M0 -98v-11','',5)+'</svg>'
 by('blows').innerHTML=wedge.repeat(3)
 const blows=[...by('blows').children].map(el=>({el,age:9,from:0,seen:-1,turn:NaN}))
 const still=matchMedia('(prefers-reduced-motion: reduce)')
 const swayers=[[speed.root,1,NaN,NaN],[height.root,1,NaN,NaN],[compass,.6,NaN,NaN]]

 // Each slot keeps the key label or the seconds left in its last element. The
 // controller labels and the touch keypad read the same nodes.
 const rack=()=>slotIds.map((id,i)=>{
   const el=by(id),views=[el,...document.querySelectorAll('[data-meter="'+id+'"]')].map(node=>{
     const icon=node.querySelector('svg'),lit=icon.cloneNode(true),shell=document.createElement('b')
     shell.className='icon';icon.replaceWith(shell);lit.classList.add('lit');shell.append(icon,lit)
     const ping=document.createElement('u');shell.append(ping)
     return {node,lit,ping,text:node.lastElementChild,idle:node===el?keysFor[i]:node.lastElementChild.textContent}
   })
   return {views,cd:0,total:1,fill:-1,hot:false,tenth:-1,note:'',ping:0,seen:0}
 })
 // Built on first use, once the touch keypad exists.
 let slots=null
 function slot(i,cd,hot,note=''){
   slots??=rack()
   const s=slots[i]
   if(cd>s.cd+.05)s.total=cd
   if(s.cd>0&&cd<=0)s.ping=1
   s.cd=max(0,cd)
   const tenth=cd>0?ceil(cd*10):0
   if(tenth!==s.tenth||note!==s.note){
     s.tenth=tenth;s.note=note
     for(const v of s.views)v.text.textContent=note||(tenth?(tenth/10).toFixed(1):v.idle)
     for(const v of s.views)v.node.classList.toggle('wait',tenth>0&&!hot)
   }
   if(hot!==s.hot){s.hot=hot;for(const v of s.views)v.node.classList.toggle('hot',hot)}
   const fill=cd>0?round((1-cd/s.total)*40)*2.5:100
   if(fill!==s.fill){s.fill=fill;for(const v of s.views)v.lit.style.clipPath=fill>=100?'':'inset('+(100-fill)+'% 0 0 0)'}
 }

 let tall=innerHeight
 addEventListener('resize',()=>{tall=innerHeight})
 let notice=0,noticeText='',seconds=0,lastSpeed=0,lastVy=0,accel=0,yaw=0,flightHint=-1,wasFlying=false
 let sx=0,sy=0,sr=0,vx=0,vy=0,vr=0,turnRate=0
 let kick=0,hit=0,hitKind='',ghost=100,armor=100,flash=0,boostWord='',horizonOn=false,pitchSeen=NaN
 const seen={...signals},cache=new Map()
 function show(el,on){if(el.hidden===on)el.hidden=!on}
 function text(el,v){if(cache.get(el)!==v){cache.set(el,v);el.textContent=v}}

 function notify(message,time=2){
   notice=time
   if(message===noticeText)return
   noticeText=message
   // "What happened / what to do" is one sentence and one quieter line.
   const [head,...tail]=message.split(/\s*[/·]\s*/)
   status.firstElementChild.textContent=head
   status.lastElementChild.textContent=tail.join(' / ')
   status.classList.remove('leaving')
   show(status,true)
   if(!still.matches){status.classList.remove('arrive');void status.offsetWidth;status.classList.add('arrive')}
 }
 function clearNotice(){notice=0;noticeText='';show(status,false)}

 function setSuit(kit){
   text(by('suitHud'),kit.title)
   const from=kit.cruise*3.6,to=kit.boost*3.6
   speed.from=from
   // The accent band is the part of the scale that only boost can reach.
   speed.bandPath.setAttribute('d',curve(-1,0,(to-from)/UNIT*STEP,R+1)+tick(-1,(to-from)/UNIT*STEP,R-7,20))
   speed.bandTurn=NaN
   const drain=1/kit.charge
   speed.drain=drain
 }
 function ceiling(limit){
   height.from=limit-60
   height.bandPath.setAttribute('d',curve(1,0,60/UNIT*STEP,R+1)+tick(1,60/UNIT*STEP,R-7,20))
 }

 function sway(dt,s){
   if(still.matches){
     if(swayers[0][2]!==0)for(const w of swayers){w[2]=w[3]=0;w[0].style.transform=''}
     return
   }
   const k=min(1,dt*9)
   accel+=((dt>0?(s.speed-lastSpeed)/dt:0)-accel)*k
   const climb=dt>0?(s.climb-lastVy)/dt:0
   turnRate+=((dt>0?atan2(sin(s.yaw-yaw),cos(s.yaw-yaw))/dt:0)-turnRate)*k
   lastSpeed=s.speed;lastVy=s.climb;yaw=s.yaw
   // The display hangs on the helmet: it trails a turn, sinks as the suit
   // climbs and settles without a second swing.
   const tx=clamp(turnRate*7+s.side*.35,-16,16),ty=clamp(climb*.13+accel*.05,-13,13),tr=clamp(accel*.07,-9,12)
   const n=max(1,ceil(dt*120)),h=dt/n
   for(let i=0;i<n;i++){
     vx+=((tx-sx)*150-vx*18)*h;vy+=((ty-sy)*150-vy*18)*h;vr+=((tr-sr)*110-vr*17)*h
     sx+=vx*h;sy+=vy*h;sr+=vr*h
   }
   for(let i=0;i<swayers.length;i++){
     const w=swayers[i],x=round((sx*w[1]+(i===0?-sr:i===1?sr:0))*8)/8,y=round(sy*w[1]*8)/8
     if(x===w[2]&&y===w[3])continue
     w[2]=x;w[3]=y
     w[0].style.transform='translate3d('+x+'px,'+y+'px,0)'
   }
 }

 function heading(s){
   const now=((-s.yaw*deg)%360+360)%360
   const x=round((-(now+60)*COMPASS)*4)/4
   if(x!==strip.at){strip.at=x;strip.style.transform='translate3d(calc('+x+'*var(--u)),0,0)'}
   bug(goal,objective.on,objective.x-s.pos.x,objective.z-s.pos.z,now,true)
   let near=null,best=9
   for(let i=0;i<marks.length;i++){
     const p=s.places[i],dx=p.x-s.pos.x,dz=p.z-s.pos.z,on=!objective.on&&p.on&&dx*dx+dz*dz>90*90
     const rel=bug(marks[i],on,dx,dz,now,false)
     if(on&&abs(rel)<best){best=abs(rel);near=p}
   }
   // Name a landmark only while the pilot is looking at it.
   if(near)text(place,near.name+'  '+distance(hypot(near.x-s.pos.x,near.z-s.pos.z)))
   show(place,!!near)
 }
 const distance=d=>d<995?round(d/5)*5+' m':(d/1000).toFixed(1)+' km'
 function bug(el,on,dx,dz,now,clampEdge){
   let rel=atan2(dx,-dz)*deg-now
   rel=((rel+540)%360+360)%360-180
   const outside=abs(rel)>VIEW-3
   const visible=on&&(clampEdge||!outside)
   show(el,visible)
   if(!visible)return 999
   const x=round(clamp(rel,-VIEW+3,VIEW-3)*COMPASS*4)/4
   if(el.at!==x){el.at=x;el.style.transform='translate3d(calc('+x+'*var(--u)),0,0)'}
   if(clampEdge&&el.edge!==outside*(rel<0?-1:1)){el.edge=outside*(rel<0?-1:1);el.dataset.edge=el.edge||''}
   return rel
 }

 function aim(dt,s){
   if(signals.shots!==seen.shots){seen.shots=signals.shots;kick=min(1.25,kick+(s.beam?.18:.62))}
   kick*=exp(-dt*(s.beam?9:7.5))
   const gap=round((s.aim>.5?5.5:9+min(4,s.speed*.028)+s.fire*2+kick*9)*2)/2
   if(gap!==reticle.gap){
     reticle.gap=gap
     wings[0].style.transform='translateY(calc('+-gap+'*var(--u)))';wings[1].style.transform='rotate(90deg) translateY(calc('+-gap+'*var(--u)))'
     wings[2].style.transform='rotate(180deg) translateY(calc('+-gap+'*var(--u)))';wings[3].style.transform='rotate(270deg) translateY(calc('+-gap+'*var(--u)))'
   }
   let kind=''
   if(signals.scuffs!==seen.scuffs){seen.scuffs=signals.scuffs;kind='city'}
   if(signals.hits!==seen.hits){seen.hits=signals.hits;kind='enemy'}
   if(signals.kills!==seen.kills){seen.kills=signals.kills;kind='down'}
   if(kind&&!(kind==='city'&&hit>.35&&hitKind!=='city')){
     hit=1
     if(kind!==hitKind){hitKind=kind;cross.dataset.kind=kind}
   }
   hit=max(0,hit-dt*(hitKind==='down'?2.1:5))
   const alpha=round(min(1,hit*2.2)*20)/20
   if(alpha!==cross.seen){
     cross.seen=alpha;cross.style.opacity=alpha
     if(alpha)cross.style.transform='scale('+(1+.34*hit*hit).toFixed(2)+')'
   }
   const view=round(s.sight*20)/20
   if(view!==reticle.seen){reticle.seen=view;reticle.style.opacity=view}
 }

 function level(s){
   const on=s.flying&&s.sight>.4&&!s.stunt
   if(on!==horizonOn){horizonOn=on;attitude.classList.toggle('on',on)}
   if(!on)return
   const limit=tall*.25,raw=tan(clamp(s.pitch,-1.2,1.2))/tan(camera.fov*PI/360)*tall*.5
   const y=round(clamp(raw,-limit,limit)*2)/2,turn=round(s.bank*deg*10)/10
   if(y!==attitude.y||turn!==attitude.turn){
     attitude.y=y;attitude.turn=turn
     attitude.style.transform='translate3d(0,'+y+'px,0) rotate('+turn+'deg)'
   }
   const past=abs(raw)>limit
   if(past!==attitude.past){attitude.past=past;attitude.classList.toggle('past',past)}
   const p=round(s.pitch*deg)
   if(p!==pitchSeen){pitchSeen=p;pitchText.textContent=(p>0?'+':p<0?'−':'')+abs(p)+'°'}
 }

 function damage(dt,s){
   if(signals.hurts!==seen.hurts){
     seen.hurts=signals.hurts;flash=1
     if(signals.from===signals.from){
       let b=blows[0]
       for(const other of blows)if(other.age>b.age)b=other
       b.age=0;b.from=signals.from
     }
   }
   for(const b of blows){
     if(b.age>1.3&&b.seen===0)continue
     b.age+=dt
     const a=round(clamp(1.35-b.age,0,1)*20)/20
     if(a!==b.seen){b.seen=a;b.el.style.opacity=a}
     const turn=round((b.from+s.yaw)*deg)
     if(turn!==b.turn){b.turn=turn;b.el.style.transform='rotate('+turn+'deg)'}
   }
   flash=max(0,flash-dt*2.4)
   const low=s.combat&&s.hp>0&&s.hp<=LOW
   const v=round((flash*.55+(low?.38+(still.matches?0:.1*sin(seconds*4.4)):0))*25)/25
   if(v!==vignette.seen){vignette.seen=v;vignette.style.opacity=v;vignette.style.visibility=v?'visible':'hidden'}
   if(s.combat!==armorBox.on){
     armorBox.on=s.combat;height.root.classList.toggle('combat',s.combat);ghost=armor=s.hp
   }
   if(!s.combat)return
   armor=s.hp
   // Lost armor stays on the arc for a moment, then falls to the new level.
   ghost=armor>=ghost?armor:max(armor,ghost-dt*(flash>.3?0:55))
   reserve(height,armor/100)
   const g=round(ghost)
   if(g!==height.ghost){height.ghost=g;height.lost.style.strokeDasharray=g+' 101'}
   text(armorText,String(ceil(s.hp)))
   if(low!==height.low){height.low=low;height.root.classList.toggle('low',low)}
 }

 function boostLine(s){
   reserve(speed,s.power)
   if(s.locked!==speed.locked){speed.locked=s.locked;speed.root.classList.toggle('locked',s.locked)}
   const word=s.locked?'Recharging '+max(.1,(REARM-s.power)/REFILL).toFixed(1)+' s':s.power>=.995?'Boost ready':'Boost '+(s.power*speed.drain).toFixed(1)+' s'
   if(word!==boostWord){boostWord=word;boostText.textContent=word}
 }

 function guide(dt,s){
   show(prompt,s.ready)
   if(s.ready){
     const input=document.body.classList.contains('touch33')?'touch':document.body.dataset.input==='gamepad'?document.body.dataset.pad==='ps'?'ps':'xbox':'keys'
     if(prompt.dataset.input!==input)prompt.dataset.input=input
     const load=round(s.load*25)/25
     if(load!==prompt.load){prompt.load=load;prompt.lastElementChild.style.transform='scaleX('+load+')'}
   }
   // First time in the air this session, name the four controls that matter.
   if(s.flying&&!wasFlying&&flightHint<0&&!s.combat)flightHint=13
   wasFlying=s.flying
   if(flightHint>0)flightHint=max(0,flightHint-dt)
   const on=!s.pinned&&!s.course&&!s.ready&&(s.hints>0||flightHint>0)
   if(on!==hints.on){hints.on=on;hints.classList.toggle('on',on);root.classList.toggle('naming',on)}
 }

 function update(dt,s){
   seconds+=dt
   if(notice>0&&(notice-=dt)<=.18&&!status.classList.contains('leaving'))status.classList.add('leaving')
   if(noticeText&&notice<=0)clearNotice()
   text(km,round(s.speed*3.6));text(alt,round(max(0,s.pos.y+5)))
   roll(speed,s.speed*3.6,speed.from);roll(height,max(0,s.pos.y+5),height.from)
   sway(dt,s)
   trend(speed,accel*3.6*STEP/UNIT*R);trend(height,s.climb*STEP/UNIT*R)
   boostLine(s);heading(s);aim(dt,s);level(s);damage(dt,s);guide(dt,s)
   text(stance,s.stance)
   if(slots)for(const p of slots)if(p.ping>0||p.seen){
     p.ping=max(0,p.ping-dt*2.2)
     const a=round(p.ping*20)/20
     if(a!==p.seen){p.seen=a;for(const v of p.views){v.ping.style.opacity=a;v.ping.style.transform='scale('+(1.9-.9*a).toFixed(2)+')'}}
   }
 }
 return {update,notify,clearNotice,slot,setSuit,ceiling}
}
