// vfx/closingArgumentPlayback.js
//
// The Closing Argument's playback (V3): on black, the solved comic plays
// back page by page. An "Act N" panel opens each act, the frames slide in
// one at a time and the narration is typed below, keywords in orange. The
// finale unmasks the culprit, cuts in the player and the culprit on speed
// lines with the last line, then "COMPLETE" shatters to black.
// AUTO (on by default) or click / Enter to advance; Escape skips.

import { splitHighlights } from "../trial/closingArgument.js";
import { renderArt } from "./closingArgument.js";
import { pushSkippable } from "../core/skip/skipRegistry.js";
import { ensureBrushFont } from "./nsdRefute.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reduced = () => { try { return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { return false; } };

export async function playClosingPlayback({
    comic,
    getSpriteUrl = null,        // (name, label) => Promise<url|null>
    getPlayerSpriteUrl = null,  // (label) => Promise<url|null>
    playSfx = null,             // ('type' | 'panel' | 'complete' | 'shatter') => void
    auto = true,
} = {}) {
    if (!comic?.pages?.length) return;
    await ensureBrushFont().catch(() => false);
    const root = document.createElement("div");
    root.className = "cap-root";
    root.innerHTML = `<div class="cap-panels"></div><div class="cap-sub" aria-live="polite"></div>
        <button class="cap-auto" aria-label="Auto advance">AUTO</button><div class="cap-skip">Click / Enter: next · Esc: skip</div>`;
    document.body.appendChild(root);
    const panelsEl = root.querySelector(".cap-panels");
    const subEl = root.querySelector(".cap-sub");
    const autoEl = root.querySelector(".cap-auto");
    const sfx = (n) => { try { playSfx?.(n); } catch { /* ignore */ } };

    let skipped = false;
    let autoOn = auto;
    let advance = null;               // resolves the current wait
    const release = pushSkippable({ kind: "cutscene", skip: () => { skipped = true; advance?.(); } });
    autoEl.classList.toggle("is-off", !autoOn);
    autoEl.addEventListener("click", (ev) => { ev.stopPropagation(); autoOn = !autoOn; autoEl.classList.toggle("is-off", !autoOn); if (autoOn) advance?.(); });
    root.addEventListener("click", () => advance?.());
    const onKey = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); advance?.(); } };
    window.addEventListener("keydown", onKey, true);

    // Wait for the reader: a click/Enter, or (AUTO) enough time to read.
    const hold = (ms) => new Promise((r) => {
        if (skipped) return r();
        let t = null;
        advance = () => { clearTimeout(t); advance = null; r(); };
        const arm = () => { t = setTimeout(() => { if (autoOn) advance?.(); else arm(); }, ms); };
        arm();
    });

    async function say(line) {
        if (skipped) return;
        const segs = splitHighlights(line);
        const total = segs.reduce((n, s) => n + s.text.length, 0);
        let shown = 0;
        let fast = false;
        advance = () => { fast = true; };
        const paint = () => {
            let left = shown;
            subEl.innerHTML = segs.map((s) => {
                const part = s.text.slice(0, Math.max(0, left));
                left -= s.text.length;
                return part ? (s.hot ? `<span class="hot">${esc(part)}</span>` : esc(part)) : "";
            }).join("");
        };
        while (shown < total && !skipped && !fast && !reduced()) {
            shown += 2;
            paint();
            if (shown % 8 === 0) sfx("type");
            await wait(22);
        }
        shown = total; paint();
        advance = null;
        await hold(1400 + total * 38);
    }

    function addPanel(html, cls = "") {
        const p = document.createElement("div");
        p.className = `cap-panel ${cls}`;
        p.innerHTML = html;
        panelsEl.appendChild(p);
        // Keep the strip to what fits: the oldest panel leaves.
        while (panelsEl.children.length > 4) panelsEl.firstElementChild.remove();
        sfx("panel");
        return p;
    }

    try {
        let act = 0;
        for (let i = 0; i < comic.pages.length && !skipped; i += 1) {
            const pg = comic.pages[i];
            if (pg.act !== act) {
                act = pg.act;
                panelsEl.innerHTML = "";
                addPanel(`<span>Act<br>${act}</span>`, "is-act");
                await wait(reduced() ? 100 : 700);
            }
            const answer = comic.panels.find((p) => p.id === pg.blank.answerId);
            const frames = [...pg.frames.map((f) => ({ art: f.art, caption: "" })), { art: answer.art, caption: "" }];
            // Spread the frames over the narration lines.
            const lines = pg.narration.length ? pg.narration : [pg.blank.question];
            const per = Math.max(1, Math.ceil(frames.length / lines.length));
            for (let l = 0; l < lines.length && !skipped; l += 1) {
                for (const f of frames.splice(0, per)) {
                    addPanel(renderArt(f.art, f.art._resolved));
                    await wait(reduced() ? 0 : 260);
                }
                await say(lines[l]);
            }
            for (const f of frames) addPanel(renderArt(f.art, f.art._resolved));
        }

        if (!skipped) {
            // Finale: the culprit's face, then the cut-in.
            panelsEl.innerHTML = "";
            const culpritUrl = comic.culprit ? await Promise.resolve(getSpriteUrl?.(comic.culprit, "neutral")).catch(() => null) : null;
            if (culpritUrl) {
                const p = addPanel(renderArt({ kind: "silhouette" }, { sprites: [{ url: culpritUrl, silhouette: true }] }));
                p.style.width = "30vw";
                await wait(700);
                p.classList.add("is-unmask");
                await wait(reduced() ? 100 : 1300);
            }
            const playerUrl = await Promise.resolve(getPlayerSpriteUrl?.("determined")).catch(() => null)
                || await Promise.resolve(getPlayerSpriteUrl?.("neutral")).catch(() => null);
            const cut = document.createElement("div");
            cut.className = "ca-cutin";
            cut.innerHTML = `${culpritUrl ? `<img class="ca-cutin-left" src="${esc(culpritUrl)}" alt="">` : ""}${playerUrl ? `<img src="${esc(playerUrl)}" alt="">` : ""}`;
            root.insertBefore(cut, subEl);
            subEl.style.zIndex = "10";
            await say(comic.finale);
        }

        // COMPLETE, shattered.
        subEl.innerHTML = "";
        root.querySelector(".ca-cutin")?.remove();
        if (!reduced()) {
            sfx("shatter");
            const flash = document.createElement("div");
            flash.className = "cap-flash";
            root.appendChild(flash);
            const W = window.innerWidth, H = window.innerHeight;
            for (let k = 0; k < 26; k += 1) {
                const s = document.createElement("div");
                s.className = "cap-shard";
                const w = 40 + Math.random() * 160, h = 40 + Math.random() * 160;
                s.style.cssText = `left:${Math.random() * W}px;top:${Math.random() * H}px;width:${w}px;height:${h}px;clip-path:polygon(${Math.random() * 100}% 0,100% ${Math.random() * 100}%,0 100%);`;
                root.appendChild(s);
                requestAnimationFrame(() => requestAnimationFrame(() => {
                    s.style.transform = `translate(${(Math.random() - 0.5) * W}px, ${(Math.random() - 0.2) * H}px) rotate(${(Math.random() - 0.5) * 720}deg)`;
                    s.style.opacity = "0";
                }));
            }
        }
        const done = document.createElement("div");
        done.className = "cap-complete";
        done.textContent = "Complete";
        root.appendChild(done);
        sfx("complete");
        await wait(reduced() ? 600 : 1600);
        panelsEl.innerHTML = "";
        root.querySelectorAll(".cap-shard, .cap-flash, .cap-complete").forEach((n) => n.remove());
        await wait(250);
    } finally {
        release();
        window.removeEventListener("keydown", onKey, true);
        // The black stays a moment longer: the pull-in fades in from it.
        setTimeout(() => root.remove(), 150);
    }
}
