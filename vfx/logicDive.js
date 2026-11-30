// Logic Dive (DR2). The player rides a board down a neon tube in their mind;
// at each question the tube splits into one branch per answer and they ride
// down the right one. vfx/logicDiveScene.js draws the 3D; the rules and the
// course are in vfx/logicDiveCore.js.
//
// The HUD and the sequences follow DR2 Chapter 2 footage:
// - a "Logic Dive" banner crosses on an orange band, then a blue-ringed
//   3-2-1 and a "DIVE START" bar;
// - top-left a diamond with cells 1/2/3, lit as each question is cleared;
//   top-right the timer (mm:ss:mmm) and a TIME diamond; bottom-left nested
//   squares spinning with the speed; bottom-right the LIFE heart in magenta
//   pixels; the question on a plate under the timer while it's asked;
// - at the end DIVE RESULTS (each question and its answer), the player's eyes
//   on a blue speed-line band, a burst of light, then the screen shatters
//   and "Complete!" is painted on in the Non-Stop Debate's brush lettering.
//
// Controls: ←/→ (A/D) steer round the tube, Space (or ↑/W) jumps, Shift (or
// ↓/S) brakes. Touch: ◀ ▶ JUMP BRAKE. Escape backs out.

import { promptMinigameTutorial, destroyMinigameGuideUi } from "../core/onboarding/minigameGuides.js";
import { beginMinigame } from "../core/skip/skipRegistry.js";
import { HG_EFFECTS_CSS } from "./hangmansGambit.js";
import { playShatterWord, ensureBrushFont } from "./nsdRefute.js";
import { createLogicDiveScene } from "./logicDiveScene.js";
import {
    buildCourse, createRider, stepRider, respawn, respawnPoint, sectorOf, fmtDiveTime, hazardAt, sectionAt, edgeLimit,
    BRANCH_LENGTH, DEFAULT_PHYSICS, FALL_PENALTY_MS, WRONG_PENALTY_MS, DEFAULT_LIFE, DEFAULT_TIME_S,
    SAMPLE_QUESTIONS, wrapAngle,
} from "./logicDiveCore.js";

const LD_ID = "dangan-ld-overlay";
const LD_STYLE = "dangan-ld-style";
const FALL_S = 1.1;

const HEART = [
    ".XX...XX.",
    "XXXX.XXXX",
    "XXXXXXXXX",
    "XXXXXXXXX",
    ".XXXXXXX.",
    "..XXXXX..",
    "...XXX...",
    "....X....",
];

function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function buildStyles() {
    return `
#${LD_ID} {
    position: fixed; inset: 0; z-index: 2147483645; background: #050a2c; overflow: hidden;
    touch-action: none; user-select: none; -webkit-user-select: none;
    opacity: 0; transition: opacity 300ms ease;
    font-family: "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif;
    --ld-cyan: #3fd8ff; --ld-line: #dfe9ff;
}
#${LD_ID}.ld-on { opacity: 1; }
#${LD_ID} .ld-stage { position: absolute; inset: 0; }
#${LD_ID} .ld-canvas { width: 100%; height: 100%; display: block; }
#${LD_ID} .ld-hud { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity 300ms; }
#${LD_ID}.ld-hud-on .ld-hud { opacity: 1; }

/* Progress diamond: 1 top, 2 left, 3 bottom */
.ld-prog { position: absolute; left: 14px; top: 14px; width: 46px; height: 46px; }
.ld-prog-grid { position: absolute; inset: 0; transform: rotate(45deg); display: grid; grid-template: 1fr 1fr / 1fr 1fr; gap: 2px;
    border: 2px solid var(--ld-line); background: var(--ld-line); box-shadow: 0 0 6px rgba(0,0,0,.6); }
.ld-prog-cell { background: #10183c; display: flex; align-items: center; justify-content: center; transition: background 250ms; }
.ld-prog-cell span { transform: rotate(-45deg); font: 700 11px/1 "Courier New", monospace; color: #fff; }
.ld-prog-cell.ld-lit { background: var(--ld-cyan); box-shadow: inset 0 0 6px #fff; }
.ld-prog-cell.ld-now span { color: var(--ld-cyan); }
.ld-prog-cell.ld-lit span { color: #06204a; }
.ld-prog-cell.ld-none { background: #0a0f26; }

/* Timer pill and the TIME diamond */
.ld-time-wrap { position: absolute; right: 14px; top: 12px; display: flex; align-items: center; }
.ld-time { font: 700 clamp(16px, 2.3vw, 24px)/1 "Courier New", monospace; letter-spacing: 1px; color: #fff;
    padding: 6px 30px 6px 14px; background: rgba(6,10,30,.72); border: 2px solid var(--ld-line);
    clip-path: polygon(10px 0, 100% 0, 100% 100%, 10px 100%, 0 50%); text-shadow: 0 0 6px rgba(160,220,255,.7); }
.ld-time.ld-pen { color: #ff6a6a; }
.ld-time-tag { width: 40px; height: 40px; margin-left: -22px; position: relative; }
.ld-time-tag::before { content: ""; position: absolute; inset: 4px; transform: rotate(45deg); background: #0b1236; border: 2px solid var(--ld-line); }
.ld-time-tag span { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font: 700 9px "Courier New", monospace; color: #fff; }

/* The question plate */
.ld-question { position: absolute; left: 50%; top: 52px; transform: translateX(-50%) scaleY(0); transform-origin: top;
    width: min(76vw, 720px); box-sizing: border-box; padding: 10px 40px; text-align: center;
    color: #f2f6ff; font-size: clamp(14px, 2.1vw, 22px); letter-spacing: 1.5px; line-height: 1.3;
    background: linear-gradient(180deg, rgba(10,30,70,.82), rgba(4,14,40,.82));
    border-top: 2px solid var(--ld-line); border-bottom: 2px solid var(--ld-line);
    clip-path: polygon(24px 0, calc(100% - 24px) 0, 100% 50%, calc(100% - 24px) 100%, 24px 100%, 0 50%);
    text-shadow: 0 0 6px rgba(120,200,255,.6); transition: transform 220ms ease; }
.ld-question.ld-show { transform: translateX(-50%) scaleY(1); }

/* Speed gauge: nested squares */
.ld-gauge { position: absolute; left: 18px; bottom: 18px; width: 58px; height: 58px; }
.ld-gauge i { position: absolute; border: 2px solid rgba(240,245,220,.9); box-shadow: 0 0 4px rgba(0,0,0,.6); }
.ld-gauge i:nth-child(1) { inset: 0; transform: rotate(45deg); }
.ld-gauge i:nth-child(2) { inset: 11px; }
.ld-gauge i:nth-child(3) { inset: 19px; border-color: rgba(200,255,140,.9); }

/* LIFE heart */
.ld-life { position: absolute; right: 16px; bottom: 14px; width: 76px; height: 76px; }
.ld-life::before { content: ""; position: absolute; inset: 9px; transform: rotate(45deg); background: rgba(10,14,40,.75); border: 2px solid var(--ld-line); }
.ld-life-label { position: absolute; top: 10px; left: 0; right: 0; text-align: center; font: 700 9px "Courier New", monospace; color: #fff; }
.ld-heart { position: absolute; left: 50%; top: 52%; transform: translate(-50%, -50%); display: grid; grid-template-columns: repeat(9, 4px); grid-auto-rows: 4px; gap: 1px; }
.ld-heart b { background: #ff1fd2; box-shadow: 0 0 3px #ff4fe0; transition: opacity 300ms, transform 300ms; }
.ld-heart b.ld-off { opacity: .08; transform: scale(.4); }
.ld-heart b.ld-blank { visibility: hidden; }

/* Touch */
.ld-touch { position: absolute; left: 0; right: 0; bottom: 96px; display: none; justify-content: space-between; padding: 0 14px; pointer-events: none; }
@media (pointer: coarse) { .ld-touch { display: flex; } }
.ld-touch div { display: flex; gap: 10px; }
.ld-touch button { pointer-events: auto; width: 64px; height: 64px; border-radius: 50%; border: 2px solid #dfe9ff; background: rgba(10,20,60,.55); color: #fff; font: 700 14px "Courier New", monospace; }
.ld-touch button.ld-held { background: rgba(63,216,255,.55); }

/* Intro: the banner, the countdown, DIVE START */
.ld-banner { position: absolute; left: 0; right: 0; top: 42%; height: 12%; display: flex; align-items: center; justify-content: center; pointer-events: none;
    background: linear-gradient(90deg, transparent, rgba(255,110,20,.55) 12%, rgba(255,150,40,.95) 50%, rgba(255,110,20,.55) 88%, transparent);
    box-shadow: 0 0 0 2px rgba(255,40,20,.6), 0 0 40px rgba(255,90,20,.6); animation: ldBanner 1.6s ease-in-out forwards; }
.ld-banner span { font-size: clamp(26px, 5vw, 56px); letter-spacing: 3px; color: #fff3e6; text-shadow: 0 0 6px #ff5a00, 2px 2px 0 #7a1a00; }
@keyframes ldBanner { 0% { transform: translateX(-100%) scaleY(.3); opacity: 0; } 22% { transform: none; opacity: 1; } 78% { transform: none; opacity: 1; } 100% { transform: translateX(100%) scaleY(.3); opacity: 0; } }
.ld-count { position: absolute; left: 50%; top: 40%; width: min(26vw, 190px); aspect-ratio: 1; transform: translate(-50%, -50%); pointer-events: none;
    border-radius: 50%; background: radial-gradient(circle, #0a1d8a 0 55%, #1838e0 62%, #0a1d8a 70%, rgba(40,90,255,.4) 72%, transparent 76%);
    box-shadow: 0 0 40px #2a6bff, inset 0 0 30px #5fb8ff; display: flex; align-items: center; justify-content: center; }
.ld-count::after { content: ""; position: absolute; inset: 6%; border-radius: 50%; border: 3px solid rgba(120,220,255,.8); border-top-color: transparent; animation: ldSpin .7s linear infinite; }
.ld-count span { font: 900 clamp(48px, 13vw, 120px)/1 "Arial Black", "Segoe UI", sans-serif; color: #3fe0ff; text-shadow: 0 0 14px #1fa0ff; animation: ldPop .7s ease-out; }
@keyframes ldSpin { to { transform: rotate(360deg); } }
@keyframes ldPop { 0% { transform: scale(1.8); opacity: 0; } 30% { transform: scale(1); opacity: 1; } }
.ld-start { position: absolute; left: 0; right: 0; top: 40%; transform: translateY(-50%); height: 11%; display: flex; align-items: center; justify-content: center; pointer-events: none;
    background: linear-gradient(90deg, rgba(20,50,200,.2), rgba(30,80,255,.85) 30%, rgba(30,80,255,.85) 70%, rgba(20,50,200,.2));
    border-top: 2px solid #6fd8ff; border-bottom: 2px solid #6fd8ff; animation: ldStart 1s ease-out forwards; }
.ld-start span { font: 900 clamp(26px, 6vw, 64px)/1 "Arial Black", "Segoe UI", sans-serif; letter-spacing: 4px; color: transparent; -webkit-text-stroke: 2px #8fe8ff; text-shadow: 0 0 14px #3fb8ff; }
@keyframes ldStart { 0% { transform: translateY(-50%) scaleY(0); } 15% { transform: translateY(-50%) scaleY(1); } 80% { opacity: 1; } 100% { opacity: 0; } }

/* Flashes */
.ld-white { position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; transition: opacity 600ms ease; }
.ld-white.ld-show { opacity: 1; }
.ld-fallflash { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(circle, rgba(255,255,255,.0) 30%, rgba(255,40,90,.45)); animation: ldFall .5s ease-out forwards; }
@keyframes ldFall { from { opacity: 1; } to { opacity: 0; } }
.ld-pop { position: absolute; left: 50%; top: 30%; transform: translateX(-50%); pointer-events: none; white-space: nowrap;
    font: 700 clamp(22px, 4vw, 42px)/1.1 "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif; letter-spacing: 4px;
    -webkit-text-stroke: 1px rgba(10,10,30,.85); paint-order: stroke fill; animation: ldPopText 1.1s ease-out forwards; }
.ld-pop.ld-good { color: #8ff8ff; text-shadow: 0 0 10px #1fa0ff, 0 2px 0 #05204a; }
.ld-pop.ld-bad { color: #ff8a5a; text-shadow: 0 0 10px #ff2a1a, 0 2px 0 #4a0a00; }
@keyframes ldPopText { 0% { opacity: 0; transform: translate(-50%, 10px) scale(1.4); } 20% { opacity: 1; transform: translate(-50%, 0) scale(1); } 80% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -14px); } }

/* DIVE RESULTS */
.ld-results { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; pointer-events: auto;
    background: linear-gradient(180deg, rgba(70,40,140,.45), rgba(30,14,80,.6)); opacity: 0; transition: opacity 300ms; }
.ld-results.ld-show { opacity: 1; }
.ld-results h2 { margin: 0 0 6px 3vw; font: 900 clamp(18px, 3vw, 30px) "Arial Black", "Segoe UI", sans-serif; color: #fff; letter-spacing: 1px; }
.ld-res-row { position: relative; margin: 0; padding: 10px 4vw 10px 9vw; border-top: 2px solid rgba(230,235,255,.85); color: #fff;
    font-size: clamp(14px, 2.2vw, 24px); letter-spacing: 1.5px; opacity: 0; transform: translateX(-30px); transition: opacity 300ms, transform 300ms; }
.ld-res-row:last-of-type { border-bottom: 2px solid rgba(230,235,255,.85); }
.ld-res-row.ld-show { opacity: 1; transform: none; }
.ld-res-row .ld-res-n { position: absolute; left: 3vw; top: 12px; width: 26px; height: 26px; transform: rotate(45deg); background: var(--ld-cyan); display: flex; align-items: center; justify-content: center; }
.ld-res-row .ld-res-n span { transform: rotate(-45deg); font: 700 13px "Courier New", monospace; color: #0a2450; }
.ld-res-a { text-align: right; margin-top: 4px; color: #6fb8ff; text-shadow: 0 0 6px #2a6bff; }
.ld-res-row:first-of-type .ld-res-a { color: #ff9a3a; text-shadow: 0 0 6px #ff4a1a; }

/* The eyes cut-in */
.ld-eyes { position: absolute; left: 0; right: 0; top: 30%; height: 24%; overflow: hidden; pointer-events: none;
    background: repeating-linear-gradient(90deg, #0a3fd0 0 6px, #1e6bff 6px 9px, #46a8ff 9px 11px, #0a3fd0 11px 24px);
    border-top: 4px solid #fff; border-bottom: 4px solid #fff; box-shadow: 0 0 0 3px #111, 0 0 30px rgba(80,180,255,.8);
    animation: ldEyes 1.3s cubic-bezier(.2,.9,.2,1) forwards; }
.ld-eyes img { position: absolute; left: 50%; top: 50%; height: 520%; transform: translate(-50%, -22%); filter: drop-shadow(0 0 4px #000); }
@keyframes ldEyes { 0% { transform: scaleY(0); } 14% { transform: scaleY(1); } 85% { transform: scaleY(1); opacity: 1; } 100% { transform: scaleY(1); opacity: 0; } }
.ld-burst { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(circle at 50% 45%, #fff 0, rgba(255,255,255,.9) 12%, rgba(255,120,240,.5) 30%, transparent 60%); animation: ldBurst .9s ease-out forwards; }
@keyframes ldBurst { from { transform: scale(.2); opacity: 1; } to { transform: scale(2.4); opacity: 0; } }

${HG_EFFECTS_CSS}
`;
}

export function createLogicDiveController({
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

    const sfx = (name) => { new Audio(`${extensionFolderPath}/assets/sfx/minigames/${name}`).play().catch(() => {}); };

    function stopBgm() {
        if (!_bgm) return;
        _bgm.pause();
        if (!_bgmIsDA) _bgm.src = "";
        _bgm = null;
        _bgmIsDA = false;
    }

    function destroy() {
        stopBgm();
        try { _scene?.dispose(); } catch {}
        _scene = null;
        document.getElementById(LD_ID)?.remove();
        document.getElementById(LD_STYLE)?.remove();
        document.getElementById("hg-damage-flash")?.remove();
        destroyMinigameGuideUi();
        document.body.classList.remove("hg-shaking");
    }

    // questions: [{ q, answers, correct }] (1–3; the Chapter 2 set if empty).
    // physics: overrides for DEFAULT_PHYSICS (skills). Resolves
    // { won, wrong, falls, timeLeft, answers } or null if backed out.
    async function run({ questions = [], time = DEFAULT_TIME_S, life = DEFAULT_LIFE, physics = {}, seed = null, tutorial = true } = {}) {
        destroy();
        pauseDynamicAudio?.();
        ensureBrushFont(); // for "Complete!" at the end
        const qs = (questions && questions.length ? questions : SAMPLE_QUESTIONS).slice(0, 3);
        const course = buildCourse({ questions: qs, seed: seed ?? ((Date.now() & 0xffff) + 1) });
        const time0 = Math.max(20, Number(time) || DEFAULT_TIME_S) * 1000;
        const life0 = Math.max(1, Math.min(9, life | 0 || DEFAULT_LIFE));

        const styleEl = document.createElement("style");
        styleEl.id = LD_STYLE;
        styleEl.textContent = buildStyles();
        document.head.appendChild(styleEl);

        const cells = ["1", "", "2", "3"].map((n, i) => {
            const qi = n ? Number(n) - 1 : -1;
            const none = !n || qi >= qs.length;
            return `<div class="ld-prog-cell${none ? " ld-none" : ""}" data-q="${none ? "" : qi}"><span>${none ? "" : n}</span></div>`;
        }).join("");
        const heart = HEART.join("").split("").map((c) => `<b class="${c === "X" ? "ld-px" : "ld-blank"}"></b>`).join("");
        const overlay = document.createElement("div");
        overlay.id = LD_ID;
        overlay.innerHTML = `
            <div class="ld-stage"></div>
            <div class="ld-hud">
                <div class="ld-prog"><div class="ld-prog-grid">${cells}</div></div>
                <div class="ld-time-wrap"><div class="ld-time">${fmtDiveTime(time0)}</div><div class="ld-time-tag"><span>TIME</span></div></div>
                <div class="ld-question"></div>
                <div class="ld-gauge"><i></i><i></i><i></i></div>
                <div class="ld-life"><div class="ld-life-label">LIFE</div><div class="ld-heart">${heart}</div></div>
                <div class="ld-touch">
                    <div><button type="button" data-k="left">◀</button><button type="button" data-k="right">▶</button></div>
                    <div><button type="button" data-k="brake">BRAKE</button><button type="button" data-k="jump">JUMP</button></div>
                </div>
            </div>
            <div class="ld-white"></div>`;
        document.body.appendChild(overlay);
        const $ = (sel) => overlay.querySelector(sel);
        const timerEl = $(".ld-time"), questionEl = $(".ld-question"), gaugeEl = $(".ld-gauge"), whiteEl = $(".ld-white");
        // The heart's pixels go out in a fixed shuffled order, one share per life lost.
        const pixels = [...overlay.querySelectorAll(".ld-heart b.ld-px")];
        const order = pixels.map((_, i) => i).sort((a, b) => ((a * 37) % 53) - ((b * 37) % 53));

        let spriteUrl = null;
        try { spriteUrl = await Promise.resolve(getPlayerSpriteUrl?.("neutral")); } catch {}
        const coarse = window.matchMedia?.("(pointer: coarse)")?.matches || false;
        try {
            _scene = await createLogicDiveScene({ container: $(".ld-stage"), course, questions: qs, spriteUrl, coarse });
        } catch (err) {
            console.warn("[Dangan][LogicDive] 3D failed:", err);
            destroy();
            resumeDynamicAudio?.();
            return null;
        }
        const scene = _scene;
        requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add("ld-on")));

        return new Promise((resolve) => {
            const rider = createRider({ ...DEFAULT_PHYSICS, ...physics });
            rider.s = 14; // the camera sits inside the tube from the first frame
            const input = { left: false, right: false, jump: false, brake: false };
            const answered = new Array(qs.length).fill(null);
            let timeLeft = time0, lifeLeft = life0, wrong = 0, falls = 0;
            let phase = "intro", resolved = false, rafId = null, lastTs = null;
            let branch = null;          // { fork, k } on a wrong branch
            let fallT = 0, fallFork = null;
            let gaugeAngle = 0, penaltyTimer = null, steerSmooth = 0, finishT = 0;
            let lastQ = -1;

            const incorrect = new Audio(`${extensionFolderPath}/assets/monokuma/incorrect-answer.wav`);
            incorrect.load();

            function setLife() {
                const off = Math.round(((life0 - lifeLeft) / life0) * pixels.length);
                order.forEach((pi, n) => pixels[pi].classList.toggle("ld-off", n < off));
            }
            function setProgress() {
                const now = answered.findIndex((a) => a == null);
                overlay.querySelectorAll(".ld-prog-cell[data-q]").forEach((c) => {
                    const qi = c.dataset.q === "" ? -1 : Number(c.dataset.q);
                    if (qi < 0) return;
                    c.classList.toggle("ld-lit", answered[qi] != null);
                    c.classList.toggle("ld-now", qi === now);
                });
            }
            function pop(text, good) {
                const el = document.createElement("div");
                el.className = `ld-pop ${good ? "ld-good" : "ld-bad"}`;
                el.textContent = text;
                overlay.appendChild(el);
                setTimeout(() => el.remove(), 1200);
            }
            function penalize(ms) {
                timeLeft = Math.max(0, timeLeft - ms);
                timerEl.classList.add("ld-pen");
                clearTimeout(penaltyTimer);
                penaltyTimer = setTimeout(() => timerEl.classList.remove("ld-pen"), 700);
            }
            function startFall(isWrong) {
                if (!isWrong) {
                    // Why the fall happened, for anyone chasing a fall that looked wrong.
                    const sec = sectionAt(course, rider.s), gap = hazardAt(course, rider.s, rider.theta, "gap");
                    console.debug("[Dangan][LogicDive] fell", {
                        s: Math.round(rider.s * 10) / 10, thetaDeg: Math.round(wrapAngle(rider.theta) * 180 / Math.PI),
                        section: sec.kind, gap: gap ? [Math.round(gap.s0 * 10) / 10, Math.round(gap.s1 * 10) / 10] : null,
                        pastEdge: Math.abs(wrapAngle(rider.theta)) > edgeLimit(sec.kind),
                    });
                }
                rider.falling = 1;
                fallT = 0;
                falls++;
                lifeLeft = Math.max(0, lifeLeft - 1);
                setLife();
                penalize(isWrong ? WRONG_PENALTY_MS : FALL_PENALTY_MS);
                if (isWrong) { wrong++; pop("WRONG ROUTE", false); }
                deductMonocoins?.(isWrong ? 5 : 2, "logic dive fall");
                incorrect.currentTime = 0;
                incorrect.play().catch(() => {});
                const fl = document.createElement("div");
                fl.className = "ld-fallflash";
                overlay.appendChild(fl);
                setTimeout(() => fl.remove(), 520);
                document.body.classList.add("hg-shaking");
                setTimeout(() => document.body.classList.remove("hg-shaking"), 350);
            }

            // ── Input ──
            const ac = new AbortController();
            const opts = { signal: ac.signal, capture: true };
            const keyMap = (e) => {
                const k = e.key;
                if (k === "ArrowLeft" || k === "a" || k === "A") return "left";
                if (k === "ArrowRight" || k === "d" || k === "D") return "right";
                if (e.code === "Space" || k === "ArrowUp" || k === "w" || k === "W") return "jump";
                if (k === "Shift" || k === "ArrowDown" || k === "s" || k === "S") return "brake";
                return null;
            };
            window.addEventListener("keydown", (e) => {
                if (resolved) return;
                const k = keyMap(e);
                if (!k) return;
                e.preventDefault();
                e.stopPropagation();
                if (k === "jump") { if (!e.repeat) input.jump = true; } else input[k] = true;
                if (phase === "results") skipResults?.();
            }, opts);
            window.addEventListener("keyup", (e) => {
                const k = keyMap(e);
                if (k && k !== "jump") input[k] = false;
            }, opts);
            window.addEventListener("blur", () => { input.left = input.right = input.brake = false; }, { signal: ac.signal });
            overlay.querySelectorAll(".ld-touch button").forEach((b) => {
                const k = b.dataset.k;
                b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.classList.add("ld-held"); if (k === "jump") input.jump = true; else input[k] = true; }, { signal: ac.signal });
                for (const ev of ["pointerup", "pointercancel", "pointerleave"]) {
                    b.addEventListener(ev, () => { b.classList.remove("ld-held"); if (k !== "jump") input[k] = false; }, { signal: ac.signal });
                }
            });
            let skipResults = null;
            overlay.addEventListener("pointerdown", () => { if (phase === "results") skipResults?.(); }, { signal: ac.signal });

            const endSession = beginMinigame({ abort: onAbort, label: "Logic Dive" });

            // ── Loop ──
            function frame(ts) {
                if (resolved) return;
                if (lastTs === null) lastTs = ts;
                const dt = Math.min((ts - lastTs) / 1000, 0.1);
                lastTs = ts;
                if (phase === "play") play(dt);
                else if (phase === "finish") finishT += dt, rider.s += rider.v * dt;
                const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
                steerSmooth += (steer - steerSmooth) * Math.min(1, dt * 10);
                const speed = rider.v / rider.physics.topSpeed;
                gaugeAngle += dt * (40 + speed * 360);
                gaugeEl.style.transform = `rotate(${gaugeAngle % 360}deg)`;
                const fork = branch ? course.forks[branch.fork] : course.forks.find((f) => answered[f.index] == null && rider.s >= f.zoneS0 - 10 && rider.s <= f.s + 2);
                const pick = fork && !branch ? { fork: fork.index, k: sectorOf(rider.theta, fork.centers) } : (branch ? { fork: branch.fork, k: branch.k } : null);
                showQuestionFor(fork && !branch ? fork.index : -1);
                scene.update({
                    s: rider.s, theta: rider.theta, h: rider.h, steer: steerSmooth, speed: phase === "intro" ? 0 : speed,
                    fall: rider.falling ? Math.min(1, fallT / FALL_S) : 0, branch, pick,
                    zone: !!(fork || branch), still: phase === "intro", finishing: phase === "finish",
                }, dt);
                rafId = requestAnimationFrame(frame);
            }

            function showQuestionFor(qi) {
                if (qi === lastQ) return;
                lastQ = qi;
                if (qi >= 0) {
                    questionEl.textContent = qs[qi].q;
                    questionEl.classList.add("ld-show");
                } else {
                    questionEl.classList.remove("ld-show");
                }
            }

            function play(dt) {
                timeLeft -= dt * 1000;
                if (timeLeft <= 0) { timeLeft = 0; timerEl.textContent = fmtDiveTime(0); onLose(); return; }
                timerEl.textContent = fmtDiveTime(timeLeft);

                if (rider.falling) {
                    fallT += dt;
                    if (fallT >= FALL_S) {
                        if (lifeLeft <= 0) { onLose(); return; }
                        const at = fallFork != null ? respawnPoint(course, rider.s, fallFork) : respawnPoint(course, rider.s);
                        branch = null;
                        fallFork = null;
                        respawn(rider, at);
                    }
                    return;
                }
                if (branch) {
                    // A wrong branch: ride it out until it breaks off.
                    const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
                    rider.theta = wrapAngle(rider.theta + steer * rider.physics.turn * dt);
                    rider.s += rider.v * dt;
                    input.jump = false;
                    if (rider.s > BRANCH_LENGTH - 16) { fallFork = branch.fork; startFall(true); }
                    return;
                }
                const prevS = rider.s;
                const ev = stepRider(rider, course, input, dt);
                input.jump = false;
                if (ev === "fall") { fallFork = null; startFall(false); return; }
                if (ev === "boost") sfx("push-rocket.wav");
                if (ev === "jump") sfx("movement.wav");
                for (const f of course.forks) {
                    if (answered[f.index] != null || prevS > f.s || rider.s < f.s) continue;
                    const k = sectorOf(rider.theta, f.centers);
                    if (k === f.correct) {
                        answered[f.index] = k;
                        setProgress();
                        sfx("correct-letter.wav");
                        pop("CLEAR", true);
                    } else {
                        branch = { fork: f.index, k };
                        rider.s = rider.s - f.s;
                    }
                }
                if (rider.s >= course.finishS0 + 30 && answered.every((a) => a != null)) onFinish();
            }

            function stopLoop() {
                resolved = true;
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
                finishT = 0;
                sfx("final-shot.wav");
                await wait(1100);
                if (resolved) return;
                whiteEl.classList.add("ld-show");
                await wait(650);
                if (resolved) return;
                overlay.classList.remove("ld-hud-on");
                whiteEl.classList.remove("ld-show");
                phase = "results";
                await showResults();
                if (resolved) return;
                stopLoop();
                fadeBgm(900);
                await showEyes();
                await showComplete();
                awardMonocoins?.(Math.max(5, 5 + lifeLeft * 2), "logic dive complete");
                resumeDynamicAudio?.();
                overlay.style.transition = "opacity 380ms ease";
                overlay.style.opacity = "0";
                await wait(400);
                destroy();
                resolve({ won: true, wrong, falls, timeLeft: Math.round(timeLeft / 1000), answers: qs.map((q, i) => q.answers[answered[i]]) });
            }

            function showResults() {
                return new Promise((done) => {
                    const box = document.createElement("div");
                    box.className = "ld-results";
                    box.innerHTML = `<h2>DIVE RESULTS</h2>` + qs.map((q, i) => `
                        <div class="ld-res-row"><div class="ld-res-n"><span>${i + 1}</span></div>
                            <div>${escapeHtml(q.q)}</div><div class="ld-res-a">${escapeHtml(q.answers[q.correct])}</div></div>`).join("");
                    overlay.appendChild(box);
                    requestAnimationFrame(() => box.classList.add("ld-show"));
                    const rows = [...box.querySelectorAll(".ld-res-row")];
                    rows.forEach((r, i) => setTimeout(() => { r.classList.add("ld-show"); sfx("correct-letter.wav"); }, 350 + i * 450));
                    let finished = false;
                    const close = async () => {
                        if (finished) return;
                        finished = true;
                        skipResults = null;
                        rows.forEach((r) => r.classList.add("ld-show"));
                        box.style.opacity = "0";
                        await wait(300);
                        box.remove();
                        done();
                    };
                    setTimeout(() => { skipResults = close; }, 600);
                    setTimeout(close, 1200 + rows.length * 450 + 1800);
                });
            }

            async function showEyes() {
                let url = null;
                try { url = await Promise.resolve(getPlayerSpriteUrl?.("determined")) || await Promise.resolve(getPlayerSpriteUrl?.("neutral")); } catch {}
                const band = document.createElement("div");
                band.className = "ld-eyes";
                if (url) band.innerHTML = `<img alt="" src="${escapeHtml(url)}">`;
                overlay.appendChild(band);
                sfx("hangmans-gambit-light-sheen.wav");
                await wait(1150);
                const burst = document.createElement("div");
                burst.className = "ld-burst";
                overlay.appendChild(burst);
                await wait(500);
                band.remove();
                setTimeout(() => burst.remove(), 500);
            }

            // COMPLETE!: the Non-Stop Debate's ending. The tube shatters
            // into glass pieces carrying the frame, then "Complete!" is
            // painted on in the same brush lettering as the debate's "Break".
            async function showComplete() {
                const playSfx = (name) => {
                    if (name === "screenbreak") new Audio(`${extensionFolderPath}/assets/sfx/trial/screenbreak.mp3`).play().catch(() => {});
                };
                const done = playShatterWord({ text: "Complete!", size: "min(17vw,30vh)", snapshot: () => scene.snapshot(), playSfx, hold: 400 });
                // The shatter layer now shows the frozen frame; behind it, go black
                // so nothing of the tube shows as it fades out.
                await wait(50);
                overlay.style.background = "#000";
                overlay.querySelector(".ld-stage")?.style.setProperty("visibility", "hidden");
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
                deductMonocoins?.(5, "logic dive failed");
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
                    resolve({ won: false, wrong, falls, timeLeft: 0, answers: [] });
                };
                incorrect.currentTime = 0;
                incorrect.addEventListener("ended", cleanup, { once: true });
                incorrect.play().catch(cleanup);
                setTimeout(cleanup, 4000);
            }

            async function intro() {
                const banner = document.createElement("div");
                banner.className = "ld-banner";
                banner.innerHTML = "<span>Logic Dive</span>";
                overlay.appendChild(banner);
                sfx("minigame-start.wav");
                await wait(1600);
                banner.remove();
                overlay.classList.add("ld-hud-on");
                setProgress();
                for (const n of [3, 2, 1]) {
                    if (resolved) return;
                    const c = document.createElement("div");
                    c.className = "ld-count";
                    c.innerHTML = `<span>${n}</span>`;
                    overlay.appendChild(c);
                    sfx("reload.wav");
                    await wait(700);
                    c.remove();
                }
                if (resolved) return;
                const st = document.createElement("div");
                st.className = "ld-start";
                st.innerHTML = "<span>DIVE START</span>";
                overlay.appendChild(st);
                setTimeout(() => st.remove(), 1000);
                sfx("submission.wav");
                const el = playBgm?.();
                if (el) { _bgm = el; _bgmIsDA = true; }
                rider.v = rider.physics.topSpeed * 0.5;
                phase = "play";
            }

            rafId = requestAnimationFrame(frame);
            (async () => {
                if (tutorial) await promptMinigameTutorial("logicDive");
                if (resolved) return;
                await intro();
            })();

            // Debug hook for tests and screenshots.
            overlay._ld = {
                rider, course, answered, get phase() { return phase; },
                teleport: (s, theta = 0) => { branch = null; fallFork = null; respawn(rider, s); rider.theta = theta; rider.v = rider.physics.topSpeed; },
            };
        });
    }

    return { run, destroy };
}
