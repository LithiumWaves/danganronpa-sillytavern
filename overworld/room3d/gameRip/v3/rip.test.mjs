// node overworld/room3d/gameRip/v3/rip.test.mjs
// A Killing Harmony room end to end through ../rip.js: a .cpk built in
// memory with a stage pack (.srd/.srdi/.srdv, compressed) and a script pack.
import { buildCpk } from './cpk.js';
import { buildSpc, wrapCmp } from './spc.js';
import { buildSrd } from './srd.js';
import { scanGameArchive, loadRoom, assembleRoom, describeArchive, describeRoom, roomFileBytes } from '../rip.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }

const bc1 = (c) => { const b = new Uint8Array(8 * 4); for (let i = 0; i < 4; i++) { b[i * 8] = c & 255; b[i * 8 + 1] = c >> 8; b[i * 8 + 2] = c & 255; b[i * 8 + 3] = c >> 8; } return b; };
const floor = buildSrd({
    meshName: 'floor', positions: [0, 0, 0, 4, 0, 0, 4, 0, 4, 0, 0, 4], uvs: [0, 0, 1, 0, 1, 1, 0, 1], tris: [0, 1, 2, 0, 2, 3],
    texture: { name: 'yuka.tga', width: 8, height: 8, format: 0x0f, data: bc1(0x07e0) },
});
const stage = wrapCmp(buildSpc([
    { name: 'room.srd', data: floor.srd, compress: true },
    { name: 'room.srdi', data: floor.srdi },
    { name: 'room.srdv', data: floor.srdv, compress: true },
]));
const script = buildSpc([{ name: 'c01.wrd', data: new Uint8Array(64) }]);
const cpk = new Blob([buildCpk([
    { path: 'stage/st01_classroom.spc', data: stage, compress: true },
    { path: 'wrd_script/c01.spc', data: script },
])]);
cpk.name = 'partition_data_win.cpk';

const scan = await scanGameArchive(cpk);
assert(scan.game === 'v3' && scan.rooms.length === 1, 'one room pack picked');
const room = scan.rooms[0];
assert(room.pak === 'stage/st01_classroom' && room.name === 'st01_classroom' && room.fileName === 'v3/stage/st01_classroom.spc', 'room path');
const loaded = await loadRoom(cpk, scan, room);
assert(loaded.parts.length === 1 && loaded.parts[0].fileName === 'room.srd' && loaded.parts[0].base, 'room.srd is the part');
assert(loaded.parts[0].model.stats.triangles === 2, 'part triangles');
const room3d = assembleRoom(loaded);
assert(room3d.meshes.length === 1 && room3d.meshes[0].textureKey === 'yuka.tga', 'mesh textured: ' + room3d.warnings.join('; '));
const tex = room3d.textures.get('yuka.tga');
assert(tex.width === 8 && tex.data[1] === 255 && tex.data[0] === 0, 'texture decoded green');
assert(!room3d.warnings.length, 'no warnings: ' + room3d.warnings.join('; '));

const report = await describeArchive(cpk);
assert(/Killing Harmony/.test(report) && /stage  1 files/.test(report) && /room\.srd: .*2 tris/.test(report) && /1 DXT1/.test(report), 'report:\n' + report);

// A language archive with no stage packs says which file to pick.
const us = new Blob([buildCpk([{ path: 'wrd_script/c01.spc', data: script }])]);
us.name = 'partition_data_win_us.cpk';
let err = '';
try { await scanGameArchive(us); } catch (e) { err = e.message; }
assert(/partition_data_win\.cpk/.test(err), 'language archive hint: ' + err);

// A lightmapped wall: tiled base texture on the first coordinates, the
// lightmap on the second set; a scene tree naming the mesh.
const lit = buildSrd({
    meshName: 'wall', positions: [0, 0, 0, 4, 0, 0, 4, 4, 0, 0, 4, 0], uvs: [0, 0, 8, 0, 8, 8, 0, 8], tris: [0, 1, 2, 0, 2, 3],
    uv1: [0.1, 0.1, 0.5, 0.1, 0.5, 0.6, 0.1, 0.6],
    texture: { name: 'kabe.tga', width: 8, height: 8, format: 0x0f, data: bc1(0x07e0) },
    lightmap: { name: 'lm_room.tga', width: 8, height: 8, format: 0x0f, data: bc1(0xf800) },
    tree: true,
});
const litCpk = new Blob([buildCpk([{ path: 'stage/st02_hall.spc', data: buildSpc([
    { name: 'hall.srd', data: lit.srd }, { name: 'hall.srdi', data: lit.srdi }, { name: 'hall.srdv', data: lit.srdv },
    { name: 'hall.dat', data: new Uint8Array(20) },
]) }])]);
const litScan = await scanGameArchive(litCpk);
const litLoaded = await loadRoom(litCpk, litScan, litScan.rooms[0]);
const lm = litLoaded.parts[0].model;
assert(lm.vtxInfo[0].meshType === 517 && lm.vtxInfo[0].uv === '0+24' && lm.vtxInfo[0].uv1 === '0+32', 'second uv set found: ' + JSON.stringify(lm.vtxInfo[0]));
assert(lm.materials.get('wall_mat').texture === 'kabe.tga' && lm.materials.get('wall_mat').lightmap === 'lm_room.tga', 'lightmap told apart from the base texture');
assert(lm.trees.length === 1 && lm.trees[0].nodes.length === 2 && lm.trees[0].nodes[1].leaves[0].name === 'wall', 'tree read: ' + JSON.stringify(lm.trees));
assert(lm.scenes[0].trees[0] === 'wall_tree', 'scene names its tree');
const litRoom = assembleRoom(litLoaded);
const wall = litRoom.meshes[0];
assert(wall.textureKey === 'kabe.tga' && wall.lightKey === 'lm_room.tga' && wall.uv1 && Math.abs(wall.uv1[2] - 0.5) < 1e-6, 'mesh carries the lightmap and its coordinates');
assert(litRoom.textures.get('lm_room.tga').data[0] === 255, 'lightmap decoded (red)');
assert(wall.source.part === 'hall.srd' && wall.source.lightmapStatus === 'found' && wall.source.uv1At === '0+32', 'source info for the inspector');
const detail = await describeRoom(litCpk, litScan, litScan.rooms[0]);
assert(/type 517/.test(detail) && /COLORMAP1=lm_room\.tga/.test(detail) && /tree wall_tree/.test(detail) && /hall\.dat  20 B/.test(detail) && /uv2 u 0\.100\.\.0\.500/.test(detail), 'room details:\n' + detail);
// Trees place meshes: matrices are relative to the parent branch, in the
// game's own (unmirrored) space; one mesh under three branches comes out
// three times. The mesh's map table says which map is which.
const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const placed = buildSrd({
    meshName: 'rail', positions: [0, 0, 0, 1, 0, 0, 1, 1, 0], uvs: [0, 0, 1, 0, 1, 1], tris: [0, 1, 2],
    uv1: [0, 0, 1, 0, 1, 1],
    texture: { name: 'shade.tga', width: 8, height: 8, format: 0x0f, data: bc1(0xf800) },
    lightmap: { name: 'tile.tga', width: 8, height: 8, format: 0x0f, data: bc1(0x07e0) },
    slots: { map1: ['COLORMAP1'], lightmap: ['COLORMAP0'] },
    tree: {
        matrices: [T(0, 0, 0), T(10, 0, 0), T(0, 5, 0)],
        nodes: [
            { name: 'root', depth: 0, matrix: null, leaves: [] },
            { name: 'a', depth: 1, matrix: 1, leaves: ['rail'] },
            { name: 'b', depth: 1, matrix: null, leaves: ['rail'] },
            { name: 'c', depth: 1, matrix: 2, leaves: [] },
            { name: 'd', depth: 2, matrix: 1, leaves: ['rail'] },
        ],
    },
});
const pCpk = new Blob([buildCpk([{ path: 'stage/st03_stairs.spc', data: buildSpc([
    { name: 's.srd', data: placed.srd }, { name: 's.srdi', data: placed.srdi }, { name: 's.srdv', data: placed.srdv },
]) }])]);
const pScan = await scanGameArchive(pCpk);
const pLoaded = await loadRoom(pCpk, pScan, pScan.rooms[0]);
const pm = pLoaded.parts[0].model;
assert(pm.trees[0].matrices.length === 3 && pm.trees[0].nodes[4].matrix === 1, 'matrix array and per-branch index');
assert(pm.meshInfo[0].nodes.map1[0] === 'COLORMAP1', 'map table read');
const pRoom = assembleRoom(pLoaded);
assert(pRoom.meshes.length === 3 && pRoom.meshes.map(m => m.name).join() === 'rail,rail#2,rail#3', 'one copy per branch: ' + pRoom.meshes.map(m => m.name));
const firstX = pRoom.meshes.map(m => [m.positions[0], m.positions[1]]);
// Game +10 on X is -10 here (positions are mirrored); d adds c's lift.
assert(firstX[0][0] === -10 && firstX[0][1] === 0 && firstX[1][0] === 0 && firstX[2][0] === -10 && firstX[2][1] === 5, 'copies moved: ' + JSON.stringify(firstX));
assert(pRoom.meshes[0].positions[3] === -9, 'whole mesh moved, not just its first vertex');
assert(pRoom.meshes[0].textureKey === 'tile.tga' && pRoom.meshes[0].lightKey === 'shade.tga', 'colour and lightmap from the map table: ' + pRoom.meshes[0].textureKey);
assert(pRoom.meshes[2].source.node === 'd' && pRoom.meshes[2].source.matrixIndex === 1, 'placement in source');
const pDetail = await describeRoom(pCpk, pScan, pScan.rooms[0]);
assert(/rail#3: 1 tris, placed by d \(matrix 1\)/.test(pDetail) && /matrix 2: /.test(pDetail), 'details show placements:\n' + pDetail);

const bytes = await roomFileBytes(litCpk, litScan, litScan.rooms[0]);
assert(bytes.name === 'st02_hall.spc' && bytes.bytes.length > 100, 'raw pack for saving');
// No lightmap without a second set of coordinates.
assert(room3d.meshes[0].lightKey === null && !room3d.meshes[0].uv1, 'plain mesh has no lightmap');


// Light shafts: a "colorSet1" layout (RGBA8 colour at +24, uv at +28, uv2
// at +36), a tree branch with OpbbBlendMode 1 (its child inherits it), and
// a see-through mesh on a texture with no alpha (BC1).
const shaftTex = { name: 'kasan.tga', width: 8, height: 8, format: 0x0f, data: bc1(0x0841) };
const shaft = buildSrd({
    meshName: 'shaft', positions: [0, 0, 0, 1, 0, 0, 1, 4, 0], uvs: [0, 0, 1, 0, 1, 1], tris: [0, 1, 2],
    uv1: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
    colors: [255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255],
    texture: shaftTex, flag: 'alpha',
    tree: {
        matrices: [T(0, 0, 0)],
        nodes: [
            { name: 'root', depth: 0, matrix: null, leaves: [] },
            { name: 'kasan', depth: 1, matrix: null, leaves: [], blendMode: 1 },
            { name: 'kasan_0', depth: 2, matrix: null, leaves: ['shaft'] },
        ],
    },
});
const plainAlpha = buildSrd({
    meshName: 'glass', positions: [0, 0, 0, 1, 0, 0, 1, 1, 0], uvs: [0, 0, 1, 0, 1, 1], tris: [0, 1, 2],
    colors: [255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255], texture: shaftTex, flag: 'alpha',
});
const sCpk = new Blob([buildCpk([
    { path: 'stage/st04_court.spc', data: buildSpc([{ name: 's.srd', data: shaft.srd }, { name: 's.srdi', data: shaft.srdi }, { name: 's.srdv', data: shaft.srdv }]) },
    { path: 'stage/st05_glass.spc', data: buildSpc([{ name: 'g.srd', data: plainAlpha.srd }, { name: 'g.srdi', data: plainAlpha.srdi }, { name: 'g.srdv', data: plainAlpha.srdv }]) },
])]);
const sScan = await scanGameArchive(sCpk);
const sLoaded = await loadRoom(sCpk, sScan, sScan.rooms.find(r => r.pak.endsWith('court')));
const sm = sLoaded.parts[0].model;
assert(sm.vtxInfo[0].sections[0].stride === 60 && sm.vtxInfo[0].color === '0+24' && sm.vtxInfo[0].uv === '0+28' && sm.vtxInfo[0].uv1 === '0+36', 'colour layout: ' + JSON.stringify(sm.vtxInfo[0]));
const sRoom = assembleRoom(sLoaded);
const sh = sRoom.meshes[0];
assert(sh.uvs[2] === 1 && sh.uvs[3] === 0 && Math.abs(sm.meshes[0].uv1[0] - 0.1) < 1e-6 && Math.abs(sm.meshes[0].uv1[5] - 0.6) < 1e-6, 'uv read past the colour, uv2 at +36');
assert(sh.colors && sh.colors[0] === 1 && sh.colors[8] === 0 && sh.colors[11] === 1, 'vertex colours read: ' + sh.colors);
assert(sh.blend === 'add' && sh.source.blendMode === 1, 'blend mode inherited from the branch');
const sDetail = await describeRoom(sCpk, sScan, sScan.rooms.find(r => r.pak.endsWith('court')));
assert(/kasan \[.*\] blend 1/.test(sDetail) && /blend add \(tree 1, flag alpha\)/.test(sDetail) && /colour 0\+24/.test(sDetail), 'details show blend and colours:\n' + sDetail);
const gRoom = assembleRoom(await loadRoom(sCpk, sScan, sScan.rooms.find(r => r.pak.endsWith('glass'))));
assert(gRoom.meshes[0].blend === 'add' && gRoom.meshes[0].source.blendMode === 0, 'see-through mesh on a BC1 texture is added on');
assert(gRoom.meshes[0].uvs[2] === 1 && !gRoom.meshes[0].uv1, '52-byte layout: uv at +28, no second set');
// The plain 48-byte layout has a tangent, not a second set.
assert(!room3d.meshes[0].uv1 && !room3d.meshes[0].colors && !room3d.meshes[0].blend, 'plain layout: no uv2, colours or blend');


// Layouts without a tangent (the 5th floor's): 40 bytes = uv + uv2 (type
// 516), 44 = colour + uv + uv2 (type 517). The lightmap's coordinates
// were missed there, so the walls were drawn unshaded.
for (const colors of [null, [255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255]]) {
    const flat = buildSrd({
        meshName: 'wall', positions: [0, 0, 0, 4, 0, 0, 4, 4, 0, 0, 4, 0], uvs: [0, 0, 8, 0, 8, 8, 0, 8], tris: [0, 1, 2, 0, 2, 3],
        uv1: [0.1, 0.1, 0.5, 0.1, 0.5, 0.6, 0.1, 0.6], colors, tangent: false,
        texture: { name: 'kabe.tga', width: 8, height: 8, format: 0x0f, data: bc1(0x07e0) },
        lightmap: { name: 'lm_room.tga', width: 8, height: 8, format: 0x0f, data: bc1(0xf800) },
    });
    const fCpk = new Blob([buildCpk([{ path: 'stage/st06_hall.spc', data: buildSpc([
        { name: 'f.srd', data: flat.srd }, { name: 'f.srdi', data: flat.srdi }, { name: 'f.srdv', data: flat.srdv },
    ]) }])]);
    const fScan = await scanGameArchive(fCpk);
    const fLoaded = await loadRoom(fCpk, fScan, fScan.rooms[0]);
    const vi = fLoaded.parts[0].model.vtxInfo[0];
    const want = colors ? { stride: 44, type: 517, uv: '0+28', uv1: '0+36' } : { stride: 40, type: 516, uv: '0+24', uv1: '0+32' };
    assert(vi.sections[0].stride === want.stride && vi.meshType === want.type && vi.uv === want.uv && vi.uv1 === want.uv1, 'no-tangent layout: ' + JSON.stringify(vi));
    const fw = assembleRoom(fLoaded).meshes[0];
    assert(fw.lightKey === 'lm_room.tga' && Math.abs(fw.uv1[5] - 0.6) < 1e-6 && fw.uvs[2] === 8, 'no-tangent wall keeps its lightmap');
}

console.log('v3 rip: all passed');
