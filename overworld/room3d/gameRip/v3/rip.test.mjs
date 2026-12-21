// node overworld/room3d/gameRip/v3/rip.test.mjs
// A Killing Harmony room end to end through ../rip.js: a .cpk built in
// memory with a stage pack (.srd/.srdi/.srdv, compressed) and a script pack.
import { buildCpk } from './cpk.js';
import { buildSpc, wrapCmp } from './spc.js';
import { buildSrd } from './srd.js';
import { scanGameArchive, loadRoom, assembleRoom, describeArchive } from '../rip.js';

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

console.log('v3 rip: all passed');
