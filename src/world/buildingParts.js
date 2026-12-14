import * as THREE from 'three';
import { merge, signedAreaXZ, toXZ } from '../core/geo.js';

export function createGeometryBatch(group) {
  return (name, parts, material, castShadow = false) => {
    const geometry = merge(parts);
    if (!geometry) return null;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
}

// Flush window bars only need an outward face. Batch them by building without
// allocating a six-sided BoxGeometry and a separate transform for each bar.
export function facadeStrips() {
  const positions = [], normals = [], indices = [];
  function strip(e, a, b, y, height, out) {
    const p = e.at(a, y, out), q = e.at(b, y, out);
    const low = y - height / 2, high = y + height / 2;
    const i = positions.length / 3;
    positions.push(p.x, low, p.z, q.x, low, q.z, q.x, high, q.z, p.x, high, p.z);
    for (let j = 0; j < 4; j++) normals.push(e.nx, 0, e.nz);
    if ((p.z - q.z) * e.nx + (q.x - p.x) * e.nz > 0) {
      indices.push(i, i+1, i+2, i, i+2, i+3);
    } else {
      indices.push(i, i+2, i+1, i, i+3, i+2);
    }
  }
  function finish(add, name, material) {
    if (!indices.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setIndex(indices);
    add(name, [g], material);
  }
  return { strip, finish };
}

export function facadeEdges(b) {
  return [b.poly, ...(b.holes || [])].flatMap((ring, r) => {
    const points = toXZ(ring);
    const winding = (signedAreaXZ(points) < 0 ? -1 : 1) * (r ? -1 : 1);
    return points.map(([x, z], i) => {
      const [bx, bz] = points[(i + 1) % points.length];
      const len = Math.hypot(bx - x, bz - z);
      if (len < 0.01) return null;
      const dx = (bx - x) / len, dz = (bz - z) / len;
      const nx = dz * winding, nz = -dx * winding, angle = Math.atan2(-dz, dx);
      return { len, nx, nz, courtyard: Boolean(r),
        at(s, y, out = 0) { return new THREE.Vector3(x + dx * s + nx * out, y, z + dz * s + nz * out); },
        box(a, b, y, h, depth, out = 0) {
          const p = this.at((a + b) / 2, y, out);
          return new THREE.BoxGeometry(b - a, h, depth).rotateY(angle).translate(p.x, p.y, p.z);
        },
      };
    }).filter(Boolean);
  });
}

export function surface(columns, rows, sample) {
  const position = [], indices = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= columns; c++) {
      position.push(...sample(c / columns, r / rows));
      if (c < columns && r < rows) {
        const a = r * (columns + 1) + c, b = a + columns + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}
