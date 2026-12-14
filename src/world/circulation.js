import * as THREE from 'three';
import { boxAt, extrudePoly } from '../core/geo.js';
import { facadeEdges } from './buildingParts.js';

/** A flight is a continuous sloped stringer, with individual horizontal treads and rails. */
export function addStairFlight(parts, a, b, width, count = 10) {
  const direction = new THREE.Vector3().subVectors(b, a);
  const run = Math.hypot(direction.x, direction.z), rise = direction.y;
  const yaw = Math.atan2(-direction.z, direction.x);
  const at = t => new THREE.Vector3().lerpVectors(a, b, t);
  for (let i = 0; i < count; i++) {
    const p = at((i + 0.5) / count);
    parts.treads.push(new THREE.BoxGeometry(run / count + 0.035, 0.17, width).rotateY(yaw).translate(p.x, p.y - 0.08, p.z));
  }
  const span = direction.length();
  const beam = (p, q, height) => {
    const center = p.clone().lerp(q, 0.5);
    return new THREE.BoxGeometry(span, height, height).rotateZ(Math.atan2(rise, run)).rotateY(yaw)
      .translate(center.x, center.y, center.z);
  };
  const dx = -direction.z / run, dz = direction.x / run;
  for (const side of [-1, 1]) {
    const move = (p, y) => p.clone().add(new THREE.Vector3(dx * side * width * 0.45, y, dz * side * width * 0.45));
    parts.treads.push(beam(move(a, -0.25), move(b, -0.25), 0.19));
    parts.rails.push(beam(move(a, 0.91), move(b, 0.91), 0.07));
    for (const t of [0, 1 / 3, 2 / 3, 1]) {
      const p = move(at(t), 0.43);
      parts.rails.push(new THREE.BoxGeometry(0.07, 0.95, 0.07).translate(p.x, p.y, p.z));
    }
  }
}

// Shared by the mesh and the walker. Each strip runs south to north.
export function aEntryFloor(b) {
  const [x, y] = b.entry;
  const north = Math.max(...b.poly.map(p => p[1]));
  const strips = [
    [y + 0.15, y + 1.275, 22.2, 0.175],
    [y + 1.275, y + 2.21, 20.7, 0.33],
    [y + 2.21, y + 3.255, 19.3, 0.48],
    [y + 3.255, y + 6.705, 19.3, 0.64],
    [y + 6.705, north, 8.8, 0.64],
    [north, north + 0.6, 8.8, 0.48],
    [north + 0.6, north + 1.2, 8.8, 0.33],
    [north + 1.2, north + 1.8, 8.8, 0.175],
  ];
  return { x, strips };
}

const galleryLevels = [7.2, 11.08];

export function aGalleryDecks(b) {
  const [left, right] = b.arcadeSpan;
  const front = Math.min(...b.poly.map(p => p[1]));
  return galleryLevels.map(level => boxAt((left + right) / 2, front + 4.14,
    right - left, 3.84, level - 0.17, 0.34));
}

export function addAEntry(add, b, M) {
  const { x, strips } = aEntryFloor(b);
  const strip = facadeEdges(b).find(e => e.nz > 0.9 && e.len > 40);
  if (!strip) return null;
  const top = b.arcadeHeight;
  const z = strip.at(0, 0).z;
  const wall = (w, h, d, dx, yy, zz) => new THREE.BoxGeometry(w, h, d).translate(x + dx, yy, z + zz);
  const frontPiers = b.groundColumns.slice(0, b.portalPierCount);
  const lowPiers = b.groundColumns.slice(b.portalPierCount);
  add('a-entry-arcade-columns', frontPiers.map(p => extrudePoly(p, 0, top)), M.cream, true);
  const front = [], inner = [];
  for (const p of lowPiers) {
    const row = p[0][1] < -z + 1 ? front : inner;
    row.push(extrudePoly(p, 0, b.passageHeight));
  }
  add('a-wing-pilotis', inner, M.cream, true);
  add('a-wing-brick-piers', front, M.orange, true);
  add('a-arcade-paving', [extrudePoly(b.poly, 0, 0.11)], M.footpath);
  const stone = [], frames = [], panes = [], bands = [], brick = [], shades = [];
  const windowBay = (cx, cy, w, h, columns, depth = 0.12) => {
    panes.push(wall(w, h, 0.09, cx, cy, depth));
    for (let i = 0; i <= columns; i++) {
      frames.push(wall(i === 0 || i === columns ? 0.095 : 0.056, h, 0.12,
        cx - w / 2 + i * w / columns, cy, depth + 0.08));
    }
    for (const dy of [-h / 2, h * 0.21, h / 2]) {
      frames.push(wall(w, 0.075, 0.13, cx, cy + dy, depth + 0.09));
    }
    stone.push(wall(w + 0.16, 0.105, 0.34, cx, cy - h / 2, depth + 0.1));
  };
  // Six punched windows over three open bays, as seen from the south plaza.
  add('a-entry-canopy', [wall(28.6, 4.72, 0.42, 0, top + 2.32, 0.22)], M.white, true);
  for (let i = 0; i < 6; i++) windowBay((i - 2.5) * 4.54, 17.76, 1.94, 2.04, 2, 0.5);
  const left = Math.min(strip.at(0, 0).x, strip.at(strip.len, 0).x) - x;
  const right = left + strip.len;
  for (const [lo, hi] of [[left, -14.3], [20.7, right]]) {
    const span = hi - lo, mid = (lo + hi) / 2;
    const count = Math.max(2, Math.round(span / 6.4));
    const pitch = (span - 0.7) / count;
    stone.push(wall(span, 4.77, 0.13, mid, 17.9, 0.12));
    shades.push(wall(span + 0.22, 0.26, 1.54, mid, 19.05, 0.73));
    brick.push(wall(span, 0.19, 0.15, mid, 18.95, 1.51));
    for (let i = 0; i < count; i++) {
      const cx = lo + 0.35 + (i + 0.5) * pitch;
      windowBay(cx, 17.1, pitch - 0.33, 2.55, 5, 0.27);
      const w = pitch * 0.39;
      for (const side of [-1, 1]) {
        const dx = cx + side * (w / 2 + 0.1);
        windowBay(dx, 13.5, w * 0.75, 2.03, 2);
        windowBay(dx, 9.85, w, 2.28, 2);
        windowBay(dx, 5.94, w, 2.46, 2);
        bands.push(wall(w, 1.48, 0.18, dx, 7.95, 0.14));
      }
      frames.push(wall(0.12, 6.46, 0.25, cx, 7.84, 0.21));
      stone.push(wall(2 * w + 0.2, 0.1, 0.23, cx, 7.68, 0.2));
    }
    for (const y of [15.87, 16.2, 16.61]) frames.push(wall(span, 0.056, 0.06, mid, y, 0.89));
    for (let i = 0; i <= count * 5; i++) frames.push(wall(0.05, 1, 0.05, lo + i * span / (count * 5), 16.1, 0.89));
  }
  // The projecting glazed stair bay breaks the parapet on the east side.
  const towerX = 17.5;
  brick.push(wall(6.4, 2.35, 5.7, towerX, 21.15, -1.95));
  for (const side of [-1, 1]) {
    brick.push(wall(0.53, 22.55, 1.54, towerX + side * 2.95, 11.275, 0.64));
  }
  for (let i = 0; i < 5; i++) {
    windowBay(towerX, 2.24 + i * 4, 5.36, 3.82, 4, 1.02);
    stone.push(wall(5.4, 0.17, 0.32, towerX, 2.19 + i * 4, 1.18));
  }
  shades.push(wall(6.65, 0.19, 5.97, towerX, 22.37, -1.85));
  const [, hall] = b.groundPolys;
  const doorX = (hall[0][0] + hall[1][0]) / 2 - x, doorZ = -hall[0][1] - z;
  const hallWidth = hall[1][0] - hall[0][0];
  const glassWidth = hallWidth - 0.32;
  for (const side of [-1, 1]) {
    frames.push(wall(0.065, 0.84, 0.09, doorX + side * 0.16, 1.47, doorZ + 0.28));
  }
  bands.push(wall(glassWidth, 0.15, 0.035, doorX, 1.4, doorZ + 0.23));
  add('a-stair-tower-and-trim', brick, M.orangeDeep, true);
  add('a-facade-glass', panes, M.glassDark);
  add('a-facade-frames', frames, M.fin);
  add('a-facade-sills', stone, M.cream, true);
  add('a-entry-blue-spandrels', bands, M.glass);
  add('a-eave-shades', shades, M.white, true);
  const piers = [], railings = [];
  for (const level of galleryLevels) {
    for (const depth of [-2.32, -5.96]) {
      railings.push(wall(28.55, 0.42, 0.18, 0, level + 0.38, depth));
      for (let i = -10; i <= 10; i++) railings.push(wall(0.065, 0.53, 0.09, i * 1.4, level + 0.83, depth));
      for (const h of [0.8, 1.11]) railings.push(wall(28.55, 0.07, 0.11, 0, level + h, depth));
    }
  }
  for (const side of [-1, 1]) {
    piers.push(wall(1.25, b.height - b.passageHeight, 0.62, side * 14.7, (b.height + b.passageHeight) / 2, 0.28));
  }
  add('a-entry-upper-galleries', aGalleryDecks(b), M.white, true);
  add('a-entry-gallery-railings', railings, M.cream);
  add('a-entry-terracotta-piers', piers, M.orangeDeep, true);
  add('a-entry-setback-glazing', [wall(glassWidth, 2.65, 0.17, doorX, 1.54, doorZ + 0.11)], M.glassDark);
  add('a-entry-mullions', Array.from({length: 7}, (_, i) =>
    wall(0.07, 2.65, 0.19, doorX + (i - 3) * glassWidth / 6, 1.54, doorZ + 0.13)), M.stone);
  add('a-entry-steps', strips.map(([lo, hi, width, height]) =>
    boxAt(x, (lo + hi) / 2, width, hi - lo, 0, height)), M.stone, true);
  add('a-hall-lintel', [wall(hallWidth, 0.94, 0.4, doorX, 3.39, doorZ + 0.2)], M.white);
  return { text: 'A 座 · 学生服务大厅', width: 5.4, height: 0.88, color: '#24455b', font: 'bold 54px Microsoft YaHei, sans-serif', position: [x + doorX, 3.39, z + doorZ + 0.43], angle: 0 };
}

/** Open gallery and external switchback, as visible from the lake. */
export function addLakeStair(add, e, center, h, M) {
  const left = center - 4.2, right = center + 4.2;
  const floor = h / 5;
  const slabs = [], pillars = [], parts = { treads: [], rails: [] };
  for (const s of [left, right]) for (const out of [1.2, 4.2])
    pillars.push(e.box(s - 0.22, s + 0.22, (3 * floor + 0.8) / 2, 3 * floor + 0.8, 0.46, out));
  for (let story = 0; story < 3; story++) {
    const yy = story * floor + 0.33;
    const first = e.at(left + 0.65, yy, 3.42);
    const midNear = e.at(right - 0.82, yy + floor / 2, 3.42);
    const midFar = e.at(right - 0.82, yy + floor / 2, 1.55);
    const last = e.at(left + 0.65, yy + floor, 1.55);
    addStairFlight(parts, first, midNear, 1.55, 12);
    addStairFlight(parts, midFar, last, 1.55, 12);
    slabs.push(e.box(right - 1.06, right + 0.32, yy + floor / 2 - 0.1, 0.23, 3.53, 2.48),
      e.box(left - 0.52, left + 0.91, yy + floor - 0.14, 0.27, 4.66, 2.25));
    parts.rails.push(e.box(right + 0.23, right + 0.32, yy + floor / 2 + 0.84, 0.065, 3.53, 2.48));
  }
  add('lakeside-open-stair-structure', slabs.concat(pillars), M.white, true);
  add('lakeside-open-stair-treads', parts.treads, M.stone, true);
  add('lakeside-open-stair-rails', parts.rails, M.fin);
}
