import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';

/**
 * 俯视图（斜向下）：MapControls 支持旋转 / 平移 / 缩放，桌面鼠标与手机双指都可用。
 */
export function createOverview(camera, dom) {
  const controls = new MapControls(camera, dom);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.minDistance = 40;
  controls.maxDistance = 2400;
  controls.maxPolarAngle = Math.PI * 0.46; // 不允许钻到地面以下
  controls.minPolarAngle = 0.05;
  controls.zoomSpeed = 0.9;
  controls.rotateSpeed = 0.6;
  controls.panSpeed = 0.9;
  controls.touches = {
    ONE: THREE.TOUCH.PAN,
    TWO: THREE.TOUCH.DOLLY_ROTATE,
  };

  // 默认视角：从东北方向（图书馆正面广场一侧）斜向下看
  const HOME = { target: new THREE.Vector3(45, 0, 80), pos: new THREE.Vector3(420, 660, 720) };
  camera.position.copy(HOME.pos);
  controls.target.copy(HOME.target);
  controls.update();

  // 平滑飞行
  let fly = null;
  function flyTo(target, distance = 240, polar = 0.9, azimuth = null, dur = 1.2) {
    const from = camera.position.clone();
    const fromT = controls.target.clone();
    const dir = new THREE.Vector3().subVectors(from, fromT);
    const sph = new THREE.Spherical().setFromVector3(dir);
    const toSph = new THREE.Spherical(distance, polar, azimuth ?? sph.theta);
    const to = new THREE.Vector3().setFromSpherical(toSph).add(target);
    fly = { t: 0, dur, from, fromT, to, toT: target.clone() };
  }
  function home() {
    const dir = new THREE.Vector3().subVectors(HOME.pos, HOME.target);
    const sph = new THREE.Spherical().setFromVector3(dir);
    flyTo(HOME.target.clone(), sph.radius, sph.phi, sph.theta, 1.1);
  }

  function update(dt) {
    if (fly) {
      fly.t = Math.min(1, fly.t + dt / fly.dur);
      const k = fly.t < 0.5 ? 2 * fly.t * fly.t : 1 - Math.pow(-2 * fly.t + 2, 2) / 2;
      camera.position.lerpVectors(fly.from, fly.to, k);
      controls.target.lerpVectors(fly.fromT, fly.toT, k);
      if (fly.t >= 1) fly = null;
    }
    controls.update();
  }

  function setEnabled(v) {
    controls.enabled = v;
    if (!v) fly = null;
  }

  return { controls, update, flyTo, home, setEnabled, HOME };
}
