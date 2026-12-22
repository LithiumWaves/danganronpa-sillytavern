// vfx/vPointMarker.js
//
// The V3 V-Point indicator, shared by the Nonstop Debate and the Rebuttal
// Showdown: two long magenta-red laser beams crossing in a narrow X through
// the point, each with a white-hot core, a soft glow and a hatched rail;
// chevrons slide along them toward the point; a red glow pulses where they
// meet, around a small white-hot dot in a red ring. On show, the beams sweep
// in from the screen edges.
//
//   const vp = createVPointMarker({ zIndex });
//   vp.show(x, y, { angleDeg });   // new target (replays the sweep-in)
//   vp.move(x, y);                  // follow a moving target
//   vp.hide(); vp.destroy();
//
// Coordinates are viewport pixels (the SVG is position:fixed).

const NS = "http://www.w3.org/2000/svg";
const SPREAD_DEG = 17;        // half-angle of the X
const CHEVRON_GAP = 46;       // px between chevrons along a beam
const CHEVRONS = 9;           // per half-beam
const CHEVRON_SPEED = 70;     // px/s toward the point
const SWEEP_MS = 300;

let uid = 0;

function svgEl(tag, attrs = {}, parent = null) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    parent?.appendChild(n);
    return n;
}

export function createVPointMarker({ parent = document.body, zIndex = 2147483640 } = {}) {
    const id = `dvp${++uid}`;
    const svg = svgEl("svg", { class: "dangan-vpoint", "aria-hidden": "true" });
    svg.style.zIndex = String(zIndex);
    const defs = svgEl("defs", {}, svg);
    const blur = svgEl("filter", { id: `${id}-blur`, filterUnits: "userSpaceOnUse", x: -6000, y: -6000, width: 12000, height: 12000 }, defs);
    svgEl("feGaussianBlur", { stdDeviation: "5" }, blur);
    const glowGrad = svgEl("radialGradient", { id: `${id}-glow` }, defs);
    svgEl("stop", { offset: "0", "stop-color": "#ffffff", "stop-opacity": "0.95" }, glowGrad);
    svgEl("stop", { offset: "0.18", "stop-color": "#ff4d78", "stop-opacity": "0.85" }, glowGrad);
    svgEl("stop", { offset: "0.55", "stop-color": "#ff1040", "stop-opacity": "0.32" }, glowGrad);
    svgEl("stop", { offset: "1", "stop-color": "#ff0030", "stop-opacity": "0" }, glowGrad);

    // Each beam lives in a group rotated to its angle, centred on the point,
    // so everything inside is laid out along the x axis.
    const root = svgEl("g", { class: "dvp-root" }, svg);
    const beams = [-1, 1].map(() => {
        const g = svgEl("g", { class: "dvp-beam" }, root);
        const halves = [-1, 1].map((side) => {
            const h = svgEl("g", {}, g);
            const glow = svgEl("line", { class: "dvp-glow", filter: `url(#${id}-blur)` }, h);
            const railA = svgEl("line", { class: "dvp-rail" }, h);
            const railB = svgEl("line", { class: "dvp-rail" }, h);
            const body = svgEl("line", { class: "dvp-body" }, h);
            const core = svgEl("line", { class: "dvp-core" }, h);
            const chev = Array.from({ length: CHEVRONS }, () => svgEl("path", { class: "dvp-chev" }, h));
            return { side, glow, railA, railB, body, core, chev };
        });
        return { g, halves };
    });
    const halo = svgEl("circle", { class: "dvp-halo", r: 56, fill: `url(#${id}-glow)` }, root);
    const ring = svgEl("circle", { class: "dvp-ring", r: 9 }, root);
    const dot = svgEl("circle", { class: "dvp-dot", r: 3.6 }, root);
    void halo; void ring; void dot;
    parent.appendChild(svg);

    let x = 0, y = 0, angle = 0, shownAt = 0, visible = false, raf = 0, last = 0, phase = 0;

    function layout(now) {
        const W = window.innerWidth, H = window.innerHeight;
        const L = Math.hypot(W, H) * 1.15;
        const t = Math.min(1, (now - shownAt) / SWEEP_MS);
        const e = 1 - Math.pow(1 - t, 3);
        root.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
        beams.forEach((b, i) => {
            const a = angle + (i ? SPREAD_DEG : -SPREAD_DEG);
            b.g.setAttribute("transform", `rotate(${a.toFixed(2)})`);
            for (const h of b.halves) {
                // Sweep-in: the near end travels from the screen edge to the point.
                const near = h.side * (1 - e) * L * 0.9;
                const far = h.side * L;
                for (const ln of [h.glow, h.body, h.core]) {
                    ln.setAttribute("x1", near.toFixed(1)); ln.setAttribute("y1", "0");
                    ln.setAttribute("x2", far.toFixed(1)); ln.setAttribute("y2", "0");
                }
                for (const [ln, off] of [[h.railA, -5.5], [h.railB, 5.5]]) {
                    ln.setAttribute("x1", (near + h.side * 14).toFixed(1)); ln.setAttribute("y1", off);
                    ln.setAttribute("x2", far.toFixed(1)); ln.setAttribute("y2", off);
                }
                // Chevrons point at the centre and slide toward it.
                h.chev.forEach((c, k) => {
                    const d = 30 + ((k * CHEVRON_GAP - phase) % (CHEVRON_GAP * CHEVRONS) + CHEVRON_GAP * CHEVRONS) % (CHEVRON_GAP * CHEVRONS);
                    const cx = h.side * d;
                    const tip = -h.side * 7;      // tip toward the point
                    c.setAttribute("d", `M ${(cx - tip * 1.3).toFixed(1)} -8.5 L ${cx.toFixed(1)} 0 L ${(cx - tip * 1.3).toFixed(1)} 8.5`);
                    const fadeNear = Math.min(1, (d - 30) / 40), fadeFar = Math.max(0, 1 - d / (CHEVRON_GAP * CHEVRONS));
                    const inSweep = Math.abs(cx) >= Math.abs(near) ? 1 : 0;
                    c.style.opacity = (Math.min(fadeNear, 1) * (0.35 + 0.65 * fadeFar) * inSweep).toFixed(2);
                });
            }
        });
        root.style.setProperty("--dvp-core", e.toFixed(2));
    }

    function tick(now) {
        raf = requestAnimationFrame(tick);
        const dt = Math.min(64, now - (last || now));
        last = now;
        phase += (dt / 1000) * CHEVRON_SPEED;
        layout(now);
    }

    return {
        show(nx, ny, { angleDeg } = {}) {
            x = nx; y = ny;
            angle = Number.isFinite(angleDeg) ? angleDeg : (Math.random() < 0.5 ? -1 : 1) * (25 + Math.random() * 30);
            shownAt = performance.now();
            visible = true;
            svg.classList.remove("dvp-on");
            void svg.getBoundingClientRect();
            svg.classList.add("dvp-on");
            if (!raf) { last = 0; raf = requestAnimationFrame(tick); }
        },
        move(nx, ny) {
            x = nx; y = ny;
        },
        hide() {
            visible = false;
            svg.classList.remove("dvp-on");
            if (raf) { cancelAnimationFrame(raf); raf = 0; }
        },
        get visible() { return visible; },
        get point() { return visible ? { x, y } : null; },
        destroy() {
            if (raf) cancelAnimationFrame(raf);
            raf = 0;
            svg.remove();
        },
    };
}
