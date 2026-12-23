import {useEffect,useRef,useState} from 'react';
import {Link,useNavigate} from 'react-router-dom';
import {paths} from '@/platform/paths.js';
import {useGamePaused} from '@/platform/game/orientationContext.js';
import './iron-warrior.css';

export default function IronWarriorGame(){
  const frame=useRef(null),navigate=useNavigate();
  const paused=useGamePaused();
  const [ready,setReady]=useState(false),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const receive=event=>{
      if(event.origin!==window.location.origin||event.source!==frame.current?.contentWindow)return;
      if(event.data?.type==='iron-warrior:ready'){window.clearTimeout(deadline);setReady(true);setError('');}
      if(event.data?.type==='iron-warrior:error')setError('The armor systems could not start on this device. '+String(event.data.message||''));
      if(event.data?.type==='iron-warrior:exit')navigate(paths.game('iron-warrior'));
    };
    window.addEventListener('message',receive);
    const deadline=window.setTimeout(()=>{setError(current=>current||'The armory is taking longer than expected. Retry to reload its systems.');},90000);
    return()=>{window.removeEventListener('message',receive);window.clearTimeout(deadline);};
  },[navigate,attempt]);
  useEffect(()=>{
    if(ready)frame.current?.contentWindow?.postMessage({type:paused?'iron-warrior:pause':'iron-warrior:resume'},window.location.origin);
  },[paused,ready]);
  return <main className="iron-warrior-game" aria-label="Iron Warrior game">
    <iframe key={attempt} ref={frame} src="/iron-warrior/index.html" title="Iron Warrior flight simulator and suit armory" allow="gamepad" allowFullScreen onLoad={()=>{if(paused)frame.current?.contentWindow?.postMessage({type:'iron-warrior:pause'},window.location.origin);}}/>
    {!ready&&!error&&<div className="iron-warrior-loading" role="status"><span className="iron-warrior-reactor"/><strong>IRON WARRIOR</strong><p>Opening the armory…</p><Link to={paths.game('iron-warrior')}>Back to Jalebi Games</Link></div>}
    {error&&<div className="iron-warrior-loading iron-warrior-error" role="alert"><strong>Armor systems offline</strong><p>{error}</p><div><button type="button" onClick={()=>{setError('');setReady(false);setAttempt(v=>v+1);}}>Retry</button><Link to={paths.game('iron-warrior')}>Back to Jalebi Games</Link></div></div>}
  </main>;
}
