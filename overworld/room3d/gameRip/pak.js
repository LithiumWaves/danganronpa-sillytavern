// overworld/room3d/gameRip/pak.js
//
// The games' .pak container: u32 count, u32 offset[count], then the blobs,
// each running to the next offset (the last to the end). No names, no
// sizes, no magic, so whether a blob is a pak is a guess, checked strictly.

export function parsePak(bytes, { maxCount = 4096 } = {}) {
    if (!bytes || bytes.length < 8) return null;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = dv.getUint32(0, true);
    if (count < 1 || count > maxCount) return null;
    const tableEnd = 4 + count * 4;
    if (tableEnd > bytes.length) return null;
    const offs = [];
    for (let i = 0; i < count; i++) offs.push(dv.getUint32(4 + i * 4, true));
    let prev = tableEnd;
    for (const o of offs) {
        if (o < prev || o > bytes.length) return null;
        prev = o;
    }
    return offs.map((o, i) => bytes.subarray(o, i + 1 < count ? offs[i + 1] : bytes.length));
}

export function buildPak(blobs) {
    const tableEnd = 4 + blobs.length * 4;
    // Entries are 16-byte aligned, as in the game's files.
    const offs = [];
    let p = (tableEnd + 15) & ~15;
    for (const b of blobs) { offs.push(p); p = (p + b.length + 15) & ~15; }
    const out = new Uint8Array(p);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, blobs.length, true);
    offs.forEach((o, i) => { dv.setUint32(4 + i * 4, o, true); out.set(blobs[i], o); });
    return out;
}

// What a blob is, from its first bytes.
export function sniff(bytes) {
    if (!bytes || bytes.length < 4) return 'empty';
    const s = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    if (s === 'OMG.') return 'gmo';
    if (s === 'MIG.') return 'gim';
    if (bytes[0] === 0x89 && s.slice(1) === 'PNG') return 'png';
    if (looksLikeTga(bytes)) return 'tga';
    if (parsePak(bytes)) return 'pak';
    return 'data';
}

export function looksLikeTga(b) {
    if (b.length < 18) return false;
    const idLen = b[0], cmap = b[1], type = b[2];
    if (![1, 2, 3, 9, 10, 11].includes(type) || cmap > 1) return false;
    if ((type === 1 || type === 9) !== (cmap === 1)) return false;
    const w = b[12] | (b[13] << 8), h = b[14] | (b[15] << 8), bpp = b[16];
    if (!w || !h || w > 8192 || h > 8192 || ![8, 15, 16, 24, 32].includes(bpp)) return false;
    return 18 + idLen <= b.length;
}
