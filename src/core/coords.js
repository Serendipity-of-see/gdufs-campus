/**
 * 坐标换算：数据里是「局部米制，x 向东，y 向北」，three.js 里 y 轴朝上。
 * 约定：world.x = 数据 x（东），world.z = -数据 y（北 = -z），world.y = 高度。
 */
export function toWorld(x, y, h = 0) {
  return [x, h, -y];
}

/** 数据坐标的二维点 -> three.js 的 [x, z] */
export function p2(x, y) {
  return [x, -y];
}

/** 绕 Y 轴的朝向角（弧度），用于把「数据里的方位角」转成 three.js 的 rotation.y */
export function headingToRotY(degFromEastCCW) {
  // 数据里角度从正东逆时针量；three.js 中 rotation.y 正方向是逆时针（从上往下看 x->-z）
  return (degFromEastCCW * Math.PI) / 180;
}
