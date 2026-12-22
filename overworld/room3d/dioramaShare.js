// overworld/room3d/dioramaShare.js
//
// The browser side of shared dioramas (dioramaPack.js holds the format and
// every safety check): EXPORT packs a room, a floor or a whole map with its
// models and pictures into one .diorama.zip and downloads it; IMPORT reads
// one, shows what's in it, and installs it as a new map, onto the same map,
// or onto one room.

import {
    PACK_EXTENSION, PACK_LIMITS, PACK_PIN_TYPES, MANIFEST_NAME, IMAGE_EXT,
    buildPackManifest, checkGlb, describePack, planPackInstall, readStoredZip, sanitizeManifest, slug, sniffImage, writeStoredZip,
} from './dioramaPack.js';
import { getModel, putModel, deleteModel, newModelId, idFromRef, modelRef } from './modelStore.js';
import { room3dStore, normalizeRoomCfg } from './room3dConfig.js';

const blobBytes = async (blob) => new Uint8Array(await blob.arrayBuffer());

function bytesToDataUrl(bytes, mime) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || ''));
        r.onerror = () => reject(r.error || new Error('could not read the picture'));
        r.readAsDataURL(new Blob([bytes], { type: mime }));
    });
}

function resolveImageSrc(image, extensionFolderPath) {
    if (!image) return '';
    if (image.startsWith('data:') || image.startsWith('/')) return image;
    return `${extensionFolderPath}/assets/${image}`;
}

function download(bytes, fileName) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Which pins a pack of this kind holds. Dorm rooms (made from the roster)
// and hidden pins stay out.
export function pinsForExport(kind, { pins, areaKey, floorKey, pinId }) {
    const ok = (p) => p && !p._generated && !p.hidden && PACK_PIN_TYPES.includes(p.type);
    if (kind === 'room') return pins.filter(p => ok(p) && p.id === pinId);
    if (kind === 'floor') return pins.filter(p => ok(p) && p.areaKey === areaKey && p.floorKey === floorKey);
    return pins.filter(p => ok(p) && p.areaKey === areaKey);
}

// opts: { kind: 'room'|'floor'|'map', pinId, areaKey, floorKey, area: { key,
//   label, floors }, builtIn, pins (every pin), getSettingsRoot(),
//   extensionFolderPath, onStage(text) }
// Resolves to { fileName, bytes, warnings }; downloads the file too.
export async function exportDiorama(opts) {
    const { kind, area, extensionFolderPath } = opts;
    const warnings = [];
    const pins = pinsForExport(kind, opts);
    if (!pins.length) throw new Error(kind === 'room' ? 'pick a room first' : 'there are no rooms here to export');
    const floors = kind === 'map'
        ? (area.floors || []).filter(f => pins.some(p => p.floorKey === f.key))
        : (area.floors || []).filter(f => f.key === (kind === 'room' ? pins[0].floorKey : opts.floorKey));

    const files = [];
    const floorFiles = new Map();
    for (const [i, f] of floors.entries()) {
        opts.onStage?.(`floor picture ${i + 1}/${floors.length}`);
        const src = resolveImageSrc(f.image, extensionFolderPath);
        if (!src) continue;
        try {
            const res = await fetch(src);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const bytes = await blobBytes(await res.blob());
            const mime = sniffImage(bytes);
            if (!mime || bytes.length > PACK_LIMITS.imageBytes) throw new Error('not a PNG, JPEG, WebP or GIF under 16 MB');
            const name = `floor_${i + 1}.${IMAGE_EXT[mime]}`;
            files.push({ name, data: bytes });
            floorFiles.set(f.key, name);
        } catch (err) {
            warnings.push(`${f.label || f.key}: picture left out (${err.message || err})`);
        }
    }

    const records = new Map();
    for (const p of pins) {
        const id = idFromRef(p.model);
        if (!id) {
            if (p.model) warnings.push(`${p.label}: its model is a link or file path, not an imported model, so it's left out`);
            continue;
        }
        if (records.has(id)) continue;
        opts.onStage?.(`model ${records.size + 1}`);
        const rec = await getModel(id).catch(() => null);
        if (!rec?.glb) { warnings.push(`${p.label}: its model is missing from this browser`); continue; }
        records.set(id, rec);
    }

    const store = room3dStore(opts.getSettingsRoot());
    const { manifest, modelIds } = buildPackManifest({
        kind,
        name: kind === 'room' ? pins[0].label : kind === 'floor' ? `${area.label} · ${floors[0]?.label || ''}` : area.label,
        source: { areaKey: area.key, floorKey: kind === 'map' ? '' : floors[0]?.key, builtIn: !!opts.builtIn },
        area: { label: area.label, floors },
        pins,
        roomCfgOf: (pinId) => store.rooms[pinId] || null,
        modelOf: (p) => {
            const rec = records.get(idFromRef(p.model));
            return rec ? { id: rec.id, name: rec.name, meta: rec.meta } : null;
        },
        floorFileOf: (key) => floorFiles.get(key) || '',
    });
    for (const [i, id] of modelIds.entries()) {
        opts.onStage?.(`packing model ${i + 1}/${modelIds.length}`);
        const bytes = await blobBytes(records.get(id).glb);
        // Only what an importer will accept goes in.
        try { checkGlb(bytes); } catch (err) { throw new Error(`${records.get(id).name}: ${err.message}`); }
        files.push({ name: `model_${i + 1}.glb`, data: bytes });
    }
    files.unshift({ name: MANIFEST_NAME, data: new TextEncoder().encode(JSON.stringify(manifest)) });
    opts.onStage?.('writing');
    const bytes = writeStoredZip(files);
    if (bytes.length > PACK_LIMITS.fileBytes) throw new Error('this is too big to share in one file; export one floor at a time');
    const fileName = `${slug(manifest.name, 50) || 'diorama'}${PACK_EXTENSION}`;
    download(bytes, fileName);
    return { fileName, bytes, warnings };
}

// Reads and checks a .diorama.zip. Resolves to { pack, files, summary }.
export async function readDioramaFile(file) {
    if (!file) throw new Error('no file');
    if (file.size > PACK_LIMITS.fileBytes) throw new Error(`the file is too big (over ${Math.round(PACK_LIMITS.fileBytes / 1048576)} MB)`);
    const files = readStoredZip(await blobBytes(file));
    const raw = files.get(MANIFEST_NAME);
    if (!raw) throw new Error("this isn't a diorama file (no diorama.json)");
    if (raw.length > PACK_LIMITS.manifestBytes) throw new Error('the diorama description is too big');
    let json;
    try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { throw new Error('the diorama description is damaged'); }
    const pack = sanitizeManifest(json, files);
    return { pack, files, summary: describePack(pack), fileName: file.name };
}

// Puts a read pack into the game.
// opts: { pack, files, mode: 'new'|'merge'|'room', target, targetPin,
//   existingPins, addSharedMap({ area, pins }), setPinModel(pinId, ref),
//   getSettingsRoot(), saveSettings(), onStage(text) }
// Resolves to the plan plus { modelIds } (the models it stored).
export async function installDiorama(opts) {
    const { pack, files } = opts;
    const plan = planPackInstall(pack, { mode: opts.mode, target: opts.target, targetPin: opts.targetPin, existingPins: opts.existingPins || [] });
    if (!plan.newPins.length && !plan.matched.length) throw new Error('none of its rooms fit that map');

    // Floor pictures of a new map, from bytes already checked to be pictures.
    if (plan.area) {
        for (const f of plan.area.floors) {
            const bytes = f.image ? files.get(f.image) : null;
            const mime = bytes && sniffImage(bytes);
            f.image = mime ? await bytesToDataUrl(bytes, mime) : '';
        }
    }

    // Models: stored first, so a failure leaves nothing half-installed.
    const stored = new Map();
    const needed = [...new Set(Object.values(plan.models))];
    try {
        for (const [i, key] of needed.entries()) {
            const m = pack.models.find(x => x.key === key);
            if (!m) continue;
            opts.onStage?.(`model ${i + 1}/${needed.length}`);
            const bytes = files.get(m.file);
            checkGlb(bytes);
            const glb = new Blob([bytes], { type: 'model/gltf-binary' });
            const rec = { id: newModelId(), name: m.name, fileName: `${slug(m.name, 40) || 'model'}.glb`, glb, size: glb.size, createdAt: Date.now(), meta: { ...m.meta, source: 'shared' } };
            await putModel(rec);
            stored.set(key, rec.id);
        }
    } catch (err) {
        for (const id of stored.values()) await deleteModel(id).catch(() => {});
        throw err;
    }

    opts.onStage?.('placing rooms');
    opts.addSharedMap({ area: plan.area, pins: plan.newPins });
    for (const [pinId, key] of Object.entries(plan.models)) {
        const id = stored.get(key);
        if (id) opts.setPinModel(pinId, modelRef(id));
    }
    const store = room3dStore(opts.getSettingsRoot());
    for (const [pinId, cfg] of Object.entries(plan.rooms)) store.rooms[pinId] = normalizeRoomCfg(cfg);
    opts.saveSettings?.();
    return { ...plan, modelIds: [...stored.values()] };
}
