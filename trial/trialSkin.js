// trial/trialSkin.js
//
// Per-game Class Trial chrome, following the text box style the player picked
// (<body data-dangan-vn-skin="thh|sdr2|v3">). The dialogue box itself is
// restyled in CSS (styles/systems/trial/trial-skins.css); this builds the
// pieces around it:
//
//   THH  — a huge faint arched "THE FIRST MURDER CASE" watermark and the
//          speaker cut-in: an arched frame with a red "CASE 01" band (on the
//          right for Monokuma).
//   SDR2 — the "CASE | 01" tab, a square cut-in on red speed-stripes and the
//          scrolling hollow "CLASS TRIAL" banner along the top.
//   V3   — neon frame lines, the chapter number + "CLASS TRIAL" plate, a
//          slanted cut-in with the two-line name, and the big outlined
//          "CLASS TRIAL" text drifting across the room behind the cast.
//
// "current" (the original neon trial look) builds nothing here.

const SKINS = new Set(["thh", "sdr2", "v3"]);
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

export function mountTrialSkin({ getChapterIndex = () => 0 } = {}) {
    let layer = null;       // above the room, below the dialogue box
    let backLayer = null;   // V3's drifting text, behind the 2D cast
    let skin = "";
    let speaker = { name: "", displayName: "", url: "", right: false, visible: false };
    let destroyed = false;

    function currentSkin() {
        const s = document.body.dataset.danganVnSkin || "current";
        return SKINS.has(s) ? s : "";
    }

    function clear() {
        layer?.remove();
        backLayer?.remove();
        layer = backLayer = null;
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
            layer.appendChild(h("div", "ts-watermark", `
                <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMin slice">
                    <defs><path id="ts-thh-arc" d="M -120 900 Q 800 -260 1720 900" /></defs>
                    <text><textPath href="#ts-thh-arc" startOffset="50%" text-anchor="middle">${esc(watermarkText(chapter))}</textPath></text>
                </svg>`));
            layer.appendChild(h("div", "ts-cutin", `
                <div class="ts-cutin-arc"><span class="ts-cutin-case">CASE ${caseNumber(chapter)}</span></div>
                <div class="ts-cutin-face"><img alt="" draggable="false"></div>`));
        } else if (skin === "sdr2") {
            layer.appendChild(h("div", "ts-case-tab", `<span class="ts-case-word">CASE</span><span class="ts-case-num">${caseNumber(chapter)}</span>`));
            const words = Array.from({ length: 8 }, () => "CLASS TRIAL").join("&nbsp;&nbsp;");
            layer.appendChild(h("div", "ts-marquee", `<div class="ts-marquee-track"><span>${words}&nbsp;&nbsp;</span><span>${words}&nbsp;&nbsp;</span></div>`));
            layer.appendChild(h("div", "ts-cutin", `<div class="ts-cutin-face"><img alt="" draggable="false"></div>`));
        } else if (skin === "v3") {
            layer.appendChild(h("div", "ts-frame-lines", `
                <svg viewBox="0 0 1600 900" preserveAspectRatio="none">
                    <polyline points="0,70 520,0" /><polyline points="0,10 380,120 470,0" />
                    <polyline points="1600,40 1080,0" /><polyline points="1600,150 1170,0" />
                    <polyline points="0,760 340,900" /><polyline points="1600,700 1230,900" />
                    <polyline points="1600,820 1400,900" />
                </svg>`));
            const num = chapter >= 10 ? "X" : chapter <= 0 ? "0" : String(chapter);
            layer.appendChild(h("div", "ts-chapter", `<span class="ts-chapter-num">${num}</span><span class="ts-chapter-label">CLASS<br>TRIAL</span>`));
            layer.appendChild(h("div", "ts-cutin", `<div class="ts-cutin-face"><img alt="" draggable="false"></div>`));
            layer.appendChild(h("div", "ts-name", `<span class="ts-name-first"></span><span class="ts-name-last"></span>`));
            backLayer = h("div", "ts-v3-drift", `<div class="ts-marquee-track"><span>CLASS TRIAL&nbsp;&nbsp;&nbsp;CLASS TRIAL&nbsp;&nbsp;&nbsp;</span><span>CLASS TRIAL&nbsp;&nbsp;&nbsp;CLASS TRIAL&nbsp;&nbsp;&nbsp;</span></div>`);
            backLayer.id = "dangan-trial-skin-back";
            backLayer.setAttribute("aria-hidden", "true");
            document.body.appendChild(backLayer);
        }
        document.body.appendChild(layer);
        document.body.classList.add("dangan-ts-on");
        applySpeaker();
    }

    function applySpeaker() {
        if (!layer) return;
        const { displayName, url, right, visible } = speaker;
        document.body.classList.toggle("dangan-ts-right", !!right && skin === "thh");
        document.body.classList.toggle("dangan-ts-nospeaker", !visible);
        const img = layer.querySelector(".ts-cutin-face img");
        if (img) {
            if (url) img.src = url; else img.removeAttribute("src");
        }
        const first = layer.querySelector(".ts-name-first");
        const last = layer.querySelector(".ts-name-last");
        if (first && last) {
            // V3 names: first and last name on their own lines, each with
            // its first letter in cyan.
            const parts = String(displayName || "").trim().split(/\s+/);
            const capped = (word) => word ? `<span class="ts-cap">${esc(word[0])}</span>${esc(word.slice(1))}` : "";
            first.innerHTML = capped(parts[0] || "");
            last.innerHTML = capped(parts.slice(1).join(" "));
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
