import { libraryEntranceXY } from '../world/library.js';
import { groundRings, pointInPolygon } from './spatial.js';

/**
 * 「地点」= 导航可选的预设目的地 / 起点。
 * 数据来源：campus.json 里的预设 POI + OSM 中有名字的建筑。
 * 每个地点带两个坐标：
 *   pos —— 标签/详情用的位置（建筑中心或 POI 位置）
 *   nav —— 导航用的位置（就近吸附到校内路网节点，避免路径穿过建筑）
 */

export const KIND_LABEL = {
  library: '图书馆',
  landmark: '地标',
  lake: '水景',
  gate: '校门',
  sports: '运动场地',
  service: '生活服务',
  building: '建筑',
  teaching: '教学楼',
  dorm: '学生宿舍',
  office: '办公楼',
  hall: '礼堂 / 报告厅',
  art: '艺术楼',
  gym: '体育馆',
  small: '建筑',
  tiny: '建筑',
};

const GROUPS = [
  ['地标与常用', ['library', 'landmark', 'lake', 'gate', 'service']],
  ['教学科研', ['teaching', 'hall', 'art', 'office']],
  ['运动场地', ['sports', 'gym']],
  ['生活住宿', ['dorm', 'small', 'tiny', 'building']],
];

export function groupOf(kind) {
  for (const [name, kinds] of GROUPS) {
    if (kinds.includes(kind)) return name;
  }
  return '其他';
}

function defaultDesc(b) {
  const floors = b.floors || Math.max(1, Math.round((b.height || 9) / 4.5));
  switch (b.kind) {
    case 'teaching':
      return `教学建筑，模型估计约 ${floors} 层。轮廓参考地图数据，立面与高度为示意。`;
    case 'dorm':
      return `学生公寓，模型约 ${floors} 层。${b.holes?.length ? '楼翼围合出中央天井。' : ''}阳台和窗格参照宿舍照片估建，楼号牌用于地图识别。`;
    case 'office':
      return `${floors} 层办公楼。`;
    case 'hall':
      return `${floors} 层礼堂 / 报告厅，可容纳大型活动。`;
    case 'art':
      return `${floors} 层艺术类教学与排练用房。`;
    case 'gym':
      return `体育场馆，${floors} 层。`;
    case 'service':
      return `校内生活服务用房，${floors} 层。`;
    default:
      return `校园建筑，约 ${floors} 层。轮廓由地图数据自动提取，未标注名称。`;
  }
}

export function matchesPlace(place, query) {
  const key = query.trim().toLowerCase();
  return !key || [place.name, ...(place.aliases || []), place.desc || ''].some(value => value.toLowerCase().includes(key));
}

export function buildPlaces(data, nav) {
  const list = [];
  const byBuildingId = new Map();
  const seenNames = new Set();

  const navPosOf = (p) => {
    const parts = (data.campusPolys || []).filter(part => pointInPolygon(p[0], p[1], part.outer));
    const n = nav.nearestNode(p[0], p[1], 260, (node, index) =>
      nav.isInMainNetwork(index) && (!parts.length || parts.some(part => pointInPolygon(node[0], node[1], part.outer))) &&
      !data.buildings.some(b =>
        (groundRings(b).some(ring => pointInPolygon(...node, ring)) && !(b.holes || []).some(h => pointInPolygon(...node, h))) ||
        (b.groundColumns || []).some(poly => pointInPolygon(...node, poly))) &&
      !data.waters.some(w => pointInPolygon(node[0], node[1], w.poly)));
    return n ? [nav.nodes[n.index][0], nav.nodes[n.index][1]] : [p[0], p[1]];
  };

  const named = data.buildings.filter((b) => b.name);
  const byName = new Map(named.map((b) => [b.name, b]));

  // 1) 预设 POI（图书馆、语心湖、钟楼、校门、运动场、生活服务点…）
  for (const p of data.pois) {
    const b = byName.get(p.name) || null;
    const pos = b ? b.center : p.pos;
    const place = {
      id: 'poi-' + p.name,
      name: p.name,
      aliases: p.aliases || b?.aliases,
      kind: p.kind,
      desc: p.desc,
      pos,
      building: b,
      structureId: p.structureId,
      exteriorView: p.exteriorView || b?.exteriorView,
      viewOnly: Boolean(p.viewOnly || b?.viewOnly),
      labelH: p.name === '钟楼' ? (data.landmarks.clockTower.height + 4) : b?.isLib ? 42 : b ? (b.height || 9) + 5 : p.labelHeight ?? (p.kind === 'lake' ? 3 : 9),
      priority: ['library', 'landmark', 'lake', 'gate'].includes(p.kind) ? 2 : 1,
      preset: true,
    };
    place.nav = place.viewOnly ? null : navPosOf(p.nav || (p.name === '图书馆' ? libraryEntranceXY() : pos));
    list.push(place);
    seenNames.add(p.name);
    if (b) byBuildingId.set(b.id, place);
  }

  // 2) 有名字但不在 POI 里的建筑（教学楼C栋、北苑宿舍群…）
  for (const b of named) {
    if (seenNames.has(b.name)) continue;
    seenNames.add(b.name);
    const place = {
      id: 'b-' + b.id,
      name: b.name,
      aliases: b.aliases,
      kind: b.kind,
      desc: b.entry ? '从南侧入口上台阶，穿过一楼架空层即可进入钟楼庭院。通道与台阶尺寸为估算。' : b.nameSource ? '名称和位置已根据校园导览核对。地图路线终点为附近道路参考点。' : defaultDesc(b),
      pos: b.center,
      building: b,
      exteriorView: b.exteriorView,
      viewOnly: Boolean(b.viewOnly),
      labelH: (b.height || 9) + 5,
      priority: b.entry ? 2 : b.nameSource ? 1 : 0,
      preset: true,
    };
    place.nav = place.viewOnly ? null : navPosOf(b.entry || b.center);
    list.push(place);
    byBuildingId.set(b.id, place);
  }

  // 3) 点击任意建筑（含无名的）时临时生成一个地点
  function placeOfBuilding(b) {
    let p = byBuildingId.get(b.structureId) || byBuildingId.get(b.id);
    if (p) return p;
    const floors = b.floors || Math.max(1, Math.round((b.height || 9) / 4.5));
    p = {
      id: 'b-' + b.id,
      name: b.name || `${KIND_LABEL[b.kind] || '建筑'}（未命名）`,
      kind: b.kind,
      desc: b.name ? defaultDesc(b) : `${KIND_LABEL[b.kind] || '建筑'}，约 ${floors} 层。轮廓由地图数据自动提取，未标注名称。`,
      pos: b.center,
      building: b,
      labelH: (b.height || 9) + 5,
      priority: 0,
      preset: false,
    };
    p.nav = navPosOf(b.center);
    byBuildingId.set(b.id, p);
    return p;
  }

  return { list, placeOfBuilding, navPosOf };
}
