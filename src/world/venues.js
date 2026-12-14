import * as THREE from 'three';
import { extrudePoly } from '../core/geo.js';
import { createGeometryBatch, facadeEdges, surface } from './buildingParts.js';

export const GYM_ID = 'osm-1389756844';
export const HISTORIC_STAND_ID = 'osm-1389756836';

export function buildGym(b, M) {
  const g = new THREE.Group();
  g.name = 'gym';
  const add = createGeometryBatch(g);
  const h = b.height, [cx, cy] = b.center;
  const rx = Math.max(...b.poly.map(([x]) => Math.abs(x - cx)));
  const ry = Math.max(...b.poly.map(([, y]) => Math.abs(y - cy)));
  const roofY = (x, y) => h + 7.7 * Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2)) *
    Math.max(0, 1 - ((x - cx) / (rx * 1.07)) ** 2);
  add('gym-plinth', [extrudePoly(b.poly, 0, 3.25)], M.stone, true);
  add('gym-glazed-drum', [extrudePoly(b.poly, 3.25, h + 0.15)], M.glassDark, true);
  const mullions = [], belts = [];
  for (const e of facadeEdges(b)) {
    for (const y of [3.32, 6.55, 9.8, h + 0.03]) belts.push(e.box(0, e.len, y, 0.29, 0.34, 0.03));
    mullions.push(e.box(0, 0.095, 8.05, 9.5, 0.16, 0.05));
  }
  add('gym-glazing-grid', mullions, M.stone);
  add('gym-ring-beams', belts, M.cream);
  const skin = new THREE.MeshStandardMaterial({ color: 0xaeb9b5, roughness: 0.57, metalness: 0.18, side: THREE.DoubleSide });
  const rim = new THREE.MeshStandardMaterial({ color: 0xe4ded1, roughness: 0.7, side: THREE.DoubleSide });
  const n = b.poly.length;
  add('gym-shell', [surface(n, 12, (u, r) => {
    const [x, y] = b.poly[Math.round(u * n) % n];
    const xx = cx + (x - cx) * r, yy = cy + (y - cy) * r;
    // The curtainwall reaches the rim; blend the shell height down at its perimeter.
    const yRoof = h + 0.24 + (roofY(xx, yy) - h) * (1 - r ** 12);
    return [xx, yRoof, -yy];
  })], skin, true);
  add('gym-eastern-and-western-canopy', [surface(28, 4, (u, v) => {
    const x = cx + (u - 0.5) * (rx * 2 + 25);
    const y = cy + 3.3 - u * 3.8 + (v - 0.5) * (2.2 + Math.sin(Math.PI * u) * 3);
    return [x, h + 2.25 + 5.95 * Math.sin(Math.PI * u) ** 1.25 - (v - 0.5) ** 2, -y];
  })], rim, true);

  const light = new THREE.MeshStandardMaterial({ color: 0xeaf1eb, roughness: 0.66, side: THREE.DoubleSide });
  const skylights = [];
  for (let k = 0; k < 5; k++) {
    for (const side of [-1, 1]) {
      const x0 = cx - 29 + 7.6 * k, far = (k === 2 ? 0.78 : 0.69) * ry;
      skylights.push(surface(2, 10, (u, v) => {
        const y = cy + side * (4.3 + v * (far - 4.3));
        const x = x0 + 3.8 * u + 0.11 * (y - cy);
        const r = Math.hypot((x - cx) / rx, (y - cy) / ry);
        return [x, h + 0.73 + (roofY(x, y) - h) * (1 - r ** 12), -y];
      }));
    }
  }
  add('gym-skylights', skylights, light);
  return g;
}

export function buildStandApron(b, M) {
  const g = new THREE.Group();
  g.name = 'grandstand-field-apron';
  // Adjacent historic OSM way is a shallow field-side apron, not a 7 m
  // building. Its polygon is retained for comparison and for picking.
  createGeometryBatch(g)('grandstand-apron-deck', [extrudePoly(b.poly, 0, 0.205)], M.stone);
  return g;
}

export function buildAuditorium(b, M, trace) {
  const g = new THREE.Group();
  g.name = 'auditorium';
  const add = createGeometryBatch(g);
  const h = b.height;
  // Satellite shows a high silver main volume, with low independent wings.
  const main = trace([[1248, 810], [1320, 755], [1392, 847], [1319, 903]]);
  add('auditorium-low-wings', [extrudePoly(b.poly, 0, h * 0.52)], M.cream, true);
  add('auditorium-low-roof', [extrudePoly(b.poly, h * 0.52, h * 0.52 + 0.28)], M.stone);
  add('auditorium-main-volume', [extrudePoly(main, 0, h)], M.orangeDeep, true);
  const [a, c, d, e] = main;
  const roofPoint = (u, v, extra = 0) => {
    const x0 = THREE.MathUtils.lerp(a[0], c[0], u), x1 = THREE.MathUtils.lerp(e[0], d[0], u);
    const y0 = THREE.MathUtils.lerp(a[1], c[1], u), y1 = THREE.MathUtils.lerp(e[1], d[1], u);
    return [THREE.MathUtils.lerp(x0, x1, v), h + 0.22 + 4.25 * Math.sin(Math.PI * u) + extra,
      -THREE.MathUtils.lerp(y0, y1, v)];
  };
  const metal = new THREE.MeshStandardMaterial({ color: 0xd1d7d2, roughness: 0.52, metalness: 0.2, side: THREE.DoubleSide });
  add('auditorium-silver-roof', [surface(22, 12, roofPoint)], metal, true);
  // Close the high roof at either end; the only open portion is the entry canopy.
  const endCaps = [0, 1].map(end => surface(22, 1, (u, v) => {
    const [x, y, z] = roofPoint(u, end);
    return [x, THREE.MathUtils.lerp(h, y, v), z];
  }));
  add('auditorium-roof-ends', endCaps, metal);

  // Plaza-facing elevation: a deep pale canopy and white colonnade frame
  // the glass lobby, with taller orange fins and glazed strips at both ends.
  const [entry, staff] = facadeEdges(b).filter(edge => edge.len > 30 && edge.nx > 0.55 && edge.nz > 0.7)
    .sort((first, next) => next.len - first.len);
  if (!entry || !staff) return g;
  const mid = entry.len / 2, half = 15.2, canopyY = 10.8;
  const columns = [], steps = [], sideWalls = [], sideGlass = [], frames = [], lobby = [];
  const box = (...args) => entry.box(...args);
  for (let i = 0; i < 6; i++) {
    const x = mid - half + i * half * 2 / 5;
    columns.push(box(x - 0.27, x + 0.27, 5.61, 10.12, 0.58, 4.1));
    columns.push(box(x - 0.22, x + 0.22, canopyY - 0.33, 0.29, 5.06, 1.84));
  }
  columns.push(box(mid - half - 0.7, mid + half + 0.7, canopyY, 0.52, 5.55, 1.87));
  for (const x of [mid - half - 1.4, mid + half + 1.4]) {
    const outer = x + Math.sign(x - mid) * 0.94;
    sideWalls.push(box(x - 0.73, x + 0.73, 6.55, 13.1, 7.5, 1.05));
    sideGlass.push(box(outer - 0.25, outer + 0.25, 6.52, 11.16, 0.20, 4.82));
    for (let y = 1.15; y < 12; y += 2.05) frames.push(box(outer - 0.29, outer + 0.29, y, 0.11, 0.23, 4.96));
  }
  lobby.push(box(mid - half, mid + half, 5.61, 10.06, 0.22, 0.19));
  for (let i = 0; i <= 15; i++) {
    const x = mid - half + i * half * 2 / 15;
    frames.push(box(x - 0.052, x + 0.052, 5.61, 10.08, 0.25, 0.29));
  }
  for (const y of [0.6, 2.95, 5.24, 7.7, 10.6]) {
    frames.push(box(mid - half, mid + half, y, y === 5.24 ? 0.49 : 0.18, 0.26, 0.29));
  }
  // The upper landing meets the lobby; risers progress outward toward the plaza.
  for (let i = 0; i < 5; i++) {
    const depth = 6.1 - i * 0.78;
    steps.push(box(mid - half + 0.5, mid + half - 0.5, 0.065 + i * 0.13, 0.13, depth, depth / 2));
  }
  add('auditorium-portico', columns, M.white, true);
  add('auditorium-entry-steps', steps, M.stone);
  add('auditorium-terracotta-fins', sideWalls, M.orange, true);
  add('auditorium-lobby-glass', lobby.concat(sideGlass), M.glassDark);
  add('auditorium-lobby-mullions', frames, M.cream);

  const staffWindows = [], staffFrames = [], staffBrick = [];
  const staffH = h * 0.52;
  staffBrick.push(staff.box(0, staff.len, staffH / 2, staffH, 0.24, 0.13));
  for (let x = 1.3; x < staff.len - 3; x += 5.25) {
    staffWindows.push(staff.box(x, x + 3.28, staffH / 2, staffH - 0.66, 0.12, 0.32));
    staffFrames.push(staff.box(x + 1.58, x + 1.7, staffH / 2, staffH - 0.61, 0.2, 0.42),
      staff.box(x, x + 3.28, staffH / 2, 0.19, 0.21, 0.42));
  }
  add('auditorium-staff-wing-brick', staffBrick, M.orange, true);
  add('auditorium-staff-wing-glazing', staffWindows, M.glassDark);
  add('auditorium-staff-wing-frames', staffFrames, M.cream);
  g.userData.sign = { text: '凤鸣会堂', width: 9, height: 1.13, color: '#1b3439',
    position: entry.at(mid, 9.05, 0.46).toArray(), angle: Math.atan2(entry.nx, entry.nz) };
  return g;
}
