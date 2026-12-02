// Examine mode, after the games' investigations: no markers on the room.
// The 3D rooms' exploration cursor (room3d/reticle.js) roams it: over
// something you can examine it becomes the magnifier in a blue square with a
// gold line to the thing's name; over a person, the pink ring with a speech
// bubble (clicking talks to them). Clicking a thing examines it. ARRANGE shows where
// the spots are so they can be dragged onto the room's picture.
// index.js supplies the spots and does the examining. While it's open the
// overworld's right-hand buttons step aside and EXAMINING / LOOK AT… /
// ARRANGE / REGENERATE take their slots, in the same style.

import { createReticle } from "./room3d/reticle.js";

const STYLE_ID = "dangan-examine-style";
const ROOT_ID = "dangan-examine";
const DRAG_THRESHOLD_PX = 6;
// How close (in % of the shorter screen side) the cursor must be to a spot.
const HIT_RADIUS_VMIN = 6.5;

const GOLD = "#f6d21f";

const CSS = `
#${ROOT_ID} { position: fixed; inset: 0; z-index: 45; cursor: none; }
#${ROOT_ID}.dex-busy { cursor: progress; }
#${ROOT_ID} .dex-btns, #${ROOT_ID} form.dex-plate, #${ROOT_ID} .dex-text { cursor: auto; }
#${ROOT_ID}.dex-arrange { cursor: default; }
#${ROOT_ID} .dex-plate {
    position: absolute; left: 50%; bottom: 7vh; transform: translateX(-50%) skewX(-18deg);
    min-width: min(420px, 70vw); padding: 7px 40px; box-sizing: border-box; text-align: center;
    background: linear-gradient(180deg, #ffe55a 0%, ${GOLD} 45%, #d9b308 100%);
    border: 2px solid #fff7c2; outline: 2px solid rgba(0,0,0,0.55);
    box-shadow: 0 3px 0 rgba(0,0,0,0.35), 0 0 0 6px rgba(246,210,31,0.18);
    color: #2a2100; font-family: "Arial", "Helvetica Neue", sans-serif; font-weight: 700;
    font-size: clamp(14px, 1.6vw, 22px); letter-spacing: 0.02em;
    pointer-events: none; transition: opacity 0.2s, filter 0.2s;
}
#${ROOT_ID} .dex-plate > span { display: inline-block; transform: skewX(18deg); }
#${ROOT_ID} .dex-plate::before, #${ROOT_ID} .dex-plate::after {
    content: ""; position: absolute; top: 50%; width: 14px; height: 70%; transform: translateY(-50%);
    border: 3px solid #2a2100; border-width: 0 3px; opacity: 0.55;
}
#${ROOT_ID} .dex-plate::before { left: 10px; }
#${ROOT_ID} .dex-plate::after { right: 10px; }
#${ROOT_ID}.dex-busy .dex-plate:not(.thinking) { opacity: 0; }
#${ROOT_ID} .dex-plate.dim { filter: saturate(0.35) brightness(0.75); opacity: 0.55; }
#${ROOT_ID} .dex-plate.gone { opacity: 0; }
#${ROOT_ID} .dex-plate.examined > span::after { content: " ✓"; }
#${ROOT_ID} .dex-btns { position: absolute; top: 240px; right: -10px; display: flex; flex-direction: column; gap: 10px; align-items: flex-end; }
#${ROOT_ID} .dex-btn {
    width: 256px; padding: 8px 14px; box-sizing: border-box; text-align: left; cursor: pointer;
    background: rgba(12, 12, 18, 0.82); color: #fff;
    font-family: 'Orbitron', sans-serif; font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase;
    border: 1.5px solid var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.35)); border-radius: 4px;
    box-shadow: 0 0 10px -2px var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.25));
    transform: skewX(-22deg); transition: background 140ms ease, transform 120ms ease;
}
#${ROOT_ID} .dex-btn > span { display: inline-block; transform: skewX(22deg); }
#${ROOT_ID} .dex-btn:hover { background: var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.18)); transform: skewX(-22deg) translateY(-2px); }
#${ROOT_ID} .dex-btn.on { background: ${GOLD}; color: #2a2100; border-color: #fff3a8; }
#${ROOT_ID}.dex-busy .dex-btns { opacity: 0.4; pointer-events: none; }
#${ROOT_ID} .dex-mark {
    position: absolute; width: 30px; height: 30px; transform: translate(-50%, -50%) rotate(45deg);
    border: 2px solid ${GOLD}; background: rgba(20,16,0,0.55); cursor: grab; touch-action: none; display: none;
}
#${ROOT_ID}.dex-arrange .dex-mark { display: block; }
#${ROOT_ID} .dex-mark.dragging { cursor: grabbing; background: rgba(246,210,31,0.45); }
#${ROOT_ID} .dex-plate.thinking > span::after { content: ""; animation: dex-dots 1.2s steps(4) infinite; }
@keyframes dex-dots { 0% { content: ""; } 25% { content: "."; } 50% { content: ".."; } 75% { content: "..."; } }
#${ROOT_ID} form.dex-plate { pointer-events: auto; cursor: default; padding: 5px 40px; display: flex; gap: 10px; align-items: center; }
#${ROOT_ID} form.dex-plate > * { transform: skewX(18deg); }
#${ROOT_ID} form.dex-plate input {
    flex: 1; min-width: 0; background: transparent; border: 0; border-bottom: 2px solid rgba(42,33,0,0.5);
    color: #2a2100; font: inherit; padding: 2px 4px; outline: none;
}
#${ROOT_ID} form.dex-plate input::placeholder { color: rgba(42,33,0,0.55); }
#${ROOT_ID} form.dex-plate button {
    background: #2a2100; color: ${GOLD}; border: 0; font: 700 0.75em Arial, sans-serif; letter-spacing: 0.08em; padding: 4px 10px; cursor: pointer;
}
#${ROOT_ID} .dex-text {
    position: absolute; left: 0; right: 0; bottom: 3vh; min-height: 11vh; padding: 2vh 18vw; box-sizing: border-box;
    background: linear-gradient(90deg, rgba(10,10,12,0.2), rgba(10,10,12,0.9) 12%, rgba(10,10,12,0.9) 88%, rgba(10,10,12,0.2));
    color: #fff; font: 700 clamp(14px, 1.6vw, 22px)/1.4 Arial, sans-serif; cursor: pointer;
}
#${ROOT_ID} .dex-text b { display: block; color: ${GOLD}; font-size: 0.75em; margin-bottom: 4px; }
@media (max-width: 600px) { #${ROOT_ID} .dex-text { padding: 2vh 5vw; } }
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
//   loadSpots(): Promise<{ roomLabel, spots: [{ id, label, x, y, examined }] }>,
//   regenerateSpots?(): the same, with the room's spots made again,
//   onError?(message) — making the spots again failed,
//   onExamine(spot): Promise, onFreeText(text): Promise,
//   onMove(spot, x, y), playSfx?(), onClose?(),
//   onChange?() — open / arrange state changed (the HUD redraws its chips),
//   onDismiss?() — Escape while a line is being read (ends it)
//   getView?() — a 3D room's view, or null for the flat 2D room:
//     { project(spot) -> { x, y } in % or null when off screen,
//       place(spot, x, y) — pin the spot to what's under (x%, y%),
//       look(dx, dy) — turn the camera by a pointer drag in px,
//       onChange(cb) -> unsubscribe — the camera moved }
// }
export function createExamineMode(deps) {
    let root = null;
    let spots = [];
    let hovered = null;
    let busy = false;
    let plateTimer = null;
    let arranging = false;
    let endNarration = null;
    let unwatchView = null;
    let lookDrag = null;
    let reticle = null;
    let pointer = null;            // last pointer position over the room

    // Where a spot is on screen now, in %: fixed in 2D, projected in 3D.
    function spotPos(spot) {
        const view = deps.getView?.();
        return view ? view.project(spot) : { x: spot.x, y: spot.y };
    }

    const isOpen = () => Boolean(root && root.isConnected);

    function close() {
        if (!root) return;
        document.body.classList.remove("dangan-examining");
        root.remove();
        root = null;
        reticle = null;
        pointer = null;
        hovered = null;
        unwatchView?.();
        unwatchView = null;
        lookDrag = null;
        arranging = false;
        clearTimeout(plateTimer);
        document.removeEventListener("keydown", onKey, true);
        deps.onClose?.();
        deps.onChange?.();
    }

    function onKey(e) {
        if (e.key !== "Escape" || !isOpen()) return;
        e.preventDefault();
        e.stopPropagation();
        if (busy) { deps.onDismiss?.(); return; }
        if (root.querySelector("form.dex-plate")) closeAsk();
        else close();
    }

    // The spot nearest the pointer, if it's close enough.
    function spotAt(clientX, clientY) {
        const unit = Math.min(window.innerWidth, window.innerHeight) / 100;
        let best = null;
        let bestDist = HIT_RADIUS_VMIN * unit;
        for (const spot of spots) {
            const p = spotPos(spot);
            if (!p) continue;
            const d = Math.hypot(clientX - (p.x / 100) * window.innerWidth, clientY - (p.y / 100) * window.innerHeight);
            if (d <= bestDist) { best = spot; bestDist = d; }
        }
        return best;
    }

    // The bar only says what's going on ("Looking around…"); names show on
    // the cursor's tag.
    function showPlate(spot) {
        const plate = root?.querySelector("div.dex-plate");
        if (!plate) return;
        clearTimeout(plateTimer);
        if (spot && arranging) {
            plate.querySelector("span").textContent = spot.label;
            plate.classList.remove("dim", "gone", "thinking");
            plate.classList.toggle("examined", Boolean(spot.examined));
        } else if (!plate.classList.contains("gone")) {
            // Fades like the game's bar once the cursor moves off.
            plate.classList.add("dim");
            plateTimer = setTimeout(() => plate.classList.add("gone"), 900);
        }
    }

    // "Examining the globe…" while the narration is written.
    function setThinking(label) {
        const plate = root?.querySelector("div.dex-plate");
        if (!plate) return;
        clearTimeout(plateTimer);
        if (label) {
            plate.querySelector("span").textContent = `Examining ${label}`;
            plate.classList.remove("dim", "gone", "examined");
            plate.classList.add("thinking");
        } else {
            plate.classList.remove("thinking");
            plate.classList.add("gone");
        }
    }

    function onPointerMove(e) {
        if (lookDrag) {
            const dx = e.clientX - lookDrag.x, dy = e.clientY - lookDrag.y;
            if (!lookDrag.moved && Math.hypot(e.clientX - lookDrag.sx, e.clientY - lookDrag.sy) < DRAG_THRESHOLD_PX) return;
            lookDrag.moved = true;
            lookDrag.x = e.clientX;
            lookDrag.y = e.clientY;
            deps.getView?.()?.look(dx, dy);
            return;
        }
        pointer = { x: e.clientX, y: e.clientY, onUi: Boolean(e.target.closest?.(".dex-btns, form.dex-plate, .dex-text")) };
        hovered = busy || arranging || pointer.onUi ? null : spotAt(e.clientX, e.clientY);
        updateReticle();
    }

    // A person in the room under the cursor (examine mode lies over them).
    function personAt(x, y) {
        for (const el of document.elementsFromPoint(x, y)) {
            if (root?.contains(el)) continue;
            const sprite = el.closest?.("#dangan-overworld .dangan-ow-sprite[data-key]");
            if (sprite && sprite.style.visibility !== "hidden") return sprite;
        }
        return null;
    }

    function personLabel(sprite) {
        return sprite?.querySelector?.(".dangan-ow-sprite-img")?.alt || sprite?.dataset?.name || "";
    }

    function updateReticle() {
        if (!reticle) return;
        if (!pointer || pointer.onUi || busy || arranging) { reticle.update({ visible: false }); return; }
        let target = null;
        if (hovered) target = { kind: "thing", id: hovered.id, label: hovered.examined ? `${hovered.label} ✓` : hovered.label };
        else {
            const sprite = personAt(pointer.x, pointer.y);
            if (sprite) target = { kind: "person", id: sprite.dataset.key, label: personLabel(sprite) };
        }
        reticle.update({ visible: true, x: pointer.x, y: pointer.y, target });
    }

    // 3D rooms: dragging on the room turns the camera, like outside examine
    // mode; a press that doesn't move is still a click on a spot.
    function onPointerDown(e) {
        if (e.button !== 0 || !deps.getView?.()) return;
        if (e.target.closest("form.dex-plate, .dex-text, .dex-mark, .dex-btns")) return;
        lookDrag = { sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
        const end = () => {
            window.removeEventListener("pointerup", end);
            window.removeEventListener("pointercancel", end);
            // Keep the flag through this pointerup's click, then drop it.
            setTimeout(() => { lookDrag = null; }, 0);
        };
        window.addEventListener("pointerup", end);
        window.addEventListener("pointercancel", end);
    }

    async function onClick(e) {
        if (lookDrag?.moved) return;
        if (busy || e.button !== 0 || arranging) return;
        if (e.target.closest("form.dex-plate, .dex-text, .dex-btns")) return;
        const spot = spotAt(e.clientX, e.clientY);
        if (!spot) {
            // A person: stop examining and talk to them, as a click on them
            // outside examine mode would.
            const sprite = personAt(e.clientX, e.clientY);
            if (sprite) { close(); sprite.click(); }
            return;
        }
        deps.playSfx?.("spot");
        await run(() => deps.onExamine(spot), spot.label.toLowerCase());
        spot.examined = true;
    }

    // While an examination plays out the room is inert.
    async function run(fn, label = "") {
        busy = true;
        root?.classList.add("dex-busy");
        updateReticle();
        setThinking(label);
        try { await fn(); } finally {
            busy = false;
            hovered = null;
            root?.classList.remove("dex-busy");
            showPlate(null);
            updateReticle();
        }
    }

    function renderMarks() {
        root.querySelectorAll(".dex-mark").forEach((el) => el.remove());
        for (const spot of spots) {
            const mark = document.createElement("div");
            mark.className = "dex-mark";
            mark.title = spot.label;
            mark.addEventListener("pointerdown", (e) => startDrag(e, mark, spot));
            mark._spot = spot;
            root.appendChild(mark);
        }
        positionMarks();
        // In 3D the marks follow the camera.
        unwatchView?.();
        unwatchView = deps.getView?.()?.onChange(positionMarks) || null;
    }

    function positionMarks() {
        if (!root) return;
        for (const mark of root.querySelectorAll(".dex-mark")) {
            if (mark.classList.contains("dragging")) continue;
            const p = spotPos(mark._spot);
            mark.style.display = p ? "" : "none";
            if (p) {
                mark.style.left = `${p.x}%`;
                mark.style.top = `${p.y}%`;
            }
        }
    }

    function startDrag(e, mark, spot) {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const start = { x: e.clientX, y: e.clientY };
        let dragging = false;
        mark.setPointerCapture?.(e.pointerId);
        showPlate(spot);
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
            if (!dragging) return;
            deps.getView?.()?.place(spot, spot.x, spot.y);
            deps.onMove?.(spot, Math.round(spot.x * 10) / 10, Math.round(spot.y * 10) / 10);
            positionMarks();
        };
        mark.addEventListener("pointermove", move);
        mark.addEventListener("pointerup", up);
        mark.addEventListener("pointercancel", up);
    }

    // REGENERATE: the room's spots are made again. If that fails the old
    // ones stay.
    async function regenerate() {
        if (!isOpen() || busy || !deps.regenerateSpots) return;
        closeAsk();
        const opened = root;
        const plate = root.querySelector("div.dex-plate");
        busy = true;
        root.classList.add("dex-busy");
        updateReticle();
        clearTimeout(plateTimer);
        plate.querySelector("span").textContent = "Looking around again";
        plate.classList.remove("dim", "gone", "examined");
        plate.classList.add("thinking");
        try {
            const loaded = await deps.regenerateSpots();
            if (root !== opened) return;
            spots = loaded.spots.map((s) => ({ ...s }));
            renderMarks();
        } catch (err) {
            if (root === opened) deps.onError?.(err?.message || String(err));
        } finally {
            if (root === opened) {
                busy = false;
                hovered = null;
                root.classList.remove("dex-busy");
                plate.classList.remove("thinking");
                plate.classList.add("gone");
                updateReticle();
            }
        }
    }

    // LOOK AT…: the name bar turns into a text field.
    function openAsk() {
        if (!isOpen() || busy || root.querySelector("form.dex-plate")) return;
        if (arranging) toggleArrange();
        const form = document.createElement("form");
        form.className = "dex-plate";
        form.innerHTML = `<input type="text" maxlength="120" placeholder="What do you look at?" aria-label="What to examine"><button type="submit">EXAMINE</button>`;
        form.addEventListener("pointerdown", (e) => e.stopPropagation());
        form.addEventListener("click", (e) => e.stopPropagation());
        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const value = form.querySelector("input").value.trim();
            if (!value || busy) return;
            closeAsk();
            deps.playSfx?.();
            await run(() => deps.onFreeText(value), value);
        });
        root.querySelector("div.dex-plate")?.classList.add("gone");
        root.appendChild(form);
        form.querySelector("input").focus();
    }

    function closeAsk() {
        root?.querySelector("form.dex-plate")?.remove();
    }

    function toggleArrange() {
        if (!isOpen() || busy) return false;
        closeAsk();
        arranging = !arranging;
        root.classList.toggle("dex-arrange", arranging);
        root.querySelector('[data-act="arrange"]')?.classList.toggle("on", arranging);
        hovered = null;
        showPlate(null);
        updateReticle();
        deps.onChange?.();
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
            root.appendChild(box);
        });
    }

    async function open({ ask = false } = {}) {
        ensureStyle();
        close();
        root = document.createElement("div");
        root.id = ROOT_ID;
        root.setAttribute("role", "application");
        root.setAttribute("aria-label", "Examine the room");
        root.innerHTML = `
            <div class="dex-btns">
                <button type="button" class="dex-btn on" data-act="close" title="Stop examining (right-click or Esc)"><span>Examining</span></button>
                <button type="button" class="dex-btn" data-act="ask" title="Examine anything you name"><span>Look at…</span></button>
                <button type="button" class="dex-btn" data-act="arrange" title="Show the examinable spots and drag them onto the room's picture"><span>Arrange</span></button>
                ${deps.regenerateSpots ? `<button type="button" class="dex-btn" data-act="regenerate" title="Make this room's examinable spots again (evidence you found stays found)"><span>Regenerate</span></button>` : ""}
            </div>
            <div class="dex-plate gone"><span></span></div>`;
        const btns = root.querySelector(".dex-btns");
        btns.addEventListener("pointerdown", (e) => e.stopPropagation());
        btns.addEventListener("click", (e) => {
            e.stopPropagation();
            const act = e.target.closest("[data-act]")?.dataset.act;
            if (!act || busy) return;
            deps.playSfx?.();
            if (act === "close") close();
            else if (act === "ask") openAsk();
            else if (act === "arrange") toggleArrange();
            else if (act === "regenerate") void regenerate();
        });
        btns.addEventListener("pointermove", (e) => {
            e.stopPropagation();
            pointer = { x: e.clientX, y: e.clientY, onUi: true };
            hovered = null;
            updateReticle();
        });
        reticle = createReticle(root, { onTarget: (t) => { if (t.kind === "thing") deps.playSfx?.("hover"); } });
        root.addEventListener("pointermove", onPointerMove);
        root.addEventListener("pointerleave", () => { pointer = null; hovered = null; updateReticle(); });
        root.addEventListener("pointerdown", onPointerDown);
        root.addEventListener("click", (e) => { void onClick(e); });
        root.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            if (busy) deps.onDismiss?.();
            else close();
        });
        document.body.appendChild(root);
        document.body.classList.add("dangan-examining");
        document.addEventListener("keydown", onKey, true);
        deps.onChange?.();
        if (ask) openAsk();

        const opened = root;
        const plate = root.querySelector("div.dex-plate");
        plate.querySelector("span").textContent = "Looking around";
        plate.classList.remove("gone");
        plate.classList.add("thinking");
        try {
            const loaded = await deps.loadSpots();
            if (root !== opened) return { ok: false };
            plate.classList.remove("thinking");
            plate.classList.add("gone");
            spots = loaded.spots.map((s) => ({ ...s }));
            renderMarks();
            return { ok: true, count: spots.length };
        } catch (err) {
            if (root !== opened) return { ok: false };
            close();
            return { ok: false, error: err?.message || String(err) };
        }
    }

    return {
        open,
        close,
        isOpen,
        isArranging: () => arranging,
        openAsk,
        toggleArrange,
        regenerate,
        showNarration,
        // Clears "Examining…" once the line is ready to show.
        doneThinking: () => setThinking(null),
        // Ends examine mode's own text box early.
        dismissNarration: () => endNarration?.(),
    };
}
