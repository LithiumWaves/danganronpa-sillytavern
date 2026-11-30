// overworld/room3d/zipReader.js
//
// A small read-only zip reader with no dependencies, for the room-model
// importer. It walks the central directory and inflates entries with the
// platform's DecompressionStream("deflate-raw"). Stored (method 0) and
// deflated (method 8) entries are supported; zip64 and encryption are not,
// which is fine for room rips (a few MB each).
//
// Lookups are case-insensitive and ignore folders, because game rips often
// reference "Wall01.PNG" from the .mtl while the file is "wall01.png" in a
// subfolder of the zip.

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

function findEocd(view) {
    // The end-of-central-directory record is 22 bytes plus a comment of up
    // to 65535 bytes, so scan backwards from the end.
    const min = Math.max(0, view.byteLength - 22 - 0xffff);
    for (let i = view.byteLength - 22; i >= min; i--) {
        if (view.getUint32(i, true) === SIG_EOCD) return i;
    }
    throw new Error('not a zip file (no end-of-central-directory record)');
}

function decodeName(bytes, utf8) {
    try {
        return new TextDecoder(utf8 ? 'utf-8' : 'utf-8', { fatal: false }).decode(bytes);
    } catch {
        return String.fromCharCode(...bytes);
    }
}

async function inflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function baseName(path) {
    return String(path || '').replace(/\\/g, '/').split('/').pop();
}

// Returns { entries: [{ name, size }], has(name), read(name) -> Uint8Array,
// readText(name) -> string, find(predicate) -> name[] }.
export async function openZip(input) {
    const buf = input instanceof ArrayBuffer ? input
        : ArrayBuffer.isView(input) ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)
        : await input.arrayBuffer();
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);
    const eocd = findEocd(view);
    const count = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true);

    const entries = [];
    for (let i = 0; i < count; i++) {
        if (view.getUint32(p, true) !== SIG_CEN) throw new Error('corrupt zip central directory');
        const flags = view.getUint16(p + 8, true);
        const method = view.getUint16(p + 10, true);
        const compSize = view.getUint32(p + 20, true);
        const size = view.getUint32(p + 24, true);
        const nameLen = view.getUint16(p + 28, true);
        const extraLen = view.getUint16(p + 30, true);
        const commentLen = view.getUint16(p + 32, true);
        const localOffset = view.getUint32(p + 42, true);
        const name = decodeName(bytes.subarray(p + 46, p + 46 + nameLen), flags & 0x800);
        p += 46 + nameLen + extraLen + commentLen;
        if (name.endsWith('/')) continue; // folder
        if (baseName(name).startsWith('._') || name.startsWith('__MACOSX/')) continue; // macOS junk
        entries.push({ name, size, compSize, method, flags, localOffset });
    }

    // basename (lowercase) -> entry; full path (lowercase) -> entry.
    const byBase = new Map();
    const byPath = new Map();
    for (const e of entries) {
        byPath.set(e.name.toLowerCase(), e);
        const b = baseName(e.name).toLowerCase();
        if (!byBase.has(b)) byBase.set(b, e);
    }

    function lookup(name) {
        const n = String(name || '').replace(/\\/g, '/').replace(/^\.?\//, '').toLowerCase();
        return byPath.get(n) || byBase.get(baseName(n));
    }

    async function read(name) {
        const e = lookup(name);
        if (!e) throw new Error(`"${name}" is not in the zip`);
        if (e.flags & 0x1) throw new Error(`"${e.name}" is encrypted`);
        if (view.getUint32(e.localOffset, true) !== SIG_LOC) throw new Error('corrupt zip local header');
        const nameLen = view.getUint16(e.localOffset + 26, true);
        const extraLen = view.getUint16(e.localOffset + 28, true);
        const start = e.localOffset + 30 + nameLen + extraLen;
        const data = bytes.subarray(start, start + e.compSize);
        if (e.method === 0) return data.slice();
        if (e.method === 8) return inflateRaw(data);
        throw new Error(`"${e.name}" uses unsupported compression (method ${e.method})`);
    }

    return {
        entries: entries.map(({ name, size }) => ({ name, size })),
        has: (name) => !!lookup(name),
        resolve: (name) => lookup(name)?.name || null,
        read,
        readText: async (name) => new TextDecoder('utf-8').decode(await read(name)),
        find: (pred) => entries.map(e => e.name).filter(pred),
    };
}
