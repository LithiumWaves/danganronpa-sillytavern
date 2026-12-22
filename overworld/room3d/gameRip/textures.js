// overworld/room3d/gameRip/textures.js
//
// Texture decoders for the games' room models, to plain RGBA:
//   TGA (what the PC ports ship): colour-mapped, true-colour and grey, raw
//     or RLE, 8/15/16/24/32 bits, either origin.
//   GIM (the PSP format, in case a pak still carries one): 565/5551/4444/
//     8888 and 4/8-bit indexed with a palette, linear or PSP-swizzled.
// Each returns { width, height, data: Uint8ClampedArray } with rows top
// down, or throws on something it can't read.

const MAX_SIDE = 8192;

function px16(v, mode, out, o) {
    if (mode === 'argb1555') { // TGA 15/16-bit: A1 R5 G5 B5
        out[o] = ((v >> 10) & 31) * 255 / 31; out[o + 1] = ((v >> 5) & 31) * 255 / 31; out[o + 2] = (v & 31) * 255 / 31;
        out[o + 3] = 255;
    } else if (mode === 565) {
        out[o] = (v & 31) * 255 / 31; out[o + 1] = ((v >> 5) & 63) * 255 / 63; out[o + 2] = ((v >> 11) & 31) * 255 / 31; out[o + 3] = 255;
    } else if (mode === 5551) {
        out[o] = (v & 31) * 255 / 31; out[o + 1] = ((v >> 5) & 31) * 255 / 31; out[o + 2] = ((v >> 10) & 31) * 255 / 31; out[o + 3] = (v >> 15) ? 255 : 0;
    } else { // 4444
        out[o] = (v & 15) * 17; out[o + 1] = ((v >> 4) & 15) * 17; out[o + 2] = ((v >> 8) & 15) * 17; out[o + 3] = ((v >> 12) & 15) * 17;
    }
}

export function decodeTga(b) {
    if (b.length < 18) throw new Error('TGA too short');
    const idLen = b[0], cmapType = b[1], type = b[2];
    const cmapFirst = b[3] | (b[4] << 8), cmapLen = b[5] | (b[6] << 8), cmapBits = b[7];
    const w = b[12] | (b[13] << 8), h = b[14] | (b[15] << 8), bpp = b[16], desc = b[17];
    if (!w || !h || w > MAX_SIDE || h > MAX_SIDE) throw new Error('TGA has a bad size');
    if (![1, 2, 3, 9, 10, 11].includes(type)) throw new Error(`TGA type ${type} not supported`);
    let p = 18 + idLen;
    let palette = null;
    if (cmapType === 1) {
        const bytes = Math.ceil(cmapBits / 8);
        palette = new Uint8ClampedArray((cmapFirst + cmapLen) * 4);
        for (let i = 0; i < cmapLen; i++) {
            readTrue(b, p + i * bytes, cmapBits, palette, (cmapFirst + i) * 4);
        }
        p += cmapLen * bytes;
    }
    const bytesPer = Math.ceil(bpp / 8);
    const n = w * h;
    const raw = new Uint8ClampedArray(n * 4);
    const pixel = (src, o) => {
        if (type === 1 || type === 9) {
            const idx = bytesPer === 2 ? (b[src] | (b[src + 1] << 8)) : b[src];
            const q = idx * 4;
            if (palette && q + 3 < palette.length) { raw[o] = palette[q]; raw[o + 1] = palette[q + 1]; raw[o + 2] = palette[q + 2]; raw[o + 3] = palette[q + 3]; }
            else raw[o + 3] = 255;
        } else if (type === 3 || type === 11) {
            raw[o] = raw[o + 1] = raw[o + 2] = b[src]; raw[o + 3] = bpp === 16 ? b[src + 1] : 255;
        } else readTrue(b, src, bpp, raw, o);
    };
    if (type < 9) {
        if (p + n * bytesPer > b.length) throw new Error('TGA ends early');
        for (let i = 0; i < n; i++) pixel(p + i * bytesPer, i * 4);
    } else {
        let i = 0;
        while (i < n) {
            if (p >= b.length) throw new Error('TGA ends early');
            const head = b[p++];
            const count = (head & 127) + 1;
            if (head & 128) {
                if (p + bytesPer > b.length) throw new Error('TGA ends early');
                for (let k = 0; k < count && i < n; k++, i++) pixel(p, i * 4);
                p += bytesPer;
            } else {
                if (p + count * bytesPer > b.length) throw new Error('TGA ends early');
                for (let k = 0; k < count && i < n; k++, i++) pixel(p + k * bytesPer, i * 4);
                p += count * bytesPer;
            }
        }
    }
    // Rows come bottom-up unless bit 5 of the descriptor says top-down.
    const topDown = !!(desc & 0x20);
    const rightLeft = !!(desc & 0x10);
    const data = new Uint8ClampedArray(n * 4);
    for (let y = 0; y < h; y++) {
        const sy = topDown ? y : h - 1 - y;
        for (let x = 0; x < w; x++) {
            const sx = rightLeft ? w - 1 - x : x;
            const s = (sy * w + sx) * 4, d = (y * w + x) * 4;
            data[d] = raw[s]; data[d + 1] = raw[s + 1]; data[d + 2] = raw[s + 2];
            data[d + 3] = raw[s + 3];
        }
    }
    // A 32-bit image whose alpha is all zero means "no alpha", not invisible.
    let alphaFilled = false;
    if (bpp === 32 || cmapBits === 32) {
        let any = false;
        for (let i = 3; i < raw.length; i += 4) if (raw[i]) { any = true; break; }
        if (!any) { alphaFilled = true; for (let i = 3; i < data.length; i += 4) data[i] = 255; }
    }
    return { width: w, height: h, data, alphaFilled };
}

// TGA true-colour pixel (BGR order) into RGBA.
function readTrue(b, s, bits, out, o) {
    if (bits === 32) { out[o] = b[s + 2]; out[o + 1] = b[s + 1]; out[o + 2] = b[s]; out[o + 3] = b[s + 3]; }
    else if (bits === 24) { out[o] = b[s + 2]; out[o + 1] = b[s + 1]; out[o + 2] = b[s]; out[o + 3] = 255; }
    else if (bits === 15 || bits === 16) {
        const v = b[s] | (b[s + 1] << 8);
        px16(v, 'argb1555', out, o);
        if (bits === 16 && !(v & 0x8000)) out[o + 3] = 255; // most tools leave the attribute bit unset
    } else { out[o] = out[o + 1] = out[o + 2] = b[s]; out[o + 3] = 255; }
}

// ---- GIM ------------------------------------------------------------------

function unswizzle(src, pitch, rows) {
    // PSP swizzle: 16-byte x 8-row blocks, stored block row by block row.
    const out = new Uint8Array(pitch * rows);
    const bw = pitch / 16;
    let s = 0;
    for (let by = 0; by < rows / 8; by++) {
        for (let bx = 0; bx < bw; bx++) {
            for (let y = 0; y < 8; y++) {
                const d = (by * 8 + y) * pitch + bx * 16;
                out.set(src.subarray(s, s + 16), d);
                s += 16;
            }
        }
    }
    return out;
}

function gimImage(b, at) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const fmt = dv.getUint16(at + 4, true), order = dv.getUint16(at + 6, true);
    const w = dv.getUint16(at + 8, true), h = dv.getUint16(at + 10, true);
    const pitchAlign = dv.getUint16(at + 14, true) || 16, heightAlign = dv.getUint16(at + 16, true) || 8;
    const start = at + dv.getUint32(at + 0x1c, true);
    if (!w || !h || w > MAX_SIDE || h > MAX_SIDE) throw new Error('GIM has a bad size');
    const bits = [16, 16, 16, 32, 4, 8, 16, 32][fmt];
    if (!bits) throw new Error(`GIM format ${fmt} not supported`);
    const rowBytes = Math.ceil(w * bits / 8);
    const pitch = Math.ceil(rowBytes / pitchAlign) * pitchAlign;
    const rows = order ? Math.ceil(h / 8) * 8 : Math.ceil(h / heightAlign) * heightAlign;
    if (start + pitch * (h - 1) + rowBytes > b.length) throw new Error('GIM ends early');
    // Copied into a full-size buffer: the last row's padding may be missing.
    let px = new Uint8Array(pitch * rows);
    px.set(b.subarray(start, Math.min(b.length, start + pitch * rows)));
    if (order) px = unswizzle(px, pitch, rows);
    return { fmt, w, h, pitch, px };
}

export function decodeGim(b) {
    if (String.fromCharCode(...b.subarray(0, 4)) !== 'MIG.') throw new Error('not a GIM');
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let image = null, palette = null;
    const walk = (pos, end, depth) => {
        while (pos + 16 <= end && depth < 8) {
            const type = dv.getUint16(pos, true), size = dv.getUint32(pos + 4, true);
            const child = dv.getUint32(pos + 8, true), data = dv.getUint32(pos + 12, true);
            if (size < 16 || pos + size > end) break;
            if (type === 2 || type === 3) walk(pos + (child || 16), pos + size, depth + 1);
            else if (type === 4 && !image) image = gimImage(b, pos + (data || 16));
            else if (type === 5 && !palette) palette = gimImage(b, pos + (data || 16));
            pos += size;
        }
    };
    walk(16, b.length, 0);
    if (!image) throw new Error('GIM has no image');
    const { fmt, w, h, pitch, px } = image;
    const data = new Uint8ClampedArray(w * h * 4);
    let pal = null;
    if (fmt >= 4) {
        if (!palette) throw new Error('GIM has no palette');
        pal = new Uint8ClampedArray(palette.w * 4);
        decodeDirect(palette, pal, palette.w, 1);
    }
    if (fmt < 4) decodeDirect(image, data, w, h);
    else {
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            let idx;
            if (fmt === 4) { const v = px[y * pitch + (x >> 1)]; idx = x & 1 ? v >> 4 : v & 15; }
            else if (fmt === 5) idx = px[y * pitch + x];
            else if (fmt === 6) idx = px[y * pitch + x * 2] | (px[y * pitch + x * 2 + 1] << 8);
            else idx = px[y * pitch + x * 4] | (px[y * pitch + x * 4 + 1] << 8);
            const s = idx * 4, d = (y * w + x) * 4;
            if (s + 3 < pal.length) { data[d] = pal[s]; data[d + 1] = pal[s + 1]; data[d + 2] = pal[s + 2]; data[d + 3] = pal[s + 3]; }
        }
    }
    return { width: w, height: h, data };
}

function decodeDirect({ fmt, pitch, px }, out, w, h) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const d = (y * w + x) * 4;
        if (fmt === 3) {
            const s = y * pitch + x * 4;
            out[d] = px[s]; out[d + 1] = px[s + 1]; out[d + 2] = px[s + 2]; out[d + 3] = px[s + 3];
        } else {
            const s = y * pitch + x * 2;
            px16(px[s] | (px[s + 1] << 8), fmt === 0 ? 565 : fmt === 1 ? 5551 : 4444, out, d);
        }
    }
}

// A magenta/black check, for a texture that is missing or unreadable.
export function placeholderTexture(size = 8) {
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const d = (y * size + x) * 4, on = ((x >> 1) + (y >> 1)) & 1;
        data[d] = on ? 255 : 0; data[d + 1] = 0; data[d + 2] = on ? 255 : 0; data[d + 3] = 255;
    }
    return { width: size, height: size, data };
}
