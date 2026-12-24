// Rebuilds the smooth shading of one supplied suit. Its own normals run across hard plate edges,
// so a glossy finish breaks into spikes there. Faces are averaged by area and angle, and split where
// the surface turns by more than `crease` degrees. Tangents and unused texture coordinates go too.
//   node scripts/iron-warrior/resmooth.mjs file.glb [crease=38]
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const TYPE={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array},SIZE={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16};
export function resmooth(file,crease=38){
  const data=fs.readFileSync(file),long=data.readUInt32LE(12),json=JSON.parse(data.subarray(20,20+long)),bin=data.subarray(28+long,28+long+data.readUInt32LE(20+long));
  const chunks=[],views=[],accessors=[];let end=0;
  const view=(bytes,extra={})=>{const pad=(4-end%4)%4;if(pad){chunks.push(Buffer.alloc(pad));end+=pad;}views.push({buffer:0,byteOffset:end,byteLength:bytes.length,...extra});chunks.push(bytes);end+=bytes.length;return views.length-1;};
  // Every element of an accessor as its own slice of bytes, without interleaving.
  const read=id=>{
    const a=json.accessors[id],v=json.bufferViews[a.bufferView],A=TYPE[a.componentType],n=SIZE[a.type],width=A.BYTES_PER_ELEMENT*n,stride=v.byteStride||width,from=(v.byteOffset||0)+(a.byteOffset||0);
    if(a.sparse)throw Error('Sparse accessor');
    const bytes=Buffer.alloc(a.count*width);for(let i=0;i<a.count;i++)bin.copy(bytes,i*width,from+i*stride,from+i*stride+width);
    return {a,n,width,bytes,values:new A(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length))};
  };
  const put=(source,bytes,count,extra)=>{const {bufferView,byteOffset,...rest}=source;accessors.push({...rest,count,...extra,bufferView:view(bytes.data,{...(bytes.stride&&{byteStride:bytes.stride}),target:bytes.target})});return accessors.length-1;};
  const kept=new Map(),keep=id=>{if(id===undefined)return id;if(!kept.has(id)){const r=read(id);kept.set(id,put(r.a,{data:r.bytes},r.a.count));}return kept.get(id);};
  const limit=Math.cos(crease*Math.PI/180);let before=0,after=0;
  for(const mesh of json.meshes)for(const p of mesh.primitives){
    if((p.mode??4)!==4||p.targets||p.extensions)throw Error('Unsupported primitive in '+mesh.name);
    const used=new Set(['POSITION','JOINTS_0','WEIGHTS_0','COLOR_0']);
    JSON.stringify(json.materials[p.material],(k,v)=>{if(v&&typeof v==='object'&&'index' in v)used.add('TEXCOORD_'+(v.extensions?.KHR_texture_transform?.texCoord??v.texCoord??0));return v;});
    const streams=Object.entries(p.attributes).filter(([k])=>used.has(k)).map(([k,id])=>[k,{id,...read(id)}]),P=streams.find(([k])=>k==='POSITION')[1],ids=read(p.indices).values,N=ids.length;
    // The same place under different texture coordinates is one corner.
    const spot=new Map(),corner=new Map(),at=Array.from({length:P.a.count},(_,i)=>{const k=P.bytes.toString('latin1',i*P.width,(i+1)*P.width);let c=spot.get(k);if(c===undefined)spot.set(k,c=spot.size);return c;});
    const flat=new Float64Array(N),share=new Float64Array(N),q=i=>[P.values[i*P.n],P.values[i*P.n+1],P.values[i*P.n+2]],sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
    for(let t=0;t<N;t+=3){
      const v=[q(ids[t]),q(ids[t+1]),q(ids[t+2])],a=sub(v[1],v[0]),b=sub(v[2],v[0]),c=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],area=Math.hypot(...c);
      if(!area)continue;
      for(let k=0;k<3;k++){
        flat[t+k]=c[k]/area;const e=sub(v[(k+1)%3],v[k]),f=sub(v[(k+2)%3],v[k]);
        share[t+k]=area*Math.acos(Math.max(-1,Math.min(1,(e[0]*f[0]+e[1]*f[1]+e[2]*f[2])/(Math.hypot(...e)*Math.hypot(...f)))));
        const key=at[ids[t+k]];if(!corner.has(key))corner.set(key,[]);corner.get(key).push(t+k);
      }
    }
    // Vertices that differed only in what is dropped here become one again, and so do normals within 6 degrees.
    const same=new Map(),twin=Array.from({length:P.a.count},(_,i)=>{const k=streams.map(([,s])=>s.bytes.toString('latin1',i*s.width,(i+1)*s.width)).join('|');let c=same.get(k);if(c===undefined)same.set(k,c=i);return c;});
    const made=new Map(),near=(a,b)=>(a[0]*b[0]+a[1]*b[1]+a[2]*b[2])/(32767*32767)>.9945,order=[],normals=[],index=new Uint32Array(N);
    for(let i=0;i<N;i++){
      const t=i-i%3;let x=0,y=0,z=0;
      for(const j of corner.get(at[ids[i]])||[]){const s=j-j%3;if(flat[s]*flat[t]+flat[s+1]*flat[t+1]+flat[s+2]*flat[t+2]>limit){x+=flat[s]*share[j];y+=flat[s+1]*share[j];z+=flat[s+2]*share[j];}}
      const m=Math.hypot(x,y,z),n=m?[x,y,z].map(c=>Math.round(c/m*32767)):[0,32767,0],own=twin[ids[i]];
      if(!made.has(own))made.set(own,[]);
      const list=made.get(own);let to=list.find(k=>near(normals[k],n));
      if(to===undefined){list.push(to=order.length);order.push(own);normals.push(n);}
      index[i]=to;
    }
    before+=P.a.count;after+=order.length;
    const out={},shared=new Map(),count=order.length;
    for(const [name,s] of streams){
      if(shared.has(s.id)){out[name]=shared.get(s.id);continue;}
      const stride=Math.ceil(s.width/4)*4,bytes=Buffer.alloc(count*stride);order.forEach((from,i)=>s.bytes.copy(bytes,i*stride,from*s.width,(from+1)*s.width));
      out[name]=put(s.a,{data:bytes,stride,target:34962},count);shared.set(s.id,out[name]);
    }
    const packed=Buffer.alloc(count*8);normals.forEach((n,i)=>n.forEach((c,k)=>packed.writeInt16LE(Math.max(-32767,Math.min(32767,c)),i*8+k*2)));
    out.NORMAL=put({componentType:5122,normalized:true,type:'VEC3'},{data:packed,stride:8,target:34962},count);
    const small=count<65535,list=small?Uint16Array.from(index):index;
    p.indices=put({componentType:small?5123:5125,type:'SCALAR'},{data:Buffer.from(list.buffer),target:34963},N);p.attributes=out;
  }
  for(const skin of json.skins||[])skin.inverseBindMatrices=keep(skin.inverseBindMatrices);
  for(const a of json.animations||[])for(const s of a.samplers){s.input=keep(s.input);s.output=keep(s.output);}
  for(const image of json.images||[])if(image.bufferView!==undefined){const v=json.bufferViews[image.bufferView];image.bufferView=view(bin.subarray(v.byteOffset||0,(v.byteOffset||0)+v.byteLength));}
  const pad=(b,c)=>Buffer.concat([b,Buffer.alloc((4-b.length%4)%4,c)]),body=pad(Buffer.concat(chunks),0);
  Object.assign(json,{accessors,bufferViews:views,buffers:[{byteLength:body.length}]});
  const text=pad(Buffer.from(JSON.stringify(json)),32),head=Buffer.alloc(20),mid=Buffer.alloc(8);
  head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+text.length+body.length,8);head.writeUInt32LE(text.length,12);head.write('JSON',16);
  mid.writeUInt32LE(body.length,0);mid.write('BIN\0',4);
  fs.writeFileSync(file,Buffer.concat([head,text,mid,body]));
  return {before,after,from:data.length,to:28+text.length+body.length};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(resmooth(process.argv[2],Number(process.argv[3])||38));
