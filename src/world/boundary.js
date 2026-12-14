import * as THREE from 'three';
import { merge, boxAt } from '../core/geo.js';
import { textPlane, signMesh } from '../core/text.js';
import { buildGateLandmark } from './gateLandmark.js';

/**
 * 校园围栏与校门。
 *
 * 围栏走向直接取自 OSM 的校园多边形（relation 13900183 的 outer way），
 * 这些 outer way 本身就是实测的 barrier=wall / fence 线，所以边界即围墙。
 * 校园由两部分组成：教学区 + 生活区，中间隔着中环东路。
 *
 * 校门位置来自 data.gates（OSM barrier=gate 节点 + 道路穿越边界点 + 官方校门清单交叉验证）。
 * 围栏在校门处留出缺口，缺口两侧立门柱，主门加横梁与岗亭。
 */

const WALL_H = 2.4;       // 围墙高
const WALL_T = 0.38;      // 围墙厚
const BASE_H = 0.55;      // 石材墙基高
const BASE_T = 0.52;
const CAP_H = 0.22;       // 墙顶压顶
const CAP_T = 0.56;
const PILLAR_STEP = 14;   // 墙垛间距

/** 不同类型校门的缺口半径（米）与门柱尺寸 */
const GATE_SPEC = {
  main:       { gap: 12.5, pillar: 2.0, pillarH: 6.6, beam: true,  booth: true },
  secondary:  { gap: 9.0,  pillar: 1.5, pillarH: 4.6, beam: true,  booth: true },
  emergency:  { gap: 6.0,  pillar: 1.0, pillarH: 3.4, beam: false, booth: false },
  pedestrian: { gap: 4.5,  pillar: 0.8, pillarH: 3.0, beam: false, booth: false },
};

export function gateSpec(g) {
  if (g.openingOnly) return { gap: 8 };
  const def = GATE_SPEC[g.kind] || GATE_SPEC.pedestrian;
  if (!['正大门', '校名石门'].includes(g.name)) return def;
  // Widen the existing wall gap to cover both mapped entrance and exit.
  const far = Math.max(...g.members.map(m => Math.hypot(m.pos[0] - g.center[0], m.pos[1] - g.center[1])));
  return { ...def, gap: Math.max(def.gap, far + 5.5) };
}
/** 点到线段距离 */
function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** 找出离某点最近的边界线段，返回 { 切向, 法向(朝外), 距离, 所属部分 } */
function boundaryAt(parts, x, y) {
  let best = null;
  for (const part of parts) {
    const ring = part.outer;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const d = distToSeg(x, y, a[0], a[1], b[0], b[1]);
      if (!best || d < best.dist) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const tx = (b[0] - a[0]) / len;
        const ty = (b[1] - a[1]) / len;
        // 法向：取指向多边形外侧的一侧
        let nx = ty;
        let ny = -tx;
        const mx = (a[0] + b[0]) / 2;
        const my = (a[1] + b[1]) / 2;
        if (pointInRing(mx + nx * 2, my + ny * 2, ring)) { nx = -nx; ny = -ny; }
        best = { dist: d, tx, ty, nx, ny, part: part.name, seg: [a, b] };
      }
    }
  }
  return best;
}

function pointInRing(x, y, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) c = !c;
  }
  return c;
}

/** 把相距很近的校门（同一道门的入口/出口）归为一组，并算出每组中心 */
export function computeGateGroups(data) {
  const openings = (data.campusPolys || []).flatMap(part => (part.roadOpenings || []).map(center =>
    ({ part: part.name, center, kind: 'emergency', openingOnly: true })));
  return openings.concat(groupGates(data.gates || []).map((g) => {
    const n = g.members.length;
    const center = [
      g.members.reduce((s, m) => s + m.pos[0], 0) / n,
      g.members.reduce((s, m) => s + m.pos[1], 0) / n,
    ];
    return { ...g, center, name: g.members[0].name.replace(/\(.*\)$/, '') };
  }));
}



/** 把相距很近的校门（同一道门的入口/出口）归为一组 */
function groupGates(gates, maxDist = 46) {
  const used = new Set();
  const groups = [];
  for (let i = 0; i < gates.length; i++) {
    if (used.has(i)) continue;
    const g = gates[i];
    const members = [g];
    used.add(i);
    for (let j = i + 1; j < gates.length; j++) {
      if (used.has(j)) continue;
      const h = gates[j];
      if (h.part !== g.part || h.kind !== g.kind) continue;
      if (Math.hypot(h.pos[0] - g.pos[0], h.pos[1] - g.pos[1]) <= maxDist) {
        members.push(h);
        used.add(j);
      }
    }
    groups.push({ kind: g.kind, part: g.part, members });
  }
  return groups;
}

/**
 * 沿边界生成围墙，在校门处留缺口。
 * 返回 { wall, base, cap, pillar } 四组几何体（已合并）。
 */
function buildFenceGeos(parts, gateGroups) {
  const wall = [];
  const base = [];
  const cap = [];
  const pillar = [];

  for (const part of parts) {
    const ring = part.outer;
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % n];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.5) continue;
      const rotDeg = (-Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;

      // 把这条边切成小段，落在校门缺口内的部分跳过
      const steps = Math.max(1, Math.ceil(len / 3));
      for (let k = 0; k < steps; k++) {
        const t0 = k / steps;
        const t1 = (k + 1) / steps;
        const mx = a[0] + (b[0] - a[0]) * ((t0 + t1) / 2);
        const my = a[1] + (b[1] - a[1]) * ((t0 + t1) / 2);
        const segLen = len / steps;

        let inGap = false;
        for (const g of gateGroups) {
          if (g.part !== part.name) continue;
          const spec = gateSpec(g);
          if (Math.hypot(mx - g.center[0], my - g.center[1]) < spec.gap) { inGap = true; break; }
        }
        if (inGap) continue;

        wall.push(boxAt(mx, my, segLen + 0.05, WALL_T, BASE_H, WALL_H - BASE_H, rotDeg));
        base.push(boxAt(mx, my, segLen + 0.05, BASE_T, 0, BASE_H, rotDeg));
        cap.push(boxAt(mx, my, segLen + 0.05, CAP_T, WALL_H, CAP_H, rotDeg));
      }

      // 墙垛：沿边等距
      const nPil = Math.floor(len / PILLAR_STEP);
      for (let k = 0; k < nPil; k++) {
        const t = (k + 0.5) / nPil;
        const px = a[0] + (b[0] - a[0]) * t;
        const py = a[1] + (b[1] - a[1]) * t;
        let inGap = false;
        for (const g of gateGroups) {
          if (g.part !== part.name) continue;
          const spec = gateSpec(g);
          if (Math.hypot(px - g.center[0], py - g.center[1]) < spec.gap) { inGap = true; break; }
        }
        if (inGap) continue;
        pillar.push(boxAt(px, py, 0.7, 0.7, 0, WALL_H + 0.5, rotDeg));
      }
    }
  }
  return { wall, base, cap, pillar };
}

/** 校门门柱 / 横梁 / 岗亭 / 校名石，同时返回需要贴文字的贴片描述 */
function buildGateGeos(parts, gateGroups, M) {
  const pillar = [];
  const beam = [];
  const booth = [];
  const roof = [];
  const stone = [];
  const landmarks = [];
  const signs = [];

  /** 在 (x, y) 处沿法向 ±d 两侧各放一块文字贴片 */
  const addSign = (tex, w, h, x, y, yCenter, nx, ny, d) => {
    // 贴片朝向：world 法向 = (nx, 0, -ny) → rotation.y = atan2(nx, -ny)
    const out = (Math.atan2(nx, -ny) * 180) / Math.PI;
    const inn = (Math.atan2(-nx, ny) * 180) / Math.PI;
    signs.push({ tex, w, h, x: x + nx * d, y: yCenter, z: -(y + ny * d), faceDeg: out });
    signs.push({ tex, w, h, x: x - nx * d, y: yCenter, z: -(y - ny * d), faceDeg: inn });
  };

  for (const g of gateGroups) {
    if (g.openingOnly) continue;
    const spec = gateSpec(g);
    const info = boundaryAt(parts, g.center[0], g.center[1]);
    if (!info) continue;
    const rotDeg = (-Math.atan2(info.ty, info.tx) * 180) / Math.PI;
    const half = spec.gap - 0.6;
    const [cx, cy] = g.center;
    if (g.name === '正大门' || g.name === '校名石门') {
      const pair = g.members.length === 2 ? g.members.map(m => m.pos) : null;
      const tangent = pair ? new THREE.Vector2(pair[1][0] - pair[0][0], pair[1][1] - pair[0][1]).normalize() : new THREE.Vector2(info.tx, info.ty);
      const normal = new THREE.Vector2(-tangent.y, tangent.x);
      if (normal.x * info.nx + normal.y * info.ny < 0) normal.negate();
      // Local +X of the road-facing text plane in data coordinates.
      const inward = g.name === '正大门' ? 8 : 7;
      const center = [cx - normal.x * inward, cy - normal.y * inward];
      landmarks.push(buildGateLandmark(g.name, center, [-normal.y, normal.x], normal.toArray(), M));
      continue;
    }

    // 两根门柱
    for (const s of [-1, 1]) {
      // The south post at gate 4 sits beside a second, transverse driveway.
      const offset = g.name === '4号门' && info.ty*s < 0 ? half-1.8 : half;
      const px = cx + info.tx * offset * s;
      const py = cy + info.ty * offset * s;
      pillar.push(boxAt(px, py, spec.pillar, spec.pillar, 0, spec.pillarH, rotDeg));
      // 柱帽
      beam.push(boxAt(px, py, spec.pillar + 0.5, spec.pillar + 0.5, spec.pillarH, 0.35, rotDeg));
    }

    if (spec.beam) {
      // 横梁（门楣）
      const span = half * 2 + spec.pillar;
      const beamY0 = spec.pillarH - 1.5;
      beam.push(boxAt(cx, cy, span, 1.1, beamY0, 1.2, rotDeg));
      // 门楣上的校名（内外两面），宽度随门宽伸缩
      const sw = Math.max(5, Math.min(11, span * 0.5));
      addSign('beam', sw, sw / 8, cx, cy, beamY0 + 0.6, info.nx, info.ny, 0.57);
    }

    if (spec.booth) {
      // 岗亭：贴着门柱内侧（朝校园内）
      const bx = cx - info.nx * 4.2 - info.tx * (half - 3.4);
      const by = cy - info.ny * 4.2 - info.ty * (half - 3.4);
      booth.push(boxAt(bx, by, 3.2, 3.2, 0, 3.0, rotDeg));
      roof.push(boxAt(bx, by, 4.0, 4.0, 3.0, 0.3, rotDeg));
    }

    if (g.kind === 'main') {
      // 校名石：主门外侧立一块
      const sx = cx + info.nx * 5.5 + info.tx * (half + 5);
      const sy = cy + info.ny * 5.5 + info.ty * (half + 5);
      stone.push(boxAt(sx, sy, 6.5, 1.2, 0, 2.6, rotDeg));
      // 校名石底座
      stone.push(boxAt(sx, sy, 7.3, 1.9, 0, 0.35, rotDeg));
      addSign('stoneCn', 5.6, 1.09, sx, sy, 1.78, info.nx, info.ny, 0.62);
      addSign('stoneEn', 5.6, 0.5, sx, sy, 0.88, info.nx, info.ny, 0.62);
    }
  }
  return { pillar, beam, booth, roof, stone, signs, landmarks };
}

/** 校门文字贴图（懒创建，全校门共用一份） */
let _signTex = null;
function gateSignTextures() {
  if (_signTex) return _signTex;
  const cn = '"Noto Sans SC","Microsoft YaHei","PingFang SC",sans-serif';
  _signTex = {
    // 门楣：校名（白梁上用深红字，对比度最高）
    beam: textPlane('广东外语外贸大学', {
      w: 2048, h: 256, font: `bold 150px ${cn}`, letterSpacing: 240,
      color: '#a8321c',
    }),
    // 校名石：中文校名
    stoneCn: textPlane('广东外语外贸大学', {
      w: 1024, h: 200, font: `bold 116px ${cn}`, letterSpacing: 120,
      color: '#f2c14e', stroke: '#5c2a12', strokeWidth: 8,
    }),
    // 校名石：英文校名
    stoneEn: textPlane('GUANGDONG UNIVERSITY OF FOREIGN STUDIES', {
      w: 1024, h: 92, font: 'bold 32px "Helvetica Neue",Arial,sans-serif',
      color: '#3a2a1c',
    }),
  };
  return _signTex;
}

export function buildBoundary(data, M) {
  const group = new THREE.Group();
  group.name = 'boundary';

  const parts = data.campusPolys || (data.campusPoly ? [{ name: '校园', outer: data.campusPoly }] : []);
  if (!parts.length) return group;

  // 校门分组，算出每组的中心
  const gateGroups = computeGateGroups(data);

  const f = buildFenceGeos(parts, gateGroups);
  const g = buildGateGeos(parts, gateGroups, M);

  const add = (list, mat, cast = true) => {
    const geo = merge(list);
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  add(f.base, M.stone, false);
  add(f.wall, M.cream);
  add(f.cap, M.orange, false);
  add(f.pillar, M.cream);

  add(g.pillar, M.orange);
  add(g.beam, M.white);
  add(g.booth, M.white);
  add(g.roof, M.roofGrey);
  add(g.stone, M.stone);

  // 文字贴片（校名石 / 门楣校名）
  if (g.signs.length) {
    const tex = gateSignTextures();
    for (const s of g.signs) {
      const t = tex[s.tex];
      if (!t) continue;
      const m = signMesh(t, s.w, s.h, s.x, s.y, s.z, s.faceDeg);
      m.renderOrder = 2;
      group.add(m);
    }
  }

  for (const landmark of g.landmarks) {
    landmark.userData.addSigns();
    group.add(landmark);
  }
  group.userData.gateGroups = gateGroups;
  return group;
}
