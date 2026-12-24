// Ray and sphere sweeps against a triangle mesh, for shapes that no set of boxes fits.
// A bounding-volume tree over the triangles; triangles are solid from both sides.
const {min,max,abs,sqrt}=Math
export function sweeper(xyz,index){
  const count=index.length/3,order=new Uint32Array(count),mid=new Float32Array(count*3)
  for(let i=0;i<count;i++){order[i]=i;for(let k=0;k<3;k++)mid[i*3+k]=(xyz[index[i*3]*3+k]+xyz[index[i*3+1]*3+k]+xyz[index[i*3+2]*3+k])/3}
  const boxes=[],left=[],first=[],size=[]
  function build(a,b){
    const id=left.length,lo=[1e9,1e9,1e9],hi=[-1e9,-1e9,-1e9],cl=[1e9,1e9,1e9],ch=[-1e9,-1e9,-1e9]
    for(let i=a;i<b;i++){
      const t=order[i]
      for(let k=0;k<3;k++){
        for(let c=0;c<3;c++){const v=xyz[index[t*3+c]*3+k];if(v<lo[k])lo[k]=v;if(v>hi[k])hi[k]=v}
        const m=mid[t*3+k];if(m<cl[k])cl[k]=m;if(m>ch[k])ch[k]=m
      }
    }
    boxes.push(...lo,...hi);left.push(0);first.push(a);size.push(b-a)
    if(b-a>6){
      const k=ch[0]-cl[0]>ch[1]-cl[1]?(ch[0]-cl[0]>ch[2]-cl[2]?0:2):(ch[1]-cl[1]>ch[2]-cl[2]?1:2),cut=(cl[k]+ch[k])/2
      let i=a,j=b-1
      while(i<=j){if(mid[order[i]*3+k]<cut)i++;else{const t=order[i];order[i]=order[j];order[j--]=t}}
      if(i===a||i===b){const part=order.subarray(a,b);part.sort((p,q)=>mid[p*3+k]-mid[q*3+k]);i=(a+b)>>1}
      size[id]=0;build(a,i);left[id]=left.length;build(i,b)
    }
    return id
  }
  build(0,count)
  const B=new Float32Array(boxes),R=new Uint32Array(left),F=new Uint32Array(first),S=new Uint32Array(size),stack=new Uint32Array(128)
  let ox,oy,oz,dx,dy,dz,r,best,nx,ny,nz
  const inv=[0,0,0]
  function boxHit(n){
    const b=n*6
    let t0=0,t1=best
    for(let k=0;k<3;k++){
      const o=k===0?ox:k===1?oy:oz,lo=B[b+k]-r-o,hi=B[b+3+k]+r-o,i=inv[k]
      if(i===Infinity){if(lo>0||hi<0)return false;continue}
      const p=lo*i,q=hi*i
      t0=max(t0,min(p,q));t1=min(t1,max(p,q))
      if(t0>t1)return false
    }
    return true
  }
  function take(t,px,py,pz){
    if(t>=best)return
    let x=ox+dx*t-px,y=oy+dy*t-py,z=oz+dz*t-pz
    const l=sqrt(x*x+y*y+z*z);if(l<1e-7)return
    best=t;nx=x/l;ny=y/l;nz=z/l
  }
  function corner(ax,ay,az){
    const x=ox-ax,y=oy-ay,z=oz-az,b=x*dx+y*dy+z*dz,c=x*x+y*y+z*z-r*r
    if(b>=0||c<0)return
    const h=b*b-c
    if(h>=0)take(max(0,-b-sqrt(h)),ax,ay,az)
  }
  function edge(ax,ay,az,bx,by,bz){
    const ex=bx-ax,ey=by-ay,ez=bz-az,x=ox-ax,y=oy-ay,z=oz-az
    const ee=ex*ex+ey*ey+ez*ez,ed=ex*dx+ey*dy+ez*dz,eo=ex*x+ey*y+ez*z
    const a=ee-ed*ed,b=ee*(x*dx+y*dy+z*dz)-eo*ed,c=ee*(x*x+y*y+z*z)-eo*eo-r*r*ee
    if(a<1e-9||b>=0||c<0)return
    const h=b*b-a*c
    if(h<0)return
    const t=(-b-sqrt(h))/a,u=(eo+ed*t)/ee
    if(t>=0&&u>0&&u<1)take(t,ax+ex*u,ay+ey*u,az+ez*u)
  }
  function triangle(t){
    const i=index[t*3]*3,j=index[t*3+1]*3,k=index[t*3+2]*3
    const ax=xyz[i],ay=xyz[i+1],az=xyz[i+2],bx=xyz[j],by=xyz[j+1],bz=xyz[j+2],cx=xyz[k],cy=xyz[k+1],cz=xyz[k+2]
    const ux=bx-ax,uy=by-ay,uz=bz-az,vx=cx-ax,vy=cy-ay,vz=cz-az
    let mx=uy*vz-uz*vy,my=uz*vx-ux*vz,mz=ux*vy-uy*vx
    const l=sqrt(mx*mx+my*my+mz*mz);if(l<1e-9)return
    mx/=l;my/=l;mz/=l
    let side=(ox-ax)*mx+(oy-ay)*my+(oz-az)*mz
    if(side<0){side=-side;mx=-mx;my=-my;mz=-mz}
    const speed=dx*mx+dy*my+dz*mz
    if(speed<-1e-7){
      // Already touching and still pushing in counts as contact at once.
      const at=max(0,(r-side)/speed)
      if(at<best){
        const s=side<r?side:r,px=ox+dx*at-mx*s-ax,py=oy+dy*at-my*s-ay,pz=oz+dz*at-mz*s-az
        const uu=ux*ux+uy*uy+uz*uz,uv=ux*vx+uy*vy+uz*vz,vv=vx*vx+vy*vy+vz*vz,pu=px*ux+py*uy+pz*uz,pv=px*vx+py*vy+pz*vz,q=uu*vv-uv*uv
        const p=(vv*pu-uv*pv)/q,w=(uu*pv-uv*pu)/q
        if(p>=0&&w>=0&&p+w<=1){best=at;nx=mx;ny=my;nz=mz;return}
      }
    }
    if(!r||side>r&&speed>=0)return
    edge(ax,ay,az,bx,by,bz);edge(bx,by,bz,cx,cy,cz);edge(cx,cy,cz,ax,ay,az)
    corner(ax,ay,az);corner(bx,by,bz);corner(cx,cy,cz)
  }
  /** Distance to the first contact, or -1. The contact normal is left in `normal`. */
  function sweep(o,d,far,radius=0){
    ox=o.x;oy=o.y;oz=o.z;dx=d.x;dy=d.y;dz=d.z;r=radius;best=far;nx=NaN
    inv[0]=abs(dx)<1e-9?Infinity:1/dx;inv[1]=abs(dy)<1e-9?Infinity:1/dy;inv[2]=abs(dz)<1e-9?Infinity:1/dz
    let top=0;stack[top++]=0
    while(top){
      const n=stack[--top]
      if(!boxHit(n))continue
      if(S[n]){for(let i=F[n],e=i+S[n];i<e;i++)triangle(order[i])}
      else{stack[top++]=R[n];stack[top++]=n+1}
    }
    return nx===nx?best:-1
  }
  return {sweep,normal:v=>v.set(nx,ny,nz)}
}
