// overworld/room3d/modelMeta.js
//
// Pure geometry checks the room importer runs on a freshly parsed rip, kept
// free of Three.js so they can be unit-tested in Node. They work on flat
// triangle lists: a Float32Array of xyz triples, three vertices per triangle.

// Rips come out of some tools Z-up. Floors and ceilings are the biggest flat
// horizontal surfaces in any room, so compare the area facing ±Y with the
// area facing ±Z: whichever axis carries far more flat area is "up".
// Returns 'y' or 'z'.
export function detectUpAxis(tris) {
    let ay = 0;
    let az = 0;
    for (let i = 0; i + 8 < tris.length; i += 9) {
        const ux = tris[i + 3] - tris[i], uy = tris[i + 4] - tris[i + 1], uz = tris[i + 5] - tris[i + 2];
        const vx = tris[i + 6] - tris[i], vy = tris[i + 7] - tris[i + 1], vz = tris[i + 8] - tris[i + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz);
        if (!len) continue;
        const area = len / 2;
        if (Math.abs(ny) / len > 0.9) ay += area;
        else if (Math.abs(nz) / len > 0.9) az += area;
    }
    // Walls face ±Z too in a Y-up room, so only flip on a clear majority.
    return az > ay * 1.8 ? 'z' : 'y';
}

// Model units per metre, from the room's height. Floors and ceilings are
// the biggest flat areas: the floor is the largest upward-facing area in the
// lower part of the model, the ceiling the lowest big downward-facing area
// above it (skylights and raised halls go higher but cover less). A
// game-room ceiling is about 3 m. Returns { floorY, ceilY, unitsPerMeter },
// with unitsPerMeter null when no ceiling is found.
export const ASSUMED_ROOM_HEIGHT_M = 3.0;
export function estimateScale(tris) {
    let minY = Infinity, maxY = -Infinity;
    for (let i = 1; i < tris.length; i += 3) { minY = Math.min(minY, tris[i]); maxY = Math.max(maxY, tris[i]); }
    const span = maxY - minY;
    if (!(span > 0)) return { floorY: minY, ceilY: null, unitsPerMeter: null };
    const bin = span / 200;
    const up = new Map();
    const down = new Map();
    for (let i = 0; i + 8 < tris.length; i += 9) {
        const ux = tris[i + 3] - tris[i], uy = tris[i + 4] - tris[i + 1], uz = tris[i + 5] - tris[i + 2];
        const vx = tris[i + 6] - tris[i], vy = tris[i + 7] - tris[i + 1], vz = tris[i + 8] - tris[i + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz);
        if (!len || Math.abs(ny) / len < 0.95) continue;
        const y = (tris[i + 1] + tris[i + 4] + tris[i + 7]) / 3;
        const k = Math.round((y - minY) / bin);
        const m = ny > 0 ? up : down;
        m.set(k, (m.get(k) || 0) + len / 2);
    }
    // Floor: biggest upward area in the bottom 40%. Rips with flipped
    // normals have floors facing down, so fall back to either direction.
    const pick = (m, lo, hi) => {
        let best = null, area = 0;
        for (const [k, a] of m) if (k >= lo && k <= hi && a > area) { area = a; best = k; }
        return best;
    };
    let fk = pick(up, 0, 80);
    if (fk == null) fk = pick(down, 0, 80);
    if (fk == null) return { floorY: minY, ceilY: null, unitsPerMeter: null };
    const floorY = minY + fk * bin;
    // Ceiling: at least 1.8 m-ish above the floor. We don't know metres yet,
    // so require 12% of the model's height, then take the lowest bin with at
    // least 30% of the biggest downward area above that.
    const facing = down.size ? down : up;
    const minK = fk + Math.max(2, Math.round(0.12 * 200));
    let maxA = 0;
    for (const [k, a] of facing) if (k >= minK) maxA = Math.max(maxA, a);
    if (!maxA) return { floorY, ceilY: null, unitsPerMeter: null };
    let ck = null;
    for (const [k, a] of facing) if (k >= minK && a >= 0.3 * maxA && (ck == null || k < ck)) ck = k;
    const ceilY = minY + ck * bin;
    return { floorY, ceilY, unitsPerMeter: (ceilY - floorY) / ASSUMED_ROOM_HEIGHT_M };
}

// Fallback when there's no ceiling to measure: the bounding-box height.
export function estimateUnitsPerMeter(size) {
    const h = Number(size?.y);
    if (!(h > 0) || !Number.isFinite(h)) return 1;
    return h / ASSUMED_ROOM_HEIGHT_M;
}

// Everyone's rips of the same game share units, so the scene uses one world
// scale: the median of the imported models' estimates.
export function sharedUnitsPerMeter(estimates) {
    const v = (estimates || []).map(Number).filter(x => x > 0 && Number.isFinite(x)).sort((a, b) => a - b);
    if (!v.length) return null;
    const m = v.length >> 1;
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// A floor's hallway: named like one ("Floor 1 Hallway", "Corridor"), or a
// long, thin footprint. "Hall" alone is a room (Dining Hall, Assembly Hall).
const HALLWAY_NAME = /hallway|corridor|passage|lobby/i;
const ROOM_NAME = /room|class|bath|toilet|office|kitchen|cafe|dorm|hall\b|gym|library/i;
export function guessIsHallway(name, size) {
    const n = String(name || '');
    if (HALLWAY_NAME.test(n)) return true;
    if (ROOM_NAME.test(n)) return false;
    const x = Math.abs(Number(size?.x) || 0);
    const z = Math.abs(Number(size?.z) || 0);
    const lo = Math.min(x, z);
    return lo > 0 && Math.max(x, z) / lo > 3;
}

// The display name of an imported file: "Classroom 1-A.zip" -> "Classroom 1-A".
export function modelNameFromFile(fileName) {
    return String(fileName || 'model').replace(/\.(zip|glb|gltf)$/i, '').replace(/[_]+/g, ' ').trim() || 'model';
}
