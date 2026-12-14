import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createNavGraph } from '../src/nav/graph.js';
import { buildClockTower } from '../src/world/clockTower.js';
import { buildPlaza } from '../src/world/plaza.js';
import { createHash } from 'node:crypto';
import { pointInPolygon } from '../src/core/spatial.js';
import { createWalker } from '../src/modes/walk.js';
import { offsetPoly, extrudePoly, centroidOf } from '../src/core/geo.js';
import { buildPlaces, matchesPlace } from '../src/core/places.js';
import { buildSportsDetails } from '../src/world/sports.js';
import { addBuildingSignage, buildBuildings, buildPickProxies } from '../src/world/buildings.js';
import { buildBoundary, computeGateGroups, gateSpec } from '../src/world/boundary.js';
import { buildSunkenPlaza, sunkenBounds, sunkenHeight, sunkenStairs, sunkenPlanters, sunkenPortalPiers } from '../src/world/sunkenPlaza.js';
import { buildGround, buildRoads } from '../src/world/ground.js';
import { buildGateLandmark } from '../src/world/gateLandmark.js';
import { facadeEdges } from '../src/world/buildingParts.js';
import { BRIDGES, buildBridges } from '../src/world/decor.js';
import { courtCollision, courtFenceRuns, courtSupportPads } from '../src/core/courtLayout.js';

const data = JSON.parse(readFileSync(new URL('../public/data/campus.json', import.meta.url)));

test('the detailed library is excluded from generic building extrusion', () => {
  const library = data.buildings.find(b => b.isLib);
  assert.ok(library);
  const M = new Proxy({}, {get: () => new THREE.MeshBasicMaterial()});
  assert.equal(buildBuildings({buildings: [library]}, M).children.length, 0);
});

test('nearest road node searches adjacent cells before returning', () => {
  const nav = createNavGraph({ graph: { nodes: [[10, 20], [40.1, 20]], edges: [[0, 1]] } });
  assert.equal(nav.nearestNode(39.9, 20).index, 1);
});

test('outward polygon offset expands both clockwise and counterclockwise contours', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  for (const poly of [square, [...square].reverse()]) {
    const grown = offsetPoly(poly, 1);
    assert.ok(Math.min(...grown.map(p => p[0])) < 0);
    assert.ok(Math.max(...grown.map(p => p[0])) > 10);
  }
});

test('manual walking cannot enter lake water', () => {
  const listeners = {};
  const previous = globalThis.window;
  globalThis.window = { addEventListener: (event, cb) => { listeners[event] = cb; } };
  try {
    const camera = new THREE.PerspectiveCamera();
    const dom = { addEventListener() {} };
    const walker = createWalker(camera, dom, {
      buildings: [], gates: [], campusPolys: [],
      waters: [{ poly: [[-10, 1], [10, 1], [10, 30], [-10, 30]], area: 580 }],
    });
    walker.setEnabled(true);
    walker.setPosition(0, 0);
    listeners.keydown({ code: 'KeyW' });
    for (let i = 0; i < 20; i++) walker.update(0.05);
    assert.ok(walker.position[1] < 1, `walked into water at ${walker.position}`);
  } finally {
    globalThis.window = previous;
  }
});

test('nearest node respects the maximum snap distance', () => {
  const nav = createNavGraph({ graph: { nodes: [[39, 39]], edges: [] } });
  assert.equal(nav.nearestNode(0, 0, 10), null);
});

test('clock tower uses the data landmark location rather than a separate constant', () => {
  const materials = new Proxy({}, { get: () => new THREE.MeshBasicMaterial() });
  const tower = buildClockTower(materials, { landmarks: { clockTower: { pos: [12, -34], baseHeight: 20 } } });
  assert.deepEqual(tower.position.toArray(), [12, 20, 34]);
});

test('clock tower label and model share one location and a teaching-block attachment', () => {
  const landmark = data.landmarks?.clockTower;
  assert.ok(landmark, 'missing authoritative landmark record');
  assert.deepEqual(data.pois.find(p => p.name === '钟楼').pos, landmark.pos);
  assert.ok(data.buildings.some(b => b.id === landmark.buildingId));
  assert.ok(landmark.baseHeight >= 18);
});

test('football fields have unique destinations and measured rendering dimensions', () => {
  for (const name of ['假草场', '真草场']) {
    const pitch = data.leisure.find(l => l.name === name && l.sport === 'soccer');
    assert.ok(pitch, `${name} missing named playing field`);
    assert.ok(pitch.field.length > 80 && pitch.field.width > 45);
    assert.equal(data.pois.filter(p => p.name === name).length, 1);
  }
  assert.equal(data.pois.some(p => p.name === '足球场'), false);
});

test('building identifiers and assigned names are unique', () => {
  assert.equal(new Set(data.buildings.map(b => b.id)).size, data.buildings.length);
  const names = data.buildings.map(b => b.name).filter(Boolean);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.includes('北苑4栋'));
  assert.ok(names.includes('教学楼A栋'));
});

test('all routable places have routes from the library and the artificial field uses an internal road', () => {
  const nav = createNavGraph(data);
  const places = buildPlaces(data, nav).list;
  const library = places.find(p => p.name === '图书馆');
  for (const place of places.filter(p => !p.viewOnly)) assert.ok(nav.route(library.nav, place.nav), place.name);
  const field = places.find(p => p.name === '假草场');
  assert.ok(nav.route(library.nav, field.nav).length < 400);
});

test('soccer details contain two goals per field and markings', () => {
  const M = new Proxy({}, { get: () => new THREE.MeshBasicMaterial() });
  const group = buildSportsDetails(data, M);
  assert.equal(group.children.filter(g => g.name.startsWith('goal-')).length, 4);
  assert.ok(group.children.some(g => g.isMesh && g.geometry.attributes.position.count > 500));
});

test('routes handle same node, disconnected graph and invalid node indices', () => {
  const nav = createNavGraph({ graph: { nodes: [[0, 0], [5, 0], [1000, 0]], edges: [[0, 1]] } });
  assert.deepEqual(nav.astar(0, 0), [0]);
  assert.deepEqual(nav.astar(0, 1), [0, 1]);
  assert.equal(nav.astar(0, 2), null);
  assert.equal(nav.astar(-1, 0), null);
  assert.equal(nav.route([10000, 0], [0, 0]), null);
});

test('courtyard roofs stay open for either contour winding', () => {
  const outer = [[0, 0], [20, 0], [20, 20], [0, 20]];
  const hole = [[5, 5], [15, 5], [15, 15], [5, 15]];
  for (const ring of [hole, [...hole].reverse()]) {
    const mesh = new THREE.Mesh(extrudePoly(outer, 0, 10, { holes: [ring] }), new THREE.MeshBasicMaterial({side: THREE.DoubleSide}));
    mesh.updateMatrixWorld();
    const ray = new THREE.Raycaster(new THREE.Vector3(10, 30, -10), new THREE.Vector3(0, -1, 0));
    assert.equal(ray.intersectObject(mesh).length, 0);
    ray.ray.origin.set(2, 30, -2);
    assert.ok(ray.intersectObject(mesh).length > 0);
  }
});

test('auto walking stops before obstacles and WASD works after clicking a button', () => {
  const listeners = {}, previous = globalThis.window;
  globalThis.window = { addEventListener: (event, cb) => { listeners[event] = cb; } };
  try {
    const walker = createWalker(new THREE.PerspectiveCamera(), { addEventListener() {} }, {
      buildings: [], gates: [], campusPolys: [],
      waters: [{poly: [[-10, 2], [10, 2], [10, 30], [-10, 30]], area: 560}],
    });
    walker.setEnabled(true);
    walker.setPosition(0, 0);
    let arrived = false, stopped = false;
    walker.followPath([[0, 0], [0, 20]], () => { arrived = true; }, () => { stopped = true; });
    for (let i = 0; i < 80; i++) walker.update(0.05);
    assert.equal(arrived, false);
    assert.equal(stopped, true);
    assert.equal(walker.following, false);
    assert.ok(walker.position[1] < 2);
    walker.setPosition(0, -10);
    listeners.keydown({code: 'KeyW', target: {tagName: 'BUTTON'}});
    walker.update(0.05);
    assert.ok(walker.position[1] > -10);
  } finally { globalThis.window = previous; }
});

function landmarkMaterials() {
  const fallback = new THREE.MeshBasicMaterial();
  return new Proxy({}, { get: () => fallback });
}

test('library source preserved byte-for-byte from the original detailed asset', () => {
  const bytes = readFileSync(new URL('../src/world/library.js', import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),
    '7c0fc3b6609c18c289afdff241cfcefa3569313a3c6c2fa351d051b45c32f579');
});

test('clock tower shows four clock faces and the stair flight is exposed toward the courtyard', () => {
  const tower = buildClockTower(landmarkMaterials(), data);
  const spec = data.landmarks.clockTower;
  const faces = tower.children.filter(o => o.name === 'clock-face');
  assert.equal(faces.length, 4);
  assert.equal(new Set(faces.map(o => o.rotation.y)).size, 4);
  const stairs = tower.getObjectByName('clock-stair-flights');
  assert.ok(stairs);
  tower.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(stairs);
  assert.ok(bounds.min.y < spec.baseHeight && bounds.max.y > spec.baseHeight);
  const host = data.buildings.find(b => b.id === spec.buildingId);
  const front = [spec.pos[0], -bounds.max.z];
  assert.ok(!pointInPolygon(...front, host.poly) || host.holes.some(hole => pointInPolygon(...front, hole)));
});

test('custom grandstand uses its mapped footprint and does not redraw either pitch', () => {
  const stand = data.buildings.find(b => b.id === 'amap-32-0');
  const scene = buildBuildings({ buildings: [stand] }, landmarkMaterials());
  const roof = scene.getObjectByName('grandstand-canopy');
  assert.ok(roof);
  assert.equal(scene.children.length, 1, 'generic building overlaps the grandstand');
  const bounds = new THREE.Box3().setFromObject(roof);
  assert.ok(bounds.max.z - bounds.min.z > 120);
  const pitch = data.leisure.find(l => l.name === '真草场' && l.sport === 'soccer');
  const pos = roof.geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    assert.equal(pointInPolygon(pos.getX(i), -pos.getZ(i), pitch.poly), false);
  }
});

test('plaza paving follows the satellite edge and keeps the grid and lake terrace separate', () => {
  const plaza = buildPlaza(landmarkMaterials(), data);
  const paving = plaza.getObjectByName('plaza-paving');
  const grid = plaza.getObjectByName('plaza-grid');
  const terrace = plaza.getObjectByName('plaza-lake-terrace');
  assert.ok(paving && grid && terrace);
  const bounds = new THREE.Box3().setFromObject(paving);
  assert.ok(bounds.max.x > 190 && bounds.min.z < -145, 'paving ends prematurely');
  const gridBounds = new THREE.Box3().setFromObject(grid);
  assert.ok(bounds.clone().expandByScalar(0.1).containsPoint(new THREE.Vector3(gridBounds.min.x, bounds.max.y, gridBounds.min.z)));
  assert.ok(bounds.clone().expandByScalar(0.1).containsPoint(new THREE.Vector3(gridBounds.max.x, bounds.max.y, gridBounds.max.z)));
});

test('teaching courtyard wings have a flat roof, horizontal bands and open courtyards', () => {
  const host = data.buildings.find(b => b.id === data.landmarks.clockTower.buildingId);
  const scene = buildBuildings({buildings: [host]}, landmarkMaterials());
  const roof = scene.getObjectByName('teaching-flat-roof');
  assert.ok(roof && scene.getObjectByName('teaching-floor-bands'));
  const [x, north] = [109, -217];
  assert.ok(host.holes.some(h => pointInPolygon(x, north, h)));
  scene.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 80, -north), new THREE.Vector3(0, -1, 0));
  assert.equal(ray.intersectObject(roof).length, 0);
  const bounds = new THREE.Box3().setFromObject(roof);
  assert.ok(bounds.max.y <= host.height + 1);
});

function sceneFor(...ids) {
  return buildBuildings({ meta: data.meta, buildings: data.buildings.filter(b => ids.includes(b.id)) }, landmarkMaterials());
}

function hitFromAbove(root, x, north) {
  root.updateMatrixWorld(true);
  return new THREE.Raycaster(new THREE.Vector3(x, 100, -north), new THREE.Vector3(0, -1, 0))
    .intersectObject(root, true)[0];
}

test('gym roof is a raised curved shell with paired skylight banks', () => {
  const gym = sceneFor('osm-1389756844');
  const roof = gym.getObjectByName('gym-shell');
  assert.ok(roof && gym.getObjectByName('gym-skylights'));
  assert.equal(gym.children.length, 1);
  const ridge = hitFromAbove(roof, 7, 478);
  const outer = hitFromAbove(roof, 7, 440);
  assert.ok(ridge && outer && ridge.point.y - outer.point.y > 3);
});

test('auditorium separates the tall hall from the low activity wing', () => {
  const hall = sceneFor('osm-307250997');
  const main = hitFromAbove(hall, 32, 171);
  const wing = hitFromAbove(hall, 5, 130);
  assert.ok(main && wing && main.point.y - wing.point.y > 6);
  assert.ok(hall.getObjectByName('auditorium-portico'));
});

test('the staff activity centre resolves to the southwest wing of Fengming Hall', () => {
  const nav = createNavGraph(data);
  const { list } = buildPlaces(data, nav);
  const hall = list.find(p => matchesPlace(p, '凤鸣会堂') && p.building);
  const staff = list.find(p => p.name === '教工活动中心');
  assert.equal(staff.structureId, hall.building.id);
  assert.ok(pointInPolygon(...staff.pos, hall.building.poly));
  assert.ok(staff.pos[0] < hall.pos[0] && staff.pos[1] < hall.pos[1]);
  const model = sceneFor(hall.building.id);
  const lobby = model.getObjectByName('auditorium-lobby-glass');
  const bounds = new THREE.Box3().setFromObject(lobby);
  assert.ok(bounds.max.y - bounds.min.y > 9);
  assert.ok(nav.route(hall.nav, staff.nav));
});

test('arts approach, administration entry and lakeside complex have distinct silhouettes', () => {
  const scene = sceneFor('osm-1389970391', 'amap-94-0', 'osm-307437432', 'amap-113-0', 'amap-136-0');
  for (const name of ['arts-terraces', 'arts-curved-roof-band', 'administration-arch', 'lakeside-pergolas', 'lakeside-gallery-slabs']) {
    assert.ok(scene.getObjectByName(name), name);
  }
  for (const b of data.buildings.filter(b => ['amap-113-0', 'amap-136-0'].includes(b.id))) {
    const building = scene.getObjectByName(`lakeside-${b.id}`);
    for (const ring of b.holes) {
      const [x, y] = centroidOf(ring);
      assert.ok(pointInPolygon(x, y, ring));
      assert.equal(hitFromAbove(building, x, y), undefined, b.id);
    }
  }
});

test('satellite-based residence treatment retains outline and avoids filling inner roof recesses', () => {
  const dorm = sceneFor('osm-313039013');
  assert.equal(dorm.children.length, 1);
  assert.ok(dorm.getObjectByName('residence-balconies'));
  assert.ok(dorm.getObjectByName('residence-roof'));
  assert.equal(hitFromAbove(dorm, -45, -357), undefined);
});

test('residence signs identify each block and courtyard openings stay clear for picking', () => {
  const dorms = data.buildings.filter(b => b.kind === 'dorm');
  const scene = sceneFor(...dorms.map(b => b.id));
  const picks = buildPickProxies({ buildings: dorms });
  assert.equal(dorms.filter(b => b.holes?.length).length, 13);
  for (const b of dorms) {
    const model = scene.getObjectByName(`residence-${b.id}`);
    assert.equal(model.userData.sign?.text, b.name.replace('（教工公寓）', ''), b.id);
    for (const part of ['window-bars', 'parapets', 'service-panels', 'balconies']) {
      assert.ok(model.getObjectByName(`residence-${part}`), b.id + ' ' + part);
    }
    for (const hole of b.holes || []) {
      const center = centroidOf(hole);
      assert.equal(hitFromAbove(model, ...center), undefined, b.id);
      assert.equal(hitFromAbove(picks, ...center), undefined, b.id);
    }
  }
});

test('single-sided teaching window frames face outwards and skip the open A arcade', () => {
  const wings = data.buildings.filter(b => /^教学楼[A-D]栋$/.test(b.name));
  const lakeside = ['amap-113-0', 'amap-136-0'];
  const scene = sceneFor(...wings.map(b => b.id), ...lakeside);
  assert.equal(wings.length, 4);
  const meshes = lakeside.map(id => scene.getObjectByName('lakeside-' + id).getObjectByName('lakeside-window-bars'));
  for (const b of wings) {
    const frame = scene.getObjectByName('teaching-wing-' + b.id).getObjectByName('teaching-window-frames');
    if (b.entry) assert.equal(frame, undefined);
    else meshes.push(frame);
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), normal = new THREE.Vector3();
  for (const mesh of meshes) {
    const { index, attributes: { position, normal: normals } } = mesh.geometry;
    assert.ok(index.count > 0);
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(position, index.getX(i));
      b.fromBufferAttribute(position, index.getX(i + 1));
      c.fromBufferAttribute(position, index.getX(i + 2));
      normal.fromBufferAttribute(normals, index.getX(i));
      assert.ok(b.sub(a).cross(c.sub(a)).dot(normal) > 0, mesh.parent.name);
    }
  }
});

test('main gate uses a low median monument and keeps both gate points unobstructed', () => {
  const gates = data.gates.filter(g => g.name.startsWith('正大门'));
  const monument = buildGateLandmark('正大门', [252, 172], [0.62, 0.78], [0.78, -0.62], landmarkMaterials());
  assert.ok(monument.getObjectByName('main-gate-granite-panels'));
  assert.ok(new THREE.Box3().setFromObject(monument).max.y < 4);
  for (const {pos} of gates) assert.equal(hitFromAbove(monument, ...pos), undefined);
});

test('production scene can install both entrance monuments and the office name panel', () => {
  const previous = globalThis.document;
  const context = { fillText() {}, strokeText() {}, fillRect() {} };
  globalThis.document = { createElement: tag => {
    assert.equal(tag, 'canvas');
    return { getContext: () => context };
  } };
  try {
    const boundary = buildBoundary(data, landmarkMaterials());
    const gateGroups = computeGateGroups(data);
    for (const [name, model] of [['正大门', 'main-gate-monument'], ['校名石门', 'name-stone-monument']]) {
      const g = gateGroups.find(item => item.name === name);
      const entrance = boundary.getObjectByName(model);
      assert.ok(entrance?.children.some(child => child.material.map instanceof THREE.CanvasTexture));
      for (const {pos} of g.members) {
        assert.ok(Math.hypot(pos[0] - g.center[0], pos[1] - g.center[1]) < gateSpec(g).gap - 0.8);
        assert.equal(hitFromAbove(entrance, ...pos), undefined);
      }
    }
    const office = sceneFor('osm-307437432');
    addBuildingSignage(office);
    assert.ok(office.children[0].children.some(child => child.material.map instanceof THREE.CanvasTexture));
  } finally { globalThis.document = previous; }
});


test('A building has a continuous roof and a walkable arcade between real support columns', () => {
  const building = data.buildings.find(b => b.name === '教学楼A栋');
  assert.ok(!data.buildings.some(b => b.id === 'amap-156-3'));
  const model = sceneFor(building.id).children[0];
  for (const name of ['teaching-flat-roof', 'a-entry-arcade-columns', 'a-entry-steps', 'a-entry-canopy']) {
    assert.ok(model.getObjectByName(name), name);
  }
  assert.match(model.userData.sign.text, /A/);
  const [l, b, r, t] = data.meta.referenceRaster.bounds;
  const xy = (x, y) => [l + (r - l) * x / 3328, t - (t - b) * y / 3328];
  assert.ok(hitFromAbove(model, ...xy(1544, 1608)).point.y >= building.height);
  const proxy = buildPickProxies({ buildings: [building] });
  for (const object of [model, proxy]) {
    object.updateMatrixWorld(true);
    const cross = (px, height) => {
      const [x, south] = xy(px, 1628);
      const north = xy(px, 1579)[1];
      return new THREE.Raycaster(new THREE.Vector3(x, height, -south),
        new THREE.Vector3(0, 0, -1), 0, north - south).intersectObject(object, true);
    };
    for (const x of [1465, 1500, 1508, 1587, 1597]) {
      assert.equal(cross(x, 1.65).length, 0, 'open bay at ' + x);
      assert.ok(cross(x, 6).length > 0, 'upper storey retained at ' + x);
    }
    // The central void is open from facade to facade, even above eye level.
    for (const px of [1521, 1531, 1540, 1544, 1548, 1558, 1566]) {
      for (const height of [1.65, 4.8, 6, 9, 10.3, 13, 15]) {
        assert.equal(cross(px, height).length, 0, 'central opening at ' + [px, height]);
      }
      for (const height of [7.2, 11.08, 17]) {
        assert.ok(cross(px, height).length, 'deck or top storey at ' + [px, height]);
      }
    }
    for (const x of [1505, 1535, 1553, 1592]) assert.ok(cross(x, 1.65).length > 0, 'pier at ' + x);
    assert.ok(cross(1575, 1.65).length > 0, 'service hall retained');
    assert.ok(cross(1579, 1.65).length > 0, 'stair tower retained');
  }
  const previous = globalThis.window;
  globalThis.window = { addEventListener() {} };
  try {
    const walker = createWalker(new THREE.PerspectiveCamera(), { addEventListener() {} }, data);
    walker.setEnabled(true);
    for (const [x, open] of [[1544, true], [1535, false], [1505, false], [1592, false], [1566, true], [1579, false]]) {
      let arrived = false, blocked = false;
      walker.followPath([xy(x, 1628), xy(x, 1579)], () => { arrived = true; }, () => { blocked = true; });
      for (let i = 0; i < 160; i++) walker.update(0.05);
      assert.equal(arrived, open);
      assert.equal(blocked, !open);
    }
  } finally { globalThis.window = previous; }
});

test('both wings of A allow two-way walks between the front and courtyard, and across the colonnade', () => {
  const previous = globalThis.window;
  globalThis.window = { addEventListener() {} };
  try {
    const walker = createWalker(new THREE.PerspectiveCamera(), { addEventListener() {} }, data);
    walker.setEnabled(true);
    const paths = [111, 130, 136, 178.5, 183.5].map(x => [[x, -268], [x, -245]]);
    paths.push([[104, -255.6], [189, -255.6]]);
    for (const [a, b] of paths) for (const pts of [[a, b], [b, a]]) {
      let outcome;
      walker.followPath(pts, () => { outcome = 'arrived'; }, () => { outcome = 'blocked'; });
      for (let i = 0; i < 300 && !outcome; i++) walker.update(0.05);
      assert.equal(outcome, 'arrived', pts + ' at ' + walker.position);
    }
  } finally { globalThis.window = previous; }
});

test('A gate and service hall routes walk through the arcade to the clock tower in both directions', () => {
  const nav = createNavGraph(data);
  const places = buildPlaces(data, nav).list;
  const at = name => places.find(p => p.name === name).nav;
  const building = data.buildings.find(b => b.name === '教学楼A栋');
  const previous = globalThis.window;
  globalThis.window = { addEventListener() {} };
  try {
    const walker = createWalker(new THREE.PerspectiveCamera(), { addEventListener() {} }, data);
    walker.setEnabled(true);
    for (const start of ['A座门', '学生服务大厅', '教学楼A栋']) {
      for (const [from, to] of [[start, '钟楼'], ['钟楼', start]]) {
        const route = nav.route(at(from), at(to));
        assert.ok(route.length < (start === 'A座门' ? 215 : 150), from + ' → ' + to);
        let outcome, crossed = false;
        walker.followPath(route.pts, () => { outcome = 'arrived'; }, () => { outcome = 'blocked'; });
        for (let i = 0; i < 1200 && !outcome; i++) {
          walker.update(0.05);
          const [x, y] = walker.position;
          // Sample inside the passage after the camera eases up the last step.
          if (Math.abs(x - building.entry[0]) < 2 && Math.abs(y - building.center[1]) < 0.5 &&
              pointInPolygon(x, y, building.poly)) {
            assert.ok(Math.abs(walker.state.pos.y - (1.72 + 0.64)) < 0.02, 'standing on the raised landing');
            crossed = true;
          }
        }
        assert.ok(crossed, from + ' → ' + to);
        assert.equal(outcome, 'arrived');
        assert.deepEqual(walker.position, at(to));
      }
    }
  } finally { globalThis.window = previous; }
});

test('a named building and its attached components resolve to the same place', () => {
  const proxies = buildPickProxies(data);
  const entries = data.buildings.filter(b => b.structureId);
  assert.equal(entries.length, 8);
  const places = buildPlaces(data, createNavGraph(data));
  for (const part of entries) {
    const owner = data.buildings.find(b => b.id === part.structureId);
    const picked = proxies.children[data.buildings.indexOf(part)].userData.building;
    assert.equal(picked, owner);
    assert.equal(places.placeOfBuilding(picked).name, owner.name);
  }
});

test('lakeside teaching buildings share the gallery style and have real stair treads', () => {
  const scene = sceneFor('amap-113-0', 'amap-136-0');
  for (const block of scene.children) {
    for (const part of ['lakeside-gallery-base', 'lakeside-colonnades', 'lakeside-gallery-rails', 'lakeside-open-stair-treads']) {
      assert.ok(block.getObjectByName(part), part);
    }
  }
  const treads = scene.getObjectByName('lakeside-open-stair-treads');
  assert.ok(treads);
  assert.ok(new THREE.Box3().setFromObject(treads).max.y > 10);
  assert.ok(scene.getObjectByName('lakeside-open-stair-rails'));
});

test('reviewed ground routes render, while buried ways are absent from the ground layer', () => {
  const roads = data.roads.filter(r => r.approximate);
  assert.ok(roads.length >= 8);
  assert.ok(buildRoads({ roads }, landmarkMaterials()).children.length > 0);
  assert.equal(buildRoads({ roads: data.roads.filter(r => r.tunnel === 'yes' || Number(r.layer) < 0) }, landmarkMaterials()).children.length, 0);
  const nav = createNavGraph(data);
  const linked = roads.find(r => r.id === 'library-south-walk');
  const index = nav.nearestNode(...linked.pts[0], 0.02)?.index;
  assert.equal(linked.displayOnly, false);
  assert.ok(nav.isInMainNetwork(index));
  const onlyDrawn = roads.find(r => r.id === 'stadium-south-shore');
  assert.equal(onlyDrawn.displayOnly, true);
  assert.equal(nav.nearestNode(...onlyDrawn.pts[0], 0.02), null);
});


test('the east lakeside passage is rendered without introducing unverified junctions', () => {
  const road = data.roads.find(r => r.id === 'lake-east-promenade');
  assert.ok(road?.displayOnly);
  const graph = createNavGraph(data);
  for (const endpoint of [road.pts[0], road.pts.at(-1)]) {
    assert.equal(graph.nearestNode(...endpoint, 0.02), null);
  }
  const surface = buildRoads({ roads: [road] }, landmarkMaterials());
  const [x, y] = road.pts[4];
  assert.ok(hitFromAbove(surface, x, y));
});

test('guide-verified names are searchable destinations with routes and distinct features', () => {
  const nav = createNavGraph(data);
  const { list } = buildPlaces(data, nav);
  for (const name of ['教学楼B栋', '教学楼D栋', '教学楼E/F/G组团', '实验楼', '学术交流中心', '学生活动中心',
    '文采园（第一食堂）', '博雅园（第二食堂）', '风采园（第三食堂）', '真草场西看台']) {
    const place = list.find(p => p.name === name);
    assert.ok(place?.building.nameSource, name);
    if (name === '实验楼') assert.equal(place.nav, null);
    else assert.ok(nav.route(list.find(p => p.name === '图书馆').nav, place.nav), name);
  }
  const wings = ['E', 'F', 'G'].map(letter => list.find(p => p.name === `教学楼${letter}座`));
  assert.ok(wings.every(wing => wing?.labelH === 23 && nav.route(list[0].nav, wing.nav)));
  assert.equal(new Set(wings.map(wing => JSON.stringify(wing.pos))).size, 3);
  const scene = sceneFor('osm-1410412694', 'osm-1389970391', 'osm-313039010', 'osm-313039046', 'osm-313039048');
  for (const part of ['a-entry-upper-galleries', 'arts-white-sunshades', 'student-center-red-stair-tower',
    'student-center-stair-treads', 'clinic-white-fins', 'dining-entry-steps']) assert.ok(scene.getObjectByName(part), part);
});


test('official names resolve to familiar destinations, and reviewed dorms retain their open courtyards', () => {
  const { list } = buildPlaces(data, createNavGraph(data));
  for (const [query, name] of [['博学楼B座', '教学楼B栋'], ['博学楼G座', '教学楼G座'], ['崇实楼C区', '实验楼C区'],
    ['德馨楼', '艺术楼'], ['凤鸣会堂', '大会堂'], ['南苑9栋', '9栋'], ['友苑', '友苑'], ['师苑', '师苑（教工公寓）']]) {
    assert.ok(list.filter(p => matchesPlace(p, query)).some(p => p.name === name), query);
  }
  assert.ok(data.buildings.every(b => b.name || b.structureId));
  const ids = ['osm-312536955', 'osm-312536956', 'osm-312536950', 'osm-312536952'];
  const scene = sceneFor(...ids);
  for (const id of ids) {
    const [x, y] = centroidOf(data.buildings.find(b => b.id === id).holes[0]);
    const dorm = scene.getObjectByName(`residence-${id}`);
    assert.equal(hitFromAbove(dorm, x, y), undefined);
    assert.ok(dorm.getObjectByName('residence-gallery-frames'));
  }
});


test('lake bridges keep their alignment and deck height while exposing open archways', () => {
  const material = new THREE.MeshBasicMaterial();
  const bridges = buildBridges({ bridge: material, white: material, cream: material });
  assert.equal(bridges.children.length, 3);
  bridges.updateMatrixWorld(true);
  for (const [i, bridge] of bridges.children.entries()) {
    const { c, rot, len } = BRIDGES[i];
    assert.deepEqual(bridge.position.toArray(), [c[0], 0.2, -c[1]]);
    assert.ok(Math.abs(bridge.rotation.y + rot * Math.PI / 180) < 1e-9);
    const stone = bridge.getObjectByName('bridge-stone-arches');
    assert.ok(stone);
    assert.ok(bridge.getObjectByName('bridge-open-balustrade'));
    const ray = (from, to, meshes) => {
      const a = bridge.localToWorld(new THREE.Vector3(...from));
      const b = bridge.localToWorld(new THREE.Vector3(...to));
      return new THREE.Raycaster(a, b.sub(a).normalize()).intersectObjects(meshes, false);
    };
    const count = i === 2 ? 4 : 3;
    for (let k = 0; k < count; k++) {
      const center = (k + 0.5 - count / 2) * (len - 4) / count;
      assert.equal(ray([center, 0.25, 4], [center, 0.25, 0], [stone]).length, 0);
    }
    const pier = (1 - count / 2) * (len - 4) / count;
    assert.ok(ray([pier, 0.25, 4], [pier, 0.25, 0], [stone]).length);
    const deck = ray([0, 10, 0], [0, 0, 0], bridge.children)[0];
    assert.ok(Math.abs(deck.point.y - 0.9 - Math.min(3.2, len * 0.085)) < 0.04);
  }
});


test('the laboratory zones are five unique searchable parts of one mapped building', () => {
  const lab = data.buildings.find(b => b.id === 'amap-113-0');
  const { list } = buildPlaces(data, createNavGraph(data));
  let previous = -Infinity;
  for (const letter of 'ABCDE') {
    const options = list.filter(p => matchesPlace(p, `崇实楼${letter}区`));
    assert.equal(options.length, 1);
    const [zone] = options;
    assert.equal(zone.name, `实验楼${letter}区`);
    assert.equal(zone.structureId, lab.id);
    assert.ok(pointInPolygon(...zone.pos, lab.poly));
    assert.ok(zone.pos[1] > previous, 'Zones run south to north in the campus guide');
    assert.equal(zone.viewOnly, true);
    assert.equal(zone.nav, null);
    previous = zone.pos[1];
  }
});

test('the lab waterfront has recessed galleries between solid terracotta blocks', () => {
  const host = data.buildings.find(b => b.id === 'amap-113-0');
  const e = facadeEdges(host).find(edge => edge.len > 150 && edge.nx < -0.5);
  const model = sceneFor(host.id);
  const masonry = model.getObjectByName('lakeside-masonry');
  model.updateMatrixWorld(true);
  const depth = fraction => new THREE.Raycaster(e.at(e.len * fraction, 9, 2), new THREE.Vector3(-e.nx, 0, -e.nz))
    .intersectObject(masonry)[0]?.distance;
  assert.ok(depth(0.22) > 4, 'gallery wall is recessed');
  assert.ok(depth(0.31) < 2.1, 'adjacent solid block reaches the edge');
  for (const part of ['lab-clerestory', 'lab-window-frames', 'lakeside-open-stair-treads']) {
    assert.ok(model.getObjectByName(part), part);
  }
});


test('staff dorm labels and corrected roof locations agree with the reviewed cluster', () => {
  const staff = data.buildings.filter(b => b.name?.startsWith('师苑'));
  assert.equal(staff.length, 4);
  for (const [n, point] of [[1, [1370, 2071]], [2, [1488, 2048]], [3, [1539, 2119]]]) {
    const b = staff.find(b => b.name === `师苑${n}栋`);
    const [l, bottom, r, t] = data.meta.referenceRaster.bounds;
    const p = [l + point[0] / 3328 * (r - l), t - point[1] / 3328 * (t - bottom)];
    assert.ok(pointInPolygon(...p, b.poly));
  }
  assert.ok(!data.buildings.some(b => b.id === 'amap-264-0'));
});


test('student services resolves to the A teaching building and its approach', () => {
  const lab = data.buildings.find(b => b.id === 'osm-1410412694');
  const { list } = buildPlaces(data, createNavGraph(data));
  const hall = list.find(p => p.name === '学生服务大厅');
  const host = list.find(p => p.building?.id === lab.id);
  assert.ok(hall && matchesPlace(hall, '学生服务中心'));
  assert.equal(hall.structureId, lab.id);
  assert.ok(pointInPolygon(...hall.pos, lab.poly));
  assert.deepEqual(hall.nav, host.nav);
});

test('B courtyard galleries have separate slabs, piers and rails', () => {
  const model = sceneFor('amap-156-2');
  for (const name of ['teaching-gallery-slabs', 'teaching-gallery-piers', 'teaching-gallery-rails']) {
    const mesh = model.getObjectByName(name);
    assert.ok(mesh, name);
    const box = new THREE.Box3().setFromObject(mesh);
    assert.ok(box.max.y - box.min.y >= 10);
  }
  assert.equal(sceneFor('osm-1410412694').getObjectByName('teaching-gallery-slabs'), undefined);
});


test('the C–D covered link has real piers and an open ground floor', () => {
  const link = data.buildings.find(b => b.id === 'reviewed-cd-link');
  const model = sceneFor(link.id);
  const [x, north] = centroidOf(link.groundColumns[1]);
  const [, nextNorth] = centroidOf(link.groundColumns[0]);
  const [eastX] = centroidOf(link.groundColumns[4]);
  const clearNorth = (north + nextNorth) / 2;
  const pos = new THREE.Vector3(x - 4, 1.6, -clearNorth);
  model.updateMatrixWorld(true);
  const across = new THREE.Raycaster(pos, new THREE.Vector3(1, 0, 0), 0, eastX - x + 8);
  assert.equal(across.intersectObject(model, true).length, 0);
  across.set(new THREE.Vector3(x - 1, 1.6, -north), new THREE.Vector3(1, 0, 0));
  assert.ok(across.intersectObject(model, true).length > 0);
  assert.ok(hitFromAbove(model, ...link.center).point.y > 8);
  const saved = globalThis.window;
  globalThis.window = { addEventListener() {} };
  try {
    const walker = createWalker(new THREE.PerspectiveCamera(), { addEventListener() {} },
      { buildings: [link], waters: [], campusPolys: [], gates: [] });
    walker.setEnabled(true);
    for (const [targetNorth, expected] of [[clearNorth, 'clear'], [north, 'blocked']]) {
      let outcome;
      walker.followPath([[x - 4, targetNorth], [eastX + 4, targetNorth]],
        () => { outcome = 'clear'; }, () => { outcome = 'blocked'; });
      for (let i = 0; i < 250 && !outcome; i++) walker.update(0.05);
      assert.equal(outcome, expected);
    }
  } finally { globalThis.window = saved; }
});

test('Yuxin lecture hall uses its campus name and the traced high/low roof separation', () => {
  const hall = data.buildings.find(b => b.id === 'osm-651642991');
  const annex = data.buildings.find(b => b.id === 'amap-106-0');
  const places = buildPlaces(data, createNavGraph(data));
  const place = places.list.find(p => p.building === hall);
  assert.equal(place.name, '语心报告厅');
  assert.equal(places.placeOfBuilding(annex), place);
  assert.ok(matchesPlace(place, 'B8学术报告厅'));
  const [left, bottom, right, top] = data.meta.referenceRaster.bounds;
  const atPixel = (x, y) => [left + x / 3328 * (right - left), top - y / 3328 * (top - bottom)];
  assert.ok(pointInPolygon(...atPixel(1601, 986), hall.poly));
  assert.ok(!pointInPolygon(...atPixel(1700, 954), hall.poly));
  assert.equal(buildPickProxies({buildings: [hall, annex]}).children[1].userData.building, hall);
  const model = sceneFor(hall.id, annex.id);
  assert.ok(hitFromAbove(model, ...atPixel(1654, 941)).point.y > hall.height + 0.5);
  const low = hitFromAbove(model, ...annex.center).point.y;
  assert.ok(low > 2 && low < hall.height * 0.5);
});

test('Fengcai dining hall has a recessed three-storey street front', () => {
  const b = data.buildings.find(b => b.id === 'osm-313039057');
  assert.equal(b.floors, 3);
  const edge = facadeEdges(b)[0];
  assert.ok(edge.nx > 0.85);
  const mid = edge.at(edge.len * 0.5, 1.6, -1.3);
  assert.ok(pointInPolygon(mid.x, -mid.z, b.poly));
  assert.ok(!pointInPolygon(mid.x, -mid.z, b.groundPoly));
  const scene = sceneFor(b.id);
  const ray = new THREE.Raycaster(edge.at(edge.len * 0.51, 1.6, 1), new THREE.Vector3(-edge.nx, 0, -edge.nz));
  scene.updateMatrixWorld(true);
  const door = ray.intersectObject(scene, true)[0];
  assert.ok(door && door.distance > 2.8);
  ray.ray.origin.y = 10.8;
  assert.ok(ray.intersectObject(scene, true)[0].distance < 1.5);
});
test('western sports road joins the library approach and stays on the walking network', () => {
  const nav = createNavGraph(data);
  const west = data.roads.find(r => r.id === 'west-sports-road');
  const approach = data.roads.find(r => r.id === 'library-south-walk');
  assert.ok(west && !west.displayOnly);
  assert.ok(Math.hypot(west.pts[0][0] - approach.pts[0][0], west.pts[0][1] - approach.pts[0][1]) < 0.05);
  const end = nav.nearestNode(...west.pts.at(-1), 1);
  assert.ok(end && nav.isInMainNetwork(end.index));
  assert.ok(nav.route(approach.pts[0], west.pts.at(-1)));
});
test('A gate follows the fence road to both sports-field approaches without collisions', () => {
  const nav = createNavGraph(data);
  const places = buildPlaces(data, nav).list;
  const gate = places.find(p => p.name === 'A座门');
  const saved = globalThis.window;
  globalThis.window = { addEventListener() {} };
  try {
    const walker = createWalker(new THREE.PerspectiveCamera(), { addEventListener() {} }, data);
    walker.setEnabled(true);
    for (const name of ['假草场', '真草场']) {
      const place = places.find(p => p.name === name);
      const route = nav.route(gate.nav, place.nav);
      assert.ok(route && route.length < 800, name);
      let outcome;
      walker.followPath(route.pts, () => { outcome = 'arrived'; }, () => { outcome = 'blocked'; });
      for (let i = 0; i < 5000 && !outcome; i++) walker.update(0.05);
      assert.equal(outcome, 'arrived', name);
    }
  } finally { globalThis.window = saved; }
});


test('sunken plaza cuts the ground and has descending steps above a lower floor', () => {
  const p = sunkenBounds(data), root = new THREE.Group();
  root.add(buildGround(data, landmarkMaterials()), buildSunkenPlaza(data, landmarkMaterials()));
  const x = (p.west + p.east) / 2;
  const top = hitFromAbove(root, x, p.north - 0.3);
  const low = hitFromAbove(root, x, p.north - p.stairRun - 6);
  assert.ok(top.point.y >= -0.2);
  assert.ok(Math.abs(low.point.y + p.depth) < 0.1);
  const saved = globalThis.window;
  globalThis.window = { addEventListener() {} };
  try {
    const camera = new THREE.PerspectiveCamera();
    const walker = createWalker(camera, { addEventListener() {} }, data);
    walker.setEnabled(true);
    let arrived = false;
    walker.followPath([[x, p.north + 2], [x, p.north - p.stairRun - 6]], () => { arrived = true; });
    for (let i = 0; i < 150; i++) walker.update(0.05);
    assert.equal(arrived, true);
    assert.ok(Math.abs(camera.position.y - (1.72 - p.depth)) < 0.1);
    let blocked = false;
    walker.followPath([[x, p.north - p.stairRun - 6], [p.east + 3, p.north - p.stairRun - 6]],
      null, () => { blocked = true; });
    for (let i = 0; i < 150; i++) walker.update(0.05);
    assert.equal(blocked, true);
  } finally { globalThis.window = saved; }
});

test('sunken entrances connect below the road without lowering surface walkers', () => {
  const p = sunkenBounds(data), a = p.livingApproach;
  const root = new THREE.Group();
  root.add(buildGround(data, landmarkMaterials()), buildSunkenPlaza(data, landmarkMaterials()));
  const middle = a.bottom.map((v,i) => v+(a.top[i]-v)*0.6);
  assert.ok(Math.abs(hitFromAbove(root, ...middle).point.y - sunkenHeight(p,...middle)) < 0.12);
  root.updateMatrixWorld(true);
  const walls = root.getObjectByName('sunken-tunnel-side-walls');
  const floor = root.getObjectByName('sunken-tunnel-floor');
  for (let i=1; i<p.tunnelAxis.length; i++) {
    const from = p.tunnelAxis[i-1], to = p.tunnelAxis[i];
    const origin = new THREE.Vector3(from[0], 1.72-p.depth, -from[1]);
    const direction = new THREE.Vector3(to[0]-from[0],0,from[1]-to[1]);
    const length = direction.length();
    const ray = new THREE.Raycaster(origin,direction.normalize(),0,length-0.5);
    assert.equal(ray.intersectObject(walls).length,0,'tunnel axis remains open');
    const mid = from.map((v,j)=>(v+to[j])/2);
    assert.ok(Math.abs(hitFromAbove(floor,...mid).point.y+p.depth)<0.05);
  }
  const saved=globalThis.window;
  globalThis.window={addEventListener(){}};
  try {
    const camera=new THREE.PerspectiveCamera();
    const walker=createWalker(camera,{addEventListener(){}},data);
    walker.setEnabled(true);
    const path=[[(p.west+p.east)/2,p.north+2],
      [(p.west+p.east)/2,p.north-p.stairRun-6],...p.tunnelAxis,a.top];
    for(const points of [path,[...path].reverse()]) {
      walker.setPosition(...points[0]);
      let outcome;
      walker.followPath(points,()=>{outcome='arrived';},()=>{outcome='blocked';});
      for(let i=0;i<3000&&!outcome;i++) walker.update(0.05);
      assert.equal(outcome,'arrived',`position ${walker.position}`);
      for(let i=0;i<30;i++) walker.update(0.05);
      assert.ok(Math.abs(camera.position.y-1.72)<0.1);
    }
    const surface=p.tunnelAxis.at(-2).map((v,i)=>(v+p.tunnelAxis.at(-1)[i])/2);
    walker.setPosition(...surface);
    for(let i=0;i<30;i++) walker.update(0.05);
    assert.ok(Math.abs(camera.position.y-1.72)<0.1,'crossing the road stays at surface level');
    walker.setPosition(...middle);
    let blocked=false;
    const dx=a.top[0]-a.bottom[0],dy=a.top[1]-a.bottom[1],len=Math.hypot(dx,dy);
    walker.followPath([middle,[middle[0]-dy/len*10,middle[1]+dx/len*10]],null,()=>{blocked=true;});
    for(let i=0;i<150;i++) walker.update(0.05);
    assert.equal(blocked,true,'retaining wall cannot be climbed');
    for (const t of [0.9,0.95]) {
      const center=a.bottom.map((v,i)=>v+(a.top[i]-v)*t);
      const outside=[center[0]-dy/len*8,center[1]+dx/len*8];
      walker.setPosition(...outside);
      let outcome;
      walker.followPath([outside,center],()=>{outcome='arrived';},()=>{outcome='blocked';});
      for(let i=0;i<150&&!outcome;i++) walker.update(0.05);
      assert.equal(outcome,'blocked','near-ground guardrails block side entry');
    }
    for(const bed of sunkenPlanters(p).filter(b=>b.length<2)) {
      walker.setPosition(bed.x-3,bed.north);
      let outcome;
      walker.followPath([[bed.x-3,bed.north],[bed.x,bed.north]],()=>{outcome='arrived';},()=>{outcome='blocked';});
      for(let i=0;i<150&&!outcome;i++) walker.update(0.05);
      assert.equal(outcome,'blocked','stair landing planters block walking');
    }
  } finally {globalThis.window=saved;}
});

test('office roofs follow separate wings and preserve the open courtyards', () => {
  const [left,bottom,right,top]=data.meta.referenceRaster.bounds;
  const at=(x,y)=>[left+x/3328*(right-left),top-y/3328*(top-bottom)];
  for(const [id,floors,empty] of [
    ['osm-307437432',3,[[1865,1725]]],
    ['osm-307437431',4,[[2080,1535],[2080,1602]]],
  ]) {
    const b=data.buildings.find(b=>b.id===id),model=sceneFor(id);
    assert.equal(b.floors,floors);
    const roof=model.getObjectByName('office-hipped-roof-wings');
    assert.ok(roof);
    const insidePatch=p=>b.roofWings.some(({poly})=>pointInPolygon(...p,poly)||poly.some((a,i)=>{
      const z=poly[(i+1)%poly.length],dx=z[0]-a[0],dy=z[1]-a[1];
      const t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy)));
      return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy)<0.003;
    }));
    const vertices=roof.geometry.getAttribute('position');
    for(let i=0;i<vertices.count;i+=3) {
      const triangle=[0,1,2].map(j=>[vertices.getX(i+j),-vertices.getZ(i+j)]);
      const center=[0,1].map(k=>triangle.reduce((sum,p)=>sum+p[k],0)/3);
      assert.ok(insidePatch(center),'roof triangles must stay inside the traced wings');
      for(const p of triangle) assert.ok(insidePatch(p),'roof vertices cannot bridge a concave notch');
    }
    const patch=b.roofWings[0],center=centroidOf(patch.poly);
    const edge=patch.poly[0].map((v,i)=>v*0.94+center[i]*0.06);
    const high=hitFromAbove(roof,...center),low=hitFromAbove(roof,...edge);
    assert.ok(high&&low&&high.point.y-low.point.y>0.5);
    for(const pixel of empty) assert.equal(hitFromAbove(model,...at(...pixel)),undefined);
    const box=new THREE.Box3().setFromObject(model);
    assert.ok(box.max.y<b.height+2.2);
  }
});

test('administration entrance has an open arch, raised landing and descending stairs', () => {
  const b=data.buildings.find(b=>b.id==='osm-307437432'),model=sceneFor(b.id);
  const front=facadeEdges({...b,poly:b.entryUpperPoly}).find(e=>e.nx>0.95);
  const p=front.at(front.len/2,4,3);
  model.updateMatrixWorld(true);
  const inward=new THREE.Vector3(-front.nx,0,-front.nz);
  const ray=new THREE.Raycaster(p,inward,0,20);
  assert.ok(ray.intersectObject(model,true)[0].distance>10,'opening is not filled by generic masonry');
  ray.ray.origin.y=8.85;
  assert.ok(ray.intersectObject(model,true)[0].distance<4,'arch remains solid above the opening');
  const steps=model.getObjectByName('administration-entry-steps');
  const bounds=new THREE.Box3().setFromObject(steps);
  const top=hitFromAbove(steps,bounds.min.x+0.1,-p.z),low=hitFromAbove(steps,bounds.max.x-0.1,-p.z);
  assert.ok(top&&low&&top.point.y-low.point.y>1.4);
  const landing=model.getObjectByName('administration-entry-landing');
  assert.ok(landing);
  for(const fraction of [0.15,0.5,0.85]) {
    const edge=front.at(front.len*fraction,0);
    for(let out=-0.2;out<0.9;out+=0.1) {
      const ray=new THREE.Raycaster(new THREE.Vector3(edge.x+out,10,edge.z),new THREE.Vector3(0,-1,0));
      assert.ok(ray.intersectObjects([landing,steps],false).length,'landing and highest tread meet across the entrance');
    }
  }
});

test('faculty-office annex does not fill the photographed upper gallery', () => {
  const b=data.buildings.find(b=>b.id==='osm-307437431');
  const e=facadeEdges(b).find(e=>e.nx<-.9&&e.len>40);
  const model=sceneFor(b.id,'amap-190-0','amap-190-4');
  model.updateMatrixWorld(true);
  for(const t of [0.25,0.35,0.45,0.55]) {
    const ray=new THREE.Raycaster(e.at(e.len*t,14.2,6),new THREE.Vector3(-e.nx,0,-e.nz),0,15);
    const hit=ray.intersectObject(model,true)[0];
    assert.equal(hit.object.name,'office-window-glass');
    assert.ok(hit.distance>7,'gallery glazing stays behind the open column line');
  }
  const porch=model.getObjectByName('faculty-portico-canopy');
  assert.ok(porch&&new THREE.Box3().setFromObject(porch).max.y<10);
});

test('sunken plaza has three flights, level landings and a tapered tunnel approach', () => {
  const p=sunkenBounds(data),segments=sunkenStairs(p);
  assert.equal(segments.filter(s=>!s.landing).length,30);
  assert.equal(segments.filter(s=>s.landing).length,2);
  assert.ok(p.poly.length>4);
  const bottom=p.poly.filter(v=>Math.abs(v[1]-p.south)<0.05);
  assert.ok(Math.abs(bottom[0][0]-bottom[1][0])<(p.east-p.west)*0.65);
  const model=buildSunkenPlaza(data,landmarkMaterials());
  const x=(p.west+p.east)/2;
  for(const s of segments.filter(s=>s.landing)) {
    const north=p.north-(s.start+s.end)/2;
    assert.ok(Math.abs(hitFromAbove(model,x,north).point.y-s.height)<0.03);
    assert.equal(sunkenHeight(p,x,north),s.height);
  }
  assert.equal(sunkenPlanters(p).filter(b=>b.length<2).length,4);
  assert.ok(model.getObjectByName('sunken-landing-shrubs'));
  assert.ok(model.getObjectByName('sunken-stair-foot-drain'));
  assert.ok(model.getObjectByName('sunken-stair-handrails'));
  const outside=[p.east-0.4,p.south+1];
  assert.ok(!pointInPolygon(...outside,p.poly));
  assert.equal(sunkenHeight(p,...outside),0,'tapered-off corners retain ground height');
});

test('basketball courts retain their frames and have paired hoops at the correct height', () => {
  const root=buildSportsDetails(data,landmarkMaterials()).getObjectByName('basketball-courts');
  const courts=data.leisure.filter(a=>a.sport==='basketball');
  assert.equal(courts.length,13);
  assert.equal(root.children.filter(o=>o.name.startsWith('hoop-')).length,26);
  root.updateMatrixWorld(true);
  for(const court of courts) {
    assert.ok(pointInPolygon(...court.court.center,court.poly));
    for(const side of [-1,1]) {
      const hoop=root.getObjectByName(`hoop-${court.courtId}-${side}`);
      const ring=hoop.getObjectByName('basketball-rim');
      const bounds=new THREE.Box3().setFromObject(ring),center=bounds.getCenter(new THREE.Vector3());
      assert.ok(Math.abs(center.y-3.25)<0.01);
      const expected=(Math.min(28,court.court.length-0.1)/2-1.575)*side;
      assert.ok(Math.abs(center.x-court.court.center[0]-expected*Math.cos(court.court.angle))<0.01);
      assert.ok(Math.abs(-center.z-court.court.center[1]-expected*Math.sin(court.court.angle))<0.01);
    }
  }
  for(const name of ['basketball-painted-keys','basketball-court-lines','basketball-perimeter-mesh']) assert.ok(root.getObjectByName(name));
  const places=buildPlaces(data,createNavGraph(data)).list;
  assert.ok(places.find(p=>matchesPlace(p,'游泳池旁篮球场')));
});

test('basketball fences and hoop bases block walking while the entrances stay open', () => {
  const minimal={buildings:[],waters:[],campusPolys:[],gates:[],leisure:data.leisure,
    courtGroups:data.courtGroups,roads:data.roads};
  const blocked=courtCollision(minimal);
  const segment=courtFenceRuns(minimal).find(s=>Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1])>5);
  const center=segment.a.map((v,i)=>(v+segment.b[i])/2);
  const dx=segment.b[0]-segment.a[0],dy=segment.b[1]-segment.a[1],length=Math.hypot(dx,dy);
  assert.equal(blocked(...center),true);
  const pad=courtSupportPads(minimal)[0];assert.equal(blocked(...pad.center),true);
  let entrance;
  for(const group of data.courtGroups) {
    for(let i=0;i<group.poly.length&&!entrance;i++) {
      const a=group.poly[i],b=group.poly[(i+1)%group.poly.length];
      const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(len<8) continue;
      const mid=a.map((v,j)=>(v+b[j])/2),nx=-(b[1]-a[1])/len,ny=(b[0]-a[0])/len;
      const points=Array.from({length:21},(_,k)=>[mid[0]+nx*(k/5-2),mid[1]+ny*(k/5-2)]);
      if(points.every(p=>!blocked(...p))) entrance=[points[0],points.at(-1)];
    }
  }
  assert.ok(entrance,'at least one complete approach through a rendered entrance');
  const saved=globalThis.window;globalThis.window={addEventListener(){}};
  try {
    const walker=createWalker(new THREE.PerspectiveCamera(),{addEventListener(){}},minimal);walker.setEnabled(true);
    for(const [points,expected] of [
      [[[center[0]-dy/length*2,center[1]+dx/length*2],[center[0]+dy/length*2,center[1]-dx/length*2]],'blocked'],
      [[[pad.center[0]-pad.cos*2,pad.center[1]-pad.sin*2],pad.center],'blocked'],
      [entrance,'arrived'],
    ]) {
      walker.setPosition(...points[0]);let outcome;
      walker.followPath(points,()=>outcome='arrived',()=>outcome='blocked');
      for(let i=0;i<100&&!outcome;i++)walker.update(0.05);
      assert.equal(outcome,expected);
    }
  } finally {globalThis.window=saved;}
});

test('court entrances keep the full width of diagonally crossing roads', () => {
  const blocked=courtCollision({courtGroups:[{poly:[[0,-10],[20,-10],[20,10],[0,10]]}],
    roads:[{pts:[[-10,-10],[10,10]],width:4,layer:0}],leisure:[]});
  assert.equal(blocked(0,3.5),false);
  assert.equal(blocked(0,7),true);
});

test('the split tunnel portal has two clear openings and a collidable stone pier', () => {
  const p=sunkenBounds(data),[pier]=sunkenPortalPiers(p);
  const model=buildSunkenPlaza(data,landmarkMaterials());model.updateMatrixWorld(true);
  const saved=globalThis.window;globalThis.window={addEventListener(){}};
  try {
    const walker=createWalker(new THREE.PerspectiveCamera(),{addEventListener(){}},
      {buildings:[],waters:[],campusPolys:[],gates:[],landmarks:data.landmarks});
    walker.setEnabled(true);
    for(const [offset,expected] of [[-1.4,'arrived'],[0,'blocked'],[1.4,'arrived']]) {
      const x=pier.x+offset,north=pier.north;
      const ray=new THREE.Raycaster(new THREE.Vector3(x,1.72-p.depth,-north-2),new THREE.Vector3(0,0,1),0,4);
      assert.equal(ray.intersectObject(model,true).length>0,expected==='blocked');
      const points=[[x,north+2],[x,north-2]];walker.setPosition(...points[0]);let outcome;
      walker.followPath(points,()=>outcome='arrived',()=>outcome='blocked');
      for(let i=0;i<100&&!outcome;i++)walker.update(.05);
      assert.equal(outcome,expected);
    }
  } finally {globalThis.window=saved;}
});
