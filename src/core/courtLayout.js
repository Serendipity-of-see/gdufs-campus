/** Shared plan geometry for court rendering and walking collision. */
export function courtFenceRuns(data) {
  const runs=[];
  for(const group of data.courtGroups||[]) {
    for(let i=0;i<group.poly.length;i++) {
      const a=group.poly[i],b=group.poly[(i+1)%group.poly.length];
      const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
      if(length<0.3) continue;
      const at=s=>[a[0]+dx*s/length,a[1]+dy*s/length];
      const gaps=length>8?[[length/2-1.8,length/2+1.8]]:[];
      for(const road of data.roads||[]) {
        if(Number(road.layer)<0||(road.tunnel&&road.tunnel!=='no')) continue;
        for(let j=1;j<road.pts.length;j++) {
          const p=road.pts[j-1],q=road.pts[j],rx=q[0]-p[0],ry=q[1]-p[1];
          const det=dx*ry-dy*rx;
          if(Math.abs(det)<1e-7) continue;
          const px=p[0]-a[0],py=p[1]-a[1];
          const t=(px*ry-py*rx)/det,u=(px*dy-py*dx)/det;
          if(t<0||t>1||u<0||u>1) continue;
          const width=road.width??({service:5.5,residential:7,unclassified:7,footway:2.6,pedestrian:3,path:2.2}[road.type]||3);
          const crossing=Math.abs(det)/(length*Math.hypot(rx,ry));
          const half=(width/2+0.8)/crossing;
          gaps.push([t*length-half,t*length+half]);
        }
      }
      let cursor=0;
      for(const [lo,hi] of gaps.sort((a,b)=>a[0]-b[0])) {
        if(lo>cursor+0.3) runs.push({a:at(cursor),b:at(Math.min(lo,length))});
        cursor=Math.max(cursor,Math.min(hi,length));
      }
      if(length-cursor>0.3) runs.push({a:at(cursor),b:at(length)});
    }
  }
  return runs;
}

export function courtSupportPads(data) {
  return (data.leisure||[]).filter(a=>a.sport==='basketball'&&a.court).flatMap(area=>{
    const c=area.court,cos=Math.cos(c.angle),sin=Math.sin(c.angle);
    return [-1,1].map(side=>{
      const along=side*(Math.min(28,c.length-0.1)/2+0.9);
      return {center:[c.center[0]+cos*along,c.center[1]+sin*along],cos,sin};
    });
  });
}

export function courtCollision(data) {
  const fences=courtFenceRuns(data).map(({a,b})=>{
    const dx=b[0]-a[0],dy=b[1]-a[1];
    return {a,dx,dy,lengthSq:dx*dx+dy*dy,minX:Math.min(a[0],b[0])-0.28,
      maxX:Math.max(a[0],b[0])+0.28,minY:Math.min(a[1],b[1])-0.28,maxY:Math.max(a[1],b[1])+0.28};
  });
  const pads=courtSupportPads(data);
  return (x,north)=>fences.some(s=>{
    if(x<s.minX||x>s.maxX||north<s.minY||north>s.maxY) return false;
    const t=Math.max(0,Math.min(1,((x-s.a[0])*s.dx+(north-s.a[1])*s.dy)/s.lengthSq));
    return Math.hypot(x-s.a[0]-t*s.dx,north-s.a[1]-t*s.dy)<0.28;
  })||pads.some(p=>{
    const dx=x-p.center[0],dy=north-p.center[1];
    return Math.abs(dx*p.cos+dy*p.sin)<0.72&&Math.abs(-dx*p.sin+dy*p.cos)<0.64;
  });
}
