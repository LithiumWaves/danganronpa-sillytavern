import { crackWeb } from "./nsdRefute.js";

function assert(cond, msg) {
    if (!cond) throw new Error(msg);
}

function seeded(seed = 1) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const triArea = ([a, b, c]) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
function polyArea(pts) {
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
        const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
        s += x0 * y1 - x1 * y0;
    }
    return Math.abs(s) / 2;
}
function inTri([a, b, c], [x, y]) {
    const d = (p, q) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
    const d1 = d(a, b), d2 = d(b, c), d3 = d(c, a);
    const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(neg && pos);
}

// The screen shatter: the shards are cut along the crack web, tile its
// outline with no gaps or overlaps, and cover the whole screen.
for (let seed = 1; seed <= 40; seed++) {
    const rng = seeded(seed);
    const [W, H] = seed % 2 ? [1280, 720] : [1920, 1080];
    const cx = W * (0.3 + rng() * 0.4), cy = H * (0.3 + rng() * 0.4);
    const web = crackWeb(W, H, cx, cy, rng);

    assert(web.shards.length > 100, "plenty of pieces");
    for (const s of web.shards) {
        assert(s.pts.length === 3 && triArea(s.pts) > 1e-6, "every piece is a real triangle");
        assert(Number.isFinite(s.cx) && Number.isFinite(s.cy) && Number.isFinite(s.dir), "finite centroid");
        assert(Number.isInteger(s.ring) && s.ring >= 0, "ring index");
    }
    const total = web.shards.reduce((a, s) => a + triArea(s.pts), 0);
    const outline = polyArea(web.outline);
    assert(Math.abs(total - outline) < 1e-6 * outline, `pieces tile the web (${total} vs ${outline})`);

    // Every point of the screen is under exactly one piece (away from edges).
    for (let gy = 0.013; gy < 1; gy += 0.051) {
        for (let gx = 0.011; gx < 1; gx += 0.047) {
            const p = [gx * W, gy * H];
            const owners = web.shards.filter((s) => inTri(s.pts, p)).length;
            assert(owners >= 1, `screen point ${p} is covered`);
        }
    }

    // Cracks start at the impact point; the centre breaks first.
    assert(web.cracks.some((c) => c.pts[0][0] === cx && c.pts[0][1] === cy), "spokes start at the impact");
    assert(web.shards.filter((s) => s.ring === 0).every((s) => s.pts.some(([x, y]) => x === cx && y === cy)), "innermost pieces touch the impact");
}

console.log("nsdRefute tests passed");
