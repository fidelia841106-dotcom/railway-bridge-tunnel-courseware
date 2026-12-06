import * as T from './vendor/three.module.min.js';
import {mapSurface} from './scene-materials.js';
export function createTerrain(meta,make) {
  const group=new T.Group(), shells=[];
  const sites=meta.elements.filter(e=>e.category==='承台').map(e=>[(e.bbox_max[0]+e.bbox_min[0])/2,e.bbox_max[1]+.65]).sort((a,b)=>a[0]-b[0]);
  function grade(x,z){
    let i=1;while(i<sites.length-1 && x>sites[i][0])i++;
    const [a,h]=sites[i-1],[b,k]=sites[i];
    return h+(k-h)*Math.min(1,Math.max(0,(x-a)/(b-a)))+.32*Math.sin(x/19+z/9)+.20*Math.cos(z/4+x/22);
  }
  const cols=100,rows=12;
  for(const [back,front,rear] of [[-28,-7,true],[-7,13,false]]){
    const px=i=>-254+508*i/cols,pz=j=>back+(front-back)*j/rows;
    const v=(i,j,depth)=>[px(i),depth===36?-41:grade(px(i),pz(j))-depth,pz(j)];
    function surface(vertices,color,texture){
      const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geo.computeVertexNormals();mapSurface(geo,texture==='grass'?5:3);
      const mat=make(color,1,0,texture);mat.side=T.DoubleSide;mat.forceSinglePass=true;
      const mesh=new T.Mesh(geo,mat);mesh.receiveShadow=true;group.add(mesh);shells.push({mesh,rear});
    }
    function quad(vs,a,b,c,d){vs.push(...a,...b,...c,...a,...c,...d);}
    const top=[];
    for(let i=0;i<cols;i++)for(let j=0;j<rows;j++)quad(top,v(i,j,0),v(i,j+1,0),v(i+1,j+1,0),v(i+1,j,0));
    surface(top,0x829464,'grass');
    for(const [u,l,color] of [[0,.6,0x685038],[.6,3.2,0xb58b62],[3.2,7.5,0xb09a78],[7.5,36,0x9c8773]]){
      const skin=[];
      for(let i=0;i<cols;i++){
        for(const j of [0,rows]){
          // Only the cutaway backdrop needs a face at the internal boundary.
          if(!rear && j===0)continue;
          quad(skin,v(i,j,u),v(i+1,j,u),v(i+1,j,l),v(i,j,l));
        }
      }
      for(let j=0;j<rows;j++)for(const i of [0,cols])quad(skin,v(i,j,u),v(i,j+1,u),v(i,j+1,l),v(i,j,l));
      surface(skin,color,'earth');
    }
  }
  function setMode(mode){
    group.visible=mode!=='hidden';
    for(const {mesh,rear} of shells){
      const opaque=mode==='solid';
      mesh.material.transparent=!opaque; mesh.material.opacity=opaque?1:(rear?.76:.21);
      mesh.material.depthWrite=opaque;mesh.renderOrder=opaque?0:(rear?1:2);
      mesh.material.needsUpdate=true;
    }
  }
  setMode('glass');
  return {group,setMode,clip(planes){for(const {mesh} of shells){mesh.material.clippingPlanes=planes;mesh.material.needsUpdate=true;}}};
}
