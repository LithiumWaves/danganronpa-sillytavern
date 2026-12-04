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
// keeps the flat ones up to plate size ("cards"), and marks a card as a
// shadow when another card of nearly the same size, facing the same way,
// sits just above it. The lower of the two is the shadow. The bolted window
// plates and the tilted dining-hall TV have one too. Pure: no THREE.

const key3 = (x, y, z, q) => `${Math.round(x / q)},${Math.round(y / q)},${Math.round(z / q)}`;

// positions: Float32Array of xyz per vertex, 3 vertices per triangle.
// u: model units per metre. groups: optional Int32Array, one id per
// triangle (its material): only triangles of one group join into a piece,
// but twins may be of different groups. Returns a Uint8Array, 1 per shadow
// triangle.
export function findDropShadows(positions, u = 1, groups = null) {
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
            const key = (groups ? groups[t] + ':' : '') + key3(positions[o], positions[o + 1], positions[o + 2], q);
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
        p.c = [0, 1, 2].map(a => (p.min[a] + p.max[a]) / 2);
        measureCard(positions, p, u);
    }

    // Pair each card with a near-twin just above it: parallel, the same
    // size in its own plane, and offset by a fraction of that size (a sign's
    // shadow by a few centimetres, a bolted window plate's by ~20 cm).
    const cell = 0.3 * u;
    const grid = new Map();
    const gk = (c) => key3(c[0], c[1], c[2], cell);
    for (const p of list) {
        if (!p.card) continue;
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
                const d = [0, 1, 2].map(a => o.c[a] - p.c[a]);
                const off = Math.hypot(d[0], d[1], d[2]);
                if (off < 0.002 * u || off > Math.min(0.3 * u, 0.25 * p.big)) continue;
                // It sits above (the shadow drops below the sign)...
                if (d[1] < 0.005 * u) continue;
                // ...facing the same way...
                if (Math.abs(p.n[0] * o.n[0] + p.n[1] * o.n[1] + p.n[2] * o.n[2]) < 0.98) continue;
                // ...just in front of it, not off to one side in depth...
                const depth = Math.abs(d[0] * p.n[0] + d[1] * p.n[1] + d[2] * p.n[2]);
                if (depth > 0.15 * u) continue;
                // ...and the same size, give or take a bevel.
                const tol = (a, b) => Math.abs(a - b) <= Math.max(0.012 * u, 0.12 * Math.max(a, b));
                if (!tol(o.ext[0], p.ext[0]) || !tol(o.ext[1], p.ext[1])) continue;
                twin = o;
                break;
            }
        }
        if (twin) for (const t of p.tris) mask[t] = 1;
    }
    return mask;
}

// A piece is a card when it's flat: every corner within a few millimetres of
// the plane of its largest triangle. Its size is measured in that plane, so
// a card hung at an angle (a TV tilted down from the wall) counts the same
// as one flat on a wall. Upright only: a shadow falls on a wall, and a rug
// lying on a floor tile must never count.
function measureCard(pos, p, u) {
    p.card = false;
    p.big = 0;
    let best = -1, n = null;
    for (const t of p.tris) {
        const o = t * 9;
        const ax = pos[o + 3] - pos[o], ay = pos[o + 4] - pos[o + 1], az = pos[o + 5] - pos[o + 2];
        const bx = pos[o + 6] - pos[o], by = pos[o + 7] - pos[o + 1], bz = pos[o + 8] - pos[o + 2];
        const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
        const area = Math.hypot(cx, cy, cz);
        if (area > best) { best = area; n = [cx / area, cy / area, cz / area]; }
    }
    if (!n || !(best > 0)) return;
    // In-plane axes: across (horizontal) and up the card.
    let e1 = [n[2], 0, -n[0]];
    let l = Math.hypot(e1[0], e1[2]);
    if (l < 1e-6) return;                      // lying flat: a floor or ceiling piece
    e1 = [e1[0] / l, 0, e1[2] / l];
    const e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const t of p.tris) {
        for (let k = 0; k < 9; k += 3) {
            const o = t * 9 + k;
            const x = pos[o], y = pos[o + 1], z = pos[o + 2];
            const v = [x * e1[0] + y * e1[1] + z * e1[2], x * e2[0] + y * e2[1] + z * e2[2], x * n[0] + y * n[1] + z * n[2]];
            for (let a = 0; a < 3; a++) { if (v[a] < lo[a]) lo[a] = v[a]; if (v[a] > hi[a]) hi[a] = v[a]; }
        }
    }
    p.n = n;
    p.ext = [hi[0] - lo[0], hi[1] - lo[1]];
    const thick = hi[2] - lo[2];
    p.big = Math.max(p.ext[0], p.ext[1]);
    const small = Math.min(p.ext[0], p.ext[1]);
    // Rip quads can be warped a little (a TV is 8 mm off flat).
    p.card = Math.abs(n[1]) < 0.9 && thick <= Math.max(0.006 * u, 0.02 * p.big) && p.big <= 2.5 * u && small >= 0.02 * u;
}
