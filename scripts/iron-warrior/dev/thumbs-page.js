// Browser side of thumbs.mjs.
import * as T from 'three';
import {makeArmorStatue} from 'AEGIS/iron-hero.js';
import {hangarLights} from 'AEGIS/hangar.js';
const W=240,H=280,cv=document.createElement('canvas');document.body.append(cv);
const r=new T.WebGLRenderer({canvas:cv,antialias:true,alpha:true,premultipliedAlpha:false,preserveDrawingBuffer:true});
r.setSize(W*2,H*2,false);r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.12;
const scene=new T.Scene(),pmrem=new T.PMREMGenerator(r);
scene.environment=pmrem.fromEquirectangular(hangarLights()).texture;scene.environmentIntensity=.8;
const lamp=(color,power,x,y,z)=>{const l=new T.DirectionalLight(color,power);l.position.set(x,y,z);scene.add(l);};
lamp(0xffeedd,3.6,-2.2,3.2,3.4);lamp(0x9fdcff,4.2,2.6,2.4,-2.6);lamp(0xffd9a8,1.6,-2.8,1.2,-2);
scene.add(new T.HemisphereLight(0xcfe2ee,0x2a2f38,.9));
const cam=new T.PerspectiveCamera(20,W/H,.1,40),out=document.createElement('canvas');out.width=W;out.height=H;
window.portrait=async index=>{
  const suit=await makeArmorStatue(index);suit.rotation.y=Math.PI-.5;scene.add(suit);suit.updateMatrixWorld(true);
  const box=new T.Box3().setFromObject(suit,true),upright=new T.Box3(),size=new T.Vector3();
  suit.rotation.y=0;suit.updateMatrixWorld(true);upright.setFromObject(suit,true);upright.getSize(size);
  suit.rotation.y=Math.PI-.5;
  // Head to upper thigh, widened only when the shoulders would leave the frame.
  const wide=box.max.x-box.min.x,tall=Math.max(1.13,wide*1.06*H/W),top=box.max.y+.06*tall,mid=top-tall/2,d=tall/2/Math.tan(cam.fov*Math.PI/360);
  const cx=(box.min.x+box.max.x)/2;cam.position.set(cx,mid+.16,(box.min.z+box.max.z)/2+d);cam.lookAt(cx,mid,(box.min.z+box.max.z)/2);
  r.render(scene,cam);suit.removeFromParent();
  const g=out.getContext('2d');g.globalCompositeOperation='source-over';g.clearRect(0,0,W,H);g.imageSmoothingQuality='high';g.drawImage(cv,0,0,W,H);
  // The figure dissolves toward the label instead of ending on a hard crop.
  const fade=g.createLinearGradient(0,H*.7,0,H);fade.addColorStop(0,'#000');fade.addColorStop(1,'#0000');g.globalCompositeOperation='destination-in';g.fillStyle=fade;g.fillRect(0,0,W,H);
  return {data:out.toDataURL('image/webp',.86),size:size.toArray().map(n=>+n.toFixed(2))};
};
