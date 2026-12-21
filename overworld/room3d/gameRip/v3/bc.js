// overworld/room3d/gameRip/v3/bc.js
//
// Danganronpa V3 texture pixels to RGBA: the block-compressed formats
// (BC1/DXT1, BC3/DXT5, BC4, BC5, BC7) and the raw ones (BGRA8888, 565, 4444,
// 8-bit indexed), plus the console Morton "swizzle" some textures carry.
// BC7 follows bcdec (iOrange, MIT/Unlicense), whose partition tables are
// used here; the texture layout rules follow BlackDragonHunt's srd_ex.py.

// BC7 partitions, 16 texels each, row by row: digit = subset; 3/4/5 mark
// the anchor texel of subset 0/1/2.
const P2 = '3011001100110014300100010001000431110111011101143001001100110114300000010001001430110111011111143001001101111114300000010011011430000000000100143011011111111114300000010111111430000000000101143001011111111114300000001111111430001111111111143000000000001114300010001110111431410001000000003000000040001110314100110001000030410001000000003000100041001110300000004000110031110011001100043041000100010000300010004000110031400110011001103041011001101100300101114110100030001111411100003141000110001110304110011001110031010101010101043000111100001114310110400101101030110011410011003041110000111100310101014010101031101001011010043101101010100104314100111100111030010011410010003041001001001100304110111101110031401001100101103011110011000014311001101001100430000140011000003100114001000000304001110010000030000040011100103000010041100100311011001001001430110110110010043140001110011100304110011100011031101100110010043110001100111004311111101000000430011000111001143000111100110014304100111111000030400010111011103100010001110114';
const P3 = '3014001102212225300400115211222130002001521122143225002200110114300000004122112530140011002200253025002211111114301100115211221430000000411122253000111141112225300011412222222530120042001200153112014201120115312204220122012530140112112212253014200152002220300400110112112531140011500122003000112241221125302500220022111431140111022202253004000152212221300000410122012530001100524022103125042200110000301200124122222531101251422101103000014012511221302211024102002531100410200222253011012201520014300020005211222430000002412212253225002200120014301400120022022531200420015001203000114122520000312012015042012031202012450101203011220011520014301111522200001431040101222222253000000051212124302214220022112530250011002200143220125102201224310122522222010430002121512121243104010101012225322501110222011430021412000211153000241221122115322204110111022530021112411200053110041001102225300000002142211531100410222222253022001100410025302211224122002530000000000024153005000100020004322212220222422531042222222222253114201152012220';

const W2 = [0, 21, 43, 64];
const W3 = [0, 9, 18, 27, 37, 46, 55, 64];
const W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
const mix = (a, b, w) => ((64 - w) * a + w * b + 32) >> 6;

// ---- BC1-5 ------------------------------------------------------------------

function colorBlock(b, at, out, opaque) {
    const c0 = b[at] | (b[at + 1] << 8), c1 = b[at + 2] | (b[at + 3] << 8);
    const rgb = (c) => [((c >> 11) & 31) * 255 / 31 + 0.5 | 0, ((c >> 5) & 63) * 255 / 63 + 0.5 | 0, (c & 31) * 255 / 31 + 0.5 | 0];
    const p0 = rgb(c0), p1 = rgb(c1);
    const pal = [[...p0, 255], [...p1, 255]];
    if (c0 > c1 || opaque) {
        pal.push(p0.map((v, i) => (2 * v + p1[i] + 1) / 3 | 0).concat(255));
        pal.push(p0.map((v, i) => (v + 2 * p1[i] + 1) / 3 | 0).concat(255));
    } else {
        pal.push(p0.map((v, i) => (v + p1[i] + 1) >> 1).concat(255));
        pal.push([0, 0, 0, 0]);
    }
    const bits = (b[at + 4] | (b[at + 5] << 8) | (b[at + 6] << 16) | (b[at + 7] << 24)) >>> 0;
    for (let i = 0; i < 16; i++) {
        const c = pal[(bits >>> (i * 2)) & 3];
        out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = c[3];
    }
}

// An 8-byte BC4-style block into channel ch of out.
function alphaBlock(b, at, out, ch) {
    const a0 = b[at], a1 = b[at + 1];
    const pal = [a0, a1];
    if (a0 > a1) for (let i = 1; i < 7; i++) pal.push(((7 - i) * a0 + i * a1 + 3) / 7 | 0);
    else { for (let i = 1; i < 5; i++) pal.push(((5 - i) * a0 + i * a1 + 2) / 5 | 0); pal.push(0, 255); }
    let lo = (b[at + 2] | (b[at + 3] << 8) | (b[at + 4] << 16)) >>> 0;
    let hi = (b[at + 5] | (b[at + 6] << 8) | (b[at + 7] << 16)) >>> 0;
    for (let i = 0; i < 16; i++) {
        const src = i < 8 ? lo : hi;
        out[i * 4 + ch] = pal[(src >>> ((i & 7) * 3)) & 7];
    }
}

// ---- BC7 ----------------------------------------------------------------------

const BC7_RGB_BITS = [4, 6, 5, 7, 5, 7, 7, 5];
const BC7_A_BITS = [0, 0, 0, 0, 6, 8, 7, 5];
const BC7_PBITS = 0b11001011;

function bc7Block(b, at, out) {
    let pos = 0;
    const bit = () => { const v = (b[at + (pos >> 3)] >> (pos & 7)) & 1; pos++; return v; };
    const bits = (n) => { let v = 0; for (let i = 0; i < n; i++) v |= bit() << i; return v; };
    let mode = 0;
    while (mode < 8 && !bit()) mode++;
    if (mode >= 8) { out.fill(0); return; }
    let parts = 1, partition = 0, rotation = 0, isb = 0;
    if (mode === 0 || mode === 1 || mode === 2 || mode === 3 || mode === 7) {
        parts = mode === 0 || mode === 2 ? 3 : 2;
        partition = bits(mode === 0 ? 4 : 6);
    }
    if (mode === 4 || mode === 5) { rotation = bits(2); if (mode === 4) isb = bit(); }
    const n = parts * 2;
    const ep = Array.from({ length: n }, () => [0, 0, 0, 0]);
    for (let c = 0; c < 3; c++) for (let e = 0; e < n; e++) ep[e][c] = bits(BC7_RGB_BITS[mode]);
    if (BC7_A_BITS[mode]) for (let e = 0; e < n; e++) ep[e][3] = bits(BC7_A_BITS[mode]);
    const hasP = (BC7_PBITS >> mode) & 1;
    if (hasP) {
        for (const e of ep) for (let c = 0; c < 4; c++) e[c] <<= 1;
        if (mode === 1) {
            const p0 = bit(), p1 = bit();
            for (let c = 0; c < 3; c++) { ep[0][c] |= p0; ep[1][c] |= p0; ep[2][c] |= p1; ep[3][c] |= p1; }
        } else {
            for (const e of ep) { const p = bit(); for (let c = 0; c < 4; c++) e[c] |= p; }
        }
    }
    const cb = BC7_RGB_BITS[mode] + hasP, ab = BC7_A_BITS[mode] + hasP;
    for (const e of ep) {
        for (let c = 0; c < 3; c++) { e[c] <<= 8 - cb; e[c] |= e[c] >> cb; }
        if (BC7_A_BITS[mode]) { e[3] <<= 8 - ab; e[3] |= e[3] >> ab; } else e[3] = 255;
    }
    const ib = mode === 0 || mode === 1 ? 3 : mode === 6 ? 4 : 2;
    const ib2 = mode === 4 ? 3 : mode === 5 ? 2 : 0;
    const w1 = ib === 2 ? W2 : ib === 3 ? W3 : W4;
    const w2 = ib2 === 2 ? W2 : W3;
    const table = parts === 2 ? P2 : parts === 3 ? P3 : null;
    const subsetOf = (i) => (table ? table.charCodeAt(partition * 16 + i) - 48 : (i ? 0 : 3));
    const idx = new Array(16);
    for (let i = 0; i < 16; i++) idx[i] = bits(subsetOf(i) >= 3 ? ib - 1 : ib);
    for (let i = 0; i < 16; i++) {
        const s = subsetOf(i) % 3;
        const e0 = ep[s * 2], e1 = ep[s * 2 + 1];
        let r, g, bl, a;
        if (!ib2) {
            r = mix(e0[0], e1[0], w1[idx[i]]); g = mix(e0[1], e1[1], w1[idx[i]]);
            bl = mix(e0[2], e1[2], w1[idx[i]]); a = mix(e0[3], e1[3], w1[idx[i]]);
        } else {
            const i2 = bits(i ? ib2 : ib2 - 1);
            const [cw, ci, aw, ai] = isb ? [w2, i2, w1, idx[i]] : [w1, idx[i], w2, i2];
            r = mix(e0[0], e1[0], cw[ci]); g = mix(e0[1], e1[1], cw[ci]);
            bl = mix(e0[2], e1[2], cw[ci]); a = mix(e0[3], e1[3], aw[ai]);
        }
        if (rotation === 1) [a, r] = [r, a];
        else if (rotation === 2) [a, g] = [g, a];
        else if (rotation === 3) [a, bl] = [bl, a];
        out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = bl; out[i * 4 + 3] = a;
    }
}

// ---- swizzle ------------------------------------------------------------------

const compact = (x) => {
    x &= 0x55555555;
    x = (x ^ (x >> 1)) & 0x33333333;
    x = (x ^ (x >> 2)) & 0x0f0f0f0f;
    x = (x ^ (x >> 4)) & 0x00ff00ff;
    return (x ^ (x >> 8)) & 0x0000ffff;
};

// Morton order to rows; width/height in units of 'unit' bytes (texels or blocks).
export function mortonUnswizzle(data, width, height, unit) {
    const out = new Uint8Array(data.length);
    const min = Math.min(width, height);
    const k = Math.round(Math.log2(min));
    for (let i = 0; i < width * height; i++) {
        let x, y;
        if (height < width) {
            const j = ((i >> (2 * k)) << (2 * k)) | ((compact(i >> 1) & (min - 1)) << k) | (compact(i) & (min - 1));
            x = Math.floor(j / height); y = j % height;
        } else {
            const j = ((i >> (2 * k)) << (2 * k)) | ((compact(i) & (min - 1)) << k) | (compact(i >> 1) & (min - 1));
            x = j % width; y = Math.floor(j / width);
        }
        const p = (y * width + x) * unit;
        if (p + unit <= out.length && (i + 1) * unit <= data.length) out.set(data.subarray(i * unit, (i + 1) * unit), p);
    }
    return out;
}

// ---- textures -------------------------------------------------------------------

const BLOCK = { 0x0f: 8, 0x11: 16, 0x14: 16, 0x16: 8, 0x1c: 16 };
const RAW = { 0x01: 4, 0x02: 2, 0x05: 2, 0x1a: 1 };
const pow2 = (x) => 2 ** Math.ceil(Math.log2(Math.max(1, x)));

export const FORMAT_NAMES = { 0x01: 'BGRA8888', 0x02: 'BGR565', 0x05: 'BGRA4444', 0x0f: 'DXT1', 0x11: 'DXT5', 0x14: 'BC5', 0x16: 'BC4', 0x1a: 'indexed8', 0x1c: 'BC7' };

// tex: { width, height, format, swizzle, scanline, pow2, data, palette }
// -> { width, height, data: Uint8ClampedArray RGBA }
export function decodeV3Texture(tex) {
    const w = tex.width, h = tex.height;
    if (!w || !h || w > 8192 || h > 8192) throw new Error(`bad size ${w}x${h}`);
    const swizzled = !(tex.swizzle & 1);
    const out = new Uint8ClampedArray(w * h * 4);
    const bsize = BLOCK[tex.format];
    if (bsize) {
        const fw = tex.pow2 ? pow2(w) : w, fh = tex.pow2 ? pow2(h) : h;
        const bw = Math.ceil(fw / 4), bh = Math.ceil(fh / 4);
        if (tex.data.length < bw * bh * bsize) throw new Error(`pixel data is short (${tex.data.length} of ${bw * bh * bsize} bytes)`);
        let src = tex.data.subarray(0, bw * bh * bsize);
        if (swizzled && bw >= 1 && bh >= 1 && fw >= 4 && fh >= 4) src = mortonUnswizzle(src, bw, bh, bsize);
        const px = new Uint8Array(64);
        for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
            const at = (by * bw + bx) * bsize;
            px.fill(255);
            switch (tex.format) {
                case 0x0f: colorBlock(src, at, px, false); break;
                case 0x11: colorBlock(src, at + 8, px, true); alphaBlock(src, at, px, 3); break;
                case 0x16: alphaBlock(src, at, px, 0); for (let i = 0; i < 16; i++) { px[i * 4 + 1] = px[i * 4 + 2] = px[i * 4]; } break;
                case 0x14: alphaBlock(src, at, px, 0); alphaBlock(src, at + 8, px, 1); for (let i = 0; i < 16; i++) px[i * 4 + 2] = px[i * 4 + 1]; break;
                case 0x1c: bc7Block(src, at, px); break;
            }
            for (let i = 0; i < 16; i++) {
                const x = bx * 4 + (i & 3), y = by * 4 + (i >> 2);
                if (x >= w || y >= h) continue;
                out.set(px.subarray(i * 4, i * 4 + 4), (y * w + x) * 4);
            }
        }
        return { width: w, height: h, data: out };
    }
    const bpp = RAW[tex.format];
    if (!bpp) throw new Error(`texture format 0x${tex.format.toString(16)} isn't supported`);
    const fw = tex.scanline ? Math.floor(tex.scanline / bpp) : w;
    if (fw < w) throw new Error('scanline is narrower than the texture');
    if (tex.data.length < fw * h * bpp) throw new Error('pixel data is short');
    let src = tex.data.subarray(0, fw * h * bpp);
    if (swizzled) src = mortonUnswizzle(src, fw, h, bpp);
    if (tex.format === 0x1a && !tex.palette) throw new Error('indexed texture without its palette');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const s = (y * fw + x) * bpp, d = (y * w + x) * 4;
        switch (tex.format) {
            case 0x01: out[d] = src[s + 2]; out[d + 1] = src[s + 1]; out[d + 2] = src[s]; out[d + 3] = src[s + 3]; break;
            case 0x02: { const v = src[s] | (src[s + 1] << 8); out[d] = ((v >> 11) & 31) * 255 / 31; out[d + 1] = ((v >> 5) & 63) * 255 / 63; out[d + 2] = (v & 31) * 255 / 31; out[d + 3] = 255; break; }
            case 0x05: { const v = src[s] | (src[s + 1] << 8); out[d] = ((v >> 8) & 15) * 17; out[d + 1] = ((v >> 4) & 15) * 17; out[d + 2] = (v & 15) * 17; out[d + 3] = (v >> 12) * 17; break; }
            case 0x1a: { const p = src[s] * 4; out[d] = tex.palette[p + 2]; out[d + 1] = tex.palette[p + 1]; out[d + 2] = tex.palette[p]; out[d + 3] = tex.palette[p + 3]; break; }
        }
    }
    return { width: w, height: h, data: out };
}
