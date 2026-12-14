/** Verify the published data against the production walker and rendered meshes. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createWalker } from '../src/modes/walk.js';
import { createNavGraph } from '../src/nav/graph.js';
import { buildPlaces } from '../src/core/places.js';
import { buildDetailedLibrary } from '../src/world/libraryDetail.js';
import { buildBuildings } from '../src/world/buildings.js';
import { buildBoundary } from '../src/world/boundary.js';
import { ROAD_SPEC } from '../src/world/ground.js';
import { buildSportsDetails } from '../src/world/sports.js';

const data = JSON.parse(readFileSync(new URL('../public/data/campus.json',import.meta.url)));
globalThis.window = { addEventListener() {} };
// Standalone Node process. No WebGL context needed to intersect triangles.
globalThis.document = { createElement: () => ({
  getContext: () => new Proxy({}, { get: () => () => {} }),
}) };
const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
const M = new Proxy({}, { get: () => material });
const buildings = buildBuildings(data,M);
const library = buildDetailedLibrary(M,data.buildings.find(b=>b.isLib));
const obstacles = [buildings,library,buildBoundary(data,M),buildSportsDetails(data,M)];
const ray = new THREE.Raycaster();
for (const object of obstacles) object.updateMatrixWorld(true);
const surface = data.roads.filter(r => r.tunnel !== 'yes' && !(Number(r.layer)<0));
let samples=0;
for (const r of surface) {
  const width = r.width ?? (ROAD_SPEC[r.type] || ROAD_SPEC.service).w;
  for (let j=1; j<r.pts.length; j++) {
    const [x,y]=r.pts[j-1], [u,v]=r.pts[j];
    const len=Math.hypot(u-x,v-y);
    if (!len) continue;
    for (const k of [0,-0.48,0.48]) {
      const offset=k*width/len;
      ray.set(new THREE.Vector3(x+offset*(v-y),1.65,-y+offset*(u-x)),
        new THREE.Vector3(u-x,0,y-v).normalize());
      ray.far=len;
      const hit=ray.intersectObjects(obstacles,true)[0];
      assert.ok(!hit, `Road ${r.id ?? r.osmId}, segment ${j} hit ${hit?.object.name} at ${hit?.point.toArray()}`);
      samples++;
    }
  }
}
console.log(`${surface.length} surface ways, ${samples} unobstructed line samples at 1.65 m`);

const walker=createWalker(new THREE.PerspectiveCamera(),{addEventListener() {}},data);
walker.setEnabled(true);
const nav=createNavGraph(data);
const places=buildPlaces(data,nav).list.filter(p=>!p.viewOnly);
let arrived=0, shared=0;
for (const a of places) for (const b of places) {
  if (a===b) continue;
  const label=a.name+' → '+b.name;
  const route=nav.route(a.nav,b.nav);
  assert.ok(route, label);
  if (route.pts.length<2) {
    assert.deepEqual(a.nav,b.nav,label);
    shared++;
    continue;
  }
  walker.setPosition(...a.nav);
  let result;
  walker.followPath(route.pts,()=>{result='arrived';},()=>{result='blocked';});
  for(let i=0; i<16000 && !result; i++) walker.update(0.05);
  assert.equal(result,'arrived',label+' at '+walker.position);
  assert.deepEqual(walker.position,b.nav,label);
  arrived++;
}
console.log(`${places.length} destinations, ${arrived} completed walks, ${shared} shared endpoints`);
