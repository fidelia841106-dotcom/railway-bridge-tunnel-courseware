import * as T from './vendor/three.module.min.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

// Rail head centres and elevations are sampled from the two retained IFC track sections.
const railLines=[-2.86,-1.36,1.36,2.86];
export function createTrackInfill(meta){
  const beams=meta.elements.filter(e=>e.category==='梁体');
  const existing=meta.elements.filter(e=>e.category==='钢轨').sort((a,b)=>a.bbox_min[0]-b.bbox_min[0]);
  const limits=[Math.min(...beams.map(e=>e.bbox_min[0])),Math.max(...beams.map(e=>e.bbox_max[0]))];
  const intervals=[];let start=limits[0];
  for(const e of existing){if(e.bbox_min[0]>start+.002)intervals.push([start,e.bbox_min[0]]);start=Math.max(start,e.bbox_max[0]);}
  if(start<limits[1])intervals.push([start,limits[1]]);
  const extras=new Map();
  for(const [lo,hi] of intervals){
    const batches=Math.ceil((hi-lo)/32);
    for(let i=0;i<batches;i++){
      const a=lo+(hi-lo)*i/batches,b=lo+(hi-lo)*(i+1)/batches,plates=[],rails=[];
      function box(store,x0,x1,y,h,z,w,tint){
        const geo=new T.BoxGeometry(x1-x0,h,w);
        geo.translate((x0+x1)/2,y+h/2,z);
        const c=new T.Color(tint),arr=new Float32Array(geo.attributes.position.count*3);
        for(let k=0;k<arr.length;k+=3)c.toArray(arr,k);
        geo.setAttribute('color',new T.BufferAttribute(arr,3));store.push(geo);
      }
      const count=Math.ceil((b-a)/5.8);
      for(let j=0;j<count;j++){
        const l=a+(b-a)*j/count,r=a+(b-a)*(j+1)/count;
        for(const z of [-2.11,2.11]){
          box(plates,l+.012,r-.012,8.25,.40,z,4.16,0xada9a4);
          box(plates,l+.022,r-.022,8.65,.30,z,2.55,0xffffff);
        }
      }
      for(const z of railLines){
        box(rails,a,b,9.035,.028,z,.152,0x816956);
        box(rails,a,b,9.063,.098,z,.021,0x967966);
        box(rails,a,b,9.161,.05,z,.071,0xffffff);
        const seats=Math.round((b-a)/.62);
        for(let j=0;j<seats;j++){
          const x=a+(j+.5)*(b-a)/seats;
          box(plates,x-.15,x+.15,8.95,.085,z,.36,0x535450);
        }
      }
      for(const [parts,category] of [[plates,'轨道板'],[rails,'钢轨']]){
        const geo=mergeGeometries(parts);geo.computeBoundingBox();parts.forEach(g=>g.dispose());
        const id='infill_'+extras.size;
        meta.elements.push({id,category,station:null,name:'教学补建 · '+category, supplemental:true,
          bbox_min:geo.boundingBox.min.toArray(),bbox_max:geo.boundingBox.max.toArray(),triangles:geo.index.count/3});
        extras.set(id,new T.Mesh(geo));extras.get(id).name=id;
      }
    }
  }
  return extras;
}
