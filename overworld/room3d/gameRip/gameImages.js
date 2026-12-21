// overworld/room3d/gameRip/gameImages.js
//
// Every picture in the player's own game archive, for using one as a 2D map
// floor picture. The map screens are ordinary interface textures, but which
// files hold them isn't known yet, so this searches: packs whose paths look
// like maps or interface art first, everything else after. Pictures are
// found inside DR1/DR2 .pak files (TGA, GIM, PNG, nested paks) and inside
// V3 .spc packs (.srd textures, plus any loose TGA/PNG). No DOM here.

import { openWad, readWadEntry } from './wad.js';
import { parsePak, sniff } from './pak.js';
import { decodeTga, decodeGim } from './textures.js';
import { detectGame, GAMES } from './games.js';
import { isCpk, openCpk, readCpkEntry } from './v3/cpk.js';
import { parseSpc } from './v3/spc.js';
import { readSrd } from './v3/srd.js';
import { decodeV3Texture } from './v3/bc.js';

const MEDIA = /\.(ogg|at3|at9|wav|mp3|mp4|usm|wmv|bik|sfd|awb|acb|hca|adx|ttf|otf|txt|lin|wrd|stx|dat|bin)$/i;
const NOT_PICTURES = /(^|\/)(bgm|voice|sound|se|movie|font|script|wrd|wrd_script|stx|text)([_/]|\d|$)/i;
const MAPPISH = /map|minimap|stage_?sel|floor/i;
const UIISH = /(^|\/)(flash|ui|menu|hud|2d|tex|texture|cg|bg|lay|icon|bustup|cut)([_/]|\d|$)|fla_/i;
const MODELS = /(^|\/)(modelbg|model|stage)([_/]|$)/i;

// Search order: 0 map-like names, 1 interface art, 2 anything else, 3 3D models.
export function sourcePriority(path) {
    if (MAPPISH.test(path)) return 0;
    if (MODELS.test(path)) return 3;
    if (UIISH.test(path)) return 1;
    return 2;
}

const base = (p) => String(p || '').split('/').pop();

// -> { game, title, kind: 'wad' | 'cpk', sources: [{ path, entry, size, priority }] }
export async function listImageSources(blob) {
    if (await isCpk(blob)) {
        const cpk = await openCpk(blob);
        const sources = cpk.files
            .filter(f => /\.(spc|tga|png)$/i.test(f.path) && !NOT_PICTURES.test(f.path))
            .map(f => ({ path: f.path, entry: f, size: f.extractSize || f.size, priority: sourcePriority(f.path) }));
        return { game: 'v3', title: 'Killing Harmony', kind: 'cpk', sources: order(sources) };
    }
    const wad = await openWad(blob);
    const game = detectGame(wad.files.map(f => f.path));
    if (!game) throw new Error("this .wad doesn't look like Trigger Happy Havoc or Goodbye Despair data");
    const sources = wad.files
        .filter(f => /\.(pak|tga|gim|png)$/i.test(f.path) && !MEDIA.test(f.path) && !NOT_PICTURES.test(f.path))
        .map(f => ({ path: f.path, entry: f, size: f.size, priority: sourcePriority(f.path) }));
    return { game, title: GAMES[game].title, kind: 'wad', sources: order(sources) };
}

const order = (list) => list.sort((a, b) => a.priority - b.priority || a.path.localeCompare(b.path, undefined, { numeric: true }));

function sizeOf(kind, b) {
    if (kind === 'tga') return { width: b[12] | (b[13] << 8), height: b[14] | (b[15] << 8) };
    if (kind === 'png' && b.length >= 24) {
        const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        return { width: dv.getUint32(16), height: dv.getUint32(20) };
    }
    return null;
}

function decodeDr(kind, b) {
    if (kind === 'tga') return decodeTga(b);
    if (kind === 'gim') return decodeGim(b);
    if (kind === 'png') return { png: b, ...sizeOf('png', b) };
    throw new Error(`not a picture (${kind})`);
}

// The pictures in one DR pak (or loose file), with nested paks opened.
// Each: { at: [index, ...], kind, width, height, bytes }
function drPictures(bytes, at = [], depth = 0, out = []) {
    const kind = sniff(bytes);
    if (kind === 'tga' || kind === 'png') {
        const s = sizeOf(kind, bytes);
        if (s) out.push({ at, kind, ...s, bytes });
    } else if (kind === 'gim') {
        try { const d = decodeGim(bytes); out.push({ at, kind, width: d.width, height: d.height, bytes, decoded: d }); }
        catch { /* an unreadable GIM is skipped */ }
    } else if (kind === 'pak' && depth < 3) {
        const parts = parsePak(bytes);
        parts?.forEach((p, i) => drPictures(p, [...at, i], depth + 1, out));
    }
    return out;
}

// The pictures in one V3 pack: .srd textures (with their .srdv/.srdi) and
// loose TGA/PNG files. Each: { at: [fileName, textureName?], kind, width, height, tex | bytes }
function v3Pictures(bytes, path) {
    const out = [];
    if (/\.(tga|png)$/i.test(path)) {
        const kind = sniff(bytes);
        const s = sizeOf(kind, bytes);
        if (s) out.push({ at: [], kind, ...s, bytes });
        return out;
    }
    let files;
    try { files = parseSpc(bytes); } catch { return out; }
    const byName = new Map(files.map(f => [f.name.toLowerCase(), f]));
    const sibling = (name, ext) => byName.get(name.toLowerCase().replace(/\.srd$/, ext))?.data || null;
    for (const f of files) {
        if (!f.data) continue;
        if (/\.srd$/i.test(f.name)) {
            let model;
            try { model = readSrd(f.data, { srdi: sibling(f.name, '.srdi'), srdv: sibling(f.name, '.srdv') }); } catch { continue; }
            for (const [name, tex] of model.textures) out.push({ at: [f.name, name], kind: 'v3', width: tex.width, height: tex.height, tex });
        } else if (/\.(tga|png)$/i.test(f.name)) {
            const kind = sniff(f.data);
            const s = sizeOf(kind, f.data);
            if (s) out.push({ at: [f.name], kind, ...s, bytes: f.data });
        }
    }
    return out;
}

const labelFor = (scan, source, at) => {
    if (scan.kind === 'cpk') return at.length ? `${base(source.path)} › ${at[at.length - 1]}` : base(source.path);
    return at.length ? `${base(source.path)} #${at.join('.')}` : base(source.path);
};

// The pictures in one source. -> [{ ref, label, width, height, decode() }]
// ref = { path, at } is enough to find the picture again (readGameImage).
export async function readSourceImages(blob, scan, source) {
    const bytes = scan.kind === 'cpk' ? await readCpkEntry(blob, source.entry) : await readWadEntry(blob, source.entry);
    const found = scan.kind === 'cpk' ? v3Pictures(bytes, source.path) : drPictures(bytes);
    return found.map(p => ({
        ref: { path: source.path, at: p.at },
        label: labelFor(scan, source, p.at),
        width: p.width, height: p.height,
        decode: () => (p.kind === 'v3' ? decodeV3Texture(p.tex) : p.decoded || decodeDr(p.kind, p.bytes)),
    }));
}

// Decode one picture again from its ref. -> { width, height, data } | { png }
export async function readGameImage(blob, scan, ref) {
    const source = scan.sources.find(s => s.path === ref.path);
    if (!source) throw new Error(`${ref.path} isn't in this archive`);
    const list = await readSourceImages(blob, scan, source);
    const hit = list.find(p => p.ref.at.join('\n') === ref.at.join('\n'));
    if (!hit) throw new Error(`that picture isn't in ${base(ref.path)} any more`);
    return hit.decode();
}
