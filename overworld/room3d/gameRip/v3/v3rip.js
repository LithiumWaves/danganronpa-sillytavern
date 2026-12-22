// overworld/room3d/gameRip/v3/v3rip.js
//
// Rooms from the player's own Danganronpa V3: Killing Harmony
// (data/win/partition_data_win.cpk). Same job and shapes as ../rip.js, so
// the picker, toThree.js and the importer take either game:
//   scan  -> { game: 'v3', title, rooms: [{ pak, entry, size, name, known, hallway, hint, fileName }] }
//   load  -> { pak, parts: [{ index, fileName, base, model, error }], textures, warnings, v3: true }
//   assemble -> { meshes, textures, warnings, stats }
// A room here is one .spc pack holding .srd model files (with their
// .srdi/.srdv). Which packs are rooms is a guess from their paths until the
// real layout is confirmed (SAVE REPORT lists it).

import { openCpk, readCpkEntry } from './cpk.js';
import { parseSpc } from './spc.js';
import { readSrd } from './srd.js';
import { decodeV3Texture, FORMAT_NAMES } from './bc.js';
import { boundsText, uvText, decodedAlphaText, fx } from '../reportText.js';

export const V3 = { title: 'Killing Harmony', archive: 'partition_data_win.cpk' };

// Paths that look like stage/map models, and ones that surely aren't.
const ROOMISH = /(^|\/)(stage|stg|map|bg|field|room|area|world|level)s?([_/]|\d|$)/i;
const NOT_ROOM = /(^|\/)(wrd|script|font|flash|sound|bgm|se|voice|movie|text|txt|stx|lang|minigame|chara|face|bustup|icon|ui|menu|effect|eff|anim|motion)([_/]|\d|$)/i;

const stem = (p) => p.replace(/\.spc$/i, '');
const base = (p) => String(p || '').split('/').pop();
const keyOf = (name) => base(name).toLowerCase();
const noExt = (name) => keyOf(name).replace(/\.[a-z0-9]+$/, '');

function roomOf(entry) {
    const path = stem(entry.path);
    const parts = path.split('/');
    return {
        pak: path, entry, size: entry.extractSize || entry.size,
        name: parts[parts.length - 1], known: false, hallway: false,
        hint: parts.length > 1 ? [parts[parts.length - 2]] : [],
        fileName: `v3/${path}.spc`,
    };
}

export async function scanV3Archive(blob, cpk = null) {
    cpk ||= await openCpk(blob);
    const spcs = cpk.files.filter(f => /\.spc$/i.test(f.path));
    const DUMMY = /_dummy\.spc$/i; // placeholder packs with nothing in them
    let picked = spcs.filter(f => ROOMISH.test(f.path) && !NOT_ROOM.test(f.path) && !DUMMY.test(f.path));
    if (!picked.length) picked = spcs.filter(f => /(^|\/)model/i.test(f.path) && !NOT_ROOM.test(f.path));
    if (!picked.length) {
        const n = blob.name || '';
        const which = /_us|_jp|_en|resident|patch/i.test(n) ? ` That looks like a ${/resident/i.test(n) ? 'resident' : 'language or patch'} archive; pick ${V3.archive} from the same folder instead.` : '';
        throw new Error(`no room models found in this .cpk (${cpk.files.length} files, ${spcs.length} packs).${which}`);
    }
    const rooms = picked.map(roomOf).sort((a, b) => a.pak.localeCompare(b.pak));
    return { game: 'v3', title: V3.title, cpk, rooms, cacheRooms: 4, partsNote: 'Each part is one model file in the room’s pack.' };
}

// Read one room's pack: its .srd models and every texture in it.
export async function loadV3Room(blob, scan, room) {
    const warnings = [];
    const files = parseSpc(await readCpkEntry(blob, room.entry));
    const byName = new Map(files.map(f => [f.name.toLowerCase(), f]));
    const sibling = (srdName, ext) => byName.get(srdName.toLowerCase().replace(/\.srd$/, ext))?.data || null;
    for (const f of files) if (f.error && /\.srd[iv]?$/i.test(f.name)) warnings.push(`${f.name}: ${f.error}`);
    const parts = [];
    const textures = new Map();
    files.filter(f => /\.srd$/i.test(f.name) && f.data).forEach((f, index) => {
        let model = null, error = null;
        try { model = readSrd(f.data, { srdi: sibling(f.name, '.srdi'), srdv: sibling(f.name, '.srdv') }); }
        catch (e) { error = e.message || String(e); }
        if (model) {
            for (const [name, tex] of model.textures) {
                const had = textures.get(keyOf(name));
                if (!had) textures.set(keyOf(name), { fileName: name, tex, from: f.name });
                else if (had.tex.data.length !== tex.data.length || had.tex.width !== tex.width) {
                    warnings.push(`${f.name} and ${had.from} both have a different texture called ${name}; the first is used`);
                }
            }
        }
        if (error || model.meshes.length) {
            parts.push({ index, fileName: f.name, base: !error, model: model && { ...model, stats: model.stats }, error });
        }
    });
    if (!parts.length) {
        const kinds = [...new Set(files.map(f => (f.name.match(/\.[^./]+$/) || ['(none)'])[0].toLowerCase()))].join(', ');
        throw new Error(`${base(room.pak)}.spc has no 3D models (it holds ${files.length} files: ${kinds || 'nothing'})`);
    }
    const others = files.filter(f => !/\.srd[iv]?$/i.test(f.name)).map(f => ({ name: f.name, size: f.data?.length || 0, error: f.error || null }));
    return { pak: room.pak, parts, textures, others, names: true, warnings, v3: true };
}

function decodeTexture(t) {
    if (t.decoded !== undefined) return t.decoded;
    try { t.decoded = decodeV3Texture(t.tex); }
    catch (e) { t.decoded = null; t.error = e.message || String(e); }
    return t.decoded;
}

const textureInfoText = (t) => `${FORMAT_NAMES[t.format] || `0x${t.format.toString(16)}`} ${t.width}x${t.height}${t.swizzle & 1 ? '' : ' swizzled'}${t.pow2 ? ' pow2' : ''}`;

const findTexture = (loaded, name) => loaded.textures.get(keyOf(name))
    || [...loaded.textures.values()].find(t => noExt(t.fileName) === noExt(name));

// opts.previewSize: don't decode textures here; hand back, per texture,
// { lazy: () => decoded } for a quick copy no bigger than previewSize.
export function assembleV3Room(loaded, partIndexes = null, opts = {}) {
    const preview = opts.previewSize || 0;
    const want = partIndexes ? new Set(partIndexes) : null;
    const meshes = [];
    const textures = new Map();
    const warnings = [...loaded.warnings];
    const missing = new Set(), broken = new Set();
    const stats = { parts: 0, triangles: 0, vertices: 0 };
    for (const part of loaded.parts) {
        if (want ? !want.has(part.index) : !part.base) continue;
        if (!part.model) { warnings.push(`${part.fileName}: ${part.error || 'unreadable'}`); continue; }
        stats.parts++;
        for (const w of part.model.warnings) warnings.push(`${part.fileName}: ${w}`);
        for (const mesh of part.model.meshes) {
            const mat = mesh.material ? part.model.materials.get(mesh.material) : null;
            const texName = mesh.texture !== undefined ? mesh.texture : mat?.texture || null;
            const lightName = mesh.lightmap !== undefined ? mesh.lightmap : mat?.lightmap || null;
            const use = (name, onMissing) => {
                const t = findTexture(loaded, name);
                if (!t) { onMissing?.add(name); return { key: null, status: 'missing' }; }
                const key = keyOf(t.fileName);
                if (preview) {
                    if (!textures.has(key)) textures.set(key, { lazy: () => decodeV3Texture(t.tex, { maxSize: preview }) });
                    return { key, status: 'found', t };
                }
                if (!decodeTexture(t)) { broken.add(`${t.fileName} (${t.error})`); return { key: null, status: 'unreadable', t }; }
                textures.set(key, t.decoded);
                return { key, status: 'found', t };
            };
            const diffuse = texName ? use(texName, missing) : { key: null, status: 'none' };
            // The lightmap only with its own texture coordinates to put it on.
            const light = lightName && mesh.uv1 ? use(lightName, null) : { key: null, status: lightName ? 'no second uv set' : 'none' };
            const vi = part.model.vtxInfo?.find(v => v.name === mesh.vertex);
            // Added onto the scene: the tree says so (OpbbBlendMode 1), or a
            // see-through mesh whose texture has no alpha (BC1) to see through.
            const noAlpha = diffuse.t?.tex && diffuse.t.tex.format === 0x0f;
            const blend = mesh.blendMode === 1 || (mesh.flag === 'alpha' && noAlpha) ? 'add' : null;
            meshes.push({
                name: mesh.name || base(part.fileName),
                positions: mesh.positions, uvs: mesh.uvs, colors: mesh.colors || null, indices: mesh.indices, blend,
                uv1: light.key ? mesh.uv1 : null, lightKey: light.key,
                textureKey: diffuse.key, color: [1, 1, 1, 1],
                source: {
                    part: part.fileName, mesh: mesh.name, vertex: mesh.vertex, material: mesh.material,
                    texture: texName, textureFile: diffuse.t?.fileName || null, status: diffuse.status,
                    textureInfo: diffuse.t ? textureInfoText(diffuse.t.tex) : null,
                    lightmap: lightName, lightmapStatus: light.status,
                    node: mesh.node || null, matrixIndex: mesh.matrixIndex ?? null, moved: !!mesh.moved,
                    maps: (mat?.maps || []).map(m => `${m.map}=${m.texture}`),
                    meshType: vi?.meshType ?? null, layout: vi ? vi.sections.map(x => x.stride).join('+') : null,
                    uvAt: vi?.uv || null, uv1At: vi?.uv1 || null, colorAt: vi?.color || null,
                    blend, blendMode: mesh.blendMode || 0, flag: mesh.flag || '',
                },
            });
            stats.triangles += mesh.indices.length / 3;
            stats.vertices += mesh.positions.length / 3;
        }
    }
    if (missing.size) warnings.push(`textures not found: ${[...missing].slice(0, 5).join(', ')}${missing.size > 5 ? '…' : ''}`);
    if (broken.size) warnings.push(`textures that couldn't be read: ${[...broken].slice(0, 3).join(', ')}${broken.size > 3 ? '…' : ''}`);
    if (!meshes.length) throw new Error('nothing to import: no readable parts were chosen');
    return { meshes, textures, warnings, stats };
}

// The plain-text report: where things are in the archive (folders and pack
// counts, so the room list can be pinned down) and what the reader made of
// each room pack. File names and counts only.
export async function describeV3Archive(blob, { onProgress, limit = Infinity } = {}) {
    const cpk = await openCpk(blob);
    const lines = [`${V3.title} — ${blob.name || 'archive'} (${(blob.size / 1048576).toFixed(0)} MB), cpk, ${cpk.files.length} files`, ''];
    const folders = new Map();
    for (const f of cpk.files) {
        const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '(top)';
        const e = folders.get(dir) || { n: 0, spc: 0, size: 0, first: f.path };
        e.n++; e.size += f.extractSize || f.size;
        if (/\.spc$/i.test(f.path)) e.spc++;
        folders.set(dir, e);
    }
    lines.push('Folders (files, packs, MB, first file):');
    for (const [dir, e] of [...folders].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 400)) {
        lines.push(`    ${dir}  ${e.n} files, ${e.spc} .spc, ${(e.size / 1048576).toFixed(1)} MB  e.g. ${base(e.first)}`);
    }
    if (folders.size > 400) lines.push(`    … ${folders.size - 400} more folders`);
    lines.push('');
    let scan;
    try { scan = await scanV3Archive(blob, cpk); }
    catch (e) { lines.push(`No room packs picked: ${e.message || e}`); return lines.join('\n'); }
    lines.push(`${scan.rooms.length} packs taken for rooms:`);
    const rooms = scan.rooms.slice(0, limit);
    for (const [i, room] of rooms.entries()) {
        onProgress?.(i + 1, rooms.length, base(room.pak));
        lines.push(`${room.pak}.spc  ${(room.size / 1024).toFixed(0)} KB`);
        try {
            const loaded = await loadV3Room(blob, scan, room);
            for (const w of loaded.warnings) lines.push(`    ! ${w}`);
            for (const p of loaded.parts) {
                if (!p.model) { lines.push(`    ${p.fileName}: ERROR ${p.error}`); continue; }
                const s = p.model.stats;
                lines.push(`    ${p.fileName}: ${s.blocks} blocks, ${s.meshes} meshes, ${s.vertices} verts, ${s.triangles} tris, layouts ${s.layouts.join('/') || '-'}, trees ${s.trees}, textures ${s.textures} (${s.formats.join(' ') || '-'})${p.model.warnings.length ? ' ! ' + p.model.warnings.slice(0, 4).join('; ') : ''}`);
            }
            const formats = {};
            for (const t of loaded.textures.values()) {
                const f = FORMAT_NAMES[t.tex.format] || `0x${t.tex.format.toString(16)}`;
                formats[f] = (formats[f] || 0) + 1;
            }
            lines.push(`    textures: ${Object.entries(formats).map(([k, n]) => `${n} ${k}`).join(', ') || 'none'}`);
            const first = loaded.textures.values().next().value;
            if (first) {
                const d = decodeTexture(first);
                lines.push(`    first texture ${first.fileName}: ${d ? `${d.width}x${d.height}` : 'ERROR ' + first.error}`);
            }
        } catch (e) {
            lines.push(`    ERROR ${e.message || e}`);
        }
    }
    return lines.join('\n');
}

// Everything the reader makes of one room pack: the pack's files, the packs
// beside it, and per model its blocks, vertex layouts (with the first
// vertex as numbers), materials, meshes, scene trees and textures. Names
// and numbers only.
export async function describeV3Room(blob, scan, room) {
    const loaded = await loadV3Room(blob, scan, room);
    const lines = [`${V3.title} ${room.pak}.spc — ${loaded.parts.length} models`];
    for (const w of loaded.warnings) lines.push(`! ${w}`);
    const dir = room.pak.includes('/') ? room.pak.slice(0, room.pak.lastIndexOf('/') + 1) : '';
    const near = scan.cpk.files.filter(f => f.path.startsWith(dir) && !f.path.slice(dir.length).includes('/'));
    lines.push('', `Beside it in ${dir || '(top)'} (${near.length} files):`);
    for (const f of near.slice(0, 120)) lines.push(`  ${f.path.slice(dir.length)}  ${f.extractSize || f.size} B`);
    if (near.length > 120) lines.push(`  … ${near.length - 120} more`);
    if (loaded.others.length) {
        lines.push('', 'Other files in the pack:');
        for (const o of loaded.others) lines.push(`  ${o.name}  ${o.size} B${o.error ? ` ! ${o.error}` : ''}`);
    }
    const all = assembleV3Room(loaded, loaded.parts.map(p => p.index));
    for (const p of loaded.parts) {
        lines.push('', `== ${p.fileName}`);
        if (!p.model) { lines.push(`  ERROR ${p.error}`); continue; }
        const m = p.model;
        for (const w of m.warnings) lines.push(`  ! ${w}`);
        const counts = {};
        for (const o of m.order) { const t = o.slice(0, 4); counts[t] = (counts[t] || 0) + 1; }
        lines.push(`  blocks: ${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')}`);
        lines.push('  vertex buffers ($VTX):');
        for (const v of m.vtxInfo) {
            lines.push(`    ${v.name}: type ${v.meshType}, ${v.vertexCount} verts, head [${v.head.join(' ')}], sections ${v.sections.map(x => `@${x.start}/${x.stride}`).join(' ')}, uv ${v.uv || '-'}, uv2 ${v.uv1 || '-'}, colour ${v.color || '-'}, ${v.indexBytes / 6} tris`);
            v.first.forEach((vals, i) => lines.push(`      first vertex, section ${i}: ${vals.map(fx).join(' ')}`));
        }
        lines.push('  materials ($MAT):');
        for (const [name, mat] of m.materials) {
            lines.push(`    ${name}: ${mat.maps.map(x => `${x.map}=${x.texture}`).join(', ') || '-'}${mat.lightmap ? `  (lightmap ${mat.lightmap})` : ''}`);
        }
        lines.push('  meshes ($MSH):');
        for (const x of m.meshInfo) {
            const nodes = Object.entries(x.nodes).map(([k, v]) => v.length ? `${k}>${v.join('|')}` : k).join(' ');
            lines.push(`    ${x.name}: vertices ${x.vertex}, material ${x.material}${x.flag ? `, flag ${x.flag}` : ''}${x.strings.length ? `, strings ${x.strings.join('|')}` : ''}${nodes ? `, nodes ${nodes}` : ''}`);
        }
        for (const sc of m.scenes) lines.push(`  scene ${sc.name}: trees ${sc.trees.join(', ') || '-'}${sc.other.length ? `; other ${sc.other.join(', ')}` : ''}`);
        for (const t of m.trees) {
            lines.push(`  tree ${t.name}: depth ${t.maxDepth}, ${t.nodes.length} branches, local ${t.local.join(' ') || '-'}`);
            (t.matrices || []).forEach((mx, i) => lines.push(`    matrix ${i}: ${mx.map(fx).join(' ')}`));
            for (const n of t.nodes.slice(0, 300)) {
                lines.push(`    ${'  '.repeat(Math.max(0, n.depth))}${n.name} [${n.flags.join(' ')}]${n.blendMode ? ` blend ${n.blendMode}` : ''}${n.leaves.length ? ': ' + n.leaves.map(l => `${l.name}(${l.extra})`).join(', ') : ''}`);
            }
            if (t.nodes.length > 300) lines.push(`    … ${t.nodes.length - 300} more`);
        }
        lines.push('  drawn:');
        for (const x of all.meshes.filter(q => q.source.part === p.fileName)) {
            const src = x.source;
            const d = x.textureKey ? all.textures.get(x.textureKey) : null;
            lines.push(`    ${x.name}: ${x.indices.length / 3} tris${src.matrixIndex != null || src.moved ? `, placed by ${src.node} (matrix ${src.matrixIndex ?? 'inherited'})` : ''}, bounds ${boundsText(x.positions)}, uv ${uvText(x.uvs)}${x.uv1 ? `, uv2 ${uvText(x.uv1)}` : ''}`);
            lines.push(`      ${src.blend ? `blend ${src.blend} (tree ${src.blendMode}, flag ${src.flag || '-'}), ` : ''}vertex colours ${src.colorAt ? `at ${src.colorAt}` : '-'}`);
            lines.push(`      texture ${src.texture || '-'} ${src.status}${src.textureInfo ? ` · ${src.textureInfo}` : ''}${d ? ` · ${decodedAlphaText(d)}` : ''}; lightmap ${src.lightmap || '-'} ${src.lightmapStatus}`);
        }
        lines.push('  textures ($TXR):');
        for (const [name, t] of m.textures) lines.push(`    ${name}: ${FORMAT_NAMES[t.format] || `0x${t.format.toString(16)}`} ${t.width}x${t.height}, swizzle ${t.swizzle}, scanline ${t.scanline}${t.pow2 ? ', pow2' : ''}${t.palette ? ', palette' : ''}, ${t.data.length} B`);
    }
    return lines.join('\n');
}
