import * as T from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { createDrawings } from './drawings.js';

import { finishes,materialLibrary,mapSurface,lightStudio } from './scene-materials.js';
import { toCreasedNormals } from './vendor/BufferGeometryUtils.js';
import { createTerrain } from './terrain.js';
const vec = (a) => new T.Vector3().fromArray(a);
const center = box => box.getCenter(new T.Vector3());
const highlight = 0x37e2ba;

export async function createViewport({host,elevation,section,meta,extras,onPick,onStation}) {
  const scene = new T.Scene();
  const world = new T.Box3(vec(meta.camera.bboxMin),vec(meta.camera.bboxMax));
  const camera = new T.PerspectiveCamera(39,1,0.12,3000);
  let canvas = document.createElement('canvas');
  let renderer, software = false;
  try {
    renderer = new T.WebGLRenderer({canvas,alpha:true,antialias:true});
    renderer.localClippingEnabled = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0,0);
  } catch {
    const { CanvasSoftwareRenderer } = await import('./software-renderer.js');
    canvas = document.createElement('canvas');
    renderer = new CanvasSoftwareRenderer({canvas,alpha:true});
    software = true;
  }
  renderer.setPixelRatio(Math.min(2.5,Math.max(1.5,devicePixelRatio || 1)));
  Object.assign(canvas.style,{display:'block',width:'100%',height:'100%',touchAction:'none'});
  canvas.setAttribute('aria-label','可旋转、缩放和点选的桥梁三维模型');
  host.style.background='radial-gradient(ellipse at 63% 24%,#344654 0%,#223441 44%,#142532 78%,#10202c 100%)';
  host.replaceChildren(canvas);
  host.dataset.renderer = software ? 'canvas' : 'webgl';
  const control = new OrbitControls(camera,canvas);
  control.mouseButtons.MIDDLE=T.MOUSE.PAN;
  canvas.addEventListener('mousedown',e=>{if(e.button===1)e.preventDefault();});
  control.enableDamping=false;
  control.minDistance=1.2;
  control.maxDistance=1400;
  control.maxPolarAngle=Math.PI*0.91;
  const topLight=new T.HemisphereLight(0xeaf3ff,0x637a8a,0.97);
  scene.add(topLight);
  const light = new T.DirectionalLight(0xfff4e6,1.9);
  light.position.set(-38,70,50);scene.add(light,light.target);
  light.castShadow=!software;
  light.shadow.mapSize.set(2048,2048);
  light.shadow.camera.near=1;
  light.shadow.camera.far=225;
  light.shadow.bias=-0.00015;
  light.shadow.normalBias=0.035;
  const rim = new T.DirectionalLight(0xc3e5ff,0.65);
  rim.position.set(60,45,-75);scene.add(rim);
  scene.fog = new T.Fog(0x5a6666,340,1200);
  const make=materialLibrary(renderer);lightStudio(renderer,scene);
  const terrain=createTerrain(meta,make);scene.add(terrain.group);
  const gltf = await new GLTFLoader().loadAsync('./assets/bridge.glb');
  scene.add(gltf.scene);for(const mesh of extras.values())gltf.scene.add(mesh);
  const meshes = new Map(), records=new Map(), boxes=new Map();
  for (const e of meta.elements) {
    const mesh=gltf.scene.getObjectByName(e.id);
    if (!mesh?.isMesh) throw new Error('模型缺少构件 ' + e.id);
    mesh.userData.elementId=e.id;
    const [tone,rough,metal]=finishes[e.category];
    if(!e.supplemental && e.triangles<12000){
      const original=mesh.geometry;
      mesh.geometry=toCreasedNormals(original,Math.PI/5);
      if(mesh.geometry!==original)original.dispose();
    }
    mapSurface(mesh.geometry);
    mesh.material=make(tone,rough,metal,metal>.3?null:'form');
    if(e.category==='钢轨' && !e.supplemental){
      const p=mesh.geometry.attributes.position,col=new Float32Array(p.count*3);
      for(let i=0;i<p.count;i++){
        const h=p.getY(i);const c=h<8.96?[.67,.61,.53]:h>9.16?[.96,.97,1]:[.29,.21,.16];col.set(c,i*3);
      }
      mesh.geometry.setAttribute('color',new T.BufferAttribute(col,3));
    }
    mesh.material.vertexColors=!!mesh.geometry.attributes.color;
    mesh.castShadow=true;mesh.receiveShadow=true;mesh.material.clipShadows=true;
    meshes.set(e.id,mesh); records.set(e.id,e);
    boxes.set(e.id,new T.Box3(vec(e.bbox_min),vec(e.bbox_max)));
  }
  gltf.scene.updateMatrixWorld(true);
  const objects=[...meshes.values()];
  const stationBoxes=[],capCenters=[];
  for (let n=0;n<16;n++) {
    const group=new T.Box3();
    for(const e of meta.elements.filter(e=>e.station===n)) {
      const box=boxes.get(e.id); group.union(box);
      if(e.category==='承台')capCenters[n]=center(box);
    }
    stationBoxes.push(group);
  }
  const drawings=createDrawings({elevation,section,meta,meshes,onStation});
  const label = document.createElement('span');
  Object.assign(label.style,{position:'absolute',pointerEvents:'none',zIndex:2,whiteSpace:'nowrap',
    border:'1px solid #66e0c7',borderRadius:'4px',color:'#bdfff0',font:'600 13px "Microsoft YaHei",sans-serif',
    padding:'4px 9px',background:'rgba(16,43,50,.92)',boxShadow:'0 3px 12px #101f2877'});
  host.append(label);
  const leader=document.createElementNS('http://www.w3.org/2000/svg','svg');
  Object.assign(leader.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none'});
  leader.innerHTML='<path fill="none" stroke="#69ebca" stroke-width="1.3"/><circle r="2.8" fill="#abffe5"/>';
  host.append(leader);
  const axes=document.createElement('canvas');
  axes.width=136;axes.height=136;
  Object.assign(axes.style,{position:'absolute',top:'12px',right:'10px',width:'62px',height:'62px',pointerEvents:'none'});
  host.append(axes);
  function drawAxes() {
    const ctx=axes.getContext('2d');ctx.clearRect(0,0,136,136);
    const inv=camera.quaternion.clone().invert();
    const parts=[['X',new T.Vector3(1,0,0),'#cda488'],['Y',new T.Vector3(0,1,0),'#71dbc4'],
      ['Z',new T.Vector3(0,0,1),'#82add6']].map(([s,v,c])=>[s,v.applyQuaternion(inv),c]).sort((a,b)=>a[1].z-b[1].z);
    for(const [s,v,c] of parts) {
      ctx.strokeStyle=c;ctx.fillStyle=c;ctx.lineWidth=2.6;ctx.beginPath();ctx.moveTo(66,68);
      ctx.lineTo(66+v.x*35,68-v.y*35);ctx.stroke();ctx.font='600 19px sans-serif';ctx.textAlign='center';
      ctx.fillText(s,66+48*v.x,74-48*v.y);
    }
  }
  const plane=new T.Plane(new T.Vector3(1,0,0),0);
  let station=3,selected=null,clipping=false,labels=true,slice=0.5,cutX=0,outline=null;
  let width=1,height=1,frame=0,disposed=false,needsDrawings=true,animation=null,firstFocus=true;
  function placeLabel() {
    const visible=labels && selected && meshes.get(selected)?.visible;
    let p;
    if (visible) {
      p=center(boxes.get(selected));
      if (!clipping || plane.distanceToPoint(p)>=-0.1) p.project(camera);
      else p=null;
    }
    const shown=!!p && Math.abs(p.x)<0.97 && Math.abs(p.y)<0.96 && Math.abs(p.z)<1;
    label.hidden=!shown;leader.style.display=shown?'block':'none';
    if(!shown)return;
    const x=(p.x+1)*width/2,y=(1-p.y)*height/2;
    let left=x+42;
    if (left+label.offsetWidth+8>width)left=Math.max(4,x-label.offsetWidth-42);
    const top=Math.max(8,Math.min(height-32,y-40)),end=left>x?left:left+label.offsetWidth;
    label.style.left=left+'px';label.style.top=top+'px';
    leader.firstElementChild.setAttribute('d','M '+x+' '+y+' L '+(end+(left>x?-12:12))+' '+(top+13)+' L '+end+' '+(top+13));
    leader.lastElementChild.setAttribute('cx',x);leader.lastElementChild.setAttribute('cy',y);
  }
  function invalidate(diagrams=false) {
    if(diagrams)needsDrawings=true;
    if (!disposed && !frame) frame=requestAnimationFrame(render);
  }
  function render(time) {
    frame=0;
    if(disposed)return;
    if(animation) {
      const f=Math.min(1,(time-animation.start)/440);
      const s=f*f*(3-2*f);
      camera.position.lerpVectors(animation.fromEye,animation.toEye,s);
      control.target.lerpVectors(animation.from,animation.to,s);
      camera.lookAt(control.target);
      if(f<1) invalidate();else animation=null;
    }
    control.update();camera.updateMatrixWorld();scene.updateMatrixWorld();
    renderer.render(scene,camera);placeLabel();drawAxes();
    if(needsDrawings) {
      needsDrawings=false;
      drawings.draw({station,selected,cutX,labels});
    }
  }
  control.addEventListener('change',()=>invalidate());
  control.addEventListener('start',()=>{animation=null;});
  function lightAt(target,extent) {
    const half=Math.max(32,Math.min(260,extent));
    light.target.position.copy(target);
    light.position.copy(target).add(new T.Vector3(-.55,1,.72).multiplyScalar(half+48));
    Object.assign(light.shadow.camera,{left:-half,right:half,top:half,bottom:-half,far:half*4+160});
    light.shadow.camera.updateProjectionMatrix();
    if(!software)renderer.shadowMap.needsUpdate=true;
  }
  function aim(target,offset) {
    lightAt(target,offset.length()*.74);
    const toEye=target.clone().add(offset);
    if(firstFocus || software || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      firstFocus=false;animation=null;control.target.copy(target);camera.position.copy(toEye);control.update();
    } else animation={to:target.clone(),toEye,from:control.target.clone(),fromEye:camera.position.clone(),start:performance.now()};
    invalidate();
  }
  function focusStation(n) {
    const box=stationBoxes[n].clone();
    const cap=capCenters[n];
    for(const e of meta.elements) {
      if(e.category==='梁体' && e.bbox_min[0]-1<=cap.x && e.bbox_max[0]+1>=cap.x)
        box.max.y=Math.max(box.max.y,e.bbox_max[1]);
    }
    const h=Math.max(18,box.max.y-box.min.y);
    const target=new T.Vector3(cap.x,box.min.y+h*0.54,cap.z);
    const distance=(h*1.17)/(2*Math.tan(camera.fov*Math.PI/360));
    const dir=new T.Vector3(n===15?1.25:-1.25,0.88,1.06).normalize();
    aim(target,dir.multiplyScalar(distance));
  }
  function overview() {
    const target=center(world);
    const size=world.getSize(new T.Vector3());
    const direction=new T.Vector3(-0.13,0.30,1).normalize();
    const halfH=Math.max(size.y*0.65,size.x/(camera.aspect*1.76));
    const distance=halfH/Math.tan(camera.fov*Math.PI/360)+size.x*0.078;
    aim(target,direction.multiplyScalar(distance));
  }
  function setCut() {
    const at=capCenters[station].x;
    const spanBefore=station===0?9:at-capCenters[station-1].x;
    const spanAfter=station===15?9:capCenters[station+1].x-at;
    cutX=at+(clipping?(slice-0.5)*(slice<0.5?spanBefore:spanAfter):0);
    plane.constant=-cutX;
    if(clipping && !software)renderer.shadowMap.needsUpdate=true;
    invalidate(true);
  }
  function adjustPlanes() {
    if(!software)renderer.shadowMap.needsUpdate=true;
    const planes=clipping?[plane]:null;
    terrain.clip(planes);
    for(const mesh of objects) {
      mesh.material.clippingPlanes=planes;
      mesh.material.needsUpdate=true;
    }
    if(outline){outline.material.clippingPlanes=planes;outline.material.needsUpdate=true;}
    setCut();
  }
  function clearOutline() {
    if(!outline)return;
    scene.remove(outline);outline.geometry.dispose();outline.material.dispose();outline=null;
  }
  function select(id,opts={}) {
    clearOutline();
    if(selected) {
      const old=meshes.get(selected);
      old.material.color.setHex(finishes[records.get(selected).category][0]);
      old.material.emissive.setHex(0);
    }
    selected=meshes.has(id)?id:null;
    if(selected) {
      const mesh=meshes.get(id),e=records.get(id);
      mesh.material.color.setHex(highlight);mesh.material.emissive.setHex(0x073529);
      if(e.triangles<12000) {
        outline=new T.LineSegments(new T.EdgesGeometry(mesh.geometry,25),
          new T.LineBasicMaterial({color:0x91f6da,transparent:true,opacity:.8,clippingPlanes:clipping?[plane]:null}));
        outline.matrixAutoUpdate=false;outline.matrix.copy(mesh.matrixWorld);scene.add(outline);
      }
      label.textContent=opts.label||e.category;
      if(opts.focus!==false){
        if(e.station!==null)focusStation(e.station);
        else if(e.category==='栏杆')overview();
        else {
          const box=boxes.get(id);
          const d=Math.max(18,box.getSize(new T.Vector3()).length()*1.1);
          aim(center(box),new T.Vector3(-.75,.56,1).normalize().multiplyScalar(d));
        }
      }
    }
    invalidate(true);
  }
  const raycast=new T.Raycaster();
  let down=null;
  function press(e) {down=e.isPrimary && e.button===0?[e.clientX,e.clientY]:null;}
  function move(e) {if(down && Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)down=null;}
  function release(e) {
    if(!down || e.button!==0)return;
    const saved=down;down=null;
    if(Math.hypot(e.clientX-saved[0],e.clientY-saved[1])>5)return;
    const rect=canvas.getBoundingClientRect();
    const p=new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
    camera.updateMatrixWorld();raycast.setFromCamera(p,camera);
    const hits=raycast.intersectObjects(objects.filter(o=>o.visible),false);
    const hit=hits.find(h=>!clipping || plane.distanceToPoint(h.point)>=-0.001);
    if(!hit)return;
    if(terrain.group.visible){
      const blockers=terrain.group.children.filter(o=>!o.material.transparent);
      const first=raycast.intersectObjects(blockers,false).find(h=>!clipping || plane.distanceToPoint(h.point)>=0);
      if(first && first.distance+.01<hit.distance)return;
    }
    onPick?.(hit.object.userData.elementId);
  }
  canvas.addEventListener('pointerdown',press,true);canvas.addEventListener('pointermove',move,true);
  canvas.addEventListener('pointerup',release,true);
  canvas.addEventListener('pointercancel',()=>{down=null;},true);
  function resize(){
    width=Math.max(1,host.clientWidth);height=Math.max(1,host.clientHeight);
    camera.aspect=width/height;camera.updateProjectionMatrix();renderer.setSize(width,height,false);invalidate(true);
  }
  canvas.addEventListener('webglcontextlost',async event=>{
    event.preventDefault();
    if(software || disposed)return;
    software=true;
    const {CanvasSoftwareRenderer}=await import('./software-renderer.js');
    if(disposed)return;
    const fallback=document.createElement('canvas');
    Object.assign(fallback.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none'});
    canvas.after(fallback);
    renderer=new CanvasSoftwareRenderer({canvas:fallback});
    renderer.setPixelRatio(Math.max(1.5,devicePixelRatio||1));
    host.dataset.renderer='canvas';resize();
  });
  const observer=new ResizeObserver(resize);
  [host,elevation,section].forEach(el=>observer.observe(el));
  resize();setCut();
  return {
    select,focusStation,overview,resize,
    setSoil(mode){terrain.setMode(mode);invalidate();},
    setTool(tool){control.mouseButtons.LEFT=tool==='pan'?T.MOUSE.PAN:T.MOUSE.ROTATE;canvas.style.cursor=tool==='pan'?'move':'grab';},
    setLabels(on){labels=!!on;invalidate(true);},
    setVisible(id,on){if(!software)renderer.shadowMap.needsUpdate=true;const m=meshes.get(id);if(m)m.visible=on;if(id===selected && outline)outline.visible=on;invalidate(true);},
    setStation(n){if(capCenters[n]){station=n;setCut();}},
    setClipping(on){clipping=!!on;adjustPlanes();},
    setSlice(fraction){slice=Math.max(0,Math.min(1,fraction));setCut();},
    preview:(id,container)=>drawings.preview(id,container),
    dispose(){disposed=true;observer.disconnect();cancelAnimationFrame(frame);clearOutline();drawings.dispose();
      control.dispose();scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose?.();});renderer.dispose();host.replaceChildren();}
  };
}


