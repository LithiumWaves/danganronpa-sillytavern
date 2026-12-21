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
import { isCpk } from './v3/cpk.js';

// Danganronpa V3 comes as a .cpk; its reader loads only when one is picked.
let v3Module = null;
const v3 = async () => (v3Module ||= await import('./v3/v3rip.js'));

const baseKey = (name) => String(name || '').split(/[\\/]/).pop().replace(/\.[a-z0-9]+$/i, '').toLowerCase();

let namesModule = null;
async function namesFor(game, pak) {
    namesModule ||= import('./pakNames.js');
    return (await namesModule).pakEntryNames(game, pak);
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
    blobs.forEach((b, i) => {
        const kind = sniff(b);
        const fileName = names?.[i] || `${room.pak}_entry${String(i).padStart(3, '0')}.${kind}`;
        if (kind === 'gmo') {
            let model = null, error = null;
            try { model = parseGmo(b); } catch (e) { error = e.message || String(e); }
            parts.push({ index: i, fileName, base: isBasePart(fileName), model, error });
        } else if (kind === 'tga' || kind === 'gim' || kind === 'png') {
            textures.set(baseKey(fileName), { fileName, kind, bytes: b });
        }
    });
    if (!parts.length) throw new Error(`${room.pak}.pak has no models`);
    return { pak: room.pak, parts, textures, names: !!names, warnings };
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
    const stats = { parts: 0, triangles: 0, vertices: 0 };
    for (const part of loaded.parts) {
        if (want ? !want.has(part.index) : !part.base) continue;
        if (!part.model) { warnings.push(`${part.fileName}: ${part.error || 'unreadable'}`); continue; }
        stats.parts++;
        for (const w of part.model.warnings) warnings.push(`${part.fileName}: ${w}`);
        for (const mesh of part.model.meshes) {
            const mat = mesh.material != null ? part.model.materials[mesh.material] : null;
            const texName = mat?.texture != null ? part.model.textures[mat.texture] : '';
            let textureKey = null;
            if (texName) {
                const key = baseKey(texName);
                const tex = loaded.textures.get(key);
                if (!tex) missing.add(texName);
                else if (!decodeTexture(tex)) broken.add(`${tex.fileName} (${tex.error})`);
                else { textureKey = key; textures.set(key, tex.decoded); }
            }
            meshes.push({
                name: texName ? baseKey(texName) : part.fileName.replace(/\.gmo$/i, ''),
                positions: mesh.positions, uvs: mesh.uvs, colors: mesh.colors, indices: mesh.indices,
                textureKey, color: mat?.color || [1, 1, 1, 1],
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
