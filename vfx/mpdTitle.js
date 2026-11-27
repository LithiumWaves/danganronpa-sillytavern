// vfx/mpdTitle.js
//
// Opening card of the Mass Panic Debate, after DRV3: over the bird's-eye
// shot of the ring, "Mass Panic Debate START!" is painted on word by word in
// red brush strokes with ink splats, while a red wash rises from the floor.
// The title then smears away (the camera cuts to a low shot of the cast),
// red slashes cut across the screen along the panel borders with a burst of
// coloured speed streaks, and the screen splits into the three panels.
//
//   playMpdTitle({ onSmear, onSplit }) -> Promise (resolves when done)
//     onSmear()  the title is leaving: cut the camera to the cast
//     onSplit()  the slashes are across: switch to the split screen
//
// Click or any key skips; the callbacks still run, in order.

import { BRUSH_FONT_FAMILY, ensureBrushFont } from "./nsdRefute.js";
import { PANEL_LINES } from "./mpdPanels.js";

const Z = 2147483646;
const RED = "#e3101f";

function el(tag, css, parent) {
    const n = document.createElement(tag);
    if (css) n.style.cssText = css;
    parent?.appendChild(n);
    return n;
}

const rand = (a, b) => a + Math.random() * (b - a);

function reducedMotion() {
    try { return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true; } catch { return false; }
}

// An irregular ink blot: a few overlapping discs.
function splat(layer, x, y, size) {
    const blot = el("div", `position:absolute;left:${x}px;top:${y}px;width:${size}px;height:${size}px;pointer-events:none;
        transform:translate(-50%,-50%) scale(0);`, layer);
    for (let i = 0; i < 5; i++) {
        const s = size * rand(0.25, i === 0 ? 0.9 : 0.45);
        el("div", `position:absolute;left:${50 + rand(-28, 28)}%;top:${50 + rand(-28, 28)}%;width:${s}px;height:${s}px;
            border-radius:${rand(40, 50)}% ${rand(45, 55)}% ${rand(40, 60)}% ${rand(45, 55)}%;background:${RED};
            transform:translate(-50%,-50%);box-shadow:0 0 6px rgba(120,0,0,.6);`, blot);
    }
    blot.animate([{ transform: "translate(-50%,-50%) scale(0)" }, { transform: "translate(-50%,-50%) scale(1.12)" }, { transform: "translate(-50%,-50%) scale(1)" }],
        { duration: 220, easing: "cubic-bezier(.2,.9,.3,1.2)", fill: "forwards" });
    return blot;
}

export async function playMpdTitle({ onSmear = null, onSplit = null } = {}) {
    await Promise.race([ensureBrushFont(), new Promise((r) => setTimeout(r, 400))]);
    const W = window.innerWidth, H = window.innerHeight;
    const calm = reducedMotion();

    const layer = el("div", `position:fixed;inset:0;z-index:${Z};pointer-events:auto;overflow:hidden;cursor:none;`, document.body);
    layer.id = "dangan-mpd-title";

    // Fade up from black; heavy vignette; red wash rising from the floor.
    const vignette = el("div", "position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse 75% 70% at 50% 45%, transparent 35%, rgba(0,0,0,.85) 100%);", layer);
    const wash = el("div", `position:absolute;left:0;right:0;bottom:0;height:58%;pointer-events:none;transform:translateY(100%);
        background:linear-gradient(to top, rgba(205,0,18,.78) 0%, rgba(170,0,12,.45) 45%, transparent 100%);
        mix-blend-mode:screen;`, layer);
    const black = el("div", "position:absolute;inset:0;background:#000;pointer-events:none;", layer);

    // Title: two lines, each word its own brush stroke.
    const title = el("div", `position:absolute;left:6vw;top:16vh;transform:rotate(-4deg);transform-origin:left center;
        font-family:"${BRUSH_FONT_FAMILY}","Spell of Asia",cursive;color:${RED};line-height:.9;pointer-events:none;
        text-shadow:2px 3px 0 rgba(40,0,0,.75), 0 0 22px rgba(255,20,40,.35);white-space:nowrap;`, layer);
    const line1 = el("div", "font-size:min(12vw,20vh);", title);
    const line2 = el("div", "font-size:min(12vw,20vh);margin-left:7vw;", title);
    const words = [
        { text: "Mass", line: line1 }, { text: "Panic", line: line1 },
        { text: "Debate", line: line2 }, { text: "START!", line: line2, big: true },
    ].map((w, i) => {
        const span = el("span", `display:inline-block;margin-right:.18em;clip-path:inset(-25% 100% -25% -5%);
            ${w.big ? "font-size:1.25em;transform:translateY(.08em) rotate(-3deg);" : ""}`, w.line);
        span.textContent = w.text;
        return { ...w, span, i };
    });

    const splats = [];
    let skipped = false;
    let smeared = false, split = false;
    const doSmear = () => { if (!smeared) { smeared = true; try { onSmear?.(); } catch (e) { console.warn("[Dangan][MPD] title onSmear failed", e); } } };
    const doSplit = () => { if (!split) { split = true; try { onSplit?.(); } catch (e) { console.warn("[Dangan][MPD] title onSplit failed", e); } } };
    let wake = null;
    const skip = () => { if (skipped) return; skipped = true; wake?.(); };
    const onKey = (e) => { if (e.repeat) return; e.preventDefault(); e.stopPropagation(); skip(); };
    window.addEventListener("keydown", onKey, true);
    layer.addEventListener("pointerdown", (e) => { e.stopPropagation(); skip(); });
    const wait = (ms) => new Promise((r) => { if (skipped) { r(); return; } const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; });

    try {
        black.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, easing: "ease-out", fill: "forwards" });
        wash.animate([{ transform: "translateY(100%)" }, { transform: "translateY(0)" }],
            { duration: 1700, delay: 700, easing: "cubic-bezier(.3,.7,.3,1)", fill: "forwards" });
        await wait(500);

        // Paint the words in, one stroke each, with a splat or two.
        for (const w of words) {
            if (skipped) break;
            w.span.animate([
                { clipPath: "inset(-25% 100% -25% -5%)", transform: `${w.big ? "translateY(.08em) rotate(-3deg) " : ""}scale(1.12)` },
                { clipPath: "inset(-25% -5% -25% -5%)", transform: `${w.big ? "translateY(.08em) rotate(-3deg) " : ""}scale(1)` },
            ], { duration: calm ? 1 : 300, easing: "cubic-bezier(.4,.1,.2,1)", fill: "forwards" });
            await wait(170);
            const r = w.span.getBoundingClientRect();
            for (let k = 0; k < (w.big ? 3 : 1 + (Math.random() < 0.5)); k++) {
                splats.push(splat(layer, r.right + rand(-0.1, 0.25) * r.width, r.top + rand(0, 1) * r.height, rand(0.05, 0.11) * Math.min(W, H) * (w.big ? 1.2 : 1)));
            }
            await wait(w.big ? 650 : 260);
        }

        // Smear the title away; the camera cuts to the cast.
        if (!skipped) {
            title.animate([
                { transform: "rotate(-4deg) scaleX(1)", filter: "blur(0)", opacity: 1 },
                { transform: "rotate(-4deg) translateX(8vw) scaleX(1.5)", filter: "blur(10px)", opacity: 0 },
            ], { duration: 280, easing: "ease-in", fill: "forwards" });
            for (const b of splats) b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, fill: "forwards" });
            await wait(240);
        }
        doSmear();
        if (!skipped) {
            wash.animate([{ opacity: 1 }, { opacity: 0.35 }], { duration: 300, fill: "forwards" });
            await wait(260);
        }

        // Red slashes along the panel borders, and a burst of colour streaks.
        if (!skipped) {
            const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
            svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;filter:drop-shadow(0 0 8px rgba(255,20,40,.8));";
            layer.appendChild(svg);
            const slashes = [PANEL_LINES.slash1, PANEL_LINES.slash2].map(([x0, y0, x1, y1], i) => {
                const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
                // Run each slash a little past the screen so it enters from off-screen.
                const dx = (x1 - x0) * W, dy = (y1 - y0) * H;
                line.setAttribute("x1", String(x0 * W - dx * 0.15));
                line.setAttribute("y1", String(y0 * H - dy * 0.15));
                line.setAttribute("x2", String(x1 * W + dx * 0.15));
                line.setAttribute("y2", String(y1 * H + dy * 0.15));
                const len = Math.hypot(dx, dy) * 1.3;
                line.setAttribute("stroke", i ? "#ff2a3c" : "#c3001a");
                line.setAttribute("stroke-width", String(Math.max(10, H * 0.022)));
                line.setAttribute("stroke-linecap", "square");
                line.style.strokeDasharray = `${len}`;
                line.style.strokeDashoffset = `${len}`;
                svg.appendChild(line);
                return { line, len };
            });
            slashes.forEach(({ line, len }, i) => line.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
                { duration: 220, delay: i * 130, easing: "cubic-bezier(.5,0,.2,1)", fill: "forwards" }));
            const colours = ["#ff2fd0", "#ff8a00", "#2a7bff", "#ffd400", "#ff2fd0", "#00d0ff", "#ff5a00"];
            for (let i = 0; i < 9; i++) {
                const h = rand(3, 12);
                const streak = el("div", `position:absolute;left:0;top:${rand(8, 92)}%;width:${rand(45, 90)}%;height:${h}px;pointer-events:none;
                    background:linear-gradient(90deg, transparent, ${colours[i % colours.length]} 30%, #fff 80%, transparent);
                    box-shadow:0 0 10px ${colours[i % colours.length]};transform:translateX(-110%);`, layer);
                streak.animate([{ transform: "translateX(-110%)" }, { transform: `translateX(${W * 1.1}px)` }],
                    { duration: rand(260, 420), delay: 120 + i * 45, easing: "cubic-bezier(.4,0,.6,1)", fill: "forwards" });
            }
            await wait(380);
        }
        doSplit();
        if (!skipped) {
            const flash = el("div", "position:absolute;inset:0;background:#fff;pointer-events:none;", layer);
            flash.animate([{ opacity: 0.75 }, { opacity: 0 }], { duration: 200, fill: "forwards" });
            await wait(260);
        }
    } finally {
        doSmear();
        doSplit();
        window.removeEventListener("keydown", onKey, true);
        layer.style.pointerEvents = "none";
        try {
            await layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: skipped ? 140 : 300, fill: "forwards" }).finished;
        } catch { /* removed */ }
        layer.remove();
    }
}
