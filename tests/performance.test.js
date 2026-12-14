import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { polygonScanline, scanlineContains } from '../src/core/scanline.js';
import { groundRings } from '../src/core/spatial.js';
import * as THREE from 'three';
import { createShadowFocus } from '../src/core/scene.js';
import { createLabels } from '../src/ui/labels.js';
import { createPathRenderer } from '../src/nav/pathRenderer.js';

function originalContains(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

test('scanline collision sampling matches the original polygon rule at edges, recesses and courtyards', () => {
  const data = JSON.parse(readFileSync(new URL('../public/data/campus.json', import.meta.url)));
  const rings = [...data.buildings.flatMap(b => [...groundRings(b), ...(b.holes || []), ...(b.groundColumns || [])]),
    ...data.waters.map(w => w.poly), data.landmarks.sunkenPlaza.poly];
  for (const ring of rings) {
    const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
    const left = Math.min(...xs) - 1, right = Math.max(...xs) + 1;
    const bottom = Math.min(...ys) - 1, top = Math.max(...ys) + 1;
    for (const y of [...ys, ...Array.from({length: 17}, (_, i) => bottom + (top - bottom) * i / 16)]) {
      const row = polygonScanline(ring, y);
      for (const x of [...xs, ...row.flatMap(x => [x - 1e-7, x, x + 1e-7]),
        ...Array.from({length: 25}, (_, i) => left + (right - left) * i / 24)]) {
        assert.equal(scanlineContains(row, x), originalContains(x, y, ring), `sample ${x},${y}`);
      }
    }
  }
});

test('stationary shadow focus reuses the map and moving or zooming refreshes it', () => {
  const sun = new THREE.DirectionalLight(), shadowMap = {needsUpdate: false};
  const update = createShadowFocus(sun, shadowMap);
  update(10, 20, 180);
  assert.equal(shadowMap.needsUpdate, true);
  shadowMap.needsUpdate = false;
  const projection = sun.shadow.camera.projectionMatrix.clone();
  update(10, 20, 180);
  assert.equal(shadowMap.needsUpdate, false);
  assert.ok(projection.equals(sun.shadow.camera.projectionMatrix));
  update(12, 20, 180);
  assert.equal(shadowMap.needsUpdate, true);
  assert.equal(sun.target.position.x, 12);
  shadowMap.needsUpdate = false;
  update(12, 20, 300);
  assert.equal(shadowMap.needsUpdate, true);
  assert.equal(sun.shadow.camera.right, 300);
});

test('labels reuse a stationary layout and respond to camera and visibility changes', () => {
  const previous = globalThis.document;
  let writes = 0;
  globalThis.document = {createElement: () => ({
    style: new Proxy({}, {set(target, key, value) { writes++; target[key] = value; return true; }}),
    offsetWidth: 90, offsetHeight: 24, addEventListener() {}, remove() {},
  })};
  try {
    const camera = new THREE.PerspectiveCamera(55, 1.5, 0.5, 5000);
    camera.position.set(0, 100, 100); camera.lookAt(0, 0, 0);
    const container = {style: {}, clientWidth: 600, clientHeight: 400, appendChild() {}};
    const labels = createLabels(camera, container);
    const label = labels.add({text: '测试地标', pos: [0, 0], priority: 2});
    labels.measure(); labels.update();
    const original = label.el.style.transform;
    assert.ok(original);
    const after = writes;
    for (let i = 0; i < 60; i++) labels.update();
    assert.equal(writes, after, 'static frames perform no label style writes');
    camera.position.x = 20; labels.update();
    assert.notEqual(label.el.style.transform, original, 'camera motion projects without waiting for render');
    labels.setEnabled(false); labels.update(); assert.equal(label.shown, false);
    labels.setEnabled(true); labels.update(); assert.equal(label.shown, true);
    camera.position.set(1000, 100, 100); labels.update(); assert.equal(label.shown, false);
  } finally { globalThis.document = previous; }
});

test('replacing or clearing a navigation route disposes its marker GPU resources', () => {
  const previous = globalThis.document;
  globalThis.document = {createElement: () => ({getContext: () => ({
    fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {},
  })})};
  try {
    const path = createPathRenderer(new THREE.Scene());
    const points = [[0, 0], [15, 20]];
    path.setPath(points, points[0], points[1]);
    let geometryCount = 0, materialCount = 0;
    path.group.traverse(o => {
      if (!o.isMesh || !o.parent.isGroup || o.parent === path.group) return;
      o.geometry.addEventListener('dispose', () => geometryCount++);
      o.material.addEventListener('dispose', () => materialCount++);
      assert.equal(o.castShadow, false, 'animated markers do not invalidate static shadows');
    });
    path.setPath(points, points[0], points[1]);
    assert.equal(geometryCount, 6); assert.equal(materialCount, 6);
    path.clear(); assert.equal(path.group.children.length, 0);
  } finally { globalThis.document = previous; }
});
