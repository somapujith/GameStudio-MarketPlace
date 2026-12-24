import * as T from 'three'
import {load} from './stream.js'
import {linkArchitecture,cityUniforms} from './architecture21.js'
import {sweeper} from './sweep36.js'
import {burn} from './scorch.js'
import {site} from './runway.js'

// The home tower: a supplied model ("Avengers Tower 001" by Leo.Leung, CC BY 4.0) prepared by scripts/iron-warrior/tower.py.
// It is a landmark, not a stack of storeys: it takes scorch marks and sheds glass, but it does not come down.
const file=typeof __TOWER36__==='undefined'?null:__TOWER36__
let data
export async function prepareTower(){if(file)data=read(await load(file))}
function read(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset),length=view.getUint32(4,true)
  const head=JSON.parse(new TextDecoder().decode(bytes.subarray(8,8+length))),start=bytes.byteOffset+8+length
  const pick=(Type,at,n)=>new Type(bytes.buffer.slice(start+at,start+at+n*Type.BYTES_PER_ELEMENT))
  for(const p of Object.values(head.parts)){
    p.pos=pick(Uint16Array,p.pos,p.count*4);p.nor=pick(Int8Array,p.nor,p.count*4)
    p.idx=pick(p.wide?Uint32Array:Uint16Array,p.idx,p.tris*3)
    if(p.pane!==undefined)p.pane=pick(Uint16Array,p.pane,p.count*4)
    if(p.col!==undefined)p.col=pick(Uint8Array,p.col,p.count*4)
  }
  return head
}

const glassHead=`
uniform sampler2D citySky;varying vec4 vPane;varying vec3 faceWorld,faceDir;
// Light of one room seen through its window: the ray is followed to the wall, floor or ceiling it meets.
vec3 room(vec3 at,vec3 ray,vec3 size,vec2 id,float kind,float lit){
  vec3 far=(step(0.,ray)*size-at)/(ray+vec3(equal(ray,vec3(0.)))*1e-5);
  float d=min(min(far.x,far.y),far.z);
  vec3 p=at+ray*d,q=p/size;
  float h=bayNoise(id+3.1),depth=1.-.55*q.z;
  vec3 wall=mix(vec3(.50,.45,.39),vec3(.40,.44,.48),step(.5,h)),c;
  if(kind>1.5)wall=vec3(.42,.30,.19)*(.72+.28*step(.5,fract(p.x*1.4)))+vec3(.06);
  else if(kind>.5)wall=vec3(.46,.37,.28);
  if(d==far.y&&ray.y>0.){
    // ceiling: rows of light panels
    float strip=smoothstep(.36,.32,abs(fract(p.z*(kind>.5?.34:.5))-.5))*smoothstep(.47,.44,abs(fract(p.x*.42)-.5));
    c=vec3(.42)+strip*vec3(3.4,3.0,2.5)*lit;
  }else if(d==far.y){
    c=kind>1.5?vec3(.36,.34,.31)*(1.-.12*step(.96,max(fract(p.x*.5),fract(p.z*.5)))):vec3(.16,.17,.19);
    c+=vec3(.30,.26,.2)*lit*smoothstep(.55,0.,abs(fract(p.x*.42)-.5))*.5;
  }else{
    c=wall*(.55+.45*q.y);
    // desks, shelves and people-high furniture against the back wall
    float block=step(q.y,.18+.2*bayNoise(floor(vec2(p.x*.8+p.z*.6,h*9.))+id));
    c=mix(c,c*.28,block*(kind>1.5?0.:1.));
    if(kind>1.5&&d==far.z){
      // the lobby's back wall carries the reactor disc and a light slot over the desk
      vec2 e=(p.xy-vec2(size.x*.5,5.6));float r=length(e);
      c+=vec3(.55,.85,1.15)*3.2*(smoothstep(.09,.03,abs(r-1.5))+smoothstep(.36,.2,r))+vec3(1.,.74,.42)*2.2*smoothstep(.06,.0,abs(p.y-3.))*step(abs(e.x),5.);
      c=mix(c,vec3(.05,.045,.04),step(p.y,1.15)*step(abs(e.x),3.6));
    }
  }
  return c*depth*(.10+lit*(kind>1.5?1.25:.95));
}
vec3 skyAt(vec3 ray,float lod){
  float high=smoothstep(.02,.81,ray.y);
  vec3 dome=mix(mix(vec3(.80,.83,.87),vec3(.90,.56,.36),buildingDusk),mix(vec3(.225,.375,.585),vec3(.165,.205,.315),buildingDusk),high);
  vec2 uv=vec2(atan(ray.x,-ray.z)*.159154943+.678,.5+max(0.,asin(clamp(ray.y,-1.,1.))-.047)*.318309886);
  dome=mix(dome,textureLod(citySky,uv,lod).rgb,.74*(1.-.72*buildingDusk));
  return mix(dome,vec3(.288,.344,.389)*(1.-.41*high),clamp(buildingStorm,0.,1.)*.87);
}
`
const glassBody=`
  float kind=floor(vPane.z/256.),seed=floor(vPane.w/256.);
  vec2 panes=mod(vPane.zw+.25,256.)-.25,uv=vPane.xy/400.,q=fract(uv),cell=floor(uv);
  vec2 wide=clamp(fwidth(uv),1e-4,1.);
  vec3 n=normalize(faceDir),view=normalize(faceWorld-cameraPosition);
  if(dot(n,view)>0.)n=-n;
  vec3 along=normalize(abs(n.y)>.98?vec3(1.,0.,0.):cross(vec3(0.,1.,0.),n)),rise=cross(n,along);
  vec3 unit=kind>1.5&&kind<2.5?vec3(1.6,9.6,1.):kind>.5&&kind<1.5?vec3(2.6,6.6,1.):vec3(1.5,4.9,1.);
  // Frames: slim uprights, a sill and a head per storey, a dark joint around each large panel. All of them thin out
  // smoothly below a pixel, so a far wall settles to its average tone instead of sparkling.
  float slim=kind>2.5?.03:.028,up=1.-smoothstep(slim,slim+wide.x*1.1,min(q.x,1.-q.x));
  up*=min(1.,slim*2.2/wide.x);
  float sill=kind<.5?.20:.02,fy=wide.y;
  float bar=(1.-smoothstep(.007,.007+fy,abs(q.y-sill)))*min(1.,.016/fy)+(1.-smoothstep(.010,.010+fy,min(q.y,1.-q.y)))*min(1.,.024/fy);
  vec2 rim=min(uv,panes-uv)*unit.xy;vec2 soft=wide*unit.xy;
  float joint=max((1.-smoothstep(.05,.05+soft.x,rim.x))*min(1.,.10/soft.x),(1.-smoothstep(.05,.05+soft.y,rim.y))*min(1.,.10/soft.y));
  float solid=clamp(max(up,bar),0.,1.),spandrel=kind<.5?1.-smoothstep(sill-fy,sill+fy,q.y):0.;
  float clear=(1.-solid)*(1.-joint);
  float tone=bayNoise(cell+seed),face=max(0.,-dot(view,n));
  // Panes are never perfectly flat: each one leans a little and bows towards its edges.
  vec2 lean=(vec2(tone,bayNoise(cell.yx+seed*1.7))-.5)*.013+(q-.5)*vec2(.010,.007);
  lean*=1.-smoothstep(.2,.7,max(wide.x,wide.y));
  vec3 mirror=normalize(reflect(view,n)+along*lean.x+rise*lean.y);
  float fres=pow(1.-face,5.),coat=mix(kind>.5&&kind<2.5?.13:.36,1.,fres);
  vec3 above=skyAt(mirror,1.2+2.*smoothstep(.1,.6,wide.x));
  // Buildings around the tower, by compass direction, sink as the eye climbs.
  float heading=atan(mirror.x,mirror.z)*17.,block=floor(heading);
  float roof=.05+.30*bayNoise(vec2(block,4.))*bayNoise(vec2(block,9.))-faceWorld.y*.0011,wideTop=max(.012,fwidth(mirror.y));
  vec3 town=mix(vec3(.115,.140,.175),vec3(.225,.205,.185),bayNoise(vec2(block,2.)))*(1.-.45*buildingDusk)*(.72+.28*step(.5,fract(mirror.y*46.)));
  town+=vec3(1.,.66,.34)*buildingDusk*step(.86,bayNoise(floor(vec2(heading*7.,mirror.y*60.))))*.8;
  town=mix(town,above*.5,.34);
  vec3 world=mix(town,above,smoothstep(roof-wideTop,roof+wideTop,mirror.y));
  float sun=max(0.,dot(mirror,normalize(sunHeading)));
  world+=vec3(1.,.82,.60)*(pow(sun,90.)*.7+pow(sun,900.)*9.)*(1.-clamp(buildingStorm,0.,1.));
  vec3 tint=mix(vec3(.74,.90,1.),vec3(1.),fres);
  vec3 inside=vec3(0.);
  if(clear>.01&&kind<2.5){
    float across=kind>1.5?panes.x:kind>.5?panes.x:4.;
    vec3 size=vec3(across*unit.x,unit.y,kind>1.5?11.:kind>.5?13.:6.5);
    vec2 id=vec2(floor(uv.x/across),cell.y)+seed*vec2(1.3,2.9);
    float awake=bayNoise(id+7.7),lit=kind>.5?1.:smoothstep(0.,.08,mix(.30,.60,buildingDusk)-awake);
    vec3 at=vec3(mod(uv.x,across)*unit.x,q.y*unit.y,0.),ray=vec3(dot(view,along),dot(view,rise),max(.06,face));
    vec3 seen=room(at,ray,size,id,kind,lit);
    // Far away the furniture is smaller than a pixel. Keep only the glow of the lit rooms.
    float fine=1.-smoothstep(.22,.55,max(wide.x*.5,wide.y));
    seen=mix(vec3(.10,.095,.09)+vec3(.62,.50,.36)*lit,seen,fine);
    float blind=kind<.5?step(.72,tone)*step(1.-.55*bayNoise(id+cell.x),(q.y-sill)/(1.-sill)):0.;
    seen=mix(seen,vec3(.40,.39,.37)*(.25+.55*lit)*(.9+.1*step(.5,fract(q.y*34.))),blind*fine);
    inside=seen*(kind>.5?vec3(.92,.94,.90):vec3(.46,.55,.60))*(1.-spandrel)*(1.-coat);
  }
  vec4 burned=scorched(faceWorld);
  vec3 frameTone=mix(vec3(.105,.115,.125),vec3(.030,.034,.040),joint);
  vec3 behind=kind>2.5?vec3(.018,.026,.050)*(1.+.5*step(.5,fract(uv.x*6.))):mix(vec3(.020,.030,.038),vec3(.040,.058,.072),spandrel);
  diffuseColor.rgb=mix(frameTone,behind,clear)*burned.a;
  totalEmissiveRadiance+=burned.rgb+burned.a*(clear*(inside*mix(1.,1.35,buildingDusk)+world*tint*coat*(kind>2.5?.55:1.))+(1.-clear)*world*.10);
`
export function createTower(scene,field){
  if(!data)return null
  const {lo,hi,parts,far}=data,group=new T.Group(),scale=new T.Vector3(...hi).sub(new T.Vector3(...lo))
  group.name='Home tower'
  const make=(p,material,extra,name)=>{
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.BufferAttribute(p.pos,4,true));g.setAttribute('normal',new T.BufferAttribute(p.nor,4,true))
    g.setAttribute(name,extra);g.setIndex(new T.BufferAttribute(p.idx,1))
    g.boundingBox=new T.Box3(new T.Vector3(),new T.Vector3(1,1,1));g.boundingSphere=g.boundingBox.getBoundingSphere(new T.Sphere())
    const mesh=new T.Mesh(g,material);mesh.name='Home tower / '+name
    // Positions are stored as a share of the bounding box; normals are already in metres' space.
    mesh.position.set(site.x+lo[0],lo[1],site.z+lo[2]);mesh.scale.copy(scale);mesh.updateMatrixWorld(true);mesh.matrixAutoUpdate=false
    mesh.receiveShadow=true;group.add(mesh)
    return mesh
  }
  // The box is not a cube, so the usual normal matrix would tilt every normal. Undo it before three.js applies it.
  const upright=shader=>{shader.uniforms.boxScale={value:scale};shader.vertexShader='uniform vec3 boxScale;\n'+shader.vertexShader.replace('#include <beginnormal_vertex>','vec3 objectNormal=normal*boxScale;')}
  const world=`#include <begin_vertex>\nfaceWorld=(modelMatrix*vec4(position,1.)).xyz;faceDir=normal;`

  const glass=new T.MeshLambertMaterial()
  glass.onBeforeCompile=shader=>{
    upright(shader);linkArchitecture(shader,scene,field);shader.uniforms.citySky={value:scene.userData.steelSky}
    shader.vertexShader='attribute vec4 pane;varying vec4 vPane;varying vec3 faceWorld,faceDir;\n'+shader.vertexShader.replace('#include <begin_vertex>',world+'vPane=pane;')
    shader.fragmentShader=cityUniforms+glassHead+shader.fragmentShader.replace('#include <map_fragment>',glassBody)
  }
  const metal=new T.MeshStandardMaterial({vertexColors:true,metalness:.72,roughness:.4})
  metal.onBeforeCompile=shader=>{
    upright(shader);linkArchitecture(shader,scene,field)
    shader.vertexShader='varying vec3 faceWorld,faceDir;\n'+shader.vertexShader.replace('#include <begin_vertex>',world)
    shader.fragmentShader='varying vec3 faceWorld,faceDir;\n'+cityUniforms+shader.fragmentShader
      .replace('#include <color_fragment>',`
        diffuseColor.rgb*=pow(vColor.rgb,vec3(2.2));
        // Weather: faint vertical streaks on walls, cloudy patches on decks. Both average out with distance.
        vec3 a=abs(faceDir);vec2 w=a.y>.6?faceWorld.xz*1.7:vec2((faceWorld.x+faceWorld.z)*3.1,faceWorld.y*.16);
        vec2 i=floor(w),f=smoothstep(0.,1.,fract(w));
        float cloud=mix(mix(bayNoise(i),bayNoise(i+vec2(1.,0.)),f.x),mix(bayNoise(i+vec2(0.,1.)),bayNoise(i+vec2(1.,1.)),f.x),f.y);
        cloud=mix(cloud,.5,smoothstep(.25,.8,max(fwidth(w).x,fwidth(w).y)));
        diffuseColor.rgb*=a.y>.6?.95+.10*cloud:.88+.22*cloud;
        // Cladding: dark joints between the sheets, each sheet a touch lighter or darker than the next.
        vec2 sheet=a.y>.6?faceWorld.xz/vec2(2.36,2.36):vec2((a.x>a.z?faceWorld.z:faceWorld.x)/2.9,faceWorld.y/4.72);
        vec2 sw=max(fwidth(sheet),1e-4),sq=abs(fract(sheet)-.5);
        vec2 seam=smoothstep(.5-.006-sw,.5-.006+sw*.2,sq)*min(vec2(1.),.012/sw);
        float joint=max(seam.x,seam.y)*step(vColor.a,.7),near=1.-smoothstep(.15,.5,max(sw.x,sw.y));
        diffuseColor.rgb*=(1.-.62*joint)*(1.+near*step(vColor.a,.7)*.16*(bayNoise(floor(sheet)+17.)-.5));
        vec4 burned=scorched(faceWorld);diffuseColor.rgb*=burned.a;totalEmissiveRadiance+=burned.rgb;`)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=clamp(vColor.a+.16*(cloud-.5)+.10*near*(bayNoise(floor(sheet)+5.)-.5)+.3*joint-.12*buildingWet,.12,1.);')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=vColor.a>.7?0.:metalness;')
  }
  const lights=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
  lights.onBeforeCompile=shader=>{
    shader.uniforms.buildingDusk=scene.userData.climate?.dusk||{value:0}
    shader.fragmentShader='uniform float buildingDusk;\n'+shader.fragmentShader.replace('#include <color_fragment>','diffuseColor.rgb=pow(vColor.rgb,vec3(2.2))*vColor.a*mix(2.2,5.2,buildingDusk);')
  }
  const colors=p=>new T.BufferAttribute(p.col,4,true)
  const panes=make(parts.glass,glass,new T.BufferAttribute(parts.glass.pane,4),'pane')
  const steel=make(parts.metal,metal,colors(parts.metal),'color')
  make(parts.light,lights,colors(parts.light),'color')
  panes.castShadow=steel.castShadow=true
  // Bolts, rails and lamps come last in the index. They are left out of the shadow map and of distant views.
  const centre=new T.Vector3(site.x,120,site.z-10),all=parts.metal.idx.length
  steel.onBeforeRender=(_r,_s,camera)=>steel.geometry.setDrawRange(0,camera.position.distanceToSquared(centre)>260**2?far:all)
  steel.onBeforeShadow=()=>steel.geometry.setDrawRange(0,far)
  scene.add(group)

  // One collision mesh: every pane and all larger metal parts, in world metres.
  const xyz=new Float32Array((parts.glass.count+parts.metal.count)*3),index=new Uint32Array(parts.glass.idx.length+far)
  let at=0
  for(const p of [parts.glass,parts.metal])for(let i=0;i<p.count;i++)for(let k=0;k<3;k++)xyz[at++]=lo[k]+scale.getComponent(k)*p.pos[i*4+k]/65535+(k===0?site.x:k===2?site.z:0)
  index.set(parts.glass.idx);for(let i=0;i<far;i++)index[parts.glass.idx.length+i]=parts.metal.idx[i]+parts.glass.count
  const shape=sweeper(xyz,index),probe=[new T.Vector3(1,0,0),new T.Vector3(0,1,0),new T.Vector3(0,0,1)]
  return {
    ray(o,d,far,r=0){
      const distance=shape.sweep(o,d,far,r)
      if(distance<0)return null
      return {point:o.clone().addScaledVector(d,distance),normal:shape.normal(new T.Vector3()),distance,id:-1,building:true,moving:false}
    },
    /** Marks a blast on the wall. True when the tower was in reach. */
    mark(p,r){
      if(p.x<site.x+lo[0]-r||p.x>site.x+hi[0]+r||p.z<site.z+lo[2]-r||p.z>site.z+hi[2]+r||p.y>hi[1]+r)return false
      for(const d of probe)for(const s of [1,-1]){
        const n=d.clone().multiplyScalar(s)
        if(shape.sweep(p.clone().addScaledVector(n,-.3),n,Math.min(r,3)+.3)>=0){burn(p,Math.min(2.2,.5+r*.16));return true}
      }
      return false
    },
  }
}
