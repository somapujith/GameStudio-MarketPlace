// The suit bay: one suit on the turntable, light suits standing in cradles along both sides, a closed hangar door on the camera line.
import * as T from 'three';
import {upload} from './upload.js';
import {Reflector} from 'three/addons/objects/Reflector.js';
import {hangarLights} from './hangar.js';
import {loadArmor,makeArmorStatue} from './iron-hero.js';
import {armorCatalog} from './iron-suits.js';
import {readOptions} from './settings32.js';
import {room,roomy} from './room.js';
import {INNER,WELD,bayMaterials,buildCradle,buildFloor,buildHall,kit,finish} from './iron-bay.js';

const PI=Math.PI,{clamp,damp,lerp,smoothstep}=T.MathUtils,V=T.Vector3;
const BYTES=typeof __SUIT_BYTES__==='undefined'?{}:__SUIT_BYTES__;
export const suitBytes=index=>BYTES[armorCatalog[index].id]||0;
// Boots reach the platform this long after iron-warrior:suit-ready.
export const CONTACT=.28;
// Only suits under a megabyte stand in the background. Order: near, middle, far, left before right.
const SHOWN=['mark-5','mark-3','mark-1','mark-42','mark-18','bleeding-edge'].map(id=>armorCatalog.findIndex(s=>s.id===id));
const DEPTH=[-3.9,-6.8,-10.6],TOP=.014,FOV=34,STANCE=2.76;
const mass=index=>clamp(armorCatalog[index].damage,.9,1.8);

// Filled by hangar(). The armory interface drives the bay through it.
export const stage={};

function turntable(accent,shared){
  const size=1024,c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d');
  g.fillStyle='#4c5052';g.fillRect(0,0,size,size);g.translate(size/2,size/2);
  // Lathe marks, then a degree scale: the disc turns with the suit, so the scale reads its real heading.
  for(let r=4;r<512;r+=2.2){const v=66+(Math.sin(r*12.9898)*43758.5%1)*15;g.strokeStyle=`rgb(${v},${v+3},${v+5})`;g.lineWidth=1.3;g.beginPath();g.arc(0,0,r,0,PI*2);g.stroke();}
  g.fillStyle='#1c2226';for(const r of [178,424]){g.beginPath();g.arc(0,0,r+3,0,PI*2);g.arc(0,0,r-2,0,PI*2,true);g.fill();}
  for(let i=0;i<6;i++){g.save();g.rotate(i*PI/3);g.fillRect(-1.5,-424,3,246);for(const r of [205,400]){g.beginPath();g.arc(0,-r,7,0,7);g.fill();}g.restore();}
  for(let i=0;i<72;i++){g.save();g.rotate(i*PI/36);g.fillStyle=i%6?'#8f9aa2':'#d8dfe3';g.fillRect(-1,-502,i%6?2:3,i%6?14:26);
    if(i%6===0){g.font='600 21px Type,Arial,sans-serif';g.textAlign='center';g.fillStyle='#b9c4cb';g.fillText(String(i*5).padStart(3,'0'),0,-450);}g.restore();}
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  const group=new T.Group(),disc=new T.Mesh(new T.CircleGeometry(1.24,72),new T.MeshStandardMaterial({map,metalness:.4,roughness:.5}));
  // Oiled steel: the disc shows the mirrored suit, softened along its lathe marks.
  disc.material.onBeforeCompile=shader=>{Object.assign(shader.uniforms,{mirror:shared.mirror,mirrorMatrix:shared.mirrorMatrix,mirrorOn:shared.mirrorOn});
    shader.vertexShader=shader.vertexShader.replace('void main() {','uniform mat4 mirrorMatrix;varying vec4 vMirror;void main() {vMirror=mirrorMatrix*(modelMatrix*vec4(position,1.));');
    shader.fragmentShader=shader.fragmentShader.replace('void main() {','uniform sampler2D mirror;uniform float mirrorOn;varying vec4 vMirror;void main() {')
      .replace('#include <opaque_fragment>',`if(mirrorOn>.5){vec2 at=vMirror.xy/vMirror.w;vec3 m=vec3(0.);for(int i=-2;i<=2;i++){float k=float(i);m+=min(texture2D(mirror,at+vec2(k*.0006,k*.0042)).rgb,vec3(4.))*(.28-.04*k*k);}
      outgoingLight+=m*(.1+.5*pow(1.-max(0.,dot(normal,normalize(vViewPosition))),3.));}
      #include <opaque_fragment>`);};
  disc.rotation.x=-PI/2;disc.position.y=TOP;disc.receiveShadow=true;
  const steel=new T.MeshStandardMaterial({color:0x39424a,metalness:.8,roughness:.36});
  const profile=[[1.24,TOP],[1.262,TOP-.004],[1.262,-.012],[1.3,-.012],[1.3,.004],[1.5,.004],[1.56,-.028],[1.56,-.06]].map(p=>new T.Vector2(...p));
  const rim=new T.Mesh(new T.LatheGeometry(profile,96),steel);steel.side=T.DoubleSide;rim.receiveShadow=true;
  const glow=new T.MeshBasicMaterial({color:accent}),channel=new T.Mesh(new T.RingGeometry(1.266,1.296,96),glow);channel.rotation.x=-PI/2;channel.position.y=-.006;
  const pointer=new T.Mesh(new T.CircleGeometry(.032,3),new T.MeshBasicMaterial({color:0xffb45a}));pointer.rotation.set(-PI/2,0,PI/2);pointer.position.set(0,.006,1.345);
  group.add(disc,rim,channel,pointer);
  return {group,disc,glow};
}

// The clamp that lifts a suit off the platform.
function hoist(material){
  const k=kit(),f=finish;
  k.box(f.amber,0,.34,0,.9,.1,.16);k.box(f.dark,0,.44,0,.3,.14,.24);
  for(const s of [-1,1]){k.box(f.steel,s*.42,.17,0,.07,.3,.12);k.box(f.dark,s*.36,.02,0,.18,.05,.14);k.tube(f.black,s*.12,2.5,0,.012,4.1);}
  const mesh=new T.Mesh(k.done(),material);mesh.visible=false;return mesh;
}

// Works at the bench by the right wall. The arc flickers across the wall through the shared react.z channel.
function welder(material){
  const root=new T.Group();root.position.set(WELD.x-.75,0,WELD.z+.35);
  const part=draw=>{const k=kit();draw(k,finish);return new T.Mesh(k.done(),material);};
  const base=part((k,f)=>{k.tube(f.dark,0,.2,0,.24,.48,'y',20);k.tube(f.amber,0,.52,0,.17,.2,'y',20);});
  const shoulder=new T.Group();shoulder.position.y=.66;const upper=part((k,f)=>{k.tube(f.dark,0,0,0,.13,.3,'z',18);k.box(f.amber,0,.36,0,.16,.72,.18);k.box(f.black,0,.36,.1,.06,.6,.03);});
  const elbow=new T.Group();elbow.position.y=.74;const fore=part((k,f)=>{k.tube(f.dark,0,0,0,.11,.26,'z',18);k.box(f.amber,0,.27,0,.12,.52,.13);k.tube(f.pale,0,.6,0,.03,.2);});
  elbow.add(fore);shoulder.add(upper,elbow);root.add(base,shoulder);
  return {root,pose(t){root.rotation.y=Math.sin(t*.21)*.12;shoulder.rotation.z=-.42+Math.sin(t*.33)*.05;elbow.rotation.z=-1.72+Math.sin(t*.33+.6)*.07;}};
}

const glowSheet=(uniforms,body,geometry,declare='')=>new T.Mesh(geometry,new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,uniforms,
  vertexShader:'varying vec2 vUv;varying vec3 vN,vV;void main(){vUv=uv;vec4 m=modelViewMatrix*vec4(position,1.);vN=normalMatrix*normal;vV=-m.xyz;gl_Position=projectionMatrix*m;}',
  fragmentShader:`varying vec2 vUv;varying vec3 vN,vV;${declare}void main(){${body}}`}));

// Motes in the key light, and the ring of dust a landing throws out. One draw each, animated in the vertex shader.
function motes(count){
  const p=new Float32Array(count*3),s=new Float32Array(count);
  for(let i=0;i<count;i++){const a=i*2.399963,r=Math.sqrt((i+.5)/count)*1.9;p.set([Math.cos(a)*r,(i*.6180339%1)*3.6,Math.sin(a)*r],i*3);s[i]=i*.7548776%1;}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(p,3));g.setAttribute('seed',new T.BufferAttribute(s,1));
  const m=new T.Points(g,new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{time:{value:0},size:{value:1},on:{value:1}},
    vertexShader:`attribute float seed;uniform float time,size;varying float a;void main(){vec3 p=position;p.y=mod(p.y-time*(.02+.03*seed),3.6);p.x+=sin(time*.23+seed*40.)*.12;p.z+=cos(time*.19+seed*31.)*.12;
      vec4 v=modelViewMatrix*vec4(p,1.);a=(.35+.65*seed)*smoothstep(0.,.4,p.y)*smoothstep(3.6,2.6,p.y);gl_PointSize=size*(.7+seed)*.008/-v.z;gl_Position=projectionMatrix*v;}`,
    fragmentShader:'uniform float on;varying float a;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(vec3(1.,.93,.82)*.2*a*on*smoothstep(.5,.1,d),1.);}'}));
  m.frustumCulled=false;return m;
}
function puff(count=36){
  const p=new Float32Array(count*3);for(let i=0;i<count;i++)p.set([i/count*PI*2+Math.sin(i*7.1)*.08,.5+.5*Math.sin(i*12.7),i*.618%1],i*3);
  const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(p,3));
  const m=new T.Points(g,new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{age:{value:9},size:{value:1},weight:{value:1}},
    vertexShader:`uniform float age,size,weight;varying float a;void main(){float t=1.-exp(-age*4.2);float r=.34+t*(.85+.5*position.y)*weight;
      vec3 p=vec3(cos(position.x)*r,.05+t*(.05+.16*position.z),sin(position.x)*r);vec4 v=modelViewMatrix*vec4(p,1.);
      a=.2*weight*exp(-age*2.4)*smoothstep(0.,.05,age);gl_PointSize=size*(.16+.4*t)*(.7+.6*position.z)/-v.z;gl_Position=projectionMatrix*v;}`,
    fragmentShader:'varying float a;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(vec3(.23,.24,.25),a*(1.-smoothstep(.1,1.,d)));}'}));
  m.frustumCulled=false;m.visible=false;return m;
}

export function hangar(world,hero){
  const scene=new T.Scene();
  scene.background=new T.Color(0x05080b);
  scene.environment=world.userData.hangarLight||hangarLights();scene.environmentIntensity=.55;
  const {shared,wall,floor:slab}=bayMaterials(),accent=new T.Color(armorCatalog[0].color),accentTo=accent.clone();
  const add=(...list)=>scene.add(...list);
  const hall=new T.Mesh(buildHall(),wall);add(hall);

  // Mirrored view of the hall, drawn small and blurred by the floor's own roughness.
  const floor=new Reflector(buildFloor(),{textureWidth:640,textureHeight:360,multisample:0,clipBias:.002});
  const mirrorPass=floor.onBeforeRender,target=floor.getRenderTarget();
  shared.mirror.value=target.texture;shared.mirrorMatrix.value=floor.material.uniforms.textureMatrix.value;floor.material.dispose();floor.material=slab;
  // Reflector reads its plane from the object's +Z axis; the slab is modelled flat, so give it the plane instead of rotating the bake.
  const plane=new T.Object3D();plane.rotation.x=-PI/2;plane.position.y=TOP;plane.updateMatrixWorld(true);
  floor.position.set(0,0,0);add(floor);

  const deck=turntable(accent,shared);add(deck.group);
  const platform=deck.group;
  const cradle=buildCradle(),unit=new T.InstancedBufferAttribute(new Float32Array(SHOWN.length*2),2).setUsage(T.DynamicDrawUsage);
  cradle.setAttribute('unit',unit);
  const cradles=new T.InstancedMesh(cradle,wall,SHOWN.length);cradles.frustumCulled=false;add(cradles);
  const clamp3=hoist(wall),arm=welder(wall);add(clamp3,arm.root);
  const arc=glowSheet({power:{value:0}},'float d=length(vUv-.5)*2.;gl_FragColor=vec4(vec3(.62,.8,1.)*power*(pow(max(0.,1.-d),3.)*2.+smoothstep(.12,.0,d)*9.),1.);',new T.PlaneGeometry(.9,.9),'uniform float power;');
  arc.position.copy(WELD).add(new V(-.1,-.14,.1));add(arc);

  // Mark numbers on the plinths, on the end nearer the aisle: one atlas, one draw.
  const atlas=document.createElement('canvas');atlas.width=256;atlas.height=64*SHOWN.length;const ink=atlas.getContext('2d');
  ink.fillStyle='#fff';ink.textBaseline='middle';
  const plateMap=new T.CanvasTexture(atlas);plateMap.anisotropy=8;
  const paintPlates=()=>{ink.clearRect(0,0,atlas.width,atlas.height);ink.font='800 52px Display,Impact,sans-serif';SHOWN.forEach((n,i)=>{ink.textAlign=i%2?'left':'right';ink.fillText(armorCatalog[n].mark,i%2?4:252,64*i+35);});plateMap.needsUpdate=true;};
  paintPlates();document.fonts?.ready.then(paintPlates);
  const plates=new T.Mesh(new T.BufferGeometry(),new T.MeshBasicMaterial({map:plateMap,transparent:true,depthWrite:false,color:0xd5dee3,fog:false,side:T.DoubleSide}));
  {const n=SHOWN.length,uv=[],index=[];for(let i=0;i<n;i++){const a=1-(i+1)/n,b=1-i/n;uv.push(0,a,1,a,1,b,0,b);index.push(...[0,1,2,0,2,3].map(k=>k+i*4));}
    plates.geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(n*12),3));plates.geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));plates.geometry.setIndex(index);plates.frustumCulled=false;add(plates);}

  // Key light with a real shadow, cool rim from the hall, warm edge from the column lamps.
  const key=new T.SpotLight(0xffecd6,104,14,.5,.55,2);key.position.set(-1.9,4.3,3.5);key.target.position.set(0,1.05,0);
  key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.camera.near=1.5;key.shadow.camera.far=9;key.shadow.bias=-.0006;key.shadow.normalBias=.02;key.shadow.radius=3;
  const rim=new T.DirectionalLight(0xa9d8ff,3.1);rim.position.set(3.2,3.6,-4);
  const edge=new T.DirectionalLight(0xffb673,1.5);edge.position.set(-4.5,2,-2.4);
  const fill=new T.HemisphereLight(0xb7cedd,0x2a2622,.75);
  add(key,key.target,rim,edge,fill);
  const catcher=new T.Mesh(new T.PlaneGeometry(6,6),new T.ShadowMaterial({opacity:.62,depthWrite:false}));catcher.rotation.x=-PI/2;catcher.position.set(.6,-.034,-.8);catcher.receiveShadow=true;add(catcher);
  // Dark contact under each boot, where the shadow map is too coarse.
  const boots=[0,1].map(()=>{const m=new T.Mesh(new T.PlaneGeometry(.46,.62),new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{amount:{value:1}},
    vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'uniform float amount;varying vec2 v;void main(){gl_FragColor=vec4(0.,0.,0.,.8*amount*(1.-smoothstep(.05,.5,length(v-.5))));}'}));
    m.rotation.x=-PI/2;m.position.y=TOP+.002;m.renderOrder=1;add(m);return m;});
  const shaft=glowSheet({power:{value:1}},`float edge=pow(abs(dot(normalize(vN),normalize(vV))),2.2);gl_FragColor=vec4(vec3(1.,.9,.76)*edge*vUv.y*vUv.y*.055*power,1.);`,new T.CylinderGeometry(.34,1.5,4.9,40,1,true),'uniform float power;');
  shaft.position.set(-.55,2.4,.75);shaft.rotation.set(.22,0,-.2);
  const dust=motes(110),burst=puff();add(shaft,dust,burst);
  const extras=[deck.group,shaft,dust,burst,plates,catcher,...boots];

  // ---- Displayed suits -------------------------------------------------------------------------------------------
  const bays=SHOWN.map((index,i)=>({index,side:i%2?1:-1,row:i>>1,group:new T.Group(),fit:1,x:0,z:DEPTH[i>>1],model:null,lit:0,want:1,hover:0,half:.5,blocked:false}));
  const rayBoxes=bays.map(b=>{const m=new T.Mesh(new T.BoxGeometry(INNER.w,INNER.h,INNER.d),new T.MeshBasicMaterial({visible:false}));m.position.y=INNER.floor+INNER.h/2;m.userData.bay=b;b.group.add(m);add(b.group);return m;});
  const displayMaterials=new Map();
  function displayMaterial(source){
    if(!displayMaterials.has(source)){const m=source.clone();m.userData.full={color:m.color.clone(),emissive:m.emissiveIntensity};displayMaterials.set(source,m);}
    return displayMaterials.get(source);
  }
  let stocking=false;
  async function stock(){
    if(stocking)return;
    stocking=true;
    for(const bay of bays){
      if(!bay.present||bay.model)continue;
      try{
        const [model,{bounds}]=await Promise.all([makeArmorStatue(bay.index),loadArmor(bay.index)]);
        const size=bounds.getSize(new V()),mid=bounds.getCenter(new V());
        // The cradle grows with its occupant. Clearance: 12 cm to each side, 10 cm overhead, 8 cm to the back plate.
        bay.fit=Math.max(1,(size.x+.24)/INNER.w,(bounds.max.y+.1)/INNER.h,(size.z+.16)/INNER.d);
        bay.half=size.x/2;bay.model=model;bay.size=size;
        model.traverse(o=>{if(o.isMesh){o.material=displayMaterial(o.material);o.castShadow=false;}});
        model.rotation.y=PI;model.position.set(mid.x,INNER.floor*bay.fit+.004,INNER.z*bay.fit+mid.z);
        bay.materials=[...new Set(model.children.map(o=>o.material))];bay.group.add(model);dirty=true;
      }catch{ bay.failed=true; /* An empty, lit cradle is an acceptable stand-in; choosing the suit itself reports the failure. */ }
      await new Promise(done=>setTimeout(done,30));
    }
    stocking=false;
  }

  // ---- State -----------------------------------------------------------------------------------------------------
  let chosen=0,expanded=false,dirty=true,shown=null,quality=null,nested=false;
  let yaw=0,spin=0,held=false,zoom=0,zoomTo=0,panX=0,panY=0,panXTo=0,panYTo=0;
  let arrive=9,arrivedAt=-1e5,leaving=-1,waiting=false,flash=0,sink=0,sinkSpeed=0,nudge=0,reveal=1,revealTo=1,landed=true;
  let size=new V(.83,1.94,.58),height=1.94,distance=5,stride=1,stamp=0,shadowAge=1,tick=0;
  let insets={left:0,right:0,top:0,bottom:0};
  const stepped=location.hash==='#capture',reduced=matchMedia('(prefers-reduced-motion: reduce)'),contact=new Set();
  const matrix=new T.Matrix4(),turn=new T.Quaternion(),up=new V(0,1,0),at=new V(),grow=new V(),foot=new V();
  const listener=event=>{chosen=event.detail.index;if(waiting)yaw=spin=0;arrive=0;arrivedAt=performance.now();landed=false;leaving=-1;waiting=false;hero.root.visible=true;measure(chosen);dirty=true;};
  addEventListener('iron-warrior:suit-ready',listener);
  async function measure(index){
    try{const fit=await loadArmor(index);if(index!==chosen)return;fit.bounds.getSize(size);dirty=true;
      // A 400,000-triangle suit is redrawn half as often in the shadow map and the mirror.
      stride=fit.parts.reduce((n,p)=>n+p.geometry.index.count/3,0)>1.2e5?2:1;}catch{}
  }
  measure(0);

  // The game hands over its live settings, which automatic quality changes as it goes.
  let video=readOptions().video;
  // After a flight the displayed suits come back one by one, not all in the first frame.
  async function wake(){for(const b of bays)if(b.asleep){await upload(b.materials);b.asleep=false;b.lit=0;}}
  function configure(next){
    video=next||video;
    quality={mirror:video.reflections,shadow:video.shadows>0,dust:video.preset!=='low'};
    shared.mirrorOn.value=quality.mirror?1:0;dust.visible=quality.dust;
  }
  const spanAt=(d,aspect)=>d*Math.tan(FOV*PI/360)*aspect;
  // Places the cradles in the clear strip between the hero and the side panels, for the current window.
  function layout(){
    dirty=false;
    const {w,h}=room(),aspect=w/h,left=insets.left,right=insets.right||w,top=insets.top,bottom=insets.bottom||h;
    const centre=(left+right)/2,band=Math.max(120,bottom-top),half=(right-left)/2;
    const frame=tall=>(tall+.12)*h/(band*.94)/2/Math.tan(FOV*PI/360);
    const usual=frame(1.94);
    distance=Math.max(frame(size.y+size.z*.16),(size.x*.56+.1)*w/half/2/Math.tan(FOV*PI/360)/aspect*1.02);
    height=size.y;
    panXTo=w/2-centre;panYTo=h/2-(top+bottom)/2;
    const px=d=>w/2/spanAt(d,aspect),heroHalf=.5*px(usual);
    const rows=[];
    for(let r=0;r<3;r++){
      const d=usual-DEPTH[r],s=px(d),body=.44*s;
      rows.push({s,body});
    }
    // Near cradles stand clear of the panels, far suits beside the hero. No frame may cross another suit, so the far and middle
    // pairs appear only where the window is wide enough.
    const frameHalf=INNER.w/2+.19,inner=heroHalf+8,outer=half-2,c0=outer-frameHalf*rows[0].s,c2=inner+rows[2].body;
    const nearEdge=c0-frameHalf*rows[0].s,farEdge=c2+rows[2].body,c1=Math.max(farEdge+frameHalf*rows[1].s,(farEdge+nearEdge)/2);
    const centres=[c0,c1,c2],free=[nearEdge>inner-frameHalf*.3*rows[0].s,c1+rows[1].body<nearEdge,farEdge<nearEdge];
    const heroNow=size.x*.54*px(distance)*1.02+6;
    bays.forEach((b,i)=>{
      b.x=b.side*centres[b.row]/rows[b.row].s;b.angle=Math.atan2(-b.x,usual-b.z)*1.15;
      b.group.position.set(b.x,-.04,b.z);b.group.rotation.y=b.angle;
      // The same position seen from where the camera stands for this suit: a bulkier hero can cover a cradle. Such a cradle is stowed.
      const s=px(distance-b.z),c=Math.abs(b.x)*s,r=b.half*1.05*s;
      b.blocked=!free[b.row]||c-r<heroNow||c+r>half;
      turn.setFromAxisAngle(up,b.angle);matrix.compose(at.copy(b.group.position),turn,grow.setScalar(b.fit));cradles.setMatrixAt(i,matrix);
      b.present=free[b.row];if(!b.present)cradles.setMatrixAt(i,matrix.makeScale(0,0,0));
      rayBoxes[i].scale.setScalar(b.fit);rayBoxes[i].position.y=(INNER.floor+INNER.h/2)*b.fit;
      const corners=[[-.63,-.03],[.01,-.03],[.01,.13],[-.63,.13]];
      corners.forEach(([x,y],k)=>{at.set(x+(b.side<0?.62:0),y+.02,.692).multiplyScalar(b.present?b.fit:0).applyAxisAngle(up,b.angle).add(b.group.position);plates.geometry.attributes.position.setXYZ(i*4+k,at.x,at.y,at.z);});
    });
    plates.geometry.attributes.position.needsUpdate=true;cradles.instanceMatrix.needsUpdate=true;
    if(bays.some(b=>b.present&&!b.model&&!b.failed))stock();
  }

  // Shadow and mirror are refreshed on their own clocks; nothing in the bay moves fast enough to need them every frame.
  scene.onBeforeRender=(renderer)=>{
    if(nested)return;
    const urgent=arrive<.7||leaving>=0||held||Math.abs(spin)>.02;
    if(quality.shadow&&shadowAge>=(urgent?stride:3*stride)){renderer.shadowMap.needsUpdate=true;shadowAge=0;}
    shadowAge++;
  };
  floor.onBeforeRender=function(renderer,s,camera){
    if(nested||!quality.mirror)return;
    if(tick++%((quality.mirror>1?2:3)*stride))return;
    nested=true;for(const o of extras){o.userData.was=o.visible;o.visible=false;}
    const world=floor.matrixWorld,texture=shared.mirror.value;floor.matrixWorld=plane.matrixWorld;
    // The hall shares this sampler with the floor. Unbind the target while
    // drawing into it, even for materials whose mirror branch is inactive.
    shared.mirror.value=null;
    try{mirrorPass.call(floor,renderer,s,camera);}
    finally{shared.mirror.value=texture;floor.matrixWorld=world;for(const o of extras)o.visible=o.userData.was;nested=false;}
  };

  function depart(){if(waiting)return;leaving=0;waiting=true;shared.react.value.y=0;}
  function select(index){accentTo.set(armorCatalog[index].color);}
  function update(camera,time,close=0,dt=1/60){
    if(!quality)configure();
    const {w,h}=room();
    if(shown!==w+'x'+h){shown=w+'x'+h;dirty=true;const px=Math.min(720,Math.round(h*.5));target.setSize(Math.max(1,Math.round(px*w/h)),px);}
    // Nobody saw the camera move while the window had no size: start in place when it comes back.
    if(!roomy())stamp=0;
    if(dirty)layout();
    const calm=reduced.matches,t=calm?0:time;
    // Rotation keeps its momentum after a drag; the disc turns with the suit.
    if(!held){yaw+=spin*dt;spin*=Math.exp(-dt*(calm?30:3.4));if(Math.abs(spin)<.002)spin=0;}
    zoom=damp(zoom,Math.max(zoomTo,close),7,dt);panX=damp(panX,panXTo,9,dt);panY=damp(panY,panYTo,9,dt);
    if(stamp===0&&roomy()){panX=panXTo;panY=panYTo;stage.distance=distance;stamp=1;}
    stage.distance=damp(stage.distance,distance,6,dt);

    // Arrival: contact at CONTACT, then the platform gives and recovers.
    // Real time, like the pilot's own drop, so a slow frame cannot pull the two apart. Captures advance by step.
    arrive=stepped?arrive+dt:(performance.now()-arrivedAt)/1000;
    if(!landed&&arrive>=CONTACT){
      landed=true;const w=mass(chosen);flash=calm?.25:1;burst.material.uniforms.age.value=0;burst.material.uniforms.weight.value=calm?0:w;
      if(!calm){sinkSpeed=-.34*w;nudge=w;}
      for(const fn of contact)fn(chosen,w);
    }
    sinkSpeed+=(-sink*900-sinkSpeed*34)*Math.min(dt,1/50);sink+=sinkSpeed*Math.min(dt,1/50);
    flash*=Math.exp(-dt*3.6);nudge*=Math.exp(-dt*5);
    platform.position.y=sink;
    burst.material.uniforms.age.value+=dt;burst.visible=burst.material.uniforms.age.value<2;
    hero.root.rotation.y+=yaw;deck.disc.rotation.z=hero.root.rotation.y-STANCE;
    hero.root.position.y+=sink;
    clamp3.visible=false;
    if(leaving>=0){
      leaving+=dt;const lift=calm?0:50*leaving*leaving;hero.root.position.y+=lift;
      clamp3.visible=!calm;clamp3.position.set(0,hero.root.position.y+height*.93,0);clamp3.rotation.y=hero.root.rotation.y;
      if(lift>2.9||calm&&leaving>.05){hero.root.visible=false;leaving=-1;}
    }
    if(waiting&&leaving<0){hero.root.visible=false;clamp3.visible=false;}
    const air=hero.root.visible?smoothstep(hero.root.position.y-TOP,.02,.7):1;
    boots.forEach((m,i)=>{const f=hero.feet?.[i];if(f){f.getWorldPosition(foot);m.position.x=foot.x;m.position.z=foot.z;m.rotation.z=hero.root.rotation.y;}m.position.y=TOP+.002+sink;
      const lift=arrive<CONTACT?1-smoothstep(arrive,.1,CONTACT):0;m.material.uniforms.amount.value=(1-air)*(1-lift);m.scale.setScalar((1+lift*.8)*(1+(height/1.94-1)*2.6));m.visible=hero.root.visible;});

    // Lamps
    reveal=damp(reveal,revealTo,revealTo>reveal?2.1:12,dt);shared.reveal.value=reveal;
    accent.lerp(accentTo,1-Math.exp(-dt*7));shared.accent.value.copy(accent);
    const idle=waiting?.35+.3*Math.sin(time*7):1;
    shared.react.value.x=damp(shared.react.value.x,(waiting?.5:1)*idle*.55*reveal+flash*.7,12,dt);shared.react.value.y=flash*1.5;
    deck.glow.color.copy(accent).multiplyScalar(.35+1.5*shared.react.value.x+flash);
    const lamp=smoothstep(reveal,.55,.95);
    key.intensity=104*lamp*(waiting?.55:1)*(1+flash*.25);rim.intensity=3.1*lamp;edge.intensity=1.5*lamp;fill.intensity=.75*(.2+.8*reveal);scene.environmentIntensity=.55*(.12+.88*reveal);
    shaft.material.uniforms.power.value=lamp;dust.material.uniforms.on.value=lamp;dust.material.uniforms.time.value=t;
    dust.material.uniforms.size.value=burst.material.uniforms.size.value=h*Math.min(devicePixelRatio,2)/Math.tan(FOV*PI/360)/2;
    // The arc strikes in short runs with pauses between seams.
    const run=(time*.16)%1,burn=!calm&&run>.18&&run<.62?(.55+.45*Math.sin(time*83)*Math.sin(time*47)):0;
    shared.react.value.z=burn*.6*reveal;arc.material.uniforms.power.value=burn;arc.visible=burn>0;arc.quaternion.copy(camera.quaternion);arm.pose(t);
    bays.forEach((b,i)=>{
      // Up close the panels would sit on top of the displayed suits, so their cradles power down until the camera steps back.
      const off=b.blocked||zoom>.25&&!expanded,taken=b.index===chosen;
      b.want=off?.05:taken?.25:1+.35*b.hover;b.lit=damp(b.lit,b.want,b.want>b.lit?5:9,dt);
      if(b.model){
        const k=b.lit<.07?0:Math.min(1.35,b.lit)*reveal;b.model.visible=k>0&&!taken&&!b.asleep;
        for(const m of b.materials){m.color.copy(m.userData.full.color).multiplyScalar(Math.min(1.2,k));m.envMapIntensity=.62*k;m.emissiveIntensity=m.userData.full.emissive*k;}
      }
      unit.setXY(i,b.lit,b.hover);
    });
    unit.needsUpdate=true;

    // Camera: a slow handheld drift, a dip when the suit lands, and a dolly to the chest plate for inspection.
    const z=zoom*zoom*(3-2*zoom),pull=expanded?1.32:1,d=stage.distance*pull*lerp(1,.42,z);
    camera.fov=FOV;camera.aspect=w/h;
    const targetY=lerp(height*.5,height*.8,z),sway=calm?0:1-z*.6;
    camera.position.set(Math.sin(t*.31)*.05*sway+stage.lean*.16,targetY+lerp(.46,.12,z)+Math.sin(t*.43+1)*.02*sway-nudge*.035,d+Math.sin(t*.23)*.04*sway-nudge*.05);
    camera.up.set(0,1,0);camera.lookAt(0,targetY-nudge*.02,0);
    camera.setViewOffset(w,h,panX,panY,w,h);
    camera.updateProjectionMatrix();
  }

  const caster=new T.Raycaster(),pointer=new T.Vector2();
  function hit(x,y,camera){
    pointer.set(x/innerWidth*2-1,1-y/innerHeight*2);caster.setFromCamera(pointer,camera);
    return caster.intersectObjects(rayBoxes)[0]?.object.userData.bay;
  }
  const pick=(x,y,camera)=>{const b=hit(x,y,camera);return b?.model?.visible&&b.want>=1?b.index:-1;};
  // Lets go of video memory while the city is on screen. three.js uploads again on the next visit.
  function sleep(){
    target.dispose();
    for(const b of bays)if(b.model&&b.index!==chosen)b.asleep=true;
    for(const b of bays)b.model?.traverse(o=>{if(o.isMesh&&b.index!==chosen){o.geometry.dispose();for(const v of Object.values(o.material))if(v?.isTexture)v.dispose();}});
  }
  Object.defineProperties(stage,Object.getOwnPropertyDescriptors({lean:0,distance,bays,contact,select,depart,configure,sleep,wake,pick:(x,y)=>pick(x,y,world.userData.crowdCamera),
    get waiting(){return waiting;},get zoom(){return zoomTo;},
    hover(index){for(const b of bays)b.hover=b.index===index?1:0;},
    grab(on){held=on;if(on)spin=0;},drag(angle,velocity){yaw+=angle;spin=velocity;},zoomBy(n){zoomTo=clamp(zoomTo+n,0,1);},zoomTo(n){zoomTo=clamp(n,0,1);},
    insets(next){insets=next;dirty=true;},dark(){reveal=revealTo=0;},light(){revealTo=1;},
    hold(){waiting=true;leaving=-1;hero.root.visible=false;},
    replay(){dispatchEvent(new CustomEvent('iron-warrior:suit-ready',{detail:{index:chosen}}));}}));
  configure();
  return {scene,select,update,pick,overview(on){expanded=!!on;},get isOverview(){return expanded;},get visibleCount(){return bays.filter(b=>b.model?.visible).length+1;},bays,stage};
}
