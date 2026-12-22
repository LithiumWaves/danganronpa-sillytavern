// node overworld/room3d/gameRip/v3/formats.test.mjs
// The V3 readers on data built in memory: CPK (plain, CRILAYLA, scrambled
// table), SPC (stored, compressed, $CMP), SRD, BC1/3/4/5/7 and the swizzle.
import { buildCpk, openCpk, readCpkEntry, compressLayla, decompressLayla, buildUtf, parseUtf } from './cpk.js';
import { buildSpc, parseSpc, spcCompress, spcDecompress, wrapCmp, unwrapCmp } from './spc.js';
import { buildSrd, readSrd } from './srd.js';
import { decodeV3Texture, mortonUnswizzle } from './bc.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const px = (img, x, y) => Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

// Text-like bytes with repeats, so the compressors find back-references.
function sample(n, seed = 1) {
    const out = new Uint8Array(n);
    let s = seed;
    for (let i = 0; i < n; i++) {
        s = (Math.imul(s, 1103515245) + 12345) >>> 0;
        out[i] = i > 40 && (s & 3) ? out[i - 1 - ((s >> 8) % 40)] : (s >> 16) & 255;
    }
    return out;
}

// ---- @UTF + CPK ----
{
    const t = parseUtf(buildUtf('T', [{ name: 'A', type: 4, values: [7, 9] }, { name: 'S', type: 10, values: ['x', 'yy'] }, { name: 'C', type: 2, value: 5 }], 2));
    assert(t.name === 'T' && t.rows[1].A === 9 && t.rows[1].S === 'yy' && t.rows[0].C === 5, '@UTF round trip');
}
for (const len of [0x101, 0x400, 5000]) {
    const d = sample(len, len);
    const back = decompressLayla(compressLayla(d));
    assert(same(back, d), `CRILAYLA round trip (${len} bytes)`);
}
{
    const long = new Uint8Array(3000).fill(7); // a copy longer than 3+3+7+31+255
    assert(same(decompressLayla(compressLayla(long)), long), 'CRILAYLA long copy');
}
for (const scramble of [false, true]) {
    const a = sample(3000, 2), b = sample(700, 3);
    const cpk = new Blob([buildCpk([{ path: 'stage/a.spc', data: a, compress: true }, { path: 'top.bin', data: b }], { scramble })]);
    const { files } = await openCpk(cpk);
    assert(files.length === 2 && files[0].path === 'stage/a.spc' && files[1].path === 'top.bin', `CPK file list (scramble ${scramble})`);
    assert(files[0].size < files[0].extractSize, 'compressed entry is smaller');
    assert(same(await readCpkEntry(cpk, files[0]), a), 'CPK compressed entry');
    assert(same(await readCpkEntry(cpk, files[1]), b), 'CPK stored entry');
}

// ---- SPC ----
{
    const d = sample(5000, 4);
    assert(same(spcDecompress(spcCompress(d), d.length), d), 'spc_dec round trip');
    assert(same(unwrapCmp(wrapCmp(d)), d), '$CMP round trip');
    const inner = buildSpc([{ name: 'in.txt', data: sample(50, 9) }]);
    const spc = buildSpc([{ name: 'a.srd', data: d, compress: true }, { name: 'b.srdv', data: sample(100, 5) }, { name: 'n.spc', data: inner }]);
    for (const bytes of [spc, wrapCmp(spc)]) {
        const files = parseSpc(bytes);
        assert(files.map(f => f.name).join() === 'a.srd,b.srdv,n.spc/in.txt', 'SPC names, nested pack opened');
        assert(same(files[0].data, d) && same(files[1].data, sample(100, 5)) && same(files[2].data, sample(50, 9)), 'SPC data');
    }
}

// A pack laid out byte by byte the way spc_ex.py reads one (not via buildSpc):
// "CPS." + 0x24, u32 count, u32, 0x10, "Root", 0x0C, then per file a 0x20 head,
// name + NUL padded to 16, data padded to 16.
{
    const enc = new TextEncoder();
    const bytes = new Uint8Array(0x50 + 0x20 + 0x10 + 0x10);
    const dv = new DataView(bytes.buffer);
    bytes.set(enc.encode('CPS.'), 0);
    dv.setUint32(0x28, 1, true);
    bytes.set(enc.encode('Root'), 0x40);
    dv.setUint16(0x50, 1, true);          // stored
    dv.setUint32(0x54, 5, true);          // cmp size
    dv.setUint32(0x58, 5, true);          // dec size
    dv.setUint32(0x5c, 5, true);          // name length without NUL
    bytes.set(enc.encode('x.srd'), 0x70);
    bytes.set([1, 2, 3, 4, 5], 0x80);
    const files = parseSpc(bytes);
    assert(files.length === 1 && files[0].name === 'x.srd' && same(files[0].data, [1, 2, 3, 4, 5]), 'SPC read at the real header offsets');
}

// ---- preview-size decode: each output pixel averages its patch ----
{
    const red = [0x00, 0xf8, 0x00, 0xf8, 0, 0, 0, 0], blue = [0x1f, 0x00, 0x1f, 0x00, 0, 0, 0, 0];
    // 8x8 = 2x2 blocks: red, blue / blue, blue
    const data = new Uint8Array([...red, ...blue, ...blue, ...blue]);
    const full = decodeV3Texture({ width: 8, height: 8, format: 0x0f, swizzle: 1, data });
    const small = decodeV3Texture({ width: 8, height: 8, format: 0x0f, swizzle: 1, data }, { maxSize: 4 });
    assert(full.width === 8 && small.width === 4 && small.height === 4, 'preview decode is smaller');
    assert(same(px(small, 0, 0), [255, 0, 0, 255]) && same(px(small, 1, 1), [255, 0, 0, 255]) && same(px(small, 2, 0), [0, 0, 255, 255]) && same(px(small, 3, 3), [0, 0, 255, 255]) && same(px(full, 4, 0), [0, 0, 255, 255]), 'preview keeps each block where it was (no skipped blocks)');
    const two = decodeV3Texture({ width: 8, height: 8, format: 0x0f, swizzle: 1, data }, { maxSize: 2 });
    assert(two.width === 2 && same(px(two, 0, 0), [255, 0, 0, 255]) && same(px(two, 1, 1), [0, 0, 255, 255]), 'one block per output pixel');
    const one = decodeV3Texture({ width: 8, height: 8, format: 0x0f, swizzle: 1, data }, { maxSize: 1 });
    assert(one.width === 1 && same(px(one, 0, 0), [64, 0, 191, 255]), 'averaged, not picked: ' + px(one, 0, 0));
}

// ---- BC1 / BC3 / BC4 / BC5 ----
{
    const bc1 = new Uint8Array([0x00, 0xf8, 0x1f, 0x00, 0b11100100, 0, 0, 0]); // red, blue; texels 0..3 = idx 0..3
    const img = decodeV3Texture({ width: 4, height: 4, format: 0x0f, swizzle: 1, data: bc1 });
    assert(same(px(img, 0, 0), [255, 0, 0, 255]) && same(px(img, 1, 0), [0, 0, 255, 255]) && same(px(img, 2, 0), [170, 0, 85, 255]), 'BC1 4-colour');
    const bc1b = new Uint8Array([0x1f, 0x00, 0x00, 0xf8, 0b11, 0, 0, 0]); // c0 < c1: 3 colours + clear
    assert(px(decodeV3Texture({ width: 4, height: 4, format: 0x0f, swizzle: 1, data: bc1b }), 0, 0)[3] === 0, 'BC1 transparent');
    const bc4 = new Uint8Array([200, 100, 0b10001000, 0, 0, 0, 0, 0]); // texels: 0,1,2
    const g = decodeV3Texture({ width: 4, height: 4, format: 0x16, swizzle: 1, data: bc4 });
    assert(px(g, 0, 0)[0] === 200 && px(g, 1, 0)[0] === 100 && px(g, 2, 0)[0] === 186 && px(g, 2, 0)[1] === 186, 'BC4 grey');
    const bc3 = new Uint8Array([...bc4, ...bc1]);
    const a = decodeV3Texture({ width: 4, height: 4, format: 0x11, swizzle: 1, data: bc3 });
    assert(same(px(a, 0, 0), [255, 0, 0, 200]) && px(a, 1, 0)[3] === 100, 'BC3 alpha');
    const bc5 = new Uint8Array([...bc4, 50, 50, 0, 0, 0, 0, 0, 0]);
    const n = decodeV3Texture({ width: 4, height: 4, format: 0x14, swizzle: 1, data: bc5 });
    assert(same(px(n, 0, 0), [200, 50, 50, 255]), 'BC5 two channels');
}

// ---- BC7 ----
function bitsWriter() {
    const out = new Uint8Array(16); let pos = 0;
    return { out, put(v, n) { for (let i = 0; i < n; i++, pos++) if ((v >> i) & 1) out[pos >> 3] |= 1 << (pos & 7); }, get pos() { return pos; } };
}
{
    // mode 6: one subset, 7-bit RGBA endpoints + p-bit, 4-bit indices
    const w = bitsWriter();
    w.put(1 << 6, 7);
    for (let c = 0; c < 4; c++) { w.put(c === 3 ? 127 : 0, 7); w.put(127, 7); }
    w.put(1, 1); w.put(1, 1);
    for (let i = 0; i < 16; i++) w.put(i === 0 ? 0 : i, i === 0 ? 3 : 4);
    assert(w.pos === 128, 'mode 6 block is 128 bits');
    const img = decodeV3Texture({ width: 4, height: 4, format: 0x1c, swizzle: 1, data: w.out });
    assert(same(px(img, 0, 0), [1, 1, 1, 255]) && same(px(img, 3, 3), [255, 255, 255, 255]), 'BC7 mode 6 ends');
    assert(px(img, 3, 1)[0] === ((64 - 30) * 1 + 30 * 255 + 32) >> 6, 'BC7 mode 6 interpolation');
}
{
    // mode 1, partition 0: columns 0-1 subset 0 (red), 2-3 subset 1 (blue); anchor of subset 1 is texel 15.
    // A 0 endpoint with its p-bit set expands to 2.
    const w = bitsWriter();
    w.put(0b10, 2); w.put(0, 6);
    const ep = [[63, 0, 0], [63, 0, 0], [0, 0, 63], [0, 0, 63]];
    for (let c = 0; c < 3; c++) for (let e = 0; e < 4; e++) w.put(ep[e][c], 6);
    w.put(1, 1); w.put(1, 1);
    for (let i = 0; i < 16; i++) w.put(0, i === 0 || i === 15 ? 2 : 3);
    assert(w.pos === 128, 'mode 1 block is 128 bits');
    const img = decodeV3Texture({ width: 4, height: 4, format: 0x1c, swizzle: 1, data: w.out });
    assert(same(px(img, 0, 2), [255, 2, 2, 255]) && same(px(img, 3, 2), [2, 2, 255, 255]), 'BC7 mode 1 partitions');
}

// ---- raw + swizzle ----
{
    const m = mortonUnswizzle(Uint8Array.from({ length: 16 }, (_, i) => i), 4, 4, 1);
    assert(m[4] === 1 && m[1] === 2 && m[5] === 3 && m[8] === 4, 'Morton unswizzle');
    const bgra = new Uint8Array(16 * 4);
    for (let i = 0; i < 16; i++) bgra.set([i, 0, 200, 255], i * 4);
    const img = decodeV3Texture({ width: 4, height: 4, format: 0x01, swizzle: 1, scanline: 16, data: bgra });
    assert(same(px(img, 1, 0), [200, 0, 1, 255]), 'BGRA8888');
    const sw = decodeV3Texture({ width: 4, height: 4, format: 0x01, swizzle: 0, scanline: 16, data: bgra });
    assert(px(sw, 0, 1)[2] === 1 && px(sw, 1, 0)[2] === 2, 'swizzled BGRA8888');
    const pal = new Uint8Array(256 * 4); pal.set([10, 20, 30, 255], 4);
    const ix = decodeV3Texture({ width: 4, height: 4, format: 0x1a, swizzle: 1, scanline: 4, data: new Uint8Array(16).fill(1), palette: pal });
    assert(same(px(ix, 2, 2), [30, 20, 10, 255]), 'indexed8');
}

// ---- SRD ----
{
    const tex = { name: 'floor.tga', width: 4, height: 4, format: 0x0f, data: new Uint8Array([0x00, 0xf8, 0x00, 0xf8, 0, 0, 0, 0]) };
    const { srd, srdi, srdv } = buildSrd({
        meshName: 'floor', positions: [0, 0, 0, 4, 0, 0, 4, 0, 4, 0, 0, 4], uvs: [0, 0, 1, 0, 1, 1, 0, 1], tris: [0, 1, 2, 0, 2, 3], texture: tex,
    });
    const m = readSrd(srd, { srdi, srdv });
    assert(!m.warnings.length, 'SRD reads cleanly: ' + m.warnings.join('; '));
    assert(m.meshes.length === 1 && m.meshes[0].name === 'floor', 'SRD mesh');
    const mesh = m.meshes[0];
    assert(mesh.positions[3] === 4 && mesh.positions[11] === 4, 'SRD positions (X mirrored back)');
    assert(same(Array.from(mesh.indices), [0, 1, 2, 0, 2, 3]), 'SRD indices');
    assert(mesh.uvs[4] === 1 && mesh.uvs[5] === 1, 'SRD uvs');
    assert(m.materials.get(mesh.material)?.texture === 'floor.tga', 'SRD material -> texture');
    const t = m.textures.get('floor.tga');
    assert(t && same(px(decodeV3Texture(t), 0, 0), [255, 0, 0, 255]), 'SRD texture decodes');
    const noTex = readSrd(srd, { srdi, srdv: null });
    assert(noTex.meshes.length === 1 && noTex.warnings.some(w => /floor\.tga/.test(w)), 'missing .srdv is a warning');
}

console.log('v3 formats: all passed');
