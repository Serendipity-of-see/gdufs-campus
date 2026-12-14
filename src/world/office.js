import * as THREE from 'three';
import { extrudePoly } from '../core/geo.js';
import { pointInPolygon } from '../core/spatial.js';
import { createGeometryBatch, facadeEdges } from './buildingParts.js';

// Keep each roof wing inside its mapped footprint. Project its perimeter to a
// ridge with hipped ends, instead of putting one pyramid over the whole complex.
function wingRoof(spec, base) {
  const along = spec.axis === 'east' ? 0 : 1, across = 1-along;
  const lo = Math.min(...spec.poly.map(p=>p[along]));
  const hi = Math.max(...spec.poly.map(p=>p[along]));
  const low = Math.min(...spec.poly.map(p=>p[across]));
  const high = Math.max(...spec.poly.map(p=>p[across]));
  const half = Math.min((high-low)/2,(hi-lo)/2-0.01);
  const at=(u,v,y)=>{
    const q=[];q[along]=u;q[across]=v;
    return new THREE.Vector3(q[0],y,-q[1]);
  };
  const corners=[[lo,low],[hi,low],[hi,high],[lo,high]].map(p=>at(...p,base));
  const start=at(lo+half,(low+high)/2,base+spec.rise);
  const end=at(hi-half,(low+high)/2,base+spec.rise);
  const faces=[[corners[0],corners[1],end],[corners[0],end,start],
    [corners[2],corners[3],start],[corners[2],start,end],
    [corners[3],corners[0],start],[corners[1],corners[2],end]];
  const positions=[];
  const triangle=(a,b,c)=>{
    const normal=b.clone().sub(a).cross(c.clone().sub(a));
    if(normal.lengthSq()<1e-10) return;
    if(normal.y<0) [b,c]=[c,b];
    positions.push(...a.toArray(),...b.toArray(),...c.toArray());
  };
  // Intersect every roof plane with the triangulated footprint. Clipping only
  // its perimeter cannot stop a bounding-box ridge from spanning a concave notch.
  const points=spec.poly.map(p=>new THREE.Vector2(...p));
  for(const indices of THREE.ShapeUtils.triangulateShape(points,[])) {
    const ring=indices.map(i=>points[i]);
    const [a,b,c]=ring;
    const sign=Math.sign((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x));
    for(const face of faces) {
      let clipped=face;
      for(let edge=0;edge<3&&clipped.length;edge++) {
        const a=ring[edge],b=ring[(edge+1)%3],next=[];
        const distance=p=>sign*((b.x-a.x)*(-p.z-a.y)-(b.y-a.y)*(p.x-a.x));
        for(let i=0;i<clipped.length;i++) {
          const previous=clipped[(i+clipped.length-1)%clipped.length],current=clipped[i];
          const before=distance(previous),after=distance(current);
          if((before>=0)!==(after>=0)) next.push(previous.clone().lerp(current,before/(before-after)));
          if(after>=0) next.push(current);
        }
        clipped=next;
      }
      for(let i=1;i<clipped.length-1;i++) triangle(clipped[0],clipped[i],clipped[i+1]);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.computeVertexNormals();
  return geometry;
}

export function buildOffice(b,M) {
  const g=new THREE.Group();g.name=`office-${b.id}`;
  const add=createGeometryBatch(g),h=b.height,step=h/b.floors;
  const principal=b.id==='osm-307437432';
  const faculty=b.id==='osm-307437431';
  const body=b.officeBodyPoly||b.poly;
  if(b.forecourt) add('office-entry-forecourt',[extrudePoly(b.forecourt,0.01,0.07)],M.plazaLight);
  const upper=b.upperPolys||(b.upperPoly?[b.upperPoly]:null);
  if(upper) {
    add('office-masonry',[extrudePoly(body,0,h-step),...upper.map(poly=>extrudePoly(poly,h-step,h))],M.cream,true);
  } else add('office-masonry',[extrudePoly(body,0,h)],M.cream,true);
  if(b.entryUpperPoly) {
    add('office-entry-upper-storey',[extrudePoly(b.entryUpperPoly,9.35,h)],M.cream,true);
    add('administration-entry-landing',[extrudePoly(b.entryUpperPoly,0,2.1)],M.stone,true);
  }
  add('office-roof',[extrudePoly(b.porticoPoly?body:b.poly,h,h+0.18)],M.roofDark,true);
  add('office-hipped-roof-wings',(b.roofWings||[]).map(p=>wingRoof(p,h+0.18)),M.roofGrey,true);
  const glass=[],frames=[],brick=[],sills=[],gallery=[],piers=[];
  const edges=facadeEdges({...b,poly:body});
  for(const e of edges) {
    if(e.len<3.5) continue;
    const count=Math.max(1,Math.round((e.len-0.9)/4.2));
    const pitch=(e.len-0.9)/count;
    const openTop=e.nx<-.9&&((faculty&&e.len>40)||(b.porticoPoly&&e.len>10));
    for(let f=0;f<b.floors;f++) {
      const bottom=f*step;
      if(f) brick.push(e.box(0.4,e.len-0.4,bottom+0.55,0.95,0.14,0.06));
      if(openTop&&b.porticoPoly&&f===b.floors-1) continue;
      for(let i=0;i<count;i++) {
        const a=0.45+i*pitch+0.28,z=0.45+(i+1)*pitch-0.28;
        if(b.porticoPoly&&upper&&f===b.floors-1) {
          const inside=e.at((a+z)/2,0,-0.35);
          if(!upper.some(poly=>pointInPolygon(inside.x,-inside.z,poly))) continue;
        }
        const y=bottom+step*0.59;
        const out=openTop&&f===b.floors-1?-1.7:0.075;
        glass.push(e.box(a,z,y,step*0.59,0.09,out));
        for(const s of [a,(a+z)/2,z]) frames.push(e.box(s-0.035,s+0.035,y,step*0.62,0.12,out+0.05));
        frames.push(e.box(a,z,y+step*0.19,0.055,0.12,out+0.05));
        sills.push(e.box(a-0.06,z+0.06,bottom+step*0.28,0.12,0.23,out+0.07));
      }
    }
    if(openTop) {
      const floor=h-step+0.12;
      gallery.push(e.box(0,e.len,floor,0.24,2.0,-0.84));
      for(const y of [floor+0.56,floor+1.04]) gallery.push(e.box(0.4,e.len-0.4,y,0.065,0.065,0.08));
      for(let s=0.45;s<e.len;s+=4.2) piers.push(e.box(s-0.13,s+0.13,h-step/2,step,0.3,0.03));
    }
    for(let s=0.35;s<e.len;s+=pitch) piers.push(e.box(s-0.16,s+0.16,h/2,h,0.2,0.04));
  }
  add('office-window-glass',glass,M.glassDark);
  add('office-window-mullions',frames,M.roofDark);
  add('office-brick-spandrels',brick,M.orangeDeep);
  add('office-window-sills',sills,M.white);
  add('office-white-piers',piers,M.cream,true);
  add('office-open-top-gallery',gallery,M.white,true);
  if(b.porticoPoly) addFacultyPortico(g,b,M);
  if(!principal) return g;

  const front=facadeEdges({...b,poly:b.entryUpperPoly}).find(e=>e.nx>0.95);
  const p=front.at(front.len/2,0,0.3),x=p.x,z=p.z;
  const stone=[],joints=[];
  const box=(w,height,d,a,y,s)=>new THREE.BoxGeometry(w,height,d).translate(x+a,y,z+s);
  for(const side of [-1,1]) {
    stone.push(box(1.15,5.3,1.25,-0.4,2.1+5.3/2,side*5.9));
    for(let i=1;i<7;i++) joints.push(box(1.2,0.05,1.3,-0.4,2.1+i*0.76,side*5.9));
  }
  const arch=new THREE.Shape();
  arch.moveTo(-5.3,7.25);
  for(let i=1;i<=28;i++) {
    const t=i/28*2-1; arch.lineTo(t*5.3,7.25+1.4*(1-t*t));
  }
  arch.lineTo(5.3,9.05);arch.lineTo(-5.3,9.05);arch.closePath();
  const archGeometry=new THREE.ExtrudeGeometry(arch,{depth:0.62,bevelEnabled:false})
    .rotateY(Math.PI/2).translate(x-0.7,0,z);
  add('administration-arch',[archGeometry],M.cream,true);
  add('administration-stone-piers',stone,M.stone,true);
  add('administration-stone-joints',joints,M.cream);
  add('administration-eave',[box(5.3,0.38,14.5,-1.7,9.19,0)],M.roofGrey,true);
  add('administration-name-panel',[box(0.16,1.1,8.7,0.12,5.65,0)],M.white);
  const windows=[],windowFrames=[];
  for(const e of facadeEdges({...b,poly:b.entryUpperPoly})) {
    if(e.len<4) continue;
    windows.push(e.box(0.8,e.len-0.8,11.45,2.35,0.09,0.07));
    for(let s=0.8;s<e.len-0.7;s+=2.4) windowFrames.push(e.box(s-0.035,s+0.035,11.45,2.4,0.14,0.12));
  }
  add('administration-upper-front-glass',windows,M.glassDark);
  add('administration-upper-front-frames',windowFrames,M.cream);
  const stairs=[],rails=[];
  // Overlap the first tread with the mapped, slightly skewed landing edge.
  const stairStart=-0.5;
  for(let i=0;i<14;i++) {
    const rise=2.1*(14-i)/14;
    stairs.push(box(0.52,rise,15.2,stairStart+(i+0.5)*0.48,rise/2,0));
  }
  add('administration-entry-steps',stairs,M.stone,true);
  for(const side of [-1,1]) {
    const a=new THREE.Vector3(x+stairStart,3.15,z+side*7.75);
    const c=new THREE.Vector3(x+stairStart+6.72,1.05,z+side*7.75);
    const center=a.clone().lerp(c,0.5),dir=c.clone().sub(a);
    rails.push(new THREE.BoxGeometry(dir.length(),0.09,0.09)
      .rotateZ(Math.atan2(dir.y,dir.x)).translate(...center.toArray()));
    for(let i=0;i<=7;i++) rails.push(box(0.08,1.04,0.08,stairStart+i*0.96,2.1*(1-i/7)+0.52,side*7.75));
  }
  add('administration-stair-rails',rails,M.white);
  g.userData.sign={text:'校办公楼',position:[x+0.22,5.65,z],angle:Math.PI/2,width:7.5};
  return g;
}

function addFacultyPortico(g,b,M) {
  const add=createGeometryBatch(g);
  const e=facadeEdges({poly:b.porticoPoly}).find(e=>e.nx<-.7&&e.len>10);
  const piers=[],joints=[],rails=[],steps=[];
  for(const s of [1,e.len-1]) {
    piers.push(e.box(s-0.58,s+0.58,3.05,6.1,1.2,-0.2));
    piers.push(e.box(s-0.4,s+0.4,7.4,2.6,0.8,-0.2));
    for(let y=0.55;y<6.1;y+=0.65) joints.push(e.box(s-0.6,s+0.6,y,0.035,1.23,-0.2));
  }
  add('faculty-portico-stone-piers',piers,M.stone,true);
  add('faculty-portico-stone-joints',joints,M.cream);
  add('faculty-portico-canopy',[extrudePoly(b.porticoPoly,8.75,9.08)],M.cream,true);
  add('faculty-portico-roof',[extrudePoly(b.porticoPoly,9.08,9.28)],M.roofGrey,true);
  const half=(e.len-3)/2,shape=new THREE.Shape();
  shape.moveTo(-half,7.05);
  for(let i=1;i<=24;i++) {
    const t=i/24*2-1;shape.lineTo(t*half,7.05+1.18*(1-t*t));
  }
  shape.lineTo(half,8.74);shape.lineTo(-half,8.74);shape.closePath();
  const a=e.at(0,0),z=e.at(1,0),center=e.at(e.len/2,0,0.1);
  const angle=Math.atan2(a.z-z.z,z.x-a.x);
  add('faculty-portico-arch',[new THREE.ExtrudeGeometry(shape,{depth:0.55,bevelEnabled:false})
    .rotateY(angle).translate(center.x,0,center.z)],M.cream,true);
  add('faculty-portico-name-panel',[e.box(1.6,e.len-1.6,5.0,1.35,0.22,0.4)],M.white);
  add('faculty-portico-upper-floor',[extrudePoly(b.porticoPoly,3.9,4.18)],M.cream,true);
  for(const y of [4.55,4.85,5.15]) rails.push(e.box(1.5,e.len-1.5,y,0.055,0.06,0.2));
  add('faculty-portico-gallery-rails',rails,M.white);
  for(let i=0;i<4;i++) steps.push(e.box(0.3,e.len-0.3,0.08+(3-i)*0.08,
    0.16+(3-i)*0.16,0.5,0.6+(i+0.5)*0.48));
  add('faculty-portico-entry-steps',steps,M.stone,true);
  const sign=e.at(e.len/2,5.0,0.55);
  g.userData.sign={text:'院系办公楼',position:sign.toArray(),angle:Math.atan2(e.nx,e.nz),width:e.len-3.7};
}
