// Hangman's Gambit, DR1 and DR2 versions. V3's (hidden orbs, a spotlight,
// the Stock) is hangmansGambit.js; index.js picks one by the Trial minigame
// style setting or `/hangmansgambit style=`.
//
// The look follows gameplay footage of both games.
// - DR1 (Makoto's mind): the player's black silhouette with a cyan rim, in a
//   blue starfield with purple rings. Letters appear at the head as spinning
//   orange sigils, become glossy red / yellow / orange balls and drift outward,
//   growing as they come closer. Some letters are shown from the start
//   (SCHIZO began as ??HI??). "Letters Left" and the count top-left; the timer
//   (m:ss:mmm), pink hearts (Influence) and stars (Focus) top-right; the
//   blanks bottom-left on a cyan line (the next one glows cyan); HELP
//   bottom-right. Shoot the next letter; any other costs Influence and 3 s.
// - DR2 (Hajime's mind): a blue grid over a nebula with scan lines sweeping
//   across. Every letter is a glossy gem with its own shape and colour (A a
//   pink pentagon, E an orange diamond, L a red hexagon, P a green star, R a
//   blue circle, W a purple clover) and spins as it drifts in from an edge.
//   The score top-left; the timer, a pink Influence bar and a cyan Focus bar
//   top-right with "Display Question" under them; the answer bottom-left
//   (white serif letters, the next blank a cyan box); STOCK bottom-right.
//   Click a small letter to put it in the Stock, click again to send it out
//   where you aim (onto its twin to merge). Two of the same letter merge into
//   a big gem; click a big gem to fill the next blank. Different letters
//   crash and explode. Right-click or X destroys a big gem.
// Hold Shift to concentrate: letters slow down while Focus drains.
// The rules live in hangmansGambitCore.js.

import { attachCursorSway } from "./cursorSway.js";
import { promptMinigameTutorial, destroyMinigameGuideUi } from "../core/onboarding/minigameGuides.js";
import { beginMinigame } from "../core/skip/skipRegistry.js";
import { HG_EFFECTS_CSS, showHangmanGotItBanner } from "./hangmansGambit.js";
import {
    normalizeAnswer, answerSlots, letterTargets, nextBlankIndex, nextNeededLetter, buildLetterPool,
    classicPreset, pickDr1Letter, pickDr2Wave, edgeSpawn, twinOf, circlesTouch, isGone,
    resolveCollision, mergedLetter, placeLetter, pickRevealed, dr2GemFor, DR1_COLORS, pathsClash,
} from "./hangmansGambitCore.js";

const HGC_ID    = "dangan-hgc-overlay";
const HGC_STYLE = "dangan-hgc-style";

const DR1_TIME_PENALTY_MS = 3000;
const CONC_SLOW  = 0.4;   // letter speed while concentrating
const CONC_TIMER = 0.5;   // timer speed while concentrating
const CRASH_COOLDOWN_MS = 2500; // DR2: crashes this close together cost Influence once
const DR1_SIGIL_S = 0.55; // how long a DR1 letter spins as a sigil before it's a ball
const DR1_LIFE_S  = 6;    // a DR1 letter fades out after this long

const GEM_HEX = {
    pink: ["#ffb3e2", "#ff4fb8", "#8e1563"],
    orange: ["#ffd29a", "#ff8a1f", "#a33f00"],
    red: ["#ff9a9a", "#e8262c", "#7a0c10"],
    green: ["#b6f5a8", "#2fc23a", "#0d5e16"],
    blue: ["#a9ccff", "#2f7bff", "#0d2f80"],
    purple: ["#e2b8ff", "#a447e0", "#4f1478"],
    yellow: ["#fff3a6", "#e6c21b", "#7d6100"],
};

function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function pad(n, w) { return String(Math.floor(n)).padStart(w, "0"); }

// DR1 shows m:ss:mmm, DR2 mm:ss:mmm.
function fmtTime(ms, mode) {
    const t = Math.max(0, ms);
    const m = Math.floor(t / 60000), s = Math.floor((t % 60000) / 1000), x = Math.floor(t % 1000);
    return `${mode === "dr2" ? pad(m, 2) : m}:${pad(s, 2)}:${pad(x, 3)}`;
}

function polygon(n, r, start = -90) {
    return Array.from({ length: n }, (_, k) => {
        const a = (start + (360 / n) * k) * Math.PI / 180;
        return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
    }).join(" ");
}

function star(points, outer, inner) {
    return Array.from({ length: points * 2 }, (_, k) => {
        const r = k % 2 ? inner : outer;
        const a = (-90 + (180 / points) * k) * Math.PI / 180;
        return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
    }).join(" ");
}

// One gem's shape, filled with that colour's gradient.
function gemShapeSvg(shape, color) {
    const fill = `url(#hgc-g-${color})`;
    const attrs = `fill="${fill}" stroke="rgba(255,255,255,0.55)" stroke-width="2.5" stroke-linejoin="round"`;
    let body;
    if (shape === "pentagon")     body = `<polygon points="${polygon(5, 47)}" ${attrs}/>`;
    else if (shape === "hexagon") body = `<polygon points="${polygon(6, 47, 0)}" ${attrs}/>`;
    else if (shape === "diamond") body = `<polygon points="0,-49 49,0 0,49 -49,0" ${attrs}/>`;
    else if (shape === "star")    body = `<polygon points="${star(6, 49, 34)}" ${attrs}/>`;
    else if (shape === "clover")  body = `<path d="M-14,-24 A20,20 0 0 1 14,-24 A20,20 0 0 1 24,-14 A20,20 0 0 1 24,14 A20,20 0 0 1 14,24 A20,20 0 0 1 -14,24 A20,20 0 0 1 -24,14 A20,20 0 0 1 -24,-14 A20,20 0 0 1 -14,-24 Z" ${attrs}/>`;
    else                          body = `<circle r="45" ${attrs}/>`;
    return `<svg class="hgc-gem-svg" viewBox="-52 -52 104 104" aria-hidden="true">${body}<ellipse cx="-14" cy="-20" rx="18" ry="9" fill="rgba(255,255,255,0.32)" transform="rotate(-30 -14 -20)"/></svg>`;
}

function gradientDefs() {
    const grads = Object.entries(GEM_HEX).map(([name, [hi, mid, lo]]) => `
        <radialGradient id="hgc-g-${name}" gradientUnits="userSpaceOnUse" cx="-16" cy="-18" r="72">
            <stop offset="0" stop-color="${hi}"/><stop offset="0.45" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/>
        </radialGradient>`).join("");
    return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${grads}</defs></svg>`;
}

function buildStyles() {
    return `
#${HGC_ID} {
    position: fixed; inset: 0; z-index: 2147483645;
    overflow: hidden; opacity: 0; transition: opacity 280ms ease;
    font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #fff;
    pointer-events: none; user-select: none; touch-action: none;
}
#${HGC_ID}.hgc-on { opacity: 1; pointer-events: auto; }
#${HGC_ID}.hgc-on, #${HGC_ID}.hgc-on * { cursor: none !important; }
#${HGC_ID} .hgc-layer { position: absolute; inset: 0; pointer-events: none; }
.hgc-field { position: absolute; inset: 0; z-index: 3; }
.hgc-glyph {
    font-family: "Times New Roman", Georgia, "Liberation Serif", serif; font-weight: 400; line-height: 1;
    color: #fff;
    text-shadow: -1px -1px 0 #1a1a1a, 1px -1px 0 #1a1a1a, -1px 1px 0 #1a1a1a, 1px 1px 0 #1a1a1a, 0 0 4px rgba(0,0,0,0.6);
}

/* ═══════════ DR1 ═══════════ */
#${HGC_ID}[data-style="dr1"] {
    background:
        radial-gradient(ellipse 45% 55% at 50% 42%, rgba(40, 170, 230, 0.55), transparent 70%),
        radial-gradient(ellipse 70% 60% at 30% 30%, rgba(30, 90, 200, 0.45), transparent 75%),
        radial-gradient(ellipse 60% 50% at 80% 70%, rgba(90, 40, 170, 0.35), transparent 75%),
        #020a26;
}
.hgc-stars {
    background:
        radial-gradient(2px 2px at 10% 20%, #fff 50%, transparent 52%),
        radial-gradient(1.5px 1.5px at 30% 70%, #cfefff 50%, transparent 52%),
        radial-gradient(2.5px 2px at 70% 30%, #fff 50%, transparent 52%),
        radial-gradient(1.5px 1.5px at 85% 80%, #bfe8ff 50%, transparent 52%),
        radial-gradient(2px 1.5px at 55% 55%, #fff 50%, transparent 52%),
        radial-gradient(1px 1px at 20% 90%, #fff 50%, transparent 52%);
    background-size: 220px 220px;
    transform-origin: 50% 42%;
    animation: hgcWarp 6s linear infinite;
}
.hgc-stars.hgc-stars-b { background-size: 170px 170px; animation-delay: -3s; }
@keyframes hgcWarp { from { transform: scale(1); opacity: 0; } 20% { opacity: 0.9; } to { transform: scale(2.4); opacity: 0; } }
.hgc-ring {
    position: absolute; left: 50%; top: 42%; width: 62vmin; height: 62vmin;
    border-radius: 50%; border: 2px solid rgba(150, 110, 255, 0.55);
    box-shadow: 0 0 18px rgba(130, 90, 255, 0.35), inset 0 0 18px rgba(130, 90, 255, 0.25);
    transform: translate(-50%, -50%) scale(0.5); opacity: 0;
    animation: hgcRing 5s ease-out infinite;
}
.hgc-ring:nth-child(2) { animation-delay: -1.7s; }
.hgc-ring:nth-child(3) { animation-delay: -3.4s; }
@keyframes hgcRing { 0% { transform: translate(-50%, -50%) scale(0.45); opacity: 0; } 25% { opacity: 0.9; } 100% { transform: translate(-50%, -50%) scale(1.9); opacity: 0; } }
.hgc-sil {
    position: absolute; left: 50%; bottom: -4%; height: 84%; transform: translateX(-50%);
    z-index: 2; pointer-events: none; object-fit: contain;
    filter: brightness(0) drop-shadow(0 0 1.5px rgba(120, 235, 255, 0.95)) drop-shadow(0 0 10px rgba(60, 190, 255, 0.55));
}
.hgc-sil-fallback {
    position: absolute; left: 50%; bottom: 0; height: 80%; transform: translateX(-50%); z-index: 2;
    filter: drop-shadow(0 0 1.5px rgba(120, 235, 255, 0.95)) drop-shadow(0 0 10px rgba(60, 190, 255, 0.55));
}
#${HGC_ID}[data-style="dr1"] .hgc-ball {
    position: absolute; left: 0; top: 0; width: 100px; height: 100px; margin: -50px 0 0 -50px;
    display: flex; align-items: center; justify-content: center; border-radius: 50%;
    will-change: transform, opacity;
}
.hgc-ball > .hgc-glyph { font-size: 62px; position: relative; z-index: 1; }
.hgc-ball::before {
    content: ""; position: absolute; inset: 0; border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, var(--hi) 0%, var(--mid) 45%, var(--lo) 100%);
    box-shadow: 0 0 22px var(--mid), 0 0 6px var(--hi);
    transition: opacity 250ms, transform 250ms;
}
.hgc-ball::after {
    content: ""; position: absolute; inset: -6px; border-radius: 50%;
    border: 3px solid rgba(255, 170, 60, 0.95); border-left-color: transparent; border-right-color: rgba(255, 220, 120, 0.8);
    box-shadow: 0 0 16px rgba(255, 140, 30, 0.9), inset 0 0 12px rgba(255, 140, 30, 0.6);
    opacity: 0; transition: opacity 250ms;
}
.hgc-ball.hgc-sigil::before { opacity: 0; transform: scale(0.6); }
.hgc-ball.hgc-sigil::after { opacity: 1; animation: hgcSpin 0.5s linear infinite; }
.hgc-ball.hgc-sigil > .hgc-glyph { color: #ffd9a0; text-shadow: 0 0 10px #ff8a1f, 0 0 20px #ff5a00; animation: hgcSpinGlyph 0.55s ease-out; }
@keyframes hgcSpin { to { transform: rotate(360deg); } }
@keyframes hgcSpinGlyph { from { transform: rotate(-200deg) scale(0.5); } to { transform: none; } }
.hgc-ball.hgc-hover::before { box-shadow: 0 0 30px #fff, 0 0 12px var(--hi); }

.hgc-dr1-tl { position: absolute; top: 3.5%; left: 0; z-index: 6; }
.hgc-pill {
    background: linear-gradient(180deg, #2a8cff 0%, #0b56d6 55%, #0843a8 100%);
    border: 2px solid #031a4a; box-shadow: 0 0 0 1px rgba(120, 190, 255, 0.5) inset, 0 2px 6px rgba(0, 0, 0, 0.6);
    font-weight: 800; color: #fff; text-shadow: 0 0 2px #00163f, 1px 1px 0 #00163f;
}
.hgc-ll-bar { width: min(36vw, 380px); padding: 3px 18px; border-left: none; border-radius: 0 999px 999px 0; font-size: clamp(12px, 1.6vw, 17px); letter-spacing: 0.5px; }
.hgc-ll-count {
    margin: 4px 0 0 18px; font-family: "Arial Black", Impact, sans-serif; font-weight: 900;
    font-size: clamp(36px, 6vw, 62px); line-height: 1;
    color: #fff; -webkit-text-stroke: 2px #0b2a66; text-shadow: 2px 3px 0 #06173d, 0 0 10px rgba(120, 200, 255, 0.6);
}
.hgc-dr1-tr { position: absolute; top: 3.5%; right: 0; z-index: 6; display: flex; flex-direction: column; align-items: flex-end; }
.hgc-time-pill {
    min-width: min(26vw, 260px); text-align: right; padding: 2px 18px 2px 30px;
    border-right: none; border-radius: 999px 0 0 999px;
    font-family: "Arial Black", "Segoe UI", sans-serif; font-size: clamp(16px, 2.6vw, 28px); letter-spacing: 1px;
}
.hgc-gauge-line { position: relative; height: 18px; width: min(40vw, 430px); margin-top: 4px; display: flex; justify-content: flex-end; align-items: center; padding-right: 16px; gap: 2px; }
.hgc-gauge-line::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 3px; transform: translateY(-50%); }
.hgc-hearts::before { background: linear-gradient(90deg, transparent, #c13cff 30%, #ff5ad2); box-shadow: 0 0 8px #e04cff; }
.hgc-stars-line::before { background: linear-gradient(90deg, transparent, #18a8c8 30%, #4fe6ff); box-shadow: 0 0 8px #2fd0ff; }
.hgc-heart, .hgc-star { position: relative; font-size: 15px; line-height: 1; }
.hgc-heart { color: #ff7ce0; text-shadow: 0 0 6px #ff3fc8; }
.hgc-heart.hgc-lost { color: rgba(255, 140, 225, 0.25); text-shadow: none; }
.hgc-star { color: #9ff4ff; text-shadow: 0 0 6px #2fd0ff; }
.hgc-star.hgc-dim { color: rgba(160, 240, 255, 0.22); text-shadow: none; }
#${HGC_ID}.hgc-conc .hgc-star:not(.hgc-dim) { color: #fff6a8; text-shadow: 0 0 8px #ffd34f; }

.hgc-dr1-blanks {
    position: absolute; left: 4.5%; right: 0; bottom: 12%; z-index: 6; display: flex; align-items: center;
}
.hgc-dr1-blanks::after {
    content: ""; flex: 1 1 auto; height: 2px; margin-left: 8px;
    background: linear-gradient(90deg, #3fd8ff, rgba(63, 216, 255, 0.4)); box-shadow: 0 0 6px #2fc8ff;
}
.hgc-tiles { display: flex; gap: clamp(3px, 0.8vw, 8px); flex-wrap: nowrap; }
.hgc-tile {
    width: var(--tile); height: var(--tile);
    display: flex; align-items: center; justify-content: center;
    background: linear-gradient(180deg, #0e2a2c, #061416); border: 2px solid #2f6d64; border-radius: 4px;
    box-shadow: inset 0 0 6px rgba(70, 220, 160, 0.25);
}
.hgc-tile .hgc-q { font-family: "Arial Black", sans-serif; font-size: calc(var(--tile) * 0.48); color: #5ff0b0; text-shadow: 0 0 6px #2fd08a; }
.hgc-tile .hgc-glyph { font-size: calc(var(--tile) * 0.72); }
.hgc-tile.hgc-next {
    background: linear-gradient(180deg, #8ff3ff, #2fb5ff); border-color: #d8fbff;
    box-shadow: 0 0 14px #3fd8ff, 0 0 4px #fff;
}
.hgc-tile.hgc-next .hgc-q { color: #fff; text-shadow: 0 0 4px #0a6aa0; }
.hgc-tile.hgc-just { animation: hgcFill 320ms ease-out; }
.hgc-tile-gap { width: calc(var(--tile) * 0.45); }
@keyframes hgcFill { from { transform: scale(1.5); filter: brightness(2); } to { transform: none; filter: none; } }
.hgc-help {
    position: absolute; right: 2.5%; bottom: 4%; z-index: 7; pointer-events: auto;
    padding: 3px 10px 3px 16px; border-radius: 4px; font-size: 13px; font-weight: 800; letter-spacing: 1px;
    display: flex; align-items: center; gap: 10px;
}
.hgc-help b { display: inline-flex; width: 20px; height: 20px; border-radius: 50%; background: #fff; color: #0b56d6; align-items: center; justify-content: center; font-size: 11px; }
.hgc-reticle-dr1 {
    position: absolute; left: 0; top: 0; z-index: 9; pointer-events: none; width: 54px; height: 54px; border-radius: 50%;
    border: 2px solid rgba(255, 190, 70, 0.95); box-shadow: 0 0 10px rgba(255, 150, 30, 0.9), inset 0 0 8px rgba(255, 150, 30, 0.6);
}
.hgc-reticle-dr1::before { content: ""; position: absolute; inset: 14px; border-radius: 50%; border: 2px solid rgba(255, 220, 140, 0.9); }
.hgc-reticle-dr1::after {
    content: ""; position: absolute; inset: -8px;
    background:
        linear-gradient(#ffc04a, #ffc04a) 50% 0 / 2px 10px no-repeat,
        linear-gradient(#ffc04a, #ffc04a) 50% 100% / 2px 10px no-repeat,
        linear-gradient(#ffc04a, #ffc04a) 0 50% / 10px 2px no-repeat,
        linear-gradient(#ffc04a, #ffc04a) 100% 50% / 10px 2px no-repeat;
}
.hgc-hit {
    position: absolute; z-index: 8; pointer-events: none;
    font-family: "Arial Black", Impact, sans-serif; font-style: italic; font-weight: 900; letter-spacing: 3px;
    font-size: clamp(22px, 3.4vw, 38px); color: rgba(150, 240, 255, 0.95);
    -webkit-text-stroke: 1.5px #0d6c9c; text-shadow: 0 0 12px #2fd0ff;
    animation: hgcHit 900ms ease-out forwards;
}
@keyframes hgcHit { 0% { transform: translateX(-30px) skewX(-15deg); opacity: 0; } 15% { transform: none; opacity: 1; } 75% { opacity: 1; } 100% { opacity: 0; transform: translateX(10px); } }
.hgc-intro {
    position: absolute; left: 0; right: 0; top: 46%; height: 13%; z-index: 10; pointer-events: none;
    display: flex; align-items: center; justify-content: center;
    background: linear-gradient(90deg, transparent 0%, rgba(40, 150, 255, 0.25) 15%, rgba(120, 210, 255, 0.9) 50%, rgba(40, 150, 255, 0.25) 85%, transparent 100%);
    box-shadow: 0 0 30px rgba(60, 180, 255, 0.7);
    animation: hgcIntro 1.5s ease-in-out forwards;
}
.hgc-intro span {
    font-family: "Segoe UI", sans-serif; font-style: italic; font-weight: 800; font-size: clamp(20px, 3.6vw, 40px); letter-spacing: 3px;
    color: #eaffff; -webkit-text-stroke: 1px #1a6fd0; text-shadow: 0 0 10px #4fc8ff;
}
@keyframes hgcIntro { 0% { transform: translateX(-100%) scaleY(0.4); opacity: 0; } 25% { transform: none; opacity: 1; } 75% { transform: none; opacity: 1; } 100% { transform: translateX(100%) scaleY(0.4); opacity: 0; } }

/* Question card (DR1: HELP; DR2: Display Question) */
.hgc-question-card {
    position: absolute; left: 50%; top: 22%; transform: translateX(-50%); z-index: 8; pointer-events: none;
    width: min(80vw, 760px); box-sizing: border-box; padding: 14px 20px;
    opacity: 0; transition: opacity 220ms;
}
.hgc-question-card.hgc-show { opacity: 1; }
#${HGC_ID}[data-style="dr1"] .hgc-question-card {
    background: linear-gradient(180deg, rgba(40, 44, 52, 0.94), rgba(20, 22, 28, 0.94));
    border-top: 3px solid #9aa0a8; border-bottom: 3px solid #9aa0a8;
}
.hgc-question-card .hgc-qname { font-weight: 800; font-size: 14px; margin-bottom: 6px; color: #fff; }
.hgc-question-card .hgc-qname:empty { display: none; }
.hgc-question-card .hgc-qtext { font-size: clamp(14px, 2vw, 19px); line-height: 1.4; color: #8fd8ff; }
.hgc-question-card .hgc-qhelp { margin-top: 10px; font-size: 12px; color: rgba(255, 255, 255, 0.7); line-height: 1.5; }
#${HGC_ID}[data-style="dr2"] .hgc-question-card {
    background: rgba(0, 0, 0, 0.88); border: 2px solid #fff; border-radius: 4px;
}
#${HGC_ID}[data-style="dr2"] .hgc-question-card .hgc-qtext { color: #fff; }

/* ═══════════ DR2 ═══════════ */
#${HGC_ID}[data-style="dr2"] {
    background:
        radial-gradient(ellipse 40% 35% at 30% 40%, rgba(10, 20, 45, 0.85), transparent 75%),
        radial-gradient(ellipse 35% 40% at 75% 65%, rgba(8, 15, 40, 0.8), transparent 75%),
        radial-gradient(ellipse 80% 70% at 50% 50%, #1747a8 0%, #0d2f7a 55%, #061a4a 100%);
}
.hgc-dust {
    background:
        radial-gradient(2px 2px at 15% 25%, rgba(220, 255, 160, 0.8) 50%, transparent 52%),
        radial-gradient(1.5px 1.5px at 45% 65%, rgba(255, 255, 255, 0.7) 50%, transparent 52%),
        radial-gradient(2px 2px at 75% 15%, rgba(200, 240, 255, 0.8) 50%, transparent 52%),
        radial-gradient(1.5px 1.5px at 85% 75%, rgba(230, 255, 170, 0.7) 50%, transparent 52%),
        radial-gradient(1px 1px at 35% 90%, rgba(255, 255, 255, 0.6) 50%, transparent 52%);
    background-size: 160px 160px;
    animation: hgcDust 40s linear infinite;
}
@keyframes hgcDust { to { background-position: 160px 80px; } }
.hgc-grid {
    background:
        linear-gradient(rgba(150, 205, 255, 0.32) 1px, transparent 1px),
        linear-gradient(90deg, rgba(150, 205, 255, 0.32) 1px, transparent 1px);
    background-size: min(5vw, 9vh) min(5vw, 9vh);
}
.hgc-scan-v, .hgc-scan-h { position: absolute; background: rgba(170, 220, 255, 0.85); box-shadow: 0 0 8px #7fc4ff; }
.hgc-scan-v { top: 0; bottom: 0; width: 2px; left: 0; animation: hgcScanV 7s linear infinite; }
.hgc-scan-h { left: 0; right: 0; height: 2px; top: 0; animation: hgcScanH 9s linear infinite; }
@keyframes hgcScanV { from { transform: translateX(-10px); } to { transform: translateX(110vw); } }
@keyframes hgcScanH { from { transform: translateY(-10px); } to { transform: translateY(110vh); } }
.hgc-gem {
    position: absolute; left: 0; top: 0; width: 100px; height: 100px; margin: -50px 0 0 -50px;
    display: flex; align-items: center; justify-content: center; will-change: transform;
}
.hgc-gem-svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; filter: drop-shadow(0 0 4px rgba(0, 0, 0, 0.45)); }
.hgc-gem > .hgc-glyph { position: relative; font-size: 56px; }
.hgc-gem.hgc-big .hgc-gem-svg { filter: drop-shadow(0 0 10px rgba(255, 255, 255, 0.45)); }
.hgc-gem.hgc-hover .hgc-gem-svg { filter: drop-shadow(0 0 10px #fff); }
.hgc-score {
    position: absolute; top: 1.5%; left: 1.5%; z-index: 6;
    font-family: "Consolas", "Lucida Console", "DejaVu Sans Mono", monospace; font-size: clamp(14px, 2.4vw, 24px);
    letter-spacing: 2px; text-shadow: 0 0 4px #000, 1px 1px 0 #000;
}
.hgc-dr2-tr { position: absolute; top: 1.5%; right: 1.5%; z-index: 6; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
.hgc-dr2-time { font-family: "Consolas", "Lucida Console", "DejaVu Sans Mono", monospace; font-size: clamp(14px, 2.4vw, 24px); letter-spacing: 2px; text-shadow: 0 0 4px #000, 1px 1px 0 #000; }
.hgc-bars { display: flex; flex-direction: column; gap: 4px; }
.hgc-bar {
    position: relative; width: min(28vw, 280px); height: 11px; padding: 2px;
    background: rgba(10, 10, 20, 0.85); border: 2px solid #e8e8f0; box-sizing: content-box;
}
.hgc-bar-fill { height: 100%; width: 100%; transform-origin: left; transition: transform 200ms; }
.hgc-bar-inf .hgc-bar-fill { background: linear-gradient(180deg, #ff8cf0, #e021c8); }
.hgc-bar-foc .hgc-bar-fill { background: linear-gradient(180deg, #7fd8ff, #1d8fe0); transition: none; }
.hgc-bar-icon { position: absolute; right: 3px; top: 50%; transform: translateY(-50%); font-size: 12px; line-height: 1; }
.hgc-bar-inf .hgc-bar-icon { color: #ff4fd8; text-shadow: 0 0 4px #fff; }
.hgc-bar-foc .hgc-bar-icon { color: #4fc8ff; text-shadow: 0 0 4px #fff; }
#${HGC_ID}.hgc-conc .hgc-bar-foc .hgc-bar-fill { background: linear-gradient(180deg, #fff6a8, #ffc21a); }
.hgc-dq {
    pointer-events: auto; display: flex; align-items: center; gap: 8px; margin-top: 4px;
    padding: 6px 10px 6px 14px; background: rgba(0, 0, 0, 0.85); border-radius: 3px 0 0 3px;
    font-weight: 700; font-size: clamp(11px, 1.7vw, 16px); color: #fff;
}
.hgc-dq kbd { font: 700 9px "Segoe UI", sans-serif; color: #000; background: #fff; border-radius: 3px; padding: 2px 4px; }
.hgc-answer { position: absolute; left: 2.5%; bottom: 2.5%; z-index: 6; display: flex; align-items: flex-end; gap: clamp(2px, 0.6vw, 6px); }
.hgc-ans { width: var(--tile); height: var(--tile); display: flex; align-items: center; justify-content: center; }
.hgc-ans .hgc-glyph { font-size: calc(var(--tile) * 1.05); }
.hgc-ans .hgc-q {
    width: 76%; height: 76%; display: flex; align-items: center; justify-content: center;
    font-family: "Arial Black", sans-serif; font-size: calc(var(--tile) * 0.5); color: #7fe8ff;
    background: rgba(10, 60, 90, 0.45); border-radius: 3px; text-shadow: 0 0 4px #1fb0ff;
}
.hgc-ans.hgc-next { outline: 3px solid #39d0ff; outline-offset: -2px; box-shadow: 0 0 10px #39d0ff; background: rgba(0, 30, 50, 0.6); }
.hgc-ans.hgc-next .hgc-q { background: rgba(80, 190, 230, 0.55); color: #fff; }
.hgc-ans.hgc-just { animation: hgcFill 320ms ease-out; }
.hgc-ans-gap { width: calc(var(--tile) * 0.5); }
.hgc-stock { position: absolute; right: 1.5%; bottom: 2.5%; z-index: 6; display: flex; flex-direction: column; align-items: center; gap: 4px; }
.hgc-stock-label { font-size: 11px; font-weight: 800; letter-spacing: 1px; text-shadow: 0 0 3px #000; }
.hgc-stock-slot {
    position: relative; width: clamp(54px, 8vw, 76px); height: clamp(54px, 8vw, 76px);
    background: rgba(0, 0, 0, 0.55); border: 2px solid transparent;
}
.hgc-stock-slot.hgc-full { border-color: #39d0ff; box-shadow: 0 0 10px #39d0ff, inset 0 0 10px rgba(57, 208, 255, 0.4); }
.hgc-stock-slot .hgc-gem { left: 50%; top: 50%; transform: scale(0.62); }
.hgc-reticle-dr2 {
    position: absolute; left: 0; top: 0; z-index: 9; pointer-events: none; width: 26px; height: 26px; border-radius: 50%;
    border: 3px solid #ffd21a; box-shadow: 0 0 6px rgba(255, 210, 26, 0.9);
}
.hgc-reticle-dr2::before, .hgc-reticle-dr2::after { content: ""; position: absolute; left: 50%; top: 50%; background: #ffd21a; transform: translate(-50%, -50%); }
.hgc-reticle-dr2::before { width: 3px; height: 12px; }
.hgc-reticle-dr2::after { width: 12px; height: 3px; }
.hgc-wash {
    position: absolute; inset: 0; z-index: 7; pointer-events: none;
    background: rgba(220, 30, 40, 0.5); animation: hgcWash 650ms ease-out forwards;
}
.hgc-wash i { position: absolute; background: #ff3b3b; box-shadow: 0 0 10px #ff2020, 0 0 3px #fff; }
.hgc-wash i.v { top: 0; bottom: 0; width: 3px; }
.hgc-wash i.h { left: 0; right: 0; height: 3px; }
@keyframes hgcWash { 0% { opacity: 0; } 12% { opacity: 1; } 100% { opacity: 0; } }

/* Effects */
.hgc-fx { position: absolute; left: 0; top: 0; z-index: 4; pointer-events: none; transform: translate(-50%, -50%); }
.hgc-fx-shock { width: 46vmin; height: 46vmin; opacity: 0.75; animation: hgcShock 650ms ease-out forwards; }
.hgc-fx-shock svg { width: 100%; height: 100%; overflow: visible; filter: blur(3px); }
@keyframes hgcShock { from { transform: translate(-50%, -50%) scale(0.2) rotate(0deg); opacity: 0.9; } to { transform: translate(-50%, -50%) scale(1.4) rotate(25deg); opacity: 0; } }
.hgc-fx-rings { width: 150px; height: 150px; border-radius: 50%; animation: hgcRings 500ms ease-out forwards; }
@keyframes hgcRings { from { transform: translate(-50%, -50%) scale(1.3); opacity: 0.9; } to { transform: translate(-50%, -50%) scale(0.25); opacity: 0; } }
.hgc-fx-flash {
    width: 130px; height: 130px; border-radius: 50%;
    background: radial-gradient(circle, #fff 0%, rgba(180, 240, 255, 0.95) 30%, rgba(80, 190, 255, 0.4) 55%, transparent 70%);
    animation: hgcFlash 380ms ease-out forwards;
}
@keyframes hgcFlash { from { transform: translate(-50%, -50%) scale(0.3); opacity: 1; } to { transform: translate(-50%, -50%) scale(1.5); opacity: 0; } }
.hgc-fx-comet {
    width: 140px; height: 34px; border-radius: 50%;
    background: radial-gradient(ellipse at 80% 50%, #ff6060 0%, rgba(255, 40, 60, 0.8) 35%, transparent 70%);
    animation: hgcComet 520ms ease-out forwards;
}
@keyframes hgcComet { from { opacity: 1; } to { transform: translate(calc(-50% - 120px), calc(-50% + 40px)) rotate(var(--rot)); opacity: 0; } }

.hgc-touch { position: absolute; right: 14px; bottom: 24%; z-index: 9; display: none; flex-direction: column; gap: 10px; }
.hgc-touch button {
    pointer-events: auto; font: 800 12px "Segoe UI", sans-serif; color: #fff; letter-spacing: 1px;
    padding: 12px 14px; background: rgba(0, 0, 0, 0.65); border: 2px solid #39d0ff; border-radius: 4px;
}
.hgc-touch button.hgc-armed { background: #39d0ff; color: #000; }
@media (pointer: coarse) {
    .hgc-touch { display: flex; }
    .hgc-reticle-dr1, .hgc-reticle-dr2 { display: none; }
    #${HGC_ID}.hgc-on, #${HGC_ID}.hgc-on * { cursor: auto !important; }
}
@media (max-width: 640px) {
    .hgc-ll-bar { width: 42vw; }
    .hgc-gauge-line { width: 52vw; }
    .hgc-heart, .hgc-star { font-size: 11px; }
    .hgc-dr1-blanks { left: 3%; bottom: 14%; }
    .hgc-bar { width: 40vw; }
    .hgc-question-card { top: 18%; width: 90vw; }
}
${HG_EFFECTS_CSS}
`;
}

export function createHangmansGambitClassicController({
    extensionFolderPath  = "",
    awardMonocoins       = null,
    deductMonocoins      = null,
    restoreTheme         = null,
    pauseDynamicAudio    = null,
    resumeDynamicAudio   = null,
    playBgm              = null,
    getPlayerSpriteUrl   = null,
    getPlayerName        = null,
} = {}) {
    let _bgmAudio = null;
    let _bgmIsDA  = false;
    let _swayDetach = null;

    const sfx = (name) => { new Audio(`${extensionFolderPath}/assets/sfx/minigames/${name}`).play().catch(() => {}); };

    function stopBgm() {
        if (!_bgmAudio) return;
        _bgmAudio.pause();
        if (!_bgmIsDA) _bgmAudio.src = "";
        _bgmAudio = null;
        _bgmIsDA = false;
    }

    function fadeBgmOut(duration = 500) {
        if (!_bgmAudio) return;
        const bgm = _bgmAudio, startVol = bgm.volume, start = performance.now();
        (function tick(now) {
            if (bgm !== _bgmAudio) return;
            const t = Math.min((now - start) / duration, 1);
            bgm.volume = startVol * (1 - t);
            if (t < 1) requestAnimationFrame(tick); else stopBgm();
        })(start);
    }

    function destroy() {
        stopBgm();
        if (_swayDetach) { try { _swayDetach(); } catch {} _swayDetach = null; }
        document.getElementById(HGC_ID)?.remove();
        document.getElementById(HGC_STYLE)?.remove();
        document.getElementById("dangan-hg-banner")?.remove();
        document.getElementById("dangan-hg-prefill")?.remove();
        document.getElementById("hg-damage-flash")?.remove();
        destroyMinigameGuideUi();
        document.body.classList.remove("hg-shaking");
    }

    async function run({ style = "dr1", question, answer, time, health: maxHealth, difficulty, resolveSpeed = null, concDrain = 1 / 3, concRegen = 1 / 10 } = {}) {
        destroy();
        pauseDynamicAudio?.();

        const isDr2    = style === "dr2";
        const mode     = isDr2 ? "dr2" : "dr1";
        const target   = normalizeAnswer(answer) || "BLACKENED";
        const slots    = answerSlots(target);
        const revealed = isDr2 ? [] : pickRevealed(target);
        const total    = letterTargets(target, revealed).length;
        const preset   = classicPreset(mode, difficulty);
        const pool     = buildLetterPool(target, preset.fillers);
        const speed    = typeof resolveSpeed === "function" ? resolveSpeed(preset.speed) : preset.speed;
        const health0  = Math.max(1, (maxHealth | 0) || 7);
        const time0    = Math.max(10, Number(time) || 120) * 1000;
        const drain    = Math.max(0.01, Number(concDrain) || 1 / 3);
        const regen    = Math.max(0.01, Number(concRegen) || 1 / 10);
        const revSet   = new Set(revealed);

        const styleEl = document.createElement("style");
        styleEl.id = HGC_STYLE;
        styleEl.textContent = buildStyles();
        document.head.appendChild(styleEl);

        // Blank size: fits the answer across the screen.
        const tile = Math.max(18, Math.min(isDr2 ? 44 : 58, Math.floor((window.innerWidth * (isDr2 ? 0.7 : 0.62)) / Math.max(4, slots.length + 1)) - 6));
        const tilesHTML = slots.map((s) => {
            if (s.space) return `<span class="${isDr2 ? "hgc-ans-gap" : "hgc-tile-gap"}"></span>`;
            const shown = revSet.has(s.index);
            const inner = shown ? `<span class="hgc-glyph">${s.char}</span>` : `<span class="hgc-q">?</span>`;
            return `<span class="${isDr2 ? "hgc-ans" : "hgc-tile"}" data-idx="${s.index}">${inner}</span>`;
        }).join("");
        const controlsHelp = isDr2
            ? "Click a small letter to put it in your STOCK; click again to send it out where you aim. Two of the same letter merge into a big one: click it to fill the next blank. Different letters crash and explode. Right-click or X destroys a big letter. Hold Shift to concentrate. Tab shows the question."
            : "Shoot the letter for the glowing blank with Click or Space. A wrong letter costs Influence and 3 seconds. Hold Shift to concentrate. H shows this again.";

        const overlay = document.createElement("div");
        overlay.id = HGC_ID;
        overlay.dataset.style = mode;
        const qCard = `<div class="hgc-question-card"><div class="hgc-qname">${escapeHtml(getPlayerName?.() || "")}</div><div class="hgc-qtext">${escapeHtml(question)}</div><div class="hgc-qhelp">${controlsHelp}</div></div>`;
        if (isDr2) {
            overlay.innerHTML = `
                ${gradientDefs()}
                <div class="hgc-layer hgc-dust"></div>
                <div class="hgc-layer hgc-grid"></div>
                <div class="hgc-layer"><div class="hgc-scan-v"></div><div class="hgc-scan-h"></div></div>
                <div class="hgc-field"></div>
                <div class="hgc-score">0000000000</div>
                <div class="hgc-dr2-tr">
                    <div class="hgc-dr2-time">${fmtTime(time0, mode)}</div>
                    <div class="hgc-bars">
                        <div class="hgc-bar hgc-bar-inf"><div class="hgc-bar-fill"></div><span class="hgc-bar-icon">♥</span></div>
                        <div class="hgc-bar hgc-bar-foc"><div class="hgc-bar-fill"></div><span class="hgc-bar-icon">★</span></div>
                    </div>
                    <div class="hgc-dq" data-act="question">Display Question <kbd>tab</kbd></div>
                </div>
                <div class="hgc-answer" style="--tile:${tile}px">${tilesHTML}</div>
                <div class="hgc-stock"><div class="hgc-stock-label">STOCK</div><div class="hgc-stock-slot"></div></div>
                ${qCard}
                <div class="hgc-touch"><button type="button" data-act="focus">FOCUS</button><button type="button" data-act="destroy">DESTROY</button></div>
                <div class="hgc-reticle-dr2"></div>`;
        } else {
            overlay.innerHTML = `
                <div class="hgc-layer hgc-stars"></div>
                <div class="hgc-layer hgc-stars hgc-stars-b"></div>
                <div class="hgc-layer"><div class="hgc-ring"></div><div class="hgc-ring"></div><div class="hgc-ring"></div></div>
                <svg class="hgc-sil-fallback" viewBox="0 0 200 260" aria-hidden="true"><path fill="#000" d="M97 2 L106 26 L121 15 L119 37 L141 31 L133 53 L152 57 L138 73 L149 90 L134 95 L135 117 L124 127 L121 148 L152 158 L182 176 L198 262 L2 262 L18 176 L48 158 L79 148 L76 127 L65 117 L66 95 L51 90 L62 73 L48 57 L67 53 L59 31 L81 37 L79 15 L93 24 Z"/></svg>
                <div class="hgc-field"></div>
                <div class="hgc-dr1-tl"><div class="hgc-pill hgc-ll-bar">Letters Left</div><div class="hgc-ll-count">${total}</div></div>
                <div class="hgc-dr1-tr">
                    <div class="hgc-pill hgc-time-pill">${fmtTime(time0, mode)}</div>
                    <div class="hgc-gauge-line hgc-hearts">${Array.from({ length: health0 }, () => `<span class="hgc-heart">♥</span>`).join("")}</div>
                    <div class="hgc-gauge-line hgc-stars-line">${Array.from({ length: 5 }, () => `<span class="hgc-star">★</span>`).join("")}</div>
                </div>
                <div class="hgc-dr1-blanks" style="--tile:${tile}px"><div class="hgc-tiles">${tilesHTML}</div></div>
                <div class="hgc-pill hgc-help" data-act="question">HELP <b>▶</b></div>
                ${qCard}
                <div class="hgc-touch"><button type="button" data-act="focus">FOCUS</button></div>
                <div class="hgc-reticle-dr1"></div>`;
        }
        document.body.appendChild(overlay);
        const field   = overlay.querySelector(".hgc-field");
        const reticle = overlay.querySelector(isDr2 ? ".hgc-reticle-dr2" : ".hgc-reticle-dr1");
        const timerEl = overlay.querySelector(isDr2 ? ".hgc-dr2-time" : ".hgc-time-pill");
        const qCardEl = overlay.querySelector(".hgc-question-card");

        // DR1: the player's sprite as the silhouette (a drawn one without it).
        if (!isDr2 && typeof getPlayerSpriteUrl === "function") {
            Promise.resolve().then(() => getPlayerSpriteUrl("neutral")).catch(() => null).then((url) => {
                if (!url || !document.body.contains(overlay)) return;
                const img = new Image();
                img.className = "hgc-sil";
                img.alt = "";
                img.onload = () => { overlay.querySelector(".hgc-sil-fallback")?.remove(); overlay.insertBefore(img, field); };
                img.src = url;
            });
        }

        let aimX = window.innerWidth / 2, aimY = window.innerHeight / 2;
        _swayDetach = attachCursorSway(reticle, overlay, {
            forwardEvents: false,
            amplitude: isDr2 ? 5 : 9,
            onFrame: (x, y) => { aimX = x; aimY = y; },
        });
        requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add("hgc-on")));

        return new Promise((resolve) => {
            const incorrectAudio = new Audio(`${extensionFolderPath}/assets/monokuma/incorrect-answer.wav`);
            incorrectAudio.load();

            let health = health0;
            let timeLeft = time0;
            let filled = 0;
            let score = 0;
            let resolved = false;
            let playing = false;
            let rafId = null, lastTs = null, wallLast = null;
            let focus = 1, concentrating = false, wantConc = false;
            let spawnClock = 0, spawnsSinceNeeded = 0;
            let stock = null;         // DR2: the letter in the Stock
            let destroyArmed = false; // DR2 touch: the next tap destroys
            let nextId = 1, recoverTimer = null, penaltyTimer = null, qTimer = null, lastCrashAt = -Infinity;
            const letters = [];

            const rect = () => ({ width: overlay.clientWidth || window.innerWidth, height: overlay.clientHeight || window.innerHeight });
            const smallR = () => { const m = Math.min(rect().width, rect().height); return Math.round(isDr2 ? Math.max(22, Math.min(44, m * 0.058)) : Math.max(20, Math.min(30, m * 0.045))); };
            const bigR = () => Math.round(smallR() * 2.4);
            // Tuned for 1280×720; a phone screen gets fewer, slower letters.
            const areaScale = () => { const { width, height } = rect(); return Math.max(0.4, Math.min(1, (width * height) / (1280 * 720))); };
            const speedScale = () => { const { width, height } = rect(); return Math.max(0.6, Math.min(1, Math.min(width, height) / 720)); };
            const maxLetters = () => Math.max(3, Math.round(preset.maxLetters * areaScale()));
            const center = () => { const { width, height } = rect(); return { x: width / 2, y: height * 0.42 }; };
            const needed = () => nextNeededLetter(target, filled, revealed);

            // ── HUD ───────────────────────────────────────────────
            const cellSel = isDr2 ? ".hgc-ans" : ".hgc-tile";
            function markNextBlank() {
                overlay.querySelectorAll(`${cellSel}.hgc-next`).forEach((el) => el.classList.remove("hgc-next"));
                const idx = nextBlankIndex(target, filled, revealed);
                if (idx >= 0) overlay.querySelector(`${cellSel}[data-idx="${idx}"]`)?.classList.add("hgc-next");
                const ll = overlay.querySelector(".hgc-ll-count");
                if (ll) ll.textContent = String(total - filled);
            }
            function updateInfluence() {
                if (isDr2) overlay.querySelector(".hgc-bar-inf .hgc-bar-fill").style.transform = `scaleX(${Math.max(0, health) / health0})`;
                else overlay.querySelectorAll(".hgc-heart").forEach((el, i) => el.classList.toggle("hgc-lost", i >= health));
            }
            function updateFocus() {
                overlay.classList.toggle("hgc-conc", concentrating);
                if (isDr2) overlay.querySelector(".hgc-bar-foc .hgc-bar-fill").style.transform = `scaleX(${focus})`;
                else {
                    const lit = Math.ceil(focus * 5 - 0.001);
                    overlay.querySelectorAll(".hgc-star").forEach((el, i) => el.classList.toggle("hgc-dim", i >= lit));
                }
            }
            function addScore(n) {
                if (!isDr2) return;
                score = Math.max(0, score + n);
                overlay.querySelector(".hgc-score").textContent = String(score).padStart(10, "0");
            }
            function showQuestion(ms = 0) {
                clearTimeout(qTimer);
                qCardEl.classList.add("hgc-show");
                if (ms > 0) qTimer = setTimeout(() => qCardEl.classList.remove("hgc-show"), ms);
            }
            function toggleQuestion() {
                clearTimeout(qTimer);
                qCardEl.classList.toggle("hgc-show");
            }
            function showHit() {
                const box = overlay.querySelector(isDr2 ? ".hgc-answer" : ".hgc-tiles")?.getBoundingClientRect();
                if (!box) return;
                const el = document.createElement("div");
                el.className = "hgc-hit";
                el.textContent = "HIT!!";
                el.style.left = `${box.left}px`;
                el.style.top = isDr2 ? `${box.top - 44}px` : `${box.bottom + 4}px`;
                overlay.appendChild(el);
                setTimeout(() => el.remove(), 950);
            }

            // ── Letters ───────────────────────────────────────────
            function letterEl(letter, big) {
                const el = document.createElement("div");
                if (isDr2) {
                    const gem = dr2GemFor(letter);
                    el.className = `hgc-gem${big ? " hgc-big" : ""}`;
                    el.innerHTML = `${gemShapeSvg(gem.shape, gem.color)}<span class="hgc-glyph">${letter}</span>`;
                } else {
                    const c = GEM_HEX[DR1_COLORS[Math.floor(Math.random() * DR1_COLORS.length)]];
                    el.className = "hgc-ball hgc-sigil";
                    el.style.setProperty("--hi", c[0]);
                    el.style.setProperty("--mid", c[1]);
                    el.style.setProperty("--lo", c[2]);
                    el.innerHTML = `<span class="hgc-glyph">${letter}</span>`;
                }
                return el;
            }
            function addLetter(spec) {
                const r = isDr2 ? (spec.big ? bigR() : smallR()) : smallR();
                const el = letterEl(spec.letter, spec.big);
                field.appendChild(el);
                const l = {
                    id: nextId++, age: 0, rot: Math.random() * 360, rotV: (Math.random() < 0.5 ? -1 : 1) * (25 + Math.random() * 45),
                    ...spec, baseR: r, r, el,
                };
                letters.push(l);
                drawLetter(l);
                return l;
            }
            function drawLetter(l) {
                if (isDr2) {
                    l.el.style.transform = `translate(${l.x}px, ${l.y}px) rotate(${l.rot}deg) scale(${l.r / 50})`;
                    return;
                }
                // DR1: grows as it drifts out toward the camera, then fades.
                const grow = Math.min(1.5, 0.45 + l.age * 0.28);
                l.r = l.baseR * grow;
                const fadeOut = l.age > DR1_LIFE_S - 0.8 ? Math.max(0, (DR1_LIFE_S - l.age) / 0.8) : 1;
                const fadeIn = Math.min(1, l.age / 0.25);
                l.el.style.opacity = String(fadeIn * fadeOut);
                l.el.style.transform = `translate(${l.x}px, ${l.y}px) scale(${l.r / 50})`;
                if (l.age >= DR1_SIGIL_S && l.el.classList.contains("hgc-sigil")) l.el.classList.remove("hgc-sigil");
            }
            function removeLetter(l) {
                const i = letters.indexOf(l);
                if (i >= 0) letters.splice(i, 1);
                l.el.remove();
            }
            function fx(kind, x, y, extra = null) {
                const el = document.createElement("div");
                el.className = `hgc-fx hgc-fx-${kind}`;
                el.style.left = `${x}px`;
                el.style.top = `${y}px`;
                if (extra) extra(el);
                overlay.appendChild(el);
                setTimeout(() => el.remove(), 700);
            }
            function shock(letter, x, y) {
                const gem = dr2GemFor(letter);
                fx("shock", x, y, (el) => { el.innerHTML = gemShapeSvg(gem.shape, gem.color); });
            }
            function rings(letter, x, y) {
                const c = GEM_HEX[dr2GemFor(letter).color][1];
                fx("rings", x, y, (el) => {
                    el.style.background = `repeating-radial-gradient(circle, transparent 0 14px, ${c} 15px 19px, transparent 20px 28px)`;
                    el.style.boxShadow = `0 0 24px ${c}`;
                });
            }
            function redWash(x, y) {
                const el = document.createElement("div");
                el.className = "hgc-wash";
                el.innerHTML = `<i class="v" style="left:${x - 1}px"></i><i class="h" style="top:${y - 1}px"></i>`;
                overlay.appendChild(el);
                setTimeout(() => el.remove(), 700);
            }

            function spawnDr1() {
                const need = needed();
                const letter = pickDr1Letter({ needed: need, pool, spawnsSinceNeeded, guaranteeEvery: preset.guaranteeEvery, neededOnScreen: letters.some((l) => l.letter === need) });
                spawnsSinceNeeded = letter === need ? 0 : spawnsSinceNeeded + 1;
                const c = center();
                const a = Math.random() * Math.PI * 2;
                addLetter({
                    letter,
                    x: c.x + Math.cos(a) * 10, y: c.y + Math.sin(a) * 10,
                    ang: a, angV: (Math.random() < 0.5 ? -1 : 1) * (0.15 + Math.random() * 0.35),
                    dist: 10, v: speed * speedScale() * (0.45 + Math.random() * 0.35),
                });
            }
            function spawnDr2() {
                const need = needed();
                const wave = pickDr2Wave({ needed: need, pool, wavesSinceNeeded: spawnsSinceNeeded, guaranteeEvery: preset.guaranteeEvery });
                spawnsSinceNeeded = wave[0] === need ? 0 : spawnsSinceNeeded + 1;
                // Pick an entry whose path (and its twin's) stays clear of the
                // letters already moving; give up after a few tries.
                const r = smallR();
                let s = null;
                for (let tries = 0; tries < 10; tries++) {
                    const c = edgeSpawn(rect(), speed * speedScale() * (0.8 + Math.random() * 0.4), Math.random, r + 4);
                    const mine = [{ ...c, r }, ...(wave[1] ? [{ ...twinOf(c, r * 3.2), r }] : [])];
                    s = c;
                    if (!letters.some((l) => mine.some((m) => pathsClash(m, l)))) break;
                }
                addLetter({ letter: wave[0], ...s });
                if (wave[1]) addLetter({ letter: wave[1], ...twinOf(s, r * 3.2) });
            }

            function onScreen(l, { width, height }) {
                return l.x > 0 && l.x < width && l.y > 0 && l.y < height;
            }

            function collideDr2() {
                const bounds = rect();
                for (let i = 0; i < letters.length; i++) {
                    const a = letters[i];
                    if (!onScreen(a, bounds)) continue;
                    for (let j = i + 1; j < letters.length; j++) {
                        const b = letters[j];
                        // Gems aren't full circles: they touch at 80% of their size.
                        if (!onScreen(b, bounds) || !circlesTouch({ x: a.x, y: a.y, r: a.r * 0.8 }, { x: b.x, y: b.y, r: b.r * 0.8 })) continue;
                        const outcome = resolveCollision(a, b);
                        if (outcome === "none") continue;
                        if (outcome === "merge") {
                            const m = mergedLetter(a, b);
                            removeLetter(a); removeLetter(b);
                            addLetter(m);
                            shock(m.letter, m.x, m.y);
                            addScore(1000);
                            sfx("correct-hangman.wav");
                        } else if (outcome === "absorb") {
                            const small = a.big ? b : a;
                            rings(small.letter, small.x, small.y);
                            removeLetter(small);
                        } else {
                            const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
                            shock(a.letter, x, y);
                            shock(b.letter, x, y);
                            removeLetter(a); removeLetter(b);
                            sfx("hit-other.wav");
                            const now = performance.now();
                            if (now - lastCrashAt >= CRASH_COOLDOWN_MS) { lastCrashAt = now; takeDamage(x, y); }
                        }
                        return collideDr2(); // the list changed; start over
                    }
                }
            }

            function step(dt) {
                const bounds = rect();
                const mult = concentrating ? CONC_SLOW : 1;
                for (const l of [...letters]) {
                    l.age += dt * mult;
                    if (isDr2) {
                        l.x += l.vx * dt * mult;
                        l.y += l.vy * dt * mult;
                        l.rot += l.rotV * dt * mult * (l.big ? 0.4 : 1);
                        if (isGone(l, bounds, l.r + 10)) { removeLetter(l); continue; }
                    } else {
                        const c = center();
                        l.ang += l.angV * dt * mult;
                        l.dist += l.v * dt * mult;
                        l.x = c.x + Math.cos(l.ang) * l.dist;
                        l.y = c.y + Math.sin(l.ang) * l.dist * 0.8;
                        if (l.age >= DR1_LIFE_S || l.x < -80 || l.x > bounds.width + 80 || l.y < -80 || l.y > bounds.height + 80) { removeLetter(l); continue; }
                    }
                    drawLetter(l);
                }
                if (isDr2) collideDr2();
                const hover = letterAt(aimX, aimY);
                for (const l of letters) l.el.classList.toggle("hgc-hover", l === hover);
                spawnClock += dt * 1000 * mult;
                if (spawnClock >= preset.spawnMs) {
                    spawnClock = 0;
                    if (letters.length < maxLetters()) (isDr2 ? spawnDr2 : spawnDr1)();
                }
            }

            function letterAt(x, y) {
                let best = null, bestD = Infinity;
                for (const l of letters) {
                    if (!isDr2 && l.age < DR1_SIGIL_S * 0.6) continue; // still forming
                    const d = Math.hypot(l.x - x, l.y - y);
                    if (d <= l.r + 6 && d < bestD) { best = l; bestD = d; }
                }
                return best;
            }

            // ── Actions ───────────────────────────────────────────
            function fillNext(letter) {
                const res = placeLetter(target, filled, letter, revealed);
                if (!res.ok) return false;
                filled = res.filledCount;
                const cell = overlay.querySelector(`${cellSel}[data-idx="${res.index}"]`);
                if (cell) {
                    cell.classList.remove("hgc-next");
                    cell.innerHTML = `<span class="hgc-glyph">${letter}</span>`;
                    cell.classList.add("hgc-just");
                }
                sfx("correct-letter.wav");
                showHit();
                addScore(10000);
                spawnsSinceNeeded = preset.guaranteeEvery; // the next spawn brings the next letter
                spawnClock = preset.spawnMs * 0.6;
                if (res.done) onWin(); else markNextBlank();
                return true;
            }

            function setStock(l) {
                stock = l ? l.letter : null;
                const slot = overlay.querySelector(".hgc-stock-slot");
                slot.classList.toggle("hgc-full", !!l);
                slot.innerHTML = "";
                if (l) {
                    const gem = dr2GemFor(l.letter);
                    slot.innerHTML = `<div class="hgc-gem">${gemShapeSvg(gem.shape, gem.color)}<span class="hgc-glyph">${l.letter}</span></div>`;
                }
            }

            function fire(x, y) {
                if (!playing || resolved) return;
                if (!isDr2) {
                    const l = letterAt(x, y);
                    if (!l) return;
                    removeLetter(l);
                    if (fillNext(l.letter)) {
                        fx("flash", l.x, l.y);
                    } else {
                        fx("comet", l.x, l.y, (el) => el.style.setProperty("--rot", `${-20 + Math.random() * 40}deg`));
                        takeDamage(l.x, l.y);
                        timePenalty();
                    }
                    return;
                }
                const l = letterAt(x, y);
                if (l?.big) {
                    if (destroyArmed) { destroyBig(l); return; }
                    shock(l.letter, l.x, l.y);
                    removeLetter(l);
                    if (!fillNext(l.letter)) takeDamage(x, y);
                    return;
                }
                if (stock) {
                    // Send the stocked letter out where you aim; it touches
                    // whatever is there next frame (its twin: a merge).
                    const s = edgeSpawn(rect(), speed * speedScale() * 0.5);
                    addLetter({ letter: stock, x, y, vx: s.vx, vy: s.vy });
                    rings(stock, x, y);
                    setStock(null);
                    sfx("movement.wav");
                    return;
                }
                if (l && !destroyArmed) {
                    rings(l.letter, l.x, l.y);
                    removeLetter(l);
                    setStock(l);
                    addScore(10);
                    sfx("reload.wav");
                }
            }

            function destroyBig(l) {
                setDestroyArmed(false);
                if (!l?.big) return;
                rings(l.letter, l.x, l.y);
                removeLetter(l);
                addScore(500);
                sfx("hit-white.wav");
            }
            function setDestroyArmed(on) {
                destroyArmed = on;
                overlay.querySelector('[data-act="destroy"]')?.classList.toggle("hgc-armed", on);
            }

            function timePenalty() {
                timeLeft = Math.max(0, timeLeft - DR1_TIME_PENALTY_MS);
                timerEl.style.color = "#ff6a6a";
                clearTimeout(penaltyTimer);
                penaltyTimer = setTimeout(() => { timerEl.style.color = ""; }, 600);
            }

            function flashDamage() {
                document.getElementById("hg-damage-flash")?.remove();
                const flash = document.createElement("div");
                flash.id = "hg-damage-flash";
                document.body.appendChild(flash);
                setTimeout(() => flash.remove(), 220);
            }

            function takeDamage(x = aimX, y = aimY) {
                if (resolved) return;
                health--;
                updateInfluence();
                deductMonocoins?.(5, "hangman's gambit damage");
                incorrectAudio.currentTime = 0;
                incorrectAudio.play().catch(() => {});
                if (isDr2) redWash(x, y); else flashDamage();
                document.body.classList.add("hg-shaking");
                clearTimeout(recoverTimer);
                recoverTimer = setTimeout(() => document.body.classList.remove("hg-shaking"), 350);
                if (health <= 0) setTimeout(onLose, 150);
            }

            // ── Input ─────────────────────────────────────────────
            const ac = new AbortController();
            const opts = { signal: ac.signal, capture: true };
            const isShift = (e) => e.key === "Shift" || e.code === "ShiftLeft" || e.code === "ShiftRight";
            window.addEventListener("keydown", (e) => {
                if (resolved) return;
                if (isDr2 && e.key === "Tab") { e.preventDefault(); toggleQuestion(); return; }
                if (!isDr2 && (e.key === "h" || e.key === "H")) { toggleQuestion(); return; }
                if (!playing) return;
                if (isShift(e)) { wantConc = true; return; }
                if (e.code === "Space") { e.preventDefault(); fire(aimX, aimY); return; }
                if (isDr2 && (e.key === "x" || e.key === "X")) {
                    const l = letterAt(aimX, aimY);
                    if (l?.big) { e.preventDefault(); destroyBig(l); }
                }
            }, opts);
            window.addEventListener("keyup", (e) => { if (isShift(e)) wantConc = false; }, opts);
            overlay.addEventListener("pointerdown", (e) => {
                if (e.target.closest(".hgc-touch")) return;
                if (e.target.closest('[data-act="question"]')) { toggleQuestion(); return; }
                if (e.pointerType !== "mouse") { aimX = e.clientX; aimY = e.clientY; }
                if (e.button === 2) {
                    if (isDr2) destroyBig(letterAt(aimX, aimY));
                    return;
                }
                if (e.button === 0) fire(aimX, aimY);
            }, { signal: ac.signal });
            overlay.addEventListener("contextmenu", (e) => e.preventDefault(), { signal: ac.signal });
            const focusBtn = overlay.querySelector('[data-act="focus"]');
            focusBtn?.addEventListener("pointerdown", (e) => { e.preventDefault(); wantConc = true; }, { signal: ac.signal });
            for (const ev of ["pointerup", "pointercancel", "pointerleave"]) {
                focusBtn?.addEventListener(ev, () => { wantConc = false; }, { signal: ac.signal });
            }
            overlay.querySelector('[data-act="destroy"]')?.addEventListener("pointerdown", (e) => {
                e.preventDefault();
                setDestroyArmed(!destroyArmed);
            }, { signal: ac.signal });

            const endSession = beginMinigame({ abort: onAbort, label: "Hangman's Gambit" });

            // ── Loop ──────────────────────────────────────────────
            function tick(ts) {
                if (resolved) return;
                if (lastTs === null) lastTs = ts;
                const dt = Math.min((ts - lastTs) / 1000, 0.1);
                lastTs = ts;

                const was = concentrating;
                if (wantConc && focus > 0.01) concentrating = true;
                if (!wantConc || focus <= 0) concentrating = false;
                if (concentrating && !was) sfx("slowmo.wav");
                if (concentrating) focus = Math.max(0, focus - drain * dt);
                else focus = Math.min(1, focus + regen * dt);
                updateFocus();

                const now = performance.now();
                if (wallLast === null) wallLast = now;
                const wallDt = Math.min((now - wallLast) / 1000, 0.1);
                wallLast = now;
                timeLeft -= wallDt * (concentrating ? CONC_TIMER : 1) * 1000;
                if (timeLeft <= 0) {
                    timeLeft = 0;
                    timerEl.textContent = fmtTime(0, mode);
                    onLose();
                    return;
                }
                timerEl.textContent = fmtTime(timeLeft, mode);
                step(dt);
                rafId = requestAnimationFrame(tick);
            }

            function stopLoop() {
                resolved = true;
                playing = false;
                endSession();
                cancelAnimationFrame(rafId);
                clearTimeout(recoverTimer);
                clearTimeout(penaltyTimer);
                clearTimeout(qTimer);
                ac.abort();
            }

            function onWin() {
                if (resolved) return;
                stopLoop();
                const reward = Math.max(5, health * 3);
                (async () => {
                    await new Promise((r) => setTimeout(r, 700)); // let the last letter land
                    await showHangmanGotItBanner({ extensionFolderPath, getPlayerSpriteUrl, onJingleEnd: () => fadeBgmOut(600) });
                    awardMonocoins?.(reward, "hangman's gambit solved");
                    resumeDynamicAudio?.();
                    overlay.style.transition = "opacity 380ms ease";
                    overlay.style.opacity = "0";
                    await new Promise((r) => setTimeout(r, 400));
                    destroy();
                    resolve(true);
                })();
            }

            function onAbort() {
                if (resolved) return;
                stopLoop();
                destroy();
                restoreTheme?.();
                resumeDynamicAudio?.();
                resolve(null);
            }

            function onLose() {
                if (resolved) return;
                stopLoop();
                stopBgm();
                overlay.style.transition = "opacity 200ms ease";
                overlay.style.opacity = "0";
                deductMonocoins?.(5, "hangman's gambit failed");
                document.body.classList.add("hg-shaking");
                flashDamage();
                document.body.classList.remove("dangan-theme-daily", "dangan-theme-night", "dangan-theme-investigation", "dangan-theme-damaged");
                document.body.classList.add("dangan-theme-damaged");
                let cleaned = false;
                function cleanup() {
                    if (cleaned) return;
                    cleaned = true;
                    document.body.classList.remove("hg-shaking");
                    document.body.classList.add("dangan-recovering");
                    document.body.classList.remove("dangan-theme-damaged");
                    restoreTheme?.();
                    resumeDynamicAudio?.();
                    setTimeout(() => document.body.classList.remove("dangan-recovering"), 1500);
                    destroy();
                    resolve(false);
                }
                incorrectAudio.currentTime = 0;
                incorrectAudio.addEventListener("ended", cleanup, { once: true });
                incorrectAudio.play().catch(cleanup);
                setTimeout(cleanup, 4000); // a stalled clip can't hang the trial
            }

            function startGameplay() {
                if (playing || resolved) return;
                playing = true;
                wallLast = null;
                lastTs = null;
                markNextBlank();
                updateInfluence();
                updateFocus();
                if (isDr2) {
                    for (let i = 0; i < 2; i++) spawnDr2();
                } else {
                    // A few letters already drifting out.
                    for (let i = 0; i < 3; i++) {
                        spawnDr1();
                        const l = letters[letters.length - 1];
                        l.age = 0.8 + i * 0.7;
                        l.dist = 40 + i * 70;
                    }
                }
                rafId = requestAnimationFrame(tick);
            }

            function beginBgm() {
                const el = playBgm?.();
                if (el) {
                    _bgmAudio = el;
                    _bgmIsDA = true;
                    el.addEventListener("playing", startGameplay, { once: true });
                    el.addEventListener("error", startGameplay, { once: true });
                    setTimeout(startGameplay, 3000); // music that never starts can't block the game
                    return;
                }
                startGameplay();
            }

            (async () => {
                markNextBlank();
                updateInfluence();
                updateFocus();
                await promptMinigameTutorial(isDr2 ? "hangmansGambitDr2" : "hangmansGambitDr1");
                if (resolved) return;
                if (!isDr2) {
                    const intro = document.createElement("div");
                    intro.className = "hgc-intro";
                    intro.innerHTML = "<span>Hangman's Gambit</span>";
                    overlay.appendChild(intro);
                    setTimeout(() => intro.remove(), 1600);
                    await new Promise((r) => setTimeout(r, 1500)); // the banner crosses first
                }
                showQuestion(3500);
                const introSfx = new Audio(`${extensionFolderPath}/assets/sfx/minigames/minigame-start.wav`);
                let started = false;
                const go = () => { if (!started) { started = true; beginBgm(); } };
                introSfx.addEventListener("ended", go, { once: true });
                introSfx.addEventListener("error", go, { once: true });
                introSfx.play().catch(go);
            })();
        });
    }

    return { run, destroy };
}
