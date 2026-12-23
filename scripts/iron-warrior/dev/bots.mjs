// Page-side helpers for scripted play: a stepper that rejects NaN and one simple player per mode. Installs window.bots in a debug build.
export const installBots=c=>c.ev(`(${page})()`);
function page(){
  const P=window.pilot,B=window.bots={errors:[],end:null};
  addEventListener('error',e=>B.errors.push(e.message));
  addEventListener('unhandledrejection',e=>B.errors.push(String(e.reason?.message??e.reason)));
  addEventListener('iron-warrior:run-end',e=>{B.end=e.detail;});
  const draw=P.view.render;let n=0,skip=true;
  P.view.render=(...a)=>{if(!skip||++n%40===0)draw(...a);};
  B.frame=()=>{skip=false;P.step(1/60);skip=true;};
  const finite=()=>[...P.pos.toArray(),...P.vel.toArray()].every(Number.isFinite);
  B.step=(seconds,each)=>{
    for(let i=0,k=Math.round(seconds*60);i<k;i++){
      if(each?.(i/60)===false)return;
      P.step(1/60);
      if(!finite())throw Error('NaN position after '+(i/60).toFixed(2)+' s');
    }
  };
  B.key=(code,down=true)=>dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,bubbles:true,cancelable:true}));
  B.hold=(codes,seconds,each)=>{for(const k of codes)B.key(k);B.step(seconds,each);for(const k of codes)B.key(k,false);};
  B.tap=(code,seconds=.06)=>B.hold([code],seconds);
  B.mouse=(button,down)=>(down?document.getElementById('game'):window).dispatchEvent(new MouseEvent(down?'mousedown':'mouseup',{button,bubbles:true}));
  B.keys=want=>{for(const k of [...P.keys])if(!want.includes(k))B.key(k,false);for(const k of want)if(!P.keys.has(k))B.key(k);};
  const angles=(to,from=null)=>{const o=from??P.pos.clone().setY(P.pos.y+1.3),d=to.clone().sub(o),h=Math.hypot(d.x,d.z);return [Math.atan2(-d.x,-d.z),Math.atan2(d.y,h),d.length()];};
  B.face=to=>{const [a,b,d]=angles(to);P.look(a,Math.max(-1.4,Math.min(1.4,b)));return d;};
  const vec=a=>P.pos.clone().set(a[0],a[1],a[2]);

  B.abilities=()=>{
    const want={Digit1:'chest',Digit2:'salvo',Digit3:'flame',Digit4:'sweep',KeyQ:'shock',KeyX:'fracture',KeyJ:'punch',KeyK:'block',KeyL:'dodge'},missing=[];
    const go=(where,codes)=>{for(const k of codes){B.tap(k,.2);if(want[k]&&P.state().combat.action!==want[k])missing.push(where+' '+k+': '+P.state().combat.action);B.step(1.8);}};
    P.pos.set(0,60,250);P.vel.setScalar(0);P.setFly(true);P.look(0,0);B.step(.3);
    go('hover',['Digit1','Digit2','Digit3','Digit4','Digit5','Digit6','KeyQ','KeyX','KeyJ','KeyK','KeyL','KeyU','KeyZ','KeyB','KeyE']);
    P.pos.set(0,.05,310);P.vel.setScalar(0);P.setFly(false);P.look(0,0);B.step(.4);B.key('KeyW');
    go('walk',['Digit1','Digit2','Digit3','Digit4','KeyQ','KeyX','KeyJ','KeyK','KeyL']);B.key('KeyW',false);
    return {missing,pos:P.pos.toArray().map(Math.round)};
  };
  B.ride=()=>{
    B.tap('KeyG');B.step(.5);B.tap('Enter');B.step(4);const boarded=P.pier.riding;
    B.tap('Enter');B.step(.5);const left=!P.pier.riding;B.hold(['Space'],1);
    return {boarded,left,flying:P.state().flying};
  };
  B.course=limit=>{
    let best=0;B.end=null;
    B.step(limit,()=>{
      const c=P.course;if(!c.active)return false;
      best=c.index;const d=B.face(c.gates[c.index]),fast=P.vel.length();
      // Slow down for a gate that is close and off to the side.
      const [yaw]=angles(c.gates[c.index]),off=fast>8?Math.abs(Math.atan2(Math.sin(yaw-Math.atan2(-P.vel.x,-P.vel.z)),Math.cos(yaw-Math.atan2(-P.vel.x,-P.vel.z)))):0;
      B.keys(off>.5&&d<70?['KeyW']:['KeyW','ShiftLeft']);
    });
    B.keys([]);return {finished:!P.course.active,gate:best,end:B.end&&{seconds:+B.end.seconds.toFixed(2),medal:B.end.medal,outcome:B.end.outcome}};
  };
  B.patrol=(limit,calls)=>{
    let time=0,cd=0;B.end=null;const start=P.state().combat.patrol.clears;
    B.step(limit,()=>{
      time+=1/60;cd-=1/60;const s=P.actions.incidents.stats();
      if(s.clears-start>=calls||P.actions.dead)return false;
      const e=s.enemies.map(e=>[vec(e.pos),e]).sort((a,b)=>a[0].distanceTo(P.pos)-b[0].distanceTo(P.pos))[0];
      if(!e){B.keys([]);B.mouse(0,false);return;}
      const at=e[0].clone();at.y+=1.15;const d=B.face(at);
      B.mouse(0,d>4);B.keys(d>16?['KeyW']:d<4?['KeyJ']:[]);
      if(cd<0&&d<30){cd=4;B.key('Digit2');B.key('Digit2',false);}
    });
    B.mouse(0,false);B.keys([]);const s=P.actions.incidents.stats();
    return {time:+time.toFixed(1),wave:s.wave,clears:s.clears,kills:s.kills,hp:Math.round(P.actions.stats().hp),dead:P.actions.dead};
  };
  B.invasion=limit=>{
    let cd=0;B.end=null;
    B.step(limit,()=>{
      cd-=1/60;if(P.actions.dead||P.invasion.won)return false;
      const targets=[...P.invasion.units.filter(u=>u.hp&&!u.drop&&u.pos.distanceTo(P.pos)<70).map(u=>[u.pos,u.ground?1.3:0]),...P.invasion.towers.filter(t=>t.hp&&!t.flight&&(!t.core||P.invasion.stats().links===0)).map(t=>[t.pos,t.height*.6])]
        .map(([p,h])=>p.clone().setY(p.y+h)).sort((a,b)=>a.distanceTo(P.pos)-b.distanceTo(P.pos));
      if(!targets[0]){B.keys([]);return;}
      const d=B.face(targets[0]);B.mouse(0,d<160);B.keys(d>60?['KeyW','ShiftLeft']:d>25?['KeyW']:['KeyA']);
      if(cd<0&&d<120){cd=1.4;for(const k of ['Digit1','Digit2'])B.tap(k,0);}
    });
    B.mouse(0,false);B.keys([]);const s=P.invasion.stats();
    return {kills:s.kills,links:s.links,units:s.units,wave:s.wave,hp:Math.round(P.actions.stats().hp),dead:P.actions.dead};
  };
  // Finish the invasion with direct damage: relays, the restored relays, then the core.
  B.win=()=>{
    if(P.actions.dead){document.getElementById('retry').click();B.step(1);}
    B.end=null;P.pos.set(0,300,700);P.setFly(true);
    for(let i=0;i<400&&!P.invasion.won&&!P.actions.dead;i++){
      for(const t of P.invasion.towers)if(t.hp&&!t.flight){const at=t.pos.clone();at.y+=t.height*.5;P.invasion.damage(at,14,P.vel.clone().set(1,0,0),{unit:t,zone:1});}
      B.step(.1);
    }
    const s=P.invasion.stats();return {phase:s.phase,restored:s.restored,end:B.end};
  };
  B.skyport=limit=>{
    B.step(1.2);let cd=0;
    B.step(limit,()=>{
      cd-=1/60;const s=P.deckFight.stats();if(s.cleared||P.actions.dead)return false;
      const e=s.enemies.map(e=>vec(e.aim)).sort((a,b)=>a.distanceTo(P.pos)-b.distanceTo(P.pos))[0];if(!e){B.keys([]);return;}
      const d=B.face(e);B.mouse(0,d>3);B.keys(d<3?['KeyJ']:[]);if(cd<0){cd=5;B.tap('Digit2',0);}
    });
    B.mouse(0,false);B.keys([]);const s=P.deckFight.stats();
    return {visited:s.visited,cleared:s.cleared,enemies:s.enemies.length,hp:Math.round(P.actions.stats().hp),dead:P.actions.dead};
  };
}
