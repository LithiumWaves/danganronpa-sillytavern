// vfx/closingArgumentArt.js
//
// The Closing Argument's drawing kit, shared by the minigame
// (vfx/closingArgument.js) and the playback (vfx/closingArgumentPlayback.js),
// so a page looks the same in both: comic pages cut into V3-style polygon
// cells (trial/closingArgument.js PAGE_LAYOUTS), manga-dressed panel art
// composed from sprites, backgrounds and items, and the HUD's inline SVG
// pieces (paint splats, hearts, the STOCK arrow, lightning tails, chains).
// Everything is drawn here: no game assets.

import { pickPageLayout } from "../trial/closingArgument.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Single-quoted (and apostrophes encoded) so it can sit in a style="" attribute.
const svgUrl = (svg) => `url('data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, " ")).replace(/'/g, "%27")}')`;

function hash(s) {
    let h = 2166136261;
    for (const ch of String(s ?? "")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return h >>> 0;
}
function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

// ── SVG pieces ─────────────────────────────────────────────────────────
// A torn white paint splat with a cyan spray glow (the banner, the title
// card, "Start!"), as a CSS url(). `ink` adds black ink drops.
export function splatSvg({ seed = 1, glow = "#3fd6ff", fill = "#fff", ink = false } = {}) {
    const r = rng(seed);
    // Torn paper: a wide, angular outline with a few deep notches and
    // spikes, like V3's title and banner splats.
    const pts = [];
    const n = 26;
    for (let i = 0; i < n; i += 1) {
        const a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.12;
        const roll = r();
        const jag = roll < 0.18 ? 0.62 + r() * 0.1 : roll > 0.85 ? 1.04 + r() * 0.08 : 0.86 + r() * 0.12;
        const sq = Math.cos(a), sn = Math.sin(a);
        // Squarer than an ellipse: push the corners out.
        const k = 1 / Math.max(Math.abs(sq) ** 0.6, Math.abs(sn) ** 0.6, 0.0001) ** 0.35;
        pts.push([200 + sq * 190 * jag * Math.min(k, 1.12), 100 + sn * 88 * jag * Math.min(k, 1.12)]);
    }
    const poly = pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
    let spray = "";
    for (let i = 0; i < 70; i += 1) {
        const a = r() * Math.PI * 2, d = 0.95 + r() * 0.3;
        spray += `<circle cx="${(200 + Math.cos(a) * 192 * d).toFixed(1)}" cy="${(100 + Math.sin(a) * 92 * d).toFixed(1)}" r="${(0.6 + r() * 2.4).toFixed(1)}" fill="${glow}" opacity="${(0.4 + r() * 0.6).toFixed(2)}"/>`;
    }
    let drops = "";
    if (ink) for (let i = 0; i < 9; i += 1) drops += `<circle cx="${(250 + r() * 90).toFixed(1)}" cy="${(15 + r() * 30).toFixed(1)}" r="${(1 + r() * 5).toFixed(1)}" fill="#111"/>`;
    return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -20 420 240" preserveAspectRatio="none">
        <defs><filter id="g" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7"/></filter>
        <filter id="r"><feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed="${seed}"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter></defs>
        <polygon points="${poly}" fill="${glow}" filter="url(#g)" opacity="0.95"/>${spray}
        <polygon points="${poly}" fill="${fill}" filter="url(#r)"/>${drops}</svg>`);
}

// A spiky white starburst (behind the hearts and "PANEL").
export function burstSvg({ seed = 3, fill = "#fff", spikes = 22 } = {}) {
    const r = rng(seed);
    const pts = [];
    for (let i = 0; i < spikes * 2; i += 1) {
        const a = (i / (spikes * 2)) * Math.PI * 2;
        const d = i % 2 ? 0.62 + r() * 0.1 : 0.9 + r() * 0.1;
        pts.push(`${(100 + Math.cos(a) * 98 * d).toFixed(1)},${(50 + Math.sin(a) * 48 * d).toFixed(1)}`);
    }
    return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" preserveAspectRatio="none"><polygon points="${pts.join(" ")}" fill="${fill}"/></svg>`);
}

const HEART_PATH = "M12 21.5C9 19.6 1.5 14.6 1.5 8.4 1.5 5 4.1 2.5 7.2 2.5c2.1 0 3.8 1.1 4.8 2.7 1-1.6 2.7-2.7 4.8-2.7 3.1 0 5.7 2.5 5.7 5.9 0 6.2-7.5 11.2-10.5 13.1z";
export function heartHtml(lost = false) {
    const id = `h${Math.random().toString(36).slice(2, 8)}`;
    return `<svg class="ca-heart${lost ? " is-lost" : ""}" viewBox="0 0 24 24" aria-hidden="true">
        <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${lost ? "#5a4652" : "#ffb2ec"}"/><stop offset="0.55" stop-color="${lost ? "#3a2a33" : "#ff4fc6"}"/><stop offset="1" stop-color="${lost ? "#2a1d25" : "#e0168f"}"/></linearGradient></defs>
        <path d="${HEART_PATH}" fill="url(#${id})" stroke="#fff" stroke-width="2.2" paint-order="stroke"/>
        <path d="${HEART_PATH}" fill="none" stroke="#5a0b3e" stroke-width="0.7"/>
        ${lost ? "" : '<ellipse cx="7.6" cy="7" rx="2.6" ry="1.6" fill="#fff" opacity="0.75" transform="rotate(-25 7.6 7)"/>'}
    </svg>`;
}

// The STOCK column's big blue arrow pointing up.
export const STOCK_ARROW = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 300" preserveAspectRatio="none">
    <defs><pattern id="d" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.3" fill="#5c8cff" opacity="0.55"/></pattern></defs>
    <polygon points="50,2 98,58 70,58 70,298 30,298 30,58 2,58" fill="#1c45d8" stroke="#0a1a5c" stroke-width="4"/>
    <polygon points="50,14 84,52 62,52 62,290 38,290 38,52 16,52" fill="url(#d)"/></svg>`);

// A zigzag "lightning" tail (the panel card → name box, the question → the blank).
export function zigSvg(fill = "#ffe14a", stroke = "#111") {
    return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40" preserveAspectRatio="none"><polygon points="0,6 30,14 22,2 60,22 28,18 36,38 0,20" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/></svg>`);
}

export const CHAINS = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 140" preserveAspectRatio="none">
    <g fill="none" stroke="#d9d9d9" stroke-width="7"><path d="M-10 30 L210 110"/><path d="M-10 115 L210 25"/></g>
    <g fill="none" stroke="#9a9a9a" stroke-width="4">${Array.from({ length: 11 }, (_, i) => `<ellipse cx="${i * 20}" cy="${30 + i * 7.3}" rx="11" ry="6" transform="rotate(20 ${i * 20} ${30 + i * 7.3})"/><ellipse cx="${i * 20}" cy="${115 - i * 8.2}" rx="11" ry="6" transform="rotate(-22 ${i * 20} ${115 - i * 8.2})"/>`).join("")}</g>
    <g transform="translate(78 44)"><path d="M10 26 V16 a14 14 0 0 1 28 0 V26" fill="none" stroke="#bbb" stroke-width="7"/><rect x="0" y="24" width="48" height="38" rx="5" fill="#cfcfcf" stroke="#555" stroke-width="3"/><circle cx="24" cy="40" r="5" fill="#555"/><rect x="22" y="42" width="4" height="10" fill="#555"/></g></svg>`);

export const CHECK = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M14 52 L40 76 L88 18" fill="none" stroke="#c40f72" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 52 L40 76 L88 18" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/></svg>`);

// ── Panel art ──────────────────────────────────────────────────────────
const SFX_COLOURS = [
    { fill: "#2a63ff", stroke: "#fff" },
    { fill: "#ff2626", stroke: "#2a0000" },
    { fill: "#ffe23a", stroke: "#1a1000" },
    { fill: "#b8d4ff", stroke: "#0d1d4a" },
    { fill: "#ff3fb2", stroke: "#fff" },
];
const BURSTS = [
    "repeating-conic-gradient(from 0deg at 30% 50%, #ff5a1f 0 4deg, #ffb32e 4deg 9deg)",
    "repeating-conic-gradient(from 0deg at 50% 60%, #1e3fbf 0 3deg, #4f7bff 3deg 7deg)",
    "repeating-conic-gradient(from 0deg at 60% 40%, #5b1c8f 0 4deg, #9a4bff 4deg 8deg)",
    "repeating-conic-gradient(from 0deg at 50% 50%, #c9c9c9 0 3deg, #f4f4f4 3deg 8deg)",
];

// `resolved` is what resolveArt() found: { bg, item, gen, sprites: [{ name, url, silhouette }] }.
// `unmask` shows the culprit's face (the finale). `caption` adds a narration box.
export function renderPanelArt(art = {}, resolved = {}, { caption = "", unmask = false, sfx = true } = {}) {
    const kind = art.kind || "text";
    const seed = hash(`${art.ref}|${art.imagePrompt}|${art.sfx}`);
    const parts = [];
    if (resolved.gen) {
        parts.push(`<img class="ca-a-gen" src="${esc(resolved.gen)}" alt="">`);
    } else if (kind === "sprite" || kind === "silhouette") {
        const sprites = (resolved.sprites || []).filter((s) => s.url);
        parts.push(resolved.bg
            ? `<img class="ca-a-bg is-behind" src="${esc(resolved.bg)}" alt="">`
            : `<div class="ca-a-burst" style="background:${BURSTS[seed % 3]}"></div>`);
        if (sprites.length) {
            parts.push(`<div class="ca-a-cast shot-${esc(art.shot || "medium")} n-${sprites.length}">${sprites.map((s) => {
                const sil = s.silhouette && !unmask;
                return `<div class="ca-a-fig${sil ? " is-sil" : ""}"><img src="${esc(s.url)}" alt="">${sil ? '<i class="ca-a-eye l"></i><i class="ca-a-eye r"></i>' : ""}</div>`;
            }).join("")}</div>`);
        } else {
            parts.push(`<div class="ca-a-cast shot-${esc(art.shot || "medium")} n-1"><div class="ca-a-fig is-sil is-generic"><b></b><i class="ca-a-eye l"></i><i class="ca-a-eye r"></i></div></div>`);
        }
    } else if (kind === "location") {
        parts.push(resolved.bg ? `<img class="ca-a-bg" src="${esc(resolved.bg)}" alt="">` : `<div class="ca-a-burst" style="background:${BURSTS[3]}"></div><div class="ca-a-word">${esc(art.ref)}</div>`);
    } else if (kind === "item") {
        parts.push(`<div class="ca-a-burst is-item" style="background:${BURSTS[3]}"></div>`);
        parts.push(resolved.item ? `<img class="ca-a-item" src="${esc(resolved.item)}" alt="">` : `<div class="ca-a-word is-item">${esc(art.ref)}</div>`);
    } else {
        parts.push(`<div class="ca-a-tone"></div>${art.ref ? `<div class="ca-a-word">${esc(art.ref)}</div>` : ""}`);
    }
    parts.push('<div class="ca-a-screen"></div>');
    if (sfx && art.sfx) {
        const c = SFX_COLOURS[seed % SFX_COLOURS.length];
        const rot = ((seed >> 3) % 30) - 15;
        parts.push(`<div class="ca-a-sfx" style="--sfx-fill:${c.fill};--sfx-stroke:${c.stroke};--sfx-rot:${rot}deg">${esc(art.sfx)}</div>`);
    }
    if (caption) parts.push(`<div class="ca-a-cap">${esc(caption)}</div>`);
    return `<div class="ca-art kind-${esc(kind)}">${parts.join("")}</div>`;
}

// ── Pages ──────────────────────────────────────────────────────────────
// A cell's box (left, top, width, height in page %) and its polygon
// relative to that box, so the art inside covers just the cell.
function cellBox(poly) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
    const clip = poly.map(([x, y]) => `${(((x - x0) / w) * 100).toFixed(2)}% ${(((y - y0) / h) * 100).toFixed(2)}%`).join(",");
    return { x0, y0, w, h, clip };
}

// One comic page: `solved` is the panel placed in its blank (or null).
// Options: `captions` (minigame: the frames' captions), `act` (an act
// title on the first cell), `hidden` (every cell starts hidden: the
// playback reveals them), `unmask` (the culprit's face).
export function renderPage(comic, index, { solved = null, captions = false, act = 0, hidden = false, unmask = false, sfx = true } = {}) {
    const page = comic.pages[index];
    const layout = pickPageLayout(page, index);
    const cells = layout.cells.map((poly, c) => {
        const { x0, y0, w, h, clip } = cellBox(poly);
        const style = `left:${x0}%;top:${y0}%;width:${w}%;height:${h}%;clip-path:polygon(${clip})`;
        let inner;
        let cls = "ca-cell";
        if (c === layout.blank) {
            if (solved) {
                cls += " is-blank is-solved";
                inner = renderPanelArt(solved.art, solved.art._resolved, { caption: captions ? solved.name : "", unmask, sfx });
            } else {
                cls += " is-blank";
                inner = '<div class="ca-q"><span>?</span></div>';
            }
        } else {
            const f = page.frames[layout.frameOf[c]];
            inner = f ? renderPanelArt(f.art, f.art._resolved, { caption: captions ? f.caption : "", unmask, sfx }) : '<div class="ca-art kind-text"><div class="ca-a-tone"></div></div>';
        }
        const actTag = act && c === 0 ? `<div class="ca-act">Act.${act}</div>` : "";
        return `<div class="${cls}${hidden ? " is-hidden" : ""}" data-cell="${c}" style="${style}">${inner}${actTag}</div>`;
    }).join("");
    return `<div class="ca-comicpage" data-page="${index}">${cells}</div>`;
}

// Whether a page opens an act (its title goes on the first cell).
export function opensAct(comic, index) {
    return index === 0 || comic.pages[index].act !== comic.pages[index - 1].act;
}
