import {Vector3} from 'three'
import {brief,endBrief,aimAt,objective,rim} from './hud-link.js'

export function invasionHud(camera){
 if(typeof document==='undefined'||!camera)return null
 const root=document.createElement('div')
 root.id='iv33'
 root.innerHTML=`
 <div class="iv33-contact"><span></span><i><b></b></i></div>
 <div class="iv33-win"><strong>Rift sealed</strong><small></small><div class="iv33-again"></div></div>`
 const win=root.querySelector('.iv33-win'),contact=root.querySelector('.iv33-contact')
 const marks=Array.from({length:10},()=>{
    const marker=document.createElement('div')
    marker.className='iv33-mark'
    marker.innerHTML='<i></i><span></span>'
    root.appendChild(marker)
    return marker
 })
 document.body.appendChild(root)
 const p=new Vector3()
 // Bars ease on the HUD clock, so a hit never starts a CSS transition.
 const levels=new Float32Array(6)
 let then=-1,lock=null,ship=null,ttl=0,wonAt=0,lines=null
 function reset(){if(!root.hidden)endBrief();root.hidden=true;then=-1;lock=null;ship=null;ttl=0;wonAt=0;lines=null;win.hidden=false}
 reset()
 function paint(towers,phase,eye,links,kills,age,portal,units,charge,elapsed){
   if(age-then<1/36&&phase===root.dataset.phase)return
   const blend=then<0||phase!==root.dataset.phase?1:1-Math.exp(-30*(age-then))
   then=age
   root.hidden=false
   root.dataset.phase=phase
   contact.hidden=true
   if(phase==='won'){
     endBrief()
     win.lastElementChild.textContent=document.body.classList.contains('touch33')?'Open the pause menu to play it again':'Press R to play it again'
     win.querySelector('small').textContent=lines?lines.join('\n'):kills+' ships and walkers down in '+Math.floor(age/60)+':'+String(Math.floor(age%60)).padStart(2,'0')
     return
   }
   const closing=phase==='closing',core=towers[6]
   const second=links>0&&core.restored,total=second?3:6
   const incoming=second&&towers.some(t=>t.flight)
   let best=Infinity,focus=6
   for(let i=0;i<6;i++){
      if(i>=total)continue
      const t=towers[(second?7:0)+i]
      const fraction=closing?elapsed/4.22:core.hp/core.maxHp
      const fill=links?t.hp/t.maxHp:Math.min(1,Math.max(0,fraction*6-i))
      const shown=levels[i]+(fill-levels[i])*blend
      levels[i]=Math.abs(fill-shown)<.002?fill:shown
      if(!links||!t.hp)continue
      const d=eye.distanceToSquared(t.flight?.landing??t.pos)
      if(d<best){best=d;focus=t.id}
   }
   if(links&&lock!==6&&towers[lock]?.hp&&eye.distanceToSquared(towers[lock].flight?.landing??towers[lock].pos)<best*1.1)focus=lock
   lock=focus
   const focused=towers[focus]
   aimAt(closing?portal:focused.flight?.landing??focused.pos)
   brief('Invasion',incoming?'New relays inbound':links?'Destroy the relays':closing?'Rift closing':'Destroy the core',
     links?(total-links)+' of '+total+' down':closing?'Keep clear':'Core at '+Math.ceil(core.hp/core.maxHp*100)+'%',levels,total,links&&!closing?focus%7:-1)
   const w=innerWidth*.5 ,h=innerHeight*.5
   const tx=rim(),ty=.56
   for(let i=0;i<marks.length;i++){
      const t=towers[i],mark=marks[i],primary=focus===i
      mark.hidden=true
      if(!t||elapsed>=1.94||!primary&&(!t.hp||i===6))continue
      if(closing)p.copy(portal)
      else p.copy(t.flight?.landing??t.pos).y+=t.height*.87
      const distance=p.distanceTo(eye)
      p.project(camera)
      if(!Number.isFinite(p.x+p.y))continue
      const back=p.z>1
      let x=back?-p.x:p.x,y=back?p.y:-p.y
      if(back&&!x&&!y)x=1
      const f=Math.max(Math.abs(x)/tx,Math.abs(y)/ty)
      const off=back||f>1
      if(off&&!primary)continue
      if(off){x/=f;y/=f}
      mark.hidden=false
      mark.className='iv33-mark'+(primary?' focus':'')+(off?' edge':'')
      mark.style.transform='translate('+Math.round(x*w)+'px,'+Math.round(y*h)+'px)'
      mark.firstElementChild.style.transform='rotate('+(off?Math.atan2(y,x)+Math.PI/2:.7854)+'rad)'
      if(primary){
        const label=closing?'Rift':t.name+'  '+Math.round(distance)+' m'
        if(mark.lastElementChild.textContent!==label)mark.lastElementChild.textContent=label
        mark.lastElementChild.style.top=!off&&Math.abs(x)<.1&&y>-.13?'-29px':'13px'
      }
   }
   if(!closing){
     const hit=units.find(u=>u.kind==='capital'&&u.hp>0&&u.flash>0)
     if(hit){ship=hit;ttl=age+1.3}
     if(charge>0){
       contact.hidden=false
       contact.classList.add('danger')
       contact.firstElementChild.textContent='Core is locking on. Evade.'
       contact.lastElementChild.firstChild.style.transform='scaleX('+charge+')'
     }else if(ship?.hp>0&&age<ttl){
       contact.hidden=false
       contact.classList.remove('danger')
       contact.firstElementChild.textContent='Dreadnought '+Math.ceil((1-ship.damage)*100)+'%'
       contact.lastElementChild.firstChild.style.transform='scaleX('+(1-ship.damage)+')'
     }
   }
 }
 return {reset,paint,report(text){lines=text;win.querySelector('small').textContent=text.join('\n')},
  // The result leaves the middle of the view after a while, the city is open again.
  fade(dt){if((wonAt+=dt)>11)win.hidden=true},dispose(){root.remove()}}
}
