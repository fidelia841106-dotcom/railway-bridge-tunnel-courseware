import { Matrix4, Frustum, Vector3, Quaternion, Color } from './vendor/three.module.min.js';

// Keep the model used by the raycaster untouched. Only the fallback's display
// buffers use vertex clustering to reduce the cost of projecting detailed rails.
function displayMesh(geo, lines) {
  const p = geo.attributes.position, ix = geo.index;
  let representatives=null;
  let vertices = p.array, indices = ix ? ix.array : Uint32Array.from({length:p.count}, (_, i) => i);
  if (!lines && p.count > 250) {
    representatives=[];
    const cells = new Map(), sums = [], counts = [], remap = new Uint32Array(p.count);
    const spacing = p.count > 80000 ? .075 : p.count > 10000 ? .018 : .065;
    for (let i = 0; i < p.count; i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      const key = [x,y,z].map(v=>Math.round(v / spacing)).join(',');
      let k = cells.get(key);
      if (k === undefined) {
        k=counts.length; cells.set(key,k); counts.push(0); representatives.push(i); sums.push(0,0,0);
      }
      counts[k]++; sums[k*3]+=x; sums[k*3+1]+=y; sums[k*3+2]+=z; remap[i]=k;
    }
    vertices = Float32Array.from(sums,(v,i)=>v/counts[Math.floor(i/3)]);
    const faces=[];
    for(let i=0;i<indices.length;i+=3) {
      const a=remap[indices[i]], b=remap[indices[i+1]], c=remap[indices[i+2]];
      if (a!==b && b!==c && a!==c) faces.push(a,b,c);
    }
    indices=Uint32Array.from(faces);
  }
  const normals = lines ? null : new Float32Array(indices.length);
  if (!lines) for (let i=0;i<indices.length;i+=3) {
    const a=3*indices[i], b=3*indices[i+1], c=3*indices[i+2];
    const ux=vertices[b]-vertices[a], uy=vertices[b+1]-vertices[a+1], uz=vertices[b+2]-vertices[a+2];
    const vx=vertices[c]-vertices[a], vy=vertices[c+1]-vertices[a+1], vz=vertices[c+2]-vertices[a+2];
    const nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx, mag=Math.hypot(nx,ny,nz)||1;
    normals[i]=nx/mag; normals[i+1]=ny/mag; normals[i+2]=nz/mag;
  }
  const values=geo.attributes.color, tones=values?new Float32Array(vertices.length):null;
  if(tones)for(let i=0;i<tones.length/3;i++){const k=representatives?representatives[i]:i;
    tones[3*i]=values.getX(k)**.45;tones[3*i+1]=values.getY(k)**.45;tones[3*i+2]=values.getZ(k)**.45;}
  return {vertices,indices,normals,tones,invW:new Float32Array(vertices.length/3),screen:new Float32Array(vertices.length),distance:new Float32Array(vertices.length/3)};
}
function packed(r,g,b,a=255) {
  return (a<<24) | (Math.min(255,b)<<16) | (Math.min(255,g)<<8) | Math.min(255,r);
}
function project(x,y,z,m,w,h) {
  const d=m[3]*x+m[7]*y+m[11]*z+m[15];
  return [(1+(m[0]*x+m[4]*y+m[8]*z+m[12])/d)*w/2,(1-(m[1]*x+m[5]*y+m[9]*z+m[13])/d)*h/2,
    d>0?(m[2]*x+m[6]*y+m[10]*z+m[14])/d:-2];
}
export class CanvasSoftwareRenderer {
  constructor({canvas = document.createElement('canvas')}={}) {
    this.domElement=canvas; this.ctx=canvas.getContext('2d',{alpha:true});
    if (!this.ctx) throw new Error('浏览器无法建立绘图画布');
    this.cache=new WeakMap(); this.shadowMap={}; this.ratio=1; this.sceneKey='';this.maps=new WeakMap();
    this.projection=new Matrix4(); this.matrix=new Matrix4(); this.frustum=new Frustum();
    this.color=new Color(); this.light=new Vector3();
  }
  setPixelRatio(r){this.ratio=Math.min(r,1.6);}
  setSize(w,h,style=true){
    const canvas=this.domElement, ratio=Math.min(this.ratio,2200/w);
    const width=Math.max(1,Math.round(w*ratio)), height=Math.max(1,Math.round(h*ratio));
    if(this.image && width===canvas.width && height===canvas.height)return;
    canvas.width=width;canvas.height=height;
    if(style){canvas.style.width=w+'px';canvas.style.height=h+'px';}
    this.image=this.ctx.createImageData(width,height);this.pixels=new Uint32Array(this.image.data.buffer);
    this.depth=new Float32Array(width*height);this.sceneKey='';
  }
  dispose(){this.cache=new WeakMap();this.image=this.depth=this.pixels=null;}
  render(scene,camera){
    if(!this.image)this.setSize(this.domElement.width,this.domElement.height,false);
    scene.updateMatrixWorld(); camera.updateMatrixWorld();
    this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection);
    const objects=[], key=[...this.projection.elements,scene.background?.getHex?.()], lights=[];
    scene.traverseVisible(obj=>{
      if(obj.isDirectionalLight)lights.push(obj);
      if(!(obj.isMesh||obj.isLine) || !obj.geometry?.attributes.position)return;
      const mat=Array.isArray(obj.material)?obj.material[0]:obj.material;
      if(!mat || !mat.visible || !this.frustum.intersectsObject(obj))return;
      objects.push([obj,mat]);
      key.push(obj.id,mat.uuid,mat.opacity,mat.color?.getHex(),...obj.matrixWorld.elements);
      for(const pl of mat.clippingPlanes||[])key.push(...pl.normal.toArray(),pl.constant);
    });
    const signature=key.join('|');
    if(signature===this.sceneKey)return;
    this.sceneKey=signature;
    this.depth.fill(Infinity);
    this.color.copy(scene.background?.isColor?scene.background:new Color(0)).convertLinearToSRGB();
    this.pixels.fill(scene.background?.isColor?packed(this.color.r*255,this.color.g*255,this.color.b*255):0);
    const keyLight=lights.sort((a,b)=>b.intensity-a.intensity)[0];
    this.light.set(-.4,1,.7);
    if(keyLight)this.light.copy(keyLight.position).sub(keyLight.target.position);
    this.light.normalize();
    // Opaque meshes write depth before fine lines and transparent overlays.
    objects.sort((a,b)=>Number(a[0].isLine||a[1].transparent)-Number(b[0].isLine||b[1].transparent));
    for(const [object,mat] of objects)this.drawObject(object,mat);
    this.ctx.putImageData(this.image,0,0);
  }
  triangle(s,a,b,c,color,uv=null) {
    const x=s[a], y=s[a+1], z=s[a+2], x1=s[b],y1=s[b+1],z1=s[b+2],x2=s[c],y2=s[c+1],z2=s[c+2];
    if(z< -1||z1< -1||z2< -1||Math.min(z,z1,z2)>1)return;
    const dx1=x1-x, dx2=x2-x, dy1=y1-y, dy2=y2-y, det=dx1*dy2-dx2*dy1;
    if(Math.abs(det)<.001)return;
    const w=this.image.width, h=this.image.height;
    const left=Math.max(0,Math.ceil(Math.min(x,x1,x2)-.5)),right=Math.min(w-1,Math.floor(Math.max(x,x1,x2)-.5));
    const top=Math.max(0,Math.ceil(Math.min(y,y1,y2)-.5)),bottom=Math.min(h-1,Math.floor(Math.max(y,y1,y2)-.5));
    const inv=1/det, dudx=dy2*inv,dvdx=-dy1*inv;
    for(let j=top;j<=bottom;j++){
      let u=((left+.5-x)*dy2-(j+.5-y)*dx2)*inv, v=((j+.5-y)*dx1-(left+.5-x)*dy1)*inv;
      for(let i=left, k=j*w+left;i<=right;i++,k++,u+=dudx,v+=dvdx){
        if(u<0 || v<0 || u+v>1)continue;
        const d=z+(z1-z)*u+(z2-z)*v;
        if(d<this.depth[k]){
          let shaded=color;
          if(uv){
            const t=1-u-v, inv=t*uv[0]+u*uv[3]+v*uv[6];
            const px=Math.floor((t*uv[1]+u*uv[4]+v*uv[7])/inv)&255;
            const py=Math.floor((t*uv[2]+u*uv[5]+v*uv[8])/inv)&255;
            const val=this.texels[px+py*256]/234;
            shaded=packed((color&255)*val,(color>>>8&255)*val,(color>>>16&255)*val,color>>>24);
          }
          const alpha=shaded>>>24;
          if(alpha===255){this.depth[k]=d;this.pixels[k]=shaded;}
          else {
            const old=this.pixels[k], a=alpha/255, b=(old>>>24)/255*(1-a),total=a+b;
            const chan=offset=>(((shaded>>>offset)&255)*a+((old>>>offset)&255)*b)/total;
            if(total)this.pixels[k]=packed(chan(0),chan(8),chan(16),Math.round(255*total));
          }
        }
      }
    }
  }
  drawObject(obj,mat){
    const geo=obj.geometry, lines=!!obj.isLine;
    let mesh=this.cache.get(geo);if(!mesh){mesh=displayMesh(geo,lines);this.cache.set(geo,mesh);}
    const {vertices:v,screen:s,indices:idx,normals:n,distance:dist}=mesh;
    const m=this.matrix.multiplyMatrices(this.projection,obj.matrixWorld).elements,w=this.image.width,h=this.image.height;
    this.texels=null;
    if(mat.map?.image){
      if(!this.maps.has(mat.map)){
        const cv=document.createElement('canvas');cv.width=cv.height=256;const ctx=cv.getContext('2d');
        ctx.drawImage(mat.map.image,0,0,256,256);
        const rgba=ctx.getImageData(0,0,256,256).data;
        this.maps.set(mat.map,Uint8Array.from({length:65536},(_,i)=>rgba[4*i]));
      }
      this.texels=this.maps.get(mat.map);
    }
    const plane=mat.clippingPlanes?.[0]?.clone().applyMatrix4(obj.matrixWorld.clone().invert());
    for(let i=0;i<v.length;i+=3) {
      const x=v[i],y=v[i+1],z=v[i+2], d=m[3]*x+m[7]*y+m[11]*z+m[15];
      mesh.invW[i/3]=1/d;
      s[i]=(1+(m[0]*x+m[4]*y+m[8]*z+m[12])/d)*w/2;
      s[i+1]=(1-(m[1]*x+m[5]*y+m[9]*z+m[13])/d)*h/2;
      s[i+2]=d>0?(m[2]*x+m[6]*y+m[10]*z+m[14])/d:-2;
      if(plane)dist[i/3]=plane.normal.x*x+plane.normal.y*y+plane.normal.z*z+plane.constant;
    }
    const rgb=this.color.copy(mat.color||new Color(0xffffff)).convertLinearToSRGB();
    const r=rgb.r*255,g=rgb.g*255,b=rgb.b*255;
    if(lines){
      const alpha=Math.round((mat.opacity??1)*255), base=packed(r,g,b,alpha);
      const attr=mat.vertexColors && geo.getAttribute('color');
      const tint=new Color();
      for(let i=0; i<idx.length-1;i+=obj.isLineSegments?2:1) {
        const a=idx[i],c=idx[i+1];
        let start=0,end=1;
        const nearDistance=k=>{const j=k*3;return (m[3]+m[2])*v[j]+(m[7]+m[6])*v[j+1]+(m[11]+m[10])*v[j+2]+m[15]+m[14];};
        const limit=(da,db)=>{
          if(da<0 && db<0){end=-1;return;}
          if(da<0)start=Math.max(start,da/(da-db));
          else if(db<0)end=Math.min(end,da/(da-db));
        };
        if(plane)limit(dist[a],dist[c]);
        if(s[a*3+2]<-1 || s[c*3+2]<-1)limit(nearDistance(a),nearDistance(c));
        if(start>end)continue;
        let col=base;
        if(attr){tint.fromBufferAttribute(attr,a).convertLinearToSRGB();col=packed(r*tint.r,g*tint.g,b*tint.b,alpha);}
        if(start>0 || end<1){
          const at=t=>project(...[0,1,2].map(axis=>v[a*3+axis]+t*(v[c*3+axis]-v[a*3+axis])),m,w,h);
          const seg=[...at(start),...at(end)];
          seg[2]=Math.max(-1,seg[2]);seg[5]=Math.max(-1,seg[5]);
          this.line(seg,0,3,col,!!mat.depthTest);continue;
        }
        this.line(s,a*3,c*3,col,!!mat.depthTest);
      }
      return;
    }
    const localLight=this.light.clone().applyQuaternion(obj.getWorldQuaternion(new Quaternion()).invert());
    for(let i=0;i<idx.length;i+=3) {
      const a=idx[i],b1=idx[i+1],c=idx[i+2];
      if(plane && dist[a]<0 && dist[b1]<0 && dist[c]<0)continue;
      const light=mat.isMeshBasicMaterial?1:.55+.48*Math.max(0,n[i]*localLight.x+n[i+1]*localLight.y+n[i+2]*localLight.z)+.08*Math.max(0,n[i+1]);
      const color=packed(r*light*(mesh.tones?.[a*3]??1),g*light*(mesh.tones?.[a*3+1]??1),b*light*(mesh.tones?.[a*3+2]??1),Math.round((mat.opacity??1)*255));
      if(s[a*3+2]<-1 && s[b1*3+2]<-1 && s[c*3+2]<-1)continue;
      const behind=s[a*3+2]<-1 || s[b1*3+2]<-1 || s[c*3+2]<-1;
      if(behind || (plane && (dist[a]<0||dist[b1]<0||dist[c]<0))){
        let polygon=[a,b1,c].map(k=>[v[3*k],v[3*k+1],v[3*k+2]]);
        const clip=distance=>{
          const out=[];
          for(let j=0;j<polygon.length;j++){
            const p=polygon[j],q=polygon[(j+1)%polygon.length];
            const dp=distance(p),dq=distance(q);
            if(dp>=0)out.push(p);
            if((dp<0)!==(dq<0)){
              const t=dp/(dp-dq);
              out.push(p.map((x,k)=>x+t*(q[k]-x)));
            }
          }
          polygon=out;
        };
        if(behind)clip(p=>(m[3]+m[2])*p[0]+(m[7]+m[6])*p[1]+(m[11]+m[10])*p[2]+m[15]+m[14]);
        if(plane)clip(p=>plane.normal.x*p[0]+plane.normal.y*p[1]+plane.normal.z*p[2]+plane.constant);
        const pts=polygon.flatMap(p=>project(p[0],p[1],p[2],m,w,h));
        for(let k=2;k<pts.length;k+=3)pts[k]=Math.max(-1,pts[k]);
        for(let k=3;k+3<pts.length;k+=3)this.triangle(pts,0,k,k+3,color);
      }else {
        let uv=null;
        if(this.texels){
          const ax=Math.abs(n[i]),ay=Math.abs(n[i+1]),az=Math.abs(n[i+2]);
          const hAxis=ax>az && ax>ay?2:0,vAxis=ay>=ax && ay>=az?2:1;
          uv=[];
          for(const k of [a,b1,c]){const inv=mesh.invW[k];uv.push(inv,v[k*3+hAxis]*80*inv,-v[k*3+vAxis]*80*inv);}
        }
        this.triangle(s,a*3,b1*3,c*3,color,uv);
      }
    }
  }
  line(s,a,b,color,depthTest){
    if(s[a+2]<-1 || s[b+2]<-1)return;
    const dx=s[b]-s[a],dy=s[b+1]-s[a+1],dz=s[b+2]-s[a+2],w=this.image.width,h=this.image.height;
    let lo=0,hi=1;
    for(const [start,delta,last] of [[s[a],dx,w-1],[s[a+1],dy,h-1]]) {
      if(Math.abs(delta)<1e-8){if(start<0||start>last)return;continue;}
      const t0=-start/delta,t1=(last-start)/delta;
      lo=Math.max(lo,Math.min(t0,t1));hi=Math.min(hi,Math.max(t0,t1));
    }
    if(lo>hi)return;
    const steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))*(hi-lo)));
    for(let j=0;j<=steps;j++){
      const t=lo+(hi-lo)*j/steps,k=Math.round(s[a+1]+dy*t)*w+Math.round(s[a]+dx*t);
      if(!depthTest || s[a+2]+t*dz-.000002 < this.depth[k])this.pixels[k]=color;
    }
  }
}



