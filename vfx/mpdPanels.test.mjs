import {
    PANEL_COUNT, PANEL_LAYOUT, panelAt, panelAtNorm, panelPolygons, polygonArea, panelClipPath, panelTextFrame,
} from "./mpdPanels.js";

function assert(cond, msg) {
    if (!cond) throw new Error(msg);
}

function seeded(seed = 1) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function inPolygon(pts, x, y) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

const polys = panelPolygons();
assert(polys.length === PANEL_COUNT, "three panels");

// The polygons tile the screen exactly.
{
    const total = polys.reduce((s, p) => s + polygonArea(p), 0);
    assert(Math.abs(total - 1) < 1e-9, `areas sum to the screen (${total})`);
    for (const [i, p] of polys.entries()) {
        const a = polygonArea(p);
        assert(a > 0.2 && a < 0.45, `panel ${i} is a fair share (${a.toFixed(3)})`);
    }
}

// panelAtNorm agrees with the polygons everywhere (away from the borders).
{
    let checked = 0;
    for (let y = 0.005; y < 1; y += 0.01) {
        for (let x = 0.005; x < 1; x += 0.01) {
            const p = panelAtNorm(x, y);
            const owners = polys.map((poly, i) => (inPolygon(poly, x, y) ? i : -1)).filter((i) => i >= 0);
            if (owners.length !== 1) continue; // exactly on a border
            assert(owners[0] === p, `(${x.toFixed(3)}, ${y.toFixed(3)}) → ${p}, polygon says ${owners[0]}`);
            checked++;
        }
    }
    assert(checked > 9000, "grid covered");
}

// Corners and pixel space.
{
    assert(panelAt(0, 0, 1920, 1080) === 0, "top-left corner is panel 0");
    assert(panelAt(0, 1079, 1920, 1080) === 0, "bottom-left corner is panel 0");
    assert(panelAt(1919, 0, 1920, 1080) === 1, "top-right corner is panel 1");
    assert(panelAt(1919, 1079, 1920, 1080) === 2, "bottom-right corner is panel 2");
    assert(panelAt(0, 0, 0, 0) === 0, "zero-size screen does not throw");
}

// Every focus point and text centre sits inside its own panel.
{
    for (const [i, lay] of PANEL_LAYOUT.entries()) {
        assert(panelAtNorm(...lay.focus) === i, `panel ${i} focus inside`);
        assert(panelAtNorm(lay.text.cx, lay.text.cy) === i, `panel ${i} text inside`);
    }
    const rand = seeded(9);
    for (let n = 0; n < 300; n++) {
        for (let i = 0; i < PANEL_COUNT; i++) {
            const f = panelTextFrame(i, 1600, 900, rand);
            assert(panelAt(f.x, f.y, 1600, 900) === i, `text frame ${i} lands in its panel (${f.x}, ${f.y})`);
            assert(f.width > 100, "usable width");
        }
    }
}

// clip-path strings are well formed.
for (let i = 0; i < PANEL_COUNT; i++) {
    assert(/^polygon\((\d+\.\d{3}% \d+\.\d{3}%(, )?)+\)$/.test(panelClipPath(i)), `clip-path ${i}`);
}

console.log("mpdPanels tests passed");
