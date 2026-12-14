import * as THREE from 'three';
import { extrudePoly, merge } from '../core/geo.js';

// The historic aerial image and the university's 体育场 photo establish the
// curved canopy and open structure. Use the mapped outline, not the pitch's.
export const GRANDSTAND_ID = 'amap-32-0';

function sectionAt(poly, north) {
  const hits = [];
  for (let i = 0; i < poly.length; i++) {
    const [x, y] = poly[i], [nx, ny] = poly[(i + 1) % poly.length];
    if ((y > north) === (ny > north)) continue;
    hits.push(x + (nx - x) * (north - y) / (ny - y));
  }
  return [Math.min(...hits), Math.max(...hits)];
}

export function buildGrandstand(b, M) {
  const group = new THREE.Group();
  group.name = 'grandstand';
  const add = (name, parts, mat) => {
    const mesh = new THREE.Mesh(merge(parts), mat);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  const south = Math.min(...b.poly.map(p => p[1]));
  const north = Math.max(...b.poly.map(p => p[1]));
  const span = north - south;
  const at = (t, f, y) => {
    const n = south + Math.max(0.00001, Math.min(0.99999, t)) * span;
    const [west, east] = sectionAt(b.poly, n);
    return new THREE.Vector3(west + (east - west) * f, y, -n);
  };
  const frame = [], braces = [], ribs = [];
  const beam = (a, b, width) => {
    const diff = b.clone().sub(a);
    const center = a.clone().lerp(b, 0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.clone().normalize());
    const transform = new THREE.Matrix4().compose(center, q, new THREE.Vector3(1, 1, 1));
    return new THREE.BoxGeometry(width, diff.length(), width).applyMatrix4(transform);
  };
  const roofHeight = (t, f) => 12.25 + 2.1 * Math.sin(Math.PI * t) - 2.3 * (f - 0.37) ** 2;
  const p = [], indices = [];
  const samples = 42, strips = 8;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    for (let j = 0; j <= strips; j++) {
      const f = j / strips;
      p.push(...at(t, f, roofHeight(t, f)).toArray());
      if (i < samples && j < strips) {
        const a = i * (strips + 1) + j, c = a + strips + 1;
        indices.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
  }
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  roof.setIndex(indices);
  roof.computeVertexNormals();
  const metal = new THREE.MeshStandardMaterial({ color: 0xb7c3c3, roughness: 0.55, metalness: 0.23, side: THREE.DoubleSide });
  add('grandstand-canopy', [roof], metal);

  for (let i = 0; i <= 36; i++) {
    const t = 0.04 + 0.92 * i / 36;
    for (let j = 0; j < strips; j++) {
      const f = j / strips, g = (j + 1) / strips;
      ribs.push(beam(at(t, f, roofHeight(t, f) + 0.04), at(t, g, roofHeight(t, g) + 0.04), 0.105));
    }
  }
  for (let i = 0; i <= 14; i++) {
    const t = 0.055 + 0.89 * i / 14;
    for (const f of [0.14, 0.83]) frame.push(beam(at(t, f, 0.25), at(t, f, roofHeight(t, f) - 0.7), 0.47));
    frame.push(beam(at(t, 0.07, roofHeight(t, 0.07) - 0.74), at(t, 0.93, roofHeight(t, 0.93) - 0.74), 0.24));
    if (i < 14) {
      const next = t + 0.89 / 14, mid = (t + next) / 2;
      for (const f of [0.05, 0.95]) {
        const chord = s => at(s, f, roofHeight(s, f) - 0.95);
        braces.push(beam(chord(t), chord(next), 0.19),
          beam(chord(t), at(mid, f, roofHeight(mid, f) - 0.09), 0.13),
          beam(at(mid, f, roofHeight(mid, f) - 0.09), chord(next), 0.13));
      }
    }
  }
  add('grandstand-roof-seams', ribs, M.roofGrey);
  add('grandstand-columns', frame, M.cream);
  add('grandstand-trusses', braces, M.stone);

  const seats = [], risers = [];
  for (let block = 0; block < 5; block++) {
    const start = 0.075 + block * 0.17;
    const bounds = (f) => Array.from({ length: 10 }, (_, i) => {
      const p = at(start + i * 0.151 / 9, f, 0);
      return [p.x, -p.z];
    });
    for (let row = 0; row < 8; row++) {
      const outer = 0.86 - row * 0.085, h = 0.95 + row * 0.62;
      risers.push(extrudePoly([...bounds(outer), ...bounds(outer - 0.085).reverse()], 0.4, h));
      seats.push(extrudePoly([...bounds(outer - 0.027), ...bounds(outer - 0.066).reverse()], h, h + 0.19));
    }
  }
  add('grandstand-terraces', risers, M.stone);
  add('grandstand-seat-rows', seats, new THREE.MeshStandardMaterial({ color: 0x557685, roughness: 0.87 }));
  return group;
}
