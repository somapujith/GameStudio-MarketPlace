import * as T from 'three'
import {site} from './runway.js'
import {COUNT,makeArms} from './arms36.js'
import {HELMET,CHEST,BACK,HIPS,SHOULDER,GAUNTLET,THIGH,BOOT} from './strip36.js'

// Coming home. The pilot sets down on the landing pad and walks to the penthouse without stopping, while eight robot
// arms rise out of the deck, keep pace with him and take the armor off plate by plate. At the door he is just a man.
// Everything runs along the pad's centre line: x is constant and he walks towards +z.
const X=site.x,Y=155.98,PAD=110.8,DOOR=138.5,END=141.2,PACE=2.02,RAIL=1.95,DEEP=-2.75
const FIRST=1.3,EVERY=.8
// Plate, side of the walkway the arm comes from (+1 is +x), where the hand meets the plate and how far ahead the carriage stands.
const PLAN=[[GAUNTLET+1,-1,[-1,.12,.2],.35],[GAUNTLET,1,[1,.12,.2],.35],[SHOULDER+1,-1,[-1,.35,0],-.3],[SHOULDER,1,[1,.35,0],-.3],
  [HELMET,-1,[-.6,.72,-.35],-.5],[CHEST,1,[.6,.08,.8],1.05],[BACK,-1,[-.6,.12,-.8],-1.05],[HIPS,1,[1,.05,-.2],-.2],
  [THIGH+1,-1,[-1,.05,.1],.3],[THIGH,1,[1,.05,.1],.3],[BOOT+1,-1,[-1,.12,0],0],[BOOT,1,[1,.12,0],0]]
  .map(([plate,side,dir,ahead],i)=>({plate,side,dir:new T.Vector3(...dir).normalize(),ahead,at:FIRST+i*EVERY}))
// What shows of the man once a plate is off. The helmet also bares his neck.
const BARES={[HELMET]:[HELMET,CHEST,BACK],[CHEST]:[HIPS]}
const SLOTS=[1.2,.4,-.4,-1.2],LAST=PLAN.at(-1).at
const {min,max,sin,PI,hypot}=Math,clamp=(v,a=0,b=1)=>min(b,max(a,v)),ease=(v,a,b)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t)}

export function createDock(scene,{hero,fx,sound,kit,notify,done}){
  const arms=makeArms(scene)
  // Give every job to the nearest arm that is free again by then.
  const crew=Array.from({length:COUNT},(_,i)=>({side:i%2?1:-1,slot:SLOTS[i>>1],jobs:[],foot:new T.Vector3(),tip:new T.Vector3(),aim:new T.Vector3(),turn:i*1.7}))
  for(const job of PLAN){
    const free=crew.filter(a=>a.side===job.side&&!(a.jobs.at(-1)?.at>job.at-3.5)).sort((a,b)=>Math.abs(a.slot-job.ahead)-Math.abs(b.slot-job.ahead))
    free[0].jobs.push(job)
  }
  // --- fixed parts: the two rails and the sliding doors
  const steel=arms.materials[0],fixed=new T.Group();fixed.name='Landing pad rails'
  const slab=(w,h,d,x,y,z,c,m=steel)=>{const g=new T.BoxGeometry(w,h,d),n=g.attributes.position.count,a=new Float32Array(n*4);for(let i=0;i<n;i++)a.set(c,i*4);g.setAttribute('color',new T.BufferAttribute(a,4));const o=new T.Mesh(g,m);o.position.set(x,y,z);o.receiveShadow=true;fixed.add(o);return o}
  const line=new T.MeshBasicMaterial({color:0x5fb8ff}),from=107.2,to=137.2,long=to-from,mid=(from+to)/2
  for(const s of [-1,1]){
    slab(.13,.1,long,X+s*(RAIL-.31),Y+.01,mid,[.30,.32,.34,.36]);slab(.13,.1,long,X+s*(RAIL+.31),Y+.01,mid,[.30,.32,.34,.36])
    slab(.5,.02,long,X+s*RAIL,Y+.002,mid,[.004,.004,.005,.95]);for(const e of [from,to])slab(.75,.1,.12,X+s*RAIL,Y+.01,e,[.30,.32,.34,.36])
    slab(.022,.012,long-.2,X+s*(RAIL-.31),Y+.063,mid,[1,1,1,1],line)
  }
  const pane=new T.MeshStandardMaterial({color:0x9fc4d6,metalness:.2,roughness:.05,transparent:true,opacity:.24,depthWrite:false}),leaves=[]
  for(const s of [-1,1]){
    const leaf=new T.Group(),glass=new T.Mesh(new T.BoxGeometry(1.2,3.36,.03),pane);leaf.add(glass)
    const old=fixed.children.length;slab(.05,3.4,.06,s*.6,0,0,[.35,.37,.39,.32]);slab(.05,3.4,.06,-s*.6,0,0,[.35,.37,.39,.32]);slab(1.2,.07,.06,0,1.67,0,[.35,.37,.39,.32]);slab(1.2,.09,.06,0,-1.66,0,[.35,.37,.39,.32]);slab(.03,.9,.1,-s*.5,-.4,0,[.5,.4,.25,.3])
    for(const o of fixed.children.slice(old))leaf.add(o)
    leaf.userData.s=s;leaf.position.set(X+s*.61,Y+1.69,DOOR-.12);leaves.push(leaf);fixed.add(leaf)
  }
  scene.add(fixed)
  let doors=0
  // --- sparks from the tools
  const N=90,bits=new Float32Array(N*6),heat=new Float32Array(N*6),drops=Array.from({length:N},()=>({p:new T.Vector3(),v:new T.Vector3(),t:9})),web=new T.BufferGeometry()
  web.setAttribute('position',new T.BufferAttribute(bits,3));web.setAttribute('color',new T.BufferAttribute(heat,3))
  const sparks=new T.LineSegments(web,new T.LineBasicMaterial({vertexColors:true,transparent:true,blending:T.AdditiveBlending,depthWrite:false}));sparks.frustumCulled=false;sparks.visible=false;scene.add(sparks)
  let nextDrop=0
  function spray(at,dir,n){for(let i=0;i<n;i++){const d=drops[nextDrop++%N];d.p.copy(at);d.v.copy(dir).multiplyScalar(1+Math.random()*2.4);d.v.x+=(Math.random()-.5)*3.4;d.v.y+=(Math.random()-.2)*3;d.v.z+=(Math.random()-.5)*3.4;d.t=-Math.random()*.05;d.life=.22+Math.random()*.4}}
  function drawSparks(dt){
    let any=false
    drops.forEach((d,i)=>{
      d.t+=dt;const on=d.t<(d.life||0),k=on?(1-d.t/d.life):0
      if(on){any=true;d.v.y-=9.8*dt;d.p.addScaledVector(d.v,dt);if(d.p.y<Y+.03){d.p.y=Y+.03;d.v.y*=-.35}}
      d.p.toArray(bits,i*6);tmp.copy(d.p).addScaledVector(d.v,-.018).toArray(bits,i*6+3)
      heat[i*6]=5*k;heat[i*6+1]=2.9*k*k;heat[i*6+2]=1.1*k*k*k
    })
    sparks.visible=any
    if(any)web.attributes.position.needsUpdate=web.attributes.color.needsUpdate=true
  }

  // --- the screen: two bars, one line of keys and a fade
  const ui=document.createElement('div');ui.id='dock36';ui.hidden=true
  ui.innerHTML='<i></i><i></i><p><button type="button" data-do="stay"><kbd>Space</kbd>Keep the suit on</button><button type="button" data-do="skip"><kbd>Enter</kbd>Skip</button></p><b></b>'
  document.body.append(ui)
  const veil=ui.querySelector('b')
  ui.addEventListener('click',e=>{const act=e.target.closest('button')?.dataset.do;if(act==='stay')stay();if(act==='skip')skip()})

  const tmp=new T.Vector3(),tip=new T.Vector3(),aim=new T.Vector3(),touchPoint=new T.Vector3(),idle=new T.Vector3(),matrix=new T.Matrix4(),tilt=new T.Quaternion(),ONE=new T.Vector3(1,1,1)
  const body={yaw:0,flying:true,landed:false,landing:0,brake:0}
  let mode='idle',t=0,clock=0,armed=false,told=false,fade=0,speed=0,lastShot=-1,z=PAD,goal=1,gone=0
  const from3=new T.Vector3(),push=new T.Vector3()
  let yaw0=0,yaw1=0
  const busy=()=>mode==='descend'||mode==='walk'

  function begin(pos,vel,yaw){
    mode='descend';t=0;fade=0;lastShot=-1;speed=0;armed=false
    from3.copy(pos);push.copy(vel).clampLength(0,16)
    goal=clamp(pos.distanceTo(tmp.set(X,Y,PAD))/6.5,.7,2.5)
    yaw0=yaw;yaw1=PI+2*PI*Math.round((yaw-PI)/(2*PI))
    ui.hidden=false;document.body.classList.add('docking36');sound.latch(0)
  }
  function close(){
    if(!busy())return
    hero.dress.end();mode='leave';clock=0
    ui.hidden=true;document.body.classList.remove('docking36')
    for(const a of crew)for(const j of a.jobs)j.piece=null
  }
  /** The player wants to fly on: every plate snaps back. */
  function stay(){if(!busy())return;const off=gone>0;close();if(off){sound.latch(9);fx.flash(tmp.set(X,Y+1.2,z),kit().color,3.2,.16)}notify('Suit locked',1.1)}
  function skip(){if(mode==='walk'||mode==='descend'){t=max(t,.01);fade=max(fade,.35);finishing=true}}
  let finishing=false
  function finish(){close();mode='idle';arms.group.visible=false;finishing=false;veil.style.opacity=0;done()}
  function reset(){if(busy())close();mode='idle';arms.group.visible=false;finishing=false;armed=false;told=false;veil.style.opacity=0}

  /** Called every frame while the player is in charge. Starts the sequence when he comes down on the pad. */
  function watch({pos,vel,flying,landed,free,yaw,climb}){
    const dx=pos.x-X,dz=pos.z-PAD,flat=hypot(dx,dz),up=pos.y-Y
    doors+=(+(hypot(dx,pos.z-DOOR)<4.5&&Math.abs(up)<4)-doors)*.12;slide()
    if(flat>150&&told)told=false
    if(!free)return false
    if(flat<260)hero.dress.prepare()
    if(flat>26||up>34)armed=true
    if(armed&&!told&&flat<120&&up>-30&&up<120&&hero.dress.ready){told=true;notify('Home pad   /   Land on it to take the suit off',2.6)}
    if(!armed||!hero.dress.ready||flat>10.5)return false
    // Either the boots are down, or he is over the pad and sinking slowly enough to be taken in.
    const down=!flying&&landed&&Math.abs(up)<.35,sinking=flying&&up>0&&up<13&&vel.y<1&&climb<=0&&hypot(vel.x,vel.z)<13&&(vel.y<-1.2||hypot(vel.x,vel.z)<5)
    if(!down&&!sinking)return false
    begin(pos,vel,yaw);return true
  }
  /** Loads the man and puts him on the GPU once while the armory is up, so that nothing stalls on the pad. */
  async function rehearse(warm){
    await hero.dress.meet()
    if(!hero.dress.figure)return
    const bones=new T.Skeleton([new T.Bone()]),stage=new T.Group()
    for(const {geometry,material} of hero.dress.figure.parts){const m=new T.SkinnedMesh(geometry,material);m.bind(bones,new T.Matrix4());m.castShadow=m.receiveShadow=true;m.frustumCulled=false;m.boundingSphere=geometry.boundingSphere;stage.add(m)}
    await warm([stage]);bones.dispose()
  }
  function slide(){for(const leaf of leaves)leaf.position.x=X+leaf.userData.s*(.61+1.08*doors)}

  /** Moves the pilot. Returns the state the pose needs. */
  function move(dt,pos,vel){
    t+=dt
    if(mode==='descend'){
      const k=min(1,t/goal),a=k*k*k,b=k*k,h1=2*a-3*b+1,h2=a-2*b+k,h3=-2*a+3*b,h4=a-b
      const lx=pos.x,ly=pos.y,lz=pos.z
      pos.set(h1*from3.x+h2*goal*push.x+h3*X,max(Y,h1*from3.y+h2*goal*push.y+h3*Y+h4*goal*-1.1),h1*from3.z+h2*goal*push.z+h3*PAD)
      vel.set(pos.x-lx,pos.y-ly,pos.z-lz).divideScalar(max(dt,1e-4))
      body.yaw=yaw0+(yaw1-yaw0)*ease(k,.05,.85);body.flying=true;body.landed=false;body.landing=0
      if(k>=1){
        mode='walk';t=0;z=PAD;gone=0;pos.set(X,Y,PAD);vel.set(0,0,0);body.yaw=yaw1;body.flying=false;body.landed=true;body.landing=.62
        fx.wash(pos,kit().color,.55,true);sound.impact();begun=false;clock=0
        for(const a of crew){a.done=0;for(const j of a.jobs){j.piece=null;j.off=false;j.hit=false}}
      }
      return body
    }
    body.landing*=Math.exp(-5*dt)
    speed+=(PACE*ease(t,.42,1.15)*(finishing?1:1)-speed)*(1-Math.exp(-dt*9))
    z=min(END+.5,z+speed*dt);pos.set(X,Y,z);vel.set(0,0,speed)
    body.flying=false;body.landed=true
    return body
  }
  let begun=false
  // Where a hand has to be at time `s` for its job, and what it does to the plate.
  function work(arm,job,s){
    const d=s-job.at,suit=hero.dress.plates
    if(!job.off&&suit){
      suit.middle(job.plate,touchPoint).addScaledVector(job.dir,suit.reach(job.plate,job.dir)*.86)
      touchPoint.z=clamp(touchPoint.z,z-1.2,z+1.2)
    }
    if(d<.24){
      const w=ease(d,-.72,-.04);tip.lerpVectors(idle,touchPoint,w).addScaledVector(job.dir,.16*(1-ease(d,-.2,0))*w)
      aim.lerp(tmp.copy(job.dir).negate(),w).normalize()
      if(d>0&&!job.hit){job.hit=true;sound.latch(1+job.plate%8);spray(touchPoint,job.dir,14);fx.flash(touchPoint,0xffc27a,1.3,.07)}
      if(d>.05&&Math.random()<.35)spray(touchPoint,job.dir,1)
      if(d>.17&&!job.off)release(job)
      return {open:d<-.02?.8:.8-.62*clamp(d/.08),spin:2.6*clamp(d/.24),light:d>-.1?1:.35}
    }
    if(!job.off)release(job)
    // Pull clear, swing round to the rail, go under with the plate.
    const pull=ease(d,.24,.72),stow=ease(d,.62,1.3)
    tip.copy(job.grip).addScaledVector(job.dir,.46*pull);tip.z+=z-job.z;tip.y+=.1*pull
    tip.lerp(tmp.set(X+arm.side*(RAIL-.3),Y+.98,arm.foot.z+.42*Math.sign(job.ahead||1)),stow);tip.y+=min(0,arm.foot.y-Y)
    aim.copy(job.dir).negate().lerp(tmp.set(-arm.side*.35,-.75,.2*Math.sign(job.ahead||1)),stow).normalize()
    if(job.piece){
      tilt.setFromUnitVectors(tmp.copy(job.dir).negate(),aim)
      matrix.compose(tip,tilt,ONE).multiply(shift.makeTranslation(-job.grip.x,-job.grip.y,-job.grip.z));job.piece.carry(matrix)
      if(d>1.95){job.piece.drop();job.piece=null}
    }
    return {open:d>1.95?.8:.18,spin:2.6,light:.5}
  }
  const shift=new T.Matrix4()
  function release(job){
    job.off=true;gone++;job.grip=touchPoint.clone();job.z=z
    job.piece=hero.dress.plates.take(job.plate,scene)
    for(const k of [job.plate,...BARES[job.plate]||[]])hero.dress.man.show(k,true)
    if(job.plate>=BOOT&&gone===PLAN.length)hero.dress.barefoot=true
    sound.latch(job.plate===CHEST||job.plate===HELMET?9:2+job.plate%6)
  }
  /** Arms, doors and sparks. Runs after the pilot has been posed, so the hands meet the moving plates. */
  function draw(dt){
    clock+=dt
    drawSparks(dt)
    if(mode==='idle'||mode==='descend')return
    if(mode==='walk'&&!begun){begun=true;hero.dress.begin();for(let k=0;k<12;k++)hero.dress.man.show(k,false)}
    arms.group.visible=true
    const leaving=mode==='leave',s=t;let any=false
    crew.forEach((arm,i)=>{
      let up=ease(s,.12+i*.045,.85+i*.045)
      const last=arm.jobs.at(-1)
      let job=null
      for(const j of arm.jobs){
        if(s>j.at+1.25)up=1-ease(s,j.at+1.3,j.at+1.95)+(j===last?0:ease(s,j.at+2.1,j.at+2.8))
        if(s>j.at-.75&&s<j.at+2)job=j
      }
      if(!last)up*=1-ease(s,LAST-1.5,LAST-.7)
      if(leaving)up=min(arm.up??1,1-ease(clock,.05,.8))
      else arm.up=up
      const lead=job?clamp(job.ahead,arm.slot-.45,arm.slot+.45):arm.slot
      arm.lead=(arm.lead??arm.slot)+(lead-(arm.lead??arm.slot))*(1-Math.exp(-dt*6))
      arm.foot.set(X+arm.side*RAIL,Y+DEEP*(1-up),clamp(z+arm.lead,from+.4,to-.4))
      if(up>.01)any=true
      // Waiting: folded beside the walkway, the hand following the pilot with a small sway.
      idle.set(X+arm.side*(RAIL-.52),arm.foot.y+1.5+.05*sin(s*1.9+arm.turn),arm.foot.z+.16*sin(s*1.1+arm.turn))
      aim.set(-arm.side,-.12+.08*sin(s*2.3+arm.turn),(z-arm.foot.z)*.35).normalize();tip.copy(idle)
      const act=!leaving&&job&&hero.dress.plates?work(arm,job,s):{open:.45+.2*sin(s*2.7+arm.turn),spin:0,light:.12}
      arms.pose(i,arm.foot,tip,aim,act.open,act.spin,act.light)
    })
    arms.commit()
    if(leaving&&!any&&clock>.9){mode='idle';arms.group.visible=false}
    if(mode==='walk'){
      doors+=(+(z>DOOR-4.6)-doors)*(1-Math.exp(-dt*5));slide()
      line.color.setRGB(.5,1.6,3).multiplyScalar(.8+.35*sin(s*5))
      if(finishing||z>END-1.1)fade=min(1,fade+dt*(finishing?2.6:1.7))
      veil.style.opacity=fade.toFixed(3)
      if(fade>=1)finish()
    }else line.color.set(0x5fb8ff)
    if(mode==='descend'&&finishing){fade=min(1,fade+dt*2.6);veil.style.opacity=fade;if(fade>=1)finish()}
  }
  // Shots: [until, camera offset from the pilot, target offset, lens]. A null z keeps the camera where it is on the deck.
  const SHOTS=[[2.6,[1.05,1.3,3.5],[0,1.22,0],40],[6.15,[-1.25,1.78,2.15],[.12,1.4,0],42],[8.05,[1.35,2.5,-4.7],[0,1.1,2.4],50],[10.9,[1.3,.5,3.3],[0,.95,0],42],[99,[-3.9,2.3,null],[0,1.25,0],44]]
  const eye=new T.Vector3(),look=new T.Vector3()
  function shoot(camera,dt,pos){
    let cut=false,lens
    const wobble=(a,k)=>.012*sin(clock*1.7*k+a)+.007*sin(clock*3.9*k+a*2)
    if(mode==='descend'){
      eye.set(X+4.6,Y+.72,PAD+8.2);look.set(pos.x,pos.y+1.05,pos.z);lens=46
      cut=lastShot!==0;lastShot=0
    }else{
      const i=SHOTS.findIndex(s=>t<s[0]),[,o,g,l]=SHOTS[i]
      cut=lastShot!==i+1;lastShot=i+1;lens=l
      const big=1+(max(1,hero.dress.size||1)-1)*(gone<PLAN.length?1:0)
      eye.set(X+o[0]*big,Y+o[1]*(1+(big-1)*.6),o[2]===null?128.2:z+o[2]*big*(big>1.2?1.12:1));look.set(X+g[0],Y+g[1]*big,z+g[2])
    }
    eye.x+=wobble(0,1);eye.y+=wobble(2,1.2)
    if(cut){camera.position.copy(eye);aimAt.copy(look)}
    else{const k=1-Math.exp(-dt*11);camera.position.lerp(eye,k);aimAt.lerp(look,k)}
    camera.fov=lens;camera.lookAt(aimAt);camera.updateProjectionMatrix();camera.updateMatrixWorld()
  }
  const aimAt=new T.Vector3()
  return {rehearse,watch,move,draw,shoot,stay,skip,reset,get active(){return busy()},get debug(){return {mode,t,z,gone,armed}},arm(){armed=true}}
}
