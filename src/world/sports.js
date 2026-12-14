import * as THREE from 'three';
import { ribbon, merge } from '../core/geo.js';
import { buildBasketball } from './basketball.js';

/** Metric markings aligned with the minimum rectangle of each source footprint. */
export function buildSportsDetails(data, M) {
  const root = new THREE.Group();
  root.name = 'sportsDetails';
  root.add(buildBasketball(data,M));
  const white = [], stripes = [];
  const line = (points, width = 0.17, height = 0.31) => {
    const g = ribbon(points, width, height);
    if (g) white.push(g);
  };
  for (const area of data.leisure) {
    const field = area.field;
    if (!field) continue;
    const { center: c, angle, length: L, width: W } = field;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const p = (x, y) => [c[0] + x * cos - y * sin, c[1] + x * sin + y * cos];
    if (area.kind === 'track') {
      // The raster outline is not a mathematical stadium; inset that actual
      // contour instead of extending procedural lanes beyond its boundary.
      for (let lane = 0; lane < 6; lane++) {
        const inset = 1.2 + lane * 1.1;
        const pts = area.poly.map(([x, y]) => {
          const dx = x - c[0], dy = y - c[1];
          const len = Math.hypot(dx, dy) || 1;
          return [x - dx / len * inset, y - dy / len * inset];
        });
        line([...pts, pts[0]], 0.10, 0.245);
      }
      continue;
    }
    if (area.sport !== 'soccer') continue;
    const halfL = L / 2 - 1.5, halfW = W / 2 - 1.5;
    const rect = (x0, y0, x1, y1) => line([p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1), p(x0, y0)]);
    rect(-halfL, -halfW, halfL, halfW);
    line([p(0, -halfW), p(0, halfW)]);
    for (let i = 0; i < 10; i++) {
      if (i % 2) continue;
      const x0 = -halfL + i * (2 * halfL / 10);
      const g = ribbon([p(x0 + halfL / 10, -halfW), p(x0 + halfL / 10, halfW)], halfL / 5, 0.275);
      if (g) stripes.push(g);
    }
    const circle = (x, y, radius) => {
      const pts = Array.from({ length: 65 }, (_, i) => p(x + Math.cos(i * Math.PI / 32) * radius, y + Math.sin(i * Math.PI / 32) * radius));
      line(pts);
    };
    circle(0, 0, 9.15);
    for (const s of [-1, 1]) {
      rect(s * halfL, -20.16, s * (halfL - 16.5), 20.16);
      rect(s * halfL, -9.16, s * (halfL - 5.5), 9.16);
      circle(s * (halfL - 11), 0, 0.25);
      const goal = new THREE.Group();
      goal.name = `goal-${area.name}-${s}`;
      const bar = (w, h, d, x, y, z) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M.fieldWhite);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        goal.add(mesh);
      };
      for (const z of [-3.66, 3.66]) {
        bar(0.13, 2.44, 0.13, 0, 1.22, z);
        bar(2, 0.1, 0.1, s, 0.1, z);
      }
      bar(0.13, 0.13, 7.45, 0, 2.44, 0);
      const netMat = new THREE.MeshBasicMaterial({ color: 0xe3e8df, wireframe: true, transparent: true, opacity: 0.6 });
      const net = new THREE.Mesh(new THREE.PlaneGeometry(7.32, 2.44, 24, 8), netMat);
      net.rotation.y = Math.PI / 2;
      net.position.set(s * 1.9, 1.22, 0);
      goal.add(net);
      const [gx, gy] = p(s * (halfL + 0.3), 0);
      goal.position.set(gx, 0.28, -gy);
      goal.rotation.y = angle;
      root.add(goal);
    }
  }
  for (const [list, mat] of [[white, M.fieldWhite], [stripes, M.fieldStripe]]) {
    const geometry = merge(list);
    if (geometry) {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.receiveShadow = true;
      root.add(mesh);
    }
  }
  return root;
}
