// node overworld/room3d/gameRip/formats.test.mjs
// The game-archive readers, on archives built in memory (no game files here).
import { buildWad, openWad, readWadEntry, isWad } from './wad.js';
import { buildPak, parsePak, sniff } from './pak.js';
import { buildGmo, parseGmo, vertexLayout, isGmo } from './gmo.js';
import { decodeTga, decodeGim } from './textures.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }
const near = (a, b, e = 1e-5) => Math.abs(a - b) < e;

// ---- WAD ------------------------------------------------------------------
{
    const a = new Uint8Array([1, 2, 3]), b = new Uint8Array(3000).fill(7);
    const wad = buildWad([{ path: 'Dr1/data/all/modelbg/bg_001.pak', data: a }, { path: 'Dr1/data/us/x.bin', data: b }]);
    const blob = new Blob([wad]);
    assert(await isWad(blob), 'AGAR header recognised');
    assert(!(await isWad(new Blob([new Uint8Array(32)]))), 'zeros are not a wad');
    const w = await openWad(blob);
    assert(w.files.length === 2, 'two files listed');
    assert(w.files[0].path === 'Dr1/data/all/modelbg/bg_001.pak', 'path kept');
    const back = await readWadEntry(blob, w.files[1]);
    assert(back.length === 3000 && back.every(v => v === 7), 'entry bytes read back by offset');
    const first = await readWadEntry(blob, w.files[0]);
    assert(first.join() === '1,2,3', 'first entry read back');
    let threw = false;
    try { await openWad(new Blob([wad.subarray(0, 30)])); } catch { threw = true; }
    assert(threw, 'a truncated table is refused');
}

// ---- PAK ------------------------------------------------------------------
{
    const pak = buildPak([new Uint8Array([1]), new Uint8Array([2, 2]), new Uint8Array(0)]);
    const parts = parsePak(pak);
    assert(parts && parts.length === 3, 'three entries');
    assert(parts[0][0] === 1 && parts[1][0] === 2, 'entries at their offsets');
    assert(parsePak(new Uint8Array([200, 0, 0, 0, 1, 0, 0, 0])) === null, 'offset table past the end is refused');
    assert(parsePak(new Uint8Array([2, 0, 0, 0, 40, 0, 0, 0, 12, 0, 0, 0])) === null, 'descending offsets refused');
    assert(sniff(pak) === 'pak', 'pak sniffed');
}

// ---- GMO ------------------------------------------------------------------
{
    const lay = vertexLayout(0x200011e3);
    assert(lay.stride === 32 && lay.uv.off === 0 && lay.normal.off === 8 && lay.pos.off === 20 && lay.index === 2, 'DR1 float layout (uv, normal, pos; u16 indices)');
    const lay2 = vertexLayout(0x240011ff);
    assert(lay2.stride === 36 && lay2.color.off === 8 && lay2.pos.off === 24, 'DR1 layout with an 8888 colour');
    const s16 = vertexLayout(2 | (2 << 7) | (1 << 5));
    assert(s16.uv.off === 0 && s16.normal.off === 4 && s16.pos.off === 8 && s16.stride === 14, 'packed 16-bit layout aligned per component');

    const gmo = buildGmo({
        texture: 'bg_001_floor_01.tga',
        vertices: [
            { p: [0, 0, 0], uv: [0, 0], c: [1, 0, 0, 1] },
            { p: [1, 0, 0], uv: [1, 0], c: [0, 1, 0, 1] },
            { p: [1, 0, 1], uv: [1, 1], c: [0, 0, 1, 1] },
            { p: [0, 0, 1], uv: [0, 1] },
            { p: [9, 9, 9], uv: [0, 0] }, // unused: dropped from the mesh
        ],
        triangles: [[0, 1, 2], [0, 2, 3]],
        translate: [10, 0, -5],
    });
    assert(isGmo(gmo) && sniff(gmo) === 'gmo', 'GMO magic');
    const m = parseGmo(gmo);
    assert(m.textures.length === 1 && m.textures[0] === 'bg_001_floor_01.tga', 'texture file name');
    assert(m.materials.length === 1 && m.materials[0].texture === 0, 'material points at the texture');
    assert(m.meshes.length === 1, 'one mesh');
    const mesh = m.meshes[0];
    assert(mesh.material === 0, 'mesh uses the material');
    assert(mesh.indices.length === 6 && mesh.positions.length === 12, 'two triangles over the four used vertices');
    assert(near(mesh.positions[0], 10) && near(mesh.positions[2], -5), 'bone translation applied to the part');
    assert(near(mesh.colors[0], 1) && near(mesh.colors[1], 0), 'vertex colour kept');
    assert(near(mesh.uvs[2], 1) && near(mesh.uvs[5], 1), 'UVs kept');
    assert(m.stats.vtypes.length === 1, 'vertex type recorded for the listing');

    const strip = parseGmo(buildGmo({
        vertices: [{ p: [0, 0, 0], uv: [0, 0] }, { p: [1, 0, 0], uv: [0, 0] }, { p: [0, 1, 0], uv: [0, 0] }, { p: [1, 1, 0], uv: [0, 0] }],
        triangles: [[0, 1, 2], [1, 2, 3]], prim: 5,
    }));
    assert(strip.meshes[0].indices.length === 6, 'fans of three become triangles');

    let threw = false;
    try { parseGmo(new Uint8Array(64)); } catch { threw = true; }
    assert(threw, 'non-GMO refused');
    let cut = null;
    try { cut = parseGmo(gmo.subarray(0, gmo.length - 40)); } catch { /* refused: fine */ }
    assert(!cut || cut.meshes.length === 0, 'a truncated model yields nothing rather than garbage');
}

// ---- TGA ------------------------------------------------------------------
function tga({ type = 2, bpp = 32, w = 2, h = 2, desc = 8, pixels, cmap = null }) {
    const head = new Uint8Array(18);
    head[1] = cmap ? 1 : 0; head[2] = type;
    if (cmap) { head[5] = cmap.length / 4; head[7] = 32; }
    head[12] = w; head[14] = h; head[16] = bpp; head[17] = desc;
    const parts = [head];
    if (cmap) parts.push(new Uint8Array(cmap));
    parts.push(new Uint8Array(pixels));
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
}
{
    // bottom-up BGRA: first stored row is the bottom one.
    const img = decodeTga(tga({ pixels: [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 128, 255, 255, 255, 0] }));
    assert(img.width === 2 && img.height === 2, 'size');
    // top-left pixel = third stored pixel (red, alpha 128)
    assert(img.data[0] === 255 && img.data[1] === 0 && img.data[2] === 0 && img.data[3] === 128, 'bottom-up rows flipped, BGR -> RGB');
    assert(img.data[8] === 0 && img.data[10] === 255, 'bottom-left pixel is the first stored (blue)');
    const opaque = decodeTga(tga({ pixels: new Array(16).fill(0).map((_, i) => (i % 4 === 3 ? 0 : 100)) }));
    assert(opaque.data[3] === 255, 'all-zero alpha counts as opaque');
    const rle = decodeTga(tga({ type: 10, bpp: 24, desc: 0x20, pixels: [0x83, 10, 20, 30] }));
    assert(rle.data[0] === 30 && rle.data[13] === 20 && rle.data[15] === 255, 'RLE run fills all four pixels');
    const idx = decodeTga(tga({ type: 1, bpp: 8, desc: 0x20, cmap: [0, 0, 255, 255, 0, 255, 0, 255], pixels: [0, 1, 1, 0] }));
    assert(idx.data[0] === 255 && idx.data[5] === 255, 'colour-mapped TGA');
    assert(sniff(tga({ pixels: new Array(16).fill(1) })) === 'tga', 'TGA sniffed');
}

// ---- GIM ------------------------------------------------------------------
function gim({ fmt, w, h, pixels, palette = null, order = 0 }) {
    const img = (f, iw, ih, px, ord) => {
        const head = new Uint8Array(0x40);
        const dv = new DataView(head.buffer);
        dv.setUint16(0, 0x30, true); dv.setUint16(4, f, true); dv.setUint16(6, ord, true);
        dv.setUint16(8, iw, true); dv.setUint16(10, ih, true);
        dv.setUint16(14, 16, true); dv.setUint16(16, 8, true); dv.setUint32(0x1c, 0x40, true);
        const body = new Uint8Array(0x40 + px.length); body.set(head); body.set(px, 0x40);
        return body;
    };
    const block = (type, content, kids = []) => {
        const inner = [content, ...kids].reduce((s, p) => s + p.length, 0);
        const b = new Uint8Array(16 + inner);
        const dv = new DataView(b.buffer);
        dv.setUint16(0, type, true); dv.setUint32(4, b.length, true); dv.setUint32(8, 16 + content.length, true); dv.setUint32(12, 16, true);
        let o = 16; for (const p of [content, ...kids]) { b.set(p, o); o += p.length; }
        return b;
    };
    const kids = [block(4, img(fmt, w, h, pixels, order))];
    if (palette) kids.push(block(5, img(3, palette.length / 4, 1, new Uint8Array(palette), 0)));
    const root = block(2, new Uint8Array(0), [block(3, new Uint8Array(0), kids)]);
    const out = new Uint8Array(16 + root.length);
    out.set(new TextEncoder().encode('MIG.00.1PSP'), 0); out.set(root, 16);
    return out;
}
{
    // 8888, 4x2 image, pitch 16 bytes, rows padded to 8.
    const px = new Uint8Array(16 * 8);
    px.set([1, 2, 3, 4], 0); px.set([9, 9, 9, 9], 16 + 12);
    const g = decodeGim(gim({ fmt: 3, w: 4, h: 2, pixels: px }));
    assert(g.width === 4 && g.data[0] === 1 && g.data[3] === 4, '8888 GIM first pixel');
    assert(g.data[(1 * 4 + 3) * 4] === 9, '8888 GIM respects the row pitch');

    // INDEX8 16x8, swizzled: one 16x8 block, so swizzled = linear.
    const ipx = new Uint8Array(16 * 8); ipx[0] = 1; ipx[17] = 1;
    const ig = decodeGim(gim({ fmt: 5, w: 16, h: 8, pixels: ipx, order: 1, palette: [0, 0, 0, 255, 255, 0, 0, 255] }));
    assert(ig.data[0] === 255 && ig.data[(16 + 1) * 4] === 255 && ig.data[4] === 0, 'indexed GIM with palette');

    // Two 16-byte-wide blocks side by side: 32x8 INDEX8 swizzled.
    const sw = new Uint8Array(32 * 8); sw[128] = 1; // first byte of the second block = (16, 0)
    const sg = decodeGim(gim({ fmt: 5, w: 32, h: 8, pixels: sw, order: 1, palette: [0, 0, 0, 255, 0, 255, 0, 255] }));
    assert(sg.data[16 * 4 + 1] === 255 && sg.data[1] === 0, 'swizzled blocks land side by side');
}

console.log('gameRip formats: all tests passed');
