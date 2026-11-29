// Phase N: the trial results screen, after V3's "Rank" screen.
//
//   const ctrl = createTrialResultsController({ playSfx, getBackdropUrl });
//   await ctrl.run({ caseNumber, trialNumber, playerName, totals });  // ends on black
//   await ctrl.close();                                               // fades the black out
//
// `totals` comes from totalResults() in trial/trialResults.js. The timeline
// follows the clip: panels slide in, every row counts up together, the final
// score counts, the rank stamp slams onto the certificate, the coins count,
// then a cursor walks the rows (Up/Down) and Details opens a breakdown.
// Enter or a click before the end skips to the end; Enter after it is Next.

import { pushSkippable } from "../core/skip/skipRegistry.js";
import { ordinalTrial, perfectOr, formatTimeLeft, formatMult } from "../trial/trialResults.js";
import { segmentIconSvg, medallionSvg, certificateFrameSvg, stampSvg } from "./trialResultsArt.js";

const OVERLAY_ID = "dangan-trial-results";
const VISIBLE_ROWS = 8;

// Timeline (ms), from the clip.
export const RESULTS_TIMING = {
    slideIn: 400,
    holdZero: 600,
    rows: 4500,
    finalScore: 1500,
    beforeStamp: 300,
    stamp: 420,
    coins: 600,
    fadeOut: 800,
    holdBlack: 900,
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad2 = (n) => String(n).padStart(2, "0");
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

export function createTrialResultsController({
    playSfx = null,           // (key) => void: 'tick' | 'stamp' | 'cursor' | 'open' | 'next'
    getBackdropUrl = () => null,
} = {}) {
    let active = null;

    function sfx(key) { try { playSfx?.(key); } catch { /* ignore */ } }

    function build({ caseNumber, trialNumber, playerName, totals }) {
        const root = document.createElement("div");
        root.id = OVERLAY_ID;
        root.className = "dtr";
        root.setAttribute("role", "dialog");
        root.setAttribute("aria-label", "Trial results");
        const bg = getBackdropUrl?.();
        const rows = totals.rows.map((r, i) => `
            <div class="dtr-row" data-idx="${i}">
                <span class="dtr-row-tab"></span>
                <span class="dtr-row-num">${pad2(i + 1)}</span>
                <span class="dtr-row-icon" title="${esc(r.label)}">${segmentIconSvg(r.icon)}</span>
                <span class="dtr-row-score" data-to="${r.total}">0</span>
                <span class="dtr-row-medal">${medallionSvg(r.rank)}</span>
            </div>`).join("");
        root.innerHTML = `
            <div class="dtr-bg"${bg ? ` style="--dtr-bg:url('${esc(bg)}')"` : ""}>
                <div class="dtr-bg-img"></div><div class="dtr-bg-streaks"></div><div class="dtr-bg-band"></div>
            </div>
            <div class="dtr-stage"><div class="dtr-canvas">
                <div class="dtr-header">
                    <span class="dtr-case">CASE ${esc(caseNumber)}</span>
                    <span class="dtr-rank-title">Rank</span>
                </div>
                <div class="dtr-divider"></div>
                <div class="dtr-left">
                    <div class="dtr-list">
                        <div class="dtr-rows">${rows || `<div class="dtr-empty">No trial segments were recorded.</div>`}</div>
                        <div class="dtr-scroll"><div class="dtr-scroll-thumb"></div></div>
                    </div>
                    <div class="dtr-summary">
                        <span class="dtr-sum-label">MISS</span><span class="dtr-sum-val">${esc(perfectOr(totals.miss))}</span>
                        <span class="dtr-sum-label">Retry</span><span class="dtr-sum-val">${esc(perfectOr(totals.retry))}</span>
                    </div>
                </div>
                <div class="dtr-right">
                    <div class="dtr-cert">
                        ${certificateFrameSvg()}
                        <div class="dtr-cert-title">Testimonial</div>
                        <div class="dtr-cert-sub">${esc(ordinalTrial(trialNumber))}</div>
                        <div class="dtr-cert-sign">${esc(playerName || "")}</div>
                        <div class="dtr-cert-lines">
                            <span>Final Results</span><span class="dtr-cert-final" data-to="${totals.finalScore}">0</span>
                            <span>Obtained Coins</span><span class="dtr-cert-coins" data-to="${totals.coins}">0</span>
                        </div>
                        <div class="dtr-cert-congrats">Congratulations, you have proven yourself a true defender of the truth, and have earned this testimonial.</div>
                        <div class="dtr-stamp">${stampSvg(totals.rank)}</div>
                    </div>
                    <div class="dtr-details" aria-hidden="true"></div>
                </div>
                <div class="dtr-footer">
                    <span class="dtr-prompts">
                        <button type="button" class="dtr-btn dtr-next"><span class="dtr-glyph">✕</span>Next</button>
                        <button type="button" class="dtr-btn dtr-detail-btn"><span class="dtr-glyph dtr-glyph-sq">▢</span>Details</button>
                    </span>
                </div>
            </div></div>
            <div class="dtr-black"></div>`;
        return root;
    }

    function detailsHtml(row, idx) {
        const p = row.parts;
        return `
            <div class="dtr-d-head"><span class="dtr-d-num">${pad2(idx + 1)}</span>
                <span class="dtr-d-name">${esc(row.label)}</span><span class="dtr-d-medal">${medallionSvg(row.rank)}</span></div>
            <div class="dtr-d-rule"></div>
            <div class="dtr-d-grid dtr-d-grid--two">
                <span>Score</span><span class="dtr-d-r">${p.score}</span>
                <span>Time Remaining</span><span class="dtr-d-r">${esc(formatTimeLeft(p.timeLeftMs))}</span>
            </div>
            <div class="dtr-d-rule"></div>
            <div class="dtr-d-grid">
                <span>Logic Difficulty</span><span>${esc(p.logic.name)}</span><span class="dtr-d-r">${esc(formatMult(p.logic.mult))}</span>
                <span>Action Difficulty</span><span>${esc(p.action.name)}</span><span class="dtr-d-r">${esc(formatMult(p.action.mult))}</span>
            </div>
            <div class="dtr-d-rule"></div>
            <div class="dtr-d-total">${row.total}</div>`;
    }

    function run({ caseNumber = 1, trialNumber = 1, playerName = "", totals } = {}) {
        if (active) return active.promise;
        if (!totals) return Promise.resolve(null);
        document.getElementById(OVERLAY_ID)?.remove();
        const root = build({ caseNumber, trialNumber, playerName, totals });
        document.body.appendChild(root);
        document.body.classList.add("dangan-trial-results-open");

        const $ = (sel) => root.querySelector(sel);
        const rowEls = [...root.querySelectorAll(".dtr-row")];
        const n = rowEls.length;
        let skipped = false;
        let ready = false;
        let cursor = 0;
        let detailsOpen = false;
        let finishing = false;
        const timers = new Set();
        let resolveRun;
        const promise = new Promise(r => { resolveRun = r; });

        // Waits and count-ups that end at once when skipped.
        const skipWaiters = new Set();
        const wait = (ms) => skipped ? Promise.resolve() : new Promise(r => {
            const t = setTimeout(() => { timers.delete(t); skipWaiters.delete(r); r(); }, ms);
            timers.add(t);
            skipWaiters.add(() => { clearTimeout(t); timers.delete(t); r(); });
        });
        const setNum = (el, v) => { if (el) el.textContent = String(Math.round(v)); };
        function countUp(els, ms, { tick = true } = {}) {
            return new Promise(resolve => {
                const targets = els.map(el => Number(el?.dataset.to) || 0);
                const done = () => { els.forEach((el, i) => setNum(el, targets[i])); resolve(); };
                if (skipped || ms <= 0) return done();
                const t0 = performance.now();
                let lastTick = 0;
                const step = (now) => {
                    if (skipped) return done();
                    const t = Math.min(1, (now - t0) / ms);
                    const k = easeOut(t);
                    els.forEach((el, i) => setNum(el, targets[i] * k));
                    if (tick && now - lastTick > 85 && t < 1) { lastTick = now; sfx("tick"); }
                    if (t < 1) requestAnimationFrame(step); else done();
                };
                requestAnimationFrame(step);
                skipWaiters.add(done);
            });
        }

        function skipToEnd() {
            if (skipped || ready) return;
            skipped = true;
            [...skipWaiters].forEach(fn => { try { fn(); } catch { /* ignore */ } });
            skipWaiters.clear();
        }

        function paintCursor() {
            rowEls.forEach((el, i) => el.classList.toggle("dtr-row--on", ready && i === cursor));
            const offset = Math.max(0, Math.min(cursor - (VISIBLE_ROWS - 1), n - VISIBLE_ROWS));
            root.style.setProperty("--dtr-offset", String(offset));
            const thumb = Math.min(1, VISIBLE_ROWS / Math.max(1, n));
            root.style.setProperty("--dtr-thumb", String(thumb));
            root.style.setProperty("--dtr-thumb-pos", String(n > VISIBLE_ROWS ? offset / (n - VISIBLE_ROWS) : 0));
            if (detailsOpen) $(".dtr-details").innerHTML = detailsHtml(totals.rows[cursor], cursor);
        }
        function moveCursor(d) {
            if (!ready || !n) return;
            const next = Math.max(0, Math.min(n - 1, cursor + d));
            if (next === cursor) return;
            cursor = next;
            sfx("cursor");
            paintCursor();
        }
        function toggleDetails(force) {
            if (!ready || !n) return;
            detailsOpen = typeof force === "boolean" ? force : !detailsOpen;
            root.classList.toggle("dtr--details", detailsOpen);
            $(".dtr-details").setAttribute("aria-hidden", detailsOpen ? "false" : "true");
            if (detailsOpen) $(".dtr-details").innerHTML = detailsHtml(totals.rows[cursor], cursor);
            sfx(detailsOpen ? "open" : "cursor");
        }
        async function next() {
            if (!ready || finishing) return;
            finishing = true;
            sfx("next");
            root.classList.add("dtr--out");
            await new Promise(r => setTimeout(r, RESULTS_TIMING.fadeOut + RESULTS_TIMING.holdBlack));
            cleanupInput();
            resolveRun({ rank: totals.rank, coins: totals.coins, finalScore: totals.finalScore });
        }

        function onKey(e) {
            if (!document.getElementById(OVERLAY_ID)) return;
            const k = e.key;
            let handled = true;
            if (!ready) {
                if (k === "Enter" || k === " " || k === "z" || k === "Z") skipToEnd();
                else handled = false;
            } else if (k === "ArrowUp" || k === "w" || k === "W") moveCursor(-1);
            else if (k === "ArrowDown" || k === "s" || k === "S") moveCursor(1);
            else if (k === "Enter" || k === "z" || k === "Z") { if (detailsOpen) toggleDetails(false); else void next(); }
            else if (k === "d" || k === "D" || k === "x" || k === "X" || k === "Tab" || k === " ") toggleDetails();
            else if (k === "Escape" && detailsOpen) toggleDetails(false);
            else handled = false;
            if (handled) { e.preventDefault(); e.stopPropagation(); }
        }
        function onClick(e) {
            if (!ready) { skipToEnd(); return; }
            const row = e.target.closest?.(".dtr-row");
            if (row) {
                const idx = Number(row.dataset.idx);
                if (idx === cursor) toggleDetails(); else { cursor = idx; sfx("cursor"); paintCursor(); }
                return;
            }
            if (e.target.closest?.(".dtr-next")) return void next();
            if (e.target.closest?.(".dtr-detail-btn")) return toggleDetails();
            if (detailsOpen) toggleDetails(false);
        }
        function onWheel(e) {
            if (!ready) return;
            e.preventDefault();
            moveCursor(e.deltaY > 0 ? 1 : -1);
        }
        document.addEventListener("keydown", onKey, true);
        root.addEventListener("click", onClick);
        root.addEventListener("wheel", onWheel, { passive: false });
        // Escape skips the count-up; global keybinds stay off while open.
        const release = pushSkippable({ kind: "cutscene", skip: () => { if (!ready) skipToEnd(); else if (detailsOpen) toggleDetails(false); } });

        function cleanupInput() {
            document.removeEventListener("keydown", onKey, true);
            root.removeEventListener("click", onClick);
            root.removeEventListener("wheel", onWheel);
            timers.forEach(clearTimeout);
            timers.clear();
            release();
        }

        active = { root, promise, cleanupInput };
        paintCursor();

        (async () => {
            requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add("dtr--in")));
            await wait(RESULTS_TIMING.slideIn + RESULTS_TIMING.holdZero);
            await countUp([...root.querySelectorAll(".dtr-row-score")], RESULTS_TIMING.rows);
            await countUp([$(".dtr-cert-final")], RESULTS_TIMING.finalScore);
            await wait(RESULTS_TIMING.beforeStamp);
            root.classList.add("dtr--stamped");
            if (!skipped) sfx("stamp");
            await wait(RESULTS_TIMING.stamp);
            await countUp([$(".dtr-cert-coins")], RESULTS_TIMING.coins);
            root.classList.add("dtr--ready");
            ready = true;
            paintCursor();
        })().catch(err => {
            console.warn("[Dangan][Results] timeline failed:", err);
            root.classList.add("dtr--in", "dtr--stamped", "dtr--ready");
            ready = true;
            paintCursor();
        });

        return promise;
    }

    // Fade the black away and remove the screen.
    async function close({ fadeMs = 700 } = {}) {
        const a = active;
        active = null;
        const root = a?.root || document.getElementById(OVERLAY_ID);
        try { a?.cleanupInput?.(); } catch { /* ignore */ }
        document.body.classList.remove("dangan-trial-results-open");
        if (!root) return;
        root.classList.add("dtr--gone");
        root.style.setProperty("--dtr-gone-ms", `${fadeMs}ms`);
        await new Promise(r => setTimeout(r, fadeMs));
        root.remove();
    }

    return { run, close, isOpen: () => !!active };
}
