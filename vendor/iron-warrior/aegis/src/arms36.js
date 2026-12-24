import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// Eight robot arms on two rails beside the walkway. Every arm is a carriage, two links, a wrist and three fingers;
// all of them are drawn with one instanced mesh per part.
export const COUNT=8,UPPER=1.32,FORE=1.24,HEIGHT=.62,GRIP=.34
const {cos,sin,PI,max,min,abs,sqrt,acos}=Math
const STEEL=[.42,.45,.48,.32],DARK=[.055,.062,.072,.42],PALE=[.62,.64,.66,.28],GOLD=[.55,.34,.09,.3],CABLE=[.02,.02,.022,.7]
function paint(g,c){
  const n=g.attributes.position.count,a=new Float32Array(n*4)
  for(let i=0;i<n;i++)a.set(c,i*4)
  g.deleteAttribute('uv');g.setAttribute('color',new T.BufferAttribute(a,4))
  return g.index?g.toNonIndexed():g
}
const box=(w,h,d,x,y,z,c,r=.02)=>paint(new RoundedBoxGeometry(w,h,d,2,r).translate(x,y,z),c)
const rod=(r,h,x,y,z,c,axis='y',r2=r,n=18)=>{const g=new T.CylinderGeometry(r2,r,h,n);if(axis==='x')g.rotateZ(PI/2);if(axis==='z')g.rotateX(PI/2);return paint(g.translate(x,y,z),c)}
function shapes(){
  const base=mergeGeometries([box(.44,.2,.62,0,.1,0,DARK,.03),box(.36,.1,.5,0,.24,0,STEEL,.03),rod(.17,.16,0,.36,0,DARK,'y',.15,24),rod(.182,.03,0,.31,0,GOLD,'y',.182,24),
    box(.05,.34,.2,.12,.52,0,STEEL),box(.05,.34,.2,-.12,.52,0,STEEL),rod(.115,.34,0,HEIGHT,0,DARK,'x',.115,24),rod(.06,.36,0,HEIGHT,0,PALE,'x')])
  // Links point along +y from their joint.
  const link=(l,w,taper)=>mergeGeometries([box(w*.4,l-.2,w,.066,l/2,0,PALE,.025),box(w*.4,l-.2,w,-.066,l/2,0,PALE,.025),box(.09,l*.5,w*.74,0,l*.46,0,DARK,.02),
    rod(.034,l*.62,0,l*.42,w*.78,DARK),rod(.019,l*.4,0,l*.8,w*.78,PALE),rod(.012,l*.86,.07,l*.5,-w*.62,CABLE),rod(.012,l*.86,-.07,l*.5,-w*.62,CABLE),
    rod(.1*taper,.25,0,l,0,DARK,'x',.1*taper,24),rod(.052*taper,.28,0,l,0,GOLD,'x'),box(.03,.12,w*.6,.1,l*.3,0,GOLD,.01),box(.03,.12,w*.6,-.1,l*.3,0,GOLD,.01)])
  const wrist=mergeGeometries([rod(.062,.13,0,.065,0,DARK,'y',.055),rod(.07,.03,0,.075,0,GOLD,'y',.07),rod(.088,.07,0,.16,0,STEEL,'y',.075,24),rod(.045,.05,0,.21,0,DARK,'y',.03)])
  const finger=mergeGeometries([box(.032,.13,.036,0,.055,.012,STEEL,.01),box(.026,.12,.03,0,.165,.004,PALE,.009),box(.03,.03,.026,0,.215,-.016,DARK,.006),rod(.017,.05,0,0,0,DARK,'x')])
  const glow=mergeGeometries([paint(new T.TorusGeometry(.08,.008,8,28).rotateX(PI/2).translate(0,.198,0),PALE)])
  return {base,upper:link(UPPER,.17,1),fore:link(FORE,.13,.86),wrist,finger,glow}
}
export function makeArms(scene,upgrade){
  const parts=shapes(),steel=new T.MeshStandardMaterial({vertexColors:true,metalness:.86,roughness:.36,envMapIntensity:1.15})
  steel.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <color_fragment>','diffuseColor.rgb*=vColor.rgb;').replace('#include <roughnessmap_fragment>','float roughnessFactor=vColor.a;')}
  const lamp=new T.MeshBasicMaterial({color:0xffffff,toneMapped:true}),group=new T.Group();group.name='Landing pad arms';group.visible=false
  const mesh=(g,n,m=steel)=>{const o=new T.InstancedMesh(g,m,n);o.frustumCulled=false;o.castShadow=m===steel;o.receiveShadow=m===steel;group.add(o);return o}
  const M={base:mesh(parts.base,COUNT),upper:mesh(parts.upper,COUNT),fore:mesh(parts.fore,COUNT),wrist:mesh(parts.wrist,COUNT),finger:mesh(parts.finger,COUNT*3),glow:mesh(parts.glow,COUNT,lamp)}
  for(let i=0;i<COUNT;i++)M.glow.setColorAt(i,new T.Color(1,1,1))
  scene.add(group)
  const Y=new T.Vector3(0,1,0),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),d=new T.Vector3(),e=new T.Vector3(),q=new T.Quaternion(),r=new T.Quaternion(),m=new T.Matrix4(),one=new T.Vector3(1,1,1),ink=new T.Color()
  const basis=new T.Matrix4()
  // A frame whose y follows `y` and whose x stays close to `side`.
  function face(y,side,out){a.copy(side).addScaledVector(y,-side.dot(y));if(a.lengthSq()<1e-6)a.set(y.z,0,-y.x);a.normalize();b.crossVectors(a,y);return out.setFromRotationMatrix(basis.makeBasis(a,y,b))}
  /** foot: carriage position; tip: where the fingertips meet; aim: unit vector the hand points along; open: 0..1; spin; light: colour strength */
  function pose(i,foot,tip,aim,open,spin,light){
    m.compose(foot,q.identity(),one);M.base.setMatrixAt(i,m)
    const shoulder=c.copy(foot);shoulder.y+=HEIGHT
    const wrist=d.copy(tip).addScaledVector(aim,-GRIP),reach=e.subVectors(wrist,shoulder)
    let l=reach.length();const far=UPPER+FORE-.015
    if(l>far){reach.multiplyScalar(far/l);l=far;wrist.copy(shoulder).add(reach)}
    l=max(l,.35)
    // The elbow stands up and a little outwards, away from the walkway.
    const along=reach.clone().normalize(),lift=new T.Vector3(Math.sign(foot.x-tip.x)*.45,1,0);lift.addScaledVector(along,-lift.dot(along)).normalize()
    const k=(UPPER*UPPER+l*l-FORE*FORE)/(2*UPPER*l),bend=acos(max(-1,min(1,k)))
    const up=along.clone().multiplyScalar(cos(bend)).addScaledVector(lift,sin(bend)),elbow=shoulder.clone().addScaledVector(up,UPPER)
    const hinge=new T.Vector3().crossVectors(along,lift).normalize()
    m.compose(shoulder,face(up,hinge,q),one);M.upper.setMatrixAt(i,m)
    const low=wrist.clone().sub(elbow).normalize()
    m.compose(elbow,face(low,hinge,q),one);M.fore.setMatrixAt(i,m)
    face(aim,hinge,q).multiply(r.setFromAxisAngle(Y,spin))
    m.compose(wrist,q,one);M.wrist.setMatrixAt(i,m);M.glow.setMatrixAt(i,m)
    M.glow.setColorAt(i,ink.setRGB(.35+1.6*light,1.1+1.4*light,2.2+1.3*light))
    for(let f=0;f<3;f++){
      const t=f*PI*2/3,out=new T.Vector3(sin(t),0,cos(t)).multiplyScalar(.052),at=out.clone();at.y=.2
      at.applyQuaternion(q).add(wrist)
      const w=q.clone().multiply(new T.Quaternion().setFromAxisAngle(Y,t)).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-.12+.62*open))
      m.compose(at,w,one);M.finger.setMatrixAt(i*3+f,m)
    }
  }
  return {group,pose,commit(){for(const o of Object.values(M)){o.instanceMatrix.needsUpdate=true;if(o.instanceColor)o.instanceColor.needsUpdate=true}},materials:[steel,lamp]}
}
