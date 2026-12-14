import * as THREE from 'three';
import { extrudePoly, merge, ribbon } from '../core/geo.js';

// Traced from the cached orthorectified map in local east/north metres.
// Building footprints and roads are left untouched.
export const PLAZA_POLY = [
  [-1.72, 84.60], [43.88, 114.82], [60.37, 108.22], [73.55, 117.56],
  [75.75, 142.84], [96.63, 153.82], [116.96, 132.95], [130.14, 115.36],
  [140.58, 113.17], [216.95, 151.08], [224.65, 143.39], [169.15, 102.73],
  [167.50, 86.24], [158.71, 77.45], [172.45, 63.72], [151.57, 42.29],
  [135.64, 38.99], [118.61, 34.60], [92.78, 20.86], [65.86, 3.28],
  [52.12, 22.51], [20.81, 52.73],
];
const BANDS = [
  [[102.12, 151.63], [102.12, 26.91]], [[69.16, 94.49], [69.16, 9.32]],
  [[55.97, 15.37], [151.57, 96.68]], [[74.1, 110.97], [135.64, 38.99]],
  [[151.57, 84.6], [151.57, 44]],
];
const TOP = 0.181;

// Scanline intersections in the paving frame. Pair intersections so the
// parallel joints stop at the edge even where the outline is concave.
function pavingJoints(angle, spacing, phase) {
  const u = [Math.cos(angle), Math.sin(angle)], v = [-u[1], u[0]];
  const ring = PLAZA_POLY.map(([x, y]) => [x * u[0] + y * u[1], x * v[0] + y * v[1]]);
  const sides = ring.map(p => p[1]);
  const min = Math.min(...sides), max = Math.max(...sides);
  const joints = [];
  for (let t = Math.ceil((min - phase) / spacing) * spacing + phase; t < max; t += spacing) {
    const cuts = [];
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
      if ((ay > t) === (by > t)) continue;
      cuts.push(ax + (bx - ax) * (t - ay) / (by - ay));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const a = cuts[i] + 1.35, b = cuts[i + 1] - 1.35;
      if (a >= b) continue;
      const xy = s => [s * u[0] + t * v[0], s * u[1] + t * v[1]];
      joints.push(ribbon([xy(a), xy(b)], 1.25, TOP + 0.007));
    }
  }
  return joints;
}

function arcPoints([cx, cy], radius, from, to, segments = 42) {
  return Array.from({ length: segments + 1 }, (_, i) => {
    const a = from + (to - from) * i / segments;
    return [cx + radius * Math.cos(a), cy + radius * Math.sin(a)];
  });
}

export function buildPlaza(M) {
  const group = new THREE.Group();
  group.name = 'plaza';
  const add = (name, geometry, mat) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  const brick = new THREE.MeshStandardMaterial({ color: 0xb47e68, roughness: 0.96 });
  const joint = new THREE.MeshStandardMaterial({ color: 0xcbaf9c, roughness: 0.96 });
  const rose = new THREE.MeshStandardMaterial({ color: 0xd4a08a, roughness: 0.96 });
  add('plaza-paving', extrudePoly(PLAZA_POLY, 0, TOP), brick);
  const theta = Math.atan2(0.62, 0.79);
  // Coincident joints use separate heights where the two directions cross.
  const across = pavingJoints(theta + Math.PI / 2, 19.4, 6).map(g => g.translate(0, 0.004, 0));
  add('plaza-grid', merge([...pavingJoints(theta, 19.4, 10), ...across]), joint);
  add('plaza-bands', merge(BANDS.map((pts, i) => ribbon(pts, 3.5, TOP + 0.017 + i * 0.002))), rose);
  add('plaza-inlays', merge([
    ribbon(arcPoints([67.51, 108.22], 14.2, 3.65, 6.12, 24), 3.3, TOP + 0.033),
    new THREE.RingGeometry(10.25, 13.5, 48).rotateX(-Math.PI / 2).translate(151.57, TOP + 0.033, -96.13),
  ]), rose);

  // The circular lakeside landing is in the bank outline on the satellite.
  // Shallow concentric steps evoke the terraced edge visible in the aerial photo.
  const terrace = [153.8, 19.5];
  const tiers = Array.from({ length: 5 }, (_, i) => {
    const radius = 13.25 - i * 0.93;
    const arc = arcPoints(terrace, radius, Math.PI, 3 * Math.PI);
    return extrudePoly(arc.slice(0, -1), 0.13 + i * 0.16, 0.29 + i * 0.16);
  });
  add('plaza-lake-terrace', merge(tiers), M.stone);
  return group;
}
