import * as THREE from 'three';
import { pointInPolygon } from '../core/spatial.js';
import { boxAt, extrudePoly, ribbon } from '../core/geo.js';
import { createGeometryBatch, facadeEdges, surface } from './buildingParts.js';

export function sunkenBounds(data) {
  const spec = data.landmarks?.sunkenPlaza;
  if (!spec) return null;
  const xs = spec.poly.map(p => p[0]), ys = spec.poly.map(p => p[1]);
  const plaza={ ...spec, west: Math.min(...xs), east: Math.max(...xs),
    south: Math.min(...ys), north: Math.max(...ys) };
  plaza.stairs=sunkenStairs(plaza);
  return plaza;
}

export function sunkenHeight(plaza, x, north) {
  const approach = plaza?.livingApproach;
  if (approach && pointInPolygon(x, north, approach.poly)) {
    const dx = approach.top[0]-approach.bottom[0], dy = approach.top[1]-approach.bottom[1];
    const t = ((x-approach.bottom[0])*dx + (north-approach.bottom[1])*dy) / (dx*dx+dy*dy);
    return -plaza.depth * (1-Math.max(0, Math.min(1, (t-0.25)/0.75)));
  }
  if (!plaza || !pointInPolygon(x,north,plaza.poly)) return 0;
  const run=plaza.north-north;
  return sunkenStairs(plaza).find(s=>run<s.end)?.height ?? -plaza.depth;
}

export function sunkenStairs(p) {
  if(p.stairs) return p.stairs;
  const landing=1.25,tread=(p.stairRun-landing*2)/30,segments=[];
  let run=0;
  for(let i=0;i<30;i++) {
    segments.push({start:run,end:run+tread,height:-p.depth*i/30});run+=tread;
    if(i===9||i===19) {
      segments.push({start:run,end:run+landing,height:-p.depth*(i+1)/30,landing:true});run+=landing;
    }
  }
  return segments;
}

export function sunkenPlanters(p) {
  const width=p.east-p.west,cx=(p.east+p.west)/2;
  const north=p.north-p.stairRun-4,south=Math.max(p.south+16,north-25);
  const result=[p.west+1.5,p.east-1.5].map(x=>({x,north:(north+south)/2,
    width:1.8,length:north-south,base:-p.depth,height:0.55}));
  for(const step of sunkenStairs(p).filter(s=>s.landing)) {
    for(const x of [cx-width/6,cx+width/6]) result.push({x,north:p.north-(step.start+step.end)/2,
      width:1.15,length:1.05,base:step.height,height:0.9});
  }
  return result;
}

export function sunkenPortalPiers(p) {
  if(!p?.portalDivider) return [];
  const divider=p.portalDivider;
  return [{x:p.tunnelAxis[0][0]+divider.offset,north:p.south+3.2,
    width:divider.width,length:divider.length,base:-p.depth,height:2.8}];
}

// Only a walker already below ground may use this corridor. The road above
// keeps its own surface height when crossing the same plan coordinates.
export function inSunkenTunnel(plaza, x, north, halfWidth = 4.4) {
  const axis = plaza?.tunnelAxis || [];
  return axis.slice(1).some((b, i) => {
    const a = axis[i], dx = b[0]-a[0], dy = b[1]-a[1];
    const t = Math.max(0, Math.min(1, ((x-a[0])*dx+(north-a[1])*dy)/(dx*dx+dy*dy)));
    return Math.hypot(x-a[0]-t*dx, north-a[1]-t*dy) < halfWidth;
  });
}

export function buildSunkenPlaza(data, M) {
  const g = new THREE.Group();
  g.name = 'sunken-plaza';
  const p = sunkenBounds(data);
  if (!p) return g;
  const add = createGeometryBatch(g);
  const sandstone = M.stone.clone();
  sandstone.color.setHex(0xc2b59e);
  const width = p.east - p.west;
  const cx = (p.west + p.east) / 2;
  add('sunken-lower-paving', [extrudePoly(p.poly, -p.depth - 0.18, -p.depth)], M.plazaLight);
  const steps = [], nosings = [], walls = [], joints = [], rails = [];
  for (const step of sunkenStairs(p)) {
    const y=p.north-(step.start+step.end)/2;
    steps.push(boxAt(cx,y,width-0.5,step.end-step.start+0.02,
      -p.depth,Math.max(0.08,step.height+p.depth)));
    if(!step.landing) nosings.push(boxAt(cx,p.north-step.end+0.06,
      width-0.5,0.12,step.height+0.004,0.015));
  }
  for(const e of facadeEdges({poly:p.poly})) {
    const middle=e.at(e.len/2,0);
    if(Math.abs(-middle.z-p.north)<0.05||Math.abs(-middle.z-p.south)<0.05) continue;
    walls.push(e.box(0,e.len,-p.depth/2+0.1,p.depth+0.2,0.45));
    rails.push(e.box(0,e.len,0.3,0.2,0.65),e.box(0,e.len,1.24,0.07,0.07));
    for(let s=0.4;s<e.len;s+=2.3) rails.push(e.box(s-0.035,s+0.035,0.85,0.9,0.07));
    for(let level=-p.depth+0.48;level<0;level+=0.48)
      joints.push(e.box(0,e.len,level,0.025,0.47));
    for(let level=-p.depth;level<0;level+=0.48)
      for(let s=0.5+(Math.round((level+p.depth)/0.48)%2)*1.15;s<e.len;s+=2.3)
        joints.push(e.box(s,s+0.025,level+0.24,0.48,0.47));
  }
  // Align the mouth with the mapped underground axis, leaving an open portal.
  const portalY = p.south + 3.2, opening = 10.4, openingH = 2.8;
  const mouthX = p.tunnelAxis?.[0][0] ?? cx;
  const bottom=p.poly.filter(v=>Math.abs(v[1]-p.south)<0.05).map(v=>v[0]);
  for (const [left, right] of [[Math.min(...bottom), mouthX-opening/2], [mouthX+opening/2,Math.max(...bottom)]]) {
    walls.push(boxAt((left+right)/2, portalY, right-left, 0.6, -p.depth, p.depth+0.2));
  }
  walls.push(boxAt(mouthX, portalY, opening, 0.6, -p.depth + openingH, p.depth - openingH + 0.2));
  const dividers=sunkenPortalPiers(p);
  add('sunken-portal-divider',dividers.map(d=>boxAt(d.x,d.north,d.width,d.length,d.base,d.height)),sandstone,true);
  const portalJoints=[];
  for(let height=-p.depth+0.48;height<-p.depth+openingH;height+=0.48)
    for(const d of dividers) portalJoints.push(boxAt(d.x,d.north,d.width+0.025,d.length+0.025,height,0.025));
  for(let height=-p.depth+openingH+0.12;height<0;height+=0.48)
    portalJoints.push(boxAt(mouthX,portalY,opening,0.625,height,0.025));
  add('sunken-portal-stone-joints',portalJoints,M.cream);
  add('sunken-portal-ceiling', [boxAt(mouthX, p.south + 1.7, opening, 3.2, -p.depth + openingH, 0.2)], M.stone);
  const planters = [], planting = [], shrubs=[];
  for(const bed of sunkenPlanters(p)) {
    planters.push(boxAt(bed.x,bed.north,bed.width,bed.length,bed.base,bed.height));
    planting.push(boxAt(bed.x,bed.north,bed.width-0.3,bed.length-0.25,bed.base+bed.height,0.32));
    if(bed.length<2) shrubs.push(new THREE.DodecahedronGeometry(0.52,1)
      .scale(1,0.7,1).translate(bed.x,bed.base+bed.height+0.45,-bed.north));
  }
  add('sunken-planter-curbs', planters, M.cream, true);
  add('sunken-planter-hedges', planting, M.grassDark);
  add('sunken-landing-shrubs',shrubs,M.grassDark);
  add('sunken-retaining-walls', walls, sandstone, true);
  add('sunken-masonry-courses', joints, M.cream);
  add('sunken-rim-rails', rails, M.white);
  add('sunken-broad-stair-treads', steps, M.stone, true);
  add('sunken-stair-nosings',nosings,M.cream);
  const stairRails=[];
  const railMaterial=M.white.clone();railMaterial.color.setHex(0x649d96);
  const flightEnds=[[0,0],...sunkenStairs(p).filter(s=>s.landing)
    .flatMap(s=>[[s.start,s.height],[s.end,s.height]]),[p.stairRun,-p.depth]];
  for(const x of [p.west+0.75,p.east-0.75]) {
    for(let i=1;i<flightEnds.length;i++) {
      const [r0,h0]=flightEnds[i-1],[r1,h1]=flightEnds[i];
      const a=new THREE.Vector3(x,h0+1.05,-p.north+r0);
      const b=new THREE.Vector3(x,h1+1.05,-p.north+r1);
      stairRails.push(new THREE.TubeGeometry(new THREE.LineCurve3(a,b),1,0.045,7,false));
    }
    for(const [run,height] of flightEnds) stairRails.push(boxAt(x,p.north-run,0.065,0.065,height,1.05));
  }
  add('sunken-stair-handrails',stairRails,railMaterial);
  const paving=[],grates=[];
  const floorNorth=p.north-p.stairRun-0.4,floorSouth=Math.max(p.south+20,floorNorth-31);
  const left=p.west+3,right=p.east-3;
  for(let y=floorSouth;y<=floorNorth;y+=5.5) paving.push(ribbon([[left,y],[right,y]],0.07,-p.depth+0.018));
  for(let x=left;x<=right;x+=5.5) {
    paving.push(ribbon([[x,floorSouth],[x,floorNorth]],0.07,-p.depth+0.018));
    for(let y=floorSouth;y<floorNorth-5.5;y+=5.5) {
      const end=Math.min(x+5.5,right);
      paving.push(ribbon([[x,y],[end,y+5.5]],0.065,-p.depth+0.019));
    }
  }
  const drainY=p.north-p.stairRun-0.35;
  for(let x=p.west+0.8;x<p.east-0.8;x+=0.23) grates.push(boxAt(x,drainY,0.065,0.28,-p.depth+0.012,0.018));
  add('sunken-inlaid-paving-grid',paving,M.stone);
  add('sunken-stair-foot-drain',grates,M.roofDark);
  if (p.livingApproach) {
    const a = p.livingApproach, [bx, by] = a.bottom, [tx, ty] = a.top;
    const dx = tx-bx, dy = ty-by, run = Math.hypot(dx,dy);
    const ux = dx/run, uy = dy/run;
    const rampHeight = t => -p.depth * (1-Math.max(0, Math.min(1, (t-0.25)/0.75)));
    const at = (t, across, height) => [bx+dx*t-uy*across, height, -(by+dy*t+ux*across)];
    add('sunken-living-ramp', [surface(2, 32, (u,t) => at(t, (u-0.5)*a.width, rampHeight(t)))], M.plazaLight);
    const wallMaterial = sandstone.clone();
    wallMaterial.side = THREE.DoubleSide;
    for (const side of [-1,1]) {
      add('sunken-living-retaining-wall', [surface(1,32,(u,t) =>
        at(t, side*a.width/2, rampHeight(t)*(1-u)+0.2*u))], wallMaterial);
    }
    const guardrails = [];
    for (const side of [-1,1]) {
      for (let t = 0; t <= 1; t += 1/28) {
        const [x,,z] = at(t,side*a.width/2,0);
        guardrails.push(boxAt(x,-z,0.08,0.08,0.2,1));
      }
      const start = new THREE.Vector3(...at(0,side*a.width/2,1.2));
      const end = new THREE.Vector3(...at(1,side*a.width/2,1.2));
      const center = start.clone().lerp(end,0.5);
      guardrails.push(new THREE.BoxGeometry(run,0.08,0.08)
        .rotateY(Math.atan2(dy,dx)).translate(center.x,center.y,center.z));
    }
    add('sunken-living-rim-rails', guardrails, M.white);
    const mouth = [];
    const crossAngle=-THREE.MathUtils.radToDeg(Math.atan2(dy,dx)+Math.PI/2);
    mouth.push(boxAt(bx,by,10.4,0.55,-p.depth+2.8,p.depth-2.8+0.2,crossAngle));
    for (const side of [-1,1]) {
      const [x,,z]=at(0,side*(10.4+(a.width-10.4)/2)/2,0);
      mouth.push(boxAt(x,-z,(a.width-10.4)/2,0.55,-p.depth,p.depth+0.2,crossAngle));
    }
    add('sunken-living-portal',mouth,sandstone,true);
    const courses=[];
    for(let level=-p.depth+0.48;level<0;level+=0.48) {
      const t=0.25+0.75*(level+p.depth)/p.depth;
      for(const side of [-1,1]) {
        const [x,,z]=at(t/2,side*a.width/2,0);
        courses.push(boxAt(x,-z,run*t,0.04,level,0.025,
          -THREE.MathUtils.radToDeg(Math.atan2(dy,dx))));
      }
    }
    add('sunken-living-masonry-courses',courses,M.cream);
  }
  if (p.tunnelAxis) {
    const walls = [], ceiling = [], floor = [];
    for (let i=1; i<p.tunnelAxis.length; i++) {
      const a=p.tunnelAxis[i-1], b=p.tunnelAxis[i];
      const dx=b[0]-a[0], dy=b[1]-a[1], len=Math.hypot(dx,dy);
      const cx=(a[0]+b[0])/2, cy=(a[1]+b[1])/2;
      const angle=-THREE.MathUtils.radToDeg(Math.atan2(dy,dx));
      floor.push(boxAt(cx,cy,len+0.4,10.4,-p.depth-0.18,0.18,angle));
      ceiling.push(boxAt(cx,cy,len+0.4,10.4,-1,0.3,angle));
      for (const side of [-1,1]) {
        walls.push(boxAt(cx-side*dy/len*5.2,cy+side*dx/len*5.2,len+0.4,0.35,
          -p.depth,p.depth-1,angle));
      }
    }
    const inside = sandstone.clone();
    inside.color.setHex(0x867b69);
    add('sunken-tunnel-floor', floor, inside);
    add('sunken-tunnel-side-walls', walls, inside);
    add('sunken-tunnel-roof', ceiling, inside);
  }
  return g;
}
