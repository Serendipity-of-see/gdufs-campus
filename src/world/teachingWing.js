import * as THREE from 'three';
import { boxAt, extrudePoly } from '../core/geo.js';
import { createGeometryBatch, facadeEdges, facadeStrips } from './buildingParts.js';
import { addAEntry } from './circulation.js';

// The four wings of the main Bo Xue teaching complex.
export const TEACHING_WING_IDS = new Set([
  'osm-1410412691', 'osm-1410412694', 'amap-156-0', 'amap-156-2',
]);

export function buildTeachingLink(b, M) {
  const group = new THREE.Group();
  group.name = 'teaching-cd-link';
  const add = createGeometryBatch(group);
  const soffit = 4.1;
  add('teaching-link-deck', [extrudePoly(b.poly, soffit, soffit + 0.32)], M.white, true);
  add('teaching-link-roof', [extrudePoly(b.poly, b.height - 0.28, b.height)], M.stone, true);
  const supports = b.groundColumns.map(poly => extrudePoly(poly, 0, b.height - 0.28));
  const bands = [], rails = [];
  const edges = facadeEdges(b).filter(e => e.len > 10);
  for (const e of edges) {
    bands.push(e.box(0, e.len, soffit + 0.52, 0.4, 0.25, -0.14));
    rails.push(e.box(0, e.len, soffit + 1.29, 0.08, 0.1, -0.14));
    for (let x = 0.5; x < e.len; x += 1.06) rails.push(e.box(x - 0.04, x + 0.04, soffit + 1, 0.57, 0.08, -0.14));
  }
  add('teaching-link-piers', supports, M.white, true);
  add('teaching-link-bands', bands, M.cream);
  add('teaching-link-rails', rails, M.fin);
  return group;
}

// Keep visible walls and picking geometry aligned across the passage.
export function teachingBodyParts(b) {
  if (!b.groundPolys) return [extrudePoly(b.poly, 0, b.height, { holes: b.holes })];
  return [
    extrudePoly(b.poly, b.arcadeHeight, b.height, { capBottom: true }),
    ...b.upperWings.map(ring => extrudePoly(ring, b.passageHeight, b.arcadeHeight, { cap: false, capBottom: true })),
    ...b.groundPolys.map(ring => extrudePoly(ring, 0, b.passageHeight, { cap: false })),
  ];
}

export function buildTeachingWing(b, M) {
  const group = new THREE.Group();
  group.name = `teaching-wing-${b.id}`;
  const add = createGeometryBatch(group);
  const h = b.height, floors = b.floors || 5, step = h / floors;
  if (b.entry && b.forecourt) add('a-approach-paving', [extrudePoly(b.forecourt, 0, 0.055)], M.footpath);
  const opening = b.arcadeHeight ?? step;
  add('teaching-masonry', teachingBodyParts(b), M.cream, true);
  add('teaching-flat-roof', [extrudePoly(b.poly, h - 0.15, h + 0.25, { holes: b.holes })], M.roofGrey);

  const ribbons = [], orange = [], glazing = [], mullions = [], aFrontWalls = [];
  const frames = facadeStrips();
  const slabs = [], piers = [], rails = [];
  const courtyardOwner = b.id === 'amap-156-2';
  for (const edge of facadeEdges(b)) {
    const { len } = edge;
    if (len < 3.6) continue;
    const panel = (lo, hi, y, height, depth, out) => edge.box(lo, hi, y, height, depth, out);
    const breaksArcade = (lo, hi, y) => {
      if (!b.arcadeSpan || edge.nz > -0.95 || y >= opening) return false;
      const xs = [edge.at(lo, y).x, edge.at(hi, y).x];
      return Math.max(...xs) > b.arcadeSpan[0] && Math.min(...xs) < b.arcadeSpan[1];
    };
    if (b.entry && edge.nz > 0.95 && b.arcadeSpan) {
      // The student guide shows terracotta wall panels on both sides of
      // the pale open gallery, with light horizontal floor bands.
      const x0 = edge.at(0, 0).x;
      const direction = (edge.at(len, 0).x - x0) / len;
      const limits = b.arcadeSpan.map(x => (x - x0) / direction).sort((a, c) => a - c);
      for (const [lo, hi] of [[0.1, limits[0]], [limits[1], len - 0.1]]) {
        if (hi > lo) aFrontWalls.push(panel(lo, hi, (h + b.passageHeight) / 2, h - b.passageHeight, 0.04, 0.025));
      }
      // This elevation has paired windows and a projecting stair tower.
      continue;
    }
    const baseY = b.arcadeSpan ? step : 0;
    ribbons.push(panel(0.16, len - 0.16, h - 0.05, 0.54, 0.48, 0.08));
    if (!b.entry) ribbons.push(panel(0.08, len - 0.08, h + 0.43, 0.38, 0.24, -0.16));
    if (len < 7.3) {
      // Orange stair/service returns between the longer, pale teaching wings.
      orange.push(panel(0.1, len - 0.1, (h + baseY + 0.3) / 2, h - baseY - 0.3, 0.17, 0.04));
      continue;
    }
    // The clock-tower photo shows stacked pale balconies with white piers.
    // Keep the walking footprint intact: these galleries are visual details.
    if (courtyardOwner && edge.courtyard && len > 24) {
      const lo = 0.6, hi = len - 0.6;
      const bays = Math.ceil((hi - lo) / 5.1);
      for (let i = 0; i <= bays; i++) {
        const x = lo + i * (hi - lo) / bays;
        piers.push(panel(x - 0.18, x + 0.18, h / 2, h, 0.4, 1.28));
      }
      slabs.push(panel(lo - 0.19, hi + 0.19, h + 0.04, 0.3, 1.78, 0.81));
      for (let floor = 1; floor < floors; floor++) {
        const y = floor * step;
        slabs.push(panel(lo, hi, y, 0.3, 1.64, 0.74));
        rails.push(panel(lo, hi, y + 0.37, 0.46, 0.12, 1.48),
          panel(lo, hi, y + 1.05, 0.08, 0.11, 1.49));
        for (let x = lo + 0.39; x < hi; x += 0.98) {
          rails.push(panel(x - 0.028, x + 0.028, y + 0.8, 0.52, 0.07, 1.49));
        }
      }
    }
    const end = Math.min(3.2, len * 0.16);
    orange.push(panel(0.09, end, (h + baseY + 0.4) / 2, h - baseY - 0.4, 0.17, 0.04),
      panel(len - end, len - 0.09, (h + baseY + 0.4) / 2, h - baseY - 0.4, 0.17, 0.04));
    const cols = Math.max(1, Math.round((len - 2 * end) / 3.75));
    const bay = (len - 2 * end) / cols;
    for (let floor = b.arcadeSpan ? 1 : 0; floor < floors; floor++) {
      const sill = floor * step + 0.94, windowH = step * 0.49, center = sill + windowH / 2;
      if (!breaksArcade(end, len - end, center)) ribbons.push(panel(end, len - end, sill - 0.13, 0.3, 0.38, 0.08));
      for (let c = 0; c < cols; c++) {
        const start = end + c * bay + 0.29, finish = end + (c + 1) * bay - 0.29;
        if (breaksArcade(start, finish, center)) continue;
        const middle = (start + finish) / 2;
        glazing.push(panel(start, finish, center, windowH, 0.11, 0.05));
        mullions.push(panel(middle - 0.045, middle + 0.045, center, windowH, 0.14, 0.1));
        if (!b.entry) {
          frames.strip(edge, start, finish, center + 0.44, 0.084, 0.175);
          for (const pos of [start, finish]) frames.strip(edge, pos - 0.045, pos + 0.045, center, windowH, 0.13);
        }
      }
    }
  }
  add('a-entry-terracotta-facade', aFrontWalls, M.orange);
  add('teaching-gallery-slabs', slabs, M.white, true);
  add('teaching-gallery-piers', piers, M.white, true);
  add('teaching-gallery-rails', rails, M.fin);
  add('teaching-floor-bands', ribbons, M.white, false);
  add('teaching-orange-returns', orange, M.orange, false);
  add('teaching-window-bays', glazing, M.glassDark, false);
  add('teaching-window-mullions', mullions, M.stone, false);
  frames.finish(add, 'teaching-window-frames', M.fin);
  const bars = [], roofSupports = [];
  for (const [x1, y1, x2, y2] of b.roofFrames || []) {
    const width = x2 - x1, depth = y1 - y2, cy = (y1 + y2) / 2;
    for (const x of [x1 + 0.3, x2 - 0.3]) {
      bars.push(boxAt(x, cy, 0.24, depth - 0.34, h + 1.37, 0.28));
      for (const y of [y1 - 0.38, y2 + 0.38]) roofSupports.push(boxAt(x, y, 0.35, 0.35, h + 0.22, 1.22));
    }
    const count = Math.ceil(depth / 2.07);
    for (let i = 0; i <= count; i++) {
      bars.push(boxAt((x1 + x2) / 2, y1 - 0.28 - (depth - 0.56) * i / count, width - 0.3, 0.26, h + 1.51, 0.26));
    }
  }
  add('teaching-roof-frames', bars.concat(roofSupports), M.orangeDeep, true);
  if (b.entry) group.userData.sign = addAEntry(add, b, M);
  return group;
}
