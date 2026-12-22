// node overworld/room3d/gameRip/rip.test.mjs
// Listing rooms and assembling one, from a .wad built in memory.
import { buildWad } from './wad.js';
import { buildPak } from './pak.js';
import { buildGmo } from './gmo.js';
import { pakEntryNames } from './pakNames.js';
import { scanGameArchive, loadRoom, assembleRoom, describeArchive, describeRoom, roomFileBytes, partFlags } from './rip.js';
import { isBasePart, hintFromNames, detectGame } from './games.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }

function tga(r, g, b) {
    const t = new Uint8Array(18 + 4 * 4);
    t[2] = 2; t[12] = 2; t[14] = 2; t[16] = 32; t[17] = 8;
    for (let i = 0; i < 4; i++) t.set([b, g, r, 255], 18 + i * 4);
    return t;
}
const quad = (texture, y = 0) => buildGmo({
    texture,
    vertices: [{ p: [0, y, 0], uv: [0, 0] }, { p: [4, y, 0], uv: [1, 0] }, { p: [4, y, 4], uv: [1, 1] }, { p: [0, y, 4], uv: [0, 1] }],
    triangles: [[0, 1, 2], [0, 2, 3]],
});

// bg_000 in the real game: 3 .dat, bg_000_p00.gmo, dummy_floor_00.tga, dummy_wall_00.tga
const names = pakEntryNames('dr1', 'bg_000');
assert(names.length === 6 && names[3] === 'bg_000_p00.gmo', 'name table for bg_000');
const pak0 = buildPak([new Uint8Array(4), new Uint8Array(4), new Uint8Array(4), quad('dummy_floor_00.png'), tga(255, 0, 0), tga(0, 0, 255)]);
// bg_016 with an unexpected number of files: names fall back.
const pak16 = buildPak([quad('bg_016_benki.tga'), quad('bg_016_other.tga', 2), tga(0, 255, 0)]);
const wad = buildWad([
    { path: 'Dr1/data/all/modelbg/bg_000.pak', data: pak0 },
    { path: 'Dr1/data/all/modelbg/bg_016.pak', data: pak16 },
    { path: 'Dr1/data/all/bgm/dr1_bgm.ogg', data: new Uint8Array(10) },
]);
const blob = new Blob([wad]);
blob.name = 'dr1_data.wad';

const scan = await scanGameArchive(blob);
assert(scan.game === 'dr1' && scan.rooms.length === 2, 'two rooms found in a DR1 archive');
const r16 = scan.rooms.find(r => r.pak === 'bg_016');
assert(r16.name === 'Toilets' && r16.known, 'known room named');
assert(r16.hint.length > 0 && r16.hint.length <= 5, 'texture words as a hint');

const l0 = await loadRoom(blob, scan, scan.rooms[0]);
assert(l0.names && l0.parts.length === 1 && l0.parts[0].fileName === 'bg_000_p00.gmo', 'pak entries named from the table');
const a0 = assembleRoom(l0);
assert(a0.meshes.length === 1 && a0.meshes[0].textureKey === 'dummy_floor_00', 'texture matched by name, whatever its extension in the model');
const t = a0.textures.get('dummy_floor_00');
assert(t.width === 2 && t.data[0] === 255 && t.data[2] === 0, 'texture decoded');
assert(a0.stats.triangles === 2, 'triangles counted');

const l16 = await loadRoom(blob, scan, r16);
assert(!l16.names && /where 42 were expected/.test(l16.warnings[0]) && /bg_016_benki \(in bg_033/.test(l16.warnings[1]), 'count mismatch warns and drops the names: ' + l16.warnings);
const a16 = assembleRoom(l16);
assert(a16.meshes.length === 2 && a16.meshes.every(m => m.textureKey === null), 'unmatched textures leave meshes untextured');
assert(a16.warnings.some(w => w.startsWith('textures not found')), 'missing textures reported');
const only = assembleRoom(l16, [l16.parts[1].index]);
assert(only.meshes.length === 1 && only.meshes[0].positions[1] === 2, 'only the chosen parts');
let threw = false;
try { assembleRoom(l16, []); } catch { threw = true; }
assert(threw, 'choosing nothing is an error');

const report = await describeArchive(blob);
assert(report.includes('bg_000_p00.gmo') && report.includes('2 rooms') === false && report.includes('2 room paks'), 'report lists parts');

let refused = false;
try { await scanGameArchive(new Blob([buildWad([{ path: 'Dr1/data/us/script/e00.lin', data: new Uint8Array(4) }])])); } catch (e) { refused = /no room models/.test(e.message); }
assert(refused, 'a wad without rooms is refused with a reason');

assert(detectGame(['Dr2/data/all/x', 'Dr2/data/all/y', 'Dr1/z']) === 'dr2', 'game detected by majority');
assert(isBasePart('bg_001_p00.gmo') && !isBasePart('bg_001_p09b1.gmo') && !isBasePart('bg_072_p03s01.gmo') && isBasePart('bg_072_p02s00.gmo'), 'part defaults');
assert(hintFromNames('bg_001', ['bg_001_floor_01.tga', 'bg_001_shutter_01.tga', 'bg_001_shutter_02.tga'])[0] === 'shutter', 'hint skips dull words');

// Per-room details: flags, switched-off bones, layer properties, a 32-bit
// TGA whose alpha is all zero, the small data files' first bytes.
const zeroAlpha = tga(255, 0, 0).map((v, i) => (i >= 18 && (i - 18) % 4 === 3 ? 0 : v));
const pak47 = buildPak([new Uint8Array([1, 2, 3, 4]), quad('red_hit.tga'), buildGmo({
    texture: 'glow_add.tga', hidden: true, blend: [0, 2, 10],
    vertices: [{ p: [0, 0, 0], uv: [0, 0] }, { p: [1, 0, 0], uv: [1, 0] }, { p: [1, 1, 0], uv: [1, 1] }], triangles: [[0, 1, 2]],
}), zeroAlpha, tga(9, 9, 9)]);
const wad2 = buildWad([{ path: 'Dr2/data/all/modelbg/bg_900.pak', data: pak47 }]);
const blob2 = new Blob([wad2]);
blob2.name = 'dr2_data.wad';
const scan2 = await scanGameArchive(blob2);
const l47 = await loadRoom(blob2, scan2, scan2.rooms[0]);
const g = l47.parts[1].model;
assert(g.meshes[0].hidden && g.stats.hiddenBones === 1, 'bone switched off by 0x8042');
assert(g.materials[0].layers[0].props.some(p => p.type === 0x8092 && p.words.join() === '0,2,10'), 'layer blend kept raw');
const a47 = assembleRoom(l47, l47.parts.map(p => p.index));
assert(a47.meshes[0].source.part.endsWith('entry001.gmo') && a47.meshes[1].source.hidden, 'mesh sources');
assert(a47.meshes[1].source.materialProps.some(t => t.startsWith('0x8092[0x0 0x2 0xa]')), 'props as text: ' + a47.meshes[1].source.materialProps);
const d47 = await describeRoom(blob2, scan2, scan2.rooms[0]);
assert(/01 02 03 04/.test(d47) && /switched off/.test(d47) && /0x8092/.test(d47), 'room details:\n' + d47);
const raw = await roomFileBytes(blob2, scan2, scan2.rooms[0]);
assert(raw.name === 'dr2_bg_900.pak' && raw.bytes.length === pak47.length, 'raw pak for saving');
assert(partFlags('bg_047_p22d.gmo') === 'd' && partFlags('bg_001_p03t1s00.gmo') === 't1s00' && partFlags('x.gmo') === '', 'part flags');


// Shared textures, stand-ins, additive glow, shadow spots. bg_047 in the
// real DR2 names 105 entries; build it to that table, with bar_neon_00
// kept in bg_048's pak (as in the game).
const n47 = pakEntryNames('dr2', 'bg_047'), n48 = pakEntryNames('dr2', 'bg_048');
const at = (list, name) => list.findIndex(n => n.toLowerCase() === name);
const fill = (list, put) => buildPak(list.map((n, i) => put[i] || new Uint8Array(4)));
const neon48 = at(n48, 'bar_neon_00.tga');
assert(neon48 >= 0 && at(n47, 'bar_neon_00.tga') < 0, 'bar_neon_00 lives in bg_048');
const tri = [{ p: [0, 0, 0], uv: [0, 0] }, { p: [1, 0, 0], uv: [1, 0] }, { p: [1, 1, 0], uv: [1, 1] }];
const p47 = fill(n47, {
    [at(n47, 'bg_047_p00.gmo')]: buildGmo({ texture: 'C:/maya/bg_048/sourceimages/bar_neon_00.tif', blend: [0, 6, 1], blendType: 0x8094, vertices: tri, triangles: [[0, 1, 2]] }),
    [at(n47, 'bg_047_p22d.gmo')]: buildGmo({ texture: null, color: [1, 0, 0, 1], vertexColors: false, vertices: tri, triangles: [[0, 1, 2]] }),
    [at(n47, 'bg_047_p24s00.gmo')]: buildGmo({ texture: 'chara_shadow_00.png', vertices: tri, triangles: [[0, 1, 2]] }),
});
const p48 = fill(n48, { [neon48]: tga(0, 255, 255) });
const blob3 = new Blob([buildWad([
    { path: 'Dr2/data/all/modelbg/bg_047.pak', data: p47 },
    { path: 'Dr2/data/all/modelbg/bg_048.pak', data: p48 },
])]);
const scan3 = await scanGameArchive(blob3);
const l3 = await loadRoom(blob3, scan3, scan3.rooms.find(r => r.pak === 'bg_047'));
assert(l3.textures.get('bar_neon_00')?.from === 'bg_048', 'texture borrowed from the room that keeps it');
assert(!l3.parts.find(p => p.fileName === 'bg_047_p24s00.gmo').base, 'shadow spot part starts unticked');
const a3 = assembleRoom(l3, l3.parts.filter(p => /p00|p22d/.test(p.fileName)).map(p => p.index));
assert(a3.meshes.length === 1 && a3.meshes[0].textureKey === 'bar_neon_00', 'stand-in left out, neon textured');
assert(a3.meshes[0].blend === 'add', 'additive layer read');
assert(a3.warnings.some(w => /stand-in/.test(w)) && !a3.warnings.some(w => /not found/.test(w)), 'warnings: ' + a3.warnings);
const d3 = await describeRoom(blob3, scan3, scan3.rooms.find(r => r.pak === 'bg_047'));
assert(/from bg_048/.test(d3) && /stand-in, left out/.test(d3) && /blend add/.test(d3), 'details mention borrowed, stand-in, blend');
// Without bg_048 in the archive the texture is named, not the artist's path.
const blob4 = new Blob([buildWad([{ path: 'Dr2/data/all/modelbg/bg_047.pak', data: p47 }])]);
const scan4 = await scanGameArchive(blob4);
const a4 = assembleRoom(await loadRoom(blob4, scan4, scan4.rooms[0]), null);
assert(a4.warnings.some(w => /textures not found: bar_neon_00$/.test(w)), 'short names in warnings: ' + a4.warnings);

console.log('gameRip rip: all tests passed');
