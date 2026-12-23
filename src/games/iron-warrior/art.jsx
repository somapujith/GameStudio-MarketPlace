import {useId} from 'react';

export function IronWarriorIcon({className,style}){
  const id=useId().replace(/:/g,'');
  return <svg className={className} style={style} viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Iron Warrior armor helmet">
    <defs><linearGradient id={id} x2=".8" y2="1"><stop stopColor="#eece91"/><stop offset="1" stopColor="#956a35"/></linearGradient></defs>
    <rect width="100" height="100" rx="22" fill="#0a1823"/>
    <path d="M20 25 33 11h34l13 14 1 42-19 22H38L19 67Z" fill="#761e22" stroke="#be5551" strokeWidth="1.5"/>
    <path d="m29 25 12-3 3 14h12l3-14 12 3 2 27-12 15-2 10H41l-2-10-12-15Z" fill={`url(#${id})`}/>
    <path d="m29 45 17 5-2 5-13-3Zm42 0-17 5 2 5 13-3Z" fill="#abf1ff"/>
    <path d="m40 68 10-3 10 3M42 72h16" fill="none" stroke="#563d2a" strokeWidth="2"/>
    <circle cx="50" cy="94" r="1.5" fill="#9de9f4"/>
  </svg>;
}

export function IronWarriorCover({className,style}){
  return <div className={className} style={{...style,position:'relative',width:'100%',height:'100%',overflow:'hidden',background:'#091722'}}>
    <img src="/iron-warrior/cover.png" alt="Iron Warrior: armor displayed in an illuminated workshop with a circular suit platform" style={{width:'100%',height:'100%',objectFit:'cover',display:'block'}}/>
  </div>;
}
