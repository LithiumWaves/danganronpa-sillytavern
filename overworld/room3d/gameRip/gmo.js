// overworld/room3d/gameRip/gmo.js
//
// Sony's PSP GMO model ("OMG.00.1PSP"), as Trigger Happy Havoc and Goodbye
// Despair keep their room pieces (bg_NNN_pXX.gmo). A tree of chunks:
//   u16 type, u16 headerSize, u32 totalSize, [header rest: offsets, name]
// Types below 0x8000 hold children from +headerSize; types with 0x8000 set
// are properties whose payload starts at +8. A reference is a u32 whose low
// 12 bits are an index (0x00071000 = arrays #0).
//
//   0x0002 file > 0x0003 model > 0x0004 bone / 0x0005 part / 0x0008 material / 0x000a texture
//   0x0005 part > 0x0006 mesh / 0x0007 vertex arrays
//   0x0006 mesh: 0x8061 material ref, 0x8062 blend palette, 0x8066 draw arrays
//   0x0007 arrays: u32 GE vertex type, u32 count, u32 morphs, u32 -, vertices
//   0x0008 material > 0x0009 layer (0x8091 texture ref); 0x8082 diffuse
//   0x000a texture: 0x8012 file name
//   0x0004 bone: 0x8041 parent, 0x8047 matrix, 0x8048 translate, 0x8049/0x804a
//     euler, 0x804b quaternion, 0x804c scale, 0x804e part it draws
//   0x8015 (model): scale/bias for 8/16-bit positions and UVs
//
// parseGmo returns plain arrays (no Three.js) so it runs and tests in Node.
// Room pieces are static: skinning and motion are ignored, and a part drawn
// by a bone gets that bone's rest transform.

const GMO_MAGIC = 'OMG.00.1PSP';
const MAX_VERTS = 2_000_000;

function readName(bytes, from, to) {
    let s = '';
    for (let i = from; i < to && bytes[i]; i++) {
        const c = bytes[i];
        if (c < 32 || c > 126) return '';
        s += String.fromCharCode(c);
    }
    return s;
}

function chunksIn(dv, start, end) {
    const out = [];
    let p = start;
    while (p + 8 <= end) {
        const type = dv.getUint16(p, true);
        const hs = dv.getUint16(p + 2, true);
        const size = dv.getUint32(p + 4, true);
        if (size < 8 || p + size > end || type === 0) break;
        const isProp = !!(type & 0x8000);
        const hdr = !isProp && hs >= 8 && hs <= size ? hs : 8;
        out.push({ type, off: p, end: p + size, body: p + hdr, hdr, isProp });
        p += size;
    }
    return out;
}

// A property chunk as its type and first few payload words (u32), for
// reports and for properties whose meaning is still being worked out
// (0x8092 layer blend, 0x8081 render state...).
function propOf(dv, c) {
    const words = [];
    for (let p = c.off + 8; p + 4 <= c.end && words.length < 6; p += 4) words.push(dv.getUint32(p, true));
    return { type: c.type, words };
}

// GE vertex type -> layout. Components in GE order, each aligned to its own
// size; the stride is aligned to the largest.
export function vertexLayout(vtype) {
    const tc = vtype & 3, col = (vtype >> 2) & 7, nrm = (vtype >> 5) & 3, pos = (vtype >> 7) & 3;
    const wt = (vtype >> 9) & 3, idx = (vtype >> 11) & 3, wc = ((vtype >> 14) & 7) + 1;
    const morphs = ((vtype >> 18) & 7) + 1;
    const SZ = [0, 1, 2, 4];
    const lay = { stride: 0, index: [0, 1, 2, 4][idx], morphs };
    let off = 0, align = 1;
    const add = (key, size, n) => {
        if (!size) return;
        off = Math.ceil(off / size) * size;
        lay[key] = { off, size, n };
        off += size * n;
        align = Math.max(align, size);
    };
    add('weight', SZ[wt], wt ? wc : 0);
    add('uv', SZ[tc], 2);
    if (col >= 4) add('color', col === 7 ? 4 : 2, 1), lay.color.fmt = col;
    add('normal', SZ[nrm], 3);
    add('pos', SZ[pos], 3);
    lay.stride = Math.ceil(off / align) * align;
    return lay;
}

function readComp(dv, o, size, signed) {
    if (size === 4) return dv.getFloat32(o, true);
    if (size === 2) return signed ? dv.getInt16(o, true) / 32768 : dv.getUint16(o, true) / 32768;
    return signed ? dv.getInt8(o) / 128 : dv.getUint8(o) / 128;
}

function readColor(dv, o, fmt, out, k) {
    if (fmt === 7) {
        out[k] = dv.getUint8(o) / 255; out[k + 1] = dv.getUint8(o + 1) / 255;
        out[k + 2] = dv.getUint8(o + 2) / 255; out[k + 3] = dv.getUint8(o + 3) / 255;
        return;
    }
    const v = dv.getUint16(o, true);
    if (fmt === 4) { out[k] = (v & 31) / 31; out[k + 1] = ((v >> 5) & 63) / 63; out[k + 2] = ((v >> 11) & 31) / 31; out[k + 3] = 1; }
    else if (fmt === 5) { out[k] = (v & 31) / 31; out[k + 1] = ((v >> 5) & 31) / 31; out[k + 2] = ((v >> 10) & 31) / 31; out[k + 3] = v >> 15; }
    else { out[k] = (v & 15) / 15; out[k + 1] = ((v >> 4) & 15) / 15; out[k + 2] = ((v >> 8) & 15) / 15; out[k + 3] = ((v >> 12) & 15) / 15; }
}

function readArrays(dv, ch, scales) {
    const vtype = dv.getUint32(ch.body, true);
    const count = dv.getUint32(ch.body + 4, true);
    const lay = vertexLayout(vtype);
    if (!lay.pos || !lay.stride || count > MAX_VERTS) return null;
    let start = ch.body + 16;
    if (start + count * lay.stride > ch.end) start = ch.end - count * lay.stride * lay.morphs;
    if (start < ch.body + 8 || start + count * lay.stride > ch.end) return null;
    const positions = new Float32Array(count * 3);
    const uvs = lay.uv ? new Float32Array(count * 2) : null;
    const colors = lay.color ? new Float32Array(count * 4) : null;
    const ps = lay.pos.size !== 4 ? scales.pos : null;
    const us = lay.uv && lay.uv.size !== 4 ? scales.uv : null;
    for (let i = 0; i < count; i++) {
        const v = start + i * lay.stride;
        for (let k = 0; k < 3; k++) {
            let x = readComp(dv, v + lay.pos.off + k * lay.pos.size, lay.pos.size, true);
            if (ps) x = x * ps.scale[k] + ps.bias[k];
            positions[i * 3 + k] = x;
        }
        if (uvs) for (let k = 0; k < 2; k++) {
            let u = readComp(dv, v + lay.uv.off + k * lay.uv.size, lay.uv.size, false);
            if (us) u = u * us.scale[k] + us.bias[k];
            uvs[i * 2 + k] = u;
        }
        if (colors) readColor(dv, v + lay.color.off, lay.color.fmt, colors, i * 4);
    }
    return { vtype, count, positions, uvs, colors, indexSize: lay.index };
}

// Triangles from one draw-arrays property. Indices point into its arrays.
function readDraw(dv, ch, arrays, warn) {
    const p = ch.off + 8;
    if (p + 16 > ch.end) return null;
    const ai = dv.getUint32(p, true) & 0xfff;
    const prim = dv.getUint32(p + 4, true) & 0xff;
    const per = dv.getUint32(p + 8, true);
    const n = dv.getUint32(p + 12, true);
    const arr = arrays[ai];
    if (!arr) { warn(`draw refers to missing vertex array ${ai}`); return null; }
    const total = per * n;
    if (!total || total > MAX_VERTS * 3) return null;
    const list = new Uint32Array(total);
    if (arr.indexSize) {
        const s = arr.indexSize, at = p + 16;
        if (at + total * s > ch.end) { warn('draw indices run past their chunk'); return null; }
        for (let i = 0; i < total; i++) {
            list[i] = s === 1 ? dv.getUint8(at + i) : s === 2 ? dv.getUint16(at + i * 2, true) : dv.getUint32(at + i * 4, true);
        }
    } else {
        let first = p + 20 <= ch.end ? dv.getUint32(p + 16, true) : 0;
        if (first >= arr.count) first = 0;
        for (let i = 0; i < total; i++) list[i] = first + i;
    }
    const tris = [];
    const push = (a, b, c) => {
        if (a === b || b === c || a === c) return;
        if (a >= arr.count || b >= arr.count || c >= arr.count) return;
        tris.push(a, b, c);
    };
    if (prim === 3) {
        for (let i = 0; i + 2 < total; i += 3) push(list[i], list[i + 1], list[i + 2]);
    } else if (prim === 4 || prim === 5) {
        for (let s = 0; s < n; s++) {
            const o = s * per;
            for (let k = 0; k + 2 < per; k++) {
                if (prim === 5) push(list[o], list[o + k + 1], list[o + k + 2]);
                else if (k & 1) push(list[o + k + 1], list[o + k], list[o + k + 2]);
                else push(list[o + k], list[o + k + 1], list[o + k + 2]);
            }
        }
    } else {
        warn(`primitive type ${prim} skipped`);
        return null;
    }
    return { array: ai, indices: tris };
}

// ---- bones -------------------------------------------------------------

const IDENT = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; // column-major
function mul(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
    }
    return o;
}
function rotX(t) { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
function rotY(t) { const c = Math.cos(t), s = Math.sin(t); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
function rotZ(t) { const c = Math.cos(t), s = Math.sin(t); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
function quat(x, y, z, w) {
    const l = Math.hypot(x, y, z, w) || 1; x /= l; y /= l; z /= l; w /= l;
    return [
        1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
        2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
        2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
        0, 0, 0, 1,
    ];
}

function readBone(dv, ch) {
    const bone = { parent: -1, draws: [], local: IDENT() };
    let t = null, r = IDENT(), s = null, m = null;
    const f = (o, i) => dv.getFloat32(o + 8 + i * 4, true);
    for (const c of chunksIn(dv, ch.body, ch.end)) {
        if (c.end - c.off < 12) continue;
        switch (c.type) {
            case 0x8041: { const v = dv.getUint32(c.off + 8, true); bone.parent = (v >>> 12) ? v & 0xfff : -1; break; }
            case 0x804e: bone.draws.push(dv.getUint32(c.off + 8, true) & 0xfff); break;
            case 0x8048: t = [f(c.off, 0), f(c.off, 1), f(c.off, 2)]; break;
            case 0x8049: r = mul(rotZ(f(c.off, 2)), mul(rotY(f(c.off, 1)), rotX(f(c.off, 0)))); break;
            case 0x804a: r = mul(rotY(f(c.off, 1)), mul(rotX(f(c.off, 0)), rotZ(f(c.off, 2)))); break;
            case 0x804b: r = quat(f(c.off, 0), f(c.off, 1), f(c.off, 2), f(c.off, 3)); break;
            case 0x804c: s = [f(c.off, 0), f(c.off, 1), f(c.off, 2)]; break;
            case 0x8047: if (c.end - c.off >= 8 + 64) m = Array.from({ length: 16 }, (_, i) => f(c.off, i)); break;
            case 0x8044: bone.skin = true; break;
            case 0x8042: bone.visibility = dv.getUint32(c.off + 8, true); break;
        }
    }
    let local = m || IDENT();
    if (t) local = mul(local, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1]);
    local = mul(local, r);
    if (s) local = mul(local, [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1]);
    bone.local = local;
    return bone;
}

const isIdentity = (m) => m.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-6);

function transform(positions, m) {
    for (let i = 0; i < positions.length; i += 3) {
        const x = positions[i], y = positions[i + 1], z = positions[i + 2];
        positions[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
        positions[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        positions[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
}

// ---- top level -----------------------------------------------------------

export function isGmo(bytes) {
    return bytes?.length >= 16 && readName(bytes, 0, 11) === GMO_MAGIC;
}

// -> { meshes: [{ part, positions, uvs, colors, indices, material }],
//      materials: [{ texture, color }], textures: [fileName], stats, warnings }
// Each mesh has its own compact vertex arrays (only the vertices it uses).
export function parseGmo(bytes) {
    if (!isGmo(bytes)) throw new Error('not a GMO model');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const warnings = [];
    const warn = (w) => { if (!warnings.includes(w) && warnings.length < 20) warnings.push(w); };
    const out = { meshes: [], materials: [], textures: [], warnings, stats: { parts: 0, bones: 0, arrays: 0, vertices: 0, triangles: 0, vtypes: [], props: [], hiddenBones: 0 } };
    const files = chunksIn(dv, 16, bytes.length).filter(c => c.type === 2);
    if (!files.length) throw new Error('GMO has no file chunk');
    for (const file of files) for (const model of chunksIn(dv, file.body, file.end)) {
        if (model.type !== 3) continue;
        const scales = { pos: null, uv: null };
        const kids = chunksIn(dv, model.body, model.end);
        for (const c of kids) {
            if (c.type !== 0x8015) continue;
            const mask = dv.getUint32(c.off + 8, true);
            const n = Math.floor((c.end - c.off - 12) / 8);
            if (n < 2 || n > 4) continue;
            const vals = Array.from({ length: n * 2 }, (_, i) => dv.getFloat32(c.off + 12 + i * 4, true));
            const entry = { bias: vals.slice(0, n), scale: vals.slice(n) };
            if (mask & 0x180) scales.pos = entry; else if (mask & 3) scales.uv = entry;
        }
        const matBase = out.materials.length, texBase = out.textures.length;
        const bones = [], parts = [];
        for (const c of kids) {
            if (c.type === 4) bones.push(readBone(dv, c));
            else if (c.type === 5) parts.push(c);
            else if (c.type === 8) {
                const mat = { texture: null, color: [1, 1, 1, 1], props: [], layers: [] };
                for (const m of chunksIn(dv, c.body, c.end)) {
                    // Four floats; a shorter diffuse is left white (its raw words still go in props).
                    if (m.type === 0x8082 && m.end - m.off >= 24) mat.color = [0, 1, 2, 3].map(i => dv.getFloat32(m.off + 8 + i * 4, true));
                    if (m.isProp) mat.props.push(propOf(dv, m));
                    if (m.type === 9) {
                        const layer = { texture: null, props: [] };
                        for (const l of chunksIn(dv, m.body, m.end)) {
                            if (l.type === 0x8091 && layer.texture == null) layer.texture = texBase + (dv.getUint32(l.off + 8, true) & 0xfff);
                            if (l.isProp) layer.props.push(propOf(dv, l));
                        }
                        mat.layers.push(layer);
                        if (mat.texture == null) mat.texture = layer.texture;
                        // 0x8094 [0, *, 1]: added onto what's behind (neon, glows, light shafts).
                        if (layer.props.some(p => p.type === 0x8094 && p.words[0] === 0 && p.words[2] === 1)) mat.blend = 'add';
                    }
                }
                for (const pr of [...mat.props, ...mat.layers.flatMap(l => l.props)]) {
                    const hex = '0x' + pr.type.toString(16);
                    if (!out.stats.props.includes(hex)) out.stats.props.push(hex);
                }
                out.materials.push(mat);
            } else if (c.type === 0xa) {
                let name = '';
                for (const t of chunksIn(dv, c.body, c.end)) if (t.type === 0x8012) { name = readName(bytes, t.off + 8, t.end); break; }
                out.textures.push(name);
            }
        }
        // World transforms of the bones, and which bone draws each part.
        const world = [];
        const worldOf = (i, depth = 0) => {
            if (world[i]) return world[i];
            const b = bones[i];
            const p = b.parent >= 0 && b.parent !== i && b.parent < bones.length && depth < 64 ? worldOf(b.parent, depth + 1) : IDENT();
            return (world[i] = mul(p, b.local));
        };
        // A bone switched off (0x8042 = 0), or under one, isn't drawn.
        const hiddenOf = (i, depth = 0) => {
            const b = bones[i];
            if (!b || depth > 64) return false;
            if (b.visibility === 0) return true;
            return b.parent >= 0 && b.parent !== i ? hiddenOf(b.parent, depth + 1) : false;
        };
        out.stats.hiddenBones += bones.filter(b => b.visibility === 0).length;
        const partBone = new Map();
        bones.forEach((b, i) => b.draws.forEach(pi => { if (!partBone.has(pi)) partBone.set(pi, i); }));
        out.stats.bones += bones.length;
        out.stats.parts += parts.length;

        parts.forEach((part, pi) => {
            const arrays = [];
            const meshes = [];
            for (const c of chunksIn(dv, part.body, part.end)) {
                if (c.type === 7) {
                    const a = readArrays(dv, c, scales);
                    arrays.push(a);
                    if (a) {
                        out.stats.arrays++;
                        const hex = '0x' + a.vtype.toString(16);
                        if (!out.stats.vtypes.includes(hex)) out.stats.vtypes.push(hex);
                    } else warn('a vertex array could not be read');
                } else if (c.type === 6) meshes.push(c);
            }
            const boneIdx = partBone.get(pi);
            let skinned = false;
            const draws = [];
            for (const mesh of meshes) {
                let material = null;
                for (const c of chunksIn(dv, mesh.body, mesh.end)) {
                    if (c.type === 0x8061) material = matBase + (dv.getUint32(c.off + 8, true) & 0xfff);
                    else if (c.type === 0x8062) skinned = true;
                    else if (c.type === 0x8066) {
                        const d = readDraw(dv, c, arrays, warn);
                        if (d && d.indices.length) draws.push({ ...d, material });
                    }
                }
            }
            const m = boneIdx != null && !skinned ? worldOf(boneIdx) : null;
            // One mesh per (array, material), with just the vertices it uses.
            const groups = new Map();
            for (const d of draws) {
                const key = `${d.array}:${d.material}`;
                if (!groups.has(key)) groups.set(key, { array: d.array, material: d.material, indices: [] });
                const g = groups.get(key);
                for (const i of d.indices) g.indices.push(i);
            }
            for (const g of groups.values()) {
                const a = arrays[g.array];
                const remap = new Map();
                const used = [];
                const indices = new Uint32Array(g.indices.length);
                g.indices.forEach((v, i) => {
                    let n = remap.get(v);
                    if (n == null) { n = used.length; remap.set(v, n); used.push(v); }
                    indices[i] = n;
                });
                const positions = new Float32Array(used.length * 3);
                const uvs = a.uvs ? new Float32Array(used.length * 2) : null;
                const colors = a.colors ? new Float32Array(used.length * 4) : null;
                used.forEach((v, i) => {
                    positions.set(a.positions.subarray(v * 3, v * 3 + 3), i * 3);
                    if (uvs) uvs.set(a.uvs.subarray(v * 2, v * 2 + 2), i * 2);
                    if (colors) colors.set(a.colors.subarray(v * 4, v * 4 + 4), i * 4);
                });
                if (m && !isIdentity(m)) transform(positions, m);
                out.meshes.push({ part: pi, bone: boneIdx ?? -1, hidden: boneIdx != null && hiddenOf(boneIdx), vtype: a.vtype, positions, uvs, colors, indices, material: g.material });
                out.stats.vertices += used.length;
                out.stats.triangles += indices.length / 3;
            }
        });
    }
    return out;
}

// ---- writer (tests and the in-browser self-check) -------------------------

// A minimal GMO: one model, one part, float UV + 8888 colour + float
// position, triangle list, one material on one texture.
//   build: { texture: 'x.tga', vertices: [{ p:[x,y,z], uv:[u,v], c:[r,g,b,a] }], triangles: [[a,b,c]], translate }
//   texture: null for an untextured material; color: the diffuse;
//   vertexColors: false for a layout without colours; blend: layer prop words
//   (type blendType, 0x8092 by default).
export function buildGmo({ texture = 'tex.tga', vertices, triangles, translate = null, prim = 3, hidden = false, blend = null, blendType = 0x8092, color = [1, 1, 1, 1], vertexColors = true }) {
    const parts = [];
    const u16 = (v) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); return b; };
    const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); return b; };
    const f32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); return b; };
    const cat = (...xs) => { const n = xs.reduce((s, x) => s + x.length, 0); const o = new Uint8Array(n); let p = 0; for (const x of xs) { o.set(x, p); p += x.length; } return o; };
    const pad4 = (b) => cat(b, new Uint8Array((4 - b.length % 4) % 4));
    const prop = (type, payload) => cat(u16(type), u16(8), u32(8 + payload.length), payload);
    const box = (type, ...children) => { const body = cat(...children); return cat(u16(type), u16(16), u32(16 + body.length), u32(16), u32(0), body); };
    const vtype = 3 | (vertexColors ? 7 << 2 : 0) | (3 << 7) | (2 << 11); // float uv, 8888, float pos, u16 index
    const vbytes = cat(...vertices.map(v => cat(f32(v.uv[0]), f32(v.uv[1]),
        vertexColors ? new Uint8Array((v.c || [1, 1, 1, 1]).map(x => Math.round(x * 255))) : new Uint8Array(0), f32(v.p[0]), f32(v.p[1]), f32(v.p[2]))));
    const arrays = cat(u16(7), u16(16), u32(16 + 16 + vbytes.length), u32(16), u32(0), u32(vtype), u32(vertices.length), u32(1), u32(0), vbytes);
    const flat = triangles.flat();
    const per = prim === 3 ? flat.length : 3;
    const n = prim === 3 ? 1 : triangles.length;
    const draw = prop(0x8066, pad4(cat(u32(0x00071000), u32(prim), u32(per), u32(n), ...flat.map(u16))));
    const mesh = box(6, prop(0x8061, u32(0x00081000)), draw);
    parts.push(box(5, arrays, mesh));
    const tex = texture == null ? new Uint8Array(0) : box(0xa, prop(0x8012, pad4(cat(new TextEncoder().encode(texture), new Uint8Array(1)))));
    const layer = texture == null ? new Uint8Array(0) : box(9, prop(0x8091, u32(0x000a1000)), ...(blend ? [prop(blendType, cat(...blend.map(u32)))] : []));
    const mat = box(8, prop(0x8082, cat(...color.map(f32))), layer);
    const t = translate || [0, 0, 0];
    const bone = translate || hidden ? box(4, prop(0x8048, cat(f32(t[0]), f32(t[1]), f32(t[2]))), ...(hidden ? [prop(0x8042, u32(0))] : []), prop(0x804e, u32(0x00051000))) : new Uint8Array(0);
    const model = box(3, bone, ...parts, mat, tex);
    const file = box(2, model);
    const magic = cat(new TextEncoder().encode(GMO_MAGIC), new Uint8Array(5));
    return cat(magic, file);
}
