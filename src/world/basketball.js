import * as THREE from 'three';
import { boxAt, extrudePoly, ribbon } from '../core/geo.js';
import { createGeometryBatch } from './buildingParts.js';
import { courtFenceRuns } from '../core/courtLayout.js';

function buildHoop(halfLength,side,materials) {
  const root=new THREE.Group(),add=createGeometryBatch(root),base=0.2;
  const postMaterial=materials.lamp.clone();postMaterial.color.setHex(0x377e9e);
  const rimMaterial=materials.orange.clone();rimMaterial.color.setHex(0xd87841);
  const boardX=side*(halfLength-1.2),ringX=side*(halfLength-1.575);
  const curve=new THREE.CatmullRomCurve3([
    new THREE.Vector3(side*(halfLength+0.9),base+0.25,0),
    new THREE.Vector3(side*(halfLength+0.9),base+1.35,0),
    new THREE.Vector3(side*(halfLength+0.4),base+2.55,0),
    new THREE.Vector3(boardX+side*0.3,base+3.55,0),
    new THREE.Vector3(boardX,base+3.55,0),
  ]);
  add('basketball-blue-support',[
    new THREE.TubeGeometry(curve,18,0.08,8,false),
    new THREE.BoxGeometry(1.0,0.42,0.85).translate(side*(halfLength+0.9),base+0.21,0),
  ],postMaterial,true);
  add('basketball-backboard',[
    new THREE.BoxGeometry(0.07,1.05,1.8).translate(boardX,base+3.425,0),
  ],materials.white,true);
  const target=[];
  for(const z of [-0.295,0.295]) target.push(new THREE.BoxGeometry(0.025,0.45,0.035)
    .translate(boardX-side*0.045,base+3.275,z));
  for(const y of [3.05,3.5]) target.push(new THREE.BoxGeometry(0.025,0.035,0.59)
    .translate(boardX-side*0.045,base+y,0));
  add('basketball-board-target',target,materials.roofDark);
  add('basketball-rim',[new THREE.TorusGeometry(0.225,0.018,6,24).rotateX(Math.PI/2)
    .translate(ringX,base+3.05,0)],rimMaterial);
  const netMaterial=new THREE.MeshBasicMaterial({color:0xe9ede7,wireframe:true,transparent:true,opacity:0.65});
  add('basketball-net',[new THREE.CylinderGeometry(0.225,0.13,0.4,12,4,true)
    .translate(ringX,base+2.85,0)],netMaterial);
  return root;
}

export function buildBasketball(data,M) {
  const root=new THREE.Group();root.name='basketball-courts';
  const add=createGeometryBatch(root),lines=[],paint=[],aprons=[];
  for(const area of data.leisure) {
    if(area.sport!=='basketball'||!area.court) continue;
    const c=area.court,cos=Math.cos(c.angle),sin=Math.sin(c.angle);
    const p=(x,y)=>[c.center[0]+x*cos-y*sin,c.center[1]+x*sin+y*cos];
    const halfL=Math.min(28,c.length-0.1)/2,halfW=Math.min(15,c.width-0.05)/2;
    const line=points=>lines.push(ribbon(points.map(([x,y])=>p(x,y)),0.065,0.218));
    const rectangle=(x0,y0,x1,y1)=>line([[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]]);
    const arc=(x,y,r,start,end,segments=40)=>line(Array.from({length:segments+1},(_,i)=>
      [x+r*Math.cos(start+(end-start)*i/segments),y+r*Math.sin(start+(end-start)*i/segments)]));
    aprons.push(extrudePoly([p(-halfL-1.5,-halfW-1.2),p(halfL+1.5,-halfW-1.2),
      p(halfL+1.5,halfW+1.2),p(-halfL-1.5,halfW+1.2)],0.015,0.08));
    rectangle(-halfL,-halfW,halfL,halfW);
    line([[0,-halfW],[0,halfW]]);arc(0,0,1.8,0,Math.PI*2);
    for(const side of [-1,1]) {
      const basket=side*(halfL-1.575),free=side*(halfL-5.8);
      const key=[p(side*halfL,-2.45),p(free,-2.45),p(free,2.45),p(side*halfL,2.45)];
      paint.push(extrudePoly(key,0.201,0.208));
      rectangle(side*halfL,-2.45,free,2.45);
      arc(free,0,1.8,side>0?Math.PI/2:-Math.PI/2,side>0?Math.PI*1.5:Math.PI/2);
      const limit=Math.asin(Math.min(6.6,halfW-0.9)/6.75);
      arc(basket,0,6.75,side>0?Math.PI-limit:-limit,side>0?Math.PI+limit:limit,48);
      const tangent=side*(Math.abs(basket)-6.75*Math.cos(limit));
      for(const y of [-Math.min(6.6,halfW-0.9),Math.min(6.6,halfW-0.9)])
        line([[side*halfL,y],[tangent,y]]);
      const hoop=buildHoop(halfL,side,M);
      hoop.name=`hoop-${area.courtId}-${side}`;
      hoop.position.set(c.center[0],0,-c.center[1]);hoop.rotation.y=c.angle;
      root.add(hoop);
    }
  }
  add('basketball-red-aprons',aprons,M.courtRed);
  add('basketball-painted-keys',paint,M.courtRed);
  add('basketball-court-lines',lines,M.fieldWhite);
  const fence=[],posts=[];
  const fenceMaterial=new THREE.MeshBasicMaterial({color:0x607d75,wireframe:true,transparent:true,opacity:0.28,side:THREE.DoubleSide});
  for(const {a,b} of courtFenceRuns(data)) {
    const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    const x=(a[0]+b[0])/2,north=(a[1]+b[1])/2,angle=Math.atan2(dy,dx);
    fence.push(new THREE.PlaneGeometry(length,3.4,Math.ceil(length/0.35),10)
      .rotateY(angle).translate(x,1.9,-north));
    const bays=Math.ceil(length/3);
    for(let i=0;i<=bays;i++) posts.push(boxAt(a[0]+dx*i/bays,a[1]+dy*i/bays,0.085,0.085,0.08,3.55));
    posts.push(boxAt(x,north,length,0.065,3.5675,0.065,-THREE.MathUtils.radToDeg(angle)));
  }
  add('basketball-perimeter-mesh',fence,fenceMaterial);
  add('basketball-fence-posts',posts,M.lamp);
  return root;
}
