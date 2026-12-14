import * as THREE from 'three';

export function createShadowFocus(sun, shadowMap) {
  let last = null;
  return (cx, cz, radius = 260) => {
    if (last && Math.abs(cx - last[0]) < 0.05 && Math.abs(cz - last[1]) < 0.05 && Math.abs(radius - last[2]) < 0.1) return;
    last = [cx, cz, radius];
    sun.target.position.set(cx, 0, cz);
    sun.position.set(cx - 420, 620, cz + 380);
    const cam = sun.shadow.camera;
    cam.left = -radius;
    cam.right = radius;
    cam.top = radius;
    cam.bottom = -radius;
    cam.near = 50;
    cam.far = 1800;
    cam.updateProjectionMatrix();
    shadowMap.needsUpdate = true;
  };
}

/**
 * 场景基础：渲染器、相机、光照、天空。
 * 卡通低多边形风格：柔和的半球光 + 一盏带阴影的平行光。
 */
export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xcfe6f5);
  scene.fog = new THREE.Fog(0xcfe6f5, 900, 2600);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 5000);

  // 光照
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a9a7a, 1.15);
  hemi.position.set(0, 300, 0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff4e0, 2.1);
  sun.position.set(-420, 620, 380);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.6;
  scene.add(sun);
  scene.add(sun.target);

  // 阴影相机跟随视点，保证俯视/漫游时阴影都有足够精度
  const updateShadowFocus = createShadowFocus(sun, renderer.shadowMap);
  const invalidateShadows = () => { renderer.shadowMap.needsUpdate = true; };
  updateShadowFocus(0, 0);

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  return { renderer, scene, camera, sun, hemi, updateShadowFocus, invalidateShadows, resize };
}

/** 是否为移动端（用于决定是否显示虚拟摇杆、是否开指针锁定） */
export function isTouchDevice() {
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches
  );
}
