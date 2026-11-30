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

// Rough model units per metre, from the room's height. Game rooms run about
// 3.2 m floor to ceiling (taller for gyms and halls, but a slider covers
// those); anything without a sensible height falls back to 1.
export const ASSUMED_ROOM_HEIGHT_M = 3.2;
export function estimateUnitsPerMeter(size) {
    const h = Number(size?.y);
    if (!(h > 0) || !Number.isFinite(h)) return 1;
    return h / ASSUMED_ROOM_HEIGHT_M;
}

// A floor's hallway: named like one, or a long, thin footprint.
const HALLWAY_NAME = /hall|corridor|passage|floor|lobby|stairs?/i;
const ROOM_NAME = /room|class|bath|toilet|office|kitchen|cafe|dorm/i;
export function guessIsHallway(name, size) {
    const n = String(name || '');
    if (HALLWAY_NAME.test(n) && !/hall\s*(room|way room)/i.test(n)) return true;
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
