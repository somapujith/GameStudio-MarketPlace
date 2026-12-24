import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {createHero as createPilot} from './hero.js';
import {armorCatalog} from './iron-suits.js';

const loader=new GLTFLoader();
// Embedded GLB images already have img-src blob permission. Use image
// elements so the loader does not need fetch(blob:) / a wider connect-src.
loader.register(parser=>{parser.textureLoader=new T.TextureLoader(parser.options.manager);return {name:'IRON_WARRIOR_CSP_IMAGES'};});
const cache=new Map();
const UP=new T.Vector3(0,1,0);
const v=new T.Vector3(),normal=new T.Vector3();
const status=(message)=>{
  const el=document.getElementById('iw-model-status');
  if(el)el.textContent=message;
};

export function loadArmor(index){
  if(cache.has(index))return cache.get(index);
  const suit=armorCatalog[index];
  const pending=loader.loadAsync('./suits/'+suit.id+'.glb').then(gltf=>{
    const scene=gltf.scene;
    scene.updateMatrixWorld(true);
    // The downloaded Hulkbuster includes a diorama slab, which is display
    // scenery rather than part of the wearable frame.
    if(suit.id==='hulkbuster')scene.traverse(o=>{if(o.isMesh&&/Material_35/.test(o.material?.name))o.userData.ironScenery=true;});
    const bounds=new T.Box3();
    scene.traverse(o=>{if(o.isMesh&&!o.userData.ironScenery)bounds.union(new T.Box3().setFromObject(o,true));});
    const size=bounds.getSize(new T.Vector3());
    if(!Number.isFinite(size.y)||size.y<1e-6)throw Error('This suit has no visible geometry.');
    const center=bounds.getCenter(new T.Vector3()),scale=suit.fixedPose?2.05/Math.max(size.x,size.y,size.z):1.94/size.y;
    let facing=Math.PI;
    // Source-engine exports in the supplied collection use -X forward;
    // Sketchfab/Mixamo exports here use +Z. Both become local -Z in flight.
    const arms=[];
    scene.traverse(o=>{if(/upperarm/i.test(o.name))arms.push(o.getWorldPosition(new T.Vector3()));});
    if(arms.length>=2){const span=arms[0].clone().sub(arms[1]);if(Math.abs(span.z)>Math.abs(span.x))facing=-Math.PI/2;}
    // These independently authored exports use the opposite forward axis.
    if(['mark-3','mark-4','mark-5','mark-18','mark-24','mark-42','bleeding-edge'].includes(suit.id))facing=Math.PI/2;
    const transform=new T.Matrix4().makeRotationY(facing);
    transform.multiply(new T.Matrix4().makeScale(scale,scale,scale));
    transform.multiply(new T.Matrix4().makeTranslation(-center.x,-bounds.min.y,-center.z));
    if(suit.fixedPose)transform.premultiply(new T.Matrix4().makeTranslation(0,.65,0));
    const groups=new Map();
    const normalizedBounds=new T.Box3();
    scene.traverse(mesh=>{
      if(!mesh.isMesh||mesh.userData.ironScenery)return;
      const original=mesh.geometry;
      const geometry=original.clone();
      const matrix=transform.clone().multiply(mesh.matrixWorld);
      const normals=new T.Matrix3().getNormalMatrix(matrix);
      const count=original.attributes.position.count;
      const positions=new Float32Array(count*3),ns=new Float32Array(count*3);
      for(let i=0;i<count;i++){
        mesh.getVertexPosition(i,v).applyMatrix4(matrix);
        positions.set(v.toArray(),i*3);
        normalizedBounds.expandByPoint(v);
        if(original.attributes.normal)normal.fromBufferAttribute(original.attributes.normal,i).applyMatrix3(normals).normalize();
        else normal.copy(UP);
        ns.set(normal.toArray(),i*3);
      }
      for(const key of Object.keys(geometry.attributes))geometry.deleteAttribute(key);
      geometry.setAttribute('position',new T.BufferAttribute(positions,3));
      geometry.setAttribute('normal',new T.BufferAttribute(ns,3));
      const uv=new Float32Array(count*2),colors=new Float32Array(count*3).fill(1);
      for(let i=0;i<count;i++){
        if(original.attributes.uv){uv[i*2]=original.attributes.uv.getX(i);uv[i*2+1]=original.attributes.uv.getY(i);}
        if(original.attributes.color){colors[i*3]=original.attributes.color.getX(i);colors[i*3+1]=original.attributes.color.getY(i);colors[i*3+2]=original.attributes.color.getZ(i);}
      }
      geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
      geometry.setAttribute('color',new T.BufferAttribute(colors,3));
      if(!geometry.index)geometry.setIndex(Array.from({length:count},(_,i)=>i));
      // Correct winding when a source node used a mirrored transform.
      if(matrix.determinant()<0){const a=geometry.index.array;for(let i=0;i<a.length;i+=3){const t=a[i+1];a[i+1]=a[i+2];a[i+2]=t;}}
      const material=Array.isArray(mesh.material)?mesh.material[0]:mesh.material;
      if(!groups.has(material))groups.set(material,[]);
      groups.get(material).push(geometry);
    });
    const parts=[];
    for(const [original,pieces] of groups){
      const geometry=pieces.length===1?pieces[0]:mergeGeometries(pieces);
      if(pieces.length>1)pieces.forEach(g=>g.dispose());
      const material=original.clone();
      material.roughness=Math.max(.24,Math.min(.7,material.roughness??.4));
      material.envMapIntensity=1;
      for(const map of ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap'])if(material[map])material[map].anisotropy=8;
      material.emissiveIntensity=Math.min(1.2,material.emissiveIntensity??1);
      if(suit.id==='hulkbuster'){
        if(material.name==='Object033__0'){material.color.set(0xa81818);material.metalness=.75;material.roughness=.3;}
        if(material.name==='Material_32'){material.metalness=.75;material.emissiveIntensity=.12;}
      }
      geometry.computeBoundingSphere();
      parts.push({geometry,material});
    }
    return {parts,bounds:normalizedBounds,suit};
  }).catch(error=>{cache.delete(index);throw error;});
  cache.set(index,pending);
  return pending;
}

export async function makeArmorStatue(index){
  const {parts}=await loadArmor(index);
  const group=new T.Group();
  for(const part of parts){
    const mesh=new T.Mesh(part.geometry,part.material);
    mesh.castShadow=true;mesh.receiveShadow=true;
    group.add(mesh);
  }
  group.name=armorCatalog[index].title;
  return group;
}

function bindArmor(data,pilot){
  const bones=[pilot.pivot,pilot.spine,pilot.head];
  const side=sign=>pilot.limbs.find(l=>l.s===sign)||pilot.limbs[sign>0?0:1];
  const left=side(-1),right=side(1);
  for(const limb of [left,right])bones.push(limb.arm,limb.elbow,limb.wrist,limb.thigh,limb.knee,limb.boot);
  pilot.root.updateMatrixWorld(true);
  const skeleton=new T.Skeleton(bones);
  const result=new T.Group();
  const halfWidth=Math.max(.34,(data.bounds.max.x-data.bounds.min.x)*.5);
  for(const part of data.parts){
    const geometry=part.geometry.clone(),positions=geometry.attributes.position;
    const indices=new Uint16Array(positions.count*4),weights=new Float32Array(positions.count*4);
    for(let i=0;i<positions.count;i++){
      const x=positions.getX(i),y=positions.getY(i),ax=Math.abs(x);
      let bone=y>1.64?2:y>1.03?1:0;
      if(y<.94){
        const base=x<0?3:9;
        bone=y<.2?base+5:y<.52?base+4:base+3;
      }else if(ax>Math.max(.24,halfWidth*.3)&&y<1.71){
        const base=x<0?3:9;
        bone=y<1.03?base+2:y<1.3?base+1:base;
      }
      if(data.suit.fixedPose)bone=0;
      indices[i*4]=bone;weights[i*4]=1;
    }
    geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4));
    geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
    const mesh=new T.SkinnedMesh(geometry,part.material);
    mesh.userData.ironArmor=true;
    mesh.frustumCulled=false;mesh.castShadow=true;mesh.receiveShadow=true;
    mesh.bind(skeleton,new T.Matrix4());
    result.add(mesh);
  }
  result.userData.release=()=>{for(const child of result.children)child.geometry.dispose();skeleton.dispose();};
  return result;
}

export async function createHero(scene){
  status('Initializing Mark VII…');
  const first=await loadArmor(0);
  const pilot=createPilot(scene);
  pilot.update(0,{suit:0,time:0,showcase:true,statue:true,fly:0});
  // Retain AEGIS's joint hierarchy for flight, weapons and contact points.
  // The original armor meshes remain on an unused render layer.
  function concealOriginal(){pilot.root.traverse(o=>{if((o.isMesh||o.isLine||o.isPoints)&&!o.userData.ironArmor)o.layers.set(o.material?.uniforms?.taps?0:31);});}
  concealOriginal();
  const setBase=pilot.setSuit,updateBase=pilot.update;
  let current=bindArmor(first,pilot),selected=0,version=0,ready=true;
  pilot.root.add(current);
  async function select(index){
    const token=++version;
    selected=index;ready=false;
    document.body.classList.add('iw-suit-loading');
    document.body.classList.remove('iw-suit-error');
    status('Loading '+armorCatalog[index].title+'…');
    try{
      const data=await loadArmor(index);
      if(token!==version)return;
      // Bind in the same neutral pose every time, independent of the last action.
      setBase(index);updateBase(0,{suit:index,time:0,showcase:true,statue:true,fly:0});
      const p=pilot.root.position.clone(),rotation=pilot.root.rotation.clone();
      pilot.root.position.set(0,0,0);pilot.root.rotation.set(0,0,0);pilot.root.updateMatrixWorld(true);
      const replacement=bindArmor(data,pilot);
      pilot.root.position.copy(p);pilot.root.rotation.copy(rotation);
      current.removeFromParent();current.userData.release();
      current=replacement;pilot.root.add(current);
      ready=true;
      status('All systems operational');
      document.body.classList.remove('iw-suit-loading');
      dispatchEvent(new CustomEvent('iron-warrior:suit-ready',{detail:{index}}));
    }catch(error){
      if(token!==version)return;
      document.body.classList.remove('iw-suit-loading');document.body.classList.add('iw-suit-error');
      status('Suit could not load. Select it again to retry.');
      console.error('Iron Warrior suit:',error);
    }
  }
  status('All systems operational');
  return {...pilot,setSuit(index){if(index!==selected||!ready)select(index);else setBase(index);},
    update(dt,state){updateBase(dt,state);concealOriginal();},
    get ready(){return ready;},get selected(){return selected;},retry(){return select(selected);},
    makeStatue:makeArmorStatue,
  };
}
