import * as THREE from 'three';
import { ribbon } from '../core/geo.js';
import { inSunkenTunnel, sunkenBounds, sunkenHeight } from '../world/sunkenPlaza.js';

/**
 * 路径高亮：地面上的发光箭头带 + 起点/终点标记。
 * 贴图沿路径方向滚动，形成「流动」效果。
 */
export function createPathRenderer(scene, data = {}) {
  const plaza = sunkenBounds(data);
  const group = new THREE.Group();
  group.name = 'navPath';
  scene.add(group);

  // 箭头贴图
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#18c37d';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(10, 40); g.lineTo(32, 12); g.lineTo(54, 40); g.lineTo(40, 40);
  g.lineTo(32, 28); g.lineTo(24, 40); g.closePath();
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;

  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0.95, depthWrite: false,
    toneMapped: false, side: THREE.DoubleSide,
  });
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x0c7a4c, transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false,
  });

  let mesh = null, halo = null;
  let markers = [];

  function clear() {
    for (const m of [mesh, halo]) {
      if (m) { group.remove(m); m.geometry.dispose(); }
    }
    mesh = halo = null;
    for (const m of markers) {
      group.remove(m);
      m.traverse(part => {
        part.geometry?.dispose();
        part.material?.dispose();
      });
    }
    markers = [];
  }

  function pin(color, label) {
    const g2 = new THREE.Group();
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(1.5, 4.2, 16),
      new THREE.MeshStandardMaterial({ color, roughness: 0.4, emissive: color, emissiveIntensity: 0.25 }),
    );
    cone.rotation.x = Math.PI;
    cone.position.y = 5.4;
    g2.add(cone);
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(1.9, 20, 14),
      new THREE.MeshStandardMaterial({ color, roughness: 0.3, emissive: color, emissiveIntensity: 0.35 }),
    );
    ball.position.y = 8.2;
    g2.add(ball);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 3.2, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, side: THREE.DoubleSide, toneMapped: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.9;
    g2.add(ring);
    g2.userData.label = label;
    return g2;
  }

  /** @param {Array<[number,number]>} pts 数据坐标折线 */
  function setPath(pts, fromXY, toXY) {
    clear();
    if (!pts || pts.length < 2) return;
    // Keep navigation above the satellite reference plane (0.5 m).
    const geo = ribbon(pts, 3.2, 0.9);
    const haloGeo = ribbon(pts, 5.4, 0.85);
    if (!geo) return;
    // Place the arrows on the actual stair flights and below the tunnel roof.
    // Only descend through the middle of the tunnel on a route using a portal.
    const underground = plaza?.tunnelAxis?.some(p => pts.some(q => Math.hypot(p[0]-q[0],p[1]-q[1]) < 1));
    for (let i=0; plaza && i<pts.length; i++) {
      const [x,north] = pts[i];
      const offset = underground && inSunkenTunnel(plaza,x,north)
        ? -plaza.depth : sunkenHeight(plaza,x,north);
      for (const geom of [geo,haloGeo]) {
        const pos = geom.attributes.position;
        for (const k of [i*2,i*2+1]) pos.setY(k,pos.getY(k)+offset);
      }
    }
    mesh = new THREE.Mesh(geo, mat);
    halo = new THREE.Mesh(haloGeo, haloMat);
    group.add(halo, mesh);

    const a = pin(0x2f7df0, '起点');
    a.position.set(fromXY[0], 0, -fromXY[1]);
    const b = pin(0xe8453c, '终点');
    b.position.set(toXY[0], 0, -toXY[1]);
    group.add(a, b);
    markers = [a, b];
  }

  function update(t) {
    tex.offset.y = -((t * 0.9) % 1);
    for (const m of markers) {
      const s = 1 + Math.sin(t * 3.2) * 0.08;
      m.scale.set(s, s, s);
      m.children[0].position.y = 5.4 + Math.sin(t * 2.4) * 0.35;
      m.children[1].position.y = 8.2 + Math.sin(t * 2.4) * 0.35;
    }
  }

  /** 漫游时人就在起点上，起点标记会糊住视野，可以单独隐藏 */
  function setStartVisible(v) {
    if (markers[0]) markers[0].visible = v;
  }

  return { setPath, clear, update, group, setStartVisible };
}
