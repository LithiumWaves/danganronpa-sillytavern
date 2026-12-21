// overworld/room3d/gameRip/v3/cpk.js
//
// CRI "CPK " archives, which Danganronpa V3 (PC) keeps its data in
// (data/win/partition_data_win.cpk and friends).
//   0x00 "CPK "  u32 ?  u32 headerTableSize  u32 ?   then an @UTF table
//   The header table gives TocOffset/ContentOffset; at TocOffset sits
//   "TOC " + 12 bytes, then another @UTF table with one row per file:
//   DirName, FileName, FileSize, ExtractSize, FileOffset.
// @UTF tables are big-endian and sometimes XOR-scrambled. A stored file whose
// FileSize is smaller than its ExtractSize is CRILAYLA-compressed.
// Archives run to gigabytes, so only the tables and the files asked for are
// read (Blob.slice). Formats after CriFsV2Lib (Sewer56) and CriPakTools.

const UTF_MAGIC = 0x40555446; // "@UTF"

const text = (b, enc) => {
    try { return new TextDecoder(enc, { fatal: false }).decode(b); }
    catch { return new TextDecoder().decode(b); }
};

// Unscramble an @UTF table in place (the classic CRI table XOR).
function decryptUtf(b) {
    let m = 0x655f;
    for (let i = 0; i < b.length; i++) {
        b[i] ^= m & 0xff;
        m = Math.imul(m, 0x4115) >>> 0;
    }
}

// -> { name, rows: [{ column: value }] }. Numbers above 2^53 lose precision,
// which no offset in a real archive comes near.
export function parseUtf(bytes) {
    const b = new Uint8Array(bytes);
    let dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b.length < 0x20) throw new Error('CPK table is too short');
    if (dv.getUint32(0) !== UTF_MAGIC) {
        decryptUtf(b);
        if (dv.getUint32(0) !== UTF_MAGIC) throw new Error('CPK table is unreadable (not @UTF)');
    }
    const rowsAt = dv.getUint16(0x0A) + 8;
    const poolAt = dv.getUint32(0x0C) + 8;
    const tableName = dv.getUint32(0x14);
    const columnCount = dv.getUint16(0x18);
    const rowSize = dv.getUint16(0x1A);
    const rowCount = dv.getUint32(0x1C);
    const enc = b[9] === 0 ? 'shift_jis' : 'utf-8';
    const str = (off) => {
        let s = poolAt + off, e = s;
        while (e < b.length && b[e]) e++;
        return text(b.subarray(s, e), enc);
    };
    const size = (t) => [1, 1, 2, 2, 4, 4, 8, 8, 4, 8, 4, 8, 16][t] ?? 0;
    const read = (t, at) => {
        switch (t) {
            case 0: return dv.getUint8(at);
            case 1: return dv.getInt8(at);
            case 2: return dv.getUint16(at);
            case 3: return dv.getInt16(at);
            case 4: return dv.getUint32(at);
            case 5: return dv.getInt32(at);
            case 6: case 7: return dv.getUint32(at) * 2 ** 32 + dv.getUint32(at + 4);
            case 8: return dv.getFloat32(at);
            case 9: return dv.getFloat64(at);
            case 10: return str(dv.getUint32(at));
            case 11: return { offset: dv.getUint32(at), size: dv.getUint32(at + 4) };
            default: return null;
        }
    };
    const columns = [];
    let p = 0x20;
    for (let c = 0; c < columnCount; c++) {
        const flags = b[p++];
        const type = flags & 0x0f;
        const col = { name: '', type, row: !!(flags & 0x40), value: undefined };
        if (flags & 0x10) { col.name = str(dv.getUint32(p)); p += 4; }
        if (flags & 0x20) { col.value = read(type, p); p += size(type); }
        columns.push(col);
    }
    const rows = [];
    for (let r = 0; r < rowCount; r++) {
        let at = rowsAt + r * rowSize;
        const row = {};
        for (const col of columns) {
            if (col.row) { row[col.name] = read(col.type, at); at += size(col.type); }
            else if (col.value !== undefined) row[col.name] = col.value;
        }
        rows.push(row);
    }
    return { name: tableName < b.length ? str(tableName) : '', rows };
}

async function readAt(blob, at, n) {
    if (at < 0 || at + n > blob.size) throw new Error('CPK archive ends early');
    return new Uint8Array(await blob.slice(at, at + n).arrayBuffer());
}

// A 16-byte "CPK "/"TOC " container head, then its table.
async function readTable(blob, at, magic) {
    const head = await readAt(blob, at, 16);
    if (String.fromCharCode(...head.subarray(0, 4)) !== magic) throw new Error(`CPK ${magic.trim()} table missing`);
    const n = new DataView(head.buffer).getUint32(8, true);
    if (n < 0x20 || n > 512 * 1048576) throw new Error(`CPK ${magic.trim()} table has a bad size`);
    return parseUtf(await readAt(blob, at + 16, n));
}

export async function isCpk(blob) {
    if (!blob || blob.size < 0x30) return false;
    const head = await readAt(blob, 0, 4);
    return String.fromCharCode(...head) === 'CPK ';
}

// -> { files: [{ path, offset, size, extractSize }], header }
export async function openCpk(blob) {
    if (!(await isCpk(blob))) throw new Error('not a .cpk archive');
    const header = (await readTable(blob, 0, 'CPK ')).rows[0] || {};
    const toc = Number(header.TocOffset || 0);
    if (!toc) throw new Error('this .cpk has no file names (no TOC), which the reader needs');
    let content = Number(header.ContentOffset || 0);
    if (!content || toc < content) content = toc;
    const table = await readTable(blob, toc, 'TOC ');
    const files = table.rows.map(r => {
        const dir = String(r.DirName || '').replace(/\\/g, '/').replace(/\/+$/, '');
        const name = String(r.FileName || '');
        const size = Number(r.FileSize || 0);
        return {
            path: dir ? `${dir}/${name}` : name,
            offset: Number(r.FileOffset || 0) + content,
            size,
            extractSize: Number(r.ExtractSize || size),
        };
    });
    return { files, header };
}

// ---- CRILAYLA ------------------------------------------------------------

const LAYLA = [0x43, 0x52, 0x49, 0x4c, 0x41, 0x59, 0x4c, 0x41];
export const isLayla = (b) => b.length >= 0x10 && LAYLA.every((c, i) => b[i] === c);

export function decompressLayla(input) {
    const dv = new DataView(input.buffer, input.byteOffset, input.byteLength);
    const dataSize = dv.getUint32(8, true);
    const headOff = dv.getUint32(12, true);
    const rawAt = headOff + 0x10;
    if (rawAt + 0x100 > input.length) throw new Error('CRILAYLA data ends early');
    const out = new Uint8Array(dataSize + 0x100);
    out.set(input.subarray(rawAt, rawAt + 0x100), 0);
    // The bit stream runs backwards from rawAt: each byte MSB first.
    let ptr = rawAt, left = 0;
    const bit = () => {
        if (left === 0) { ptr--; left = 7; } else left--;
        if (ptr < 0x10) throw new Error('CRILAYLA stream ends early');
        return (input[ptr] >> left) & 1;
    };
    const bits = (n) => { let v = 0; while (n--) v = (v << 1) | bit(); return v; };
    let w = out.length - 1;
    const min = 0x100;
    while (w >= min) {
        if (bit()) {
            const offset = bits(13) + 3;
            let len = 3, lvl = bits(2);
            len += lvl;
            if (lvl === 3) {
                lvl = bits(3); len += lvl;
                if (lvl === 7) {
                    lvl = bits(5); len += lvl;
                    if (lvl === 31) do { lvl = bits(8); len += lvl; } while (lvl === 255);
                }
            }
            for (let i = 0; i < len && w >= min; i++, w--) out[w] = out[w + offset];
        } else {
            out[w--] = bits(8);
        }
    }
    return out;
}

// One file's bytes, decompressed.
export async function readCpkEntry(blob, entry) {
    const raw = await readAt(blob, entry.offset, entry.size);
    if (isLayla(raw)) return decompressLayla(raw);
    return raw;
}

// ---- builders (tests) ------------------------------------------------------

// A CRILAYLA stream for `data` (> 0x100 bytes), with back-references where it
// finds them, so the decoder's copy path gets exercised.
export function compressLayla(data) {
    const head = data.subarray(0, 0x100);
    const body = data.subarray(0x100);
    const bitsOut = [];
    const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bitsOut.push((v >> i) & 1); };
    let p = body.length - 1;
    while (p >= 0) {
        let best = 0, bestOff = 0;
        for (let off = 3; off <= 8194 && p + off < body.length; off++) {
            let l = 0;
            while (l < 300 && p - l >= 0 && body[p - l] === body[p - l + off]) l++;
            if (l > best) { best = l; bestOff = off; }
        }
        if (best >= 3) {
            put(1, 1); put(bestOff - 3, 13);
            let L = best - 3;
            const lv = (n, max) => { const v = Math.min(L, max); put(v, n); L -= v; return v === max; };
            if (lv(2, 3) && lv(3, 7) && lv(5, 31)) { while (lv(8, 255)); }
            p -= best;
        } else {
            put(0, 1); put(body[p], 8); p--;
        }
    }
    const nBytes = Math.ceil(bitsOut.length / 8);
    const stream = new Uint8Array(nBytes);
    // Byte k of the read order lives at stream[nBytes - 1 - k].
    bitsOut.forEach((v, i) => { if (v) stream[nBytes - 1 - (i >> 3)] |= 0x80 >> (i & 7); });
    const out = new Uint8Array(0x10 + nBytes + 0x100);
    out.set(LAYLA, 0);
    const dv = new DataView(out.buffer);
    dv.setUint32(8, body.length, true);
    dv.setUint32(12, nBytes, true);
    out.set(stream, 0x10);
    out.set(head, 0x10 + nBytes);
    return out;
}

// An @UTF table. columns: [{ name, type, values: [...] }] (all row-stored),
// or { name, type, value } for a constant column.
export function buildUtf(tableName, columns, rowCount) {
    const enc = new TextEncoder();
    const pool = [];
    let poolLen = 0;
    const strOff = new Map();
    const addStr = (s) => {
        if (strOff.has(s)) return strOff.get(s);
        const b = enc.encode(s + '\0');
        strOff.set(s, poolLen); pool.push(b); poolLen += b.length;
        return strOff.get(s);
    };
    addStr('<NULL>');
    const tn = addStr(tableName);
    const size = (t) => [1, 1, 2, 2, 4, 4, 8, 8, 4, 8, 4, 8, 16][t];
    const colBytes = [];
    let rowSize = 0;
    for (const c of columns) {
        addStr(c.name);
        if ('value' in c) { colBytes.push(1 + 4 + size(c.type)); if (c.type === 10) addStr(c.value); }
        else { colBytes.push(1 + 4); rowSize += size(c.type); for (const v of c.values) if (c.type === 10) addStr(v); }
    }
    const colsLen = colBytes.reduce((a, b) => a + b, 0);
    const rowsAt = 0x20 + colsLen;
    const poolAt = rowsAt + rowSize * rowCount;
    const total = (poolAt + poolLen + 7) & ~7;
    const b = new Uint8Array(total);
    const dv = new DataView(b.buffer);
    dv.setUint32(0, UTF_MAGIC);
    dv.setUint32(4, total - 8);
    b[9] = 1; // UTF-8 strings
    dv.setUint16(0x0A, rowsAt - 8);
    dv.setUint32(0x0C, poolAt - 8);
    dv.setUint32(0x10, total - 8);
    dv.setUint32(0x14, tn);
    dv.setUint16(0x18, columns.length);
    dv.setUint16(0x1A, rowSize);
    dv.setUint32(0x1C, rowCount);
    const write = (t, at, v) => {
        switch (t) {
            case 0: case 1: dv.setUint8(at, v); break;
            case 2: case 3: dv.setUint16(at, v); break;
            case 4: case 5: dv.setUint32(at, v); break;
            case 6: case 7: dv.setUint32(at, Math.floor(v / 2 ** 32)); dv.setUint32(at + 4, v >>> 0); break;
            case 10: dv.setUint32(at, strOff.get(v)); break;
            default: throw new Error('buildUtf: unsupported type');
        }
    };
    let p = 0x20;
    for (const c of columns) {
        const constant = 'value' in c;
        b[p++] = c.type | 0x10 | (constant ? 0x20 : 0x40);
        dv.setUint32(p, strOff.get(c.name)); p += 4;
        if (constant) { write(c.type, p, c.value); p += size(c.type); }
    }
    for (let r = 0; r < rowCount; r++) {
        let at = rowsAt + r * rowSize;
        for (const c of columns) if (!('value' in c)) { write(c.type, at, c.values[r]); at += size(c.type); }
    }
    let q = poolAt;
    for (const s of pool) { b.set(s, q); q += s.length; }
    return b;
}

const container = (magic, table) => {
    const out = new Uint8Array(16 + table.length);
    out.set(new TextEncoder().encode(magic), 0);
    new DataView(out.buffer).setUint32(8, table.length, true);
    out.set(table, 16);
    return out;
};

// files: [{ path, data, compress }] -> Uint8Array of a minimal CPK.
export function buildCpk(files, { scramble = false } = {}) {
    const stored = files.map(f => (f.compress ? compressLayla(f.data) : f.data));
    // Real archives put the TOC first and count file offsets from it.
    const toc = 0x800;
    const split = files.map(f => { const i = f.path.lastIndexOf('/'); return i < 0 ? ['', f.path] : [f.path.slice(0, i), f.path.slice(i + 1)]; });
    const tocFor = (offsets) => buildUtf('CpkTocInfo', [
        { name: 'DirName', type: 10, values: split.map(s => s[0]) },
        { name: 'FileName', type: 10, values: split.map(s => s[1]) },
        { name: 'FileSize', type: 4, values: stored.map(d => d.length) },
        { name: 'ExtractSize', type: 4, values: files.map(f => f.data.length) },
        { name: 'FileOffset', type: 6, values: offsets },
        { name: 'ID', type: 4, values: files.map((_, i) => i) },
    ], files.length);
    const tocLen = 16 + tocFor(files.map(() => 0)).length;
    const content = (toc + tocLen + 0x7ff) & ~0x7ff;
    let at = content;
    const offsets = stored.map(d => { const o = at; at = (at + d.length + 0x7ff) & ~0x7ff; return o; });
    const tocTable = tocFor(offsets.map(o => o - toc));
    if (scramble) decryptUtf(tocTable); // the XOR is its own inverse
    const tocBlock = container('TOC ', tocTable);
    const header = container('CPK ', buildUtf('CpkHeader', [
        { name: 'ContentOffset', type: 6, values: [content] },
        { name: 'TocOffset', type: 6, values: [toc] },
        { name: 'TocSize', type: 6, values: [tocBlock.length] },
        { name: 'Files', type: 4, values: [files.length] },
    ], 1));
    const out = new Uint8Array(at);
    out.set(header, 0);
    out.set(tocBlock, toc);
    stored.forEach((d, i) => out.set(d, offsets[i]));
    return out;
}
