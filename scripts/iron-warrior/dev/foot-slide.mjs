// How far a planted boot slides while its sole is flat, per suit and gait, as a share of the ground covered.
//   node scripts/iron-warrior/dev/play.mjs scripts/iron-warrior/dev/foot-slide.mjs outDir      (SUITS=0,1,8 to limit)
export default async({c,p,suit})=>{
  // Nothing here looks at the picture, so skip drawing it.
  await p('(P.view.render=()=>{},1)');
  const n=await c.ev(`document.querySelectorAll('[data-armor-index]').length`);
  for(const i of process.env.SUITS?process.env.SUITS.split(',').map(Number):[...Array(n).keys()]){
    await p('(P.menu(),1)');await suit(i);await p('(P.play(),1)');
    const row=[];
    for(const [name,keys] of [['walk',['KeyW','KeyC']],['jog',['KeyW']],['sprint',['KeyW','ShiftLeft']],['back',['KeyS']],['strafe',['KeyD']],['jog+fire',['KeyW','fire']]]){
      const r=await c.ev(`(()=>{const P=window.pilot,h=P.hero,at=[0,1].map(()=>P.pos.clone()),was=[null,null];
        P.keys.clear();P.reset();P.keys.clear();P.pos.set(0,.021,320);P.vel.set(0,0,0);P.setFly(false);P.look(0,0);P.step(.3);
        const keys=${JSON.stringify(keys)};keys.filter(k=>k!=='fire').forEach(k=>P.keys.add(k));
        const mouse=d=>document.getElementById('game').dispatchEvent(new MouseEvent(d?'mousedown':'mouseup',{button:0,bubbles:true}));
        if(keys.includes('fire'))mouse(true);
        for(let i=0;i<70;i++)P.step(1/60);
        let slide=0,ground=0,low=9,high=-9;const start=P.pos.clone();
        for(let i=0;i<100;i++){P.step(1/60);
          for(let f=0;f<2;f++){h.feet[f].getWorldPosition(at[f]);const phase=(h.stridePhase+(f===1?0:.5))%1;
            low=Math.min(low,at[f].y);
            if(phase>.08&&phase<.17){if(was[f]){slide+=Math.hypot(at[f].x-was[f].x,at[f].z-was[f].z);ground+=Math.hypot(P.vel.x,P.vel.z)/60;high=Math.max(high,at[f].y)}was[f]=at[f].clone()}else was[f]=null}}
        mouse(false);P.keys.clear();return {speed:P.pos.distanceTo(start)/(100/60),slide:slide/ground,low,high}})()`);
      row.push(name+' '+r.speed.toFixed(1)+'m/s '+(100*r.slide).toFixed(0)+'% y'+r.low.toFixed(2)+'..'+r.high.toFixed(2));
    }
    console.log(String(i).padStart(2),row.join(' | '));
  }
};
