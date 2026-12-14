import * as THREE from 'three';
import { inSunkenTunnel, sunkenBounds, sunkenHeight, sunkenPlanters, sunkenPortalPiers } from '../world/sunkenPlaza.js';
import { BRIDGES } from '../world/decor.js';
import { libraryGround } from '../world/libraryDetail.js';
import { aEntryFloor } from '../world/circulation.js';
import { computeGateGroups, gateSpec } from '../world/boundary.js';
import { courtCollision } from '../core/courtLayout.js';
import { polygonScanline, scanlineContains } from '../core/scanline.js';
import { groundRings } from '../core/spatial.js';

/**
 * 第一人称漫游。
 *  - 桌面：WASD / 方向键移动，鼠标拖拽或指针锁定转视角
 *  - 手机：左下虚拟摇杆移动，右侧拖拽转视角
 *  - 支持「沿导航路径自动行走」
 *  - 与建筑、水面做简单碰撞
 */

const EYE = 1.72;
const WALK_SPEED = 5.2; // m/s，比真人快一些，便于演示
const RUN_MULT = 2.0;

function buildBlockGrid(data, cell = 1.5) {
  const courtBlocked=courtCollision(data);
  const [x0, y0, x1, y1] = [-560, -1000, 700, 800];
  const nx = Math.ceil((x1 - x0) / cell), ny = Math.ceil((y1 - y0) / cell);
  const grid = new Uint8Array(nx * ny);
  const markPoly = (poly, grow, holes = []) => {
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    for (const [x, y] of poly) {
      minx = Math.min(minx, x); maxx = Math.max(maxx, x);
      miny = Math.min(miny, y); maxy = Math.max(maxy, y);
    }
    const st = cell / 2;
    for (let y = miny - grow; y <= maxy + grow; y += st) {
      const rows = [];
      for (let b = -grow; b <= grow; b += st) rows.push({
        outer: polygonScanline(poly, y + b),
        holes: holes.map(h => polygonScanline(h, y + b)),
      });
      for (let x = minx - grow; x <= maxx + grow; x += st) {
        let hit = false;
        for (let a = -grow; a <= grow && !hit; a += st) {
          hit = rows.some(row => scanlineContains(row.outer, x + a) &&
            !row.holes.some(h => scanlineContains(h, x + a)));
        }
        if (!hit) continue;
        const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell);
        if (i >= 0 && j >= 0 && i < nx && j < ny) grid[j * nx + i] = 1;
      }
    }
  };
  for (const b of data.buildings) {
    for (const ring of groundRings(b)) markPoly(ring, 1.0, b.holes);
    for (const column of b.groundColumns || []) markPoly(column, 0.35);
  }
  for (const w of data.waters) if (w.area > 300) markPoly(w.poly, 0);
  const plaza = sunkenBounds(data);
  if (plaza) {
    const strip = (x0, y0, x1, y1) => [[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
    for(let i=0;i<plaza.poly.length;i++) {
      const a=plaza.poly[i],b=plaza.poly[(i+1)%plaza.poly.length];
      if(Math.abs(a[1]-b[1])<0.05) continue;
      const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy),nx=-dy/len*0.35,ny=dx/len*0.35;
      markPoly([[a[0]+nx,a[1]+ny],[b[0]+nx,b[1]+ny],[b[0]-nx,b[1]-ny],[a[0]-nx,a[1]-ny]],0.35);
    }
    const mouthX = plaza.tunnelAxis?.[0][0] ?? (plaza.west+plaza.east)/2;
    const bottom=plaza.poly.filter(v=>Math.abs(v[1]-plaza.south)<0.05).map(v=>v[0]);
    for (const [left,right] of [[Math.min(...bottom),mouthX-5.2],[mouthX+5.2,Math.max(...bottom)]])
      markPoly(strip(left, plaza.south-0.35, right, plaza.south+3.5), 0.35);
    for(const bed of sunkenPlanters(plaza))
      markPoly(strip(bed.x-bed.width/2,bed.north-bed.length/2,bed.x+bed.width/2,bed.north+bed.length/2),0.2);
    const approach = plaza.livingApproach;
    if (approach) {
      const { bottom:a, top:b, width } = approach;
      const dx=b[0]-a[0], dy=b[1]-a[1], len=Math.hypot(dx,dy);
      const nx=-dy/len, ny=dx/len;
      for (const side of [-1,1]) {
        const edge = [a,b].map(v=>[v[0]+nx*side*width/2,v[1]+ny*side*width/2]);
        markPoly([[edge[0][0]-nx*0.25,edge[0][1]-ny*0.25],
          [edge[1][0]-nx*0.25,edge[1][1]-ny*0.25],
          [edge[1][0]+nx*0.25,edge[1][1]+ny*0.25],
          [edge[0][0]+nx*0.25,edge[0][1]+ny*0.25]],0.35);
      }
    }
  }


  // 校园围栏：沿边界标记为不可通行，校门处留出通道
  const gateGroups = computeGateGroups(data);
  const inGateGap = (x, y, partName) => {
    for (const g of gateGroups) {
      if (g.part !== partName) continue;
      const spec = gateSpec(g);
      if (Math.hypot(x - g.center[0], y - g.center[1]) < spec.gap - 0.8) return true;
    }
    return false;
  };
  const parts = data.campusPolys || [];
  for (const part of parts) {
    const ring = part.outer;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.ceil(len / (cell / 2)));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const x = a[0] + (b[0] - a[0]) * t;
        const y = a[1] + (b[1] - a[1]) * t;
        if (inGateGap(x, y, part.name)) continue;
        const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell);
        if (i >= 0 && j >= 0 && i < nx && j < ny) grid[j * nx + i] = 1;
      }
    }
  }

  // 桥面可通行
  const bridges = [...BRIDGES];
  const crossing = data.roads?.find(r => r.id === 'sports-bridge');
  if (crossing) {
    const [, , a, b] = crossing.pts;
    bridges.push({ c: [(a[0]+b[0])/2,(a[1]+b[1])/2], flat: true,
      rot: -Math.atan2(b[1]-a[1], b[0]-a[0])*180/Math.PI, len: Math.hypot(b[0]-a[0], b[1]-a[1]) });
  }
  for (const b of bridges) {
    const a = (-b.rot * Math.PI) / 180;
    const ux = Math.cos(a), uy = Math.sin(a);
    for (let t = -b.len / 2; t <= b.len / 2; t += 0.5) {
      for (let s = -2.2; s <= 2.2; s += 0.5) {
        const x = b.c[0] + ux * t - uy * s;
        const y = b.c[1] + uy * t + ux * s;
        const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell);
        if (i >= 0 && j >= 0 && i < nx && j < ny) {
          grid[j * nx + i] = 0;
        }
      }
    }
  }

  const blocked = (x, y) => {
    const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell);
    if (i < 0 || j < 0 || i >= nx || j >= ny) return true;
    return grid[j * nx + i] === 1||courtBlocked(x,y);
  };
  const onBridge = (x, y) => {
    for (const b of bridges) {
      if (b.flat) continue;
      const a = (-b.rot * Math.PI) / 180;
      const dx = x - b.c[0], dy = y - b.c[1];
      const t = dx * Math.cos(a) + dy * Math.sin(a);
      const s = -dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(t) <= b.len / 2 && Math.abs(s) <= 2.4) return { t, bridge: b };
    }
    return null;
  };
  return { blocked, onBridge };
}

export function createWalker(camera, dom, data) {
  const { blocked, onBridge } = buildBlockGrid(data);
  const plaza = sunkenBounds(data);
  const library = data.buildings.some(b=>b.isLib && b.localXZ);
  const entrance = data.buildings.find(b => b.passageHeight && b.entry);
  const floor = entrance && aEntryFloor(entrance);
  function level(x,y) {
    if (library && Math.abs(x)<100 && Math.abs(y)<110) return libraryGround(x,y);
    if (floor && Math.abs(x - floor.x) <= floor.strips[0][2] / 2) {
      for (const [lo, hi, width, height] of floor.strips) {
        if (y >= lo && y < hi && Math.abs(x - floor.x) <= width / 2) return height;
      }
    }
    return sunkenHeight(plaza,x,y);
  }
  const state = {
    pos: new THREE.Vector3(0, EYE, 0),
    yaw: 0,
    pitch: 0,
    enabled: false,
    following: false,
    path: null,
    pathIdx: 0,
    onArrive: null,
  };
  const portalPiers=sunkenPortalPiers(plaza);

  // 输入
  const keys = new Set();
  const joy = { x: 0, y: 0, active: false };
  let dragging = false, lastX = 0, lastY = 0;

  const onKeyDown = (e) => {
    if (!state.enabled) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName) || e.target?.isContentEditable) return;
    if (e.target?.tagName === 'BUTTON' && e.code === 'Space') return;
    keys.add(e.code);
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) state.following = false;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  };
  const onKeyUp = (e) => keys.delete(e.code);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => { keys.clear(); dragging = false; });

  const onPointerDown = (e) => {
    if (!state.enabled) return;
    if (e.pointerType === 'touch') {
      // 触屏：右半屏拖拽转视角（左半屏留给摇杆）
      if (e.clientX < window.innerWidth * 0.45) return;
    }
    dragging = true;
    lastX = e.clientX; lastY = e.clientY;
    dom.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    if (!state.enabled || !dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    const k = e.pointerType === 'touch' ? 0.0052 : 0.0034;
    state.yaw -= dx * k;
    state.pitch = Math.max(-1.15, Math.min(1.15, state.pitch - dy * k));
  };
  const onPointerUp = (e) => {
    dragging = false;
    dom.releasePointerCapture?.(e.pointerId);
  };
  dom.addEventListener('pointerdown', onPointerDown);
  dom.addEventListener('pointermove', onPointerMove);
  dom.addEventListener('pointerup', onPointerUp);
  dom.addEventListener('pointercancel', onPointerUp);

  function applyCamera() {
    camera.position.copy(state.pos);
    const e = new THREE.Euler(state.pitch, state.yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(e);
  }

  function setPosition(x, y, yawDeg = 0) {
    const elevation = level(x,y);
    state.pos.set(x, EYE + (Number.isFinite(elevation) ? elevation : 0), -y);
    state.yaw = (yawDeg * Math.PI) / 180;
    state.pitch = -0.02;
    state.following = false;
    applyCamera();
  }

  /** 自动沿路径行走 */
  function followPath(pts, onArrive, onBlocked) {
    if (!pts || pts.length < 2) return;
    state.path = pts;
    state.pathIdx = 1;
    state.following = true;
    state.onArrive = onArrive || null;
    state.onBlocked = onBlocked || null;
    const height = walkingHeight(pts[0][0], pts[0][1]);
    state.pos.set(pts[0][0], EYE + (Number.isFinite(height) ? height : 0), -pts[0][1]);
  }
  function stopFollow() {
    state.following = false;
  }

  function walkingHeight(x, north) {
    const height = level(x, north);
    return state.pos.y < EYE - 1.5 && inSunkenTunnel(plaza, x, north)
      ? -plaza.depth : height;
  }

  function canMove(x, north) {
    if(state.pos.y<EYE-1.5&&portalPiers.some(p=>
      Math.abs(x-p.x)<p.width/2+0.25&&Math.abs(north-p.north)<p.length/2+0.25)) return false;
    const height = walkingHeight(x, north);
    if (!Number.isFinite(height)) return false;
    const current = walkingHeight(state.pos.x, -state.pos.z);
    if (Number.isFinite(current) && Math.abs(height-current) > 0.65) return false;
    if (state.pos.y < EYE - 1.5 && inSunkenTunnel(plaza, x, north)) return true;
    return !blocked(x, north);
  }

  function moveBy(dx, dy) {
    // dx: 右, dy: 前（数据坐标）
    const nx = state.pos.x + dx;
    const nz = state.pos.z - dy;
    const nDataY = -nz;
    if (canMove(nx, nDataY)) {
      state.pos.x = nx; state.pos.z = nz;
      return true;
    }
    // 试着只沿一个轴滑行
    if (canMove(nx, -state.pos.z)) { state.pos.x = nx; return true; }
    if (canMove(state.pos.x, nDataY)) { state.pos.z = nz; return true; }
    return false;
  }

  function update(dt) {
    if (!state.enabled) return;

    if (state.following && state.path) {
      const target = state.path[state.pathIdx];
      const tx = target[0], ty = target[1];
      const cx = state.pos.x, cy = -state.pos.z;
      const dx = tx - cx, dy = ty - cy;
      const d = Math.hypot(dx, dy);
      const step = WALK_SPEED * 1.5 * dt;
      const fraction = d ? Math.min(1, step / d) : 1;
      const nextX = cx + dx * fraction, nextY = cy + dy * fraction;
      if (!canMove(nextX, nextY)) {
        state.following = false;
        state.onArrive = null;
        const callback = state.onBlocked;
        state.onBlocked = null;
        callback?.();
        applyCamera();
        return;
      }
      if (d <= step) {
        state.pos.x = tx; state.pos.z = -ty;
        state.pathIdx++;
        if (state.pathIdx >= state.path.length) {
          state.following = false;
          const cb = state.onArrive;
          state.onArrive = null;
          if (cb) cb();
        }
      } else {
        state.pos.x += (dx / d) * step;
        state.pos.z -= (dy / d) * step;
        // 朝向：three.js 中 yaw=0 朝 -Z（北）
        const want = Math.atan2(-dx, dy);
        let diff = want - state.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        state.yaw += diff * Math.min(1, dt * 6);
        state.pitch += (-0.03 - state.pitch) * Math.min(1, dt * 3);
      }
    } else {
      let fx = 0, fy = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) fy += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) fy -= 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) fx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) fx += 1;
      if (joy.active) { fx += joy.x; fy += joy.y; }
      const len = Math.hypot(fx, fy);
      if (len > 0.01) {
        fx /= Math.max(1, len); fy /= Math.max(1, len);
        const speed = WALK_SPEED * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? RUN_MULT : 1);
        const sin = Math.sin(state.yaw), cos = Math.cos(state.yaw);
        // 前方向量（数据坐标）：yaw=0 时朝北（+y）
        const fwdX = -sin, fwdY = cos;
        const rightX = cos, rightY = sin;
        moveBy((fwdX * fy + rightX * fx) * speed * dt, (fwdY * fy + rightY * fx) * speed * dt);
      }
    }

    // 桥面高度
    const b = onBridge(state.pos.x, -state.pos.z);
    const targetY = b ? EYE + 0.9 + Math.sin((b.t / b.bridge.len + 0.5) * Math.PI) * Math.min(3.2, b.bridge.len * 0.085) : EYE + walkingHeight(state.pos.x, -state.pos.z);
    if (Number.isFinite(targetY)) state.pos.y += (targetY - state.pos.y) * Math.min(1, dt * 8);

    applyCamera();
  }

  function setEnabled(v) {
    state.enabled = v;
    if (!v) { keys.clear(); dragging = false; state.following = false; }
    if (v) applyCamera();
  }

  function setJoystick(x, y, active) {
    joy.x = x; joy.y = y; joy.active = active;
    if (active) state.following = false;
  }

  return {
    state, update, setPosition, setEnabled, followPath, stopFollow, setJoystick,
    get position() { return [state.pos.x, -state.pos.z]; },
    get following() { return state.following; },
  };
}
