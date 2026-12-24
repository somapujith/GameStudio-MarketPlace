// One mission attempt: what happened, how good it was and whether it beats the
// best one saved on this device. Pure bookkeeping, no DOM and no scene, so the
// HUD can show it any way it likes. main.js sends the summary of a finished
// run as the window event "iron-warrior:run-end".
const storageKey='iron-warrior:best.v1'
const amount=n=>Number.isFinite(n)&&n>0?n:0

// Gate run, seconds.
export const courseTimes=[['gold',45],['silver',62],['bronze',90]]
export function courseMedal(seconds){
  for(const [medal,limit] of courseTimes)if(seconds>0&&seconds<=limit)return medal
  return ''
}
const scoreMedals={patrol:[['gold',6000],['silver',3000],['bronze',1200]],invasion:[['gold',14000],['silver',11000],['bronze',1]]}
export function clock(seconds){
  const t=amount(seconds),m=Math.floor(t/60)
  return m?m+':'+String(Math.floor(t%60)).padStart(2,'0'):t.toFixed(2)+' s'
}
// A gate run is ranked by time, the other missions by score. A lost patrol
// still counts (every patrol ends that way), a lost invasion or run does not.
export function beats(a,b){
  if(a.mode==='course')return a.outcome==='won'&&(!b||a.seconds<b.seconds)
  if(a.mode==='invasion'&&a.outcome!=='won')return false
  return a.score>0&&(!b||a.score>b.score)
}

export function runTracker(storage){
  let best={},run=null
  try{
    const data=JSON.parse(storage?.getItem(storageKey)||'{}')
    for(const mode of ['course','patrol','invasion']){
      const b=data?.[mode]
      if(b&&Number.isFinite(b.seconds)&&Number.isFinite(b.score))best[mode]={...b,splits:Array.isArray(b.splits)?b.splits.filter(Number.isFinite):[]}
    }
  }catch{best={}}
  const live=fn=>(...args)=>{if(run)fn(...args)}
  return {
    begin(mode,suit=''){run={mode,suit,seconds:0,score:0,kills:0,shots:0,hits:0,damageTaken:0,collateral:0,waves:0,splits:[]}},
    cancel(){run=null},
    tick:live(dt=>{run.seconds+=amount(dt)}),
    shot:live(hit=>{run.shots++;if(hit)run.hits++}),
    kill:live(points=>{run.kills++;run.score+=amount(points)}),
    award:live(points=>{run.score+=amount(points)}),
    hurt:live(n=>{run.damageTaken+=amount(n)}),
    wreck:live(n=>{run.collateral+=amount(n)}),
    wave:live(n=>{if(n>run.waves){run.waves=n;run.score+=250}}),
    // Seconds ahead (negative) or behind the best run at this gate.
    split(seconds){
      if(!run)return null
      const then=best[run.mode]?.splits?.[run.splits.length]
      run.splits.push(seconds)
      return Number.isFinite(then)?seconds-then:null
    },
    finish(outcome,seconds){
      if(!run)return null
      const end={...run,outcome,seconds:Number.isFinite(seconds)?seconds:run.seconds}
      run=null
      if(end.mode==='invasion'&&outcome==='won')
        // Up to 6000 for speed (par: four minutes) and 4000 for an intact suit.
        end.score+=Math.round(6000*Math.min(1,240/Math.max(60,end.seconds)))+Math.round(4000/(1+end.damageTaken/100))
      end.score=Math.round(end.score)
      end.accuracy=end.shots?end.hits/end.shots:0
      end.medal=end.mode==='course'?(outcome==='won'?courseMedal(end.seconds):''):
        end.mode==='invasion'&&outcome!=='won'?'':(scoreMedals[end.mode]?.find(([,n])=>end.score>=n)?.[0]??'')
      const before=best[end.mode]??null
      end.previous=before
      end.record=beats(end,before)
      if(end.record){
        best={...best,[end.mode]:{seconds:end.seconds,score:end.score,medal:end.medal,suit:end.suit,waves:end.waves,splits:end.splits}}
        try{storage?.setItem(storageKey,JSON.stringify(best))}catch{}
      }
      end.best=best[end.mode]??null
      return end
    },
    best:mode=>best[mode]??null,
    get active(){return !!run},get mode(){return run?.mode??''},get current(){return run}
  }
}
const word=s=>s[0].toUpperCase()+s.slice(1)
// Two short lines that work in any panel, for example the KO screen.
export function describeRun(end){
  if(!end)return []
  const lines=[]
  if(end.mode==='patrol')lines.push('Wave '+end.waves+', '+end.kills+(end.kills===1?' enemy down, ':' enemies down, ')+end.score+' points')
  else if(end.mode==='invasion')lines.push(end.kills+(end.kills===1?' invader':' invaders')+' down in '+clock(end.seconds)+', '+end.score+' points')
  else lines.push(clock(end.seconds))
  const notes=[]
  if(end.medal)notes.push(word(end.medal))
  if(end.record)notes.push('new best')
  else if(end.best)notes.push('best '+(end.mode==='course'?clock(end.best.seconds):end.best.score+' points'))
  if(end.shots>=10)notes.push(Math.round(end.accuracy*100)+'% accuracy')
  if(notes.length)lines.push(word(notes.join(', ')))
  return lines
}
