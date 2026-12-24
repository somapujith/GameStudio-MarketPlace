// The page around the game (orientation gate, site shell) can pause it. Track
// that separately from the player's own pause, so neither can undo the other:
// a repeated pause message must not forget that a run is waiting, and a resume
// must not start a run from the armory or from a pause the player asked for.
export function externalPause({mode,pause,resume,clearKeys=()=>{}}){
  let blocked=false,waiting=false
  return {
    pause(){
      clearKeys()
      const running=mode()==='play'
      if(!blocked)waiting=false
      blocked=true
      if(running){waiting=true;pause()}
    },
    resume(){
      if(!blocked)return
      const go=waiting&&mode()==='pause'
      blocked=waiting=false
      if(go)resume()
    },
    get blocked(){return blocked}
  }
}
