// overworld/room3d/gameRip/wad.js
//
// The PC Danganronpa games (Trigger Happy Havoc, Goodbye Despair) keep their
// data in "AGAR" .wad archives:
//   "AGAR"  u32 major  u32 minor  u32 headerSize  [header]
//   u32 fileCount, per file: u32 nameLen, name, u64 size, u64 offset
//   u32 dirCount,  per dir:  u32 nameLen, name, u32 n, per child: u32 nameLen, name, u8 kind
//   file data; each offset counts from the end of the tables.
// Nothing is compressed. The archive is a File picked from the player's own
// install, often over a gigabyte, so only the tables and the entries asked
// for are read (Blob.slice), never the whole thing.

const CHUNK = 1 << 20;
const MAX_NAME = 1024;
const MAX_FILES = 500000;

// Reads a Blob from the start, a slice at a time, as the parser asks.
class BlobCursor {
    constructor(blob) { this.blob = blob; this.buf = new Uint8Array(0); this.base = 0; this.pos = 0; }
    async need(n) {
        while (this.pos + n > this.base + this.buf.length) {
            const from = this.base + this.buf.length;
            if (from >= this.blob.size) throw new Error('not a .wad archive (it ends too early)');
            const more = new Uint8Array(await this.blob.slice(from, Math.min(this.blob.size, from + Math.max(CHUNK, n))).arrayBuffer());
            // Drop what's already been read so the buffer stays small.
            const keep = this.buf.subarray(this.pos - this.base);
            const next = new Uint8Array(keep.length + more.length);
            next.set(keep, 0); next.set(more, keep.length);
            this.base = this.pos; this.buf = next;
        }
        return new DataView(this.buf.buffer, this.buf.byteOffset + (this.pos - this.base), n);
    }
    async u8() { const v = (await this.need(1)).getUint8(0); this.pos += 1; return v; }
    async u32() { const v = (await this.need(4)).getUint32(0, true); this.pos += 4; return v; }
    async u64() {
        const d = await this.need(8);
        const v = d.getUint32(0, true) + d.getUint32(4, true) * 2 ** 32;
        this.pos += 8;
        return v;
    }
    async bytes(n) {
        const d = await this.need(n);
        this.pos += n;
        return new Uint8Array(d.buffer, d.byteOffset, n);
    }
    async name() {
        const n = await this.u32();
        if (n > MAX_NAME) throw new Error('not a .wad archive (bad name length)');
        return new TextDecoder().decode(await this.bytes(n));
    }
}

export async function isWad(blob) {
    if (!blob || blob.size < 16) return false;
    const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    return String.fromCharCode(...head) === 'AGAR';
}

// Resolves to { files: [{ path, size, offset }], dataStart, version }.
// `offset` is absolute within the blob.
export async function openWad(blob) {
    if (!(await isWad(blob))) throw new Error('not a Danganronpa .wad archive (no AGAR header)');
    const c = new BlobCursor(blob);
    await c.bytes(4);
    const major = await c.u32();
    const minor = await c.u32();
    const headerSize = await c.u32();
    if (headerSize > (1 << 20)) throw new Error('not a .wad archive (bad header size)');
    if (headerSize) await c.bytes(headerSize);
    const count = await c.u32();
    if (count > MAX_FILES) throw new Error('not a .wad archive (too many files)');
    const raw = [];
    for (let i = 0; i < count; i++) {
        const path = await c.name();
        const size = await c.u64();
        const offset = await c.u64();
        raw.push({ path, size, offset });
    }
    const dirs = await c.u32();
    if (dirs > MAX_FILES) throw new Error('not a .wad archive (too many folders)');
    for (let i = 0; i < dirs; i++) {
        await c.name();
        const n = await c.u32();
        if (n > MAX_FILES) throw new Error('not a .wad archive (bad folder)');
        for (let j = 0; j < n; j++) { await c.name(); await c.u8(); }
    }
    const dataStart = c.pos;
    const files = [];
    for (const f of raw) {
        const offset = dataStart + f.offset;
        if (offset + f.size > blob.size) continue; // a damaged entry: skip it, keep the rest
        files.push({ path: f.path.replace(/\\/g, '/'), size: f.size, offset });
    }
    return { files, dataStart, version: `${major}.${minor}` };
}

export async function readWadEntry(blob, entry) {
    return new Uint8Array(await blob.slice(entry.offset, entry.offset + entry.size).arrayBuffer());
}

// Builds an AGAR archive in memory: [{ path, data: Uint8Array }]. Used by
// the tests and the in-browser self-check; the game's own archives are
// only ever read.
export function buildWad(entries) {
    const enc = new TextEncoder();
    const names = entries.map(e => enc.encode(e.path));
    const dirs = new Map();
    for (const e of entries) {
        const parts = e.path.split('/');
        for (let i = 0; i < parts.length; i++) {
            const dir = parts.slice(0, i).join('/');
            if (!dirs.has(dir)) dirs.set(dir, new Map());
            dirs.get(dir).set(parts[i], i === parts.length - 1 ? 0 : 1);
        }
    }
    let tableSize = 16 + 4;
    names.forEach(n => { tableSize += 4 + n.length + 16; });
    tableSize += 4;
    for (const [d, kids] of dirs) {
        tableSize += 4 + enc.encode(d).length + 4;
        for (const k of kids.keys()) tableSize += 4 + enc.encode(k).length + 1;
    }
    const dataSize = entries.reduce((s, e) => s + e.data.length, 0);
    const out = new Uint8Array(tableSize + dataSize);
    const dv = new DataView(out.buffer);
    let p = 0;
    const u32 = (v) => { dv.setUint32(p, v, true); p += 4; };
    const u64 = (v) => { dv.setUint32(p, v % 2 ** 32, true); dv.setUint32(p + 4, Math.floor(v / 2 ** 32), true); p += 8; };
    const str = (b) => { u32(b.length); out.set(b, p); p += b.length; };
    out.set(enc.encode('AGAR'), 0); p = 4;
    u32(1); u32(1); u32(0);
    u32(entries.length);
    let off = 0;
    entries.forEach((e, i) => { str(names[i]); u64(e.data.length); u64(off); off += e.data.length; });
    u32(dirs.size);
    for (const [d, kids] of dirs) {
        str(enc.encode(d)); u32(kids.size);
        for (const [k, isDir] of kids) { str(enc.encode(k)); out[p++] = isDir; }
    }
    for (const e of entries) { out.set(e.data, p); p += e.data.length; }
    return out;
}
