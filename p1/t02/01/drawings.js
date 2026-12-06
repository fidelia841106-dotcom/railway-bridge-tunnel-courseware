import { EdgesGeometry } from './vendor/three.module.min.js';
// Orthographic projections and true triangle/plane intersections in model metres.
function hull(points) {
  points.sort((a,b) => a[0]-b[0] || a[1]-b[1]);
  const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  function add(side, point) {
    while (side.length > 1 && cross(side.at(-2),side.at(-1),point) <= 0) side.pop();
    side.push(point);
  }
  const lower=[], upper=[];
  for (const p of points) add(lower,p);
  for (let i=points.length-1;i>=0;i--) add(upper,points[i]);
  return lower.slice(0,-1).concat(upper.slice(0,-1));
}
function silhouette(mesh, project) {
  const pos=mesh.geometry.attributes.position, points=[];
  const stride=Math.max(1,Math.ceil(pos.count/6000));
  for(let i=0;i<pos.count;i+=stride) points.push(project(pos.getX(i),pos.getY(i),pos.getZ(i)));
  return hull(points);
}
function mount(host) {
  const canvas=document.createElement('canvas');
  canvas.style.cssText='width:100%;height:100%;display:block';
  host.replaceChildren(canvas);
  return canvas;
}
function sheet(canvas) {
  const w=canvas.clientWidth,h=canvas.clientHeight;
  const ratio=Math.min(devicePixelRatio||1,2);
  canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio));
  const g=canvas.getContext('2d');
  g.scale(ratio,ratio);
  const grad=g.createLinearGradient(0,0,0,h);
  grad.addColorStop(0,'#13232e'); grad.addColorStop(1,'#111c27');
  g.fillStyle=grad;g.fillRect(0,0,w,h);
  g.strokeStyle='rgba(96,151,174,.09)';g.lineWidth=.7;g.beginPath();
  for(let x=12;x<w;x+=20){g.moveTo(x,0);g.lineTo(x,h);}
  for(let y=12;y<h;y+=20){g.moveTo(0,y);g.lineTo(w,y);}
  g.stroke();
  return {g,w,h};
}
function mapper(points,w,h,marginX,marginY) {
  let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity;
  for(const [x,y] of points){l=Math.min(l,x);r=Math.max(r,x);b=Math.min(b,y);t=Math.max(t,y);}
  const s=Math.max(.01,Math.min((w-2*marginX)/Math.max(.01,r-l),(h-2*marginY)/Math.max(.01,t-b)));
  return ([x,y])=>[(x-(l+r)/2)*s+w/2,((t+b)/2-y)*s+h/2];
}
function polygon(g,poly,map,stroke,fill) {
  if(!poly.length)return;
  g.beginPath();poly.forEach((p,i)=>i?g.lineTo(...map(p)):g.moveTo(...map(p)));g.closePath();
  if(fill){g.fillStyle=fill;g.fill();}
  g.strokeStyle=stroke;g.stroke();
}
const midpoint=(e,axis)=>(e.bbox_min[axis]+e.bbox_max[axis])/2;
export function createDrawings({elevation,section,meta,meshes,onStation}) {
  const side=mount(elevation), cross=mount(section);
  side.setAttribute('aria-label','全桥立面，点选墩台定位');side.style.cursor='crosshair';
  cross.setAttribute('aria-label','当前墩台的横剖面');
  const records=meta.elements.filter(e=>meshes.has(e.id));
  const caps=records.filter(e=>e.category==='承台').sort((a,b)=>a.station-b.station);
  const projection=new Map(), edgeLines=new Map(), positions=[];
  let last,frame=0,previewObserver;
  function outline(e,axis){
    const key=e.id+axis;
    if(!projection.has(key)){
      const fn=axis==='side'?(x,y)=>[x,y]:axis==='end'?(_,y,z)=>[z,y]:(x,y,z)=>[.75*x-.66*z,y-.32*x-.36*z];
      projection.set(key,silhouette(meshes.get(e.id),fn));
    }
    return projection.get(key);
  }
  function visible(e){return meshes.get(e.id).visible;}
  function drawEdges(g,item,map){
    if(item.triangles>8000)return;
    if(!edgeLines.has(item.id)){
      const geometry=new EdgesGeometry(meshes.get(item.id).geometry,30);
      const pos=geometry.attributes.position,lines=[];
      for(let i=0;i<pos.count;i++) {
        const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
        lines.push([.75*x-.66*z,y-.32*x-.36*z]);
      }
      edgeLines.set(item.id,lines);geometry.dispose();
    }
    g.beginPath();
    edgeLines.get(item.id).forEach((p,i)=>i%2?g.lineTo(...map(p)):g.moveTo(...map(p)));g.stroke();
  }

  function drawSide(st) {
    const {g,w,h}=sheet(side), lo=meta.camera.bboxMin, hi=meta.camera.bboxMax;
    const fit=mapper([[lo[0],lo[1]],[hi[0],hi[1]]],w,h-12,15,14);
    const map=p=>{const q=fit(p);q[1]-=1;return q;};
    for(const e of records.filter(visible)){
      const selected=e.id===st.selected;
      g.lineWidth=selected?1.7:.8;
      polygon(g,outline(e,'side'),map,selected?'#55efd1':'#acbeca',selected?'#318f86':'#2a3d4b');
    }
    positions.length=0;
    for(const c of caps){
      const active=c.station===st.station && st.labels;
      const [x]=map([midpoint(c,0),0]);
      positions.push({x,n:c.station});
      if(!st.labels)continue;
      if(!active && c.station!==0 && c.station!==15 && (w<360 || c.station%3!==0 || Math.abs(c.station-st.station)<=1)) continue;
      if(active){
        const [,y]=map([0,c.bbox_max[1]]);
        g.strokeStyle='#49e4c6';g.lineWidth=1;g.beginPath();g.moveTo(x,y);g.lineTo(x,h-22);g.stroke();
        g.fillStyle='#45dec4';g.beginPath();g.arc(x,y,2.4,0,Math.PI*2);g.fill();
      }
      g.textAlign='center';g.font=(active?'bold ':'')+'11px "Microsoft YaHei",sans-serif';
      g.fillStyle=active?'#5af4cf':'#9bafbb';
      g.fillText(c.station===0?'衢州台':c.station===15?'宁德台':String(c.station)+(active?' 号墩':''),Math.max(21,Math.min(w-21,x)),h-8);
    }
  }
  function traceSlice(g,e,plane,map) {
    const geo=meshes.get(e.id).geometry, pos=geo.attributes.position, index=geo.index?.array;
    const count=index?.length??pos.count;g.beginPath();
    for(let i=0;i<count;i+=3){
      const a=index?index[i]:i, b=index?index[i+1]:i+1, c=index?index[i+2]:i+2;
      const ax=pos.getX(a),bx=pos.getX(b),cx=pos.getX(c);
      if((ax<plane&&bx<plane&&cx<plane)||(ax>=plane&&bx>=plane&&cx>=plane))continue;
      const ids=[a,b,c],xx=[ax,bx,cx];let started=false;
      for(let j=0;j<3;j++){
        const k=(j+1)%3;
        if((xx[j]<plane)===(xx[k]<plane))continue;
        const f=(plane-xx[j])/(xx[k]-xx[j]),u=ids[j],v=ids[k];
        const point=map([pos.getZ(u)+(pos.getZ(v)-pos.getZ(u))*f,pos.getY(u)+(pos.getY(v)-pos.getY(u))*f]);
        if(started)g.lineTo(...point);else g.moveTo(...point);started=true;
      }
    }
    g.stroke();
  }
  function drawCross(st){
    const cap=caps.find(c=>c.station===st.station)??caps[3];
    const x=Number.isFinite(st.cutX)?st.cutX:midpoint(cap,0);
    const members=records.filter(e=>e.station===cap.station || (e.station===null && e.bbox_min[0]<=x+.02 && e.bbox_max[0]>=x-.02));
    const {g,w,h}=sheet(cross);
    const bounds=members.flatMap(e=>[[e.bbox_min[2],e.bbox_min[1]],[e.bbox_max[2],e.bbox_max[1]]]);
    const map=mapper(bounds,w,h,22,12);
    for(const e of members.filter(visible)){
      const selected=e.id===st.selected;
      g.lineWidth=selected?1.25:.7;
      polygon(g,outline(e,'end'),map,selected?'#49dbbf':'#658192',selected?'#265952':'rgba(76,102,118,.11)');
    }
    for(const e of members.filter(visible)){
      if(x<e.bbox_min[0]||x>e.bbox_max[0])continue;
      g.lineWidth=e.id===st.selected?1.8:1.15;
      g.strokeStyle=e.id===st.selected?'#6affde':'#d6e2e8';traceSlice(g,e,x+.00003,map);
    }
    if(st.labels && w>180){
      g.fillStyle='#97afb9';g.font='10px "Microsoft YaHei", sans-serif';g.fillText('投影 / 剖线',10,h-9);
    }
  }
  function draw(state){
    last=state;
    if(!frame)frame=requestAnimationFrame(()=>{
      frame=0;drawSide(last);drawCross(last);
    });
  }
  function clickStation(ev){
    if(!positions.length || !last?.labels)return;
    const x=ev.clientX-side.getBoundingClientRect().left;
    onStation(positions.reduce((a,b)=>Math.abs(a.x-x)<Math.abs(b.x-x)?a:b).n);
  }
  side.addEventListener('click',clickStation);
  const obs=new ResizeObserver(()=>{if(last)draw(last);});obs.observe(side);obs.observe(cross);
  function preview(id,container){
    previewObserver?.disconnect();
    const e=records.find(x=>x.id===id);if(!e)return;
    const cv=mount(container);
    const data=[e];
    const projected=data.map(item=>({item,poly:outline(item,'iso')}));
    function paint(){
      const {g,w,h}=sheet(cv),map=mapper(projected.flatMap(p=>p.poly),w,h,24,10);
      // Draw piles behind the cap, then the visible pier above it.
      const order={'桩基':0,'承台':1,'墩身':2,'桥台':2};
      projected.sort((a,b)=>(order[a.item.category]??0)-(order[b.item.category]??0));
      for(const {item,poly} of projected){
        const active=item.id===id;g.lineWidth=active?1.8:.9;
        polygon(g,poly,map,active?'#60f0cd':'#95aab8',active?'#206e68':'#24333f');
        g.lineWidth=.6;g.strokeStyle=active?'#b1ffe7':'#7f97a7';drawEdges(g,item,map);
      }
    }
    paint();previewObserver=new ResizeObserver(paint);previewObserver.observe(container);
  }
  return {draw,preview,dispose(){obs.disconnect();previewObserver?.disconnect();cancelAnimationFrame(frame);side.removeEventListener('click',clickStation);}};
}
