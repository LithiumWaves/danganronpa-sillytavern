// node overworld/room3d/blocks.test.mjs
import * as THREE from '../../vendor/three/three.module.min.js';
import { createProbe } from './walkGrid.js';
import { autoCeiling, buildBlockMeshes } from './blocks.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }
const near = (a, b, e) => Math.abs(a - b) < e;

// A 6 x 3 x 8 m room (x 0..6, z 0..8) with a ceiling at 3 m that has a hole,
// and a lamp hanging 0.5 m below it in the middle.
const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const root = new THREE.Group();
const box = (x0, y0, z0, x1, y1, z1) => { const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); root.add(m); };
box(0, -0.1, 0, 6, 0, 8);                              // floor
box(0, 3, 0, 6, 3.1, 3); box(0, 3, 5, 6, 3.1, 8);      // ceiling with a hole at z 3..5
box(-0.1, 0, 0, 0, 3, 8); box(6, 0, 0, 6.1, 3, 8);     // side walls
box(0, 0, -0.1, 6, 3, 0); box(0, 0, 8, 6, 3, 8.1);     // end walls
box(2.8, 2.4, 1.3, 3.2, 2.5, 1.7);                     // a lamp
root.updateMatrixWorld(true);
const probe = createProbe(THREE, root);

const c = autoCeiling(probe, [3, 0, 4], 1);
assert(c && c.kind === 'ceiling', 'a ceiling block');
assert(near(c.pos[1], 3.01, 0.02), 'at the ceiling, not the lamp: ' + c.pos[1]);
assert(near(c.size[0], 6.16, 0.25) && near(c.size[2], 8.16, 0.25), 'covers the room: ' + c.size.map(v => v.toFixed(2)));
assert(near(c.pos[0], 3, 0.1) && near(c.pos[2], 4, 0.1), 'centred on the room');
assert(c.shape.length === 72 && c.shape.every(([x, z]) => Math.abs(x) <= 0.5 + 1e-9 && Math.abs(z) <= 0.5 + 1e-9), 'outline in its box');
// It builds into a mesh spanning the room.
const g = buildBlockMeshes(THREE, [c]);
const bb = new THREE.Box3().setFromObject(g);
assert(near(bb.min.y, 3.01, 0.02) && near(bb.max.x - bb.min.x, c.size[0], 0.05), 'mesh where it should be');
console.log('blocks: auto ceiling ok');
