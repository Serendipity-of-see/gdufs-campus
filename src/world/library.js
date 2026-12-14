import * as THREE from 'three';
import { merge } from '../core/geo.js';
import { textPlane, signMaterial as signMat } from '../core/text.js';

/**
 * 广外大学城校区图书馆（精细模型）。
 *
 * 依据实拍照片 + 卫星图 + 官方资料建模，特征如下：
 *  - 6 层，2.8 万㎡，欧陆式风格
 *  - 橙红色砖/花岗岩墙面 + 白色竖向遮阳百叶 + 大面积玻璃幕墙
 *  - 屋顶为大面积悬挑平顶板；西北角有阶梯状三角形屋顶 + 穹顶（"球形构造"）
 *  - 入口门廊有罗马柱；正门上方金色"图书馆 / LIBRARY"，正面右上方校训"明德尚行 学贯中西"
 *  - 石材基座 + 门前台阶；东北侧为开阔的砖铺广场，东南侧临语心湖
 *
 * 局部坐标系：+X 沿立面方向（西北），+Z 朝向广场（东北），+Y 向上。
 * 整体绕 Y 轴旋转后放到世界坐标中。
 */

// 立面法线（数据坐标：东 0.79 / 北 0.61）对应的 three.js 旋转角
export const LIBRARY_ROT_Y = Math.atan2(0.79, -0.61);

const H = 27; // 6 层
const BASE = 1.4; // 基座高度

function box(x0, x1, y0, y1, z0, z1) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

export function buildLibrary(M) {
  const root = new THREE.Group();
  root.name = 'library';

  const add = (geos, mat, cast = true, receive = true) => {
    const g = merge(Array.isArray(geos) ? geos : [geos]);
    if (!g) return null;
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    root.add(m);
    return m;
  };

  // ── 1. 石材基座 + 台阶 ─────────────────────────────
  add(box(-54, 70, 0, BASE, -28, 32), M.stone);
  const steps = [];
  for (let i = 0; i < 4; i++) {
    steps.push(box(-34, -6, 0, BASE - i * 0.32, 32 + i * 1.1, 33.1 + i * 1.1));
  }
  add(steps, M.stone, false);

  // ── 2. 主体：橙红墙体 ─────────────────────────────
  const wall = [];
  // 左端实墙
  wall.push(box(-52, -34, BASE, H, -26, 30));
  // 右端实墙
  wall.push(box(44, 52, BASE, H, -26, 30));
  // 中央墙墩（校训墙）
  wall.push(box(-6, 6, BASE, H + 0.4, -26, 31));
  // 后墙与侧墙（把玻璃开间包起来）
  wall.push(box(-52, 52, BASE, H, -26, -22));
  // 玻璃开间上下的橙红横梁
  wall.push(box(-34, -6, BASE, BASE + 1.2, 22, 29));
  wall.push(box(-34, -6, H - 2.2, H, 22, 29));
  wall.push(box(6, 44, BASE, BASE + 1.2, 22, 29));
  wall.push(box(6, 44, H - 2.2, H, 22, 29));
  // 西北翼（阶梯屋顶塔）
  wall.push(box(52, 68, BASE, H, 6, 30));
  add(wall, M.orange);

  // ── 3. 玻璃幕墙 ───────────────────────────────────
  const glass = [];
  glass.push(box(-34, -6, BASE + 1.2, H - 2.2, 24, 28.6));
  glass.push(box(6, 44, BASE + 1.2, H - 2.2, 24, 28.6));
  // 背面与侧面的横向带形窗
  for (let f = 0; f < 6; f++) {
    const y0 = BASE + 1.6 + f * 4.2;
    glass.push(box(-48, 48, y0, y0 + 2.2, -26.15, -25.8));
    glass.push(box(-52.15, -51.8, y0, y0 + 2.2, -22, 26));
    glass.push(box(51.8, 52.15, y0, y0 + 2.2, -22, 4));
  }
  add(glass, M.glass, false);

  // ── 4. 白色竖向构件 ───────────────────────────────
  const fins = [];
  // 左开间：罗马柱式大柱（5 根）
  for (let i = 0; i < 5; i++) {
    const x = -30.6 + i * 5.6;
    fins.push(box(x - 0.7, x + 0.7, BASE, H, 28.2, 29.8));
    // 柱头
    fins.push(box(x - 1.0, x + 1.0, H - 1.2, H, 28.0, 30.0));
    fins.push(box(x - 1.0, x + 1.0, BASE, BASE + 0.8, 28.0, 30.0));
  }
  // 右开间：密排竖向遮阳百叶
  for (let x = 7.6; x < 43.5; x += 1.7) {
    fins.push(box(x - 0.17, x + 0.17, BASE + 1.2, H - 2.2, 28.5, 29.5));
  }
  // 楼层水平分隔
  for (let f = 1; f < 6; f++) {
    const y = BASE + f * 4.2;
    fins.push(box(-34, -6, y - 0.15, y + 0.15, 28.5, 28.9));
    fins.push(box(6, 44, y - 0.15, y + 0.15, 28.5, 28.9));
  }
  add(fins, M.fin);

  // ── 5. 入口门廊 ───────────────────────────────────
  const porch = [];
  porch.push(box(-32, -8, 7.0, 7.7, 30, 35.5)); // 雨棚
  for (let i = 0; i < 4; i++) {
    const x = -29.5 + i * 6.2;
    porch.push(box(x - 0.55, x + 0.55, BASE, 7.0, 34.2, 35.2));
    porch.push(box(x - 0.85, x + 0.85, 6.4, 7.0, 33.9, 35.5));
    porch.push(box(x - 0.85, x + 0.85, BASE, BASE + 0.6, 33.9, 35.5));
  }
  add(porch, M.white);

  // ── 6. 大悬挑屋面板 ───────────────────────────────
  add(box(-56.5, 72.5, H, H + 0.9, -30.5, 34.5), M.white);
  add(box(-56.5, 72.5, H + 0.9, H + 1.4, -30.5, 34.5), M.roofDark);

  // ── 7. 阶梯状三角形屋顶 + 穹顶（西北翼） ──────────
  const tiers = [];
  let inset = 0, y = H + 1.4;
  for (let i = 0; i < 5; i++) {
    const x0 = 52 + inset, x1 = 68 - inset;
    const z0 = 8 + inset * 1.15, z1 = 30 - inset * 1.15;
    tiers.push(box(x0, x1, y, y + 2.1, z0, z1));
    y += 2.1;
    inset += 1.55;
  }
  add(tiers, M.orange);
  // 穹顶
  const dome = new THREE.SphereGeometry(4.2, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, 0.85, 1);
  dome.translate(60, y, 19);
  add(dome, M.glassDark);

  // ── 8. 标识：图书馆 / LIBRARY / 校训 ──────────────
  const mkPlane = (tex, w, h, x, y, z) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), signMat(tex));
    p.position.set(x, y, z);
    root.add(p);
    return p;
  };
  mkPlane(textPlane('图书馆', { w: 1024, h: 256, font: 'bold 150px "Noto Sans SC","Microsoft YaHei",sans-serif', letterSpacing: 150 }),
    18, 4.5, -20, 10.6, 29.95);
  mkPlane(textPlane('LIBRARY', { w: 1024, h: 200, font: 'bold 120px "Helvetica Neue",Arial,sans-serif', letterSpacing: 120 }),
    13, 2.5, -20, 6.2, 30.02);
  mkPlane(textPlane('明德尚行 学贯中西', {
    w: 256, h: 1536, vertical: true, font: 'bold 130px "Noto Sans SC","Microsoft YaHei",sans-serif',
  }), 3.0, 18, 0, 16.5, 31.05);

  // ── 9. 屋顶设备 / 细节 ────────────────────────────
  add(box(-40, -20, H + 1.4, H + 3.4, -18, -8), M.roofGrey);
  add(box(10, 26, H + 1.4, H + 2.6, -20, -12), M.roofGrey);

  // ── 10. 入口点（用于导航） ────────────────────────
  const entrance = new THREE.Object3D();
  entrance.position.set(-20, 0, 38);
  entrance.name = 'libraryEntrance';
  root.add(entrance);

  root.rotation.y = LIBRARY_ROT_Y;
  return root;
}

/** 图书馆正门的世界坐标（数据坐标 x/y） */
export function libraryEntranceXY() {
  const v = new THREE.Vector3(-20, 0, 38).applyAxisAngle(new THREE.Vector3(0, 1, 0), LIBRARY_ROT_Y);
  return [v.x, -v.z];
}
