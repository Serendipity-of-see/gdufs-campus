import * as THREE from 'three';
import { extrudePoly, hipRoof, merge, offsetPoly } from '../core/geo.js';
import { facadeMaterialFor } from '../core/materials.js';
import { buildGrandstand, GRANDSTAND_ID } from './grandstand.js';
import { buildTeachingLink, buildTeachingWing, teachingBodyParts, TEACHING_WING_IDS } from './teachingWing.js';
import { aGalleryDecks } from './circulation.js';
import { buildCampusBlock } from './campusBlocks.js';
import { buildAuditorium, buildGym, buildStandApron, GYM_ID, HISTORIC_STAND_ID } from './venues.js';
import { textPlane, signMaterial } from '../core/text.js';

/** 凸包（Andrew monotone chain） */
function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

function area(poly) {
  let a = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % n];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

/** 屋顶形式：凸多边形用坡屋顶，凹/复杂用平屋顶+女儿墙 */
const ROOF = {
  teaching: { rise: 4.2, inset: 0.5 },
  dorm: { rise: 3.6, inset: 0.55 },
  office: { rise: 3.8, inset: 0.5 },
  hall: { rise: 5.0, inset: 0.45 },
  art: { rise: 4.4, inset: 0.5 },
  gym: { rise: 3.0, inset: 0.6 },
  service: { rise: 2.6, inset: 0.6 },
  small: { rise: 2.2, inset: 0.6 },
  tiny: { rise: 0, inset: 0 },
};

/**
 * 通用建筑：按 footprint 挤出 + 窗格立面 + 灰色坡屋顶（徽派意象）。
 * 图书馆由 library.js 单独精细建模，这里跳过。
 */
export function buildBuildings(data, M) {
  const group = new THREE.Group();
  group.name = 'buildings';

  const bounds = data.meta?.referenceRaster?.bounds;
  const trace = (points) => {
    // The project's georeferenced 3328 px local satellite cache.
    const [left, bottom, right, top] = bounds;
    return points.map(([x, y]) => [left + (right - left) * x / 3328, top - (top - bottom) * y / 3328]);
  };

  const wallBuckets = {};
  const roofGrey = [], roofDark = [], cornice = [], plinth = [];

  for (const b of data.buildings) {
    // Preserve the existing hand-built landmark; generic map contours must
    // never replace its facade, roof, entrance and dome.
    if (b.isLib) continue;
    const poly = b.poly;
    if (!poly || poly.length < 3) continue;
    if (b.id === GRANDSTAND_ID) {
      group.add(buildGrandstand(b, M));
      continue;
    }
    if (b.id === 'reviewed-cd-link') {
      group.add(buildTeachingLink(b, M));
      continue;
    }
    if (TEACHING_WING_IDS.has(b.id)) {
      group.add(buildTeachingWing(b, M));
      continue;
    }
    const model = b.id === GYM_ID ? buildGym(b, M)
      : b.id === HISTORIC_STAND_ID ? buildStandApron(b, M)
      : b.id === 'osm-307250997' ? buildAuditorium(b, M, trace)
      : buildCampusBlock(b, M, trace);
    if (model) {
      group.add(model);
      continue;
    }
    const kind = b.kind || 'small';
    const h = b.height || 9;
    (wallBuckets[kind] ||= []).push(extrudePoly(poly, 0, h, { cap: true, uvScale: [4, 4.5], holes: b.holes }));

    // 石材基座
    try {
      if (poly.length < 30 && !b.holes?.length) plinth.push(extrudePoly(offsetPoly(poly, 0.35), 0, 0.9, { cap: true }));
    } catch (e) { /* ignore */ }

    const spec = kind === 'library' || b.holes?.length || poly.length > 30 ? { rise: 0 } : ROOF[kind] || ROOF.small;
    if (spec.rise > 0) {
      const hull = convexHull(poly);
      const ratio = area(poly) / Math.max(1, area(hull));
      if (ratio > 0.82 && poly.length <= 14) {
        // 白色檐口线
        try {
          cornice.push(extrudePoly(offsetPoly(poly, 0.5), h - 0.1, h + 0.7, { cap: true }));
        } catch (e) { /* ignore */ }
        const roofPoly = offsetPoly(poly, 1.2);
        roofGrey.push(hipRoof(roofPoly, h + 0.7, spec.rise, spec.inset));
      } else {
        // 平屋顶 + 白色女儿墙：深色屋面略高于女儿墙顶，露出 0.45m 的白色压顶
        try {
          cornice.push(extrudePoly(offsetPoly(poly, 0.45), h - 0.1, h + 0.9, { cap: true }));
        } catch (e) { /* ignore */ }
        roofDark.push(extrudePoly(poly, h + 0.9, h + 1.0, { cap: true }));
      }
    } else {
      roofDark.push(extrudePoly(poly, h, h + 0.2, { cap: true, holes: b.holes }));
    }
  }

  for (const [kind, list] of Object.entries(wallBuckets)) {
    const g = merge(list);
    if (!g) continue;
    const m = new THREE.Mesh(g, facadeMaterialFor(kind, M));
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  const add = (list, mat, cast = true) => {
    const g = merge(list);
    if (!g) return;
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
  };
  add(roofGrey, M.roofGrey);
  add(roofDark, M.roofDark);
  add(cornice, M.white);
  add(plinth, M.stone, false);

  return group;
}

/** 为已确认的入口添加可读门牌，保持纯几何构建可在 Node 中验证。 */
export function addBuildingSignage(buildings) {
  for (const model of buildings.children) {
    const sign = model.userData.sign;
    if (!sign) continue;
    const tex = textPlane(sign.text, { color: sign.color || '#1a4d73', ...(sign.font && { font: sign.font }), ...(sign.vertical && { vertical: true, w: 128, h: 384 }) });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(sign.width, (sign.height ?? sign.width * 0.25)), signMaterial(tex));
    face.position.set(...sign.position);
    face.rotation.y = sign.angle;
    model.add(face);
  }
}

/** 供拾取：返回每栋建筑的拾取代理（不可见，仅用于射线检测） */
export function buildPickProxies(data) {
  const group = new THREE.Group();
  group.name = 'pickProxies';
  const byId = new Map(data.buildings.map(b => [b.id, b]));
  for (const b of data.buildings) {
    if (!b.poly || b.poly.length < 3) continue;
    const h = Math.max(3, b.height || 9);
    const opening = b.arcadeHeight ?? h / (b.floors || 5);
    const g = b.groundOpen
      ? merge([extrudePoly(b.poly, h / 2, h), ...(b.groundColumns || []).map(poly => extrudePoly(poly, 0, h / 2))])
      : b.groundPolys
      ? merge([...teachingBodyParts(b), ...aGalleryDecks(b), ...b.groundColumns.map((poly, i) =>
        extrudePoly(poly, 0, i < b.portalPierCount ? opening : b.passageHeight))])
      : b.groundPoly
      ? merge([extrudePoly(b.poly, opening, h), extrudePoly(b.groundPoly, 0, opening),
               ...(b.groundColumns || []).map(poly => extrudePoly(poly, 0, opening))])
      : extrudePoly(b.poly, 0, h, { cap: true, holes: b.holes });
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ visible: false }));
    m.userData.building = byId.get(b.structureId) || b;
    group.add(m);
  }
  return group;
}
