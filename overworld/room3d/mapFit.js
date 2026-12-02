// overworld/room3d/mapFit.js
//
// Put the player on the 2D floor map. Each door placed in a 3D hallway
// knows its room's pin on the map, which gives pairs (hallway x/z -> map
// x/y). From two or more pairs we fit the similarity transform (rotation,
// uniform scale, offset, and a mirror if the map is drawn flipped) that
// maps the hallway onto the map. Pure, unit-tested.

// pairs: [{ a: [x, z], b: [mx, my] }, ...]. Returns null with fewer than two
// distinct points, else { apply([x, z]) -> [mx, my], angle, mirror, scale, error }.
// angle: how much a direction in the hallway turns on the map (radians).
export function fitSimilarity(pairs) {
    const pts = (pairs || []).filter(p => p && p.a && p.b && p.a.every(Number.isFinite) && p.b.every(Number.isFinite));
    if (pts.length < 2) return null;
    const best = [false, true].map(mirror => fitOne(pts, mirror)).filter(Boolean)
        .sort((x, y) => x.error - y.error)[0];
    return best || null;
}

function fitOne(pts, mirror) {
    const A = pts.map(p => [p.a[0], mirror ? -p.a[1] : p.a[1]]);
    const B = pts.map(p => p.b);
    const n = pts.length;
    const ca = [0, 0], cb = [0, 0];
    for (let i = 0; i < n; i++) { ca[0] += A[i][0] / n; ca[1] += A[i][1] / n; cb[0] += B[i][0] / n; cb[1] += B[i][1] / n; }
    // Complex-number least squares: b = s * e^{i th} * a + t.
    let re = 0, im = 0, aa = 0;
    for (let i = 0; i < n; i++) {
        const ax = A[i][0] - ca[0], ay = A[i][1] - ca[1];
        const bx = B[i][0] - cb[0], by = B[i][1] - cb[1];
        re += ax * bx + ay * by;
        im += ax * by - ay * bx;
        aa += ax * ax + ay * ay;
    }
    if (aa < 1e-9) return null;
    const angle = Math.atan2(im, re);
    const scale = Math.hypot(re, im) / aa;
    const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
    const apply = ([x, z]) => {
        const ax = x - ca[0], ay = (mirror ? -z : z) - ca[1];
        return [cb[0] + c * ax - s * ay, cb[1] + s * ax + c * ay];
    };
    let error = 0;
    for (const p of pts) {
        const q = apply(p.a);
        error += Math.hypot(q[0] - p.b[0], q[1] - p.b[1]);
    }
    return { apply, angle, mirror, scale, error: error / n };
}

// The map heading (radians, 0 = up on the map, clockwise positive) for a
// player facing `yaw` in the hallway (yaw 0 looks down -Z).
export function mapHeading(fit, yaw) {
    if (!fit) return 0;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const p0 = fit.apply([0, 0]);
    const p1 = fit.apply([fx, fz]);
    // Screen y grows downward, so "up" is -y.
    return Math.atan2(p1[0] - p0[0], -(p1[1] - p0[1]));
}

// ── A map laid on the floor (the diorama's MAP alignment) ──────────────────
// mapFit = { x, z, rot, scale, mirror }: the map's centre sits at (x, z) in
// the model, turned `rot` (radians, as a block's yaw: three's rotation.y),
// `scale` model units per map point, `mirror` flipping the map left-right.
// Map points are the 480x272 space pins use; map y grows toward +z.
export const MAP_W = 480;
export const MAP_H = 272;

export function placedMapFit(mf, w = MAP_W, h = MAP_H) {
    if (!mf || !(mf.scale > 0)) return null;
    const c = Math.cos(mf.rot || 0), s = Math.sin(mf.rot || 0);
    const sx = mf.mirror ? -1 : 1;
    const apply = ([wx, wz]) => {
        const dx = wx - mf.x, dz = wz - mf.z;
        const lx = dx * c - dz * s, lz = dx * s + dz * c;
        return [sx * lx / mf.scale + w / 2, lz / mf.scale + h / 2];
    };
    const toWorld = ([mx, my]) => {
        const lx = sx * (mx - w / 2) * mf.scale, lz = (my - h / 2) * mf.scale;
        return [mf.x + lx * c + lz * s, mf.z - lx * s + lz * c];
    };
    return { apply, toWorld, placed: true };
}

// The placement that matches a door fit (fitSimilarity's world -> map), so
// "Guess from doors" can start the MAP alignment from it.
export function mapFitFromSimilarity(fit, w = MAP_W, h = MAP_H) {
    if (!fit) return null;
    // World -> map is affine: m = M w + t. Sample it, invert M.
    const o = fit.apply([0, 0]), ex = fit.apply([1, 0]), ez = fit.apply([0, 1]);
    const a = ex[0] - o[0], b = ez[0] - o[0], cc = ex[1] - o[1], d = ez[1] - o[1];
    const det = a * d - b * cc;
    if (!det) return null;
    // Map -> world: columns are where one map step along x / y goes.
    const ix = [d / det, -cc / det];      // d world / d map x
    const iy = [-b / det, a / det];       // d world / d map y
    const scale = Math.hypot(iy[0], iy[1]);
    const rot = Math.atan2(iy[0], iy[1]);
    const mirror = (ix[0] * Math.cos(rot) - ix[1] * Math.sin(rot)) < 0;
    // Where the map's centre is in the world.
    const mx = w / 2 - o[0], my = h / 2 - o[1];
    return { x: ix[0] * mx + iy[0] * my, z: ix[1] * mx + iy[1] * my, rot, scale, mirror };
}
