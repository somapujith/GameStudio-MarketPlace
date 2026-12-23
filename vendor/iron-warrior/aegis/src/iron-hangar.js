import * as T from 'three';
import {hangarLights} from './hangar.js';
import {makeArmorStatue} from './iron-hero.js';
import {armorCatalog} from './iron-suits.js';

const PI=Math.PI;
function robot(parent,x,z,flip=1){
  const steel=new T.MeshStandardMaterial({color:0x46535b,metalness:.86,roughness:.31});
  const dark=new T.MeshStandardMaterial({color:0x101c25,metalness:.72,roughness:.4});
  const orange=new T.MeshStandardMaterial({color:0xb58339,metalness:.75,roughness:.31});
  const blue=new T.MeshBasicMaterial({color:0x72def5});
  const group=new T.Group();group.position.set(x,-.28,z);group.rotation.y=flip<0?.7:-.7;parent.add(group);
  const mesh=(geo,mat,p,root=group)=>{const m=new T.Mesh(geo,mat);m.position.set(...p);root.add(m);return m;};
  mesh(new T.CylinderGeometry(.43,.53,.16,24),dark,[0,.08,0]);
  mesh(new T.CylinderGeometry(.21,.28,.56,16),steel,[0,.4,0]);
  const shoulder=new T.Group();shoulder.position.y=.67;group.add(shoulder);shoulder.rotation.z=flip*.38;
  mesh(new T.SphereGeometry(.23,16,12),orange,[0,0,0],shoulder);
  mesh(new T.BoxGeometry(.23,.83,.26),steel,[0,.43,0],shoulder);
  for(const s of [-1,1])mesh(new T.CylinderGeometry(.034,.034,.79,8),dark,[s*.18,.4,0],shoulder);
  const elbow=new T.Group();elbow.position.y=.86;shoulder.add(elbow);elbow.rotation.z=-flip*1.38;
  mesh(new T.CylinderGeometry(.19,.19,.35,16),orange,[0,0,0],elbow).rotation.x=PI/2;
  mesh(new T.BoxGeometry(.18,.72,.2),steel,[0,.38,0],elbow);
  mesh(new T.BoxGeometry(.024,.46,.025),blue,[.103,.39,.075],elbow);
  const hand=new T.Group();hand.position.y=.81;elbow.add(hand);
  mesh(new T.SphereGeometry(.12,12,8),dark,[0,0,0],hand);
  for(const s of [-1,1]){
    const finger=mesh(new T.BoxGeometry(.044,.23,.07),steel,[s*.11,.16,0],hand);finger.rotation.z=-s*.38;
    mesh(new T.BoxGeometry(.075,.045,.08),orange,[s*.07,.27,0],hand);
  }
  mesh(new T.CylinderGeometry(.035,.035,.13,8),blue,[0,.17,0],hand);
  return t=>{shoulder.rotation.y=Math.sin(t*.28+x)*.14;elbow.rotation.z=-flip*(1.38+.08*Math.sin(t*.4));hand.rotation.y=t*.16;};
}

export function hangar(world,hero,suits){
  const scene=new T.Scene();
  scene.background=new T.Color(0x080f15);
  scene.fog=new T.Fog(0x0c1a24,16,34);
  scene.environment=world.userData.hangarLight||hangarLights();scene.environmentIntensity=.7;
  const metal=new T.MeshStandardMaterial({color:0x28343e,metalness:.8,roughness:.42});
  const black=new T.MeshStandardMaterial({color:0x080f16,metalness:.45,roughness:.53});
  const plate=new T.MeshStandardMaterial({color:0x3c4c57,metalness:.76,roughness:.32});
  const glass=new T.MeshStandardMaterial({color:0x163447,metalness:.6,roughness:.28});
  const cyan=new T.MeshBasicMaterial({color:0x83def1});
  const warm=new T.MeshBasicMaterial({color:0xe4b76b});
  const blueDim=new T.MeshBasicMaterial({color:0x224b62});
  function box(x,y,z,w,h,d,mat=metal){const m=new T.Mesh(new T.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);scene.add(m);m.receiveShadow=true;return m;}
  function drum(y,r,h,mat=metal){const m=new T.Mesh(new T.CylinderGeometry(r,r,h,72),mat);m.position.y=y;scene.add(m);return m;}
  function ring(y,r,t,mat){const m=new T.Mesh(new T.TorusGeometry(r,t,6,96),mat);m.rotation.x=PI/2;m.position.y=y;scene.add(m);return m;}
  box(0,-.37,0,28,.12,24,black);
  for(let x=-12;x<=12;x+=2)box(x,-.301,0,.018,.005,21,plate);
  for(let z=-9;z<=9;z+=2)box(0,-.3,z,26,.004,.018,plate);
  // Raised segmented turntable, circular work light and three access steps.
  drum(-.2,1.72,.23,black);drum(-.077,1.59,.07,metal);drum(-.018,1.23,.057,plate);
  ring(.014,1.18,.013,warm);ring(-.012,1.48,.014,cyan);ring(-.235,1.7,.009,blueDim);
  for(let i=0;i<12;i++){
    const a=i*PI/6;
    const rib=box(Math.sin(a)*1.4,-.013,Math.cos(a)*1.4,.024,.014,.45,black);rib.rotation.y=a;
    const lamp=box(Math.sin(a)*1.59,-.038,Math.cos(a)*1.59,.12,.018,.03,i%3?blueDim:cyan);lamp.rotation.y=a;
  }
  for(let i=0;i<3;i++)box(0,-.27+i*.086,2.03-i*.24,.84,.09,.36,plate);
  for(const s of [-1,1])box(s*.53,-.24,2.03,.025,.026,.56,warm);
  box(0,3.8,-4.8,20,.22,.75,metal);
  box(0,3.67,-4.58,19,.025,.045,cyan);
  box(0,6,-2,28,.3,16,black);
  for(const x of [-5,-2,2,5])box(x,5.6,-.2,.16,.035,7,cyan);
  const bays=[],ray=new T.Raycaster(),pointer=new T.Vector2();
  for(let i=0;i<7;i++){
    const x=(i-3)*1.72,z=-3.48+Math.abs(i-3)*.17;
    const stand=new T.Group();stand.position.set(x,-.25,z);scene.add(stand);
    const back=box(x,1.3,z-.2,1.56,3.18,.24,black);
    box(x,1.3,z-.045,1.32,2.92,.08,glass);
    for(let n=0;n<13;n++)box(x,.03+n*.219,z+.007,1.32,.012,.025,plate);
    for(const s of [-1,1]){
      box(x+s*.76,1.29,z+.11,.11,3.21,.35,metal);
      box(x+s*.66,1.3,z+.285,.025,2.9,.023,cyan);
    }
    box(x,2.84,z+.05,1.6,.12,.51,plate);
    box(x,2.72,z+.27,1.2,.026,.03,cyan);
    box(x,-.21,z+.08,1.53,.16,.79,metal);
    box(x,-.12,z+.44,1.26,.016,.021,cyan);
    // Touch/raycast targets use the entire illuminated cradle.
    back.userData.bay=i;
    bays.push({stand,back,index:-1,model:null});
  }
  const robots=[robot(scene,-2.35,.77,1),robot(scene,2.9,-.35,-1)];
  // Workbench, loose components and a physical diagnostic display.
  box(4.1,.64,.3,1.55,.09,.8,plate);
  for(const x of [3.5,4.7])box(x,.15,.3,.09,1.1,.62,metal);
  box(4.1,.69,.3,1.4,.015,.67,black);
  for(let i=0;i<5;i++)box(3.7+i*.19,.76,.3,.13,.1,.2,i%2?plate:metal);
  const monitor=box(4.1,1.16,.04,1.1,.62,.048,blueDim);monitor.rotation.x=-.15;
  const screen=document.createElement('canvas');screen.width=512;screen.height=256;
  const c=screen.getContext('2d');c.fillStyle='#081d2a';c.fillRect(0,0,512,256);
  c.strokeStyle='#5dd3e1';c.lineWidth=2;c.strokeRect(12,12,488,232);c.font='20px monospace';c.fillStyle='#8de4f1';c.fillText('ARMOR DIAGNOSTICS',30,48);
  for(let i=0;i<6;i++){c.fillStyle='#215c72';c.fillRect(30,75+i*23,450,8);c.fillStyle='#7bd9e9';c.fillRect(30,75+i*23,140+i*45,8);}
  const texture=new T.CanvasTexture(screen);texture.colorSpace=T.SRGBColorSpace;
  monitor.material=new T.MeshBasicMaterial({map:texture});
  const key=new T.DirectionalLight(0xffeee2,3.9);key.position.set(-3,4,4);scene.add(key);
  const rim=new T.DirectionalLight(0x8ad9ff,3.7);rim.position.set(3,3,-3);scene.add(rim);
  scene.add(new T.HemisphereLight(0xbbdef3,0x29313d,1.2));
  const light=new T.PointLight(0x6be2ff,6,10);light.position.set(-3.5,2.7,-1);scene.add(light);
  const amber=new T.PointLight(0xffb45d,4,8);amber.position.set(2,2,2);scene.add(amber);
  let chosen=0,expanded=false,generation=0;
  function select(index){
    chosen=index;
    const token=++generation;
    // Keep the backdrop useful while streaming only nearby selections.
    bays.forEach(async(b,i)=>{
      const n=(index+i+1)%armorCatalog.length;
      if(b.index===n)return;
      try{
        const model=await makeArmorStatue(n);
        if(token!==generation)return;
        b.model?.removeFromParent();b.model=model;b.index=n;
        model.rotation.y=PI;model.scale.setScalar(.94);b.stand.add(model);
      }catch{ /* Main selector shows recoverable failures; an empty bay stays lit. */ }
    });
  }
  select(0);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {scene,select,update(camera,time,close){
    const ratio=innerWidth/innerHeight,compact=innerHeight<560;
    camera.clearViewOffset();camera.fov=compact?43:39;
    camera.aspect=ratio;
    camera.position.set(.15,compact?1.95:2.05,compact?7.25:7.4-close*2.5);
    camera.lookAt(.15,compact?1.0:1.02,0);
    if(ratio>1.65)camera.setViewOffset(innerWidth,innerHeight,-innerWidth*.015,-innerHeight*.015,innerWidth,innerHeight);
    camera.updateProjectionMatrix();
    for(const update of robots)update(reduced?0:time);
  },pick(x,y,camera){
    pointer.set(x/innerWidth*2-1,1-y/innerHeight*2);ray.setFromCamera(pointer,camera);
    const hit=ray.intersectObjects(bays.map(b=>b.back))[0];
    return hit?bays[hit.object.userData.bay].index:-1;
  },screen(){return {x:innerWidth*.5,y:innerHeight*.5};},
  overview(on){expanded=!!on;},get isOverview(){return expanded;},get visibleCount(){return 8;}};
}
