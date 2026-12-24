import {stratus} from './stratus.js'
import * as T from 'three'
// Linear-light lens pass: contact shadows, aerial perspective, glare, exposure
// and the film curve. Everything that can be measured at half or quarter
// resolution is, so the full-resolution pass only composites.
const NEAR=.07,FAR=4200
const depthAt=`float zOf(float d){return ${NEAR}/(1.-${(1-NEAR/FAR).toFixed(8)}*d);}`
const vert='varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}'
// Horizon-free obscurance from the depth buffer. The 4x4 rotation pattern is
// removed exactly by the 4x4 depth-weighted resolve below, so no dither is
// left on flat roofs, walls or car paint.
const shadeShader=`varying vec2 v;uniform sampler2D depth;uniform vec2 lens;uniform float aspect;
 ${depthAt}
 float zAt(vec2 uv){return zOf(textureLod(depth,uv,0.).r);}
 vec3 at(vec2 uv,float z){return vec3((uv*2.-1.)*lens*z,-z);}
 void main(){
   vec2 size=vec2(textureSize(depth,0));
   vec2 uv=(floor(v*size)+.5)/size,px=1./size;
   float z=zAt(uv);
   gl_FragColor=vec4(1.,z,0.,1.);
   if(z>280.)return;
   float l=zAt(uv-vec2(px.x,0.)),r=zAt(uv+vec2(px.x,0.)),d=zAt(uv-vec2(0.,px.y)),u=zAt(uv+vec2(0.,px.y));
   vec3 p=at(uv,z);
   vec3 dx=abs(l-z)<abs(r-z)?p-at(uv-vec2(px.x,0.),l):at(uv+vec2(px.x,0.),r)-p;
   vec3 dy=abs(d-z)<abs(u-z)?p-at(uv-vec2(0.,px.y),d):at(uv+vec2(0.,px.y),u)-p;
   vec3 n=normalize(cross(dx,dy));
   // Metres on the surface, limited on screen so close-ups stay in cache.
   float range=min(.22+z*.045,4.6);
   float reach=min(.5*range/(lens.y*z),.11);
   range=min(range,reach*2.*lens.y*z);
   ivec2 cell=ivec2(gl_FragCoord.xy)&3;
   float index=float((cell.x*5+cell.y*11+cell.x*cell.y*2)&15);
   float angle=index*.392699,sum=0.,limit=range*range;
   float bias=.012*range+z*z*1.4e-6;
   for(int i=0;i<6;i++){
     float k=(float(i)+.35+.04*index)/6.;
     vec2 q=uv+vec2(sin(angle)/aspect,cos(angle))*reach*(k*k*.75+.25*k);
     angle+=2.39996;
     vec3 s=at(q,zAt(q))-p;
     float vv=dot(s,s),vn=dot(s,n);
     float f=max(0.,1.-vv/limit);
     sum+=f*f*max(0.,vn-bias)/(sqrt(vv)+.02*range);
   }
   float ao=clamp(1.-sum*.57,0.,1.);
   gl_FragColor=vec4(mix(ao*ao*(1.5-.5*ao),1.,smoothstep(190.,280.,z)),z,0.,1.);
 }`
const resolveShader=`varying vec2 v;uniform sampler2D src;
 void main(){
   ivec2 at=ivec2(gl_FragCoord.xy),top=textureSize(src,0)-1;
   float z=texelFetch(src,at,0).g,sum=0.,weight=0.;
   if(z>280.){gl_FragColor=vec4(1.,z,0.,1.);return;}
   float scale=1./(.05+z*.018);
   for(int y=-2;y<2;y++)for(int x=-2;x<2;x++){
     vec2 s=texelFetch(src,clamp(at+ivec2(x,y),ivec2(0),top),0).rg;
     float w=max(.0001,1.-abs(s.g-z)*scale);
     sum+=s.r*w;weight+=w;
   }
   gl_FragColor=vec4(sum/weight,z,0.,1.);
 }`
// Edge smoothing on the finished picture, after FXAA 3.11 by Timothy Lottes. The levels for weaker chips have no multisampling
// at all, and where there is some it is resolved in linear light, which leaves a lit edge in front of shade as jagged as before.
// Luminance arrives in alpha. Flat pixels leave after five reads.
const smoothShader=`varying vec2 v;uniform sampler2D src;uniform vec2 pixel;
 float at(vec2 uv){return textureLod(src,uv,0.).a;}
 void main(){
   vec4 c=textureLod(src,v,0.);
   float m=c.a,n=at(v+vec2(0.,pixel.y)),s=at(v-vec2(0.,pixel.y)),e=at(v+vec2(pixel.x,0.)),w=at(v-vec2(pixel.x,0.));
   float hi=max(m,max(max(n,s),max(e,w))),lo=min(m,min(min(n,s),min(e,w))),range=hi-lo;
   gl_FragColor=vec4(c.rgb,1.);
   if(range<max(.045,hi*.125))return;
   float nw=at(v+vec2(-pixel.x,pixel.y)),ne=at(v+pixel),sw=at(v-pixel),se=at(v+vec2(pixel.x,-pixel.y));
   float across=abs(nw+sw-2.*w)+2.*abs(n+s-2.*m)+abs(ne+se-2.*e),upright=abs(nw+ne-2.*n)+2.*abs(w+e-2.*m)+abs(sw+se-2.*s);
   bool flat_=across>=upright;
   // Isolated pixels, such as a wire that covers half of one, are softened by how far they stand out.
   float sub=clamp(abs((2.*(n+s+e+w)+nw+ne+sw+se)/12.-m)/range,0.,1.);
   sub=sub*sub*(3.-2.*sub);sub=sub*sub*.7;
   float a=flat_?s:w,b=flat_?n:e,stepBy=flat_?pixel.y:pixel.x;
   float ga=abs(a-m),gb=abs(b-m),slope=.25*max(ga,gb),mean=.5*((ga>=gb?a:b)+m);
   if(ga>=gb)stepBy=-stepBy;
   vec2 go=flat_?vec2(pixel.x,0.):vec2(0.,pixel.y),side=flat_?vec2(0.,stepBy):vec2(stepBy,0.);
   vec2 p=v+side*.5-go,q=v+side*.5+go;
   float dp=at(p)-mean,dq=at(q)-mean;bool endP=abs(dp)>=slope,endQ=abs(dq)>=slope;
   for(int i=0;i<5&&!(endP&&endQ);i++){
     float far=i<1?1.5:i<3?2.:i<4?4.:8.;
     if(!endP){p-=go*far;dp=at(p)-mean;endP=abs(dp)>=slope;}
     if(!endQ){q+=go*far;dq=at(q)-mean;endQ=abs(dq)>=slope;}
   }
   float lp=flat_?v.x-p.x:v.y-p.y,lq=flat_?q.x-v.x:q.y-v.y;
   bool good=((lp<lq?dp:dq)<0.)!=(m-mean<0.);
   float edge=good?.5-min(lp,lq)/(lp+lq):0.;
   gl_FragColor=vec4(textureLod(src,v+side*max(edge,sub),0.).rgb,1.);
 }`
export function optics(renderer){
 const main=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,samples:4})
 main.depthTexture=new T.DepthTexture(1,1,T.UnsignedIntType)
 const half=()=>new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,format:T.RGFormat,depthBuffer:false})
 const shade=half(),contact=half()
 const glow=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false})
 const plain=new T.WebGLRenderTarget(1,1,{depthBuffer:false})
 const ping=glow.clone(),wide=glow.clone(),pong=glow.clone(),full=new T.Scene(),eye=new T.OrthographicCamera(-1,1,1,-1,0,1)
 const quad=new T.Mesh(new T.PlaneGeometry(2,2))
 quad.frustumCulled=false;full.add(quad)
 const texel=new T.Vector2(),copy=new T.Vector2(),tangent=new T.Vector2(1,1)
 const pass2=(uniforms,fragmentShader)=>new T.ShaderMaterial({depthTest:false,depthWrite:false,uniforms,vertexShader:vert,fragmentShader})
 const bright=pass2({src:{value:main.texture},pixel:{value:texel}},`varying vec2 v; uniform sampler2D src;uniform vec2 pixel;
    void main(){vec3 c=vec3(0.);float total=0.;
      for(int i=0;i<4;i++){vec2 s=vec2(float(i/2),float(i%2))-.5;
      vec3 l=min(texture2D(src,v+s*pixel*2.).rgb,vec3(12.));
      float hot=max(l.b,max(l.r,l.g));
      // Weight single hot texels down, so glints do not flicker in the glare.
      float w=1./(1.+hot);
      c+=l*smoothstep(.85,2.6,hot)*w;total+=w;}
      gl_FragColor=vec4(c/total,1.);}`)
 const blur=pass2({src:{value:glow.texture},stepSize:{value:copy}},`varying vec2 v; uniform sampler2D src;uniform vec2 stepSize;
 void main(){vec3 col=texture2D(src,v).rgb*.22;
   col+=(texture2D(src,v+stepSize*1.35).rgb+texture2D(src,v-stepSize*1.35).rgb)*.251;
   col+=(texture2D(src,v+stepSize*3.1).rgb+texture2D(src,v-stepSize*3.1).rgb)*.10;
   col+=(texture2D(src,v+stepSize*5.25).rgb+texture2D(src,v-stepSize*5.25).rgb)*.039;
   gl_FragColor=vec4(col,1.);}`)
 const occlude=pass2({depth:{value:main.depthTexture},lens:{value:tangent},aspect:{value:1}},shadeShader)
 const resolve=pass2({src:{value:shade.texture}},resolveShader)
 const air=stratus(main.depthTexture)
 const heat=Array.from({length:2},()=>new T.Vector4()),heatBox=new T.Vector4()
 const lens=pass2({toneMappingExposure:{value:1},contactOn:{value:true},bloomOn:{value:true},cloudsOn:{value:true},cloudTime:{value:0},sunDir:{value:new T.Vector3()},rays:{value:new T.Matrix4()},origin:{value:new T.Vector3()},hazeColor:{value:new T.Color()},atmos:{value:new T.Vector3()},adapt:{value:0},exposure:{value:1},mist:{value:air.target.texture},weather:{value:0},src:{value:main.texture},lights:{value:glow.texture},glare:{value:wide.texture},contact:{value:contact.texture},depth:{value:main.depthTexture},pixel:{value:texel},speedLines:{value:0},clock:{value:0},heat:{value:heat},heatBox:{value:heatBox},heatPower:{value:0}},
 `varying vec2 v;uniform sampler2D src,depth,lights,glare,mist,contact;uniform float weather,adapt,speedLines,exposure,clock,heatPower;uniform bool contactOn,bloomOn,cloudsOn;uniform vec2 pixel;
 uniform vec4 heat[2],heatBox;
 #include <tonemapping_pars_fragment>
 uniform mat4 rays;uniform vec3 origin,atmos,hazeColor,sunDir;uniform float cloudTime;
 ${depthAt}
 float zAt(vec2 uv){return zOf(textureLod(depth,uv,0.).r);}
 // Refracting air behind a nozzle: a capsule on screen from the port to the
 // end of the plume. Nothing is displaced in front of the plume itself.
 vec2 shimmer(vec2 uv){
   float ratio=pixel.y/pixel.x;
   vec2 warp=vec2(0.);
   for(int i=0;i<2;i++){
     vec2 a=heat[i].xy,b=heat[i].zw-a;
     a.x*=ratio;b.x*=ratio;
     vec2 p=vec2(uv.x*ratio,uv.y)-a;
     float len=max(length(b),.0001),h=clamp(dot(p,b)/(len*len),0.,1.);
     float d=length(p-b*h)/(len*(.10+.16*h));
     if(d<1.){
       float fall=(1.-d*d);
       vec2 q=p*(26./len);
       warp+=vec2(sin(q.y*1.7+q.x+clock*31.)+.6*sin(q.y*3.1-clock*47.),cos(q.x*2.1-clock*37.+q.y))*fall*fall*(.25+.75*h)*(1.-h*h);
     }
   }
   return warp*heatPower*.0021;
 }
 // AgX-style curve in rec.709 with a little contrast put back. Bright gas and
 // signs roll off to white instead of clipping to one saturated primary.
 vec3 film(vec3 c){
   c=mat3(.8566,.1373,.1119, .0951,.7612,.0768, .0483,.1014,.8113)*c;
   c=clamp((log2(max(c,1e-8))+12.47393)/16.5,0.,1.);
   vec3 c2=c*c,c4=c2*c2;
   c=15.5*c4*c2-40.14*c4*c+31.96*c4-6.868*c2*c+.4298*c2+.1191*c-.00232;
   c=max(c,0.);c*=sqrt(c);
   c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.22);
   c=mat3(1.1271,-.1413,-.1413, -.1106,1.1578,-.1106, -.0165,-.0165,1.2519)*c;
   return pow(max(c,0.),vec3(2.2));
 }
 void main(){
   vec2 at=v;
   if(heatPower>.01&&all(greaterThan(v,heatBox.xy))&&all(lessThan(v,heatBox.zw)))at+=shimmer(v);
   vec3 c=texture2D(src,at).rgb;
   float z=zAt(at);
   // A rolling-shutter smear at the frame edge, only at full boost.
   vec2 q=v-.5;
   float rush=weather>=0.&&bloomOn?speedLines*smoothstep(.27,.66,length(q)):0.;
   if(rush>.04){
     vec2 pull=-q*rush*.009;
     c=(c*1.4+texture2D(src,v+pull).rgb*1.2+texture2D(src,v+pull*2.).rgb+texture2D(src,v+pull*3.).rgb*.7)/4.3;
   }
   if(contactOn&&z<280.){
     vec2 s=texture2D(contact,at).rg;
     if(abs(s.g-z)>.04+z*.02){
       // Only silhouettes need the four nearest samples.
       vec2 res=vec2(textureSize(contact,0)),b=at*res-.5;ivec2 f=ivec2(floor(b)),top=ivec2(res)-1;
       float best=1e9;
       for(int i=0;i<4;i++){
         vec2 n=texelFetch(contact,clamp(f+ivec2(i&1,i>>1),ivec2(0),top),0).rg;
         float e=abs(n.g-z);if(e<best){best=e;s=n;}
       }
     }
     // Occlusion removes sky light. Emitters and direct sun keep most of it.
     float l=dot(c,vec3(.2126,.7152,.0722));
     c*=mix(mix(vec3(s.r),vec3(1.),vec3(.05,.03,.02)),vec3(1.),smoothstep(.35,1.8,l)*.72);
   }
   if(weather>=0.&&z>16.){
     vec4 fog=cloudsOn?texture2D(mist,v)*smoothstep(16.,65.,z):vec4(0.);
     c=c*(1.-fog.a)+fog.rgb;
     vec3 ray=(rays*vec4(v*2.-1.,1.,1.)).xyz;
     float along=length(ray);
     float glow=max(0.,dot(ray/along,sunDir));
     if(z<2600.){
       // Aerial perspective. Blue is scattered out of a far facade first, and
       // the haze towards the sun is lit from behind. It thins with height.
       float mean=max(0.,origin.y+.5*ray.y*z);
       float path=z*along*exp(-mean*.0042);
       vec3 out3=exp(-path*mix(vec3(.00010,.00017,.00030),vec3(.00026),atmos.x));
       vec3 air=hazeColor*mix(vec3(.80,.94,1.16),vec3(1.),max(atmos.x,atmos.z));
       air+=mix(vec3(.30,.25,.17),vec3(.62,.29,.10),weather)*(1.-atmos.x)*(.55*pow(glow,5.)+.35*pow(glow,40.));
       c=c*out3+air*(1.-out3);
     }
     // A moving penumbra breaks up sunlit block faces under broken cloud.
     // Project the shadow plane along the same ray that lights the city.
     if(cloudsOn&&atmos.x>.018&&atmos.x<.992&&z<740.){
       vec3 surface=origin+z*ray;
       vec2 p=surface.xz+sunDir.xz*max(0.,260.-surface.y)/max(.15,sunDir.y);
       p+=cloudTime*vec2(2.7,1.1);
       float field=sin(p.x*.028+p.y*.014)*.38+sin(p.y*.041-p.x*.012)*.31+sin(p.x*.069+p.y*.008)*.18;
       float w=smoothstep(-.26,.32,field)*(.94-abs(atmos.x-.52)*1.78);
       c*=1.-w*.24*(1.-smoothstep(335.,740.,z))*(1.-smoothstep(205.,267.,surface.y));
     }
     // A shallow band of mist hangs over the river, thinning above the
     // roofs. Integrate the near and far heights separately so it is also
     // visible from a descending flight path.
     if(atmos.z>.004){
       float span=min(960.,z);
       float from=clamp(1.16-origin.y*.009,0.,1.);
       float to=clamp(1.16-(origin.y+ray.y*span)*.009,0.,1.);
       float opticalDepth=span*.0041*atmos.z*(from+to)*.5;
       c=mix(c,hazeColor*.93,.84*(1.-exp(-opticalDepth)));
     }
   }
   // In the first instant outside, daylight spills across distant surfaces.
   // Preserve the near silhouette and avoid brightening the whole picture.
   float farGate=adapt*smoothstep(8.,34.,z);
   c*=1.+farGate*.9;
   c+=vec3(1.,.80,.60)*(.05*farGate+.03*adapt)*smoothstep(.15,.83,v.y);
   if(bloomOn)c+=texture2D(lights,v).rgb*(.17+.16*adapt)+texture2D(glare,v).rgb*(.11+.1*adapt);
   if(weather<0.){
     // The armoury is lit and graded for its own fixed exposure.
     float lum=dot(c,vec3(.2126,.7152,.0722));
     c*=mix(vec3(.88,.96,1.12),vec3(1.11,1.025,.929),smoothstep(.044,.69,lum));
     c=mix(vec3(lum),c,1.08);
     gl_FragColor=vec4(ACESFilmicToneMapping(max(c,0.)),1.);
   }else{
     c*=exposure*(1.-.16*dot(q,q)*2.);
     c*=mix(vec3(1.),vec3(.95,.998,1.045),atmos.y);
     gl_FragColor=vec4(film(max(c,0.)),1.);
   }
   gl_FragColor=sRGBTransferOETF(gl_FragColor);
   if(speedLines>.002){
     float fade=smoothstep(.325,.643,length(q));
     if(fade>0.){
       float a=fract(atan(q.x*pixel.y/pixel.x,q.y)*5.729578);
       float streak=1.-smoothstep(.0,.021,a);
       streak+=.87*(1.-smoothstep(.0,.018,abs(a-.369)));
       gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.804,.949,1.),.034*streak*fade*speedLines);
     }
   }
   // Under one code value: hides banding in the sky, invisible as grain.
   gl_FragColor.rgb+=.0039*(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5);
   gl_FragColor.a=dot(gl_FragColor.rgb,vec3(.299,.587,.114));
 }`)
 const smooth=pass2({src:{value:plain.texture},pixel:{value:texel}},smoothShader)
 let w=0,h=0
 let clouds=2,occlusion=true,last=0,open=2.1
 // Speed streaks, edge blur and heat shimmer stay off for reduced motion.
 const calm=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
 const projected=new T.Vector3()
 function configure(v){
  const u=lens.uniforms
  u.bloomOn.value=v.bloom;u.contactOn.value=occlusion=v.occlusion
  clouds=v.clouds;u.cloudsOn.value=clouds>0
  const samples=Math.min(renderer.capabilities.maxSamples,v.aa)
  if(main.samples!==samples){
   main.dispose()
   main.samples=samples
  }
 }
 function pass(mat,target){
  quad.material=mat;renderer.setRenderTarget(target);renderer.render(full,eye)
 }
 function spread(a,b){
  blur.uniforms.src.value=a.texture;copy.set(1/a.width,0);pass(blur,b)
  blur.uniforms.src.value=b.texture;copy.set(0,1/a.height);pass(blur,a)
 }
 function haze(scene,camera,u){
  const source=scene.userData.heat
  u.heatPower.value=0
  if(!source||source.power<.01||calm?.matches)return
  for(let i=0;i<2;i++){
    projected.copy(source.from[i]).project(camera)
    if(projected.z>1||projected.z<-1)return
    heat[i].x=projected.x*.5+.5;heat[i].y=projected.y*.5+.5
    projected.copy(source.to[i]).project(camera)
    if(projected.z>1||projected.z<-1)return
    heat[i].z=projected.x*.5+.5;heat[i].w=projected.y*.5+.5
  }
  // Outside this rectangle the lens skips the haze altogether.
  heatBox.set(2,2,-1,-1)
  for(let i=0;i<2;i++){
    const e=heat[i],wide=.27*Math.hypot((e.z-e.x)*w/h,e.w-e.y),side=wide*h/w
    heatBox.x=Math.min(heatBox.x,e.x-side,e.z-side);heatBox.y=Math.min(heatBox.y,e.y-wide,e.w-wide)
    heatBox.z=Math.max(heatBox.z,e.x+side,e.z+side);heatBox.w=Math.max(heatBox.w,e.y+wide,e.w+wide)
  }
  u.heatPower.value=source.power
 }
 // The eye opens in the launch tube over about half a second and closes much
 // faster on the way out. Outside it follows the light set by the weather.
 function expose(scene,time,weather){
  const climate=scene.userData.climate,dt=Math.min(.1,Math.max(0,time-last))
  last=time
  const storm=climate.storm.value,want=scene.userData.inTunnel?4.6:T.MathUtils.lerp(2.5,2.9,weather)*(1+.12*storm)
  open+=(want-open)*(1-Math.exp(-dt*(want>open?5:8)))
  return open*(1-.15*(scene.userData.sunAdapt||0))
 }
 function render(scene,camera,strength=0,sway=0,weather=-1,time=0){
  const next=renderer.domElement,u=lens.uniforms
  if(w!==next.width||h!==next.height){
   w=next.width;h=next.height
   main.setSize(w,h);plain.setSize(w,h);glow.setSize(Math.ceil(w/4),Math.ceil(h/4));ping.setSize(glow.width,glow.height)
   wide.setSize(Math.ceil(w/16),Math.ceil(h/16));pong.setSize(wide.width,wide.height)
   shade.setSize(Math.ceil(w/2),Math.ceil(h/2));contact.setSize(shade.width,shade.height)
   texel.set(1/w,1/h)
  }
  u.speedLines.value=calm?.matches?0:scene.userData.speedLines||0
  renderer.setRenderTarget(main);renderer.render(scene,camera)
  const info={...renderer.info.render}
  u.adapt.value=scene.userData.sunAdapt||0
  u.weather.value=weather;u.clock.value=time%64;u.heatPower.value=0
  if(weather>=0){
    const climate=scene.userData.climate
    air.setup(camera,time,weather,w,h,climate,clouds)
    u.rays.value.copy(air.mat.uniforms.rays.value)
    u.cloudTime.value=climate.clock.value
    u.sunDir.value.copy(climate.sunDir.value)
    u.origin.value.copy(camera.position)
    u.hazeColor.value.copy(scene.fog.color)
    u.atmos.value.set(climate.storm.value,climate.rain.value,climate.mist.value)
    u.exposure.value=expose(scene,time,weather)
    haze(scene,camera,u)
    if(clouds)pass(air.mat,air.target)
  }
  if(occlusion){
   const e=camera.projectionMatrix.elements
   tangent.set(1/e[0],1/e[5]);occlude.uniforms.aspect.value=w/h
   pass(occlude,shade);pass(resolve,contact)
  }
  if(u.bloomOn.value){
   pass(bright,glow);spread(glow,ping)
   // The wide halo is a coarser second blur of the first one.
   blur.uniforms.src.value=glow.texture;copy.set(1/pong.width,0);pass(blur,pong)
   blur.uniforms.src.value=pong.texture;copy.set(0,1/pong.height);pass(blur,wide)
  }
  u.toneMappingExposure.value=renderer.toneMappingExposure
  pass(lens,plain);pass(smooth,null)
  return info
 }
 function warmClouds(scene,camera){
  // Every pass, also those the present level leaves out: the governor can
  // switch them on in mid-flight, and then nothing may be left to compile.
  const prior=renderer.getRenderTarget()
  try{
    air.setup(camera,0,0,w,h,scene.userData.climate,clouds||1)
    pass(air.mat,air.target)
    pass(occlude,shade);pass(resolve,contact);pass(bright,glow);spread(glow,ping);pass(smooth,ping)
  }finally{renderer.setRenderTarget(prior)}
 }
 return {render,configure,warmClouds}
}
