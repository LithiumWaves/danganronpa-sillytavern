// trial/trialSkin.js
//
// Per-game Class Trial chrome, following the text box style the player picked
// (<body data-dangan-vn-skin="thh|sdr2|v3">). The dialogue box itself is
// restyled in CSS (styles/systems/trial/trial-skins.css); this builds the
// pieces around it:
//
//   THH  — two thin black arcs spanning the scene like a rainbow with "THE
//          FIRST MURDER CASE" running between them, and the speaker's cut-in:
//          a full-height panel with an orange "CASE 01" band curving across
//          its top corner (Monokuma's is mirrored on the right).
//   SDR2 — the "CASE | 01" tab, a square cut-in on red speed-stripes and the
//          scrolling hollow "CLASS TRIAL" banner along the top.
//
// V3 and "current" use the default trial chrome (frame, badge, sticker), so
// nothing is built for them here; V3 only restyles the dialogue box in CSS.

const SKINS = new Set(["thh", "sdr2"]);
const ORDINALS = ["PROLOGUE", "FIRST", "SECOND", "THIRD", "FOURTH", "FIFTH", "SIXTH", "SEVENTH", "EIGHTH", "NINTH", "FINAL"];

function h(tag, cls, html) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (html != null) el.innerHTML = html;
    return el;
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// chapterIndex: 0 = prologue, 1–9 = chapters, 10 = epilogue.
function caseNumber(idx) {
    const n = Math.max(0, Math.min(10, Number(idx) || 0));
    return String(n).padStart(2, "0");
}

function watermarkText(idx) {
    const n = Math.max(0, Math.min(10, Number(idx) || 0));
    if (n === 0) return "THE PROLOGUE CASE";
    return `THE ${ORDINALS[n]} MURDER CASE`;
}

let uid = 0;

// THH: the arcs over the scene, in a 1280×720 space stretched to the screen.
// Ellipses centred well below the screen, fitted to the game's frame: they
// hug the sides, meet the name bar at the screen edges and run off the top.
function thhArcsSvg(chapter) {
    const id = `ts-thh-wm-${++uid}`;
    const words = watermarkText(chapter);
    const text = [words, words, words].join("  ");
    return `
        <svg viewBox="0 0 1280 720" preserveAspectRatio="none" aria-hidden="true">
            <defs><path id="${id}" d="M -54 900 A 694 996 0 0 1 1334 900" /></defs>
            <text class="ts-thh-wm" dominant-baseline="middle"><textPath href="#${id}" startOffset="50%" text-anchor="middle">${esc(text)}</textPath></text>
            <path class="ts-thh-arc" d="M -24 900 A 664 966 0 0 1 1304 900" />
            <path class="ts-thh-arc" d="M -84 900 A 724 1026 0 0 1 1364 900" />
        </svg>`;
}

// THH cut-in panel, 210×465. Left version: the orange band is an arc of the
// circle centred (215, 215), r 216, across the top-left corner; the corner
// beyond it is solid red. The right version (Monokuma) mirrors it, with the
// band's text still reading left to right.
function thhPanelSvg({ chapter, right, url }) {
    const id = `ts-thh-band-${++uid}`;
    const W = 210, H = 465;
    const mx = (x) => (right ? W - x : x);
    // Arc endpoints and sweep for the band centre line (text runs along it).
    const band = right
        ? `M ${mx(215)} 0 A 216 216 0 0 1 ${mx(0)} 215`
        : `M ${mx(0)} 215 A 216 216 0 0 1 ${mx(215)} 0`;
    const corner = right
        ? `M ${W} 0 H ${mx(215)} A 216 216 0 0 1 ${W} 215 Z`
        : `M 0 0 H 215 A 216 216 0 0 0 0 215 Z`;
    const inner = right
        ? `M ${mx(215)} 24 A 191 191 0 0 1 ${mx(24)} 215`
        : `M 24 215 A 191 191 0 0 1 215 24`;
    const outer = right
        ? `M ${mx(106)} 0 A 241 241 0 0 1 ${mx(0)} 106`
        : `M 0 106 A 241 241 0 0 1 106 0`;
    const img = url ? `<image href="${esc(url)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMin slice" />` : "";
    return `
        <svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
            <defs><path id="${id}" d="${band}" /></defs>
            <rect x="0" y="0" width="${W}" height="${H}" fill="#d8141c" />
            ${img}
            <path d="${corner}" fill="#d8141c" />
            <path d="${band}" fill="none" stroke="#f0531a" stroke-width="50" />
            <path d="${inner}" fill="none" stroke="#111" stroke-width="2.5" />
            <path d="${outer}" fill="none" stroke="#111" stroke-width="2.5" />
            <text class="ts-thh-case" dominant-baseline="central"><textPath href="#${id}" startOffset="50%" text-anchor="middle">CASE ${caseNumber(chapter)}</textPath></text>
            <line x1="1.5" y1="0" x2="1.5" y2="${H}" stroke="#111" stroke-width="3" />
            <line x1="${W - 1.5}" y1="0" x2="${W - 1.5}" y2="${H}" stroke="#111" stroke-width="3" />
        </svg>`;
}

export function mountTrialSkin({ getChapterIndex = () => 0 } = {}) {
    let layer = null;       // above the room, below the dialogue box
    let skin = "";
    let speaker = { name: "", displayName: "", url: "", right: false, visible: false };
    let panelKey = "";
    let destroyed = false;

    function currentSkin() {
        const s = document.body.dataset.danganVnSkin || "current";
        return SKINS.has(s) ? s : "";
    }

    function clear() {
        layer?.remove();
        layer = null;
        panelKey = "";
        document.body.classList.remove("dangan-ts-on", "dangan-ts-right", "dangan-ts-nospeaker");
    }

    function build() {
        clear();
        skin = currentSkin();
        if (!skin || destroyed) return;
        const chapter = getChapterIndex();
        layer = h("div", `dangan-trial-skin ts-${skin}`);
        layer.id = "dangan-trial-skin";
        layer.setAttribute("aria-hidden", "true");

        if (skin === "thh") {
            layer.appendChild(h("div", "ts-arcs", thhArcsSvg(chapter)));
            layer.appendChild(h("div", "ts-cutin"));
        } else if (skin === "sdr2") {
            layer.appendChild(h("div", "ts-case-tab", `<span class="ts-case-word">CASE</span><span class="ts-case-num">${caseNumber(chapter)}</span>`));
            const words = Array.from({ length: 8 }, () => "CLASS TRIAL").join("&nbsp;&nbsp;");
            layer.appendChild(h("div", "ts-marquee", `<div class="ts-marquee-track"><span>${words}&nbsp;&nbsp;</span><span>${words}&nbsp;&nbsp;</span></div>`));
            layer.appendChild(h("div", "ts-cutin", `<div class="ts-cutin-face"><img alt="" draggable="false"></div>`));
        }
        document.body.appendChild(layer);
        document.body.classList.add("dangan-ts-on");
        applySpeaker();
    }

    function applySpeaker() {
        if (!layer) return;
        const { url, right, visible } = speaker;
        const onRight = !!right && skin === "thh";
        document.body.classList.toggle("dangan-ts-right", onRight);
        document.body.classList.toggle("dangan-ts-nospeaker", !visible);
        if (skin === "thh") {
            const cut = layer.querySelector(".ts-cutin");
            const key = `${onRight}|${url}|${getChapterIndex()}`;
            if (cut && key !== panelKey) {
                panelKey = key;
                cut.innerHTML = thhPanelSvg({ chapter: getChapterIndex(), right: onRight, url });
            }
            return;
        }
        const img = layer.querySelector(".ts-cutin-face img");
        if (img) {
            if (url) img.src = url; else img.removeAttribute("src");
        }
    }

    // Re-render when the player switches text box style mid-trial.
    const skinWatcher = new MutationObserver(() => {
        if (currentSkin() !== skin) build();
    });
    skinWatcher.observe(document.body, { attributes: true, attributeFilter: ["data-dangan-vn-skin"] });

    build();

    return {
        // url: the speaker's mugshot (or sprite); right: cut-in on the right
        // (THH puts Monokuma there); visible=false for narration / no speaker.
        setSpeaker({ name = "", displayName = "", url = "", right = false, visible = true } = {}) {
            speaker = { name, displayName: displayName || name, url, right, visible: visible && !!name };
            applySpeaker();
        },
        refreshChapter() { build(); },
        destroy() {
            destroyed = true;
            skinWatcher.disconnect();
            clear();
        },
    };
}

