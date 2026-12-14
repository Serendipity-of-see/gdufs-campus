import * as THREE from 'three';
import { merge } from '../core/geo.js';
import { PLAZA_POLY } from './plaza.js';
import { LIBRARY_ROT_Y } from './library.js';

/**
 * 装饰与绿化：图书馆前广场、钟楼、语心湖三座石拱桥、树木、路灯。
 */

/**
 * 语心湖上的三座石拱桥。坐标由卫星图自动检测（tools/find_bridges.py）：
 * 在水体多边形内找细长亮带，多阈值交叉验证后取稳定结果。
 *   c   桥中心（数据坐标）
 *   rot 桥轴线方向角（度）。注意 buildBridges 里 rotation.y = -rot，
 *       所以这里填「数据空间方向角的相反数」。
 *   len 桥长（米），按检测到的水面跨度取值，两端各外伸 2m 搭到岸上。
 * 第四个候选 (319.7,-193.4) 宽 17m，是湖边平台不是桥，未收录。
 */
export const BRIDGES = [
  { c: [185.6, -11.5], rot: 143.2, len: 29 },
  { c: [241.1, -85.2], rot: 143.2, len: 43 },
  { c: [281.2, -141.2], rot: 143.5, len: 55 },
];

/** 语心湖石拱桥；桥轴与桥面标高和漫游逻辑保持一致。 */
export function buildBridges(M) {
  const group = new THREE.Group();
  group.name = 'bridges';
  for (const [index, b] of BRIDGES.entries()) {
    const bridge = new THREE.Group();
    const { len } = b;
    const half = len / 2, width = 5.2;
    const rise = Math.min(3.2, len * 0.085);
    const height = x => 0.7 + Math.cos(Math.PI * x / len) * rise;
    const add = (name, geometry, material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      mesh.castShadow = mesh.receiveShadow = true;
      bridge.add(mesh);
    };

    // Trace the arch openings into the underside so each one remains open to the water.
    const profile = new THREE.Shape();
    const footing = -0.65;
    const count = index === 2 ? 4 : 3;
    const bay = (len - 4) / count;
    profile.moveTo(-half, footing);
    for (let i = 0; i < count; i++) {
      const center = -half + 2 + (i + 0.5) * bay;
      const radius = bay / 2 - 0.63;
      const spring = 0.11;
      const archRise = Math.min(2.45, height(Math.abs(center) + radius / 2) - 0.64);
      profile.lineTo(center - radius, footing);
      profile.lineTo(center - radius, spring);
      for (let step = 1; step <= 14; step++) {
        const theta = Math.PI * step / 14;
        profile.lineTo(center - Math.cos(theta) * radius, spring + Math.sin(theta) * archRise);
      }
      profile.lineTo(center + radius, footing);
    }
    profile.lineTo(half, footing);
    for (let i = 32; i >= 0; i--) {
      const x = -half + len * i / 32;
      profile.lineTo(x, height(x));
    }
    profile.closePath();
    add('bridge-stone-arches', new THREE.ExtrudeGeometry(profile, { depth: width, bevelEnabled: false })
      .translate(0, 0, -width / 2), M.cream);

    const posts = [], coping = [], pavement = [];
    const spans = Math.ceil(len / 0.85);
    for (let i = 0; i < spans; i++) {
      const x0 = -half + len * i / spans, x1 = -half + len * (i + 1) / spans;
      const y0 = height(x0), y1 = height(x1);
      const length = Math.hypot(x1 - x0, y1 - y0);
      const slope = Math.atan2(y1 - y0, x1 - x0);
      const strip = (offset, z, thickness, depth) => new THREE.BoxGeometry(length + 0.012, thickness, depth)
        .rotateZ(slope).translate((x0 + x1) / 2, (y0 + y1) / 2 + offset, z);
      pavement.push(strip(-0.016, 0, 0.065, width - 0.38));
      for (const side of [-1, 1]) {
        const z = side * (width / 2 - 0.14);
        coping.push(strip(0.11, z, 0.23, 0.31), strip(1, z, 0.18, 0.30));
        const pillar = i % 4 === 0;
        const size = pillar ? 0.29 : 0.14;
        posts.push(new THREE.BoxGeometry(size, pillar ? 1.14 : 0.82, size)
          .translate(x0, y0 + (pillar ? 0.57 : 0.54), z));
        if (i === spans - 1) {
          posts.push(new THREE.BoxGeometry(0.29, 1.14, 0.29).translate(x1, y1 + 0.57, z));
        }
      }
    }
    add('bridge-paving', merge(pavement), M.bridge);
    add('bridge-open-balustrade', merge([...coping, ...posts]), M.white);
    bridge.position.set(b.c[0], 0.2, -b.c[1]);
    bridge.rotation.y = -b.rot * Math.PI / 180;
    group.add(bridge);
  }
  return group;
}

// ── 绿化 ─────────────────────────────────────────────

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** 生成占位栅格：建筑/水面/道路/广场内不种树 */
function buildOccupancy(data, cell = 3) {
  const [x0, y0, x1, y1] = [-560, -1000, 700, 800];
  const nx = Math.ceil((x1 - x0) / cell), ny = Math.ceil((y1 - y0) / cell);
  const occ = new Uint8Array(nx * ny);
  const mark = (x, y) => {
    const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell);
    if (i < 0 || j < 0 || i >= nx || j >= ny) return;
    occ[j * nx + i] = 1;
  };
  const markPoly = (poly, grow = 1, holes = []) => {
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    for (const [x, y] of poly) {
      minx = Math.min(minx, x); maxx = Math.max(maxx, x);
      miny = Math.min(miny, y); maxy = Math.max(maxy, y);
    }
    for (let y = miny - grow; y <= maxy + grow; y += cell / 2) {
      for (let x = minx - grow; x <= maxx + grow; x += cell / 2) {
        if (pointInPoly(x, y, poly) && !holes.some(h => pointInPoly(x, y, h))) {
          for (let a = -grow; a <= grow; a += cell / 2) {
            for (let b = -grow; b <= grow; b += cell / 2) mark(x + a, y + b);
          }
        }
      }
    }
  };
  for (const b of data.buildings) {
    markPoly(b.poly, 2.5, b.holes);
    if (b.isLib) {
      const s=Math.sin(LIBRARY_ROT_Y), c=Math.cos(LIBRARY_ROT_Y);
      markPoly([[-65,1],[-65,51],[70,51],[70,24],[-38,24]]
        .map(([x,z])=>[c*x+s*z,s*x-c*z]), 4);
    }
    if (b.forecourt) markPoly(b.forecourt, 1.5);
  }
  for (const w of data.waters) markPoly(w.poly, 2);
  for (const l of data.leisure) markPoly(l.poly, 1);
  // Keep the full crown clear of the court fence and its entry apron.
  for (const court of data.courtGroups || []) markPoly(court.poly, 3.5);
  markPoly(PLAZA_POLY, 0);
  if (data.landmarks?.sunkenPlaza) {
    markPoly(data.landmarks.sunkenPlaza.poly, 1.5);
    if (data.landmarks.sunkenPlaza.livingApproach) markPoly(data.landmarks.sunkenPlaza.livingApproach.poly, 1.5);
  }
  for (const r of data.roads) {
    const wd = r.type === 'service' ? 5 : 3;
    for (let k = 0; k < r.pts.length - 1; k++) {
      const [ax, ay] = r.pts[k], [bx, by] = r.pts[k + 1];
      const len = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(1, Math.ceil(len / (cell / 2)));
      for (let s = 0; s <= steps; s++) {
        const x = ax + ((bx - ax) * s) / steps, y = ay + ((by - ay) * s) / steps;
        for (let a = -wd; a <= wd; a += cell / 2) {
          for (let b2 = -wd; b2 <= wd; b2 += cell / 2) mark(x + a, y + b2);
        }
      }
    }
  }
  return { occ, nx, ny, x0, y0, cell };
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildTrees(data, M, maxCount = 2600) {
  const group = new THREE.Group();
  group.name = 'trees';
  const { occ, nx, ny, x0, y0, cell } = buildOccupancy(data);
  const rnd = mulberry32(20241208);
  const isFree = (x, y) => {
    const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell);
    if (i < 0 || j < 0 || i >= nx || j >= ny) return false;
    return !occ[j * nx + i];
  };

  const pts = [];
  // 校园由两部分组成（教学区 + 生活区），树木只种在校园范围内
  const campusParts = (data.campusPolys || (data.campusPoly ? [{ outer: data.campusPoly }] : []))
    .map((p) => p.outer);
  let bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9;
  for (const ring of campusParts) {
    for (const p of ring) {
      bx0 = Math.min(bx0, p[0]); bx1 = Math.max(bx1, p[0]);
      by0 = Math.min(by0, p[1]); by1 = Math.max(by1, p[1]);
    }
  }
  const inCampus = (x, y) => campusParts.some((ring) => pointInPoly(x, y, ring));
  let guard = 0;
  while (pts.length < maxCount && guard < maxCount * 30) {
    guard++;
    const x = bx0 + rnd() * (bx1 - bx0);
    const y = by0 + rnd() * (by1 - by0);
    if (!inCampus(x, y)) continue;
    if (!isFree(x, y)) continue;
    // 偏好成片：与已有点保持最小间距
    let ok = true;
    for (let k = pts.length - 1; k >= 0 && k > pts.length - 60; k--) {
      if (Math.hypot(pts[k][0] - x, pts[k][1] - y) < 7) { ok = false; break; }
    }
    if (!ok) continue;
    pts.push([x, y, 0.75 + rnd() * 0.7, rnd()]);
  }

  // Keep planting low along the south arcade without reseeding the campus.
  const entrance = data.buildings.find(b => b.upperWings);
  if (entrance) {
    const south = Math.min(...entrance.poly.map(p => p[1]));
    const [left, right] = entrance.poly.filter(p => Math.abs(p[1] - south) < 0.01)
      .map(p => p[0]).sort((a, b) => a - b);
    for (const tree of pts) {
      if (tree[0] > left && tree[0] < right && tree[1] < south && tree[1] > south - 16) tree[2] *= 0.36;
    }
  }

  // 两种树冠：圆冠 / 尖冠
  const round = pts.filter((p) => p[3] < 0.72);
  const cone = pts.filter((p) => p[3] >= 0.72);

  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 3.2, 6);
  trunkGeo.translate(0, 1.6, 0);
  const roundGeo = new THREE.IcosahedronGeometry(3.3, 0);
  roundGeo.scale(1, 0.92, 1);
  roundGeo.translate(0, 5.4, 0);
  const coneGeo = new THREE.ConeGeometry(2.6, 7.5, 7);
  coneGeo.translate(0, 6.2, 0);

  const trunks = new THREE.InstancedMesh(trunkGeo, M.trunk, pts.length);
  const roundMesh = new THREE.InstancedMesh(roundGeo, M.tree, Math.max(1, round.length));
  const coneMesh = new THREE.InstancedMesh(coneGeo, M.treeAlt, Math.max(1, cone.length));
  trunks.castShadow = false;
  roundMesh.castShadow = true;
  coneMesh.castShadow = true;
  roundMesh.receiveShadow = false;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  pts.forEach((t, i) => {
    p.set(t[0], 0, -t[1]);
    s.set(t[2], t[2], t[2]);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t[3] * 6.28);
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);
  });
  round.forEach((t, i) => {
    p.set(t[0], 0, -t[1]);
    s.set(t[2], t[2] * (0.9 + t[3] * 0.3), t[2]);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t[3] * 6.28);
    m.compose(p, q, s);
    roundMesh.setMatrixAt(i, m);
  });
  cone.forEach((t, i) => {
    p.set(t[0], 0, -t[1]);
    s.set(t[2], t[2], t[2]);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t[3] * 6.28);
    m.compose(p, q, s);
    coneMesh.setMatrixAt(i, m);
  });
  trunks.instanceMatrix.needsUpdate = true;
  roundMesh.instanceMatrix.needsUpdate = true;
  coneMesh.instanceMatrix.needsUpdate = true;
  roundMesh.count = round.length;
  coneMesh.count = cone.length;

  group.add(trunks, roundMesh, coneMesh);
  return group;
}

/** 路灯：沿校内车行道每 35m 一盏 */
export function buildLamps(data, M) {
  const group = new THREE.Group();
  group.name = 'lamps';
  const pts = [];
  for (const r of data.roads) {
    if (r.type !== 'service' && r.type !== 'unclassified') continue;
    let acc = 0;
    for (let k = 0; k < r.pts.length - 1; k++) {
      const [ax, ay] = r.pts[k], [bx, by] = r.pts[k + 1];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1) continue;
      const nx2 = -(by - ay) / len, ny2 = (bx - ax) / len;
      let d = 35 - acc;
      while (d <= len) {
        const x = ax + ((bx - ax) * d) / len + nx2 * 4.2;
        const y = ay + ((by - ay) * d) / len + ny2 * 4.2;
        pts.push([x, y]);
        d += 35;
      }
      acc = (acc + len) % 35;
    }
  }
  if (!pts.length) return group;

  const pole = new THREE.CylinderGeometry(0.11, 0.16, 7, 6);
  pole.translate(0, 3.5, 0);
  const head = new THREE.SphereGeometry(0.55, 8, 6);
  head.scale(1.3, 0.6, 1.3);
  head.translate(0, 7.1, 0);
  const pm = new THREE.InstancedMesh(pole, M.lamp, pts.length);
  const hm = new THREE.InstancedMesh(head, M.white, pts.length);
  const m = new THREE.Matrix4();
  pts.forEach((t, i) => {
    m.makeTranslation(t[0], 0, -t[1]);
    pm.setMatrixAt(i, m);
    hm.setMatrixAt(i, m);
  });
  pm.instanceMatrix.needsUpdate = true;
  hm.instanceMatrix.needsUpdate = true;
  group.add(pm, hm);
  return group;
}
