// vfx/rebuttalShowdown.js
//
// Rebuttal Showdown, after DRV3 (reference: "All Rebuttal Showdowns", and the
// wiki: "you must now manually aim your blade, and your range of motion is
// limited by how much of an advantage your opponent has").
//
//   Title → START → Truth Blade loadout → phase 1 (the opponent's attack) →
//   Advance! (you type your counter-argument; it plays back in green) →
//   phase 2 (the comeback, ending on the gold weak point) → Truth Blade
//   slash on the weak point → Counter → Break.
//
// Aiming: the blade rides the edge of your side of the split (top, right or
// bottom), opposite the pointer, and a dotted ray runs from it through the
// pointer. Left-click cuts along the ray; the beam slices the text it crosses
// and the smaller piece it cuts off shatters, so lines are whittled down.
// Cuts push the gold border toward the opponent (more room); whiffs and lines
// you let through push it back. Push it all the way and you Advance. The gold
// weak point only yields to a Truth Blade slash (right-click or E); striking
// its V-Point (the crossing red beams) is a V-Refute.
//
// Any Truth Blade can cut the weak point; the caller then hands off to the
// trial's explanation step, where the player says why it refutes the claim.
//
// The HUD is the trial's shared one: the speaker plate, the Status hearts /
// concentration stars, and the green ALERT rows while Concentrating.
//
// createRebuttalShowdownController(deps).run(opts) resolves true (won),
// false (lost) or null (aborted with Escape).

import { promptMinigameTutorial } from "../core/onboarding/minigameGuides.js";
import { beginMinigame } from "../core/skip/skipRegistry.js";
import { ensureBrushFont } from "./nsdRefute.js";
import { createVPointMarker } from "./vPointMarker.js";
import {
    normalizeScenario, BUILTIN_SCENARIO, lineHoldMs, lineTravelMs, lineGapMs, splitCounterText, layoutRows,
    zoneRect, bladeAnchor, beamSegment, sliceGlyphs, lineBroken, applyAdvantage, advanceReady,
    ADV_START, vPointHit, segmentHitsRect, pickLineStyle, pickLane,
} from "./rebuttalShowdownCore.js";

const ROOT_ID = "dangan-rs";
const MAX_HP = 3;                         // the Status bar's three hearts
const HP_TO_GAUGE = [0, 35, 75, 100];     // as the Nonstop Debate's hearts gauge
const DEFAULT_TIME_MS = 180000;
const FOCUS_SLOW = 0.35;
const FOCUS_DRAIN_MS = 4000;
const FOCUS_RECHARGE_MS = 8000;
const STRIKE_AT = 0.62;                   // lines strike this far across the player's side
const SLASH_LOCK_MS = 1500;               // regular slashes locked after a misused Truth Blade
const SLASH_COOLDOWN_MS = 170;
const TRUTH_COOLDOWN_MS = 450;
const UI_SELECTORS = ['#top-bar', '#top-settings-holder', '#sheld', '#right-nav-panel', '#dangan-vn-overlay', '#dangan-group-chat-stage',
    '#dangan-trial-pre-debate-notif', '#dangan_monopad_button', '#dangan-level-bar', '#dangan-bgm-display', '#dangan-chapter-label', '#dangan-trial-context-panel'];

const NS = "http://www.w3.org/2000/svg";
const rand = (a, b) => a + Math.random() * (b - a);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function el(tag, cls, parent, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    parent?.appendChild(n);
    return n;
}

// The ornamental flower medallion (blue for the protagonist's side, red for
// the opponent's), as an SVG string.
function medallion(kind = "blue") {
    const [a, b, c] = kind === "red" ? ["#ff6a4a", "#c8281a", "#ffd0b0"] : ["#3aa8ff", "#1a4fd0", "#cfefff"];
    const petals = Array.from({ length: 8 }, (_, i) => {
        const r = (i * 45);
        return `<g transform="rotate(${r} 50 50)"><ellipse cx="50" cy="20" rx="15" ry="19" fill="${a}" stroke="${c}" stroke-width="2"/>
            <ellipse cx="50" cy="20" rx="9" ry="12" fill="none" stroke="${c}" stroke-width="1.2" opacity=".8"/></g>`;
    }).join("");
    return `<svg class="rs-medal" viewBox="0 0 100 100"><defs><pattern id="rsdots-${kind}" width="4" height="4" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r=".8" fill="${c}" opacity=".6"/></pattern></defs>${petals}
        <circle cx="50" cy="50" r="22" fill="${b}" stroke="${c}" stroke-width="2"/>
        <circle cx="50" cy="50" r="22" fill="url(#rsdots-${kind})"/>
        <circle cx="50" cy="50" r="12" fill="none" stroke="${c}" stroke-width="2"/>
        <circle cx="50" cy="50" r="5" fill="${c}"/></svg>`;
}

function swordTag(name, cls = "") {
    return `<div class="rs-sword ${cls}"><div class="rs-sword-name">${esc(name)}</div><div class="rs-sword-tsuba"></div><div class="rs-sword-hilt"></div></div>`;
}

// Distance from a point to a segment.
function distToSeg(seg, x, y) {
    const [x1, y1, x2, y2] = seg;
    const dx = x2 - x1, dy = y2 - y1;
    const t = clamp01(((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1));
    return Math.hypot(x1 + dx * t - x, y1 + dy * t - y);
}

export function createRebuttalShowdownController(deps = {}) {
    const {
        extensionFolderPath = "",
        getTruthBullets,
        getRebuttalTracks,
        awardMonocoins,
        deductMonocoins,
        getSpriteUrl,
        getUserAvatarUrl,
        getPromeSpritePack,
        getCharacterHeightCm,
        getCourtroom3d,
        playRefute,
        onWin,
        onVPoint,
        getThinkingSprite,   // () => the player's "thinking" sprite label (setting)
        pickLineSpawn,       // (mode) => a compiled user line spawn (trial/lineSpawns.js) or null
        onSilence,      // ({ opponentName, statement, weakText, onHurt }) => Promise: the weak point reached you
        onWrongBlade,   // ({ opponentName, statement, weakText, bladeTitle, onHurt }) => Promise: the wrong-shot scene
    } = deps;
    const base = String(extensionFolderPath || "").replace(/\\/g, "/").replace(/\/+$/, "");
    // Asset URL (absolute, as the other minigames build them).
    const asset = (p) => `${base.startsWith("/") ? "" : "/"}${base}/${p}`;
    let active = false;

    // Gameplay sounds are short and never pile up: one instance per key (a new
    // one replaces the old; a repeat within 90 ms is skipped), cut after
    // maxMs with a quick fade. (sword-clash.wav alone runs ~13 s.)
    const SFX_RULES = {
        "sword-clash.wav": { key: "clash", maxMs: 320 },
        "assets/monokuma/incorrect-answer.wav": { key: "wrong", maxMs: 700 },
        "sword-swing.wav": { key: "swing", maxMs: 450 },
        "sword-hit.wav": { key: "hit", maxMs: 600 },
        "word-break.wav": { key: "break", maxMs: 600 },
    };
    const sfxLive = new Map();   // key -> { a, at }
    function fadeStop(a, fadeMs = 80) {
        if (!a || a.paused) return;
        const v0 = a.volume, t0 = performance.now();
        const step = () => {
            const k = Math.min(1, (performance.now() - t0) / fadeMs);
            try { a.volume = Math.max(0, v0 * (1 - k)); } catch { /* ignore */ }
            if (k < 1) requestAnimationFrame(step);
            else { a.pause(); a.src = ""; }
        };
        requestAnimationFrame(step);
    }
    function sfx(name, volume = 0.9, opts = null) {
        const rule = opts || SFX_RULES[name] || null;
        try {
            const now = performance.now();
            if (rule?.key) {
                const prev = sfxLive.get(rule.key);
                if (prev && now - prev.at < 90) return prev.a;
                if (prev) fadeStop(prev.a, 40);
            }
            const a = new Audio(asset(name.includes("/") ? name : `assets/sfx/rebuttal/${name}`));
            a.volume = volume;
            a.play().catch(() => {});
            if (rule?.key) sfxLive.set(rule.key, { a, at: now });
            if (rule?.maxMs) setTimeout(() => fadeStop(a, rule.fadeMs ?? 80), rule.maxMs);
            return a;
        } catch { return null; }
    }

    // The 3D panel layout for the split at `border` (0..1).
    const panelSpec = (border, wide) => ({
        lines: { slash1: [border, 0, border, 1] },
        panels: [{ focus: [0.2, 0.42], scale: 1.3 }, wide ? { focus: [0.71, 0.52], scale: 0.75 } : { focus: [0.71, 0.55], scale: 0.85 }],
        border: 0,
    });

    function heightVh(name, baseVh) {
        const cm = typeof getCharacterHeightCm === "function" ? Number(getCharacterHeightCm(name)) : 0;
        return cm > 0 ? Math.round(baseVh * Math.min(1.45, Math.max(0.55, cm / 170))) : baseVh;
    }

    // Fills the two halves: the courtroom's 3D split views when there is a
    // 3D court, else the opponent's and the player's 2D sprites.
    function setupHalves({ root, leftHalf, rightHalf, opponentName, playerName, border, wide = false }) {
        let court = null, oppActor = null, plyActor = null, courtSceneCut = null, c3api = null;
        try {
            const c3 = typeof getCourtroom3d === "function" ? getCourtroom3d() : null;
            if (c3?.court?.setPanels && c3.court.setPanels(panelSpec(border, wide))) {
                court = c3.court;
                oppActor = c3.actorName?.(opponentName) || null;
                plyActor = c3.actorName?.(playerName) || c3.playerActor?.() || null;
                courtSceneCut = typeof c3.sceneCut === "function" ? c3.sceneCut : null;
                c3api = c3;
                if (oppActor) court.panelCut(0, oppActor);
                if (plyActor) court.panelCut(1, plyActor);
                root.classList.add("rs-3d");
            }
        } catch (err) { console.warn("[Dangan][RS] 3D split unavailable:", err); court = null; }

        const oppImg = el("img", "rs-sprite", leftHalf);
        const plyImg = el("img", "rs-sprite", rightHalf);
        oppImg.alt = plyImg.alt = "";
        oppImg.style.display = plyImg.style.display = "none";
        if (!court) {
            oppImg.style.height = `${heightVh(opponentName, 140)}vh`;
            plyImg.style.height = `${heightVh(playerName, 108)}vh`;
            void (async () => {
                if (opponentName && typeof getSpriteUrl === "function") {
                    const url = await getSpriteUrl(opponentName, "anger").catch(() => null) ?? await getSpriteUrl(opponentName, "neutral").catch(() => null);
                    if (url) { oppImg.src = url; oppImg.style.display = ""; }
                }
                let url = null;
                const pack = typeof getPromeSpritePack === "function" ? getPromeSpritePack() : null;
                if (pack) url = `/characters/${pack}/annoyance.png`;
                else if (playerName && typeof getSpriteUrl === "function") url = await getSpriteUrl(playerName, "neutral").catch(() => null);
                if (!url && typeof getUserAvatarUrl === "function") url = getUserAvatarUrl() ?? null;
                if (url) { plyImg.src = url; plyImg.style.display = ""; }
            })();
        }
        return { court, oppActor, plyActor, courtSceneCut, c3api, oppImg, plyImg };
    }

    // The showdown's camera (opponent left, you right, the gold border
    // between) without the game: shown while an objection is still being read
    // in the VN box, which stays on top. Returns { end() }.
    function showSplitPreview({ opponentName = "", playerName = "" } = {}) {
        if (active) return { end() {} };
        document.querySelector(`#${ROOT_ID}.rs-preview`)?.remove();
        // Same id as the game, for its styles; .rs-preview sits under the VN box.
        const root = el("div", "rs-preview", document.body);
        root.id = ROOT_ID;
        root.style.setProperty("--rs-split", `${ADV_START[0] * 100}%`);
        root.innerHTML = `
            <div class="rs-half rs-left"></div>
            <div class="rs-half rs-right"></div>
            <div class="rs-border"></div>`;
        const { court } = setupHalves({
            root,
            leftHalf: root.querySelector(".rs-left"),
            rightHalf: root.querySelector(".rs-right"),
            opponentName: String(opponentName || "").trim(),
            playerName: String(playerName || "").trim(),
            border: ADV_START[0],
        });
        requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add("rs-on")));
        let ended = false;
        return {
            end() {
                if (ended) return;
                ended = true;
                // The showdown itself may already own the panels.
                if (court && !active) { try { court.setPanels(null); } catch { /* ignore */ } }
                root.remove();
            },
        };
    }

    async function run(opts = {}) {
        if (active) return null;
        document.querySelector(`#${ROOT_ID}.rs-preview`)?.remove();
        await promptMinigameTutorial("rebuttalShowdown");
        active = true;

        const opponentName = String(opts.opponentName || "").trim();
        const playerName = String(opts.playerName || "").trim();
        const scenario = normalizeScenario(opts.scenario || (opts.phaseOneLines ? { phaseOneLines: opts.phaseOneLines } : null), { opponent: opponentName })
            || normalizeScenario(BUILTIN_SCENARIO, { opponent: opponentName });
        const startPhase = Number(opts.startPhase) === 2 ? 2 : 1;
        // Danganronpa-like rules: only this blade cuts the weak point.
        const answer = opts.answer && (opts.answer.bladeTitle || opts.answer.bladeId != null) ? opts.answer : null;
        const normTitle = (t) => String(t ?? "").toLowerCase().replace(/['‘’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
        const isAnswer = (b) => !answer || (answer.bladeId != null && b?.id != null
            ? String(b.id) === String(answer.bladeId)
            : normTitle(b?.title) === normTitle(answer.bladeTitle));
        const skipIntro = !!opts.skipIntro;
        const blades = (() => {
            const list = (typeof getTruthBullets === "function" ? getTruthBullets() || [] : [])
                .map((b, i) => ({ id: b.id ?? i, title: String(b.title || "").trim(), description: String(b.description || ""), image: b.image || null }))
                .filter((b) => b.title);
            const out = list.length ? list : [
                { id: "s1", title: "Monokuma File", description: "The victim's autopsy report." },
                { id: "s2", title: "Witness Account", description: "What was seen that night." },
                { id: "s3", title: "Crime Scene Photo", description: "A photo of the scene." },
            ];
            let list2 = opts.maxBullets ? out.slice(0, opts.maxBullets) : out;
            if (answer && !list2.some(isAnswer)) {
                const hit = out.find(isAnswer);
                if (hit) list2 = [...list2.slice(0, Math.max(0, list2.length - 1)), hit];
            }
            return list2;
        })();

        // ── State ───────────────────────────────────────────────────────
        let W = window.innerWidth, H = window.innerHeight;
        const S = {
            state: "intro",           // intro | loadout | play | advance | win | lose | done
            phase: startPhase,
            blade: 0,
            hp: MAX_HP,
            timeMs: Number(opts.initialTimeMs) > 0 ? Number(opts.initialTimeMs) : DEFAULT_TIME_MS,
            gameTime: 0,
            focus: 1,
            focusing: false,
            clockRunning: false,
            lines: [],
            waiters: [],
            mouse: { x: W * 0.62, y: H * 0.45 },
            anchor: null,
            border: ADV_START[startPhase - 1],
            borderShown: ADV_START[startPhase - 1],
            outcome: undefined,
            listUntil: 0,
            lastSlash: 0,
            lastTruth: 0,
        };
        let resolveRun;
        const done = new Promise((r) => { resolveRun = r; });

        // ── DOM ─────────────────────────────────────────────────────────
        const alertBox = `<div class="hg-alert-box"><div class="hg-alert-word">ALERT</div><div class="hg-alert-concentrating">CONCENTRATING</div></div>`;
        const root = el("div", "", document.body);
        root.id = ROOT_ID;
        root.style.setProperty("--rs-split", `${S.border * 100}%`);
        root.innerHTML = `
            <div class="rs-half rs-left"></div>
            <div class="rs-half rs-right"></div>
            <div class="rs-border"></div>
            <div class="rs-bt-vfx"></div>
            <div class="rs-alert">${Array.from({ length: 14 }, (_, i) =>
                `<div class="hg-alert-row hg-alert-row-${i % 2 === 0 ? "l" : "r"}">${alertBox.repeat(36)}</div>`).join("")}</div>
            <div class="rs-layer rs-lines"></div>
            <svg class="rs-svg rs-aim"><line class="rs-ray"/></svg>
            <svg class="rs-svg rs-fx"></svg>
            <div class="rs-hud">
                <div class="rs-left-hud">
                    <img class="rs-left-hud-bar" src="${esc(asset("assets/classtrial/speaker-scenario-bar.png"))}" alt="" draggable="false"/>
                    <div class="rs-speaker"></div>
                    <div class="rs-round-dots"></div>
                </div>
                <div class="rs-status-frame">
                    <img class="rs-status-bar-img" src="${esc(asset("assets/classtrial/status-bar.png"))}" alt="" draggable="false"/>
                    <div class="rs-hp-gauge"><div class="rs-hp-bg"></div><div class="rs-hp-fg-wrap"><div class="rs-hp-fg"></div></div></div>
                    <div class="rs-stars-gauge"><div class="rs-stars-bg"></div><div class="rs-stars-fg-wrap"><div class="rs-stars-fg"></div></div></div>
                </div>
                <div class="rs-timer">00:00:000</div>
                <div class="rs-blade">${medallion("blue")}<div class="rs-blade-tag"></div></div>
            </div>
            <div class="rs-bladelist"></div>
            <div class="rs-card" hidden></div>
            <div class="rs-damage-flash"></div>
            <div class="rs-cursor">${medallion("blue")}<div class="rs-katana"></div></div>`;
        const $ = (s) => root.querySelector(s);
        const leftHalf = $(".rs-left"), rightHalf = $(".rs-right");
        const linesLayer = $(".rs-lines"), fx = $(".rs-fx"), hud = $(".rs-hud");
        const cursor = $(".rs-cursor"), card = $(".rs-card"), listEl = $(".rs-bladelist");
        const ray = $(".rs-ray"), aimSvg = $(".rs-aim");
        const hpGauge = $(".rs-hp-gauge"), starsGauge = $(".rs-stars-gauge");
        for (const [sel, file] of [[".rs-hp-bg", "hearts.svg"], [".rs-hp-fg", "hearts.svg"], [".rs-stars-bg", "stars.svg"], [".rs-stars-fg", "stars.svg"]]) {
            const n = $(sel);
            const url = `url("${asset(`assets/classtrial/${file}`)}")`;
            n.style.webkitMaskImage = url;
            n.style.maskImage = url;
        }
        $(".rs-speaker").textContent = (opponentName || "???").split(/[\s,_-]+/)[0].toUpperCase();
        hud.style.opacity = "0";
        cursor.style.display = "none";
        aimSvg.style.display = "none";

        // The V-Point marker (shared with the Nonstop Debate).
        const vMarker = createVPointMarker({ parent: root, zIndex: 18 });

        // Hide the chat UI while the game is up.
        const hidden = new Map();
        document.body.classList.add("dangan-minigame-active", "dangan-rs-active");
        for (const sel of UI_SELECTORS) {
            const n = document.querySelector(sel);
            if (!n) continue;
            hidden.set(n, { display: n.style.display, opacity: n.style.opacity, pe: n.style.pointerEvents });
            n.style.opacity = "0";
            n.style.pointerEvents = "none";
        }
        const vnWrapper = document.querySelector("#visual-novel-wrapper");
        if (vnWrapper) vnWrapper.style.visibility = "hidden";
        const dynBgm = document.getElementById("audio_bgm");
        if (dynBgm instanceof HTMLAudioElement && !dynBgm.paused) dynBgm.pause();

        // ── The halves: 3D views or 2D sprites ──────────────────────────
        let { court, oppActor, plyActor, courtSceneCut, c3api, oppImg, plyImg } =
            setupHalves({ root, leftHalf, rightHalf, opponentName, playerName, border: S.border, wide: startPhase === 2 });

        // ── Audio ───────────────────────────────────────────────────────
        let bgm = null, slowmo = null;
        function startBgm() {
            if (bgm) return;
            const tracks = (typeof getRebuttalTracks === "function" ? getRebuttalTracks() : null) || [];
            const path = tracks[Math.floor(Math.random() * tracks.length)];
            if (!path) return;
            bgm = new Audio(path);
            bgm.loop = true;
            bgm.play().catch(() => {});
        }
        function stopBgm() { if (bgm) { bgm.pause(); bgm.src = ""; bgm = null; } }

        // ── HUD ─────────────────────────────────────────────────────────
        const pad = (n, w) => String(Math.max(0, Math.floor(n))).padStart(w, "0");
        function renderTimer() {
            const t = Math.max(0, S.timeMs);
            const node = $(".rs-timer");
            node.textContent = `${pad(t / 60000, 2)}:${pad((t / 1000) % 60, 2)}:${pad(t % 1000, 3)}`;
            node.classList.toggle("urgent", t < 15000);
        }
        function renderHearts() {
            hpGauge.style.setProperty("--hp-pct", `${HP_TO_GAUGE[Math.max(0, Math.min(MAX_HP, S.hp))]}%`);
        }
        function renderDots(total, current) {
            $(".rs-round-dots").innerHTML = Array.from({ length: total }, (_, i) =>
                `<span class="dangan-section-dot${i === current ? " dangan-section-dot-active" : ""}"></span>`).join("");
        }
        function renderBlade() {
            $(".rs-blade-tag").innerHTML = swordTag(blades[S.blade].title);
            listEl.innerHTML = blades.map((b, i) => swordTag(b.title, i === S.blade ? "sel" : "")).join("");
            renderCard();
        }
        function renderCard() {
            const b = blades[S.blade];
            card.innerHTML = b.image ? `<img src="${esc(b.image)}" alt="">` : `<div>${esc(b.description || b.title)}</div>`;
        }
        function renderFocusGauge() {
            starsGauge.style.setProperty("--conc-pct", `${(S.focus * 100).toFixed(1)}%`);
            starsGauge.classList.toggle("rs-conc-depleted", S.focus <= 0.01);
            starsGauge.classList.toggle("rs-conc-active", S.focusing);
        }
        renderHearts();
        renderFocusGauge();

        // ── Concentration ───────────────────────────────────────────────
        function setFocusing(on) {
            if (S.focusing === on) return;
            S.focusing = on;
            root.classList.toggle("rs-focusing", on);
            // The scene's green grade (3D room included), as in the Nonstop Debate.
            document.body.classList.toggle("dangan-nsd-concentrating", on);
            if (on) {
                if (!slowmo) {
                    slowmo = new Audio(asset("assets/sfx/minigames/slowmo.wav"));
                    slowmo.loop = true;
                    slowmo.volume = 0.6;
                }
                slowmo.currentTime = 0;
                slowmo.play().catch(() => {});
            } else {
                slowmo?.pause();
            }
            renderFocusGauge();
        }

        // ── Clock and waits ─────────────────────────────────────────────
        function timeScale() { return S.focusing ? FOCUS_SLOW : 1; }
        // Resolves once `ms` of game time has passed (slowed by Focus).
        function waitGame(ms) {
            return new Promise((r) => S.waiters.push({ at: S.gameTime + ms, r }));
        }

        // ── The advantage border ────────────────────────────────────────
        function zone() { return zoneRect(S.borderShown, W, H, 0); }
        function pushBorder(event, extra = 0) {
            const before = S.border;
            S.border = applyAdvantage(S.border, event, { extra });
            if (S.border < before) {
                const b = $(".rs-border");
                b.classList.remove("rs-push");
                void b.offsetWidth;
                b.classList.add("rs-push");
            }
            if (S.phase === 1 && S.state === "play" && advanceReady(S.border)) {
                // All the way over: the rest of the attack breaks apart.
                for (const l of [...S.lines]) breakLine(l, null);
            }
        }
        let court3dLineAt = 0;
        function stepBorder(raw) {
            const k = 1 - Math.pow(0.001, raw / 1000 / 0.35);   // ~0.35s to settle
            const prev = S.borderShown;
            S.borderShown += (S.border - S.borderShown) * k;
            if (Math.abs(S.border - S.borderShown) < 0.0005) S.borderShown = S.border;
            if (S.borderShown !== prev) {
                root.style.setProperty("--rs-split", `${(S.borderShown * 100).toFixed(2)}%`);
                const now = performance.now();
                if (court && now - court3dLineAt > 40) {
                    court3dLineAt = now;
                    try { court.setPanelLine?.("slash1", [S.borderShown, 0, S.borderShown, 1]); } catch { /* ignore */ }
                }
            }
        }

        // ── Statements ──────────────────────────────────────────────────
        // Phase 1: a stacked word column. Phase 2: one or two horizontal rows.
        function rowsFor(data, phase) {
            if (phase === 1) return data.rows;
            const words = data.rows.flat();
            const chars = words.reduce((n, w) => n + w.text.length + 1, 0);
            if (chars <= 30) return [words];
            let acc = 0, cut = words.length;
            for (let i = 0; i < words.length; i++) {
                acc += words[i].text.length + 1;
                if (acc >= chars / 2) { cut = i + 1; break; }
            }
            return [words.slice(0, cut), words.slice(cut)].filter((r) => r.length);
        }
        function spawnLine(data, phase) {
            const node = el("div", `rs-line ${phase === 2 ? "rows" : "stack"}${data.weak ? " weakline" : ""}`, linesLayer);
            const glyphs = [];
            // A user line spawn replaces the built-in style (its motion rides
            // on top of the line's travel toward you).
            const userSpawn = typeof pickLineSpawn === "function" ? pickLineSpawn("rs") : null;
            const style = userSpawn ? "drift" : data.weak ? (Math.random() < 0.5 ? "drift" : "tilt") : pickLineStyle(Math.random, phase, S.lastStyle);
            S.lastStyle = style;
            node.classList.add(`st-${style}`);
            const words = [];
            const rows = rowsFor(data, phase);
            rows.forEach((row, ri) => {
                const r = el("div", "rs-row", node);
                // V3 staggers stacked rows left and right (as the NSD layout does).
                if (phase === 1 && rows.length > 1) r.style.marginLeft = `${((ri % 2 ? 1 : -1) * rand(0.2, 0.9) + 0.9).toFixed(2)}em`;
                for (const w of row) {
                    const word = el("span", `rs-w t${w.tier}${w.weak ? " weak" : ""}`, r);
                    words.push({ el: word, tier: w.tier, ox: rand(-140, 140), oy: rand(-90, 90), rot: rand(-540, 540) });
                    for (const ch of [...w.text]) {
                        const g = el("span", "rs-g", word);
                        g.textContent = ch;
                        glyphs.push({ el: g, weak: !!w.weak, alive: true });
                    }
                }
            });
            // "spinner": the biggest word keeps turning in place.
            const spinWord = style === "spinner" ? [...words].sort((a, b) => b.tier - a.tier || b.el.textContent.length - a.el.textContent.length)[0] : null;
            if (spinWord) spinWord.el.classList.add("rs-spinword");
            // Place it in the player's zone, away from the other lines.
            // From the enemy's side (as in V3): just left of the gold border,
            // half out, clear of the speaker plate and the Status frame.
            const z = zone();
            const r0 = node.getBoundingClientRect();
            const lw = r0.width, lh = r0.height;
            const statusRect = $(".rs-status-frame").getBoundingClientRect();
            const plateBottom = $(".rs-left-hud").getBoundingClientRect().bottom;
            const minX = 24, maxX = Math.max(minX, z.left - lw * 0.4);
            const xLo = Math.max(minX, Math.min(maxX, z.left - lw - 20));
            const yRange = phase === 1 ? [Math.max(H * 0.08, plateBottom + 12), H * 0.56] : [Math.max(H * 0.16, plateBottom + 12), H * 0.62];
            let x = 0, y = 0;
            for (let tries = 0; tries < 12; tries++) {
                x = rand(xLo, maxX);
                // One of five lanes (never the last one again), with jitter.
                const lane = tries ? pickLane(Math.random, -1) : pickLane(Math.random, S.lastLane ?? -1);
                if (!tries) S.lastLane = lane;
                const top = yRange[0], bottom = Math.max(top, yRange[1] - lh * 0.6);
                y = data.weak ? H * 0.36 : top + (bottom - top) * (lane / 4) + rand(-18, 18);
                // The preset's spawn height (kept inside the lanes' range).
                if (userSpawn?.spawn?.y != null && !data.weak) y = Math.max(top, Math.min(bottom, userSpawn.spawn.y * H + (tries ? rand(-30, 30) : 0)));
                const underStatus = x + lw > statusRect.left - 10 && y < statusRect.bottom + 10;
                const clash = S.lines.some((o) => o.state === "live" && Math.abs(o.y - y) < lh);
                if (!underStatus && !clash) break;
                if (underStatus) y = Math.max(y, statusRect.bottom + 14);
            }
            // Speed from distance: it reaches the player in its travel time.
            const strikeX = z.left + (z.right - z.left) * STRIKE_AT;
            const travel = lineTravelMs(data, phase);
            // The weak line moves too (a little slower, to be read).
            const drift = Math.max(40, (strikeX - (x + lw)) / ((travel + (data.weak ? 900 : 0)) / 1000));
            const line = {
                data, el: node, phase, glyphs, total: glyphs.length, alive: glyphs.length, strokes: 0,
                born: S.gameTime, hold: lineHoldMs(data, phase), x, y, dx: 0, dy: 0, w: lw,
                drift, state: "live", resolve: null,
                style, words, spinWord, userSpawn,
                tilt: (Math.random() < 0.5 ? -1 : 1) * rand(8, 14),
                diveFrom: (Math.random() < 0.5 ? -1 : 1) * rand(60, 110),
                wavePhase: rand(0, Math.PI * 2),
            };
            line.done = new Promise((r) => { line.resolve = r; });
            node.style.left = `${x}px`;
            node.style.top = `${y}px`;
            S.lines.push(line);
            positionLine(line);
            sfx("highlight-truth-sword.wav", 0.25);
            return line;
        }
        // Motion styles: drift, tilt, spin-in, wave, dive, zoom, spinner, stagger.
        function positionLine(line) {
            const age = S.gameTime - line.born;
            if (line.userSpawn) {
                // User line spawn: its enter / hold values on top of the
                // travel (exits stay the game's strike / shatter).
                const v = line.userSpawn.valuesAt(age, Infinity);
                line.dx = line.drift * (age / 1000);
                line.dy = v.y * H;
                const tx = line.dx + v.x * W;
                const z = Math.min(0.85, v.z || 0) * 900;
                const depth = (z || v.rotY) ? ` perspective(900px) translateZ(${z.toFixed(1)}px) rotateY(${(v.rotY || 0).toFixed(2)}deg)` : "";
                line.el.style.transform = `translate(${tx.toFixed(1)}px,${line.dy.toFixed(1)}px)${depth} rotate(${v.rot.toFixed(2)}deg) scale(${Math.max(0, v.scale).toFixed(3)})`;
                line.el.style.filter = v.blur > 0.1 ? `blur(${v.blur.toFixed(1)}px)` : "";
                line.el.style.opacity = String(Math.max(0, Math.min(1, v.opacity)));
                return;
            }
            const e = easeOut(clamp01(age / 280));
            const t = age / 1000;
            line.dx = line.drift * t;
            let ty = 0, rot = 0, sc = 1.25 - 0.25 * e, blur = 0;
            switch (line.style) {
                case "tilt": rot = line.tilt * e; break;
                case "wave": ty = Math.sin(t * 3.6 + line.wavePhase) * 20; rot = Math.sin(t * 3.6 + line.wavePhase + 1) * 3; break;
                case "dive": ty = line.diveFrom * (1 - easeOut(clamp01(age / 1600))); rot = -line.diveFrom * 0.05 * (1 - clamp01(age / 1600)); break;
                case "zoom": {
                    const k = easeOut(clamp01(age / 650));
                    sc = 1 + 1.3 * (1 - k);
                    blur = 6 * (1 - k);
                    break;
                }
                default: break;
            }
            line.dy = ty;
            const tx = line.dx - 60 * (1 - e);
            line.el.style.transform = `translate(${tx.toFixed(1)}px,${ty.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
            line.el.style.filter = blur > 0.1 ? `blur(${blur.toFixed(1)}px)` : "";
            line.el.style.opacity = String(Math.min(1, e * 1.4));
            // Per-word motion.
            if (line.style === "spin-in" && age < 900) {
                const k = easeOut(clamp01(age / 750));
                for (const w of line.words) {
                    w.el.style.transform = k >= 1 ? "" : `translate(${(w.ox * (1 - k)).toFixed(1)}px,${(w.oy * (1 - k)).toFixed(1)}px) rotate(${(w.rot * (1 - k)).toFixed(1)}deg)`;
                }
            } else if (line.style === "stagger" && age < 2200) {
                line.words.forEach((w, i) => {
                    const k = clamp01((age - i * 110) / 180);
                    w.el.style.opacity = String(k);
                    w.el.style.transform = k >= 1 ? "" : `scale(${(1.6 - 0.6 * k).toFixed(3)})`;
                });
            }
            if (line.spinWord) line.spinWord.el.style.transform = `rotate(${((t * 150) % 360).toFixed(1)}deg)`;
        }
        function finishLine(line, how) {
            if (line.state === "dead") return;
            line.state = "dead";
            S.lines = S.lines.filter((l) => l !== line);
            line.resolve(how);
        }
        // Glyphs fly off the cut, away from the beam.
        function shatterGlyphs(line, idxs, seg) {
            const nx = -(seg[3] - seg[1]), ny = seg[2] - seg[0];
            const nl = Math.hypot(nx, ny) || 1;
            for (const i of idxs) {
                const g = line.glyphs[i];
                if (!g.alive) continue;
                g.alive = false;
                line.alive--;
                const r = g.el.getBoundingClientRect();
                const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
                const side = Math.sign((seg[2] - seg[0]) * (cy - seg[1]) - (seg[3] - seg[1]) * (cx - seg[0])) || 1;
                const d = rand(40, 120);
                g.el.animate([
                    { transform: "none", opacity: 1, filter: "brightness(2)" },
                    { transform: `translate(${(nx / nl) * side * d + rand(-30, 30)}px,${(ny / nl) * side * d + rand(-20, 40)}px) rotate(${rand(-200, 200)}deg) scale(.5)`, opacity: 0 },
                ], { duration: rand(380, 620), easing: "cubic-bezier(.2,.7,.4,1)", fill: "forwards" });
                if (Math.random() < 0.5) shard(cx, cy, nx / nl * side, ny / nl * side);
            }
        }
        function shard(x, y, ux, uy, tint = "#bfefff") {
            const f = el("div", "", root);
            f.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${rand(5, 11)}px;height:${rand(10, 20)}px;background:#fff;pointer-events:none;z-index:13;
                clip-path:polygon(50% 0,100% 100%,0 80%);box-shadow:0 0 6px ${tint};`;
            const d = rand(60, 160);
            f.animate([{ transform: "translate(0,0) rotate(0deg)", opacity: 1 },
                { transform: `translate(${ux * d + rand(-40, 40)}px,${uy * d + rand(-40, 40)}px) rotate(${rand(-300, 300)}deg)`, opacity: 0 }],
            { duration: rand(320, 520), easing: "ease-out", fill: "forwards" }).finished.then(() => f.remove()).catch(() => {});
        }
        // Everything left of a line shatters (broken, or swept away at Advance).
        function breakLine(line, seg) {
            if (line.state !== "live") return;
            const s = seg || [W, 0, 0, H];
            const rest = line.glyphs.map((g, i) => (g.alive ? i : -1)).filter((i) => i >= 0);
            const r = line.el.getBoundingClientRect();
            starburst((r.left + r.right) / 2, (r.top + r.bottom) / 2, 1.2);
            shatterGlyphs(line, rest, s);
            sfx("word-break.wav", 0.7);
            finishLine(line, "cut");
            setTimeout(() => line.el.remove(), 700);
        }
        // Not cut in time: the line strikes the protagonist.
        function strike(line) {
            line.state = "striking";
            const r = line.el.getBoundingClientRect();
            const z = zone();
            const toX = (z.left + z.right) / 2 - (r.left + r.width / 2), toY = H * 0.55 - (r.top + r.height / 2);
            line.el.animate([
                { translate: "0 0", opacity: 1 },
                { translate: `${toX}px ${toY}px`, opacity: 0, scale: ".35" },
            ], { duration: 220, easing: "ease-in", fill: "forwards" }).finished.catch(() => {}).then(() => {
                line.el.remove();
                takeDamage();
                pushBorder("strike");
                finishLine(line, "struck");
            });
        }
        // The trial's damage feedback: the white-noise hit, a red flash, the shake.
        function takeDamage() {
            S.hp = Math.max(0, S.hp - 1);
            renderHearts();
            sfx("assets/sfx/trial/damage-white-noise.wav", 0.9);
            const flash = $(".rs-damage-flash");
            flash.classList.remove("flash");
            requestAnimationFrame(() => {
                flash.classList.add("flash");
                setTimeout(() => flash.classList.remove("flash"), 200);
            });
            document.body.classList.remove("dangan-nsd-shaking");
            void document.body.offsetWidth;
            document.body.classList.add("dangan-nsd-shaking");
            setTimeout(() => document.body.classList.remove("dangan-nsd-shaking"), 1000);
            // Blue-white burst over the protagonist's side.
            const z = zone();
            const burst = el("div", "", root);
            const d = H * 0.9;
            burst.style.cssText = `position:absolute;left:${(z.left + z.right) / 2 - d / 2}px;top:${H * 0.5 - d / 2}px;width:${d}px;height:${d}px;
                border-radius:50%;pointer-events:none;z-index:12;mix-blend-mode:screen;
                background:radial-gradient(circle, #fff 0, rgba(190,235,255,.95) 18%, rgba(80,170,255,.6) 42%, rgba(40,90,255,0) 70%);`;
            burst.animate([{ transform: "scale(.2)", opacity: 1 }, { transform: "scale(1)", opacity: .9, offset: .4 }, { transform: "scale(1.15)", opacity: 0 }],
                { duration: 520, easing: "ease-out", fill: "forwards" }).finished.then(() => burst.remove()).catch(() => {});
            if (S.hp <= 0) lose();
        }

        // ── Slashing ────────────────────────────────────────────────────
        function drawBeam(seg, { color = "#e9fdff", glow = "#2ec8ff", width = 4, life = 280 } = {}) {
            const ln = document.createElementNS(NS, "line");
            ln.setAttribute("x1", seg[0]); ln.setAttribute("y1", seg[1]);
            ln.setAttribute("x2", seg[2]); ln.setAttribute("y2", seg[3]);
            ln.setAttribute("stroke", color);
            ln.setAttribute("stroke-width", width);
            ln.setAttribute("stroke-linecap", "round");
            ln.style.filter = `drop-shadow(0 0 4px ${glow}) drop-shadow(0 0 12px ${glow})`;
            fx.appendChild(ln);
            ln.animate([{ opacity: 1, strokeWidth: width * 1.8 }, { opacity: .9, strokeWidth: width, offset: .3 }, { opacity: 0, strokeWidth: 0.5 }],
                { duration: life, easing: "ease-out", fill: "forwards" }).finished.then(() => ln.remove()).catch(() => {});
        }
        function starburst(x, y, size = 1, tint = "#9fe8ff") {
            const n = el("div", "rs-starburst", root);
            const d = 150 * size;
            n.style.cssText = `left:${x - d / 2}px;top:${y - d / 2}px;width:${d}px;height:${d}px;--tint:${tint};`;
            n.animate([{ transform: "scale(.3) rotate(0deg)", opacity: 1 }, { transform: "scale(1.25) rotate(25deg)", opacity: 0 }], { duration: 340, fill: "forwards" })
                .finished.then(() => n.remove()).catch(() => {});
            for (let i = 0; i < 8; i++) { const a = rand(0, Math.PI * 2); shard(x, y, Math.cos(a), Math.sin(a), tint); }
        }
        function bonusLabel(x, y) {
            const b = el("div", "rs-bonus", root, "+0.2 sec.");
            b.style.left = `${x + 16}px`;
            b.style.top = `${y + 10}px`;
            b.animate([{ transform: "translateY(0)", opacity: 1 }, { opacity: 1, offset: .6 }, { transform: "translateY(-26px)", opacity: 0 }], { duration: 900, fill: "forwards" })
                .finished.then(() => b.remove()).catch(() => {});
        }
        function aliveRects(line, which = () => true) {
            return line.glyphs.map((g) => (g.alive && which(g) ? g.el.getBoundingClientRect() : null));
        }
        // A normal cut along the aim ray. Returns true if it touched anything.
        function cut(seg) {
            let phrases = 0, deflected = false;
            for (const line of [...S.lines]) {
                if (line.state !== "live") continue;
                if (line.data.weak) {
                    // Only a Truth Blade gets through the weak point's line.
                    if (aliveRects(line).some((r) => r && segmentHitsRect(seg[0], seg[1], seg[2], seg[3], r, 2))) {
                        deflected = true;
                        const r = line.el.getBoundingClientRect();
                        starburst((r.left + r.right) / 2, (r.top + r.bottom) / 2, 0.7, "#ffd36a");
                        sfx("sword-clash.wav", 0.8);
                    }
                    continue;
                }
                let killed = sliceGlyphs(aliveRects(line), seg, 3);
                if (!killed.length) continue;
                // A 2-slash line can't fall to its first cut.
                if (line.data.hits === 2 && line.strokes === 0 && killed.length > line.alive * 0.6) {
                    const rects = aliveRects(line);
                    killed = killed
                        .map((i) => ({ i, d: distToSeg(seg, (rects[i].left + rects[i].right) / 2, (rects[i].top + rects[i].bottom) / 2) }))
                        .sort((a, b) => a.d - b.d)
                        .slice(0, Math.max(1, Math.floor(line.alive * 0.6)))
                        .map((k) => k.i);
                }
                const rects = aliveRects(line);
                const hit = killed.filter((i) => rects[i]);
                const hx = hit.reduce((s, i) => s + (rects[i].left + rects[i].right) / 2, 0) / hit.length;
                const hy = hit.reduce((s, i) => s + (rects[i].top + rects[i].bottom) / 2, 0) / hit.length;
                phrases++;
                line.strokes++;
                shatterGlyphs(line, killed, seg);
                starburst(hx, hy, 0.9);
                sfx("sword-hit.wav", 0.8);
                S.timeMs += 200;
                bonusLabel(hx, hy);
                if (line.strokes >= line.data.hits && lineBroken(line.alive, line.total)) breakLine(line, seg);
            }
            if (phrases) pushBorder("cut", phrases - 1);
            else if (!deflected) { pushBorder("whiff"); sfx("sword-swing.wav", 0.5); }
            return phrases > 0 || deflected;
        }
        function slash() {
            const now = performance.now();
            if (S.state !== "play" || !S.anchor) return;
            if (now < (S.slashLockUntil || 0)) {
                // Locked after a misused Truth Blade.
                sfx("sword-swing.wav", 0.25, { key: "deny", maxMs: 120 });
                cursor.animate([{ translate: "0 0" }, { translate: "-4px 0" }, { translate: "4px 0" }, { translate: "0 0" }], { duration: 160, composite: "add" });
                return;
            }
            if (now - S.lastSlash < SLASH_COOLDOWN_MS) return;
            S.lastSlash = now;
            const seg = beamSegment(S.anchor, W, H);
            drawBeam(seg);
            swingKatana();
            cut(seg);
        }
        // The Truth Blade: the loaded blade is drawn and cuts along the ray.
        // The only thing that gets through the gold weak point.
        function truthSlash() {
            const now = performance.now();
            if (S.state !== "play" || now - S.lastTruth < TRUTH_COOLDOWN_MS || !S.anchor) return;
            S.lastTruth = now;
            S.lastSlash = now;
            const seg = beamSegment(S.anchor, W, H);
            const blade = $(".rs-blade");
            blade.classList.remove("rs-draw");
            void blade.offsetWidth;
            blade.classList.add("rs-draw");
            drawBeam(seg, { color: "#f4fff8", glow: "#4dffb0", width: 9, life: 420 });
            bladeSweep(seg);
            swingKatana();
            sfx("sword-swing.wav", 0.9);
            const weak = S.lines.find((l) => l.state === "live" && l.data.weak);
            if (weak) {
                const rects = aliveRects(weak, (g) => g.weak);
                if (rects.some((r) => r && segmentHitsRect(seg[0], seg[1], seg[2], seg[3], r, 4))) {
                    const hit = rects.filter((r) => r && segmentHitsRect(seg[0], seg[1], seg[2], seg[3], r, 4));
                    const cx = hit.reduce((s, r) => s + (r.left + r.right) / 2, 0) / hit.length;
                    const cy = hit.reduce((s, r) => s + (r.top + r.bottom) / 2, 0) / hit.length;
                    if (!isAnswer(blades[S.blade])) { wrongBlade(weak, cx, cy); return; }
                    win(weak, seg, cx, cy, vPointHit(seg, vMarker.point, 28));
                    return;
                }
            }
            // A Truth Blade doesn't cut ordinary words: it bounces off, and
            // your regular slashes are locked for a moment.
            let crossed = null;
            for (const l of S.lines) {
                if (l.state !== "live" || l.data.weak) continue;
                const r = aliveRects(l).find((rr) => rr && segmentHitsRect(seg[0], seg[1], seg[2], seg[3], rr, 2));
                if (r) { crossed = r; break; }
            }
            if (crossed) {
                starburst((crossed.left + crossed.right) / 2, (crossed.top + crossed.bottom) / 2, 0.8, "#cfe6ff");
                sfx("sword-clash.wav", 0.85);
                S.slashLockUntil = now + SLASH_LOCK_MS;
            } else {
                pushBorder("whiff");
            }
        }
        // Danganronpa-like rules, wrong blade: it bounces off the weak point.
        function wrongBlade(line, x, y) {
            if (typeof onWrongBlade === "function") { void wrongBladeScene(line, x, y); return; }
            void ensureBrushFont();
            starburst(x, y, 1.1, "#ffd36a");
            sfx("sword-clash.wav", 0.9);
            sfx("assets/monokuma/incorrect-answer.wav", 0.8);
            line.el.animate([{ translate: "0 0" }, { translate: "-12px 0" }, { translate: "9px 0" }, { translate: "-5px 0" }, { translate: "0 0" }], { duration: 300 });
            const n = el("div", "rs-not-it rs-brush", root, "That's not it!");
            n.style.left = `${x}px`;
            n.style.top = `${y}px`;
            setTimeout(() => n.remove(), 900);
            takeDamage();
        }
        // As in V3: the blade bounces off, the opponent answers back in the
        // talk box, you own the mistake as a heart goes, the comeback restarts.
        async function wrongBladeScene(line, x, y) {
            S.state = "scene";
            sceneConfused = true;
            setFocusing(false);
            hidePlayUi();
            vMarker.hide();
            starburst(x, y, 1.1, "#ffd36a");
            sfx("sword-clash.wav", 0.9);
            sfx("assets/monokuma/incorrect-answer.wav", 0.8);
            line.el.animate([{ translate: "0 0" }, { translate: "-12px 0" }, { translate: "9px 0" }, { translate: "-5px 0" }, { translate: "0 0" }], { duration: 300 });
            const words = line.data.rows.flat();
            try {
                await onWrongBlade({
                    opponentName,
                    statement: words.map((w) => w.text).join(" "),
                    weakText: words.filter((w) => w.weak).map((w) => w.text).join(" "),
                    bladeTitle: blades[S.blade]?.title || "",
                    onHurt: () => { takeDamage(); return S.hp > 0; },
                    focus: sceneFocus,
                });
            } catch (err) { console.warn("[Dangan][RS] wrong-blade scene failed:", err); }
            endSceneView();
            if (!playing()) return;
            // The comeback starts over from its first line.
            S.restartComeback = true;
            for (const l of [...S.lines]) { l.el.remove(); finishLine(l, "restart"); }
            S.state = "play";
            aimSvg.style.display = "";
        }
        // Scenes (silence, wrong blade): the split, tints, border and HUD go;
        // the camera takes your opponent, then you, with moving angles (2D:
        // one big sprite at a time), and the play view comes back after.
        let sceneView = false;
        let sceneConfused = false;       // wrong blade: your opponent looks confused
        const spriteSwaps = [];          // [img, previous src] to put back
        async function swapSprite(img, name, labels, isPlayer) {
            if (typeof getSpriteUrl !== "function") return;
            const pack = isPlayer && typeof getPromeSpritePack === "function" ? getPromeSpritePack() : null;
            for (const l of labels) {
                if (!l) continue;
                const url = await getSpriteUrl(pack || name, l).catch(() => null);
                if (url) { spriteSwaps.push([img, img.src]); img.src = url; return; }
            }
        }
        function thinkingLabels() {
            const want = String(typeof getThinkingSprite === "function" ? getThinkingSprite() || "" : "").trim().toLowerCase();
            return [want, "thinking", "curiosity", "neutral"];
        }
        async function sceneFocus(who, actorHint) {
            if (!sceneView) {
                sceneView = true;
                root.classList.add("rs-scene");
                if (court) { try { court.setPanels(null); } catch { /* ignore */ } }
            }
            root.dataset.scene = who;
            const target = who === "opponent" ? (oppActor || actorHint) : (plyActor || actorHint);
            // Expressions: confused opponent (wrong blade), thinking you.
            if (court) {
                if (who === "opponent" && sceneConfused) void c3api?.setExpression?.(opponentName, "confused");
                if (who === "player") void c3api?.setExpression?.(playerName, "thinking");
            } else {
                if (who === "opponent" && sceneConfused) await swapSprite(oppImg, opponentName, ["confusion", "confused", "surprise"], false);
                if (who === "player") await swapSprite(plyImg, playerName, thinkingLabels(), true);
            }
            if (court && target) {
                // Opponent: a quick swoop onto them; you: a hard cut back.
                if (!courtSceneCut?.(target, { hard: who === "player" })) { try { court.cut(target, { drift: true }); } catch { /* ignore */ } }
            } else {
                const img = who === "opponent" ? oppImg : plyImg;
                img.animate([{ transform: "translateX(-50%) scale(1.12) rotate(-2deg)" }, { transform: "translateX(-50%) scale(1.02) rotate(.6deg)" }],
                    { duration: 2600, easing: "ease-out", fill: "forwards" });
            }
            await sleep(280);
        }
        function endSceneView() {
            if (!sceneView) return;
            sceneView = false;
            sceneConfused = false;
            while (spriteSwaps.length) { const [img, src] = spriteSwaps.pop(); img.src = src; }
            try { c3api?.restoreExpressions?.(); } catch { /* ignore */ }
            root.classList.remove("rs-scene");
            delete root.dataset.scene;
            for (const img of [oppImg, plyImg]) img.getAnimations().forEach((a) => a.cancel());
            if (court) {
                try {
                    court.setPanels(panelSpec(S.borderShown, S.phase === 2));
                    if (oppActor) court.panelCut(0, oppActor);
                    if (plyActor) court.panelCut(1, plyActor);
                } catch { /* ignore */ }
            }
        }

        // The weak point reached you uncut: your opponent needles your silence,
        // your character thinks it over (a heart goes), and the showdown goes
        // back to its first stage.
        async function weakArrived(line) {
            if (S.state !== "play" || line.state !== "live") return;
            S.state = "scene";
            line.state = "striking";
            setFocusing(false);
            hidePlayUi();
            vMarker.hide();
            const words = line.data.rows.flat();
            const r = line.el.getBoundingClientRect();
            const z = zone();
            line.el.animate([{ translate: "0 0", opacity: 1 }, { translate: `${(z.left + z.right) / 2 - (r.left + r.width / 2)}px ${H * 0.55 - (r.top + r.height / 2)}px`, opacity: 0, scale: ".4" }],
                { duration: 260, easing: "ease-in", fill: "forwards" });
            try {
                const scene = { opponentName, statement: words.map((w) => w.text).join(" "), weakText: words.filter((w) => w.weak).map((w) => w.text).join(" "),
                    onHurt: () => { takeDamage(); return S.hp > 0; }, focus: sceneFocus };
                if (typeof onSilence === "function") await onSilence(scene);
                else scene.onHurt();
            } catch (err) { console.warn("[Dangan][RS] silence scene failed:", err); }
            endSceneView();
            if (!playing()) return;
            S.backToStart = true;
            for (const l of [...S.lines]) { l.el.remove(); finishLine(l, "restart"); }
            line.el.remove();
            finishLine(line, "silence");
        }
        // The wide sweep of a drawn Truth Blade along the ray.
        function bladeSweep(seg) {
            const ang = Math.atan2(seg[3] - seg[1], seg[2] - seg[0]);
            const len = Math.hypot(seg[2] - seg[0], seg[3] - seg[1]);
            const n = el("div", "rs-sweep", root);
            n.style.cssText = `left:${seg[0]}px;top:${seg[1]}px;width:${len}px;transform:rotate(${ang}rad);`;
            n.animate([{ clipPath: "inset(0 100% 0 0)", opacity: 1 }, { clipPath: "inset(0 0 0 0)", opacity: 1, offset: .45 }, { clipPath: "inset(0 0 0 100%)", opacity: .2 }],
                { duration: 380, easing: "cubic-bezier(.3,.7,.2,1)", fill: "forwards" }).finished.then(() => n.remove()).catch(() => {});
        }
        function swingKatana() {
            const k = cursor.querySelector(".rs-katana");
            k.animate([{ scale: "1" }, { scale: "1.35" }, { scale: "1" }], { duration: 160 });
        }

        // ── Aim ─────────────────────────────────────────────────────────
        function updateAim() {
            const a = bladeAnchor(zone(), S.mouse.x, S.mouse.y);
            S.anchor = a;
            cursor.style.transform = `translate(${a.x.toFixed(1)}px,${a.y.toFixed(1)}px)`;
            cursor.querySelector(".rs-katana").style.rotate = `${Math.atan2(a.dirY, a.dirX)}rad`;
            const seg = beamSegment(a, W, H);
            ray.setAttribute("x1", a.x.toFixed(1)); ray.setAttribute("y1", a.y.toFixed(1));
            ray.setAttribute("x2", seg[2].toFixed(1)); ray.setAttribute("y2", seg[3].toFixed(1));
        }

        // ── Input ───────────────────────────────────────────────────────
        function onMove(e) {
            S.mouse.x = e.clientX;
            S.mouse.y = e.clientY;
        }
        function onDown(e) {
            if (S.state !== "play") return;
            S.mouse.x = e.clientX;
            S.mouse.y = e.clientY;
            updateAim();
            if (e.button === 0) slash();
            else if (e.button === 2) truthSlash();
        }
        function cycleBlade(d) {
            S.blade = (S.blade + d + blades.length) % blades.length;
            renderBlade();
            sfx("highlight-truth-sword.wav", 0.6);
            S.listUntil = performance.now() + 1200;
        }
        function onKeyDown(e) {
            if (S.state === "advance") return; // typing
            if (S.state !== "play") return;
            if (e.key === "Shift" && !S.focusing && S.focus > 0.05) setFocusing(true);
            else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                cycleBlade(e.key === "ArrowUp" ? -1 : 1);
            } else if ((e.key === "e" || e.key === "E") && !e.repeat) {
                e.preventDefault();
                updateAim();
                truthSlash();
            }
        }
        function onKeyUp(e) {
            if (e.key === "Shift") setFocusing(false);
        }
        function onResize() { W = window.innerWidth; H = window.innerHeight; }
        const blockMenu = (e) => e.preventDefault();
        root.addEventListener("pointermove", onMove);
        root.addEventListener("pointerdown", onDown);
        root.addEventListener("contextmenu", blockMenu);
        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("keyup", onKeyUp, true);
        window.addEventListener("resize", onResize);

        // ── Main loop ───────────────────────────────────────────────────
        let raf = 0, last = performance.now();
        function frame(now) {
            raf = requestAnimationFrame(frame);
            const raw = Math.min(100, now - last);
            last = now;
            const dt = raw * timeScale();
            stepBorder(raw);
            if (S.state === "play" || S.state === "advance") {
                S.gameTime += dt;
                if (S.clockRunning && S.state === "play") {
                    S.timeMs -= dt;
                    renderTimer();
                    if (S.timeMs <= 0) { S.timeMs = 0; renderTimer(); lose(); }
                }
            }
            // Concentration gauge.
            if (S.focusing) {
                S.focus = Math.max(0, S.focus - raw / FOCUS_DRAIN_MS);
                if (S.focus <= 0) setFocusing(false);
            } else {
                S.focus = Math.min(1, S.focus + raw / FOCUS_RECHARGE_MS);
            }
            renderFocusGauge();
            const listOpen = S.state === "play" && (S.focusing || now < S.listUntil);
            root.classList.toggle("rs-list-open", listOpen);
            card.hidden = !(S.state === "loadout" || listOpen);
            for (let i = S.waiters.length - 1; i >= 0; i--) {
                if (S.gameTime >= S.waiters[i].at) { S.waiters[i].r(); S.waiters.splice(i, 1); }
            }
            const lockLeft = Math.max(0, (S.slashLockUntil || 0) - now);
            cursor.classList.toggle("rs-locked", lockLeft > 0);
            if (lockLeft > 0) cursor.style.setProperty("--lock", (lockLeft / SLASH_LOCK_MS).toFixed(3));
            if (S.state === "play") {
                updateAim();
                const zl = S.borderShown * W;
                for (const line of [...S.lines]) {
                    if (line.state !== "live") continue;
                    positionLine(line);

                    const strikeX = zl + (W - zl) * STRIKE_AT;
                    const reached = line.x + line.dx + line.w >= strikeX;
                    if (line.data.weak) { if (reached) weakArrived(line); continue; }
                    if (S.gameTime - line.born >= line.hold || reached) strike(line);
                }
                // The V-Point (only while Concentrating, as in the NSD) follows
                // the first live gold glyph.
                const weak = S.lines.find((l) => l.state === "live" && l.data.weak);
                const g = weak?.glyphs.find((x) => x.weak && x.alive);
                if (g && S.focusing && S.gameTime - weak.born > 450) {
                    const r = g.el.getBoundingClientRect();
                    const px = r.left + r.width * 0.5, py = (r.top + r.bottom) / 2;
                    if (!vMarker.visible) vMarker.show(px, py);
                    else vMarker.move(px, py);
                } else if (vMarker.visible) vMarker.hide();
            }
        }
        raf = requestAnimationFrame(frame);

        // ── Endings ─────────────────────────────────────────────────────
        let endSession = null;
        function stopEverything({ keepBgm = false } = {}) {
            cancelAnimationFrame(raf);
            if (!keepBgm) stopBgm();
            setFocusing(false);
            slowmo = null;
            vMarker.hide();
            root.removeEventListener("pointermove", onMove);
            root.removeEventListener("pointerdown", onDown);
            root.removeEventListener("contextmenu", blockMenu);
            window.removeEventListener("keydown", onKeyDown, true);
            window.removeEventListener("keyup", onKeyUp, true);
            window.removeEventListener("resize", onResize);
            for (const w of S.waiters) w.r();
            S.waiters = [];
            for (const l of [...S.lines]) finishLine(l, "end");
        }
        function teardown() {
            try { court?.setPanels(null); } catch { /* ignore */ }
            vMarker.destroy();
            root.remove();
            document.body.classList.remove("dangan-minigame-active", "dangan-rs-active", "dangan-nsd-concentrating", "dangan-nsd-shaking");
            for (const [n, st] of hidden) {
                n.style.opacity = st.opacity;
                n.style.pointerEvents = st.pe;
                n.style.display = st.display;
            }
            if (vnWrapper) vnWrapper.style.visibility = "";
            active = false;
        }
        function settle(outcome) {
            if (S.outcome !== undefined) return false;
            S.outcome = outcome;
            endSession?.();
            return true;
        }
        function hidePlayUi() {
            root.classList.remove("rs-list-open");
            card.hidden = true;
            aimSvg.style.display = "none";
        }
        async function lose() {
            if (!settle(false)) return;
            S.state = "lose";
            stopEverything();
            hidePlayUi();
            deductMonocoins?.(8, "rebuttal showdown failed");
            sfx("assets/monokuma/incorrect-answer.wav", 0.9);
            el("div", "rs-result", root, `<span class="rs-brush">Rebuttal Failed</span>`);
            await sleep(1500);
            root.classList.remove("rs-on");
            await sleep(260);
            teardown();
            resolveRun(false);
        }
        async function abort() {
            if (!settle(null)) return;
            S.state = "done";
            stopEverything();
            root.classList.remove("rs-on");
            await sleep(200);
            teardown();
            resolveRun(null);
        }
        async function win(line, seg, cx, cy, isV) {
            if (!settle(true)) return;
            S.state = "win";
            stopEverything({ keepBgm: true });   // the OST plays on under Counter → Break
            hidePlayUi();
            const blade = blades[S.blade];
            const weakText = line.data.rows.flat().filter((w) => w.weak).map((w) => w.text).join(" ");
            // Hit-stop and the Truth Blade's slashing arc.
            const flash = el("div", "", root);
            flash.style.cssText = "position:absolute;inset:0;background:#fff;pointer-events:none;z-index:35;";
            flash.animate([{ opacity: .9 }, { opacity: 0 }], { duration: 180, fill: "forwards" });
            sfx("sword-hit.wav", 1);
            const arc = document.createElementNS(NS, "path");
            const r = Math.min(W, H) * 0.3;
            arc.setAttribute("d", `M ${cx - r} ${cy + r * 0.2} A ${r} ${r * 0.7} 0 0 1 ${cx + r} ${cy - r * 0.1}`);
            arc.setAttribute("fill", "none");
            arc.setAttribute("stroke", "#c8ffe0");
            arc.setAttribute("stroke-width", "10");
            arc.setAttribute("stroke-linecap", "round");
            arc.style.filter = "drop-shadow(0 0 8px #3dff9a) drop-shadow(0 0 22px #00d870)";
            fx.appendChild(arc);
            const al = arc.getTotalLength?.() || r * 3;
            arc.style.strokeDasharray = `${al}`;
            arc.animate([{ strokeDashoffset: al, opacity: 1 }, { strokeDashoffset: 0, opacity: 1, offset: .5 }, { strokeDashoffset: 0, opacity: 0 }],
                { duration: 700, easing: "ease-out", fill: "forwards" });
            // The V cross-slash only on a V-Point hit.
            if (isV) {
                await ensureBrushFont();
                const vp = vMarker.point || { x: cx, y: cy };
                const stamp = el("div", "", root);
                stamp.style.cssText = `position:absolute;left:${vp.x}px;top:${vp.y}px;transform:translate(-50%,-50%);pointer-events:none;z-index:36;`;
                stamp.innerHTML = `<div style="position:relative;font-family:DanganNsdBrush,'Spell of Asia',cursive;font-size:min(26vw,38vh);line-height:1;color:#ff2340;
                    text-shadow:0 0 20px rgba(255,30,60,.9),4px 4px 0 rgba(30,0,10,.8);">V</div>
                    <div style="position:absolute;left:-40%;right:-40%;top:52%;height:.9vh;min-height:6px;background:linear-gradient(90deg,transparent,#9dffc8,#3dff9a,#9dffc8,transparent);
                    transform:rotate(-28deg);box-shadow:0 0 16px #3dff9a;"></div>`;
                stamp.animate([{ transform: "translate(-50%,-50%) scale(2.2)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(1)", opacity: 1, offset: .3 },
                    { transform: "translate(-50%,-50%) scale(1.04)", opacity: 1, offset: .8 }, { transform: "translate(-50%,-50%) scale(1.1)", opacity: 0 }],
                { duration: 1100, easing: "ease-out", fill: "forwards" });
                try { onVPoint?.(); } catch (err) { console.warn("[Dangan][RS] onVPoint failed:", err); }
            }
            vMarker.hide();
            // The gold words shatter into fragments.
            const gold = line.glyphs.map((g, i) => (g.weak && g.alive ? i : -1)).filter((i) => i >= 0);
            for (const i of gold) {
                const rr = line.glyphs[i].el.getBoundingClientRect();
                for (let k = 0; k < 2; k++) {
                    const f = el("div", "", root);
                    f.style.cssText = `position:absolute;left:${rand(rr.left, rr.right)}px;top:${rand(rr.top, rr.bottom)}px;width:${rand(8, 18)}px;height:${rand(8, 18)}px;
                        background:linear-gradient(#ffe066,#ff9a1a);clip-path:polygon(50% 0,100% 70%,10% 100%);pointer-events:none;z-index:34;`;
                    const a = rand(0, Math.PI * 2), d = rand(60, 200);
                    f.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) rotate(${rand(-360, 360)}deg)`, opacity: 0 }],
                        { duration: rand(500, 900), easing: "ease-out", fill: "forwards" });
                }
            }
            shatterGlyphs(line, line.glyphs.map((g, i) => (g.alive ? i : -1)).filter((i) => i >= 0), seg);
            await sleep(isV ? 1100 : 750);
            hud.style.opacity = "0";
            cursor.style.display = "none";
            try {
                if (typeof playRefute === "function") await playRefute({ impactX: cx, impactY: cy, tint: "green", vStamp: !!isV });
            } catch (err) { console.warn("[Dangan][RS] refute sequence failed:", err); }
            if (bgm) { fadeStop(bgm, 700); bgm = null; }
            awardMonocoins?.(8, "rebuttal showdown clear");
            teardown();
            resolveRun(true);
            try { onWin?.({ blade: { id: blade.id, title: blade.title, description: blade.description }, weakText, opponentName, vPoint: !!isV, confirmed: !!answer, reason: answer?.reason || "" }); }
            catch (err) { console.warn("[Dangan][RS] onWin failed:", err); }
        }
        endSession = beginMinigame({ abort: () => abort(), label: "Rebuttal Showdown" });

        // ── Sequence ────────────────────────────────────────────────────
        const playing = () => S.outcome === undefined;
        requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add("rs-on")));
        void (async () => {
            try {
                if (!skipIntro) {
                    await intro();
                    if (!playing()) return;
                    await loadout();
                    if (!playing()) return;
                } else {
                    setTimeout(startBgm, 200);
                    void ensureBrushFont();
                    renderBlade();
                }
                hud.style.opacity = "1";
                hud.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
                cursor.style.display = "";
                aimSvg.style.display = "";
                S.state = "play";
                S.clockRunning = true;
                renderTimer();
                S.phase = startPhase;
                for (;;) {
                    if (S.phase === 1) {
                        await runAttack();
                        if (!playing()) return;
                        await advance();
                        if (!playing()) return;
                    }
                    S.phase = 2;
                    S.state = "play";
                    S.backToStart = false;
                    // The comeback loops until its weak point is cut, or reaches
                    // you uncut (then it's back to the first stage).
                    for (;;) {
                        await runComeback();
                        if (!playing()) return;
                        if (S.backToStart) break;
                        await waitGame(700);
                    }
                    // Back to the first stage.
                    S.phase = 1;
                    S.border = ADV_START[0];
                    S.state = "play";
                    cursor.style.display = "";
                    aimSvg.style.display = "";
                    await waitGame(600);
                }
            } catch (err) {
                console.error("[Dangan][RS] showdown failed:", err);
                abort();
            }
        })();
        return done;

        // ── Beats ───────────────────────────────────────────────────────
        // Phase 1: lines keep coming until the border is pushed all the way.
        async function runAttack() {
            const lines = scenario.phase1;
            for (let i = 0; playing() && !advanceReady(S.border); i++) {
                renderDots(lines.length, i % lines.length);
                const line = spawnLine(lines[i % lines.length], 1);
                await line.done;
                if (!playing() || advanceReady(S.border)) return;
                await waitGame(lineGapMs(1));
            }
        }
        // Phase 2: the comeback, ending on the weak line.
        async function runComeback() {
            const lines = scenario.phase2;
            S.restartComeback = false;
            for (let i = 0; i < lines.length; i++) {
                if (!playing()) return;
                renderDots(lines.length, i);
                const line = spawnLine(lines[i], 2);
                await line.done;
                if (!playing() || S.restartComeback || S.backToStart) return;
                await waitGame(lineGapMs(2));
            }
        }

        async function intro() {
            sfx("rebuttal-showdown-intro-noise.wav", 0.8);
            setTimeout(startBgm, 2500);
            await ensureBrushFont();
            // Medallions slide into the corners.
            const red = el("div", "rs-medal-corner", root, medallion("red"));
            red.style.cssText += "left:-12vh;top:-10vh;";
            const blue = el("div", "rs-medal-corner", root, medallion("blue"));
            blue.style.cssText += "right:-12vh;bottom:-14vh;";
            red.animate([{ transform: "translate(-30vh,-20vh) rotate(-60deg)" }, { transform: "none" }], { duration: 500, easing: "cubic-bezier(.2,.8,.3,1)" });
            blue.animate([{ transform: "translate(30vh,20vh) rotate(60deg)" }, { transform: "none" }], { duration: 500, easing: "cubic-bezier(.2,.8,.3,1)" });
            const title = el("div", "rs-title rs-brush", root,
                `<span class="a">Rebuttal</span><span class="b">Showdown</span><span class="c">-Truth Blade-</span>`);
            const parts = [...title.children];
            parts.forEach((p, i) => p.animate([{ clipPath: "inset(-20% 100% -20% -5%)", opacity: .6 }, { clipPath: "inset(-20% -5% -20% -5%)", opacity: 1 }],
                { duration: 320, delay: 150 + i * 260, easing: "cubic-bezier(.4,.1,.2,1)", fill: "backwards" }));
            await sleep(1500);
            if (!playing()) return;
            // A blade of light cuts across; the title breaks apart.
            drawBeam([W * 0.15, H * 0.72, W * 0.85, H * 0.26], { color: "#ffffff", glow: "#7ad8ff", width: 5, life: 500 });
            sfx("sword-swing.wav", 0.8);
            for (const s of [1, -1]) {
                const piece = title.cloneNode(true);
                piece.style.clipPath = s > 0 ? "polygon(0 0,100% 0,100% 30%,0 75%)" : "polygon(0 75%,100% 30%,100% 100%,0 100%)";
                root.appendChild(piece);
                piece.animate([{ translate: "0 0", opacity: 1 }, { translate: `${s * 40}px ${-s * 30}px`, opacity: 0 }], { duration: 500, easing: "ease-out", fill: "forwards" })
                    .finished.then(() => piece.remove()).catch(() => {});
            }
            title.remove();
            await sleep(300);
            if (!playing()) return;
            // START! with sakura petals.
            const start = el("div", "rs-title rs-brush", root, `<span class="a" style="color:#9ff0ff">START!</span>`);
            start.animate([{ transform: "translate(-50%,-50%) scale(1.4) rotate(-4deg)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(1) rotate(-4deg)", opacity: 1 }],
                { duration: 260, easing: "ease-out" });
            for (let i = 0; i < 18; i++) {
                const p = el("div", "rs-petal", root);
                p.style.left = `${rand(0, 100)}%`;
                p.style.top = `${rand(-10, 60)}%`;
                p.animate([{ transform: `translate(0,0) rotate(${rand(0, 180)}deg)`, opacity: 0 }, { opacity: .95, offset: .2 },
                    { transform: `translate(${rand(-120, 60)}px,${rand(150, 320)}px) rotate(${rand(200, 540)}deg)`, opacity: 0 }],
                { duration: rand(1200, 1800), easing: "ease-in", fill: "forwards" }).finished.then(() => p.remove()).catch(() => {});
            }
            await sleep(900);
            start.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" });
            red.animate([{ opacity: .9 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
            blue.animate([{ opacity: .9 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
            // Coloured light streaks slash across both halves.
            const cols = ["#ff8a1a", "#ff2fd0", "#5ff0ff", "#3a6bff", "#ffd400", "#c03cff"];
            for (let i = 0; i < 9; i++) {
                const a = [rand(-0.1, 1.1) * W, rand(-0.1, 1.1) * H];
                const ang = rand(0, Math.PI);
                const L = Math.hypot(W, H) * 0.6;
                setTimeout(() => drawBeam([a[0] - Math.cos(ang) * L, a[1] - Math.sin(ang) * L, a[0] + Math.cos(ang) * L, a[1] + Math.sin(ang) * L],
                    { color: cols[i % cols.length], glow: cols[i % cols.length], width: rand(3, 7), life: 420 }), i * 70);
            }
            await sleep(900);
            start.remove(); red.remove(); blue.remove();
        }

        async function loadout() {
            S.state = "loadout";
            const box = el("div", "rs-loadout", root, `<div class="rs-medal-big">${medallion("blue")}</div><div class="rs-swords"></div>`);
            const swords = box.querySelector(".rs-swords");
            box.querySelector(".rs-medal-big").animate([{ transform: "translate(-40vh,30vh) rotate(-120deg) scale(.5)" }, { transform: "none" }],
                { duration: 450, easing: "cubic-bezier(.2,.8,.3,1)" });
            const render = () => {
                swords.innerHTML = blades.map((b, i) => swordTag(b.title, i === S.blade ? "sel" : "")).join("");
                [...swords.children].forEach((n, i) => { n.style.cursor = "pointer"; n.dataset.i = String(i); });
                renderCard();
            };
            render();
            [...swords.children].forEach((n, i) => n.animate([{ transform: "translateX(-40vw)", opacity: 0 }, { transform: "none", opacity: 1 }],
                { duration: 260, delay: 250 + i * 120, easing: "ease-out", fill: "backwards" }));
            let chosen;
            const picked = new Promise((r) => { chosen = r; });
            const onKey = (e) => {
                if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                    e.preventDefault();
                    S.blade = (S.blade + (e.key === "ArrowUp" ? -1 : 1) + blades.length) % blades.length;
                    sfx("highlight-truth-sword.wav", 0.6);
                    render();
                } else if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    chosen();
                }
            };
            const onClick = (e) => {
                const n = e.target.closest?.(".rs-sword");
                if (!n || !swords.contains(n)) return;
                S.blade = Number(n.dataset.i) || 0;
                render();
                chosen();
            };
            window.addEventListener("keydown", onKey, true);
            root.addEventListener("click", onClick);
            await Promise.race([picked, sleep(6000), done]);
            window.removeEventListener("keydown", onKey, true);
            root.removeEventListener("click", onClick);
            sfx("highlight-truth-sword.wav", 0.8);
            box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" }).finished.then(() => box.remove()).catch(() => {});
            card.hidden = true;
            renderBlade();
            await sleep(220);
        }

        async function advance() {
            S.state = "advance";
            setFocusing(false);
            hidePlayUi();
            for (const l of [...S.lines]) { l.el.remove(); finishLine(l, "end"); }
            await ensureBrushFont();
            // The cyan "Advance!" streak.
            const banner = el("div", "rs-banner", root, `<span class="rs-brush">Advance!</span>`);
            banner.animate([{ transform: "scaleX(0)", opacity: 0 }, { transform: "scaleX(1)", opacity: 1, offset: .25 }, { transform: "scaleX(1)", opacity: 1, offset: .8 },
                { transform: "scaleX(1.1)", opacity: 0 }], { duration: 1300, easing: "ease-out", fill: "forwards" });
            sfx("highlight-truth-sword.wav", 0.9);
            await sleep(1300);
            banner.remove();
            if (!playing()) return;
            // The protagonist takes the screen.
            hud.style.opacity = "0";
            cursor.style.display = "none";
            S.border = S.borderShown = 0;
            root.style.setProperty("--rs-split", "0%");
            leftHalf.style.opacity = "0";
            $(".rs-border").style.opacity = "0";
            if (court && plyActor) {
                try { court.setPanels({ lines: { slash1: [0, 0, 0, 1] }, panels: [{ focus: [0.2, 0.45], scale: 1.3 }, { focus: [0.62, 0.5], scale: 1.25 }], border: 0 });
                    court.panelCut(1, plyActor); if (oppActor) court.panelCut(0, oppActor); } catch { /* ignore */ }
            } else {
                plyImg.style.left = "62%";
                plyImg.style.height = `${heightVh(playerName, 135)}vh`;
                plyImg.style.bottom = "-40vh";
            }
            const strip = el("div", "rs-advantage", root, `<div>${Array(14).fill("ADVANTAGE!!").join("  ")}</div>`);
            strip.firstChild.animate([{ transform: "translateX(-50%) rotate(180deg) translateY(0)" }, { transform: "translateX(-50%) rotate(180deg) translateY(-40%)" }],
                { duration: 6000, iterations: Infinity });
            // Your counter-argument (typed once; replayed when you come back here).
            let text = S.counterText;
            if (text == null) {
                const box = el("div", "rs-counter-box", root, `<label>YOUR COUNTER-ARGUMENT</label>
                    <textarea maxlength="400" placeholder="Turn their words against them..."></textarea>
                    <div class="hint">Enter to strike back · Shift+Enter for a new line</div>`);
                const ta = box.querySelector("textarea");
                setTimeout(() => ta.focus(), 50);
                text = await new Promise((r) => {
                    ta.addEventListener("keydown", (e) => {
                        e.stopPropagation();
                        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); r(ta.value); }
                    });
                    done.then(() => r(""));
                });
                box.remove();
                if (!playing()) return;
                S.counterText = text;
            }
            const lines = splitCounterText(text || "That's not true!");
            for (let i = 0; i < lines.length; i++) {
                if (!playing()) return;
                await greenLine(lines[i], i);
            }
            strip.remove();
            // Back to the split for the comeback, the opponent's ground regained.
            S.border = S.borderShown = ADV_START[1];
            root.style.setProperty("--rs-split", `${S.border * 100}%`);
            leftHalf.style.opacity = "";
            $(".rs-border").style.opacity = "";
            if (court) {
                try { court.setPanels(panelSpec(S.border, true));
                    if (oppActor) court.panelCut(0, oppActor); if (plyActor) court.panelCut(1, plyActor); } catch { /* ignore */ }
            } else {
                plyImg.style.left = "";
                plyImg.style.height = `${heightVh(playerName, 108)}vh`;
                plyImg.style.bottom = "";
            }
            hud.style.opacity = "1";
            cursor.style.display = "";
            aimSvg.style.display = "";
        }

        // One line of the protagonist's rebuttal, word by word, in green.
        async function greenLine(text, i) {
            const node = el("div", "rs-green-line", root);
            node.style.left = `${i % 2 ? 30 : 24}vw`;
            node.style.top = `${[30, 48, 40][i % 3]}vh`;
            const words = layoutRows(text).flat();
            const spans = words.map((w) => {
                const s = el("span", `t${w.tier}`, node);
                s.textContent = w.text;
                s.style.opacity = "0";
                return s;
            });
            for (const s of spans) {
                if (!playing()) return;
                s.animate([{ opacity: 0, transform: "translateY(10px) scale(1.2)" }, { opacity: 1, transform: "none" }], { duration: 160, fill: "forwards" });
                await sleep(70);
            }
            await sleep(1300 + words.length * 60);
            node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" });
            await sleep(220);
            node.remove();
        }
    }

    return { run, showSplitPreview };
}

