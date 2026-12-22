// vfx/lineSpawnEditor.js
//
// Line spawn editor: build your own line spawn variations for the debate
// games (Nonstop Debate, Mass Panic Debate, Rebuttal Showdown): where a
// line appears, how it enters (keyframes), how it drifts while it's up, and
// how it leaves (keyframes). Previewed live on a small stage with a sample
// statement, so it works anywhere. Presets are plain data
// (trial/lineSpawns.js), saved in the extension settings, importable /
// exportable as JSON.
//
//   const ed = createLineSpawnEditor({ getSpawns, saveSpawns, getSettings, setSetting });
//   ed.open();

import {
    SPAWN_MODES, SPAWN_FIELDS, HOLD_FIELDS, SPAWN_DEFAULTS, SPAWN_EASES, SPAWN_TEMPLATES,
    normalizeSpawn, compileSpawn, restPoint,
} from "../trial/lineSpawns.js";
import { layoutStatement, renderStatementHtml, LAYOUTS } from "./nsdStatementLayout.js";

const OVERLAY_ID = "dgn-spawn-editor";
const SAMPLE = "Then [[the culprit]] never left the library!";   // short enough for every layout

const FIELD_UI = {
    x:       { label: "Left / right",  min: -1,   max: 1,   step: 0.005, hint: "Offset in screen widths (MPD: panel widths)" },
    y:       { label: "Up / down",     min: -1,   max: 1,   step: 0.005, hint: "Offset in screen heights" },
    z:       { label: "Depth",         min: -4,   max: 0.85, step: 0.01, hint: "Toward the camera (+) or away (−)" },
    rot:     { label: "Roll (°)",      min: -360, max: 360, step: 1,     hint: "" },
    rotY:    { label: "Turn (°)",      min: -90,  max: 90,  step: 1,     hint: "Turns the line away in perspective" },
    scale:   { label: "Scale",         min: 0,    max: 4,   step: 0.01,  hint: "" },
    opacity: { label: "Opacity",       min: 0,    max: 1,   step: 0.01,  hint: "" },
    blur:    { label: "Blur (px)",     min: 0,    max: 20,  step: 0.5,   hint: "2D only" },
};
const HOLD_UI = {
    x:     { label: "Drift →",   min: -0.1, max: 0.1, step: 0.001, hint: "Screen widths per second" },
    y:     { label: "Drift ↓",   min: -0.1, max: 0.1, step: 0.001, hint: "Screen heights per second" },
    rot:   { label: "Spin (°/s)", min: -90, max: 90,  step: 0.5,   hint: "" },
    scale: { label: "Grow /s",   min: -0.2, max: 0.2, step: 0.005, hint: "" },
};

function esc(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
const genId = () => `user:${Math.random().toString(36).slice(2, 10)}`;
const clone = (o) => JSON.parse(JSON.stringify(o));

// Accepts one preset, a list, or { lineSpawns: [...] }.
export function parseImportedSpawns(json, existingIds = new Set()) {
    const data = typeof json === "string" ? JSON.parse(json) : json;
    const list = Array.isArray(data) ? data : Array.isArray(data?.lineSpawns) ? data.lineSpawns : data && typeof data === "object" ? [data] : [];
    const ids = new Set(existingIds);
    return list.filter((m) => m && typeof m === "object" && (Array.isArray(m.enter) || Array.isArray(m.exit))).map((m) => {
        const n = normalizeSpawn(m);
        let id = String(m.id || "");
        if (!id.startsWith("user:") || ids.has(id)) id = genId();
        ids.add(id);
        const { builtin, ...rest } = n;
        void builtin;
        return { ...rest, id };
    });
}

// Problems worth a warning.
export function spawnWarnings(spec) {
    const out = [];
    const r = restPoint(spec);
    if (r.x < 0.03 || r.x > 0.97 || r.y < 0.03 || r.y > 0.97) out.push("At rest the line's centre is off screen (or right at the edge).");
    const c = compileSpawn(spec, () => 0.5);
    const rest = c.valuesAt(c.enterMs, Infinity);
    if (rest.opacity < 0.2) out.push("At rest the line is nearly invisible (opacity).");
    if (rest.scale < 0.3) out.push("At rest the line is tiny (scale).");
    if (!normalizeSpawn(spec).exit.length) out.push("No exit keys: the line just disappears when its time is up.");
    return out;
}

export function createLineSpawnEditor({ getSpawns, saveSpawns, getSettings = () => ({}), setSetting = () => {} }) {
    let root = null;
    let spawns = [];
    let current = null;
    let sel = { lane: "enter", i: 0 };
    let life = 4000;
    let playhead = 0;
    let playRaf = 0;
    let saveTimer = 0;
    let preview = null;      // compiled spawn for the preview

    const isTemplate = () => !!current?.builtin;
    const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveSpawns(clone(spawns)), 250); };
    const keys = () => (sel.lane === "exit" ? current.exit : current.enter);

    function build() {
        root = document.createElement("div");
        root.id = OVERLAY_ID;
        root.className = "dgn-cam-editor-like";
        root.innerHTML = `
            <div class="dse-head"><span class="dse-title">LINE SPAWNS</span><button type="button" class="dse-btn" data-act="close" title="Close">✕</button></div>
            <div class="dse-row"><select class="dse-select dse-grow" data-f="preset"></select></div>
            <div class="dse-row dse-wrap">
                <button type="button" class="dse-btn" data-act="new">+ New</button>
                <button type="button" class="dse-btn" data-act="dup">Duplicate</button>
                <button type="button" class="dse-btn dse-danger" data-act="del">Delete</button>
                <button type="button" class="dse-btn" data-act="import">Import</button>
                <button type="button" class="dse-btn" data-act="export">Export</button>
                <button type="button" class="dse-btn" data-act="exportAll">Export all</button>
                <input type="file" class="dse-file" accept=".json,application/json" hidden>
            </div>
            <div class="dse-note dse-tpl-note">Template: read-only, and never used as is. <b>Duplicate</b> it to make your own.</div>
            <div class="dse-body">
                <div class="dse-stage"><div class="dse-stage-inner"><div class="dse-spawnmark"></div><div class="dse-line dangan-statement-single nsd-v3"></div></div></div>
                <div class="dse-row">
                    <button type="button" class="dse-btn dse-play" data-act="play">▶ Play</button>
                    <input type="range" class="dse-scrub dse-grow" min="0" max="4000" step="10" value="0">
                    <span class="dse-time">0 ms</span>
                </div>
                <label class="dse-row dse-small"><span>Time on screen</span><input type="range" data-f="life" min="1500" max="10000" step="100" class="dse-grow"><span class="dse-life">4.0 s</span></label>
                <label class="dse-field"><span>Name</span><input type="text" class="dse-input" data-f="name"></label>
                <div class="dse-field"><span>Used in</span><div class="dse-checks">${Object.entries(SPAWN_MODES).map(([k, v]) => `<label class="dse-check"><input type="checkbox" data-mode="${k}"><span>${v}</span></label>`).join("")}</div></div>
                <div class="dse-grid2">
                    <label class="dse-field"><span>Weight</span><input type="number" min="0" max="10" step="0.1" class="dse-input" data-f="weight"></label>
                    <label class="dse-check dse-field-row"><input type="checkbox" data-f="mirror"><span>Mirror left/right at random</span></label>
                </div>
                <div class="dse-field"><span>Text layouts (Nonstop Debate; none ticked = any)</span><div class="dse-checks dse-checks3">${LAYOUTS.map((l) => `<label class="dse-check"><input type="checkbox" data-layout="${l}"><span>${l}</span></label>`).join("")}</div></div>
                <div class="dse-field"><span>Spawn point (screen fractions; unticked = the game decides)</span>
                    <div class="dse-spawn">
                        <label class="dse-check"><input type="checkbox" data-spawnon="x"><span>X</span></label><input type="number" class="dse-num" data-spawn="x0" min="0" max="1" step="0.01"><span>–</span><input type="number" class="dse-num" data-spawn="x1" min="0" max="1" step="0.01">
                        <label class="dse-check"><input type="checkbox" data-spawnon="y"><span>Y</span></label><input type="number" class="dse-num" data-spawn="y0" min="0" max="1" step="0.01"><span>–</span><input type="number" class="dse-num" data-spawn="y1" min="0" max="1" step="0.01">
                    </div>
                </div>
                <div class="dse-section">KEYFRAMES</div>
                <div class="dse-lane-label">Enter <small>(from the spawn)</small></div>
                <div class="dse-lane" data-lane="enter"><div class="dse-track"></div></div>
                <div class="dse-lane-label">Exit <small>(from when it starts leaving)</small></div>
                <div class="dse-lane" data-lane="exit"><div class="dse-track"></div></div>
                <div class="dse-row dse-wrap">
                    <button type="button" class="dse-btn" data-act="addEnter">+ Enter key</button>
                    <button type="button" class="dse-btn" data-act="addExit">+ Exit key</button>
                    <button type="button" class="dse-btn dse-danger" data-act="delKey">Delete key</button>
                </div>
                <div class="dse-keypanel"></div>
                <div class="dse-section">WHILE IT'S UP</div>
                <div class="dse-hold"></div>
                <div class="dse-warn"></div>
                <div class="dse-section">MIX</div>
                <div class="dse-note">How often the game's own spawns play next to yours (0 = only yours). Only matters once you have presets for that game.</div>
                <div class="dse-mix">${Object.entries(SPAWN_MODES).map(([k, v]) => `<label class="dse-row dse-small"><span>${v}</span><input type="range" min="0" max="3" step="0.1" data-mix="${k}" class="dse-grow"><span class="dse-mixval" data-mixval="${k}"></span></label>`).join("")}</div>
            </div>`;
        document.body.appendChild(root);
        wire();
    }

    // ── Rendering ─────────────────────────────────────────────────────────
    function renderSelect() {
        const s = root.querySelector('[data-f="preset"]');
        const opt = (m) => `<option value="${esc(m.id)}">${esc(m.name)} — ${m.modes.map((x) => x.toUpperCase()).join(", ")}</option>`;
        s.innerHTML = `<optgroup label="Yours">${spawns.map(opt).join("") || '<option disabled value="">(none yet)</option>'}</optgroup><optgroup label="Templates">${SPAWN_TEMPLATES.map(opt).join("")}</optgroup>`;
        if (current) s.value = current.id;
    }

    function renderMeta() {
        const ro = isTemplate();
        root.classList.toggle("dse-readonly", ro);
        root.querySelector(".dse-tpl-note").style.display = ro ? "" : "none";
        const q = (f) => root.querySelector(`[data-f="${f}"]`);
        q("name").value = current.name;
        q("weight").value = current.weight;
        q("mirror").checked = current.mirror;
        q("life").value = life;
        root.querySelector(".dse-life").textContent = `${(life / 1000).toFixed(1)} s`;
        root.querySelectorAll("[data-mode]").forEach((cb) => { cb.checked = current.modes.includes(cb.dataset.mode); });
        root.querySelectorAll("[data-layout]").forEach((cb) => { cb.checked = current.layouts.includes(cb.dataset.layout); });
        for (const ax of ["x", "y"]) {
            const r = current.spawn?.[ax];
            root.querySelector(`[data-spawnon="${ax}"]`).checked = !!r;
            root.querySelector(`[data-spawn="${ax}0"]`).value = r ? r[0] : (ax === "x" ? 0.5 : 0.45);
            root.querySelector(`[data-spawn="${ax}1"]`).value = r ? r[1] : (ax === "x" ? 0.5 : 0.45);
        }
        root.querySelectorAll(".dse-body input:not([data-mix]):not(.dse-scrub):not([data-f='life'])").forEach((el) => { el.disabled = ro; });
        root.querySelector('[data-act="del"]').disabled = ro;
        const mix = getSettings()?.lineSpawnBuiltinWeight || {};
        root.querySelectorAll("[data-mix]").forEach((r) => {
            const v = Number.isFinite(Number(mix[r.dataset.mix])) ? Number(mix[r.dataset.mix]) : 1;
            r.value = v;
            root.querySelector(`[data-mixval="${r.dataset.mix}"]`).textContent = v.toFixed(1);
        });
    }

    function laneSpan(lane) {
        const ks = lane === "exit" ? current.exit : current.enter;
        const last = ks.length ? ks[ks.length - 1].t : 0;
        return Math.max(lane === "exit" ? 600 : 1000, last * 1.2);
    }

    function renderLanes() {
        for (const lane of ["enter", "exit"]) {
            const track = root.querySelector(`[data-lane="${lane}"] .dse-track`);
            const span = laneSpan(lane);
            const ks = lane === "exit" ? current.exit : current.enter;
            track.dataset.span = String(span);
            track.innerHTML = ks.map((k, i) => `<div class="dse-key${sel.lane === lane && sel.i === i ? " dse-sel" : ""}" data-key="${lane}:${i}" style="left:${(k.t / span) * 100}%" title="${lane} key ${i + 1}: ${Math.round(k.t)} ms"></div>`).join("");
        }
    }

    function inherited(f) {
        // Value of field f at the selected key when it isn't set there.
        const ks = keys();
        for (let i = sel.i - 1; i >= 0; i--) if (ks[i][f] !== undefined) return mid(ks[i][f]);
        if (sel.lane === "exit") {
            const c = compileSpawn({ ...current, mirror: false }, () => 0.5);
            return c.valuesAt(c.enterMs, Infinity)[f];
        }
        return SPAWN_DEFAULTS[f];
    }
    const mid = (v) => (Array.isArray(v) ? (v[0] + v[1]) / 2 : v);

    function renderKeyPanel() {
        const panel = root.querySelector(".dse-keypanel");
        const k = keys()[sel.i];
        if (!k) { panel.innerHTML = `<div class="dse-note">${sel.lane === "exit" ? "No exit keys yet: + Exit key adds one." : ""}</div>`; return; }
        const ro = isTemplate();
        const fixed = sel.lane === "enter" && sel.i === 0;
        panel.innerHTML = `
            <div class="dse-grid2">
                <label class="dse-field"><span>${sel.lane === "exit" ? "Exit" : "Enter"} key ${sel.i + 1}: time (ms)</span><input type="number" class="dse-input" data-kt min="0" step="20" value="${Math.round(k.t)}" ${ro || fixed ? "disabled" : ""}></label>
                <label class="dse-field"><span>Easing into it</span><select class="dse-select" data-ke ${ro || fixed ? "disabled" : ""}>${Object.keys(SPAWN_EASES).map((e) => `<option value="${e}"${(k.ease || "inOut") === e ? " selected" : ""}>${e}</option>`).join("")}</select></label>
            </div>
            <div class="dse-kf-head"><span>Unticked = carried over from before.</span><span>value</span><span>±rand</span></div>
            ${SPAWN_FIELDS.map((f) => {
                const ui = FIELD_UI[f], raw = k[f], set = raw !== undefined;
                const v = set ? mid(raw) : inherited(f);
                const j = Array.isArray(raw) ? Math.abs(raw[1] - raw[0]) / 2 : 0;
                const dis = ro || !set ? "disabled" : "";
                return `<div class="dse-kf${set ? "" : " dse-inherit"}" data-field="${f}" title="${esc(ui.hint)}">
                    <label class="dse-check"><input type="checkbox" data-kset ${set ? "checked" : ""} ${ro ? "disabled" : ""}><span>${ui.label}</span></label>
                    <input type="range" data-kv min="${ui.min}" max="${ui.max}" step="${ui.step}" value="${v}" ${dis}>
                    <input type="number" class="dse-num" data-kn step="${ui.step}" value="${+Number(v).toFixed(3)}" ${dis}>
                    <input type="number" class="dse-num" data-kj min="0" step="${ui.step}" value="${+j.toFixed(3)}" ${dis}>
                </div>`;
            }).join("")}`;
    }

    function renderHold() {
        const ro = isTemplate();
        root.querySelector(".dse-hold").innerHTML = HOLD_FIELDS.map((f) => {
            const ui = HOLD_UI[f], v = mid(current.hold[f] ?? 0);
            return `<div class="dse-kf" data-hold="${f}" title="${esc(ui.hint)}"><span>${ui.label}</span>
                <input type="range" data-hv min="${ui.min}" max="${ui.max}" step="${ui.step}" value="${v}" ${ro ? "disabled" : ""}>
                <input type="number" class="dse-num" data-hn step="${ui.step}" value="${+Number(v).toFixed(4)}" ${ro ? "disabled" : ""}><span></span></div>`;
        }).join("");
    }

    function renderWarnings() {
        root.querySelector(".dse-warn").innerHTML = spawnWarnings(current).map((w) => `<div>⚠ ${esc(w)}</div>`).join("");
    }

    function renderScrub() {
        const scrub = root.querySelector(".dse-scrub");
        scrub.max = String(life);
        scrub.value = String(Math.round(playhead));
        root.querySelector(".dse-time").textContent = `${Math.round(playhead)} ms`;
    }

    // The preview: the sample line at `playhead` on a 16:9 stage.
    function rebuildPreview() {
        preview = compileSpawn(current, () => 0.5);
        const line = root.querySelector(".dse-line");
        const layout = layoutStatement(SAMPLE, current.layouts.length ? { allow: current.layouts, avoid: "" } : { allow: ["flat"], avoid: "" });
        line.innerHTML = renderStatementHtml(layout, esc);
        drawPreview();
    }
    function drawPreview() {
        if (!preview) return;
        const stage = root.querySelector(".dse-stage-inner");
        const W = stage.clientWidth || 400, H = stage.clientHeight || 225;
        const sx = preview.spawn?.x ?? 0.5, sy = preview.spawn?.y ?? 0.45;
        const v = preview.valuesAt(playhead, life);
        const k = W / 1280;
        const z = Math.min(0.85, v.z || 0) * 900 * k;
        const depth = (z || v.rotY) ? ` perspective(${(900 * k).toFixed(0)}px) translateZ(${z.toFixed(1)}px) rotateY(${(v.rotY || 0).toFixed(1)}deg)` : "";
        const line = root.querySelector(".dse-line");
        line.style.transform = `translate(${((sx + v.x) * W).toFixed(1)}px, ${((sy + v.y) * H).toFixed(1)}px) translate(-50%, -50%)${depth} rotate(${v.rot.toFixed(1)}deg) scale(${Math.max(0, v.scale).toFixed(3)})`;
        line.style.opacity = String(Math.max(0, Math.min(1, v.opacity)));
        line.style.filter = v.blur > 0.05 ? `blur(${(v.blur * k).toFixed(2)}px)` : "";
        const mark = root.querySelector(".dse-spawnmark");
        mark.style.left = `${sx * 100}%`;
        mark.style.top = `${sy * 100}%`;
    }

    function play() {
        stopPlay();
        if (playhead >= life) playhead = 0;
        const t0 = performance.now() - playhead;
        const tick = (now) => {
            playhead = now - t0;
            if (playhead >= life + 500) playhead = 0;   // loop, with a short pause off screen
            const t = Math.min(playhead, life);
            const keep = playhead;
            playhead = t;
            drawPreview();
            renderScrub();
            playhead = keep;
            playRaf = requestAnimationFrame(tick);
        };
        playRaf = requestAnimationFrame(tick);
        root.querySelector('[data-act="play"]').textContent = "■ Stop";
    }
    function stopPlay() {
        if (playRaf) cancelAnimationFrame(playRaf);
        playRaf = 0;
        playhead = Math.min(playhead, life);
        const b = root?.querySelector('[data-act="play"]');
        if (b) b.textContent = "▶ Play";
    }

    function renderAll() {
        renderSelect();
        renderMeta();
        renderLanes();
        renderKeyPanel();
        renderHold();
        renderWarnings();
        renderScrub();
        rebuildPreview();
    }

    // ── Editing ───────────────────────────────────────────────────────────
    function select(id) {
        const m = spawns.find((x) => x.id === id) || SPAWN_TEMPLATES.find((x) => x.id === id);
        if (!m) return;
        current = m.builtin ? { ...clone(m), builtin: true } : m;
        sel = { lane: "enter", i: 0 };
        renderAll();
    }

    function changed({ lanes = false, keyPanel = false, hold = false } = {}) {
        if (isTemplate()) return;
        const id = current.id;
        Object.assign(current, normalizeSpawn(current), { id });
        delete current.builtin;
        if (lanes) renderLanes();
        if (keyPanel) renderKeyPanel();
        if (hold) renderHold();
        renderWarnings();
        renderSelect();
        rebuildPreview();
        persist();
    }

    function newSpawn(from = null) {
        const base = from ? clone(from) : {
            name: "My spawn", modes: ["nsd"], mirror: true, weight: 1, layouts: [], spawn: null,
            enter: [{ t: 0, x: -0.2, opacity: 0 }, { t: 450, x: 0, opacity: 1, ease: "out" }],
            hold: { x: 0.01 }, exit: [{ t: 300, x: 0.15, opacity: 0, ease: "in" }],
        };
        delete base.builtin;
        const m = { ...normalizeSpawn(base), id: genId(), name: from ? `${from.name} (copy)` : base.name };
        delete m.builtin;
        spawns.push(m);
        persist();
        select(m.id);
    }

    function download(name, data) {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }
    const plain = (m) => { const { builtin, ...rest } = m; void builtin; return clone(rest); };
    const slug = (s) => String(s || "spawn").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "spawn";

    function addKey(lane) {
        if (isTemplate()) return;
        const ks = lane === "exit" ? current.exit : current.enter;
        const t = (ks.length ? ks[ks.length - 1].t : 0) + (lane === "exit" ? 250 : 300);
        ks.push({ t });
        sel = { lane, i: ks.length - 1 };
        changed({ lanes: true, keyPanel: true });
    }

    function wire() {
        root.addEventListener("click", (e) => {
            const act = e.target.closest("[data-act]")?.dataset.act;
            if (!act) {
                const key = e.target.closest("[data-key]");
                if (key) {
                    const [lane, i] = key.dataset.key.split(":");
                    sel = { lane, i: Number(i) };
                    renderLanes(); renderKeyPanel();
                }
                return;
            }
            if (act === "close") close();
            else if (act === "new") newSpawn();
            else if (act === "dup") newSpawn(current);
            else if (act === "del" && !isTemplate()) {
                if (!window.confirm(`Delete "${current.name}"?`)) return;
                spawns = spawns.filter((m) => m !== current);
                persist();
                select(spawns[0]?.id || SPAWN_TEMPLATES[0].id);
            } else if (act === "export") download(`line-spawn-${slug(current.name)}.json`, plain(current));
            else if (act === "exportAll") download("line-spawns.json", { lineSpawns: spawns.map(plain) });
            else if (act === "import") root.querySelector(".dse-file").click();
            else if (act === "play") { if (playRaf) stopPlay(); else play(); }
            else if (act === "addEnter") addKey("enter");
            else if (act === "addExit") addKey("exit");
            else if (act === "delKey" && !isTemplate()) {
                const ks = keys();
                if (sel.lane === "enter" && (sel.i === 0 || ks.length <= 1)) return;
                ks.splice(sel.i, 1);
                sel.i = Math.max(0, Math.min(sel.i, ks.length - 1));
                changed({ lanes: true, keyPanel: true });
            }
        });

        root.querySelector(".dse-file").addEventListener("change", async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
                const got = parseImportedSpawns(await file.text(), new Set(spawns.map((m) => m.id)));
                if (!got.length) throw new Error("no line spawns in that file");
                spawns.push(...got);
                persist();
                select(got[0].id);
                window.toastr?.success?.(`${got.length} line spawn${got.length > 1 ? "s" : ""} imported.`, "Danganronpa");
            } catch (err) {
                window.toastr?.error?.(`Import failed: ${err.message || err}`, "Danganronpa");
            }
        });

        root.addEventListener("input", (e) => {
            const el = e.target;
            if (el.classList.contains("dse-scrub")) { stopPlay(); playhead = Number(el.value); renderScrub(); drawPreview(); return; }
            if (el.dataset.f === "life") { life = Number(el.value); root.querySelector(".dse-life").textContent = `${(life / 1000).toFixed(1)} s`; renderScrub(); drawPreview(); return; }
            if (el.dataset.mix) {
                const mix = { nsd: 1, mpd: 1, rs: 1, ...(getSettings()?.lineSpawnBuiltinWeight || {}) };
                mix[el.dataset.mix] = Number(el.value);
                setSetting("lineSpawnBuiltinWeight", mix);
                root.querySelector(`[data-mixval="${el.dataset.mix}"]`).textContent = Number(el.value).toFixed(1);
                return;
            }
            if (isTemplate()) return;
            if (el.dataset.f === "name") { current.name = el.value; renderSelect(); persist(); return; }
            if (el.dataset.f === "weight") { current.weight = Number(el.value); changed(); return; }
            const row = el.closest("[data-field]");
            if (row && el.matches("[data-kv],[data-kn],[data-kj]")) {
                if (el.matches("[data-kv]")) row.querySelector("[data-kn]").value = el.value;
                if (el.matches("[data-kn]")) row.querySelector("[data-kv]").value = el.value;
                const v = Number(row.querySelector("[data-kn]").value);
                const j = Math.abs(Number(row.querySelector("[data-kj]").value) || 0);
                if (!Number.isFinite(v)) return;
                keys()[sel.i][row.dataset.field] = j > 0 ? [+(v - j).toFixed(4), +(v + j).toFixed(4)] : v;
                changed();
                return;
            }
            const hrow = el.closest("[data-hold]");
            if (hrow) {
                if (el.matches("[data-hv]")) hrow.querySelector("[data-hn]").value = el.value;
                if (el.matches("[data-hn]")) hrow.querySelector("[data-hv]").value = el.value;
                const v = Number(hrow.querySelector("[data-hn]").value);
                if (Number.isFinite(v)) { current.hold[hrow.dataset.hold] = v; changed(); }
            }
        });

        root.addEventListener("change", (e) => {
            const el = e.target;
            if (el.dataset.f === "preset") { select(el.value); return; }
            if (isTemplate()) return;
            if (el.dataset.f === "mirror") { current.mirror = el.checked; changed(); return; }
            if (el.dataset.mode) {
                const set = new Set(current.modes);
                if (el.checked) set.add(el.dataset.mode); else set.delete(el.dataset.mode);
                current.modes = set.size ? [...set] : [el.dataset.mode];
                if (!set.size) el.checked = true;
                changed();
                return;
            }
            if (el.dataset.layout) {
                const set = new Set(current.layouts);
                if (el.checked) set.add(el.dataset.layout); else set.delete(el.dataset.layout);
                current.layouts = [...set];
                changed();
                return;
            }
            if (el.dataset.spawnon || el.dataset.spawn) {
                const sp = {};
                for (const ax of ["x", "y"]) {
                    if (!root.querySelector(`[data-spawnon="${ax}"]`).checked) continue;
                    sp[ax] = [Number(root.querySelector(`[data-spawn="${ax}0"]`).value), Number(root.querySelector(`[data-spawn="${ax}1"]`).value)];
                }
                current.spawn = Object.keys(sp).length ? sp : null;
                changed();
                return;
            }
            const k = keys()[sel.i];
            if (!k) return;
            if (el.matches("[data-kset]")) {
                const f = el.closest("[data-field]").dataset.field;
                if (el.checked) k[f] = +Number(inherited(f)).toFixed(4); else delete k[f];
                changed({ keyPanel: true });
            } else if (el.matches("[data-kt]")) {
                k.t = Math.max(sel.lane === "exit" ? 1 : 1, Math.round(Number(el.value) || 0));
                const ks = keys();
                ks.sort((a, b) => a.t - b.t);
                sel.i = ks.indexOf(k);
                changed({ lanes: true, keyPanel: true });
            } else if (el.matches("[data-ke]")) { k.ease = el.value; changed(); }
        });

        // Drag keys along their lane (not the first enter key: always 0).
        let drag = null;
        root.querySelectorAll(".dse-lane").forEach((laneEl) => {
            laneEl.addEventListener("pointerdown", (e) => {
                const keyEl = e.target.closest("[data-key]");
                if (!keyEl || isTemplate()) return;
                const [lane, i] = keyEl.dataset.key.split(":");
                sel = { lane, i: Number(i) };
                renderKeyPanel();
                if (lane === "enter" && Number(i) === 0) { renderLanes(); return; }
                const rect = laneEl.querySelector(".dse-track").getBoundingClientRect();
                const span = Number(laneEl.querySelector(".dse-track").dataset.span) || 1000;
                drag = { lane, key: keys()[Number(i)], rect, span, el: keyEl, moved: false };
                laneEl.setPointerCapture(e.pointerId);
            });
            laneEl.addEventListener("pointermove", (e) => {
                if (!drag) return;
                const t = Math.max(1, Math.round((((e.clientX - drag.rect.left) / drag.rect.width) * drag.span) / 10) * 10);
                drag.key.t = Math.min(20000, t);
                drag.moved = true;
                drag.el.style.left = `${(drag.key.t / drag.span) * 100}%`;
            });
            const end = () => {
                if (!drag) return;
                const { key, moved, lane } = drag;
                drag = null;
                if (!moved) return;
                const ks = lane === "exit" ? current.exit : current.enter;
                ks.sort((a, b) => a.t - b.t);
                sel = { lane, i: ks.indexOf(key) };
                changed({ lanes: true, keyPanel: true });
            };
            laneEl.addEventListener("pointerup", end);
            laneEl.addEventListener("pointercancel", end);
        });

        root.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); e.stopPropagation(); });
        window.addEventListener("resize", () => { if (root?.style.display !== "none") drawPreview(); });
    }

    function open({ spawnId = null } = {}) {
        spawns = (getSpawns() || []).filter((m) => m && typeof m === "object").map((m) => ({ ...normalizeSpawn(m), id: String(m.id || genId()) }));
        spawns.forEach((m) => { delete m.builtin; });
        if (!root) build();
        root.style.display = "";
        select(spawnId || spawns[0]?.id || SPAWN_TEMPLATES[0].id);
    }

    function close() {
        stopPlay();
        clearTimeout(saveTimer);
        saveSpawns(clone(spawns));
        if (root) root.style.display = "none";
    }

    return { open, close, get isOpen() { return !!root && root.style.display !== "none"; } };
}
