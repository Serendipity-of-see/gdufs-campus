import * as THREE from 'three';
import './style.css';

import { createStage, isTouchDevice } from './core/scene.js';
import { createMaterials } from './core/materials.js';
import { buildPlaces } from './core/places.js';
import { buildGround, buildWater, buildRoads, buildLeisure } from './world/ground.js';
import { diningView } from './world/campusBlocks.js';
import { buildBuildings, buildPickProxies, addBuildingSignage } from './world/buildings.js';
import { LIBRARY_ROT_Y } from './world/library.js';
import { buildDetailedLibrary } from './world/libraryDetail.js';
import { buildSportsDetails } from './world/sports.js';
import { buildReference } from './world/reference.js';
import { createMapTools } from './ui/mapTools.js';
import { buildBridges, buildTrees, buildLamps } from './world/decor.js';
import { buildClockTower } from './world/clockTower.js';
import { buildSunkenPlaza } from './world/sunkenPlaza.js';
import { buildPlaza } from './world/plaza.js';
import { buildBoundary } from './world/boundary.js';
import { createNavGraph } from './nav/graph.js';
import { createPathRenderer } from './nav/pathRenderer.js';
import { createOverview } from './modes/overview.js';
import { createWalker } from './modes/walk.js';
import { createLabels } from './ui/labels.js';
import { createHud } from './ui/hud.js';
import { createFeedbackForm } from './ui/feedback.js';
import { createJoystick } from './ui/joystick.js';

const FOV_OVERVIEW = 55;
const FOV_WALK = 72;
const WALK_MINUTES_PER_M = 1 / 78; // 按 1.3 m/s 估算步行时间

async function boot() {
  // ── 1. 数据 ────────────────────────────────
  let data;
  try {
    const res = await fetch('./data/campus.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (e) {
    document.getElementById('loading-text').textContent =
      `校园数据加载失败（${e.message}）。请确认 public/data/campus.json 存在，并通过 npm run dev 或静态服务器访问。`;
    document.querySelector('#loading .spinner')?.remove();
    return;
  }

  // ── 2. 场景 ────────────────────────────────
  const canvas = document.getElementById('stage');
  let stage;
  try {
    stage = createStage(canvas);
  } catch (e) {
    document.getElementById('loading-text').textContent =
      '无法初始化 WebGL，请换用较新的 Chrome / Edge / Safari 浏览器，或在浏览器设置中开启硬件加速。';
    document.querySelector('#loading .spinner')?.remove();
    return;
  }
  const { scene, camera, renderer } = stage;
  const M = createMaterials();

  scene.add(buildGround(data, M));
  scene.add(buildSunkenPlaza(data, M));
  scene.add(buildReference(data));
  scene.add(buildWater(data, M));
  scene.add(buildRoads(data, M));
  scene.add(buildLeisure(data, M));
  scene.add(buildSportsDetails(data, M));
  const buildings = buildBuildings(data, M);
  addBuildingSignage(buildings);
  scene.add(buildings);
  const library = buildDetailedLibrary(M, data.buildings.find(b => b.isLib));
  scene.add(library);
  scene.add(buildPlaza(M));
  scene.add(buildClockTower(M, data));
  scene.add(buildBridges(M));
  scene.add(buildTrees(data, M));
  scene.add(buildLamps(data, M));
  scene.add(buildBoundary(data, M));

  const picks = buildPickProxies(data);
  scene.add(picks);

  // ── 3. 导航 / 视角 / 界面 ───────────────────
  const nav = createNavGraph(data);
  const { list: places, placeOfBuilding } = buildPlaces(data, nav);
  const path = createPathRenderer(scene, data);
  const overview = createOverview(camera, canvas);
  const walker = createWalker(camera, canvas, data);
  const labels = createLabels(camera, document.getElementById('labels'), picks);
  const hud = createHud(places);
  const joy = createJoystick(document.getElementById('joystick'), (x, y, a) => walker.setJoystick(x, y, a));

  const state = { mode: 'overview', from: null, to: null, route: null };
  const feedback = createFeedbackForm(places, hud, () => state.mode === 'walk' ? walker.position : null);
  const mapTools = createMapTools({ data, camera, overview, labels, scene, setMode, invalidateShadows: stage.invalidateShadows });
  document.getElementById('campus-stats').textContent = `${new Set(data.buildings.map(b => b.structureId || b.id)).size} 处建筑 · ${places.length} 个地点`;
  hud.setFrom(null);
  hud.setTo(null);
  hud.setMode('overview');

  // 标签
  for (const p of places) {
    labels.add({
      text: p.name,
      pos: p.pos,
      h: p.labelH,
      priority: p.priority,
      onClick: () => openDetail(p),
    });
  }
  labels.measure();
  window.addEventListener('resize', () => labels.measure());

  // ── 4. 拾取 ────────────────────────────────
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pickAt(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (!picks.visible) return null;
    const hit = ray.intersectObjects(picks.children, false)[0];
    return hit ? hit.object.userData.building : null;
  }

  let down = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return;
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!e.isPrimary || !down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const dt = performance.now() - down.t;
    down = null;
    if (moved > 6 || dt > 600) return; // 拖拽不算点击
    const b = pickAt(e.clientX, e.clientY);
    if (feedback.picking && !b) {
      const point = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      const [left, bottom, right, top] = data.meta.referenceRaster.bounds;
      if (!point || point.x < left || point.x > right || -point.z < bottom || -point.z > top) {
        hud.toast('请点击校区内的地面或地点标签');
        return;
      }
      feedback.selectPoint([point.x, -point.z]);
    } else if (b) openDetail(placeOfBuilding(b));
    else hud.hideDetail();
  });

  let hoverRaf = 0;
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || state.mode !== 'overview' || hoverRaf) return;
    const x = e.clientX;
    const y = e.clientY;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      canvas.style.cursor = pickAt(x, y) ? 'pointer' : 'grab';
    });
  });

  // ── 5. 详情 / 视角切换 ──────────────────────
  function openDetail(place) {
    if (feedback.picking) return feedback.selectPlace(place);
    hud.showDetail(place);
    focusPlace(place);
  }

  function libraryView(view = 'front') {
    const compact = window.innerWidth <= 640;
    const [x, y, z, range, polar, angle] = {
      front: [7, 12, 22, 122, 1.35, -0.13],
      lake: [-43, 13, 19, compact ? 86 : 71, 1.33, -0.82],
      roof: [10, 25, 1, compact ? 188 : 142, 0.66, 0.25],
    }[view];
    const distance = Math.max(range, range * 1.32 / camera.aspect);
    const target = library.localToWorld(new THREE.Vector3(x, y, z));
    const tilt = compact ? Math.min(polar,1.22) : polar;
    const azimuth = LIBRARY_ROT_Y + angle;
    if (compact) {
      // Frame the model in the free space above the bottom sheet.
      const offset = distance * Math.min(0.2, 90 / window.innerHeight);
      target.addScaledVector(new THREE.Vector3(Math.sin(azimuth)*Math.cos(tilt),
        -Math.sin(tilt), Math.cos(azimuth)*Math.cos(tilt)), offset);
    }
    overview.flyTo(target, distance, tilt, azimuth, 1.1);
  }

  function focusPlace(place) {
    if (state.mode !== 'overview') return;
    const [x, y] = place.pos;
    const dining = diningView(place.building);
    if (place.building?.isLib) {
      libraryView();
    } else if (dining) {
      overview.flyTo(new THREE.Vector3(...dining.target), dining.distance, dining.polar, dining.angle, 0.9);
    } else if (place.exteriorView) {
      const { pos: [vx, vy], distance, angle, targetHeight = 6, polar = 1.16 } = place.exteriorView;
      overview.flyTo(new THREE.Vector3(vx, targetHeight, -vy), distance, polar, angle, 0.9);
    } else if (place.name === '钟楼') {
      const tower = data.landmarks.clockTower;
      overview.flyTo(new THREE.Vector3(x, tower.baseHeight, -y), 110, 1.10, (tower.angle ?? 0) + 0.37, 0.9);
    } else if ((place.structureId || place.building?.id) === 'amap-113-0') {
      const isZone = Boolean(place.structureId);
      overview.flyTo(new THREE.Vector3(x, 9, -y), isZone ? 95 : 300, 1.15, -0.95, 0.9);
    } else if (place.building?.entry) {
      const [ex, ey] = place.building.entry;
      overview.flyTo(new THREE.Vector3((x + ex) / 2, 7, -(y + ey) / 2), Math.max(78, 90 / camera.aspect), 1.43, 0.04, 0.9);
    } else if (place.building?.kind === 'dorm') {
      const b = place.building;
      const span = Math.max(...b.poly.map(([u, v]) => Math.hypot(u - x, v - y))) * 2;
      const range = Math.max(76, span * 1.14, span * 1.25 / camera.aspect);
      overview.flyTo(new THREE.Vector3(x, b.height * 0.44, -y), range, 0.92, 0.38, 0.9);
    } else if (place.structureId === 'amap-136-0') {
      // Frame each lakeside elevation rather than the label in the rear court.
      const [east, north, angle] = {
        '教学楼E座': [152, -69, 1.28],
        '教学楼F座': [209, -142, 1.3],
        '教学楼G座': [254, -214, 1.09],
      }[place.name] ?? [x, y, 1.3];
      overview.flyTo(new THREE.Vector3(east, 10, -north), Math.max(77, 76 / camera.aspect), 1.22, angle, 0.9);
    } else {
      overview.flyTo(new THREE.Vector3(x, 0, -y), 210, 0.88, null, 0.9);
    }
  }

  function faceDeg(fromXY, toXY) {
    const dx = toXY[0] - fromXY[0];
    const dy = toXY[1] - fromXY[1];
    return (Math.atan2(-dx, dy) * 180) / Math.PI;
  }

  function enterWalk() {
    const p = state.from;
    if (!p) return;
    state.mode = 'walk';
    overview.setEnabled(false);
    camera.fov = FOV_WALK;
    camera.updateProjectionMatrix();
    walker.setEnabled(true);
    walker.setPosition(p.nav[0], p.nav[1], p.building?.isLib ? LIBRARY_ROT_Y*180/Math.PI : faceDeg(p.nav, p.pos));
    if (p.building?.isLib) walker.state.pitch = 0.47;
    path.setStartVisible(false);
    hud.setMode('walk');
    hud.setAuto(false);
    labels.setMode('walk');
    joy.setVisible(isTouchDevice());
  }

  function leaveWalk() {
    state.mode = 'overview';
    walker.setEnabled(false);
    walker.stopFollow();
    hud.setAuto(false);
    hud.setRemaining(null);
    joy.setVisible(false);
    camera.fov = FOV_OVERVIEW;
    camera.updateProjectionMatrix();
    path.setStartVisible(true);
    overview.setEnabled(true);
    const [wx, wy] = walker.position;
    overview.flyTo(new THREE.Vector3(wx, 0, -wy), 320, 0.95, null, 1.1);
    hud.setMode('overview');
    labels.setMode('overview');
  }

  function setMode(mode) {
    if (mode === state.mode) return;
    if (mode === 'walk') {
      if (!state.from) {
        hud.toast('请先选择漫游的出发位置');
        hud.openPicker('from');
        return;
      }
      enterWalk();
    } else {
      leaveWalk();
    }
  }

  // ── 6. 路径规划 ────────────────────────────
  function clearRoute() {
    state.route = null;
    path.clear();
    hud.setRouteInfo(null);
    hud.setAuto(false);
    hud.setRemaining(null);
    walker.stopFollow();
  }

  function fitRoute(r) {
    let minx = Infinity;
    let maxx = -Infinity;
    let miny = Infinity;
    let maxy = -Infinity;
    for (const [x, y] of r.pts) {
      minx = Math.min(minx, x);
      maxx = Math.max(maxx, x);
      miny = Math.min(miny, y);
      maxy = Math.max(maxy, y);
    }
    const cx = (minx + maxx) / 2;
    const cy = (miny + maxy) / 2;
    const size = Math.max(maxx - minx, maxy - miny);
    overview.flyTo(new THREE.Vector3(cx, 0, -cy), Math.min(1300, size * 1.25 + 170), 0.8, null, 1.2);
  }

  function applyRoute(r, fromXY, toXY) {
    walker.stopFollow();
    hud.setAuto(false);
    hud.setRemaining(null);
    state.route = r;
    path.setPath(r.pts, fromXY, toXY);
    path.setStartVisible(state.mode !== 'walk'); // 漫游时人就在起点上，标记会糊住视野
    hud.setRouteInfo({
      length: r.length,
      minutes: Math.max(1, Math.round(r.length * WALK_MINUTES_PER_M)),
    });
  }

  function plan(fly = true) {
    if (!state.from || !state.to) {
      hud.toast('请先选择起点和终点');
      return false;
    }
    const r = nav.route(state.from.nav, state.to.nav);
    if (!r) {
      clearRoute();
      hud.toast('这两处之间找不到可行路线');
      return false;
    }
    applyRoute(r, state.from.nav, state.to.nav);
    if (fly && state.mode === 'overview') fitRoute(r);
    return true;
  }

  function startAuto() {
    if (!state.to) {
      hud.toast('请先选择目的地');
      return;
    }
    const [cx, cy] = walker.position;
    const destination = state.to;
    const r = nav.route([cx, cy], destination.nav);
    if (!r) {
      hud.toast('找不到可行路线');
      return;
    }
    applyRoute(r, [cx, cy], destination.nav);
    if (r.pts.length < 2) {
      hud.toast('已在目的地附近，两处共用同一道路参考点。');
      return;
    }
    walker.followPath(r.pts, () => {
      hud.setAuto(false);
      hud.setRemaining(null);
      hud.toast(`已到达道路参考点：${destination.name}`);
    }, () => {
      hud.setAuto(false);
      hud.setRemaining(null);
      hud.toast('道路与模型轮廓存在冲突，自动漫游已暂停；可手动绕行。', 5000);
    });
    hud.setAuto(true);
  }

  // ── 7. 事件绑定 ────────────────────────────
  hud.on.mode = setMode;

  hud.on.from = (p) => {
    state.from = p;
    if (!p) {
      clearRoute();
      return;
    }
    if (state.mode === 'walk') enterWalk();
    if (state.to) plan();
  };

  hud.on.to = (p) => {
    state.to = p;
    if (!p) {
      clearRoute();
      return;
    }
    if (state.from) plan();
    else focusPlace(p);
  };

  hud.on.go = () => {
    if (!plan(true)) return;
    if (state.mode === 'walk') startAuto();
  };

  hud.on.auto = () => {
    if (walker.following) {
      walker.stopFollow();
      hud.setAuto(false);
      hud.setRemaining(null);
    } else {
      startAuto();
    }
  };

  hud.on.clear = clearRoute;

  hud.on.home = () => {
    if (state.mode === 'walk') leaveWalk();
    overview.home();
  };

  hud.on.preview = place => {
    if (state.mode === 'walk') leaveWalk();
    openDetail(place);
  };

  hud.on.detail = (act, place) => {
    if (act === 'feedback') return feedback.open(place);
    if (place.building?.isLib && ['front', 'lake', 'roof'].includes(act)) {
      if (state.mode === 'walk') leaveWalk();
      libraryView(act);
      return;
    }
    if (act === 'from') {
      state.from = place;
      hud.setFrom(place);
      if (state.mode === 'walk') enterWalk();
      if (state.to) plan();
      hud.toast(`起点：${place.name}`);
    } else if (act === 'to') {
      state.to = place;
      hud.setTo(place);
      if (state.from) plan();
      hud.toast(`终点：${place.name}`);
    } else if (act === 'go') {
      state.to = place;
      hud.setTo(place);
      hud.hideDetail();
      if (!state.from) {
        hud.toast('请先选择起点');
        hud.openPicker('from');
        return;
      }
      if (plan(true) && state.mode === 'walk') startAuto();
    } else if (act === 'walk') {
      state.from = place;
      hud.setFrom(place);
      hud.hideDetail();
      if (state.mode === 'walk') enterWalk();
      else setMode('walk');
    }
  };

  // ── 8. 渲染循环 ────────────────────────────
  const clock = new THREE.Clock();
  let t = 0;
  let first = true;

  renderer.setAnimationLoop(() => {
    const elapsed = clock.getDelta();
    if (document.hidden || feedback.opened) return;
    const dt = Math.min(0.05, elapsed);
    t += dt;

    if (state.mode === 'walk') {
      const wasFollowing = walker.following;
      if (!feedback.picking) walker.update(dt);
      if (wasFollowing && !walker.following) {
        hud.setAuto(false);
        hud.setRemaining(null);
      }
      if (!walker.following) {
        hud.setAuto(false);
        hud.setRemaining(null);
      }
      const [wx, wy] = walker.position;
      stage.updateShadowFocus(wx, -wy, 130);
      if (walker.following && walker.state.path) {
        const p = walker.state.path;
        let i = Math.min(walker.state.pathIdx, p.length - 1);
        let rem = Math.hypot(p[i][0] - wx, p[i][1] - wy);
        for (let k = i + 1; k < p.length; k++) {
          rem += Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]);
        }
        hud.setRemaining(rem);
      }
    } else {
      overview.update(elapsed);
      const tg = overview.controls.target;
      const dist = camera.position.distanceTo(tg);
      stage.updateShadowFocus(tg.x, tg.z, Math.max(180, Math.min(620, dist * 0.85)));
    }

    path.update(t);
    labels.update();
    mapTools.update(t);
    renderer.render(scene, camera);

    if (first) {
      first = false;
      hud.setLoading(false);
    }
  });

  // 调试用：控制台里可以通过 __campus 访问内部状态
  window.__campus = { data, state, places, nav, overview, walker, stage, path, hud, setMode, plan };
}

boot().catch((error) => {
  console.error('Campus initialization failed', error);
  const loading = document.getElementById('loading');
  loading.hidden = false;
  document.querySelector('#loading .spinner')?.remove();
  document.getElementById('loading-text').textContent = `校园地图初始化失败：${error.message}。请刷新页面重试。`;
});
