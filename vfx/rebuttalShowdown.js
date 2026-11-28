// vfx/rebuttalShowdown.js
//
// Rebuttal Showdown, rebuilt after DRV3 (reference: "All Rebuttal Showdowns").
//
//   Title → START → Truth Blade loadout → phase 1 (the opponent's attack:
//   slash every line before it strikes you) → Advance! (you type your
//   counter-argument; it plays back as green text) → phase 2 (the comeback,
//   faster, some lines need two slashes, then the weak point in gold) →
//   cut the gold words → V cross-slash → Counter → Break.
//
// Any Truth Blade can cut the weak point; the caller then hands off to the
// trial's explanation step, where the player says why it refutes the claim.
//
// Layout: the opponent on the left (warm), the protagonist on the right
// (cool), a gold border between them. With the 3D courtroom on, the halves
// are two live camera views (courtroom3d.setPanels with two panels);
// otherwise they're 2D sprites. Pure logic lives in rebuttalShowdownCore.js.
//
// createRebuttalShowdownController(deps).run(opts) resolves true (won),
// false (lost) or null (aborted with Escape).

import { promptMinigameTutorial } from "../core/onboarding/minigameGuides.js";
import { beginMinigame } from "../core/skip/skipRegistry.js";
import { ensureBrushFont } from "./nsdRefute.js";
import {
    normalizeScenario, BUILTIN_SCENARIO, slashHits, flickSegment, lineHoldMs, lineGapMs, splitCounterText, layoutRows,
} from "./rebuttalShowdownCore.js";

const ROOT_ID = "dangan-rs";
const HEARTS = 5;
const DEFAULT_TIME_MS = 180000;
const FOCUS_SLOW = 0.35;
const FOCUS_DRAIN_MS = 4000;
const FOCUS_RECHARGE_MS = 8000;
const SPLIT = 0.42;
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
    } = deps;
    const base = String(extensionFolderPath || "").replace(/\\/g, "/");
    let active = false;

    function sfx(name, volume = 0.9) {
        try {
            const a = new Audio(name.includes("/") ? `${base}/${name}` : `${base}/assets/sfx/rebuttal/${name}`);
            a.volume = volume;
            a.play().catch(() => {});
            return a;
        } catch { return null; }
    }

    async function run(opts = {}) {
        if (active) return null;
        await promptMinigameTutorial("rebuttalShowdown");
        active = true;

        const opponentName = String(opts.opponentName || "").trim();
        const playerName = String(opts.playerName || "").trim();
        const scenario = normalizeScenario(opts.scenario || (opts.phaseOneLines ? { phaseOneLines: opts.phaseOneLines } : null), { opponent: opponentName })
            || normalizeScenario(BUILTIN_SCENARIO, { opponent: opponentName });
        const blades = (() => {
            const list = (typeof getTruthBullets === "function" ? getTruthBullets() || [] : [])
                .map((b, i) => ({ id: b.id ?? i, title: String(b.title || "").trim(), description: String(b.description || ""), image: b.image || null }))
                .filter((b) => b.title);
            const out = list.length ? list : [
                { id: "s1", title: "Monokuma File", description: "The victim's autopsy report." },
                { id: "s2", title: "Witness Account", description: "What was seen that night." },
                { id: "s3", title: "Crime Scene Photo", description: "A photo of the scene." },
            ];
            return opts.maxBullets ? out.slice(0, opts.maxBullets) : out;
        })();

        // ── State ───────────────────────────────────────────────────────
        let W = window.innerWidth, H = window.innerHeight;
        const S = {
            state: "intro",           // intro | loadout | play | advance | win | lose | done
            blade: 0,
            hearts: HEARTS,
            timeMs: Number(opts.initialTimeMs) > 0 ? Number(opts.initialTimeMs) : DEFAULT_TIME_MS,
            gameTime: 0,
            focus: 1,
            focusing: false,
            clockRunning: false,
            lines: [],
            waiters: [],
            slotIdx: 0,
            mouse: { x: W * 0.7, y: H * 0.5, vx: 0, vy: 0, t: 0 },
            outcome: undefined,
            listUntil: 0,
        };
        let resolveRun;
        const done = new Promise((r) => { resolveRun = r; });

        // ── DOM ─────────────────────────────────────────────────────────
        const root = el("div", "", document.body);
        root.id = ROOT_ID;
        root.style.setProperty("--rs-split", `${SPLIT * 100}%`);
        root.innerHTML = `
            <div class="rs-half rs-left"></div>
            <div class="rs-half rs-right"></div>
            <div class="rs-border"></div>
            <div class="rs-focus-text"></div>
            <div class="rs-focus"></div>
            <div class="rs-layer rs-lines"></div>
            <svg class="rs-svg rs-fx"></svg>
            <div class="rs-hud">
                <div class="rs-name"><span class="rs-name-text"></span><div class="rs-dots"></div></div>
                <div class="rs-status"><div class="rs-status-label">Status</div><div class="rs-hearts"></div><div class="rs-stars"><div class="rs-stars-fill"></div></div></div>
                <div class="rs-timer">00:00:000</div>
                <div class="rs-blade">${medallion("blue")}<div class="rs-blade-tag"></div></div>
            </div>
            <div class="rs-bladelist"></div>
            <div class="rs-card" hidden></div>
            <div class="rs-cursor">${medallion("blue")}<div class="rs-katana"></div></div>`;
        const $ = (s) => root.querySelector(s);
        const leftHalf = $(".rs-left"), rightHalf = $(".rs-right");
        const linesLayer = $(".rs-lines"), fx = $(".rs-fx"), hud = $(".rs-hud");
        const cursor = $(".rs-cursor"), card = $(".rs-card"), listEl = $(".rs-bladelist");
        $(".rs-name-text").textContent = (opponentName || "???").split(/\s+/)[0];
        $(".rs-hearts").innerHTML = Array.from({ length: HEARTS }, () => "<i></i>").join("");
        hud.style.opacity = "0";
        cursor.style.display = "none";

        // Focus background text.
        const ft = $(".rs-focus-text");
        for (let i = 0; i < 9; i++) {
            const row = el("div", "", ft, Array(12).fill("ALERT").join("  "));
            row.style.top = `${i * 11.5}%`;
            row.animate([{ transform: `translateX(${i % 2 ? -40 : 0}%)` }, { transform: `translateX(${i % 2 ? 0 : -40}%)` }],
                { duration: 9000, iterations: Infinity });
        }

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
        let court = null, oppActor = null, plyActor = null;
        try {
            const c3 = typeof getCourtroom3d === "function" ? getCourtroom3d() : null;
            if (c3?.court?.setPanels) {
                const ok = c3.court.setPanels({
                    lines: { slash1: [SPLIT, 0, SPLIT, 1] },
                    panels: [{ focus: [0.2, 0.42], scale: 1.3 }, { focus: [0.71, 0.55], scale: 0.85 }],
                    border: 0,
                });
                if (ok) {
                    court = c3.court;
                    oppActor = c3.actorName?.(opponentName) || null;
                    plyActor = c3.actorName?.(playerName) || c3.playerActor?.() || null;
                    if (oppActor) court.panelCut(0, oppActor);
                    if (plyActor) court.panelCut(1, plyActor);
                    root.classList.add("rs-3d");
                }
            }
        } catch (err) { console.warn("[Dangan][RS] 3D split unavailable:", err); court = null; }

        function heightVh(name, baseVh) {
            const cm = typeof getCharacterHeightCm === "function" ? Number(getCharacterHeightCm(name)) : 0;
            return cm > 0 ? Math.round(baseVh * Math.min(1.45, Math.max(0.55, cm / 170))) : baseVh;
        }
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

        // ── Audio ───────────────────────────────────────────────────────
        let bgm = null;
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
            [...root.querySelectorAll(".rs-hearts i")].forEach((h, i) => h.classList.toggle("lost", i >= S.hearts));
        }
        function renderDots(total, current) {
            $(".rs-dots").innerHTML = Array.from({ length: total }, (_, i) => `<i class="${i <= current ? "on" : ""}"></i>`).join("");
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
        function setFocusGauge() { $(".rs-stars-fill").style.setProperty("--focus", `${(S.focus * 100).toFixed(1)}%`); }

        // ── Clock and waits ─────────────────────────────────────────────
        function timeScale() { return S.focusing ? FOCUS_SLOW : 1; }
        // Resolves once `ms` of game time has passed (slowed by Focus).
        function waitGame(ms) {
            return new Promise((r) => S.waiters.push({ at: S.gameTime + ms, r }));
        }

        // ── Statements ──────────────────────────────────────────────────
        const SLOTS = [[0.46, 0.07], [0.6, 0.27], [0.47, 0.42], [0.63, 0.08], [0.52, 0.56]];
        function spawnLine(data, phase) {
            const node = el("div", "rs-line", linesLayer);
            data.rows.forEach((row) => {
                const r = el("div", "rs-row", node);
                row.forEach((w) => {
                    const s = el("span", `rs-w t${w.tier}${w.weak ? " weak" : ""}`, r);
                    s.textContent = w.text;
                });
            });
            if (data.hits === 2) el("div", "rs-two", node, "<b>2</b>SLASH");
            const [fx0, fy0] = SLOTS[S.slotIdx++ % SLOTS.length];
            const line = {
                data, el: node, phase, born: S.gameTime, hold: lineHoldMs(data, phase),
                hitsLeft: data.hits, x: fx0 * W, y: fy0 * H, tx: 0, ty: 0, s: 1, state: "live", resolve: null,
            };
            line.done = new Promise((r) => { line.resolve = r; });
            node.style.left = `${line.x}px`;
            node.style.top = `${line.y}px`;
            S.lines.push(line);
            positionLine(line);
            return line;
        }
        function positionLine(line) {
            const age = S.gameTime - line.born;
            const e = easeOut(clamp01(age / 260));
            const p = clamp01(age / line.hold);
            line.tx = -W * 0.1 * (1 - e) + W * 0.03 * p;
            line.ty = H * 0.05 * p;
            line.s = (0.55 + 0.45 * e) * (1 + 0.12 * p);
            line.el.style.transform = `translate(${line.tx.toFixed(1)}px,${line.ty.toFixed(1)}px) scale(${line.s.toFixed(3)})`;
            line.el.style.opacity = String(e);
        }
        function finishLine(line, how) {
            if (line.state === "dead") return;
            line.state = "dead";
            S.lines = S.lines.filter((l) => l !== line);
            line.resolve(how);
        }
        // Not cut in time: the line strikes the protagonist.
        function strike(line) {
            line.state = "striking";
            const r = line.el.getBoundingClientRect();
            const toX = W * 0.71 - (r.left + r.width / 2), toY = H * 0.55 - (r.top + r.height / 2);
            line.el.animate([
                { transform: line.el.style.transform, opacity: 1 },
                { transform: `${line.el.style.transform} translate(${toX / line.s}px,${toY / line.s}px) scale(.3)`, opacity: 0 },
            ], { duration: 200, easing: "ease-in", fill: "forwards" }).finished.catch(() => {}).then(() => {
                line.el.remove();
                takeDamage();
                finishLine(line, "struck");
            });
        }
        function takeDamage() {
            S.hearts = Math.max(0, S.hearts - 1);
            renderHearts();
            sfx("sword-clash.wav", 0.7);
            // Blue-white burst over the protagonist, border flash, shake.
            const burst = el("div", "", root);
            burst.style.cssText = `position:absolute;left:${W * 0.71}px;top:${H * 0.5}px;width:${H * 0.9}px;height:${H * 0.9}px;margin:${-H * 0.45}px 0 0 ${-H * 0.45}px;
                border-radius:50%;pointer-events:none;z-index:12;mix-blend-mode:screen;
                background:radial-gradient(circle, #fff 0, rgba(190,235,255,.95) 18%, rgba(80,170,255,.6) 42%, rgba(40,90,255,0) 70%);`;
            burst.animate([{ transform: "scale(.2)", opacity: 1 }, { transform: "scale(1)", opacity: .9, offset: .4 }, { transform: "scale(1.15)", opacity: 0 }],
                { duration: 520, easing: "ease-out", fill: "forwards" }).finished.then(() => burst.remove()).catch(() => {});
            root.classList.add("rs-hit-flash");
            setTimeout(() => root.classList.remove("rs-hit-flash"), 220);
            root.animate([{ translate: "0 0" }, { translate: "-10px 6px" }, { translate: "8px -5px" }, { translate: "-4px 3px" }, { translate: "0 0" }], { duration: 220 });
            if (S.hearts <= 0) lose();
        }

        // ── Slashing ────────────────────────────────────────────────────
        function drawSlash(seg, { color = "#bff8ff", glow = "#2ec8ff", width = 3, life = 260 } = {}) {
            const [x1, y1, x2, y2] = seg;
            const dx = x2 - x1, dy = y2 - y1;
            const k = 0.25;
            const line = document.createElementNS(NS, "line");
            line.setAttribute("x1", x1 - dx * k); line.setAttribute("y1", y1 - dy * k);
            line.setAttribute("x2", x2 + dx * k); line.setAttribute("y2", y2 + dy * k);
            line.setAttribute("stroke", color);
            line.setAttribute("stroke-width", width);
            line.setAttribute("stroke-linecap", "round");
            line.style.filter = `drop-shadow(0 0 4px ${glow}) drop-shadow(0 0 10px ${glow})`;
            fx.appendChild(line);
            line.animate([{ opacity: 1, strokeWidth: width * 1.6 }, { opacity: 0, strokeWidth: 0.5 }], { duration: life, easing: "ease-out", fill: "forwards" })
                .finished.then(() => line.remove()).catch(() => {});
        }
        function spark(x, y, size = 1, tint = "#9fe8ff") {
            const n = el("div", "", root);
            const d = 120 * size;
            n.style.cssText = `position:absolute;left:${x - d / 2}px;top:${y - d / 2}px;width:${d}px;height:${d}px;pointer-events:none;z-index:13;mix-blend-mode:screen;
                background:radial-gradient(circle,#fff 0,${tint} 25%,transparent 65%);`;
            n.animate([{ transform: "scale(.3) rotate(0deg)", opacity: 1 }, { transform: "scale(1.2) rotate(40deg)", opacity: 0 }], { duration: 300, fill: "forwards" })
                .finished.then(() => n.remove()).catch(() => {});
            for (let i = 0; i < 8; i++) {
                const f = el("div", "", root);
                const a = rand(0, Math.PI * 2), dist = rand(30, 90) * size;
                f.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${rand(4, 9)}px;height:${rand(8, 16)}px;background:#fff;pointer-events:none;z-index:13;
                    clip-path:polygon(50% 0,100% 100%,0 80%);box-shadow:0 0 6px ${tint};`;
                f.animate([{ transform: "translate(0,0) rotate(0deg)", opacity: 1 },
                    { transform: `translate(${Math.cos(a) * dist}px,${Math.sin(a) * dist}px) rotate(${rand(-300, 300)}deg)`, opacity: 0 }],
                { duration: rand(260, 420), easing: "ease-out", fill: "forwards" }).finished.then(() => f.remove()).catch(() => {});
            }
        }
        // Where the slash crosses the line's words (centre of the crossed ones).
        function hitCentre(rects, idx) {
            const xs = idx.map((i) => (rects[i].left + rects[i].right) / 2), ys = idx.map((i) => (rects[i].top + rects[i].bottom) / 2);
            return [xs.reduce((a, b) => a + b, 0) / xs.length, ys.reduce((a, b) => a + b, 0) / ys.length];
        }
        // The text splits along the slash: two clipped copies fly apart.
        function cutApart(line, seg) {
            const node = line.el;
            const left = parseFloat(node.style.left), top = parseFloat(node.style.top);
            const toLocal = (vx, vy) => [(vx - left - line.tx) / line.s, (vy - top - line.ty) / line.s];
            const p = toLocal(seg[0], seg[1]), q = toLocal(seg[2], seg[3]);
            let dx = q[0] - p[0], dy = q[1] - p[1];
            const len = Math.hypot(dx, dy) || 1;
            dx /= len; dy /= len;
            const nx = -dy, ny = dx, F = 4000;
            const a = [p[0] - dx * F, p[1] - dy * F], b = [p[0] + dx * F, p[1] + dy * F];
            const side = (s) => `polygon(${[a, b, [b[0] + nx * F * s, b[1] + ny * F * s], [a[0] + nx * F * s, a[1] + ny * F * s]].map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(",")})`;
            for (const s of [1, -1]) {
                const piece = node.cloneNode(true);
                piece.classList.add("rs-half-piece");
                piece.style.clipPath = side(s);
                piece.style.opacity = "1";
                linesLayer.appendChild(piece);
                const mx = nx * s * rand(30, 60) + dx * rand(-20, 20), my = ny * s * rand(30, 60) + dy * rand(-20, 20);
                piece.animate([
                    { transform: node.style.transform, opacity: 1 },
                    { transform: `${node.style.transform} translate(${mx}px,${my}px) rotate(${s * rand(4, 10)}deg)`, opacity: 0 },
                ], { duration: 460, easing: "cubic-bezier(.2,.7,.4,1)", fill: "forwards" }).finished.then(() => piece.remove()).catch(() => {});
            }
            node.remove();
        }
        function slash(seg) {
            drawSlash(seg);
            if (S.state !== "play") { sfx("sword-swing.wav", 0.5); return; }
            let any = false;
            for (const line of [...S.lines]) {
                if (line.state !== "live") continue;
                const spans = [...line.el.querySelectorAll(".rs-w")];
                const rects = spans.map((s) => s.getBoundingClientRect());
                const idx = slashHits(seg, rects, 6);
                if (!idx.length) continue;
                any = true;
                const [cx, cy] = hitCentre(rects, idx);
                if (line.data.weak && idx.some((i) => spans[i].classList.contains("weak"))) {
                    win(line, seg, cx, cy);
                    return;
                }
                line.hitsLeft--;
                spark(cx, cy);
                sfx("sword-hit.wav", 0.8);
                if (line.hitsLeft > 0) {
                    line.el.classList.add("rs-damaged");
                    setTimeout(() => line.el.classList.remove("rs-damaged"), 160);
                    S.timeMs += 200;
                    const bonus = el("div", "rs-bonus", root, "+0.2 sec.");
                    bonus.style.left = `${cx + 20}px`;
                    bonus.style.top = `${cy - 20}px`;
                    bonus.animate([{ transform: "translateY(0)", opacity: 1 }, { transform: "translateY(-30px)", opacity: 0 }], { duration: 700, fill: "forwards" })
                        .finished.then(() => bonus.remove()).catch(() => {});
                } else {
                    sfx("word-break.wav", 0.7);
                    cutApart(line, seg);
                    finishLine(line, "cut");
                }
            }
            if (!any) sfx("sword-swing.wav", 0.5);
        }

        // ── Input ───────────────────────────────────────────────────────
        let down = null, lastSlashAt = 0;
        const moves = [];
        function onMove(e) {
            const now = performance.now();
            moves.push({ x: e.clientX, y: e.clientY, t: now });
            while (moves.length && now - moves[0].t > 90) moves.shift();
            S.mouse.x = e.clientX;
            S.mouse.y = e.clientY;
            cursor.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
            cursor.style.left = cursor.style.top = "0";
        }
        function onDown(e) {
            if (e.button !== 0 || S.state === "advance") return;
            down = { x: e.clientX, y: e.clientY, t: performance.now() };
        }
        function onUp(e) {
            if (e.button !== 0 || !down) return;
            const now = performance.now();
            if (now - lastSlashAt < 140) { down = null; return; }
            lastSlashAt = now;
            const dx = e.clientX - down.x, dy = e.clientY - down.y;
            let seg;
            if (Math.hypot(dx, dy) > 30) seg = [down.x, down.y, e.clientX, e.clientY];
            else {
                const first = moves[0] || { x: e.clientX, y: e.clientY };
                seg = flickSegment(e.clientX, e.clientY, e.clientX - first.x, e.clientY - first.y, Math.min(W, H) * 0.32);
            }
            down = null;
            if (S.state === "loadout") return;
            slash(seg);
        }
        function cycleBlade(d) {
            S.blade = (S.blade + d + blades.length) % blades.length;
            renderBlade();
            sfx("highlight-truth-sword.wav", 0.6);
            S.listUntil = performance.now() + 1200;
        }
        function onKeyDown(e) {
            if (S.state === "advance") return; // typing
            if (e.key === "Shift" && !S.focusing && S.focus > 0.05 && S.state === "play") {
                S.focusing = true;
                root.classList.add("rs-focusing");
                sfx("assets/sfx/minigames/slowmo.wav", 0.6);
            }
            if ((e.key === "ArrowUp" || e.key === "ArrowDown") && (S.state === "play" || S.state === "loadout")) {
                e.preventDefault();
                if (S.state === "play") cycleBlade(e.key === "ArrowUp" ? -1 : 1);
            }
        }
        function onKeyUp(e) {
            if (e.key === "Shift" && S.focusing) {
                S.focusing = false;
                root.classList.remove("rs-focusing");
            }
        }
        function onResize() { W = window.innerWidth; H = window.innerHeight; }
        const blockMenu = (e) => e.preventDefault();
        root.addEventListener("pointermove", onMove);
        root.addEventListener("pointerdown", onDown);
        root.addEventListener("pointerup", onUp);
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
            if (S.state === "play" || S.state === "advance") {
                S.gameTime += dt;
                if (S.clockRunning && S.state === "play") {
                    S.timeMs -= dt;
                    renderTimer();
                    if (S.timeMs <= 0) { S.timeMs = 0; renderTimer(); lose(); }
                }
            }
            // Focus gauge.
            if (S.focusing) {
                S.focus = Math.max(0, S.focus - raw / FOCUS_DRAIN_MS);
                if (S.focus <= 0) { S.focusing = false; root.classList.remove("rs-focusing"); }
            } else {
                S.focus = Math.min(1, S.focus + raw / FOCUS_RECHARGE_MS);
            }
            setFocusGauge();
            root.classList.toggle("rs-list-open", S.state === "play" && (S.focusing || now < S.listUntil));
            card.hidden = !(S.state === "loadout" || (S.state === "play" && (S.focusing || now < S.listUntil)));
            for (let i = S.waiters.length - 1; i >= 0; i--) {
                if (S.gameTime >= S.waiters[i].at) { S.waiters[i].r(); S.waiters.splice(i, 1); }
            }
            if (S.state === "play") {
                for (const line of [...S.lines]) {
                    if (line.state !== "live") continue;
                    positionLine(line);
                    if (S.gameTime - line.born >= line.hold) strike(line);
                }
            }
        }
        raf = requestAnimationFrame(frame);

        // ── Endings ─────────────────────────────────────────────────────
        let endSession = null;
        function stopEverything() {
            cancelAnimationFrame(raf);
            stopBgm();
            root.removeEventListener("pointermove", onMove);
            root.removeEventListener("pointerdown", onDown);
            root.removeEventListener("pointerup", onUp);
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
            root.remove();
            document.body.classList.remove("dangan-minigame-active", "dangan-rs-active");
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
        async function lose() {
            if (!settle(false)) return;
            S.state = "lose";
            S.focusing = false;
            root.classList.remove("rs-focusing", "rs-list-open");
            card.hidden = true;
            stopEverything();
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
        async function win(line, seg, cx, cy) {
            if (!settle(true)) return;
            S.state = "win";
            S.focusing = false;
            root.classList.remove("rs-focusing", "rs-list-open");
            card.hidden = true;
            stopEverything();
            const blade = blades[S.blade];
            const weakText = line.data.rows.flat().filter((w) => w.weak).map((w) => w.text).join(" ");
            // Hit-stop, then the big slashing arc and the V cross-slash.
            const flash = el("div", "", root);
            flash.style.cssText = "position:absolute;inset:0;background:#fff;pointer-events:none;z-index:35;";
            flash.animate([{ opacity: .9 }, { opacity: 0 }], { duration: 180, fill: "forwards" });
            sfx("sword-hit.wav", 1);
            drawSlash(seg, { color: "#eafff2", glow: "#3dff9a", width: 6, life: 600 });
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
            await ensureBrushFont();
            const stamp = el("div", "", root);
            stamp.style.cssText = `position:absolute;left:${cx}px;top:${cy}px;transform:translate(-50%,-50%);pointer-events:none;z-index:36;`;
            stamp.innerHTML = `<div style="position:relative;font-family:DanganNsdBrush,'Spell of Asia',cursive;font-size:min(26vw,38vh);line-height:1;color:#ff2340;
                text-shadow:0 0 20px rgba(255,30,60,.9),4px 4px 0 rgba(30,0,10,.8);">V</div>
                <div style="position:absolute;left:-40%;right:-40%;top:52%;height:.9vh;min-height:6px;background:linear-gradient(90deg,transparent,#9dffc8,#3dff9a,#9dffc8,transparent);
                transform:rotate(-28deg);box-shadow:0 0 16px #3dff9a;"></div>`;
            stamp.animate([{ transform: "translate(-50%,-50%) scale(2.2)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(1)", opacity: 1, offset: .3 },
                { transform: "translate(-50%,-50%) scale(1.04)", opacity: 1, offset: .8 }, { transform: "translate(-50%,-50%) scale(1.1)", opacity: 0 }],
            { duration: 1100, easing: "ease-out", fill: "forwards" });
            // The gold words shatter into fragments.
            for (const s of line.el.querySelectorAll(".rs-w.weak")) {
                const rr = s.getBoundingClientRect();
                for (let i = 0; i < 6; i++) {
                    const f = el("div", "", root);
                    f.style.cssText = `position:absolute;left:${rand(rr.left, rr.right)}px;top:${rand(rr.top, rr.bottom)}px;width:${rand(8, 18)}px;height:${rand(8, 18)}px;
                        background:linear-gradient(#ffe066,#ff9a1a);clip-path:polygon(50% 0,100% 70%,10% 100%);pointer-events:none;z-index:34;`;
                    const a = rand(0, Math.PI * 2), d = rand(60, 200);
                    f.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) rotate(${rand(-360, 360)}deg)`, opacity: 0 }],
                        { duration: rand(500, 900), easing: "ease-out", fill: "forwards" });
                }
            }
            cutApart(line, seg);
            await sleep(1100);
            hud.style.opacity = "0";
            cursor.style.display = "none";
            try {
                if (typeof playRefute === "function") await playRefute({ impactX: cx, impactY: cy, tint: "green" });
            } catch (err) { console.warn("[Dangan][RS] refute sequence failed:", err); }
            awardMonocoins?.(8, "rebuttal showdown clear");
            teardown();
            resolveRun(true);
            try { onWin?.({ blade: { id: blade.id, title: blade.title, description: blade.description }, weakText, opponentName }); }
            catch (err) { console.warn("[Dangan][RS] onWin failed:", err); }
        }
        endSession = beginMinigame({ abort: () => abort(), label: "Rebuttal Showdown" });

        // ── Sequence ────────────────────────────────────────────────────
        const playing = () => S.outcome === undefined;
        requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add("rs-on")));
        void (async () => {
            try {
                await intro();
                if (!playing()) return;
                await loadout();
                if (!playing()) return;
                hud.style.opacity = "1";
                hud.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
                cursor.style.display = "";
                S.state = "play";
                S.clockRunning = true;
                renderTimer();
                renderHearts();
                await runPhase(scenario.phase1, 1);
                if (!playing()) return;
                await advance();
                if (!playing()) return;
                S.state = "play";
                for (;;) { // phase 2 loops until the weak point is cut
                    await runPhase(scenario.phase2, 2);
                    if (!playing()) return;
                    await waitGame(700);
                }
            } catch (err) {
                console.error("[Dangan][RS] showdown failed:", err);
                abort();
            }
        })();
        return done;

        // ── Beats ───────────────────────────────────────────────────────
        async function runPhase(lines, phase) {
            for (let i = 0; i < lines.length; i++) {
                if (!playing()) return;
                renderDots(lines.length, i);
                const line = spawnLine(lines[i], phase);
                await line.done;
                if (!playing()) return;
                await waitGame(lineGapMs(phase));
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
            drawSlash([W * 0.15, H * 0.72, W * 0.85, H * 0.26], { color: "#ffffff", glow: "#7ad8ff", width: 5, life: 500 });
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
                setTimeout(() => drawSlash([a[0] - Math.cos(ang) * L, a[1] - Math.sin(ang) * L, a[0] + Math.cos(ang) * L, a[1] + Math.sin(ang) * L],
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
            S.focusing = false;
            root.classList.remove("rs-focusing");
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
            // Your counter-argument.
            const box = el("div", "rs-counter-box", root, `<label>YOUR COUNTER-ARGUMENT</label>
                <textarea maxlength="400" placeholder="Turn their words against them..."></textarea>
                <div class="hint">Enter to strike back · Shift+Enter for a new line</div>`);
            const ta = box.querySelector("textarea");
            setTimeout(() => ta.focus(), 50);
            const text = await new Promise((r) => {
                ta.addEventListener("keydown", (e) => {
                    e.stopPropagation();
                    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); r(ta.value); }
                });
                done.then(() => r(""));
            });
            box.remove();
            if (!playing()) return;
            const lines = splitCounterText(text || "That's not true!");
            for (let i = 0; i < lines.length; i++) {
                if (!playing()) return;
                await greenLine(lines[i], i);
            }
            strip.remove();
            // Back to the split for the comeback.
            root.style.setProperty("--rs-split", `${SPLIT * 100}%`);
            leftHalf.style.opacity = "";
            $(".rs-border").style.opacity = "";
            if (court) {
                try { court.setPanels({ lines: { slash1: [SPLIT, 0, SPLIT, 1] }, panels: [{ focus: [0.2, 0.42], scale: 1.3 }, { focus: [0.71, 0.52], scale: 0.75 }], border: 0 });
                    if (oppActor) court.panelCut(0, oppActor); if (plyActor) court.panelCut(1, plyActor); } catch { /* ignore */ }
            } else {
                plyImg.style.left = "";
                plyImg.style.height = `${heightVh(playerName, 108)}vh`;
                plyImg.style.bottom = "";
            }
            hud.style.opacity = "1";
            cursor.style.display = "";
            S.slotIdx = 0;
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

    return { run };
}
