import * as THREE from 'three';

/**
 * 配色与材质。广外大学城校区「橙白为主 + 灰色坡顶」的风格，
 * 卡通化处理：颜色偏明亮，弱化写实细节。
 */
export const PALETTE = {
  orange: 0xcf6f4c, // 广外橙（橙红砖/花岗岩）
  orangeDeep: 0xb85a3a,
  cream: 0xf3ede2, // 白墙
  white: 0xfaf8f4,
  roofGrey: 0x6f757b, // 黛瓦灰
  roofDark: 0x545a60,
  glass: 0x86b4cf,
  glassDark: 0x4f7c99,
  fin: 0xf4f2ee, // 白色竖向遮阳百叶
  stone: 0xb9b3a8, // 石材基座
  gold: 0xe2b33c, // 金色标识
  grass: 0x9ccb83,
  grassDark: 0x7fb46c,
  water: 0x62aed8,
  waterDeep: 0x3f8fbd,
  road: 0xd9d3c7, // 校内铺装
  roadDark: 0x8e949a, // 沥青
  footpath: 0xe6dcc6,
  plazaBrick: 0xc98f6e, // 图书馆前广场砖铺
  plazaLight: 0xe3d2bd,
  track: 0xc8553f, // 塑胶跑道
  fieldGreen: 0x6fae5c,
  courtBlue: 0x4f86b8,
  courtGreen: 0x568b7e,
  courtRed: 0xb96557,
  pool: 0x4fc3e8,
  tree: 0x4f9a4a,
  treeAlt: 0x6db35a,
  trunk: 0x7a5a3c,
  lamp: 0x3a3f45,
  bridge: 0xc9c2b6,
  clockTower: 0xd98a5f,
  clockRoof: 0x5d6368,
};

function canvasTex(w, h, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 4;
  return t;
}

/** 一格 = 一个开间 × 一层。UV 已按「周长/4m、高度/4.5m」铺好。 */
function facadeTile({ wall, win, frame, sill, balcony }) {
  return (g, w, h) => {
    g.fillStyle = wall;
    g.fillRect(0, 0, w, h);
    // 窗
    const mx = w * 0.16, my = h * 0.24;
    const ww = w - mx * 2, wh = h * 0.56;
    g.fillStyle = frame;
    g.fillRect(mx - 3, my - 3, ww + 6, wh + 6);
    g.fillStyle = win;
    g.fillRect(mx, my, ww, wh);
    // 窗棂
    g.fillStyle = frame;
    g.fillRect(mx + ww / 2 - 2, my, 4, wh);
    g.fillRect(mx, my + wh * 0.45, ww, 3);
    // 窗台
    g.fillStyle = sill;
    g.fillRect(mx - 5, my + wh + 3, ww + 10, 5);
    if (balcony) {
      g.fillStyle = balcony;
      g.fillRect(0, h * 0.82, w, h * 0.18);
      g.fillStyle = 'rgba(0,0,0,0.18)';
      for (let i = 0; i < 6; i++) g.fillRect((i + 0.3) * (w / 6), h * 0.84, 3, h * 0.14);
    }
    // 层间线
    g.fillStyle = 'rgba(0,0,0,0.10)';
    g.fillRect(0, h - 4, w, 4);
  };
}

export function createMaterials() {
  const M = {};

  // —— 建筑外立面（带窗格贴图） ——
  M.teaching = new THREE.MeshStandardMaterial({
    map: canvasTex(128, 128, facadeTile({
      wall: '#d47a56', win: '#7fb0cf', frame: '#f6f2ea', sill: '#f6f2ea', balcony: null,
    })),
    roughness: 0.85, metalness: 0.0,
  });
  M.dorm = new THREE.MeshStandardMaterial({
    map: canvasTex(128, 128, facadeTile({
      wall: '#f1ebdf', win: '#7fb0cf', frame: '#d98a66', sill: '#d98a66', balcony: '#e7dccb',
    })),
    roughness: 0.88, metalness: 0.0,
  });
  M.office = new THREE.MeshStandardMaterial({
    map: canvasTex(128, 128, facadeTile({
      wall: '#e9e2d6', win: '#6f9fbe', frame: '#b9b1a4', sill: '#b9b1a4', balcony: null,
    })),
    roughness: 0.88, metalness: 0.0,
  });
  M.hall = new THREE.MeshStandardMaterial({
    map: canvasTex(128, 128, facadeTile({
      wall: '#cf6f4c', win: '#8fbdd6', frame: '#f6f2ea', sill: '#f6f2ea', balcony: null,
    })),
    roughness: 0.85, metalness: 0.0,
  });
  M.art = new THREE.MeshStandardMaterial({
    map: canvasTex(128, 128, facadeTile({
      wall: '#f3ede2', win: '#8fbdd6', frame: '#cf6f4c', sill: '#cf6f4c', balcony: null,
    })),
    roughness: 0.88, metalness: 0.0,
  });
  M.gym = new THREE.MeshStandardMaterial({
    map: canvasTex(128, 128, facadeTile({
      wall: '#e8e4dc', win: '#8fbdd6', frame: '#cf6f4c', sill: '#cf6f4c', balcony: null,
    })),
    roughness: 0.85, metalness: 0.0,
  });
  M.service = new THREE.MeshStandardMaterial({
    map: canvasTex(128, 128, facadeTile({
      wall: '#efe7da', win: '#7fb0cf', frame: '#c2b8a8', sill: '#c2b8a8', balcony: null,
    })),
    roughness: 0.9, metalness: 0.0,
  });
  M.small = new THREE.MeshStandardMaterial({
    map: canvasTex(128, 128, facadeTile({
      wall: '#eee6d9', win: '#7fb0cf', frame: '#c9bfae', sill: '#c9bfae', balcony: null,
    })),
    roughness: 0.9, metalness: 0.0,
  });
  M.tiny = new THREE.MeshStandardMaterial({ color: 0xe4dccd, roughness: 0.92 });

  // —— 纯色 ——
  const flat = (c, r = 0.9, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  M.roofGrey = flat(PALETTE.roofGrey, 0.8);
  M.roofDark = flat(PALETTE.roofDark, 0.8);
  M.orange = flat(PALETTE.orange, 0.85);
  M.orangeDeep = flat(PALETTE.orangeDeep, 0.85);
  M.cream = flat(PALETTE.cream, 0.9);
  M.white = flat(PALETTE.white, 0.85);
  M.stone = flat(PALETTE.stone, 0.9);
  M.sandstone = flat(0xe2bb8a);
  M.gold = flat(PALETTE.gold, 0.35, 0.6);
  M.glass = new THREE.MeshStandardMaterial({
    color: PALETTE.glass, roughness: 0.15, metalness: 0.35, envMapIntensity: 1.0,
  });
  M.glassDark = new THREE.MeshStandardMaterial({
    color: PALETTE.glassDark, roughness: 0.2, metalness: 0.3,
  });
  M.fin = flat(PALETTE.fin, 0.7);
  M.grass = flat(PALETTE.grass, 0.95);
  M.grassDark = flat(PALETTE.grassDark, 0.95);
  M.road = flat(PALETTE.road, 0.95);
  M.roadDark = flat(PALETTE.roadDark, 0.92);
  M.footpath = flat(PALETTE.footpath, 0.95);
  M.plazaBrick = flat(PALETTE.plazaBrick, 0.92);
  M.plazaLight = flat(PALETTE.plazaLight, 0.92);
  M.track = flat(PALETTE.track, 0.9);
  M.fieldGreen = flat(PALETTE.fieldGreen, 0.95);
  M.courtBlue = flat(PALETTE.courtBlue, 0.9);
  M.courtGreen = flat(PALETTE.courtGreen, 0.95);
  M.courtRed = flat(PALETTE.courtRed, 0.96);
  M.pool = flat(PALETTE.pool, 0.25, 0.1);
  M.tree = flat(PALETTE.tree, 0.9);
  M.treeAlt = flat(PALETTE.treeAlt, 0.9);
  M.trunk = flat(PALETTE.trunk, 0.9);
  M.lamp = flat(PALETTE.lamp, 0.6, 0.3);
  M.bridge = flat(PALETTE.bridge, 0.9);
  M.water = new THREE.MeshStandardMaterial({
    color: PALETTE.water, roughness: 0.12, metalness: 0.25,
    transparent: true, opacity: 0.93,
  });
  M.clockTower = flat(PALETTE.clockTower, 0.85);
  M.clockRoof = flat(PALETTE.clockRoof, 0.8);
  M.library = M.teaching;
  M.fieldStripe = flat(0x428257, 0.96);
  M.fieldWhite = flat(0xf8f7e9, 0.9);

  return M;
}

/** 建筑类型 -> 立面材质 */
export function facadeMaterialFor(kind, M) {
  return M[kind] || M.small;
}
