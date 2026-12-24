import * as T from 'three'
// Burned, molten patches left by beams and bolts. They live in world space in
// the facade and road shaders, so they follow the broken edge of a crater
// instead of floating where the wall used to be. A single bounding sphere
// keeps the cost at one distance test for the rest of the city.
const COUNT=6
const spots=Array.from({length:COUNT},()=>new T.Vector4(0,-1e4,0,1)),born=new Float32Array(COUNT).fill(-1e4)
const zone={value:new T.Vector4(0,-1e4,0,0)},now={value:0}
const uniforms={scorchSpot:{value:spots},scorchBorn:{value:born},scorchZone:zone,scorchTime:now}
let next=0
function enclose(){
  let x=0,y=0,z=0,n=0,r=0
  for(let i=0;i<COUNT;i++)if(now.value-born[i]<45){x+=spots[i].x;y+=spots[i].y;z+=spots[i].z;n++}
  if(!n){zone.value.set(0,-1e4,0,0);return}
  x/=n;y/=n;z/=n
  for(let i=0;i<COUNT;i++)if(now.value-born[i]<45)
    r=Math.max(r,Math.hypot(spots[i].x-x,spots[i].y-y,spots[i].z-z)+spots[i].w*1.6)
  zone.value.set(x,y,z,r)
}
export function burn(p,radius){
  // A held beam keeps one patch hot. It must not use up the whole pool.
  let slot=-1
  for(let i=0;i<COUNT;i++){
    const s=spots[i]
    if(now.value-born[i]<45&&(s.x-p.x)**2+(s.y-p.y)**2+(s.z-p.z)**2<(s.w*.55)**2){slot=i;break}
  }
  const fresh=slot<0
  if(fresh)slot=next++%COUNT
  const s=spots[slot]
  s.set(p.x,p.y,p.z,fresh?radius:Math.min(radius*1.7,Math.max(s.w,radius)+.05))
  born[slot]=now.value
  enclose()
}
export function coolDown(time){now.value=time}
export function clearBurns(){born.fill(-1e4);next=0;zone.value.set(0,-1e4,0,0)}
export function linkBurns(shader){Object.assign(shader.uniforms,uniforms)}
export const burnUniforms=`
uniform vec4 scorchSpot[${COUNT}],scorchZone;
uniform float scorchBorn[${COUNT}],scorchTime;
// rgb: light of the molten surface. a: how much of the albedo survives.
vec4 scorched(vec3 p){
  vec4 result=vec4(0.,0.,0.,1.);
  vec3 away=p-scorchZone.xyz;
  if(dot(away,away)>scorchZone.w*scorchZone.w)return result;
  float grain=.5+.22*sin(p.x*5.3+2.1*sin(p.y*4.1+p.z*2.3))+.18*sin(p.y*9.7+1.7*sin(p.z*7.9-p.x*3.1))+.1*sin(p.z*23.+p.x*19.+p.y*21.);
  for(int i=0;i<${COUNT};i++){
    vec3 q=p-scorchSpot[i].xyz;
    float d=length(q)/scorchSpot[i].w+(grain-.5)*.62,age=scorchTime-scorchBorn[i];
    if(d>1.5||age>45.)continue;
    result.a*=1.-.8*(1.-smoothstep(.35,1.45,d))*(1.-smoothstep(28.,45.,age));
    // The melt cools from white to dull red, thin edges and pits first.
    float heat=exp(-age*.72)*(1.-smoothstep(.05,.86,d))*(.55+.8*grain);
    result.rgb+=vec3(5.2,1.25,.16)*heat*heat*heat*2.2+vec3(1.1,.09,.01)*heat*heat;
  }
  return result;
}
`
