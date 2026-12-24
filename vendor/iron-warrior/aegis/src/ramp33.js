// Difficulty, as plain numbers. No scene, no randomness of its own.
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const lerp=(a,b,t)=>a+(b-a)*t

// Street patrol. Wave 1 is the fixed introduction. The heavier calls join
// from the third, then every few waves add bodies, stamina and pressure
// until wave 11, where it levels off.
export function patrolRamp(wave){
  const t=clamp((wave-1)/10)
  return {
    health:lerp(1,1.45,t),damage:lerp(.65,1.3,t),
    // How many opponents may attack at once, and how long each one waits.
    attackers:wave<2?1:wave<7?2:3,pace:lerp(1.7,.78,t),
    reinforcements:wave<4?0:wave<8?1:2
  }
}
export function patrolCalls(wave,above=false,last=''){
  if(above)return ['sky']
  const calls=wave<3?['sweep','hold']:['sweep','hold','hunt','siege']
  return calls.filter(k=>k!==last)
}
const squads={
  first:['raider','raider','enforcer'],sky:['wing','wing','wing'],
  hold:['raider','raider','enforcer','raider'],hunt:['warden','raider','wing'],
  siege:['enforcer','enforcer','raider'],sweep:['raider','raider','raider','enforcer']
}
export function patrolSquad(event,wave){
  const squad=[...squads[wave<2?'first':event]??squads.sweep]
  const extra=event==='sky'?['wing','wing']:['raider','enforcer']
  return squad.concat(extra.slice(0,patrolRamp(wave).reinforcements))
}
// Points for one defeated opponent. Harder ones are worth looking for.
export const bounty={raider:100,enforcer:220,wing:200,warden:600}

// Invasion. The fleet opens cautiously while the player reads the map, is at
// full strength after two and a half minutes and presses during the last stand.
export function invasionRamp(age,restored=false){
  const t=clamp((age-12)/140)
  return {delay:lerp(1.5,1,t)*(restored?.85:1),damage:lerp(.7,1,t)*(restored?1.15:1)}
}
