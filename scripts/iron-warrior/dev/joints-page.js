// Browser side of joints.mjs: one body region of every suit as supplied, as fitted (the standing display copy) and as worn in the armory.
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createHero,loadArmor} from 'AEGIS/iron-hero.js';
import {createHero as createPilot} from 'AEGIS/hero.js';
import {fitArmor,pilotFrame} from 'AEGIS/iron-rig.js';
import {armorCatalog} from 'AEGIS/iron-suits.js';
import {uploadsTo} from 'AEGIS/upload.js';
const W=240,H=250;
// region: joint slot to look at, height of the frame in metres, lift of its centre
const REGION={head:[2,.62,.07],body:[1,2.3,-.1],shoulder:[9,.6,-.05],hand:[11,.42,-.08],hips:[0,.7,-.05],feet:[14,.5,0]};
window.joints=async(list,region)=>{
  const [slot,tall,lift]=REGION[region],raw=!new URLSearchParams(location.search).has('noraw');
  const cv=document.createElement('canvas');document.body.innerHTML='';document.body.style.margin=0;document.body.append(cv);
  const r=new T.WebGLRenderer({canvas:cv,antialias:true,preserveDrawingBuffer:true});uploadsTo(r);r.setSize(8*W,list.length*H);r.setScissorTest(true);r.toneMapping=T.ACESFilmicToneMapping;
  const {RoomEnvironment}=await import('three/addons/environments/RoomEnvironment.js'),env=new T.PMREMGenerator(r).fromScene(new RoomEnvironment(),.04).texture;
  const world=()=>{const s=new T.Scene();s.background=new T.Color(0x7d8794);s.environment=env;s.add(new T.HemisphereLight(0xffffff,0x667788,2));const d=new T.DirectionalLight(0xffffff,3);d.position.set(-2,4,-5);s.add(d);return s;};
  const pilot=createPilot(new T.Scene());pilot.update(0,{suit:0,time:0,showcase:true,statue:true,fly:0});
  const frame=pilotFrame(pilot);frame.read();const neutral={rotation:frame.rotation.map(q=>q.clone()),position:frame.position.map(p=>p.clone())};
  const stage=world(),hero=await createHero(stage);stage.add(hero.root);
  const loader=new GLTFLoader(),cam=new T.PerspectiveCamera(20,W/H,.05,50);
  for(let a=0;a<list.length;a++){
    const suit=armorCatalog[list[a]];
    const shoot=(scene,at,size,col,turn)=>{const d=tall*size/2/Math.tan(cam.fov*Math.PI/360),c=at.clone();c.y+=lift*size;
      cam.position.set(c.x-Math.sin(turn)*d,c.y+.12*size,c.z-Math.cos(turn)*d);cam.lookAt(c);const X=col*W,Y=(list.length-1-a)*H;r.setViewport(X,Y,W,H);r.setScissor(X,Y,W,H);r.render(scene,cam);};
    const still=fit=>{const s=world();for(const p of fit.parts)s.add(new T.Mesh(p.geometry,p.material));return s;};
    const fit=await loadArmor(list[a]);
    if(raw){const own=await fitArmor(await loader.loadAsync('./suits/'+suit.id+'.glb'),suit,neutral,true),s=still(own);own.parts.forEach((p,i)=>{s.children.filter(o=>o.isMesh)[i].material=fit.parts[i].material;});
      shoot(s,own.joints[slot],own.size,0,.45);shoot(s,own.joints[slot],own.size,1,1.5);}
    const s=still(fit);shoot(s,fit.joints[slot],fit.size,2,.45);shoot(s,fit.joints[slot],fit.size,3,1.5);
    hero.setSuit(list[a]);for(let k=0;k<900&&!(hero.ready&&hero.selected===list[a]);k++)await new Promise(f=>setTimeout(f,40));
    let time=0;const wait=n=>{for(let i=0;i<n;i++){time+=1/30;hero.update(1/30,{time,suit:list[a],showcase:true,inspection:0,fly:0,grounded:true,land:0,assembly:-1});}stage.updateMatrixWorld(true);};
    const at=new T.Vector3(),where=()=>{const g=hero.root.children.find(o=>o.name===suit.title);return at.setFromMatrixPosition(g.children[slot].matrixWorld);};
    wait(60);shoot(stage,where(),fit.size,4,.45);shoot(stage,where(),fit.size,5,1.5);wait(75);shoot(stage,where(),fit.size,6,-.5);wait(75);shoot(stage,where(),fit.size,7,.1);
  }
  return list.length;
};
window.loaded=1;
