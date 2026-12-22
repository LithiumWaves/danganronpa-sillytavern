// Psyche Taxi (V3). The player drives a taxi through their own mind,
// picking up letter cubes that spell a question, then picks up the passenger
// holding the right answer. vfx/psycheTaxiScene.js draws the 3D; the rules
// are in vfx/psycheTaxiCore.js.
//
// Laid out after V3 Chapter 5 footage, with everything drawn here:
// - intro: the title brushed on over the trial, "Psyche Taxi START!" spaced
//   out on a thin cyan line, a fade through black into the road, an
//   outlined cyan 3-2-1;
// - HUD: along the bottom a striped icon, a pink TIME tag, the timer
//   (mm:ss:mmm, from 07:00:000) in cyan, double cyan rails, a pink PHASE tag
//   and "1/3"; bottom-right a round speedometer (km/h) whose pink arc from
//   E to F is the Influence;
// - the question top-centre as pink-outlined boxes that fill with white
//   letters; complete, it turns orange-gold;
// - "Thinking Time" as a neon sign; the answers as pink pills above the
//   passengers; "Good" in pink script with a burst of rays;
// - outro: one band per phase (question and answer), GOT IT with the
//   player, then the screen shatters and COMPLETE is brushed on.
//
// Controls: ←/→ (A/D) steer, ↑/W/Space accelerate, ↓/S/Shift brake.
// Touch: ◀ ▶ BRAKE (the gas is held for you). Escape backs out.

import { promptMinigameTutorial, destroyMinigameGuideUi } from "../core/onboarding/minigameGuides.js";
import { beginMinigame } from "../core/skip/skipRegistry.js";
import { HG_EFFECTS_CSS, showHangmanGotItBanner } from "./hangmansGambit.js";
import { playShatterWord, ensureBrushFont, BRUSH_FONT_FAMILY } from "./nsdRefute.js";
import { createPsycheTaxiScene, QUESTION_BIOMES } from "./psycheTaxiScene.js";
import {
    createRun, stepRun, splitLines, fmtTaxiTime, KMH, DEFAULT_LIFE, DEFAULT_TIME_S, DEFAULT_LETTERS, SAMPLE_QUESTIONS,
    THINK_SIGN_DELAY_S, THINK_SIGN_S,
} from "./psycheTaxiCore.js";

const PT_ID = "dangan-pt-overlay";
const SIGN_FONT = "PsycheNorican";
const PT_STYLE = "dangan-pt-style";
const SCRIPT = `"Segoe Script", "Brush Script MT", "Lucida Handwriting", "Apple Chancery", cursive`;
const HUD_FONT = `"Bahnschrift", "DIN Condensed", "Arial Narrow", "Roboto Condensed", sans-serif`;
const MONO = `"Consolas", "Lucida Console", "Courier New", monospace`;
// Phase band colours: blue/purple, yellow, magenta, teal.
const BAND = ["#7a5cff", "#ffd21e", "#ff3ad0", "#3fe8d0"];
// Where the answer pills sit (% of the screen), by the number of answers,
// as in the footage: two side by side; three with the middle one on top;
// four with 2 and 3 on top, 1 and 4 below and outside.
const PILL_AT = {
    2: [[21, 32], [79, 32]],
    3: [[21, 37], [50, 27], [79, 37]],
    4: [[21, 37], [28, 27], [72, 27], [79, 37]],
};

// The Thinking Time lettering: Norican (SIL OFL), bundled in assets/fonts/psychetaxi.
let signFontPromise = null;
function ensureSignFont() {
    if (signFontPromise) return signFontPromise;
    try {
        const url = new URL("../assets/fonts/psychetaxi/Norican-Regular.ttf", import.meta.url).href;
        const face = new FontFace(SIGN_FONT, `url("${url}")`);
        signFontPromise = face.load().then((f) => { document.fonts.add(f); return true; }).catch(() => false);
    } catch {
        signFontPromise = Promise.resolve(false);
    }
    return signFontPromise;
}

function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function buildStyles() {
    return `
#${PT_ID} {
    position: fixed; inset: 0; z-index: 2147483645; overflow: hidden; background: transparent;
    touch-action: none; user-select: none; -webkit-user-select: none;
    font-family: ${HUD_FONT};
    --pt-cyan: #4fe6ff; --pt-pink: #ff4fb8; --pt-rail: #3fc8ff;
}
#${PT_ID} .pt-black { position: absolute; inset: 0; background: #000; opacity: 0; transition: opacity 420ms ease; }
#${PT_ID} .pt-black.pt-show { opacity: 1; }
#${PT_ID} .pt-stage { position: absolute; inset: 0; opacity: 0; transition: opacity 600ms ease; }
#${PT_ID} .pt-stage.pt-show { opacity: 1; }
#${PT_ID} .pt-canvas { width: 100%; height: 100%; display: block; }
#${PT_ID} .pt-hud { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity 400ms; }
#${PT_ID}.pt-hud-on .pt-hud { opacity: 1; }
#${PT_ID} .pt-blur { position: absolute; inset: 0; pointer-events: none; opacity: 0;
    background: radial-gradient(ellipse at 50% 55%, transparent 46%, rgba(255,255,255,.10) 70%, rgba(255,255,255,.22));
    -webkit-mask: radial-gradient(ellipse at 50% 55%, transparent 45%, #000 80%); mask: radial-gradient(ellipse at 50% 55%, transparent 45%, #000 80%);
    backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px); }

/* Bottom bar: dark slanted panels joined by thin neon rails */
.pt-bar { position: absolute; left: 3.5%; right: 3.5%; bottom: 3%; height: clamp(26px, 4.4vh, 38px); display: flex; align-items: center; gap: 0; }
.pt-panel { height: 100%; display: flex; align-items: center; gap: clamp(8px, 1.4vw, 18px); padding: 0 clamp(10px, 1.6vw, 22px);
    background: linear-gradient(180deg, rgba(8,14,44,.82), rgba(4,8,28,.7)); border-top: 1px solid rgba(110,210,255,.28); border-bottom: 1px solid rgba(110,210,255,.18);
    clip-path: polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%); box-shadow: inset 0 0 14px rgba(40,120,255,.18); }
.pt-panel.pt-left { flex: 0 0 auto; clip-path: polygon(0 0, 100% 0, calc(100% - 10px) 100%, 0 100%); }
.pt-panel.pt-mid { flex: 0 0 auto; min-width: 22%; justify-content: space-between; }
.pt-ico { display: block; width: clamp(12px, 1.3vw, 18px); height: 62%;
    background: repeating-linear-gradient(180deg, #7ae8ff 0 2px, transparent 2px 4px); filter: drop-shadow(0 0 3px #3fc8ff); }
.pt-ico.pt-wide { width: clamp(34px, 5vw, 70px); height: 60%; background: repeating-linear-gradient(180deg, #7ae8ff 0 2px, transparent 2px 4px);
    -webkit-mask: linear-gradient(90deg, transparent, #000 40%); mask: linear-gradient(90deg, transparent, #000 40%); }
.pt-tag { font: 800 clamp(9px, 1.05vw, 13px)/1 "Arial Black", ${HUD_FONT}; letter-spacing: .5px; color: #ff5ac4; text-shadow: 0 0 6px rgba(255,79,184,.9); }
.pt-time { font: 400 clamp(13px, 1.75vw, 21px)/1 "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #c8f2ff; letter-spacing: 1.5px; min-width: 9ch; text-align: right;
    text-shadow: 0 0 6px rgba(79,200,255,.95), 0 0 1px #fff; font-variant-numeric: tabular-nums; }
.pt-time.pt-pen { color: #ff6a8a; text-shadow: 0 0 6px #ff1a4a; }
.pt-rails { flex: 1; height: 9px; position: relative; margin: 0 -2px; }
.pt-rails::before, .pt-rails::after { content: ""; position: absolute; left: 0; right: 0; height: 2px; background: #6ad8ff; box-shadow: 0 0 6px #2ab0ff, 0 0 2px #fff; }
.pt-rails::before { top: 0; } .pt-rails::after { bottom: 0; }
.pt-rails.pt-short { flex: 0 0 9%; }
.pt-phase { font: 300 clamp(17px, 2.3vw, 27px)/1 "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #f4fbff; letter-spacing: 2px; text-shadow: 0 0 6px rgba(140,210,255,.9); }

/* Speedometer + Influence */
.pt-gauge { position: absolute; right: 6.5%; bottom: 5.5%; width: clamp(104px, 15.5vw, 170px); aspect-ratio: 1; }
.pt-gauge svg { width: 100%; height: 100%; overflow: visible; }
.pt-speed { position: absolute; left: 0; right: 0; top: 33%; text-align: center; font: 200 clamp(24px, 3.9vw, 46px)/1 "Segoe UI", "Helvetica Neue", Arial, sans-serif;
    color: #e4f8ff; letter-spacing: -1px; text-shadow: 0 0 8px #2ab8ff, 0 0 2px #fff; font-variant-numeric: tabular-nums; }
.pt-kmh { position: absolute; left: 0; right: 0; top: 60%; text-align: center; font: 400 clamp(8px, .9vw, 11px)/1 "Segoe UI", Arial, sans-serif; color: #9fe2ff; letter-spacing: .5px; }

/* The question: one slot per letter, rounded bold letters in pink neon */
.pt-q { position: absolute; left: 50%; top: 9.6%; transform: translateX(-50%); width: min(94vw, 980px); text-align: center; pointer-events: none; }
.pt-line { display: flex; justify-content: center; flex-wrap: nowrap; gap: 0; margin: .7vw 0; }
.pt-c { position: relative; display: inline-flex; align-items: center; justify-content: center; width: clamp(13px, 2.15vw, 25px); height: clamp(18px, 2.9vw, 32px);
    font: 900 clamp(15px, 2.45vw, 28px)/1 "Arial Rounded MT Bold", "Varela Round", "Nunito", "Trebuchet MS", "Segoe UI", sans-serif; color: #fff;
    -webkit-text-stroke: 1px #ff4fb8; paint-order: stroke fill;
    text-shadow: 0 0 2px #ff4fb8, 0 0 7px #ff3ab0, 0 0 14px rgba(255,58,176,.55); }
.pt-c.pt-sp { width: clamp(9px, 1.3vw, 15px); }
.pt-c.pt-box::before { content: ""; width: 80%; height: 76%; border: 2px solid #ff5ac4; border-radius: 3px;
    box-shadow: 0 0 6px #ff3ab0, inset 0 0 5px rgba(255,79,184,.65); background: linear-gradient(180deg, rgba(60,0,40,.35), rgba(20,0,20,.2)); }
.pt-c.pt-new { animation: ptLetter .55s ease-out; }
@keyframes ptLetter { 0% { transform: scale(2); opacity: 0; filter: brightness(3); } 40% { opacity: 1; } 100% { transform: none; filter: none; } }
.pt-q.pt-done .pt-c { color: #ffb21e; -webkit-text-stroke: 2px #6a1000; text-shadow: none;
    background: linear-gradient(180deg, #fff27a 15%, #ffb21e 55%, #ff6a0a 90%); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;
    filter: drop-shadow(0 2px 0 #3a0600) drop-shadow(0 0 4px rgba(255,120,30,.6)); }
.pt-q.pt-done { animation: ptDone .5s ease-out; }
@keyframes ptDone { 0% { transform: translateX(-50%) scale(1.06); filter: brightness(2); } 100% { transform: translateX(-50%); } }
.pt-spark { position: absolute; width: 10px; height: 10px; pointer-events: none; background: radial-gradient(circle, #fff 0 30%, transparent 70%); animation: ptSpark .7s ease-out forwards; }
.pt-spark::before, .pt-spark::after { content: ""; position: absolute; left: 4px; top: -6px; width: 2px; height: 22px; background: #fff; box-shadow: 0 0 4px #fff; }
.pt-spark::after { transform: rotate(90deg); }
@keyframes ptSpark { 0% { transform: translate(0,0) scale(.2); opacity: 1; } 100% { transform: translate(var(--dx), var(--dy)) scale(1.1) rotate(45deg); opacity: 0; } }

/* Answers: pills and tethers */
.pt-answers { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity 400ms; }
.pt-answers.pt-show { opacity: 1; }
.pt-answers svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.pt-pill { position: absolute; transform: translate(-50%, -50%); width: 36%; padding: 7px 10px; box-sizing: border-box; text-align: center;
    font: 400 clamp(12px, 1.8vw, 19px)/1.2 "Segoe UI", "Helvetica Neue", Arial, sans-serif; letter-spacing: .5px; color: #fff;
    background: linear-gradient(180deg, #ffc4ee, #ff8ad6 60%, #ff6ac8); border-radius: 999px;
    clip-path: polygon(4% 0, 96% 0, 100% 50%, 96% 100%, 4% 100%, 0 50%);
    text-shadow: 0 0 3px rgba(150,20,100,.9); box-shadow: 0 0 18px rgba(255,120,220,.9); transition: opacity 300ms, transform 300ms; }
.pt-pill.pt-gone { opacity: 0; transform: translate(-50%, -50%) scale(.6); }
.pt-pill.pt-near { filter: brightness(1.18); }

/* Pop-ups */
/* Thinking Time: a neon sign. It starts unlit (hollow dark outlines), the script
   lights up, then the board and stars a beat later; classes are driven by
   thinkingTime(). Sizes in cqw so it scales with the sign. */
.pt-sign { position: absolute; left: 48.5%; top: 21%; width: min(43vw, 780px); aspect-ratio: 2.25; transform: translateX(-50%); pointer-events: none; container-type: inline-size; animation: ptSignIn .12s ease-out; }
@keyframes ptSignIn { from { opacity: 0; } to { opacity: 1; } }
.pt-sign .pt-art { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.pt-sign .pt-board-fill { fill: rgba(8,5,16,.8); }
.pt-sign .pt-tube { fill: none; stroke: #2e2e1e; stroke-width: 6; }
.pt-sign .pt-glow-in { fill: none; stroke: transparent; stroke-width: 9; }
.pt-sign .pt-star path.pt-out { fill: rgba(16,16,10,.35); stroke: #34342a; stroke-width: 4; stroke-linejoin: round; }
.pt-sign .pt-star path.pt-core { fill: transparent; }
.pt-sign .pt-plus { stroke: #7ae8ff; stroke-width: 1.6; stroke-linecap: round; opacity: 0; animation: ptPlus 1.1s ease-in-out infinite; }
.pt-sign .pt-plus:nth-of-type(2) { animation-delay: .35s; } .pt-sign .pt-plus:nth-of-type(3) { animation-delay: .7s; }
@keyframes ptPlus { 0%, 55%, 100% { opacity: 0; } 70% { opacity: .95; } }
.pt-sign .pt-text { position: absolute; inset: 0; transform: rotate(-6deg); font-family: "PsycheNorican", ${SCRIPT}; font-size: 31cqw; line-height: .92; }
.pt-sign .pt-line1, .pt-sign .pt-line2 { position: absolute; white-space: nowrap; }
.pt-sign .pt-line1 { left: 0%; top: -4%; } .pt-sign .pt-line2 { left: 33%; top: 36%; }
.pt-sign .pt-w { position: relative; display: block; isolation: isolate; color: rgba(30,26,18,.55); }
.pt-sign .pt-w::before { content: attr(data-t); position: absolute; left: 0; top: 0; z-index: -1; color: transparent; -webkit-text-stroke: .07em #55553a; }
/* lit script: pale core, saturated tube outline, pink glow */
.pt-sign.pt-text-on .pt-w { color: #ffd3f3; -webkit-text-stroke: .006em #fff0fa; text-shadow: 0 0 2px #fff, 0 0 5px rgba(255,190,240,.95); }
.pt-sign.pt-text-on .pt-w::before { color: #ff52c6; -webkit-text-stroke: .082em #ff3fb8; text-shadow: 0 0 5px #ff3fb8, 0 0 14px #ff1fa8, 0 0 32px rgba(255,31,168,.75); }
/* lit board and stars */
.pt-sign.pt-board-on .pt-tube { stroke: #eaff3a; filter: drop-shadow(0 0 3px #d8ff2a) drop-shadow(0 0 10px #b8ff1a); }
.pt-sign.pt-board-on .pt-glow-in { stroke: rgba(255,150,40,.55); filter: blur(4px); }
.pt-sign.pt-board-on .pt-star.pt-c path.pt-out { stroke: #5af0ff; fill: rgba(90,240,255,.22); filter: drop-shadow(0 0 4px #3fe8ff) drop-shadow(0 0 10px #3fe8ff); }
.pt-sign.pt-board-on .pt-star.pt-c path.pt-core { fill: rgba(220,255,80,.85); filter: blur(1.5px); }
.pt-sign.pt-board-on .pt-star.pt-y path.pt-out { stroke: #ffe83a; fill: rgba(255,232,58,.4); filter: drop-shadow(0 0 4px #ffe82a) drop-shadow(0 0 10px #ffc800); }
.pt-sign.pt-board-on .pt-star.pt-y path.pt-core { fill: rgba(255,248,170,.9); filter: blur(1.5px); }
.pt-sign.pt-board-on .pt-star { animation: ptStarPop .35s ease-out; transform-box: fill-box; transform-origin: center; }
@keyframes ptStarPop { 0% { transform: scale(.6); } 60% { transform: scale(1.18); } 100% { transform: scale(1); } }
.pt-sign.pt-text-on.pt-board-on { animation: ptPulse 2.4s ease-in-out infinite; }
@keyframes ptPulse { 0%, 100% { filter: brightness(1); } 50% { filter: brightness(1.14); } }
.pt-good { position: absolute; left: 50%; top: 18%; transform: translateX(-50%); pointer-events: none; width: min(60vw, 560px); aspect-ratio: 2.4; animation: ptGood 1.5s ease-out forwards; }
.pt-good svg { position: absolute; inset: -30%; width: 160%; height: 160%; }
.pt-good span { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font: 400 clamp(44px, 9vw, 104px)/1 ${SCRIPT};
    color: #ffd8f2; -webkit-text-stroke: 1px #ff5ad0; text-shadow: 0 0 4px #fff, 0 0 14px #ff3ad0, 0 0 28px #ff1aa0; transform: rotate(-6deg); }
/* Miss: the wrong-answer banner, black spiky letters over a red ink splat */
.pt-miss { position: absolute; inset: 0; pointer-events: none; animation: ptMiss 2.2s ease-out forwards; }
.pt-miss::before { content: ""; position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 48%, rgba(240,30,150,.62), rgba(225,25,140,.5) 70%, rgba(200,20,130,.42));
    -webkit-backdrop-filter: blur(2.5px); backdrop-filter: blur(2.5px); }
.pt-miss svg { position: absolute; inset: 0; width: 100%; height: 100%; }
@keyframes ptMiss { 0% { opacity: 0; transform: scale(1.35); } 6% { opacity: 1; transform: scale(1); } 68% { opacity: 1; } 100% { opacity: 0; transform: scale(1.04); } }
@keyframes ptGood { 0% { opacity: 0; transform: translateX(-50%) scale(.5); } 14% { opacity: 1; transform: translateX(-50%) scale(1.08); } 24% { transform: translateX(-50%) scale(1); } 75% { opacity: 1; } 100% { opacity: 0; transform: translateX(-50%) scale(1.15); filter: blur(2px); } }
.pt-hit { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at 50% 55%, transparent 40%, rgba(255,20,60,.55)); animation: ptHit .5s ease-out forwards; }
@keyframes ptHit { from { opacity: 1; } to { opacity: 0; } }
.pt-white { position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; transition: opacity 260ms ease; }
.pt-white.pt-show { opacity: 1; }

/* Intro */
.pt-logo { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); height: 40vh; pointer-events: none; }
.pt-logo .pt-brush { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -54%) rotate(-3deg); white-space: nowrap;
    font: 400 clamp(64px, 14vw, 190px)/1 "${BRUSH_FONT_FAMILY}", ${SCRIPT};
    background: linear-gradient(100deg, #f2ff4a 0 9%, #4fe6ff 14% 44%, #c8f4ff 47%, #4fe6ff 52% 88%, #f2ff4a 92%);
    -webkit-background-clip: text; background-clip: text; color: transparent; -webkit-text-fill-color: transparent;
    filter: drop-shadow(0 0 1px #fff) drop-shadow(0 0 10px rgba(79,230,255,.6)) drop-shadow(3px 4px 0 rgba(0,20,40,.55));
    clip-path: inset(0 100% 0 0); animation: ptPaint .75s cubic-bezier(.3,.8,.3,1) forwards; }
@keyframes ptPaint { to { clip-path: inset(0 0 0 0); } }
.pt-logo .pt-line { position: absolute; left: 6%; right: 6%; top: 50%; height: 2px; margin: 0;
    background: linear-gradient(90deg, transparent, var(--pt-cyan) 15%, #e8fbff 50%, var(--pt-cyan) 85%, transparent); box-shadow: 0 0 8px var(--pt-cyan);
    transform: scaleX(0); animation: ptLineIn .5s .25s ease-out forwards; }
@keyframes ptLineIn { to { transform: scaleX(1); } }
.pt-logo .pt-sub { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); text-align: center;
    font: 300 clamp(13px, 2vw, 22px)/1 "Georgia", "Times New Roman", serif; letter-spacing: .55em; color: #fff;
    text-shadow: 0 0 6px rgba(79,230,255,.9), 0 0 2px #000; opacity: 0; animation: ptFade .4s .35s ease-out forwards; }
@keyframes ptFade { to { opacity: 1; } }
.pt-logo.pt-out { animation: ptWipe .7s ease-in forwards; }
@keyframes ptWipe { to { clip-path: inset(0 0 0 100%); opacity: .2; } }
.pt-count { position: absolute; left: 50%; top: 34%; transform: translate(-50%, -50%); pointer-events: none;
    font: 900 clamp(64px, 15vw, 150px)/1 "Arial Black", "Segoe UI", sans-serif; color: rgba(60,200,255,.12);
    -webkit-text-stroke: 3px #8ff0ff; text-shadow: 0 0 10px #2ab8ff, 0 0 26px #1a8aff; animation: ptCount 1s ease-out forwards; }
@keyframes ptCount { 0% { transform: translate(-50%, -50%) scale(1.8); opacity: 0; } 25% { transform: translate(-50%, -50%) scale(1); opacity: 1; } 80% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -60%) scale(.9); } }

/* Phase bands */
.pt-bands { position: absolute; left: 0; right: 0; top: 14%; display: flex; flex-direction: column; gap: 2.2vh; pointer-events: auto; }
.pt-band { position: relative; height: 15vh; min-height: 70px; opacity: 0; transform: translateX(12%); transition: opacity 260ms, transform 320ms cubic-bezier(.2,.9,.3,1);
    background: linear-gradient(90deg, rgba(10,6,30,.88), rgba(14,8,40,.72) 60%, rgba(10,6,30,.55));
    border-top: 2px solid var(--c); border-bottom: 2px solid var(--c); box-shadow: 0 0 12px var(--c), inset 0 0 18px rgba(0,0,0,.6); }
.pt-band.pt-show { opacity: 1; transform: none; }
.pt-band .pt-bn { position: absolute; left: 3%; top: 10%; font: italic 900 clamp(14px, 2.4vw, 26px)/.95 "Arial Black", "Segoe UI", sans-serif; color: #f4f4ff;
    letter-spacing: 1px; transform: skewX(-12deg); text-shadow: 2px 2px 0 rgba(0,0,0,.6); }
.pt-band .pt-bn b { display: block; color: var(--c); font-size: 1.6em; padding-left: 1.2em; text-shadow: 0 0 8px var(--c); }
.pt-band .pt-bq { position: absolute; left: 15%; top: 12%; width: 48%; font: 400 clamp(13px, 2.1vw, 22px)/1.25 "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #fff; }
.pt-band .pt-ba { position: absolute; right: 4%; bottom: 12%; width: 42%; padding: 6px 12px; box-sizing: border-box; text-align: center;
    font: 400 clamp(13px, 2.1vw, 22px)/1.2 "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #fff;
    background: linear-gradient(90deg, rgba(0,0,0,.35), color-mix(in srgb, var(--c) 45%, #000)); border: 2px solid var(--c);
    clip-path: polygon(3% 0, 100% 0, 97% 100%, 0 100%); }
.pt-band .pt-bars { position: absolute; left: 3%; bottom: 0; width: 10%; height: 30%; background: repeating-linear-gradient(90deg, var(--c) 0 5px, transparent 5px 8px);
    -webkit-mask: linear-gradient(0deg, #000, transparent); mask: linear-gradient(0deg, #000, transparent); opacity: .8; }

/* Touch */
.pt-touch { position: absolute; left: 0; right: 0; bottom: 70px; display: none; justify-content: space-between; padding: 0 14px; pointer-events: none; }
@media (pointer: coarse) { .pt-touch { display: flex; } }
.pt-touch div { display: flex; gap: 10px; }
.pt-touch button { pointer-events: auto; width: 64px; height: 64px; border-radius: 50%; border: 2px solid #9ff0ff; background: rgba(10,20,60,.55); color: #fff; font: 700 13px ${HUD_FONT}; }
.pt-touch button.pt-held { background: rgba(79,230,255,.5); }

${HG_EFFECTS_CSS}
`;
}

// A five-point star path of outer radius r (inner ratio k), pointing up.
function starPath(r, k = 0.48) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * k : r;
        pts.push(`${(Math.cos(a) * rr).toFixed(1)} ${(Math.sin(a) * rr).toFixed(1)}`);
    }
    return `M${pts.join(" L")} Z`;
}

// The Thinking Time sign's board and stars (the script is HTML over it).
function signArtSvg() {
    const star = (cls, x, y, r, rot) => `<g transform="translate(${x} ${y}) rotate(${rot})"><g class="pt-star ${cls}">
        <path class="pt-out" d="${starPath(r)}"/><path class="pt-core" d="${starPath(r * 0.5, 0.5)}"/></g></g>`;
    const plus = (x, y, r = 5) => `<path class="pt-plus" d="M${x - r} ${y} H${x + r} M${x} ${y - r} V${y + r}"/>`;
    return `<svg class="pt-art" viewBox="0 0 450 200" aria-hidden="true">
        <rect class="pt-board-fill" x="24" y="38" width="402" height="142" rx="24"/>
        <rect class="pt-glow-in" x="30" y="44" width="390" height="130" rx="19"/>
        <rect class="pt-tube" x="24" y="38" width="402" height="142" rx="24"/>
        ${star("pt-c", 60, 172, 42, -14)}${star("pt-y", 402, 160, 46, 10)}${star("pt-c", 420, 38, 17, 8)}
        ${plus(16, 30)}${plus(440, 96, 6)}${plus(150, 14, 4)}${plus(240, 192, 4)}
    </svg>`;
}

// "Miss": the wrong-answer banner (the game's reads the same). The screen washes
// magenta and blurs, a translucent crimson ink splat spreads out in two wings
// with a spray of droplets, thin black spikes burst from the word, and "Miss" is
// set in heavy dark letters. Redrawn here.
function missSvg() {
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const cx = 500, cy = 292;
    let blobs = "";
    const blob = (x, y, rx, ry, rot) => { blobs += `<ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="${rx.toFixed(0)}" ry="${ry.toFixed(0)}" transform="rotate(${rot.toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})"/>`; };
    // Two wings thrown up and out, a body low and wide.
    for (let k = 0; k < 7; k++) { blob(cx - 210 - rnd() * 150, cy - 70 - rnd() * 90, 90 + rnd() * 90, 50 + rnd() * 50, -30 + rnd() * 40); blob(cx + 210 + rnd() * 150, cy - 60 - rnd() * 90, 90 + rnd() * 90, 50 + rnd() * 50, 30 - rnd() * 40); }
    for (let k = 0; k < 8; k++) blob(cx + (rnd() - 0.5) * 380, cy + 10 + (rnd() - 0.2) * 110, 90 + rnd() * 120, 40 + rnd() * 50, (rnd() - 0.5) * 24);
    let drops = "";
    for (let i = 0; i < 40; i++) {
        const a = rnd() * Math.PI * 2, r = 260 + rnd() * 330;
        drops += `<circle cx="${(cx + Math.cos(a) * r * 1.2).toFixed(0)}" cy="${(cy + Math.sin(a) * r * 0.5).toFixed(0)}" r="${(3 + rnd() * 15).toFixed(0)}"/>`;
    }
    let spikes = "";
    for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2 + rnd() * 0.12, r0 = 95 + rnd() * 25, r1 = r0 + 40 + rnd() * 110, w = 0.012 + rnd() * 0.014;
        const pt = (aa, rr) => `${(cx + Math.cos(aa) * rr * 1.7).toFixed(0)} ${(cy + Math.sin(aa) * rr * 0.55).toFixed(0)}`;
        spikes += `<path d="M${pt(a - w, r0)} L${pt(a, r1)} L${pt(a + w, r0)} Z"/>`;
    }
    return `<svg viewBox="0 0 1000 562" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
            <filter id="ptInk" x="-20%" y="-30%" width="140%" height="160%">
                <feTurbulence type="fractalNoise" baseFrequency=".022" numOctaves="3" seed="4" result="n"/>
                <feDisplacementMap in="SourceGraphic" in2="n" scale="46" xChannelSelector="R" yChannelSelector="G" result="d"/>
                <feGaussianBlur in="d" stdDeviation=".9"/>
            </filter>
            <linearGradient id="ptMissRed" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff3a6c"/><stop offset=".55" stop-color="#f21650"/><stop offset="1" stop-color="#cc0a42"/></linearGradient>
        </defs>
        <g filter="url(#ptInk)" fill="url(#ptMissRed)" opacity=".8">${blobs}${drops}</g>
        <g fill="#16040c" opacity=".85">${spikes}</g>
        <text x="${cx}" y="${cy + 46}" text-anchor="middle" font-family="'Arial Black','Impact','Segoe UI',sans-serif" font-weight="900" font-size="132"
            fill="#12030a" fill-opacity=".9" stroke="#12030a" stroke-opacity=".9" stroke-width="5" stroke-linejoin="round" transform="skewX(-8) translate(${((cy + 46) * 0.1405).toFixed(0)} 0)" style="letter-spacing:-3px">Miss</text>
    </svg>`;
}

function raysSvg(color) {
    let rays = "";
    for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2 + (i % 2) * 0.05;
        const r0 = 18 + (i % 3) * 3, r1 = i % 2 ? 40 : 50;
        rays += `<line x1="${50 + Math.cos(a) * r0}" y1="${50 + Math.sin(a) * r0 * 0.6}" x2="${50 + Math.cos(a) * r1}" y2="${50 + Math.sin(a) * r1 * 0.6}" stroke="${color}" stroke-width="${i % 2 ? 0.5 : 0.9}" stroke-linecap="round"/>`;
    }
    return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="filter:drop-shadow(0 0 2px ${color})">${rays}
        <ellipse cx="50" cy="50" rx="16" ry="9" fill="${color}" opacity=".35"/></svg>`;
}

// The speedometer: an outer ring of ticks (cyan), the Influence arc (pink,
// E at the bottom-left to F at the top-right) with a heart at F and a green
// star marker at its tip.
function gaugeSvg() {
    let ticks = "";
    for (let i = 0; i <= 40; i++) {
        const a = (-220 + i * 6.5) * Math.PI / 180, big = i % 5 === 0;
        const r0 = big ? 41 : 43.5, r1 = 46.5;
        ticks += `<line x1="${50 + Math.cos(a) * r0}" y1="${50 + Math.sin(a) * r0}" x2="${50 + Math.cos(a) * r1}" y2="${50 + Math.sin(a) * r1}" stroke="#8fe8ff" stroke-width="${big ? 1.4 : 0.7}"/>`;
    }
    return `<svg viewBox="0 0 100 100">
        <defs>
            <radialGradient id="ptDial" cx="50%" cy="42%" r="60%"><stop offset="0" stop-color="#16285a" stop-opacity=".85"/><stop offset=".7" stop-color="#070c26" stop-opacity=".85"/><stop offset="1" stop-color="#03051a" stop-opacity=".9"/></radialGradient>
            <filter id="ptGlow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
        </defs>
        <circle cx="50" cy="50" r="39" fill="url(#ptDial)"/>
        <circle cx="50" cy="50" r="46.5" fill="none" stroke="rgba(80,200,255,.35)" stroke-width=".6"/>
        <g filter="url(#ptGlow)">${ticks}
        <path d="${arcPath(1, 46.5, 120, 330)}" stroke="#4fd8ff" stroke-width="1.2" fill="none" opacity=".85"/>
        <path class="pt-needle" d="" stroke="#e8fbff" stroke-width="2.4" fill="none" stroke-linecap="round"/></g>
        <circle cx="50" cy="50" r="27" fill="none" stroke="rgba(80,200,255,.25)" stroke-width=".6"/>
        <path d="${arcPath(1)}" stroke="rgba(255,79,184,.16)" stroke-width="5.5" fill="none" stroke-linecap="round"/>
        <g filter="url(#ptGlow)">
            <path class="pt-life" d="${arcPath(1)}" stroke="#ff5ac4" stroke-width="5" fill="none" stroke-linecap="round"/>
            <path class="pt-life2" d="${arcPath(1, 30.2)}" stroke="#d8ff5a" stroke-width="1.4" fill="none" stroke-dasharray="2.2 1.2"/>
            <path class="pt-star" d="" fill="#5aff7a"/>
        </g>
        <text x="${50 + Math.cos(2.62) * 37}" y="${50 + Math.sin(2.62) * 37 + 3}" fill="#ff5ac4" font-size="7" font-weight="700" font-family="Arial" text-anchor="middle">E</text>
        <text x="${50 + Math.cos(-0.7) * 42 + 3}" y="${50 + Math.sin(-0.7) * 42 + 3}" fill="#ff5ac4" font-size="7" font-weight="700" font-family="Arial">F</text>
        <path d="M${50 + Math.cos(-0.86) * 42} ${50 + Math.sin(-0.86) * 42 + 0.5} l-2.6 -2.6 a1.7 1.7 0 0 1 2.6 -2.2 a1.7 1.7 0 0 1 2.6 2.2 z" fill="#ff5ac4"/>
    </svg>`;
}
// The Influence arc runs from 150° (E) clockwise to -45° (F), at radius 35.
function arcPath(frac, r = 35, from = 150, span0 = 165) {
    const a0 = from * Math.PI / 180, span = span0 * Math.PI / 180;
    const a1 = a0 + span * Math.max(0.0001, Math.min(1, frac));
    const p = (a) => `${(50 + Math.cos(a) * r).toFixed(2)} ${(50 + Math.sin(a) * r).toFixed(2)}`;
    return `M${p(a0)} A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)}`;
}

export function createPsycheTaxiController({
    extensionFolderPath = "",
    awardMonocoins = null,
    deductMonocoins = null,
    restoreTheme = null,
    pauseDynamicAudio = null,
    resumeDynamicAudio = null,
    playBgm = null,
    getPlayerSpriteUrl = null,
} = {}) {
    let _bgm = null, _bgmIsDA = false;
    let _scene = null;

    // The old shared effects folder (traffic hits keep their existing sound).
    const sfx = (name) => { new Audio(`${extensionFolderPath}/assets/sfx/minigames/${name}`).play().catch(() => {}); };

    // ── Sound: assets/classtrial/minigames ──
    const SND = `${extensionFolderPath}/assets/classtrial/minigames`;
    const SOUNDS = {
        start:   ["Psychecar_start.wav", 0.8],        // the intro: the engine starting, idling
        count:   ["PsycheCountdown.mp3", 0.9],        // 3-2-1-GO, beats at 0.15 / 1.15 / 2.15 / 3.15 s
        collect: ["Psychebox_collect.wav", 0.75],     // a letter cube
        squeal:  ["Psychecar_break.wav", 0.7],        // the road edge, hard braking
        runover: ["Psychecar_runover.wav", 0.9],      // driving into an answer figure
        high:    ["PsycheQuestionHigh.mp3", 0.85],    // the question turns gold
        think:   ["PsycheThinkingTime.mp3", 0.85],    // the sign lights up
        good:    ["PsycheGood.wav", 0.9],
        bad:     ["PsycheBad.mp3", 0.9],              // "Miss"
        results: ["PsycheResults.mp3", 0.9],          // the phase bands
    };
    const liveSounds = new Set();
    let warmSounds = [];
    function warmUp() {
        warmSounds = Object.values(SOUNDS).map(([file]) => { const a = new Audio(`${SND}/${file}`); a.preload = "auto"; a.load(); return a; });
    }
    function sound(key, { volume } = {}) {
        const def = SOUNDS[key];
        if (!def) return null;
        const a = new Audio(`${SND}/${def[0]}`);
        a.volume = Math.min(1, volume ?? def[1]);
        liveSounds.add(a);
        a.addEventListener("ended", () => liveSounds.delete(a), { once: true });
        a.play().catch(() => liveSounds.delete(a));
        return a;
    }
    function fadeOut(a, ms = 400) {
        if (!a) return;
        const v0 = a.volume, t0 = performance.now();
        (function step(now) {
            const u = Math.min(1, (now - t0) / ms);
            try { a.volume = Math.max(0, v0 * (1 - u)); } catch {}
            if (u < 1) requestAnimationFrame(step); else { try { a.pause(); } catch {} liveSounds.delete(a); }
        })(t0);
    }
    function stopSounds() {
        for (const a of liveSounds) { try { a.pause(); } catch {} }
        liveSounds.clear();
        warmSounds = [];
    }

    // The tyre squeal: not twice within a gap; a brake squeal is cut when the key is let go.
    let lastSqueal = 0, squealAudio = null, squealFromBrake = false;
    function squeal(gap = 700, fromBrake = false) {
        const t = performance.now();
        if (t - lastSqueal < gap) return;
        lastSqueal = t;
        squealAudio = sound("squeal");
        squealFromBrake = fromBrake;
    }
    function cutSqueal() {
        if (squealFromBrake && squealAudio) fadeOut(squealAudio, 90);
        squealAudio = null; squealFromBrake = false;
    }

    // The engine: Psychecar_go.wav is steady for ~20 s then fades, so its steady
    // stretch loops (Web Audio), its pitch and level following the car's speed.
    let _ctx = null, _engineBuf = null, _engine = null;
    async function prepareEngine() {
        try {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return;
            _ctx = _ctx || new AC();
            const res = await fetch(`${SND}/Psychecar_go.wav`);
            _engineBuf = await _ctx.decodeAudioData(await res.arrayBuffer());
        } catch { _engineBuf = null; }
    }
    function startEngine() {
        if (_engine) return;
        try {
            if (_ctx && _engineBuf) {
                _ctx.resume?.();
                const src = _ctx.createBufferSource();
                src.buffer = _engineBuf; src.loop = true;
                // Loop points picked offline for a clean join (no click): the drone is
                // steady from about 1 s to 20 s, and these two samples line up.
                src.loopStart = 1.895; src.loopEnd = Math.min(19.693, _engineBuf.duration - 1);
                const gain = _ctx.createGain();
                gain.gain.value = 0;
                src.connect(gain).connect(_ctx.destination);
                src.start(0, 0.4);
                gain.gain.setTargetAtTime(0.45, _ctx.currentTime, 0.25);
                _engine = { src, gain };
                return;
            }
        } catch { /* fall through to a plain looping element */ }
        const a = new Audio(`${SND}/Psychecar_go.wav`);
        a.loop = true; a.volume = 0.45;
        a.play().catch(() => {});
        _engine = { audio: a };
    }
    function setEngine(speedFrac) {
        if (!_engine) return;
        const f = Math.max(0, Math.min(1, speedFrac));
        if (_engine.src) {
            _engine.src.playbackRate.setTargetAtTime(0.88 + 0.34 * f, _ctx.currentTime, 0.15);
            _engine.gain.gain.setTargetAtTime(0.3 + 0.25 * f, _ctx.currentTime, 0.2);
        } else if (_engine.audio) {
            _engine.audio.playbackRate = 0.88 + 0.34 * f;
        }
    }
    function stopEngine(ms = 400) {
        const e = _engine;
        _engine = null;
        if (!e) return;
        if (e.src) {
            try {
                e.gain.gain.cancelScheduledValues(_ctx.currentTime);
                e.gain.gain.setTargetAtTime(0, _ctx.currentTime, ms / 3000);
                e.src.stop(_ctx.currentTime + ms / 1000 + 0.1);
            } catch {}
        } else if (e.audio) fadeOut(e.audio, ms);
    }

    function stopBgm() {
        if (!_bgm) return;
        _bgm.pause();
        if (!_bgmIsDA) _bgm.src = "";
        _bgm = null;
        _bgmIsDA = false;
    }

    function destroy() {
        stopBgm();
        stopSounds();
        stopEngine(0);
        try { _ctx?.close(); } catch {}
        _ctx = null; _engineBuf = null;
        try { _scene?.dispose(); } catch {}
        _scene = null;
        document.getElementById(PT_ID)?.remove();
        document.getElementById(PT_STYLE)?.remove();
        document.getElementById("hg-damage-flash")?.remove();
        destroyMinigameGuideUi();
        document.body.classList.remove("hg-shaking");
    }

    // questions: [{ q, answers, correct }] (1–4; a sample set if empty).
    // physics: overrides (Twin Six, Spacewalk's shock); letters: per cube
    // (Clear Mind). Resolves { won, wrong, hits, timeLeft, answers } or null.
    async function run({
        questions = [], time = DEFAULT_TIME_S, life = DEFAULT_LIFE, physics = {}, letters = DEFAULT_LETTERS,
        seed = null, tutorial = true,
    } = {}) {
        destroy();
        pauseDynamicAudio?.();
        ensureBrushFont();
        ensureSignFont();
        warmUp();
        prepareEngine();
        const game = createRun({
            questions: questions && questions.length ? questions : SAMPLE_QUESTIONS,
            seed: seed ?? ((Date.now() & 0xffff) + 1), physics, letters, time, life,
        });
        const qs = game.qs;

        const styleEl = document.createElement("style");
        styleEl.id = PT_STYLE;
        styleEl.textContent = buildStyles();
        document.head.appendChild(styleEl);

        const overlay = document.createElement("div");
        overlay.id = PT_ID;
        overlay.innerHTML = `
            <div class="pt-black"></div>
            <div class="pt-stage"></div>
            <div class="pt-blur"></div>
            <div class="pt-hud">
                <div class="pt-q"></div>
                <div class="pt-answers"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none"></svg></div>
                <div class="pt-gauge">${gaugeSvg()}<div class="pt-speed">0</div><div class="pt-kmh">Km/h</div></div>
                <div class="pt-bar">
                    <div class="pt-panel pt-left"><i class="pt-ico"></i><span class="pt-tag">TIME</span><span class="pt-time">${fmtTaxiTime(game.timeLeft)}</span></div>
                    <i class="pt-rails pt-short"></i>
                    <div class="pt-panel pt-mid"><span class="pt-tag">PHASE</span><span class="pt-phase">1/${qs.length}</span></div>
                    <i class="pt-rails"></i><i class="pt-ico pt-wide"></i>
                </div>
                <div class="pt-touch">
                    <div><button type="button" data-k="left">◀</button><button type="button" data-k="right">▶</button></div>
                    <div><button type="button" data-k="brake">BRAKE</button></div>
                </div>
            </div>
            <div class="pt-white"></div>`;
        document.body.appendChild(overlay);
        const $ = (sel) => overlay.querySelector(sel);
        const timerEl = $(".pt-time"), phaseEl = $(".pt-phase"), qEl = $(".pt-q"), speedEl = $(".pt-speed");
        const lifeEl = $(".pt-life"), life2El = $(".pt-life2"), starEl = $(".pt-star"), needleEl = $(".pt-needle");
        const answersEl = $(".pt-answers"), tetherSvg = answersEl.querySelector("svg"), blurEl = $(".pt-blur");
        const whiteEl = $(".pt-white"), blackEl = $(".pt-black"), stageEl = $(".pt-stage");

        const coarse = window.matchMedia?.("(pointer: coarse)")?.matches || false;
        try {
            _scene = await createPsycheTaxiScene({ container: stageEl, road: game.road, coarse });
        } catch (err) {
            console.warn("[Dangan][PsycheTaxi] 3D failed:", err);
            destroy();
            resumeDynamicAudio?.();
            return null;
        }
        const scene = _scene;
        scene.setBiome(QUESTION_BIOMES[0]);

        return new Promise((resolve) => {
            const input = { left: false, right: false, gas: false, brake: false };
            let phase = "intro", resolved = false, rafId = null, lastTs = null, penaltyTimer = null;
            let pillEls = [], lastZoneKey = "";
            const incorrect = new Audio(`${extensionFolderPath}/assets/monokuma/incorrect-answer.wav`);
            incorrect.load();

            // ── The question letters ──
            function renderQuestion(fresh = []) {
                const text = qs[game.q].q;
                const lines = splitLines(text);
                let i = 0;
                qEl.innerHTML = lines.map((ln, li) => {
                    const html = [...ln].map((ch) => {
                        const c = game.slots[i];
                        const idx = i++;
                        if (!c.slot) return `<span class="pt-c pt-sp"></span>`;
                        if (!c.shown) return `<span class="pt-c pt-box" data-i="${idx}"></span>`;
                        return `<span class="pt-c${fresh.includes(idx) ? " pt-new" : ""}" data-i="${idx}">${escapeHtml(ch)}</span>`;
                    }).join("");
                    if (li < lines.length - 1) i++; // the space the split dropped
                    return `<div class="pt-line">${html}</div>`;
                }).join("");
                qEl.classList.toggle("pt-done", game.slots.every((c) => !c.slot || c.shown));
                for (const idx of fresh) sparkleAt(qEl.querySelector(`[data-i="${idx}"]`));
            }
            function sparkleAt(el) {
                if (!el) return;
                const r = el.getBoundingClientRect(), o = overlay.getBoundingClientRect();
                for (let n = 0; n < 5; n++) {
                    const s = document.createElement("i");
                    s.className = "pt-spark";
                    s.style.left = `${r.left - o.left + r.width / 2 - 5}px`;
                    s.style.top = `${r.top - o.top + r.height / 2 - 5}px`;
                    s.style.setProperty("--dx", `${(Math.random() - 0.5) * 60}px`);
                    s.style.setProperty("--dy", `${(Math.random() - 0.5) * 50}px`);
                    overlay.appendChild(s);
                    setTimeout(() => s.remove(), 720);
                }
            }

            // ── Answers: pills high and low, tethered to the passengers ──
            function buildPills() {
                const z = game.zone;
                pillEls.forEach((p) => p.remove());
                pillEls = [];
                if (!z) return;
                const q = qs[game.q];
                q.answers.forEach((a, k) => {
                    const lay = z.layout[k];
                    const p = document.createElement("div");
                    p.className = "pt-pill";
                    p.textContent = a;
                    const [left, top] = PILL_AT[q.answers.length]?.[k] || [50 + lay.x * 40, lay.row ? 27 : 37];
                    p.style.left = `${left}%`;
                    p.style.top = `${top}%`;
                    if (!z.standing.includes(k)) p.classList.add("pt-gone");
                    answersEl.appendChild(p);
                    pillEls.push(p);
                });
            }
            function updateTethers() {
                const z = game.zone;
                if (!z || phase === "intro") { tetherSvg.innerHTML = ""; return; }
                let html = "";
                const W = overlay.clientWidth || 1, H = overlay.clientHeight || 1;
                z.standing.forEach((k) => {
                    const pill = pillEls[k];
                    if (!pill) return;
                    const pr = pill.getBoundingClientRect();
                    const pt = scene.project(z.s, z.layout[k].x, 3.6);
                    if (pt.behind) return;
                    const x1 = ((pr.left + pr.width / 2) / W) * 1000, y1 = ((pr.bottom - 2) / H) * 1000;
                    const x2 = pt.x * 1000, y2 = pt.y * 1000;
                    html += `<path d="M${x1 - 14} ${y1} L${x2} ${y2} L${x1 + 14} ${y1} Z" fill="rgba(255,150,230,.28)"/>`;
                    html += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,200,240,.7)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
                    pill.classList.toggle("pt-near", Math.abs(z.layout[k].x - game.car.x) < 0.2);
                });
                tetherSvg.innerHTML = html;
            }

            function popGood() {
                const el = document.createElement("div");
                el.className = "pt-good";
                el.innerHTML = `${raysSvg("#ffe8fa")}<span>Good</span>`;
                overlay.appendChild(el);
                setTimeout(() => el.remove(), 1550);
            }
            function popMiss() {
                const el = document.createElement("div");
                el.className = "pt-miss";
                el.innerHTML = missSvg();
                overlay.appendChild(el);
                setTimeout(() => el.remove(), 2300);
            }
            // Thinking Time, as in the footage: the sign appears unlit, the script
            // lights up at 1.0 s, the board and stars at 1.25 s, a flicker at 1.5 s
            // (the road turns purple under it), another at 5.15 s, and it cuts away
            // at 5.65 s. The sound starts as the script lights.
            function thinkingTime() {
                const el = document.createElement("div");
                el.className = "pt-sign";
                el.innerHTML = `${signArtSvg()}<div class="pt-text"><div class="pt-line1"><span class="pt-w" data-t="Thinking">Thinking</span></div><div class="pt-line2"><span class="pt-w" data-t="Time">Time</span></div></div>`;
                overlay.appendChild(el);
                const lit = { text: false, board: false };
                const paint = (off = false) => {
                    el.classList.toggle("pt-text-on", lit.text && !off);
                    el.classList.toggle("pt-board-on", lit.board && !off);
                };
                const at = (ms, fn) => setTimeout(() => { if (!resolved && el.isConnected) fn(); }, ms);
                const blink = (ms) => { paint(true); at(ms, () => paint()); };
                at(1000, () => { lit.text = true; paint(); sound("think"); at(80, () => blink(70)); });
                at(1250, () => { lit.board = true; paint(); });
                at(1500, () => { blink(90); scene.setBiome("answer"); scene.flash(0.12); });
                at(5150, () => { blink(90); at(160, () => blink(60)); });
                setTimeout(() => el.remove(), THINK_SIGN_S * 1000);
            }
            function hitFx() {
                const h = document.createElement("div");
                h.className = "pt-hit";
                overlay.appendChild(h);
                setTimeout(() => h.remove(), 520);
                scene.hitFx();
                document.body.classList.add("hg-shaking");
                setTimeout(() => document.body.classList.remove("hg-shaking"), 300);
            }
            function penalize() {
                timerEl.classList.add("pt-pen");
                clearTimeout(penaltyTimer);
                penaltyTimer = setTimeout(() => timerEl.classList.remove("pt-pen"), 800);
            }
            function setGauge() {
                const kmh = Math.round(game.car.v * KMH);
                speedEl.textContent = String(kmh);
                const f = game.life / game.life0;
                lifeEl.setAttribute("d", arcPath(f));
                life2El.setAttribute("d", arcPath(f, 30.2));
                const a = (150 + (360 - 195) * Math.max(0.0001, f)) * Math.PI / 180;
                const sx = 50 + Math.cos(a) * 35, sy = 50 + Math.sin(a) * 35;
                starEl.setAttribute("d", `M${sx} ${sy - 3.2} L${sx + 1} ${sy - 1} L${sx + 3.2} ${sy - 1} L${sx + 1.4} ${sy + 0.6} L${sx + 2} ${sy + 3} L${sx} ${sy + 1.6} L${sx - 2} ${sy + 3} L${sx - 1.4} ${sy + 0.6} L${sx - 3.2} ${sy - 1} L${sx - 1} ${sy - 1} Z`);
                // The speed needle along the outer ticks.
                const sp = Math.min(1, game.car.v / 69);
                const na = (-220 + sp * 260) * Math.PI / 180;
                needleEl.setAttribute("d", `M${50 + Math.cos(na) * 38} ${50 + Math.sin(na) * 38} L${50 + Math.cos(na) * 46} ${50 + Math.sin(na) * 46}`);
                blurEl.style.opacity = String(Math.max(0, (game.car.v * KMH - 150) / 70));
            }

            // ── Input ──
            const ac = new AbortController();
            const opts = { signal: ac.signal, capture: true };
            const keyMap = (e) => {
                const k = e.key;
                if (k === "ArrowLeft" || k === "a" || k === "A") return "left";
                if (k === "ArrowRight" || k === "d" || k === "D") return "right";
                if (e.code === "Space" || k === "ArrowUp" || k === "w" || k === "W") return "gas";
                if (k === "Shift" || k === "ArrowDown" || k === "s" || k === "S") return "brake";
                return null;
            };
            window.addEventListener("keydown", (e) => {
                if (resolved) return;
                const k = keyMap(e);
                if (!k) return;
                e.preventDefault();
                e.stopPropagation();
                input[k] = true;
                if (k === "brake" && !e.repeat && phase === "play" && game.car.v > 45) squeal(1200, true);
                if (phase === "bands") skipBands?.();
            }, opts);
            window.addEventListener("keyup", (e) => {
                const k = keyMap(e);
                if (k) input[k] = false;
                if (k === "brake") cutSqueal();
            }, opts);
            window.addEventListener("blur", () => { input.left = input.right = input.brake = input.gas = false; }, { signal: ac.signal });
            let touchGas = false;
            overlay.querySelectorAll(".pt-touch button").forEach((b) => {
                const k = b.dataset.k;
                b.addEventListener("pointerdown", (e) => { e.preventDefault(); touchGas = true; b.classList.add("pt-held"); input[k] = true; if (k === "brake" && phase === "play" && game.car.v > 45) squeal(1200, true); }, { signal: ac.signal });
                for (const ev of ["pointerup", "pointercancel", "pointerleave"]) {
                    b.addEventListener(ev, () => { b.classList.remove("pt-held"); input[k] = false; if (k === "brake") cutSqueal(); }, { signal: ac.signal });
                }
            });
            let skipBands = null;
            overlay.addEventListener("pointerdown", () => { if (phase === "bands") skipBands?.(); }, { signal: ac.signal });

            const endSession = beginMinigame({ abort: onAbort, label: "Psyche Taxi" });

            // ── Loop ──
            function frame(ts) {
                if (resolved) return;
                if (lastTs === null) lastTs = ts;
                const dt = Math.min((ts - lastTs) / 1000, 0.1);
                lastTs = ts;
                if (phase === "play") play(dt);
                else if (phase === "finish") { game.car.s += game.car.v * dt; }
                scene.update({
                    car: game.car, cubes: game.cubes, traffic: game.traffic, zone: game.zone,
                    gateS: game.gateS, rider: game.rider,
                }, dt);
                setGauge();
                updateTethers();
                if (phase === "play" || phase === "finish") setEngine(game.car.v / game.car.physics.topSpeed);
                rafId = requestAnimationFrame(frame);
            }

            function play(dt) {
                const evs = stepRun(game, { ...input, gas: input.gas || touchGas }, dt);
                timerEl.textContent = fmtTaxiTime(game.timeLeft);
                for (const e of evs) {
                    if (e.type === "cube") { sound("collect"); renderQuestion(e.revealed); }
                    else if (e.type === "hit") {
                        hitFx();
                        if (e.kind === "edge") squeal(500); else sfx("hit-other.wav");
                        deductMonocoins?.(e.kind === "car" ? 2 : 1, "psyche taxi crash");
                    } else if (e.type === "complete") {
                        sound("high");
                        renderQuestion();
                        setTimeout(() => { if (!resolved) thinkingTime(); }, THINK_SIGN_DELAY_S * 1000);
                    } else if (e.type === "zone") { buildPills(); answersEl.classList.add("pt-show"); }
                    else if (e.type === "answer") {
                        // Driving into the figure: the thud first, then Good or Miss.
                        sound("runover");
                        if (e.correct) {
                            setTimeout(() => { if (!resolved) { sound("good"); popGood(); } }, 200);
                            pillEls.forEach((p, k) => { if (k !== e.k) p.classList.add("pt-gone"); });
                            setTimeout(() => answersEl.classList.remove("pt-show"), 500);
                        } else {
                            penalize();
                            hitFx();
                            setTimeout(() => { if (!resolved) { sound("bad"); popMiss(); } }, 200);
                            deductMonocoins?.(5, "psyche taxi wrong passenger");
                            pillEls[e.k]?.classList.add("pt-gone");
                        }
                    } else if (e.type === "missed") { /* the zone comes round again */ }
                    else if (e.type === "gate") {
                        // The next question's empty boxes come up with the signs.
                        answersEl.classList.remove("pt-show");
                        pillEls.forEach((p) => p.remove());
                        pillEls = [];
                        qEl.style.opacity = "0";
                    } else if (e.type === "phase") {
                        flash(220);
                        setTimeout(() => {
                            scene.setBiome(QUESTION_BIOMES[game.q] || "city");
                            phaseEl.textContent = `${game.q + 1}/${qs.length}`;
                            renderQuestion();
                            qEl.style.opacity = "1";
                        }, 120);
                    } else if (e.type === "finish") onFinish();
                    else if (e.type === "lose") onLose();
                }
            }

            function flash(ms) {
                whiteEl.classList.add("pt-show");
                setTimeout(() => whiteEl.classList.remove("pt-show"), ms);
            }

            function stopLoop() {
                resolved = true;
                stopEngine(500);
                endSession();
                cancelAnimationFrame(rafId);
                clearTimeout(penaltyTimer);
                ac.abort();
            }

            function fadeBgm(ms = 600) {
                const bgm = _bgm;
                if (!bgm) return;
                const v0 = bgm.volume, t0 = performance.now();
                (function step(now) {
                    if (bgm !== _bgm) return;
                    const u = Math.min(1, (now - t0) / ms);
                    bgm.volume = v0 * (1 - u);
                    if (u < 1) requestAnimationFrame(step); else stopBgm();
                })(t0);
            }

            async function onFinish() {
                phase = "finish";
                pillEls.forEach((p, k) => { if (k !== qs[game.q].correct) p.classList.add("pt-gone"); });
                await wait(1500);
                if (resolved) return;
                answersEl.classList.remove("pt-show");
                phase = "bands";
                stopEngine(700);
                await showBands();
                if (resolved) return;
                fadeBgm(900);
                await showHangmanGotItBanner({ extensionFolderPath, getPlayerSpriteUrl });
                if (resolved) return;
                stopLoop();
                await showComplete();
                awardMonocoins?.(Math.max(5, 5 + Math.round(game.life) * 2), "psyche taxi complete");
                resumeDynamicAudio?.();
                overlay.style.transition = "opacity 380ms ease";
                overlay.style.opacity = "0";
                await wait(400);
                destroy();
                resolve({ won: true, wrong: game.wrong, hits: game.hits, timeLeft: Math.round(game.timeLeft / 1000), answers: qs.map((q, i) => q.answers[game.answers[i]]) });
            }

            // One band per phase, sliding in one after another.
            function showBands() {
                return new Promise((done) => {
                    const box = document.createElement("div");
                    box.className = "pt-bands";
                    box.innerHTML = qs.map((q, i) => `
                        <div class="pt-band" style="--c:${BAND[i % BAND.length]}">
                            <div class="pt-bn">PHASE<b>${i + 1}</b></div><i class="pt-bars"></i>
                            <div class="pt-bq">${escapeHtml(q.q)}</div>
                            <div class="pt-ba">${escapeHtml(q.answers[q.correct])}</div>
                        </div>`).join("");
                    overlay.appendChild(box);
                    const bands = [...box.querySelectorAll(".pt-band")];
                    sound("results");
                    bands.forEach((b, i) => setTimeout(() => b.classList.add("pt-show"), 200 + i * 380));
                    let finished = false;
                    const close = async () => {
                        if (finished) return;
                        finished = true;
                        skipBands = null;
                        bands.forEach((b) => b.classList.add("pt-show"));
                        box.style.transition = "opacity 300ms";
                        box.style.opacity = "0";
                        await wait(300);
                        box.remove();
                        done();
                    };
                    setTimeout(() => { skipBands = close; }, 600);
                    setTimeout(close, 700 + bands.length * 380 + 2200);
                });
            }

            async function showComplete() {
                const playSfx = (name) => {
                    if (name === "screenbreak") new Audio(`${extensionFolderPath}/assets/sfx/trial/screenbreak.mp3`).play().catch(() => {});
                };
                const done = playShatterWord({ text: "COMPLETE", size: "min(15vw,28vh)", snapshot: () => scene.snapshot(), tint: "neon", playSfx, hold: 400 });
                await wait(50);
                overlay.style.background = "#000";
                stageEl.style.visibility = "hidden";
                overlay.classList.remove("pt-hud-on");
                await done;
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
                deductMonocoins?.(5, "psyche taxi failed");
                document.body.classList.add("hg-shaking");
                document.body.classList.remove("dangan-theme-daily", "dangan-theme-night", "dangan-theme-investigation", "dangan-theme-damaged");
                document.body.classList.add("dangan-theme-damaged");
                let cleaned = false;
                const cleanup = () => {
                    if (cleaned) return;
                    cleaned = true;
                    document.body.classList.remove("hg-shaking", "dangan-theme-damaged");
                    document.body.classList.add("dangan-recovering");
                    restoreTheme?.();
                    resumeDynamicAudio?.();
                    setTimeout(() => document.body.classList.remove("dangan-recovering"), 1500);
                    destroy();
                    resolve({ won: false, wrong: game.wrong, hits: game.hits, timeLeft: 0, answers: [] });
                };
                incorrect.currentTime = 0;
                incorrect.addEventListener("ended", cleanup, { once: true });
                incorrect.play().catch(cleanup);
                setTimeout(cleanup, 4000);
            }

            // The title over the trial, black, the road, 3-2-1.
            async function intro() {
                const logo = document.createElement("div");
                logo.className = "pt-logo";
                logo.innerHTML = `<div class="pt-line"></div><div class="pt-brush">Psyche Taxi</div><div class="pt-sub">Psyche Taxi START!</div>`;
                overlay.appendChild(logo);
                const startSnd = sound("start");
                await wait(900);
                if (resolved) return;
                blackEl.classList.add("pt-show");
                await wait(700);
                if (resolved) return;
                stageEl.classList.add("pt-show");
                blackEl.classList.remove("pt-show");
                logo.classList.add("pt-out");
                overlay.style.background = "#000";
                await wait(700);
                logo.remove();
                overlay.classList.add("pt-hud-on");
                renderQuestion();
                // PsycheCountdown has its beats at 0.15, 1.15, 2.15 and 3.15 s.
                sound("count");
                await wait(150);
                for (const n of [3, 2, 1]) {
                    if (resolved) return;
                    const c = document.createElement("div");
                    c.className = "pt-count";
                    c.textContent = String(n);
                    overlay.appendChild(c);
                    await wait(1000);
                    c.remove();
                }
                if (resolved) return;
                // GO: the engine settles into its drive loop.
                fadeOut(startSnd, 900);
                startEngine();
                const el = playBgm?.();
                if (el) { _bgm = el; _bgmIsDA = true; }
                phase = "play";
            }

            rafId = requestAnimationFrame(frame);
            (async () => {
                if (tutorial) await promptMinigameTutorial("psycheTaxi");
                if (resolved) return;
                await intro();
            })();

            // Debug hook for tests and screenshots.
            overlay._pt = {
                game, scene, input, get phase() { return phase; }, set phase(v) { phase = v; },
                renderQuestion, buildPills, thinkingTime, popGood, popMiss, showBands, flash,
                answersEl, qEl, phaseEl,
            };
        });
    }

    return { run, destroy };
}
