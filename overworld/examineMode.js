// Examining a flat (2D) room, the way 3D rooms do it: no button and no
// markers. Arriving in a room hands over its spots (index.js makes them,
// behind a black cover, the first time); from then on the 3D rooms'
// exploration cursor (room3d/reticle.js) roams the room. Over something you
// can examine it becomes the magnifier in a blue square with a gold line to
// the thing's name; over a person, the pink ring with a speech bubble.
// Clicking a thing examines it; people take their own clicks, as always.
//
// The layer sits just under the overworld (people and the room's buttons
// stay on top and clickable); the cursor and the text box sit above it.
// /examine arrange shows the spots as diamonds to drag onto the picture.

import { createReticle } from "./room3d/reticle.js";

const STYLE_ID = "dangan-examine-style";
const ROOT_ID = "dangan-examine";
const TOP_ID = "dangan-examine-top";
const DRAG_THRESHOLD_PX = 6;
// How close (in % of the shorter screen side) the cursor must be to a spot.
const HIT_RADIUS_VMIN = 6.5;

const GOLD = "#f6d21f";

const CSS = `
#${ROOT_ID} { position: fixed; inset: 0; z-index: 24; cursor: none; }
#${ROOT_ID}.dex-busy { cursor: progress; }
#${ROOT_ID}.dex-arrange { cursor: default; }
body:not(.dangan-ow-scene-active) #${ROOT_ID},
body.dangan-ow-conversation-view #${ROOT_ID},
body:not(.dangan-ow-scene-active) #${TOP_ID},
body.dangan-ow-conversation-view #${TOP_ID} { display: none; }
#${TOP_ID} { position: fixed; inset: 0; z-index: 46; pointer-events: none; }
body.dangan-examine-ambient #dangan-overworld .dangan-ow-sprite,
body.dangan-examine-ambient #dangan-overworld .dangan-ow-sprite * { cursor: none; }
#${ROOT_ID} .dex-mark {
    position: absolute; width: 30px; height: 30px; transform: translate(-50%, -50%) rotate(45deg);
    border: 2px solid ${GOLD}; background: rgba(20,16,0,0.55); cursor: grab; touch-action: none; display: none;
}
#${ROOT_ID}.dex-arrange .dex-mark { display: block; }
#${ROOT_ID} .dex-mark.dragging { cursor: grabbing; background: rgba(246,210,31,0.45); }
#${TOP_ID} .dex-text {
    position: absolute; left: 0; right: 0; bottom: 3vh; min-height: 11vh; padding: 2vh 18vw; box-sizing: border-box;
    background: linear-gradient(90deg, rgba(10,10,12,0.2), rgba(10,10,12,0.9) 12%, rgba(10,10,12,0.9) 88%, rgba(10,10,12,0.2));
    color: #fff; font: 700 clamp(14px, 1.6vw, 22px)/1.4 Arial, sans-serif; cursor: pointer; pointer-events: auto;
}
#${TOP_ID} .dex-text b { display: block; color: ${GOLD}; font-size: 0.75em; margin-bottom: 4px; }
@media (max-width: 600px) { #${TOP_ID} .dex-text { padding: 2vh 5vw; } }
`;

function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
}

function splitSentences(text) {
    return (String(text).match(/[^.!?…]+[.!?…]+["”']?|\S[^.!?…]*$/g) || [String(text)]).map((s) => s.trim()).filter(Boolean);
}

// deps: {
//   onExamine(spot): Promise — examine it (the narration plays meanwhile),
//   onMove(spot, x, y) — a spot was dragged (in %, arrange only),
//   playSfx?(name) — "hover" | "spot" | "observe" (Tab),
//   roomLabel?() — the room's name, over "Leave the area?",
//   onLeave?() — R, then YES: leave the room,
//   onDismiss?() — Escape or right-click while a line is being read (ends it)
// }
export function createExamineMode(deps) {
    let root = null;           // the room: where the cursor looks for spots
    let top = null;            // above everything: the cursor, the text box
    let roomKey = "";
    let spots = [];
    let hovered = null;
    let busy = false;
    let arranging = false;
    let endNarration = null;
    let reticle = null;
    let pointer = null;        // last pointer position: { x, y, over: 'room' | 'person' | null }

    const isOpen = () => Boolean(root && root.isConnected);

    function close() {
        if (!root) return;
        document.body.classList.remove("dangan-examine-ambient");
        endNarration?.();
        closeChoice();
        clearRings();
        root.remove();
        top?.remove();
        root = null;
        top = null;
        roomKey = "";
        reticle = null;
        pointer = null;
        hovered = null;
        arranging = false;
        busy = false;
        document.removeEventListener("keydown", onKey, true);
        document.removeEventListener("pointermove", onPointerMove, true);
    }

    const isTyping = (el) => Boolean(el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable));
    const BLOCKING = ".popup:not([hidden]), dialog[open], #dangan_monopad_panel.open, .dangan-grab-modal, #dangan-diorama, #dangan-gift-pick-modal";
    const take = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };

    // Keys, as in a 3D room: Tab rings everything you can look at or talk
    // to, R asks to leave. Escape is only taken while it means something here.
    function onKey(e) {
        if (!isOpen()) return;
        const k = String(e.key || "").toLowerCase();
        // Leave the area? Y / Enter = yes, N / R / Esc = no, arrows move.
        if (choice) {
            if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(k)) {
                take(e);
                selectChoice(choice.sel === "yes" ? "no" : "yes");
                return;
            }
            if (["y", "enter", "n", "r", "escape"].includes(k)) {
                take(e);
                if (!e.repeat) answerChoice(k === "y" || (k === "enter" && choice.sel === "yes"));
            }
            return;
        }
        if (k === "escape") {
            if (busy) { take(e); deps.onDismiss?.(); return; }
            if (arranging) { take(e); toggleArrange(); }
            return;
        }
        if (k !== "tab" && k !== "r") return;
        if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || isTyping(document.activeElement)) return;
        const body = document.body.classList;
        if (!body.contains("dangan-ow-scene-active") || body.contains("dangan-ow-conversation-view")) return;
        if (busy || arranging || document.querySelector(BLOCKING)) return;
        take(e);
        if (e.repeat) return;
        if (k === "tab") notice();
        else askLeave();
    }

    // ── Tab: NOTICE ──
    let ringsTimer = 0;
    function clearRings() {
        clearTimeout(ringsTimer);
        top?.querySelector(".dangan-r3d-rings")?.remove();
    }
    function notice() {
        if (!top) return;
        // Once per showing: Tab again only once the rings have gone.
        if (top.querySelector(".dangan-r3d-rings")) return;
        clearRings();
        deps.playSfx?.("observe");
        const rings = document.createElement("div");
        rings.className = "dangan-r3d-rings is-on";
        const add = (kind, x, y) => {
            const r = document.createElement("div");
            r.className = `dangan-r3d-ring${kind === "person" ? " is-person" : ""}`;
            r.style.left = `${x}px`;
            r.style.top = `${y}px`;
            rings.appendChild(r);
        };
        for (const el of document.querySelectorAll("#dangan-overworld .dangan-ow-sprite[data-key]")) {
            if (el.style.visibility === "hidden") continue;
            const r = el.getBoundingClientRect();
            if (r.width) add("person", r.left + r.width / 2, r.top + r.height * 0.3);
        }
        for (const sp of spots) add("thing", (sp.x / 100) * window.innerWidth, (sp.y / 100) * window.innerHeight);
        top.appendChild(rings);
        ringsTimer = setTimeout(clearRings, 2000);
    }

    // ── R: Leave the area? ──
    let choice = null;   // { el, sel }
    const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    function askLeave() {
        if (!top || choice) return;
        const el = document.createElement("div");
        el.className = "dangan-r3d-leave";
        el.setAttribute("role", "dialog");
        el.setAttribute("aria-label", "Leave the area?");
        const opt = (a, key, label, i) => `<button type="button" data-a="${a}" style="--i:${i}"${a === "yes" ? ' class="is-sel"' : ""}><span class="dangan-r3d-leave-key">${key}</span><span class="dangan-r3d-leave-label">${label}</span></button>`;
        el.innerHTML = `<div class="dangan-r3d-leave-q"><span class="dangan-r3d-leave-kicker">${esc(deps.roomLabel?.() || "Exit")}</span><span class="dangan-r3d-leave-title">Leave the area?</span></div>`
            + `<div class="dangan-r3d-leave-opts">${opt("yes", "Y", "YES", 1)}${opt("no", "N", "NO", 2)}</div>`;
        el.addEventListener("pointerover", (e) => { const b = e.target.closest("button[data-a]"); if (b) selectChoice(b.dataset.a); });
        el.addEventListener("click", (e) => {
            const a = e.target.closest("[data-a]")?.dataset.a;
            if (!a) return;
            e.stopPropagation();
            answerChoice(a === "yes");
        });
        top.appendChild(el);
        choice = { el, sel: "yes" };
        updateReticle();
        el.querySelector('[data-a="yes"]')?.focus({ preventScroll: true });
    }
    function selectChoice(a) {
        if (!choice) return;
        choice.sel = a;
        for (const b of choice.el.querySelectorAll("button[data-a]")) b.classList.toggle("is-sel", b.dataset.a === a);
    }
    function closeChoice() {
        choice?.el.remove();
        choice = null;
    }
    function answerChoice(yes) {
        closeChoice();
        updateReticle();
        if (yes) deps.onLeave?.();
    }

    // The spot nearest the pointer, if it's close enough.
    function spotAt(clientX, clientY) {
        const unit = Math.min(window.innerWidth, window.innerHeight) / 100;
        let best = null;
        let bestDist = HIT_RADIUS_VMIN * unit;
        for (const spot of spots) {
            const d = Math.hypot(clientX - (spot.x / 100) * window.innerWidth, clientY - (spot.y / 100) * window.innerHeight);
            if (d <= bestDist) { best = spot; bestDist = d; }
        }
        return best;
    }

    const spriteOf = (el) => el?.closest?.("#dangan-overworld .dangan-ow-sprite[data-key]") || null;
    const personLabel = (sprite) => sprite?.querySelector?.(".dangan-ow-sprite-img")?.alt || sprite?.dataset?.name || "";

    // Watched on the whole page: people stand above the layer, and the
    // cursor leaves the room for the buttons and the chat.
    function onPointerMove(e) {
        if (!root) return;
        const t = e.target;
        const sprite = spriteOf(t);
        const over = t === root || root.contains(t) ? "room" : sprite && sprite.style.visibility !== "hidden" ? "person" : null;
        pointer = { x: e.clientX, y: e.clientY, over, sprite: over === "person" ? sprite : null };
        hovered = over === "room" && !busy && !arranging ? spotAt(e.clientX, e.clientY) : null;
        updateReticle();
    }

    function updateReticle() {
        if (!reticle) return;
        if (!pointer?.over || busy || arranging || choice) { reticle.update({ visible: false }); return; }
        let target = null;
        if (hovered) target = { kind: "thing", id: hovered.id, label: hovered.examined ? `${hovered.label} ✓` : hovered.label };
        else if (pointer.sprite) target = { kind: "person", id: pointer.sprite.dataset.key, label: personLabel(pointer.sprite) };
        reticle.update({ visible: true, x: pointer.x, y: pointer.y, target });
    }

    async function onClick(e) {
        if (busy || e.button !== 0 || arranging || choice) return;
        const spot = spotAt(e.clientX, e.clientY);
        if (!spot) return;
        deps.playSfx?.("spot");
        busy = true;
        root.classList.add("dex-busy");
        updateReticle();
        try { await deps.onExamine(spot); } finally {
            spot.examined = true;
            busy = false;
            if (root) {
                root.classList.remove("dex-busy");
                hovered = pointer?.over === "room" ? spotAt(pointer.x, pointer.y) : null;
                updateReticle();
            }
        }
    }

    function renderMarks() {
        root.querySelectorAll(".dex-mark").forEach((el) => el.remove());
        for (const spot of spots) {
            const mark = document.createElement("div");
            mark.className = "dex-mark";
            mark.title = spot.label;
            mark.style.left = `${spot.x}%`;
            mark.style.top = `${spot.y}%`;
            mark.addEventListener("pointerdown", (e) => startDrag(e, mark, spot));
            root.appendChild(mark);
        }
    }

    function startDrag(e, mark, spot) {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const start = { x: e.clientX, y: e.clientY };
        let dragging = false;
        mark.setPointerCapture?.(e.pointerId);
        const move = (ev) => {
            if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_THRESHOLD_PX) return;
            dragging = true;
            mark.classList.add("dragging");
            spot.x = Math.max(2, Math.min(98, (ev.clientX / window.innerWidth) * 100));
            spot.y = Math.max(2, Math.min(98, (ev.clientY / window.innerHeight) * 100));
            mark.style.left = `${spot.x}%`;
            mark.style.top = `${spot.y}%`;
        };
        const up = () => {
            mark.removeEventListener("pointermove", move);
            mark.removeEventListener("pointerup", up);
            mark.removeEventListener("pointercancel", up);
            mark.classList.remove("dragging");
            if (dragging) deps.onMove?.(spot, Math.round(spot.x * 10) / 10, Math.round(spot.y * 10) / 10);
        };
        mark.addEventListener("pointermove", move);
        mark.addEventListener("pointerup", up);
        mark.addEventListener("pointercancel", up);
    }

    function toggleArrange() {
        if (!isOpen() || busy) return false;
        arranging = !arranging;
        root.classList.toggle("dex-arrange", arranging);
        hovered = null;
        updateReticle();
        return arranging;
    }

    // A text box of its own, for when the VN box isn't on. Click, Enter or
    // Space moves through the sentences.
    function showNarration({ name = "", text = "" } = {}) {
        if (!isOpen()) return Promise.resolve();
        const parts = splitSentences(text);
        if (!parts.length) return Promise.resolve();
        return new Promise((resolve) => {
            const box = document.createElement("div");
            box.className = "dex-text";
            let i = 0;
            const render = () => { box.innerHTML = `${name ? `<b></b>` : ""}<span></span>`; if (name) box.querySelector("b").textContent = name; box.querySelector("span").textContent = parts[i]; };
            const finish = () => {
                endNarration = null;
                box.remove();
                document.removeEventListener("keydown", next, true);
                resolve();
            };
            const next = (e) => {
                if (e?.type === "keydown" && !["Enter", " "].includes(e.key)) return;
                e?.preventDefault?.();
                e?.stopPropagation?.();
                i += 1;
                if (i < parts.length) { render(); return; }
                finish();
            };
            endNarration = finish;
            render();
            box.addEventListener("click", next);
            document.addEventListener("keydown", next, true);
            top.appendChild(box);
        });
    }

    // The room's spots, for room `key` (index.js: which room, and whether
    // they're daily life's or the case's). The same key just updates them.
    function open(list, key = "") {
        ensureStyle();
        if (isOpen() && key && key === roomKey) { setSpots(list); return; }
        close();
        roomKey = key;
        root = document.createElement("div");
        root.id = ROOT_ID;
        root.setAttribute("aria-label", "The room: point at things to examine them");
        top = document.createElement("div");
        top.id = TOP_ID;
        reticle = createReticle(top, { onTarget: (t) => { if (t.kind === "thing") deps.playSfx?.("hover"); } });
        root.addEventListener("click", (e) => { void onClick(e); });
        root.addEventListener("contextmenu", (e) => {
            if (!busy) return;
            e.preventDefault();
            deps.onDismiss?.();
        });
        root.addEventListener("pointerleave", () => { if (pointer?.over === "room") { pointer = null; hovered = null; updateReticle(); } });
        document.body.appendChild(root);
        document.body.appendChild(top);
        document.body.classList.add("dangan-examine-ambient");
        document.addEventListener("keydown", onKey, true);
        document.addEventListener("pointermove", onPointerMove, true);
        setSpots(list);
    }

    function setSpots(list) {
        if (!isOpen()) return;
        spots = (list || []).map((s) => ({ ...s }));
        hovered = null;
        renderMarks();
        updateReticle();
    }

    return {
        open,
        close,
        isOpen,
        roomKey: () => roomKey,
        isBusy: () => busy,
        isArranging: () => arranging,
        // Exploring the room (or answering "Leave the area?"): Tab, R and the
        // prompt's keys are this layer's. The VN box (index.js) stands aside
        // for them, as it does while exploring in 3D. While a line is being
        // read, its keys stay the VN box's (they move the line on).
        ownsKeys: () => {
            if (!isOpen()) return false;
            const body = document.body.classList;
            if (!body.contains("dangan-ow-scene-active") || body.contains("dangan-ow-conversation-view")) return false;
            if (choice) return true;
            return !busy && !body.contains("dangan-vn-aside");
        },
        toggleArrange,
        setSpots,
        showNarration,
        doneThinking: () => {},
        // Ends the text box early.
        dismissNarration: () => endNarration?.(),
    };
}
