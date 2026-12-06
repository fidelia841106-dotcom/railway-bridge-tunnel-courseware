import * as T from './vendor/three.module.min.js';

export const finishes = {
  '墩身': [0xd3c8b7,.88,.01], '承台':[0xada99e,.94,0], '桩基':[0xaa9c86,.98,0],
  '梁体':[0xd4cfc3,.83,.01], '桥台':[0xc2b7a4,.9,0], '轨道板':[0xb6aba0,.94,0],
  '钢轨':[0xc5cdd1,.28,.77], '栏杆':[0xb0c2c5,.44,.58]
};

// Periodic noise at several physical scales avoids seams at texture boundaries.
function swatch(kind,aniso) {
  let seed=311;
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  const grids=[4,16,64].map(n=>({n,v:Float32Array.from({length:n*n},random)}));
  function noise({n,v},x,y){
    const u=x*n/512,w=y*n/512,i=Math.floor(u),j=Math.floor(w),a=u-i,b=w-j;
    const at=(dx,dy)=>v[((i+dx)%n)+n*((j+dy)%n)];
    return (1-b)*((1-a)*at(0,0)+a*at(1,0))+b*((1-a)*at(0,1)+a*at(1,1))-.5;
  }
  const canvas=document.createElement('canvas');canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d'),img=ctx.createImageData(512,512);
  for(let y=0;y<512;y++)for(let x=0;x<512;x++){
    const cloud=noise(grids[0],x,y), fleck=noise(grids[2],x,y), grain=random()-.5;
    const p=(x+y*512)*4;
    let val=224+cloud*29+noise(grids[1],x,y)*24+fleck*23+grain*28;
    if(kind==='form')val-=((y%256<2)?22:0)+(x<2?13:0)+(grain<-.485?24:0);
    if(kind==='earth')val=206+cloud*44+fleck*39+grain*59+9*Math.sin(y*.093+cloud*3);
    if(kind==='grass')val=211+cloud*56+fleck*60+grain*50;
    img.data.set([val,val,val,255],p);
  }
  ctx.putImageData(img,0,0);
  const t=new T.CanvasTexture(canvas);t.colorSpace=T.SRGBColorSpace;
  t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=aniso;return t;
}
export function materialLibrary(renderer) {
  const anisotropy=Math.min(12,renderer.capabilities?.getMaxAnisotropy()||1);
  const maps=new Map();
  function texture(kind){if(!maps.has(kind))maps.set(kind,swatch(kind,anisotropy));return maps.get(kind);}
  return (color,roughness,metalness,kind)=>{
    const map=kind?texture(kind):null;
    return new T.MeshStandardMaterial({color,roughness,metalness,map,bumpMap:map,bumpScale:kind==='form'?.008:.025,side:T.DoubleSide});
  };
}
export function mapSurface(geometry, scale=3.2) {
  if(!geometry.attributes.normal)geometry.computeVertexNormals();
  const p=geometry.attributes.position,n=geometry.attributes.normal,uv=new Float32Array(p.count*2);
  for(let i=0;i<p.count;i++){
    const a=Math.abs(n.getX(i)),b=Math.abs(n.getY(i)),c=Math.abs(n.getZ(i));
    uv[2*i]=(a>c && a>b?p.getZ(i):p.getX(i))/scale;
    uv[2*i+1]=(b>=a && b>=c?p.getZ(i):p.getY(i))/scale;
  }
  geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
}
export function lightStudio(renderer,scene){
  if(!renderer.capabilities)return;
  const c=document.createElement('canvas');c.width=256;c.height=128;
  const g=c.getContext('2d'),sky=g.createLinearGradient(0,0,0,128);
  for(const [t,color] of [[0,'#adcbea'],[.37,'#f5f4e4'],[.49,'#e8eced'],[.51,'#767f76'],[.72,'#626152'],[1,'#959084']])sky.addColorStop(t,color);
  g.fillStyle=sky;g.fillRect(0,0,256,128);g.fillStyle='#ffffff';g.fillRect(18,25,34,21);
  const texture=new T.CanvasTexture(c);texture.mapping=T.EquirectangularReflectionMapping;texture.colorSpace=T.SRGBColorSpace;
  scene.environment=texture;scene.environmentIntensity=.48;
}
