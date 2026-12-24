import * as T from 'three'
import baked from '../models/generated/thrust32-data.js'
// Every nozzle reports its state here once a frame, so the light on the suit,
// the ground wash and the heat haze follow the gas that is actually drawn.
export const jets=[]
let shared
function nozzleGeometry(){
 if(shared)return shared
 const g=new T.BufferGeometry(),pts=[],open=[],zones=[]
 for(let i=0;i<baked.faces.length;i++){
   const j=baked.faces[i]
   pts.push(...baked.rest[j]);open.push(...baked.open[j])
   zones.push(baked.groups[Math.floor(i/3)])
 }
 g.setAttribute('position',new T.Float32BufferAttribute(pts,3))
 g.setAttribute('spread',new T.Float32BufferAttribute(open,3))
 g.setAttribute('zone',new T.Uint8BufferAttribute(zones,1))
 g.boundingSphere=new T.Sphere(new T.Vector3(),1.45)
 shared=g
 return g
}
// The box only bounds the camera rays. A white-hot supersonic core with
// standing shock cells sits inside a coloured mixing layer, which is torn
// into tongues by the turbulence field as it slows down.
export function plume32(uniforms,label){
 const core=new T.ShaderMaterial({
  name:label,transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms,
  vertexShader:`
    varying vec3 entry,eye;
    varying float range;
    void main(){
      entry=position;
      mat3 basis=mat3(modelViewMatrix);
      // Keep the near-facing tail inside the camera frustum during close
      // fly-bys. Only foreshorten a column that would hit the lens.
      float headroom=max(.05,-modelViewMatrix[3].z-.35);
      basis[1]*=min(1.,headroom/max(.001,-basis[1].z));
      vec3 scale2=vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
      eye=(-modelViewMatrix[3].xyz*basis)/scale2;
      vec4 mv=vec4(basis*position+modelViewMatrix[3].xyz,1.);
      range=-mv.z;
      gl_Position=projectionMatrix*mv;
    }`,
  fragmentShader:`
    precision highp sampler3D;
    varying vec3 entry,eye;
    varying float range;
    uniform sampler3D noiseField;
    uniform float t,intensity,pulse,boost,flash,onset;
    uniform int taps;uniform vec2 shear;
    uniform vec3 tint;
    void main(){
      vec3 dir=normalize(entry-eye);
      vec3 farPlane=mix(vec3(-1.9,-1.,-1.9),vec3(1.9,0.,1.9),step(vec3(0.),dir));
      vec3 spans=abs(farPlane-entry)/max(abs(dir),vec3(.00001));
      float inside=min(min(spans.x,spans.y),spans.z);
      vec3 delta=dir*(inside/float(taps));
      vec3 p=entry+.5*delta;
      vec3 energy=vec3(0.);
      float cells=pulse*.17+1.6*boost;
      for(int i=0;i<taps;i++){
        float f=clamp(-p.y,0.,1.);
        vec2 stream=p.xz-shear*f*f;
        float mixing=smoothstep(.06,.85,f),reach=1.25+.75*mixing;
        // Most of the box is empty air: no noise is read there.
        if(f>.985||dot(stream,stream)>reach*reach){p+=delta;continue;}
        vec3 q=vec3(stream*2.3,f*(6.+boost*9.)-t*(10.+boost*6.));
        vec4 n=texture(noiseField,q/32.)-.5;
        vec4 d=taps<=4?vec4(0.):texture(noiseField,(q*2.6+vec3(2.,8.,.7*t))/32.)-.5;
        float r=length(stream+(.04+.82*mixing)*(n.rg+.5*d.rg));
        // Shock cells: the core necks at each node, where the gas recompresses
        // into a bright disc. The train shortens as the jet loses pressure.
        float s=abs(sin(3.14159*(f*cells*(1.+.35*f)+.02*sin(t*61.))));
        float neck=(.60-.40*f)*(.52-.12*boost+(.48+.12*boost)*s);
        float wake=f-.9+.88*onset,front=onset*exp(-160.*wake*wake);
        float hot=exp(-2.4*r*r/max(.004,neck*neck))*(1.-smoothstep(.38,.92,f+.35*n.a));
        float node=(1.-s)*(1.-s);
        float disc=exp(-r*r*(17.+30.*f))*node*node*(1.-s)*(1.-smoothstep(.55,.95,f));
        // Entrained gas. Noise eats the envelope from outside in.
        float skin=.70+.34*mixing;
        float body=exp(-1.9*r*r/(skin*skin));
        float torn=smoothstep(-.02,.62,.92-f*1.02+(1.0+.5*mixing)*(n.b+.6*d.b));
        float rim=r-neck*1.32-.07,sheet=exp(-26.*rim*rim)*(1.-f)*(.35+.4*boost);
        energy.x+=hot*(1.+front*2.)+disc*(.25+1.9*boost);
        energy.y+=(body*(.60+.25*boost+front)+sheet)*torn*(1.-smoothstep(.72,1.,f));
        energy.z+=body*torn*mixing;
        p+=delta;
      }
      energy*=inside*(1.+.8*dir.y*dir.y)/float(taps);
      vec3 cool=tint*mix(vec3(1.),tint,.30);
      vec3 gas=mix(tint,vec3(.76,.98,1.),flash*.73+onset*.19);
      vec3 radiance=mix(vec3(1.),gas,.13)*(1.-exp(-energy.x*2.5))*(1.7+.9*boost)
        +mix(gas,cool,clamp(energy.z/max(.001,energy.y),0.,1.))*(1.-exp(-energy.y*1.15))*1.3;
      gl_FragColor=vec4(radiance,intensity*smoothstep(.03,.34,range));
    }`
 })
 // Light scattered in the lens around the port itself. No horizontal flare.
 const flare=new T.ShaderMaterial({
  name:'Nozzle bloom',transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms,
  vertexShader:`varying vec2 xy;
    void main(){
      // Only the part of the quad that carries visible light is drawn.
      xy=(uv*2.-1.)*.7;
      vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);
      p.xy+=position.xy*.7*length(modelMatrix[0].xyz);
      gl_Position=projectionMatrix*p;
    }`,
  fragmentShader:`varying vec2 xy;
    uniform vec3 tint;
    uniform float intensity,boost;
    void main(){
      float r2=dot(xy,xy);
      vec3 halo=.7*mix(vec3(1.),tint,.2)*exp(-r2*130.)+tint*(.34*exp(-r2*22.)+(.05+.05*boost)*exp(-r2*5.));
      gl_FragColor=vec4(halo*(1.-smoothstep(.22,.49,r2)),intensity);
    }`
 })
 return {core,flare}
}
// One upload for all mounts. Interpolate the Blender actuator in its own
// clock so a change of costume or thrust cannot skip the opening motion.
export function nozzle32(group,u,hand){
 const deployment={value:0}
 const material=new T.ShaderMaterial({
  name:'Vector / segmented iris',uniforms:{...u,deployment},
  vertexShader:`
    uniform float deployment;
    attribute vec3 spread;
    attribute float zone;
    varying float region;
    varying vec3 v;
    void main(){
      vec4 mv=modelViewMatrix*vec4(mix(position,spread,deployment),1.);
      region=zone;v=mv.xyz;
      gl_Position=projectionMatrix*mv;
    }`,
  fragmentShader:`
    varying vec3 v;
    varying float region;
    uniform vec3 tint;
    uniform float intensity,boost;
    void main(){
      vec3 n=normalize(cross(dFdx(v),dFdy(v)));
      vec3 eye=normalize(-v);
      float rim=pow(1.-clamp(dot(n,eye),0.,1.),3.);
      vec3 ref=reflect(-eye,n);
      float side=smoothstep(-.4,.8,n.y);
      float strip=pow(max(0.,1.-abs(ref.y-.32)),11.);
      vec3 steel=vec3(.11,.15,.22)*(.48+side)+vec3(.8,.96,1.)*(strip*.53+rim*.38);
      vec3 body=steel*(region<.5?.22:region<1.5?1.32:.58)+tint*.08*intensity;
      if(region>2.5)body=(tint*2.+vec3(.29,.33,.41))*intensity*(.67+.55*boost);
      gl_FragColor=vec4(body,1.);
    }`
 })
 const mesh=new T.Mesh(nozzleGeometry(),material)
 mesh.name=hand?'Palm iris':'Heel iris'
 // Hardware stays on the boot/glove even as the gas axis swivels.
 // The auxiliary drive uses its own scaled mount.
 const anchor=group.parent
 const aux=anchor.name==='Comet afterburner'
 const mount=aux?anchor:anchor.parent
 mount.add(mesh)
 mesh.visible=false
 let age=0,last=-1,live=false
 const report={group,hand,aux,thrust:0,boost:0,length:0,tint:u.tint.value}
 jets.push(report)
 return function actuate(t,thrust,boost,width,length){
   report.thrust=width?thrust:0;report.boost=boost;report.length=length
   if(!width){live=false;mesh.visible=false;age=0;return}
   const dt=live?Math.min(1/15,Math.max(0,t-last)):0
   last=t;live=true;age=Math.min(.4,age+dt)
   const frame=age*60,lo=Math.floor(frame)
   const k=T.MathUtils.lerp(baked.curve[lo],baked.curve[Math.min(lo+1,24)],frame-lo)
   deployment.value=k*(.52+.25*boost+.2*Math.min(1,thrust))
   u.onset.value=1-T.MathUtils.smoothstep(age,.03,.24)
   mesh.visible=u.taps.value>4
   const size=(hand?.034:.058)*T.MathUtils.smoothstep(thrust,.02,.22)
   mesh.scale.setScalar(size)
   if(!aux){
    mesh.position.copy(anchor.position)
    // The local palm normal follows -Z. The boot is already aligned to -Y.
    mesh.quaternion.copy(anchor.quaternion)
    if(hand)mesh.rotateX(Math.PI*.5)
   }
 }
}
