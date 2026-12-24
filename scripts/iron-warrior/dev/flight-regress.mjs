// Plays the systems that sit on top of flight and prints pass or FAIL for each. Needs a debug build.
//   node scripts/iron-warrior/dev/play.mjs scripts/iron-warrior/dev/flight-regress.mjs outDir      (SUITS=0,8 to choose suits)
const page=`(()=>{
  const P=window.pilot,{keys,pos,vel}=P,V=()=>vel.length(),S=()=>P.state();
  const step=(sec,f)=>{for(let i=0;i<Math.round(sec*60);i++){P.step(1/60);if(!Number.isFinite(pos.x+pos.y+pos.z+V()))throw Error('position is not finite');if(f?.(i/60)===true)return i/60}return null};
  const key=(k,down=true)=>dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code:k,key:k}));
  const free=(x,y,z,fly,yaw=0,pitch=0)=>{keys.clear();P.reset();keys.clear();pos.set(x,y,z);vel.set(0,0,0);P.setFly(fly);P.look(yaw,pitch);step(.3)};
  const r=(name,ok,note='')=>(ok?'pass ':'FAIL ')+name+(note!==''?'  '+note:'');
  window.regress={
    take(){free(0,.021,320,false);key('Space');step(.1);const low=pos.y;key('Space',false);step(1.2);const h=pos.y;return r('tap Space lifts off and hovers',low<.1&&h>1.5&&h<9&&S().flying,h.toFixed(1)+' m')},
    engine(){free(0,.021,320,false);key('KeyF');key('KeyF',false);step(1);const up=S().flying;key('KeyF');key('KeyF',false);step(.1);const cut=!S().flying;step(3);return r('F lifts off, F again cuts the engines and lands',up&&cut&&S().landed)},
    down(){free(0,60,320,true);keys.add('KeyC');let hit=0;step(8,()=>{if(S().landed)return true;hit=vel.y});return r('C flares to a soft landing',S().landed&&hit>-12,hit.toFixed(1)+' m/s')},
    fall(){free(0,45,320,true);P.setFly(false);let kneel=0,hit=0;step(5,()=>{if(!S().landed)hit=vel.y;kneel=Math.max(kneel,S().kneel)});return r('engine-off fall plants the knee',kneel>.9,hit.toFixed(1)+' m/s')},
    slam(){free(0,60,320,true);key('KeyE');key('KeyE',false);let t=step(4,()=>!P.actions.state.action.includes('idle')&&P.actions.state.action==='slam');step(1);return r('E dives and slams',t!==null&&t<2,t?.toFixed(2)+' s')},
    deck(){keys.clear();P.play(false,true);step(.5);const on=S().launchAssist;keys.add('KeyW');keys.add('ShiftLeft');const z=pos.z;let top=0;step(2.4,()=>{top=Math.max(top,V())});keys.clear();return r('deck launch clears the tunnel',on&&pos.z<z-60&&S().flying&&top>40,top.toFixed(0)+' m/s, '+(z-pos.z).toFixed(0)+' m')},
    vault(){free(0,.021,320,false);keys.add('KeyS');step(.1);key('KeyV');let spin=0,h=0;step(1.6,()=>{spin=Math.max(spin,Math.abs(S().flip));h=Math.max(h,pos.y)});keys.clear();return r('S + V back vault',spin>5&&h>2,h.toFixed(1)+' m')},
    loop(){free(0,200,320,true);keys.add('KeyW');step(1.5);key('KeyU');let h=0,name='';const y=pos.y;step(2.6,()=>{h=Math.max(h,pos.y-y);name=S().maneuver||name});keys.clear();return r('vertical loop',h>20&&Math.abs(pos.y-y)<8,h.toFixed(0)+' m up, back within '+Math.abs(pos.y-y).toFixed(1)+' m')},
    cork(){free(0,200,320,true);keys.add('KeyW');step(1);keys.add('KeyD');key('KeyV');let name='';step(1.2,()=>{name=name||S().maneuver});keys.clear();return r('corkscrew',name==='Corkscrew',name)},
    roll(){free(0,200,320,true);keys.add('KeyW');step(1);const boost=()=>{let s=0;keys.add('ShiftLeft');keys.add('KeyA');step(1.2,()=>{s=Math.max(s,Math.abs(S().roll))});return s};const auto=boost();keys.delete('KeyA');step(.3);key('KeyA');key('KeyA',false);key('KeyA');let man=0;step(.6,()=>{man=Math.max(man,Math.abs(S().roll))});keys.clear();return r('double-tap rolls, a boosted turn banks',man>5&&auto<.05,auto.toFixed(2)+' / '+man.toFixed(1)+' rad')},
    dash(){free(0,200,320,true);key('KeyB');let top=0;step(.4,()=>{top=Math.max(top,V())});return r('B air dash',top>100,top.toFixed(0)+' m/s')},
    reversal(){free(0,200,320,true);keys.add('KeyW');step(1);const y=S().yaw;key('KeyZ');step(1);keys.clear();return r('Z reversal turns the suit around',Math.abs(Math.abs(S().yaw-y)-Math.PI)<.2)},
    tether(){
      const o=pos.clone().set(0,40,320),d=pos.clone();let wall=null,yaw=0;
      for(yaw=0;yaw<6.2&&!wall;yaw+=.2){d.set(-Math.sin(yaw),0,-Math.cos(yaw));const h=P.trace(o,d,300);if(h?.building&&h.distance>45)wall=h}
      if(!wall)return r('tether',false,'no wall in sight');
      yaw-=.2;free(...o.clone().addScaledVector(d,wall.distance-45).toArray(),true,yaw);key('Digit6');step(.1);const on=S().equipment.latched;let top=0;step(1,()=>{top=Math.max(top,V())});key('Digit6',false);step(.4);
      return r('tether pulls and releases',on&&top>12&&!S().equipment.latched,top.toFixed(0)+' m/s')},
    wall(){free(0,60,320,true,-.575);keys.add('KeyW');keys.add('ShiftLeft');let hit=0;step(5,()=>{if(V()<20&&hit===0&&pos.distanceTo({x:0,y:60,z:320})>20)hit=1;for(const y of [.39,.975,1.56]){const p=pos.clone();p.y+=y;}});keys.clear();const inside=['x','z'].map(a=>{const o=pos.clone();o.y+=.98;const q=o.clone().set(0,0,0);q[a]=1;return P.trace(o,q,.3,.3,false,true)});return r('boost into a building stops at the wall',inside.every(h=>!h||h.distance>0),pos.toArray().map(n=>n.toFixed(0)).join(' '))},
    pierRide(){keys.clear();P.play(false,true);key('KeyG');step(.4);const at=pos.clone();step(2);const stay=pos.distanceTo(at)<8;const pick=P.pier.offer(pos);if(!pick)return r('pier ride','','no ride offered');key('Enter');step(1);const on=P.pier.riding;step(3);key('Enter');step(1);return r('pier visit, ride and exit',!!on&&!P.pier.riding&&Number.isFinite(pos.y)&&stay,String(on))},
    ship(){keys.clear();P.play(false,true);P.visitMeridian();step(1.5);const a=pos.y;step(2);return r('stands on the moving skyport',S().landed&&!S().flying,a.toFixed(0)+' m')},
    patrol(){keys.clear();P.play(false,false,true);step(4);const on=P.actions.stats().patrol;keys.add('KeyW');key('KeyJ');step(2);keys.clear();step(1);return r('patrol starts and runs',document.body.classList.contains('patrol')||!!on)},
    gates(){keys.clear();P.play(true);const c=P.course;let t=0,used=0;
      while(c.active&&t<150){const g=c.gates[c.index],dx=g.x-pos.x,dy=g.y-pos.y-1,dz=g.z-pos.z,d=Math.hypot(dx,dy,dz);
        // Aim against the drift, ease off when the gate is well off the nose.
        const w=Math.min(1,V()/25)*.45,ax=dx/d-(vel.x/(V()||1)-dx/d)*w,ay=dy/d-(vel.y/(V()||1)-dy/d)*w,az=dz/d-(vel.z/(V()||1)-dz/d)*w;
        P.look(Math.atan2(-ax,-az),Math.atan2(ay,Math.hypot(ax,az)));
        const face=(vel.x*dx+vel.y*dy+vel.z*dz)/((V()||1)*d);keys.clear();P.setFly(true);
        if(face>.6||V()<16)keys.add('KeyW');if(d>70&&face>.97)keys.add('ShiftLeft');
        P.step(1/60);t+=1/60;used=Math.max(used,c.index)}
      keys.clear();const done=!c.active;c.clear();return r('gate run is flyable',done,done?t.toFixed(1)+' s':'stopped at gate '+used+' '+pos.toArray().map(n=>n.toFixed(0)))},
  };
})()`;
export default async({c,p,suit})=>{
  for(const i of (process.env.SUITS||'0').split(',').map(Number)){
    await p('(P.menu(),1)');await suit(i);await p('(P.play(),P.view.render=()=>{},1)');await c.ev(page);
    console.log('suit '+i);
    for(const name of process.env.ONLY?process.env.ONLY.split(','):await c.ev('Object.keys(regress)')){
      try{console.log('  '+await c.ev(`regress.${name}()`));}catch(e){console.log('  FAIL '+name+'  '+e.message);}
    }
  }
};
