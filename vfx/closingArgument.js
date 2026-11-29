// vfx/closingArgument.js
//
// Closing Argument (Danganronpa V3): the comic minigame, the explanation
// choice screen and the text dialogs that follow it. The rules live in
// trial/closingArgument.js; the playback in vfx/closingArgumentPlayback.js.
//
// The comic's pages each have one pink blank with a question; the player
// picks the right panel from the stock (left) and places it. A right panel
// snaps in with a check; a wrong one costs a heart and bounces back. Locked
// panels open after enough right answers. Styles:
// styles/systems/trial/closing-argument.css.

import { createPlayState, placePanel, isLocked, rightNeeded, isPlaced, nextOpenPage } from "../trial/closingArgument.js";
import { promptMinigameTutorial } from "../core/onboarding/minigameGuides.js";
import { beginMinigame } from "../core/skip/skipRegistry.js";
import { ensureBrushFont } from "./nsdRefute.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reducedMotion = () => { try { return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { return false; } };

// ── Panel art ──────────────────────────────────────────────────────────
// `resolved` is what resolveArt() found: { bg, item, gen, sprites: [{ name, url, silhouette }] }.
// `unmask` shows the culprit's face (the playback's finale).
export function renderArt(art = {}, resolved = {}, { caption = "", unmask = false } = {}) {
    const kind = art.kind || "text";
    const parts = [];
    if (resolved.gen) {
        parts.push(`<img class="ca-art-gen" src="${esc(resolved.gen)}" alt="">`);
    } else {
        if (resolved.bg) parts.push(`<img class="ca-art-bg" src="${esc(resolved.bg)}" alt="">`);
        if (kind === "sprite" || kind === "silhouette") {
            const sprites = (resolved.sprites || []).filter((s) => s.url);
            if (sprites.length) {
                parts.push(`<div class="ca-art-sprites">${sprites.map((s) =>
                    `<img class="ca-art-sprite${s.silhouette && !unmask ? " is-silhouette" : ""}" src="${esc(s.url)}" alt="">`).join("")}</div>`);
            } else if (kind === "silhouette") {
                parts.push('<div class="ca-art-shadow"></div><div class="ca-art-eye" style="left:44%;top:22%"></div><div class="ca-art-eye" style="left:52%;top:22%"></div>');
            } else {
                parts.push(`<div class="ca-art-word">${esc(art.ref)}</div>`);
            }
        } else if (kind === "item") {
            parts.push(resolved.item ? `<img class="ca-art-item" src="${esc(resolved.item)}" alt="">` : `<div class="ca-art-word">${esc(art.ref)}</div>`);
        } else if (kind === "location" && !resolved.bg) {
            parts.push(`<div class="ca-art-word">${esc(art.ref)}</div>`);
        } else if (kind === "text" && !caption) {
            parts.push(`<div class="ca-art-word">${esc(art.ref || "")}</div>`);
        }
    }
    if (caption) parts.push(`<div class="ca-caption">${esc(caption)}</div>`);
    return `<div class="ca-art kind-${esc(kind)}">${parts.join("")}</div>`;
}

// Resolve every frame's and panel's art once (in parallel), kept on the art
// object as `_resolved` so the playback reuses it.
export async function resolveComicArt(comic, resolveArt) {
    const arts = [];
    for (const p of comic.pages) for (const f of p.frames) arts.push(f.art);
    for (const p of comic.panels) arts.push(p.art);
    await Promise.all(arts.map(async (a) => {
        if (a._resolved) return;
        try { a._resolved = (await resolveArt?.(a)) || {}; } catch { a._resolved = {}; }
    }));
    return comic;
}

export function createClosingArgumentController({
    playBgm = null,
    pauseCurrentBgm = null,
    resumeCurrentBgm = null,
    playSfx = null,          // (name) => void: 'right' | 'wrong' | 'locked' | 'unlock' | 'page' | 'select' | 'start' | 'win'
    getPlayerSpriteUrl = null,
    onStart = null,
    onEnd = null,
} = {}) {
    let active = null;

    async function run({ comic, hearts = 5, time = 0, skipIntro = false, tutorial = true } = {}) {
        if (active || !comic?.pages?.length) return null;
        active = true;
        const totalTime = Math.max(60, Number(time) || comic.pages.length * 40);
        if (tutorial) await promptMinigameTutorial("closingArgument");
        await ensureBrushFont().catch(() => false);
        onStart?.();
        pauseCurrentBgm?.();
        try { playBgm?.(); } catch { /* ignore */ }
        try {
            for (;;) {
                const result = await playRound(comic, { hearts, totalTime, skipIntro });
                if (!result || result.won || result.giveUp) return result;
                skipIntro = true; // retry
            }
        } finally {
            active = null;
            try { resumeCurrentBgm?.(); } catch { /* ignore */ }
            onEnd?.();
        }
    }

    function playRound(comic, { hearts, totalTime, skipIntro }) {
        return new Promise((resolve) => {
            const state = createPlayState(comic, { hearts });
            const root = document.createElement("div");
            root.className = "ca-root";
            root.setAttribute("role", "application");
            root.setAttribute("aria-label", "Closing Argument");
            document.body.appendChild(root);
            requestAnimationFrame(() => root.classList.add("is-on"));

            let page = 0;
            let sel = 0;               // index into stock order
            let paused = true;
            let left = totalTime * 1000;
            let last = performance.now();
            let raf = 0;
            let finished = false;
            // The stock in a shuffled order, so its order never gives the
            // answers away (kept between retries of the same comic).
            if (!comic._stockOrder || comic._stockOrder.length !== comic.panels.length) {
                const ids = comic.panels.map((p) => p.id);
                for (let i = ids.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
                comic._stockOrder = ids;
            }
            const stock = comic._stockOrder.map((id) => comic.panels.find((p) => p.id === id)).filter(Boolean);

            const sfx = (n) => { try { playSfx?.(n); } catch { /* ignore */ } };

            const finish = (value) => {
                if (finished) return;
                finished = true;
                cancelAnimationFrame(raf);
                window.removeEventListener("keydown", onKey, true);
                endSession?.();
                root.classList.remove("is-on");
                setTimeout(() => root.remove(), 350);
                resolve(value);
            };
            const endSession = beginMinigame({ label: "THE CLOSING ARGUMENT", abort: () => finish(null) });

            root.innerHTML = `
                <div class="ca-topbar"></div>
                <div class="ca-banner">Closing Argument</div>
                <div class="ca-pagestrip">
                    <button class="ca-pagearrow prev" aria-label="Previous page"></button>
                    <div class="ca-thumbs"></div>
                    <button class="ca-pagearrow next" aria-label="Next page"></button>
                </div>
                <div class="ca-pageno"></div>
                <div class="ca-stock"><div class="ca-stock-label">Stock</div><div class="ca-stock-arrow"></div><div class="ca-stock-grid"></div></div>
                <div class="ca-stage"><div class="ca-page"></div></div>
                <div class="ca-card"><div class="ca-card-thumbwrap"><div class="ca-card-thumb"></div><div class="ca-card-tag">Panel</div></div><div class="ca-card-name"></div></div>
                <div class="ca-status"><div class="ca-hearts"></div><div class="ca-time"></div></div>
                <div class="ca-hint">↑↓ panel · ←→ / Q E page · Enter place · Esc leave</div>`;
            const $ = (s) => root.querySelector(s);
            const thumbsEl = $(".ca-thumbs"), pageEl = $(".ca-page"), stockEl = $(".ca-stock-grid");
            const cardEl = $(".ca-card"), heartsEl = $(".ca-hearts"), timeEl = $(".ca-time"), pagenoEl = $(".ca-pageno");

            const current = () => stock[sel];

            function renderThumbs() {
                thumbsEl.innerHTML = comic.pages.map((_, i) =>
                    `<div class="ca-thumb ${state.placed[i] ? "is-done" : "is-open"}${i === page ? " is-current" : ""}" data-page="${i}"></div>`).join("");
                pagenoEl.innerHTML = `<small>No.</small>${String(page + 1).padStart(2, "0")}<b>/${String(comic.pages.length).padStart(2, "0")}</b>`;
            }
            function renderStock() {
                stockEl.innerHTML = stock.map((p, i) => {
                    const cls = isPlaced(state, p.id) ? "is-placed" : isLocked(comic, state, p.id) ? "is-locked" : "is-avail";
                    return `<div class="ca-chip ${cls}${i === sel ? " is-current" : ""}" data-i="${i}" title="${esc(isLocked(comic, state, p.id) ? "Locked" : p.name)}"></div>`;
                }).join("");
            }
            function renderCard() {
                const p = current();
                const locked = isLocked(comic, state, p.id);
                const placed = isPlaced(state, p.id);
                cardEl.classList.toggle("is-locked", locked);
                cardEl.classList.toggle("is-placed", placed);
                $(".ca-card-thumb").innerHTML = locked ? '<div class="ca-art kind-text"></div>' : renderArt(p.art, p.art._resolved);
                const need = rightNeeded(comic, state, p.id);
                $(".ca-card-name").textContent = locked ? `In ${need} more right answer${need === 1 ? "" : "s"}, the lock will be released.` : p.name;
            }
            function renderPage() {
                const pg = comic.pages[page];
                const cells = pg.frames.map((f) => ({ frame: f }));
                const at = Math.min(cells.length, page % (cells.length + 1));
                cells.splice(at, 0, { blank: true });
                const shown = cells.slice(0, 4);
                pageEl.className = `ca-page layout-${Math.max(2, shown.length)}`;
                const solvedId = state.placed[page];
                const solved = solvedId ? comic.panels.find((p) => p.id === solvedId) : null;
                pageEl.innerHTML = shown.map((c) => {
                    if (!c.blank) return `<div class="ca-frame">${renderArt(c.frame.art, c.frame.art._resolved, { caption: c.frame.caption })}</div>`;
                    if (solved) return `<div class="ca-frame is-solved" data-blank="1">${renderArt(solved.art, solved.art._resolved, { caption: solved.name })}</div>`;
                    return `<div class="ca-frame is-blank" data-blank="1"><div class="ca-q-mark">?</div></div>`;
                }).join("") + (solved ? "" : `<div class="ca-question">${esc(pg.blank.question)}</div>`);
            }
            function renderHearts(pop = false) {
                const max = Math.max(hearts, state.hearts);
                heartsEl.innerHTML = Array.from({ length: max }, (_, i) =>
                    `<span class="${i < state.hearts ? "" : "lost"}${pop && i === state.hearts ? " ca-heart-pop" : ""}">♥</span>`).join("");
            }
            function renderTime() {
                const ms = Math.max(0, left);
                const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, cs = Math.floor(ms % 1000);
                timeEl.innerHTML = `<small>TIME</small>${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}:${String(cs).padStart(3, "0")}`;
                timeEl.classList.toggle("is-urgent", ms < 20000);
            }
            function renderAll() { renderThumbs(); renderStock(); renderCard(); renderPage(); renderHearts(); renderTime(); }

            function goPage(i, { anim = true } = {}) {
                const n = comic.pages.length;
                const next = ((i % n) + n) % n;
                if (next === page) return;
                page = next;
                sfx("page");
                if (anim && !reducedMotion()) {
                    pageEl.classList.add("ca-turn");
                    setTimeout(() => { renderPage(); renderThumbs(); pageEl.classList.remove("ca-turn"); }, 180);
                } else { renderPage(); renderThumbs(); }
            }
            function select(i) {
                if (!stock.length) return;
                sel = ((i % stock.length) + stock.length) % stock.length;
                sfx("select");
                renderStock(); renderCard();
            }
            function ringAt(el, right) {
                const r = el?.getBoundingClientRect?.();
                if (!r) return;
                const ring = document.createElement("div");
                ring.className = `ca-ring${right ? " is-right" : ""}`;
                ring.style.left = `${r.left + r.width / 2}px`;
                ring.style.top = `${r.top + r.height / 2}px`;
                document.body.appendChild(ring);
                setTimeout(() => ring.remove(), 700);
            }
            function toast(text) {
                const t = document.createElement("div");
                t.className = "ca-toast";
                t.textContent = text;
                root.appendChild(t);
                setTimeout(() => t.remove(), 2300);
            }

            function place(panelId = current()?.id, pageIndex = page) {
                if (paused || finished || !panelId) return;
                const blankEl = pageEl.querySelector("[data-blank]");
                const r = placePanel(comic, state, panelId, pageIndex);
                if (r.reason === "locked" || r.reason === "used" || r.reason === "filled") {
                    sfx("locked");
                    cardEl.classList.remove("ca-nudge"); void cardEl.offsetWidth; cardEl.classList.add("ca-nudge");
                    if (r.reason === "used") toast("That panel is already in the comic.");
                    return;
                }
                if (r.wrong) {
                    sfx("wrong");
                    ringAt(blankEl, false);
                    root.classList.remove("ca-shake"); void root.offsetWidth; root.classList.add("ca-shake");
                    cardEl.classList.remove("ca-bounce"); void cardEl.offsetWidth; cardEl.classList.add("ca-bounce");
                    renderHearts(true);
                    if (r.dead) return lose("OUT OF INFLUENCE");
                    return;
                }
                if (!r.ok) return;
                sfx("right");
                ringAt(blankEl, true);
                if (r.unlocked.length) { sfx("unlock"); toast("The lock has been released!"); }
                renderAll();
                if (r.done) return win();
                // Move on to the next open page, and a free panel.
                setTimeout(() => {
                    if (finished || paused) return;
                    const np = nextOpenPage(state, page + 1);
                    if (np >= 0) goPage(np);
                    const free = stock.findIndex((p, i) => i >= sel && !isPlaced(state, p.id) && !isLocked(comic, state, p.id));
                    const any = free >= 0 ? free : stock.findIndex((p) => !isPlaced(state, p.id) && !isLocked(comic, state, p.id));
                    if (any >= 0 && any !== sel) { sel = any; renderStock(); renderCard(); }
                }, 650);
            }

            async function win() {
                paused = true;
                sfx("win");
                await wait(500);
                const url = await Promise.resolve(getPlayerSpriteUrl?.("determined")).catch(() => null)
                    || await Promise.resolve(getPlayerSpriteUrl?.("neutral")).catch(() => null);
                const cut = document.createElement("div");
                cut.className = "ca-cutin";
                cut.innerHTML = `${url ? `<img src="${esc(url)}" alt="">` : ""}<div class="ca-cutin-text">It all fits together!</div>`;
                root.appendChild(cut);
                await wait(reducedMotion() ? 600 : 1700);
                finish({ won: true, wrong: state.wrong, hearts: state.hearts, timeLeft: Math.round(left / 1000) });
            }

            let lost = false;
            function lose(title) {
                if (finished || lost) return;
                lost = true;
                paused = true;
                sfx("lose");
                const end = document.createElement("div");
                end.className = "ca-end";
                end.innerHTML = `<div class="ca-end-title">${esc(title)}</div>
                    <div class="ca-btns"><button class="ca-btn primary" data-act="retry">RETRY</button><button class="ca-btn" data-act="leave">GIVE UP</button></div>`;
                root.appendChild(end);
                end.querySelector('[data-act="retry"]').focus();
                end.addEventListener("click", (ev) => {
                    const act = ev.target?.closest?.("[data-act]")?.dataset.act;
                    if (act === "retry") finish({ won: false, retry: true });
                    else if (act === "leave") finish({ won: false, giveUp: true });
                });
            }

            function tick(now) {
                if (finished) return;
                const dt = now - last;
                last = now;
                if (!paused) {
                    left -= dt;
                    renderTime();
                    if (left <= 0) { left = 0; renderTime(); lose("TIME'S UP"); }
                }
                raf = requestAnimationFrame(tick);
            }

            function onKey(ev) {
                if (finished || paused) return;
                if (ev.target?.closest?.("input, textarea, select")) return;
                const k = ev.key;
                const handled = (() => {
                    if (k === "ArrowUp" || k === "w" || k === "W") return select(sel - 1), true;
                    if (k === "ArrowDown" || k === "s" || k === "S") return select(sel + 1), true;
                    if (k === "ArrowLeft" || k === "q" || k === "Q" || k === "a" || k === "A") return goPage(page - 1), true;
                    if (k === "ArrowRight" || k === "e" || k === "E" || k === "d" || k === "D") return goPage(page + 1), true;
                    if (k === "Enter" || k === " ") return place(), true;
                    return false;
                })();
                if (handled) { ev.preventDefault(); ev.stopPropagation(); }
            }

            // Mouse: chips, thumbnails, arrows, the blank, the wheel, dragging the card.
            root.addEventListener("click", (ev) => {
                const t = ev.target;
                const chip = t.closest?.(".ca-chip");
                if (chip) return select(Number(chip.dataset.i));
                const th = t.closest?.(".ca-thumb");
                if (th) return goPage(Number(th.dataset.page));
                if (t.closest?.(".ca-pagearrow.prev")) return goPage(page - 1);
                if (t.closest?.(".ca-pagearrow.next")) return goPage(page + 1);
                if (t.closest?.(".ca-frame.is-blank, .ca-question")) return place();
            });
            root.addEventListener("wheel", (ev) => {
                if (paused) return;
                ev.preventDefault();
                if (ev.target.closest?.(".ca-stage")) goPage(page + (ev.deltaY > 0 ? 1 : -1));
                else select(sel + (ev.deltaY > 0 ? 1 : -1));
            }, { passive: false });
            cardEl.addEventListener("pointerdown", (ev) => {
                if (paused || isLocked(comic, state, current().id) || isPlaced(state, current().id)) return;
                ev.preventDefault();
                const ghost = document.createElement("div");
                ghost.className = "ca-drag-ghost";
                ghost.innerHTML = renderArt(current().art, current().art._resolved);
                document.body.appendChild(ghost);
                const move = (e) => {
                    ghost.style.left = `${e.clientX}px`; ghost.style.top = `${e.clientY}px`;
                    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".ca-frame.is-blank");
                    pageEl.querySelector(".ca-frame.is-blank")?.classList.toggle("is-drop", !!over);
                };
                const up = (e) => {
                    window.removeEventListener("pointermove", move);
                    window.removeEventListener("pointerup", up);
                    ghost.remove();
                    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".ca-frame.is-blank, .ca-question");
                    pageEl.querySelector(".ca-frame.is-blank")?.classList.remove("is-drop");
                    if (over) place();
                };
                move(ev);
                window.addEventListener("pointermove", move);
                window.addEventListener("pointerup", up);
            });
            window.addEventListener("keydown", onKey, true);

            // Start on the first available panel.
            sel = Math.max(0, stock.findIndex((p) => !isLocked(comic, state, p.id)));
            renderAll();
            raf = requestAnimationFrame(tick);

            (async () => {
                if (!skipIntro) {
                    const title = document.createElement("div");
                    title.className = "ca-title";
                    title.innerHTML = '<div class="ca-title-word">Closing</div><div class="ca-title-word">Argument</div>';
                    root.appendChild(title);
                    sfx("start");
                    await Promise.race([wait(reducedMotion() ? 500 : 1900), new Promise((r) => title.addEventListener("click", r, { once: true }))]);
                    title.remove();
                }
                if (finished) return;
                last = performance.now();
                paused = false;
            })();
        });
    }

    return { run, isActive: () => !!active };
}

// ── Explanation choice ─────────────────────────────────────────────────
// Who explains (me / ai) and how it's sent (chat / note). Resolves
// { writer, delivery, dontAsk } or null when dismissed.
export function showExplanationChoice({ writer = "me", delivery = "chat", replies = 3 } = {}) {
    return new Promise((resolve) => {
        const box = document.createElement("div");
        box.className = "ca-choice";
        box.innerHTML = `
            <div class="ca-choice-box" role="dialog" aria-label="Closing argument">
                <div class="ca-choice-title">This is the truth!</div>
                <div class="ca-choice-sub">How does your closing argument reach the courtroom?</div>
                <div class="ca-choice-row"><div class="ca-choice-label">WHO EXPLAINS</div><div class="ca-opts" data-group="writer">
                    <button class="ca-opt" data-v="me"><b>I'll explain it myself</b><span>You write the whole case in your own words.</span></button>
                    <button class="ca-opt" data-v="ai"><b>Summarize it for me</b><span>The AI writes it in your voice from the comic. You can edit it first.</span></button>
                </div></div>
                <div class="ca-choice-row"><div class="ca-choice-label">HOW IT'S SENT</div><div class="ca-opts" data-group="delivery">
                    <button class="ca-opt" data-v="chat"><b>As my message in chat</b><span>Posted as your message; the class reacts to it.</span></button>
                    <button class="ca-opt" data-v="note"><b>As a hidden note</b><span>Not posted. The next ${Number(replies) || 3} replies know the whole case, and it's your turn to speak.</span></button>
                </div></div>
                <div class="ca-choice-foot">
                    <label class="ca-check"><input type="checkbox" class="ca-dontask"> Don't ask again (change it in Settings)</label>
                    <button class="ca-btn primary" data-act="go">CONTINUE</button>
                </div>
            </div>`;
        document.body.appendChild(box);
        const pick = { writer, delivery };
        const paint = () => box.querySelectorAll(".ca-opts").forEach((g) =>
            g.querySelectorAll(".ca-opt").forEach((o) => o.classList.toggle("is-on", o.dataset.v === pick[g.dataset.group])));
        paint();
        const done = (v) => { window.removeEventListener("keydown", onKey, true); box.remove(); resolve(v); };
        const onKey = (ev) => {
            if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); done(null); }
        };
        window.addEventListener("keydown", onKey, true);
        box.addEventListener("click", (ev) => {
            const opt = ev.target.closest?.(".ca-opt");
            if (opt) { pick[opt.closest(".ca-opts").dataset.group] = opt.dataset.v; paint(); return; }
            if (ev.target.closest?.('[data-act="go"]')) done({ ...pick, dontAsk: !!box.querySelector(".ca-dontask")?.checked });
        });
        box.querySelector('[data-act="go"]').focus();
    });
}

// A text box for the argument (write your own, or edit the AI's).
// Resolves the text, or null when cancelled. `regenerate` adds a button
// that replaces the text with a new draft.
export function showArgumentEditor({ title = "Your closing argument", text = "", placeholder = "", confirmLabel = "SEND", regenerate = null } = {}) {
    return new Promise((resolve) => {
        const box = document.createElement("div");
        box.className = "ca-choice";
        box.innerHTML = `
            <div class="ca-choice-box" role="dialog" aria-label="${esc(title)}">
                <div class="ca-choice-title">${esc(title)}</div>
                <textarea class="ca-text" placeholder="${esc(placeholder)}"></textarea>
                <div class="ca-choice-foot">
                    <div class="ca-btns">${regenerate ? '<button class="ca-btn" data-act="regen">REWRITE</button>' : ""}<button class="ca-btn" data-act="cancel">CANCEL</button></div>
                    <button class="ca-btn primary" data-act="ok">${esc(confirmLabel)}</button>
                </div>
            </div>`;
        document.body.appendChild(box);
        const ta = box.querySelector(".ca-text");
        ta.value = text;
        const done = (v) => { box.remove(); resolve(v); };
        box.addEventListener("click", async (ev) => {
            const act = ev.target.closest?.("[data-act]")?.dataset.act;
            if (act === "cancel") done(null);
            else if (act === "ok") { const v = ta.value.trim(); if (v) done(v); else ta.focus(); }
            else if (act === "regen" && regenerate) {
                const btn = ev.target.closest("[data-act]");
                btn.disabled = true; btn.textContent = "WRITING…";
                try { const t = await regenerate(); if (t) ta.value = t; } finally { btn.disabled = false; btn.textContent = "REWRITE"; }
            }
        });
        ta.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); done(null); } });
        ta.focus();
    });
}
