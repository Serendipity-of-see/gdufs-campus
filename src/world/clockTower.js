import * as THREE from 'three';
import { merge } from '../core/geo.js';

function box(w, h, d, x, y, z, angle = 0) {
  return new THREE.BoxGeometry(w, h, d).rotateZ(angle).translate(x, y, z);
}

export function buildClockTower(M, data) {
  const group = new THREE.Group();
  group.name = 'clockTower';
  const spec = data?.landmarks?.clockTower;
  if (!spec) return group;
  const base = spec.baseHeight ?? 20;
  const top = (spec.height ?? 37) - base;
  group.position.set(spec.pos[0], base, -spec.pos[1]);
  group.rotation.y = spec.angle ?? 0;
  const add = (name, list, mat, cast = true) => {
    const mesh = new THREE.Mesh(merge(list), mat);
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  // The glass stair bay projects just beyond the teaching wing toward the
  // courtyard (+Z); the rear of the tower stays embedded in the host roof.
  const lower = -base + 0.35, head = top - 8.1;
  const front = 6.95, rear = -3.65, mid = (front + rear) / 2;
  add('clock-orange-cheeks', [-1, 1].map(s =>
    box(0.58, top - lower, front - rear, s * 3.8, (top + lower) / 2, mid)), M.orange);
  add('clock-tiled-head', [
    box(7.25, top - head, front - rear - 0.24, 0, (top + head) / 2, mid),
    box(6.9, head - lower, 0.35, 0, (head + lower) / 2, rear + 0.25),
  ], M.cream);
  add('clock-flat-eaves', [
    box(8.75, 0.26, 11.25, 0, top - 1.8, mid),
    box(8.75, 0.25, 11.25, 0, top - 6.55, mid),
    box(7.1, 0.3, 3.1, 0, lower + 0.15, 5.45),
  ], M.stone);

  const mullions = [], stairs = [], landing = [];
  for (let i = 0; i <= 4; i++) {
    mullions.push(box(i === 0 || i === 4 ? 0.15 : 0.09, head - lower, 0.14,
      -3.52 + i * 1.76, (head + lower) / 2, front));
  }
  for (let floor = lower + 0.45; floor + 1.85 < head; floor += 1.85) {
    const dir = Math.round((floor - lower - 0.45) / 1.85) % 2 === 0 ? 1 : -1;
    const rise = 1.85, run = 4.85;
    for (let step = 0; step < 9; step++) {
      stairs.push(box(run / 9 + 0.02, 0.21, 1.2,
        dir * ((step + 0.5) / 9 - 0.5) * run, floor + step * rise / 9, 6.1));
    }
    stairs.push(box(1.04, 0.22, 1.43, -dir * 2.94, floor, 6.06));
    landing.push(box(Math.hypot(run, rise), 0.085, 0.075, 0, floor + rise / 2 + 0.91, 6.59,
      dir * Math.atan2(rise, run)));
    mullions.push(box(7.1, 0.1, 0.13, 0, floor, front));
  }
  add('clock-stair-flights', stairs, M.white, false);
  add('clock-stair-rails', landing, M.roofGrey, false);
  add('clock-glazing-grid', mullions, M.stone, false);
  const glass = new THREE.MeshStandardMaterial({ color: 0x83aeb5, transparent: true,
    opacity: 0.28, roughness: 0.32, depthWrite: false });
  add('clock-glazing', [box(7.01, head - lower, 0.06, 0, (head + lower) / 2, front - 0.05)], glass, false);

  const dial = new THREE.PlaneGeometry(4.45, 4.45);
  const dialMat = new THREE.MeshStandardMaterial({ color: 0xefeadc, roughness: 0.95 });
  const ink = new THREE.MeshBasicMaterial({ color: 0x303e3c });
  const marks = [];
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    marks.push(new THREE.PlaneGeometry(i % 3 === 0 ? 0.27 : 0.17, 0.43)
      .rotateZ(-a).translate(1.64 * Math.sin(a), 1.64 * Math.cos(a), 0.025));
  }
  for (const [len, width, angle] of [[1.35, 0.12, Math.PI / 6], [1.05, 0.25, -Math.PI * 0.41]]) {
    marks.push(new THREE.PlaneGeometry(width, len).translate(0, len / 2 - 0.13, 0)
      .rotateZ(-angle).translate(0, 0, 0.051));
  }
  marks.push(new THREE.CircleGeometry(0.15, 16).translate(0, 0, 0.075));
  const details = merge(marks);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    const face = new THREE.Group();
    face.name = 'clock-face';
    face.position.set(Math.sin(a) * 4.11, top - 4.18, mid + Math.cos(a) * 5.31);
    face.rotation.y = a;
    face.add(new THREE.Mesh(dial, dialMat), new THREE.Mesh(details, ink));
    group.add(face);
  }
  return group;
}
