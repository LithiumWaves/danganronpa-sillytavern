// Psyche Taxi's 3D scene, on the vendored Three.js. vfx/psycheTaxi.js drives
// it each frame with the run's state; vfx/psycheTaxiCore.js has the road.
//
// The look follows V3 footage, but everything is drawn from scratch here
// (no game assets, an original car and generic figures):
// - a chase camera low and close behind a yellow convertible on a narrow
//   raised highway, the horizon a little above the middle of the screen;
// - question 1: a neon city at night (wireframe towers full of lit windows,
//   pink glass blocks, tall street lamps over the road, a moon, a bright blue
//   platform either side); question 2: a desert at noon (a magenta-to-blue
//   sky, a white sun, banded orange sand, mesas, dead trees, billboards);
//   question 3: a synthwave sunset (a pink sky, mint clouds, palm rows, green
//   and yellow road edges); a 4th: the city in teal;
// - the answer zone: night, a big orange sun, magenta slabs, light streaks;
// - see-through iridescent letter cubes, ghostly purple traffic, green
//   NEXT QUESTION gantries.
//
// The scenery is unlit (MeshBasicMaterial); the car is lit (Phong) so it
// reads as glossy paint. Everything goes through a small post pass: bloom
// (two blur levels), a radial speed blur that spares the car, a vignette.

import { loadThree } from "./threeLoader.js";
import { roadPos, roadAt, mulberry32 } from "./psycheTaxiCore.js";

const CHUNK = 160;          // road units per mesh chunk
const AHEAD = 1100, BEHIND = 60;
const SEG = 4;              // ribbon segment length
const SKY_DIST = 1700, SKY_W = 5600, SKY_H = 2800, SKY_HORIZON = 0.62;

// ── Palettes ───────────────────────────────────────────────────────────

export const BIOMES = {
    city: {
        sky: [[0, "#03061a"], [0.35, "#0a1440"], [0.55, "#1a2470"], [0.62, "#2a3a9a"]],
        horizon: 0x1a2a78, ground: 0x0a1a66,
        bloom: 0.75, light: 0x9fc8ff, rim: 0x3fe8ff, hemiSky: 0x6a80ff, hemiGround: 0x1a1040,
    },
    desert: {
        sky: [[0, "#c018f0"], [0.22, "#9a3cf4"], [0.42, "#4a8cff"], [0.56, "#9fd8ff"], [0.62, "#eaf6ff"]],
        horizon: 0xf6d6a0, ground: 0xf0a020,
        bloom: 0.3, light: 0xfff4e0, rim: 0xffd080, hemiSky: 0xbfd8ff, hemiGround: 0xc87020,
    },
    sunset: {
        sky: [[0, "#ff3a6a"], [0.3, "#ff5a78"], [0.5, "#ff8a8a"], [0.62, "#ffc0a8"]],
        horizon: 0xe26aa8, ground: 0xff4a90,
        bloom: 0.45, light: 0xffe0e8, rim: 0xff6ad8, hemiSky: 0xff9ac0, hemiGround: 0x601040,
    },
    answer: {
        sky: [[0, "#080a22"], [0.35, "#1a1440"], [0.52, "#3a1846"], [0.62, "#7a2a40"]],
        horizon: 0x3a0e3a, ground: 0x12041a,
        bloom: 0.9, light: 0xffc8a0, rim: 0xff3ad8, hemiSky: 0xff8ad0, hemiGround: 0x300830,
    },
    cityTeal: {
        sky: [[0, "#020c12"], [0.35, "#06202c"], [0.55, "#0e4a5a"], [0.62, "#1a7080"]],
        horizon: 0x0e4a58, ground: 0x063040,
        bloom: 0.75, light: 0xa8fff0, rim: 0x5affe0, hemiSky: 0x60ffe0, hemiGround: 0x062030,
    },
};
export const QUESTION_BIOMES = ["city", "desert", "sunset", "cityTeal"];

// Road surface and edge colours per scene.
const ROADS = {
    city:     { base: "#140f36", mid: "#1e1850", dash: "rgba(90,170,255,0.55)", edge: "#56f0ff", edge2: "#56f0ff", lines: null },
    cityTeal: { base: "#0a1a24", mid: "#0f2a36", dash: "rgba(90,255,220,0.5)",  edge: "#6affe0", edge2: "#6affe0", lines: null },
    desert:   { base: "#26262c", mid: "#34343c", dash: "#ffd23a", edge: null, edge2: null, lines: "#f4f4f0" },
    sunset:   { base: "#26103a", mid: "#341650", dash: "#ffd23a", edge: "#ffd23a", edge2: "#5dff8a", lines: null },
    answer:   { base: "#160a26", mid: "#22103a", dash: "rgba(255,170,240,0.7)", edge: "#ff4ae6", edge2: "#ff4ae6", lines: null },
};

// ── Canvas textures ────────────────────────────────────────────────────

function canvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
}

function glowDot(g, x, y, r, inner, outer) {
    const gg = g.createRadialGradient(x, y, 0, x, y, r);
    gg.addColorStop(0, inner); gg.addColorStop(1, outer);
    g.fillStyle = gg;
    g.fillRect(x - r, y - r, r * 2, r * 2);
}

// A soft cloud: overlapping blobs, lit from above.
function cloud(g, x, y, w, h, top, bottom, rand) {
    g.save();
    g.filter = `blur(${Math.round(h * 0.07)}px)`;
    const n = 9 + Math.floor(rand() * 7);
    for (let i = 0; i < n; i++) {
        const cx = x + (rand() - 0.5) * w, cy = y + (rand() - 0.5) * h * 0.5, r = h * (0.35 + rand() * 0.45);
        const gg = g.createRadialGradient(cx, cy - r * 0.4, r * 0.1, cx, cy, r * 1.5);
        gg.addColorStop(0, top); gg.addColorStop(0.6, bottom); gg.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gg;
        g.beginPath(); g.ellipse(cx, cy, r * 1.5, r, 0, 0, Math.PI * 2); g.fill();
    }
    g.restore();
}

// The sky with its far scenery. The horizon is at SKY_HORIZON of the height.
function skyCanvas(name) {
    const B = BIOMES[name];
    const W = 2048, H = 1024, HZ = Math.round(H * SKY_HORIZON);
    const c = canvas(W, H), g = c.getContext("2d");
    const grd = g.createLinearGradient(0, 0, 0, HZ);
    for (const [t, col] of B.sky) grd.addColorStop(Math.min(1, t / SKY_HORIZON), col);
    g.fillStyle = grd;
    g.fillRect(0, 0, W, HZ);
    g.fillStyle = "#" + B.horizon.toString(16).padStart(6, "0");
    g.fillRect(0, HZ, W, H - HZ);
    const rand = mulberry32(name.length * 31 + 7);
    if (name === "city" || name === "cityTeal") {
        const teal = name === "cityTeal";
        glowDot(g, W * 0.5, H * 0.16, 150, "rgba(220,235,255,0.55)", "rgba(120,160,255,0)");
        g.fillStyle = "#f6f8ff";
        g.beginPath(); g.arc(W * 0.5, H * 0.16, 40, 0, Math.PI * 2); g.fill();
        glowDot(g, W * 0.1, HZ - 60, 520, teal ? "rgba(40,200,200,0.4)" : "rgba(220,40,190,0.42)", "rgba(0,0,0,0)");
        glowDot(g, W * 0.92, HZ - 40, 380, teal ? "rgba(40,160,220,0.3)" : "rgba(120,60,255,0.3)", "rgba(0,0,0,0)");
        // A far skyline of lit grids.
        for (let x = 0; x < W; x += 10 + rand() * 26) {
            const h = 30 + rand() * 170, w = 16 + rand() * 40;
            g.fillStyle = teal ? "rgba(20,120,140,0.55)" : "rgba(30,70,200,0.55)";
            g.fillRect(x, HZ - h, w, h);
            g.fillStyle = teal ? "rgba(180,255,240,0.65)" : "rgba(200,230,255,0.65)";
            for (let y = HZ - h + 5; y < HZ - 4; y += 9) for (let xx = x + 3; xx < x + w - 3; xx += 7) if (rand() < 0.45) g.fillRect(xx, y, 3, 3);
        }
    } else if (name === "desert") {
        glowDot(g, W * 0.5, H * 0.2, 360, "rgba(255,255,255,0.95)", "rgba(255,255,255,0)");
        glowDot(g, W * 0.5, H * 0.2, 90, "rgba(255,255,255,1)", "rgba(255,255,240,0.6)");
        // Low, smooth mountains.
        const ridge = (col, base, amp, f, ph) => {
            g.fillStyle = col;
            g.beginPath(); g.moveTo(0, HZ + 2);
            for (let x = 0; x <= W; x += 8) g.lineTo(x, HZ - base - amp * (0.5 + 0.5 * Math.sin(x / f + ph)) * (0.6 + 0.4 * Math.sin(x / (f * 2.7) + ph * 2)));
            g.lineTo(W, HZ + 2); g.closePath(); g.fill();
        };
        ridge("#e0a070", 18, 46, 160, 1.3);
        ridge("#c8743a", 6, 34, 110, 0.4);
        const sand = g.createLinearGradient(0, HZ - 10, 0, HZ);
        sand.addColorStop(0, "rgba(255,210,140,0)"); sand.addColorStop(1, "rgba(255,210,140,0.6)");
        g.fillStyle = sand; g.fillRect(0, HZ - 10, W, 10);
    } else if (name === "sunset") {
        glowDot(g, W * 0.5, HZ - 60, 700, "rgba(255,240,200,0.55)", "rgba(255,160,160,0)");
        // Mint clouds, painterly, in banks.
        for (let i = 0; i < 18; i++) {
            const x = rand() * W, y = HZ - 170 - rand() * 280, w = 220 + rand() * 320;
            cloud(g, x, y, w, 36 + rand() * 36, "rgba(225,255,232,0.95)", "rgba(140,240,190,0.6)", rand);
        }
        // A pale lavender skyline.
        for (let x = 0; x < W; x += 5 + rand() * 12) {
            const h = 8 + rand() * 60 * (Math.abs(x - W / 2) < 300 ? 1.6 : 1);
            g.fillStyle = "rgba(190,120,230,0.85)";
            g.fillRect(x, HZ - h, 4 + rand() * 10, h);
        }
        const haze = g.createLinearGradient(0, HZ - 50, 0, HZ);
        haze.addColorStop(0, "rgba(230,120,200,0)"); haze.addColorStop(1, "rgba(230,120,200,0.9)");
        g.fillStyle = haze; g.fillRect(0, HZ - 50, W, 50);
    } else if (name === "answer") {
        glowDot(g, W * 0.5, HZ - 110, 520, "rgba(255,120,50,0.7)", "rgba(255,60,40,0)");
        const sun = g.createLinearGradient(0, HZ - 250, 0, HZ);
        sun.addColorStop(0, "#ffb050"); sun.addColorStop(1, "#ff4a2a");
        g.fillStyle = sun;
        g.beginPath(); g.arc(W * 0.5, HZ - 110, 140, 0, Math.PI * 2); g.fill();
        // Hazy lamps hanging in the dark.
        for (let i = 0; i < 16; i++) glowDot(g, rand() * W, H * (0.1 + rand() * 0.3), 30 + rand() * 40, "rgba(255,190,110,0.55)", "rgba(255,190,110,0)");
        for (let x = 0; x < W; x += 8 + rand() * 16) {
            const h = 10 + rand() * 90;
            g.fillStyle = "rgba(40,14,50,0.95)";
            g.fillRect(x, HZ - h, 6 + rand() * 14, h);
        }
        const haze = g.createLinearGradient(0, HZ - 60, 0, HZ);
        haze.addColorStop(0, "rgba(255,60,200,0)"); haze.addColorStop(1, "rgba(255,60,200,0.65)");
        g.fillStyle = haze; g.fillRect(0, HZ - 60, W, 60);
    }
    return c;
}

// The road surface, tiled along s: darker at the edges, lane dashes down the
// middle, and (desert) white edge lines painted on.
function roadCanvas(name) {
    const R = ROADS[name];
    const c = canvas(256, 512), g = c.getContext("2d");
    const grd = g.createLinearGradient(0, 0, 256, 0);
    grd.addColorStop(0, R.base); grd.addColorStop(0.5, R.mid); grd.addColorStop(1, R.base);
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 512);
    const rand = mulberry32(name.length);
    for (let i = 0; i < 1400; i++) {
        g.fillStyle = `rgba(255,255,255,${rand() * 0.035})`;
        g.fillRect(rand() * 256, rand() * 512, 1 + rand() * 2, 1 + rand() * 2);
    }
    if (R.lines) {
        g.fillStyle = R.lines;
        g.fillRect(8, 0, 6, 512); g.fillRect(242, 0, 6, 512);
    }
    g.fillStyle = R.dash;
    g.fillRect(124, 0, 8, 230);
    return c;
}

// A soft glowing line across u (for the road edges).
function edgeGlowCanvas() {
    const c = canvas(64, 4), g = c.getContext("2d");
    const grd = g.createLinearGradient(0, 0, 64, 0);
    grd.addColorStop(0, "rgba(255,255,255,0)");
    grd.addColorStop(0.42, "rgba(255,255,255,0.5)");
    grd.addColorStop(0.5, "rgba(255,255,255,1)");
    grd.addColorStop(0.58, "rgba(255,255,255,0.5)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 4);
    return c;
}

// The ground either side of the road, tiled along s.
function terrainCanvas(name) {
    const c = canvas(128, 512), g = c.getContext("2d");
    const rand = mulberry32(name.length * 7 + 3);
    const band = (y0, h, col) => { g.fillStyle = col; g.fillRect(0, y0, 128, h); };
    if (name === "city" || name === "cityTeal") {
        const teal = name === "cityTeal";
        g.fillStyle = teal ? "#1aa8c0" : "#2462ff";
        g.fillRect(0, 0, 128, 512);
        // Dark seams across, and a thin bright lip at each.
        for (let y = 0; y < 512; y += 128) { band(y + 96, 30, "#03061a"); band(y + 94, 2, teal ? "#9affff" : "#9fd0ff"); }
    } else if (name === "desert") {
        const cols = ["#f8b828", "#f39a18", "#fcc840", "#ee8a12", "#f6aa20", "#ffd250"];
        let y = 0;
        while (y < 512) { const h = 18 + rand() * 60; band(y, h, cols[Math.floor(rand() * cols.length)]); y += h; }
        for (let i = 0; i < 40; i++) { g.fillStyle = "rgba(160,70,10,0.25)"; g.fillRect(rand() * 128, rand() * 512, 6 + rand() * 20, 3); }
    } else if (name === "sunset") {
        const cols = ["#ff4a90", "#ff5a9a", "#f2387e", "#ff6aa6", "#e8307a"];
        let y = 0;
        while (y < 512) { const h = 24 + rand() * 70; band(y, h, cols[Math.floor(rand() * cols.length)]); y += h; }
    } else if (name === "answer") {
        band(0, 512, "#0c0414");
        for (let y = 0; y < 512; y += 128) {
            const grd = g.createLinearGradient(0, y + 8, 0, y + 90);
            grd.addColorStop(0, "#ff7af0"); grd.addColorStop(0.2, "#ff22d6"); grd.addColorStop(1, "#c010b0");
            g.fillStyle = grd; g.fillRect(0, y + 8, 128, 82);
        }
    }
    return c;
}

// City tower faces: a wire grid, most cells holding a lit window.
function towerCanvas(kind) {
    const c = canvas(128, 128), g = c.getContext("2d");
    const rand = mulberry32(kind.length * 13 + 1);
    const pink = kind === "pink", teal = kind === "teal";
    const line = pink ? "rgba(255,140,230,0.95)" : teal ? "rgba(120,255,230,0.95)" : "rgba(110,220,255,0.95)";
    g.fillStyle = pink ? "rgba(255,60,200,0.22)" : teal ? "rgba(20,160,150,0.12)" : "rgba(20,70,200,0.12)";
    g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        if (pink) continue;
        if (rand() < 0.62) {
            const k = 0.6 + rand() * 0.4;
            g.fillStyle = teal ? `rgba(210,255,245,${k})` : `rgba(225,240,255,${k})`;
            g.fillRect(x * 32 + 9, y * 32 + 9, 14, 14);
        }
    }
    g.strokeStyle = line;
    g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
        g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, 128); g.stroke();
        g.beginPath(); g.moveTo(0, i * 32); g.lineTo(128, i * 32); g.stroke();
    }
    return c;
}

function billboardCanvas(seed) {
    const c = canvas(256, 128), g = c.getContext("2d");
    const rand = mulberry32(seed);
    const grd = g.createLinearGradient(0, 0, 256, 128);
    grd.addColorStop(0, "#3a1060"); grd.addColorStop(0.5, `hsl(${300 + rand() * 40},85%,60%)`); grd.addColorStop(1, "#200840");
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 128);
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 18; i++) {
        g.strokeStyle = `rgba(255,${150 + rand() * 100 | 0},255,0.3)`;
        g.lineWidth = 2 + rand() * 10;
        g.beginPath(); g.moveTo(rand() * 256, rand() * 128); g.lineTo(rand() * 256, rand() * 128); g.stroke();
    }
    g.globalCompositeOperation = "source-over";
    g.strokeStyle = "#16121e"; g.lineWidth = 10; g.strokeRect(0, 0, 256, 128);
    return c;
}

// A green highway sign, white serif capitals.
function signCanvas(text, w = 256) {
    const c = canvas(w, 96), g = c.getContext("2d");
    const grd = g.createLinearGradient(0, 0, 0, 96);
    grd.addColorStop(0, "#2a8a4c"); grd.addColorStop(1, "#16603a");
    g.fillStyle = grd;
    g.fillRect(0, 0, w, 96);
    g.strokeStyle = "#f0fff2"; g.lineWidth = 4;
    g.strokeRect(7, 7, w - 14, 82);
    g.fillStyle = "#f6fff6";
    g.font = `600 ${text.length > 3 ? 46 : 62}px "Times New Roman", Georgia, serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, w / 2, 53);
    return c;
}

// The figures you drive into: generic people drawn here, never the cast's
// sprites. Four different ones (hair, outfit, accent colour) so the answers
// can be told apart; each glows in its accent colour and waves one arm.
const FIGURES = [
    { glow: "#ff6ad8", skin: "#ffe3f4", cloth: "#ff9ae0", hair: "long" },       // long hair, a dress
    { glow: "#5af0ff", skin: "#e4fbff", cloth: "#8ef0ff", hair: "tails" },      // twin tails, a skirt
    { glow: "#ffe83a", skin: "#fff6cc", cloth: "#ffe47a", hair: "bob" },        // a bob, jacket and trousers
    { glow: "#b48aff", skin: "#efe4ff", cloth: "#c8a8ff", hair: "pony" },       // a ponytail, a long coat
];
function figureCanvas(k = 0) {
    const F = FIGURES[k % FIGURES.length];
    const W = 280, H = 552, cx = 130;
    const c = canvas(W, H), g = c.getContext("2d");
    g.shadowColor = F.glow;
    g.shadowBlur = 22;
    g.lineJoin = g.lineCap = "round";
    const fill = (col) => { g.fillStyle = col; g.fill(); };
    // Hair behind the head.
    g.fillStyle = F.glow;
    if (F.hair === "long") { g.beginPath(); g.moveTo(cx - 46, 92); g.quadraticCurveTo(cx - 52, 24, cx, 22); g.quadraticCurveTo(cx + 52, 24, cx + 46, 92); g.lineTo(cx + 56, 200); g.lineTo(cx - 56, 200); g.closePath(); g.fill(); }
    if (F.hair === "tails") { for (const d of [-1, 1]) { g.beginPath(); g.ellipse(cx + d * 58, 120, 15, 62, d * 0.18, 0, Math.PI * 2); g.fill(); } }
    if (F.hair === "pony") { g.beginPath(); g.ellipse(cx + 54, 110, 15, 66, -0.35, 0, Math.PI * 2); g.fill(); }
    // Body.
    g.beginPath();
    if (F.hair === "long") { g.moveTo(cx - 36, 150); g.lineTo(cx + 36, 150); g.lineTo(cx + 74, 360); g.lineTo(cx - 74, 360); g.closePath(); }       // A-line dress
    else if (F.hair === "tails") { g.moveTo(cx - 34, 150); g.lineTo(cx + 34, 150); g.lineTo(cx + 40, 270); g.lineTo(cx + 78, 330); g.lineTo(cx - 78, 330); g.lineTo(cx - 40, 270); g.closePath(); }   // blouse and flared skirt
    else if (F.hair === "bob") { g.moveTo(cx - 40, 150); g.lineTo(cx + 40, 150); g.lineTo(cx + 36, 290); g.lineTo(cx - 36, 290); g.closePath(); }      // jacket
    else { g.moveTo(cx - 36, 150); g.lineTo(cx + 36, 150); g.lineTo(cx + 52, 430); g.lineTo(cx - 52, 430); g.closePath(); }                             // long coat
    fill(F.cloth);
    // Legs (not under the dress or the coat).
    g.strokeStyle = F.skin; g.lineWidth = 17;
    const legTop = F.hair === "long" ? 360 : F.hair === "tails" ? 330 : F.hair === "bob" ? 290 : 430;
    for (const d of [-1, 1]) { g.beginPath(); g.moveTo(cx + d * 20, legTop); g.lineTo(cx + d * 22, 520); g.stroke(); }
    // The arm at the side and one waving up.
    g.strokeStyle = F.skin; g.lineWidth = 15;
    g.beginPath(); g.moveTo(cx - 34, 168); g.lineTo(cx - 54, 290); g.stroke();
    g.beginPath(); g.moveTo(cx + 34, 168); g.lineTo(cx + 78, 118); g.lineTo(cx + 84, 52); g.stroke();
    g.beginPath(); g.arc(cx + 84, 44, 11, 0, Math.PI * 2); fill(F.skin);
    // Head and face-less details.
    g.beginPath(); g.arc(cx, 98, 40, 0, Math.PI * 2); fill(F.skin);
    g.fillStyle = F.glow;
    if (F.hair === "long" || F.hair === "pony") { g.beginPath(); g.arc(cx, 90, 42, Math.PI * 1.05, Math.PI * 1.95); g.lineTo(cx + 34, 84); g.quadraticCurveTo(cx, 60, cx - 34, 84); g.closePath(); g.fill(); }
    if (F.hair === "tails") { g.beginPath(); g.arc(cx, 90, 42, Math.PI, Math.PI * 2); g.closePath(); g.fill(); }
    if (F.hair === "bob") { g.beginPath(); g.moveTo(cx - 44, 130); g.lineTo(cx - 44, 80); g.quadraticCurveTo(cx, 36, cx + 44, 80); g.lineTo(cx + 44, 130); g.lineTo(cx + 30, 112); g.lineTo(cx - 30, 112); g.closePath(); g.fill(); }
    return c;
}

function radialCanvas(inner, outer, size = 64) {
    const c = canvas(size, size), g = c.getContext("2d");
    glowDot(g, size / 2, size / 2, size / 2, inner, outer);
    return c;
}

function sparkCanvas() {
    const c = radialCanvas("rgba(255,255,255,1)", "rgba(255,255,255,0)");
    const g = c.getContext("2d");
    g.fillStyle = "rgba(255,255,255,0.9)";
    g.fillRect(31, 0, 2, 64); g.fillRect(0, 31, 64, 2);
    return c;
}

// A long light trail: bright core fading out along its length.
function streakCanvas() {
    const c = canvas(256, 16), g = c.getContext("2d");
    const a = g.createLinearGradient(0, 0, 256, 0);
    a.addColorStop(0, "rgba(255,255,255,0)"); a.addColorStop(0.3, "rgba(255,255,255,0.9)"); a.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = a;
    g.fillRect(0, 0, 256, 16);
    g.globalCompositeOperation = "destination-in";
    const b = g.createLinearGradient(0, 0, 0, 16);
    b.addColorStop(0, "rgba(0,0,0,0)"); b.addColorStop(0.5, "rgba(0,0,0,1)"); b.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = b;
    g.fillRect(0, 0, 256, 16);
    return c;
}

// ── Shaders ────────────────────────────────────────────────────────────

const FS_VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT_FRAG = `
uniform sampler2D tex; uniform float threshold; varying vec2 vUv;
void main() {
    vec3 c = texture2D(tex, vUv).rgb;
    float l = max(c.r, max(c.g, c.b));
    float k = smoothstep(threshold, threshold + 0.35, l);
    gl_FragColor = vec4(c * k, 1.0);
}`;

const BLUR_FRAG = `
uniform sampler2D tex; uniform vec2 dir; varying vec2 vUv;
void main() {
    vec3 s = texture2D(tex, vUv).rgb * 0.2270270270;
    s += texture2D(tex, vUv + dir * 1.3846153846).rgb * 0.3162162162;
    s += texture2D(tex, vUv - dir * 1.3846153846).rgb * 0.3162162162;
    s += texture2D(tex, vUv + dir * 3.2307692308).rgb * 0.0702702703;
    s += texture2D(tex, vUv - dir * 3.2307692308).rgb * 0.0702702703;
    gl_FragColor = vec4(s, 1.0);
}`;

const COMPOSITE_FRAG = `
uniform sampler2D tex; uniform sampler2D bloomA; uniform sampler2D bloomB;
uniform float bloom; uniform float blur; uniform float flash; uniform vec3 flashColor;
varying vec2 vUv;
vec3 toSRGB(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
    vec2 center = vec2(0.5, 0.56);
    vec2 d = center - vUv;
    float dist = length(d * vec2(1.6, 1.0));
    // The car (bottom middle) stays sharp; the edges smear toward the middle.
    float carMask = smoothstep(0.08, 0.26, length((vUv - vec2(0.5, 0.24)) * vec2(1.0, 1.7)));
    float amt = blur * smoothstep(0.12, 0.75, dist) * carMask;
    vec3 c = vec3(0.0);
    for (int i = 0; i < 10; i++) {
        float t = float(i) / 9.0;
        c += texture2D(tex, vUv + d * amt * t).rgb;
    }
    c /= 10.0;
    c += (texture2D(bloomA, vUv).rgb * 0.9 + texture2D(bloomB, vUv).rgb * 1.1) * bloom;
    // Soft shoulder so bright neon saturates gracefully.
    c = c / (1.0 + max(c - 1.0, 0.0) * 0.6);
    float vig = smoothstep(1.15, 0.35, length((vUv - 0.5) * vec2(1.25, 1.0)));
    c *= mix(0.62, 1.0, vig);
    c = mix(c, flashColor, flash);
    gl_FragColor = vec4(toSRGB(c), 1.0);
}`;

// Letter cubes: pearly, the colour shifting with the angle.
const CUBE_VERT = `
varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal); vV = -mv.xyz; vP = position;
    gl_Position = projectionMatrix * mv;
}`;
const CUBE_FRAG = `
uniform float time; varying vec3 vN; varying vec3 vV; varying vec3 vP;
vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
void main() {
    float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.6);
    vec3 col = mix(vec3(1.0), hue(f * 0.9 + time * 0.15 + vP.y * 0.25 + vP.x * 0.15), 0.55);
    float d = length(vV);
    float fade = (1.0 - smoothstep(380.0, 700.0, d)) * smoothstep(3.0, 12.0, d);
    gl_FragColor = vec4(col * (0.22 + 0.85 * f) * fade, 1.0);
}`;

// Traffic: ghostly, purple, bright at the silhouette.
const GHOST_FRAG = `
uniform vec3 color; varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main() {
    float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.8);
    float fade = 1.0 - smoothstep(300.0, 650.0, length(vV));
    gl_FragColor = vec4(color * (0.18 + 1.4 * f) * fade, 1.0);
}`;

// ── The scene ──────────────────────────────────────────────────────────

export async function createPsycheTaxiScene({ container, road, coarse = false }) {
    const { THREE } = await loadThree();
    const disposables = [];
    const keep = (x) => { disposables.push(x); return x; };
    const tex = (c, repeat = false) => {
        const t = keep(new THREE.CanvasTexture(c));
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
        return t;
    };
    const basic = (o) => keep(new THREE.MeshBasicMaterial(o));
    const additive = (o) => basic({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, ...o });

    const cv = document.createElement("canvas");
    cv.className = "pt-canvas";
    container.appendChild(cv);
    const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: false, alpha: false, powerPreference: "high-performance" });
    const pixelRatio = Math.min(window.devicePixelRatio || 1, coarse ? 1.25 : 1.75);
    renderer.setPixelRatio(pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x000000, 240, 1150);
    const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.1, 4000);
    scene.add(camera);

    // ── Lights (only the car uses lit materials) ──
    const hemi = new THREE.HemisphereLight(0x8090ff, 0x201040, 1.1);
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    const rim = new THREE.DirectionalLight(0x3fe8ff, 1.4);
    scene.add(hemi, sun, sun.target, rim, rim.target);

    // ── Post-processing ──
    const halfFloat = renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const rtScene = keep(new THREE.WebGLRenderTarget(4, 4, { type: halfFloat, samples: coarse ? 0 : 4 }));
    const rtA = keep(new THREE.WebGLRenderTarget(4, 4, { type: halfFloat }));
    const rtB = keep(new THREE.WebGLRenderTarget(4, 4, { type: halfFloat }));
    const rtC = keep(new THREE.WebGLRenderTarget(4, 4, { type: halfFloat }));
    const rtD = keep(new THREE.WebGLRenderTarget(4, 4, { type: halfFloat }));
    const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const fsQuad = new THREE.Mesh(keep(new THREE.PlaneGeometry(2, 2)));
    fsQuad.frustumCulled = false;
    const fsScene = new THREE.Scene();
    fsScene.add(fsQuad);
    const shader = (frag, uniforms) => keep(new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false }));
    const brightMat = shader(BRIGHT_FRAG, { tex: { value: null }, threshold: { value: 0.78 } });
    const blurMat = shader(BLUR_FRAG, { tex: { value: null }, dir: { value: new THREE.Vector2() } });
    const compMat = shader(COMPOSITE_FRAG, {
        tex: { value: rtScene.texture }, bloomA: { value: rtA.texture }, bloomB: { value: rtC.texture },
        bloom: { value: 1 }, blur: { value: 0 }, flash: { value: 0 }, flashColor: { value: new THREE.Color(1, 1, 1) },
    });
    function pass(mat, target) {
        fsQuad.material = mat;
        renderer.setRenderTarget(target);
        renderer.render(fsScene, fsCam);
    }
    function blurInto(src, tmp, w, h, k = 1) {
        blurMat.uniforms.tex.value = src.texture; blurMat.uniforms.dir.value.set(k / w, 0); pass(blurMat, tmp);
        blurMat.uniforms.tex.value = tmp.texture; blurMat.uniforms.dir.value.set(0, k / h); pass(blurMat, src);
    }
    let rtW = 4, rtH = 4;
    function renderFrame() {
        renderer.setRenderTarget(rtScene);
        renderer.render(scene, camera);
        brightMat.uniforms.tex.value = rtScene.texture;
        pass(brightMat, rtA);
        const aw = Math.max(1, rtW >> 2), ah = Math.max(1, rtH >> 2);
        blurInto(rtA, rtB, aw, ah);
        blurInto(rtA, rtB, aw, ah, 1.6);
        // A wider level from the first, at an eighth.
        blurMat.uniforms.tex.value = rtA.texture; blurMat.uniforms.dir.value.set(0, 0); pass(blurMat, rtC);
        const cw = Math.max(1, rtW >> 3), ch = Math.max(1, rtH >> 3);
        blurInto(rtC, rtD, cw, ch);
        blurInto(rtC, rtD, cw, ch, 2);
        blurInto(rtC, rtD, cw, ch, 3);
        pass(compMat, null);
    }

    // ── Sky (a far billboard kept on the true horizon) and ground ──
    const skyTex = {}, roadTex = {}, terrainTex = {};
    for (const name of Object.keys(BIOMES)) {
        skyTex[name] = tex(skyCanvas(name));
        roadTex[name] = tex(roadCanvas(name), true);
        terrainTex[name] = tex(terrainCanvas(name), true);
    }
    const skyMat = basic({ map: skyTex.city, depthWrite: false, fog: false });
    const sky = new THREE.Mesh(keep(new THREE.PlaneGeometry(SKY_W, SKY_H)), skyMat);
    sky.renderOrder = -10;
    scene.add(sky);
    const groundMat = basic({ color: 0x0a1a66, depthWrite: false });
    const ground = new THREE.Mesh(keep(new THREE.PlaneGeometry(5000, 5000)), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.renderOrder = -6;
    scene.add(ground);

    // ── Road materials, shared and swapped per scene ──
    const po = (n) => ({ polygonOffset: true, polygonOffsetFactor: n, polygonOffsetUnits: n });
    const roadMat = basic({ map: roadTex.city, ...po(-1) });
    const terrainMat = basic({ map: terrainTex.city, ...po(-0.5) });
    const edgeTex = tex(edgeGlowCanvas());
    const edgeMatL = additive({ map: edgeTex, color: 0x56f0ff, ...po(-3) });
    const edgeMatR = additive({ map: edgeTex, color: 0x56f0ff, ...po(-3) });
    const edgeCoreL = basic({ color: 0xffffff, ...po(-4) });
    const edgeCoreR = basic({ color: 0xffffff, ...po(-4) });
    const lipMat = basic({ color: 0x0c0a24 });

    // A ribbon along the road between lateral offsets a..b. UVs: u across,
    // v along s every `vLen` units.
    function ribbon(s0, s1, a, b, up = 0.02, vLen = 40, drop = 0) {
        const pos = [], uv = [], idx = [];
        let n = 0;
        for (let s = s0; s <= s1 + 1e-6; s += SEG) {
            const p0 = roadPos(road, s, a, up - drop), p1 = roadPos(road, s, b, up - drop);
            pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
            uv.push(0, s / vLen, 1, s / vLen);
            if (n) idx.push(n - 2, n - 1, n, n - 1, n + 1, n);
            n += 2;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(idx);
        return geo;
    }
    // A vertical skirt down from the road edge (the road is raised).
    function skirt(s0, s1, x, depth) {
        const pos = [], idx = [];
        let n = 0;
        for (let s = s0; s <= s1 + 1e-6; s += SEG) {
            const p0 = roadPos(road, s, x, 0), p1 = roadPos(road, s, x, -depth);
            pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
            if (n) idx.push(n - 2, n - 1, n, n - 1, n + 1, n);
            n += 2;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx);
        return geo;
    }

    // ── Shared prop geometry and materials ──
    const boxGeo = keep(new THREE.BoxGeometry(1, 1, 1));
    const planeGeo = keep(new THREE.PlaneGeometry(1, 1));
    const cylGeo = keep(new THREE.CylinderGeometry(0.5, 0.5, 1, 14));
    const shared = new Set([boxGeo, planeGeo, cylGeo]);
    const sparkTex = tex(sparkCanvas());
    const softTex = tex(radialCanvas("rgba(255,255,255,1)", "rgba(255,255,255,0)"));
    const shadowTex = tex(radialCanvas("rgba(0,0,0,0.85)", "rgba(0,0,0,0)"));
    const streakTex = tex(streakCanvas());
    const towerTex = { blue: tex(towerCanvas("blue"), true), pink: tex(towerCanvas("pink"), true), teal: tex(towerCanvas("teal"), true) };
    const billTex = [1, 2, 3].map((k) => tex(billboardCanvas(k)));
    const M = {
        tower: additive({ map: towerTex.blue, side: THREE.DoubleSide, opacity: 0.6 }),
        towerPink: additive({ map: towerTex.pink, side: THREE.DoubleSide, opacity: 0.6 }),
        towerTeal: additive({ map: towerTex.teal, side: THREE.DoubleSide, opacity: 0.6 }),
        towerCore: basic({ color: 0x040820, transparent: true, opacity: 0.7, depthWrite: false }),
        pole: basic({ color: 0x0a0a16 }),
        lampCyan: basic({ color: 0xd8fbff }),
        lampOrange: basic({ color: 0xffd8a0 }),
        signBox: additive({ color: 0x3fd8ff, opacity: 0.35, side: THREE.DoubleSide }),
        mesa: basic({ vertexColors: true }),
        tree: basic({ color: 0x3a1e10 }),
        bush: basic({ map: shadowTex, color: 0x401a10, transparent: true, depthWrite: false }),
        bushPink: basic({ map: shadowTex, color: 0x400a30, transparent: true, depthWrite: false }),
        billFrame: basic({ color: 0x18141e }),
        bill: billTex.map((t) => basic({ map: t, side: THREE.DoubleSide })),
        palm: basic({ color: 0x14081a, side: THREE.DoubleSide }),
        slab: basic({ color: 0xff2ad8 }),
        slabTop: basic({ color: 0xff8af4 }),
        streak: additive({ map: streakTex, color: 0xffd0f6, side: THREE.DoubleSide }),
        streakCyan: additive({ map: streakTex, color: 0xb0f4ff, side: THREE.DoubleSide, opacity: 0.7 }),
        signPost: basic({ color: 0x2a332e }),
    };
    const lampGlow = {
        cyan: keep(new THREE.SpriteMaterial({ map: softTex, color: 0x6ae8ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false })),
        orange: keep(new THREE.SpriteMaterial({ map: softTex, color: 0xffa050, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false })),
    };

    function place(group, mesh, p, sx, sy, sz, up = 0, h = p.h) {
        mesh.position.set(p.x, p.y + up, p.z);
        mesh.scale.set(sx, sy, sz);
        mesh.rotation.y = -h;
        group.add(mesh);
        return mesh;
    }
    // A box with its UVs scaled so the texture tiles every `cell` units.
    function tiledBox(w, h, d, cell) {
        const geo = new THREE.BoxGeometry(w, h, d);
        const uv = geo.attributes.uv;
        const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
        for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
            const i = f * 4 + v;
            uv.setXY(i, uv.getX(i) * dims[f][0] / cell, uv.getY(i) * dims[f][1] / cell);
        }
        return geo;
    }
    function frondGeo(len, width, droop) {
        // A tapering leaf along a drooping curve, folded a little down the middle.
        const pos = [], idx = [];
        const N = 8;
        for (let i = 0; i <= N; i++) {
            const t = i / N, x = t * len, y = -droop * t * t * len, w = width * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (1 - t * 0.3);
            pos.push(x, y, -w, x, y + w * 0.25, 0, x, y, w);
            if (i) { const a = (i - 1) * 3, b = i * 3; idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2); }
        }
        const geo = keep(new THREE.BufferGeometry());
        geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx);
        return geo;
    }
    const fronds = [frondGeo(5.2, 0.75, 0.32), frondGeo(4.4, 0.65, 0.5), frondGeo(5.8, 0.8, 0.22)];
    fronds.forEach((f) => shared.add(f));
    const mesaGeos = [0, 1, 2].map((k) => {
        const geo = keep(new THREE.CylinderGeometry(0.36 + k * 0.06, 0.5, 1, 9 + k * 2, 3));
        // Rough the sides up so it reads as rock, not a column.
        const pp = geo.attributes.position, rr = mulberry32(40 + k);
        for (let i = 0; i < pp.count; i++) {
            if (Math.abs(pp.getY(i)) > 0.49) continue;
            const j = 1 + (rr() - 0.5) * 0.18;
            pp.setX(i, pp.getX(i) * j); pp.setZ(i, pp.getZ(i) * j);
        }
        const col = [];
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const t = p.getY(i) + 0.5;
            const top = t > 0.98 ? 0.12 : 0;
            col.push(0.58 + t * 0.3 + top, 0.24 + t * 0.2 + top, 0.1 + t * 0.06);
        }
        geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
        shared.add(geo);
        return geo;
    });

    // Roadside scenery for one chunk, per scene.
    function buildProps(group, name, s0, s1, seed) {
        const rand = mulberry32(seed);
        const at = (s, xUnits, up = 0) => roadPos(road, s, xUnits, up);
        if (name === "city" || name === "cityTeal") {
            const teal = name === "cityTeal";
            for (let s = s0; s < s1; s += 30 + rand() * 30) {
                for (const side of [-1, 1]) {
                    const p = at(s, side * (4.6 + rand() * 4), -6);
                    const w = 12 + rand() * 18, h = 40 + rand() * 120, d = 12 + rand() * 14;
                    const geo = tiledBox(w, h, d, 6);
                    place(group, new THREE.Mesh(geo, M.towerCore), p, 1, 1, 1, h / 2);
                    place(group, new THREE.Mesh(geo, teal ? M.towerTeal : M.tower), p, 1, 1, 1, h / 2);
                    if (rand() < 0.55) {
                        const q = at(s + 8 + rand() * 10, side * (2.6 + rand() * 1.0), -6);
                        const bw = 7 + rand() * 9, bh = 8 + rand() * 14;
                        place(group, new THREE.Mesh(tiledBox(bw, bh, bw, 4), M.towerPink), q, 1, 1, 1, bh / 2);
                    }
                }
            }
            lamps(group, s0, s1, M.lampCyan, lampGlow.cyan, 46);
            // Small glowing sign boxes along the road.
            for (let s = Math.ceil(s0 / 70) * 70 + 20; s < s1; s += 70) for (const side of [-1, 1]) {
                place(group, new THREE.Mesh(boxGeo, M.signBox), at(s, side * 1.28, 0), 1.4, 2.2, 0.4, 1.1);
            }
            // Light trails high in the city.
            for (let s = s0; s < s1; s += 60 + rand() * 60) {
                const side = rand() < 0.5 ? -1 : 1;
                const p = at(s, side * (1.6 + rand() * 1.2), 6 + rand() * 18);
                const m = place(group, new THREE.Mesh(planeGeo, M.streakCyan), p, 60 + rand() * 60, 0.6, 1, 0);
                m.rotation.set(0, -p.h + Math.PI / 2, 0);
            }
        } else if (name === "desert") {
            for (let s = s0; s < s1; s += 16 + rand() * 30) {
                const side = rand() < 0.5 ? -1 : 1;
                const r = rand();
                if (r < 0.18) {
                    const p = at(s, side * (7 + rand() * 20), -1);
                    const w = 16 + rand() * 26, h = 14 + rand() * 26;
                    const m = place(group, new THREE.Mesh(mesaGeos[Math.floor(rand() * 3)], M.mesa), p, w, h, w * (0.5 + rand() * 0.5), h / 2);
                    m.rotation.y += rand() * 3;
                    if (rand() < 0.5) { // a column beside it
                        const q = at(s + 8, side * (7 + rand() * 20), -1);
                        place(group, new THREE.Mesh(mesaGeos[0], M.mesa), q, 3 + rand() * 3, h * 1.1, 3 + rand() * 3, h * 0.55);
                    }
                } else if (r < 0.42) {
                    deadTree(group, at(s, side * (1.7 + rand() * 4)), rand);
                } else if (r < 0.55) {
                    billboard(group, at(s, side * (1.9 + rand() * 1.5)), M.bill[Math.floor(rand() * 3)]);
                } else {
                    place(group, new THREE.Mesh(planeGeo, M.bush), at(s, side * (1.5 + rand() * 6), 0.1), 2.5 + rand() * 3, 1.4 + rand(), 1, 0.6);
                }
            }
        } else if (name === "sunset") {
            for (let s = s0; s < s1; s += 18 + rand() * 6) {
                for (const side of [-1, 1]) {
                    if (rand() < 0.1) continue;
                    palm(group, at(s + rand() * 4, side * (1.42 + rand() * 0.25), -0.5), rand, side);
                }
                if (rand() < 0.5) {
                    place(group, new THREE.Mesh(planeGeo, M.bushPink), at(s, (rand() < 0.5 ? -1 : 1) * (2.2 + rand() * 6), 0.1), 4 + rand() * 4, 2 + rand() * 1.5, 1, 0.8);
                }
                if (rand() < 0.08) billboard(group, at(s, (rand() < 0.5 ? -1 : 1) * 2.4), M.bill[Math.floor(rand() * 3)]);
            }
        } else if (name === "answer") {
            for (let s = s0; s < s1; s += 22 + rand() * 20) {
                for (const side of [-1, 1]) {
                    const p = at(s, side * (2.2 + rand() * 4), -1.5);
                    const w = 14 + rand() * 24, d = 8 + rand() * 14, h = 1 + rand() * 2.5;
                    place(group, new THREE.Mesh(boxGeo, M.slab), p, w, h, d, h / 2);
                    place(group, new THREE.Mesh(boxGeo, M.slabTop), p, w, 0.12, d, h + 0.06);
                }
                for (let k = 0; k < 2; k++) {
                    const side = rand() < 0.5 ? -1 : 1;
                    const p = at(s, side * (1.3 + rand() * 3), 1.2 + rand() * 8);
                    const m = place(group, new THREE.Mesh(planeGeo, M.streak), p, 50 + rand() * 90, 0.5 + rand() * 0.6, 1, 0);
                    m.rotation.set(0, -p.h + Math.PI / 2, 0);
                }
            }
            lamps(group, s0, s1, M.lampOrange, lampGlow.orange, 52);
        }
    }
    // Tall lamps either side, arms out over the road.
    function lamps(group, s0, s1, lampMat, glowMat, every) {
        for (let s = Math.ceil(s0 / every) * every; s < s1; s += every) {
            for (const side of [-1, 1]) {
                const p = roadPos(road, s, side * 1.15, 0);
                place(group, new THREE.Mesh(boxGeo, M.pole), p, 0.3, 13, 0.3, 6.5);
                const head = roadPos(road, s, side * 0.78, 12.9);
                const mid = roadPos(road, s, side * 0.965, 13.1);
                const a = place(group, new THREE.Mesh(boxGeo, M.pole), { ...mid, y: mid.y }, 2.8, 0.22, 0.22, 0);
                a.rotation.z = side * 0.1;
                place(group, new THREE.Mesh(boxGeo, lampMat), { ...head, y: head.y }, 2.4, 0.2, 0.7, 0);
                const glow = new THREE.Sprite(glowMat);
                glow.position.set(head.x, head.y - 0.4, head.z);
                glow.scale.set(8, 3.6, 1);
                group.add(glow);
            }
        }
    }
    function deadTree(group, p, rand) {
        const h = 3 + rand() * 4;
        place(group, new THREE.Mesh(boxGeo, M.tree), p, 0.22, h, 0.22, h / 2);
        const branch = (x, y, z, len, ang, tilt, depth) => {
            const dx = Math.sin(tilt) * Math.cos(ang), dy = Math.cos(tilt), dz = Math.sin(tilt) * Math.sin(ang);
            const m = new THREE.Mesh(boxGeo, M.tree);
            m.scale.set(0.09 + depth * 0.05, len, 0.09 + depth * 0.05);
            m.position.set(x + dx * len / 2, y + dy * len / 2, z + dz * len / 2);
            m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz));
            group.add(m);
            if (depth > 0) for (let k = 0; k < 2; k++) branch(x + dx * len, y + dy * len, z + dz * len, len * 0.6, ang + (rand() - 0.5) * 2, tilt + 0.3, depth - 1);
        };
        for (let i = 0; i < 3; i++) branch(p.x, p.y + h * (0.55 + rand() * 0.35), p.z, 1.2 + rand(), rand() * 6.3, 0.6 + rand() * 0.4, 1);
    }
    function billboard(group, p, mat) {
        const w = 10, h = 5, up = 4.5;
        const rx = Math.cos(p.h), rz = Math.sin(p.h);
        for (const k of [-3, 3]) place(group, new THREE.Mesh(boxGeo, M.billFrame), { ...p, x: p.x + rx * k, z: p.z + rz * k }, 0.35, up, 0.35, up / 2);
        place(group, new THREE.Mesh(boxGeo, M.billFrame), p, w + 0.6, h + 0.6, 0.3, up + h / 2);
        const b = place(group, new THREE.Mesh(planeGeo, mat), p, w, h, 1, up + h / 2);
        b.rotation.y = -p.h + Math.PI;
        b.translateZ(-0.2);
    }
    function palm(group, p, rand, side) {
        const h = 10 + rand() * 7;
        const lean = side * (0.04 + rand() * 0.12);
        const pts = [];
        for (let i = 0; i <= 5; i++) {
            const t = i / 5;
            pts.push(new THREE.Vector3(Math.sin(lean) * h * t * t * 1.4, h * t, 0));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const g = new THREE.Group();
        g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.28, 6), M.palm));
        const top = pts[pts.length - 1];
        const n = 9 + Math.floor(rand() * 3);
        for (let i = 0; i < n; i++) {
            const f = new THREE.Mesh(fronds[i % 3], M.palm);
            f.position.copy(top);
            f.rotation.set(0, (i / n) * Math.PI * 2 + rand() * 0.3, (rand() - 0.3) * 0.5);
            g.add(f);
        }
        g.position.set(p.x, p.y, p.z);
        g.rotation.y = -p.h;
        group.add(g);
    }

    // ── Road chunks ──
    const chunks = new Map();   // index → group
    let biome = "city";
    function buildChunk(i) {
        const s0 = i * CHUNK, s1 = Math.min(road.length - 1, s0 + CHUNK);
        const g = new THREE.Group();
        const add = (geo, mat, order = 0) => { const m = new THREE.Mesh(geo, mat); m.renderOrder = order; g.add(m); return m; };
        const R = ROADS[biome];
        // Terrain either side (platforms in the city and the answer zone sit lower).
        const low = biome === "city" || biome === "cityTeal" ? 1.2 : biome === "answer" ? 1.6 : 0.25;
        add(ribbon(s0, s1, -16, -1.04, 0, 60, low), terrainMat, -5);
        add(ribbon(s0, s1, 1.04, 16, 0, 60, low), terrainMat, -5);
        if (low > 0.5) {
            add(skirt(s0, s1, -1.04, low + 0.1), lipMat, -4);
            add(skirt(s0, s1, 1.04, low + 0.1), lipMat, -4);
        }
        add(ribbon(s0, s1, -1.05, 1.05, 0.01, 36), roadMat, -3);
        if (R.edge) {
            add(ribbon(s0, s1, -1.16, -0.9, 0.04), edgeMatL, -1);
            add(ribbon(s0, s1, 0.9, 1.16, 0.04), edgeMatR, -1);
            add(ribbon(s0, s1, -1.03, -1.0, 0.05), edgeCoreL, -2);
            add(ribbon(s0, s1, 1.0, 1.03, 0.05), edgeCoreL, -2);
            if (biome === "sunset") { // a green stripe outside the yellow
                add(ribbon(s0, s1, -1.2, -1.06, 0.03), edgeCoreR, -2);
                add(ribbon(s0, s1, 1.06, 1.2, 0.03), edgeCoreR, -2);
            }
        }
        buildProps(g, biome, s0, s1, i * 131 + biome.length * 17);
        scene.add(g);
        chunks.set(i, g);
    }
    function dropChunk(i) {
        const g = chunks.get(i);
        if (!g) return;
        scene.remove(g);
        g.traverse((o) => { if (o.geometry && !shared.has(o.geometry)) o.geometry.dispose(); });
        chunks.delete(i);
    }
    function syncChunks(s) {
        const a = Math.max(0, Math.floor((s - BEHIND) / CHUNK)), b = Math.floor((s + AHEAD) / CHUNK);
        for (const i of [...chunks.keys()]) if (i < a || i > b) dropChunk(i);
        // Nearest first, a couple per frame, so a scene change doesn't stall
        // (the first frame fills everything).
        let budget = chunks.size ? 2 : Infinity;
        for (let i = a; i <= b && budget > 0; i++) if (!chunks.has(i)) { buildChunk(i); budget--; }
    }

    function setBiome(name) {
        if (!BIOMES[name]) name = "city";
        biome = name;
        const B = BIOMES[name], R = ROADS[name];
        skyMat.map = skyTex[name]; skyMat.needsUpdate = true;
        roadMat.map = roadTex[name]; roadMat.needsUpdate = true;
        terrainMat.map = terrainTex[name]; terrainMat.needsUpdate = true;
        groundMat.color.setHex(B.ground);
        scene.fog.color.setHex(B.horizon);
        scene.background = new THREE.Color(B.horizon);
        if (R.edge) {
            edgeMatL.color.set(R.edge); edgeMatR.color.set(R.edge);
            edgeCoreL.color.set(name === "sunset" ? "#fff2a0" : "#f0ffff"); edgeCoreR.color.set(R.edge2);
        }
        hemi.color.setHex(B.hemiSky); hemi.groundColor.setHex(B.hemiGround);
        sun.color.setHex(B.light); rim.color.setHex(B.rim);
        compMat.uniforms.bloom.value = B.bloom;
        for (const i of [...chunks.keys()]) dropChunk(i);
    }

    // ── The taxi: an original rounded convertible, lit ──
    function profileShape() {
        // The side profile, x = forward (front at +2.36), y = up.
        const s = new THREE.Shape();
        s.moveTo(-2.15, 0.32);
        s.lineTo(2.1, 0.32);
        s.quadraticCurveTo(2.36, 0.34, 2.36, 0.6);
        s.quadraticCurveTo(2.34, 0.84, 2.05, 0.88);
        s.lineTo(0.62, 0.95);
        s.lineTo(0.5, 0.82);
        s.lineTo(-1.0, 0.82);
        s.lineTo(-1.12, 0.95);
        s.lineTo(-2.0, 0.96);
        s.quadraticCurveTo(-2.32, 0.95, -2.34, 0.7);
        s.quadraticCurveTo(-2.34, 0.36, -2.15, 0.32);
        return s;
    }
    const bodyGeo = keep(new THREE.ExtrudeGeometry(profileShape(), { depth: 1.62, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.14, bevelSegments: 4, curveSegments: 10 }));
    bodyGeo.translate(0, 0, -0.81);
    bodyGeo.rotateY(Math.PI / 2);   // shape x → -z (forward)
    bodyGeo.computeVertexNormals();
    const paint = keep(new THREE.MeshPhongMaterial({ color: 0xffc81a, specular: 0x9a8a60, shininess: 70, emissive: 0x2a1800 }));
    const trimMat = keep(new THREE.MeshPhongMaterial({ color: 0xeef0f4, specular: 0xffffff, shininess: 120, emissive: 0x303030 }));
    const darkMat = keep(new THREE.MeshPhongMaterial({ color: 0x18181e, specular: 0x333333, shininess: 30 }));
    const seatMat = keep(new THREE.MeshPhongMaterial({ color: 0x2a2a30, specular: 0x222222, shininess: 20 }));
    const tailMat = basic({ color: 0xff3020 });
    const car = new THREE.Group();
    const mk = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); car.add(m); return m; };
    mk(bodyGeo, paint, 0, 0, 0);
    // The cabin: a dark tub, seats with headrests, the windscreen frame.
    mk(boxGeo, darkMat, 0, 0.66, 0.25, 1.6, 0.3, 1.5);
    const headrest = keep(new THREE.CapsuleGeometry(0.16, 0.18, 4, 8));
    const seat = (x) => {
        mk(boxGeo, seatMat, x, 0.86, 0.55, 0.62, 0.2, 0.6);
        mk(boxGeo, seatMat, x, 1.04, 0.84, 0.6, 0.42, 0.14);
        mk(headrest, seatMat, x, 1.34, 0.86).rotation.z = Math.PI / 2;
    };
    seat(-0.42); seat(0.42);
    mk(boxGeo, darkMat, 0, 1.18, -0.56, 1.7, 0.06, 0.06).rotation.x = -0.5;
    mk(planeGeo, basic({ color: 0xbfe8ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }), 0, 1.15, -0.62, 1.62, 0.42, 1).rotation.x = -0.45;
    // The rear: a white bumper band, three-bar tail lights, an emblem, the plate.
    mk(boxGeo, trimMat, 0, 0.47, 2.44, 1.94, 0.13, 0.1);
    for (const side of [-1, 1]) {
        for (let k = 0; k < 3; k++) mk(boxGeo, tailMat, side * (0.62 + k * 0.1), 0.72, 2.47, 0.05, 0.17, 0.03);
        const glow = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: softTex, color: 0xff3a2a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false })));
        glow.position.set(side * 0.72, 0.72, 2.6); glow.scale.set(1.0, 0.55, 1);
        car.add(glow);
    }
    mk(cylGeo, trimMat, 0, 0.74, 2.47, 0.16, 0.04, 0.16).rotation.x = Math.PI / 2;
    mk(boxGeo, darkMat, 0, 0.32, 2.4, 0.62, 0.16, 0.06);
    // Wheels, just showing under the body.
    const wheelGeo = keep(new THREE.CylinderGeometry(0.36, 0.36, 0.3, 16));
    for (const x of [-0.86, 0.86]) for (const z of [-1.45, 1.5]) mk(wheelGeo, darkMat, x, 0.36, z).rotation.z = Math.PI / 2;
    // A soft shadow under it.
    const shadow = mk(planeGeo, basic({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.75 }), 0, 0.03, 0.1, 3.2, 6.2, 1);
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = -1;
    // Two people: the driver (white) and, once picked up, the passenger (pink).
    const capsule = keep(new THREE.CapsuleGeometry(0.2, 0.26, 4, 10));
    const headGeo = keep(new THREE.SphereGeometry(0.15, 14, 10));
    const person = (color, x) => {
        const mat = keep(new THREE.MeshPhongMaterial({ color, emissive: color, emissiveIntensity: 0.35, shininess: 10 }));
        const g = new THREE.Group();
        const t = new THREE.Mesh(capsule, mat); t.position.y = 1.2; g.add(t);
        const h = new THREE.Mesh(headGeo, mat); h.position.y = 1.62; g.add(h);
        g.position.set(x, 0, 0.5);
        car.add(g);
        return g;
    };
    person(0xf4f6ff, -0.42);
    const riderFig = person(0xffa6d6, 0.42);
    riderFig.visible = false;
    scene.add(car);

    // ── Cubes, traffic, passengers, sparks ──
    const cubeMat = keep(new THREE.ShaderMaterial({
        vertexShader: CUBE_VERT, fragmentShader: CUBE_FRAG, uniforms: { time: { value: 0 } },
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    const cubeGeo = keep(new THREE.BoxGeometry(1.6, 1.6, 1.6));
    const cubeEdges = keep(new THREE.EdgesGeometry(cubeGeo));
    const cubeEdgeMat = keep(new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    const cubeGlowMat = keep(new THREE.SpriteMaterial({ map: softTex, color: 0xcfe8ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
    const cubeMeshes = new Map();
    function cubeMesh(id) {
        let m = cubeMeshes.get(id);
        if (m) return m;
        m = new THREE.Group();
        m.add(new THREE.Mesh(cubeGeo, cubeMat));
        m.add(new THREE.LineSegments(cubeEdges, cubeEdgeMat));
        const glow = new THREE.Sprite(cubeGlowMat);
        glow.scale.set(3.6, 3.6, 1);
        m.add(glow);
        scene.add(m);
        cubeMeshes.set(id, m);
        return m;
    }

    const ghostMat = keep(new THREE.ShaderMaterial({
        vertexShader: CUBE_VERT, fragmentShader: GHOST_FRAG, uniforms: { color: { value: new THREE.Color(0xb070ff) } },
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    const trailMat = additive({ map: streakTex, color: 0x9a5aff, opacity: 0.7, side: THREE.DoubleSide });
    const trafficMeshes = new Map();
    function trafficMesh(id) {
        let m = trafficMeshes.get(id);
        if (m) return m;
        m = new THREE.Group();
        m.add(new THREE.Mesh(bodyGeo, ghostMat));
        for (const side of [-1, 1]) {
            const t = new THREE.Mesh(planeGeo, trailMat);
            t.position.set(side * 0.8, 0.7, 6);
            t.rotation.set(0, Math.PI / 2, 0);
            t.scale.set(9, 0.5, 1);
            m.add(t);
        }
        scene.add(m);
        trafficMeshes.set(id, m);
        return m;
    }

    // The figures you drive into, one per answer: generic people drawn in code,
    // a pink light at their feet.
    const figTex = [0, 1, 2, 3].map((i) => tex(figureCanvas(i)));
    const passengers = figTex.map((t) => {
        const c = t.image;
        const sp = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false })));
        const h = 4.4;
        sp.scale.set(h * (c.width / c.height), h, 1);
        sp.center.set(0.5, 0.02);
        sp.visible = false;
        scene.add(sp);
        return sp;
    });
    const zoneRingMat = additive({ map: softTex, color: 0xff6ad8, opacity: 0.85 });
    const zoneRings = passengers.map(() => {
        const r = new THREE.Mesh(planeGeo, zoneRingMat);
        r.rotation.x = -Math.PI / 2; r.scale.set(5.5, 5.5, 1); r.visible = false;
        scene.add(r);
        return r;
    });
    const pillars = passengers.map(() => {
        const p = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: softTex, color: 0xff7ad8, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })));
        p.scale.set(3.2, 9, 1); p.center.set(0.5, 0.1); p.visible = false;
        scene.add(p);
        return p;
    });

    // NEXT QUESTION gantries: two, one behind the other.
    const signWords = ["N", "EXT", "Q", "UESTION"];
    const signTex = signWords.map((w) => tex(signCanvas(w, w.length > 3 ? 384 : w.length > 1 ? 256 : 128)));
    const gantries = [0, 1].map(() => {
        const g = new THREE.Group();
        const post = (x) => { const m = new THREE.Mesh(boxGeo, M.signPost); m.position.set(x, 5, 0); m.scale.set(0.5, 10, 0.5); g.add(m); };
        post(-9); post(9);
        const bar = new THREE.Mesh(boxGeo, M.signPost); bar.position.set(0, 9.4, 0); bar.scale.set(18.5, 0.5, 0.5); g.add(bar);
        let x = -7.6;
        signWords.forEach((w, i) => {
            const t = signTex[i], ww = t.image.width / 96 * 2.1;
            const p = new THREE.Mesh(planeGeo, basic({ map: t, side: THREE.DoubleSide }));
            p.scale.set(ww, 2.1, 1);
            p.position.set(x + ww / 2, i % 2 ? 7.6 : 8.3, 0.3);
            x += ww + 0.25;
            g.add(p);
        });
        g.visible = false;
        scene.add(g);
        return g;
    });

    // Sparkle bursts.
    const bursts = [];
    function burst(pos, color = 0xffffff, n = 30) {
        const geo = new THREE.BufferGeometry();
        const p = new Float32Array(n * 3), vel = [];
        for (let i = 0; i < n; i++) {
            p[i * 3] = pos.x; p[i * 3 + 1] = pos.y; p[i * 3 + 2] = pos.z;
            const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, sp = 5 + Math.random() * 9;
            vel.push(Math.cos(a) * Math.sqrt(1 - u * u) * sp, Math.abs(u) * sp + 3, Math.sin(a) * Math.sqrt(1 - u * u) * sp);
        }
        geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
        const mat = new THREE.PointsMaterial({ map: sparkTex, color, size: 0.55, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
        const pts = new THREE.Points(geo, mat);
        scene.add(pts);
        bursts.push({ pts, vel, t: 0 });
    }

    // ── Per frame ──
    let disposed = false;
    let shakeT = 0, camRoll = 0, fov = 52, squash = 0, time = 0, flashT = 0, flashDur = 1;
    const look = new THREE.Vector3(), fwd = new THREE.Vector3();

    function aim(obj, s, x, up = 0) {
        const q = roadPos(road, s, x, up), q2 = roadPos(road, s + 3, x, up);
        obj.position.set(q.x, q.y, q.z);
        obj.rotation.y = Math.atan2(-(q2.x - q.x), -(q2.z - q.z));
        return q;
    }

    // state: { car: {s,x,v,steer}, cubes, traffic, zone, gateS, rider }
    function update(state, dt) {
        if (disposed) return;
        time += dt;
        const c = state.car;
        syncChunks(c.s);

        // The taxi on the road.
        const p = aim(car, c.s, c.x, 0);
        car.position.y += Math.sin(time * 21) * 0.012 * (c.v / 60);
        car.rotation.y -= c.steer * 0.06;
        car.rotation.z = -c.steer * 0.035;
        squash = Math.max(0, squash - dt * 3);
        car.scale.set(1 + squash * 0.06, 1 - squash * 0.1, 1);
        riderFig.visible = !!state.rider;
        sun.position.set(p.x - 30, p.y + 60, p.z + 40); sun.target.position.set(p.x, p.y, p.z);
        rim.position.set(p.x + 20, p.y + 10, p.z - 60); rim.target.position.set(p.x, p.y, p.z);

        // The camera: low and close behind, rolling into swerves, wider with speed.
        const sp = Math.min(1, c.v / 60);
        const back = roadPos(road, c.s - 7.8, c.x * 0.85, 2.6);
        const tgt = roadPos(road, c.s + 24, c.x * 0.55, 0.95);
        shakeT = Math.max(0, shakeT - dt);
        const sh = shakeT * 0.5;
        camera.position.set(back.x + (Math.random() - 0.5) * sh, back.y + (Math.random() - 0.5) * sh, back.z);
        look.set(tgt.x, tgt.y, tgt.z);
        camera.lookAt(look);
        camRoll += (-c.steer * 0.045 * sp - camRoll) * Math.min(1, dt * 4);
        camera.rotateZ(camRoll);
        const f = 50 + sp * 10;
        if (Math.abs(f - fov) > 0.05) { fov += (f - fov) * Math.min(1, dt * 3); camera.fov = fov; camera.updateProjectionMatrix(); }

        // Sky on the true horizon, straight ahead; the ground under it.
        camera.getWorldDirection(fwd);
        fwd.y = 0; fwd.normalize();
        sky.position.set(camera.position.x + fwd.x * SKY_DIST, camera.position.y + SKY_H * (SKY_HORIZON - 0.5), camera.position.z + fwd.z * SKY_DIST);
        sky.lookAt(camera.position.x, sky.position.y, camera.position.z);
        ground.position.set(p.x, p.y - 4, p.z);

        // Cubes.
        cubeMat.uniforms.time.value = time;
        const live = new Set();
        for (const cb of state.cubes) {
            if (cb.taken) continue;
            live.add(cb.id);
            const m = cubeMesh(cb.id);
            const q = roadPos(road, cb.s, cb.x, 1.4 + Math.sin(time * 3 + cb.s) * 0.2);
            m.position.set(q.x, q.y, q.z);
            m.rotation.set(0.6 + Math.sin(time + cb.s) * 0.2, time * 1.1 + cb.s, 0.5);
        }
        for (const [id, m] of cubeMeshes) if (!live.has(id)) {
            const cb = state.cubes.find((x) => x.id === id);
            if (cb && cb.taken && cb.s > c.s - 6) burst(m.position, 0xffffff);
            scene.remove(m);
            cubeMeshes.delete(id);
        }

        // Traffic.
        const liveT = new Set();
        for (const t of state.traffic) {
            liveT.add(t.id);
            aim(trafficMesh(t.id), t.s, t.x, 0);
        }
        for (const [id, m] of trafficMeshes) if (!liveT.has(id)) { scene.remove(m); trafficMeshes.delete(id); }

        // Passengers.
        passengers.forEach((sp2, k) => {
            const z = state.zone;
            const on = !!z && z.standing.includes(k);
            sp2.visible = zoneRings[k].visible = pillars[k].visible = on;
            if (!on) return;
            const q = roadPos(road, z.s, z.layout[k].x, 0.05);
            sp2.position.set(q.x, q.y, q.z);
            pillars[k].position.set(q.x, q.y, q.z);
            pillars[k].material.opacity = 0.35 + 0.15 * Math.sin(time * 4 + k);
            zoneRings[k].position.set(q.x, q.y + 0.06, q.z);
            zoneRings[k].rotation.z = time;
        });

        // Gantries.
        gantries.forEach((g, i) => {
            g.visible = state.gateS != null;
            if (g.visible) aim(g, state.gateS + i * 40, 0, 0);
        });

        // Bursts.
        for (let i = bursts.length - 1; i >= 0; i--) {
            const b = bursts[i];
            b.t += dt;
            const a = b.pts.geometry.attributes.position;
            for (let j = 0; j < b.vel.length / 3; j++) {
                a.array[j * 3] += b.vel[j * 3] * dt;
                a.array[j * 3 + 1] += (b.vel[j * 3 + 1] -= 16 * dt) * dt;
                a.array[j * 3 + 2] += b.vel[j * 3 + 2] * dt;
            }
            a.needsUpdate = true;
            b.pts.material.opacity = Math.max(0, 1 - b.t / 0.8);
            if (b.t > 0.8) { scene.remove(b.pts); b.pts.geometry.dispose(); b.pts.material.dispose(); bursts.splice(i, 1); }
        }

        // Post: the speed blur grows past ~150 km/h; a white flash on cue.
        compMat.uniforms.blur.value = Math.max(0, (sp - 0.6) / 0.4) * 0.07;
        flashT = Math.max(0, flashT - dt);
        compMat.uniforms.flash.value = flashT > 0 ? Math.min(1, flashT / flashDur) : 0;
        renderFrame();
    }

    // Screen position of a point on the road (for the answer labels' tethers).
    const tmp = new THREE.Vector3();
    function project(s, x, up = 0) {
        const q = roadPos(road, s, x, up);
        tmp.set(q.x, q.y, q.z).project(camera);
        return { x: (tmp.x + 1) / 2, y: (1 - tmp.y) / 2, behind: tmp.z > 1 };
    }

    function hitFx() { shakeT = 0.35; squash = 1; }
    function flash(seconds = 0.35) { flashT = flashDur = seconds; }

    function resize() {
        const w = container.clientWidth || window.innerWidth, h = container.clientHeight || window.innerHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
        rtW = Math.max(8, Math.round(w * pixelRatio)); rtH = Math.max(8, Math.round(h * pixelRatio));
        rtScene.setSize(rtW, rtH);
        rtA.setSize(rtW >> 2, rtH >> 2); rtB.setSize(rtW >> 2, rtH >> 2);
        rtC.setSize(rtW >> 3, rtH >> 3); rtD.setSize(rtW >> 3, rtH >> 3);
    }
    resize();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    ro?.observe(container);
    window.addEventListener("resize", resize);

    function dispose() {
        if (disposed) return;
        disposed = true;
        ro?.disconnect();
        window.removeEventListener("resize", resize);
        for (const i of [...chunks.keys()]) dropChunk(i);
        for (const b of bursts) { b.pts.geometry.dispose(); b.pts.material.dispose(); }
        for (const d of disposables) { try { d.dispose(); } catch {} }
        renderer.dispose();
        try { renderer.forceContextLoss(); } catch {}
        cv.remove();
    }

    // A copy of the current frame as a 2D canvas, drawn in the same task.
    function snapshot() {
        if (disposed || !cv.width || !cv.height) return null;
        renderFrame();
        const copy = document.createElement("canvas");
        copy.width = cv.width;
        copy.height = cv.height;
        copy.getContext("2d").drawImage(cv, 0, 0);
        return copy;
    }

    setBiome("city");
    return { update, setBiome, project, hitFx, flash, burstAt: (s, x) => burst(roadPos(road, s, x, 1.5)), resize, dispose, snapshot, canvas: cv };
}

export { roadAt };
