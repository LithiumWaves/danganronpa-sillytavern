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
//   - Map: match spots between the floor's map picture and the model (click
//     the picture, then the same place on the model). Two pairs line it up,
//     more bend it to fit a map that isn't drawn to scale (cfg.mapPoints);
//     the Tab map's marker then follows the player. "From doors" starts a
//     point at every placed door.
// Drag to orbit, right-drag (or Shift-drag) to pan, wheel to zoom. Everything
// saves to the same per-pin config the hallway uses (room3dConfig.js).

import { loadThree } from '../../vfx/threeLoader.js';
import { resolveModelUrlAsync, loadModel } from '../../vfx/three/modelUtils.js';
import { getModel, idFromRef } from './modelStore.js';
import { estimateUnitsPerMeter } from './modelMeta.js';
import { createProbe } from './walkGrid.js';
import { room3dStore, roomCfg, DOOR_SFX_LABELS, DOOR_SIZE_DEFAULT } from './room3dConfig.js';
import { buildBlockMeshes, disposeBlockMeshes, BLOCK_DEFAULTS, autoCeiling } from './blocks.js';
import { createBlockTools, blockCenter, setBlockCenter } from './blockTools.js';
import { bakeMap } from './floorMapOverlay.js';
import { warpFit, MAP_W, MAP_H, pictureRect, stretchedToFitted } from './mapFit.js';
import { applyAssetOverrides, assetKey, baseMaterial, highlightAsset, imageFileToDataUrl, listAssets } from './assetOverrides.js';

const ROOT_ID = 'dangan-diorama';
const DOOR_W_M = 1.1;
const DOOR_H_M = 2.1;
const GOLD = 0xf6c81f;
const PINK = 0xff4fa8;
const CYAN = 0x45e0ff;

// A ride picture, made small enough to keep in the settings: a JPEG at
// most 1600 px wide.
function shrinkRideImage(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            const k = Math.min(1, 1600 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.naturalWidth * k));
            c.height = Math.max(1, Math.round(img.naturalHeight * k));
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            let out = c.toDataURL('image/jpeg', 0.85);
            if (out.length > 2_400_000) out = c.toDataURL('image/jpeg', 0.6);
            if (out.length > 2_400_000) { reject(new Error('it is too large')); return; }
            resolve(out);
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not a picture')); };
        img.src = url;
    });
}

// A door placed this session may not have been through normalizeRoomCfg yet.
const doorSizeOf = (d) => (Array.isArray(d?.size) && d.size.length >= 2 ? d.size : DOOR_SIZE_DEFAULT);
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
//   floors: [{ key, areaKey, floorKey, label }], floorKey   the header's floor
//   switchFloor(floor)                picker: this diorama closes, that one opens
//   onExport(pinId)                   SHARE: export this room, floor or map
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
            <div class="dangan-dio-floor">${(opts.floors || []).length > 1
                ? `<select class="dangan-dio-floorpick" title="Another floor or place">${opts.floors.map(f => `<option value="${esc(f.key)}"${f.key === opts.floorKey ? ' selected' : ''}>${esc(f.label)}</option>`).join('')}</select>`
                : `<span>${esc(opts.floorLabel || '')}</span>`}</div>
            <label class="dangan-dio-model-pick"><span>MODEL</span><select class="dangan-dio-model"></select></label>
            ${opts.onExport ? `<button type="button" class="dangan-dio-share" data-a="share" title="Export this room, floor or map to share"><span>SHARE</span></button>` : ''}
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
                    <button type="button" class="dangan-dio-tab" data-tab="assets" role="tab"><b>06</b>ASSETS</button>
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
                    <div class="dangan-dio-note">Match a few spots: click a place on the map picture, then the same place on the model (a corner, the end of a corridor, a doorway). Two points line it up; add more wherever it drifts. The map doesn't need to be to scale.</div>
                    <div class="dangan-dio-row">
                        <button type="button" class="dangan-dio-btn is-gold" data-a="mpt-add" title="Click the map picture, then the same place on the model">✚ Match a point</button>
                        <button type="button" class="dangan-dio-btn" data-a="mpt-doors" title="A point at every placed door, on its room's pin: then drag each dot onto that doorway in the picture">From doors</button>
                        <button type="button" class="dangan-dio-btn" data-a="mpt-clear" title="Forget every point">✕</button>
                    </div>
                    <label class="dangan-dio-check"><input type="checkbox" class="dangan-dio-mapshow"> Show the map on the model</label>
                    <div class="dangan-dio-mappts"></div>
                    <div class="dangan-dio-note dangan-dio-mapstate"></div>
                </section>
                <section class="dangan-dio-pane dangan-dio-assets-sec" data-pane="assets">
                    <div class="dangan-dio-head">ASSETS</div>
                    <div class="dangan-dio-note">Click something on the model to pick its picture, then hide it or swap in your own: a door's nameplate with another cast's name or face, a poster. Only this room changes, even if other rooms use the same model. Its baked shadow follows it.</div>
                    <div class="dangan-dio-asset-pick"></div>
                    <div class="dangan-dio-sub">Changed in this room</div>
                    <div class="dangan-dio-asset-list"></div>
                    <input type="file" class="dangan-dio-asset-file" accept="image/*" hidden>
                </section>
            </aside>
            <div class="dangan-dio-stage">
                <canvas></canvas>
                <div class="dangan-dio-corner">FLOOR PLAN <b>${esc(opts.floorLabel || '')}</b></div>
                <div class="dangan-dio-labels"></div>
                <div class="dangan-dio-map2d" hidden>
                    <div class="dangan-dio-map2d-bar"><span>MAP PICTURE</span><button type="button" class="dangan-dio-map2d-size" title="Bigger / smaller">⤢</button></div>
                    <div class="dangan-dio-map2d-pic"><img alt=""><div class="dangan-dio-map2d-dots"></div><div class="dangan-dio-map2d-cursor" hidden></div></div>
                </div>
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
        onSelect: (b) => { if (b && selectedDoor) deselectDoor(); syncTools(); syncBlockList(); },
    });
    function deselectDoor() {
        if (!selectedDoor) return;
        selectedDoor = null;
        doorTools.select(null);
        rebuildMarks();
    }
    // A door resizes with the same knobs as a wall: it stands in as a thin
    // block (width, height, depth) whose size and spot are written back.
    const doorProxies = new Map();
    const doorBlock = (d) => {
        const u = st.u;
        const b = { id: d.id, kind: 'wall', yaw: Math.atan2(d.normal[0], d.normal[1]),
            pos: d.pos.slice(), size: [doorSizeOf(d)[0] * u, doorSizeOf(d)[1] * u, 0.08 * u] };
        doorProxies.set(d.id, b);
        return b;
    };
    const doorTools = createBlockTools({
        THREE, scene, camera, canvas,
        axes: [0, 1], initialTool: 'scale',
        getU: () => st?.u || 1,
        getBlocks: () => {
            const d = selectedDoor && st?.cfg.doors.find(x => x.id === selectedDoor);
            if (!d) return [];
            // Fresh from the door, except mid-drag (the drag owns the proxy).
            return [doorTools.isDragging() && doorProxies.get(d.id) ? doorProxies.get(d.id) : doorBlock(d)];
        },
        onChange: (final) => {
            const d = st.cfg.doors.find(x => x.id === selectedDoor), b = doorProxies.get(selectedDoor);
            if (!d || !b) return;
            d.size = [Math.min(8, Math.max(0.2, b.size[0] / st.u)), Math.min(8, Math.max(0.2, b.size[1] / st.u))];
            d.pos = b.pos.slice();
            rebuildMarks();
            if (final) { save(); syncSide(); }
        },
    });
    function selectDoor(id) {
        tools.select(null);
        selectedDoor = id;
        doorTools.select(id);
        rebuildMarks();
        syncSide();
        flashHint('Drag a knob to resize the door: red is its width, green its height. Click empty space when done.');
    }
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
    // Another floor or place: close this one (saved as you go) and open that.
    $('.dangan-dio-floorpick')?.addEventListener('change', (e) => {
        const f = (opts.floors || []).find(x => x.key === e.target.value);
        if (!f || !opts.switchFloor) return;
        close();
        opts.switchFloor(f);
    });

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
        st = { pin, cfg, model, box, size, u, floorY, probe: createProbe(THREE, model), hallway: !!meta.hallway, blocks: null };
        rebuildBlocks();
        selectedAsset = null;
        syncAssetsView();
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

    // Doors that lead nowhere on the map: the trial elevator (click it to
    // ride down to the courtroom once you're inside its room).
    function syncSpecialDoors(box) {
        const { cfg } = st;
        const h = document.createElement('div');
        h.className = 'dangan-dio-sub';
        h.textContent = 'Special';
        box.appendChild(h);
        const elevators = cfg.doors.filter(d => d.kind === 'elevator');
        const row = document.createElement('div');
        row.className = 'dangan-dio-door' + (elevators.length ? ' is-placed' : '') + (mode?.kind === 'place' && mode.special === 'elevator' && !mode.doorId ? ' is-active' : '');
        row.innerHTML = `<span class="dangan-dio-dot"></span><span class="dangan-dio-name">Trial elevator<small>Behind the courtroom door: clicking it rides down to the Class Trial.</small></span>`;
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'dangan-dio-btn';
        add.textContent = elevators.length ? '+' : 'Place';
        add.title = 'Click a wall or the floor where the elevator is';
        add.addEventListener('click', () => setMode({ kind: 'place', special: 'elevator' }));
        row.appendChild(add);
        box.appendChild(row);
        for (const d of elevators) {
            const sub = document.createElement('div');
            sub.className = 'dangan-dio-door is-sub' + (selectedDoor === d.id ? ' is-selected' : '');
            sub.innerHTML = `<span class="dangan-dio-name">elevator</span>`;
            const mk = (label, title, fn) => {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'dangan-dio-btn'; b.textContent = label; b.title = title;
                b.addEventListener('click', fn);
                sub.appendChild(b);
                return b;
            };
            mk('Move', 'Click a wall to move the elevator', () => setMode({ kind: 'place', special: 'elevator', doorId: d.id }));
            mk('Resize', 'Drag the knobs: width and height', () => selectDoor(d.id));
            mk('✕', 'Remove the elevator', () => { cfg.doors = cfg.doors.filter(x => x !== d); save(); syncSide(); rebuildMarks(); });
            box.appendChild(sub);
            // The picture shown during the ride (black without one).
            const img = document.createElement('div');
            img.className = 'dangan-dio-door is-sub dangan-dio-doorsnd dangan-dio-rideimg';
            const file = document.createElement('input');
            file.type = 'file';
            file.accept = 'image/*';
            file.hidden = true;
            file.addEventListener('change', async () => {
                const f = file.files?.[0];
                file.value = '';
                if (!f) return;
                try {
                    d.image = await shrinkRideImage(f);
                    save();
                    syncSide();
                } catch (err) {
                    flashHint(`That picture couldn't be used: ${err?.message || err}`);
                }
            });
            const pickBtn = document.createElement('button');
            pickBtn.type = 'button';
            pickBtn.className = 'dangan-dio-btn';
            pickBtn.textContent = d.image ? 'Change ride image' : 'Ride image';
            pickBtn.title = 'A picture shown during the elevator ride (otherwise the screen is black)';
            pickBtn.addEventListener('click', () => file.click());
            img.append(file, pickBtn);
            if (d.image) {
                const thumb = document.createElement('img');
                thumb.src = d.image;
                thumb.alt = '';
                thumb.className = 'dangan-dio-ridethumb';
                const clear = document.createElement('button');
                clear.type = 'button';
                clear.className = 'dangan-dio-btn';
                clear.textContent = 'Clear';
                clear.title = 'Ride in the dark';
                clear.addEventListener('click', () => { delete d.image; save(); syncSide(); });
                img.append(thumb, clear);
            }
            box.appendChild(img);
        }
    }

    function syncSide() {
        const { pin, cfg } = st;
        $('.dangan-dio-kind').textContent = st.hallway
            ? 'A hallway: you walk around it, and its doors lead to the rooms below.'
            : 'A room: you look around it from a fixed spot. Its doors to the hallway are set in the hallway; here, add doors to rooms that open off this one (a kitchen off the dining hall).';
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
                    mk('Resize', 'Drag the knobs on the door: width and height (same as walls)', () => selectDoor(d.id));
                    mk('Flip', 'Face the other way (which side you come out on)', () => { d.normal = [-d.normal[0], -d.normal[1]]; save(); rebuildMarks(); });
                    mk('✕', 'Remove this door', () => { cfg.doors = cfg.doors.filter(x => x !== d); save(); syncSide(); rebuildMarks(); });
                    box.appendChild(sub);
                    const snd = document.createElement('div');
                    snd.className = 'dangan-dio-door is-sub dangan-dio-doorsnd';
                    const pick = (label, key, ids, dflt) => {
                        const l = document.createElement('label');
                        l.textContent = label;
                        const sel = document.createElement('select');
                        sel.className = 'settings-select';
                        sel.innerHTML = ['none', ...ids].map(id => `<option value="${id}">${esc(DOOR_SFX_LABELS[id])}</option>`).join('');
                        sel.value = d[key] || dflt;
                        sel.addEventListener('change', () => { d[key] = sel.value; save(); opts.previewDoorSfx?.(sel.value); });
                        l.appendChild(sel);
                        snd.appendChild(l);
                    };
                    pick('Opens', 'sfxOpen', ['door_open', 'door_creakopen', 'movingdoor_open', 'locked_door'], 'door_open');
                    pick('Closes', 'sfxClose', ['door_close', 'door_creakclose', 'movingdoor_open'], 'door_close');
                    // Footsteps going through: right for corridors, odd for a small door.
                    const stepsL = document.createElement('label');
                    stepsL.title = 'Play the footsteps sound when going through this door';
                    const steps = document.createElement('input');
                    steps.type = 'checkbox';
                    steps.checked = d.steps !== false;
                    steps.addEventListener('change', () => { d.steps = steps.checked; save(); });
                    stepsL.append(steps, ' Footsteps');
                    snd.appendChild(stepsL);
                    // The red door: locked until Monokuma calls the trial; it
                    // leads to the trial elevator's room.
                    if (g === 'room') {
                        const trialL = document.createElement('label');
                        trialL.title = 'The red courtroom door: locked until the investigation is over, then everyone gathers here. Point it at the room with the trial elevator.';
                        const trial = document.createElement('input');
                        trial.type = 'checkbox';
                        trial.checked = d.kind === 'trial';
                        trial.addEventListener('change', () => { d.kind = trial.checked ? 'trial' : ''; save(); });
                        trialL.append(trial, ' Courtroom door');
                        snd.appendChild(trialL);
                    }
                    box.appendChild(snd);
                }
            }
        }
        if (!targets.length) box.innerHTML = '<div class="dangan-dio-note">No other rooms on this floor.</div>';
        syncSpecialDoors(box);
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
        else if (a === 'share') opts.onExport?.(st.pin.id);
        else if (a === 'spawn') setMode({ kind: 'spawn' });
        else if (a === 'spawn-rot' && st.cfg.spawn) { st.cfg.spawn.yaw += Math.PI / 4; save(); rebuildMarks(); }
        else if (a === 'spawn-clear') { st.cfg.spawn = null; save(); rebuildMarks(); }
        else if (a === 'mpt-add') startPoint();
        else if (a === 'mpt-doors') pointsFromDoors();
        else if (a === 'mpt-clear') clearPoints();
        else if (a === 'ceil-auto') setMode({ kind: 'ceilauto' });
        else if (a === 'add-wall') setMode({ kind: 'wall' });
        else if (a === 'add-floor') setMode({ kind: 'floor' });
    });

    function setMode(m) {
        if (mode?.preview) disposeBlockMeshes(mode.preview);
        if (mode?.kind === 'mappt' && m?.kind !== 'mappt' && st) dropEmptyPoints();
        mode = m;
        if (ghost) { marks.remove(ghost); ghost = null; }
        if (m?.kind === 'place') {
            ghost = doorFrame(PINK, 0.9);
            ghost.visible = false;
            marks.add(ghost);
            const t = (opts.doorTargets?.(st.pin) || []).find(x => x.pin.id === m.targetPinId);
            hint.textContent = m.special === 'elevator'
                ? 'Click the wall (or floor) where the trial elevator is · Esc to cancel'
                : `Click a wall, or the floor of an open doorway, for the door to ${t?.pin.label || 'the room'} · Esc to cancel`;
        } else if (m?.kind === 'spawn') {
            ghost = startArrow(PINK);
            ghost.visible = false;
            marks.add(ghost);
            hint.textContent = 'Click the floor where you start · you face the way the camera looks · Esc to cancel';
        } else if (m?.kind === 'ceilauto') {
            hint.textContent = "Click the floor of the room to give it a ceiling · Esc to cancel";
        } else if (m?.kind === 'mappt') {
            const pt = points().find(p => p.id === m.id);
            const n = points().indexOf(pt) + 1;
            hint.textContent = !pt?.map && !pt?.at ? `Point ${n}: click a spot on the map picture, then the same spot on the model · Esc to stop`
                : !pt.map ? `Point ${n}: now click the same spot on the map picture · Esc to stop`
                : `Point ${n}: now click the same spot on the model · Esc to stop`;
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
    // Start point and map are for hallways only; rooms get doors too (to the
    // rooms that open off them).
    let activeTab = 'doors';
    const HALL_ONLY = { start: true, map: true };
    function syncTabs() {
        if (!st) return;
        if (HALL_ONLY[activeTab] && !st.hallway) activeTab = 'blocks';
        for (const t of root.querySelectorAll('.dangan-dio-tab')) {
            t.hidden = !!HALL_ONLY[t.dataset.tab] && !st.hallway;
            t.classList.toggle('is-on', t.dataset.tab === activeTab);
            t.setAttribute('aria-selected', String(t.dataset.tab === activeTab));
        }
        for (const pane of root.querySelectorAll('.dangan-dio-pane')) pane.hidden = pane.dataset.pane !== activeTab;
        syncAssetsView();
        syncAssetsPane();
        syncMap();
    }
    root.querySelector('.dangan-dio-tabs').addEventListener('click', (e) => {
        const t = e.target.closest('[data-tab]');
        if (!t) return;
        activeTab = t.dataset.tab;
        setMode(null);
        syncTabs();
    });

    // ── Floor map: matched points ───────────────────────────────────────
    // cfg.mapPoints: [{ id, map: [mx, my] | null, at: [x, z] | null }]. The
    // picture floats over the stage while MAP is open; numbered pink dots on
    // it and on the model show each pair, and both can be dragged. Hovering
    // the model shows on the picture where that spot lands. With "Show the
    // map", the picture is laid on the floor bent through the points.
    const floorPlane = () => new THREE.Plane(new THREE.Vector3(0, 1, 0), -st.floorY);
    const points = () => (st ? (st.cfg.mapPoints ||= []) : []);
    const complete = () => points().filter(p => p.map && p.at);
    const pic = $('.dangan-dio-map2d');
    const picImg = pic.querySelector('img');
    const picDots = pic.querySelector('.dangan-dio-map2d-dots');
    const picCursor = pic.querySelector('.dangan-dio-map2d-cursor');
    const mapView = { src: '', img: null, tex: null, mesh: null, sig: '', rect: null };
    let fitCache = { sig: '', fit: null };
    function liveFit() {
        const pairs = complete().map(p => ({ a: p.at, b: p.map }));
        const sig = JSON.stringify(pairs);
        if (fitCache.sig !== sig) fitCache = { sig, fit: pairs.length >= 2 ? warpFit(pairs) : null };
        return fitCache.fit;
    }
    const mapTabOn = () => !!st?.hallway && activeTab === 'map';
    function mapShown() { return mapTabOn() && $('.dangan-dio-mapshow').checked && complete().length >= 2; }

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
            mapView.rect = pictureRect(img.naturalWidth, img.naturalHeight);
            picImg.src = url;
            mapView.tex?.dispose?.();
            mapView.tex = new THREE.Texture(img);
            mapView.tex.colorSpace = THREE.SRGBColorSpace;
            mapView.tex.needsUpdate = true;
            mapView.sig = '';
        }
        // Still decoding (another call started it): not ready yet.
        if (!mapView.rect) return false;
        // Dots placed when this picture was shown stretched over the whole
        // map space: move them onto the picture as the game draws it.
        if (st.cfg.mapPointsOn !== 'fitted') {
            for (const p of points()) if (p.map) p.map = stretchedToFitted(p.map, mapView.rect);
            st.cfg.mapPointsOn = 'fitted';
            fitCache = { sig: '', fit: null };
            save();
        }
        return true;
    }

    async function syncMap() {
        const on = mapTabOn();
        pic.hidden = !on;
        if (on && !(await ensureMapImage())) {
            pic.hidden = true;
            flashHint('This floor has no map picture to match.');
        }
        drawPicDots();
        syncPointList();
        syncOverlay();
        rebuildMarks();
        if (on && !mode) hint.textContent = complete().length >= 2
            ? 'Point at the floor: the cyan cross shows where you are on the map · drag a dot to fix it'
            : 'Match a point: click a spot on the map picture, then the same spot on the model';
        touch();
    }

    // The picture laid on the floor through the points: a grid over the map
    // whose corners are bent onto the model (map -> model, the pairs swapped).
    function syncOverlay() {
        const want = mapShown() && mapView.tex;
        const sig = want ? JSON.stringify(complete().map(p => [p.at, p.map])) + mapView.src : '';
        if (sig === mapView.sig) { if (mapView.mesh) mapView.mesh.visible = !!want; return; }
        mapView.sig = sig;
        if (mapView.mesh) { scene.remove(mapView.mesh); mapView.mesh.geometry.dispose(); mapView.mesh.material.dispose(); mapView.mesh = null; }
        if (!want) return;
        const back = warpFit(complete().map(p => ({ a: p.map, b: p.at })));
        if (!back) return;
        const NX = 48, NY = 28;
        const pos = [], uv = [], idx = [];
        const y = st.floorY + 0.03 * st.u;
        // Only the picture itself (fitted whole in the map space).
        const r = mapView.rect || { x: 0, y: 0, w: MAP_W, h: MAP_H };
        for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
            const mx = r.x + i / NX * r.w, my = r.y + j / NY * r.h;
            const [wx, wz] = back.apply([mx, my]);
            pos.push(wx, y, wz);
            uv.push(i / NX, 1 - j / NY);
        }
        for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
            const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1;
            idx.push(a, c, b, b, c, d);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(idx);
        mapView.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: mapView.tex, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
        mapView.mesh.renderOrder = 15;
        scene.add(mapView.mesh);
    }
    $('.dangan-dio-mapshow').checked = true;
    $('.dangan-dio-mapshow').addEventListener('change', () => syncMap());

    // ── The picture ──
    const picRect = () => pic.querySelector('.dangan-dio-map2d-pic').getBoundingClientRect();
    function picToMap(e) {
        const r = picRect();
        return [Math.max(0, Math.min(MAP_W, (e.clientX - r.left) / r.width * MAP_W)), Math.max(0, Math.min(MAP_H, (e.clientY - r.top) / r.height * MAP_H))];
    }
    function drawPicDots() {
        picDots.innerHTML = '';
        points().forEach((p, i) => {
            if (!p.map) return;
            const d = document.createElement('div');
            d.className = 'dangan-dio-mapdot' + (mode?.kind === 'mappt' && mode.id === p.id ? ' is-active' : '') + (p.at ? '' : ' is-half');
            d.dataset.id = p.id;
            d.textContent = String(i + 1);
            d.style.left = `${p.map[0] / MAP_W * 100}%`;
            d.style.top = `${p.map[1] / MAP_H * 100}%`;
            d.title = 'Drag to move this point on the map';
            picDots.appendChild(d);
        });
    }
    let dotDrag = null;
    pic.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !st) return;
        if (e.target.closest('.dangan-dio-map2d-size')) return;
        if (!e.target.closest('.dangan-dio-map2d-pic')) return;
        e.preventDefault();
        e.stopPropagation();
        const dot = e.target.closest('.dangan-dio-mapdot');
        if (dot) {
            dotDrag = { id: dot.dataset.id, moved: false };
            pic.setPointerCapture?.(e.pointerId);
            return;
        }
        // A click on the picture: this point's map spot (starting one if
        // none is being matched).
        if (mode?.kind !== 'mappt') startPoint();
        const pt = points().find(p => p.id === mode.id);
        if (!pt) return;
        pt.map = picToMap(e);
        pointStepDone(pt);
    });
    pic.addEventListener('pointermove', (e) => {
        if (!dotDrag) return;
        const pt = points().find(p => p.id === dotDrag.id);
        if (!pt) return;
        pt.map = picToMap(e);
        dotDrag.moved = true;
        drawPicDots();
        syncOverlay();
        touch();
    });
    pic.addEventListener('pointerup', () => {
        if (!dotDrag) return;
        const d = dotDrag;
        dotDrag = null;
        if (d.moved) { save(); syncMap(); }
        else selectPoint(d.id);
    });
    pic.querySelector('.dangan-dio-map2d-size').addEventListener('click', (e) => { e.stopPropagation(); pic.classList.toggle('is-big'); touch(); });

    // ── The model ──
    function floorPointFrom(e) {
        const hit = pick(e);
        if (hit && hit.normal.y > 0.5) return hit.point;
        const r = canvas.getBoundingClientRect();
        raycaster.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
        return raycaster.ray.intersectPlane(floorPlane(), new THREE.Vector3());
    }
    function pointModelClick(e) {
        const p = floorPointFrom(e);
        if (!p) { flashHint('Click the floor.'); return; }
        const pt = points().find(x => x.id === mode.id);
        if (!pt) return;
        pt.at = [p.x, p.z];
        pointStepDone(pt);
    }
    // Hovering the model: where that spot is on the map.
    function mapHover(e) {
        const fit = liveFit();
        if (!fit || pic.hidden || drag || ptDrag) { picCursor.hidden = true; return; }
        // Through the collision tree (fast enough for every move), below
        // the cutaway; else the floor plane.
        const r = canvas.getBoundingClientRect();
        raycaster.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
        const { origin: o, direction: dir } = raycaster.ray;
        let p = null;
        // Start the ray at the cutaway plane, so the cut-off ceiling isn't hit.
        const t0 = dir.y < -1e-6 ? Math.max(0, (cut.constant - o.y) / dir.y) : 0;
        const h = st.probe.cast(o.x + dir.x * t0, o.y + dir.y * t0, o.z + dir.z * t0, dir.x, dir.y, dir.z, camera.far);
        if (h) p = new THREE.Vector3(o.x + dir.x * (t0 + h.distance), 0, o.z + dir.z * (t0 + h.distance));
        else p = raycaster.ray.intersectPlane(floorPlane(), new THREE.Vector3());
        if (!p) { picCursor.hidden = true; return; }
        const [mx, my] = fit.apply([p.x, p.z]);
        const out = mx < 0 || my < 0 || mx > MAP_W || my > MAP_H;
        picCursor.hidden = out;
        if (!out) { picCursor.style.left = `${mx / MAP_W * 100}%`; picCursor.style.top = `${my / MAP_H * 100}%`; }
    }

    // Point labels on the model (dragged to move the model spot).
    let ptDrag = null;
    function addPointLabels() {
        points().forEach((p, i) => {
            if (!p.at) return;
            const el = document.createElement('div');
            el.className = 'dangan-dio-label is-mappt' + (mode?.kind === 'mappt' && mode.id === p.id ? ' is-active' : '') + (p.map ? '' : ' is-half');
            el.dataset.mappt = p.id;
            el.textContent = String(i + 1);
            el.title = 'Drag to move this point on the model';
            el.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                ptDrag = { id: p.id, moved: false };
                el.setPointerCapture?.(e.pointerId);
            });
            el.addEventListener('pointermove', (e) => {
                if (!ptDrag || ptDrag.id !== p.id) return;
                const w = floorPointFrom(e);
                if (!w) return;
                p.at = [w.x, w.z];
                ptDrag.moved = true;
                syncOverlay();
                touch();
            });
            el.addEventListener('pointerup', () => {
                if (!ptDrag) return;
                const d = ptDrag;
                ptDrag = null;
                if (d.moved) { save(); syncMap(); } else selectPoint(p.id);
            });
            labels.appendChild(el);
        });
    }

    // ── Steps ──
    function startPoint() {
        if (!st?.hallway) return;
        // Carry on with a half-matched one rather than start another.
        const half = points().find(p => !(p.map && p.at));
        const pt = half || { id: `pt${Date.now().toString(36)}`, map: null, at: null };
        if (!half) points().push(pt);
        setMode({ kind: 'mappt', id: pt.id });
        drawPicDots();
        syncPointList();
    }
    function selectPoint(id) {
        setMode({ kind: 'mappt', id });
        syncMap();
    }
    function pointStepDone(pt) {
        save();
        if (pt.map && pt.at) {
            // Matched: straight on to the next one.
            const n = complete().length;
            if (n === 2) flashHint('Lined up. Add points wherever the cross drifts from where you point.');
            const next = { id: `pt${Date.now().toString(36)}`, map: null, at: null };
            points().push(next);
            mode = null;
            setMode({ kind: 'mappt', id: next.id });
        } else {
            setMode({ kind: 'mappt', id: pt.id });
        }
        syncMap();
    }
    function dropEmptyPoints() {
        const before = points().length;
        st.cfg.mapPoints = points().filter(p => p.map || p.at);
        if (st.cfg.mapPoints.length !== before) save();
    }
    function clearPoints() {
        st.cfg.mapPoints = [];
        // The older hand placement goes too.
        st.cfg.mapFit = null;
        st.cfg.mapPieces = [];
        setMode(null);
        save();
        syncMap();
    }
    function pointsFromDoors() {
        const pins = new Map((opts.doorTargets?.(st.pin) || []).map(t => [t.pin.id, t.pin]));
        let added = 0;
        for (const d of st.cfg.doors || []) {
            const pin = pins.get(d.targetPinId);
            if (!pin || !Number.isFinite(pin.x) || !Number.isFinite(pin.y)) continue;
            if (points().some(p => p.door === d.id)) continue;
            points().push({ id: `pt${Date.now().toString(36)}${added}`, map: [pin.x, pin.y], at: [d.pos[0], d.pos[2]], door: d.id });
            added++;
        }
        if (!added) { flashHint('Place doors first (the DOORS tab), or match points by hand.'); return; }
        save();
        setMode(null);
        syncMap();
        flashHint(`${added} point${added === 1 ? '' : 's'} from doors. Each sits on its room's pin: drag the dots onto the doorways in the picture.`);
    }

    function syncPointList() {
        const box = root.querySelector('.dangan-dio-mappts');
        const state = root.querySelector('.dangan-dio-mapstate');
        if (!box || !st) return;
        box.innerHTML = '';
        points().forEach((p, i) => {
            const r = document.createElement('div');
            r.className = 'dangan-dio-door dangan-dio-block' + (mode?.kind === 'mappt' && mode.id === p.id ? ' is-selected' : '');
            const status = p.map && p.at ? 'matched' : p.map ? 'needs a spot on the model' : p.at ? 'needs a spot on the map' : 'click the map, then the model';
            r.innerHTML = `<span class="dangan-dio-mapnum">${i + 1}</span><span class="dangan-dio-name">Point ${i + 1}<small>${esc(status)}</small></span>`;
            r.querySelector('.dangan-dio-name').addEventListener('click', () => selectPoint(p.id));
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'dangan-dio-btn';
            del.textContent = '✕';
            del.title = 'Remove this point';
            del.addEventListener('click', () => {
                st.cfg.mapPoints = points().filter(x => x !== p);
                if (mode?.kind === 'mappt' && mode.id === p.id) setMode(null);
                save();
                syncMap();
            });
            r.appendChild(del);
            box.appendChild(r);
        });
        const n = complete().length;
        state.textContent = n >= 2 ? `${n} points matched: the Tab map's marker follows you.`
            : st.cfg.mapFit ? 'Your earlier hand placement is used until two points are matched.'
            : n === 1 ? 'One more point and the map is lined up.'
            : 'No points yet: the marker is placed from the doors, if any.';
    }

    // ── Markers ─────────────────────────────────────────────────────────
    function doorFrame(color, opacity = 1, size = DOOR_SIZE_DEFAULT) {
        const g = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthTest: false });
        const w = size[0] * st.u, h = size[1] * st.u, t = 0.08 * st.u;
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
        if (!st) return;
        if (st.hallway && activeTab === 'map') addPointLabels();
        for (const d of st.cfg.doors) {
            const g = doorFrame(selectedDoor === d.id ? CYAN : GOLD, 1, d.size);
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
                setMode(d.kind === 'elevator' ? { kind: 'place', special: 'elevator', doorId: d.id } : { kind: 'place', targetPinId: d.targetPinId, doorId: d.id });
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
                if (d) p = [d.pos[0], d.pos[1] + doorSizeOf(d)[1] * 1.15 * st.u, d.pos[2]];
            } else if (el.dataset.mappt) {
                const pt = points().find(x => x.id === el.dataset.mappt);
                if (!pt?.at) { el.style.display = 'none'; continue; }
                v.set(pt.at[0], st.floorY + 0.05 * st.u, pt.at[1]).project(camera);
                if (v.z > 1) { el.style.display = 'none'; continue; }
                el.style.display = '';
                el.style.transform = `translate(${(v.x + 1) / 2 * r.width}px, ${(1 - v.y) / 2 * r.height}px) translate(-50%, -50%)`;
                continue;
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
    // ── Assets ──────────────────────────────────────────────────────────
    // A picture of the model (every piece drawn with one material) hidden or
    // swapped for this room: st.cfg.assets (assetOverrides.js).
    let selectedAsset = null;
    const assetFile = $('.dangan-dio-asset-file');
    const assetsOf = () => (st ? (st.cfg.assets ||= {}) : {});
    const assetLabel = (key) => String(key).split(/[\\/]/).pop().replace(/^\d{4}_/, '') || key;
    function syncAssetsView() {
        if (!st) return;
        applyAssetOverrides(THREE, st.model, st.cfg.assets, { onLoad: touch });
        if (activeTab === 'assets' && selectedAsset) highlightAsset(st.model, selectedAsset, 0x7fe9ff);
        touch();
    }
    function thumb(src, size = 56) {
        const c = document.createElement('canvas');
        c.className = 'dangan-dio-asset-thumb';
        c.width = c.height = size;
        const g = c.getContext('2d');
        const draw = (img) => {
            const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
            if (!w || !h) return;
            const k = Math.min(size / w, size / h);
            g.clearRect(0, 0, size, size);
            try { g.drawImage(img, (size - w * k) / 2, (size - h * k) / 2, w * k, h * k); } catch { /* not drawable */ }
        };
        if (typeof src === 'string') { const i = new Image(); i.onload = () => draw(i); i.src = src; }
        else if (src) draw(src);
        return c;
    }
    function assetButtons(key, box) {
        const ov = assetsOf()[key];
        const mk = (label, title, fn, cls = '') => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = `dangan-dio-btn ${cls}`; b.textContent = label; b.title = title;
            b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
            box.appendChild(b);
        };
        if (ov?.hidden) mk('Show', 'Show it again', () => setAsset(key, null));
        else mk('Hide', 'Hide it in this room', () => setAsset(key, { hidden: true }), 'is-gold');
        mk('Replace image…', 'Draw it with a picture of your own (it fills the same space; a nameplate\'s picture is wide and short)', () => { assetFile.dataset.key = key; assetFile.click(); });
        if (ov) mk('Reset', 'Back as the model has it', () => setAsset(key, null));
    }
    function setAsset(key, value) {
        const a = assetsOf();
        if (value) a[key] = value; else delete a[key];
        save();
        syncAssetsView();
        syncAssetsPane();
    }
    function syncAssetsPane() {
        if (!st) return;
        const pickBox = $('.dangan-dio-asset-pick');
        const listBox = $('.dangan-dio-asset-list');
        pickBox.innerHTML = '';
        listBox.innerHTML = '';
        const all = listAssets(st.model);
        const changed = assetsOf();
        if (selectedAsset) {
            const info = all.get(selectedAsset);
            const ov = changed[selectedAsset];
            const row = document.createElement('div');
            row.className = 'dangan-dio-asset is-picked';
            row.appendChild(thumb(ov?.image || info?.image));
            const txt = document.createElement('div');
            txt.className = 'dangan-dio-asset-name';
            txt.textContent = `${assetLabel(selectedAsset)}${ov?.hidden ? ' · hidden' : ov?.image ? ' · replaced' : ''}`;
            txt.title = selectedAsset;
            row.appendChild(txt);
            const btns = document.createElement('div');
            btns.className = 'dangan-dio-row';
            assetButtons(selectedAsset, btns);
            pickBox.appendChild(row);
            pickBox.appendChild(btns);
        } else {
            pickBox.innerHTML = '<div class="dangan-dio-note">Nothing picked yet.</div>';
        }
        const keys = Object.keys(changed);
        if (!keys.length) { listBox.innerHTML = '<div class="dangan-dio-note">None.</div>'; return; }
        for (const key of keys) {
            const ov = changed[key];
            const row = document.createElement('div');
            row.className = 'dangan-dio-asset' + (key === selectedAsset ? ' is-selected' : '');
            row.appendChild(thumb(ov.image || all.get(key)?.image, 36));
            const txt = document.createElement('div');
            txt.className = 'dangan-dio-asset-name';
            txt.textContent = `${assetLabel(key)} · ${ov.hidden ? 'hidden' : 'replaced'}`;
            txt.title = all.has(key) ? key : `${key} (not in this model)`;
            row.appendChild(txt);
            const reset = document.createElement('button');
            reset.type = 'button'; reset.className = 'dangan-dio-btn'; reset.textContent = '✕'; reset.title = 'Reset';
            reset.addEventListener('click', (e) => { e.stopPropagation(); setAsset(key, null); });
            row.appendChild(reset);
            row.addEventListener('click', () => { selectedAsset = key; syncAssetsView(); syncAssetsPane(); });
            listBox.appendChild(row);
        }
    }
    function pickAsset(e) {
        const r = canvas.getBoundingClientRect();
        raycaster.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
        const hit = raycaster.intersectObject(st.model, true)
            .find(h => h.object.visible && h.object.material?.visible !== false && h.point.y <= cut.constant);
        selectedAsset = hit ? assetKey(baseMaterial(hit.object.material)) || null : null;
        if (!hit) flashHint('Nothing there. Click a part of the model.');
        syncAssetsView();
        syncAssetsPane();
    }
    assetFile.addEventListener('change', async () => {
        const file = assetFile.files?.[0];
        const key = assetFile.dataset.key;
        assetFile.value = '';
        if (!file || !key || !st) return;
        try {
            setAsset(key, { image: await imageFileToDataUrl(file) });
        } catch (err) {
            flashHint(err?.message || "Couldn't read that image.");
        }
    });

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
        if (mode?.kind === 'mappt' && e.button === 0 && !e.shiftKey) { pointModelClick(e); return; }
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
        if (!mode && (tools.pointerDown(e) || doorTools.pointerDown(e))) return;
        // Click a wall or floor patch to select it.
        if (!mode && e.button === 0 && st.blocks && activeTab !== 'assets') {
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
                } else if (mode.special === 'elevator') {
                    st.cfg.doors.push({ id: `door${Date.now().toString(36)}`, pos: d.pos, normal: d.normal, targetPinId: '', label: 'Trial elevator', kind: 'elevator', size: DOOR_SIZE_DEFAULT.slice(), sfxOpen: 'none', sfxClose: 'none', steps: false });
                } else {
                    const target = (opts.doorTargets?.(st.pin) || []).find(x => x.pin.id === mode.targetPinId)?.pin;
                    st.cfg.doors.push({ id: `door${Date.now().toString(36)}`, pos: d.pos, normal: d.normal, targetPinId: mode.targetPinId, label: target?.label || '', size: DOOR_SIZE_DEFAULT.slice() });
                }
            } else if (mode.kind === 'spawn') {
                const s = spawnFromHit(hit);
                if (!s) { flashHint('Click the floor.'); return; }
                st.cfg.spawn = s;
            }
            save();
            selectedDoor = null; doorTools.select(null);
            setMode(null);
            rebuildMarks();
            return;
        }
        drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, pan: e.button === 2 || e.shiftKey, id: e.pointerId };
        canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
        if (activeTab === 'map') mapHover(e);
        if (tools.pointerMove(e) || doorTools.pointerMove(e)) return;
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
        const click = drag && e && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4 && !drag.pan;
        // ASSETS: a click picks the picture under it.
        if (click && activeTab === 'assets' && !mode) { drag = null; pickAsset(e); return; }
        // A click on empty space (no orbiting) drops the selection.
        if (click) { if (tools.selected()) tools.select(null); else deselectDoor(); }
        drag = null;
    };
    canvas.addEventListener('pointerup', (e) => {
        if (tools.pointerUp() || doorTools.pointerUp()) return;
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
        // The SHARE dialog over the diorama handles its own keys.
        if (document.querySelector('.dangan-share-modal')) return;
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
        if (mode) { selectedDoor = null; doorTools.select(null); setMode(null); rebuildMarks(); }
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
        doorTools.update();
        renderer.render(scene, camera);
        updateLabels();
    }

    function close() {
        if (closed) return;
        closed = true;
        window.removeEventListener('resize', touch);
        tools.dispose();
        doorTools.dispose();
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
    return { close, _state: () => ({ mode, pin: st?.pin?.id, orbit, cut: cut.constant }), _pick: pick, _camera: () => camera, _tools: tools, _probe: () => st?.probe };
}
