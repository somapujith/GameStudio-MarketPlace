import * as T from 'three'
import {brief,endBrief,aimAt,rim} from './hud-link.js'
const V=T.Vector3
// The air gates follow two avenues and the open river channel.
const locations=[[0,69,192],[0,46,68],[0,40,-89],[0,55,-196],[104,51,-196],[208,35,-196],[208,17,-92],[208,5,0],[91,4,0],[0,3,0],[-100,4,0],[-208,12,0],[-208,30,92],[-208,56,196],[-208,76,300],[-104,80,300],[0,80,300]]
export function makeCourse(scene,{split=()=>null,best=()=>null,finish=()=>{}}={}){
 const gates=locations.map(p=>new V(...p))
 const plane=new T.Group()
 const material=(color,opacity)=>new T.MeshBasicMaterial({color,transparent:true,opacity,toneMapped:false,depthWrite:false,side:T.DoubleSide})
 const shape=(r,thick,color,alpha,amt=Math.PI*2,rot=0)=>{
  let mesh=new T.Mesh(new T.TorusGeometry(r,thick,6,80,amt),material(color,alpha))
  mesh.rotation.z=rot;plane.add(mesh)
 }
 shape(1,.027,0xff7625,1);shape(.96,.008,0xffffdd,1)
 for(let j=0;j<4;j++)shape(1.07,.012,0xffe6b0,1,.96,j*Math.PI/2)
 const next=new T.Mesh(new T.TorusGeometry(1,.02,6,80),material(0xffbc68,.6))
 scene.add(plane,next)
 const marker=document.getElementById('marker'),passed=new Float32Array(locations.length)
 const point=new V()
 let i=-1,seconds=0,prev=new V(),goal=0,gap=null,shown=-1,last=-1
 function clear(){plane.visible=false;next.visible=false;if(i>=0)endBrief();i=shown=last=-1;marker.hidden=true}
 function start(pos){clear();i=0;seconds=0;marker.hidden=false;prev.copy(pos);passed.fill(0);goal=best()||0;gap=null}
 function update(dt,pos,camera,ping){
  if(i<0)return
  seconds+=dt
  let g=gates[i]
  const catchR=g.y<=6?6.8:10
  const closest=new T.Line3(prev,pos).closestPointToPoint(g,true,new V())
  if(closest.distanceTo(g)<catchR&&dt>0){
     passed[i]=1;i++;ping();gap=split(seconds)
     if(i===gates.length){
       const result=seconds
       clear();finish(result)
      return
    }
    g=gates[i]
  }
  prev.copy(pos)
  plane.visible=true;plane.position.copy(g);plane.lookAt(camera.position)
  plane.scale.setScalar(g.y<=6?6.8:10)
  plane.rotateZ(seconds*.55)
  next.visible=i<gates.length-1
  if(next.visible){next.position.copy(gates[i+1]);next.lookAt(camera.position);next.scale.setScalar(next.position.y<=6?6.8:10)}
  const tenth=Math.floor(seconds*10)
  if(tenth!==shown||i!==last){
    shown=tenth;last=i
    brief('Gate run','Gate '+(i+1)+' of '+gates.length,(tenth/10).toFixed(1)+' s'+(gap!==null?', '+Math.abs(gap).toFixed(1)+' s '+(gap<0?'ahead':'behind'):goal?', best '+goal.toFixed(1)+' s':''),passed,gates.length,i)
  }
  aimAt(g)
  point.copy(g).applyMatrix4(camera.matrixWorldInverse)
  const behind=point.z>=0
  if(behind)point.z=-.01
  point.applyMatrix4(camera.projectionMatrix)
  const limit=Math.max(1,Math.abs(point.x)/rim(),Math.abs(point.y)/.6)
  if(behind&&Math.abs(point.x)<.1)point.x=.86
  const off=limit>1
  marker.style.transform='translate('+Math.round((.5+.5*point.x/limit)*innerWidth)+'px,'+Math.round((.5-.5*point.y/limit)*innerHeight)+'px)'
  marker.classList.toggle('off',off)
  if(off)marker.firstElementChild.style.transform='rotate('+Math.atan2(point.x*camera.aspect,point.y)+'rad)'
  const away=Math.round(g.distanceTo(pos))+' m'
  if(marker.lastElementChild.textContent!==away)marker.lastElementChild.textContent=away
 }
 clear()
 return {start,clear,update,get active(){return i>=0},get index(){return i},gates}
}
