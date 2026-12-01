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
