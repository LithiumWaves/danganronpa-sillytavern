// node overworld/room3d/assetOverrides.test.mjs
import * as THREE from '../../vendor/three/three.module.min.js';
import { applyAssetOverrides, assetKey, baseMaterial, highlightAsset, listAssets } from './assetOverrides.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }

const plate = new THREE.MeshBasicMaterial({ name: 'bg_101_name_115' });
const plateShadow = new THREE.MeshBasicMaterial({ name: 'bg_101_name_115_shadow' });
const wall = new THREE.MeshBasicMaterial({ name: 'bg_101_wall' });
const geo = new THREE.PlaneGeometry(1, 1);
const model = new THREE.Group();
const mPlate = new THREE.Mesh(geo, plate), mShadow = new THREE.Mesh(geo, plateShadow), mWall = new THREE.Mesh(geo, wall);
model.add(mPlate, mShadow, mWall);

assert(assetKey(plateShadow) === 'bg_101_name_115', 'a shadow goes by its picture\'s name');
const list = listAssets(model);
assert(list.size === 2 && list.get('bg_101_name_115').meshes === 2, `assets listed with their shadows: ${[...list.keys()]}`);

// Hidden in one room: the plate and its shadow, never the shared material.
applyAssetOverrides(THREE, model, { bg_101_name_115: { hidden: true } });
assert(mPlate.material !== plate && mPlate.material.visible === false && mShadow.material.visible === false, 'plate and shadow hidden');
assert(plate.visible === true && plateShadow.visible === true, 'the imported materials are untouched');
assert(mWall.material === wall, 'the rest is left alone');
assert(baseMaterial(mPlate.material) === plate, 'the original is found again');

// The diorama draws a clone: it shares the current materials, and can be
// set for another room without touching the live model.
const copy = model.clone(true);
applyAssetOverrides(THREE, copy, {});
assert(copy.children[0].material === plate && mPlate.material.visible === false, 'the clone is reset on its own');

// Another room with no changes (the same model, every dorm room).
applyAssetOverrides(THREE, model, {});
assert(mPlate.material === plate && mShadow.material === plateShadow, 'back as imported');

// A highlight over a change, then cleared.
applyAssetOverrides(THREE, model, { bg_101_wall: { hidden: true } });
highlightAsset(model, 'bg_101_wall', 0x00ffff);
assert(mWall.material.visible === false && mWall.material.color.getHex() === 0x00ffff, 'highlight keeps the change');
applyAssetOverrides(THREE, model, {});
assert(mWall.material === wall && wall.color.getHex() === 0xffffff, 'highlight cleared, original colour');

console.log('assetOverrides: all tests passed');
