// node overworld/room3d/gameRip/images.test.mjs
// Finding pictures (map screens and the like) in DR1/DR2 .wad and V3 .cpk
// archives built in memory.
import { buildWad } from './wad.js';
import { buildPak } from './pak.js';
import { buildCpk } from './v3/cpk.js';
import { buildSpc } from './v3/spc.js';
import { buildSrd } from './v3/srd.js';
import { listImageSources, readSourceImages, readGameImage, sourcePriority } from './gameImages.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }

function tga(w, h, rgb) {
    const t = new Uint8Array(18 + w * h * 4);
    t[2] = 2; t[12] = w & 255; t[13] = w >> 8; t[14] = h & 255; t[15] = h >> 8; t[16] = 32; t[17] = 8;
    for (let i = 0; i < w * h; i++) t.set([rgb[2], rgb[1], rgb[0], 255], 18 + i * 4);
    return t;
}

assert(sourcePriority('Dr2/data/us/flash/map_island.pak') === 0, 'map names first');
assert(sourcePriority('Dr1/data/all/flash/fla_701.pak') === 1, 'flash next');
assert(sourcePriority('Dr1/data/all/modelbg/bg_000.pak') === 3, '3D models last');

// DR: a flash pak holding a nested pak with the "map", plus a loose texture.
const inner = buildPak([new Uint8Array(16), tga(320, 240, [10, 200, 30])]);
const flash = buildPak([tga(16, 16, [255, 0, 0]), inner]);
const wad = new Blob([buildWad([
    { path: 'Dr2/data/all/modelbg/bg_000.pak', data: buildPak([tga(64, 64, [0, 0, 255])]) },
    { path: 'Dr2/data/all/flash/fla_700.pak', data: flash },
    { path: 'Dr2/data/all/bgm/dr2_bgm_hca.awb.00.ogg', data: new Uint8Array(32) },
])]);
const scan = await listImageSources(wad);
assert(scan.game === 'dr2' && scan.kind === 'wad', 'DR2 detected');
assert(scan.sources.map(s => s.path).join() === 'Dr2/data/all/flash/fla_700.pak,Dr2/data/all/modelbg/bg_000.pak', 'sources in search order, music left out');
const found = await readSourceImages(wad, scan, scan.sources[0]);
assert(found.length === 2, 'two pictures in the flash pak');
const map = found.find(p => p.width === 320);
assert(map && map.ref.at.join('.') === '1.1' && map.label === 'fla_700.pak #1.1', 'nested picture found with its place');
const d = await readGameImage(wad, scan, map.ref);
assert(d.width === 320 && d.data[1] === 200, 'picture decodes again from its ref');

// V3: a pack with a texture-only .srd (pixels in the .srdv).
const tex = new Uint8Array(8 * 16).fill(0);
for (let i = 0; i < 16; i++) { tex[i * 8] = 0x00; tex[i * 8 + 1] = 0xf8; tex[i * 8 + 2] = 0x00; tex[i * 8 + 3] = 0xf8; }
const s = buildSrd({ meshName: 'm', positions: [0, 0, 0, 1, 0, 0, 0, 0, 1], uvs: [0, 0, 1, 0, 0, 1], tris: [0, 1, 2], texture: { name: 'map_floor1.tga', width: 16, height: 16, format: 0x0f, data: tex } });
const cpk = new Blob([buildCpk([
    { path: 'flash/map/map_hall.spc', data: buildSpc([{ name: 'map_hall.srd', data: s.srd }, { name: 'map_hall.srdv', data: s.srdv }, { name: 'map_hall.srdi', data: s.srdi }]) },
    { path: 'wrd_script/c01.spc', data: buildSpc([{ name: 'a.wrd', data: new Uint8Array(8) }]) },
])]);
const vscan = await listImageSources(cpk);
assert(vscan.game === 'v3' && vscan.sources.length === 1, 'V3 picture packs (scripts left out)');
const vfound = await readSourceImages(cpk, vscan, vscan.sources[0]);
assert(vfound.length === 1 && vfound[0].label === 'map_hall.spc › map_floor1.tga' && vfound[0].width === 16, 'V3 texture listed');
const vd = await readGameImage(cpk, vscan, vfound[0].ref);
assert(vd.data[0] === 255 && vd.data[3] === 255, 'V3 texture decodes red');

console.log('gameRip images: all passed');
