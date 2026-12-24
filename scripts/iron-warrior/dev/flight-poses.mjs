// Flies the real game with real keys and draws one contact sheet per suit: a row per flight state, seen as the player
// sees it and from behind, the left side and the front at close range. Needs a debug build.
//   node scripts/iron-warrior/dev/play.mjs scripts/iron-warrior/dev/flight-poses.mjs outDir 960x540
// SUITS=3,10   STATES=cruise,brake@.4 (seconds of the last part)   VIEWS=game,back,left,front (also right, top, headside, headback, headfront)   TILE=300   NAME=before   KEYS=1 prints the joint angles
import fs from 'node:fs';import path from 'node:path';
const page=`(()=>{
  const P=window.pilot,{keys,pos,vel}=P,cam=P.view.camera,V=()=>vel.length();
  const draw=P.view.render;let show=false,args;
  P.view.render=(...a)=>{args=a;if(show)draw(...a);};
  const key=(k,down=true)=>dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code:k,key:k,bubbles:true}));
  const mouse=(b,down)=>(down?document.getElementById('game'):window).dispatchEvent(new MouseEvent(down?'mousedown':'mouseup',{button:b,bubbles:true}));
  const run=(sec,f)=>{for(let i=0,n=Math.round(sec*60);i<n;i++){f?.(i/60);P.step(1/60);}};
  const hold=(ks,sec,f)=>{for(const k of ks)if(!keys.has(k))key(k);run(sec,f);};
  const free=()=>{for(const k of [...keys])key(k,false);};
  // Every state ends with its keys still held, on the frame that is drawn.
  const S={
    hover(s=2.2){run(s)},
    slow(s=.35){hold(['KeyW'],.22);free();run(s)},
    start(s=.4){hold(['KeyW'],s)},
    cruise(s=2.6){hold(['KeyW'],s)},
    boost(s=1.6){hold(['KeyW'],.8);hold(['ShiftLeft'],s)},
    left(s=.8){hold(['KeyW'],1.6);run(s,t=>P.look(t*1.3,0))},
    right(s=.8){hold(['KeyW'],1.6);run(s,t=>P.look(-t*1.3,0))},
    boostleft(s=.8){hold(['KeyW','ShiftLeft'],1.6);run(s,t=>P.look(t*1.1,0))},
    level(s=.2){hold(['KeyW'],1.6);run(.8,t=>P.look(t*1.3,0));run(s)},
    climb(s=1.8){P.look(0,.8);hold(['KeyW'],s)},
    rise(s=1.2){hold(['Space'],s)},
    dive(s=1.6){P.look(0,-.8);hold(['KeyW'],s)},
    sink(s=1.2){hold(['KeyC'],s)},
    brake(s=.3){hold(['KeyW'],1.8);free();run(s)},
    halt(s=.55){hold(['KeyW','ShiftLeft'],1.8);free();run(s)},
    strafel(s=1.2){hold(['KeyA'],s)},
    strafer(s=1.2){hold(['KeyD'],s)},
    diag(s=1.6){hold(['KeyW','KeyD'],s)},
    back(s=1.2){hold(['KeyS'],s)},
    fire(s=.5){hold(['KeyW'],1.6);mouse(0,true);run(s)},
    beam(s=.6){hold(['KeyW'],1.6);mouse(2,true);run(s)},
    launch(s=.3){P.play();run(.5);hold(['KeyW','ShiftLeft'],.5);run(s)},
    after(s=.2){hold(['KeyW'],1.6);mouse(0,true);run(.5);mouse(0,false);run(s)},
  };
  const deg=x=>Math.round(x*57.3);
  window.poses={names:Object.keys(S).filter(n=>!['level','after','launch'].includes(n)),
    begin(states,views,tile){
      const c=this.sheet=document.createElement('canvas');c.width=views.length*tile+66;c.height=states.length*tile;
      this.x=c.getContext('2d');this.x.fillStyle='#fff';this.x.fillRect(0,0,c.width,c.height);this.views=views;this.tile=tile;this.row=0;},
    shoot(name){
      const {x,views,tile}=this,cv=P.view.renderer.domElement,y=this.row++*tile,o=P.hero.root,H=cv.height;
      free();mouse(0,false);mouse(2,false);P.reset();free();pos.set(0,170,330);vel.set(0,0,0);P.setFly(true);P.look(0,0);run(.7);
      const [id,sec]=name.split('@');S[id](sec?+sec:undefined);show=true;P.step(1/60);
      const eye=cam.position.clone(),turn=cam.quaternion.clone(),fov=cam.fov,yaw=o.rotation.y,at=n=>n.getWorldPosition(eye.clone()),whole=P.hero.feet.reduce((q,f)=>q.addScaledVector(at(f),.5),at(P.hero.head)).multiplyScalar(.5);
      views.forEach((v,i)=>{
        let sx=(cv.width-H)/2,sy=0,s=H;
        if(v==='game'){const q=whole.clone().project(cam);s=H*Math.min(1,1.35/(whole.distanceTo(eye)*Math.tan(fov*Math.PI/360)));sx=(q.x*.5+.5)*cv.width-s/2;sy=(.5-q.y*.5)*H-s*.5;}
        else{
          const [a,up,near]={back:[0,.35],left:[Math.PI/2,.05],right:[-Math.PI/2,.05],front:[Math.PI,.1],top:[0,1.5],headside:[Math.PI/2,.1,1],headback:[.5,.5,1],headfront:[Math.PI-.6,-.1,1]}[v],size=P.hero.dress?.size||1,d=(near?2.1:6.8)*size,mid=near?at(P.hero.head):whole;
          cam.position.set(mid.x+Math.sin(yaw-a)*Math.cos(up)*d,mid.y+Math.sin(up)*d,mid.z+Math.cos(yaw-a)*Math.cos(up)*d);
          cam.fov=25;cam.updateProjectionMatrix();cam.lookAt(mid);cam.updateMatrixWorld(true);draw(args[0],pos,0,0,vel);
        }
        x.drawImage(cv,sx,sy,s,s,66+i*tile,y,tile-2,tile-2);
      });
      cam.position.copy(eye);cam.quaternion.copy(turn);cam.fov=fov;cam.updateProjectionMatrix();show=false;
      x.fillStyle='#111';x.font='600 13px sans-serif';x.fillText(name,4,y+18);x.fillText(V().toFixed(0)+' m/s',4,y+36);
      const j=n=>[n.rotation.x,n.rotation.y,n.rotation.z].map(deg).join(',');
      return name.padEnd(9)+V().toFixed(1).padStart(6)+'  pivot '+j(P.hero.pivot)+'  spine '+j(P.hero.spine)+'  head '+j(P.hero.head)+P.hero.limbs.map(l=>'  | '+(l.s<0?'L':'R')+' arm '+j(l.arm)+' elbow '+deg(l.elbow.rotation.x)+' thigh '+j(l.thigh)+' knee '+deg(l.knee.rotation.x)).join('');
    },
    done(){const d=this.sheet.toDataURL('image/jpeg',.88);return d.slice(d.indexOf(',')+1);}};
})()`;
export default async({c,p,suit})=>{
  const env=process.env,out=process.argv.slice(2).filter(a=>!a.startsWith('--'))[1];fs.mkdirSync(out,{recursive:true});
  let ready=false;
  for(const i of (env.SUITS||'3').split(',').map(Number)){
    await p('(P.menu(),1)');await suit(i);await p('(P.play(),1)');
    if(!ready){await c.ev(page);ready=true;await c.ev('(async()=>{for(let i=0;i<60;i++){window.pilot.step(1/60);await new Promise(f=>setTimeout(f,15))}return 1})()');}
    const states=env.STATES?env.STATES.split(','):await c.ev('poses.names');
    await c.ev(`poses.begin(${JSON.stringify(states)},${JSON.stringify((env.VIEWS||'game,back,left,front').split(','))},${+env.TILE||300})`);
    for(const s of states){const line=await c.ev(`poses.shoot('${s}')`);if(env.KEYS)console.log(line);}
    const file=path.join(out,(env.NAME?env.NAME+'-':'')+String(i).padStart(2,'0')+'.jpg');
    fs.writeFileSync(file,Buffer.from(await c.ev('poses.done()'),'base64'));console.log(file);
  }
};
