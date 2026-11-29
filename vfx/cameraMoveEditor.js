// vfx/cameraMoveEditor.js
//
// Camera move editor: make your own 3D courtroom camera moves (debate
// intros, Nonstop Debate statement / phrase shots, talk-phase framings,
// Monokuma) as keyframes, previewed live on the courtroom behind the panel.
// Moves are plain data (trial/cameraMoves.js spec) saved in the extension
// settings, and can be exported / imported as JSON.
//
//   const ed = createCameraMoveEditor({ getMoves, saveMoves, getSettings, setSetting, getPreview });
//   ed.open();
//
// getPreview() -> { court, targets: [actor names], defaultTarget, onClose() } | null

import {
    BUILTIN_MOVES, MOVE_USES, KEY_FIELDS, EASES, normalizeMove, compileMove, cutTimes,
} from "../trial/cameraMoves.js";

const OVERLAY_ID = "dgn-cam-editor";

// Slider ranges and labels for the key fields.
const FIELD_UI = {
    yaw:        { label: "Orbit (yaw°)",        min: -60, max: 60,  step: 0.5,  def: 0,  hint: "Swings the camera around the target" },
    dist:       { label: "Distance (×)",        min: 0.3, max: 4,   step: 0.01, def: 1,  hint: "1 = the standard dialogue framing (ring: how far behind the centre)" },
    height:     { label: "Height",              min: -1,  max: 2,   step: 0.01, def: 0,  hint: "Camera height, in character heights" },
    lookYaw:    { label: "Aim turn (°)",        min: -30, max: 30,  step: 0.5,  def: 0,  hint: "Turns the aim: puts the target off-centre" },
    lookHeight: { label: "Aim height",          min: -1,  max: 1,   step: 0.01, def: 0,  hint: "Raises / lowers the aim, in character heights" },
    lookR:      { label: "Aim reach (ring)",    min: 0,   max: 2,   step: 0.01, def: 1,  hint: "Ring anchor only: the aim's distance from the centre" },
    roll:       { label: "Roll / Dutch (°)",    min: -30, max: 30,  step: 0.5,  def: 0,  hint: "Tilts the frame" },
    fov:        { label: "Lens (fov°)",         min: 0,   max: 90,  step: 1,    def: 0,  hint: "0 = the courtroom's own lens" },
};
const ANCHORS = { target: "On a character", ring: "From the ring centre", throne: "On Monokuma's throne" };

function esc(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
const genId = () => `user:${Math.random().toString(36).slice(2, 10)}`;
const clone = (o) => JSON.parse(JSON.stringify(o));

// Smoothness check, like the unit tests: a jump between frames 16 ms apart
// that isn't at a cut key means the move snaps.
export function findJumps(spec) {
    const ctx = {
        targetAng: 0.8, targetR: 2.2, lookY: 1.6, camY: 1.55, d0: 1.4, fov0: 34,
        ringR: 2.2, chestY: 1.6, unit: 1.7, dir: 1,
        throne: { ang: Math.PI, r: 5.1, lookY: 2.4, camY: 2.4, d0: 1.6 },
    };
    let seq;
    try { seq = compileMove(spec)(ctx, () => 0.5); } catch { return [{ t: 0, msg: "can't be compiled" }]; }
    const cuts = cutTimes(spec);
    const out = [];
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    let prev = seq.rigAt(0);
    const end = Math.max(seq.duration, 16);
    for (let t = 16; t <= end; t += 16) {
        const r = seq.rigAt(t);
        if (!cuts.some((c) => c > t - 16 && c <= t) && (d(r.pos, prev.pos) > 0.12 || d(r.look, prev.look) > 0.12)) {
            out.push({ t, msg: `jumps at ${Math.round(t)} ms (shorten the gap or mark the key as a hard cut)` });
            if (out.length > 3) break;
        }
        prev = r;
    }
    return out;
}

// Accepts one move, a list, or { cameraMoves: [...] }. Returns normalised
// user moves with fresh ids where needed.
export function parseImportedMoves(json, existingIds = new Set()) {
    let data = json;
    if (typeof json === "string") data = JSON.parse(json);
    const list = Array.isArray(data) ? data : Array.isArray(data?.cameraMoves) ? data.cameraMoves : data && typeof data === "object" ? [data] : [];
    const ids = new Set(existingIds);
    return list.filter((m) => m && typeof m === "object" && Array.isArray(m.keys)).map((m) => {
        const n = normalizeMove(m);
        let id = String(m.id || "");
        if (!id.startsWith("user:") || ids.has(id)) id = genId();
        ids.add(id);
        const { builtin, ...rest } = n;
        void builtin;
        return { ...rest, id };
    });
}

export function createCameraMoveEditor({ getMoves, saveMoves, getSettings = () => ({}), setSetting = () => {}, getPreview = () => null }) {
    let root = null;
    let moves = [];               // user moves (editable)
    let current = null;           // the move shown (a user move, or a built-in copy)
    let selKey = 0;
    let playhead = 0;
    let previewTarget = null;
    let handle = null;            // courtroom playMove handle
    let playRaf = 0;
    let saveTimer = 0;

    const isBuiltin = () => !!current?.builtin;

    function persist() {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => saveMoves(clone(moves)), 250);
    }

    function allMoves() { return [...BUILTIN_MOVES, ...moves]; }
    function duration() { return current?.keys?.length ? current.keys[current.keys.length - 1].t : 0; }

    // ── Preview on the courtroom ──────────────────────────────────────────
    function preview(play = false) {
        const pv = getPreview();
        if (!pv?.court || !current) return;
        stopPlay();
        const target = current.anchor === "throne" ? (pv.throneTarget ?? pv.defaultTarget) : (previewTarget ?? pv.defaultTarget);
        handle = pv.court.playMove(current, { target, rand: () => 0.5 });
        if (!handle) return;
        if (!play) { handle.seek(playhead); return; }
        handle.play(playhead);
        const t0 = performance.now() - playhead;
        const tick = (now) => {
            playhead = Math.min(duration(), now - t0);
            renderScrub();
            if (playhead >= duration()) { playRaf = 0; renderPlayBtn(); return; }
            playRaf = requestAnimationFrame(tick);
        };
        playRaf = requestAnimationFrame(tick);
        renderPlayBtn();
    }
    function stopPlay() {
        if (playRaf) cancelAnimationFrame(playRaf);
        playRaf = 0;
        renderPlayBtn();
    }

    // ── Rendering ─────────────────────────────────────────────────────────
    function build() {
        root = document.createElement("div");
        root.id = OVERLAY_ID;
        root.innerHTML = `
            <div class="dce-head">
                <span class="dce-title">CAMERA MOVES</span>
                <button type="button" class="dce-btn dce-close" data-act="close" title="Close">✕</button>
            </div>
            <div class="dce-row">
                <select class="dce-select dce-move" data-f="move"></select>
            </div>
            <div class="dce-row dce-tools">
                <button type="button" class="dce-btn" data-act="new">+ New</button>
                <button type="button" class="dce-btn" data-act="dup">Duplicate</button>
                <button type="button" class="dce-btn dce-danger" data-act="del">Delete</button>
                <button type="button" class="dce-btn" data-act="import">Import</button>
                <button type="button" class="dce-btn" data-act="export">Export</button>
                <button type="button" class="dce-btn" data-act="exportAll">Export all</button>
                <input type="file" class="dce-file" accept=".json,application/json" hidden>
            </div>
            <div class="dce-note dce-builtin-note">Built-in move: read-only. <b>Duplicate</b> it to make your own version.</div>
            <div class="dce-body">
                <label class="dce-field"><span>Name</span><input type="text" class="dce-input" data-f="name"></label>
                <div class="dce-grid2">
                    <label class="dce-field"><span>Anchor</span><select class="dce-select" data-f="anchor">${Object.entries(ANCHORS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
                    <label class="dce-field"><span>At the end</span><select class="dce-select" data-f="end"><option value="hold">Hold the last key</option><option value="loop">Loop</option></select></label>
                    <label class="dce-field"><span>Weight</span><input type="number" min="0" max="10" step="0.1" class="dce-input" data-f="weight"></label>
                    <label class="dce-field dce-check"><input type="checkbox" data-f="mirror"><span>Mirror at random</span></label>
                </div>
                <div class="dce-field"><span>Used for</span>
                    <div class="dce-uses">${Object.entries(MOVE_USES).map(([k, v]) => `<label class="dce-check"><input type="checkbox" data-use="${k}"><span>${v}</span></label>`).join("")}</div>
                </div>
                <div class="dce-section">PREVIEW</div>
                <div class="dce-row">
                    <select class="dce-select" data-f="target" title="Who the move is framed on"></select>
                    <button type="button" class="dce-btn dce-play" data-act="play">▶ Play</button>
                </div>
                <div class="dce-row"><input type="range" class="dce-scrub" min="0" max="1000" step="1" value="0"><span class="dce-time">0 ms</span></div>
                <div class="dce-preview-note dce-note"></div>
                <div class="dce-section">KEYFRAMES</div>
                <div class="dce-timeline"><div class="dce-track"></div><div class="dce-playhead"></div></div>
                <div class="dce-row dce-tools">
                    <button type="button" class="dce-btn" data-act="addKey">+ Key at playhead</button>
                    <button type="button" class="dce-btn dce-danger" data-act="delKey">Delete key</button>
                </div>
                <div class="dce-keypanel"></div>
                <div class="dce-warn"></div>
                <div class="dce-section">USE</div>
                <label class="dce-check"><input type="checkbox" data-set="talkCameraMoves"><span>Talk phase: camera moves</span></label>
                <label class="dce-field"><span>Talk phase: new framing…</span><select class="dce-select" data-setsel="talkCameraRefresh">
                    <option value="speaker">Only when the speaker changes</option>
                    <option value="long">On speaker changes, and once in a long speech</option>
                    <option value="line">On every line</option>
                </select></label>
                <label class="dce-check"><input type="checkbox" data-set="debateCameraMoves"><span>Debates: use my debate moves (otherwise the classic debate camera)</span></label>
                <label class="dce-check"><input type="checkbox" data-set="builtinCameraMoves"><span>Include the built-in moves (off: only yours)</span></label>
            </div>`;
        document.body.appendChild(root);
        wire();
    }

    function renderMoveSelect() {
        const sel = root.querySelector('[data-f="move"]');
        const opt = (m) => `<option value="${esc(m.id)}">${esc(m.name)}${m.uses.length ? ` — ${m.uses.map((u) => MOVE_USES[u]).join(", ")}` : ""}</option>`;
        sel.innerHTML = `<optgroup label="Yours">${moves.map(opt).join("") || '<option disabled value="">(none yet)</option>'}</optgroup>`
            + `<optgroup label="Built-in">${BUILTIN_MOVES.map(opt).join("")}</optgroup>`;
        if (current) sel.value = current.id;
    }

    function renderTargets() {
        const sel = root.querySelector('[data-f="target"]');
        const pv = getPreview();
        const list = pv?.targets || [];
        sel.innerHTML = list.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("") || '<option value="">(no courtroom)</option>';
        if (previewTarget && list.includes(previewTarget)) sel.value = previewTarget;
        else { previewTarget = pv?.defaultTarget ?? list[0] ?? null; if (previewTarget != null) sel.value = previewTarget; }
        root.querySelector(".dce-preview-note").textContent = pv?.court ? "" : "Turn on the 3D courtroom and enter a trial to preview moves live.";
    }

    function renderMeta() {
        const ro = isBuiltin();
        root.classList.toggle("dce-readonly", ro);
        root.querySelector(".dce-builtin-note").style.display = ro ? "" : "none";
        const q = (f) => root.querySelector(`[data-f="${f}"]`);
        q("name").value = current.name;
        q("anchor").value = current.anchor;
        q("end").value = current.end;
        q("weight").value = current.weight;
        q("mirror").checked = current.mirror;
        root.querySelectorAll("[data-use]").forEach((cb) => { cb.checked = current.uses.includes(cb.dataset.use); });
        root.querySelectorAll(".dce-body input:not([data-set]):not(.dce-scrub), .dce-body select:not([data-f='target']):not([data-setsel])").forEach((el) => { el.disabled = ro; });
        root.querySelector('[data-act="del"]').disabled = ro;
        root.querySelector('[data-act="export"]').disabled = false;
        const s = getSettings() || {};
        root.querySelectorAll("[data-set]").forEach((cb) => { cb.checked = s[cb.dataset.set] !== false; });
        root.querySelectorAll("[data-setsel]").forEach((sel) => { sel.value = ["speaker", "long", "line"].includes(s[sel.dataset.setsel]) ? s[sel.dataset.setsel] : "long"; sel.disabled = false; });
    }

    function renderTimeline() {
        const track = root.querySelector(".dce-track");
        const dur = Math.max(1000, duration() * 1.15);
        track.dataset.dur = String(dur);
        track.innerHTML = current.keys.map((k, i) =>
            `<div class="dce-key${i === selKey ? " dce-sel" : ""}${k.cut ? " dce-cut" : ""}" data-key="${i}" style="left:${(k.t / dur) * 100}%" title="Key ${i + 1}: ${Math.round(k.t)} ms${k.cut ? " (hard cut)" : ""}"></div>`).join("");
        renderScrub();
    }

    function renderScrub() {
        const dur = Number(root.querySelector(".dce-track").dataset.dur) || 1000;
        const scrub = root.querySelector(".dce-scrub");
        scrub.max = String(Math.round(dur));
        scrub.value = String(Math.round(playhead));
        root.querySelector(".dce-time").textContent = `${Math.round(playhead)} ms`;
        root.querySelector(".dce-playhead").style.left = `${(playhead / dur) * 100}%`;
    }
    function renderPlayBtn() {
        const b = root?.querySelector('[data-act="play"]');
        if (b) b.textContent = playRaf ? "■ Stop" : "▶ Play";
    }

    function renderKeyPanel() {
        const k = current.keys[selKey];
        const panel = root.querySelector(".dce-keypanel");
        if (!k) { panel.innerHTML = ""; return; }
        const ro = isBuiltin();
        const first = selKey === 0;
        const rows = KEY_FIELDS.map((f) => {
            const ui = FIELD_UI[f];
            const raw = k[f];
            const set = raw !== undefined;
            const v = Array.isArray(raw) ? (raw[0] + raw[1]) / 2 : set ? raw : inherited(f);
            const j = Array.isArray(raw) ? Math.abs(raw[1] - raw[0]) / 2 : 0;
            return `<div class="dce-kf${set ? "" : " dce-inherit"}" data-field="${f}" title="${esc(ui.hint)}">
                <label class="dce-check"><input type="checkbox" data-kset ${set ? "checked" : ""} ${ro ? "disabled" : ""}><span>${ui.label}</span></label>
                <input type="range" data-kv min="${ui.min}" max="${ui.max}" step="${ui.step}" value="${v}" ${ro || !set ? "disabled" : ""}>
                <input type="number" class="dce-num" data-kn step="${ui.step}" value="${+v.toFixed(3)}" ${ro || !set ? "disabled" : ""}>
                <input type="number" class="dce-num dce-jit" data-kj min="0" step="${ui.step}" value="${+j.toFixed(3)}" title="Random ± (picked each time the move plays)" ${ro || !set ? "disabled" : ""}>
            </div>`;
        }).join("");
        panel.innerHTML = `
            <div class="dce-grid2">
                <label class="dce-field"><span>Key ${selKey + 1} time (ms)</span><input type="number" class="dce-input" data-kt min="0" step="50" value="${Math.round(k.t)}" ${ro || first ? "disabled" : ""}></label>
                <label class="dce-field"><span>Easing into it</span><select class="dce-select" data-ke ${ro || first ? "disabled" : ""}>${Object.keys(EASES).map((e) => `<option value="${e}"${(k.ease || "inOut") === e ? " selected" : ""}>${e}</option>`).join("")}</select></label>
                <label class="dce-field dce-check"><input type="checkbox" data-kc ${k.cut ? "checked" : ""} ${ro || first ? "disabled" : ""}><span>Hard cut to this key</span></label>
            </div>
            <div class="dce-kf-head"><span>Unticked = carried over from the key before.</span><span>value</span><span>±rand</span></div>
            ${rows}`;
    }

    // The value a field has at the selected key when it isn't set there.
    function inherited(f) {
        for (let i = selKey - 1; i >= 0; i--) {
            const v = current.keys[i][f];
            if (v !== undefined) return Array.isArray(v) ? (v[0] + v[1]) / 2 : v;
        }
        return FIELD_UI[f].def;
    }

    function renderWarnings() {
        const w = findJumps(current);
        root.querySelector(".dce-warn").innerHTML = w.map((x) => `<div>⚠ ${esc(x.msg)}</div>`).join("");
    }

    function renderAll() {
        renderMoveSelect();
        renderMeta();
        renderTimeline();
        renderKeyPanel();
        renderWarnings();
    }

    // ── Editing ───────────────────────────────────────────────────────────
    function selectMove(id) {
        const m = moves.find((x) => x.id === id) || BUILTIN_MOVES.find((x) => x.id === id);
        if (!m) return;
        current = m.builtin ? { ...clone(m), builtin: true } : m;
        selKey = 0;
        playhead = 0;
        renderAll();
        preview(false);
    }

    function changed({ timeline = false, keyPanel = false } = {}) {
        if (isBuiltin()) return;
        Object.assign(current, normalizeMove(current), { id: current.id });
        if (timeline) renderTimeline();
        if (keyPanel) renderKeyPanel();
        renderWarnings();
        renderMoveSelect();
        persist();
        preview(false);
    }

    function newMove(from = null) {
        const base = from ? clone(from) : {
            name: "My move", anchor: "target", end: "hold", mirror: true, weight: 1, uses: ["talkLine"],
            keys: [{ t: 0, yaw: -6, dist: 0.9, roll: 4 }, { t: 4000, yaw: 6, dist: 0.8, ease: "sine" }],
        };
        delete base.builtin;
        const m = { ...normalizeMove(base), id: genId(), name: from ? `${from.name} (copy)` : base.name };
        delete m.builtin;
        moves.push(m);
        persist();
        selectMove(m.id);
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
    const plainMove = (m) => { const { builtin, ...rest } = m; void builtin; return clone(rest); };
    const slug = (s) => String(s || "move").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "move";

    function wire() {
        root.addEventListener("click", (e) => {
            const act = e.target.closest("[data-act]")?.dataset.act;
            if (!act) {
                const key = e.target.closest("[data-key]");
                if (key) { selKey = Number(key.dataset.key); playhead = current.keys[selKey].t; renderTimeline(); renderKeyPanel(); preview(false); }
                return;
            }
            if (act === "close") close();
            else if (act === "new") newMove();
            else if (act === "dup") newMove(current);
            else if (act === "del" && !isBuiltin()) {
                if (!window.confirm(`Delete "${current.name}"?`)) return;
                moves = moves.filter((m) => m !== current);
                persist();
                selectMove(moves[0]?.id || BUILTIN_MOVES[0].id);
            } else if (act === "export") download(`camera-move-${slug(current.name)}.json`, plainMove(current));
            else if (act === "exportAll") download("camera-moves.json", { cameraMoves: moves.map(plainMove) });
            else if (act === "import") root.querySelector(".dce-file").click();
            else if (act === "play") { if (playRaf) stopPlay(); else { if (playhead >= duration()) playhead = 0; preview(true); } }
            else if (act === "addKey" && !isBuiltin()) {
                const t = Math.round(playhead);
                if (current.keys.some((k) => Math.abs(k.t - t) < 20)) return;
                current.keys.push({ t: Math.max(1, t) });
                current.keys.sort((a, b) => a.t - b.t);
                selKey = current.keys.findIndex((k) => k.t === Math.max(1, t));
                changed({ timeline: true, keyPanel: true });
            } else if (act === "delKey" && !isBuiltin()) {
                if (selKey === 0 || current.keys.length <= 1) return;
                current.keys.splice(selKey, 1);
                selKey = Math.min(selKey, current.keys.length - 1);
                changed({ timeline: true, keyPanel: true });
            }
        });

        root.querySelector(".dce-file").addEventListener("change", async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
                const got = parseImportedMoves(await file.text(), new Set(moves.map((m) => m.id)));
                if (!got.length) throw new Error("no camera moves in that file");
                moves.push(...got);
                persist();
                selectMove(got[0].id);
                window.toastr?.success?.(`${got.length} camera move${got.length > 1 ? "s" : ""} imported.`, "Danganronpa");
            } catch (err) {
                window.toastr?.error?.(`Import failed: ${err.message || err}`, "Danganronpa");
            }
        });

        root.addEventListener("input", (e) => {
            const el = e.target;
            if (el.classList.contains("dce-scrub")) {
                stopPlay();
                playhead = Number(el.value);
                renderScrub();
                handle?.seek(playhead);
                if (!handle) preview(false);
                return;
            }
            if (el.dataset.set || el.dataset.setsel) return;
            if (isBuiltin()) return;
            const f = el.dataset.f;
            if (f === "name") { current.name = el.value; renderMoveSelect(); persist(); return; }
            if (f === "weight") { current.weight = Number(el.value); changed(); return; }
            const row = el.closest("[data-field]");
            if (row && (el.matches("[data-kv]") || el.matches("[data-kn]") || el.matches("[data-kj]"))) {
                const field = row.dataset.field;
                const k = current.keys[selKey];
                if (el.matches("[data-kv]")) row.querySelector("[data-kn]").value = el.value;
                if (el.matches("[data-kn]")) row.querySelector("[data-kv]").value = el.value;
                const v = Number(row.querySelector("[data-kn]").value);
                const j = Math.abs(Number(row.querySelector("[data-kj]").value) || 0);
                if (!Number.isFinite(v)) return;
                k[field] = j > 0 ? [+(v - j).toFixed(3), +(v + j).toFixed(3)] : v;
                changed();
            }
        });

        root.addEventListener("change", (e) => {
            const el = e.target;
            if (el.dataset.set) { setSetting(el.dataset.set, el.checked); return; }
            if (el.dataset.setsel) { setSetting(el.dataset.setsel, el.value); return; }
            if (el.dataset.f === "move") { selectMove(el.value); return; }
            if (el.dataset.f === "target") { previewTarget = el.value; preview(false); return; }
            if (isBuiltin()) return;
            const f = el.dataset.f;
            if (f === "anchor" || f === "end") { current[f] = el.value; changed(); return; }
            if (f === "mirror") { current.mirror = el.checked; changed(); return; }
            if (el.dataset.use) {
                const set = new Set(current.uses);
                if (el.checked) set.add(el.dataset.use); else set.delete(el.dataset.use);
                current.uses = [...set];
                changed();
                return;
            }
            const k = current.keys[selKey];
            if (el.matches("[data-kset]")) {
                const field = el.closest("[data-field]").dataset.field;
                if (el.checked) k[field] = inherited(field); else delete k[field];
                changed({ keyPanel: true });
            } else if (el.matches("[data-kt]")) {
                const t = Math.max(1, Math.round(Number(el.value) || 0));
                k.t = t;
                current.keys.sort((a, b) => a.t - b.t);
                selKey = current.keys.indexOf(k);
                playhead = t;
                changed({ timeline: true, keyPanel: true });
            } else if (el.matches("[data-ke]")) { k.ease = el.value; changed(); }
            else if (el.matches("[data-kc]")) { if (el.checked) k.cut = true; else delete k.cut; changed({ timeline: true }); }
        });

        // Drag keys along the timeline (not the first: it is always at 0).
        const track = root.querySelector(".dce-timeline");
        let drag = null;
        track.addEventListener("pointerdown", (e) => {
            const keyEl = e.target.closest("[data-key]");
            const rect = track.getBoundingClientRect();
            const dur = Number(root.querySelector(".dce-track").dataset.dur) || 1000;
            const tAt = (x) => Math.max(0, Math.min(dur, ((x - rect.left) / rect.width) * dur));
            if (!keyEl) {
                // Click on the track: move the playhead there.
                playhead = tAt(e.clientX);
                renderScrub();
                handle?.seek(playhead);
                return;
            }
            const i = Number(keyEl.dataset.key);
            selKey = i;
            renderKeyPanel();
            if (i === 0 || isBuiltin()) { renderTimeline(); return; }
            drag = { i, key: current.keys[i], tAt, moved: false };
            track.setPointerCapture(e.pointerId);
        });
        track.addEventListener("pointermove", (e) => {
            if (!drag) return;
            drag.key.t = Math.max(1, Math.round(drag.tAt(e.clientX) / 10) * 10);
            drag.moved = true;
            playhead = drag.key.t;
            const el = root.querySelector(`[data-key="${drag.i}"]`);
            const dur = Number(root.querySelector(".dce-track").dataset.dur) || 1000;
            if (el) el.style.left = `${(drag.key.t / dur) * 100}%`;
            renderScrub();
        });
        const endDrag = () => {
            if (!drag) return;
            const { key, moved } = drag;
            drag = null;
            if (!moved) return;
            current.keys.sort((a, b) => a.t - b.t);
            selKey = current.keys.indexOf(key);
            changed({ timeline: true, keyPanel: true });
        };
        track.addEventListener("pointerup", endDrag);
        track.addEventListener("pointercancel", endDrag);

        root.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); e.stopPropagation(); });
    }

    function open({ moveId = null } = {}) {
        moves = (getMoves() || []).filter((m) => m && Array.isArray(m.keys)).map((m) => ({ ...normalizeMove(m), id: String(m.id || genId()) }));
        moves.forEach((m) => { delete m.builtin; });
        if (!root) build();
        root.style.display = "";
        document.body.classList.add("dgn-cam-editor-open");
        renderTargets();
        selectMove(moveId || moves[0]?.id || BUILTIN_MOVES[0].id);
    }

    function close() {
        stopPlay();
        clearTimeout(saveTimer);
        saveMoves(clone(moves));
        if (root) root.style.display = "none";
        document.body.classList.remove("dgn-cam-editor-open");
        handle = null;
        try { getPreview()?.onClose?.(); } catch { /* ignore */ }
    }

    return { open, close, get isOpen() { return !!root && root.style.display !== "none"; }, allMoves };
}
