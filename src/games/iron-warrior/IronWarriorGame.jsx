import {useEffect,useRef,useState} from 'react';
import {Link,useNavigate} from 'react-router-dom';
import '@fontsource/barlow-condensed/latin-800.css';
import '@fontsource/oxanium/latin-600.css';
import {paths} from '@/platform/paths.js';
import {useGamePaused} from '@/platform/game/orientationContext.js';
import './iron-warrior.css';

const LATE=90000;

export default function IronWarriorGame(){
  const frame=useRef(null),navigate=useNavigate();
  const paused=useGamePaused();
  // The game draws the same closed door while it loads, so this one steps aside as soon as that one is on screen.
  const [awake,setAwake]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let deadline;
    // Every sign of progress restarts the clock, so a slow connection that is still downloading is not reported as a failure.
    const wait=()=>{window.clearTimeout(deadline);deadline=window.setTimeout(()=>setError(current=>current||'The armory has stopped responding. Reload it to try again.'),LATE);};
    const receive=event=>{
      if(event.origin!==window.location.origin||event.source!==frame.current?.contentWindow)return;
      if(event.data?.type==='iron-warrior:boot'){setAwake(true);wait();}
      if(event.data?.type==='iron-warrior:ready'){window.clearTimeout(deadline);setAwake(true);setReady(true);setError('');}
      if(event.data?.type==='iron-warrior:error'){window.clearTimeout(deadline);setError('The armor systems could not start on this device. '+String(event.data.message||''));}
      if(event.data?.type==='iron-warrior:exit')navigate(paths.game('iron-warrior'));
    };
    window.addEventListener('message',receive);
    wait();
    return()=>{window.removeEventListener('message',receive);window.clearTimeout(deadline);};
  },[navigate,attempt]);
  useEffect(()=>{
    if(ready)frame.current?.contentWindow?.postMessage({type:paused?'iron-warrior:pause':'iron-warrior:resume'},window.location.origin);
  },[paused,ready]);
  return <main className="iron-warrior-game" aria-label="Iron Warrior game">
    <iframe key={attempt} ref={frame} src="/iron-warrior/index.html" title="Iron Warrior flight simulator and suit armory" allow="gamepad" allowFullScreen onLoad={()=>{if(paused)frame.current?.contentWindow?.postMessage({type:'iron-warrior:pause'},window.location.origin);}}/>
    {!awake&&!error&&<div className="iron-warrior-door" role="status">
      <div><strong>Iron Warrior</strong><i/><p><span>Opening the armory</span><span>0%</span></p><Link to={paths.game('iron-warrior')}>Back to Jalebi Games</Link></div>
    </div>}
    {error&&<div className="iron-warrior-door" role="alert">
      <div><strong>The armory did not open</strong><p>{error}</p><nav><button type="button" onClick={()=>{setError('');setAwake(false);setReady(false);setAttempt(v=>v+1);}}>Reload</button><Link to={paths.game('iron-warrior')}>Back to Jalebi Games</Link></nav></div>
    </div>}
  </main>;
}
