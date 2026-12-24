import * as T from 'three'
import {burnUniforms,linkBurns} from './scorch.js'

// Lane paint, kerbs and paving joints are computed, not painted into a texture. A texture over a whole block has seven
// centimetres to the texel: smeared from the sidewalk, crawling from the air. Every edge below is integrated over the
// footprint of its pixel instead, so it is as sharp as the screen allows at any height and never flickers.
const surface=`
varying vec3 streetCoord;
uniform sampler2D asphalt,streetNoise;
uniform float wet,wetness,rain,clock;
uniform vec3 sunDir;
// Share of the footprint f around u that lies between lo and hi, and the same for a line of width w every p metres.
float band(float u,float f,float lo,float hi){return clamp((min(u+.5*f,hi)-max(u-.5*f,lo))/f,0.,1.);}
float comb(float u,float f,float p,float w){
  vec2 e=vec2(u+.5*f,u-.5*f),n=floor(e/p),area=n*w+min(e-n*p,w);
  return clamp((area.x-area.y)/f,0.,1.);
}
// White and yellow paint. l is metres right of the centre line, a metres from the junction, f the footprint of both.
vec2 lanePaint(float l,float a,vec2 f){
  float d=abs(a),s=a<0.?l:-l,open=clamp((d-15.)/f.y+.5,0.,1.),m=abs(l);
  float white=open*(band(m,f.x,7.55,7.75)+band(m,f.x,3.9,4.1)*comb(d-16.1,f.y,6.,2.8));
  if(d<27.){
    float t=s<4.?s-2.:s-6.,head=.62*clamp((d-19.)/2.5,0.,1.);
    white+=band(d,f.y,10.2,13.8)*comb(l+7.64,f.x,1.05,.58)*band(m,f.x,-1.,7.66)
      +band(d,f.y,14.95,15.35)*band(s,f.x,.3,7.5)
      +step(0.,s)*(band(d,f.y,21.5,25.)*band(t,f.x,-.1,.1)+band(d,f.y,19.,21.5)*band(t,f.x,-head,head));
  }
  return vec2(min(white,1.),open*(band(l,f.x,.08,.22)+band(l,f.x,-.22,-.08)));
}
// Bitumen with its aggregate, the polish of the wheel tracks, oil between them, grime in the gutter, then worn paint.
// broad and fine are smooth noise, so nothing on the road has a straight or repeating border.
vec3 roadway(float l,vec2 paint,vec2 f,float grain,float roughRock,vec4 broad,vec4 fine){
  float m=abs(l),track=abs(mod(m,4.)-2.),near=1.-smoothstep(.35,1.4,f.x);
  float wheel=1.-smoothstep(.12,.62,abs(track-.86)),oil=1.-smoothstep(.1,.55,track);
  vec3 c=vec3(.0845,.080,.0745)*(1.+.2*(broad.r-.5)+.22*(fine.r-.5)+near*(.09*wheel-.16*oil*(.4+1.2*broad.g)));
  c*=1.-.34*smoothstep(7.8,8.9,m);
  c*=max(.45,1.+2.5*grain);
  c+=vec3(.05,.047,.042)*smoothstep(.1,.26,grain);
  // Hairline cracks from the scan, only where the noise says the street is old.
  c*=1.-.36*smoothstep(.82,.97,roughRock)*smoothstep(.56,.74,broad.b*.55+fine.b*.45);
  float worn=clamp(.04+.9*(fine.g-.45)+1.5*max(0.,-grain)+.18*wheel*near,.0,.55);
  c=mix(c,vec3(.70,.685,.64),paint.x*(1.-worn));
  return mix(c,vec3(.70,.38,.07),paint.y*(1.-.8*worn));
}
`
const mapped='#include <begin_vertex>'
const placed=`#include <begin_vertex>
       vec4 street=vec4(transformed,1.);
       #ifdef USE_INSTANCING
       street=instanceMatrix*street;
       #endif
       streetCoord=(modelMatrix*street).xyz;`
const samples=`
      vec2 spot=streetCoord.xz,alongX=dFdx(spot),alongY=dFdy(spot);
      vec2 print=max(vec2(.002),1.3*vec2(length(vec2(alongX.x,alongY.x)),length(vec2(alongX.y,alongY.y))));
      vec2 roadUv=spot/4.5;
      vec4 scan=texture2D(asphalt,roadUv);
      float grain=scan.r-.35,roughRock=scan.g;
      vec4 broad=texture2D(streetNoise,spot/43.),fine=texture2D(streetNoise,spot.yx/12.7+.37);`

// The scanned colour, roughness and slope in one texture: one read per pixel instead of four. Red is the brightness without
// the broad blotches of the scan, which would repeat as a plaid, stored as .35 plus the difference.
function pack(images){
 const n=1024,cells=32,step=n/cells,canvas=document.createElement('canvas')
 canvas.width=canvas.height=n
 const pen=canvas.getContext('2d',{willReadFrequently:true})
 const [tone,slope,rough]=images.map(image=>{pen.drawImage(image,0,0,n,n);return pen.getImageData(0,0,n,n).data})
 canvas.width=canvas.height=1
 const mean=new Float32Array(cells*cells),data=new Uint8Array(n*n*4)
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)mean[Math.floor(y/step)*cells+Math.floor(x/step)]+=tone[(y*n+x)*4+1]/(step*step)
 for(let y=0;y<n;y++){
   const v=(y+.5)/step-.5,j=Math.floor(v),fv=v-j,above=((j+cells)%cells)*cells,below=((j+1)%cells)*cells
   for(let x=0;x<n;x++){
     const u=(x+.5)/step-.5,i=Math.floor(u),fu=u-i,l=(i+cells)%cells,r=(i+1)%cells,k=(y*n+x)*4
     const base=(mean[above+l]*(1-fu)+mean[above+r]*fu)*(1-fv)+(mean[below+l]*(1-fu)+mean[below+r]*fu)*fv
     data[k]=Math.max(53,Math.min(191,89+tone[k+1]-base))
     data[k+1]=rough[k];data[k+2]=slope[k];data[k+3]=slope[k+1]
   }
 }
 const map=new T.DataTexture(data,n,n)
 map.wrapS=map.wrapT=T.RepeatWrapping;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
 map.anisotropy=4;map.generateMipmaps=true;map.needsUpdate=true
 return map
}
// Four channels of tileable value noise in three octaves.
function noise(){
 const n=128,data=new Uint8Array(n*n*4)
 let seed=771
 const rand=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296
 for(let channel=0;channel<4;channel++){
   const sum=new Float32Array(n*n)
   for(const [cells,gain] of [[8,.55],[16,.29],[32,.16]]){
     const grid=Float32Array.from({length:cells*cells},rand),step=n/cells
     for(let y=0;y<n;y++)for(let x=0;x<n;x++){
       const i=Math.floor(x/step),j=Math.floor(y/step),s=t=>t*t*(3-2*t),u=s(x/step-i),v=s(y/step-j)
       const at=(a,b)=>grid[a%cells+b%cells*cells]
       sum[y*n+x]+=gain*((at(i,j)*(1-u)+at(i+1,j)*u)*(1-v)+(at(i,j+1)*(1-u)+at(i+1,j+1)*u)*v)
     }
   }
   for(let i=0;i<sum.length;i++)data[i*4+channel]=Math.max(0,Math.min(255,(.5+(sum[i]-.5)*1.5)*255))
 }
 const map=new T.DataTexture(data,n,n)
 map.wrapS=map.wrapT=T.RepeatWrapping;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
 map.generateMipmaps=true;map.needsUpdate=true
 return map
}
export async function makeRain(scene,city){
 const scans=await Promise.all(JSON.parse(document.getElementById('street').textContent).map(src=>new T.ImageLoader().loadAsync(src)))
 const target=new T.WebGLRenderTarget(768,432,{type:T.HalfFloatType})
 const tilt=new T.Matrix4(),vertical=new T.Vector3(),forward=new T.Vector3(),mirror=new T.PerspectiveCamera()
 const climate=scene.userData.climate
 const active={value:0},textures={...climate,streetNoise:{value:noise()},asphalt:{value:pack(scans)},reflectedRoad:{value:target.texture},mirrorMatrix:{value:tilt},wet:active}
 const plane=new T.Plane()
 const materials=new Set([city.pavement,city.divot])
 for(const mat of materials){
   const prev=mat.onBeforeCompile
   mat.customProgramCacheKey=()=>mat===city.pavement?'main-wet':'scorched-road'
   mat.onBeforeCompile=(shader,renderer)=>{
     prev.call(mat,shader,renderer)
     Object.assign(shader.uniforms,textures);linkBurns(shader)
     shader.vertexShader='varying vec3 streetCoord;\n'+shader.vertexShader.replace(mapped,placed)
     shader.fragmentShader='uniform sampler2D reflectedRoad;uniform mat4 mirrorMatrix;\n'+surface+burnUniforms+shader.fragmentShader
     .replace('#include <map_fragment>',`${samples}
      vec2 slopes=scan.ba-.5;
      float distToCam=length(cameraPosition-streetCoord);
      // Metres from the nearest centre lines. Both banks count from the river front.
      vec2 blocks=mod(vec2(spot.x,spot.y-sign(spot.y)*92.)+52.,104.)-52.,curb=abs(blocks);
      float across=min(curb.x,curb.y);
      float isRoad=1.-step(9.,across);
      float level=1.-smoothstep(.0,.13,abs(streetCoord.y));
      float paint=0.;
      if(across<9.){
        bool down=curb.x<curb.y;
        float l=down?blocks.x:blocks.y,a=down?blocks.y:-blocks.x;
        vec2 f=down?print:print.yx,lines=lanePaint(l,a,f);
        paint=max(lines.x,lines.y);
        // Traffic crosses a junction both ways, so it has no tracks of its own.
        diffuseColor.rgb=roadway(max(curb.x,curb.y)<9.?mix(l,3.,.8):l,lines,f,grain,roughRock,broad,fine);
      }else{
        // Concrete flags with sawn joints behind a granite kerb.
        vec2 flag=curb-9.25,id=floor(flag/2.25)+floor((spot+52.)/104.)*41.;
        float broadest=max(print.x,print.y);
        float tone=fract(sin(dot(id,vec2(12.9898,4.1414)))*43758.5453)-.5;
        float joint=min(1.,comb(flag.x+.016,print.x,2.25,.032)+comb(flag.y+.016,print.y,2.25,.032));
        float kerb=1.-smoothstep(9.2,9.24,across);
        vec3 stone=vec3(.325,.318,.302)*(1.+.2*tone*(1.-smoothstep(.5,1.8,broadest))+.20*(broad.r-.5)+.24*(fine.g-.5));
        stone*=1.-.17*smoothstep(.56,.74,fine.b);
        diffuseColor.rgb=mix(stone,vec3(.335,.33,.32),kerb)*(1.+.8*grain)*(1.-.62*joint*(1.-kerb));
      }
      // Ground of the pier goes here.
      float pools=smoothstep(.50,.68,broad.g*.62+fine.r*.38+.3*grain);
      float blend=mix(.13,1.,isRoad)*level*.9*smoothstep(.0,.9,wetness)*(.18+.82*pools)*(1.-.47*paint);
      vec4 burned=scorched(streetCoord);
      diffuseColor.rgb*=burned.a;
      vec3 diffuseStreet=diffuseColor.rgb;
      diffuseColor.rgb*=1.-blend*.59-.16*wetness;
     `)
     .replace('#include <opaque_fragment>',`
      vec4 rpos=mirrorMatrix*vec4(streetCoord,1.);
      vec2 ruv=rpos.xy/max(.001,rpos.w)*.5+.5;
      vec3 axis=normalize(cameraPosition-streetCoord);
      float fres=pow(max(1.-axis.y,0.),2.);
      float spread=(1.07-pools)*.17+mix(.095,.037,wetness);
      ruv+=slopes*spread+vec2(.0003,broad.r*.002);
      // Small capillary waves break the mirror on wet pavement.
      if(rain>.01&&pools>.08&&distToCam<75.){
        vec2 shift=sin(streetCoord.zx*9.14+clock*5.+broad.b*9.);
        shift+=cos(streetCoord.xz*11.87-clock*3.1+grain*5.);
        ruv+=.0012*rain*shift;
      }
      vec2 pad=smoothstep(vec2(.0),vec2(.04),min(ruv,1.-ruv));
      vec3 glance=texture2D(reflectedRoad,ruv).rgb;
      float factor=clamp((.123+.565*fres)*blend*wet*pad.x*pad.y,0.,.54);
      factor*=clamp(1.05-roughRock*.24,.6,1.);
      outgoingLight=mix(outgoingLight,glance*vec3(.92,.93,.97),factor);
      vec3 reflectedDir=reflect(-axis,normalize(vec3(slopes.x*.48,1.,slopes.y*.48)));
      outgoingLight+=diffuseStreet*pow(max(0.,dot(sunDir,reflectedDir)),42.)*(.24+.38*wetness)*(1.-rain)+burned.rgb;
      #include <opaque_fragment>`)
   }
 }
 // The bridge decks carry the same road. Their paint used to lie on it as thin boxes, which fought with it for depth.
 city.deckRoad.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,textures);linkBurns(shader)
   shader.vertexShader='varying vec3 streetCoord;varying vec2 deckUv;\n'+shader.vertexShader.replace(mapped,placed+'deckUv=uv;')
   shader.fragmentShader='varying vec2 deckUv;\n'+surface+burnUniforms+shader.fragmentShader
   .replace('#include <map_fragment>',`${samples}
      float l=(deckUv.x-.5)*18.;
      vec2 f=vec2(max(.002,fwidth(deckUv.x)*18.),print.y);
      diffuseColor.rgb=roadway(l,lanePaint(l,mod(spot.y,6.)+34.1,f),f,grain,roughRock,broad,fine);
      vec4 burned=scorched(streetCoord);
      diffuseColor.rgb*=burned.a*(1.-.42*wetness);`)
   .replace('#include <opaque_fragment>','outgoingLight+=burned.rgb;\n#include <opaque_fragment>')
 }
 city.deckRoad.customProgramCacheKey=()=>'deck-road'
 function render(renderer,camera,sky,water,where,reflections=2){
   if(!reflections){active.value=0;return}
   target.setSize(384*reflections,216*reflections)
   active.value=(1-T.MathUtils.smoothstep(where.y,20,78))*T.MathUtils.smoothstep(climate.wetness.value,.02,.22)
   if(camera.position.y<.03||Math.abs(where.z)<61||active.value<.001){active.value=0;return}
   mirror.position.copy(camera.position);mirror.position.y=-camera.position.y
   forward.copy(camera.getWorldDirection(forward));forward.y*=-1
   vertical.set(0,1,0).applyQuaternion(camera.quaternion);vertical.y*=-1
   mirror.up.copy(vertical);mirror.lookAt(forward.add(mirror.position))
   mirror.fov=Math.min(camera.fov+7,120);mirror.aspect=camera.aspect;mirror.near=.08;mirror.far=4100
   mirror.layers.mask=camera.layers.mask
   mirror.updateProjectionMatrix();mirror.updateMatrixWorld()
   // Reflect around the asphalt. Using the reflected camera's oblique near
   // plane clips the submerged half-space in hardware and shares shader
   // programs with the main pass. No second family of per-material clipping
   // shaders is needed just to render puddles.
   plane.normal.set(0,1,0);plane.constant=-.008
   plane.applyMatrix4(mirror.matrixWorldInverse)
   const m=mirror.projectionMatrix.elements
   const c=plane.normal
   const span=c.x*Math.sign(c.x)/m[0]+c.y*Math.sign(c.y)/m[5]-c.z+plane.constant*(1+m[10])/m[14]
   if(span<=.0001){active.value=0;return}
   const factor=2/span
   m[2]=c.x*factor;m[6]=c.y*factor;m[10]=c.z*factor+1;m[14]=plane.constant*factor
   mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert()
   tilt.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse)
   for(const mat of materials)mat.visible=false
   sky.position.copy(mirror.position);water.visible=false
   renderer.setRenderTarget(target);renderer.render(scene,mirror);renderer.setRenderTarget(null)
   sky.position.copy(camera.position);water.visible=true
   for(const mat of materials)mat.visible=true
 }
 return {render}
}
