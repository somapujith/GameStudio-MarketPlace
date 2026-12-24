// Static architecture of the suit bay. Every fixture is merged into a few meshes that share one shader. Light from the practical
// lamps is summed per vertex once at load, so the hall can carry thirty lamps for the price of an unlit material.
//   lit    baked light from the ceiling strips, column lamps, hangar door and platform key
//   react  weights for light that changes: platform accent, landing flash, welding arc
//   surf   gloss, concrete(0)/steel(1), own light, own accent light
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
const PI=Math.PI,V=T.Vector3;
export const CEILING=5.2,STRIP=2.15,WELD=new V(4.2,1.22,-8.6);

const lamps=[];
const lamp=(x,y,z,color,power,reach,aim,cone=-1)=>lamps.push({p:new V(x,y,z),c:new T.Color(color),power,k:1/(reach*reach),aim:aim&&new V(...aim).normalize(),cone});
for(const s of [-1,1])for(let z=-13;z<=4;z+=2.8)lamp(s*STRIP,CEILING-.12,z,0xbfd9ec,1.7,1.4);
for(const s of [-1,1])for(const z of [-1.7,-7.3,-12.9])lamp(s*4.75,2.75,z,0xffa552,3.6,.95);
for(const x of [-2.4,0,2.4])lamp(x,.35,-14.9,0xaccbe6,5.2,1.2);
lamp(-1.1,4.6,1.5,0xffe6c8,7.5,1.5,[.23,-1,-.3],.72);
const reactive=[{p:new V(0,.12,0),k:1/.9,power:1},{p:new V(0,.9,0),k:1/3.2,power:1.3},{p:WELD,k:1/4,power:3}];
const ray=new V(),sum=new T.Color();
function bake(geometry,lights=lamps){
  const p=geometry.attributes.position,n=geometry.attributes.normal,lit=new Float32Array(p.count*3),react=new Float32Array(p.count*3);
  const at=new V(),face=new V();
  for(let i=0;i<p.count;i++){
    at.fromBufferAttribute(p,i);face.fromBufferAttribute(n,i);sum.setRGB(0,0,0);
    for(const l of lights){
      ray.subVectors(l.p,at);const d2=ray.lengthSq();ray.divideScalar(Math.sqrt(d2)||1);
      let e=l.power*(Math.max(0,face.dot(ray))*.88+.12)/(1+d2*l.k*1.6);
      if(l.aim)e*=T.MathUtils.smoothstep(-l.aim.dot(ray),l.cone,1);
      sum.r+=l.c.r*e;sum.g+=l.c.g*e;sum.b+=l.c.b*e;
    }
    // Corners gather dust and lose light.
    const corner=.55+.45*Math.min(1,Math.max(0,at.y+.05)*1.6+Math.max(0,face.y));
    lit[i*3]=sum.r*corner;lit[i*3+1]=sum.g*corner;lit[i*3+2]=sum.b*corner;
    for(let j=0;j<3;j++){
      const l=reactive[j];ray.subVectors(l.p,at);const d2=ray.lengthSq();ray.divideScalar(Math.sqrt(d2)||1);
      react[i*3+j]=l.power*(Math.max(0,face.dot(ray))*.8+.2)/(1+d2*l.k*2);
    }
  }
  geometry.setAttribute('lit',new T.BufferAttribute(lit,3));geometry.setAttribute('react',new T.BufferAttribute(react,3));
  return geometry;
}
// Collects primitives with a finish, then hands back one geometry.
export function kit(){
  const pieces=[];
  function add(g,finish,x=0,y=0,z=0,rx=0,ry=0,rz=0){
    if(rx)g.rotateX(rx);if(rz)g.rotateZ(rz);if(ry)g.rotateY(ry);g.translate(x,y,z);
    const p=g.attributes.position,n=g.attributes.normal,count=p.count,uv=g.attributes.uv,color=new Float32Array(count*3),surf=new Float32Array(count*4);
    const c=new T.Color(finish.color);
    for(let i=0;i<count;i++){
      const ax=Math.abs(n.getX(i)),ay=Math.abs(n.getY(i)),az=Math.abs(n.getZ(i));
      if(ay>ax&&ay>az)uv.setXY(i,p.getX(i)*.31,p.getZ(i)*.31);else if(ax>az)uv.setXY(i,p.getZ(i)*.31,p.getY(i)*.31);else uv.setXY(i,p.getX(i)*.31,p.getY(i)*.31);
      color[i*3]=c.r;color[i*3+1]=c.g;color[i*3+2]=c.b;
      surf[i*4]=finish.gloss??.3;surf[i*4+1]=finish.steel??1;surf[i*4+2]=finish.light??0;surf[i*4+3]=finish.accent??0;
    }
    g.setAttribute('color',new T.BufferAttribute(color,3));g.setAttribute('surf',new T.BufferAttribute(surf,4));
    pieces.push(g.index?g:g.setIndex([...Array(count).keys()]));
  }
  const parts=n=>Math.min(48,Math.max(1,Math.round(n/.55)));
  return {add,
    box:(f,x,y,z,w,h,d,ry=0,rz=0,rx=0)=>add(new T.BoxGeometry(w,h,d,parts(w),parts(h),parts(d)),f,x,y,z,rx,ry,rz),
    tube:(f,x,y,z,r,len,axis='y',seg=12)=>add(new T.CylinderGeometry(r,r,len,seg,parts(len)),f,x,y,z,axis==='z'?PI/2:0,0,axis==='x'?PI/2:0),
    done(lights){const g=mergeGeometries(pieces);pieces.forEach(p=>p.dispose());pieces.length=0;return bake(g,lights);}};
}

export const finish={
  concrete:{color:0x6d7276,gloss:.12,steel:0},floor:{color:0x6a7074,gloss:.6,steel:0},
  steel:{color:0x5b656d,gloss:.42},dark:{color:0x23292e,gloss:.34},black:{color:0x101417,gloss:.25},
  pale:{color:0x9aa3a8,gloss:.5},amber:{color:0xb97a2c,gloss:.3},line:{color:0xa99257,gloss:.2,steel:0},
  white:{color:0xe9f3fb,light:4.6},tungsten:{color:0xffc07a,light:4.2},day:{color:0xb5d3ec,light:2.2},accent:{color:0xffffff,accent:3.2},signal:{color:0xffa63d,light:2.4},
};

function noiseTile(){
  const size=512,c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d',{willReadFrequently:true});
  let seed=7;const rand=()=>(seed=(seed*16807)%2147483647)/2147483647;
  // Three channels: concrete mottling, brushed steel, floor wear. Octaves are small random tiles stretched with bilinear filtering.
  const layers=[[[4,.34],[9,.26],[31,.2],[128,.12],[512,.1]],[[3,.2],[17,.12],[170,.5]],[[5,.42],[13,.33],[64,.2]]];
  const total=new Float32Array(size*size*3);
  layers.forEach((octaves,ch)=>{for(const [n,weight] of octaves){
    const w=ch===1&&n>100?4:n,small=document.createElement('canvas');small.width=w;small.height=n;
    const s=small.getContext('2d'),d=s.createImageData(w,n);for(let i=0;i<d.data.length;i+=4){d.data[i]=rand()*255;d.data[i+3]=255;}s.putImageData(d,0,0);
    g.imageSmoothingQuality='high';g.drawImage(small,0,0,w,n,0,0,size,size);
    // Cross-fade the first rows and columns with the opposite edge so the tile repeats without a seam.
    const px=g.getImageData(0,0,size,size).data,at=(a,b)=>px[(b*size+a)*4]/255;
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const fx=Math.min(1,x/48),fy=Math.min(1,y/48);
      const v=fx===1&&fy===1?at(x,y):at(x,y)*fx*fy+at(size-1-x,y)*(1-fx)*fy+at(x,size-1-y)*fx*(1-fy)+at(size-1-x,size-1-y)*(1-fx)*(1-fy);
      total[(y*size+x)*3+ch]+=v*weight;
    }
  }});
  const image=g.createImageData(size,size);
  for(let i=0;i<size*size;i++){for(let k=0;k<3;k++)image.data[i*4+k]=Math.min(255,total[i*3+k]*255);image.data[i*4+3]=255;}
  g.putImageData(image,0,0);
  const map=new T.CanvasTexture(c);map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=8;return map;
}

export function bayMaterials(){
  const shared={grain:{value:noiseTile()},accent:{value:new T.Color(0x79e4ff)},react:{value:new V(1,0,0)},reveal:{value:1},mirror:{value:null},mirrorMatrix:{value:new T.Matrix4()},mirrorOn:{value:0}};
  const vertex=`attribute vec3 lit,react;attribute vec4 surf;
    #ifdef USE_INSTANCING
    attribute vec2 unit;varying vec2 vUnit;
    #endif
    varying vec3 vLit,vReact,vTint,vWorld,vNormal;varying vec4 vSurf,vMirror;varying vec2 vUv;uniform mat4 mirrorMatrix;
    void main(){vec4 w=vec4(position,1.);vec3 n=normal;
      #ifdef USE_INSTANCING
      w=instanceMatrix*w;n=mat3(instanceMatrix)*n;vUnit=unit;
      #endif
      w=modelMatrix*w;vWorld=w.xyz;vNormal=mat3(modelMatrix)*n;vLit=lit;vReact=react;vTint=color;vSurf=surf;vUv=uv;vMirror=mirrorMatrix*w;
      gl_Position=projectionMatrix*viewMatrix*w;}`;
  const fragment=`uniform sampler2D grain,mirror;uniform vec3 accent,react;uniform float reveal,mirrorOn;
    varying vec3 vLit,vReact,vTint,vWorld,vNormal;varying vec4 vSurf,vMirror;varying vec2 vUv;
    #ifdef USE_INSTANCING
    varying vec2 vUnit;
    #endif
    // Lamps strike one row at a time, from the hangar door toward the viewer.
    float power(float z){return smoothstep(0.,1.,(reveal*25.-(z+15.))*.7);}
    // The two ceiling strips as a mirror would see them, widened by roughness.
    float strips(vec3 p,vec3 r,float rough){
      if(r.y<.02)return 0.;
      float t=(${CEILING.toFixed(2)}-p.y)/r.y;vec2 h=p.xz+r.xz*t;
      float soft=.09+rough*t*.34,d=abs(abs(h.x)-${STRIP.toFixed(2)});
      float seg=smoothstep(.0,.14+rough*.5,abs(fract((h.y+14.4)/2.8)-.5)*2.-.08);
      return (1.-smoothstep(.07,.07+soft,d))*seg*step(-15.,h.y)*step(h.y,5.6)*(.1/(.05+soft));
    }
    void main(){
      vec3 tex=texture2D(grain,vUv).rgb,n=normalize(vNormal),v=normalize(cameraPosition-vWorld);
      float on=power(vWorld.z);
      vec3 light=vLit*on+vec3(.012,.016,.021)+accent*vReact.x*react.x+vec3(1.,.86,.68)*vReact.y*react.y+vec3(.58,.76,1.)*vReact.z*react.z;
      #ifdef USE_INSTANCING
      light*=vUnit.x;
      #endif
      float wear=mix(tex.r*1.35+.3,tex.g*.9+.52,vSurf.y);
      vec3 tint=vTint*wear;
      #ifdef FLOOR
      // Poured slabs with sawn joints; traffic has polished the middle aisle.
      vec2 slab=abs(fract(vWorld.xz/vec2(2.2,2.8)+vec2(.5,.14))-.5)*vec2(2.2,2.8);
      float joint=1.-smoothstep(.006,.016,min(1.1-slab.x,1.4-slab.y));
      float stain=smoothstep(.42,.74,texture2D(grain,vWorld.xz*.071+.37).b);
      tint*=mix(1.,.72,stain)*(1.-.7*joint);
      #endif
      vec3 c=tint*light;
      float fres=pow(1.-max(0.,dot(n,v)),4.),gloss=vSurf.x;
      #ifdef FLOOR
      float rough=.10+.26*tex.b+.18*stain;
      float shine=(.15+.7*fres)*(1.-.8*joint)*(1.1-.7*rough);
      if(mirrorOn>.5){
        vec2 uv=vMirror.xy/vMirror.w;vec3 m=vec3(0.);
        float spread=rough*.021;uv+=(tex.rg-.5)*.0035;
        for(int i=-2;i<=2;i++){float k=float(i);m+=min(texture2D(mirror,uv+vec2(k*.22*spread,k*spread)).rgb,vec3(5.))*(.28-.05*k*k*.5);}
        c+=m*shine;
      }else c+=vec3(.75,.88,1.)*strips(vWorld,reflect(-v,n),rough)*shine*on*3.;
      #else
      c+=vec3(.75,.88,1.)*strips(vWorld,reflect(-v,n),1.15-gloss)*gloss*(.16+.84*fres)*on*1.5;
      #endif
      float own=1.;
      #ifdef USE_INSTANCING
      own=vUnit.x;c+=accent*vUnit.y*.06*tint;
      #endif
      c=mix(c,vTint*vSurf.z*own*on,step(.01,vSurf.z));
      c=mix(c,accent*vSurf.w*(.35+.65*react.x),step(.01,vSurf.w));
      float far=1.-exp(-max(0.,length(cameraPosition-vWorld)-5.)*.05);
      c=mix(c,vec3(.036,.05,.064)*(.25+.75*reveal),far*.8);
      gl_FragColor=vec4(c,1.);
    }`;
  const make=(defines={})=>new T.ShaderMaterial({uniforms:shared,defines,vertexShader:vertex,fragmentShader:fragment,vertexColors:true});
  return {shared,wall:make(),floor:make({FLOOR:1})};
}

export function buildHall(){
  const k=kit(),f=finish;
  // Side walls: concrete dado, steel service panels, cable trays.
  for(const s of [-1,1]){
    k.box(f.concrete,s*5.5,.8,-4.5,.3,1.6,22);k.box(f.steel,s*5.52,3.4,-4.5,.24,3.6,22);
    k.box(f.dark,s*5.33,1.66,-4.5,.12,.07,22);
    for(const y of [2.1,3.5])k.box(f.dark,s*5.38,y,-4.5,.05,.03,22);
    k.box(f.dark,s*5.1,4.35,-4.5,.5,.06,22);k.box(f.dark,s*4.86,4.41,-4.5,.03,.12,22);
    for(let i=0;i<4;i++)k.tube(i===2?f.amber:f.black,s*(5.28-i*.1),4.43,-4.5,.032,22,'z',6);
    for(const y of [.32,.5])k.tube(f.pale,s*5.26,y,-4.5,.045,22,'z',8);
    // Portal frames with a tungsten bulkhead lamp on every second column.
    for(let i=0;i<6;i++){
      const z=1.1-i*2.8;
      k.box(f.dark,s*5.08,2.6,z,.16,5.2,.34);k.box(f.steel,s*4.98,2.6,z,.05,5.2,.44);k.box(f.dark,s*4.62,4.85,z,1,.11,.24,0,-s*.62);
      k.box(f.black,s*4.98,.16,z,.4,.32,.56);
      if(i%2){k.box(f.black,s*4.9,2.75,z,.14,.3,.2);k.box(f.tungsten,s*4.815,2.75,z,.03,.2,.11);}
    }
  }
  // Roof: beams, paired strip lights in open trays, crane rails.
  k.box(f.black,0,5.62,-4.5,11.4,.2,22);
  for(let i=0;i<6;i++)k.box(f.dark,0,5.33,1.1-i*2.8,10.4,.34,.2);
  for(const s of [-1,1]){
    k.box(f.black,s*STRIP,CEILING+.05,-4.5,.34,.07,21);
    for(let z=-13;z<=4;z+=2.8)k.box(f.white,s*STRIP,CEILING-.005,z,.13,.035,2.3);
    k.box(f.dark,s*3.65,4.9,-4.5,.12,.26,22);
  }
  // Hangar door, raised a hand's width: daylight comes in under it.
  k.box(f.day,0,.12,-15.35,6.9,.3,.05);
  for(let i=0;i<7;i++)k.box(i%2?f.dark:f.steel,0,.55+i*.72,-15,7.1,.64,.16);
  for(let i=0;i<7;i++)k.box(f.black,0,.2+i*.72,-14.93,7.1,.05,.1);
  for(const s of [-1,1]){
    k.box(f.concrete,s*4.5,2.7,-15,2,5.4,.5);k.box(f.dark,s*3.62,2.6,-14.75,.24,5.2,.34);
    k.box(f.amber,s*3.62,.75,-14.56,.25,1.1,.03);for(let i=0;i<3;i++)k.box(f.black,s*3.62,.42+i*.33,-14.54,.25,.12,.03,0,.6);
    k.box(f.signal,s*3.62,3.35,-14.55,.1,.1,.05);
  }
  k.box(f.concrete,0,5.3,-15,11,.55,.5);
  // Work cell by the right wall: bench and stock for the welding arm.
  k.box(f.steel,4.3,.92,-8.6,1.1,.07,2.1);for(const z of [-9.5,-7.7])k.box(f.dark,4.3,.45,z,.95,.9,.08);
  k.box(f.dark,4.3,.3,-8.6,1,.05,1.9);k.box(f.amber,4.35,.55,-9.1,.6,.4,.5);
  // Tool chests on the left, out of every sight line.
  for(const z of [-1.3,-5.6]){k.box(f.amber,-4.7,.5,z,.5,.86,1);for(let i=0;i<4;i++)k.box(f.black,-4.44,.22+i*.2,z,.03,.02,.92);k.box(f.dark,-4.7,.95,z,.54,.05,1.04);}
  // Floor markings sit a millimetre proud of the slab.
  for(const s of [-1,1])k.box(f.line,s*1.62,-.0385,-7.9,.07,.004,12.6);
  k.add(new T.RingGeometry(1.92,1.99,72),f.line,0,-.037,0,-PI/2);
  for(let i=0;i<16;i++){const a=i*PI/8+.2;k.box(f.line,Math.sin(a)*1.83,-.038,Math.cos(a)*1.83,.05,.004,.13,a);}
  return k.done();
}
export function buildFloor(){
  const g=new T.PlaneGeometry(11.4,23,46,92);g.rotateX(-PI/2);g.translate(0,-.04,-4);
  const k=kit();k.add(g,finish.floor);return k.done();
}

// Suit cradle. Local origin on the slab, opening toward +Z. INNER is its clear volume for a standard suit; a bulkier suit gets the
// same cradle built larger, never the other way round, so nothing on display can reach its frame.
export const INNER={w:1.24,h:2.2,d:.98,floor:.1,z:.08};
export function buildCradle(){
  const k=kit(),f=finish,{w,h,floor}=INNER,W=w+.2;
  k.box(f.dark,0,floor/2-.02,.04,W+.06,floor+.04,1.24);k.box(f.steel,0,floor-.005,.06,W-.08,.016,1.08);
  k.box(f.black,0,floor-.03,.668,W,.05,.02);
  k.box(f.dark,0,floor+h/2,-.56,W,h+.12,.09);k.box(f.steel,0,floor+h/2,-.505,w-.12,h-.1,.03);
  for(let i=0;i<5;i++)k.box(f.dark,0,floor+.26+i*.42,-.482,w-.14,.02,.02);
  for(const s of [-1,1]){
    k.box(f.steel,s*(W/2),floor+h/2,-.33,.06,h+.12,.5);k.box(f.pale,s*(W/2),floor+h/2,-.07,.075,h+.12,.03);
    k.box(f.dark,s*.26,floor+h/2,-.47,.08,h-.16,.05);k.tube(f.black,s*.44,floor+h/2,-.47,.025,h-.12,'y',6);
  }
  k.box(f.dark,0,floor+h+.12,-.12,W+.08,.13,.95);k.box(f.white,0,floor+h+.05,.06,w-.3,.015,.1);k.box(f.pale,0,floor+h+.12,.36,W+.08,.09,.02);
  const lights=[];
  for(const x of [-.36,0,.36])lights.push({p:new V(x,floor+h,.08),c:new T.Color(0xdcebf5),power:1.9,k:1/1.1,aim:new V(0,-1,-.15).normalize(),cone:.05});
  lights.push({p:new V(0,3.4,4.4),c:new T.Color(0x9fb8cb),power:.32,k:.03});
  return k.done(lights);
}
