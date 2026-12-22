// node overworld/room3d/walkGrid.test.mjs
import * as THREE from '../../vendor/three/three.module.min.js';
import { buildWalkGrid, findFloorAt, moveWithCollision, keepClear, createProbe, placeGroups, nearestCell, bestViewpoint, mainFloorMask, roomViewpoint, gridCacheKey, GRID_VERSION } from './walkGrid.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }

// Axis-aligned boxes as meshes (DoubleSide like imported rooms).
const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const root = new THREE.Group();
function box(x0, y0, z0, x1, y1, z1) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    const m = new THREE.Mesh(g, mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    root.add(m);
}
// 12 x 3 x 8 m hall: floor slab, ceiling slab, 4 outer walls.
box(0, -0.1, 0, 12, 0, 8);
box(0, 3, 0, 12, 3.1, 8);
box(-0.1, 0, 0, 0, 3, 8); box(12, 0, 0, 12.1, 3, 8);
box(0, 0, -0.1, 12, 3, 0); box(0, 0, 8, 12, 3, 8.1);
// Interior wall at x=6 with a 1.4 m doorway at z 3.3..4.7
box(5.95, 0, 0, 6.05, 3, 3.3); box(5.95, 0, 4.7, 6.05, 3, 8); box(5.95, 2.2, 3.3, 6.05, 3, 4.7);
// A desk (top at 0.75 m) in the left room: can't stand under it, can't walk through it
box(2, 0.7, 5, 4, 0.75, 6.5);
box(2, 0, 5, 2.05, 0.7, 6.5); box(3.95, 0, 5, 4, 0.7, 6.5);
// A 0.2 m step platform in the right room
box(9, 0, 1, 11.5, 0.2, 3);
// A 0.4 m stage you can step onto, in the left room
box(0.5, 0, 0.5, 2.5, 0.4, 2);
// A sealed closet (2 m high walls, no door) in the right room corner
box(10, 0, 6, 10.05, 3, 8); box(10, 0, 6, 12, 3, 6.05);
root.updateMatrixWorld(true);

const bbox = new THREE.Box3().setFromObject(root);
const start = findFloorAt(THREE, root, 4, 3, bbox);
assert(start && Math.abs(start.y) < 1e-6, 'floor found under the ceiling: ' + start?.y);

const grid = await buildWalkGrid(THREE, root, { start, box: bbox, u: 1, cellM: 0.5, yieldEvery: 0 });
const at = (x, z) => { const c = nearestCell(grid, x, z); return c && Math.hypot(c[0] - x, c[2] - z) < 0.4 ? c : null; };
const idx = (c) => grid.cells.indexOf(c);

assert(grid.cells.length > 200, 'flood fill covered the rooms: ' + grid.cells.length);
assert(at(9, 4), 'reached the right room through the doorway');
const onStep = at(10, 2);
assert(onStep && Math.abs(onStep[1] - 0.2) < 1e-6, 'stepped up onto the 0.2 m platform');
assert(!at(11, 7), 'sealed closet is unreachable');
assert(grid.cells.every(c => Math.abs(c[0] - 6) > 0.2 || (c[2] > 3.3 && c[2] < 4.7)), 'no cells inside the interior wall except at the doorway');
const underDesk = at(3, 5.75);
assert(!underDesk || !grid.standable[idx(underDesk)], 'cannot stand under the desk');
assert(grid.standable[idx(at(4, 3))], 'open floor is standable');

// Collision: walk straight at the interior wall away from the doorway.
const probe = createProbe(THREE, root);
const p = new THREE.Vector3(5, 0, 1.5);
for (let i = 0; i < 40; i++) moveWithCollision(THREE, probe, p, 0.1, 0, 1);
assert(p.x < 5.95 - 0.25 && p.x > 5.5, 'stopped at the wall: x=' + p.x);
// Diagonal into the wall slides along it.
const s = new THREE.Vector3(5, 0, 1.0);
for (let i = 0; i < 20; i++) moveWithCollision(THREE, probe, s, 0.1, 0.1, 1);
assert(s.z > 2.5 && s.x < 5.95, 'slid along the wall: ' + s.toArray().map(v => v.toFixed(2)));
// Through the doorway.
const d = new THREE.Vector3(5, 0, 4);
for (let i = 0; i < 30; i++) moveWithCollision(THREE, probe, d, 0.1, 0, 1);
assert(d.x > 7, 'walked through the doorway: x=' + d.x);
// Up the step.
const st = new THREE.Vector3(8, 0, 2);
for (let i = 0; i < 20; i++) moveWithCollision(THREE, probe, st, 0.1, 0, 1);
assert(Math.abs(st.y - 0.2) < 1e-6 && st.x > 9.5, 'walked up the step: ' + st.toArray());

// Placement: stable, spaced, in view.
const groups = [{ gid: 'a', size: 1 }, { gid: 'b', size: 2 }, { gid: 'c', size: 1 }];
const view = { pos: [1, 1.6, 4], yaw: -Math.PI / 2, fovDeg: 60 }; // looking +X
const p1 = placeGroups(grid, groups, { seed: 'room1', view });
const p2 = placeGroups(grid, groups, { seed: 'room1', view });
assert(p1.size === 3, 'every group placed');
assert(JSON.stringify([...p1]) === JSON.stringify([...p2]), 'placement is stable for the same seed');
const pts = [...p1.values()];
for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    assert(Math.hypot(pts[i][0] - pts[j][0], pts[i][2] - pts[j][2]) >= 1.29, 'groups spaced apart');
}
assert(pts.every(q => q[0] > 1), 'groups are in front of the camera');
const fixed = placeGroups(grid, [{ gid: 'f', size: 1, fixed: [9, 4] }], { seed: 'x' });
assert(fixed.get('f')[0] === 9 && fixed.get('f')[2] === 4, 'fixed position kept');

// Default viewpoint: inside the rooms, clear of walls, facing a long view.
const vp = bestViewpoint(THREE, probe, grid, 1);
assert(vp && vp.pos[0] > 0.4 && vp.pos[0] < 11.6 && vp.pos[2] > 0.4 && vp.pos[2] < 7.6, 'viewpoint inside: ' + vp?.pos);
const look = probe.cast(vp.pos[0], vp.pos[1] + 1.5, vp.pos[2], -Math.sin(vp.yaw), 0, -Math.cos(vp.yaw), 100);
assert(look && look.distance > 5, 'faces a long clear view: ' + look?.distance);

// Main floor: the stage top (0.4 m) and cells against walls are left out.
const mask = mainFloorMask(grid, 0, 1);
const onStage = at(1.5, 1.2);
assert(onStage && Math.abs(onStage[1] - 0.4) < 1e-6, 'stage is walkable: ' + onStage);
assert(!mask[idx(onStage)], 'stage is not main floor');
const byWall = at(0.25, 6);
assert(!byWall || !mask[idx(byWall)], 'cell against a wall is not interior');
assert(mask[idx(at(4, 3))], 'open floor is main floor');
// Placement only uses main floor.
const placed = placeGroups(grid, [{ gid: 'x', size: 1 }, { gid: 'y', size: 1 }, { gid: 'z', size: 1 }], { seed: 's', mask });
for (const p of placed.values()) assert(mask[idx(nearestCell(grid, p[0], p[2]))], 'placed on main floor: ' + p);

// Room view: near an edge, 2.2 m up, facing the middle, top of view below level.
const rv = roomViewpoint(grid, mask, 1, { fovDeg: 45, heightM: 2.2 });
assert(rv && Math.abs(rv.pos[1] - 2.2) < 0.25, 'camera 2.2 m up: ' + rv?.pos);
assert(rv.pitch < -45 / 2 * Math.PI / 180, 'top of view below level: ' + rv.pitch);
const topRay = probe.cast(rv.pos[0], rv.pos[1], rv.pos[2], -Math.sin(rv.yaw) * Math.cos(rv.pitch + 22.5 * Math.PI / 180), Math.sin(rv.pitch + 22.5 * Math.PI / 180), -Math.cos(rv.yaw) * Math.cos(rv.pitch + 22.5 * Math.PI / 180), 100);
assert(!topRay || topRay.point.y < 2.9, 'top of view never hits the 3 m ceiling: ' + topRay?.point?.y);
// Cache key changes with version, floor and scale.
assert(gridCacheKey('m1', 0, 1.33) !== gridCacheKey('m1', 0, 1.5), 'key has scale');
assert(gridCacheKey('m1', 0, 1.33).includes('v' + GRID_VERSION), 'key has version');

// Eye-height variant with a fixed tilt, as the scene uses.
const eye = roomViewpoint(grid, mask, 1, { fovDeg: 45, pitch: -0.08 });
assert(eye && Math.abs(eye.pos[1] - 1.6) < 0.25 && eye.pitch === -0.08, 'eye-height room view: ' + eye?.pos);

console.log('walkGrid: all tests passed');

// keepClear pushes a walker out of a wall beside them (not only ahead).
{
    const probe = createProbe(THREE, root);
    const pos = new THREE.Vector3(0.15, 0, 4);           // 0.15 m from the x=0 wall
    keepClear(probe, pos, 1, 0.45);
    assert(pos.x > 0.4 && pos.x < 0.5, 'pushed off the side wall: ' + pos.x);
    assert(Math.abs(pos.z - 4) < 0.05, 'not moved along the wall: ' + pos.z);
    const free = new THREE.Vector3(3, 0, 3);
    keepClear(probe, free, 1, 0.45);
    assert(free.x === 3 && free.z === 3, 'open floor left alone');
    console.log('walkGrid: keepClear ok');
}

// The baked probe hits exactly what a plain raycast over the meshes hits.
{
    const probe = createProbe(THREE, root);
    const rc = new THREE.Raycaster();
    let rnd = 7;
    const r = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
    let checked = 0, hitsSeen = 0;
    for (let i = 0; i < 400; i++) {
        const o = new THREE.Vector3(r() * 12, r() * 3, r() * 8);
        const d = new THREE.Vector3(r() - 0.5, (r() - 0.5) * 0.6, r() - 0.5).normalize();
        const far = 0.5 + r() * 10;
        rc.set(o, d); rc.near = 0; rc.far = far;
        const ref = rc.intersectObject(root, true)[0] || null;
        const got = probe.cast(o.x, o.y, o.z, d.x, d.y, d.z, far);
        assert(!!ref === !!got, `hit agreement on ray ${i}`);
        if (ref) {
            assert(Math.abs(ref.distance - got.distance) < 1e-4, `distance on ray ${i}: ${ref.distance} vs ${got.distance}`);
            hitsSeen++;
        }
        checked++;
    }
    assert(hitsSeen > 50, 'enough rays hit something: ' + hitsSeen);
    console.log(`walkGrid: baked probe matches raycasting (${checked} rays, ${hitsSeen} hits)`);
}
