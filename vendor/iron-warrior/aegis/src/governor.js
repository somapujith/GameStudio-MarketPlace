// Keeps the flight smooth on any machine. "Auto" walks a ladder of complete quality levels. A preset chosen by the player is
// kept as it is and only its render scale moves. Shadows never switch off here: that would rebuild every shader in mid-flight.
// `pixels` caps the drawing buffer whatever the size and density of the screen, `detail` is the size in pixels below which
// street furniture is not drawn, `crowd` the share of the full triangle budget for people.
export const levels=[
 {tier:'low',   resolution:100,shadows:1,aa:0,reflections:0,clouds:0,occlusion:false,bloom:false,pixels:.72e6,detail:2.4,crowd:.3},
 {tier:'medium',resolution:100,shadows:1,aa:0,reflections:0,clouds:1,occlusion:false,bloom:true, pixels:1.05e6,detail:1.8,crowd:.45},
 {tier:'medium',resolution:100,shadows:1,aa:0,reflections:1,clouds:1,occlusion:false,bloom:true, pixels:1.5e6,detail:1.3,crowd:.6},
 {tier:'high',  resolution:100,shadows:2,aa:2,reflections:1,clouds:1,occlusion:true, bloom:true, pixels:2.1e6,detail:.9,crowd:.8},
 {tier:'high',  resolution:100,shadows:2,aa:4,reflections:2,clouds:2,occlusion:true, bloom:true, pixels:3.7e6,detail:.7,crowd:1},
 {tier:'ultra', resolution:100,shadows:3,aa:4,reflections:2,clouds:2,occlusion:true, bloom:true, pixels:8.3e6,detail:.6,crowd:1}
]
const top=levels.length-1,scales=[.5,.6,.7,.8,.9,1]
// How far below the wanted rate a level may run before it gives way. Low levels hold on longer: they are already plain.
const patience=[0,.6,.74,.82,.86,.88]

/** First guess from the name of the graphics chip. */
export function levelFor(gpu){
 const has=r=>r.test(gpu)
 if(has(/swiftshader|llvmpipe|basic render|software/i))return 0
 if(has(/rtx|radeon rx [5-9]\d{3}|arc.{0,6}[ab][57]\d0|apple m\d (pro|max|ultra)/i))return 5
 if(has(/gtx 1[06]\d0|radeon rx|radeon pro|quadro|arc|apple m\d/i))return 4
 if(has(/iris.{0,5}xe|radeon.{0,5} (6[68]0|7[468]0|8[4-9]0)m|gtx|apple/i))return 3
 if(has(/iris|radeon|geforce|adreno.{0,6} [78]\d\d/i))return 2
 if(has(/intel|mali|adreno|powervr|xclipse|uhd|hd graphics/i))return 1
 return 3
}
/** Corrects the guess with the time that the real city took to draw, by one level at most. */
export function levelFrom(guess,ms){
 const seen=ms<2.2?5:ms<4?4:ms<7?3:ms<12?2:ms<22?1:0
 return Math.max(guess-1,Math.min(guess+1,seen))
}

/** `apply(index,scale,chosen)` is called for every change: index is a level, or -1 for a preset that the player chose. */
export function governor({apply,start=3}){
 let auto=true,locked=false,level=start,rung=scales.length-1,limit=60,floorRung=0
 const shown={raw:-1e9,at:-1e9}
 let refresh=1/60,ticks=0,least=1
 let sum=0,count=0,worst=0,second=0,settle=1,bad=0,good=0,wait=12,raised=Infinity,trial=null,hold=0
 const at=()=>auto?level:rung,bottom=()=>auto?0:floorRung
 function clearWindow(pause=.7){sum=count=worst=second=0;settle=pause}
 function move(next){
   next=Math.max(bottom(),Math.min(top,next))
   if(next===at())return false
   if(auto)level=next;else rung=next
   clearWindow();bad=good=0
   apply(auto?level:-1,auto?1:scales[rung])
   return true
 }
 const target=()=>Math.min(60,limit||60,1/refresh*1.02)
 /** True when the next picture is due. Rates that do not divide the display's rate round to the nearest one that does. */
 function due(stamp,rate){
   const gap=(stamp-shown.raw)/1000
   shown.raw=stamp
   if(gap>.002){least=Math.min(least,gap);if(++ticks>=40){refresh=Math.max(1/360,Math.min(1/24,least));least=1;ticks=0}}
   if(rate&&(stamp-shown.at)/1000<1/rate-refresh*.5)return false
   shown.at=stamp
   return true
 }
 function tick(raw){
   if(locked)return
   if(settle>0){settle-=raw;return}
   sum+=raw;count++;raised+=raw;hold=Math.max(0,hold-raw)
   if(raw>worst){second=worst;worst=raw}else second=Math.max(second,raw)
   if(sum<1.5||count<8)return
   // One collapse or one garbage collection says nothing about the level.
   const fps=(count-2)/Math.max(.001,sum-worst-second),goal=target()
   clearWindow(0)
   if(trial){
     // Less work that brings no speed means that the processor is the limit. Give the picture back.
     if(fps<trial.fps*1.04)trial.idle++;else trial.idle=0
     if(trial.idle>=3&&fps>goal*.52){const back=trial.from;trial=null;hold=90;move(back);return}
     trial.fps=fps
   }
   const limitOf=auto?patience[level]:.82
   if(fps<goal*limitOf){
     good=0
     if(raised<10){wait=Math.min(240,wait*2.5);raised=Infinity}
     if(hold&&fps>goal*.52)return
     if(fps<goal*.55||++bad>=2){
       const from=at()
       trial??={from,fps,idle:0}
       if(!move(from-(fps<goal*.55?2:1)))trial=null
     }
     return
   }
   bad=0;trial=null
   if(fps<goal*.95){good=0;return}
   good+=1.5
   if(good>=wait&&at()<top){raised=0;move(at()+1)}
 }
 return {due,tick,
   /** A new choice in the settings. `floor` is the lowest render scale that the preset may reach. */
   choose(video){
     const was=auto
     auto=video.preset==='auto';locked=!video.adaptive;limit=video.limit
     floorRung=Math.max(0,scales.findIndex(s=>s>=Math.min(1,50/video.resolution)-.001))
     rung=scales.length-1;bad=good=0;wait=12;trial=null;hold=0;clearWindow(1)
     if(auto&&!was)level=Math.max(level,1)
     apply(auto?level:-1,1,true)
   },
   begin(){clearWindow(1.5);bad=0},
   set level(n){if(auto&&!locked)move(n);else level=n},
   get level(){return auto?level:-1},get auto(){return auto},get scale(){return auto?1:scales[rung]},get refresh(){return 1/refresh},
   get target(){return target()}}
}
