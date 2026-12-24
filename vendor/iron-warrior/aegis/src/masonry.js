// Broken masonry for instanced rubble. The pattern is measured in metres on the
// piece itself, so a pebble and a two-metre slab show the same aggregate. Raw
// breaks are pale, pitted and full of gravel; `faced` keeps the painted top and
// bottom of a wall panel and only breaks its edges.
export function masonry(mat,faced=0){
 mat.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec3 stoneAt,stoneFace;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   stoneFace=normal;
   #ifdef USE_INSTANCING
   vec3 stoneSize=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
   stoneAt=position*stoneSize+fract(stoneSize*37.7)*9.;
   #else
   stoneAt=position;
   #endif`)
  shader.fragmentShader=`varying vec3 stoneAt,stoneFace;
  float stoneHash(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
  float stoneNoise(vec3 p){vec3 a=floor(p),f=fract(p);f=f*f*(3.-2.*f);
   return mix(mix(mix(stoneHash(a),stoneHash(a+vec3(1,0,0)),f.x),mix(stoneHash(a+vec3(0,1,0)),stoneHash(a+vec3(1,1,0)),f.x),f.y),
    mix(mix(stoneHash(a+vec3(0,0,1)),stoneHash(a+vec3(1,0,1)),f.x),mix(stoneHash(a+vec3(0,1,1)),stoneHash(a+1.),f.x),f.y),f.z);}
  float stoneBump;
  `+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   float stoneClose=1.-smoothstep(9.,34.,length(vViewPosition));
   float broad=stoneNoise(stoneAt*3.1),pits=stoneNoise(stoneAt*11.),gravel=stoneNoise(stoneAt*38.);
   float raw=1.-${faced.toFixed(1)}*smoothstep(.72,.9,abs(normalize(stoneFace).y));
   float stones=smoothstep(.52,.66,gravel)*stoneClose;
   vec3 core=mix(vec3(dot(diffuseColor.rgb,vec3(.3333))),vec3(.40,.385,.36),.62)*(.62+.52*broad+.24*(pits-.5));
   core*=mix(vec3(1.),vec3(.50,.47,.44)+.95*stoneHash(floor(stoneAt*19.)),stones*.85);
   vec3 skin=diffuseColor.rgb*(.80+.26*broad)*mix(1.,.84,smoothstep(.55,.9,pits))*(.93+.14*gravel*stoneClose);
   diffuseColor.rgb=mix(skin,core,raw);
   stoneBump=(broad*.07+pits*.040*(.2+.8*raw)+gravel*.010*stoneClose)*(.35+.65*raw);`)
  .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
   {
    vec3 px=dFdx(-vViewPosition),py=dFdy(-vViewPosition);
    float hx=dFdx(stoneBump),hy=dFdy(stoneBump);
    vec3 r1=cross(py,normal),r2=cross(normal,px);
    float det=dot(px,r1);
    vec3 grad=sign(det)*(hx*r1+hy*r2);
    normal=normalize(max(abs(det),1e-9)*normal-grad);
   }`)
 }
 mat.customProgramCacheKey=()=>'masonry'+faced
 return mat
}
