// Decides when a start-up counts as stuck: `late` ms without a sign of progress, measured only while the player could see any.
// A tab in the background or a frame without a size draws nothing, and the engine waits for that, so `idle()` stops the clock.
export const TICK=1000;

export function bootWatch({late,idle,onLate,onBack,now=()=>performance.now()}){
  let spent=0,last=now(),state='wait';
  return {
    /** Call every TICK ms. A gap much longer than that means the timers slept too: a hidden tab, a sleeping PC, one long step. */
    tick(){
      const t=now(),dt=Math.min(t-last,2*TICK);last=t;
      if(state!=='wait'||idle())return;
      spent+=dt;
      if(spent>=late){state='late';onLate();}
    },
    /** The engine is alive: start counting again, and take a message back that came too early. */
    progress(){
      if(state==='done')return;
      spent=0;
      if(state==='late'){state='wait';onBack();}
    },
    /** Open, or failed for a known reason. The engine reports its last stages after this too, and they change nothing. */
    stop(){state='done';},
  };
}
