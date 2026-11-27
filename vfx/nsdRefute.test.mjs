import { shardTriangles } from "./nsdRefute.js";

function assert(cond, msg) {
    if (!cond) throw new Error(msg);
}

function seeded(seed = 1) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const area = ([a, b, c]) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;

// The refute's screen shatter: the triangles cover the screen exactly, with
// no gaps or overlaps, at the density the exit uses.
for (const [cols, rows, W, H] of [[14, 8, 1280, 720], [14, 8, 1920, 1080], [4, 2, 800, 600]]) {
    const tris = shardTriangles(cols, rows, W, H, 0.25, seeded(cols * rows));
    assert(tris.length === cols * rows * 2, "two triangles per cell");
    const total = tris.reduce((s, t) => s + area(t), 0);
    assert(Math.abs(total - W * H) < 1e-6 * W * H, `triangles tile ${W}x${H} (${total} vs ${W * H})`);
    for (const t of tris) {
        assert(area(t) > 0, "no degenerate shard");
        for (const [x, y] of t) assert(x >= 0 && x <= W && y >= 0 && y <= H, "inside the screen");
    }
}

console.log("nsdRefute tests passed");
