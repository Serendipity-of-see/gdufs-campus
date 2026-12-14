import * as THREE from 'three';
import { sunkenBounds, sunkenHeight } from './sunkenPlaza.js';
import { extrudePoly, ribbon, merge } from '../core/geo.js';

/**
 * 地面、水系、道路、运动场地。
 * 全部用「数据坐标」构建，最后统一转成 three.js 坐标。
 */

export function buildGround(data, M) {
  const group = new THREE.Group();
  group.name = 'ground';

  // 远景大地
  const far = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({
    color: 0xb9c7b0, roughness: 1,
  }));
  far.rotation.x = -Math.PI / 2;
  far.position.y = -8;
  far.receiveShadow = false;
  group.add(far);

  // 校园范围（草地）。校园由两部分组成：教学区 + 生活区，中间隔着中环东路。
  const parts = data.campusPolys || (data.campusPoly ? [{ outer: data.campusPoly }] : []);
  for (const part of parts) {
    try {
      const surfaces = part.groundSurfaces || [{ outer: part.outer, holes: [] }];
      for (const surface of surfaces) {
        const campusGeo = extrudePoly(surface.outer, -0.5, 0, { cap: true, uvScale: [10, 10], holes: surface.holes });
        const campus = new THREE.Mesh(campusGeo, M.grass);
        campus.receiveShadow = true;
        group.add(campus);
      }
    } catch (e) { /* 忽略无效多边形 */ }
  }

  return group;
}

export function buildWater(data, M) {
  const group = new THREE.Group();
  group.name = 'water';

  const shore = [], surface = [];
  for (const w of data.waters) {
    if (w.area < 120) continue;
    // 岸线：略微外扩的浅色边
    try {
      const outer = offsetPolySafe(w.poly, 2.2);
      shore.push(extrudePoly(outer, 0.0, 0.09, { cap: true }));
    } catch (e) { /* 忽略异常多边形 */ }
    surface.push(extrudePoly(w.poly, 0.0, 0.12, { cap: true }));
  }
  const s = merge(shore);
  if (s) {
    const m = new THREE.Mesh(s, M.plazaLight);
    m.receiveShadow = true;
    group.add(m);
  }
  const g = merge(surface);
  if (g) {
    const m = new THREE.Mesh(g, M.water);
    m.receiveShadow = true;
    m.name = 'waterSurface';
    group.add(m);
  }
  return group;
}

function offsetPolySafe(poly, dist) {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % n];
    area += x1 * y2 - x2 * y1;
  }
  const sign = area > 0 ? 1 : -1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = poly[(i - 1 + n) % n];
    const p1 = poly[i];
    const p2 = poly[(i + 1) % n];
    let ax = p1[0] - p0[0], ay = p1[1] - p0[1];
    let bx = p2[0] - p1[0], by = p2[1] - p1[1];
    const la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1;
    ax /= la; ay /= la; bx /= lb; by /= lb;
    const n1 = [ay * sign, -ax * sign];
    const n2 = [by * sign, -bx * sign];
    let nx = n1[0] + n2[0], ny = n1[1] + n2[1];
    const ln = Math.hypot(nx, ny) || 1;
    nx /= ln; ny /= ln;
    const k = dist / Math.max(0.4, nx * n1[0] + ny * n1[1]);
    out.push([p1[0] + nx * k, p1[1] + ny * k]);
  }
  return out;
}

export const ROAD_SPEC = {
  motorway: { w: 16, mat: 'roadDark', y: 0.10 },
  primary: { w: 14, mat: 'roadDark', y: 0.10 },
  secondary: { w: 12, mat: 'roadDark', y: 0.10 },
  tertiary: { w: 9, mat: 'roadDark', y: 0.10 },
  primary_link: { w: 8, mat: 'roadDark', y: 0.10 },
  secondary_link: { w: 8, mat: 'roadDark', y: 0.10 },
  motorway_link: { w: 8, mat: 'roadDark', y: 0.10 },
  unclassified: { w: 7, mat: 'road', y: 0.14 },
  residential: { w: 7, mat: 'road', y: 0.14 },
  service: { w: 5.5, mat: 'road', y: 0.14 },
  cycleway: { w: 2.6, mat: 'footpath', y: 0.16 },
  footway: { w: 2.6, mat: 'footpath', y: 0.16 },
  pedestrian: { w: 3.0, mat: 'footpath', y: 0.161 },
  path: { w: 2.2, mat: 'footpath', y: 0.16 },
  steps: { w: 3.0, mat: 'footpath', y: 0.16 },
};

export function buildRoads(data, M) {
  const group = new THREE.Group();
  group.name = 'roads';
  const buckets = {};
  const depression = sunkenBounds(data);
  for (const r of data.roads) {
    if ((r.tunnel && r.tunnel !== 'no') || Number(r.layer) < 0) continue;
    const spec = ROAD_SPEC[r.type] || ROAD_SPEC.service;
    if (r.id === 'sports-bridge') {
      const [, , a, b] = r.pts;
      const dx = b[0]-a[0], dy = b[1]-a[1], len = Math.hypot(dx,dy);
      const angle = Math.atan2(dy, dx);
      const bridge = new THREE.Group();
      bridge.name = 'sports-bridge';
      bridge.rotation.y = angle;
      bridge.position.set((a[0]+b[0])/2, 0, -(a[1]+b[1])/2);
      const parts = [];
      const bar = (x,y,z,w,h,d) => parts.push(new THREE.BoxGeometry(w,h,d).translate(x,y,z));
      bar(0,-0.22,0,len,0.66,r.width+0.65);
      for (const side of [-1,1]) {
        const z = side*r.width/2;
        bar(0,0.23,z,len,0.24,0.4);
        for (const y of [0.69,1.19]) bar(0,y,z,len,0.105,0.14);
        for (let i=0;i<=20;i++) bar(len*(i/20-0.5),0.74,z,0.15,1,0.16);
      }
      const rails = new THREE.Mesh(merge(parts), M.stone);
      rails.castShadow = rails.receiveShadow = true;
      bridge.add(rails);
      group.add(bridge);
    }
    const points = [];
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1], b = r.pts[i];
      const count = depression ? Math.max(1, Math.ceil(Math.hypot(b[0]-a[0], b[1]-a[1]) / 1.5)) : 1;
      for (let k = 0; k < count; k++) points.push([a[0]+(b[0]-a[0])*k/count, a[1]+(b[1]-a[1])*k/count]);
    }
    points.push(r.pts.at(-1));
    const g = ribbon(points, r.width ?? spec.w, spec.y);
    if (g && depression) {
      const pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) pos.setY(i, spec.y + sunkenHeight(depression, pos.getX(i), -pos.getZ(i)));
      g.computeVertexNormals();
    }
    if (!g) continue;
    (buckets[spec.mat] ||= []).push(g);
  }
  for (const [matName, list] of Object.entries(buckets)) {
    const g = merge(list);
    if (!g) continue;
    const m = new THREE.Mesh(g, M[matName]);
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}

/** 运动场地：球场 / 泳池 / 田径场 */
export function buildLeisure(data, M) {
  const group = new THREE.Group();
  group.name = 'leisure';
  const buckets = { courtBlue: [], courtGreen: [], fieldGreen: [], pool: [], track: [], plazaLight: [] };

  for (const l of data.leisure) {
    const poly = l.poly;
    if (poly.length < 3) continue;
    const sport = (l.sport || '').toLowerCase();
    const isSoccer = sport.includes('football') || sport.includes('soccer');
    let key = 'courtBlue';
    let top = 0.2;
    if (l.kind === 'swimming_pool') key = 'pool';
    else if (l.kind === 'track') { key = 'track'; top = 0.22; }
    else if (isSoccer) { key = 'fieldGreen'; top = 0.26; }
    else if (sport.includes('tennis') || sport.includes('badminton') || sport.includes('volleyball')) key = 'courtBlue';
    else if (sport.includes('basketball')) key = 'courtGreen';
    else if (sport.includes('athletics') || sport.includes('running')) key = 'track';
    else key = 'fieldGreen';
    // fromAmap 的球场轮廓与 OSM pitch 有少量重叠，抬高一点避免顶面 z-fighting
    if (l.fromAmap && l.kind !== 'track') top = 0.24;
    try {
      buckets[key].push(extrudePoly(poly, 0, top, { cap: true }));
    } catch (e) { /* ignore */ }
  }

  // 田径场：OSM 只画了内场足球场（leisure=pitch, sport=soccer），没有跑道。
  // 跑道整体轮廓来自高德标注瓦片 —— 它把田径场也画成了建筑色，
  // build_campus.py 已把这些轮廓从 buildings 纠正回 leisure（kind=track）。
  // 高度层级：跑道 0.22 < 内场足球场 0.26，所以内场会正确露在跑道上面。

  for (const [k, list] of Object.entries(buckets)) {
    const g = merge(list);
    if (!g) continue;
    const m = new THREE.Mesh(g, M[k]);
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}
