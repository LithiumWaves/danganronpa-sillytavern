// overworld/room3d/dioramaPack.js
//
// Shared dioramas: a room, a floor or a whole map packed into one file that
// someone else can import, with its 3D models, floor pictures, pins, doors,
// walls, ceilings and map matching. Pure (no DOM, no IndexedDB), so it is
// unit-tested; dioramaShare.js does the browser side.
//
// The file is a zip with no compression (method 0 only):
//   diorama.json        the manifest (see buildPackManifest)
//   model_<n>.glb       one per 3D model
//   floor_<n>.<ext>     one picture per floor
//
// A pack comes from another person, so importing trusts nothing in it:
//   - only stored zip entries with plain names, sizes and CRCs that check
//     out, within fixed limits (no decompression, so no zip bombs)
//   - the manifest is rebuilt field by field from a whitelist; text is
//     stripped of control characters and capped; ids are re-made; links
//     only point inside the pack; numbers must be finite
//   - pictures must really be PNG, JPEG, WebP or GIF (checked by their
//     bytes, never SVG); a room's own background or music is a file name,
//     never a URL
//   - a model must be a self-contained binary glTF: no external or data
//     URIs anywhere, no extensions that pull in decoders
//   - a pin's model is never taken from the pack: it only ever points at a
//     model this import stored itself

import { normalizeRoomCfg } from './room3dConfig.js';

export const PACK_FORMAT = 'dangan-diorama';
export const PACK_VERSION = 1;
export const PACK_EXTENSION = '.diorama.zip';
export const MANIFEST_NAME = 'diorama.json';

export const PACK_LIMITS = Object.freeze({
    fileBytes: 600 * 1024 * 1024,
    entries: 400,
    manifestBytes: 24 * 1024 * 1024,
    modelBytes: 200 * 1024 * 1024,
    imageBytes: 16 * 1024 * 1024,
    pins: 500,
    models: 200,
    floors: 40,
    doorsPerRoom: 200,
    blocksPerRoom: 400,
    examinePerRoom: 200,
    assetsPerRoom: 200,
    links: 40,
    glbJsonBytes: 32 * 1024 * 1024,
});

export const PACK_KINDS = Object.freeze(['room', 'floor', 'map']);
export const PACK_PIN_TYPES = Object.freeze(['room', 'monomachine', 'trial']);

// ── text and ids ────────────────────────────────────────────────────────────

// Control characters and bidi overrides out, trimmed, capped.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g;
export function cleanText(v, max = 80) {
    if (typeof v !== 'string' && typeof v !== 'number') return '';
    return String(v).replace(CONTROL, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function slug(v, max = 60) {
    return String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, max);
}

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// A room's own background (a SillyTavern background file name) or music (an
// asset path like "assets/bgm/x.mp3"): plain relative names only, so nothing
// in a pack can make the game fetch from another site.
export function safeAssetName(v, { allowFolders = false } = {}) {
    const s = cleanText(v, 200);
    if (!s) return '';
    if (/[:\\?#%<>"`]/.test(s) || s.startsWith('/') || s.startsWith('.')) return '';
    const parts = s.split('/');
    if (!allowFolders && parts.length > 1) return '';
    if (parts.some(p => !p || p === '.' || p === '..')) return '';
    return s;
}

const ICON_RE = /^[a-z0-9][a-z0-9-]{0,40}\.svg$/;
export const safeIcon = (v) => (ICON_RE.test(String(v || '')) ? String(v) : 'classroom.svg');

// ── bytes ───────────────────────────────────────────────────────────────────

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();

export function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

const ENTRY_NAME_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;

// files: [{ name, data: Uint8Array }] -> Uint8Array (a zip, entries stored).
export function writeStoredZip(files) {
    const enc = new TextEncoder();
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const f of files) {
        if (!ENTRY_NAME_RE.test(f.name)) throw new Error(`bad entry name "${f.name}"`);
        const name = enc.encode(f.name);
        const data = f.data;
        const crc = crc32(data);
        const lh = new Uint8Array(30 + name.length);
        const lv = new DataView(lh.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x800, true); // UTF-8 names
        lv.setUint16(8, 0, true);     // stored
        lv.setUint32(14, crc, true);
        lv.setUint32(18, data.length, true);
        lv.setUint32(22, data.length, true);
        lv.setUint16(26, name.length, true);
        lh.set(name, 30);
        const ch = new Uint8Array(46 + name.length);
        const cv = new DataView(ch.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x800, true);
        cv.setUint16(10, 0, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, data.length, true);
        cv.setUint32(24, data.length, true);
        cv.setUint16(28, name.length, true);
        cv.setUint32(42, offset, true);
        ch.set(name, 46);
        locals.push(lh, data);
        centrals.push(ch);
        offset += lh.length + data.length;
    }
    const cenSize = centrals.reduce((s, c) => s + c.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cenSize, true);
    ev.setUint32(16, offset, true);
    const out = new Uint8Array(offset + cenSize + 22);
    let p = 0;
    for (const part of [...locals, ...centrals, eocd]) { out.set(part, p); p += part.length; }
    return out;
}

// Reads a pack's zip strictly. Returns Map name -> Uint8Array (views into
// `bytes`). Throws a readable message on anything unexpected.
export function readStoredZip(bytes, limits = PACK_LIMITS) {
    if (!(bytes instanceof Uint8Array)) throw new Error('not a file');
    if (bytes.length > limits.fileBytes) throw new Error(`the file is too big (over ${Math.round(limits.fileBytes / 1048576)} MB)`);
    if (bytes.length < 22) throw new Error("this isn't a diorama file");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22, min = Math.max(0, bytes.length - 22 - 0xffff); i >= min; i--) {
        if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("this isn't a diorama file (not a zip)");
    const count = view.getUint16(eocd + 10, true);
    const cenSize = view.getUint32(eocd + 12, true);
    let p = view.getUint32(eocd + 16, true);
    if (count > limits.entries) throw new Error('the file holds too many entries');
    if (p + cenSize > eocd) throw new Error('the file is damaged (central directory)');
    const out = new Map();
    const dec = new TextDecoder('utf-8', { fatal: true });
    for (let i = 0; i < count; i++) {
        if (p + 46 > eocd || view.getUint32(p, true) !== 0x02014b50) throw new Error('the file is damaged (central directory)');
        const flags = view.getUint16(p + 8, true);
        const method = view.getUint16(p + 10, true);
        const crc = view.getUint32(p + 16, true);
        const compSize = view.getUint32(p + 20, true);
        const size = view.getUint32(p + 24, true);
        const nameLen = view.getUint16(p + 28, true);
        const extraLen = view.getUint16(p + 30, true);
        const commentLen = view.getUint16(p + 32, true);
        const localOffset = view.getUint32(p + 42, true);
        if (p + 46 + nameLen > eocd) throw new Error('the file is damaged (entry name)');
        let name;
        try { name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen)); } catch { throw new Error('the file has an unreadable entry name'); }
        p += 46 + nameLen + extraLen + commentLen;
        if (!ENTRY_NAME_RE.test(name)) throw new Error(`unexpected entry "${cleanText(name, 40)}" (folders and odd names aren't allowed)`);
        if (flags & 0x1) throw new Error(`"${name}" is encrypted`);
        if (method !== 0 || compSize !== size) throw new Error(`"${name}" is compressed; diorama files are made by EXPORT and are never re-zipped`);
        if (out.has(name.toLowerCase())) throw new Error(`"${name}" appears twice`);
        if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) throw new Error(`"${name}" is damaged`);
        const lNameLen = view.getUint16(localOffset + 26, true);
        const lExtraLen = view.getUint16(localOffset + 28, true);
        const start = localOffset + 30 + lNameLen + lExtraLen;
        const end = start + size;
        if (end > bytes.length || end > eocd) throw new Error(`"${name}" is cut short`);
        const data = bytes.subarray(start, end);
        if (crc32(data) !== crc) throw new Error(`"${name}" is damaged (checksum)`);
        out.set(name.toLowerCase(), data);
    }
    return out;
}

// 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | null, by content.
export function sniffImage(b) {
    if (!b || b.length < 12) return null;
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return 'image/gif';
    return null;
}
export const IMAGE_EXT = Object.freeze({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' });

// Extensions a shared model may require. Anything else (Draco, meshopt...)
// would need a decoder, so it's refused.
const GLB_ALLOWED_REQUIRED = new Set(['KHR_materials_unlit', 'KHR_texture_transform', 'KHR_mesh_quantization', 'KHR_materials_emissive_strength']);
const GLB_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);

function findUri(node, depth = 0) {
    if (depth > 64) return true; // absurdly deep: refuse
    if (Array.isArray(node)) return node.some(n => findUri(n, depth + 1));
    if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) {
            if (k === 'uri') return true;
            if (findUri(v, depth + 1)) return true;
        }
    }
    return false;
}

// Throws unless `bytes` is a self-contained binary glTF 2.0 file.
export function checkGlb(bytes, limits = PACK_LIMITS) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 28) throw new Error('not a .glb model');
    if (bytes.length > limits.modelBytes) throw new Error('model is too big');
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (v.getUint32(0, true) !== 0x46546c67) throw new Error('not a .glb model');
    if (v.getUint32(4, true) !== 2) throw new Error('only glTF 2 models are supported');
    if (v.getUint32(8, true) !== bytes.length) throw new Error('model file is damaged (length)');
    const jsonLen = v.getUint32(12, true);
    if (v.getUint32(16, true) !== 0x4e4f534a) throw new Error('model file is damaged (no JSON chunk)');
    if (jsonLen > limits.glbJsonBytes || 20 + jsonLen > bytes.length) throw new Error('model file is damaged (JSON chunk)');
    let json;
    try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, 20 + jsonLen))); } catch { throw new Error('model file is damaged (JSON)'); }
    if (!isPlainObject(json) || !String(json.asset?.version || '').startsWith('2')) throw new Error('only glTF 2 models are supported');
    let p = 20 + jsonLen;
    let binLen = 0;
    while (p + 8 <= bytes.length) {
        const len = v.getUint32(p, true);
        const type = v.getUint32(p + 4, true);
        if (p + 8 + len > bytes.length) throw new Error('model file is damaged (chunk)');
        if (type === 0x004e4942) {
            if (binLen) throw new Error('model file has two binary chunks');
            binLen = len;
        }
        p += 8 + len;
    }
    // Every file a glTF can point at uses "uri": none allowed, so loading it
    // never reaches outside the file.
    if (findUri(json)) throw new Error('model refers to outside files (only self-contained .glb models can be shared)');
    const buffers = Array.isArray(json.buffers) ? json.buffers : [];
    if (buffers.length > 1) throw new Error('model has more than one buffer');
    if (buffers.length && !(Number(buffers[0].byteLength) <= binLen)) throw new Error('model file is damaged (buffer size)');
    for (const img of Array.isArray(json.images) ? json.images : []) {
        if (!Number.isInteger(img?.bufferView) || !GLB_IMAGE_MIME.has(img?.mimeType)) throw new Error('model has a texture in an unsupported format');
    }
    for (const ext of Array.isArray(json.extensionsRequired) ? json.extensionsRequired : []) {
        if (!GLB_ALLOWED_REQUIRED.has(ext)) throw new Error(`model needs "${cleanText(ext, 40)}", which isn't supported`);
    }
    return true;
}

// ── model meta ──────────────────────────────────────────────────────────────

const vec = (a, n) => (Array.isArray(a) && a.length === n && a.every(finite) ? a.slice() : null);

// The importer's analysis (modelImporter.processRoomScene), rebuilt from
// known fields only.
export function sanitizeModelMeta(raw) {
    const m = isPlainObject(raw) ? raw : {};
    const box = isPlainObject(m.box) && vec(m.box.min, 3) && vec(m.box.max, 3) ? { min: vec(m.box.min, 3), max: vec(m.box.max, 3) } : null;
    const out = {
        size: vec(m.size, 3) || (box ? box.max.map((x, i) => x - box.min[i]) : [1, 1, 1]),
        floorY: finite(m.floorY) ? m.floorY : (box ? box.min[1] : 0),
        ceilY: finite(m.ceilY) ? m.ceilY : null,
        unitsPerMeter: finite(m.unitsPerMeter) && m.unitsPerMeter > 0 && m.unitsPerMeter < 1e6 ? m.unitsPerMeter : null,
        upAxis: m.upAxis === 'z' ? 'z' : 'y',
        meshes: Number.isInteger(m.meshes) && m.meshes >= 0 ? m.meshes : 0,
        shadowTris: Number.isInteger(m.shadowTris) && m.shadowTris >= 0 ? m.shadowTris : 0,
        processVersion: Number.isInteger(m.processVersion) && m.processVersion > 0 && m.processVersion < 1000 ? m.processVersion : 1,
        hallway: m.hallway === true,
        warnings: [],
    };
    if (box) out.box = box;
    return out;
}

// ── room config ─────────────────────────────────────────────────────────────

// A room's 3D setup from a pack: capped lists, no odd keys, door targets
// mapped through `targetOf(packKey) -> pinId | ''`, then the normaliser the
// game itself uses.
export function sanitizeRoomCfg(raw, targetOf = () => '', limits = PACK_LIMITS) {
    if (!isPlainObject(raw)) return null;
    const pick = {};
    for (const k of ['camera', 'spawn', 'scale', 'ceiling', 'mapFit', 'mapPointsOn']) if (own(raw, k)) pick[k] = raw[k];
    const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
    pick.doors = list(raw.doors, limits.doorsPerRoom).map((d) => (isPlainObject(d) ? {
        id: cleanText(d.id, 40), pos: d.pos, normal: d.normal, size: d.size,
        label: cleanText(d.label, 60), sfxOpen: d.sfxOpen, sfxClose: d.sfxClose, steps: d.steps,
        kind: d.kind, ...(typeof d.image === 'string' ? { image: d.image } : {}),
        targetPinId: targetOf(String(d.targetPinId || '')),
    } : null)).filter(Boolean);
    pick.blocks = list(raw.blocks, limits.blocksPerRoom).map((b) => (isPlainObject(b) ? {
        id: cleanText(b.id, 40), kind: b.kind, pos: b.pos, size: b.size, yaw: b.yaw, visible: b.visible, color: b.color,
        ...(Array.isArray(b.shape) ? { shape: b.shape.slice(0, 256) } : {}),
    } : null)).filter(Boolean);
    pick.mapPieces = list(raw.mapPieces, 64).map((p) => (isPlainObject(p) ? { ...pickKeys(p, ['rect', 'x', 'z', 'rot', 'scale', 'mirror']), id: cleanText(p.id, 40) } : null)).filter(Boolean);
    pick.mapPoints = list(raw.mapPoints, 64).map((p) => (isPlainObject(p) ? { id: cleanText(p.id, 40), map: p.map, at: p.at } : null)).filter(Boolean);
    pick.examine = safeDict(raw.examine, limits.examinePerRoom, 80);
    pick.assets = safeDict(raw.assets, limits.assetsPerRoom, 300);
    if (isPlainObject(pick.mapFit)) pick.mapFit = pickKeys(pick.mapFit, ['x', 'z', 'rot', 'scale', 'mirror']);
    if (isPlainObject(pick.camera)) pick.camera = pickKeys(pick.camera, ['pos', 'yaw', 'pitch']);
    if (isPlainObject(pick.spawn)) pick.spawn = pickKeys(pick.spawn, ['pos', 'yaw']);
    if (isPlainObject(pick.ceiling)) pick.ceiling = pickKeys(pick.ceiling, ['cap', 'color']);
    return normalizeRoomCfg(pick);
}

function pickKeys(o, keys) {
    const out = {};
    for (const k of keys) if (own(o, k)) out[k] = o[k];
    return out;
}

function safeDict(o, maxEntries, maxKey) {
    const out = {};
    if (!isPlainObject(o)) return out;
    let n = 0;
    for (const [k, v] of Object.entries(o)) {
        if (n >= maxEntries) break;
        const key = cleanText(k, maxKey);
        if (!key || BAD_KEYS.has(key) || BAD_KEYS.has(key.toLowerCase())) continue;
        out[key] = isPlainObject(v) ? pickKeys(v, ['hidden', 'image']) : v;
        n++;
    }
    return out;
}

// ── export ──────────────────────────────────────────────────────────────────

// Builds the manifest for a set of pins.
//   kind        'room' | 'floor' | 'map'
//   name        the pack's name
//   source      { areaKey, floorKey, builtIn }   where it came from
//   area        { label, floors: [{ key, label, description }] }
//   pins        raw pin objects to include (dorm rooms already left out)
//   roomCfgOf(pinId) -> room3d config | null
//   modelOf(pin) -> { id, name, meta } | null     (imported models only)
//   floorFileOf(floorKey) -> entry name | ''      (its picture in the zip)
// Returns { manifest, modelIds: [modelId in order of model_<n>.glb] }.
export function buildPackManifest({ kind, name, source, area, pins, roomCfgOf, modelOf, floorFileOf }) {
    const keyOf = new Map();
    pins.forEach((p, i) => keyOf.set(p.id, `p${i + 1}`));
    const locInPack = new Set(pins.map(p => p.locationId).filter(Boolean));
    const modelIds = [];
    const models = [];
    const modelKey = new Map();
    const outPins = pins.map((p) => {
        let model = '';
        const m = modelOf(p);
        if (m?.id) {
            if (!modelKey.has(m.id)) {
                const key = `m${models.length + 1}`;
                modelKey.set(m.id, key);
                modelIds.push(m.id);
                models.push({ key, file: `model_${models.length + 1}.glb`, name: cleanText(m.name, 80) || key, meta: sanitizeModelMeta(m.meta) });
            }
            model = modelKey.get(m.id);
        }
        const rawCfg = roomCfgOf(p.id);
        let room3d = null;
        if (rawCfg) {
            room3d = JSON.parse(JSON.stringify(rawCfg));
            for (const d of room3d.doors || []) d.targetPinId = keyOf.get(d.targetPinId) || '';
        }
        const hubIds = (Array.isArray(p.hubId) ? p.hubId : p.hubId ? [p.hubId] : []).filter(id => locInPack.has(id));
        return {
            key: keyOf.get(p.id),
            type: p.type,
            label: cleanText(p.label, 80),
            locationId: p.locationId || '',
            icon: p.icon || '',
            floorKey: p.floorKey || '',
            x: Number(p.x) || 0,
            y: Number(p.y) || 0,
            parent: keyOf.get(p.parentId) || '',
            hub: p.hub === true,
            hubId: hubIds,
            autoConnect: p.autoConnect !== false,
            closedAtNight: typeof p.closedAtNight === 'boolean' ? p.closedAtNight : null,
            connectedTo: (Array.isArray(p.connectedTo) ? p.connectedTo : [])
                .filter(r => typeof r === 'string' && r.startsWith('pin:') && locInPack.has(r.slice(4)))
                .map(r => r.slice(4)),
            bg: p.bg || '',
            bgm: p.bgm || '',
            outfitPrefix: p.outfitPrefix || '',
            model,
            room3d,
        };
    });
    return {
        manifest: {
            format: PACK_FORMAT,
            version: PACK_VERSION,
            kind,
            name: cleanText(name, 80),
            exportedAt: new Date().toISOString(),
            source: { areaKey: source?.areaKey || '', floorKey: source?.floorKey || '', builtIn: !!source?.builtIn },
            area: {
                label: cleanText(area?.label, 80),
                floors: (area?.floors || []).map(f => ({ key: f.key, label: cleanText(f.label, 60), description: cleanText(f.description, 300), image: floorFileOf(f.key) || '' })),
            },
            pins: outPins,
            models,
        },
        modelIds,
    };
}

// ── import ──────────────────────────────────────────────────────────────────

// The manifest rebuilt from a whitelist. `files` (Map name -> bytes) is used
// to check the pictures and models it names exist and are what they claim.
// Returns a clean manifest; throws a readable message when it can't be used.
export function sanitizeManifest(raw, files = new Map(), limits = PACK_LIMITS) {
    if (!isPlainObject(raw) || raw.format !== PACK_FORMAT) throw new Error("this isn't a diorama file");
    if (!Number.isInteger(raw.version) || raw.version < 1) throw new Error("this diorama file is damaged (version)");
    if (raw.version > PACK_VERSION) throw new Error('this diorama was made by a newer version of the extension; update to import it');
    const kind = PACK_KINDS.includes(raw.kind) ? raw.kind : 'map';
    const name = cleanText(raw.name, 80) || 'Shared map';
    const src = isPlainObject(raw.source) ? raw.source : {};
    const source = { areaKey: slug(src.areaKey, 60), floorKey: slug(src.floorKey, 60), builtIn: src.builtIn === true };

    const fileOk = (entry, check) => {
        const n = String(entry || '').toLowerCase();
        if (!n || !ENTRY_NAME_RE.test(n) || n === MANIFEST_NAME || !files.has(n)) return '';
        return check(files.get(n)) ? n : '';
    };

    const rawFloors = Array.isArray(raw.area?.floors) ? raw.area.floors.slice(0, limits.floors) : [];
    const floorKeys = new Set();
    const floors = [];
    for (const [i, f] of rawFloors.entries()) {
        if (!isPlainObject(f)) continue;
        let key = slug(f.key, 40) || `floor_${i + 1}`;
        if (floorKeys.has(key)) key = `${key}_${i + 1}`;
        floorKeys.add(key);
        floors.push({
            key,
            label: cleanText(f.label, 60) || `FLOOR ${i + 1}`,
            description: cleanText(f.description, 300),
            image: fileOk(f.image, (b) => b.length <= limits.imageBytes && !!sniffImage(b)),
        });
    }
    if (!floors.length) throw new Error('this diorama has no floors');
    // Packs name floors by their original keys; keep a lookup for pins.
    const floorKeyMap = new Map(rawFloors.map((f, i) => [String(f?.key ?? ''), floors[i]?.key]).filter(([, v]) => v));

    const models = [];
    const modelKeys = new Set();
    for (const m of (Array.isArray(raw.models) ? raw.models : []).slice(0, limits.models)) {
        if (!isPlainObject(m)) continue;
        const key = cleanText(m.key, 20);
        if (!/^m\d{1,4}$/.test(key) || modelKeys.has(key)) continue;
        const file = fileOk(m.file, (b) => { try { return checkGlb(b, limits); } catch { return false; } });
        if (!file) continue;
        modelKeys.add(key);
        models.push({ key, file, name: cleanText(m.name, 80) || key, meta: sanitizeModelMeta(m.meta) });
    }

    const rawPins = (Array.isArray(raw.pins) ? raw.pins : []).slice(0, limits.pins).filter(isPlainObject);
    const pinKeys = new Set();
    const keyed = [];
    for (const p of rawPins) {
        const key = cleanText(p.key, 20);
        if (!/^p\d{1,5}$/.test(key) || pinKeys.has(key)) continue;
        if (!PACK_PIN_TYPES.includes(p.type)) continue;
        const floorKey = floorKeyMap.get(String(p.floorKey ?? '')) || floors[0].key;
        pinKeys.add(key);
        keyed.push({ p, key, floorKey });
    }
    if (!keyed.length) throw new Error('this diorama has no rooms');
    const targetOf = (k) => (pinKeys.has(k) ? k : '');
    const locs = new Set();
    const pins = keyed.map(({ p, key, floorKey }) => {
        const label = cleanText(p.label, 80) || 'Room';
        let locationId = slug(p.locationId, 80) || slug(label, 60) || key;
        for (let n = 2; locs.has(locationId); n++) locationId = `${slug(p.locationId, 70) || key}_${n}`;
        locs.add(locationId);
        return {
            key,
            type: p.type,
            label,
            locationId,
            icon: safeIcon(p.icon),
            floorKey,
            x: clampNum(p.x, 0, 4000),
            y: clampNum(p.y, 0, 4000),
            parent: targetOf(cleanText(p.parent, 20)),
            hub: p.hub === true,
            hubId: (Array.isArray(p.hubId) ? p.hubId : []).slice(0, limits.links).map(v => slug(v, 80)).filter(Boolean),
            autoConnect: p.autoConnect !== false,
            closedAtNight: typeof p.closedAtNight === 'boolean' ? p.closedAtNight : null,
            connectedTo: (Array.isArray(p.connectedTo) ? p.connectedTo : []).slice(0, limits.links).map(v => slug(v, 80)).filter(Boolean),
            bg: safeAssetName(p.bg),
            bgm: safeAssetName(p.bgm, { allowFolders: true }),
            outfitPrefix: cleanText(p.outfitPrefix, 40).replace(/[^\w\- ]/g, ''),
            model: modelKeys.has(p.model) ? p.model : '',
            room3d: sanitizeRoomCfg(p.room3d, targetOf, limits),
        };
    });
    // Links name rooms by their pack location ids; drop any to rooms the pack
    // doesn't have.
    const known = new Set(pins.map(p => p.locationId));
    for (const p of pins) {
        p.hubId = p.hubId.filter(id => known.has(id));
        p.connectedTo = p.connectedTo.filter(id => known.has(id) && id !== p.locationId);
    }
    return {
        format: PACK_FORMAT,
        version: PACK_VERSION,
        kind,
        name,
        source,
        area: { label: cleanText(raw.area?.label, 80) || name, floors },
        pins,
        models,
    };
}

function clampNum(v, lo, hi) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
}

// A one-line description for the import dialog.
export function describePack(pack) {
    const rooms = pack.pins.length;
    const withModel = pack.pins.filter(p => p.model).length;
    const doors = pack.pins.reduce((s, p) => s + (p.room3d?.doors?.length || 0), 0);
    const what = pack.kind === 'room' ? 'ONE ROOM' : pack.kind === 'floor' ? 'ONE FLOOR' : 'WHOLE MAP';
    return {
        what,
        floors: pack.area.floors.length,
        rooms,
        models: pack.models.length,
        withModel,
        doors,
        text: `${what} · ${pack.area.floors.length} floor${pack.area.floors.length === 1 ? '' : 's'} · ${rooms} room${rooms === 1 ? '' : 's'} · ${pack.models.length} 3D model${pack.models.length === 1 ? '' : 's'} · ${doors} door${doors === 1 ? '' : 's'}`,
    };
}

// Where a sanitised pack's pins go.
//   mode 'new'     a new map (area) of its own
//   mode 'merge'   onto an existing map `target` ({ key, floors }): pins match
//                  that map's pins on the same floor by location id (then by
//                  name); unmatched ones are added to it
//   mode 'room'    a one-room pack onto one existing pin `targetPin`
// existingPins: every pin the user has (for id clashes and matching).
// Returns {
//   area | null,              a new area to add (mode 'new'); floors carry `image`
//                             as the pack's entry name, swapped for a picture
//                             by the caller
//   newPins: pin[],           pins to add
//   matched: [{ pinId, key }] pack pins that land on existing pins
//   pinIdOf: { [key]: pinId } every pack pin's final pin id
//   rooms: { [pinId]: cfg }   3D setups, door targets already final pin ids
//   models: { [pinId]: modelKey }
//   startLocationId, skipped: number
// }
export function planPackInstall(pack, { mode = 'new', target = null, targetPin = null, existingPins = [], now = Date.now() } = {}) {
    const idOf = new Map();
    const newPins = [];
    const matched = [];
    let area = null;
    let skipped = 0;

    if (mode === 'room') {
        if (!targetPin) throw new Error('pick the room to put it on');
        const p = pack.pins.find(x => x.model) || pack.pins[0];
        idOf.set(p.key, targetPin.id);
        matched.push({ pinId: targetPin.id, key: p.key });
    } else if (mode === 'merge') {
        if (!target) throw new Error('pick the map to add it to');
        const floorsThere = new Set((target.floors || []).map(f => f.key));
        const used = new Set();
        const theirs = existingPins.filter(p => p && p.areaKey === target.key && !p._generated);
        for (const p of pack.pins) {
            if (!floorsThere.has(p.floorKey)) { skipped++; continue; }
            const onFloor = theirs.filter(t => t.floorKey === p.floorKey && t.type === p.type && !used.has(t.id));
            const hit = onFloor.find(t => t.locationId === p.locationId)
                || onFloor.find(t => cleanText(t.label, 80).toLowerCase() === p.label.toLowerCase());
            if (hit) {
                used.add(hit.id);
                idOf.set(p.key, hit.id);
                matched.push({ pinId: hit.id, key: p.key });
            } else {
                const pin = packPin(p, `shared_${now}_${newPins.length}`, target.key, p.locationId);
                idOf.set(p.key, pin.id);
                newPins.push(pin);
            }
        }
        // Added pins must not take a location id that map already uses.
        const taken = new Set(theirs.map(t => t.locationId));
        renameClashes(newPins, taken, slug(pack.name, 20) || 'shared');
    } else {
        const areaKey = `custom_${now}`;
        const areaId = slug(pack.area.label, 60) || 'shared_map';
        area = {
            key: areaKey,
            label: pack.area.label.toUpperCase(),
            id: areaId,
            custom: true,
            floors: pack.area.floors.map(f => ({
                key: f.key,
                label: f.label.toUpperCase(),
                id: slug(f.label, 60) || f.key,
                description: f.description || `${pack.area.label}: ${f.label}.`,
                image: f.image,
            })),
        };
        for (const p of pack.pins) {
            const pin = packPin(p, `shared_${now}_${newPins.length}`, areaKey, p.locationId);
            idOf.set(p.key, pin.id);
            newPins.push(pin);
        }
        // Other maps may already use these location ids ("kitchen"): rename
        // ours so the game can't mix them up.
        const taken = new Set(existingPins.map(t => t?.locationId).filter(Boolean));
        renameClashes(newPins, taken, areaId);
    }

    const keyToPin = new Map(pack.pins.map(p => [p.key, p]));
    const finalLoc = new Map();
    for (const pin of newPins) finalLoc.set(pin._packKey, pin.locationId);
    for (const { pinId, key } of matched) {
        const ex = existingPins.find(t => t.id === pinId);
        finalLoc.set(key, ex?.locationId || keyToPin.get(key)?.locationId);
    }
    const locByPackLoc = new Map();
    for (const p of pack.pins) if (finalLoc.has(p.key)) locByPackLoc.set(p.locationId, finalLoc.get(p.key));
    for (const pin of newPins) {
        const p = keyToPin.get(pin._packKey);
        if (p.parent && idOf.has(p.parent)) pin.parentId = idOf.get(p.parent);
        const hubs = p.hubId.map(id => locByPackLoc.get(id)).filter(Boolean);
        if (hubs.length) pin.hubId = hubs.length === 1 ? hubs[0] : hubs;
        pin.connectedTo = p.connectedTo.map(id => locByPackLoc.get(id)).filter(Boolean).map(id => `pin:${id}`);
        delete pin._packKey;
    }

    const rooms = {};
    const models = {};
    for (const p of pack.pins) {
        const pinId = idOf.get(p.key);
        if (!pinId) continue;
        if (p.room3d) {
            const cfg = JSON.parse(JSON.stringify(p.room3d));
            for (const d of cfg.doors) d.targetPinId = idOf.get(d.targetPinId) || '';
            rooms[pinId] = cfg;
        }
        if (p.model) models[pinId] = p.model;
    }
    const pinIdOf = Object.fromEntries(idOf);
    const firstRoom = pack.pins.find(p => p.type === 'room' && idOf.has(p.key) && !p.parent);
    return {
        area,
        newPins,
        matched,
        pinIdOf,
        rooms,
        models,
        startLocationId: firstRoom ? finalLoc.get(firstRoom.key) || null : null,
        skipped,
    };
}

function packPin(p, id, areaKey, locationId) {
    const pin = {
        id,
        icon: p.icon,
        type: p.type,
        label: p.label,
        locationId,
        areaKey,
        floorKey: p.floorKey,
        x: p.x,
        y: p.y,
        _packKey: p.key,
    };
    if (p.hub) pin.hub = true;
    if (!p.autoConnect) pin.autoConnect = false;
    if (typeof p.closedAtNight === 'boolean') pin.closedAtNight = p.closedAtNight;
    if (p.bg) pin.bg = p.bg;
    if (p.bgm) pin.bgm = p.bgm;
    if (p.outfitPrefix) pin.outfitPrefix = p.outfitPrefix;
    return pin;
}

// Gives clashing location ids a tag. Stairs keep their "a_to_b" shape (the
// map pairs them by it), so both halves get the tag: "1f_to_2f" becomes
// "1f_tag_to_2f_tag", whose partner "2f_tag_to_1f_tag" is renamed the same way.
export function tagLocationId(id, tag) {
    const m = /^(.+?)_to_(.+)$/.exec(id);
    return m ? `${m[1]}_${tag}_to_${m[2]}_${tag}` : `${tag}_${id}`;
}

function renameClashes(pins, taken, tag) {
    const t = slug(tag, 20) || 'shared';
    const clash = pins.some(p => taken.has(p.locationId));
    if (!clash) return;
    const seen = new Set(taken);
    for (const p of pins) {
        let next = taken.has(p.locationId) || /_to_/.test(p.locationId) ? tagLocationId(p.locationId, t) : p.locationId;
        for (let n = 2; seen.has(next); n++) next = `${tagLocationId(p.locationId, t)}_${n}`;
        seen.add(next);
        p.locationId = next;
    }
}
