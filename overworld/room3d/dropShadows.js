// overworld/room3d/dropShadows.js
//
// Rips of the Danganronpa rooms carry a "drop shadow" card behind every
// small sign: each door's nameplate, each chime panel. In the game these are
// drawn as a dark, see-through silhouette; in the rip they keep the sign's
// own texture, so they show as a second copy, a few centimetres lower and to
// the side (the doubled nameplates and chimes in the dorm hallway).
//
// findDropShadows() picks them out of a merged, non-indexed triangle soup:
// it splits it into separate pieces (triangles joined by shared corners),
// keeps the flat, small ones ("cards"), and marks a card as a shadow when
// another piece of nearly the same size sits just above it (within a few
// centimetres). The lower of the two is the shadow. Pure: no THREE.

const key3 = (x, y, z, q) => `${Math.round(x / q)},${Math.round(y / q)},${Math.round(z / q)}`;

// positions: Float32Array of xyz per vertex, 3 vertices per triangle.
// u: model units per metre. Returns a Uint8Array, 1 per shadow triangle.
export function findDropShadows(positions, u = 1) {
    const triCount = Math.floor(positions.length / 9);
    const mask = new Uint8Array(triCount);
    if (!triCount) return mask;
    const q = 1e-4 * u;

    // Pieces: union-find over triangles that share a corner.
    const parent = new Int32Array(triCount);
    for (let i = 0; i < triCount; i++) parent[i] = i;
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const owner = new Map();
    for (let t = 0; t < triCount; t++) {
        for (let k = 0; k < 3; k++) {
            const o = (t * 3 + k) * 3;
            const key = key3(positions[o], positions[o + 1], positions[o + 2], q);
            const prev = owner.get(key);
            if (prev === undefined) owner.set(key, t);
            else {
                const a = find(prev), b = find(t);
                if (a !== b) parent[a] = b;
            }
        }
    }
    const pieces = new Map();
    for (let t = 0; t < triCount; t++) {
        const r = find(t);
        let p = pieces.get(r);
        if (!p) {
            p = { tris: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
            pieces.set(r, p);
        }
        p.tris.push(t);
        for (let k = 0; k < 9; k += 3) {
            const o = t * 9 + k;
            for (let a = 0; a < 3; a++) {
                const v = positions[o + a];
                if (v < p.min[a]) p.min[a] = v;
                if (v > p.max[a]) p.max[a] = v;
            }
        }
    }
    const list = [...pieces.values()];
    for (const p of list) {
        p.size = [0, 1, 2].map(a => p.max[a] - p.min[a]);
        p.c = [0, 1, 2].map(a => (p.min[a] + p.max[a]) / 2);
        const sorted = [...p.size].sort((a, b) => a - b);
        // A card: thin in one direction, no bigger than a sign.
        // Upright only: a shadow falls on a wall, and a rug lying on a floor
        // tile must never count.
        p.card = sorted[0] <= 0.006 * u && sorted[2] <= 1.2 * u && sorted[1] >= 0.02 * u
            && p.size[1] > sorted[0];
        p.big = sorted[2];
    }

    // Pair each card with a near-twin just above it.
    const cell = 0.15 * u;
    const grid = new Map();
    const gk = (c) => key3(c[0], c[1], c[2], cell);
    for (const p of list) {
        const k = gk(p.c);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(p);
    }
    for (const p of list) {
        if (!p.card) continue;
        const [cx, cy, cz] = p.c.map(v => Math.round(v / cell));
        let twin = null;
        for (let dx = -1; dx <= 1 && !twin; dx++) for (let dy = -1; dy <= 1 && !twin; dy++) for (let dz = -1; dz <= 1 && !twin; dz++) {
            for (const o of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) {
                if (o === p) continue;
                const off = Math.hypot(o.c[0] - p.c[0], o.c[1] - p.c[1], o.c[2] - p.c[2]);
                if (off < 0.002 * u || off > Math.min(0.1 * u, 0.4 * p.big)) continue;
                // It sits above (the shadow drops below the sign)...
                if (o.c[1] - p.c[1] < 0.005 * u) continue;
                // ...and is the same size, give or take a bevel.
                const same = [0, 1, 2].every(a => Math.abs(o.size[a] - p.size[a]) <= Math.max(0.012 * u, 0.15 * Math.max(o.size[a], p.size[a])));
                if (!same) continue;
                twin = o;
                break;
            }
        }
        if (twin) for (const t of p.tris) mask[t] = 1;
    }
    return mask;
}
