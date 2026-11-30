// overworld/room3d/modelStore.js
//
// Imported room models live in this browser's IndexedDB (database
// "dangan-room-models"), one record per model:
//   { id, name, fileName, glb: Blob, size, createdAt, meta }
// `meta` is the importer's analysis (bounds, up axis, units per metre,
// hallway guess). A model is referenced from a pin as "idb:<id>"; the `idb`
// scheme is registered with modelUtils so loadModel can fetch it like a URL.
//
// Browser storage only: models don't follow the user to another browser or
// device. A URL or extension-folder path in pin.model still works for that.

import { registerModelScheme, evictModels } from '../../vfx/three/modelUtils.js';

const DB_NAME = 'dangan-room-models';
const STORE = 'models';
const META_STORE = 'walkGrids';

let dbPromise = null;
function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB is not available')); return; }
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
            if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('could not open IndexedDB'));
    });
    dbPromise.catch(() => { dbPromise = null; });
    return dbPromise;
}

function tx(store, mode, fn) {
    return openDb().then((db) => new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        let result;
        const req = fn(s);
        if (req) req.onsuccess = () => { result = req.result; };
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('transaction aborted'));
    }));
}

export function newModelId() {
    return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export async function putModel(record) {
    await tx(STORE, 'readwrite', (s) => s.put(record));
    forgetUrl(record.id);
    return record;
}

export function getModel(id) {
    return tx(STORE, 'readonly', (s) => s.get(id));
}

// Records without the blob, for listing in settings.
export async function listModels() {
    const all = (await tx(STORE, 'readonly', (s) => s.getAll())) || [];
    return all
        .map(({ glb, ...rest }) => ({ ...rest, size: rest.size ?? glb?.size ?? 0 }))
        .sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
}

export async function updateModel(id, patch) {
    const rec = await getModel(id);
    if (!rec) throw new Error('model not found');
    const next = { ...rec, ...patch, id };
    await tx(STORE, 'readwrite', (s) => s.put(next));
    return next;
}

export async function deleteModel(id) {
    await tx(STORE, 'readwrite', (s) => s.delete(id));
    await deleteWalkGrids(id);
    forgetUrl(id);
}

// Cached walkable-floor grids, keyed by walkGrid.gridCacheKey
// ("<modelId>|v<version>|<floor>|<scale>"), so a grid built by an older
// version or for another scale is never reused.
export function getWalkGrid(key) {
    return tx(META_STORE, 'readonly', (s) => s.get(key)).catch(() => null);
}
export function putWalkGrid(key, grid) {
    return tx(META_STORE, 'readwrite', (s) => s.put(grid, key)).catch(() => {});
}
// Every cached grid for a model (any version or scale), and the bare-id
// key the first version used.
export function deleteWalkGrids(id) {
    return tx(META_STORE, 'readwrite', (s) => {
        s.delete(id);
        return s.delete(IDBKeyRange.bound(`${id}|`, `${id}|\uffff`));
    }).catch(() => {});
}

// id -> blob URL, created on first use and revoked when the model changes.
const blobUrls = new Map();
function forgetUrl(id) {
    const u = blobUrls.get(id);
    if (u) {
        URL.revokeObjectURL(u);
        blobUrls.delete(id);
        evictModels(u);
    }
}

export async function modelBlobUrl(id) {
    if (blobUrls.has(id)) return blobUrls.get(id);
    const rec = await getModel(id);
    if (!rec?.glb) throw new Error(`imported model "${id}" is missing (it may have been deleted, or imported in another browser)`);
    const url = URL.createObjectURL(rec.glb);
    blobUrls.set(id, url);
    return url;
}

export const modelRef = (id) => `idb:${id}`;
export const idFromRef = (ref) => (/^idb:(.+)$/.exec(String(ref || '').trim()) || [])[1] || null;

registerModelScheme('idb', (id) => modelBlobUrl(id));
