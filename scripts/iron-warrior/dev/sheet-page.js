// Browser side of sheet.mjs: poses every suit exactly as the game does and draws them on one contact sheet.
import * as T from 'three';
import {createHero} from 'AEGIS/iron-hero.js';
import {armorCatalog} from 'AEGIS/iron-suits.js';
import {uploadsTo} from 'AEGIS/upload.js';
const W=230,H=300;
window.sheet=async(list,opt={})=>{
  const poses=opt.poses||['rest','hover','cruise','fire','beam','run'];
  const views=opt.views||[Math.PI*.12];
  const cols=poses.length*views.length,rows=list.length;
  const cv=document.createElement('canvas');document.body.innerHTML='';document.body.style.margin=0;document.body.append(cv);
  const r=new T.WebGLRenderer({canvas:cv,antialias:true,preserveDrawingBuffer:true});
  uploadsTo(r);r.setSize(cols*W,rows*H);r.setScissorTest(true);r.toneMapping=T.ACESFilmicToneMapping;
  const scene=new T.Scene();scene.background=new T.Color(0x7d8794);
  scene.add(new T.HemisphereLight(0xffffff,0x667788,3));const d=new T.DirectionalLight(0xffffff,4);d.position.set(2,4,5);scene.add(d);const d2=d.clone();d2.position.set(-2,3,-5);scene.add(d2);
  const {RoomEnvironment}=await import('three/addons/environments/RoomEnvironment.js');scene.environment=new T.PMREMGenerator(r).fromScene(new RoomEnvironment(),.04).texture;scene.environmentIntensity=.6;
  const hero=await createHero(scene);scene.add(hero.root);hero.root.traverse(o=>o.frustumCulled=false);
  const cam=new T.PerspectiveCamera(26,W/H,.1,50);
  const out=[];
  for(let a=0;a<rows;a++){
    hero.setSuit(list[a]);
    for(let k=0;k<600&&!(hero.ready&&hero.selected===list[a]);k++)await new Promise(f=>setTimeout(f,50));
    for(let b=0;b<poses.length;b++){
      const p=poses[b];let time=0;
      hero.root.position.set(0,0,0);hero.root.rotation.set(0,0,0);
      hero.update(0,{suit:list[a],time:0,showcase:true,statue:true,fly:0});
      if(p!=='rest')for(let i=0;i<90;i++){
        time+=1/60;const s={time,suit:list[a],action:'idle',phase:0,speed:0,fly:1,grounded:false,vy:0,vertical:0,boost:0,aim:0,fire:0,pitch:0,pathPitch:0,pathYaw:0,sightPitch:0,hand:0};
        if(p==='cruise')Object.assign(s,{speed:60,boost:.6});
        if(p==='fire')Object.assign(s,{aim:1,fire:.5,action:'pulse',phase:.4});
        if(p==='beam')Object.assign(s,{aim:1,fire:1,action:'beam',phase:.5});
        if(p==='run'){Object.assign(s,{fly:0,grounded:true,run:1,sprint:0,speed:6,pathPitch:undefined,pathYaw:undefined});hero.root.position.z-=6/60;}
        if(p==='stand')Object.assign(s,{fly:0,grounded:true,pathPitch:undefined,pathYaw:undefined});
        hero.update(1/60,s);
      }
      scene.updateMatrixWorld(true);
      const o=hero.root.position;
      for(let c=0;c<views.length;c++){
        const y=views[c];const far=opt.far||(armorCatalog[list[a]].height?7:5.6);cam.position.set(o.x+Math.sin(y)*far,o.y+1.75,o.z+Math.cos(y)*far);cam.lookAt(o.x,o.y+1,o.z);
        const X=(b*views.length+c)*W,Y=(rows-1-a)*H;r.setViewport(X,Y,W,H);r.setScissor(X,Y,W,H);r.render(scene,cam);
      }
    }
    out.push(armorCatalog[list[a]].id);
  }
  return out;
};
window.loaded=1;
