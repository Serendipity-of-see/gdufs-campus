import * as THREE from 'three';
import { boxAt } from '../core/geo.js';
import { signMesh, textPlane } from '../core/text.js';
import { createGeometryBatch } from './buildingParts.js';

const SCHOOL = '广东外语外贸大学';
const ENGLISH = 'GUANGDONG UNIVERSITY OF FOREIGN STUDIES';

export function buildGateLandmark(name, [cx, cy], [tx, ty], [nx, ny], M) {
  const group = new THREE.Group();
  const add = createGeometryBatch(group);
  const deg = THREE.MathUtils.radToDeg;
  const angle = -deg(Math.atan2(ty, tx)), faceDeg = deg(Math.atan2(nx, -ny));
  const box = (s, width, depth, y, h) => boxAt(cx + tx * s, cy + ty * s, width, depth, y, h, angle);
  if (name === '正大门') {
    group.name = 'main-gate-monument';
    const granite = new THREE.MeshStandardMaterial({ color: 0x9c5546, roughness: 0.93 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x70423b, roughness: 0.91 });
    add('main-gate-stone-base', [box(0, 18.65, 1.68, 0.18, 0.66)], dark, true);
    add('main-gate-granite-panels', Array.from(SCHOOL, (_, i) => box((i - 3.5) * 2.27, 2.16, 1.13, 0.84, 1.72)), granite, true);
    group.userData.labels = Array.from(SCHOOL, (text, i) => ({ text, s: (i - 3.5) * 2.27, h: 1.73, offset: 0.571, w: 1.95, height: 1.48 }));
    group.userData.labels.push({ text: ENGLISH, s: 0, h: 0.54, offset: 0.85, w: 17.4, height: 0.5, english: true });
  } else if (name === '校名石门') {
    group.name = 'name-stone-monument';
    const stone = new THREE.MeshStandardMaterial({ color: 0xcf9a62, roughness: 0.98 });
    const shape = new THREE.Shape();
    const profile = [[-3.77, 0.8], [-4.28, 2.0], [-4.07, 3.19], [-3.36, 3.66],
      [-1.81, 3.53], [-0.6, 3.83], [1.78, 3.6], [3.56, 3.11], [4.04, 2.54], [3.67, 1.33], [2.66, 0.82]];
    shape.moveTo(...profile[0]);
    for (const p of profile.slice(1)) shape.lineTo(...p);
    shape.closePath();
    const rock = new THREE.ExtrudeGeometry(shape, { depth: 0.84, bevelSize: 0.17, bevelThickness: 0.17, bevelSegments: 2, steps: 1 });
    rock.translate(0, 0, -0.42).rotateY(THREE.MathUtils.degToRad(faceDeg)).translate(cx, 0, -cy);
    add('name-stone-ground', [box(0, 11.1, 3.7, 0.0, 0.25), box(0, 8.25, 2.13, 0.25, 0.54)], M.stone, true);
    add('name-stone-rock', [rock], stone, true);
    group.userData.labels = [{ text: SCHOOL, s: 0, h: 2.25, offset: 0.61, w: 7.15, height: 1.01, stone: true }];
  }
  group.userData.addSigns = () => {
    for (const l of group.userData.labels || []) {
      const texture = textPlane(l.text, { color: l.stone ? '#a52e21' : '#f5e6d4',
        w: l.english ? 1024 : l.stone ? 1024 : 256, h: l.english ? 60 : l.stone ? 180 : 192,
        font: l.english ? 'bold 35px Arial' : l.stone ? 'bold 112px KaiTi' : 'bold 132px KaiTi, Microsoft YaHei' });
      const sign = signMesh(texture, l.w, l.height, cx + tx * l.s + nx * l.offset, l.h,
        -(cy + ty * l.s + ny * l.offset), faceDeg);
      group.add(sign);
    }
  };
  return group;
}
