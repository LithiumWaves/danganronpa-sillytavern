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

// After DRV3-Sharp's DeserializeMshBlock.
function msh(main) {
    const dv = view(main);
    const out = { vertex: cstr(main, dv.getUint16(4, true)), material: cstr(main, dv.getUint16(6, true)), flag: '', strings: [], nodes: {} };
    if (main.length < 0x14) return out;
    out.flag = cstr(main, dv.getUint16(8, true));
    const stringsAt = dv.getUint16(0x0a, true), namesAt = dv.getUint16(0x0c, true), mapAt = dv.getUint16(0x0e, true);
    const nStrings = main[0x10], nTop = main[0x11], nChild = main[0x12];
    const ptr = (at) => (at + 2 <= main.length ? dv.getUint16(at, true) : 0);
    for (let i = 0; i < nStrings; i++) out.strings.push(cstr(main, ptr(stringsAt + i * 2)));
    for (let i = 0; i < nTop; i++) out.nodes[cstr(main, ptr(namesAt + i * 2))] = [];
    for (let i = 0; i < nChild; i++) {
        const value = cstr(main, ptr(mapAt + i * 4)), key = cstr(main, ptr(mapAt + i * 4 + 2));
        (out.nodes[key] ||= []).push(value);
    }
    return out;
}

// $SCN: the trees that make up the scene.
function scn(main) {
    const dv = view(main);
    const list = (at, n) => Array.from({ length: n }, (_, i) => at + i * 2 + 2 <= main.length ? cstr(main, dv.getUint16(at + i * 2, true)) : '');
    return { trees: list(dv.getUint16(4, true), dv.getUint16(6, true)), other: list(dv.getUint16(8, true), dv.getUint16(10, true)) };
}

// $TRE: a node tree (names only; the depth of each branch gives its parent)
// and one 4x4 matrix. After DRV3-Sharp's DeserializeTreBlock.
// $TRE: the scene's node tree. Each 16-byte branch: name, leaves, leaf
// count, depth, two flag bytes and a matrix index. A branch whose second
// flag byte is 1 moves its subtree by matrix[index] (relative to its
// parent); 5 leaves it where its parent is. The same mesh can hang under
// several branches (repeated railings, a monitor): one copy each.
// The matrices (4x4, column-major) sit between the leaf lists and the
// names: from matrixAt up to the first name.
function tre(main) {
    const dv = view(main);
    const branches = dv.getUint16(6, true);
    const matrixAt = dv.getUint32(12, true);
    const nodes = [];
    let p = 16, firstName = main.length;
    for (let i = 0; i < branches && p + 16 <= main.length; i++, p += 16) {
        const nameAt = dv.getUint32(p, true), leafAt = dv.getUint32(p + 4, true);
        if (nameAt) firstName = Math.min(firstName, nameAt);
        const leafCount = main[p + 8], depth = main[p + 9];
        const leaves = [];
        for (let l = 0; l < leafCount && leafAt && leafAt + l * 8 + 8 <= main.length; l++) {
            const at = dv.getUint32(leafAt + l * 8, true);
            if (at) firstName = Math.min(firstName, at);
            leaves.push({ name: cstr(main, at), extra: dv.getUint32(leafAt + l * 8 + 4, true) });
        }
        const flags = [main[p + 10], main[p + 11], dv.getUint32(p + 12, true)];
        nodes.push({ name: cstr(main, nameAt), depth, flags, matrix: flags[1] === 1 ? flags[2] : null, leaves });
    }
    const matrices = [];
    if (matrixAt) {
        const end = Math.min(firstName, main.length);
        for (let at = matrixAt; at + 64 <= end && matrices.length < 4096; at += 64) {
            matrices.push(Array.from({ length: 16 }, (_, i) => dv.getFloat32(at + i * 4, true)));
        }
    }
    return { maxDepth: dv.getUint32(0, true), nodes, matrix: matrices[0] || null, matrices };
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const isIdentity = (m) => m.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-6);
function mul4(a, b) {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
}
// Matrices are in the game's own (left-handed) space; positions here are
// already mirrored on X, so mirror the matrix the same way.
const mirrorX = (m) => m.map((v, i) => (((i >> 2) === 0) !== ((i & 3) === 0) ? -v : v));

// mesh name -> [{ matrix, node }] for every place a tree hangs it.
export function treePlacements(trees) {
    const out = new Map();
    for (const t of trees) {
        const stack = [], blends = [];
        for (const n of t.nodes) {
            stack.length = Math.max(0, n.depth);
            blends.length = Math.max(0, n.depth);
            let m = stack[n.depth - 1] || IDENTITY;
            const own = n.matrix != null ? t.matrices?.[n.matrix] : null;
            if (own) m = mul4(m, mirrorX(own));
            stack[n.depth] = m;
            const blend = n.blendMode || blends[n.depth - 1] || 0;
            blends[n.depth] = blend;
            for (const l of n.leaves) {
                if (!out.has(l.name)) out.set(l.name, []);
                out.get(l.name).push({ matrix: m, node: n.name, index: n.matrix, blendMode: blend });
            }
        }
    }
    return out;
}

function transformed(positions, m) {
    const o = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
        const x = positions[i], y = positions[i + 1], z = positions[i + 2];
        o[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
        o[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        o[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
    return o;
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
    return { meshType, vertexCount, sections, head: [dv.getInt32(0, true), dv.getInt16(4, true), dv.getInt16(0x0c, true), main[0x0e]] };
}

// One-section vertices: position(12), normal(12), then [RGBA8 colour(4)],
// uv sets (8 each), [tangent(16)]. The mesh type counts the attributes
// (515 = 3: position, normal, uv), so with the stride it says which:
//   40 type 516  uv, uv2            48 type 516  uv, tangent
//   44 type 517  colour, uv, uv2    52 type 517  colour, uv, tangent
//   56 type 517  uv, uv2, tangent   60 type 518  colour, uv, uv2, tangent
// The colour (meshes that name "colorSet1") is there when stride % 8 is 4.
// Checked on real rooms (the 5th floor has no tangents, the 1st and 3rd do).
export function singleLayout(stride, meshType = 0) {
    if (stride < 32) return { color: null, uv: null, uv1: null };
    const color = stride % 8 === 4 ? 24 : null;
    const base = color != null ? 28 : 24;
    const rest = stride - base;
    const attrs = meshType - 512 - 2 - (color != null ? 1 : 0); // uv sets + tangent
    let uvSets;
    const tangent = rest / 8 - attrs;
    if (attrs >= 1 && Number.isInteger(tangent) && (tangent === 0 || tangent === 1)) uvSets = attrs - tangent;
    else uvSets = rest >= 32 ? 2 : rest >= 8 ? 1 : 0; // unknown type: assume a tangent
    return { color, uv: uvSets >= 1 ? base : null, uv1: uvSets >= 2 ? base + 8 : null };
}

// Where a texture's UVs sit: with one section see singleLayout; with more,
// DRV3-Sharp reads them from the third (the second holds weights).
function uvSource(sections, meshType) {
    if (sections.length === 1) { const at = singleLayout(sections[0].stride, meshType).uv; return at != null ? { section: 0, offset: at } : null; }
    if (sections.length >= 3 && sections[2].stride >= 8) return { section: 2, offset: 0 };
    if (sections.length === 2 && sections[1].stride === 8) return { section: 1, offset: 0 };
    return null;
}

// A second set of texture coordinates (the lightmap's): the first spare
// 8 bytes, after the first set, whose two floats stay inside 0..1 and
// vary over the mesh. A guess until checked against real rooms; the
// report says where it was found.
function secondUvSource(g, v, first) {
    if (v.sections.length === 1) { const at = singleLayout(v.sections[0].stride, v.meshType).uv1; return at != null ? { section: 0, offset: at } : null; }
    const n = v.vertexCount;
    const cands = [];
    v.sections.forEach((sec, si) => {
        for (let off = 0; off + 8 <= sec.stride; off += 4) {
            if (si === 0 && off < 24) continue; // position and normal
            if (first && si === first.section && off < first.offset + 8) continue;
            cands.push({ section: si, offset: off });
        }
    });
    const step = Math.max(1, Math.floor(n / 2000));
    for (const c of cands) {
        const sec = v.sections[c.section];
        if (sec.start + sec.stride * (n - 1) + c.offset + 8 > g.byteLength) continue;
        let ok = true, lu = Infinity, hu = -Infinity, lv = Infinity, hv = -Infinity;
        for (let i = 0; i < n && ok; i += step) {
            const at = sec.start + i * sec.stride + c.offset;
            const u = g.getFloat32(at, true), w = g.getFloat32(at + 4, true);
            if (!(u >= -0.01 && u <= 1.01 && w >= -0.01 && w <= 1.01)) ok = false;
            lu = Math.min(lu, u); hu = Math.max(hu, u); lv = Math.min(lv, w); hv = Math.max(hv, w);
        }
        if (ok && hu - lu > 0.001 && hv - lv > 0.001) return c;
    }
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
    const scenes = [], trees = [], vtxInfo = [], order = [];
    const stats = { blocks: blocks.length, meshes: 0, vertices: 0, triangles: 0, textures: 0, formats: [], layouts: [], trees: 0, meshTypes: [], lightmapped: 0 };
    for (const block of blocks) {
        const rsi = rsiOf(block);
        const name = rsi?.strings[0] || '';
        order.push(`${block.type} ${name}`);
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
                    if (!stats.meshTypes.includes(v.meshType)) stats.meshTypes.push(v.meshType);
                    const vv = verts.get(name);
                    vtxInfo.push({ name, ...v, first: firstVertex(geo, v), uv: vv.uvAt, uv1: vv.uv1At, color: vv.colorAt, indexBytes: idx.length });
                    break;
                }
                case '$MSH':
                    meshes.push({ name, ...msh(block.main) });
                    break;
                case '$SCN':
                    scenes.push({ name, ...scn(block.main) });
                    break;
                case '$TRE':
                    stats.trees++;
                    const tr = tre(block.main);
                    // Per-branch settings (one u32 each); OpbbBlendMode 1 = added onto
                    // the scene (light shafts, glowing signs).
                    const bm = rsi?.local.find(l => l.name === 'OpbbBlendMode');
                    if (bm && bm.data.length >= tr.nodes.length * 4) {
                        const d = view(bm.data);
                        tr.nodes.forEach((n, i) => { n.blendMode = d.getUint32(i * 4, true); });
                    }
                    trees.push({ name, ...tr, local: (rsi?.local || []).map(l => `${l.name}:${l.data.length}`) });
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
        const light = resolved.find(m => /^COLORMAP/i.test(m.map) && /^lm/i.test(m.texture) && m !== color);
        materials.set(mname, { texture: color?.texture || null, lightmap: light?.texture || null, maps: resolved });
    }
    const out = [];
    const placements = treePlacements(trees);
    stats.copies = 0;
    for (const m of meshes) {
        const v = verts.get(m.vertex);
        if (!v) { warnings.push(`mesh ${m.name}: vertices ${m.vertex} missing`); continue; }
        // The mesh says which of its material's maps is the colour and which
        // the lightmap (map1 -> COLORMAP1, lightmap -> COLORMAP0).
        const mt = materials.get(m.material);
        const slot = (k) => { const want = m.nodes?.[k]?.[0]; return want ? mt?.maps.find(x => x.map === want)?.texture || null : null; };
        const texture = slot('map1') || mt?.texture || null;
        const lightmap = m.nodes && 'lightmap' in m.nodes ? slot('lightmap') : mt?.lightmap || null;
        const places = placements.get(m.name) || [{ matrix: IDENTITY, node: null, index: null }];
        places.forEach((pl, i) => {
            const moved = !isIdentity(pl.matrix);
            out.push({
                name: i ? `${m.name}#${i + 1}` : m.name, vertex: m.vertex,
                positions: moved ? transformed(v.positions, pl.matrix) : v.positions,
                uvs: v.uvs, uv1: v.uv1, colors: v.colors, indices: v.indices, material: m.material,
                texture, lightmap: lightmap !== texture ? lightmap : null, node: pl.node, matrixIndex: pl.index, moved,
                blendMode: pl.blendMode || 0, flag: m.flag || '',
            });
            if (i) stats.copies++;
            if (v.uv1 && lightmap) stats.lightmapped++;
            stats.meshes++;
            stats.vertices += v.positions.length / 3;
            stats.triangles += v.indices.length / 3;
        });
    }
    // Vertex buffers no mesh names (some files have no $MSH): show them anyway.
    if (!meshes.length) {
        for (const [vname, v] of verts) {
            out.push({ name: vname, vertex: vname, positions: v.positions, uvs: v.uvs, uv1: v.uv1, colors: v.colors, indices: v.indices, material: null });
            stats.meshes++;
            stats.vertices += v.positions.length / 3;
            stats.triangles += v.indices.length / 3;
        }
    }
    return { meshes: out, materials, textures, stats, warnings, scenes, trees, vtxInfo, meshInfo: meshes, order };
}

// The first vertex of each section as floats, for reports.
function firstVertex(geo, v) {
    const g = view(geo);
    return v.sections.map(s => {
        const vals = [];
        for (let o = 0; o + 4 <= Math.min(s.stride, 64) && s.start + o + 4 <= geo.length; o += 4) vals.push(g.getFloat32(s.start + o, true));
        return vals;
    });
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
    const src = uvSource(v.sections, v.meshType);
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
    let uv1 = null;
    const src1 = secondUvSource(g, v, src);
    if (src1) {
        const s = v.sections[src1.section];
        uv1 = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) {
            const at = s.start + i * s.stride + src1.offset;
            uv1[i * 2] = g.getFloat32(at, true);
            uv1[i * 2 + 1] = g.getFloat32(at + 4, true);
        }
    }
    // Vertex colours (RGBA8), as 0..1 RGBA.
    let colors = null;
    const colorAt = v.sections.length === 1 ? singleLayout(s0.stride, v.meshType).color : null;
    if (colorAt != null) {
        colors = new Float32Array(n * 4);
        for (let i = 0; i < n * 4; i++) colors[i] = geo[s0.start + Math.floor(i / 4) * s0.stride + colorAt + (i & 3)] / 255;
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
    const at = (x) => (x ? `${x.section}+${x.offset}` : null);
    return { positions, uvs, uv1, colors, indices, uvAt: at(src), uv1At: at(src1), colorAt: colorAt != null ? `0+${colorAt}` : null };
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
// local: [{ name, data: Uint8Array }] (a tree's per-branch settings).
export function buildRsi(strings, external = [], local = []) {
    const tableAt = 16 + external.length * 16;
    const names = local.map(l => enc.encode(l.name + '\0'));
    let at = tableAt + local.length * 16;
    const placed = local.map((l, i) => { const nameAt = at; at += names[i].length; const dataAt = at; at += l.data.length; return { nameAt, dataAt }; });
    const stringsAt = at;
    const head = new Uint8Array(stringsAt);
    const dv = new DataView(head.buffer);
    head[0] = 6; head[1] = 5; head[2] = 4; head[3] = external.length;
    dv.setInt16(4, local.length, true);
    dv.setInt16(8, local.length ? tableAt : 0, true);
    dv.setInt32(12, stringsAt, true);
    external.forEach((e, i) => {
        dv.setUint32(16 + i * 16, (e.location | e.address) >>> 0, true);
        dv.setUint32(20 + i * 16, e.length, true);
    });
    local.forEach((l, i) => {
        dv.setInt32(tableAt + i * 16, placed[i].nameAt, true);
        dv.setInt32(tableAt + i * 16 + 4, placed[i].dataAt, true);
        dv.setInt32(tableAt + i * 16 + 8, l.data.length, true);
        head.set(names[i], placed[i].nameAt);
        head.set(l.data, placed[i].dataAt);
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
//   texture: { name, width, height, format, data } }, optionally with a
//   lightmap: uv1 [u,v,...] and lightmap { name, ... } like texture (its
//   coordinates go after the first set, a 40-byte vertex), and a scene
//   tree naming the mesh.
// -> { srd, srdi, srdv }
//   tree: true for root -> obj -> mesh, or { matrices: [16 floats...],
//     nodes: [{ name, depth, matrix: index|null, leaves: [meshName...] }] }
//   slots: the mesh's map table, e.g. { map1: ['COLORMAP1'], lightmap: ['COLORMAP0'] }
//   colors: RGBA 0..255 per vertex (a "colorSet1" layout: 52, or 60 with uv1)
//   flag: the mesh's flag string ('alpha' for see-through ones)
//   tangent: false for the layouts without one (the 5th floor's)
//   Vertices are laid out as the game's: position, normal, [colour], uv,
//   [uv2], [tangent]; the mesh type counts them (512 + attributes).
export function buildSrd({ meshName = 'mesh0', positions, uvs, tris, texture, uv1 = null, lightmap = null, tree = false, slots = null, colors = null, flag = '', tangent = true }) {
    const n = positions.length / 3;
    const cAt = colors ? 24 : null, uAt = colors ? 28 : 24;
    const stride = uAt + 8 + (uv1 ? 8 : 0) + (tangent ? 16 : 0);
    const meshType = 512 + 2 + (colors ? 1 : 0) + (uv1 ? 2 : 1) + (tangent ? 1 : 0);
    const geo = new Uint8Array(n * stride);
    const g = new DataView(geo.buffer);
    for (let i = 0; i < n; i++) {
        g.setFloat32(i * stride, -positions[i * 3], true);
        g.setFloat32(i * stride + 4, positions[i * 3 + 1], true);
        g.setFloat32(i * stride + 8, positions[i * 3 + 2], true);
        g.setFloat32(i * stride + 12, 0, true);
        g.setFloat32(i * stride + 16, 1, true);
        g.setFloat32(i * stride + 20, 0, true);
        if (colors) geo.set(colors.slice(i * 4, i * 4 + 4), i * stride + cAt);
        g.setFloat32(i * stride + uAt, uvs[i * 2], true);
        g.setFloat32(i * stride + uAt + 4, uvs[i * 2 + 1], true);
        if (uv1) {
            g.setFloat32(i * stride + uAt + 8, uv1[i * 2], true);
            g.setFloat32(i * stride + uAt + 12, uv1[i * 2 + 1], true);
        }
        if (tangent) g.setFloat32(i * stride + stride - 16, 1, true);
    }
    const idx = new Uint8Array(tris.length * 2);
    const d = new DataView(idx.buffer);
    for (let i = 0; i < tris.length; i += 3) {
        d.setUint16(i * 2, tris[i + 2], true); d.setUint16(i * 2 + 2, tris[i + 1], true); d.setUint16(i * 2 + 4, tris[i], true);
    }
    const srdi = cat([geo, new Uint8Array(pad16(geo.length) - geo.length), idx]);
    const idxAt = pad16(geo.length);
    const texs = lightmap ? [texture, lightmap] : [texture];
    const vAt = [];
    let vlen = 0;
    for (const t of texs) { vAt.push(vlen); vlen = pad16(vlen + t.data.length); }
    const srdv = new Uint8Array(vlen);
    texs.forEach((t, i) => srdv.set(t.data, vAt[i]));

    const vtxMain = new Uint8Array(0x30);
    const vdv = new DataView(vtxMain.buffer);
    vdv.setInt32(0, 0, true);
    vdv.setInt16(6, meshType, true);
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
    const txiKeys = texs.map((_, i) => `${meshName}_txi${i}`);
    const pairs = texs.flatMap((_, i) => [txiKeys[i], `COLORMAP${i}`]);
    const headLen = 0x18 + texs.length * 4;
    const ms = withStrings(headLen, pairs);
    const matHead = new Uint8Array(headLen);
    const mdv = new DataView(matHead.buffer);
    mdv.setUint16(0x14, 0x18, true); mdv.setUint16(0x16, texs.length, true);
    texs.forEach((_, i) => { mdv.setUint16(0x18 + i * 4, ms.offs[i * 2], true); mdv.setUint16(0x1a + i * 4, ms.offs[i * 2 + 1], true); });
    const matBlock = buildBlock('$MAT', cat([matHead, ms.tail]), [buildRsi([matName])]);

    const txiBlocks = texs.map((t, i) => buildBlock('$TXI', cat([new Uint8Array(0x14), enc.encode(t.name + '\0')]), [buildRsi([txiKeys[i]])]));
    const txrBlocks = texs.map((t, i) => {
        const txrMain = new Uint8Array(0x10);
        const tdv = new DataView(txrMain.buffer);
        tdv.setUint32(0, 1, true);
        tdv.setUint16(4, t.swizzle ?? 1, true);
        tdv.setUint16(6, t.width, true); tdv.setUint16(8, t.height, true);
        tdv.setUint16(10, t.scanline ?? 0, true);
        txrMain[12] = t.format;
        return buildBlock('$TXR', txrMain, [buildRsi([t.name], [{ location: LOC_SRDV, address: vAt[i], length: t.data.length }])]);
    });

    const tops = slots ? Object.keys(slots) : [];
    const pairs2 = slots ? Object.entries(slots).flatMap(([k, vs]) => vs.map(v => [v, k])) : [];
    const mshLen = 0x14 + tops.length * 2 + pairs2.length * 4;
    const sh = withStrings(mshLen, [vtxName, matName, flag, ...tops, ...pairs2.flat()]);
    const mshHead = new Uint8Array(mshLen);
    const shdv = new DataView(mshHead.buffer);
    shdv.setUint16(4, sh.offs[0], true); shdv.setUint16(6, sh.offs[1], true); shdv.setUint16(8, sh.offs[2], true);
    if (slots) {
        shdv.setUint16(0x0a, 0x14, true); shdv.setUint16(0x0c, 0x14, true); shdv.setUint16(0x0e, 0x14 + tops.length * 2, true);
        mshHead[0x11] = tops.length; mshHead[0x12] = pairs2.length;
        tops.forEach((_, i) => shdv.setUint16(0x14 + i * 2, sh.offs[3 + i], true));
        pairs2.forEach((_, i) => {
            shdv.setUint16(0x14 + tops.length * 2 + i * 4, sh.offs[3 + tops.length + i * 2], true);
            shdv.setUint16(0x14 + tops.length * 2 + i * 4 + 2, sh.offs[4 + tops.length + i * 2], true);
        });
    }
    const mshBlock = buildBlock('$MSH', cat([mshHead, sh.tail]), [buildRsi([meshName])]);

    const extra = [];
    if (tree) {
        // $TRE: header, 16-byte branches, 8-byte leaf entries, matrices, names.
        const spec = tree === true
            ? { matrices: [IDENTITY], nodes: [{ name: 'root', depth: 0, matrix: null, leaves: [] }, { name: 'obj', depth: 1, matrix: 0, leaves: [meshName] }] }
            : tree;
        const nb = spec.nodes.length, nl = spec.nodes.reduce((a, x) => a + x.leaves.length, 0);
        const leavesAt = 16 + nb * 16, matAt = leavesAt + nl * 8, strAt = matAt + spec.matrices.length * 64;
        const names = [...spec.nodes.map(x => x.name), ...spec.nodes.flatMap(x => x.leaves)];
        const ts = withStrings(strAt, names);
        const t = new Uint8Array(ts.end);
        const tdv = new DataView(t.buffer);
        tdv.setUint32(0, Math.max(...spec.nodes.map(x => x.depth)) + 1, true); tdv.setUint16(6, nb, true); tdv.setUint16(10, nl, true);
        tdv.setUint32(12, matAt, true);
        let li = 0, ni = nb;
        spec.nodes.forEach((x, i) => {
            const q = 16 + i * 16;
            tdv.setUint32(q, ts.offs[i], true);
            if (x.leaves.length) tdv.setUint32(q + 4, leavesAt + li * 8, true);
            t[q + 8] = x.leaves.length; t[q + 9] = x.depth; t[q + 10] = x.leaves.length ? 0 : 255; t[q + 11] = x.matrix != null ? 1 : 5;
            tdv.setUint32(q + 12, x.matrix ?? 0, true);
            for (const _ of x.leaves) { tdv.setUint32(leavesAt + li * 8, ts.offs[ni++], true); tdv.setUint32(leavesAt + li * 8 + 4, 1, true); li++; }
        });
        spec.matrices.forEach((m, k) => m.forEach((v, i) => tdv.setFloat32(matAt + k * 64 + i * 4, v, true)));
        t.set(ts.tail, strAt);
        // Per-branch blend modes (OpbbBlendMode), when any node sets one.
        const local = spec.nodes.some(x => x.blendMode) ? [{ name: 'OpbbBlendMode', data: (() => {
            const b = new Uint8Array(nb * 4); const bd = new DataView(b.buffer);
            spec.nodes.forEach((x, i) => bd.setUint32(i * 4, x.blendMode || 0, true));
            return b;
        })() }] : [];
        extra.push(buildBlock('$TRE', t, [buildRsi([`${meshName}_tree`], [], local)]));
        const ss = withStrings(0x10, [`${meshName}_tree`]);
        const sc = new Uint8Array(0x10);
        const sdv = new DataView(sc.buffer);
        sdv.setUint16(4, 0x0c, true); sdv.setUint16(6, 1, true); sdv.setUint16(0x0c, ss.offs[0], true);
        extra.push(buildBlock('$SCN', cat([sc, ss.tail]), [buildRsi(['scene'])]));
    }

    const srd = cat([buildBlock('$CFH', new Uint8Array(0)), ...txrBlocks, ...txiBlocks, matBlock, vtxBlock, mshBlock, ...extra, buildBlock('$CT0', new Uint8Array(0))]);
    return { srd, srdi, srdv };
}
