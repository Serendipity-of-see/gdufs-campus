import * as THREE from 'three';

export function buildReference(data) {
  const group = new THREE.Group();
  group.name = 'reference';
  group.visible = false;
  const ref = data.meta.referenceRaster;
  if (!ref) return group;
  const [left, bottom, right, top] = ref.bounds;
  const geometry = new THREE.PlaneGeometry(right - left, top - bottom);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set((left + right) / 2, 0.5, -(bottom + top) / 2);
  group.add(mesh);
  const status = document.getElementById('map-status');
  new THREE.TextureLoader().load(ref.url, (texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    material.map = texture;
    material.needsUpdate = true;
    group.userData.ready = true;
  }, undefined, () => {
    group.userData.failed = true;
    group.visible = false;
    const toggle = document.getElementById('layer-satellite');
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    if (status) status.textContent = '参考影像加载失败，请刷新重试';
  });
  return group;
}
