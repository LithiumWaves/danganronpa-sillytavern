// vfx/closingArgumentPlayback.js
//
// The Closing Argument's explanation (V3): on black, each page of the solved
// comic fills the screen and builds panel by panel in manga order (right to
// left), under a slow push-in, with the act title on the page's first panel.
// New pages flip in from the right over the page stack.
//
//   mode "ai"            the comic's own narration is typed below, keywords
//                        in orange; AUTO (default) or a click / Enter moves on.
//   mode "self-note" /   the player narrates: a line at the bottom takes
//        "self-message"  their words; Enter shows the line and the next
//                        panel, and turns the page after the last one.
//
// The finale: the culprit as a dark figure with red eyes on a purple burst,
// a white flash reveals them with the player in front, the last line, then
// the screen shatters around a cyan "COMPLETE" and goes black.
// Resolves { lines: [[...] per page], finale, skipped }.

import { splitHighlights } from "../trial/closingArgument.js";
import { pickPageLayout } from "../trial/closingArgument.js";
import { renderPage, renderPanelArt, opensAct, esc } from "./closingArgumentArt.js";
import { pushSkippable } from "../core/skip/skipRegistry.js";
import { ensureBrushFont, crackWeb } from "./nsdRefute.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reduced = () => { try { return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { return false; } };

export async function playClosingPlayback({
    comic,
    mode = "ai",
    getSpriteUrl = null,        // (name, label) => Promise<url|null>
    getPlayerSpriteUrl = null,  // (label) => Promise<url|null>
    playSfx = null,             // ('panel' | 'page' | 'flash' | 'shatter' | 'complete') => void
    auto = true,
} = {}) {
    const result = { lines: comic?.pages?.map(() => []) || [], finale: "", skipped: false };
    if (!comic?.pages?.length) return result;
    const self = mode !== "ai";
    await ensureBrushFont().catch(() => false);
    const root = document.createElement("div");
    root.className = `cap-root${self ? " is-self" : ""}`;
    root.innerHTML = `
        <div class="cap-stage">
            <div class="cap-pages"></div>
            <div class="cap-shade"></div>
            <div class="cap-sub" aria-live="polite"></div>
            ${self ? `<div class="cap-say"><textarea rows="1" spellcheck="true" placeholder=""></textarea><div class="cap-say-hint">Enter: next · Shift+Enter: new line · Esc: skip</div></div>` : ""}
            <button class="cap-auto${self ? " is-hidden" : ""}" aria-label="Auto advance">AUTO</button>
        </div>`;
    document.body.appendChild(root);
    const stage = root.querySelector(".cap-stage");
    const pagesEl = root.querySelector(".cap-pages");
    const subEl = root.querySelector(".cap-sub");
    const autoEl = root.querySelector(".cap-auto");
    const sayEl = root.querySelector(".cap-say textarea");
    const sfx = (n) => { try { playSfx?.(n); } catch { /* ignore */ } };

    let skipped = false;
    let autoOn = auto;
    let advance = null;
    const release = pushSkippable({ kind: "cutscene", skip: () => { skipped = true; result.skipped = true; advance?.(); } });
    autoEl.classList.toggle("is-off", !autoOn);
    autoEl.addEventListener("click", (ev) => { ev.stopPropagation(); autoOn = !autoOn; autoEl.classList.toggle("is-off", !autoOn); if (autoOn) advance?.(); });
    root.addEventListener("click", (ev) => { if (!ev.target.closest?.(".cap-say")) advance?.(); });
    const onKey = (ev) => {
        if (ev.target === sayEl) return;
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); ev.stopImmediatePropagation(); advance?.(); }
        else if (ev.key !== "Escape") ev.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);

    // Wait for the reader (AI mode): a click / Enter, or AUTO.
    const hold = (ms) => new Promise((r) => {
        if (skipped) return r();
        let t = null;
        advance = () => { clearTimeout(t); advance = null; r(); };
        const arm = () => { t = setTimeout(() => { if (autoOn) advance?.(); else arm(); }, ms); };
        arm();
    });

    // A subtitle, typed out, keywords in orange.
    async function show(line, { type = true } = {}) {
        const segs = splitHighlights(line);
        const total = segs.reduce((n, s) => n + s.text.length, 0);
        let shown = type && !reduced() ? 0 : total;
        let fast = false;
        const prev = advance;
        advance = () => { fast = true; };
        const paint = () => {
            let left = shown;
            subEl.innerHTML = segs.map((s) => {
                const part = s.text.slice(0, Math.max(0, left));
                left -= s.text.length;
                return part ? (s.hot ? `<span class="hot">${esc(part)}</span>` : esc(part)) : "";
            }).join("");
        };
        paint();
        while (shown < total && !skipped && !fast) { shown += 2; paint(); await wait(24); }
        shown = total; paint();
        advance = prev && prev !== advance ? prev : null;
        return total;
    }

    // The player's line (self modes): resolves the text ("" to move on).
    function ask(placeholder) {
        return new Promise((r) => {
            if (skipped) return r("");
            sayEl.value = "";
            sayEl.placeholder = placeholder;
            root.classList.add("is-asking");
            setTimeout(() => sayEl.focus(), 30);
            const done = (v) => {
                sayEl.removeEventListener("keydown", onType);
                root.classList.remove("is-asking");
                advance = null;
                r(v);
            };
            const onType = (ev) => {
                ev.stopImmediatePropagation();
                if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); done(sayEl.value.trim()); }
                else if (ev.key === "Escape") { ev.preventDefault(); skipped = true; result.skipped = true; done(sayEl.value.trim()); }
                // Grow with the text, up to three lines.
                requestAnimationFrame(() => { sayEl.style.height = "auto"; sayEl.style.height = `${Math.min(sayEl.scrollHeight, 120)}px`; });
            };
            sayEl.addEventListener("keydown", onType);
            advance = () => done(sayEl.value.trim());
        });
    }

    // Turn to page i: it flips in from the right over the stack.
    let pageEl = null;
    async function turnTo(i) {
        const html = renderPage(comic, i, { solved: comic.panels.find((p) => p.id === comic.pages[i].blank.answerId), act: opensAct(comic, i) ? comic.pages[i].act : 0, hidden: true });
        const wrap = document.createElement("div");
        wrap.className = "cap-page";
        wrap.innerHTML = `<div class="cap-edges"><i></i><i></i><i></i></div>${html}`;
        pagesEl.appendChild(wrap);
        sfx("page");
        const old = pageEl;
        pageEl = wrap;
        if (!reduced()) {
            await wrap.animate([{ transform: "translateX(104%)" }, { transform: "translateX(0)" }], { duration: old ? 420 : 300, easing: "cubic-bezier(.25,.8,.3,1)" }).finished.catch(() => {});
        }
        wrap.classList.add("is-settled");
        old?.remove();
        // The slow push-in on the whole page.
        if (!reduced()) wrap.querySelector(".ca-comicpage")?.animate([{ transform: "scale(1)" }, { transform: "scale(1.045)" }], { duration: 16000, easing: "linear", fill: "forwards" });
    }
    async function revealCell(c) {
        const cell = pageEl?.querySelector(`.ca-cell[data-cell="${c}"]`);
        if (!cell || !cell.classList.contains("is-hidden")) return;
        cell.classList.remove("is-hidden");
        cell.classList.add("is-in");
        sfx("panel");
        await wait(reduced() ? 0 : 320);
    }

    try {
        for (let i = 0; i < comic.pages.length && !skipped; i += 1) {
            const pg = comic.pages[i];
            const n = pickPageLayout(pg, i).cells.length;
            subEl.innerHTML = "";
            await turnTo(i);
            let shownCells = 0;
            if (!self) {
                const lines = pg.narration.length ? pg.narration : [pg.blank.question];
                const per = Math.max(1, Math.ceil(n / lines.length));
                for (let l = 0; l < lines.length && !skipped; l += 1) {
                    const upto = l === lines.length - 1 ? n : Math.min(n, shownCells + per);
                    while (shownCells < upto && !skipped) await revealCell(shownCells++);
                    const len = await show(lines[l]);
                    await hold(1200 + len * 40);
                }
                while (shownCells < n) await revealCell(shownCells++);
            } else {
                // The player narrates: one panel, then their line, and so on.
                const hint = (k) => (k === 0 ? `Explain this part… (${pg.blank.question})` : k < n - 1 ? "Go on… (Enter alone shows the next panel)" : "Finish this page… (Enter alone turns the page)");
                for (let k = 0; k < n && !skipped; k += 1) {
                    await revealCell(shownCells++);
                    const said = await ask(hint(k));
                    if (said) { result.lines[i].push(said); await show(said, { type: false }); }
                }
            }
        }

        // ── Finale ──
        subEl.innerHTML = "";
        const fin = document.createElement("div");
        fin.className = "cap-finale";
        const culpritUrl = comic.culprit ? await Promise.resolve(getSpriteUrl?.(comic.culprit, "neutral")).catch(() => null) : null;
        const playerUrl = await Promise.resolve(getPlayerSpriteUrl?.("determined")).catch(() => null)
            || await Promise.resolve(getPlayerSpriteUrl?.("neutral")).catch(() => null);
        fin.innerHTML = `<div class="cap-burst"></div><div class="cap-sparks"></div>
            ${culpritUrl ? `<div class="cap-culprit is-sil"><img src="${esc(culpritUrl)}" alt=""><i class="ca-a-eye l"></i><i class="ca-a-eye r"></i></div>` : ""}
            ${playerUrl ? `<div class="cap-player"><img src="${esc(playerUrl)}" alt=""></div>` : ""}`;
        stage.insertBefore(fin, root.querySelector(".cap-shade"));
        pageEl?.classList.add("is-gone");
        root.classList.add("is-finale");
        if (!skipped) {
            await wait(reduced() ? 100 : 900);
            // The white flash: the culprit's face.
            const flash = document.createElement("div");
            flash.className = "cap-flash";
            stage.appendChild(flash);
            sfx("flash");
            fin.querySelector(".cap-culprit")?.classList.remove("is-sil");
            setTimeout(() => flash.remove(), 600);
            await wait(300);
            if (self) {
                const said = await ask(`Name the culprit… (${comic.finale.replace(/\[\[|\]\]/g, "")})`);
                result.finale = said;
                await show(said || comic.finale, { type: false });
                await wait(reduced() ? 200 : 1400);
            } else {
                const len = await show(comic.finale);
                await hold(1600 + len * 30);
            }
        }

        // ── COMPLETE: the screen shatters ──
        subEl.innerHTML = "";
        if (!reduced()) {
            sfx("shatter");
            const cv = await shatterCanvas(stage, fin, { culpritUrl, playerUrl });
            fin.remove();
            if (cv) stage.appendChild(cv);
            const flash = document.createElement("div");
            flash.className = "cap-flash";
            stage.appendChild(flash);
            setTimeout(() => flash.remove(), 600);
        } else fin.remove();
        const done = document.createElement("div");
        done.className = "cap-complete";
        done.textContent = "Complete";
        stage.appendChild(done);
        sfx("complete");
        await wait(reduced() ? 600 : 1700);
        stage.querySelectorAll(".cap-shards, .cap-complete, .cap-page").forEach((n) => { n.__stop?.(); n.remove(); });
        await wait(200);
        return result;
    } finally {
        release();
        window.removeEventListener("keydown", onKey, true);
        // The black stays a moment: the pull-in fades in from it.
        setTimeout(() => root.remove(), 150);
    }
}

// The finale breaks like glass: the scene is painted once on a canvas, cut
// along a crack web (vfx/nsdRefute.js crackWeb) and the shards fly out,
// tumbling, in a requestAnimationFrame loop. Cheap enough for any machine.
async function shatterCanvas(stage, fin, { culpritUrl, playerUrl }) {
    const W = Math.max(1, stage.clientWidth), H = Math.max(1, stage.clientHeight);
    const scene = document.createElement("canvas");
    scene.width = W; scene.height = H;
    const g = scene.getContext("2d");
    if (!g) return null;
    // Background: the purple burst with rays.
    const cx = W * 0.4, cy = H * 0.46;
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(W, H) * 0.6);
    grad.addColorStop(0, "#f3ecff"); grad.addColorStop(0.14, "#9c6bff"); grad.addColorStop(0.4, "#4a24b8"); grad.addColorStop(0.78, "#120838");
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    g.fillStyle = "rgba(255,255,255,0.16)";
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 26) {
        g.beginPath(); g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(a) * W * 2, cy + Math.sin(a) * W * 2);
        g.lineTo(cx + Math.cos(a + 0.025) * W * 2, cy + Math.sin(a + 0.025) * W * 2);
        g.fill();
    }
    // The two figures, where the finale had them.
    const load = (src) => new Promise((r) => { if (!src) return r(null); const im = new Image(); im.onload = () => r(im); im.onerror = () => r(null); im.src = src; });
    const [ci, pi] = await Promise.all([load(culpritUrl), load(playerUrl)]);
    const sr = stage.getBoundingClientRect();
    for (const [im, sel] of [[ci, ".cap-culprit img"], [pi, ".cap-player img"]]) {
        const el = fin.querySelector(sel);
        if (!im || !el) continue;
        const r = el.getBoundingClientRect();
        try { g.drawImage(im, r.left - sr.left, r.top - sr.top, r.width, r.height); } catch { /* ignore */ }
    }
    const web = crackWeb(W, H, W * 0.5, H * 0.46);
    const shards = web.shards.map((s) => ({
        ...s,
        vx: Math.cos(s.dir) * (0.25 + s.ring * 0.11) * W,
        vy: Math.sin(s.dir) * (0.25 + s.ring * 0.11) * H,
        spin: (Math.random() - 0.5) * 3,
        delay: 80 + s.ring * 28,
    }));
    const cv = document.createElement("canvas");
    cv.className = "cap-shards";
    cv.width = W; cv.height = H;
    cv.style.width = "100%"; cv.style.height = "100%";
    const c = cv.getContext("2d");
    const t0 = performance.now();
    const DUR = 1300;
    let raf = 0;
    const frame = (now) => {
        const t = now - t0;
        c.clearRect(0, 0, W, H);
        for (const s of shards) {
            const k = Math.min(1, Math.max(0, (t - s.delay) / DUR));
            if (k >= 1) continue;
            const e = 1 - (1 - k) ** 3;
            c.save();
            c.globalAlpha = 1 - k * k;
            c.translate(s.cx + s.vx * e, s.cy + s.vy * e + H * 0.25 * k * k);
            c.rotate(s.spin * e);
            c.scale(1 - 0.15 * e, 1 - 0.15 * e);
            c.translate(-s.cx, -s.cy);
            c.beginPath();
            s.pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
            c.closePath();
            c.save(); c.clip(); c.drawImage(scene, 0, 0); c.restore();
            c.strokeStyle = "rgba(255,255,255,0.85)"; c.lineWidth = 1.2; c.stroke();
            c.restore();
        }
        if (t < DUR + 400) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    cv.__stop = () => cancelAnimationFrame(raf);
    return cv;
}

export { renderPanelArt };
