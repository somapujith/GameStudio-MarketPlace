// Browser side of hands.mjs: every suit's hands in the pilot's hand frame (fingers down, palm toward the viewer).
import * as T from 'three';
import {createHero,loadArmor} from 'AEGIS/iron-hero.js';
import {createHero as createPilot} from 'AEGIS/hero.js';
import {pilotFrame} from 'AEGIS/iron-rig.js';
import {armorCatalog} from 'AEGIS/iron-suits.js';
import {uploadsTo} from 'AEGIS/upload.js';
const W=260,H=300;
window.hands=async(list,side=1)=>{
  const views=[[0,0,-1],[1,0,0],[-1,0,0],[0,-1,0]];
  const cv=document.createElement('canvas');document.body.innerHTML='';document.body.style.margin=0;document.body.append(cv);
  const r=new T.WebGLRenderer({canvas:cv,antialias:true,preserveDrawingBuffer:true});uploadsTo(r);r.setSize(views.length*W,list.length*H);r.setScissorTest(true);


  const pilot=createPilot(new T.Scene());pilot.update(0,{suit:0,time:0,showcase:true,statue:true,fly:0});
  const frame=pilotFrame(pilot);frame.read();
  await createHero(new T.Scene());
  const report=[];
  for(let a=0;a<list.length;a++){
    const fit=await loadArmor(list[a]),w=5+side*6,scene=new T.Scene();scene.background=new T.Color(0x7d8794);
    scene.add(new T.HemisphereLight(0xffffff,0x8899aa,3));const d=new T.DirectionalLight(0xffffff,3);scene.add(d);
    const group=new T.Group(),back=frame.rotation[w].clone().invert();group.quaternion.copy(back);group.position.copy(fit.joints[w]).negate().applyQuaternion(back);
    const local=p=>p.clone().sub(fit.joints[w]).applyQuaternion(back).toArray().map(n=>Math.round(n*1000));
    const own=new Set([w]);fit.digits.forEach((g,i)=>{if(g.wrist===w)own.add(15+i);});
    let count=0;const box=new T.Box3(),v=new T.Vector3();
    for(const part of fit.parts){
      const at=part.geometry.attributes,ix=part.geometry.index.array,keep=[];
      for(let i=0;i<ix.length;i+=3)if(own.has(at.skinIndex.getX(ix[i]))||at.skinIndex.getX(ix[i])===w-1&&at.skinWeight.getX(ix[i])<.99)keep.push(ix[i],ix[i+1],ix[i+2]);
      for(const i of keep)if(own.has(at.skinIndex.getX(i)))box.expandByPoint(v.fromBufferAttribute(at.position,i).sub(fit.joints[w]).applyQuaternion(back));
      count+=keep.length/3;const g=part.geometry.clone();g.setIndex(keep);const m=part.material.clone();m.metalness=.1;m.roughness=.8;m.side=2;group.add(new T.Mesh(g,m));
    }
    scene.add(group);
    for(const g of fit.digits)if(g.wrist===w){const b=new T.Mesh(new T.SphereGeometry(.0035*fit.size),new T.MeshBasicMaterial({color:g.thumb?0x00ff00:[0x00ffff,0xffff00,0xff00ff][g.level],depthTest:false}));b.position.copy(g.rest).sub(fit.joints[w]).applyQuaternion(back);b.renderOrder=9;scene.add(b);}
    const o=new T.Mesh(new T.SphereGeometry(.004*fit.size),new T.MeshBasicMaterial({color:0xffffff,depthTest:false}));o.renderOrder=9;scene.add(o);
    const k=.17*fit.size,cam=new T.OrthographicCamera(-k*W/H,k*W/H,k,-k,.01,10);
    views.forEach((n,c)=>{cam.up.set(0,n[1]?0:1,n[1]?1:0);cam.position.set(n[0]*2,n[1]*2-.09*fit.size,n[2]*2);cam.lookAt(0,-.09*fit.size,0);d.position.copy(cam.position);
      const X=c*W,Y=(list.length-1-a)*H;r.setViewport(X,Y,W,H);r.setScissor(X,Y,W,H);r.render(scene,cam);});
    report.push(armorCatalog[list[a]].id+' size '+fit.size.toFixed(2)+' tris '+count+' box '+[...box.min.toArray(),...box.max.toArray()].map(n=>Math.round(n*1000))+
      ' | '+fit.digits.filter(g=>g.wrist===w).map(g=>(g.thumb?'T':'')+g.level+':'+local(g.rest)).join(' '));
  }
  return report;
};
window.loaded=1;
