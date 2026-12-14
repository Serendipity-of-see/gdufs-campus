import * as THREE from 'three';

export function createMapTools({ data, camera, overview, labels, scene, setMode, invalidateShadows }) {
  const $ = (id) => document.getElementById(id);
  const byName = (name) => scene.getObjectByName(name);
  const layers = {
    buildings: ['buildings', 'library', 'clockTower'],
    trees: ['trees', 'lamps'],
    satellite: ['reference'],
  };
  for (const [key, names] of Object.entries(layers)) {
    $(`layer-${key}`).addEventListener('change', (e) => {
      if (key === 'satellite' && e.target.checked && byName('reference')?.userData.failed) {
        e.target.checked = false;
        return;
      }
      for (const name of names) {
        const group = byName(name);
        if (group) group.visible = e.target.checked;
      }
      if (key === 'satellite') $('map-status').textContent = e.target.checked ? '历史卫星参考 · Esri World Imagery' : '校园模型 · 位置与高度部分近似';
      if (key === 'satellite') {
        // The reference must remain readable rather than fight the synthetic
        // ground decorations and surfaces for depth-buffer precision.
        for (const name of ['water', 'roads', 'leisure', 'sportsDetails', 'plaza', 'sunken-plaza', 'bridges', 'boundary']) {
          const group = byName(name);
          if (group) group.visible = !e.target.checked;
        }
      }
      if (key === 'buildings') byName('pickProxies').visible = e.target.checked;
      invalidateShadows?.();
    });
  }
  $('layer-labels').addEventListener('change', (e) => labels.setEnabled(e.target.checked));
  function north(topDown = false) {
    setMode('overview');
    overview.flyTo(overview.controls.target, camera.position.distanceTo(overview.controls.target), topDown ? 0.01 : 0.65, 0, 0.8);
  }
  $('btn-north').addEventListener('click', () => north());
  $('btn-plan').addEventListener('click', () => north(true));
  $('btn-campus').addEventListener('click', () => {
    setMode('overview');
    const pts = data.campusPolys.flatMap(p => p.outer);
    const box = new THREE.Box3().setFromPoints(pts.map(([x, y]) => new THREE.Vector3(x, 0, -y)));
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const span = Math.max(size.z, size.x / camera.aspect);
    overview.flyTo(center, Math.min(2300, span / (2 * Math.tan(camera.fov * Math.PI / 360)) * 1.25), 0.28, 0, 1);
  });
  for (const [id, factor] of [['btn-zoom-in', 0.7], ['btn-zoom-out', 1.4]]) {
    $(id).addEventListener('click', () => {
      setMode('overview');
      const d = camera.position.clone().sub(overview.controls.target);
      const sph = new THREE.Spherical().setFromVector3(d);
      overview.flyTo(overview.controls.target, THREE.MathUtils.clamp(sph.radius * factor, 40, 2400), sph.phi, sph.theta, 0.5);
    });
  }
  let lastUpdate = 0;
  const down = new THREE.Vector3(0, -1, 0);
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  return {
    update(time) {
      if (time - lastUpdate < 0.15) return;
      lastUpdate = time;
      const direction = camera.getWorldDirection(down);
      const heading = Math.atan2(direction.x, -direction.z);
      $('north-arrow').style.transform = `rotate(${-heading}rad)`;
      ray.setFromCamera(new THREE.Vector2(-0.05, 0), camera);
      const hitA = ray.ray.intersectPlane(plane, a);
      ray.setFromCamera(new THREE.Vector2(0.05, 0), camera);
      const hitB = ray.ray.intersectPlane(plane, b);
      if (!hitA || !hitB) return;
      const metersPerPixel = a.distanceTo(b) / (window.innerWidth * 0.05);
      const targetMeters = metersPerPixel * 100;
      const power = 10 ** Math.floor(Math.log10(targetMeters));
      const length = [1, 2, 5, 10].map(v => v * power).find(v => v >= targetMeters) || power;
      $('scale-bar').style.width = `${length / metersPerPixel}px`;
      $('scale-label').textContent = length >= 1000 ? `${length / 1000} km` : `${length} m`;
    },
  };
}
