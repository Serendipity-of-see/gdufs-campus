import * as THREE from 'three';

/**
 * 用 canvas 画一段文字，返回 CanvasTexture。
 * 图书馆立面标识、校名石、校门门楣共用这一套。
 *
 * @param {string} text 文字内容
 * @param {object} o
 *   w / h          画布像素尺寸
 *   font           CSS font 描述串
 *   color          文字颜色
 *   bg             背景色（null = 透明）
 *   vertical       竖排（每字一行）
 *   letterSpacing  横排字距（像素）；0 = 按整串居中绘制
 *   stroke         描边颜色（null = 不描边）
 *   strokeWidth    描边线宽（像素）
 */
export function textPlane(text, opts = {}) {
  const {
    w = 512, h = 128,
    font = 'bold 96px "Noto Sans SC","Microsoft YaHei","PingFang SC",sans-serif',
    color = '#f0c14b', bg = null, vertical = false, letterSpacing = 0,
    stroke = null, strokeWidth = 6,
  } = opts;

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';

  const draw = (ch, x, y) => {
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = strokeWidth;
      g.strokeText(ch, x, y);
    }
    g.fillStyle = color;
    g.fillText(ch, x, y);
  };

  if (vertical) {
    const chars = [...text];
    const step = h / chars.length;
    chars.forEach((ch, i) => draw(ch, w / 2, step * (i + 0.5)));
  } else if (letterSpacing) {
    const chars = [...text];
    const total = chars.length * letterSpacing;
    chars.forEach((ch, i) => draw(ch, w / 2 - total / 2 + letterSpacing * (i + 0.5), h / 2));
  } else {
    draw(text, w / 2, h / 2);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 文字贴片材质（不受光照与色调映射影响，任何角度都清晰可读） */
export function signMaterial(tex) {
  return new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthWrite: false, toneMapped: false,
  });
}

/**
 * 竖直文字贴片（世界坐标）。
 *
 * @param {THREE.Texture} tex
 * @param {number} w  贴片宽（米）
 * @param {number} h  贴片高（米，沿世界 Y）
 * @param {number} x  世界坐标 x
 * @param {number} y  世界坐标 y（中心）
 * @param {number} z  世界坐标 z
 * @param {number} faceDeg 朝向角（度）。0 = 面朝 +Z；等价于 three.js 的 rotation.y。
 *                        文字从正面看始终是「从左到右」，不用额外镜像。
 */
export function signMesh(tex, w, h, x, y, z, faceDeg = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), signMaterial(tex));
  m.position.set(x, y, z);
  m.rotation.y = (faceDeg * Math.PI) / 180;
  return m;
}
