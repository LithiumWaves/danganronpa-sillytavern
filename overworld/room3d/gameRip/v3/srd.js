// overworld/room3d/gameRip/v3/srd.js
//
// Danganronpa V3 model data: an .srd block list, with the bulk bytes (vertex
// and index buffers, texture pixels) in the .srdi/.srdv beside it.
//   block: 4-char type  u32be mainLen  u32be subLen  u32be ?
//          main data (padded to 16)  sub-blocks (padded to 16)
//   $VTX vertex buffer, $MSH mesh (links a $VTX and a $MAT), $MAT material
//   (map -> $TXI name), $TXI (-> texture file name), $TXR texture, $TRE/$SCN
//   node tree. Each of those carries an $RSI sub-block holding its name and
//   pointers into the .srdi (0x2…) or .srdv (0x4…).
// After DRV3-Sharp (CaptainSwag101) and BlackDragonHunt's srd_ex.py.

const LOC_SRDI = 0x20000000;
const LOC_SRDV = 0x40000000;

const cstr = (b, at) => {
    let e = at;
    while (e < b.length && b[e]) e++;
    return new TextDecoder().decode(b.subarray(at, e));
};
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const pad16 = (n) => (n + 15) & ~15;

// -> [{ type, main, subs: [...] }]
export function readBlocks(b, depth = 0) {
    const out = [];
    const dv = view(b);
    let p = 0;
    while (p + 16 <= b.length) {
        const type = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
        if (!/^\$[A-Z0-9]{3}$/.test(type)) throw new Error(`.srd block at ${p} isn't one (${JSON.stringify(type)})`);
        const mainLen = dv.getUint32(p + 4);
        const subLen = dv.getUint32(p + 8);
        p += 16;
        if (p + mainLen > b.length) throw new Error(`.srd ${type} block runs past the end`);
        const main = b.subarray(p, p + mainLen);
        p = pad16(p + mainLen);
        let subs = [];
        if (subLen > 0) {
            if (depth < 4) subs = readBlocks(b.subarray(p, Math.min(b.length, p + subLen)), depth + 1);
            p = pad16(p + subLen);
        }
        if (type === '$CT0') { if (depth > 0) break; continue; }
        out.push({ type, main, subs });
    }
    return out;
}

// $RSI: names and data pointers.
export function readRsi(main) {
    const dv = view(main);
    const unk02 = dv.getInt8(2);
    const extCount = main[3];
    const localCount = dv.getInt16(4, true);
    const localAt = dv.getInt16(8, true);
    const stringsAt = dv.getInt32(12, true);
    const external = [];
    for (let i = 0; i < extCount; i++) {
        const at = 16 + i * 16;
        const ptr = dv.getUint32(at, true);
        external.push({ location: ptr & 0xf0000000, address: ptr & 0x0fffffff, length: dv.getUint32(at + 4, true) });
    }
    const local = [];
    for (let i = 0; i < localCount && localAt > 0; i++) {
        const at = localAt + i * 16;
        if (at + 16 > main.length) break;
        const nameAt = dv.getInt32(at, true), dataAt = dv.getInt32(at + 4, true), len = dv.getInt32(at + 8, true);
        local.push({ name: cstr(main, nameAt), data: main.subarray(dataAt, dataAt + len) });
    }
    const strings = [];
    let p = stringsAt;
    while (p > 0 && p < main.length) {
        const s = cstr(main, p);
        strings.push(s);
        p += new TextEncoder().encode(s).length + 1;
    }
    return { unk02, external, local, strings };
}

const rsiOf = (block) => {
    const r = block.subs.find(s => s.type === '$RSI');
    return r ? readRsi(r.main) : null;
};

function txr(main) {
    const dv = view(main);
    return {
        swizzle: dv.getUint16(4, true), width: dv.getUint16(6, true), height: dv.getUint16(8, true),
        scanline: dv.getUint16(10, true), format: main[12], palette: main[14], paletteId: main[15],
    };
}

function mat(main) {
    const dv = view(main);
    const at = dv.getUint16(0x14, true), n = dv.getUint16(0x16, true);
    const maps = [];
    for (let i = 0; i < n; i++) {
        const q = at + i * 4;
        if (q + 4 > main.length) break;
        maps.push({ key: cstr(main, dv.getUint16(q, true)), map: cstr(main, dv.getUint16(q + 2, true)) });
    }
    return maps;
}

function msh(main) {
    const dv = view(main);
    return { vertex: cstr(main, dv.getUint16(4, true)), material: cstr(main, dv.getUint16(6, true)) };
}

function vtx(main) {
    const dv = view(main);
    const meshType = dv.getInt16(6, true);
    const vertexCount = dv.getInt32(8, true);
    const sectionCount = main[0x0f];
    const sectionsAt = dv.getUint16(0x12, true);
    const sections = [];
    for (let i = 0; i < sectionCount; i++) {
        const q = sectionsAt + i * 8;
        if (q + 8 > main.length) break;
        sections.push({ start: dv.getUint32(q, true), stride: dv.getUint32(q + 4, true) });
    }
    return { meshType, vertexCount, sections };
}

// Where a texture's UVs sit: with one section they follow position+normal;
// with more, DRV3-Sharp reads them from the third (the second holds weights).
function uvSource(sections) {
    if (sections.length === 1) return sections[0].stride >= 32 ? { section: 0, offset: 24 } : null;
    if (sections.length >= 3 && sections[2].stride >= 8) return { section: 2, offset: 0 };
    if (sections.length === 2 && sections[1].stride === 8) return { section: 1, offset: 0 };
    return null;
}

// srd: bytes; srdi/srdv: bytes or null.
// -> { meshes: [{ name, positions, uvs, indices, material }],
//      materials: Map(name -> { texture, maps }), textures: Map(name -> tex),
//      stats, warnings }
// tex = { name, width, height, format, swizzle, scanline, pow2, data, palette }
export function readSrd(srd, { srdi = null, srdv = null } = {}) {
    const warnings = [];
    const blocks = readBlocks(srd);
    const fetch = (ext) => {
        const src = ext.location === LOC_SRDI ? srdi : ext.location === LOC_SRDV ? srdv : null;
        if (!src) return null;
        if (ext.address + ext.length > src.length) return null;
        return src.subarray(ext.address, ext.address + ext.length);
    };
    const textures = new Map(), txis = new Map(), mats = new Map(), verts = new Map(), meshes = [];
    const stats = { blocks: blocks.length, meshes: 0, vertices: 0, triangles: 0, textures: 0, formats: [], layouts: [], trees: 0 };
    for (const block of blocks) {
        const rsi = rsiOf(block);
        const name = rsi?.strings[0] || '';
        try {
            switch (block.type) {
                case '$TXR': {
                    const t = txr(block.main);
                    const ext = [...(rsi?.external || [])];
                    let palette = null;
                    if (t.palette === 1 && ext[t.paletteId]) palette = fetch(ext.splice(t.paletteId, 1)[0]);
                    const data = ext[0] ? fetch(ext[0]) : null;
                    if (!data) { warnings.push(`texture ${name}: its pixels aren't in the .srdi/.srdv`); break; }
                    textures.set(name, { name, ...t, pow2: rsi.unk02 === 8, data, palette });
                    stats.textures++;
                    const f = `0x${t.format.toString(16)}${t.swizzle & 1 ? '' : 's'}`;
                    if (!stats.formats.includes(f)) stats.formats.push(f);
                    break;
                }
                case '$TXI': {
                    // main: 0x14 bytes of header, then the texture file name
                    txis.set(name, cstr(block.main, 0x14));
                    break;
                }
                case '$MAT':
                    mats.set(name, mat(block.main));
                    break;
                case '$VTX': {
                    const v = vtx(block.main);
                    const geo = rsi?.external[0] ? fetch(rsi.external[0]) : null;
                    const idx = rsi?.external[1] ? fetch(rsi.external[1]) : null;
                    if (!geo || !idx) { warnings.push(`vertices ${name}: buffers aren't in the .srdi/.srdv`); break; }
                    verts.set(name, readVertices(v, geo, idx, name, warnings));
                    const layout = v.sections.map(s => s.stride).join('+');
                    if (!stats.layouts.includes(layout)) stats.layouts.push(layout);
                    break;
                }
                case '$MSH':
                    meshes.push({ name, ...msh(block.main) });
                    break;
                case '$TRE':
                    stats.trees++;
                    break;
            }
        } catch (e) {
            warnings.push(`${block.type} ${name}: ${e.message || e}`);
        }
    }
    // material -> diffuse texture file name
    const materials = new Map();
    for (const [mname, maps] of mats) {
        const resolved = maps.map(m => ({ map: m.map, texture: txis.get(m.key) || m.key }));
        const color = resolved.find(m => /^COLORMAP/i.test(m.map) && !/^lm/i.test(m.texture))
            || resolved.find(m => /^COLORMAP/i.test(m.map))
            || resolved.find(m => !/^(NORMAL|SPECULAR|REFLECT)/i.test(m.map));
        materials.set(mname, { texture: color?.texture || null, maps: resolved });
    }
    const out = [];
    for (const m of meshes) {
        const v = verts.get(m.vertex);
        if (!v) { warnings.push(`mesh ${m.name}: vertices ${m.vertex} missing`); continue; }
        out.push({ name: m.name, positions: v.positions, uvs: v.uvs, colors: null, indices: v.indices, material: m.material });
        stats.meshes++;
        stats.vertices += v.positions.length / 3;
        stats.triangles += v.indices.length / 3;
    }
    // Vertex buffers no mesh names (some files have no $MSH): show them anyway.
    if (!meshes.length) {
        for (const [vname, v] of verts) {
            out.push({ name: vname, positions: v.positions, uvs: v.uvs, colors: null, indices: v.indices, material: null });
            stats.meshes++;
            stats.vertices += v.positions.length / 3;
            stats.triangles += v.indices.length / 3;
        }
    }
    return { meshes: out, materials, textures, stats, warnings };
}

function readVertices(v, geo, idx, name, warnings) {
    const g = view(geo);
    const n = v.vertexCount;
    const s0 = v.sections[0] || { start: 0, stride: 12 };
    if (s0.stride < 12 || s0.start + s0.stride * (n - 1) + 12 > geo.length) throw new Error('vertex buffer is shorter than its count');
    const positions = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        const at = s0.start + i * s0.stride;
        // The game is left-handed; mirror X (and flip the winding below).
        positions[i * 3] = -g.getFloat32(at, true);
        positions[i * 3 + 1] = g.getFloat32(at + 4, true);
        positions[i * 3 + 2] = g.getFloat32(at + 8, true);
    }
    let uvs = null;
    const src = uvSource(v.sections);
    if (src) {
        const s = v.sections[src.section];
        if (s.start + s.stride * (n - 1) + src.offset + 8 <= geo.length) {
            uvs = new Float32Array(n * 2);
            for (let i = 0; i < n; i++) {
                const at = s.start + i * s.stride + src.offset;
                uvs[i * 2] = g.getFloat32(at, true);
                uvs[i * 2 + 1] = g.getFloat32(at + 4, true);
            }
        } else warnings.push(`${name}: texture coordinates run past the buffer`);
    }
    const count = Math.floor(idx.length / 6) * 3;
    const indices = new Uint32Array(count);
    const d = view(idx);
    let bad = 0;
    for (let i = 0; i < count; i += 3) {
        const a = d.getUint16(i * 2, true), b = d.getUint16(i * 2 + 2, true), c = d.getUint16(i * 2 + 4, true);
        if (a >= n || b >= n || c >= n) { bad++; continue; }
        indices[i] = c; indices[i + 1] = b; indices[i + 2] = a;
    }
    if (bad) warnings.push(`${name}: ${bad} triangles point past the vertex list`);
    return { positions, uvs, indices };
}

// ---- builders (tests) ------------------------------------------------------

const enc = new TextEncoder();
const cat = (parts) => {
    const out = new Uint8Array(parts.reduce((a, x) => a + x.length, 0));
    let at = 0;
    for (const x of parts) { out.set(x, at); at += x.length; }
    return out;
};

export function buildBlock(type, main, subs = []) {
    const sub = cat(subs);
    const out = new Uint8Array(16 + pad16(main.length) + pad16(sub.length));
    out.set(enc.encode(type), 0);
    const dv = new DataView(out.buffer);
    dv.setUint32(4, main.length);
    dv.setUint32(8, sub.length);
    out.set(main, 16);
    out.set(sub, 16 + pad16(main.length));
    return out;
}

// external: [{ location, address, length }]; strings: [name, ...]
export function buildRsi(strings, external = []) {
    const head = new Uint8Array(16 + external.length * 16);
    const dv = new DataView(head.buffer);
    head[0] = 6; head[1] = 5; head[2] = 4; head[3] = external.length;
    dv.setInt16(8, 0, true);
    dv.setInt32(12, head.length, true);
    external.forEach((e, i) => {
        dv.setUint32(16 + i * 16, (e.location | e.address) >>> 0, true);
        dv.setUint32(20 + i * 16, e.length, true);
    });
    return buildBlock('$RSI', cat([head, ...strings.map(s => enc.encode(s + '\0'))]));
}

// A string table helper: lays out a fixed header then strings, returning offsets.
function withStrings(headLen, strings) {
    const offs = [];
    let at = headLen;
    const bytes = strings.map(s => { const b = enc.encode(s + '\0'); offs.push(at); at += b.length; return b; });
    return { offs, tail: cat(bytes), end: at };
}

// One textured mesh: { positions: [x,y,z,...], uvs: [u,v,...], tris: [a,b,c,...],
//   texture: { name, width, height, format, data } }
// -> { srd, srdi, srdv }
export function buildSrd({ meshName = 'mesh0', positions, uvs, tris, texture }) {
    const n = positions.length / 3;
    const stride = 32;
    const geo = new Uint8Array(n * stride);
    const g = new DataView(geo.buffer);
    for (let i = 0; i < n; i++) {
        g.setFloat32(i * stride, -positions[i * 3], true);
        g.setFloat32(i * stride + 4, positions[i * 3 + 1], true);
        g.setFloat32(i * stride + 8, positions[i * 3 + 2], true);
        g.setFloat32(i * stride + 24, uvs[i * 2], true);
        g.setFloat32(i * stride + 28, uvs[i * 2 + 1], true);
    }
    const idx = new Uint8Array(tris.length * 2);
    const d = new DataView(idx.buffer);
    for (let i = 0; i < tris.length; i += 3) {
        d.setUint16(i * 2, tris[i + 2], true); d.setUint16(i * 2 + 2, tris[i + 1], true); d.setUint16(i * 2 + 4, tris[i], true);
    }
    const srdi = cat([geo, new Uint8Array(pad16(geo.length) - geo.length), idx]);
    const idxAt = pad16(geo.length);
    const srdv = texture.data;

    const vtxMain = new Uint8Array(0x30);
    const vdv = new DataView(vtxMain.buffer);
    vdv.setInt32(0, 0, true);
    vdv.setInt16(6, 0, true);
    vdv.setInt32(8, n, true);
    vtxMain[0x0f] = 1;
    vdv.setUint16(0x10, 0x28, true);
    vdv.setUint16(0x12, 0x20, true);
    vdv.setUint16(0x14, 0x2c, true);
    vdv.setUint32(0x20, 0, true);
    vdv.setUint32(0x24, stride, true);
    const vtxName = `${meshName}_vtx`;
    const vtxBlock = buildBlock('$VTX', vtxMain, [buildRsi([vtxName], [
        { location: LOC_SRDI, address: 0, length: geo.length },
        { location: LOC_SRDI, address: idxAt, length: idx.length },
    ])]);

    const matName = `${meshName}_mat`;
    const txiKey = `${meshName}_txi`;
    const ms = withStrings(0x1c, [txiKey, 'COLORMAP0']);
    const matHead = new Uint8Array(0x1c);
    const mdv = new DataView(matHead.buffer);
    mdv.setUint16(0x14, 0x18, true); mdv.setUint16(0x16, 1, true);
    mdv.setUint16(0x18, ms.offs[0], true); mdv.setUint16(0x1a, ms.offs[1], true);
    const matBlock = buildBlock('$MAT', cat([matHead, ms.tail]), [buildRsi([matName])]);

    const txiMain = cat([new Uint8Array(0x14), enc.encode(texture.name + '\0')]);
    const txiBlock = buildBlock('$TXI', txiMain, [buildRsi([txiKey])]);

    const txrMain = new Uint8Array(0x10);
    const tdv = new DataView(txrMain.buffer);
    tdv.setUint32(0, 1, true);
    tdv.setUint16(4, texture.swizzle ?? 1, true);
    tdv.setUint16(6, texture.width, true); tdv.setUint16(8, texture.height, true);
    tdv.setUint16(10, texture.scanline ?? 0, true);
    txrMain[12] = texture.format;
    const txrBlock = buildBlock('$TXR', txrMain, [buildRsi([texture.name], [{ location: LOC_SRDV, address: 0, length: srdv.length }])]);

    const sh = withStrings(0x14, [vtxName, matName, '']);
    const mshHead = new Uint8Array(0x14);
    const shdv = new DataView(mshHead.buffer);
    shdv.setUint16(4, sh.offs[0], true); shdv.setUint16(6, sh.offs[1], true); shdv.setUint16(8, sh.offs[2], true);
    const mshBlock = buildBlock('$MSH', cat([mshHead, sh.tail]), [buildRsi([meshName])]);

    const srd = cat([buildBlock('$CFH', new Uint8Array(0)), txrBlock, txiBlock, matBlock, vtxBlock, mshBlock, buildBlock('$CT0', new Uint8Array(0))]);
    return { srd, srdi, srdv };
}
