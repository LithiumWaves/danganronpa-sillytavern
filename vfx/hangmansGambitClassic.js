// Hangman's Gambit, DR1 and DR2 versions. V3's (hidden orbs, a spotlight,
// the Stock) is hangmansGambit.js; index.js picks one by the Trial minigame
// style setting or `/hangmansgambit style=`.
// - DR1 (Makoto's mind): letters float across the screen in slow waves. Aim
//   the swaying reticle and shoot the next letter of the answer; any other
//   letter costs Influence and a little time.
// - DR2 (Hajime's mind): letters cross the screen from every side. Two of the
//   same letter touching merge into a big letter; different letters touching
//   explode and cost Influence. Click a small letter to capture it, click again
//   to drop it (to set up a merge or dodge a crash). Click a big letter to put
//   it in the next blank; right-click or X destroys one you don't want.
// Hold Shift to concentrate: letters slow down while the Focus gauge drains.
// The rules live in hangmansGambitCore.js.

import { attachCursorSway } from "./cursorSway.js";
import { promptMinigameTutorial, destroyMinigameGuideUi } from "../core/onboarding/minigameGuides.js";
import { beginMinigame } from "../core/skip/skipRegistry.js";
import { HG_EFFECTS_CSS, showHangmanGotItBanner } from "./hangmansGambit.js";
import {
    normalizeAnswer, answerSlots, letterTargets, nextBlankIndex, nextNeededLetter, buildLetterPool,
    classicPreset, pickDr1Letter, pickDr2Wave, edgeSpawn, twinOf, circlesTouch, isGone,
    resolveCollision, mergedLetter, placeLetter,
} from "./hangmansGambitCore.js";

const HGC_ID    = "dangan-hgc-overlay";
const HGC_STYLE = "dangan-hgc-style";

const DR1_TIME_PENALTY_MS = 3000;
const CONC_SLOW = 0.4;      // letter speed while concentrating
const CONC_TIMER = 0.5;     // timer speed while concentrating
const CRASH_COOLDOWN_MS = 1500; // DR2: crashes this close together cost Influence once

function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function fmtTime(ms) {
    const t = Math.max(0, ms);
    const m = Math.floor(t / 60000), s = Math.floor((t % 60000) / 1000), x = Math.floor(t % 1000);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}:${String(x).padStart(3, "0")}`;
}

function buildStyles() {
    return `
#${HGC_ID} {
    position: fixed; inset: 0; z-index: 2147483645;
    overflow: hidden; opacity: 0; transition: opacity 280ms ease;
    font-family: "Orbitron", "Impact", monospace; color: #fff;
    pointer-events: none; user-select: none; touch-action: none;
    --hgc-accent: #ff4fa3; --hgc-ring: #5fd4ff; --hgc-panel: rgba(8, 10, 40, 0.82);
}
#${HGC_ID}.hgc-on { opacity: 1; pointer-events: auto; }
#${HGC_ID}.hgc-on, #${HGC_ID}.hgc-on * { cursor: none !important; }

/* DR1: Makoto's mind, a dark starfield with a pink haze */
#${HGC_ID}[data-style="dr1"] {
    background:
        radial-gradient(1.5px 1.5px at 12% 22%, #fff 50%, transparent 51%),
        radial-gradient(1px 1px at 78% 14%, #cfe8ff 50%, transparent 51%),
        radial-gradient(1.5px 1.5px at 44% 66%, #fff 50%, transparent 51%),
        radial-gradient(1px 1px at 88% 72%, #ffd6ec 50%, transparent 51%),
        radial-gradient(1px 1px at 26% 84%, #fff 50%, transparent 51%),
        radial-gradient(1px 1px at 62% 38%, #cfe8ff 50%, transparent 51%),
        radial-gradient(ellipse 60% 45% at 70% 60%, rgba(255, 60, 150, 0.22), transparent 70%),
        radial-gradient(ellipse 70% 60% at 25% 35%, rgba(40, 120, 255, 0.25), transparent 70%),
        #03041a;
    background-size: 340px 340px, 280px 280px, 410px 410px, 300px 300px, 360px 360px, 250px 250px, 100% 100%, 100% 100%, 100% 100%;
}
/* DR2: Hajime's mind, a neon grid */
#${HGC_ID}[data-style="dr2"] {
    --hgc-accent: #b6ff3b; --hgc-ring: #c26bff; --hgc-panel: rgba(18, 6, 34, 0.84);
    background:
        linear-gradient(rgba(190, 90, 255, 0.13) 1px, transparent 1px),
        linear-gradient(90deg, rgba(190, 90, 255, 0.13) 1px, transparent 1px),
        radial-gradient(ellipse 80% 70% at 50% 55%, rgba(120, 30, 200, 0.35), transparent 75%),
        #0c0418;
    background-size: 44px 44px, 44px 44px, 100% 100%, 100% 100%;
}

.hgc-field { position: absolute; inset: 0; z-index: 2; }
.hgc-letter {
    position: absolute; left: 0; top: 0;
    width: calc(var(--r) * 2); height: calc(var(--r) * 2);
    display: flex; align-items: center; justify-content: center;
    font-size: calc(var(--r) * 1.05); font-weight: 900; line-height: 1;
    border-radius: 50%; will-change: transform, opacity;
    pointer-events: none;
}
#${HGC_ID}[data-style="dr1"] .hgc-letter {
    color: #fff;
    background: radial-gradient(circle, rgba(20, 30, 90, 0.75) 55%, rgba(95, 212, 255, 0.15) 100%);
    border: 2px solid rgba(95, 212, 255, 0.85);
    box-shadow: 0 0 12px rgba(95, 212, 255, 0.55), inset 0 0 10px rgba(255, 79, 163, 0.35);
    text-shadow: 0 0 10px rgba(255, 255, 255, 0.9), 0 0 18px rgba(255, 79, 163, 0.7);
}
#${HGC_ID}[data-style="dr2"] .hgc-letter {
    color: #e9ffd0; border-radius: 28%;
    background: rgba(25, 8, 45, 0.85);
    border: 2px solid rgba(182, 255, 59, 0.85);
    box-shadow: 0 0 10px rgba(182, 255, 59, 0.45);
    text-shadow: 0 0 8px rgba(182, 255, 59, 0.9);
}
#${HGC_ID}[data-style="dr2"] .hgc-letter.hgc-big {
    color: #fff3c4; border-width: 3px; border-color: #ffcf3b;
    background: radial-gradient(circle at 40% 35%, rgba(120, 40, 160, 0.95), rgba(40, 8, 60, 0.95));
    box-shadow: 0 0 18px rgba(255, 207, 59, 0.75), 0 0 36px rgba(194, 107, 255, 0.5);
    text-shadow: 0 0 12px rgba(255, 207, 59, 1);
    animation: hgcBigPulse 1.1s ease-in-out infinite;
}
@keyframes hgcBigPulse { 50% { box-shadow: 0 0 26px rgba(255, 207, 59, 1), 0 0 48px rgba(194, 107, 255, 0.7); } }
.hgc-letter.hgc-held { border-style: dashed; opacity: 0.9; filter: brightness(1.3); }
.hgc-letter.hgc-hover { filter: brightness(1.45); }

.hgc-fx {
    position: absolute; left: 0; top: 0; z-index: 3; pointer-events: none;
    border-radius: 50%; transform: translate(-50%, -50%);
}
.hgc-fx-burst {
    width: 110px; height: 110px;
    background: radial-gradient(circle, rgba(255, 240, 200, 0.95) 0%, rgba(255, 110, 40, 0.8) 30%, rgba(255, 30, 60, 0.35) 55%, transparent 70%);
    animation: hgcBurst 460ms ease-out forwards;
}
.hgc-fx-pop {
    width: 90px; height: 90px; border: 3px solid var(--hgc-accent);
    animation: hgcPop 380ms ease-out forwards;
}
.hgc-fx-fizz {
    width: 70px; height: 70px; border: 2px dashed rgba(255, 255, 255, 0.7);
    animation: hgcPop 300ms ease-out forwards;
}
@keyframes hgcBurst { from { transform: translate(-50%, -50%) scale(0.2); opacity: 1; } to { transform: translate(-50%, -50%) scale(1.5); opacity: 0; } }
@keyframes hgcPop   { from { transform: translate(-50%, -50%) scale(0.4); opacity: 1; } to { transform: translate(-50%, -50%) scale(1.6); opacity: 0; } }

/* HUD */
.hgc-top {
    position: absolute; top: 14px; left: 16px; right: 16px; z-index: 5;
    display: flex; gap: 16px; align-items: flex-start; justify-content: space-between;
    pointer-events: none;
}
.hgc-question-box {
    flex: 1 1 auto; max-width: 62vw; padding: 10px 14px;
    background: var(--hgc-panel); border-left: 4px solid var(--hgc-accent);
    box-shadow: 0 0 14px rgba(0, 0, 0, 0.6);
}
.hgc-label { font-size: 10px; letter-spacing: 3px; color: var(--hgc-accent); margin-bottom: 4px; }
.hgc-question { font-family: "Segoe UI", system-ui, sans-serif; font-size: 16px; font-weight: 700; line-height: 1.3; }
.hgc-status { flex: 0 0 auto; display: flex; flex-direction: column; gap: 8px; align-items: flex-end; }
.hgc-gauge-row { display: flex; align-items: center; gap: 8px; }
.hgc-influence { display: flex; gap: 3px; }
.hgc-seg {
    width: 14px; height: 18px; transform: skewX(-18deg);
    background: linear-gradient(#ffe37a, #ff9b2e); box-shadow: 0 0 6px rgba(255, 170, 40, 0.6);
    transition: background 200ms, box-shadow 200ms, opacity 200ms;
}
.hgc-seg.hgc-lost { background: rgba(255, 255, 255, 0.12); box-shadow: none; }
.hgc-focus { width: 140px; height: 10px; background: rgba(255, 255, 255, 0.12); border: 1px solid rgba(255, 255, 255, 0.3); }
.hgc-focus-fill { height: 100%; width: 100%; background: linear-gradient(90deg, #4fd2ff, #9b7bff); transform-origin: left; }
.hgc-focus.hgc-active .hgc-focus-fill { background: linear-gradient(90deg, #ff4fa3, #ffd34f); }
.hgc-timer { font-size: 22px; font-weight: 900; letter-spacing: 1px; text-shadow: 0 0 10px var(--hgc-ring); }
.hgc-timer.hgc-penalty { color: #ff5a5a; }

.hgc-blanks {
    position: absolute; left: 50%; bottom: 74px; transform: translateX(-50%); z-index: 5;
    display: flex; gap: 4px; align-items: flex-end; flex-wrap: nowrap;
    padding: 10px 14px; background: var(--hgc-panel); border: 1px solid rgba(255, 255, 255, 0.18);
    pointer-events: none;
}
.hgc-blank {
    width: min(40px, calc((100vw - 60px) / var(--hgc-n) - 4px)); height: 48px;
    display: flex; align-items: center; justify-content: center;
    font-size: min(26px, calc((100vw - 60px) / var(--hgc-n) * 0.6)); font-weight: 900;
    border-bottom: 3px solid rgba(255, 255, 255, 0.55); color: transparent;
}
.hgc-gap { width: min(18px, calc((100vw - 60px) / var(--hgc-n) / 2)); }
.hgc-blank.hgc-next { border-color: var(--hgc-accent); animation: hgcNext 0.9s ease-in-out infinite; }
@keyframes hgcNext { 50% { box-shadow: 0 6px 12px -4px var(--hgc-accent); } }
.hgc-blank.hgc-filled { color: #fff; border-color: var(--hgc-ring); text-shadow: 0 0 10px var(--hgc-ring); animation: hgcFill 300ms ease-out; }
@keyframes hgcFill { from { transform: scale(1.6); } to { transform: scale(1); } }

.hgc-hint {
    position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); z-index: 5;
    font-family: "Segoe UI", system-ui, sans-serif; font-size: 12px; color: rgba(255, 255, 255, 0.7);
    white-space: nowrap; pointer-events: none;
}
.hgc-reticle {
    position: absolute; left: 0; top: 0; z-index: 8; pointer-events: none;
    width: 46px; height: 46px; border-radius: 50%;
    border: 2px solid var(--hgc-accent); box-shadow: 0 0 10px var(--hgc-accent);
}
.hgc-reticle::before, .hgc-reticle::after {
    content: ""; position: absolute; left: 50%; top: 50%; background: var(--hgc-accent);
    transform: translate(-50%, -50%);
}
.hgc-reticle::before { width: 2px; height: 64px; }
.hgc-reticle::after  { width: 64px; height: 2px; }
#${HGC_ID}.hgc-conc .hgc-field { filter: saturate(1.4) brightness(1.1); }
#${HGC_ID}.hgc-conc::after {
    content: ""; position: absolute; inset: 0; z-index: 4; pointer-events: none;
    box-shadow: inset 0 0 120px rgba(255, 79, 163, 0.45);
}

.hgc-touch { position: absolute; right: 14px; bottom: 120px; z-index: 9; display: none; flex-direction: column; gap: 10px; }
.hgc-touch button {
    font: 700 12px "Orbitron", monospace; color: #fff; letter-spacing: 1px;
    padding: 12px 14px; background: var(--hgc-panel); border: 2px solid var(--hgc-accent);
}
.hgc-touch button.hgc-armed { background: var(--hgc-accent); color: #000; }
@media (pointer: coarse) {
    .hgc-touch { display: flex; }
    .hgc-reticle { display: none; }
    #${HGC_ID}.hgc-on, #${HGC_ID}.hgc-on * { cursor: auto !important; }
}
@media (max-width: 640px) {
    .hgc-top { flex-direction: column; gap: 8px; left: 10px; right: 10px; top: 10px; }
    .hgc-question-box { max-width: none; width: 100%; box-sizing: border-box; }
    .hgc-question { font-size: 14px; }
    .hgc-status { align-items: flex-start; flex-direction: row; flex-wrap: wrap; gap: 10px; }
    .hgc-seg { width: 10px; height: 14px; }
    .hgc-focus { width: 90px; }
    .hgc-timer { font-size: 16px; }
    .hgc-blanks { bottom: 52px; padding: 8px; }
    .hgc-blank { height: 38px; }
    .hgc-hint { font-size: 10px; bottom: 14px; white-space: normal; text-align: center; width: calc(100vw - 32px); }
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

        const isDr2   = style === "dr2";
        const mode    = isDr2 ? "dr2" : "dr1";
        const target  = normalizeAnswer(answer) || "BLACKENED";
        const slots   = answerSlots(target);
        const total   = letterTargets(target).length;
        const preset  = classicPreset(mode, difficulty);
        const pool    = buildLetterPool(target, preset.fillers);
        const speed   = typeof resolveSpeed === "function" ? resolveSpeed(preset.speed) : preset.speed;
        const health0 = Math.max(1, (maxHealth | 0) || 7);
        const time0   = Math.max(10, Number(time) || 120) * 1000;
        const drain   = Math.max(0.01, Number(concDrain) || 1 / 3);
        const regen   = Math.max(0.01, Number(concRegen) || 1 / 10);

        const styleEl = document.createElement("style");
        styleEl.id = HGC_STYLE;
        styleEl.textContent = buildStyles();
        document.head.appendChild(styleEl);

        const blanksHTML = slots.map((s) => s.space
            ? `<span class="hgc-gap"></span>`
            : `<span class="hgc-blank" data-idx="${s.index}">${s.char}</span>`).join("");
        const segsHTML = Array.from({ length: health0 }, (_, i) => `<span class="hgc-seg" data-i="${i}"></span>`).join("");
        const hint = isDr2
            ? "Click a letter to capture it, click again to drop it · Click a big letter to fill the blank · Right-click or X destroys a big letter · Hold Shift to concentrate"
            : "Shoot the next letter with Click or Space · Hold Shift to concentrate";

        const overlay = document.createElement("div");
        overlay.id = HGC_ID;
        overlay.dataset.style = mode;
        overlay.innerHTML = `
            <div class="hgc-field"></div>
            <div class="hgc-top">
                <div class="hgc-question-box">
                    <div class="hgc-label">${isDr2 ? "QUESTION" : "HANGMAN'S GAMBIT"}</div>
                    <div class="hgc-question">${escapeHtml(question)}</div>
                </div>
                <div class="hgc-status">
                    <div class="hgc-gauge-row"><span class="hgc-label">INFLUENCE</span><div class="hgc-influence">${segsHTML}</div></div>
                    <div class="hgc-gauge-row"><span class="hgc-label">FOCUS</span><div class="hgc-focus"><div class="hgc-focus-fill"></div></div></div>
                    <div class="hgc-timer">${fmtTime(time0)}</div>
                </div>
            </div>
            <div class="hgc-blanks" style="--hgc-n:${slots.length}">${blanksHTML}</div>
            <div class="hgc-hint">${hint}</div>
            <div class="hgc-touch">
                <button type="button" data-act="focus">FOCUS</button>
                ${isDr2 ? `<button type="button" data-act="destroy">DESTROY</button>` : ""}
            </div>
            <div class="hgc-reticle"></div>
        `;
        document.body.appendChild(overlay);
        const field   = overlay.querySelector(".hgc-field");
        const reticle = overlay.querySelector(".hgc-reticle");
        const timerEl = overlay.querySelector(".hgc-timer");
        const focusEl = overlay.querySelector(".hgc-focus");
        const focusFill = overlay.querySelector(".hgc-focus-fill");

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
            let resolved = false;
            let playing = false;
            let rafId = null, lastTs = null, wallLast = null;
            let focus = 1, concentrating = false, wantConc = false;
            let spawnClock = 0, spawnsSinceNeeded = 0;
            let held = null;          // DR2: the captured letter
            let destroyArmed = false; // DR2 touch: the next tap destroys
            let nextId = 1, recoverTimer = null, penaltyTimer = null, lastCrashAt = -Infinity;
            const letters = [];

            const rect = () => ({ width: overlay.clientWidth || window.innerWidth, height: overlay.clientHeight || window.innerHeight });
            const smallR = () => Math.round(Math.max(20, Math.min(30, Math.min(rect().width, rect().height) * 0.045)));
            const bigR = () => Math.round(smallR() * 1.55);
            // Tuned for 1280×720; a phone screen gets fewer, slower letters so
            // DR2's crashes stay fair.
            const areaScale = () => { const { width, height } = rect(); return Math.max(0.4, Math.min(1, (width * height) / (1280 * 720))); };
            const speedScale = () => { const { width, height } = rect(); return Math.max(0.6, Math.min(1, Math.min(width, height) / 720)); };
            const maxLetters = () => Math.max(3, Math.round(preset.maxLetters * areaScale()));

            // ── HUD ───────────────────────────────────────────────
            function markNextBlank() {
                overlay.querySelectorAll(".hgc-blank.hgc-next").forEach((el) => el.classList.remove("hgc-next"));
                const idx = nextBlankIndex(target, filled);
                if (idx >= 0) overlay.querySelector(`.hgc-blank[data-idx="${idx}"]`)?.classList.add("hgc-next");
            }
            function updateInfluence() {
                overlay.querySelectorAll(".hgc-seg").forEach((el, i) => el.classList.toggle("hgc-lost", i >= health));
            }
            function updateFocus() {
                focusFill.style.transform = `scaleX(${focus})`;
                focusEl.classList.toggle("hgc-active", concentrating);
                overlay.classList.toggle("hgc-conc", concentrating);
            }

            // ── Letters ───────────────────────────────────────────
            function addLetter(spec) {
                const r = spec.big ? bigR() : smallR();
                const el = document.createElement("div");
                el.className = `hgc-letter${spec.big ? " hgc-big" : ""}`;
                el.style.setProperty("--r", `${r}px`);
                el.textContent = spec.letter;
                field.appendChild(el);
                const l = { id: nextId++, age: 0, phase: Math.random() * Math.PI * 2, ...spec, r, el };
                letters.push(l);
                drawLetter(l);
                return l;
            }
            function drawLetter(l) {
                const y = mode === "dr1" ? l.y + Math.sin(l.age * l.freq + l.phase) * l.amp : l.y;
                l.drawY = y;
                l.el.style.transform = `translate(${l.x - l.r}px, ${y - l.r}px)`;
                if (mode === "dr1") {
                    const fadeIn = Math.min(1, l.age / 0.6);
                    l.el.style.opacity = String(fadeIn * (0.55 + 0.45 * Math.abs(Math.sin(l.age * 1.3 + l.phase))));
                }
            }
            function removeLetter(l) {
                const i = letters.indexOf(l);
                if (i >= 0) letters.splice(i, 1);
                l.el.remove();
                if (held === l) held = null;
            }
            function fx(kind, x, y) {
                const el = document.createElement("div");
                el.className = `hgc-fx hgc-fx-${kind}`;
                el.style.left = `${x}px`;
                el.style.top = `${y}px`;
                overlay.appendChild(el);
                setTimeout(() => el.remove(), 520);
            }
            const neededOnScreen = () => {
                const need = nextNeededLetter(target, filled);
                return letters.some((l) => l.letter === need && (mode === "dr1" || l.big));
            };

            function spawnDr1() {
                const { width, height } = rect();
                const letter = pickDr1Letter({ needed: nextNeededLetter(target, filled), pool, spawnsSinceNeeded, guaranteeEvery: preset.guaranteeEvery, neededOnScreen: neededOnScreen() });
                spawnsSinceNeeded = letter === nextNeededLetter(target, filled) ? 0 : spawnsSinceNeeded + 1;
                const fromLeft = Math.random() < 0.5;
                const r = smallR();
                const top = height * 0.3, bottom = height - 150;
                const v = speed * speedScale() * (0.75 + Math.random() * 0.5);
                addLetter({
                    letter,
                    x: fromLeft ? -r : width + r,
                    y: top + Math.random() * Math.max(40, bottom - top),
                    vx: fromLeft ? v : -v, vy: 0,
                    amp: 18 + Math.random() * 34, freq: 0.8 + Math.random() * 1.1,
                });
            }
            function spawnDr2() {
                const need = nextNeededLetter(target, filled);
                const wave = pickDr2Wave({ needed: need, pool, wavesSinceNeeded: spawnsSinceNeeded, guaranteeEvery: preset.guaranteeEvery });
                spawnsSinceNeeded = wave[0] === need ? 0 : spawnsSinceNeeded + 1;
                const s = edgeSpawn(rect(), speed * speedScale() * (0.8 + Math.random() * 0.4), Math.random, smallR() + 4);
                addLetter({ letter: wave[0], ...s });
                if (wave[1]) addLetter({ letter: wave[1], ...twinOf(s, smallR() * 3.2) });
            }

            function onScreen(l, { width, height }) {
                return l.x > 0 && l.x < width && l.y > 0 && l.y < height;
            }

            function collideDr2() {
                const bounds = rect();
                for (let i = 0; i < letters.length; i++) {
                    const a = letters[i];
                    if (a === held || !onScreen(a, bounds)) continue;
                    for (let j = i + 1; j < letters.length; j++) {
                        const b = letters[j];
                        if (b === held || !onScreen(b, bounds) || !circlesTouch(a, b)) continue;
                        const outcome = resolveCollision(a, b);
                        if (outcome === "none") continue;
                        if (outcome === "merge") {
                            const m = mergedLetter(a, b);
                            removeLetter(a); removeLetter(b);
                            addLetter(m);
                            fx("pop", m.x, m.y);
                            sfx("correct-hangman.wav");
                        } else if (outcome === "absorb") {
                            const small = a.big ? b : a;
                            fx("fizz", small.x, small.y);
                            removeLetter(small);
                        } else {
                            fx("burst", (a.x + b.x) / 2, (a.y + b.y) / 2);
                            removeLetter(a); removeLetter(b);
                            sfx("hit-other.wav");
                            const now = performance.now();
                            if (now - lastCrashAt >= CRASH_COOLDOWN_MS) { lastCrashAt = now; takeDamage(); }
                        }
                        return collideDr2(); // the list changed; start over
                    }
                }
            }

            function step(dt) {
                const bounds = rect();
                const mult = concentrating ? CONC_SLOW : 1;
                for (const l of [...letters]) {
                    if (l === held) {
                        l.x = aimX; l.y = aimY;
                    } else {
                        l.x += l.vx * dt * mult;
                        l.y += l.vy * dt * mult;
                        l.age += dt * mult;
                        if (isGone({ ...l, y: l.drawY ?? l.y }, bounds, l.r + 10)) { removeLetter(l); continue; }
                    }
                    drawLetter(l);
                }
                if (mode === "dr2") collideDr2();
                const hover = letterAt(aimX, aimY);
                for (const l of letters) l.el.classList.toggle("hgc-hover", l === hover);
                spawnClock += dt * 1000 * mult;
                if (spawnClock >= preset.spawnMs) {
                    spawnClock = 0;
                    if (letters.length < maxLetters()) (mode === "dr1" ? spawnDr1 : spawnDr2)();
                }
            }

            function letterAt(x, y) {
                let best = null, bestD = Infinity;
                for (const l of letters) {
                    if (l === held) continue;
                    const d = Math.hypot(l.x - x, (l.drawY ?? l.y) - y);
                    if (d <= l.r + 6 && d < bestD) { best = l; bestD = d; }
                }
                return best;
            }

            // ── Actions ───────────────────────────────────────────
            function fillNext(letter) {
                const res = placeLetter(target, filled, letter);
                if (!res.ok) return false;
                filled = res.filledCount;
                const el = overlay.querySelector(`.hgc-blank[data-idx="${res.index}"]`);
                el?.classList.remove("hgc-next");
                el?.classList.add("hgc-filled");
                sfx("correct-letter.wav");
                spawnsSinceNeeded = preset.guaranteeEvery; // the next spawn brings the next letter
                spawnClock = preset.spawnMs * 0.6;
                if (res.done) onWin(); else markNextBlank();
                return true;
            }

            function fire(x, y) {
                if (!playing || resolved) return;
                if (mode === "dr1") {
                    const l = letterAt(x, y);
                    if (!l) return;
                    fx("pop", l.x, l.drawY ?? l.y);
                    removeLetter(l);
                    if (!fillNext(l.letter)) { takeDamage(); timePenalty(); }
                    return;
                }
                if (held) {
                    held.el.classList.remove("hgc-held");
                    held.x = x; held.y = y;
                    held = null;
                    return;
                }
                const l = letterAt(x, y);
                if (!l) return;
                if (destroyArmed && l.big) { destroyBig(l); return; }
                if (!l.big) {
                    held = l;
                    l.el.classList.add("hgc-held");
                    return;
                }
                fx("pop", l.x, l.y);
                removeLetter(l);
                if (!fillNext(l.letter)) takeDamage();
            }

            function destroyBig(l) {
                setDestroyArmed(false);
                if (!l?.big) return;
                fx("fizz", l.x, l.y);
                removeLetter(l);
                sfx("hit-white.wav");
            }
            function setDestroyArmed(on) {
                destroyArmed = on;
                overlay.querySelector('[data-act="destroy"]')?.classList.toggle("hgc-armed", on);
            }

            function timePenalty() {
                timeLeft = Math.max(0, timeLeft - DR1_TIME_PENALTY_MS);
                timerEl.classList.add("hgc-penalty");
                clearTimeout(penaltyTimer);
                penaltyTimer = setTimeout(() => timerEl.classList.remove("hgc-penalty"), 600);
            }

            function flashDamage() {
                document.getElementById("hg-damage-flash")?.remove();
                const flash = document.createElement("div");
                flash.id = "hg-damage-flash";
                document.body.appendChild(flash);
                setTimeout(() => flash.remove(), 220);
            }

            function takeDamage() {
                if (resolved) return;
                health--;
                updateInfluence();
                deductMonocoins?.(5, "hangman's gambit damage");
                incorrectAudio.currentTime = 0;
                incorrectAudio.play().catch(() => {});
                flashDamage();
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
                if (!playing || resolved) return;
                if (isShift(e)) { wantConc = true; return; }
                if (e.code === "Space") { e.preventDefault(); fire(aimX, aimY); return; }
                if (mode === "dr2" && (e.key === "x" || e.key === "X")) {
                    const l = letterAt(aimX, aimY);
                    if (l?.big) { e.preventDefault(); destroyBig(l); }
                }
            }, opts);
            window.addEventListener("keyup", (e) => { if (isShift(e)) wantConc = false; }, opts);
            overlay.addEventListener("pointerdown", (e) => {
                if (e.target.closest(".hgc-touch")) return;
                if (e.pointerType !== "mouse") { aimX = e.clientX; aimY = e.clientY; }
                if (e.button === 2) {
                    if (mode === "dr2") destroyBig(letterAt(aimX, aimY));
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
                    timerEl.textContent = fmtTime(0);
                    onLose();
                    return;
                }
                timerEl.textContent = fmtTime(timeLeft);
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
                ac.abort();
            }

            function onWin() {
                if (resolved) return;
                stopLoop();
                const reward = Math.max(5, health * 3);
                (async () => {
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
                // A few letters on screen from the start.
                const opening = mode === "dr1" ? 3 : 2;
                for (let i = 0; i < opening; i++) (mode === "dr1" ? spawnDr1 : spawnDr2)();
                for (const l of letters) {
                    const { width } = rect();
                    if (mode === "dr1") l.x = l.vx > 0 ? width * (0.1 + Math.random() * 0.3) : width * (0.6 + Math.random() * 0.3);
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
                await promptMinigameTutorial(isDr2 ? "hangmansGambitDr2" : "hangmansGambitDr1");
                if (resolved) return;
                const intro = new Audio(`${extensionFolderPath}/assets/sfx/minigames/minigame-start.wav`);
                let started = false;
                const go = () => { if (!started) { started = true; beginBgm(); } };
                intro.addEventListener("ended", go, { once: true });
                intro.addEventListener("error", go, { once: true });
                intro.play().catch(go);
            })();
        });
    }

    return { run, destroy };
}
