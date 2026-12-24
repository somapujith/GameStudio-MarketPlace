import {Vector3} from 'three'
// A powered suit held up by four thrusters. Units are metres, seconds and accelerations, so mass enters
// once, through kit.agility. Gravity never switches off: the jets have to carry it, and what they cannot
// carry shows up as sink. Input changes thrust in the same tick; only momentum has inertia.
export const GRAVITY=22
// Loaded mass in kilograms, suit and pilot. How a frame handles follows from it: thrust to weight,
// spool-up, stride, stopping distance and how hard it hits the ground.
const mass={
 'mark-7':205,'mark-1':340,'mark-3':215,'mark-4':200,'mark-5':130,'mark-18':275,'mark-24':360,'mark-42':165,
 'hulkbuster':900,'bleeding-edge':125,'mark-4-studio':200,'mark-7-light':160,'flight-test':170
}
// heavy frames shake the street and land in a wave. sport frames carry less and answer sooner.
export function handling(id){
 const kg=mass[id]??200,agility=Math.min(1.2,(200/kg)**.4)
 return {mass:kg,agility,heavy:kg>=340,sport:kg<=170,walk:kg>=600?1.7:1.9,run:4.6+agility*1.2,sprint:7.4+agility*4.2}
}
const H=1/120,{exp,min,max,sqrt,sin,hypot,abs}=Math
const clamp=(x,a,b)=>x<a?a:x>b?b:x
export function makeFlight(){
 const d=new Vector3(),a=new Vector3(),side=new Vector3(),before=new Vector3(),load=new Vector3(),anchor=new Vector3()
 // engine: main thrust spool. burner: boost spool. slick: how far the body has folded into a low-drag line.
 // support: share of the weight the hover jets are carrying right now.
 let engine=0,burner=0,slick=0,support=1,kick=0,surge=0,brake=0,trim=0,clock=0,hold=null,parked=false,lit=false,lift=0
 function reset(){
   engine=burner=slick=kick=surge=brake=trim=lift=0;support=1;hold=null;parked=lit=false;load.setScalar(0)
 }
 function release(){hold=null;parked=false}
 // Launch from planted boots: thrust builds over a tenth of a second and tails off as the hover takes over.
 function takeoff(strength=1){surge=.42;lift=strength;support=.55;release()}
 // What the body feels: smoothed acceleration of the whole tick, collisions and recoil included.
 function mark(v){before.copy(v)}
 function watch(dt,v){
   if(dt<=0)return
   const k=1-exp(-dt*15),c=x=>clamp(x/dt,-160,160)
   load.x+=(c(v.x-before.x)-load.x)*k;load.y+=(c(v.y-before.y)-load.y)*k;load.z+=(c(v.z-before.z)-load.z)*k
 }
 function step(dt,p,v,dest,kit,burning,landing){
   const target=dest.length(),active=target>1.2,agility=kit.agility
   if(active)d.copy(dest).multiplyScalar(1/target)
   if(burning&&!lit)kick=1
   lit=burning
   const thrust=42*agility,full=85*agility,spool=8.5+7*agility,n=max(1,Math.ceil(dt/H-1e-6)),h=dt/n
   let py=p.y,px=p.x,pz=p.z
   for(let i=0;i<n;i++){
     clock+=h
     const speed=v.length()
     engine+=((active?1:0)-engine)*(1-exp(-h*(active?spool*1.6:14)))
     burner+=((burning?1:0)-burner)*(1-exp(-h*(burning?spool:4.5)))
     slick+=((burning?1:0)-slick)*(1-exp(-h*(burning?9:1.7)))
     kick*=exp(-h*4.6)
     a.setScalar(0)
     if(active){
       release()
       const along=v.dot(d),power=(thrust+(full-thrust)*burner)*(1+.42*kick*burner)
       // The drag area is whatever makes the rated speed the terminal speed in level flight.
       const rated=burning?target:max(target,.001),open=thrust/((burning?min(target,kit.cruise):rated)**2),closed=full/(kit.boost*kit.boost)
       const area=exp(Math.log(open)*(1-slick)+Math.log(min(open,closed))*slick)
       const drag=min(area*speed*speed,power+GRAVITY+14)
       a.addScaledVector(d,power*engine)
       if(speed>.01)a.addScaledVector(v,-drag/speed)
       // Weight along the path: dives gather speed, climbs bleed it. The palms take part of a climb.
       a.addScaledVector(d,-GRAVITY*d.y*(d.y>0?.6:1))
       if(along<0)a.addScaledVector(d,24*agility)
       // On the way down to a landing the jets turn over and push back.
       if(landing)a.addScaledVector(d,-(power*engine+58*agility)*clamp((along-target)/5,0,1))
       // Bank and vector the jets to bend the path. Lift costs airspeed.
       side.copy(v).addScaledVector(d,-along)
       const slip=side.length()
       if(slip>.001){
         const pull=min(slip*4.6,(30+.76*speed)*sqrt(agility))
         a.addScaledVector(side,-pull/slip)
         if(speed>6)a.addScaledVector(v,-.24*pull*min(1,speed/30)/speed)
       }
       support+=(1-support)*(1-exp(-h*7));brake+=(0-brake)*(1-exp(-h*9));trim=.2+.4*min(1,slip/20)
     }else{
       // Flare: palms and boots swing forward and the pilot sits on the thrust. The share that brakes
       // is not holding weight, so the suit sinks, then climbs back to the height it was given.
       const flat=hypot(v.x,v.z),stop=min(flat*3.3,38*agility+min(42,.005*flat*flat))
       const hard=clamp(stop/(38*agility),0,1)
       brake+=((flat>2.5?hard:0)-brake)*(1-exp(-h*13))
       support+=((1-.34*hard*(flat>4?1:0))-support)*(1-exp(-h*9))
       if(hold===null&&abs(v.y)<5&&surge<=0)hold=py
       let want
       if(hold===null)want=clamp(-v.y*3.4,-30*agility,46*agility)
       else{
         if(abs(hold-py)>6)hold=py
         want=clamp((hold-py)*7.5-v.y*3.3,-15,20*agility)
       }
       a.y+=want
       if(flat>1.6){a.x-=v.x/flat*stop;a.z-=v.z/flat*stop;parked=false}
       else{
         // Station keeping against a light, uneven wind. The jets are always a little late.
         if(!parked||hypot(px-anchor.x,pz-anchor.z)>2.4){parked=true;anchor.set(px,0,pz)}
         const w=.7*sqrt(agility)
         a.x+=(anchor.x-px)*3.1-v.x*2.1+w*(sin(clock*.83)+.6*sin(clock*1.97+1.3)+.3*sin(clock*3.7))
         a.z+=(anchor.z-pz)*3.1-v.z*2.1+w*(sin(clock*.71+2.1)+.6*sin(clock*2.23)+.3*sin(clock*4.1+.6))
         a.y+=w*(.7*sin(clock*1.33+.8)+.45*sin(clock*2.9))
       }
       trim+=(min(1,.3+hypot(a.x,a.z)*.12+max(0,want)*.05)-trim)*(1-exp(-h*12))
     }
     a.y-=(1-support)*GRAVITY
     if(surge>0){
       const t=1-surge/.42
       a.y+=lift*96*sqrt(agility)*min(1,t*5)*(1-t)**1.4
       surge-=h
     }
     v.addScaledVector(a,h)
     px+=v.x*h;py+=v.y*h;pz+=v.z*h
   }
 }
 return {reset,release,takeoff,step,mark,watch,load,
   get brake(){return brake},get trim(){return trim},get burner(){return burner},get kick(){return kick*burner},get rising(){return surge>0}}
}
// On foot the boots can only push so hard. Starts lean in, stops take braking steps, and a frame without
// footing can barely steer. The same numbers drive every frame rate.
export function footing(dt,v,dest,kit,landed){
 const x=dest.x-v.x,z=dest.z-v.z,gap=hypot(x,z)
 if(gap<1e-6)return
 const slowing=dest.x*v.x+dest.z*v.z<v.x*v.x+v.z*v.z
 const push=landed?(slowing?25:18)*kit.agility:7
 const move=min(gap*(1-exp(-dt*14)),push*dt)/gap
 v.x+=x*move;v.z+=z*move
}
