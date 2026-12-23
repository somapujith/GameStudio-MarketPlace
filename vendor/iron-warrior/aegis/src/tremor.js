import {Quaternion,Vector3} from 'three'
// Every camera shake in the game. A hit shoves the view away from its source on a damped spring, then
// smooth noise carries the ringing. Falling buildings feed a slower, longer rumble. Overlapping events
// saturate instead of adding up, and distance both weakens a shock and delays it.
const {exp,min,max,floor,sqrt,PI}=Math
const RAD=PI/180
const hash=n=>{const s=Math.sin(n*127.1)*43758.5453;return (s-floor(s))*2-1}
const noise=t=>{const i=floor(t),f=t-i,u=f*f*(3-2*f);return hash(i)+(hash(i+1)-hash(i))*u}
export function makeTremor(){
 const calm=matchMedia('(prefers-reduced-motion: reduce)')
 const shift=new Vector3(),speed=new Vector3(),offset=new Vector3(),turn=new Vector3(),spin=new Vector3(),angle=new Vector3()
 const away=new Vector3(),local=new Vector3(),facing=new Quaternion(),back=new Vector3(0,.25,1).normalize()
 const waiting=Array.from({length:16},()=>({time:-1,gain:0,long:false,dir:new Vector3()}))
 let ring=0,rumble=0,clock=0
 function reset(){
   for(const v of [shift,speed,offset,turn,spin,angle])v.setScalar(0)
   for(const w of waiting)w.time=-1
   ring=rumble=0
 }
 // dir is in camera space: +x right, +y up, +z towards the player.
 function strike(gain,dir,long){
   if(long)rumble=min(.95,rumble+(1-rumble)*gain)
   else ring=min(.9,ring+(1-ring)*gain*.8)
   const push=gain*(long?.35:1)/(1+speed.length()*.35)
   speed.addScaledVector(dir,push*5.2)
   // A shove from the front tips the view up, one from the side rolls it.
   spin.x+=push*dir.z*62*RAD;spin.y-=push*dir.x*26*RAD;spin.z-=push*dir.x*48*RAD
 }
 // amount uses the scale of the gameplay code: .04 a pulse landing, .1 a hard contact, .3 a slam.
 function hit(amount,dir=back){strike(min(1,amount*2.7),dir,false)}
 function quake({x,y,z,strength=0,long=strength>=.6},camera){
   away.set(camera.position.x-x,camera.position.y-y,camera.position.z-z)
   const d=away.length(),reach=long?150:80,gain=min(1,strength)/(1+(d/reach)**2)
   if(gain<.012)return
   const slot=waiting.find(w=>w.time<0)??waiting.reduce((a,b)=>a.gain<b.gain?a:b)
   slot.time=min(.9,d/480);slot.gain=gain;slot.long=long
   slot.dir.copy(away).multiplyScalar(1/max(d,.01))
 }
 function update(dt,camera){
   if(dt<=0)return
   for(const w of waiting)if(w.time>=0&&(w.time-=dt)<0){
     w.time=-1;local.copy(w.dir).applyQuaternion(facing.copy(camera.quaternion).invert())
     strike(w.gain,local,w.long)
   }
   // Two springs, 5 Hz and lightly damped, in small steps so a slow frame cannot blow them up.
   const n=Math.ceil(dt*150),h=dt/n
   for(let i=0;i<n;i++){
     speed.addScaledVector(shift,-980*h).multiplyScalar(exp(-h*17));shift.addScaledVector(speed,h)
     spin.addScaledVector(turn,-820*h).multiplyScalar(exp(-h*15));turn.addScaledVector(spin,h)
   }
   ring*=exp(-dt*6.5);rumble*=exp(-dt*(rumble>.5?.75:1.3));clock+=dt
   const quick=ring*ring,slow=rumble*sqrt(rumble),a=clock*11,b=clock*4.6,scale=calm.matches?.12:1
   offset.set(noise(a)*.055*quick+noise(b+40)*.075*slow,noise(a+70)*.06*quick+noise(b*1.3+90)*.1*slow,noise(a+130)*.04*quick).add(shift).clampLength(0,.3).multiplyScalar(scale)
   angle.set(noise(a+210)*1.1*RAD*quick+noise(b*1.2+250)*.85*RAD*slow,noise(a+310)*.8*RAD*quick+noise(b+350)*.6*RAD*slow,noise(a*.8+410)*1.5*RAD*quick+noise(b*.8+450)*1.15*RAD*slow).add(turn).clampLength(0,3.2*RAD).multiplyScalar(scale)
 }
 return {reset,hit,quake,update,offset,angle}
}
