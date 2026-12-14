import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 低多边形几何工具：多边形挤出（带 UV）、坡屋顶、道路条带。
 * 所有输入的多边形都是「数据坐标」[[x, y], ...]（x 东 / y 北），
 * 内部统一转成 three.js 的 [x, z] = [x, -y]。
 */

export function toXZ(poly) {
  return poly.map(([x, y]) => [x, -y]);
}

/** 有符号面积（XZ 平面，逆时针为正） */
export function signedAreaXZ(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % n];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}

export function centroidOf(poly) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % n];
    const cr = x1 * y2 - x2 * y1;
    a += cr;
    cx += (x1 + x2) * cr;
    cy += (y1 + y2) * cr;
  }
  if (Math.abs(a) < 1e-9) {
    const sx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
    const sy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
    return [sx, sy];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

/** 多边形向内/外偏移（简单顶点法线偏移，足够应对凸多边形与近似矩形） */
export function offsetPoly(poly, dist) {
  const n = poly.length;
  const sign = signedAreaXZ(poly) >= 0 ? 1 : -1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = poly[(i - 1 + n) % n];
    const p1 = poly[i];
    const p2 = poly[(i + 1) % n];
    let ax = p1[0] - p0[0], ay = p1[1] - p0[1];
    let bx = p2[0] - p1[0], by = p2[1] - p1[1];
    const la = Math.hypot(ax, ay) || 1;
    const lb = Math.hypot(bx, by) || 1;
    ax /= la; ay /= la; bx /= lb; by /= lb;
    // 两条边的法线（指向外侧，假定逆时针）
    const n1 = [ay * sign, -ax * sign];
    const n2 = [by * sign, -bx * sign];
    let nx = n1[0] + n2[0], ny = n1[1] + n2[1];
    const ln = Math.hypot(nx, ny) || 1;
    nx /= ln; ny /= ln;
    const k = dist / Math.max(0.35, nx * n1[0] + ny * n1[1]);
    out.push([p1[0] + nx * k, p1[1] + ny * k]);
  }
  return out;
}

function pushTri(pos, idx, a, b, c) {
  const i = pos.length / 3;
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  idx.push(i, i + 1, i + 2);
}

/**
 * 把「数据坐标」多边形挤出成柱体。
 * @param {Array<[number,number]>} poly 数据坐标多边形
 * @param {number} y0 底高度
 * @param {number} y1 顶高度
 * @param {object} o { cap:true, capBottom:false, uvScale:[u,v] }
 */
export function extrudePoly(poly, y0, y1, o = {}) {
  const { cap = true, capBottom = false, uvScale = [4, 4.5], holes = [] } = o;
  const outer = toXZ(poly);
  const inner = holes.map(toXZ);
  const pts = [...outer, ...inner.flat()];
  const pos = [], nor = [], uv = [], idx = [];

  // 侧面
  for (const [ringIndex, points] of [outer, ...inner].entries()) {
  const n = points.length;
  const ccw = (signedAreaXZ(points) > 0) !== (ringIndex > 0);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const [x1, z1] = points[i];
    const [x2, z2] = points[(i + 1) % n];
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 1e-6) continue;
    // 外法线
    let nx = (z2 - z1) / len, nz = -(x2 - x1) / len;
    if (!ccw) { nx = -nx; nz = -nz; }
    const base = pos.length / 3;
    const u0 = acc / uvScale[0], u1 = (acc + len) / uvScale[0];
    const v0 = 0, v1 = (y1 - y0) / uvScale[1];
    pos.push(x1, y0, z1, x2, y0, z2, x2, y1, z2, x1, y1, z1);
    nor.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    if (ccw) idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    acc += len;
  }
  }

  // 顶盖 / 底盖
  if (cap || capBottom) {
    const contour = outer.map(([x, z]) => new THREE.Vector2(x, z));
    const holeContours = inner.map(ring => ring.map(([x, z]) => new THREE.Vector2(x, z)));
    const tris = THREE.ShapeUtils.triangulateShape(contour, holeContours);
    for (const t of tris) {
      const [a, b, c] = t.map((k) => pts[k]);
      if (cap) {
        const i = pos.length / 3;
        pos.push(a[0], y1, a[1], b[0], y1, b[1], c[0], y1, c[1]);
        nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
        uv.push(a[0] / 10, a[1] / 10, b[0] / 10, b[1] / 10, c[0] / 10, c[1] / 10);
        // 三角形 (a,b,c) 的几何法线 y 分量 = -cr，要朝上就得让 cr < 0 时保持原顺序
        const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (cr < 0) idx.push(i, i + 1, i + 2);
        else idx.push(i, i + 2, i + 1);
      }
      if (capBottom) {
        const i = pos.length / 3;
        pos.push(a[0], y0, a[1], b[0], y0, b[1], c[0], y0, c[1]);
        nor.push(0, -1, 0, 0, -1, 0, 0, -1, 0);
        uv.push(0, 0, 0, 0, 0, 0);
        // 底盖朝下：cr > 0 时保持原顺序
        const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (cr > 0) idx.push(i, i + 1, i + 2);
        else idx.push(i, i + 2, i + 1);
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/**
 * 坡屋顶（徽派「黛瓦」意象）：把多边形整体向内收，再抬高成屋脊。
 * 对近似矩形/凸多边形效果最好。
 */
export function hipRoof(poly, yBase, rise, inset = 0.55) {
  const pts = toXZ(poly);
  const n = pts.length;
  const [cx, cy] = centroidOf(poly);
  const c = [cx, -cy];
  const ccw = signedAreaXZ(pts) > 0;
  const pos = [], nor = [], uv = [], idx = [];

  const inner = pts.map(([x, z]) => [c[0] + (x - c[0]) * inset, c[1] + (z - c[1]) * inset]);
  const yTop = yBase + rise;

  // 斜面
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const ai = inner[i], bi = inner[(i + 1) % n];
    const base = pos.length / 3;
    pos.push(a[0], yBase, a[1], b[0], yBase, b[1], bi[0], yTop, bi[1], ai[0], yTop, ai[1]);
    // 面法线
    const ux = b[0] - a[0], uy = 0, uz = b[1] - a[1];
    const vx = ai[0] - a[0], vy = yTop - yBase, vz = ai[1] - a[1];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const ln = Math.hypot(nx, ny, nz) || 1;
    nx /= ln; ny /= ln; nz /= ln;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    for (let k = 0; k < 4; k++) nor.push(nx, ny, nz);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    // 绕序要让「几何法线」与上面算出的法线同向，否则会被背面剔除
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    if (gx * nx + gy * ny + gz * nz > 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  // 顶面（屋脊平台）
  const contour = inner.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  for (const t of tris) {
    const [a, b, c2] = t.map((k) => inner[k]);
    const i = pos.length / 3;
    pos.push(a[0], yTop, a[1], b[0], yTop, b[1], c2[0], yTop, c2[1]);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    uv.push(0, 0, 0, 0, 0, 0);
    const cr = (b[0] - a[0]) * (c2[1] - a[1]) - (b[1] - a[1]) * (c2[0] - a[0]);
    if (cr < 0) idx.push(i, i + 1, i + 2);
    else idx.push(i, i + 2, i + 1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/**
 * 折线条带（道路 / 路径）。points 是数据坐标折线。
 */
export function ribbon(points, width, y = 0.05) {
  const pts = toXZ(points);
  const n = pts.length;
  if (n < 2) return null;
  const pos = [], nor = [], uv = [], idx = [];
  const hw = width / 2;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let dx = next[0] - prev[0], dz = next[1] - prev[1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const nx = -dz, nz = dx;
    if (i > 0) acc += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    pos.push(p[0] + nx * hw, y, p[1] + nz * hw, p[0] - nx * hw, y, p[1] - nz * hw);
    nor.push(0, 1, 0, 0, 1, 0);
    uv.push(0, acc / 4, 1, acc / 4);
    if (i > 0) {
      const b = (i - 1) * 2;
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** 合并多个几何体（忽略 null） */
export function merge(list) {
  const gs = list.filter(Boolean);
  if (!gs.length) return null;
  if (gs.length === 1) return gs[0];
  return mergeGeometries(gs, false);
}

/** 简单长方体（数据坐标中心 + 尺寸 + 朝向角） */
export function boxAt(cx, cy, sx, sy, y0, h, rotDeg = 0) {
  const g = new THREE.BoxGeometry(sx, h, sy);
  g.translate(0, y0 + h / 2, 0);
  if (rotDeg) g.rotateY((-rotDeg * Math.PI) / 180);
  g.translate(cx, 0, -cy);
  return g;
}

/** 圆角/平滑：把几何体转成非索引，便于平面着色 */
export function flatten(g) {
  return g.index ? g.toNonIndexed() : g;
}
