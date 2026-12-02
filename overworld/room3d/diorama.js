// overworld/room3d/diorama.js
//
// The 3D diorama: a floor's model seen from above with the ceiling cut
// away, opened from the Map tab. It is where a hallway's doors, its start
// point and every model's ceiling are set up, instead of fiddling with them
// while walking around:
//   - pick a room (or a way off the floor, nested under the corridor it sits
//     in) in the list, then click a wall: a door frame previews where it goes
//   - click a door's label to move it; Flip turns it to face the other way;
//     ✕ removes it
//   - doors can stand on the floor too (an open archway, the Inn's doors)
//   - Walls & floors: drag on the floor to add a wall (invisible by default:
//     it just stops people walking through) or a floor patch (visible,
//     black by default: covers a square the rip left white)
//   - click a wall or floor patch to select it, then move (1), rotate (2) or
//     resize (3) it with the handles, Btools-style (blockTools.js), or type
//     exact numbers in the list; Delete removes it, Ctrl+D duplicates it
//   - Start point: click the floor; you'll face the way the camera looks
//   - Ceiling: cap on/off and colour (black like the game, or the model's own)
//   - Map: lay the floor's map picture over the model and move / turn / size
//     it until its rooms sit over the model's (cfg.mapFit); the Tab map's
//     marker then follows the player. "Guess from doors" starts it off.
// Drag to orbit, right-drag (or Shift-drag) to pan, wheel to zoom. Everything
// saves to the same per-pin config the hallway uses (room3dConfig.js).

import { loadThree } from '../../vfx/threeLoader.js';
import { resolveModelUrlAsync, loadModel } from '../../vfx/three/modelUtils.js';
import { getModel, idFromRef } from './modelStore.js';
import { estimateUnitsPerMeter } from './modelMeta.js';
import { createProbe } from './walkGrid.js';
import { room3dStore, roomCfg } from './room3dConfig.js';
import { buildBlockMeshes, disposeBlockMeshes, BLOCK_DEFAULTS, autoCeiling } from './blocks.js';
import { createBlockTools, blockCenter, setBlockCenter } from './blockTools.js';
import { bakeMap } from './floorMapOverlay.js';
import { fitSimilarity, mapFitFromSimilarity, placedMapFit, mapFitAbout, MAP_W, MAP_H } from './mapFit.js';

const ROOT_ID = 'dangan-diorama';
const DOOR_W_M = 1.1;
const DOOR_H_M = 2.1;
const GOLD = 0xf6c81f;
const PINK = 0xff4fa8;
const CYAN = 0x45e0ff;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// opts:
//   extensionFolderPath, getSettingsRoot(), saveSettings()
//   floorLabel                        shown in the header
//   modelPins: pin[]                  pins on this floor with a 3D model
//   initialPinId                      which of them to open on
//   doorTargets(pin) -> [{ pin, group: 'room' | 'exit', note }]
//                                     where that hallway's doors may lead
//   onChanged(pinId)                  config saved (refresh the live view)
//   getFloorMap(pin) -> { imageSrc, mapWidth, mapHeight } | null   (MAP tab)
//   toast(type, msg)
export async function openDiorama(opts) {
    document.getElementById(ROOT_ID)?.remove();
    const modelPins = (opts.modelPins || []).filter(p => p?.model);
    if (!modelPins.length) {
        opts.toast?.('info', 'No 3D model on this floor yet. Import one in Monopad › Settings › 3D rooms and assign it to a pin.');
        return null;
    }
    const { THREE } = await loadThree();
    const root = document.createElement('div');
    root.id = ROOT_ID;
    root.innerHTML = `
        <header class="dangan-dio-header">
            <div class="dangan-dio-brand">
                <span class="dangan-dio-kicker">HOPE'S PEAK ACADEMY · FLOOR PLANS</span>
                <span class="dangan-dio-title">3D DIORAMA</span>
            </div>
            <div class="dangan-dio-floor"><span>${esc(opts.floorLabel || '')}</span></div>
            <label class="dangan-dio-model-pick"><span>MODEL</span><select class="dangan-dio-model"></select></label>
            <button type="button" class="dangan-dio-done" data-a="close"><span>DONE</span></button>
        </header>
        <div class="dangan-dio-body">
            <aside class="dangan-dio-side">
                <nav class="dangan-dio-tabs" role="tablist">
                    <button type="button" class="dangan-dio-tab" data-tab="doors" role="tab"><b>01</b>DOORS</button>
                    <button type="button" class="dangan-dio-tab" data-tab="start" role="tab"><b>02</b>START</button>
                    <button type="button" class="dangan-dio-tab" data-tab="blocks" role="tab"><b>03</b>WALLS AND FLOORS</button>
                    <button type="button" class="dangan-dio-tab" data-tab="ceiling" role="tab"><b>04</b>CEILING</button>
                    <button type="button" class="dangan-dio-tab" data-tab="map" role="tab"><b>05</b>MAP</button>
                </nav>
                <div class="dangan-dio-kind"></div>
                <section class="dangan-dio-pane dangan-dio-doors-sec" data-pane="doors">
                    <div class="dangan-dio-head">DOORS</div>
                    <div class="dangan-dio-doors"></div>
                </section>
                <section class="dangan-dio-pane dangan-dio-start-sec" data-pane="start">
                    <div class="dangan-dio-head">START POINT</div>
                    <div class="dangan-dio-row">
                        <button type="button" class="dangan-dio-btn is-gold" data-a="spawn">Set start point</button>
                        <button type="button" class="dangan-dio-btn" data-a="spawn-rot" title="Turn the start point 45°">⟳ Turn</button>
                        <button type="button" class="dangan-dio-btn" data-a="spawn-clear" title="Forget the start point">✕</button>
                    </div>
                    <div class="dangan-dio-note">Where you appear when you arrive from the map. You face the way the camera looks when you click.</div>
                </section>
                <section class="dangan-dio-pane" data-pane="blocks">
                    <div class="dangan-dio-head">WALLS AND FLOORS</div>
                    <div class="dangan-dio-row">
                        <button type="button" class="dangan-dio-btn is-gold" data-a="add-wall" title="Drag along the floor where the wall goes">+ Wall</button>
                        <button type="button" class="dangan-dio-btn is-gold" data-a="add-floor" title="Drag a rectangle on the floor">+ Floor</button>
                    </div>
                    <div class="dangan-dio-blocks"></div>
                    <div class="dangan-dio-note">Solid either way; only shown ones are drawn in the game. An invisible wall across a doorway makes people use its door instead of walking through. Click one to move (1), turn (2) or resize (3) it.</div>
                </section>
                <section class="dangan-dio-pane" data-pane="ceiling">
                    <div class="dangan-dio-head">CEILING</div>
                    <label class="dangan-dio-check"><input type="checkbox" class="dangan-dio-cap"> Cap the ceiling (covers holes in the rip)</label>
                    <div class="dangan-dio-row dangan-dio-caprow">
                        <label><input type="radio" name="dangan-dio-capc" value="#050505"> Black</label>
                        <label><input type="radio" name="dangan-dio-capc" value="auto"> Model's own</label>
                        <label><input type="radio" name="dangan-dio-capc" value="custom"> <input type="color" class="dangan-dio-capcolor" value="#202024"></label>
                    </div>
                    <label class="dangan-dio-field"><span>Cutaway (view only)</span><input type="range" class="dangan-dio-cut" min="0.3" max="1" step="0.01" value="0.55"></label>
                    <div class="dangan-dio-head">BUILD A CEILING</div>
                    <div class="dangan-dio-row">
                        <button type="button" class="dangan-dio-btn is-gold" data-a="ceil-auto" title="Click a room's floor: a ceiling is fitted to its walls">✚ Auto ceiling: click a room</button>
                    </div>
                    <div class="dangan-dio-note">Fits a black ceiling to the room you click: its outline follows the walls and it sits at the room's ceiling height, above the lamps, so it fills holes without hiding them. It lands in Walls and Floors, where you can move (1), turn (2) and resize (3) it, recolour it or remove it.</div>
                </section>
                <section class="dangan-dio-pane dangan-dio-map-sec" data-pane="map">
                    <div class="dangan-dio-head">FLOOR MAP</div>
                    <label class="dangan-dio-check"><input type="checkbox" class="dangan-dio-mapshow"> Show the floor map on the model</label>
                    <div class="dangan-dio-row">
                        <button type="button" class="dangan-dio-btn is-gold" data-a="map-guess" title="Line it up from the placed doors">Guess from doors</button>
                        <button type="button" class="dangan-dio-btn" data-a="map-fit" title="Stretch it over the model">Fit to model</button>
                        <button type="button" class="dangan-dio-btn" data-a="map-clear" title="Forget the alignment and every piece">✕</button>
                    </div>
                    <div class="dangan-dio-row">
                        <button type="button" class="dangan-dio-btn is-gold" data-a="map-cut" title="Drag a rectangle over the map to cut that part out and place it on its own">✂ Cut a piece</button>
                    </div>
                    <div class="dangan-dio-mappieces"></div>
                    <div class="dangan-dio-fields dangan-dio-mapfields">
                        <label><span>X</span><input type="number" step="0.1" data-m="x"></label>
                        <label><span>Z</span><input type="number" step="0.1" data-m="z"></label>
                        <label><span>Turn °</span><input type="number" step="1" data-m="rot"></label>
                        <label><span>Width (m)</span><input type="number" step="0.5" min="1" data-m="w"></label>
                        <label class="dangan-dio-check"><input type="checkbox" data-m="mirror"> Mirror</label>
                    </div>
                    <div class="dangan-dio-note">Drag the map to move it, the gold ring to turn it (Shift: 15° steps) and the pink knob to size it, until its rooms sit over the model's. Where one part won't line up with the rest, cut it out as a piece and place it on its own. The Tab map's marker follows you from then on.</div>
                </section>
            </aside>
            <div class="dangan-dio-stage">
                <canvas></canvas>
                <div class="dangan-dio-corner">FLOOR PLAN <b>${esc(opts.floorLabel || '')}</b></div>
                <div class="dangan-dio-labels"></div>
                <div class="dangan-dio-tools" hidden>
                    <button type="button" data-t="move" title="Move (1): drag an arrow">Move <kbd>1</kbd></button>
                    <button type="button" data-t="rotate" title="Rotate (2): drag the ring">Rotate <kbd>2</kbd></button>
                    <button type="button" data-t="scale" title="Resize (3): drag a face's knob">Resize <kbd>3</kbd></button>
                    <label title="Round to 0.25 m and 15° (hold Alt while dragging to skip)"><input type="checkbox" class="dangan-dio-snap" checked> Snap</label>
                    <button type="button" data-t="dup" title="Duplicate (Ctrl+D)">Duplicate</button>
                    <button type="button" data-t="del" title="Delete (Del)">Delete</button>
                </div>
                <div class="dangan-dio-hint"></div>
            </div>
        </div>`;
    document.body.appendChild(root);

    const $ = (sel) => root.querySelector(sel);
    const canvas = $('canvas');
    const stage = $('.dangan-dio-stage');
    const labels = $('.dangan-dio-labels');
    const hint = $('.dangan-dio-hint');

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.localClippingEnabled = false;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x101014);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 5000);
    const cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    renderer.clippingPlanes = [cut];
    const marks = new THREE.Group();     // door frames, ghost, start arrow
    scene.add(marks);
    const toolbar = root.querySelector('.dangan-dio-tools');
    const tools = createBlockTools({
        THREE, scene, camera, canvas,
        getU: () => st?.u || 1,
        getBlocks: () => st?.cfg.blocks || [],
        onChange: (final) => { rebuildBlocks(); if (final) { save(); syncBlockList(); } else syncBlockFields(); },
        onSelect: () => { syncTools(); syncBlockList(); },
    });
    function syncTools() {
        const sel = tools.selected();
        toolbar.hidden = !sel;
        for (const b of toolbar.querySelectorAll('[data-t]')) b.classList.toggle('is-on', b.dataset.t === tools.tool);
        toolbar.querySelector('.dangan-dio-snap').checked = tools.snap;
    }
    toolbar.addEventListener('click', (e) => {
        const t = e.target.closest('[data-t]')?.dataset.t;
        if (!t) return;
        if (t === 'dup') duplicateBlock();
        else if (t === 'del') deleteBlock();
        else { tools.setTool(t); syncTools(); }
    });
    toolbar.querySelector('.dangan-dio-snap').addEventListener('change', (e) => tools.setSnap(e.target.checked));
    function deleteBlock() {
        const b = tools.selected();
        if (!b) return;
        st.cfg.blocks = st.cfg.blocks.filter(x => x !== b);
        tools.select(null);
        save(); rebuildBlocks(); syncBlockList();
    }
    function duplicateBlock() {
        const b = tools.selected();
        if (!b) return;
        const copy = JSON.parse(JSON.stringify(b));
        copy.id = `block${Date.now().toString(36)}`;
        const c = blockCenter(copy);
        // Beside the original, along its length.
        c[0] += Math.cos(copy.yaw) * copy.size[0] * 0.5 + 0.5 * st.u;
        c[2] -= Math.sin(copy.yaw) * copy.size[0] * 0.5;
        setBlockCenter(copy, c);
        st.cfg.blocks = [...st.cfg.blocks, copy];
        save(); rebuildBlocks();
        tools.select(copy.id);
    }

    const store = () => room3dStore(opts.getSettingsRoot());
    let st = null;    // { pin, cfg, model, box, u, floorY, probe, hallway }
    let mode = null;  // { kind: 'place', targetPinId, doorId? } | { kind: 'spawn' }
    let ghost = null;
    let orbit = { theta: 0.6, phi: 0.95, r: 30, target: new THREE.Vector3() };
    let drag = null;
    let raf = 0;
    let closed = false;
    // Drawn only when something changed, not every frame.
    let needsDraw = true;
    const touch = () => { needsDraw = true; };
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'input', 'change', 'click', 'keydown']) root.addEventListener(t, touch, true);
    window.addEventListener('resize', touch);
    let selectedDoor = null;

    // ── Model ───────────────────────────────────────────────────────────
    const sel = $('.dangan-dio-model');
    sel.innerHTML = modelPins.map(p => `<option value="${esc(p.id)}">${esc(p.label || p.locationId)}</option>`).join('');
    sel.value = modelPins.some(p => p.id === opts.initialPinId) ? opts.initialPinId : modelPins[0].id;
    sel.addEventListener('change', () => load(modelPins.find(p => p.id === sel.value)));

    async function load(pin) {
        setMode(null);
        hint.textContent = 'Loading…';
        const ref = String(pin.model).trim();
        const url = await resolveModelUrlAsync(ref, opts.extensionFolderPath);
        const holder = await loadModel(url);
        if (closed) return;
        if (st?.model) scene.remove(st.model);
        // The cached model is shared with the live view: draw a clone.
        const model = holder.clone(true);
        model.traverse((o) => { if (o.isMesh && o.userData.part === 'ceiling') o.visible = false; });
        scene.add(model);
        model.updateMatrixWorld(true);
        const box = holder.userData.box.clone();
        const size = box.getSize(new THREE.Vector3());
        const mid = idFromRef(ref);
        let rec = null;
        try { rec = mid ? await getModel(mid) : null; } catch { rec = null; }
        const meta = rec?.meta || {};
        const cfg = roomCfg(store(), pin.id);
        const u = (store().worldScale || meta.unitsPerMeter || estimateUnitsPerMeter(size)) * (cfg.scale || 1);
        const floorY = Number.isFinite(meta.floorY) ? meta.floorY : box.min.y;
        disposeBlockMeshes(st?.blocks);
        tools.select(null);
        st = { pin, cfg, model, box, size, u, floorY, probe: createProbe(THREE, model), hallway: !!meta.hallway || !!cfg.doors.length, blocks: null };
        rebuildBlocks();
        const c = box.getCenter(new THREE.Vector3());
        orbit = { theta: 0.6, phi: 0.95, r: Math.max(size.x, size.z) * 0.9, target: new THREE.Vector3(c.x, floorY, c.z) };
        applyCut();
        syncSide();
        rebuildMarks();
        hint.textContent = 'Drag to orbit · right-drag to pan · wheel to zoom';
        touch();
        if (!raf) frame();
    }

    function applyCut() {
        if (!st) return;
        const t = Number($('.dangan-dio-cut').value) || 0.55;
        const top = st.box.max.y;
        cut.constant = st.floorY + Math.max(DOOR_H_M * 1.1 * st.u, (top - st.floorY) * t);
    }
    $('.dangan-dio-cut').addEventListener('input', applyCut);

    // ── Side panel ──────────────────────────────────────────────────────
    function save() {
        opts.saveSettings?.();
        opts.onChanged?.(st.pin.id);
    }

    function syncSide() {
        const { pin, cfg } = st;
        $('.dangan-dio-kind').textContent = st.hallway
            ? 'A hallway: you walk around it, and its doors lead to the rooms below.'
            : 'A room: you look around it from a fixed spot. Doors are set in the hallway outside it.';
        // Doors
        const targets = opts.doorTargets?.(pin) || [];
        const groups = [['room', 'Rooms'], ['exit', 'Ways off this floor']];
        const box = $('.dangan-dio-doors');
        box.innerHTML = '';
        for (const [g, title] of groups) {
            const list = targets.filter(t => t.group === g);
            if (!list.length) continue;
            const h = document.createElement('div');
            h.className = 'dangan-dio-sub';
            h.textContent = title;
            box.appendChild(h);
            for (const t of list) {
                const doors = cfg.doors.filter(d => d.targetPinId === t.pin.id);
                const row = document.createElement('div');
                row.className = 'dangan-dio-door' + (doors.length ? ' is-placed' : '') + (mode?.kind === 'place' && mode.targetPinId === t.pin.id && !mode.doorId ? ' is-active' : '');
                row.innerHTML = `<span class="dangan-dio-dot"></span><span class="dangan-dio-name">${esc(t.pin.label || t.pin.locationId)}${t.note ? `<small>${esc(t.note)}</small>` : ''}</span>`;
                const add = document.createElement('button');
                add.type = 'button';
                add.className = 'dangan-dio-btn';
                add.textContent = doors.length ? '+' : 'Place';
                add.title = doors.length ? 'Add another door to this room' : 'Click a wall to put the door there';
                add.addEventListener('click', () => setMode({ kind: 'place', targetPinId: t.pin.id }));
                row.appendChild(add);
                box.appendChild(row);
                for (const d of doors) {
                    const sub = document.createElement('div');
                    sub.className = 'dangan-dio-door is-sub' + (selectedDoor === d.id ? ' is-selected' : '');
                    sub.innerHTML = `<span class="dangan-dio-name">door</span>`;
                    const mk = (label, title, fn) => {
                        const b = document.createElement('button');
                        b.type = 'button'; b.className = 'dangan-dio-btn'; b.textContent = label; b.title = title;
                        b.addEventListener('click', fn);
                        sub.appendChild(b);
                    };
                    mk('Move', 'Click a wall to move this door', () => setMode({ kind: 'place', targetPinId: t.pin.id, doorId: d.id }));
                    mk('Flip', 'Face the other way (which side you come out on)', () => { d.normal = [-d.normal[0], -d.normal[1]]; save(); rebuildMarks(); });
                    mk('✕', 'Remove this door', () => { cfg.doors = cfg.doors.filter(x => x !== d); save(); syncSide(); rebuildMarks(); });
                    box.appendChild(sub);
                }
            }
        }
        if (!targets.length) box.innerHTML = '<div class="dangan-dio-note">No other rooms on this floor.</div>';
        syncTabs();
        syncBlockList();
        // Ceiling
        const c = cfg.ceiling || { cap: true, color: '#050505' };
        $('.dangan-dio-cap').checked = c.cap !== false;
        const kind = c.color === 'auto' ? 'auto' : c.color === '#050505' ? '#050505' : 'custom';
        root.querySelector(`input[name="dangan-dio-capc"][value="${kind}"]`).checked = true;
        if (kind === 'custom') $('.dangan-dio-capcolor').value = c.color;
        $('.dangan-dio-caprow').classList.toggle('is-off', c.cap === false);
    }

    // ── Walls & floors ──────────────────────────────────────────────────
    function rebuildBlocks() {
        disposeBlockMeshes(st.blocks);
        st.blocks = buildBlockMeshes(THREE, st.cfg.blocks || [], { editor: true });
        scene.add(st.blocks);
        st.probe.setExtra(st.blocks.children);
    }

    function syncBlockList() {
        if (!st) return;
        const box = $('.dangan-dio-blocks');
        box.innerHTML = '';
        const list = st.cfg.blocks || [];
        list.forEach((b, i) => {
            const row = document.createElement('div');
            row.className = 'dangan-dio-door dangan-dio-block' + (tools.selected() === b ? ' is-selected' : '');
            const n = list.slice(0, i + 1).filter(x => x.kind === b.kind).length;
            row.innerHTML = `<span class="dangan-dio-name">${({ wall: 'Wall', floor: 'Floor', ceiling: 'Ceiling' })[b.kind] || 'Block'} ${n}</span>
                <label title="Drawn in the game"><input type="checkbox" data-k="visible"${b.visible ? ' checked' : ''}> show</label>
                <input type="color" data-k="color" value="${esc(b.color)}" title="Colour when shown">
                ${b.kind === 'wall' ? `<input type="number" data-k="height" min="0.2" max="20" step="0.1" value="${(b.size[1] / st.u).toFixed(1)}" title="Height (m)">` : ''}
                <button type="button" class="dangan-dio-btn" data-k="del" title="Remove">✕</button>`;
            row.addEventListener('input', (e) => {
                const k = e.target.dataset.k;
                if (k === 'visible') b.visible = e.target.checked;
                else if (k === 'color') { b.color = e.target.value; b.visible = true; row.querySelector('[data-k="visible"]').checked = true; }
                else if (k === 'height') { const m = Number(e.target.value); if (m > 0) b.size[1] = m * st.u; }
                else return;
                save(); rebuildBlocks();
            });
            row.querySelector('[data-k="del"]').addEventListener('click', () => {
                if (tools.selected() === b) tools.select(null);
                st.cfg.blocks = list.filter(x => x !== b);
                save(); rebuildBlocks(); syncBlockList();
            });
            row.querySelector('.dangan-dio-name').addEventListener('click', () => tools.select(tools.selected() === b ? null : b.id));
            box.appendChild(row);
            if (tools.selected() === b) box.appendChild(blockFields(b));
        });
    }

    // Exact numbers for the selected block, in metres and degrees.
    const FIELDS = [['X', 'c', 0], ['Y', 'c', 1], ['Z', 'c', 2], ['Length', 's', 0], ['Height', 's', 1], ['Thickness', 's', 2], ['Turn °', 'yaw']];
    function blockFields(b) {
        const el = document.createElement('div');
        el.className = 'dangan-dio-fields';
        el.innerHTML = FIELDS.map(([label, k, i]) => `<label><span>${label}</span><input type="number" step="${k === 'yaw' ? 5 : 0.05}" data-f="${k}" data-i="${i ?? ''}"></label>`).join('');
        el.addEventListener('change', (e) => {
            const f = e.target.dataset.f, i = Number(e.target.dataset.i), v = Number(e.target.value);
            if (!Number.isFinite(v)) return;
            if (f === 'yaw') b.yaw = v * Math.PI / 180;
            else if (f === 's') b.size[i] = Math.max(0.05, v) * st.u;
            else { const c = blockCenter(b); c[i] = v * st.u; setBlockCenter(b, c); }
            if (f === 's') { const c = blockCenter(b); setBlockCenter(b, c); }
            save(); rebuildBlocks(); tools.rebuild(); syncBlockFields();
        });
        setTimeout(syncBlockFields, 0);
        return el;
    }
    function syncBlockFields() {
        const b = tools.selected();
        const el = root.querySelector('.dangan-dio-fields');
        if (!b || !el) return;
        const c = blockCenter(b);
        for (const inp of el.querySelectorAll('input')) {
            if (document.activeElement === inp) continue;
            const f = inp.dataset.f, i = Number(inp.dataset.i);
            inp.value = f === 'yaw' ? Math.round(((b.yaw * 180 / Math.PI) % 360 + 360) % 360) : ((f === 's' ? b.size[i] : c[i]) / st.u).toFixed(2);
        }
    }

    // A block from a drag on the floor, from a to b (world points).
    function blockFrom(kind, a, b) {
        const u = st.u;
        const dx = b.x - a.x, dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (kind === 'wall') {
            let yaw, l = len, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
            if (len < 0.25 * u) {
                // A click: 2 m across the way the camera looks.
                yaw = orbit.theta; l = 2 * u; mx = a.x; mz = a.z;
            } else yaw = Math.atan2(-dz, dx);
            return { id: `block${Date.now().toString(36)}`, kind, pos: [mx, a.y, mz], size: [l, BLOCK_DEFAULTS.wallHeightM * u, BLOCK_DEFAULTS.wallThickM * u], yaw, visible: false, color: '#000000' };
        }
        const w = Math.max(Math.abs(dx), len < 0.25 * u ? u : 0.05 * u), d = Math.max(Math.abs(dz), len < 0.25 * u ? u : 0.05 * u);
        const mx = len < 0.25 * u ? a.x : (a.x + b.x) / 2, mz = len < 0.25 * u ? a.z : (a.z + b.z) / 2;
        return { id: `block${Date.now().toString(36)}`, kind, pos: [mx, a.y + BLOCK_DEFAULTS.floorLiftM * u, mz], size: [w, BLOCK_DEFAULTS.floorThickM * u, d], yaw: 0, visible: true, color: '#000000' };
    }

    // Where a ray through the pointer meets the level plane at y.
    function onLevel(e, y) {
        const r = canvas.getBoundingClientRect();
        raycaster.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
        const p = new THREE.Vector3();
        return raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), p) ? p : null;
    }

    function setCeiling() {
        const cap = $('.dangan-dio-cap').checked;
        const kind = root.querySelector('input[name="dangan-dio-capc"]:checked')?.value || '#050505';
        const color = kind === 'custom' ? $('.dangan-dio-capcolor').value : kind;
        st.cfg.ceiling = { cap, color };
        $('.dangan-dio-caprow').classList.toggle('is-off', !cap);
        save();
    }
    $('.dangan-dio-cap').addEventListener('change', setCeiling);
    for (const r of root.querySelectorAll('input[name="dangan-dio-capc"]')) r.addEventListener('change', setCeiling);
    $('.dangan-dio-capcolor').addEventListener('input', () => {
        root.querySelector('input[name="dangan-dio-capc"][value="custom"]').checked = true;
        setCeiling();
    });

    root.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (!a || !st) { if (a === 'close') close(); return; }
        if (a === 'close') close();
        else if (a === 'spawn') setMode({ kind: 'spawn' });
        else if (a === 'spawn-rot' && st.cfg.spawn) { st.cfg.spawn.yaw += Math.PI / 4; save(); rebuildMarks(); }
        else if (a === 'spawn-clear') { st.cfg.spawn = null; save(); rebuildMarks(); }
        else if (a === 'map-guess') {
            const g = guessFromDoors();
            if (g) setMapFit(g);
            else flashHint('Place at least two doors first, or use Fit to model.');
        }
        else if (a === 'map-fit') setMapFit(fitToModel());
        else if (a === 'map-cut') { if (st.cfg.mapFit) setMode({ kind: 'cut' }); }
        else if (a === 'map-clear') setMapFit(null);
        else if (a === 'ceil-auto') setMode({ kind: 'ceilauto' });
        else if (a === 'add-wall') setMode({ kind: 'wall' });
        else if (a === 'add-floor') setMode({ kind: 'floor' });
    });

    function setMode(m) {
        if (mode?.preview) disposeBlockMeshes(mode.preview);
        mode = m;
        if (ghost) { marks.remove(ghost); ghost = null; }
        if (m?.kind === 'place') {
            ghost = doorFrame(PINK, 0.9);
            ghost.visible = false;
            marks.add(ghost);
            const t = (opts.doorTargets?.(st.pin) || []).find(x => x.pin.id === m.targetPinId);
            hint.textContent = `Click a wall, or the floor of an open doorway, for the door to ${t?.pin.label || 'the room'} · Esc to cancel`;
        } else if (m?.kind === 'spawn') {
            ghost = startArrow(PINK);
            ghost.visible = false;
            marks.add(ghost);
            hint.textContent = 'Click the floor where you start · you face the way the camera looks · Esc to cancel';
        } else if (m?.kind === 'ceilauto') {
            hint.textContent = "Click the floor of the room to give it a ceiling · Esc to cancel";
        } else if (m?.kind === 'cut') {
            hint.textContent = 'Drag a rectangle over the map to cut that part out · Esc to cancel';
        } else if (m?.kind === 'wall') {
            hint.textContent = 'Drag along the floor where the wall goes (a click makes a 2 m wall) · Esc to cancel';
        } else if (m?.kind === 'floor') {
            hint.textContent = 'Drag a rectangle on the floor (a click makes 1 m square) · Esc to cancel';
        } else if (st) {
            hint.textContent = 'Drag to orbit · right-drag to pan · wheel to zoom';
        }
        stage.classList.toggle('is-placing', !!m);
        if (st) syncSide();
    }

    // ── Tabs ────────────────────────────────────────────────────────────
    // Doors, start point and map are for hallways only.
    let activeTab = 'doors';
    const HALL_ONLY = { doors: true, start: true, map: true };
    function syncTabs() {
        if (!st) return;
        if (HALL_ONLY[activeTab] && !st.hallway) activeTab = 'blocks';
        for (const t of root.querySelectorAll('.dangan-dio-tab')) {
            t.hidden = !!HALL_ONLY[t.dataset.tab] && !st.hallway;
            t.classList.toggle('is-on', t.dataset.tab === activeTab);
            t.setAttribute('aria-selected', String(t.dataset.tab === activeTab));
        }
        for (const pane of root.querySelectorAll('.dangan-dio-pane')) pane.hidden = pane.dataset.pane !== activeTab;
        syncMap();
    }
    root.querySelector('.dangan-dio-tabs').addEventListener('click', (e) => {
        const t = e.target.closest('[data-tab]');
        if (!t) return;
        activeTab = t.dataset.tab;
        setMode(null);
        // First visit to MAP: start from the doors, else stretched over the
        // model, so there's something to line up.
        if (activeTab === 'map' && st?.hallway && !st.cfg.mapFit) { st.cfg.mapFit = guessFromDoors() || fitToModel(); save(); }
        syncTabs();
    });

    // ── Floor map alignment ─────────────────────────────────────────────
    // Items: the whole map (cfg.mapFit) and pieces cut out of it
    // (cfg.mapPieces), each placed on its own. The selected one gets the
    // ring (turn), the knob (size) and its fields; dragging any of them
    // moves it. The base map is drawn with the pieces' parts cut out.
    const mapView = { root: null, base: null, pieces: new Map(), ring: null, knob: null, outline: null, img: null, tex: null, baseTex: null, src: '', drag: null };
    let mapSel = 'base';
    const floorPlane = () => new THREE.Plane(new THREE.Vector3(0, 1, 0), -st.floorY);
    function mapShown() { return !!st?.hallway && activeTab === 'map' && $('.dangan-dio-mapshow').checked && !!st.cfg.mapFit; }
    const pieces = () => st?.cfg.mapPieces || [];
    function selItem() {
        if (mapSel !== 'base') {
            const p = pieces().find(x => x.id === mapSel);
            if (p) return { fit: p, rect: p.rect, piece: p };
            mapSel = 'base';
        }
        return st.cfg.mapFit ? { fit: st.cfg.mapFit, rect: [0, 0, MAP_W, MAP_H], piece: null } : null;
    }
    const rectMid = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];

    // A first placement: from the doors if two or more are placed, else
    // stretched over the model.
    function guessFromDoors() {
        const pins = new Map((opts.doorTargets?.(st.pin) || []).map(t => [t.pin.id, t.pin]));
        const pairs = (st.cfg.doors || []).map(d => {
            const pin = pins.get(d.targetPinId);
            return pin && Number.isFinite(pin.x) && Number.isFinite(pin.y) ? { a: [d.pos[0], d.pos[2]], b: [pin.x, pin.y] } : null;
        }).filter(Boolean);
        return mapFitFromSimilarity(fitSimilarity(pairs));
    }
    function fitToModel() {
        const c = st.box.getCenter(new THREE.Vector3());
        const w = st.box.max.x - st.box.min.x, d = st.box.max.z - st.box.min.z;
        return { x: c.x, z: c.z, rot: 0, scale: Math.max(w / MAP_W, d / MAP_H), mirror: false };
    }

    function mapPlane(tex, rect) {
        const geo = new THREE.PlaneGeometry(1, 1);
        geo.rotateX(-Math.PI / 2);              // map top toward -z: map y grows toward +z
        const [x0, y0, x1, y1] = rect;
        const u0 = x0 / MAP_W, u1 = x1 / MAP_W, vt = 1 - y0 / MAP_H, vb = 1 - y1 / MAP_H;
        geo.setAttribute('uv', new THREE.Float32BufferAttribute([u0, vt, u1, vt, u0, vb, u1, vb], 2));
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide }));
        mesh.renderOrder = 15;
        return mesh;
    }

    // The base map's texture, with the pieces' parts cleared out of it.
    function baseTexture() {
        const img = mapView.img;
        if (!img) return null;
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || img.width; c.height = img.naturalHeight || img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, c.width, c.height);
        const kx = c.width / MAP_W, ky = c.height / MAP_H;
        for (const p of pieces()) g.clearRect(p.rect[0] * kx, p.rect[1] * ky, (p.rect[2] - p.rect[0]) * kx, (p.rect[3] - p.rect[1]) * ky);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
    }

    async function ensureMapImage() {
        const data = opts.getFloorMap?.(st.pin);
        if (!data?.imageSrc) return false;
        if (mapView.src !== data.imageSrc) {
            mapView.src = data.imageSrc;
            const url = await bakeMap(data.imageSrc);
            const img = new Image();
            img.src = url;
            try { await img.decode(); } catch { return false; }
            mapView.img = img;
            mapView.tex?.dispose?.();
            mapView.tex = new THREE.Texture(img);
            mapView.tex.colorSpace = THREE.SRGBColorSpace;
            mapView.tex.needsUpdate = true;
        }
        return true;
    }

    // Rebuild every map mesh (after a cut, a delete, or a new model).
    function rebuildMapMeshes() {
        if (mapView.root) {
            scene.remove(mapView.root);
            mapView.root.traverse((o) => { if (o.isMesh || o.isLine) { o.geometry.dispose(); if (o.material !== mapView.ring?.material && o.material !== mapView.knob?.material) o.material.dispose(); } });
        }
        mapView.baseTex?.dispose?.();
        mapView.pieces.clear();
        const root = new THREE.Group();
        if (st?.cfg.mapFit && mapView.img) {
            mapView.baseTex = baseTexture();
            const g = new THREE.Group();
            g.add(mapPlane(mapView.baseTex, [0, 0, MAP_W, MAP_H]));
            g.userData.item = 'base';
            root.add(g);
            mapView.base = g;
            for (const p of pieces()) {
                const pg = new THREE.Group();
                const plane = mapPlane(mapView.tex, p.rect);
                plane.renderOrder = 16;
                pg.add(plane);
                pg.userData.item = p.id;
                root.add(pg);
                mapView.pieces.set(p.id, pg);
            }
        }
        if (!mapView.ring) {
            mapView.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.008, 8, 128), new THREE.MeshBasicMaterial({ color: GOLD, depthTest: false }));
            mapView.ring.rotation.x = Math.PI / 2;
            mapView.ring.renderOrder = 22;
            mapView.knob = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: PINK, depthTest: false }));
            mapView.knob.renderOrder = 23;
        }
        mapView.outline = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([0, 1, 2, 3].map(() => new THREE.Vector3())), new THREE.LineBasicMaterial({ color: GOLD, depthTest: false }));
        mapView.outline.renderOrder = 22;
        root.add(mapView.ring, mapView.knob, mapView.outline);
        scene.add(root);
        mapView.root = root;
        placeMap();
    }

    // Place each item's group, and the handles on the selected one.
    function placeItem(group, fit, rect, layer) {
        const s = fit.scale;
        group.position.set(fit.x, st.floorY + (0.03 + layer * 0.004) * st.u, fit.z);
        group.rotation.set(0, fit.rot, 0);
        group.scale.set(fit.mirror ? -1 : 1, 1, 1);
        const plane = group.children[0];
        const [cx, cy] = rectMid(rect);
        plane.position.set((cx - MAP_W / 2) * s, 0, (cy - MAP_H / 2) * s);
        plane.scale.set((rect[2] - rect[0]) * s, 1, (rect[3] - rect[1]) * s);
    }
    function placeMap() {
        if (!mapView.root || !st?.cfg.mapFit) { if (mapView.root) mapView.root.visible = false; return; }
        mapView.root.visible = mapShown();
        if (mapView.base) placeItem(mapView.base, st.cfg.mapFit, [0, 0, MAP_W, MAP_H], 0);
        pieces().forEach((p, i) => { const g = mapView.pieces.get(p.id); if (g) placeItem(g, p, p.rect, i + 1); });
        const it = selItem();
        if (it) {
            const f = placedMapFit(it.fit);
            const y = st.floorY + 0.05 * st.u;
            const [px, pz] = f.toWorld(rectMid(it.rect));
            const R = Math.hypot(it.rect[2] - it.rect[0], it.rect[3] - it.rect[1]) * it.fit.scale / 2 * 1.04;
            mapView.ring.position.set(px, y, pz);
            mapView.ring.scale.set(R, R, R);
            const [kx, kz] = f.toWorld([it.rect[2], it.rect[3]]);
            mapView.knob.position.set(kx, y, kz);
            const pts = [[it.rect[0], it.rect[1]], [it.rect[2], it.rect[1]], [it.rect[2], it.rect[3]], [it.rect[0], it.rect[3]]].map(m => { const w = f.toWorld(m); return new THREE.Vector3(w[0], y, w[1]); });
            mapView.outline.geometry.setFromPoints(pts);
        }
        touch();
    }

    async function syncMap() {
        if (mapShown()) {
            if (!(await ensureMapImage())) { if (activeTab === 'map') flashHint('This floor has no map picture to line up.'); }
            else if (!mapView.root || mapView.root.userData.sig !== mapSig()) { rebuildMapMeshes(); mapView.root.userData.sig = mapSig(); }
        }
        placeMap();
        syncMapFields();
        syncPieceList();
        if (activeTab === 'map' && st?.hallway && !mode) hint.textContent = 'Drag the map or a piece to move it · the gold ring turns it · the pink knob sizes it';
        touch();
    }
    const mapSig = () => `${mapView.src}|${st?.pin?.id}|${pieces().map(p => p.id + ':' + p.rect.join(',')).join(';')}|${!!st?.cfg.mapFit}`;

    function setMapFit(mf) {
        st.cfg.mapFit = mf;
        if (!mf) { st.cfg.mapPieces = []; mapSel = 'base'; }
        save();
        syncMap();
    }

    function syncPieceList() {
        const box = root.querySelector('.dangan-dio-mappieces');
        if (!box || !st) return;
        box.innerHTML = '';
        if (!st.cfg.mapFit) return;
        const row = (id, label, extra) => {
            const r = document.createElement('div');
            r.className = 'dangan-dio-door dangan-dio-block' + (mapSel === id ? ' is-selected' : '');
            r.innerHTML = `<span class="dangan-dio-name">${esc(label)}</span>${extra || ''}`;
            r.querySelector('.dangan-dio-name').addEventListener('click', () => { mapSel = id; placeMap(); syncMapFields(); syncPieceList(); });
            box.appendChild(r);
            return r;
        };
        row('base', 'Whole map');
        pieces().forEach((p, i) => {
            const r = row(p.id, `Piece ${i + 1}`, `<button type="button" class="dangan-dio-btn" data-k="reset" title="Put it back with the whole map">↺</button><button type="button" class="dangan-dio-btn" data-k="del" title="Glue it back (remove the piece)">✕</button>`);
            r.querySelector('[data-k="reset"]').addEventListener('click', () => { Object.assign(p, { x: st.cfg.mapFit.x, z: st.cfg.mapFit.z, rot: st.cfg.mapFit.rot, scale: st.cfg.mapFit.scale, mirror: st.cfg.mapFit.mirror }); save(); syncMap(); });
            r.querySelector('[data-k="del"]').addEventListener('click', () => { st.cfg.mapPieces = pieces().filter(x => x !== p); if (mapSel === p.id) mapSel = 'base'; save(); syncMap(); });
        });
    }

    function syncMapFields() {
        const el = root.querySelector('.dangan-dio-mapfields');
        if (!el || !st) return;
        const it = selItem();
        const mf = it?.fit;
        el.classList.toggle('is-off', !mf);
        for (const inp of el.querySelectorAll('[data-m]')) {
            if (document.activeElement === inp) continue;
            const k = inp.dataset.m;
            if (k === 'mirror') { inp.checked = !!mf?.mirror; continue; }
            if (!mf) { inp.value = ''; continue; }
            inp.value = k === 'rot' ? Math.round(((mf.rot * 180 / Math.PI) % 360 + 360) % 360)
                : k === 'w' ? (MAP_W * mf.scale / st.u).toFixed(1)
                : (placedMapFit(mf).toWorld(rectMid(it.rect))[k === 'x' ? 0 : 1] / st.u).toFixed(2);
        }
    }
    root.querySelector('.dangan-dio-mapfields').addEventListener('change', (e) => {
        const k = e.target.dataset.m;
        const it = selItem();
        if (!k || !it) return;
        const mf = it.fit, pivot = rectMid(it.rect);
        const v = Number(e.target.value);
        let next = null;
        if (k === 'mirror') next = mapFitAbout(mf, pivot, { mirror: e.target.checked });
        else if (!Number.isFinite(v)) return;
        else if (k === 'rot') next = mapFitAbout(mf, pivot, { rot: v * Math.PI / 180 });
        else if (k === 'w') { if (v > 0) next = mapFitAbout(mf, pivot, { scale: v * st.u / MAP_W }); }
        else {
            const w = placedMapFit(mf).toWorld(pivot);
            next = { ...mf };
            if (k === 'x') next.x += v * st.u - w[0]; else next.z += v * st.u - w[1];
        }
        if (!next) return;
        Object.assign(mf, { x: next.x, z: next.z, rot: next.rot, scale: next.scale, mirror: next.mirror });
        save();
        syncMap();
    });
    $('.dangan-dio-mapshow').checked = true;
    $('.dangan-dio-mapshow').addEventListener('change', () => syncMap());

    function floorPointFrom(e) {
        const r = canvas.getBoundingClientRect();
        raycaster.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
        return raycaster.ray.intersectPlane(floorPlane(), new THREE.Vector3());
    }
    // Returns true when the press grabbed the map (knob, ring, a piece or
    // the whole map). Grabbing an item selects it.
    function mapPointerDown(e) {
        if (!mapShown() || !mapView.root || e.button !== 0) return false;
        const p = floorPointFrom(e);
        if (!p) return false;
        let kind = null;
        if (raycaster.intersectObject(mapView.knob, false).length) kind = 'scale';
        else if (raycaster.intersectObject(mapView.ring, false).length) kind = 'rotate';
        else {
            // Pieces sit above the whole map: the last one drawn wins.
            const order = [...pieces()].reverse().map(x => mapView.pieces.get(x.id)).filter(Boolean);
            if (mapView.base) order.push(mapView.base);
            const hit = order.find(g => raycaster.intersectObject(g, true).length);
            if (!hit) return false;
            if (mapSel !== hit.userData.item) { mapSel = hit.userData.item; syncPieceList(); }
            kind = 'move';
        }
        const it = selItem();
        const pivot = rectMid(it.rect);
        const pw = placedMapFit(it.fit).toWorld(pivot);
        mapView.drag = { kind, item: it, pivot, start: { ...it.fit }, p0: p.clone(), a0: Math.atan2(p.x - pw[0], p.z - pw[1]), d0: Math.max(1e-6, Math.hypot(p.x - pw[0], p.z - pw[1])), pw };
        canvas.setPointerCapture?.(e.pointerId);
        placeMap();
        return true;
    }
    function mapPointerMove(e) {
        const d = mapView.drag;
        const p = floorPointFrom(e);
        if (!p) return;
        let next;
        if (d.kind === 'move') next = { ...d.start, x: d.start.x + (p.x - d.p0.x), z: d.start.z + (p.z - d.p0.z) };
        else if (d.kind === 'rotate') {
            let rot = d.start.rot + Math.atan2(p.x - d.pw[0], p.z - d.pw[1]) - d.a0;
            if (e.shiftKey) rot = Math.round(rot / (Math.PI / 12)) * (Math.PI / 12);
            next = mapFitAbout(d.start, d.pivot, { rot });
        } else {
            next = mapFitAbout(d.start, d.pivot, { scale: Math.max(1e-4, d.start.scale * Math.hypot(p.x - d.pw[0], p.z - d.pw[1]) / d.d0) });
        }
        Object.assign(d.item.fit, { x: next.x, z: next.z, rot: next.rot, scale: next.scale, mirror: next.mirror });
        placeMap();
        syncMapFields();
    }
    function mapPointerUp() {
        if (!mapView.drag) return false;
        mapView.drag = null;
        save();
        syncMapFields();
        return true;
    }

    // Cut a piece: drag a rectangle over the whole map.
    function mapCutDown(e) {
        if (e.button !== 0 || !st.cfg.mapFit) return false;
        const p = floorPointFrom(e);
        if (!p) return false;
        const m = placedMapFit(st.cfg.mapFit).apply([p.x, p.z]);
        mode.a = m;
        mode.b = m;
        canvas.setPointerCapture?.(e.pointerId);
        return true;
    }
    function mapCutMove(e) {
        const p = floorPointFrom(e);
        if (!p || !mode.a) return;
        mode.b = placedMapFit(st.cfg.mapFit).apply([p.x, p.z]);
        // Preview: the outline follows the rectangle being cut.
        const f = placedMapFit(st.cfg.mapFit);
        const r = cutRect();
        const y = st.floorY + 0.05 * st.u;
        mapView.outline.geometry.setFromPoints([[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(m => { const w = f.toWorld(m); return new THREE.Vector3(w[0], y, w[1]); }));
        touch();
    }
    const clampM = (v, hi) => Math.max(0, Math.min(hi, v));
    function cutRect() {
        const [a, b] = [mode.a, mode.b];
        return [clampM(Math.min(a[0], b[0]), MAP_W), clampM(Math.min(a[1], b[1]), MAP_H), clampM(Math.max(a[0], b[0]), MAP_W), clampM(Math.max(a[1], b[1]), MAP_H)];
    }
    function mapCutUp() {
        if (!mode?.a) return;
        const r = cutRect().map(v => Math.round(v));
        setMode(null);
        if (r[2] - r[0] < 6 || r[3] - r[1] < 6) { flashHint('Drag a bigger rectangle over the map.'); placeMap(); return; }
        const id = `piece${Date.now().toString(36)}`;
        const b = st.cfg.mapFit;
        st.cfg.mapPieces = [...pieces(), { id, rect: r, x: b.x, z: b.z, rot: b.rot, scale: b.scale, mirror: b.mirror }];
        mapSel = id;
        save();
        syncMap();
        flashHint('Cut. Drag the piece where it belongs; the ring turns it, the knob sizes it.');
    }

    // ── Markers ─────────────────────────────────────────────────────────
    function doorFrame(color, opacity = 1) {
        const g = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthTest: false });
        const w = DOOR_W_M * st.u, h = DOOR_H_M * st.u, t = 0.08 * st.u;
        const bar = (sx, sy, x, y) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, t), mat);
            m.position.set(x, y, 0);
            m.renderOrder = 10;
            g.add(m);
        };
        bar(t, h, -w / 2, h / 2);
        bar(t, h, w / 2, h / 2);
        bar(w + t, t, 0, h);
        // A short stub out of the wall: which side you come out on.
        const stub = new THREE.Mesh(new THREE.BoxGeometry(t, t, 0.6 * st.u), mat);
        stub.position.set(0, 0.05 * st.u, 0.3 * st.u);
        stub.renderOrder = 10;
        g.add(stub);
        return g;
    }

    function startArrow(color) {
        const g = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color, depthTest: false });
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.35 * st.u, 0.9 * st.u, 16), mat);
        cone.rotation.x = -Math.PI / 2;   // point down -Z (yaw 0)
        cone.position.set(0, 0.1 * st.u, -0.2 * st.u);
        cone.renderOrder = 10;
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.45 * st.u, 0.55 * st.u, 32), mat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.02 * st.u;
        ring.renderOrder = 10;
        g.add(cone, ring);
        return g;
    }

    function placeDoorMesh(g, pos, normal) {
        g.position.set(pos[0], pos[1], pos[2]);
        g.rotation.set(0, Math.atan2(normal[0], normal[1]), 0);
    }

    function rebuildMarks() {
        for (const o of [...marks.children]) if (o !== ghost) marks.remove(o);
        labels.innerHTML = '';
        if (!st?.hallway) return;
        for (const d of st.cfg.doors) {
            const g = doorFrame(selectedDoor === d.id ? CYAN : GOLD);
            placeDoorMesh(g, d.pos, d.normal);
            g.userData.doorId = d.id;
            marks.add(g);
            const target = (opts.doorTargets?.(st.pin) || []).find(t => t.pin.id === d.targetPinId)?.pin;
            const el = document.createElement('button');
            el.type = 'button';
            el.className = 'dangan-dio-label';
            el.dataset.doorId = d.id;
            el.textContent = d.label || target?.label || '?';
            el.title = 'Click to move this door';
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                selectedDoor = d.id;
                setMode({ kind: 'place', targetPinId: d.targetPinId, doorId: d.id });
                rebuildMarks();
            });
            labels.appendChild(el);
        }
        if (st.cfg.spawn) {
            const a = startArrow(CYAN);
            a.position.fromArray(st.cfg.spawn.pos);
            a.rotation.y = st.cfg.spawn.yaw;
            a.userData.start = true;
            marks.add(a);
            const el = document.createElement('div');
            el.className = 'dangan-dio-label is-start';
            el.dataset.start = '1';
            el.textContent = 'START';
            labels.appendChild(el);
        }
    }

    function updateLabels() {
        const r = stage.getBoundingClientRect();
        const v = new THREE.Vector3();
        for (const el of labels.children) {
            let p = null;
            if (el.dataset.doorId) {
                const d = st.cfg.doors.find(x => x.id === el.dataset.doorId);
                if (d) p = [d.pos[0], d.pos[1] + DOOR_H_M * 1.15 * st.u, d.pos[2]];
            } else if (el.dataset.start && st.cfg.spawn) {
                p = [st.cfg.spawn.pos[0], st.cfg.spawn.pos[1] + 0.9 * st.u, st.cfg.spawn.pos[2]];
            }
            if (!p) { el.style.display = 'none'; continue; }
            v.fromArray(p).project(camera);
            if (v.z > 1) { el.style.display = 'none'; continue; }
            el.style.display = '';
            el.style.transform = `translate(${(v.x + 1) / 2 * r.width}px, ${(1 - v.y) / 2 * r.height}px) translate(-50%, -100%)`;
        }
    }

    // ── Picking ─────────────────────────────────────────────────────────
    const raycaster = new THREE.Raycaster();
    function pick(e) {
        if (!st) return null;
        const r = canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(st.blocks ? [st.model, st.blocks] : [st.model], true);
        for (const h of hits) {
            if (!h.object.visible || !h.object.material?.visible || h.point.y > cut.constant) continue;   // cut away
            const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
            return { point: h.point, normal: n };
        }
        return null;
    }

    // The floor under a point on a wall, from just in front of it.
    function floorAt(x, y, z) {
        const h = st.probe.cast(x, y, z, 0, -1, 0, 50 * st.u);
        return h ? y - h.distance : st.floorY;
    }

    function doorFromHit(hit) {
        if (!hit) return null;
        // On the floor (an open doorway): stand there, facing the camera's side.
        if (hit.normal.y > 0.7) {
            const t = new THREE.Vector2(camera.position.x - hit.point.x, camera.position.z - hit.point.z);
            if (t.lengthSq() < 1e-9) return null;
            t.normalize();
            return { pos: [hit.point.x, hit.point.y, hit.point.z], normal: [t.x, t.y] };
        }
        if (Math.abs(hit.normal.y) > 0.5) return null;
        const n = new THREE.Vector2(hit.normal.x, hit.normal.z);
        if (n.lengthSq() < 1e-6) return null;
        n.normalize();
        // Face the side the camera is on (the hallway, usually); Flip fixes
        // the rest.
        const toCam = new THREE.Vector2(camera.position.x - hit.point.x, camera.position.z - hit.point.z);
        if (n.dot(toCam) < 0) n.negate();
        const fy = floorAt(hit.point.x + n.x * 0.4 * st.u, Math.min(hit.point.y, st.floorY + 1.5 * st.u), hit.point.z + n.y * 0.4 * st.u);
        return { pos: [hit.point.x, fy, hit.point.z], normal: [n.x, n.y] };
    }

    function spawnFromHit(hit) {
        if (!hit || hit.normal.y < 0.7) return null;
        const fx = orbit.target.x - camera.position.x, fz = orbit.target.z - camera.position.z;
        return { pos: [hit.point.x, hit.point.y, hit.point.z], yaw: Math.atan2(-fx, -fz) };
    }

    // ── Input ───────────────────────────────────────────────────────────
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
        if (!st) return;
        if (mode?.kind === 'cut') { mapCutDown(e); return; }
        if (mode?.kind === 'ceilauto' && e.button === 0) {
            const hit = pick(e);
            if (!hit) { flashHint('Click the floor of a room.'); return; }
            // The room's floor under the click (a tabletop or a chair counts
            // as the floor beneath it).
            const above = hit.point.y - st.floorY > 0.15 * st.u;
            const at = [hit.point.x, (hit.normal.y > 0.7 && !above) ? hit.point.y : floorAt(hit.point.x, hit.point.y - 0.02 * st.u, hit.point.z), hit.point.z];
            const c = autoCeiling(st.probe, at, st.u, { fallbackTop: st.box.max.y - 0.02 * st.u });
            if (!c) { flashHint("Couldn't find this room's walls. Click nearer its middle."); return; }
            st.cfg.blocks = [...(st.cfg.blocks || []), c];
            save();
            rebuildBlocks();
            setMode(null);
            activeTab = 'blocks';
            syncTabs();
            tools.select(c.id);
            // See it: lift the cutaway above it.
            const cutEl = $('.dangan-dio-cut');
            const need = (c.pos[1] + 0.2 * st.u - st.floorY) / Math.max(1e-6, st.box.max.y - st.floorY);
            if (Number(cutEl.value) < need) { cutEl.value = String(Math.min(1, need)); applyCut(); }
            flashHint('Ceiling built. Move, turn or resize it, or change its colour in the list.');
            return;
        }
        if (!mode && mapPointerDown(e)) return;
        if (!mode && tools.pointerDown(e)) return;
        // Click a wall or floor patch to select it.
        if (!mode && e.button === 0 && st.blocks) {
            const r = canvas.getBoundingClientRect();
            raycaster.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
            const hit = raycaster.intersectObjects(st.blocks.children, false).find(h => h.point.y <= cut.constant);
            if (hit) { tools.select(hit.object.userData.blockId); return; }
        }
        if ((mode?.kind === 'wall' || mode?.kind === 'floor') && e.button === 0 && !e.shiftKey) {
            const hit = pick(e);
            const a = hit && hit.normal.y > 0.7 ? hit.point.clone() : onLevel(e, st.floorY);
            if (!a) { flashHint('Click the floor.'); return; }
            mode.a = a;
            canvas.setPointerCapture?.(e.pointerId);
            return;
        }
        if (mode && e.button === 0 && !e.shiftKey) {
            const hit = pick(e);
            if (mode.kind === 'place') {
                const d = doorFromHit(hit);
                if (!d) { flashHint('Click a wall or the floor.'); return; }
                if (mode.doorId) {
                    const door = st.cfg.doors.find(x => x.id === mode.doorId);
                    if (door) { door.pos = d.pos; door.normal = d.normal; }
                } else {
                    const target = (opts.doorTargets?.(st.pin) || []).find(x => x.pin.id === mode.targetPinId)?.pin;
                    st.cfg.doors.push({ id: `door${Date.now().toString(36)}`, pos: d.pos, normal: d.normal, targetPinId: mode.targetPinId, label: target?.label || '' });
                }
            } else if (mode.kind === 'spawn') {
                const s = spawnFromHit(hit);
                if (!s) { flashHint('Click the floor.'); return; }
                st.cfg.spawn = s;
            }
            save();
            selectedDoor = null;
            setMode(null);
            rebuildMarks();
            return;
        }
        drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, pan: e.button === 2 || e.shiftKey, id: e.pointerId };
        canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
        if (mode?.kind === 'cut' && mode.a) { mapCutMove(e); return; }
        if (mapView.drag) { mapPointerMove(e); return; }
        if (tools.pointerMove(e)) return;
        if (drag) {
            const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
            drag.x = e.clientX; drag.y = e.clientY;
            if (drag.pan) {
                const k = orbit.r * 0.0016;
                const right = new THREE.Vector3(Math.cos(orbit.theta), 0, -Math.sin(orbit.theta));
                const fwd = new THREE.Vector3(-Math.sin(orbit.theta), 0, -Math.cos(orbit.theta));
                orbit.target.addScaledVector(right, -dx * k).addScaledVector(fwd, dy * k);
            } else {
                orbit.theta -= dx * 0.006;
                orbit.phi = Math.max(0.05, Math.min(1.45, orbit.phi - dy * 0.005));
            }
            return;
        }
        if ((mode?.kind === 'wall' || mode?.kind === 'floor') && mode.a) {
            const b = onLevel(e, mode.a.y);
            if (!b) return;
            disposeBlockMeshes(mode.preview);
            mode.preview = buildBlockMeshes(THREE, [blockFrom(mode.kind, mode.a, b)], { editor: true });
            scene.add(mode.preview);
            return;
        }
        if (!mode || !ghost) return;
        const hit = pick(e);
        if (mode.kind === 'place') {
            const d = doorFromHit(hit);
            ghost.visible = !!d;
            if (d) placeDoorMesh(ghost, d.pos, d.normal);
        } else {
            const s = spawnFromHit(hit);
            ghost.visible = !!s;
            if (s) { ghost.position.fromArray(s.pos); ghost.rotation.y = s.yaw; }
        }
    });
    const endDrag = (e) => {
        // A click on empty space (no orbiting) drops the selection.
        if (drag && e && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4 && !drag.pan && tools.selected()) tools.select(null);
        drag = null;
    };
    canvas.addEventListener('pointerup', (e) => {
        if (mode?.kind === 'cut') { mapCutUp(); return; }
        if (mapPointerUp()) return;
        if (tools.pointerUp()) return;
        if ((mode?.kind === 'wall' || mode?.kind === 'floor') && mode.a) {
            const b = onLevel(e, mode.a.y) || mode.a;
            disposeBlockMeshes(mode.preview);
            st.cfg.blocks = [...(st.cfg.blocks || []), blockFrom(mode.kind, mode.a, b)];
            save();
            rebuildBlocks();
            setMode(null);
            return;
        }
        endDrag(e);
    });
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        orbit.r = Math.max(1, Math.min(5000, orbit.r * Math.exp(e.deltaY * 0.0012)));
    }, { passive: false });
    function onKey(e) {
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '');
        if (!typing && tools.selected()) {
            const k = e.key.toLowerCase();
            const toolKey = { 1: 'move', 2: 'rotate', 3: 'scale' }[e.key];
            if (toolKey) { e.preventDefault(); tools.setTool(toolKey); syncTools(); touch(); return; }
            if (k === 'delete' || k === 'backspace') { e.preventDefault(); deleteBlock(); touch(); return; }
            if (k === 'd' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); duplicateBlock(); touch(); return; }
        }
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        if (mode) { selectedDoor = null; setMode(null); rebuildMarks(); }
        else if (tools.selected()) tools.select(null);
        else close();
    }
    window.addEventListener('keydown', onKey, true);

    let hintTimer = 0;
    function flashHint(text) {
        const prev = hint.textContent;
        hint.textContent = text;
        hint.classList.add('is-warn');
        clearTimeout(hintTimer);
        hintTimer = setTimeout(() => { hint.classList.remove('is-warn'); if (hint.textContent === text) hint.textContent = prev; }, 1800);
    }

    // ── Loop ────────────────────────────────────────────────────────────
    function frame() {
        if (closed) return;
        raf = requestAnimationFrame(frame);
        const r = stage.getBoundingClientRect();
        const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
        if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
            needsDraw = true;
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
        }
        if (!st) return;
        if (!needsDraw) return;
        needsDraw = false;
        const { theta, phi, r: rad, target } = orbit;
        camera.position.set(target.x + rad * Math.sin(phi) * Math.sin(theta), target.y + rad * Math.cos(phi), target.z + rad * Math.sin(phi) * Math.cos(theta));
        camera.lookAt(target);
        camera.near = Math.max(0.01, rad / 500);
        camera.far = rad * 20 + st.size.length() * 4;
        camera.updateProjectionMatrix();
        tools.update();
        if (mapView.root?.visible) mapView.knob.scale.setScalar(camera.position.distanceTo(mapView.knob.position) * 0.02);
        renderer.render(scene, camera);
        updateLabels();
    }

    function close() {
        if (closed) return;
        closed = true;
        window.removeEventListener('resize', touch);
        tools.dispose();
        cancelAnimationFrame(raf);
        window.removeEventListener('keydown', onKey, true);
        renderer.dispose();
        root.remove();
        opts.onClose?.();
    }

    try {
        await load(modelPins.find(p => p.id === sel.value));
    } catch (err) {
        console.warn('[3D diorama] could not load', err);
        opts.toast?.('warning', `Couldn't load that model: ${err?.message || err}`);
        close();
        return null;
    }
    return { close, _state: () => ({ mode, pin: st?.pin?.id, orbit, cut: cut.constant }), _pick: pick, _camera: () => camera, _tools: tools };
}
