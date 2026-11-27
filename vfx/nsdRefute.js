// V3-style refute sequence for Non-Stop / Mass Panic Debates, after the
// reference footage (blue for the Nonstop Debate, red-orange for Mass Panic).
//
// Plays when a Truth Bullet lands on a weak point:
//   1. impact        — white flash, the weak point shudders, hit-stop
//   2. spark         — a tight white/yellow star at the impact point
//   3. dim + drift   — the scene sinks to dark navy (red) while the statement's
//                      pieces hang in the air, drifting and turning
//                      (Mass Panic: the hit panel also cracks into red lasers
//                      and white glass — `panelClip`)
//   4. Counter       — a wide band tilted down to the right bursts out of the
//                      bottom-right corner (Mass Panic: slams in from the
//                      right): ragged black ink edges, scrolling speed
//                      hatching, a V-shaped flare that builds while it holds,
//                      lightning off its top edge, "Coun / ter" in black brush
//                      with a glowing aura. White flash and screen shake on
//                      landing. No portrait.
//   5. exit          — hard cut to a black ink blot with electric cracks, a
//                      white torn flash, black web cracks, then the screen
//                      breaks into falling black and white triangles
//   6. Break         — brush "Break" painted on by a light streak, with a
//                      motion trail, while the last shards fall
//
// Skippable (Escape via the skip registry, or click / any key once the
// Counter cut-in has landed). Resolves when everything has been removed.

import { createSkipToken, pushSkippable } from "../core/skip/skipRegistry.js";

const Z = 2147483647;
const BRUSH_FAMILY = "DanganNsdBrush";
let brushFontPromise = null;

function loadBrushFont() {
    if (brushFontPromise) return brushFontPromise;
    try {
        const url = new URL("../assets/fonts/emotion/Spell of Asia.ttf", import.meta.url).href;
        const face = new FontFace(BRUSH_FAMILY, `url("${url}")`);
        brushFontPromise = face.load().then(f => { document.fonts.add(f); return true; }).catch(() => false);
    } catch {
        brushFontPromise = Promise.resolve(false);
    }
    return brushFontPromise;
}

// The brush lettering font (shared with the Mass Panic title).
export const BRUSH_FONT_FAMILY = BRUSH_FAMILY;
export function ensureBrushFont() { return loadBrushFont(); }

// The sequence draws everything itself; only the brush font needs loading.
export function preloadRefuteAssets() {
    loadBrushFont();
}

function reducedMotion() {
    try { return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true; } catch { return false; }
}

function el(tag, cssText, parent) {
    const node = document.createElement(tag);
    if (cssText) node.style.cssText = cssText;
    if (parent) parent.appendChild(node);
    return node;
}

function rand(a, b) { return a + Math.random() * (b - a); }

function boltPath(x0, y0, x1, y1) {
    const segs = 9;
    const pts = [[x0, y0]];
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    for (let i = 1; i < segs; i++) {
        const t = i / segs;
        const off = rand(-1, 1) * len * 0.06;
        pts.push([x0 + dx * t + nx * off, y0 + dy * t + ny * off]);
    }
    pts.push([x1, y1]);
    return pts.map(p => p.map(v => v.toFixed(1)).join(",")).join(" ");
}

// A big red brush "V" slammed onto the screen (V-Refute / V-Agree / V-Lie).
function slamV(parent, label = "") {
    const box = el("div", `position:fixed;left:13%;top:50%;transform:translate(-50%,-50%);pointer-events:none;
        display:flex;flex-direction:column;align-items:center;z-index:${Z};`, parent);
    const v = el("div", `font-family:"${BRUSH_FAMILY}","Spell of Asia",cursive;font-size:min(30vw,44vh);line-height:.9;
        color:#ff1f3a;text-shadow:0 0 22px rgba(255,30,60,.85), 6px 6px 0 rgba(30,0,10,.8);`, box);
    v.textContent = "V";
    if (label) {
        const t = el("div", `font-family:"Orbitron",sans-serif;font-weight:700;font-size:min(3.4vw,30px);letter-spacing:.18em;
            color:#fff;text-shadow:0 0 10px #ff1f3a, 2px 2px 0 #3a0010;margin-top:-.4em;`, box);
        t.textContent = label;
    }
    box.animate([
        { opacity: 0, transform: "translate(-50%,-50%) scale(2.4) rotate(-12deg)" },
        { opacity: 1, transform: "translate(-50%,-50%) scale(1) rotate(-6deg)", offset: 0.22 },
        { opacity: 1, transform: "translate(-50%,-50%) scale(1.04) rotate(-6deg)", offset: 0.8 },
        { opacity: 0, transform: "translate(-50%,-50%) scale(1.1) rotate(-6deg)" },
    ], { duration: 1500, easing: "ease-out", fill: "forwards" });
    return box;
}

// Stand-alone V stamp (V-Agree / V-Lie, which don't use the Counter cut-in).
export function playVStamp(label) {
    loadBrushFont();
    const layer = el("div", `position:fixed;inset:0;pointer-events:none;z-index:${Z - 1};`, document.body);
    slamV(layer, label);
    setTimeout(() => layer.remove(), 1600);
}

// ── 5. Glass shatter ────────────────────────────────────────────────────────
// Jittered grid → two triangles per cell. Shared vertices keep cracks tidy.
export function shardTriangles(cols, rows, W, H, jitter = 0.35, rng = Math.random) {
    const pts = [];
    for (let r = 0; r <= rows; r++) {
        const row = [];
        for (let c = 0; c <= cols; c++) {
            const edgeX = c === 0 || c === cols, edgeY = r === 0 || r === rows;
            const jx = edgeX ? 0 : (rng() * 2 - 1) * jitter * (W / cols);
            const jy = edgeY ? 0 : (rng() * 2 - 1) * jitter * (H / rows);
            row.push([(c * W) / cols + jx, (r * H) / rows + jy]);
        }
        pts.push(row);
    }
    const tris = [];
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const a = pts[r][c], b = pts[r][c + 1], d = pts[r + 1][c], e = pts[r + 1][c + 1];
            if ((r + c) % 2 === 0) { tris.push([a, b, e], [a, e, d]); }
            else { tris.push([a, b, d], [b, e, d]); }
        }
    }
    return tris;
}

// ── Mass Panic: the hit panel cracks ────────────────────────────────────────
// Red laser cracks race out from the impact and the panel (only that panel,
// through `clip`) fills with white glass shards edged in black, as in DRV3.
function panelBreak(layer, clip, x, y) {
    const W = window.innerWidth, H = window.innerHeight;
    const wrap = el("div", `position:fixed;inset:0;pointer-events:none;clip-path:${clip};`, layer);
    const tint = el("div", `position:absolute;inset:0;background:radial-gradient(circle at ${x}px ${y}px,
        rgba(255,50,50,.55) 0%, rgba(150,0,0,.4) 45%, rgba(60,0,0,.3) 100%);`, wrap);
    tint.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 90, fill: "forwards" });

    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;";
    wrap.appendChild(svg);
    const reach = Math.hypot(W, H);

    // Glass: a fan of triangles in two rings around the impact.
    const glass = document.createElementNS(NS, "g");
    glass.style.opacity = "0";
    svg.appendChild(glass);
    const spokes = 16;
    const angles = Array.from({ length: spokes }, (_, i) => (i / spokes) * Math.PI * 2 + rand(-0.12, 0.12));
    const ring = (r) => angles.map((a) => [x + Math.cos(a) * r * rand(0.8, 1.2), y + Math.sin(a) * r * rand(0.8, 1.2)]);
    const r1 = ring(reach * 0.16), r2 = ring(reach * 0.42), r3 = ring(reach * 1.1);
    const tri = (pts, shade) => {
        const poly = document.createElementNS(NS, "polygon");
        poly.setAttribute("points", pts.map((p) => p.join(",")).join(" "));
        poly.setAttribute("fill", shade);
        poly.setAttribute("stroke", "#111");
        poly.setAttribute("stroke-width", "2");
        poly.setAttribute("stroke-linejoin", "round");
        glass.appendChild(poly);
    };
    for (let i = 0; i < spokes; i++) {
        const j = (i + 1) % spokes;
        const light = () => `hsl(0,0%,${Math.round(rand(88, 100))}%)`;
        tri([[x, y], r1[i], r1[j]], light());
        tri([r1[i], r2[i], r2[j]], light());
        tri([r1[i], r2[j], r1[j]], light());
        tri([r2[i], r3[i], r3[j]], light());
        tri([r2[i], r3[j], r2[j]], light());
    }

    // Lasers: jagged red cracks, drawn outward.
    for (let i = 0; i < 12; i++) {
        let a = rand(0, Math.PI * 2);
        let px = x, py = y;
        const pts = [[px, py]];
        const len = reach * rand(0.35, 0.9);
        for (let k = 0; k < 5; k++) {
            a += rand(-0.45, 0.45);
            px += Math.cos(a) * len / 5;
            py += Math.sin(a) * len / 5;
            pts.push([px, py]);
        }
        const crack = document.createElementNS(NS, "polyline");
        crack.setAttribute("points", pts.map((p) => p.join(",")).join(" "));
        crack.setAttribute("fill", "none");
        crack.setAttribute("stroke", i % 3 ? "#ff1e2e" : "#ffd0d0");
        crack.setAttribute("stroke-width", String(rand(2, 5)));
        crack.setAttribute("stroke-linecap", "round");
        crack.style.filter = "drop-shadow(0 0 6px #ff0018)";
        crack.style.strokeDasharray = `${len * 1.4}`;
        crack.style.strokeDashoffset = `${len * 1.4}`;
        svg.appendChild(crack);
        crack.animate([{ strokeDashoffset: len * 1.4 }, { strokeDashoffset: 0 }],
            { duration: 150, delay: i * 14, easing: "ease-out", fill: "forwards" });
    }
    glass.animate([{ opacity: 0 }, { opacity: 0.96 }], { duration: 120, delay: 230, fill: "forwards" });
    return wrap;
}

const NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, parent = null) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (parent) parent.appendChild(n);
    return n;
}

// A full-size SVG in viewBox pixels (W×H), stretched over `parent`.
function fullSvg(parent, W, H, css = "") {
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none" }, parent);
    svg.style.cssText = `position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;${css}`;
    return svg;
}

let uid = 0;

// Colour sets: blue (Nonstop Debate) and red-orange (Mass Panic).
function palette(isMpd) {
    return isMpd ? {
        dim: "rgba(48,0,6,.74)",
        shard: ["#ffd21a", "#ffb000", "#1a0503"],
        bandBase: "linear-gradient(160deg,#9e0f08 0%,#d82a0a 30%,#ff5a0c 58%,#ff8a14 74%,#c41c06 100%)",
        hatch: "rgba(255,214,120,.38)",
        hatchDark: "rgba(90,0,0,.32)",
        aura: "#ff9a2a",
        flare: "#ffe36a",
        crack: "#ff2436",
        crackCore: "#ffd0d0",
        brk: "#ff3348",
        brkGlow: "rgba(255,40,60,.8)",
    } : {
        dim: "rgba(5,10,58,.74)",
        shard: ["#ffa21a", "#ff8a00", "#ffc24a"],
        bandBase: "linear-gradient(160deg,#0a54c4 0%,#0f86de 32%,#22b4ee 58%,#47ccf6 72%,#0c70d6 100%)",
        hatch: "rgba(220,250,255,.38)",
        hatchDark: "rgba(0,30,110,.35)",
        aura: "#8af2ff",
        flare: "#ffe94a",
        crack: "#4a8bff",
        crackCore: "#dff0ff",
        brk: "#38d6ff",
        brkGlow: "rgba(40,190,255,.85)",
    };
}

// ── 2. Impact spark ─────────────────────────────────────────────────────────
// A tight white/yellow star at the weak point.
function impactSpark(layer, x, y) {
    const W = window.innerWidth, H = window.innerHeight;
    const glow = el("div", `position:fixed;inset:0;pointer-events:none;mix-blend-mode:screen;
        background:radial-gradient(circle at ${x}px ${y}px, #fff 0, rgba(255,246,170,.95) 3%, rgba(255,200,60,.5) 9%, rgba(255,170,0,0) 20%);`, layer);
    glow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 0 }], { duration: 420, easing: "ease-out", fill: "forwards" });
    const svg = fullSvg(layer, W, H, "position:fixed;filter:drop-shadow(0 0 6px #fff6a0) drop-shadow(0 0 14px #ffc400);");
    const R = Math.min(W, H);
    for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + rand(-0.15, 0.15);
        const r0 = R * rand(0.01, 0.03), r1 = R * rand(i % 2 ? 0.08 : 0.16, i % 2 ? 0.14 : 0.3);
        svgEl("line", {
            x1: x + Math.cos(a) * r0, y1: y + Math.sin(a) * r0, x2: x + Math.cos(a) * r1, y2: y + Math.sin(a) * r1,
            stroke: i % 3 ? "#fff6b0" : "#ffffff", "stroke-width": rand(2, 6), "stroke-linecap": "round",
        }, svg);
    }
    svg.animate([{ opacity: 1, transform: "scale(.6)" }, { opacity: 1, transform: "scale(1)", offset: 0.25 }, { opacity: 0, transform: "scale(1.15)" }],
        { duration: 380, easing: "ease-out", fill: "forwards" });
    svg.style.transformOrigin = `${x}px ${y}px`;
}

// ── 3. Dim + drifting fragments ─────────────────────────────────────────────
// The scene sinks to a dark navy (Mass Panic: dark red) while the statement's
// pieces hang in the air, drifting and turning slowly.
function dimScene(layer, pal, light = false) {
    const dim = el("div", `position:fixed;inset:0;pointer-events:none;background:${pal.dim};
        -webkit-backdrop-filter:saturate(.35) brightness(.75);backdrop-filter:saturate(.35) brightness(.75);`, layer);
    dim.animate([{ opacity: 0 }, { opacity: light ? 0.6 : 1 }], { duration: 160, fill: "forwards" });
    return dim;
}

function shatterStatement(statementEl, impactX, impactY, layer, pal) {
    if (!statementEl || !document.body.contains(statementEl)) return;
    const glyphs = [];
    const walker = document.createTreeWalker(statementEl, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let node;
    while ((node = walker.nextNode()) && glyphs.length < 180) {
        const parent = node.parentElement;
        if (!parent) continue;
        const cs = getComputedStyle(parent);
        const text = node.textContent || "";
        for (let i = 0; i < text.length && glyphs.length < 180; i++) {
            const ch = text[i];
            if (!ch.trim()) continue;
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const r = range.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            glyphs.push({ ch, r, font: cs.font });
        }
    }
    statementEl.style.visibility = "hidden";
    for (const g of glyphs) {
        const colour = pal.shard[Math.floor(Math.random() * pal.shard.length)];
        // Letters break into pieces: clip each glyph to a random shard.
        const clip = `polygon(${rand(0, 40)}% ${rand(0, 30)}%, ${rand(60, 100)}% ${rand(0, 40)}%, ${rand(50, 100)}% ${rand(60, 100)}%, ${rand(0, 40)}% ${rand(55, 100)}%)`;
        const span = el("div", `position:fixed;left:${g.r.left}px;top:${g.r.top}px;width:${g.r.width}px;height:${g.r.height}px;
            display:flex;align-items:center;justify-content:center;font:${g.font};line-height:1;white-space:pre;
            color:${colour};-webkit-text-fill-color:${colour};clip-path:${clip};
            text-shadow:0 0 10px rgba(255,150,0,.6);will-change:transform,opacity;`, layer);
        span.textContent = g.ch;
        const cx = g.r.left + g.r.width / 2;
        const cy = g.r.top + g.r.height / 2;
        let ang = Math.atan2(cy - impactY, cx - impactX);
        if (!Number.isFinite(ang)) ang = rand(0, Math.PI * 2);
        ang += rand(-0.6, 0.6);
        const burst = rand(20, 70), drift = rand(70, 190);
        span.animate([
            { transform: "translate(0,0) rotate(0deg) scale(1)", opacity: 1 },
            { transform: `translate(${Math.cos(ang) * burst}px,${Math.sin(ang) * burst}px) rotate(${rand(-60, 60)}deg) scale(${rand(1.8, 2.8)})`, opacity: 1, offset: 0.12 },
            { transform: `translate(${Math.cos(ang) * drift}px,${Math.sin(ang) * drift + rand(10, 50)}px) rotate(${rand(-160, 160)}deg) scale(${rand(1.6, 2.4)})`, opacity: 0.9, offset: 0.85 },
            { transform: `translate(${Math.cos(ang) * drift * 1.1}px,${Math.sin(ang) * drift * 1.1 + 60}px) rotate(${rand(-200, 200)}deg) scale(1)`, opacity: 0 },
        ], { duration: rand(1100, 1400), easing: "cubic-bezier(.1,.8,.3,1)", fill: "forwards" });
    }
}

// ── 4. Counter cut-in ───────────────────────────────────────────────────────
// A wide band tilted down to the right, with ragged black ink edges, dense
// speed hatching, a V-shaped flare and "Coun / ter" in black brush.
// Edges in viewport fractions: top (0,-.25)→(1,.38), bottom (0,.77)→(1,1.04).
const BAND = { tl: [0, -0.25], tr: [1, 0.38], br: [1, 1.04], bl: [0, 0.77] };

function buildCutin(layer, { isMpd }) {
    const W = window.innerWidth, H = window.innerHeight;
    const pal = palette(isMpd);
    const id = `nsdr${++uid}`;
    const root = el("div", "position:fixed;inset:0;pointer-events:none;overflow:hidden;", layer);
    const stage = el("div", "position:absolute;inset:0;will-change:transform;", root);

    const pt = ([fx, fy]) => [fx * W, fy * H];
    const poly = [BAND.tl, BAND.tr, BAND.br, BAND.bl].map(([x, y]) => `${(x * 100).toFixed(2)}% ${(y * 100).toFixed(2)}%`).join(",");
    const band = el("div", `position:absolute;inset:0;clip-path:polygon(${poly});overflow:hidden;background:${pal.bandBase};`, stage);

    // Speed hatching along the band, scrolling.
    const angle = Math.atan2((BAND.tr[1] - BAND.tl[1]) * H, W) * 180 / Math.PI; // band slope
    const hatch = el("div", `position:absolute;inset:-20%;transform:rotate(${angle.toFixed(2)}deg);
        background:repeating-linear-gradient(180deg, transparent 0 3px, ${pal.hatch} 3px 4px, transparent 4px 7px, ${pal.hatchDark} 7px 8px);`, band);
    // Long bright speed streaks running along the band, broken into dashes.
    const streaks = el("div", `position:absolute;inset:-20%;transform:rotate(${angle.toFixed(2)}deg);mix-blend-mode:screen;
        background:repeating-linear-gradient(180deg, transparent 0 17px, rgba(255,255,255,.55) 17px 19px, transparent 19px 41px, rgba(255,255,255,.3) 41px 42px, transparent 42px 64px);
        -webkit-mask-image:repeating-linear-gradient(90deg,#000 0 230px,transparent 230px 330px,#000 330px 420px,transparent 420px 560px);
        mask-image:repeating-linear-gradient(90deg,#000 0 230px,transparent 230px 330px,#000 330px 420px,transparent 420px 560px);`, band);
    hatch.animate([{ backgroundPosition: "0 0" }, { backgroundPosition: "-400px 0" }], { duration: 600, iterations: Infinity });
    streaks.animate([{ maskPosition: "0 0", webkitMaskPosition: "0 0" }, { maskPosition: "-560px 0", webkitMaskPosition: "-560px 0" }], { duration: 260, iterations: Infinity });

    // V flare: two blurred light wedges meeting below the lettering.
    const fx = 0.44 * W, fy = 0.8 * H;
    const flare = fullSvg(band, W, H);
    const defs = svgEl("defs", {}, flare);
    const blur = svgEl("filter", { id: `${id}-fb`, x: "-50%", y: "-50%", width: "200%", height: "200%" }, defs);
    svgEl("feGaussianBlur", { stdDeviation: Math.max(6, H * 0.02) }, blur);
    // Each arm: a soft wide glow, a bright yellow body and a white core.
    const arm = (topX, w) => `${fx - w * 0.4},${fy} ${topX - w},${0.12 * H} ${topX + w},${0.12 * H} ${fx + w * 0.4},${fy}`;
    const fg = svgEl("g", { filter: `url(#${id}-fb)` }, flare);
    for (const topX of [0.33 * W, 0.57 * W]) {
        svgEl("polygon", { points: arm(topX, 0.06 * W), fill: pal.flare, opacity: 0.55 }, fg);
        svgEl("polygon", { points: arm(topX, 0.026 * W), fill: pal.flare, opacity: 0.95 }, flare);
        svgEl("polygon", { points: arm(topX, 0.005 * W), fill: "#fff", opacity: 0.95 }, flare);
    }
    svgEl("ellipse", { cx: 0.3 * W, cy: 0.4 * H, rx: 0.22 * W, ry: 0.26 * H, fill: "#fff", opacity: 0.18, filter: `url(#${id}-fb)` }, flare);

    // Lightning crackling off the band's top-right edge.
    const bolts = fullSvg(stage, W, H, `filter:drop-shadow(0 0 5px ${pal.flare}) drop-shadow(0 0 12px #ffb000);`);
    for (let i = 0; i < 4; i++) {
        const t = rand(0.55, 0.95);
        const [ex, ey] = [W * t, H * (BAND.tl[1] + (BAND.tr[1] - BAND.tl[1]) * t)];
        svgEl("polyline", {
            points: boltPath(ex, ey, ex + rand(-0.12, 0.08) * W, ey - rand(0.08, 0.22) * H),
            fill: "none", stroke: i % 2 ? "#fff" : pal.flare, "stroke-width": rand(2, 5), "stroke-linejoin": "bevel",
        }, bolts);
    }
    bolts.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0.2 }, { opacity: 1 }, { opacity: 0.4 }, { opacity: 1 }],
        { duration: 600, iterations: Infinity, easing: "steps(1)" });

    // Ragged black ink along both edges, with blots and drips.
    const ink = fullSvg(stage, W, H);
    const idefs = svgEl("defs", {}, ink);
    const rough = svgEl("filter", { id: `${id}-ink`, x: "-10%", y: "-10%", width: "120%", height: "120%" }, idefs);
    svgEl("feTurbulence", { type: "fractalNoise", baseFrequency: "0.035 0.09", numOctaves: 3, seed: Math.floor(rand(1, 99)), result: "n" }, rough);
    svgEl("feDisplacementMap", { in: "SourceGraphic", in2: "n", scale: Math.max(18, H * 0.05), xChannelSelector: "R", yChannelSelector: "G" }, rough);
    const ig = svgEl("g", { filter: `url(#${id}-ink)`, fill: "#05060c", stroke: "#05060c" }, ink);
    const edge = (a, b, w) => {
        const [x0, y0] = pt(a), [x1, y1] = pt(b);
        svgEl("line", { x1: x0 - W * 0.05, y1: y0 - (y1 - y0) * 0.05, x2: x1 + W * 0.05, y2: y1 + (y1 - y0) * 0.05, "stroke-width": w, "stroke-linecap": "round" }, ig);
    };
    edge(BAND.tl, BAND.tr, H * 0.045);
    edge(BAND.bl, BAND.br, H * 0.04);
    const blot = (fx2, fy2, r) => svgEl("ellipse", { cx: fx2 * W, cy: fy2 * H, rx: r * H, ry: r * H * rand(0.6, 1), stroke: "none" }, ig);
    // Heavy ink at the top-right and bottom-left, as in V3.
    for (let i = 0; i < 7; i++) blot(rand(0.82, 1.02), rand(0.22, 0.48), rand(0.03, 0.09));
    for (let i = 0; i < 6; i++) blot(rand(-0.02, 0.14), rand(0.7, 0.86), rand(0.03, 0.08));
    for (let i = 0; i < 10; i++) {
        const t = rand(0, 1);
        const top = i % 2 === 0;
        const [a, b] = top ? [BAND.tl, BAND.tr] : [BAND.bl, BAND.br];
        blot(t, a[1] + (b[1] - a[1]) * t + (top ? rand(0, 0.03) : rand(-0.03, 0)), rand(0.006, 0.02));
    }
    for (let i = 0; i < 5; i++) {
        const t = rand(0.1, 0.9);
        const y = H * (BAND.tl[1] + (BAND.tr[1] - BAND.tl[1]) * t);
        svgEl("rect", { x: W * t, y, width: rand(3, 7), height: H * rand(0.03, 0.09), rx: 3, stroke: "none" }, ig);
    }

    // "Coun / ter" in black brush with a glowing aura.
    const letters = fullSvg(stage, 1600, 900, "will-change:transform;");
    letters.setAttribute("viewBox", "0 0 1600 900");
    letters.setAttribute("preserveAspectRatio", "xMinYMid slice");
    const ldefs = svgEl("defs", {}, letters);
    const aura = svgEl("filter", { id: `${id}-aura`, x: "-20%", y: "-20%", width: "140%", height: "140%" }, ldefs);
    svgEl("feGaussianBlur", { stdDeviation: 14 }, aura);
    const lg = svgEl("g", { transform: "rotate(-3 600 450)" }, letters);
    const word = (parent, extra) => {
        const t1 = svgEl("text", { x: 50, y: 500, "font-family": `${BRUSH_FAMILY}, 'Spell of Asia', cursive`, ...extra }, parent);
        const big = svgEl("tspan", { "font-size": 690 }, t1); big.textContent = "C";
        const rest = svgEl("tspan", { "font-size": 380, dx: -70 }, t1); rest.textContent = "oun";
        const t2 = svgEl("text", { x: 440, y: 705, "font-size": 330, "font-family": `${BRUSH_FAMILY}, 'Spell of Asia', cursive`, ...extra }, parent);
        t2.textContent = "ter";
    };
    const auraG = svgEl("g", { filter: `url(#${id}-aura)` }, lg);
    word(auraG, { fill: pal.aura, stroke: pal.aura, "stroke-width": 44, "stroke-linejoin": "round", opacity: 0.95 });
    word(auraG, { fill: "#fff", stroke: "#fff", "stroke-width": 20, "stroke-linejoin": "round", opacity: 0.75 });
    // Heavier strokes than the font alone, like V3's thick brush.
    word(lg, { fill: "#05060c", stroke: "#05060c", "stroke-width": 11, "stroke-linejoin": "round" });

    const flash = el("div", "position:absolute;inset:0;background:#fff;opacity:0;", root);
    return { root, stage, band, flare, letters, flash };
}

async function animateCutinIn(cutin, token, isMpd) {
    const { root, stage, letters, flash, flare } = cutin;
    if (reducedMotion()) {
        root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, fill: "forwards" });
        await token.delay(150);
        return;
    }
    // Burst out of the bottom-right corner (Mass Panic: slam in from the right).
    stage.style.transformOrigin = isMpd ? "100% 60%" : "100% 100%";
    stage.animate(isMpd
        ? [{ transform: "translateX(70%) scale(.55)" }, { transform: "translateX(-2%) scale(1.05)", offset: 0.75 }, { transform: "translateX(0) scale(1)" }]
        : [{ transform: "scale(.15)" }, { transform: "scale(1.06)", offset: 0.75 }, { transform: "scale(1)" }],
        { duration: 120, easing: "cubic-bezier(.2,.9,.3,1)", fill: "forwards" });
    letters.style.transformOrigin = "30% 55%";
    letters.animate([{ transform: "scale(1.22)" }, { transform: "scale(.98)", offset: 0.6 }, { transform: "scale(1)" }],
        { duration: 220, easing: "cubic-bezier(.2,.9,.3,1)", fill: "forwards" });
    await token.delay(110);
    flash.animate([{ opacity: 0.9 }, { opacity: 0 }], { duration: 110, fill: "forwards" });
    root.animate([
        { translate: "0 0" }, { translate: "-14px 9px" }, { translate: "11px -8px" }, { translate: "-8px 6px" },
        { translate: "6px -4px" }, { translate: "-3px 2px" }, { translate: "0 0" },
    ], { duration: 220, easing: "linear" });
    // The hold: slow push-in, the flare building up.
    letters.animate([{ scale: "1" }, { scale: "1.045" }], { duration: 1400, delay: 220, easing: "ease-out", fill: "forwards" });
    stage.animate([{ scale: "1" }, { scale: "1.025" }], { duration: 1400, delay: 120, easing: "ease-out", fill: "forwards" });
    flare.animate([{ opacity: 0.55, filter: "brightness(1)" }, { opacity: 1, filter: "brightness(1.35)" }],
        { duration: 1150, delay: 100, easing: "ease-in", fill: "forwards" });
}

// ── 5. Exit: ink, electric cracks, white tear, web cracks, triangles ────────
function inkMask(layer, pal) {
    const W = window.innerWidth, H = window.innerHeight;
    const id = `nsdr${++uid}`;
    const svg = fullSvg(layer, W, H, "position:fixed;");
    const defs = svgEl("defs", {}, svg);
    const rough = svgEl("filter", { id: `${id}-r`, x: "-20%", y: "-20%", width: "140%", height: "140%" }, defs);
    svgEl("feTurbulence", { type: "fractalNoise", baseFrequency: 0.02, numOctaves: 3, seed: Math.floor(rand(1, 99)), result: "n" }, rough);
    svgEl("feDisplacementMap", { in: "SourceGraphic", in2: "n", scale: Math.min(W, H) * 0.12, xChannelSelector: "R", yChannelSelector: "G" }, rough);
    // A big irregular blot over the middle of the screen.
    const cx = W * rand(0.42, 0.52), cy = H * rand(0.42, 0.55);
    const n = 20;
    const pts = Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        const r = Math.min(W, H) * rand(0.24, 0.6) * (Math.abs(Math.cos(a)) * 0.5 + 0.8);
        return [cx + Math.cos(a) * r * 1.35, cy + Math.sin(a) * r];
    });
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    let d = `M ${mid(pts[n - 1], pts[0]).join(" ")}`;
    for (let i = 0; i < n; i++) d += ` Q ${pts[i].join(" ")} ${mid(pts[i], pts[(i + 1) % n]).join(" ")}`;
    svgEl("path", { d: d + " Z", fill: "#000", filter: `url(#${id}-r)` }, svg);
    // Electric cracks crawling around the blot and along the edges.
    const ec = fullSvg(layer, W, H, `position:fixed;filter:drop-shadow(0 0 4px ${pal.crack}) drop-shadow(0 0 12px ${pal.crack});`);
    for (let i = 0; i < 28; i++) {
        const p = pts[i % n], q = pts[(i + 1) % n];
        const out = i < n ? 1.06 : rand(1.2, 1.6);
        const a = [cx + (p[0] - cx) * out, cy + (p[1] - cy) * out];
        const b = [cx + (q[0] - cx) * out, cy + (q[1] - cy) * out];
        const line = svgEl("polyline", {
            points: boltPath(a[0], a[1], b[0], b[1]), fill: "none",
            stroke: i % 3 ? pal.crack : pal.crackCore, "stroke-width": rand(1.5, 3.5), "stroke-linejoin": "bevel",
        }, ec);
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) * 1.4;
        line.style.strokeDasharray = `${len}`;
        line.style.strokeDashoffset = `${len}`;
        line.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: rand(160, 320), delay: rand(0, 380), fill: "forwards" });
    }
    ec.animate([{ opacity: 1 }, { opacity: 0.5 }, { opacity: 1 }, { opacity: 0.7 }, { opacity: 1 }], { duration: 650, easing: "steps(1)" });
    return [svg, ec];
}

function whiteTear(layer) {
    const W = window.innerWidth, H = window.innerHeight;
    const svg = fullSvg(layer, W, H, "position:fixed;");
    // A rough quadrilateral with torn, jagged sides covering most of the screen.
    const corners = [[0.02, 0.08], [0.9, 0.0], [0.98, 0.78], [0.08, 0.94]].map(([x, y]) => [x * W, y * H]);
    const pts = [];
    for (let i = 0; i < 4; i++) {
        const a = corners[i], b = corners[(i + 1) % 4];
        for (let k = 0; k < 9; k++) {
            const t = k / 9;
            const j = k ? rand(-1, 1) * Math.min(W, H) * 0.035 : 0;
            pts.push([a[0] + (b[0] - a[0]) * t + j, a[1] + (b[1] - a[1]) * t + j]);
        }
    }
    svgEl("polygon", { points: pts.map(p => p.join(",")).join(" "), fill: "#fff" }, svg);
    return svg;
}

function webCracks(layer) {
    const W = window.innerWidth, H = window.innerHeight;
    const svg = fullSvg(layer, W, H, "position:fixed;");
    const cx = W * 0.5, cy = H * 0.52;
    const reach = Math.hypot(W, H) * 0.7;
    const spokes = 16;
    const angles = Array.from({ length: spokes }, (_, i) => (i / spokes) * Math.PI * 2 + rand(-0.12, 0.12));
    const draw = (node, len, delay) => {
        node.style.strokeDasharray = `${len}`;
        node.style.strokeDashoffset = `${len}`;
        node.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 140, delay, easing: "ease-out", fill: "forwards" });
    };
    for (const a of angles) {
        const line = svgEl("polyline", { points: boltPath(cx, cy, cx + Math.cos(a) * reach, cy + Math.sin(a) * reach), fill: "none", stroke: "#000", "stroke-width": rand(5, 11), "stroke-linejoin": "bevel" }, svg);
        draw(line, reach * 1.3, 0);
    }
    for (const rr of [0.12, 0.26, 0.45]) {
        const ring = angles.map(a => [cx + Math.cos(a) * reach * rr * rand(0.85, 1.15), cy + Math.sin(a) * reach * rr * rand(0.85, 1.15)]);
        const p = svgEl("polygon", { points: ring.map(q => q.join(",")).join(" "), fill: "none", stroke: "#000", "stroke-width": rand(4, 8), "stroke-linejoin": "bevel" }, svg);
        draw(p, reach * rr * 7, 60);
    }
    return svg;
}

function triangleShatter(layer, reduce) {
    const W = window.innerWidth, H = window.innerHeight;
    const svg = fullSvg(layer, W, H, "position:fixed;");
    // Jitter ≤ 0.25 keeps every cell convex, so the shards tile without overlaps.
    const tris = shardTriangles(14, 8, W, H, 0.25);
    const cx = W * 0.5, cy = H * 0.52;
    const shades = ["#000", "#000", "#05060c", "#fff", "#e9ecff", "#c9cdf0"];
    let longest = 0;
    for (const t of tris) {
        const poly = svgEl("polygon", { points: t.map(p => p.map(v => v.toFixed(1)).join(",")).join(" "), fill: shades[Math.floor(Math.random() * shades.length)] }, svg);
        poly.style.transformBox = "fill-box";
        poly.style.transformOrigin = "center";
        const mx = (t[0][0] + t[1][0] + t[2][0]) / 3, my = (t[0][1] + t[1][1] + t[2][1]) / 3;
        const ang = Math.atan2(my - cy, mx - cx);
        const dist = rand(40, 240);
        // Most fall away fast; some linger and drift down over the Break card.
        const lingering = Math.random() < 0.12;
        const duration = lingering ? rand(1500, 2100) : rand(560, 820);
        const delay = Math.hypot(mx - cx, my - cy) / 7;
        longest = Math.max(longest, duration + delay);
        poly.animate(reduce
            ? [{ opacity: 1 }, { opacity: 0 }]
            : [
                { transform: "translate(0,0) rotate(0deg) scale(1)", opacity: 1 },
                { transform: `translate(${Math.cos(ang) * dist * 0.3}px,${Math.sin(ang) * dist * 0.3}px) rotate(${rand(-40, 40)}deg) scale(1.05)`, opacity: 1, offset: 0.2 },
                { transform: `translate(${Math.cos(ang) * dist}px,${Math.sin(ang) * dist + H * rand(0.35, 0.8)}px) rotate(${rand(-260, 260)}deg) scale(${rand(0.4, 0.9)})`, opacity: lingering ? 0.8 : 0 },
            ], { duration, delay, easing: "cubic-bezier(.4,.05,.7,1)", fill: "forwards" });
    }
    return { svg, longest };
}

// ── 6. Break card ───────────────────────────────────────────────────────────
function buildBreakCard(layer, pal) {
    const card = el("div", "position:fixed;inset:0;pointer-events:none;display:flex;align-items:center;justify-content:center;", layer);
    const wrap = el("div", "position:relative;transform:rotate(-4deg);", card);
    // Motion trail: a copy smeared sideways only (directional blur), dragging left.
    const fid = `nsdr${++uid}-smear`;
    const defs = svgEl("svg", { width: 0, height: 0 }, card);
    defs.style.cssText = "position:absolute;width:0;height:0;";
    const f = svgEl("filter", { id: fid, x: "-60%", y: "-20%", width: "220%", height: "140%" }, svgEl("defs", {}, defs));
    svgEl("feGaussianBlur", { stdDeviation: "38 1.5" }, f);
    const trail = el("div", `position:absolute;inset:0;font-family:"${BRUSH_FAMILY}","Spell of Asia",cursive;font-size:min(28vw,40vh);
        line-height:1;color:${pal.brk};opacity:0;filter:url(#${fid});transform-origin:100% 50%;`, wrap);
    trail.textContent = "Break";
    const word = el("div", `position:relative;font-family:"${BRUSH_FAMILY}","Spell of Asia",cursive;font-size:min(28vw,40vh);
        line-height:1;color:${pal.brk};letter-spacing:-.01em;
        text-shadow:0 0 14px ${pal.brkGlow},0 0 40px ${pal.brkGlow};clip-path:inset(-30% 100% -30% -10%);`, wrap);
    word.textContent = "Break";
    // The light streak that paints it on.
    const streak = el("div", `position:absolute;top:30%;height:40%;left:-30%;width:24%;border-radius:50%;
        background:radial-gradient(ellipse at center, #fff 0%, ${pal.brk} 40%, transparent 72%);filter:blur(6px);opacity:0;mix-blend-mode:screen;`, wrap);
    return { card, word, trail, streak };
}

async function playBreak(b, token, shards = null) {
    if (reducedMotion()) {
        b.word.style.clipPath = "none";
        await token.delay(900);
        return;
    }
    b.word.animate([{ clipPath: "inset(-30% 100% -30% -10%)" }, { clipPath: "inset(-30% -10% -30% -10%)" }],
        { duration: 380, easing: "cubic-bezier(.4,.1,.2,1)", fill: "forwards" });
    b.streak.animate([{ left: "-30%", opacity: 0 }, { left: "-5%", opacity: 1, offset: 0.15 }, { left: "105%", opacity: 0.9, offset: 0.85 }, { left: "120%", opacity: 0 }],
        { duration: 440, easing: "cubic-bezier(.4,.1,.2,1)", fill: "forwards" });
    b.trail.animate([{ opacity: 0, transform: "scaleX(1)" }, { opacity: 1, transform: "scaleX(1.35) translateX(-6%)", offset: 0.35 }, { opacity: 0.55, transform: "scaleX(1.2) translateX(-3%)" }],
        { duration: 900, delay: 120, easing: "ease-out", fill: "forwards" });
    b.word.animate([{ filter: "brightness(.85)" }, { filter: "brightness(1.35)" }], { duration: 700, delay: 380, easing: "ease-in", fill: "forwards" });
    await token.delay(1150);
    if (token.skipped) return;
    // Out: a horizontal smear; the last shards fade to black with it.
    shards?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
    for (const node of [b.word, b.trail]) {
        node.animate([{ transform: "scaleX(1)", opacity: 1, filter: "blur(0)" }, { transform: "scaleX(1.25)", opacity: 0, filter: "blur(10px)" }],
            { duration: 360, easing: "ease-in", fill: "forwards" });
    }
    await token.delay(320);
}

// ── Orchestration ───────────────────────────────────────────────────────────
export async function playRefuteSequence({
    weakPointEl = null,
    statementEl = null,
    impactX = null,
    impactY = null,
    isMpd = false,
    playSfx = null,
    playVoice = null,
    // Optional replacement for the DOM glyph shatter (the 3D debate text
    // shatters itself in the scene).
    shatter = null,
    // V-Refute: the shot struck the V-Point, so a red "V" slams onto the cut-in.
    vStamp = false,
    // Mass Panic: CSS clip-path of the panel that was hit; it cracks into
    // lasers and glass before the Counter cut-in.
    panelClip = null,
} = {}) {
    loadBrushFont();
    const token = createSkipToken();
    const release = pushSkippable({ kind: "sequence", skip: () => token.skip() });
    const pal = palette(isMpd);
    const reduce = reducedMotion();

    const W = window.innerWidth, H = window.innerHeight;
    let x = impactX, y = impactY;
    if ((x == null || y == null) && weakPointEl) {
        const r = weakPointEl.getBoundingClientRect();
        x = r.left + r.width / 2;
        y = r.top + r.height / 2;
    }
    if (!Number.isFinite(x)) x = W / 2;
    if (!Number.isFinite(y)) y = H / 2;

    const layer = el("div", `position:fixed;inset:0;z-index:${Z};pointer-events:auto;cursor:none;overflow:hidden;`, document.body);
    layer.id = "dangan-nsd-refute";
    const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
    layer.addEventListener("mousedown", stop);
    layer.addEventListener("click", stop);

    let skipArmed = false;
    const onSkipInput = (e) => {
        if (!skipArmed) return;
        if (e.type === "keydown" && e.key === "Escape") return; // the registry handles Escape
        token.skip();
    };
    window.addEventListener("keydown", onSkipInput, true);
    layer.addEventListener("pointerdown", onSkipInput);

    try {
        // 1. Impact + hit-stop
        const flash = el("div", "position:fixed;inset:0;background:#fff;pointer-events:none;", layer);
        flash.animate([{ opacity: 0.95 }, { opacity: 0 }], { duration: 160, easing: "ease-out", fill: "forwards" });
        weakPointEl?.animate?.([
            { translate: "0 0" }, { translate: "-6px 3px" }, { translate: "5px -4px" }, { translate: "-3px 2px" }, { translate: "0 0" },
        ], { duration: 160 });
        await token.delay(170);

        // 2 + 3. Spark, dim, drifting fragments (Mass Panic: the panel cracks too)
        let dim = null;
        if (!token.skipped) {
            dim = dimScene(layer, pal, typeof shatter === "function");
            if (typeof shatter === "function") shatter(x, y);
            else if (!reduce) shatterStatement(statementEl, x, y, layer, pal);
            else if (statementEl) statementEl.style.visibility = "hidden";
            impactSpark(layer, x, y);
            if (isMpd && panelClip && !reduce) panelBreak(layer, panelClip, x, y);
            await token.delay(isMpd ? (panelClip ? 820 : 650) : 950);
        }

        // 4. Counter cut-in
        let cutin = null;
        if (!token.skipped) {
            await Promise.race([brushFontPromise, new Promise(r => setTimeout(r, 200))]);
            playSfx?.("countersfx");
            cutin = buildCutin(layer, { isMpd });
            await animateCutinIn(cutin, token, isMpd);
            if (vStamp) slamV(layer);
            playVoice?.();
            skipArmed = true;
            await token.delay(1150);
        }

        // 5. Exit: hard cut to ink and electric cracks, a white tear, web
        //    cracks, then the screen breaks into triangles.
        if (!token.skipped) {
            cutin?.root.remove();
            if (dim) dim.style.opacity = "1";
            const inked = inkMask(layer, pal);
            await token.delay(650);
            if (!token.skipped) {
                const tear = whiteTear(layer);
                await token.delay(100);
                tear.remove();
            }
            let web = null;
            if (!token.skipped) {
                web = webCracks(layer);
                await token.delay(170);
            }
            if (!token.skipped) {
                // The screen breaks: behind the triangles there's only black.
                el("div", "position:fixed;inset:0;background:#000;pointer-events:none;", layer);
                inked.forEach(n => n.remove());
                web?.remove();
                playSfx?.("screenbreak");
                const shat = triangleShatter(layer, reduce);
                await token.delay(420);

                // 6. Break, while the last shards fall
                if (!token.skipped) {
                    await brushFontPromise;
                    const b = buildBreakCard(layer, pal);
                    layer.appendChild(shat.svg); // lingering shards stay in front
                    await playBreak(b, token, shat.svg);
                }
            }
        }
    } finally {
        window.removeEventListener("keydown", onSkipInput, true);
        release();
        layer.style.pointerEvents = "none";
        try {
            await layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: token.skipped ? 160 : 260, fill: "forwards" }).finished;
        } catch { /* element removed */ }
        layer.remove();
    }
}
