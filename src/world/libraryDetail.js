import * as THREE from 'three';
import { extrudePoly, offsetPoly } from '../core/geo.js';
import { signMesh, textPlane } from '../core/text.js';
import { createGeometryBatch, facadeEdges } from './buildingParts.js';
import { buildLibrary, LIBRARY_ROT_Y } from './library.js';

// Local +Z faces the plaza. All profiles use the same XZ ring as the data
// generator, with z inverted only at the polygon helpers' data-space boundary.
const xy = ring => ring.map(([x,z]) => [x,-z]);
const slab = (ring, lo, hi, inset = 0) =>
  extrudePoly(xy(offsetPoly(ring, inset)), lo, hi, { capBottom: true });
const box = (x,y,z,w,h,d) => new THREE.BoxGeometry(w,h,d).translate(x,y,z);
const post = (x,z,lo,hi,r) => new THREE.CylinderGeometry(r,r,hi-lo,24).translate(x,(lo+hi)/2,z);
const finish = (color, roughness = 0.78, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

const sin = Math.sin(LIBRARY_ROT_Y), cos = Math.cos(LIBRARY_ROT_Y);
const beds = [[-46,10],[15,27],[43,24]];
export function libraryGround(east,north) {
  const x = cos*east+sin*north, z = sin*east-cos*north;
  if (x < -45 && z<28) {
    const angle=Math.atan2(z-21,-45-x);
    const radius=Math.hypot(x+45,z-21);
    if (angle>=-1.37 && angle<=0.52 && radius<=11.92) {
      return 1.4-0.155*Math.max(0,Math.ceil((radius-8.35)/0.51));
    }
  }
  if (z<28 || z>52 || x< -55 || x>65) return 0;
  if (Math.abs(z-34.5)<2.1 && beds.some(([cx,w])=>Math.abs(cx-x)<w/2+0.3)) return Infinity;
  if (x>=-38 && x<=-2 && z<37.12) {
    if (z>=32 && z<=36.8 && [-37.45,-29,-11,-2.55].some(r=>Math.abs(r-x)<0.18)) return Infinity;
    return 1.4-0.15*Math.max(0,Math.floor((z-32)/0.64));
  }
  return 0.174;
}

function beam(a,b,width) {
  const axis = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
  const middle = new THREE.Vector3(...a).addScaledVector(axis,0.5);
  return new THREE.CylinderGeometry(width,width,axis.length(),8)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis.normalize()))
    .translate(...middle.toArray());
}

// Narrow recessed joints and slight tile variation, generated once locally.
// Box UVs are remapped in metres so the stone grid aligns across the piers.
function stonePanel(x0,x1,y0,y1,z0,z1) {
  const g = box((x0+x1)/2,(y0+y1)/2,(z0+z1)/2,x1-x0,y1-y0,z1-z0);
  const {position:p,normal:n,uv} = g.attributes;
  for (let i=0;i<p.count;i++) {
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    uv.setXY(i,(n.getX(i) ? z : x)/12,(n.getY(i) ? z : y)/7.2);
  }
  return g;
}

function cladding() {
  const canvas = document.createElement('canvas');
  canvas.width=768; canvas.height=512;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#8d5644';
  ctx.fillRect(0,0,768,512);
  for (let j=0;j<8;j++) for (let i=0;i<8;i++) {
    const tone=(i*17+j*7+i*j*3)%9;
    ctx.fillStyle='#ffc698';
    ctx.fillRect(i*96+1,j*64+1,95,63);
    ctx.fillStyle=`rgb(${221+tone},${139+tone},${104+tone})`;
    ctx.fillRect(i*96+2,j*64+2,94,62);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  return new THREE.MeshStandardMaterial({ map, roughness:0.83, emissive:0x43231b });
}

function buildEntrance(add, root, M, metal, trim) {
  const steps=[], nosing=[], rails=[], columns=[], rings=[], shades=[], brackets=[], door=[];
  const glass = [];
  for (let i=0;i<8;i++) {
    const h=1.4-0.15*i, z=32.32+i*0.64;
    steps.push(box(-20,h/2,z,36,h,0.64));
    nosing.push(box(-20,h-0.034,z+0.32,36,0.063,0.045));
  }
  for (const x of [-37.45,-29,-11,-2.55]) {
    for (let i=0;i<8;i+=1) {
      const z=32.32+i*0.64, y=1.4-i*0.15;
      rails.push(post(x,z,y,y+0.94,0.043));
    }
    for (const y of [1.88,2.34]) rails.push(beam([x,y,32.32],[x,y-1.05,36.8],0.057));
  }
  // Four full-height round piers, three separate steel awnings.
  for (const x of [-33.5,-24.5,-15.5,-6.5]) {
    columns.push(post(x,29.85,1.4,24.4,0.59));
    for (let i=0;i<14;i++) rings.push(post(x,29.85,1.6+i*1.64,1.65+i*1.64,0.612));
    for (const y of [1.4,24.03]) columns.push(post(x,29.85,y,y+0.36,0.74));
  }
  for (const x of [-29,-20,-11]) {
    shades.push(box(x,9.18,30.38,8.65,0.2,5.2));
    brackets.push(box(x,9.06,32.95,8.75,0.22,0.19));
    for (let j=-4;j<=4;j++) brackets.push(box(x+j,9,30.4,0.095,0.23,5.1));
    for (const s of [-1,1]) {
      brackets.push(beam([x+s*3.33,9.28,32.78],[x+s*3.33,11.22,28.05],0.045));
      nosing.push(box(x+s*2.8,8.95,31.07,0.34,0.055,0.35));
    }
  }
  for (let j=-2;j<2;j++) {
    const x=-20+(j+0.5)*1.65;
    glass.push(box(x,2.96,28.92,1.58,3.12,0.11));
    for (const s of [-1,1]) door.push(box(x+s*0.79,2.99,29.03,0.07,3.16,0.14));
    const handle=x+(j%2===0?0.58:-0.58);
    door.push(post(handle,29.21,2.22,3.3,0.041),box(x,1.56,29.02,1.61,0.3,0.17));
    for (const y of [2.29,3.23]) door.push(box(handle,y,29.12,0.075,0.07,0.2));
  }
  door.push(box(-20,4.61,29,6.86,0.18,0.62));
  for (const x of [-23.41,-16.59]) door.push(box(x,3,29,0.18,3.2,0.62));
  for (const x of [-23.35,-16.65]) brackets.push(box(x,3.02,28.48,0.14,3.25,0.92));
  add('library-granite-stairs',steps,M.stone,true);
  add('library-step-edges',nosing,trim);
  add('library-stainless-handrails',rails,metal);
  add('library-round-columns',columns,trim,true);
  add('library-column-joints',rings,metal);
  add('library-three-awnings',shades,M.roofGrey,true);
  add('library-canopy-trusses',brackets,metal);
  add('library-lobby-doors',glass,M.glassDark);
  add('library-door-hardware',door,trim,true);

  const lettering=(text,w,h,x,y,z,opts={})=>{
    const plane=signMesh(textPlane(text,{w:512,h:256,color:'#ffe08a',stroke:'#855127',
      strokeWidth:5,font:'bold 190px KaiTi, STKaiti, Microsoft YaHei, sans-serif',...opts}),w,h,x,y,z);
    plane.name='library-sign-'+text;
    root.add(plane);
  };
  [...'图书馆'].forEach((ch,i)=>lettering(ch,3.28,2.45,-29+i*9,10.38,32.99,{w:320}));
  lettering('LIBRARY',5,1.16,-20,5.27,29.01,{w:1024,font:'bold 205px Georgia, serif'});
  lettering('明德尚行 学贯中西',1.65,11.9,2.42,17.88,30.13,
    {w:200,h:1620,vertical:true,font:'bold 149px KaiTi, Microsoft YaHei, sans-serif'});
  lettering('广东外语外贸大学校训',0.64,6.8,4.06,20.47,30.13,
    {w:160,h:1600,vertical:true,font:'bold 120px KaiTi, Microsoft YaHei, sans-serif'});
}

function buildForecourt(add,M) {
  const floor=[], joints=[], planters=[], shrubs=[], fronds=[], trunks=[];
  floor.push(box(5,0.087,40.5,119,0.174,21.8));
  for(let i=0;i<29;i++) joints.push(box(-52+i*4,0.177,40.5,0.046,0.005,21.8));
  for(let i=0;i<9;i++) joints.push(box(5,0.177,31+i*2.5,119,0.005,0.05));
  for(const x of [-39,-1]) joints.push(box(x,0.18,41.6,1.18,0.006,19.5));
  for(const [x,w] of beds){
    planters.push(box(x,0.48,34.5,w,0.63,3.6),box(x,0.84,34.5,w+0.19,0.13,3.79));
    shrubs.push(box(x,1.15,34.5,w-0.5,0.63,3.1));
  }
  for(const [x,h] of [[-47,7],[7,8],[22,6.7],[39,8.2],[51,7.5]]){
    trunks.push(new THREE.CylinderGeometry(0.19,0.31,h-1,10).translate(x,(h+1)/2,34.5));
    for(let j=0;j<12;j++){
      const angle=j*2.4, rise=j%3;
      const leaf=new THREE.SphereGeometry(1,8,5).scale(1.81,0.105,0.48);
      const p=leaf.attributes.position;
      for(let i=0;i<p.count;i++){
        const t=(p.getX(i)+1.81)/3.62;
        p.setY(i,p.getY(i)+Math.sin(t*Math.PI)*0.81+t*(rise-1.18));
      }
      leaf.computeVertexNormals();
      fronds.push(leaf.translate(1.81,0,0).rotateY(angle).translate(x,h,34.5));
    }
  }
  add('library-forecourt',floor,finish(0xb7967a));
  add('library-paving',joints,M.stone);
  add('library-planters',planters,M.cream,true);
  add('library-hedges',shrubs,M.treeAlt,true);
  add('library-palm-trunks',trunks,M.trunk,true);
  add('library-palm-fronds',fronds,finish(0x559149),true);
}

function buildFacade(add, M, tile, metal, trim) {
  // Shadow gaps separate the giant inverted-L frame, motto pier and sun screen.
  const walls=[
    [-52,-37,1.4,22.5,26.1,30],[-52,-45.7,22.5,24.3,26.1,30],
    [-52,7,24.3,27,26.1,30],[-3,7,1.4,24.3,26.1,30],
    [7.38,12,1.4,27,26.1,29.9],[48,54,1.4,27,26.1,30],
    [12,48,10.9,13.1,26.1,30],[12,48,1.4,2,26.1,30],[54,68,20.25,27,26.1,30],
  ];
  for (const x of [12,27,35,44]) walls.push([x,x+2.1,2,10.9,26.1,30]);
  add('library-terracotta-frame',walls.map(w=>stonePanel(...w)),tile,true);
  const frames=[],fins=[],bands=[],glazing=[[],[],[]],upper=[];
  const windowGrid=(l,r,bottom,top,cols,rows,z)=>{
    const w=(r-l)/cols,h=(top-bottom)/rows;
    for(let i=0;i<=cols;i++){
      const x=l+i*w;
      frames.push(box(x,(bottom+top)/2,z+0.08,0.105,top-bottom,0.22));
      if (i===cols) continue;
      for(let j=0;j<rows;j++){
        const y=bottom+(j+0.5)*h;
        glazing[(i*3+j*5+i*j)%7<2?0:j<rows/2?1:2].push(box(x+w/2,y,z,w,h,0.11));
        if(j>0 && (j+i*3)%5===1) frames.push(box(x+w/2,y-0.16*h,z+0.1,w*0.88,0.065,0.09));
      }
    }
    for(let j=0;j<=rows;j++) frames.push(box((l+r)/2,bottom+j*h,z+0.075,r-l,0.102,0.2));
  };
  windowGrid(-37,-3,1.4,24.3,15,13,27.94);
  windowGrid(-45.7,-37,22.5,24.3,4,1,27.94);
  windowGrid(12,48,13.1,27,18,8,28.14);
  windowGrid(12,48,2,10.9,18,5,26.65);
  windowGrid(-50,52,27,29.35,48,2,26.65);
  windowGrid(54,68,1.4,20,7,9,27.38);
  for(let i=0;i<8;i++) fins.push(box(54.28+i*1.92,10.7,28.4,0.43,18.6,1.99));
  bands.push(box(61,20.15,28,14,0.42,4.15));
  for(const y of [6.55,12.18,17.48,22.66]) bands.push(box(-20,y,28.12,33.92,0.68,0.24));
  for(const y of [16.28,21.58,25.92]) bands.push(box(30,y,28.31,36,0.54,0.27));
  for(let i=0;i<17;i++) {
    const x=12.87+2.14*i;
    fins.push(box(x,20.14,28.96,0.49,14.02,1.46));
    frames.push(box(x,20.14,28.38,0.64,13.97,0.44));
    for(const y of [16.28,21.58,25.92]) frames.push(box(x,y,28.96,0.5,0.06,1.48));
  }
  for(let i=0;i<=12;i++) upper.push(box(-49.5+i*8.4,28.12,28.54,0.48,2.5,0.62));
  for(const [i,color] of [0x597989,0x678798,0x99b4c0].entries()){
    const mat=finish(color,0.23,0.14);
    mat.emissive.setHex([0x253641,0x2e454f,0x405762][i]);
    add('library-glass-'+i,glazing[i],mat);
  }
  add('library-transoms',frames,metal);
  add('library-spandrels',bands,M.stone);
  add('library-vertical-shades',fins,trim,true);
  add('library-clerestory-piers',upper,M.cream,true);
}


function buildReturns(add, ring, M, metal, trim) {
  const glass=[], frames=[], shelves=[], lights=[], stairs=[];
  const edges=facadeEdges({poly:xy(ring)});
  for(const [i,e] of edges.entries()){
    const {len}=e;
    if(i===edges.length-1) continue;
    const lake=i<3, screen=i>=7;
    const margin=lake?0.28:Math.min(3.5,len*0.12);
    const count=Math.ceil((len-2*margin)/(screen?1.6:2.55));
    const width=(len-2*margin)/count;
    const panel=(y,h,d,out)=>e.box(margin,len-margin,y,h,d,out);
    for(let f=0;f<6;f++){
      const y=3.58+f*4.23;
      glass.push(panel(y,lake||screen?3.91:2.86,0.26,0.1));
      shelves.push(panel(y-1.56,0.14,0.6,0.28));
      frames.push(panel(y+0.62,0.085,0.34,0.23));
      if(lake) for(let j=0;j<4;j++) frames.push(panel(y+1.07+j*0.24,0.088,0.88,0.37));
      for(let k=0;k<count;k++){
        const s=margin+k*width;
        if((k+7*f+i*2)%13===0) lights.push(e.box(s+0.1,s+width-0.1,y-0.39,1.68,0.07,0.249));
      }
    }
    for(let k=0;k<=count;k++){
      const s=margin+k*width;
      if(lake||screen) {
        (screen?shelves:frames).push(e.box(s-0.11,s+0.11,14.25,25.8,screen?1.25:0.49,0.43));
      } else {
        for(let f=0;f<6;f++) frames.push(e.box(s-0.06,s+0.06,3.58+f*4.23,2.87,0.24,0.26));
      }
    }
    glass.push(panel(28.15,2.4,0.18,0.09));
    for(let k=0;k<=count;k+=2){
      const s=margin+k*width;
      shelves.push(e.box(s-0.19,s+0.19,28.16,2.39,0.63,0.18));
    }
  }
  // Fan-shaped lake steps stop clear of the service walk.
  for(let i=0;i<8;i++){
    const fan=[[-45,21]];
    for(let j=0;j<=28;j++){
      const a=-1.37+j*1.89/28, r=8.35+i*0.51;
      fan.push([-45-r*Math.cos(a),21+r*Math.sin(a)]);
    }
    stairs.push(slab(fan,0.02,1.4-i*0.155));
  }
  add('library-lake-steps',stairs,M.stone,true);
  const blue=finish(0x50829f,0.27,0.14);
  blue.emissive.setHex(0x213848);
  add('library-side-glazing',glass,blue);
  add('library-reading-lights',lights,finish(0xfad498));
  add('library-lake-louvres',frames,metal);
  add('library-side-brise-soleil',shelves,trim,true);
}

function buildRoof(add,ring,M,metal,trim){
  const roof=offsetPoly(ring,2.6);
  const ribs=[],caps=[],curbs=[],panes=[],vents=[],shade=[], seams=[];
  for(const e of facadeEdges({poly:xy(roof)})){
    caps.push(e.box(0,e.len,29.8,0.46,0.32,0));
    curbs.push(e.box(0,e.len,30.065,0.39,0.3,-2.1));
    seams.push(e.box(0,e.len,29.9,0.06,0.74,-1.52));
    const count=Math.ceil(e.len/2.8);
    for(let j=1;j<count;j++){
      const s=e.len*j/count;
      ribs.push(e.box(s-0.033,s+0.033,29.79,0.49,0.37,0));
    }
  }
  for(let i=0;i<38;i++) shade.push(box(-50+i*2.84,29.21,29.5,0.17,0.23,6.1));
  add('library-oversailing-roof',[slab(roof,29.31,29.87)],M.roofDark,true);
  for (let x=-46;x<=54;x+=4) {
    const cuts=[];
    for (let i=0;i<ring.length;i++) {
      const [a,b]=ring[i], [u,v]=ring[(i+1)%ring.length];
      if ((a>x)!==(u>x)) cuts.push(b+(v-b)*(x-a)/(u-a));
    }
    const low=Math.min(...cuts), high=Math.max(...cuts);
    seams.push(box(x,29.897,(high+low)/2,0.081,0.054,high-low));
  }
  add('library-roof-seams',seams,M.roofGrey);
  add('library-eaves',caps.concat(shade),trim);
  const tier=[[14,18],[48,-4],[56,1],[56,21],[19,21]];
  const terraces=[];
  for(let j=0;j<5;j++){
    const y=29.87+j*0.97;
    const shape=tier.map(([x,z])=>[43+(x-43)*(1-0.145*j),12+(z-12)*(1-0.145*j)]);
    terraces.push(slab(shape,y,y+0.95));
    curbs.push(slab(shape,y+0.95,y+0.97,0.18));
  }
  add('library-stepped-pavilion',terraces,M.orange,true);
  const radius=3.89;
  curbs.push(post(43,12,34.72,35.61,4.12));
  const domeY=35.61;
  panes.push(new THREE.SphereGeometry(radius,40,14,0,Math.PI*2,0,Math.PI/2)
    .scale(1,0.72,1).translate(43,domeY,12));
  for(let k=0;k<16;k++){
    const angle=Math.PI*k/8;
    const point=t=>[43+(radius+0.04)*Math.cos(t)*Math.cos(angle),
      domeY+(radius+0.04)*0.72*Math.sin(t),12+(radius+0.04)*Math.cos(t)*Math.sin(angle)];
    for(let j=0;j<9;j++) ribs.push(beam(point(j*Math.PI/18),point((j+1)*Math.PI/18),0.057));
  }
  ribs.push(post(43,12,domeY+2.71,domeY+4.6,0.066));
  for(const [x,z,w,d] of [[8,-18,12,9],[-20,11,9,7]]){
    curbs.push(box(x,30.34,z,w+0.6,0.92,d+0.6));
    panes.push(box(x,30.89,z,w,0.22,d));
    for(let i=0;i<=5;i++) ribs.push(box(x-w/2+w*i/5,31,z,0.13,0.14,d));
    for(let i=0;i<=4;i++) ribs.push(box(x,31,z-d/2+d*i/4,w,0.15,0.12));
  }
  for(const [x,z] of [[-6,-9],[20,-12],[20,-25],[32,-18]]){
    vents.push(box(x,30.69,z,5,1.6,3.5));
    for(let j=0;j<5;j++) ribs.push(box(x,30.1+j*0.29,z,5.15,0.09,3.63));
    for(const dx of [-1.2,1.2]) {
      ribs.push(post(x+dx,z,31.47,31.59,0.95));
      vents.push(post(x+dx,z,31.59,31.64,0.3));
    }
  }
  add('library-dome-and-skylights',panes,M.glassDark,true);
  add('library-roof-trim',curbs,M.stone,true);
  add('library-roof-plant',vents,M.roofGrey,true);
  add('library-roof-metalwork',ribs,metal);
}

export function buildDetailedLibrary(M, building) {
  // Older campus.json releases still have the unmodified original asset.
  if (!building?.localXZ) return buildLibrary(M);
  const root = new THREE.Group();
  root.name='library';
  root.rotation.y=LIBRARY_ROT_Y;
  const add=createGeometryBatch(root);
  const ring=building.localXZ;
  const core=ring.map(([x,z])=>[x,Math.min(26.2,z)]);
  const metal=finish(0x374655,0.37,0.35);
  const trim=finish(0xebe7db,0.54,0.12);
  trim.emissive.setHex(0x282821);
  const tile=cladding();
  add('library-plinth',[slab(ring,0,1.4,0.49),box(-20,0.695,31.25,36,1.39,1.5)],M.stone,true);
  add('library-reading-rooms',[slab(core,1.4,27)],M.orange,true);
  add('library-west-screen-backing',[box(61,10.74,26.49,13.92,18.68,0.62)],M.glassDark);
  add('library-roof-lantern',[slab(core,27,29.31)],M.glassDark);
  buildFacade(add,M,tile,metal,trim);
  buildForecourt(add,M);
  buildEntrance(add,root,M,metal,trim);
  buildReturns(add,ring,M,metal,trim);
  buildRoof(add,ring,M,metal,trim);
  const entry=new THREE.Object3D();
  entry.name='libraryEntrance';
  entry.position.set(-20,0,38);
  root.add(entry);
  return root;
}
