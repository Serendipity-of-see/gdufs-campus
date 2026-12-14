import * as THREE from 'three';

/**
 * 建筑 / 地点名称标签：把世界坐标投影到屏幕，用 DOM 元素显示。
 *  - 俯视图：按「优先级」做屏幕空间避让，标签互相不重叠
 *  - 漫游：只显示附近的标签（140m 内）
 */
export function createLabels(camera, container, picks) {
  const items = [];
  const sight = new THREE.Raycaster();
  const direction = new THREE.Vector3();
  const v = new THREE.Vector3();
  let mode = 'overview';
  let enabled = true;
  let dirty = true, lastWidth = 0, lastHeight = 0, lastOcclusion;
  const lastWorld = new THREE.Matrix4(), lastProjection = new THREE.Matrix4();

  function add({ text, pos, h = 10, priority = 0, onClick }) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'lbl' + (priority >= 2 ? ' lbl-hi' : priority === 1 ? ' lbl-mid' : '');
    el.textContent = text;
    if (onClick) {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
    }
    container.appendChild(el);
    const it = {
      el,
      priority,
      world: new THREE.Vector3(pos[0], h, -pos[1]),
      w: 40,
      hgt: 22,
      shown: true,
      transform: '',
    };
    items.push(it);
    items.sort((a, b) => b.priority - a.priority);
    dirty = true;
    return it;
  }

  /** 量一次标签尺寸（文字固定，只有窗口变化时才需要重算） */
  function measure() {
    const prev = container.style.display;
    container.style.display = '';
    const displays = items.map(it => it.el.style.display);
    for (const it of items) it.el.style.display = '';
    for (const it of items) {
      it.w = it.el.offsetWidth || it.w;
      it.hgt = it.el.offsetHeight || it.hgt;
    }
    items.forEach((it, i) => { it.el.style.display = displays[i]; });
    container.style.display = prev;
    dirty = true;
  }

  function update() {
    const W = container.clientWidth;
    const H = container.clientHeight;
    if (!W || !H) return;
    // Projection must use this frame's camera, before renderer.render updates it.
    camera.updateMatrixWorld();
    if (!dirty && lastOcclusion === picks?.visible && W === lastWidth && H === lastHeight &&
      lastWorld.equals(camera.matrixWorld) && lastProjection.equals(camera.projectionMatrix)) return;
    dirty = false;
    lastOcclusion = picks?.visible;
    lastWidth = W; lastHeight = H;
    lastWorld.copy(camera.matrixWorld); lastProjection.copy(camera.projectionMatrix);
    const placed = [];
    const cam = camera.position;
    for (const it of items) {
      let show = enabled;
      let sx = 0;
      let sy = 0;
      if (show) {
        const d = cam.distanceToSquared(it.world);
        const maxD = mode === 'walk' ? 140 : it.priority >= 2 ? 1700 : it.priority === 1 ? 900 : 520;
        if (d > maxD * maxD) show = false;
      }
      if (show) {
        v.copy(it.world).project(camera);
        if (v.z > 1 || v.z < -1) show = false;
        else {
          sx = (v.x * 0.5 + 0.5) * W;
          sy = (-v.y * 0.5 + 0.5) * H;
          if (sx - it.w / 2 < 4 || sx + it.w / 2 > W - 4 || sy - it.hgt < 4 || sy > H - 4) show = false;
        }
      }
      if (show && picks?.visible && cam.y < 85) {
        direction.subVectors(it.world, cam);
        sight.far = direction.length() - 1;
        sight.set(cam, direction.normalize());
        if (sight.intersectObjects(picks.children, false).length) show = false;
      }
      if (show && mode === 'overview') {
        const x0 = sx - it.w / 2 - 2;
        const x1 = sx + it.w / 2 + 2;
        const y0 = sy - it.hgt - 2;
        const y1 = sy + 2;
        for (const p of placed) {
          if (x0 < p.x1 && x1 > p.x0 && y0 < p.y1 && y1 > p.y0) {
            show = false;
            break;
          }
        }
        if (show) placed.push({ x0, x1, y0, y1 });
      }
      if (show) {
        const transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-100%)`;
        if (transform !== it.transform) it.el.style.transform = it.transform = transform;
      }
      if (show !== it.shown) {
        it.el.style.display = show ? '' : 'none';
        it.shown = show;
      }
    }
  }

  return {
    add,
    update,
    measure,
    setMode(m) {
      if (mode !== m) dirty = true;
      mode = m;
    },
    setEnabled(v) {
      if (enabled !== v) dirty = true;
      enabled = v;
    },
    clear() {
      for (const it of items) it.el.remove();
      items.length = 0;
      dirty = true;
    },
  };
}
