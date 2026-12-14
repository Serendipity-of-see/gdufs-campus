import * as THREE from 'three';
import { boxAt, extrudePoly } from '../core/geo.js';
import { pointInPolygon } from '../core/spatial.js';
import { createGeometryBatch, facadeEdges, facadeStrips } from './buildingParts.js';
import { addLakeStair, addStairFlight } from './circulation.js';
import { buildOffice } from './office.js';

const ART = new Set(['osm-1389970391', 'amap-94-0', 'amap-94-1']);
const OFFICE = new Set(['osm-307437432', 'osm-307437431', 'amap-190-0', 'amap-190-4']);
const LAKESIDE = new Set(['amap-113-0', 'amap-136-0']);
const REPORT = new Set(['osm-651642991', 'amap-106-0']);
const SERVICE = new Set(['osm-313039029', 'amap-192-0']);

// Low, jointed strips on the long flat roof runs. Keep every corner inside
// the mapped roof, especially where a bar meets a notch or an inner court.
function residenceRoof(b, edges, curb, cap) {
  const inside = p => pointInPolygon(p.x, -p.z, b.poly) &&
    !b.holes?.some(hole => pointInPolygon(p.x, -p.z, hole));
  for (const e of edges) {
    if (e.courtyard || e.len < 30 || Math.abs(e.nz) < 0.9) continue;
    const count = Math.round(e.len / 8);
    const pitch = (e.len - 4) / count;
    for (let i = 0; i < count; i++) {
      const a = 2 + i * pitch, z = a + pitch - 0.12;
      if (![a, (a + z) / 2, z].every(u => [-1.2, -4.15].every(v => inside(e.at(u, 0, v))))) continue;
      curb.push(e.box(a, z, b.height + 0.4, 0.22, 2.95, -2.675));
      cap.push(e.box(a + 0.13, z - 0.13, b.height + 0.51, 0.055, 2.68, -2.675));
    }
  }
}

function shell(g, b, M, { prefix, wall, roof, h = b.height, roofThickness = 0.3, sillBands = false, orangeEnds = false, width = 3.7, balcony = false, lakeWindows = false, wallPoly = b.poly, wallHeight = h, skipFacade = () => false }) {
  const add = createGeometryBatch(g), options = { holes: b.holes };
  add(`${prefix}-masonry`, [extrudePoly(wallPoly, 0, wallHeight, options)], wall, true);
  add(`${prefix}-roof`, [extrudePoly(b.poly, h - 0.08, h + roofThickness, options)], roof, true);
  const glass = [], bands = [], trim = [], rail = [], supports = [];
  const frames = facadeStrips(), panes = facadeStrips(), panels = [], copings = [];
  const step = h / (b.floors || 4);
  const edges = facadeEdges(b);
  const signedFace = balcony && edges.filter(e => !e.courtyard && e.nz > 0.9 && e.len > 24)
    .sort((a, b) => b.len - a.len)[0];
  for (const e of edges) {
    if (e.len < 4.3 || skipFacade(e)) continue;
    const pad = orangeEnds ? Math.min(2.65, e.len * 0.16) : 0.48;
    const bays = Math.max(1, Math.round((e.len - pad * 2) / width));
    const w = (e.len - 2 * pad) / bays;
    const gallery = balcony && e.len > 14 && Math.abs(e.nz) > 0.69;
    const street = gallery && !e.courtyard;
    const lakeBay = lakeWindows && e.len > 6;
    bands.push(e.box(0.12, e.len - 0.12, h + 0.04, 0.3, lakeBay ? 1.15 : 0.52, lakeBay ? 0.36 : 0.09));
    if (balcony || lakeWindows) {
      // An inset parapet, including the perimeter of each open court.
      const y = h + roofThickness;
      copings.push(e.box(0.14, e.len - 0.14, y + 0.21, 0.44, 0.24, -0.16));
      bands.push(e.box(0.08, e.len - 0.08, y + 0.46, 0.08, 0.35, -0.16));
    }
    if (orangeEnds && e.len > 9) {
      for (const a of [0.15, e.len - pad]) trim.push(e.box(a, a + pad - 0.13, h * 0.5, h - 0.5, 0.28, 0.11));
    }
    for (let f = 0; f < (b.floors || 4); f++) {
      const y = (f + 0.52) * step;
      if (sillBands) bands.push(e.box(pad, e.len - pad, y - step * 0.3, 0.25, 0.43, 0.1));
      const topLight = lakeBay && f === b.floors - 1;
      const windowH = step * (topLight ? 0.64 : lakeBay ? 0.4 : street && f ? 0.6 : 0.47);
      const margin = topLight ? 0.04 : lakeBay ? 0.53 : 0.22;
      if (lakeBay) {
        bands.push(e.box(pad, e.len - pad, y - windowH / 2, 0.12, 0.37, 0.15));
        if (topLight) bands.push(e.box(pad, e.len - pad, y + windowH / 2, 0.13, 0.54, 0.22));
      }
      for (let i = 0; i < bays; i++) {
        const a = pad + i * w + margin, z = pad + (i + 1) * w - margin;
        if (balcony || lakeWindows) {
          panes.strip(e, a, z, y, windowH, 0.145);
          const divisions = topLight ? 5 : lakeBay ? 3 : 2;
          for (let j = 1; j < divisions; j++) {
            const mid = a + (z - a) * j / divisions;
            frames.strip(e, mid - 0.043, mid + 0.043, y, windowH, 0.159);
          }
          frames.strip(e, a, z, y + windowH * 0.22, 0.072, 0.16);
        } else glass.push(e.box(a, z, y, windowH, 0.11, 0.09));
      }
      if (gallery && f > 0) {
        const base = f * step + 0.31;
        rail.push(e.box(pad, e.len - pad, base, 0.32, 1.32, 0.65));
        for (const height of [0.29, 0.56, 0.91]) rail.push(e.box(pad, e.len - pad, base + height, 0.06, 0.09, 1.23));
        for (let i = 0; i <= bays; i++) {
          const at = pad + i * w;
          rail.push(e.box(at - 0.04, at + 0.04, base + 0.51, 0.98, 0.09, 1.23));
        }
        if (f === 1 && street) {
          for (let i = 0; i <= bays; i += 2) {
            const at = pad + i * w;
            supports.push(e.box(at - 0.21, at + 0.21, (h - step) / 2 + step, h - step, 0.44, 1.14));
          }
          supports.push(e.box(0, e.len, h + 0.08, 0.28, 1.99, 0.96));
          // Repeated solid service bays interrupt the white balcony frames.
          for (let i = 1; i < bays - 1; i += 4) {
            const cx = pad + (i + 0.5) * w, half = w * 0.39;
            const screen = i % 8 === 1 ? trim : panels;
            screen.push(e.box(cx - half, cx + half, (h + step) / 2, h - step, 0.32, 1.25));
            const hasSign = e === signedFace && i === 1;
            if (hasSign) {
              const cy = h - step;
              const text = b.name.replace('（教工公寓）', '');
              g.userData.sign = { text, color: '#fff9e7', width: 2 * half - 0.1, height: 0.91,
                position: e.at(cx, cy, 1.45).toArray(), angle: Math.atan2(e.nx, e.nz) };
            }
            for (let story = 1; story < b.floors; story++) {
              if (hasSign && story >= b.floors - 2) continue;
              const cy = (story + 0.57) * step;
              for (const side of [-1, 1]) {
                const center = cx + side * half * 0.51;
                panes.strip(e, center - 0.38, center + 0.38, cy, 0.74, 1.425);
                for (const dy of [-0.18, 0, 0.18]) {
                  frames.strip(e, center - 0.33, center + 0.33, cy + dy, 0.072, 1.44);
                }
              }
            }
          }
        }
      }
    }
  }
  if (balcony) residenceRoof(b, edges, copings, panels);
  if (balcony || lakeWindows) panes.finish(add, `${prefix}-windows`, M.glassDark);
  else add(`${prefix}-windows`, glass, M.glassDark);
  add(`${prefix}-eaves`, bands, M.white);
  add(`${prefix}-terracotta`, trim, M.orange);
  add(`${prefix}-balconies`, rail, M.white);
  add(`${prefix}-gallery-frames`, supports, M.white, true);
  add(`${prefix}-service-panels`, panels, M.roofGrey, true);
  add(`${prefix}-parapets`, copings, M.cream, true);
  frames.finish(add, `${prefix}-window-bars`, M.fin);
  return add;
}

function buildArts(b, M, trace) {
  const g = new THREE.Group();
  g.name = `arts-${b.id}`;
  const isMain = b.id === 'osm-1389970391';
  const isEntry = b.id === 'amap-94-0';
  const h = isMain ? b.height : isEntry ? 3.8 : b.height - 3.4;
  const add = shell(g, b, M, { prefix: 'arts', wall: isMain ? M.cream : M.stone, roof: M.stone,
    h, sillBands: isMain, width: 4.8, orangeEnds: isMain });
  if (isMain) {
    const ribs = [], screens = [], frame = [];
    const exposed = facadeEdges(b).filter(e => !e.courtyard && e.len > 22 && e.nx > 0.53);
    for (const e of exposed) {
      const start = 2.5, end = e.len - 2.5;
      screens.push(e.box(start, end, h * 0.56, h * 0.64, 0.16, 0.25));
      for (let x = start; x <= end; x += 1.23) ribs.push(e.box(x - 0.09, x + 0.09, h * 0.56, h * 0.67, 0.45, 0.43));
      for (const y of [h * 0.24, h * 0.49, h * 0.7, h * 0.89]) frame.push(e.box(start, end, y, 0.18, 0.29, 0.35));
    }
    add('arts-tall-glazing', screens, M.glassDark);
    add('arts-white-sunshades', ribs.concat(frame), M.white, true);
    const entry = exposed[0];
    if (entry) {
      const end = entry.len - 1.35;
      const sign = entry.at(end, h * 0.52, 0.49);
      g.userData.sign = { text: '艺术楼', width: 1.38, height: 3.9, vertical: true,
        color: '#eccc83', position: sign.toArray(), angle: Math.atan2(entry.nx, entry.nz) };
      add('arts-terracotta-sign-pier', [entry.box(end - 1.1, end + 1.1, h / 2 + 0.38, h + 0.75, 0.48, 0.22)], M.orangeDeep, true);
    }
    const curved = trace([[1569, 747], [1590, 745], [1597, 779], [1603, 801],
      [1617, 823], [1599, 833], [1588, 814], [1579, 791]]);
    add('arts-curved-roof-band', [extrudePoly(curved, h + 0.19, h + 1.22)], M.roofGrey, true);
  }
  if (isEntry) {
    const approach = [[1523, 902], [1618, 831]];
    // The longer run follows the striped approach visible along the plaza side.
    const a = trace(approach);
    const [ax, az] = a[0], [bx, bz] = a[1];
    const angle = Math.atan2(bz - az, bx - ax), nx = Math.sin(angle), ny = -Math.cos(angle);
    const stair = [], span = Math.hypot(bx - ax, bz - az) * 0.75;
    for (let i = 0; i < 9; i++) {
      const out = 1.1 + i * 0.49;
      stair.push(boxAt((ax + bx) / 2 + nx * out, (az + bz) / 2 + ny * out, span,
        0.56, 0, 3.2 - i * 0.34, -THREE.MathUtils.radToDeg(angle)));
    }
    add('arts-terraces', stair, M.stone, true);
  }
  return g;
}

// Lab photo: recessed passages separate orange masses under one pale roofline.
// Keep the roof and courts in their mapped positions; only inset the wall plane.
function labFrontage(b, edge) {
  const recesses = [[0.008, 0.064], [0.19, 0.251], [0.386, 0.454],
    [0.59, 0.66], [0.791, 0.877], [0.938, 0.987]].map(pair => pair.map(t => t * edge.len));
  const depth = 3.15;
  const start = edge.at(0, 0);
  const trace = (along, out) => {
    const p = edge.at(along, 0, out);
    return [p.x, -p.z];
  };
  const wallPoly = b.poly.flatMap(point => point[0] === start.x && point[1] === -start.z
    ? [point, ...recesses.flatMap(([a, z]) => [trace(a, 0), trace(a, -depth), trace(z, -depth), trace(z, 0)])]
    : [point]);
  const blocks = [];
  let end = 0;
  for (const [a, z] of recesses) {
    if (a - end > 5) blocks.push([end, a]);
    end = z;
  }
  return { depth, recesses, wallPoly, blocks };
}

function addLabElevation(add, e, front, h, M) {
  const paving = [], glass = [], frames = [], clerestory = [], sills = [], recessedGlass = [];
  const step = h / 5;
  for (const [a, z] of front.blocks) {
    const n = Math.max(1, Math.round((z - a - 2.5) / 5.2));
    const pitch = (z - a - 2.5) / n;
    for (let i = 0; i < n; i++) {
      const x = a + 1.25 + i * pitch, w = pitch * 0.72;
      for (let f = 0; f < 4; f++) {
        const y = (f + 0.57) * step;
        glass.push(e.box(x, x + w, y, 1.4, 0.085, 0.062));
        for (const t of [0.02, 0.34, 0.67, 0.98]) {
          frames.push(e.box(x + w * t - 0.036, x + w * t + 0.036, y, 1.52, 0.13, 0.11));
        }
        sills.push(e.box(x - 0.07, x + w + 0.07, y - 0.71, 0.12, 0.24, 0.12));
      }
    }
    clerestory.push(e.box(a + 0.62, z - 0.62, h - 1.49, 2.44, 0.10, 0.08));
    for (let x = a + 0.66; x < z - 0.63; x += 0.88) {
      frames.push(e.box(x - 0.033, x + 0.033, h - 1.49, 2.48, 0.15, 0.11));
    }
    for (const y of [h - 0.31, h - 1.14, h - 2.04, h - 2.68]) {
      frames.push(e.box(a + 0.59, z - 0.59, y, 0.065, 0.15, 0.11));
    }
  }
  for (const [lo, hi] of front.recesses) {
    paving.push(e.box(lo, hi, 0.12, 0.22, front.depth + 0.9, (0.9 - front.depth) / 2));
    for (let i = 0; i < 5; i++) {
      recessedGlass.push(e.box(lo + 0.6, hi - 0.6, (i + 0.55) * step, 2.54, 0.12, -front.depth + 0.1));
    }
  }
  add('lab-gallery-paving', paving, M.stone);
  add('lab-window-glass', glass, M.glassDark);
  add('lab-gallery-setback-glass', recessedGlass, M.glassDark);
  add('lab-clerestory', clerestory, M.glassDark);
  add('lab-window-frames', frames, M.cream);
  add('lab-window-sills', sills, M.cream);
  add('lab-continuous-eave', [e.box(0, e.len, h + 0.18, 0.57, 1.0, 0.34)], M.white, true);
}

function buildLakeside(b, M) {
  const g = new THREE.Group();
  g.name = `lakeside-${b.id}`;
  const facade = facadeEdges(b).filter(e => e.len >= 16 && !e.courtyard);
  const isLab = b.id === 'amap-113-0';
  const isLabFront = e => isLab && e.len > 150 && e.nx < -0.52 && !e.courtyard;
  const labEdge = facade.find(isLabFront);
  const front = labEdge ? labFrontage(b, labEdge) : null;
  const add = shell(g, b, M, { prefix: 'lakeside', wall: M.orange, roof: M.stone,
    lakeWindows: true, width: 4.8, wallPoly: front?.wallPoly ?? b.poly, skipFacade: isLabFront });
  if (front) addLabElevation(add, labEdge, front, b.height, M);
  const slab = [], columns = [], pergola = [], galleryBase = [], galleryRails = [];
  const towardLake = isLab ? -1 : 1;
  const galleryEdges = facade.filter(e => e.nx * towardLake > 0.52);
  // The long northeast shore is photographed from the opposite bridge. Its
  // open stair sits toward the northwest end; the smaller wing uses the same detail.
  const stairEdge = b.id === 'amap-113-0'
    ? galleryEdges.find(e => e.len > 150) : galleryEdges.find(e => e.nz > 0.6 && e.nx > 0.7);
  const stairCenter = stairEdge ? stairEdge.len * (b.id === 'amap-113-0' ? 0.83 : 0.5) : 0;
  for (const e of galleryEdges) {
    if (e === labEdge) {
      const floors = [3.8, 7.8, 11.8, 15.8];
      for (const [lo, hi] of front.recesses) {
        const stairsHere = lo < stairCenter && stairCenter < hi;
        for (const [a, z] of [[lo + 0.65, lo + 1.16], [hi - 1.16, hi - 0.65]]) {
          columns.push(e.box(a, z, b.height / 2, b.height, 0.56, 0.87));
        }
        for (const y of floors) {
          const runs = stairsHere && y < 14
            ? [[lo, stairCenter - 4], [stairCenter + 4.55, hi]] : [[lo, hi]];
          for (const [a, z] of runs) {
            if (z <= a) continue;
            slab.push(e.box(a, z, y, 0.31, 4.35, -0.97));
            galleryRails.push(e.box(a, z, y + 1.06, 0.065, 0.065, 1.1));
            for (let x = a + 0.25; x < z; x += 1.2) {
              galleryRails.push(e.box(x - 0.032, x + 0.032, y + 0.58, 0.92, 0.06, 1.1));
            }
          }
        }
      }
      galleryBase.push(e.box(0.5, e.len - 0.5, 0.19, 0.38, 0.8, 0.19));
      continue;
    }
    // Both shores use the same cream bands, white columns and rail profiles.
    const bays = Math.ceil(e.len / 5.5), w = (e.len - 1.4) / bays;
    galleryBase.push(e.box(0.5, e.len - 0.5, 0.09, 0.18, 2.45, 1.03));
    for (const y of [3.8, 7.8, 11.8, 15.8, b.height + 0.36]) {
      const runs = e === stairEdge && y < 14
        ? [[0.5, stairCenter - 4.0], [stairCenter + 4.55, e.len - 0.5]] : [[0.5, e.len - 0.5]];
      for (const [lo, hi] of runs) {
        slab.push(e.box(lo, hi, y, 0.31, 2.38, 0.99));
        if (y > b.height) continue;
        galleryRails.push(e.box(lo, hi, y + 1.05, 0.065, 0.065, 2.09));
        const count = Math.ceil((hi - lo) / 1.32);
        for (let j = 0; j <= count; j++) {
          const at = lo + j * (hi - lo) / count;
          galleryRails.push(e.box(at - 0.028, at + 0.028, y + 0.57, 0.89, 0.058, 2.09));
        }
      }
    }
    for (let i = 0; i <= bays; i++) {
      const x = 0.7 + i * w;
      if (e === stairEdge && Math.abs(x - stairCenter) < 4.55) continue;
      columns.push(e.box(x - 0.24, x + 0.24, b.height / 2 + 0.28, b.height, 0.46, 1.43));
    }
  }
  // Roof frames are placed along long exterior wings, away from courtyard holes.
  for (const e of facade.filter(e => e !== labEdge).sort((a, b) => b.len - a.len).slice(0, 3)) {
    const mid = e.len / 2, span = Math.min(10.8, e.len * 0.52);
    for (const out of [-0.75, -4.2]) {
      for (const x of [mid - span / 2, mid + span / 2]) {
        pergola.push(e.box(x - 0.22, x + 0.22, b.height + 1.4, 2.52, 0.45, out));
      }
      pergola.push(e.box(mid - span / 2 - 0.19, mid + span / 2 + 0.19, b.height + 2.65, 0.38, 0.48, out));
    }
    for (let i = 0; i <= 4; i++) {
      const x = mid - span / 2 + i * span / 4;
      pergola.push(e.box(x - 0.18, x + 0.18, b.height + 2.65, 0.32, 3.9, -2.45));
    }
  }
  if (stairEdge) addLakeStair(add, stairEdge, stairCenter, b.height, M);
  add('lakeside-gallery-base', galleryBase, M.stone);
  add('lakeside-gallery-rails', galleryRails, M.fin);
  add('lakeside-gallery-slabs', slab, M.white);
  add('lakeside-colonnades', columns, M.white);
  add('lakeside-pergolas', pergola, M.orangeDeep, true);
  return g;
}

function buildStudentCenter(b, M) {
  const g = new THREE.Group();
  g.name = 'student-activity-center';
  const add = shell(g, b, M, { prefix: 'student-center', wall: M.cream, roof: M.stone, width: 4.5 });
  // Student guide photograph shows a perforated white screen above the
  // supermarket storefront. Position is aligned to the long north facade.
  const marketFront = facadeEdges(b).find(edge => edge.nz < -0.95 && edge.len > 50);
  if (marketFront) {
    const width = marketFront.len - 4, bottom = 4.5, height = 11.4;
    const screen = new THREE.Shape().moveTo(0, 0).lineTo(width, 0)
      .lineTo(width, height).lineTo(0, height).closePath();
    for (let y = 0.65; y < height - 0.4; y += 1.12) {
      for (let x = 0.7; x < width - 0.4; x += 1.12) {
        const hole = new THREE.Path();
        hole.absarc(x, y, 0.24, 0, Math.PI * 2, true);
        screen.holes.push(hole);
      }
    }
    const origin = marketFront.at(marketFront.len - 2, bottom, 0.44);
    const angle = Math.atan2(marketFront.nx, marketFront.nz);
    const screenMesh = new THREE.Mesh(new THREE.ShapeGeometry(screen, 6), M.white);
    screenMesh.name = 'student-center-perforated-screen';
    screenMesh.position.copy(origin);
    screenMesh.rotation.y = angle;
    g.add(screenMesh);
    const shop = [], dividers = [];
    const shopY = 2.2;
    shop.push(marketFront.box(3, marketFront.len - 3, shopY, 3.4, 0.12, 0.23));
    for (let x = 3; x < marketFront.len - 3; x += 3.2)
      dividers.push(marketFront.box(x, x + 0.12, shopY, 3.5, 0.2, 0.33));
    for (const y of [4.5, 8.3, 12.1, 15.9])
      dividers.push(marketFront.box(1.9, marketFront.len - 1.9, y, 0.22, 0.3, 0.48));
    add('student-center-supermarket-glazing', shop, M.glassDark);
    add('student-center-screen-frames', dividers, M.cream);
  }
  const e = facadeEdges(b).filter(e => e.nx < -0.4 && e.nz > 0.45).sort((a, b) => b.len - a.len)[0];
  if (!e) return g;
  const s = e.len * 0.64, red = new THREE.MeshStandardMaterial({ color: 0xa8342e, roughness: 0.76 });
  const parts = { treads: [], rails: [] };
  add('student-center-red-stair-tower', [e.box(s - 2.7, s + 2.7, 9.2, 18.4, 2.8, 1.12)], red, true);
  const towerWindows = [], towerFrames = [];
  for (const y of [4.2, 8.15, 12.1]) {
    for (const x of [s - 1.12, s + 0.45]) {
      towerWindows.push(e.box(x, x + 0.68, y, 2.8, 0.12, 2.59));
      towerFrames.push(e.box(x - 0.08, x, y, 2.97, 0.18, 2.65),
        e.box(x + 0.68, x + 0.76, y, 2.97, 0.18, 2.65));
    }
    towerFrames.push(e.box(s - 1.2, s + 1.21, y + 1.46, 0.15, 0.18, 2.65),
      e.box(s - 1.2, s + 1.21, y - 1.46, 0.15, 0.18, 2.65));
  }
  add('student-center-tower-windows', towerWindows, M.glassDark);
  add('student-center-tower-window-frames', towerFrames, red);
  const glass = [], concrete = [], fins = [];
  for (const [lo, hi] of [[2.8, s - 2.7], [s + 2.7, e.len - 1.5]]) {
    glass.push(e.box(lo, hi, 11.3, 5.9, 0.16, 3.48));
    for (const y of [8.03, 14.59]) concrete.push(e.box(lo - 0.17, hi + 0.17, y, 0.62, 3.83, 1.7));
    for (let x = lo + 0.25; x < hi; x += 1.14) fins.push(e.box(x - 0.04, x + 0.04, 11.3, 6.05, 0.16, 3.58));
  }
  const left = s - 3.9, right = s + 4.3;
  for (let i = 0; i < 4; i++) {
    const direction = i % 2 === 0;
    const a = e.at(direction ? left : right, 0.3 + i * 1.83, direction ? 5.85 : 3.82);
    const z = e.at(direction ? right : left, 0.3 + (i + 1) * 1.83, direction ? 5.85 : 3.82);
    addStairFlight(parts, a, z, 1.82, 11);
    const x = direction ? right : left;
    concrete.push(e.box(x - 0.72, x + 0.72, z.y - 0.12, 0.24, 4.04, 4.83));
  }
  add('student-center-glass-bays', glass, M.glassDark);
  add('student-center-white-frames', concrete.concat(fins), M.white, true);
  add('student-center-stair-treads', parts.treads, M.stone);
  add('student-center-stair-rails', parts.rails, M.white);
  const sign = e.at(s, 6.5, 2.56);
  g.userData.sign = { text: '学生活动中心', width: 4.75, height: 1.02, color: '#fff2dd', position: sign.toArray(), angle: Math.atan2(e.nx, e.nz) };
  return g;
}

const DINING = new Map([
  ['osm-313039048', { name: '文采园', type: 'terracotta', distance: 56, bearing: 0.14 }],
  ['osm-313039061', { name: '博雅园', type: 'stairs', distance: 80, bearing: 0.3 }],
  ['osm-313039057', { name: '风采园', type: 'gallery', distance: 48, bearing: -0.12, polar: 1.33 }],
]);

export function diningView(b) {
  const spec = DINING.get(b?.id);
  if (!spec) return null;
  const e = facadeEdges(b)[0];
  const target = e.at(e.len * 0.51, spec.type === 'gallery' ? 6.4 : 4.6).toArray();
  return { target, distance: spec.distance, polar: spec.polar ?? 1.13, angle: Math.atan2(e.nx, e.nz) + spec.bearing };
}

function buildDiningHall(b, M) {
  const g = new THREE.Group();
  g.name = `dining-${b.id}`;
  const spec = DINING.get(b.id);
  const e = facadeEdges(b)[0];
  const mid = e.len * 0.5;
  const diningWall = spec.type === 'gallery' ? M.sandstone : M.cream;
  const add = shell(g, b, M, { prefix: 'dining', wall: diningWall, roof: M.stone,
    width: 4.6, wallPoly: b.groundPoly || b.poly, wallHeight: b.arcadeHeight ?? b.height, skipFacade: face => face.len === e.len && face.nx === e.nx && face.nz === e.nz });
  const trim = [], glazing = [], frames = [], forecourt = [];
  const lo = 1.25, hi = e.len - 1.25;
  const box = (...args) => e.box(...args);
  let nameY = 8.5, nameOut = 0.24;
  const glassRow = (a, z, y, h, out, pitch = 2.6) => {
    const count = Math.max(1, Math.round((z - a) / pitch));
    const span = (z - a) / count;
    for (let i = 0; i < count; i++) {
      const x = a + i * span;
      glazing.push(box(x + 0.09, x + span - 0.09, y, h, 0.13, out));
      frames.push(box(x, x + 0.08, y, h + 0.09, 0.16, out + 0.07));
    }
  };
  for (let i = 0; i < 3; i++) {
    forecourt.push(box(mid - 9.3, mid + 9.3, 0.07 + i * 0.14, 0.14, 3.22 - i * 0.86, 1.33 - i * 0.40));
  }
  if (spec.type === 'terracotta') {
    // Roadside photo: tall orange fascia with the name over the upper windows,
    // white canopy and a recessed-looking, shaded strip of glazed doors below.
    add('wencai-terracotta-name-wall', [box(0, e.len, 7.45, 5.08, 0.32, 0.12)], M.orange, true);
    for (const side of facadeEdges(b).filter(face => face.len > 10)) {
      if (side.len === e.len && side.nx === e.nx && side.nz === e.nz) continue;
      add('wencai-terracotta-coping', [side.box(0, side.len, 9.55, 0.83, 0.26, 0.12)], M.orange, true);
    }
    glassRow(lo, hi, 6.75, 1.23, 0.34, 4.5);
    glassRow(lo, hi, 2.5, 3.6, 0.29);
    trim.push(box(0, e.len, 4.67, 0.41, 2.55, 1.01));
    for (let x = 1.2; x < hi; x += 5.4) trim.push(box(x - 0.17, x + 0.17, 2.45, 4.65, 0.39, 1.72));
    nameOut = 0.31;
  } else if (spec.type === 'stairs') {
    // The photograph shows the flight along the facade above the storefronts.
    const parts = { treads: [], rails: [] };
    const start = mid - 17, landing = mid - 3.2, top = mid + 10.0;
    const guide = [[start, 0.35], [landing - 1.05, 2.43], [landing + 1.05, 2.43], [top, 4.77]];
    for (const [i, j] of [[0, 1], [2, 3]]) {
      addStairFlight(parts, e.at(guide[i][0], guide[i][1], 3.1), e.at(guide[j][0], guide[j][1], 3.1), 2.7, 14);
    }
    trim.push(box(landing - 1.08, landing + 1.08, 2.33, 0.25, 2.78, 3.1),
      box(top - 0.06, top + 4.25, 4.65, 0.25, 4.68, 2.05));
    for (const out of [1.87, 4.34]) parts.rails.push(box(landing - 1.17, landing + 1.17, 3.32, 0.071, 0.085, out));
    for (const x of [landing, top]) trim.push(box(x - 0.22, x + 0.22, 4.37, 8.65, 0.49, 1.55));
    add('boya-outdoor-stair-treads', parts.treads, M.stone, true);
    add('boya-outdoor-stair-rails', parts.rails, M.white);
    glassRow(lo, hi, 2.14, 2.7, 0.13, 3.1);
    glassRow(lo, hi, 6.62, 2.9, 0.13, 2.35);
    trim.push(box(lo, hi, 4.69, 0.38, 1.16, 0.41));
    nameY = 9.1;
  } else {
    // The student guide shows an upper ribbon window above two recessed levels.
    // The fascia and the name sit along the second-floor balcony edge.
    add('fengcai-upper-volume', [extrudePoly(b.poly, b.arcadeHeight, b.height, { cap: false, capBottom: true })], diningWall, true);
    add('fengcai-entry-paving', [extrudePoly(b.forecourt, 0, 0.055)], M.footpath);
    const slab = box(2.7, e.len - 3.1, 4.12, 0.34, 3.22, -1.6);
    add('fengcai-gallery-deck', [slab], M.stone, true);
    add('fengcai-arcade-columns', b.groundColumns.map(ring => extrudePoly(ring, 1.05, b.arcadeHeight)), M.white, true);
    add('fengcai-column-bases', b.groundColumns.map(ring => extrudePoly(ring, 0, 1.05)), M.stone);
    glassRow(2.72, e.len - 3.12, 2.15, 3.15, -3.1);
    glassRow(2.72, e.len - 3.12, 6.26, 2.96, -3.1);
    glassRow(lo, hi, 10.65, 3.33, 0.22, 2.12);
    add('fengcai-stone-end-pier', [box(e.len - 1.2, e.len, 7.06, 14.12, 0.78, 0.12)], M.stone, true);
    trim.push(box(lo, hi, 8.62, 0.47, 0.83, 0.24), box(lo, hi, 12.60, 0.51, 0.85, 0.25));
    const rails = [];
    for (const y of [4.48, 4.83, 5.18, 13.48, 13.82]) rails.push(box(lo, hi, y, 0.075, 0.09, -0.34));
    for (let x = lo; x <= hi; x += 2.14) {
      for (const y of [4.74, 13.59]) rails.push(box(x, x + 0.075, y, 1.05, 0.09, -0.34));
    }
    add('fengcai-gallery-and-roof-rails', rails, M.fin);
    add('fengcai-name-fascia', [box(mid - 5.8, mid + 5.8, 4.85, 1.55, 0.26, -0.1)], diningWall, true);
    add('fengcai-roof-equipment', [0.27, 0.62, 0.81].map(f =>
      box(e.len * f - 0.95, e.len * f + 0.95, b.height + 0.64, 0.74, 1.9, -10)), M.stone);
    nameY = 4.85;
    nameOut = 0.06;
  }
  add('dining-entry-canopy', trim, M.white, true);
  add('dining-entry-glazing', glazing, M.glassDark);
  add('dining-window-mullions', frames, M.white);
  add('dining-entry-steps', forecourt, M.stone);
  g.userData.sign = { text: spec.name, width: 5.75, height: 1.22, color: '#243b3b',
    position: e.at(mid, nameY, nameOut).toArray(), angle: Math.atan2(e.nx, e.nz) };
  return g;
}

function buildClinic(b, M) {
  const g = new THREE.Group();
  g.name = 'outpatient-clinic';
  const add = shell(g, b, M, { prefix: 'clinic', wall: M.cream, roof: M.roofGrey, width: 3.65 });
  const e = facadeEdges(b).filter(e => e.nz > 0.6).sort((a, c) => c.len - a.len)[0];
  if (!e) return g;
  const fins = [];
  for (let x = 2.1; x < e.len - 1.2; x += 2.43) fins.push(e.box(x - 0.14, x + 0.14, 6.65, 9.4, 0.77, 0.36));
  add('clinic-white-fins', fins, M.white, true);
  add('clinic-red-end', [e.box(0.18, 1.82, 6.34, 12.68, 0.62, 0.24)], M.orangeDeep, true);
  add('clinic-eave', [e.box(1.82, e.len - 0.26, 11.61, 0.53, 0.88, 0.43)], M.white);
  g.userData.sign = { text: '门诊部', width: 5.65, height: 1.05, color: '#a23936', position: e.at(e.len * 0.58, 11.55, 0.89).toArray(), angle: Math.atan2(e.nx, e.nz) };
  return g;
}

function buildExchangeCenter(b, M) {
  const g = new THREE.Group();
  g.name = 'academic-exchange-center';
  const add = shell(g, b, M, { prefix: 'exchange', wall: M.cream, roof: M.roofGrey, width: 3.65, sillBands: true });
  add('exchange-roof-wings', b.roofWings.map(({ poly, holes, rise }) =>
    extrudePoly(poly, b.height + 0.2, b.height + rise, { holes })), M.roofDark, true);
  return g;
}

export function buildCampusBlock(b, M, trace) {
  if (b.id === 'amap-235-0' && b.roofWings) return buildExchangeCenter(b, M);
  if (DINING.has(b.id)) return buildDiningHall(b, M);
  if (b.id === 'osm-313039046') return buildClinic(b, M);
  if (b.id === 'osm-313039010') return buildStudentCenter(b, M);
  if (ART.has(b.id)) return buildArts(b, M, trace);
  if (OFFICE.has(b.id)) return buildOffice(b, M, trace);
  if (LAKESIDE.has(b.id)) return buildLakeside(b, M);
  const g = new THREE.Group();
  if (REPORT.has(b.id)) {
    g.name = `report-${b.id}`;
    const main = b.id === 'osm-651642991';
    const add = createGeometryBatch(g);
    const edges = facadeEdges(b);
    if (!main) {
      add('report-low-annex', [extrudePoly(b.poly, 0, b.height - 0.32)], M.cream, true);
      add('report-annex-roof', [extrudePoly(b.poly, b.height - 0.32, b.height)], M.stone);
      return g;
    }
    add('report-terracotta-volume', [extrudePoly(b.poly, 1.48, b.height)], M.orangeDeep, true);
    add('report-stone-base', [extrudePoly(b.poly, 0, 1.48)], M.stone, true);
    add('report-main-roof', [extrudePoly(b.poly, b.height - 0.06, b.height + 0.26)], M.stone, true);
    add('report-raised-roof-bays', (b.roofBays || [])
      .map(poly => extrudePoly(poly, b.height + 0.24, b.height + 1.36)), M.roofGrey, true);
    add('report-light-eaves', edges.map(edge => edge.box(0, edge.len, b.height - 0.04, 0.38, 0.48, 0.08)), M.cream);
    return g;
  }
  if (SERVICE.has(b.id)) {
    g.name = `service-${b.id}`;
    shell(g, b, M, { prefix: 'service', wall: M.cream, roof: M.roofGrey,
      h: b.id === 'amap-192-0' ? 4.6 : b.height, width: 3.65, sillBands: true, orangeEnds: true });
    return g;
  }
  if (b.kind === 'dorm') {
    g.name = `residence-${b.id}`;
    shell(g, b, M, { prefix: 'residence', wall: M.cream, roof: M.stone,
      width: 3.35, balcony: true, orangeEnds: true });
    return g;
  }
  return null;
}
