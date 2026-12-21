// overworld/room3d/gameRip/v3/spc.js
//
// Danganronpa V3's "CPS." packs (.spc), which hold a room's .srd/.srdv/.srdi.
//   optional "$CMP" wrapper (chunked "$CLN"/"$CL1"/"$CL2"/"$CR0" compression)
//   "CPS."  0x24 ?  u32 fileCount (0x28)  u32 ?  0x10 ?  "Root" (0x40)  0x0C ?
//   then the files from 0x50.
//   per file: u16 cmpFlag  u16 ?  u32 cmpSize  u32 decSize  u32 nameLen
//             0x10 ?  name (+NUL, padded to 16)  data (padded to 16)
//   cmpFlag 1 = stored, 2 = V3's own LZ ("spc_dec"), 3 = in a separate file.
// After BlackDragonHunt's drv3 tools (spc_ex.py, drv3_dec.py).

const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));

// Bits of the flag byte are read low to high after reversing, i.e. MSB first.
const reverse8 = (b) => {
    b = ((b & 0xf0) >> 4) | ((b & 0x0f) << 4);
    b = ((b & 0xcc) >> 2) | ((b & 0x33) << 2);
    return ((b & 0xaa) >> 1) | ((b & 0x55) << 1);
};

export function spcDecompress(data, size = 0) {
    let out = new Uint8Array(Math.max(16, size || data.length * 2));
    let n = 0;
    const grow = (k) => {
        if (n + k <= out.length) return;
        const next = new Uint8Array(Math.max(out.length * 2, n + k));
        next.set(out.subarray(0, n)); out = next;
    };
    let flag = 1, p = 0;
    while (p < data.length) {
        if (flag === 1) flag = 0x100 | reverse8(data[p++]);
        if (p >= data.length) break;
        if (flag & 1) {
            grow(1); out[n++] = data[p++];
        } else {
            if (p + 1 >= data.length) break;
            const b = data[p] | (data[p + 1] << 8);
            p += 2;
            const count = (b >> 10) + 2;
            const offset = b & 1023;
            grow(count);
            for (let i = 0; i < count; i++) {
                const from = n - 1024 + offset;
                if (from < 0) throw new Error('compressed .spc data points before its start');
                out[n] = out[from]; n++;
            }
        }
        flag >>= 1;
    }
    return out.subarray(0, n);
}

// One $CL chunk into out at n; returns the new n.
function clDecompress(data, mode, out, n) {
    const shift = mode === '$CLN' ? 8 : mode === '$CL1' ? 7 : 6;
    const mask = (1 << shift) - 1;
    let p = 0;
    while (p < data.length) {
        const b = data[p++];
        if (b & 1) {
            const count = (b & mask) >> 1;
            const offset = ((b >> shift) << 8) | data[p++];
            if (offset < 1 || offset > n) throw new Error('$CMP data points before its start');
            if (n + count > out.length) throw new Error('$CMP data runs past its stated size');
            for (let i = 0; i < count; i++, n++) out[n] = out[n - offset];
        } else {
            const count = Math.min(b >> 1, data.length - p);
            if (n + count > out.length) throw new Error('$CMP data runs past its stated size');
            out.set(data.subarray(p, p + count), n);
            n += count; p += count;
        }
    }
    return n;
}

// Undo a "$CMP" wrapper; anything else comes back as is.
export function unwrapCmp(b) {
    if (b.length < 0x20 || ascii(b, 0, 4) !== '$CMP') return b;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const decSize = dv.getUint32(0x10);
    const out = new Uint8Array(decSize);
    let n = 0;
    let p = 0x20;
    while (p + 0x10 <= b.length) {
        const mode = ascii(b, p, 4);
        if (!mode.startsWith('$CL') && mode !== '$CR0') break;
        const cmp = dv.getUint32(p + 8);
        const chunk = b.subarray(p + 0x10, p + cmp);
        if (mode === '$CR0') {
            if (n + chunk.length > decSize) throw new Error('$CMP data runs past its stated size');
            out.set(chunk, n); n += chunk.length;
        } else n = clDecompress(chunk, mode, out, n);
        p += cmp;
    }
    if (n !== decSize) throw new Error(`$CMP data came out ${n} bytes, not ${decSize}`);
    return out;
}

export const isSpc = (b) => {
    if (!b || b.length < 0x40) return false;
    const m = ascii(b, 0, 4);
    return m === 'CPS.' || m === '$CMP';
};

// -> [{ name, data, flag, error }]. Nested .spc files are opened in turn and
// their entries listed as "outer.spc/inner.srd".
export function parseSpc(bytes, prefix = '', depth = 0) {
    const b = unwrapCmp(bytes);
    if (ascii(b, 0, 4) !== 'CPS.') throw new Error('not an .spc pack');
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const count = dv.getUint32(0x28, true);
    if (ascii(b, 0x40, 4) !== 'Root') throw new Error('.spc pack has no file table');
    if (count > 100000) throw new Error('.spc pack has a bad file count');
    const files = [];
    let p = 0x50;
    for (let i = 0; i < count; i++) {
        if (p + 0x20 > b.length) throw new Error('.spc pack ends early');
        const flag = dv.getUint16(p, true);
        const cmpSize = dv.getUint32(p + 4, true);
        const decSize = dv.getUint32(p + 8, true);
        const nameLen = dv.getUint32(p + 12, true) + 1;
        p += 0x20;
        const name = new TextDecoder().decode(b.subarray(p, p + nameLen - 1));
        p += nameLen + ((0x10 - (nameLen % 0x10)) % 0x10);
        const raw = b.subarray(p, p + cmpSize);
        p += cmpSize + ((0x10 - (cmpSize % 0x10)) % 0x10);
        const entry = { name: prefix + name, flag, size: decSize, data: null, error: null };
        try {
            if (flag === 1) entry.data = raw;
            else if (flag === 2) entry.data = spcDecompress(raw, decSize);
            else entry.error = flag === 3 ? 'kept in a separate file' : `unknown compression ${flag}`;
        } catch (e) { entry.error = e.message || String(e); }
        if (entry.data && depth < 3 && /\.spc$/i.test(name) && isSpc(entry.data)) {
            try { files.push(...parseSpc(entry.data, `${entry.name}/`, depth + 1)); continue; }
            catch { /* list the inner pack as a plain file */ }
        }
        files.push(entry);
    }
    return files;
}

// ---- builders (tests) ------------------------------------------------------

// spc_dec's format, with back-references where it finds them.
export function spcCompress(data) {
    const out = [];
    let i = 0;
    while (i < data.length) {
        const flagAt = out.length; out.push(0);
        let flag = 0;
        for (let k = 0; k < 8 && i < data.length; k++) {
            let best = 0, bestFrom = 0;
            for (let from = Math.max(0, i - 1024); from < i; from++) {
                let l = 0;
                while (l < 65 && i + l < data.length && data[from + l] === data[i + l]) l++;
                if (l > best) { best = l; bestFrom = from; }
            }
            if (best >= 2) {
                const offset = bestFrom - (i - 1024);
                const v = ((best - 2) << 10) | offset;
                out.push(v & 0xff, v >> 8);
                i += best;
            } else {
                flag |= 1 << k; // literal
                out.push(data[i++]);
            }
        }
        out[flagAt] = reverse8(flag);
    }
    return Uint8Array.from(out);
}

// files: [{ name, data, compress }] -> Uint8Array
export function buildSpc(files) {
    const enc = new TextEncoder();
    const parts = [];
    const head = new Uint8Array(0x50);
    head.set(enc.encode('CPS.'), 0);
    new DataView(head.buffer).setUint32(0x28, files.length, true);
    head.set(enc.encode('Root'), 0x40);
    parts.push(head);
    for (const f of files) {
        const data = f.compress ? spcCompress(f.data) : f.data;
        const name = enc.encode(f.name);
        const nameLen = name.length + 1;
        const h = new Uint8Array(0x20);
        const dv = new DataView(h.buffer);
        dv.setUint16(0, f.compress ? 2 : 1, true);
        dv.setUint16(2, 4, true);
        dv.setUint32(4, data.length, true);
        dv.setUint32(8, f.data.length, true);
        dv.setUint32(12, name.length, true);
        parts.push(h);
        const n = new Uint8Array(nameLen + ((0x10 - (nameLen % 0x10)) % 0x10));
        n.set(name); parts.push(n);
        const d = new Uint8Array(data.length + ((0x10 - (data.length % 0x10)) % 0x10));
        d.set(data); parts.push(d);
    }
    const total = parts.reduce((a, x) => a + x.length, 0);
    const out = new Uint8Array(total);
    let at = 0;
    for (const x of parts) { out.set(x, at); at += x.length; }
    return out;
}

// A "$CMP" wrapper: one $CLN chunk of literal runs and back-references
// (in $CLN a reference is one byte of count, one of offset 1-255).
export function wrapCmp(data) {
    const body = [];
    let lit = [];
    const flush = () => { if (lit.length) { body.push(lit.length << 1, ...lit); lit = []; } };
    let i = 0;
    while (i < data.length) {
        let best = 0, bestOff = 0;
        for (let off = 1; off <= Math.min(i, 255); off++) {
            let l = 0;
            while (l < 127 && i + l < data.length && data[i + l - off] === data[i + l]) l++;
            if (l > best) { best = l; bestOff = off; }
        }
        if (best >= 3) { flush(); body.push((best << 1) | 1, bestOff); i += best; continue; }
        lit.push(data[i++]);
        if (lit.length === 127) flush();
    }
    flush();
    const chunk = new Uint8Array(0x10 + body.length);
    chunk.set(new TextEncoder().encode('$CLN'), 0);
    const cdv = new DataView(chunk.buffer);
    cdv.setUint32(4, data.length);
    cdv.setUint32(8, chunk.length);
    chunk.set(body, 0x10);
    const out = new Uint8Array(0x20 + chunk.length);
    out.set(new TextEncoder().encode('$CMP'), 0);
    const dv = new DataView(out.buffer);
    dv.setUint32(4, out.length);
    dv.setUint32(0x10, data.length);
    dv.setUint32(0x14, out.length);
    out.set(chunk, 0x20);
    return out;
}
