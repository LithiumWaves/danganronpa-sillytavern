// vfx/closingArgument.js
//
// Closing Argument (Danganronpa V3): the comic minigame and the screen that
// picks how the explanation is given. The rules live in
// trial/closingArgument.js, the drawing kit in vfx/closingArgumentArt.js,
// the explanation (the playback) in vfx/closingArgumentPlayback.js.
//
// The look follows the V3 HUD: a white paint-splat "Closing Argument"
// banner, the blue PAGE band with page thumbnails, the yellow "No.01/10"
// tag, the comic page in perspective with the previous one behind it, the
// blue STOCK arrow, the PANEL photo card and its parchment name box, the
// hearts on a white burst and the pink TIME. Placing a panel throws a white
// card at the blank; a right one turns pink with a check under a red neon
// ring, a wrong one cracks, flies back and breaks a heart.
// Styles: styles/systems/trial/closing-argument.css.

import { createPlayState, placePanel, isLocked, rightNeeded, isPlaced, nextOpenPage, pickPageLayout, EXPLAIN_MODES } from "../trial/closingArgument.js";
import { promptMinigameTutorial } from "../core/onboarding/minigameGuides.js";
import { beginMinigame } from "../core/skip/skipRegistry.js";
import { ensureBrushFont } from "./nsdRefute.js";
import { esc, splatSvg, burstSvg, heartHtml, STOCK_ARROW, zigSvg, CHAINS, CHECK, renderPanelArt, renderPage } from "./closingArgumentArt.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reducedMotion = () => { try { return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { return false; } };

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

// The V3 title card: a torn white splat with a cyan spray, the words
// written in black brush strokes, letter by letter. Resolves when done
// (a click skips).
export async function playTitleCard(host, lines, { hold = 900, seed = 7 } = {}) {
    const card = document.createElement("div");
    card.className = "ca-titlecard";
    card.innerHTML = `<div class="ca-titlecard-splat" style="background-image:${splatSvg({ seed })}"></div>
        <div class="ca-titlecard-words">${lines.map((l, i) => `<div class="ca-titlecard-line l${i}">${[...l].map((ch, k) => `<span style="--k:${k}">${esc(ch)}</span>`).join("")}</div>`).join("")}</div>`;
    host.appendChild(card);
    let skip = null;
    const skipped = new Promise((r) => { skip = r; card.addEventListener("click", r, { once: true }); });
    const letters = lines.reduce((n, l) => n + l.length, 0);
    await Promise.race([wait(reducedMotion() ? 300 : 260 + letters * 70 + hold), skipped]);
    card.classList.add("is-out");
    await wait(reducedMotion() ? 0 : 220);
    card.remove();
    void skip;
}

export function createClosingArgumentController({
    playBgm = null,
    pauseCurrentBgm = null,
    resumeCurrentBgm = null,
    playSfx = null,          // (name) => void: right | wrong | locked | unlock | page | select | start | win | lose | throw | ring
    onStart = null,
    onEnd = null,
} = {}) {
    let active = null;

    async function run({ comic, hearts = 5, time = 0, skipIntro = false, tutorial = true } = {}) {
        if (active || !comic?.pages?.length) return null;
        active = true;
        const totalTime = Math.max(60, Number(time) || comic.pages.length * 40);
        try {
            if (tutorial) await promptMinigameTutorial("closingArgument");
            await ensureBrushFont().catch(() => false);
            onStart?.();
            pauseCurrentBgm?.();
            try { playBgm?.(); } catch { /* ignore */ }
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
            const sfx = (n) => { try { playSfx?.(n); } catch { /* ignore */ } };
            const root = document.createElement("div");
            root.className = "ca-root is-intro";
            root.setAttribute("role", "application");
            root.setAttribute("aria-label", "Closing Argument");
            document.body.appendChild(root);

            // The stock in a shuffled order (kept between retries), so it
            // never gives the answers away.
            if (!comic._stockOrder || comic._stockOrder.length !== comic.panels.length) {
                const ids = comic.panels.map((p) => p.id);
                for (let i = ids.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
                comic._stockOrder = ids;
            }
            const stock = comic._stockOrder.map((id) => comic.panels.find((p) => p.id === id)).filter(Boolean);
            const panelById = (id) => comic.panels.find((p) => p.id === id) || null;

            let page = 0;
            let sel = Math.max(0, stock.findIndex((p) => !isLocked(comic, state, p.id)));
            let paused = true;
            let busy = false;
            let left = totalTime * 1000;
            let last = performance.now();
            let raf = 0;
            let finished = false;

            const finish = (value) => {
                if (finished) return;
                finished = true;
                cancelAnimationFrame(raf);
                window.removeEventListener("keydown", onKey, true);
                endSession?.();
                root.classList.add("is-leaving");
                setTimeout(() => root.remove(), value?.won ? 0 : 320);
                resolve(value);
            };
            const endSession = beginMinigame({ label: "THE CLOSING ARGUMENT", abort: () => finish(null) });

            root.innerHTML = `
                <div class="ca-stage">
                    <div class="ca-bgart"></div>
                    <div class="ca-hud">
                        <div class="ca-band"><div class="ca-band-page">PAGE</div><div class="ca-thumbs"><div class="ca-thumbrow"></div></div></div>
                        <div class="ca-banner" style="background-image:${splatSvg({ seed: 11, ink: true })}"><span>Closing Argument</span></div>
                        <div class="ca-no"><i>No.</i><b class="ca-no-n">01</b><em class="ca-no-of">/10</em></div>
                        <div class="ca-prevpage"></div>
                        <div class="ca-book"><div class="ca-pagehold"></div></div>
                        <div class="ca-stock" style="background-image:${STOCK_ARROW}"><div class="ca-stock-grid"></div><div class="ca-stock-label">STOCK</div></div>
                        <div class="ca-card">
                            <div class="ca-card-photo"><div class="ca-card-art"></div><div class="ca-card-chains" style="background-image:${CHAINS}"></div></div>
                            <div class="ca-card-zig" style="background-image:${zigSvg()}"></div>
                            <div class="ca-card-name"><span></span></div>
                            <div class="ca-card-tag" style="background-image:${burstSvg({ seed: 5 })}"><span>PANEL</span></div>
                        </div>
                        <div class="ca-status">
                            <div class="ca-hearts" style="background-image:${burstSvg({ seed: 9, spikes: 30 })}"></div>
                            <div class="ca-time"><span class="ca-time-label">TIME</span><span class="ca-time-digits"></span></div>
                        </div>
                        <div class="ca-question"><div class="ca-question-zig" style="background-image:${zigSvg("#e8178a", "#fff")}"></div><span></span></div>
                        <div class="ca-reticle"><i></i></div>
                        <div class="ca-keys">↑↓ panel · Q / E page · Enter place · Esc leave</div>
                    </div>
                    <div class="ca-dim"></div>
                </div>`;
            const $ = (s) => root.querySelector(s);
            const stage = $(".ca-stage");
            const els = {
                thumbrow: $(".ca-thumbrow"), noN: $(".ca-no-n"), noOf: $(".ca-no-of"), prev: $(".ca-prevpage"),
                pagehold: $(".ca-pagehold"), stock: $(".ca-stock-grid"), card: $(".ca-card"), cardArt: $(".ca-card-art"),
                cardName: $(".ca-card-name span"), hearts: $(".ca-hearts"), time: $(".ca-time-digits"), question: $(".ca-question"),
                questionText: $(".ca-question span"), reticle: $(".ca-reticle"), bgart: $(".ca-bgart"), dim: $(".ca-dim"),
            };
            const current = () => stock[sel];
            const pad = (n) => String(n).padStart(2, "0");

            // ── Rendering ──
            const pageHtml = (i, opts = {}) => renderPage(comic, i, { solved: panelById(state.placed[i]), captions: true, ...opts });
            function renderThumbs() {
                els.thumbrow.innerHTML = comic.pages.map((_, i) => `
                    <div class="ca-thumb${i === page ? " is-current" : ""}${state.placed[i] ? " is-done" : ""}${i < page ? " is-past" : ""}" data-page="${i}">
                        ${i === page ? '<b class="ca-thumb-arrow prev">Q</b>' : ""}
                        <div class="ca-thumb-page">${renderPage(comic, i, { solved: panelById(state.placed[i]), sfx: false })}</div>
                        ${i === page ? '<b class="ca-thumb-arrow next">E</b>' : ""}
                    </div>`).join("");
                // Keep the current page under the band's frame.
                const cur = els.thumbrow.children[page];
                if (cur) els.thumbrow.style.transform = `translateX(${-(cur.offsetLeft + cur.offsetWidth / 2)}px)`;
                els.noN.textContent = pad(page + 1);
                els.noOf.textContent = `/${pad(comic.pages.length)}`;
            }
            function renderStock() {
                els.stock.innerHTML = stock.map((p, i) => {
                    const st = isPlaced(state, p.id) ? "is-placed" : isLocked(comic, state, p.id) ? "is-locked" : "is-avail";
                    return `<div class="ca-chip ${st}${i === sel ? " is-current" : ""}" data-i="${i}">${st === "is-locked" ? "" : renderPanelArt(p.art, p.art._resolved, { sfx: false })}</div>`;
                }).join("");
                els.stock.querySelector(".is-current")?.scrollIntoView?.({ block: "nearest" });
            }
            function renderCard() {
                const p = current();
                if (!p) return;
                const locked = isLocked(comic, state, p.id);
                const placed = isPlaced(state, p.id);
                els.card.classList.toggle("is-locked", locked);
                els.card.classList.toggle("is-placed", placed);
                els.cardArt.innerHTML = locked ? "" : renderPanelArt(p.art, p.art._resolved, { sfx: false });
                const need = rightNeeded(comic, state, p.id);
                els.cardName.textContent = locked ? `In ${need} more right answer(s), the lock will be released.` : p.name;
            }
            function blankEl() { return els.pagehold.querySelector(".ca-cell.is-blank"); }
            function placeQuestion() {
                const solved = !!state.placed[page];
                els.question.classList.toggle("is-on", !solved && !paused);
                els.reticle.classList.toggle("is-on", !solved && !paused);
                const b = blankEl();
                if (!b || solved) return;
                els.questionText.textContent = comic.pages[page].blank.question;
                const s = stage.getBoundingClientRect();
                const r = b.getBoundingClientRect();
                const cx = r.left + r.width / 2 - s.left, cy = r.top + r.height / 2 - s.top;
                els.reticle.style.left = `${cx}px`;
                els.reticle.style.top = `${cy}px`;
                // The bubble sits beside the blank, toward the middle of the page.
                const toLeft = cx > s.width * 0.62;
                els.question.classList.toggle("tail-right", toLeft);
                const qw = els.question.offsetWidth || s.width * 0.34;
                const x = toLeft ? cx - qw - s.width * 0.03 : cx + s.width * 0.03;
                const y = Math.min(s.height * 0.66, Math.max(s.height * 0.2, cy + r.height * 0.12));
                els.question.style.left = `${Math.max(s.width * 0.14, Math.min(s.width * 0.98 - qw, x))}px`;
                els.question.style.top = `${y}px`;
            }
            function renderPageNow() {
                // No act titles here: V3 shows them only in the playback.
                els.pagehold.innerHTML = `<div class="ca-sheet">${pageHtml(page)}</div>`;
                els.prev.innerHTML = page > 0 ? `<div class="ca-sheet">${pageHtml(page - 1, { sfx: false })}</div>` : "";
                els.bgart.innerHTML = pageHtml(page, { captions: false, sfx: false });
                requestAnimationFrame(placeQuestion);
            }
            function renderHearts(breakIdx = -1) {
                els.hearts.innerHTML = Array.from({ length: hearts }, (_, i) =>
                    `<span class="ca-heartwrap${i === breakIdx ? " is-breaking" : ""}">${heartHtml(i >= state.hearts && i !== breakIdx)}</span>`).join("");
            }
            function renderTime() {
                const ms = Math.max(0, left);
                const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, cs = Math.floor(ms % 1000);
                els.time.textContent = `${pad(m)}:${pad(s)}:${String(cs).padStart(3, "0")}`;
                els.time.classList.toggle("is-urgent", ms < 20000);
            }
            function renderAll() { renderThumbs(); renderStock(); renderCard(); renderPageNow(); renderHearts(); renderTime(); }

            // ── Moves ──
            async function goPage(i) {
                const n = comic.pages.length;
                const next = ((i % n) + n) % n;
                if (next === page || busy) return;
                const forward = next > page;
                page = next;
                sfx("page");
                if (!reducedMotion()) {
                    busy = true;
                    els.question.classList.remove("is-on");
                    els.reticle.classList.remove("is-on");
                    const sheet = els.pagehold.firstElementChild;
                    await sheet?.animate?.([{ transform: "none", opacity: 1 }, { transform: `translateX(${forward ? -38 : 30}%) rotateY(${forward ? 25 : -10}deg)`, opacity: 0 }],
                        { duration: 200, easing: "ease-in" })?.finished?.catch(() => {});
                    renderPageNow(); renderThumbs();
                    await els.pagehold.firstElementChild?.animate?.([{ transform: `translateX(${forward ? 30 : -30}%)`, opacity: 0 }, { transform: "none", opacity: 1 }],
                        { duration: 220, easing: "cubic-bezier(.2,.8,.3,1)" })?.finished?.catch(() => {});
                    busy = false;
                    placeQuestion();
                } else { renderPageNow(); renderThumbs(); }
            }
            function select(i) {
                if (!stock.length || busy) return;
                sel = ((i % stock.length) + stock.length) % stock.length;
                sfx("select");
                renderStock(); renderCard();
            }
            const rectIn = (el) => {
                const s = stage.getBoundingClientRect(), r = el.getBoundingClientRect();
                return { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height };
            };
            // The white card thrown from the PANEL photo to the blank.
            async function throwCard(back = false) {
                const from = rectIn($(".ca-card-photo")), to = rectIn(blankEl());
                const card = document.createElement("div");
                card.className = "ca-fly";
                stage.appendChild(card);
                const a = { x: from.x + from.w / 2, y: from.y + from.h / 2 }, b = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
                const [p0, p1] = back ? [b, a] : [a, b];
                sfx("throw");
                if (!reducedMotion()) {
                    await card.animate([
                        { transform: `translate(${p0.x}px, ${p0.y}px) translate(-50%,-50%) rotate(-18deg) scale(1)` },
                        { transform: `translate(${(p0.x + p1.x) / 2}px, ${Math.min(p0.y, p1.y) - 30}px) translate(-50%,-50%) rotate(${back ? -200 : 160}deg) scale(0.85)`, offset: 0.55 },
                        { transform: `translate(${p1.x}px, ${p1.y}px) translate(-50%,-50%) rotate(${back ? -360 : 350}deg) scale(0.7)` },
                    ], { duration: 340, easing: "cubic-bezier(.3,.6,.4,1)" }).finished.catch(() => {});
                }
                card.remove();
            }
            // Dim the stage and bloom the red neon ring on the blank.
            async function ringOn(el) {
                const r = rectIn(el);
                const ring = document.createElement("div");
                ring.className = "ca-ring";
                ring.style.left = `${r.x + r.w / 2}px`;
                ring.style.top = `${r.y + r.h / 2}px`;
                stage.appendChild(ring);
                els.dim.classList.add("is-on");
                sfx("ring");
                await wait(reducedMotion() ? 250 : 1000);
                els.dim.classList.remove("is-on");
                ring.classList.add("is-out");
                setTimeout(() => ring.remove(), 300);
            }

            async function place(panelId = current()?.id, pageIndex = page) {
                if (paused || busy || finished || !panelId) return;
                const p = panelById(panelId);
                if (isLocked(comic, state, panelId) || isPlaced(state, panelId) || state.placed[pageIndex]) {
                    sfx("locked");
                    els.card.classList.remove("is-nudge"); void els.card.offsetWidth; els.card.classList.add("is-nudge");
                    return;
                }
                busy = true;
                els.question.classList.remove("is-on");
                els.reticle.classList.remove("is-on");
                await throwCard();
                const lockedBefore = new Set(comic.panels.filter((x) => isLocked(comic, state, x.id)).map((x) => x.id));
                const r = placePanel(comic, state, panelId, pageIndex);
                const b = blankEl();
                if (r.wrong) {
                    // It lands, cracks and flies back; a heart breaks.
                    b.innerHTML = `${renderPanelArt(p.art, p.art._resolved, { sfx: false })}<div class="ca-crack"></div>`;
                    b.classList.add("is-wrong");
                    sfx("wrong");
                    root.classList.remove("is-shake"); void root.offsetWidth; root.classList.add("is-shake");
                    renderHearts(state.hearts);
                    await wait(reducedMotion() ? 200 : 520);
                    renderPageNow();
                    await throwCard(true);
                    renderHearts();
                    busy = false;
                    if (r.dead) return lose("Out of Influence");
                    placeQuestion();
                    return;
                }
                if (!r.ok) { busy = false; placeQuestion(); return; }
                sfx("right");
                renderPageNow();
                renderStock(); renderCard(); renderThumbs();
                const solvedCell = blankEl();
                solvedCell?.classList.add("is-pop");
                await ringOn(solvedCell || els.pagehold);
                if (r.unlocked.length) {
                    sfx("unlock");
                    const idx = stock.findIndex((x) => r.unlocked.includes(x.id) && lockedBefore.has(x.id));
                    if (idx >= 0) { sel = idx; renderStock(); renderCard(); els.card.classList.add("is-unchaining"); setTimeout(() => els.card.classList.remove("is-unchaining"), 700); }
                }
                busy = false;
                if (r.done) return win();
                const np = nextOpenPage(state, page + 1);
                if (np >= 0) await goPage(np);
                if (isPlaced(state, current().id) || isLocked(comic, state, current().id)) {
                    const free = stock.findIndex((x) => !isPlaced(state, x.id) && !isLocked(comic, state, x.id));
                    if (free >= 0) { sel = free; renderStock(); renderCard(); }
                }
                placeQuestion();
            }

            async function win() {
                paused = true;
                sfx("win");
                els.question.classList.remove("is-on");
                els.reticle.classList.remove("is-on");
                // Out of the HUD: a teal flash, then black.
                root.classList.add("is-done");
                await wait(reducedMotion() ? 200 : 900);
                finish({ won: true, wrong: state.wrong, hearts: state.hearts, timeLeft: Math.round(left / 1000) });
            }

            let lost = false;
            function lose(title) {
                if (finished || lost) return;
                lost = true;
                paused = true;
                sfx("lose");
                els.question.classList.remove("is-on");
                els.reticle.classList.remove("is-on");
                const end = document.createElement("div");
                end.className = "ca-end";
                end.innerHTML = `<div class="ca-end-word" style="background-image:${splatSvg({ seed: 23, fill: "#111", glow: "#ff2340" })}"><span>${esc(title)}</span></div>
                    <div class="ca-end-btns"><button class="ca-pick is-on" data-act="retry"><b>RETRY</b></button><button class="ca-pick" data-act="leave"><b>GIVE UP</b></button></div>`;
                stage.appendChild(end);
                const btns = [...end.querySelectorAll(".ca-pick")];
                let at = 0;
                const paint = () => btns.forEach((b, i) => b.classList.toggle("is-on", i === at));
                const choose = (act) => finish(act === "retry" ? { won: false, retry: true } : { won: false, giveUp: true });
                end.addEventListener("click", (ev) => { const a = ev.target.closest?.("[data-act]")?.dataset.act; if (a) choose(a); });
                endKeys = (k) => {
                    if (k === "ArrowLeft" || k === "ArrowRight" || k === "ArrowUp" || k === "ArrowDown") { at = 1 - at; paint(); return true; }
                    if (k === "Enter" || k === " ") { choose(btns[at].dataset.act); return true; }
                    return false;
                };
            }
            let endKeys = null;

            function tick(now) {
                if (finished) return;
                const dt = now - last;
                last = now;
                if (!paused) {
                    left -= dt;
                    renderTime();
                    if (left <= 0) { left = 0; renderTime(); lose("Time's Up"); }
                }
                raf = requestAnimationFrame(tick);
            }

            // Keys: our keys stop here, so global keybinds (E: expressions,
            // M: Monopad…) never fire under the minigame.
            function onKey(ev) {
                if (finished) return;
                if (ev.target?.closest?.("input, textarea, select")) return;
                const k = ev.key;
                let handled = false;
                if (endKeys) handled = endKeys(k);
                else if (!paused) {
                    const code = ev.code;
                    if (k === "ArrowUp" || code === "KeyW") { select(sel - 1); handled = true; }
                    else if (k === "ArrowDown" || code === "KeyS") { select(sel + 1); handled = true; }
                    else if (k === "ArrowLeft" || code === "KeyQ" || code === "KeyA") { void goPage(page - 1); handled = true; }
                    else if (k === "ArrowRight" || code === "KeyE" || code === "KeyD") { void goPage(page + 1); handled = true; }
                    else if (k === "Enter" || k === " ") { void place(); handled = true; }
                }
                if (handled || (k !== "Escape" && !ev.ctrlKey && !ev.metaKey && !ev.altKey)) {
                    ev.preventDefault();
                    ev.stopImmediatePropagation();
                }
            }

            // Mouse: chips, thumbnails, the arrows, the blank, the wheel, dragging the card.
            root.addEventListener("click", (ev) => {
                if (paused || busy) return;
                const t = ev.target;
                const chip = t.closest?.(".ca-chip");
                if (chip) return select(Number(chip.dataset.i));
                if (t.closest?.(".ca-thumb-arrow.prev")) return void goPage(page - 1);
                if (t.closest?.(".ca-thumb-arrow.next")) return void goPage(page + 1);
                const th = t.closest?.(".ca-thumb");
                if (th) return void goPage(Number(th.dataset.page));
                if (t.closest?.(".ca-cell.is-blank:not(.is-solved), .ca-question, .ca-reticle")) return void place();
            });
            root.addEventListener("wheel", (ev) => {
                if (paused || busy) return;
                ev.preventDefault();
                if (ev.target.closest?.(".ca-book, .ca-band")) void goPage(page + (ev.deltaY > 0 ? 1 : -1));
                else select(sel + (ev.deltaY > 0 ? 1 : -1));
            }, { passive: false });
            $(".ca-card-photo").addEventListener("pointerdown", (ev) => {
                if (paused || busy || isLocked(comic, state, current().id) || isPlaced(state, current().id)) return;
                ev.preventDefault();
                const ghost = document.createElement("div");
                ghost.className = "ca-drag";
                ghost.innerHTML = renderPanelArt(current().art, current().art._resolved, { sfx: false });
                document.body.appendChild(ghost);
                const move = (e) => {
                    ghost.style.left = `${e.clientX}px`; ghost.style.top = `${e.clientY}px`;
                    blankEl()?.classList.toggle("is-drop", !!document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".ca-cell.is-blank"));
                };
                const up = (e) => {
                    window.removeEventListener("pointermove", move);
                    window.removeEventListener("pointerup", up);
                    ghost.remove();
                    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".ca-cell.is-blank, .ca-question, .ca-reticle");
                    blankEl()?.classList.remove("is-drop");
                    if (over) void place();
                };
                move(ev);
                window.addEventListener("pointermove", move);
                window.addEventListener("pointerup", up);
            });
            window.addEventListener("keydown", onKey, true);
            const onResize = () => { if (!finished) { renderThumbs(); placeQuestion(); } else window.removeEventListener("resize", onResize); };
            window.addEventListener("resize", onResize);

            renderAll();
            raf = requestAnimationFrame(tick);

            (async () => {
                if (!skipIntro) {
                    sfx("start");
                    await playTitleCard(root, ["Closing", "Argument"], { seed: 3 });
                    if (finished) return;
                    root.classList.add("is-black");
                    await playTitleCard(root, ["Start!"], { seed: 8, hold: 500 });
                }
                if (finished) return;
                root.classList.remove("is-intro", "is-black");
                await wait(reducedMotion() ? 0 : 300);
                last = performance.now();
                paused = false;
                placeQuestion();
            })();
        });
    }

    return { run, isActive: () => !!active };
}

// ── The explanation's mode ─────────────────────────────────────────────
// Three V3 panel cards: explain it yourself (a note follows), explain it
// yourself (sent as your message), or let the AI narrate. Resolves
// { mode, dontAsk } or null (Escape).
const MODE_CARDS = [
    { mode: "self-note", title: "I'll explain it", sub: "You narrate the comic page by page. The class gets a short note of it, then it's your turn to speak.", icon: "✎" },
    { mode: "self-message", title: "I'll explain it (as my message)", sub: "You narrate the comic page by page; everything you said is sent as your message.", icon: "❝" },
    { mode: "ai", title: "Let it play out", sub: "The comic plays back with its own narration. The class gets a short note of it, then it's your turn to speak.", icon: "▶" },
];

export function showExplainModeScreen({ mode = "self-note" } = {}) {
    return new Promise((resolve) => {
        const root = document.createElement("div");
        root.className = "ca-root ca-modes";
        let at = Math.max(0, MODE_CARDS.findIndex((c) => c.mode === mode));
        root.innerHTML = `<div class="ca-stage">
            <div class="ca-banner" style="background-image:${splatSvg({ seed: 11, ink: true })}"><span>Closing Argument</span></div>
            <div class="ca-modes-head">How will you lay out the truth?</div>
            <div class="ca-modes-list">${MODE_CARDS.map((c, i) => `
                <button class="ca-modecard" data-i="${i}">
                    <span class="ca-modecard-photo"><span>${c.icon}</span></span>
                    <span class="ca-modecard-zig" style="background-image:${zigSvg()}"></span>
                    <span class="ca-modecard-name"><b>${esc(c.title)}</b><small>${esc(c.sub)}</small></span>
                </button>`).join("")}</div>
            <label class="ca-modes-ask"><input type="checkbox"> Don't ask again (Settings → Trials → Closing Argument)</label>
            <div class="ca-keys">↑↓ choose · Enter confirm</div>
        </div>`;
        document.body.appendChild(root);
        requestAnimationFrame(() => root.classList.add("is-on"));
        const cards = [...root.querySelectorAll(".ca-modecard")];
        const paint = () => cards.forEach((c, i) => c.classList.toggle("is-on", i === at));
        paint();
        const done = (v) => {
            window.removeEventListener("keydown", onKey, true);
            root.classList.add("is-leaving");
            setTimeout(() => root.remove(), 250);
            resolve(v);
        };
        const confirm = () => done({ mode: MODE_CARDS[at].mode, dontAsk: !!root.querySelector(".ca-modes-ask input")?.checked });
        const onKey = (ev) => {
            if (ev.target?.matches?.("input[type=checkbox]") && (ev.key === " ")) return;
            const k = ev.key;
            if (k === "ArrowUp" || ev.code === "KeyW") at = (at + cards.length - 1) % cards.length;
            else if (k === "ArrowDown" || ev.code === "KeyS") at = (at + 1) % cards.length;
            else if (k === "Enter" || k === " ") { confirm(); }
            else if (k === "Escape") { done(null); }
            else {
                // Any other key stays here (E mustn't open the expression picker).
                if (!ev.ctrlKey && !ev.metaKey && !ev.altKey) ev.stopImmediatePropagation();
                return;
            }
            ev.preventDefault();
            ev.stopImmediatePropagation();
            paint();
        };
        window.addEventListener("keydown", onKey, true);
        root.addEventListener("click", (ev) => {
            const c = ev.target.closest?.(".ca-modecard");
            if (!c) return;
            const i = Number(c.dataset.i);
            if (i === at) confirm(); else { at = i; paint(); }
        });
        cards.forEach((c, i) => c.addEventListener("mouseenter", () => { at = i; paint(); }));
    });
}

export { EXPLAIN_MODES, pickPageLayout, CHECK };
