// overworld/room3d/room3dConfig.js
//
// Saved 3D-room data, at extension_settings[ext].room3d:
//   {
//     charScale: 1,             // global multiplier on character height
//     worldScale: 0,            // model units per metre, 0 = from the models
//     cameraHeight: 0,          // eye height in metres, 0 = default
//     turnSpeed: 1,             // hallway turning speed multiplier
//     earshotM: 6,              // talking in 3D: who else hears (metres)
//     quality: 'auto',          // 3D resolution: auto | high | balanced | low
//     showMapOnArrival: false,      // hallways open with the floor map (Tab) shown
//     rooms: {
//       [pinId]: {
//         camera:  { pos: [x,y,z], yaw, pitch } | null,   // rooms: fixed viewpoint
//         spawn:   { pos: [x,y,z], yaw } | null,          // hallways: start point
//         scale:   1,           // multiplier on the model's units-per-metre
//         doors:   [{ id, pos: [x,y,z], normal: [x,z], targetPinId, label, size: [w,h] metres, sfxOpen, sfxClose, steps (footsteps going through; default on) }],
//         examine: { [labelLower]: [x,y,z] },             // examine spots in 3D
//         ceiling: { cap: true, color: '#050505' | 'auto' } | null, // ceiling cap
//         mapFit:  { x, z, rot, scale, mirror } | null,  // hallways: where the
//                     floor map lies on the model (diorama MAP), for the Tab
//                     map's player marker
//         mapPieces: [{ id, rect: [x0,y0,x1,y1], x, z, rot, scale, mirror }],
//                     parts of the map cut out and placed on their own
//         mapPoints: [{ id, map: [mx,my] | null, at: [x,z] | null }],
//         mapPointsOn: 'fitted' | null (see normalizeRoomCfg),
//         assets: { [materialName]: { hidden: true } | { image: dataUrl } } (assetOverrides.js),
//                     matched spots, picture <-> model (diorama MAP); two
//                     or more complete ones win over mapFit / mapPieces
//         blocks:  [{ id, kind: 'wall' | 'floor', pos: [x,y,z], size: [w,h,d],
//                     yaw, visible, color, shape? }],  // walls, floor patches and
//                     ceilings (shape: their outline, [x, z] in a -0.5..0.5 box;
//                     pos is the underside) you add:
//                     solid to walk into, drawn only when visible. A wall
//                     stands on pos (w long, h high, d thick); a floor patch's
//                     top is at pos (w by d, h thick).
//       }
//     }
//   }
// Positions are in model units. Pure, no DOM, so the
// normaliser is unit-tested.

// Keys that would reach Object.prototype when assigned (shared dioramas
// come from other people).
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function vec3(v) {
    if (!Array.isArray(v) || v.length < 3) return null;
    const out = v.slice(0, 3).map(Number);
    return out.every(Number.isFinite) ? out : null;
}

function vec2(v) {
    if (!Array.isArray(v) || v.length < 2) return null;
    const out = v.slice(0, 2).map(Number);
    return out.every(Number.isFinite) ? out : null;
}

// Sounds a door can make going through it: id -> file in assets/sfx/ui.
// The first of each is the default; 'none' is silence.
export const DOOR_SFX = {
    door_open: 'door_open.wav',
    door_creakopen: 'door_creakopen.wav',
    movingdoor_open: 'movingdoor_open.wav',
    locked_door: 'locked_door.wav',
    door_close: 'door_close.wav',
    door_creakclose: 'door_creakclose.wav',
};
export const DOOR_SFX_LABELS = {
    none: 'None',
    door_open: 'Door open',
    door_creakopen: 'Creaky open',
    movingdoor_open: 'Sliding door',
    locked_door: 'Locked door',
    door_close: 'Door close',
    door_creakclose: 'Creaky close',
};
// A door's opening in metres: [width, height].
export const DOOR_SIZE_DEFAULT = [1.1, 2.1];
const doorSize = (v) => {
    const f = (x, d) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Math.min(8, Math.max(0.2, Number(x))) : d);
    return Array.isArray(v) ? [f(v[0], DOOR_SIZE_DEFAULT[0]), f(v[1], DOOR_SIZE_DEFAULT[1])] : DOOR_SIZE_DEFAULT.slice();
};
const doorSfx = (v, fallback) => (v === 'none' || Object.hasOwn(DOOR_SFX, v) ? v : fallback);

export const DOOR_KINDS = ['', 'trial', 'elevator'];
export const RIDE_IMAGE_MAX_CHARS = 2_500_000;
const isRideImage = (v) => typeof v === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(v) && v.length <= RIDE_IMAGE_MAX_CHARS;

export function normalizeRoomCfg(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const camPos = vec3(r.camera?.pos);
    const spawnPos = vec3(r.spawn?.pos);
    const doors = Array.isArray(r.doors) ? r.doors.map((d, i) => {
        const pos = vec3(d?.pos);
        if (!pos) return null;
        return {
            id: String(d.id || `door${i}`),
            pos,
            normal: vec2(d.normal) || [0, 0],
            targetPinId: String(d.targetPinId || ''),
            label: String(d.label || '').slice(0, 60),
            size: doorSize(d.size),
            sfxOpen: doorSfx(d.sfxOpen, 'door_open'),
            sfxClose: doorSfx(d.sfxClose, 'door_close'),
            steps: d.steps !== false,
            // '' an ordinary door; 'trial' the red courtroom door (opens only
            // once Monokuma has called the trial); 'elevator' the trial
            // elevator's hotspot (no target room; `image` shows during the ride).
            kind: DOOR_KINDS.includes(d.kind) ? d.kind : '',
            ...(d.kind === 'elevator' && isRideImage(d.image) ? { image: d.image } : {}),
        };
    }).filter(Boolean) : [];
    const examine = {};
    if (r.examine && typeof r.examine === 'object') {
        for (const [k, v] of Object.entries(r.examine)) {
            if (BAD_KEYS.has(String(k).toLowerCase())) continue;
            const p = vec3(v);
            if (p) examine[String(k).toLowerCase()] = p;
        }
    }
    const blocks = Array.isArray(r.blocks) ? r.blocks.map((b, i) => {
        const pos = vec3(b?.pos);
        const size = vec3(b?.size);
        if (!pos || !size || !size.every(v => v > 0)) return null;
        const c = String(b.color || '');
        const kind = b.kind === 'floor' || b.kind === 'ceiling' ? b.kind : 'wall';
        // A ceiling's outline: [x, z] points in its own -0.5..0.5 box.
        const shape = kind === 'ceiling' && Array.isArray(b.shape)
            ? b.shape.map(vec2).filter(Boolean).map(([x, z]) => [clamp(x, -0.5, 0.5), clamp(z, -0.5, 0.5)]) : null;
        if (kind === 'ceiling' && (!shape || shape.length < 3)) return null;
        return {
            id: String(b.id || `block${i}`),
            kind,
            ...(shape ? { shape } : {}),
            pos,
            size,
            yaw: num(b.yaw, 0),
            visible: b.visible === true,
            color: /^#[0-9a-f]{6}$/i.test(c) ? c : '#000000',
        };
    }).filter(Boolean) : [];
    let mapFit = null;
    if (r.mapFit && typeof r.mapFit === 'object' && Number(r.mapFit.scale) > 0
        && ['x', 'z', 'rot'].every(k => Number.isFinite(Number(r.mapFit[k] ?? 0)))) {
        mapFit = { x: num(r.mapFit.x, 0), z: num(r.mapFit.z, 0), rot: num(r.mapFit.rot, 0), scale: Number(r.mapFit.scale), mirror: r.mapFit.mirror === true };
    }
    const fitOf = (m) => (m && typeof m === 'object' && Number(m.scale) > 0
        ? { x: num(m.x, 0), z: num(m.z, 0), rot: num(m.rot, 0), scale: Number(m.scale), mirror: m.mirror === true } : null);
    const mapPieces = Array.isArray(r.mapPieces) ? r.mapPieces.map((p, i) => {
        const f = fitOf(p);
        const rect = Array.isArray(p?.rect) && p.rect.length === 4 ? p.rect.map(Number) : null;
        if (!f || !rect || !rect.every(Number.isFinite) || rect[2] <= rect[0] || rect[3] <= rect[1]) return null;
        return { id: String(p.id || `piece${i}`), rect, ...f };
    }).filter(Boolean) : [];
    const pair = (v) => (Array.isArray(v) && v.length === 2 && v.every(x => Number.isFinite(Number(x))) ? v.map(Number) : null);
    const mapPoints = Array.isArray(r.mapPoints) ? r.mapPoints.map((p, i) => {
        const map = pair(p?.map), at = pair(p?.at);
        if (!map && !at) return null;
        return { id: String(p.id || `pt${i}`), map, at };
    }).filter(Boolean).slice(0, 64) : [];
    // Pictures changed for this room (diorama ASSETS): hidden, or another image.
    const assets = {};
    if (r.assets && typeof r.assets === 'object') {
        for (const [k, v] of Object.entries(r.assets)) {
            const key = String(k).slice(0, 300);
            if (!key || BAD_KEYS.has(key) || !v || typeof v !== 'object') continue;
            if (v.hidden === true) assets[key] = { hidden: true };
            else if (typeof v.image === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/.test(v.image) && v.image.length <= 2_000_000) assets[key] = { image: v.image };
        }
    }
    let ceiling = null;
    if (r.ceiling && typeof r.ceiling === 'object') {
        const c = String(r.ceiling.color || '');
        ceiling = {
            cap: r.ceiling.cap !== false,
            color: c === 'auto' || /^#[0-9a-f]{6}$/i.test(c) ? c : '#050505',
        };
    }
    return {
        camera: camPos ? { pos: camPos, yaw: num(r.camera.yaw, 0), pitch: clamp(num(r.camera.pitch, 0), -1.2, 1.2) } : null,
        spawn: spawnPos ? { pos: spawnPos, yaw: num(r.spawn.yaw, 0) } : null,
        scale: clamp(num(r.scale, 1), 0.05, 20),
        doors,
        examine,
        ceiling,
        blocks,
        mapFit,
        mapPieces,
        mapPoints,
        // 'fitted': mapPoints' map spots are on the picture as the game draws
        // it (whole, centred). Older ones were on the picture stretched over
        // the map space; the diorama converts them once.
        mapPointsOn: r.mapPointsOn === 'fitted' ? 'fitted' : null,
        assets,
    };
}

export function normalizeRoom3dSettings(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const rooms = {};
    if (r.rooms && typeof r.rooms === 'object') {
        for (const [id, cfg] of Object.entries(r.rooms)) if (!BAD_KEYS.has(id)) rooms[id] = normalizeRoomCfg(cfg);
    }
    return {
        charScale: clamp(num(r.charScale, 1), 0.3, 3),
        turnSpeed: clamp(num(r.turnSpeed, 1), 0.3, 3),
        earshotM: clamp(num(r.earshotM, 6), 1, 40),
        quality: ['auto', 'high', 'balanced', 'low'].includes(r.quality) ? r.quality : 'auto',
        showMapOnArrival: r.showMapOnArrival === true,
        // Camera eye height in metres; 0 = the default (from the footage).
        cameraHeight: num(r.cameraHeight, 0) > 0 ? clamp(num(r.cameraHeight, 0), 0.6, 2.5) : 0,
        // Model units per metre for every room; 0 = work it out from the models.
        worldScale: num(r.worldScale, 0) > 0 ? clamp(num(r.worldScale, 0), 0.01, 1000) : 0,
        rooms,
    };
}

// Read (and lazily create) the settings object in place, so callers can
// mutate a room's config and then save.
// Normalised once per object: later calls return the same object, so a room
// config held by the 3D scene stays the one that gets saved.
const normalised = new WeakSet();
export function room3dStore(root) {
    if (!root.room3d || !normalised.has(root.room3d)) {
        root.room3d = normalizeRoom3dSettings(root.room3d);
        normalised.add(root.room3d);
    }
    return root.room3d;
}

export function roomCfg(store, pinId) {
    store.rooms[pinId] ||= normalizeRoomCfg(null);
    return store.rooms[pinId];
}
