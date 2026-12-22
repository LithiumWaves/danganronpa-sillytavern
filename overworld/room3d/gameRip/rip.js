// overworld/room3d/gameRip/rip.js
//
// Rooms straight from the player's own copy of Trigger Happy Havoc or
// Goodbye Despair: list the background paks in the game's data .wad, then
// read one room's parts (GMO) and textures (TGA/GIM/PNG) out of its pak.
// Everything stays in the browser: the archive is a File the player picked,
// read a slice at a time. No DOM or Three.js here (see toThree.js).

import { openWad, readWadEntry } from './wad.js';
import { parsePak, sniff } from './pak.js';
import { parseGmo } from './gmo.js';
import { decodeTga, decodeGim } from './textures.js';
import { GAMES, detectGame, hintFromNames, roomInfo, isBasePart } from './games.js';
import { isCpk, readCpkEntry } from './v3/cpk.js';
import { boundsText, colorsText, uvText, decodedAlphaText, hexBytes } from './reportText.js';

// Danganronpa V3 comes as a .cpk; its reader loads only when one is picked.
let v3Module = null;
const v3 = async () => (v3Module ||= await import('./v3/v3rip.js'));

const baseKey = (name) => String(name || '').split(/[\\/]/).pop().replace(/\.[a-z0-9]+$/i, '').toLowerCase();

let namesModule = null;
async function namesFor(game, pak) {
    namesModule ||= import('./pakNames.js');
    return (await namesModule).pakEntryNames(game, pak);
}

// Rooms share textures: a model may ask for one that only another room's
// pak holds (bg_143 uses bg_142's and bg_150's). Every texture name in the
// game's name table -> [{ pak, index }], built once per game.
const textureHomes = new Map();
async function homesFor(game) {
    if (textureHomes.has(game)) return textureHomes.get(game);
    namesModule ||= import('./pakNames.js');
    const { PAK_NAMES, pakEntryNames } = await namesModule;
    const map = new Map();
    for (const pak of Object.keys(PAK_NAMES[game] || {})) {
        const list = pakEntryNames(game, pak);
        list.forEach((n, index) => {
            if (!/\.(tga|gim|png)$/i.test(n)) return;
            const k = baseKey(n);
            if (!map.has(k)) map.set(k, []);
            map.get(k).push({ pak, index, count: list.length });
        });
    }
    textureHomes.set(game, map);
    return map;
}

// Another room's pak, parsed; the last few are kept per scan.
async function otherPak(blob, scan, pak) {
    scan.pakCache ||= new Map();
    if (scan.pakCache.has(pak)) return scan.pakCache.get(pak);
    const room = scan.rooms.find(r => r.pak === pak);
    const p = room ? readWadEntry(blob, room.entry).then(b => parsePak(b)).catch(() => null) : Promise.resolve(null);
    scan.pakCache.set(pak, p);
    while (scan.pakCache.size > 8) scan.pakCache.delete(scan.pakCache.keys().next().value);
    return p;
}

// Fill `textures` with the textures the parts ask for that live in other
// paks. Prefers the pak the texture's name or folder points at (bg_150_x,
// .../bg_142/sourceimages/...). -> names found nowhere it could read
async function borrowTextures(blob, scan, own, parts, textures) {
    const homes = await homesFor(scan.game);
    const notLoaded = [];
    const asked = new Map();
    for (const p of parts) for (const t of p.model?.textures || []) if (t && !textures.has(baseKey(t))) asked.set(baseKey(t), t);
    for (const [key, full] of asked) {
        const hint = (full.toLowerCase().match(/bg_\d{3}/g) || []);
        const cands = (homes.get(key) || []).filter(h => h.pak !== own)
            .sort((a, b) => (hint.includes(b.pak) ? 1 : 0) - (hint.includes(a.pak) ? 1 : 0));
        let done = false;
        for (const h of cands) {
            const blobs = await otherPak(blob, scan, h.pak);
            // Another game version lays the pak out differently: don't guess.
            const b = blobs?.length === h.count ? blobs[h.index] : null;
            const kind = b ? sniff(b) : null;
            if (kind !== 'tga' && kind !== 'gim' && kind !== 'png') continue;
            textures.set(key, { fileName: `${h.pak}.pak/${key}.${kind}`, kind, bytes: b, from: h.pak });
            done = true;
            break;
        }
        if (!done && cands.length) notLoaded.push(`${key} (in ${cands.map(c => c.pak).slice(0, 2).join(', ')}, not loaded)`);
    }
    return notLoaded;
}

// -> { game, title, wad, rooms: [{ pak, entry, size, name, known, hallway, hint }] }
export async function scanGameArchive(blob) {
    if (await isCpk(blob)) return (await v3()).scanV3Archive(blob);
    const wad = await openWad(blob);
    const game = detectGame(wad.files.map(f => f.path));
    if (!game) throw new Error("this .wad doesn't look like Trigger Happy Havoc or Goodbye Despair data");
    const rooms = [];
    for (const entry of wad.files) {
        const m = GAMES[game].roomPath.exec(entry.path);
        if (!m) continue;
        const pak = m[1].toLowerCase();
        const info = roomInfo(game, pak);
        const hint = hintFromNames(pak, await namesFor(game, pak));
        rooms.push({ pak, entry, size: entry.size, name: info?.name || '', known: !!info, hallway: !!info?.hallway, hint });
    }
    rooms.sort((a, b) => a.pak.localeCompare(b.pak));
    if (!rooms.length) {
        const lang = /_(us|jp|en)\.wad$/i.test(blob.name || '') ? ` That looks like the language archive; pick ${GAMES[game].archive} instead.` : '';
        throw new Error(`no room models in this archive.${lang}`);
    }
    return { game, title: GAMES[game].title, wad, rooms };
}

// Read one room's pak. -> { parts: [{ index, fileName, base, model, error }],
//   textures: Map(baseKey -> { fileName, kind, bytes }), names, warnings }
export async function loadRoom(blob, scan, room) {
    if (scan.game === 'v3') return (await v3()).loadV3Room(blob, scan, room);
    const warnings = [];
    const bytes = await readWadEntry(blob, room.entry);
    const blobs = parsePak(bytes);
    if (!blobs) throw new Error(`${room.pak}.pak couldn't be read`);
    let names = await namesFor(scan.game, room.pak);
    if (names && names.length !== blobs.length) {
        warnings.push(`${room.pak}.pak has ${blobs.length} files where ${names.length} were expected (a different game version?); texture names are guessed`);
        names = null;
    }
    const parts = [];
    const textures = new Map();
    const files = [];
    blobs.forEach((b, i) => {
        const kind = sniff(b);
        const fileName = names?.[i] || `${room.pak}_entry${String(i).padStart(3, '0')}.${kind}`;
        files.push({ index: i, fileName, kind, size: b.length, head: b.subarray(0, 32) });
        if (kind === 'gmo') {
            let model = null, error = null;
            try { model = parseGmo(b); } catch (e) { error = e.message || String(e); }
            parts.push({ index: i, fileName, base: isBasePart(fileName), model, error });
        } else if (kind === 'tga' || kind === 'gim' || kind === 'png') {
            textures.set(baseKey(fileName), { fileName, kind, bytes: b });
        }
    });
    if (!parts.length) throw new Error(`${room.pak}.pak has no models`);
    try {
        const notLoaded = await borrowTextures(blob, scan, room.pak, parts, textures);
        if (notLoaded.length) warnings.push(`textures kept in other rooms that couldn't be read: ${notLoaded.slice(0, 4).join(', ')}${notLoaded.length > 4 ? '…' : ''}`);
    } catch (e) {
        warnings.push(`textures from other rooms: ${e.message || e}`);
    }
    // A part that's only character shadow spots starts unticked: the
    // scene draws its own shadows under people.
    for (const p of parts) {
        const tex = p.model?.textures.filter(Boolean) || [];
        if (tex.length && tex.every(t => /^chara_shadow/.test(baseKey(t)))) p.base = false;
    }
    return { pak: room.pak, parts, textures, files, names: !!names, warnings };
}

// The letters after a part's number (bg_047_p22d.gmo -> "d").
export function partFlags(fileName) {
    return /_p\d+([a-z0-9_]*)\.gmo$/i.exec(fileName || '')?.[1] || '';
}

const hex = (v) => '0x' + (v >>> 0).toString(16);
export const propText = (p) => `${hex(p.type)}[${p.words.map(hex).join(' ')}]`;

// What the file says about itself (TGA header), for reports.
function textureInfo(tex) {
    const b = tex.bytes;
    if (tex.kind === 'tga' && b?.length >= 18) {
        return `tga type ${b[2]}, ${b[16]} bit${b[1] ? `, palette ${b[5] | (b[6] << 8)}x${b[7]} bit` : ''}, ${b[12] | (b[13] << 8)}x${b[14] | (b[15] << 8)}${tex.decoded?.alphaFilled ? ', alpha all zero (drawn opaque)' : ''}`;
    }
    return tex.kind;
}

// Decoded textures are cached per loaded room.
function decodeTexture(tex) {
    if (tex.decoded !== undefined) return tex.decoded;
    try {
        tex.decoded = tex.kind === 'tga' ? decodeTga(tex.bytes) : tex.kind === 'gim' ? decodeGim(tex.bytes) : { png: tex.bytes };
    } catch (e) {
        tex.decoded = null;
        tex.error = e.message || String(e);
    }
    return tex.decoded;
}

// The chosen parts as one list of meshes, each naming its texture.
// -> { meshes: [{ name, positions, uvs, colors, indices, textureKey, color }],
//      textures: Map(key -> { width, height, data } | { png }), warnings, stats }
// opts.previewSize (V3): textures come back undecoded, as { lazy() }.
export function assembleRoom(loaded, partIndexes = null, opts = {}) {
    if (loaded.v3) {
        if (!v3Module?.assembleV3Room) throw new Error('the V3 reader is not loaded');
        return v3Module.assembleV3Room(loaded, partIndexes, opts);
    }
    const want = partIndexes ? new Set(partIndexes) : null;
    const meshes = [];
    const textures = new Map();
    const warnings = [...loaded.warnings];
    const missing = new Set(), broken = new Set();
    const stats = { parts: 0, triangles: 0, vertices: 0, standIns: 0 };
    for (const part of loaded.parts) {
        if (want ? !want.has(part.index) : !part.base) continue;
        if (!part.model) { warnings.push(`${part.fileName}: ${part.error || 'unreadable'}`); continue; }
        stats.parts++;
        for (const w of part.model.warnings) warnings.push(`${part.fileName}: ${w}`);
        for (const mesh of part.model.meshes) {
            const mat = mesh.material != null ? part.model.materials[mesh.material] : null;
            const texName = mat?.texture != null ? part.model.textures[mat.texture] : '';
            let textureKey = null, status = texName ? 'found' : 'none';
            let tex = null;
            if (texName) {
                const key = baseKey(texName);
                tex = loaded.textures.get(key);
                if (!tex) { missing.add(key); status = 'missing'; }
                else if (!decodeTexture(tex)) { broken.add(`${tex.fileName} (${tex.error})`); status = 'unreadable'; }
                else { textureKey = key; textures.set(key, tex.decoded); }
            }
            // No texture and no vertex colours: an editor stand-in (the flat
            // red or grey boxes over examinable things). Left out unless
            // asked for (the room details list everything).
            const standIn = !texName && !mesh.colors;
            if (standIn) stats.standIns++;
            if (standIn && !opts.standIns) continue;
            meshes.push({
                name: texName ? baseKey(texName) : part.fileName.replace(/\.gmo$/i, ''),
                blend: mat?.blend || null,
                positions: mesh.positions, uvs: mesh.uvs, colors: mesh.colors, indices: mesh.indices,
                textureKey, color: mat?.color || [1, 1, 1, 1],
                source: {
                    part: part.fileName, flags: partFlags(part.fileName), base: part.base,
                    texture: texName || null, textureFile: tex?.fileName || null, status, standIn, from: tex?.from || null,
                    textureInfo: tex ? textureInfo(tex) : null,
                    bone: mesh.bone, hidden: !!mesh.hidden, vtype: mesh.vtype != null ? '0x' + mesh.vtype.toString(16) : null,
                    materialProps: mat ? [...mat.props, ...mat.layers.flatMap(l => l.props)].map(propText) : [],
                },
            });
            stats.triangles += mesh.indices.length / 3;
            stats.vertices += mesh.positions.length / 3;
        }
    }
    if (stats.standIns && !opts.standIns) warnings.push(`left out ${stats.standIns} untextured stand-in piece${stats.standIns === 1 ? '' : 's'} (the game's examine boxes)`);
    if (missing.size) warnings.push(`textures not found: ${[...missing].slice(0, 5).join(', ')}${missing.size > 5 ? '…' : ''}`);
    if (broken.size) warnings.push(`textures that couldn't be read: ${[...broken].slice(0, 3).join(', ')}${broken.size > 3 ? '…' : ''}`);
    if (!meshes.length) throw new Error('nothing to import: no readable parts were chosen');
    return { meshes, textures, warnings, stats };
}

// A plain-text report of what's in the archive and, for each room, its
// parts and what the reader made of them. For sending back when a room
// comes out wrong; it lists file names and counts only.
export async function describeArchive(blob, { onProgress, limit = Infinity } = {}) {
    if (await isCpk(blob)) return (await v3()).describeV3Archive(blob, { onProgress, limit });
    const scan = await scanGameArchive(blob);
    const lines = [`${scan.title} — ${blob.name || 'archive'} (${(blob.size / 1048576).toFixed(0)} MB), wad ${scan.wad.version}, ${scan.wad.files.length} files, ${scan.rooms.length} room paks`, ''];
    const rooms = scan.rooms.slice(0, limit);
    for (const [i, room] of rooms.entries()) {
        onProgress?.(i + 1, rooms.length, room.pak);
        lines.push(`${room.pak}  ${room.name || '?'}  [${room.hint.join(', ')}]  ${(room.size / 1024).toFixed(0)} KB`);
        try {
            const loaded = await loadRoom(blob, scan, room);
            for (const w of loaded.warnings) lines.push(`    ! ${w}`);
            for (const p of loaded.parts) {
                if (!p.model) { lines.push(`    ${p.fileName}: ERROR ${p.error}`); continue; }
                const s = p.model.stats;
                lines.push(`    ${p.fileName}${p.base ? '' : ' (off)'}: ${s.parts} parts, ${s.bones} bones, ${s.vertices} verts, ${s.triangles} tris, vtype ${s.vtypes.join('/') || '-'}, textures ${p.model.textures.length}${p.model.warnings.length ? ' ! ' + p.model.warnings.join('; ') : ''}`);
            }
            const kinds = {};
            for (const t of loaded.textures.values()) kinds[t.kind] = (kinds[t.kind] || 0) + 1;
            lines.push(`    textures: ${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ') || 'none'}`);
            const first = loaded.textures.values().next().value;
            if (first) {
                const d = decodeTexture(first);
                lines.push(`    first texture ${first.fileName}: ${d ? (d.png ? 'png' : `${d.width}x${d.height}`) : 'ERROR ' + first.error}`);
            }
        } catch (e) {
            lines.push(`    ERROR ${e.message || e}`);
        }
    }
    const other = scan.wad.files.filter(f => /modelbg|model\//i.test(f.path) && !scan.rooms.some(r => r.entry === f)).slice(0, 40);
    if (other.length) lines.push('', 'Other model files:', ...other.map(f => `    ${f.path} ${f.size}`));
    return lines.join('\n');
}

// The room's own file, as stored in the archive (bg_NNN.pak, or a V3
// .spc), for sharing privately when a room needs a closer look.
// -> { name, bytes }
export async function roomFileBytes(blob, scan, room) {
    if (scan.game === 'v3') return { name: `${room.pak.split('/').pop()}.spc`, bytes: await readCpkEntry(blob, room.entry) };
    return { name: `${scan.game}_${room.pak}.pak`, bytes: await readWadEntry(blob, room.entry) };
}

// Everything the reader makes of one room, every part included: file
// names, numbers and the first bytes of the small data files only.
export async function describeRoom(blob, scan, room) {
    if (scan.game === 'v3') return (await v3()).describeV3Room(blob, scan, room);
    const loaded = await loadRoom(blob, scan, room);
    const lines = [`${scan.title} ${room.pak} ${room.name ? `(${room.name}) ` : ''}— ${loaded.files.length} files, names ${loaded.names ? 'from the table' : 'guessed'}`];
    for (const w of loaded.warnings) lines.push(`! ${w}`);
    lines.push('', 'Files:');
    for (const f of loaded.files) {
        const small = f.kind !== 'gmo' && f.kind !== 'tga' && f.kind !== 'gim' && f.kind !== 'png';
        lines.push(`  ${String(f.index).padStart(3)} ${f.fileName}  ${f.kind}  ${f.size} B${small ? `  ${hexBytes(f.head)}` : ''}`);
    }
    const all = assembleRoom(loaded, loaded.parts.map(p => p.index), { standIns: true });
    lines.push('', 'Parts:');
    for (const p of loaded.parts) {
        if (!p.model) { lines.push(`  ${p.fileName} [${partFlags(p.fileName) || '-'}] ERROR ${p.error}`); continue; }
        const s = p.model.stats;
        lines.push(`  ${p.fileName} [${partFlags(p.fileName) || '-'}]${p.base ? '' : ' (unticked)'}: ${s.bones} bones (${s.hiddenBones} switched off), ${s.vertices} verts, ${s.triangles} tris, vtype ${s.vtypes.join('/') || '-'}, material props ${s.props.join(' ') || '-'}${p.model.warnings.length ? ' ! ' + p.model.warnings.join('; ') : ''}`);
        for (const m of all.meshes.filter(x => x.source.part === p.fileName)) {
            const src = m.source;
            const d = m.textureKey ? all.textures.get(m.textureKey) : null;
            lines.push(`      - ${src.texture || '(no texture)'} ${src.status}${src.from ? ` (from ${src.from})` : ''}${src.standIn ? ' · stand-in, left out' : ''}${m.blend ? ` · blend ${m.blend}` : ''}${src.textureInfo ? ` · ${src.textureInfo}` : ''}${d ? ` · ${decodedAlphaText(d)}` : ''}`);
            lines.push(`        ${m.indices.length / 3} tris, bone ${src.bone}${src.hidden ? ' (switched off)' : ''}, vtype ${src.vtype}, colour ${m.color.map(v => v.toFixed(2)).join(',')}, vertex colours ${colorsText(m.colors)}`);
            lines.push(`        bounds ${boundsText(m.positions)}, uv ${uvText(m.uvs)}, props ${src.materialProps.join(' ') || '-'}`);
        }
    }
    return lines.join('\n');
}
