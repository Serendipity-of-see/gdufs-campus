import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { buildDetailedLibrary, libraryGround } from '../src/world/libraryDetail.js';
import { libraryEntranceXY, LIBRARY_ROT_Y } from '../src/world/library.js';
import { buildPlaces } from '../src/core/places.js';
import { createNavGraph } from '../src/nav/graph.js';
import { createWalker } from '../src/modes/walk.js';
import { buildRoads } from '../src/world/ground.js';
import { buildTrees } from '../src/world/decor.js';

const data=JSON.parse(readFileSync(new URL('../public/data/campus.json',import.meta.url)));
const library=data.buildings.find(b=>b.isLib);
const M=new Proxy({}, {get:()=>new THREE.MeshBasicMaterial()});
const nav=createNavGraph(data);
const places=buildPlaces(data,nav).list;
const at=name=>places.find(p=>p.name===name).nav;
const world=(x,z)=>{
  const v=new THREE.Vector3(x,0,z).applyAxisAngle(new THREE.Vector3(0,1,0),LIBRARY_ROT_Y);
  return [v.x,-v.z];
};

test('library keeps its original entrance, shares its outline and models the photographed bays',()=>{
  const saved=globalThis.document;
  globalThis.document={createElement:()=>({getContext:()=>({fillText(){},strokeText(){},fillRect(){}})})};
  try {
    const model=buildDetailedLibrary(M,library);
    model.updateMatrixWorld(true);
    const v=model.getObjectByName('libraryEntrance').getWorldPosition(new THREE.Vector3());
    const [east,north]=libraryEntranceXY();
    assert.ok(Math.hypot(v.x-east,-v.z-north)<0.001);
    assert.ok(Math.hypot(at('图书馆')[0]-east,at('图书馆')[1]-north)<5);
    library.localXZ.forEach(([x,z],i)=>{
      const [a,b]=world(x,z);
      assert.ok(Math.hypot(a-library.poly[i][0],b-library.poly[i][1])<0.01);
    });
    for(const name of ['round-columns','three-awnings','door-hardware','stainless-handrails',
      'lake-louvres','lake-steps','vertical-shades','stepped-pavilion','dome-and-skylights']){
      assert.ok(model.getObjectByName('library-'+name),name);
    }
    for(const mesh of model.children.filter(c=>c.isMesh)) {
      mesh.geometry.computeBoundingBox();
      assert.ok(Number.isFinite(mesh.geometry.boundingBox.max.length()),mesh.name);
    }
    const direction=new THREE.Vector3(0,0,-1).transformDirection(model.matrixWorld);
    for(const x of [-33.5,-24.5,-15.5,-6.5]){
      // Sample the shaft halfway between the 18.00 and 19.64 m collars.
      const ray=new THREE.Raycaster(model.localToWorld(new THREE.Vector3(x,18.82,39)),direction);
      assert.equal(ray.intersectObject(model,true)[0].object.name,'library-round-columns');
    }
  } finally {globalThis.document=saved;}
});

test('tree trunks stay off the library stairs and the central approach rises to the doors',()=>{
  const trees=buildTrees(data,M).children[0], matrix=new THREE.Matrix4();
  for (let i=0;i<trees.count;i++){
    trees.getMatrixAt(i,matrix);
    const p=new THREE.Vector3().setFromMatrixPosition(matrix);
    assert.equal(libraryGround(p.x,-p.z),0);
  }
  for(let i=0;i<8;i++){
    const height=libraryGround(...world(-20,32.32+i*0.64));
    assert.ok(Math.abs(height-(1.4-i*0.15))<0.001);
  }
});

test('A gate to the real grass field uses the bridge and ends beyond the water',()=>{
  const bridge=data.roads.find(r=>r.id==='sports-bridge');
  assert.ok(buildRoads({roads:[bridge]},M).getObjectByName('sports-bridge'));
  const route=nav.route(at('A座门'),at('真草场'));
  for(const [x,y] of bridge.pts){
    assert.ok(route.pts.some(p=>Math.hypot(p[0]-x,p[1]-y)<0.02));
  }
  assert.deepEqual(at('真草场'),bridge.pts.at(-1));
});

test('library walks in both directions via the teaching area, tunnel, dorms and sports zone',()=>{
  const saved=globalThis.window;
  globalThis.window={addEventListener(){}};
  try {
    const walker=createWalker(new THREE.PerspectiveCamera(),{addEventListener(){}},data);
    walker.setEnabled(true);
    for(const place of ['教学楼A栋','师苑1栋','8栋','11栋','体育馆','正大门','4号门']){
      const path=nav.route(at('图书馆'),at(place)).pts;
      for(const pts of [path,[...path].reverse()]){
        let outcome;
        walker.setPosition(...pts[0]);
        walker.followPath(pts,()=>{outcome='arrived';},()=>{outcome='blocked';});
        for(let k=0;k<16000 && !outcome;k++) walker.update(0.05);
        assert.equal(outcome,'arrived',place+' '+walker.position);
        assert.deepEqual(walker.position,pts.at(-1));
      }
    }
  } finally {globalThis.window=saved;}
});
