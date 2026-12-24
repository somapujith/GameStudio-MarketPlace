// The size the picture is drawn for. A hidden frame, a collapsed preview pane or a tall DevTools panel can leave the window with no
// width or no height. Then the last real size stays, so no render target is ever empty and the picture is right when the window returns.
const LEAST=16
let w=1280,h=720
/** False while the window is too small to show anything. */
export const roomy=()=>innerWidth>=LEAST&&innerHeight>=LEAST
export function room(){
 if(roomy()){w=innerWidth;h=innerHeight}
 return {w,h}
}
