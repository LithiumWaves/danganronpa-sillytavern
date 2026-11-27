// vfx/mpdPanels.js
//
// Split-screen geometry for the Mass Panic Debate (after DRV3): three panels
// cut by two dark-red slashes. All coordinates are normalised to the screen
// (x right, y down, 0..1), so the same numbers drive the CSS clip-paths, the
// cursor hit test and the 3D composite shader.
//
//   ┌────────╱───────────────┐
//   │       ╱                │
//   │  0   ╱       1         │
//   │     ╱  ____----‾‾‾‾╲   │   0 left, full height
//   │    ╱‾‾                 │   1 top right
//   │   ╱        2           │   2 bottom wedge
//   └──╱─────────────────────┘
//
// Slash 1 splits panel 0 from the rest; slash 2 splits 1 from 2 (only to the
// right of slash 1).

export const PANEL_COUNT = 3;

export const PANEL_LINES = Object.freeze({
    // [x0, y0, x1, y1]
    slash1: Object.freeze([0.5, 0, 0.22, 1]),
    slash2: Object.freeze([0.42, 0.4, 1, 0.92]),
});

// Signed side of point (x, y) relative to the directed line a→b. With the
// lines above: slash1 > 0 is left of it, slash2 < 0 is above it.
export function lineSide([x0, y0, x1, y1], x, y) {
    return (x1 - x0) * (y - y0) - (y1 - y0) * (x - x0);
}

// Which panel normalised point (u, v) falls in.
export function panelAtNorm(u, v, lines = PANEL_LINES) {
    if (lineSide(lines.slash1, u, v) > 0) return 0;
    return lineSide(lines.slash2, u, v) < 0 ? 1 : 2;
}

// Which panel viewport pixel (x, y) falls in, for a w×h screen.
export function panelAt(x, y, w, h, lines = PANEL_LINES) {
    return panelAtNorm(x / Math.max(1, w), y / Math.max(1, h), lines);
}

function intersect([ax, ay, bx, by], [cx, cy, dx, dy]) {
    const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
    if (Math.abs(d) < 1e-9) return null;
    const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
    return [ax + (bx - ax) * t, ay + (by - ay) * t];
}

// y of `line` at x (non-vertical lines only).
function yAt([x0, y0, x1, y1], x) {
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}

// Each panel's outline as normalised [x, y] points (clockwise).
export function panelPolygons(lines = PANEL_LINES) {
    const [ax, ay, bx, by] = lines.slash1;
    const meet = intersect(lines.slash1, lines.slash2);
    const rightY = Math.max(0, Math.min(1, yAt(lines.slash2, 1)));
    return [
        [[0, 0], [ax, ay], [bx, by], [0, 1]],
        [[ax, ay], [1, 0], [1, rightY], meet],
        [meet, [1, rightY], [1, 1], [bx, by]],
    ];
}

export function polygonArea(points) {
    let a = 0;
    for (let i = 0; i < points.length; i++) {
        const [x0, y0] = points[i];
        const [x1, y1] = points[(i + 1) % points.length];
        a += x0 * y1 - x1 * y0;
    }
    return Math.abs(a) / 2;
}

// CSS clip-path for a panel, in percentages.
export function panelClipPath(i, lines = PANEL_LINES) {
    const pts = panelPolygons(lines)[i] || [];
    return `polygon(${pts.map(([x, y]) => `${(x * 100).toFixed(3)}% ${(y * 100).toFixed(3)}%`).join(', ')})`;
}

// Per panel:
//   focus   where the speaker's chest sits (the 3D camera is offset so its
//           subject lands here; 2D sprites are centred here)
//   scale   how big the speaker reads in this panel (1 = full-screen shot)
//   text    where statements settle: centre, width (fraction of screen
//           width) and the rotations a line may take there. Vertical
//           entries (|rot| > 45) run up the panel's edge.
export const PANEL_LAYOUT = Object.freeze([
    {
        focus: [0.2, 0.52],
        scale: 1,
        text: { cx: 0.21, cy: 0.34, width: 0.3, rots: [-9, -4, 6, -72] },
    },
    {
        focus: [0.72, 0.4],
        scale: 0.82,
        text: { cx: 0.74, cy: 0.2, width: 0.38, rots: [-6, -2, 5] },
    },
    {
        focus: [0.66, 0.84],
        scale: 0.7,
        text: { cx: 0.6, cy: 0.87, width: 0.4, rots: [-4, 3, 8] },
    },
]);

// Placement for one statement in panel `i` on a w×h screen.
// Returns { x, y, rot, width } in pixels / degrees (x, y = block centre).
export function panelTextFrame(i, w, h, rand = Math.random) {
    const t = PANEL_LAYOUT[i]?.text || PANEL_LAYOUT[0].text;
    const rot = t.rots[Math.floor(rand() * t.rots.length)] + (rand() * 4 - 2);
    const vertical = Math.abs(rot) > 45;
    // A vertical line runs up the left of panel 0, along its slash.
    const cx = vertical ? 0.08 : t.cx;
    const cy = vertical ? 0.55 : t.cy;
    return {
        x: Math.round(cx * w + (rand() * 2 - 1) * w * 0.015),
        y: Math.round(cy * h + (rand() * 2 - 1) * h * 0.03),
        rot,
        vertical,
        width: Math.round(vertical ? h * 0.62 : t.width * w),
    };
}

// ── Who stands in which panel ──────────────────────────────────────────────
// The panels draw from one pool of statements independently, and nobody may
// be on two panels at once.

// Who says `item` in panel `panel`.
//   onScreen   the speaker currently held by each panel (index = panel)
//   usable(n)  alive, not the player, present...
//   same(a, b) name comparison
//   standIns   everyone who could voice a line with no usable speaker
// Returns the speaker, null to wait (the line's own speaker is on another
// panel, or every stand-in is), or '' when there's nobody at all.
export function pickPanelSpeaker(item, panel, { onScreen, usable, same, standIns = [], rand = Math.random }) {
    const onOther = (n) => onScreen.some((x, i) => i !== panel && x && same(x, n));
    const own = String(item?.speaker || "").trim();
    if (usable(own)) return onOther(own) ? null : own;
    const free = standIns.filter((n) => usable(n) && !onOther(n));
    if (free.length) return free[Math.floor(rand() * free.length)];
    return standIns.some(usable) ? null : "";
}

// Shared cursor through the pool. take(pick) returns the next statement that
// pick(item) can place ({ item, speaker }), swapping it forward so every
// statement still plays once per loop, or null when none can go up yet.
export function createStatementCursor(pool) {
    let order = pool.slice();
    let cursor = 0;
    let loops = 0;
    return {
        take(pick) {
            if (!order.length) return null;
            if (cursor >= order.length) { order = pool.slice(); cursor = 0; loops++; }
            for (let j = cursor; j < order.length; j++) {
                const speaker = pick(order[j]);
                if (speaker === null) continue;
                [order[cursor], order[j]] = [order[j], order[cursor]];
                return { item: order[cursor++], speaker };
            }
            return null;
        },
        get loops() { return loops; },
    };
}
