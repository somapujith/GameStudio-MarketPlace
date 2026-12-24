import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createHero as createPilot} from './hero.js';
import {armorCatalog} from './iron-suits.js';
import {fitArmor,pilotFrame,wearArmor} from './iron-rig.js';
import {upload} from './upload.js';
import {preparePlates,wardrobe,SLIM} from './strip36.js';

const loader=new GLTFLoader();
// Embedded GLB images already have img-src blob permission. Use image
// elements so the loader does not need fetch(blob:) / a wider connect-src.
loader.register(parser=>{parser.textureLoader=new T.TextureLoader(parser.options.manager);return {name:'IRON_WARRIOR_CSP_IMAGES'};});
const cache=new Map();
const status=(message)=>{
  const el=document.getElementById('iw-model-status');
  if(el)el.textContent=message;
};

// The pilot's neutral stance, captured once before any armor is fitted.
let pilot,frame,neutral;
function captureNeutral(){
  pilot.update(0,{suit:0,time:0,showcase:true,statue:true,fly:0});
  frame=pilotFrame(pilot);frame.read();
  neutral={rotation:frame.rotation.map(q=>q.clone()),position:frame.position.map(p=>p.clone())};
}

function finish(original,suit){
  const material=original.clone();
  material.roughness=Math.max(.24,Math.min(.7,material.roughness??.4));
  material.envMapIntensity=1;
  for(const map of ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap'])if(material[map])material[map].anisotropy=4;
  material.emissiveIntensity=Math.min(1.2,material.emissiveIntensity??1);
  // The supplied model is plain white paint. This is the hammered iron of the first suit.
  if(suit.id==='mark-1'){material.color.set(0xcfc7bb);material.metalness=.34;material.roughness=.5;}
  if(suit.id==='hulkbuster'){
    if(material.name==='Object033__0'){material.color.set(0xa81818);material.metalness=.75;material.roughness=.3;}
    if(material.name==='Material_32'){material.metalness=.75;material.emissiveIntensity=.12;}
  }
  return material;
}

export function loadArmor(index){
  if(cache.has(index))return cache.get(index);
  const suit=armorCatalog[index];
  const pending=loader.loadAsync('./suits/'+suit.id+'.glb',e=>dispatchEvent(new CustomEvent('iron-warrior:suit-progress',{detail:{index,loaded:e.loaded}}))).then(async gltf=>{
    const fit=await fitArmor(gltf,suit,neutral);
    for(const part of fit.parts)part.material=finish(part.material,suit);
    await upload(fit.parts.map(p=>p.material));
    return fit;
  }).catch(error=>{cache.delete(index);throw error;});
  cache.set(index,pending);
  return pending;
}

// A standing display copy. It shares geometry and materials with the wearable
// armor, so there is nothing of its own to dispose.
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

export async function createHero(scene){
  status('Fitting '+armorCatalog[0].title+'…');
  pilot=createPilot(scene);
  captureNeutral();
  // Retain AEGIS's joint hierarchy for flight, weapons and contact points.
  // Its own armor stays on a layer that no camera draws.
  const conceal=()=>pilot.root.traverse(o=>{if((o.isMesh||o.isLine||o.isPoints)&&!o.userData.ironArmor)o.layers.set(o.material?.uniforms?.taps?0:31);});
  const first=await loadArmor(0);
  conceal();
  const setBase=pilot.setSuit,updateBase=pilot.update;
  const wear=fit=>{
    const worn=wearArmor(fit,pilot,frame,neutral);
    pilot.root.add(worn.group);
    for(const limb of pilot.limbs)for(const jet of [limb.palm,limb.sole])jet.scale.setScalar(fit.size);
    return worn;
  };
  let current=wear(first),worn=first,selected=0,version=0,ready=true;
  // The man inside. Loaded when the player comes near the landing pad, worn only while the arms work.
  let person,man,suitPlates,manPlates;
  const dress={
    async prepare(){
      const fit=worn;
      if(!fit.plates)fit.cutting??=preparePlates(fit);
      await dress.meet();
    },
    meet(){
      return person??=loader.loadAsync('./pilot.glb').then(async gltf=>{
        const fit=await fitArmor(gltf,{id:'pilot',title:'Pilot',height:1.86},neutral);
        for(const part of fit.parts){const hair=part.material.alphaTest>0;
          part.material=hair?new T.MeshLambertMaterial({map:part.material.map,alphaTest:part.material.alphaTest,side:T.DoubleSide}):part.material.clone();
          if(!hair)part.material.envMapIntensity=.6;
          // The hair cards are white where they are cut away. Darken the rim so that none of it shows.
          if(hair)part.material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\ndiffuseColor.rgb=min(diffuseColor.rgb,vec3(.05))*smoothstep(.45,.95,diffuseColor.a);');};}
        await upload(fit.parts.map(p=>p.material));
        await preparePlates(fit);
        return person.fit=fit;
      }).catch(error=>{person=null;console.warn('Iron Warrior pilot:',error.message);});
    },
    get ready(){return !!person?.fit&&!!worn.plates&&ready;},
    get size(){return worn.size;},get figure(){return person?.fit;},
    get plates(){return suitPlates;},get man(){return manPlates;},
    begin(){
      man=wearArmor(person.fit,pilot,frame,neutral);pilot.root.add(man.group);
      for(const o of man.group.children)if(o.isMesh)o.visible=false;
      for(const o of current.group.children)if(o.isMesh)o.visible=false;
      suitPlates=wardrobe(worn,current);manPlates=wardrobe(person.fit,man);man.girth.fill(SLIM);
      current.group.add(suitPlates.group);man.group.add(manPlates.group);
      man.update();current.update();
    },
    barefoot:false,
    end(){
      if(!man)return;
      suitPlates.release();manPlates.release();man.release();man=suitPlates=manPlates=null;dress.barefoot=false;
      for(const o of current.group.children)if(o.isMesh)o.visible=true;
      current.update();
    },
  };
  async function select(index){
    const token=++version;
    selected=index;ready=false;
    document.body.classList.add('iw-suit-loading');
    document.body.classList.remove('iw-suit-error');
    status('Loading '+armorCatalog[index].title+'…');
    try{
      const fit=await loadArmor(index);
      if(token!==version)return;
      setBase(index);
      const next=wear(fit);
      dress.end();current.release();current=next;worn=fit;current.update();
      conceal();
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
    update(dt,state){state.legs=man&&dress.barefoot?man.legs:current.legs;updateBase(dt,state);man?.update();current.update();},
    dress,
    get stridePhase(){return pilot.stridePhase;},get ready(){return ready;},get selected(){return selected;},retry(){return select(selected);},
    makeStatue:makeArmorStatue,
  };
}
