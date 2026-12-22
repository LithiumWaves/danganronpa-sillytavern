import {
    PANEL_COUNT, PANEL_LAYOUT, panelAt, panelAtNorm, panelPolygons, polygonArea, panelClipPath, panelTextFrame,
    pickPanelSpeaker, createStatementCursor,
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

// Nobody is ever on two panels at once. Three panels run on their own clocks
// (random line lengths and gaps), drawing from one pool, as the debate does.
function simulate({ pool, standIns, dead = [], seed, steps = 4000 }) {
    const rand = seeded(seed);
    const usable = (n) => !!n && n !== "Player" && !dead.includes(n);
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const cursor = createStatementCursor(pool);
    const onScreen = [null, null, null];
    const busyUntil = [0, 650, 1300];
    const counts = new Map();
    let waits = 0;
    for (let t = 0, n = 0; n < steps; t += 50) {
        for (let p = 0; p < 3; p++) {
            if (t < busyUntil[p]) continue;
            const picked = cursor.take((item) => pickPanelSpeaker(item, p, { onScreen, usable, same, standIns, rand }));
            if (!picked) { waits++; busyUntil[p] = t + 250; continue; }
            onScreen[p] = picked.speaker || null;
            const names = onScreen.filter(Boolean).map((x) => x.toLowerCase());
            assert(new Set(names).size === names.length, `two panels show the same speaker: ${JSON.stringify(onScreen)}`);
            if (picked.speaker) assert(usable(picked.speaker), `unusable speaker shown: ${picked.speaker}`);
            counts.set(picked.item.id, (counts.get(picked.item.id) || 0) + 1);
            busyUntil[p] = t + 1800 + Math.floor(rand() * 6500);
            n++;
        }
    }
    return { counts, waits, loops: cursor.loops };
}
{
    // Plenty of speakers.
    const pool = Array.from({ length: 24 }, (_, i) => ({ id: i, speaker: ["Kaito", "Maki", "Kokichi", "Kirumi", "Himiko", "Tenko", "Angie", "Korekiyo"][i % 8] }));
    const r = simulate({ pool, standIns: ["Kaito", "Maki", "Kokichi", "Kirumi"], seed: 3 });
    // Every statement keeps playing (none starve).
    for (const item of pool) assert((r.counts.get(item.id) || 0) > 10, `statement ${item.id} keeps playing`);
}
{
    // One speaker owns most lines; others rarely speak; KAITO vs Kaito casing.
    const pool = [
        ...Array.from({ length: 9 }, (_, i) => ({ id: i, speaker: i % 2 ? "Kaito" : "KAITO" })),
        { id: 9, speaker: "Maki" }, { id: 10, speaker: "Kokichi" },
    ];
    const r = simulate({ pool, standIns: ["Kaito", "Maki", "Kokichi"], seed: 5 });
    for (const item of pool) assert((r.counts.get(item.id) || 0) > 5, `statement ${item.id} keeps playing (${r.counts.get(item.id)})`);
}
{
    // Blank, dead and player speakers borrow classmates who aren't on screen.
    const pool = [
        { id: 0, speaker: "" }, { id: 1, speaker: "" }, { id: 2, speaker: "Rantaro" },
        { id: 3, speaker: "Player" }, { id: 4, speaker: "Maki" }, { id: 5, speaker: "" },
    ];
    simulate({ pool, standIns: ["Kaito", "Maki", "Kokichi", "Rantaro", "Player"], dead: ["Rantaro"], seed: 7 });
}
{
    // Only two usable people for three panels: one panel waits instead of doubling up.
    const pool = Array.from({ length: 6 }, (_, i) => ({ id: i, speaker: i % 2 ? "Kaito" : "" }));
    const r = simulate({ pool, standIns: ["Kaito", "Maki"], seed: 9 });
    assert(r.waits > 0, "a panel waits when there's nobody free");
}
{
    // Nobody usable at all: lines still play, with no speaker.
    const pool = [{ id: 0, speaker: "" }, { id: 1, speaker: "" }];
    const cursor = createStatementCursor(pool);
    const picked = cursor.take((item) => pickPanelSpeaker(item, 0, { onScreen: [null, null, null], usable: () => false, same: () => false, standIns: [] }));
    assert(picked && picked.speaker === "", "plays without a speaker");
    assert(createStatementCursor([]).take(() => "x") === null, "empty pool");
}

console.log("mpdPanels tests passed");
