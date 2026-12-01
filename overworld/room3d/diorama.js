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
//   - Start point: click the floor; you'll face the way the camera looks
//   - Ceiling: cap on/off and colour (black like the game, or the model's own)
// Drag to orbit, right-drag (or Shift-drag) to pan, wheel to zoom. Everything
// saves to the same per-pin config the hallway uses (room3dConfig.js).

import { loadThree } from '../../vfx/threeLoader.js';
import { resolveModelUrlAsync, loadModel } from '../../vfx/three/modelUtils.js';
import { getModel, idFromRef } from './modelStore.js';
import { estimateUnitsPerMeter } from './modelMeta.js';
import { createProbe } from './walkGrid.js';
import { room3dStore, roomCfg } from './room3dConfig.js';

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
        <aside class="dangan-dio-side">
            <div class="dangan-dio-title">3D DIORAMA <span>${esc(opts.floorLabel || '')}</span></div>
            <label class="dangan-dio-field"><span>Model</span><select class="dangan-dio-model"></select></label>
            <div class="dangan-dio-kind"></div>
            <div class="dangan-dio-section dangan-dio-doors-sec">
                <div class="dangan-dio-head">DOORS</div>
                <div class="dangan-dio-doors"></div>
            </div>
            <div class="dangan-dio-section dangan-dio-start-sec">
                <div class="dangan-dio-head">START POINT</div>
                <div class="dangan-dio-row">
                    <button type="button" class="dangan-dio-btn" data-a="spawn">Set start point</button>
                    <button type="button" class="dangan-dio-btn" data-a="spawn-rot" title="Turn the start point 45°">⟳</button>
                    <button type="button" class="dangan-dio-btn" data-a="spawn-clear" title="Forget the start point">✕</button>
                </div>
                <div class="dangan-dio-note">Where you appear when you arrive from the map.</div>
            </div>
            <div class="dangan-dio-section">
                <div class="dangan-dio-head">CEILING</div>
                <label class="dangan-dio-check"><input type="checkbox" class="dangan-dio-cap"> Cap the ceiling (covers holes in the rip)</label>
                <div class="dangan-dio-row dangan-dio-caprow">
                    <label><input type="radio" name="dangan-dio-capc" value="#050505"> Black</label>
                    <label><input type="radio" name="dangan-dio-capc" value="auto"> Model's own</label>
                    <label><input type="radio" name="dangan-dio-capc" value="custom"> <input type="color" class="dangan-dio-capcolor" value="#202024"></label>
                </div>
                <label class="dangan-dio-field"><span>Cutaway (view only)</span><input type="range" class="dangan-dio-cut" min="0.3" max="1" step="0.01" value="0.55"></label>
            </div>
            <div class="dangan-dio-foot"><button type="button" class="dangan-dio-btn is-primary" data-a="close">Done</button></div>
        </aside>
        <div class="dangan-dio-stage">
            <canvas></canvas>
            <div class="dangan-dio-labels"></div>
            <div class="dangan-dio-hint"></div>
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

    const store = () => room3dStore(opts.getSettingsRoot());
    let st = null;    // { pin, cfg, model, box, u, floorY, probe, hallway }
    let mode = null;  // { kind: 'place', targetPinId, doorId? } | { kind: 'spawn' }
    let ghost = null;
    let orbit = { theta: 0.6, phi: 0.95, r: 30, target: new THREE.Vector3() };
    let drag = null;
    let raf = 0;
    let closed = false;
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
        st = { pin, cfg, model, box, size, u, floorY, probe: createProbe(THREE, model), hallway: !!meta.hallway || !!cfg.doors.length };
        const c = box.getCenter(new THREE.Vector3());
        orbit = { theta: 0.6, phi: 0.95, r: Math.max(size.x, size.z) * 0.9, target: new THREE.Vector3(c.x, floorY, c.z) };
        applyCut();
        syncSide();
        rebuildMarks();
        hint.textContent = 'Drag to orbit · right-drag to pan · wheel to zoom';
        frame();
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
        $('.dangan-dio-doors-sec').hidden = !st.hallway;
        $('.dangan-dio-start-sec').hidden = !st.hallway;
        // Ceiling
        const c = cfg.ceiling || { cap: true, color: '#050505' };
        $('.dangan-dio-cap').checked = c.cap !== false;
        const kind = c.color === 'auto' ? 'auto' : c.color === '#050505' ? '#050505' : 'custom';
        root.querySelector(`input[name="dangan-dio-capc"][value="${kind}"]`).checked = true;
        if (kind === 'custom') $('.dangan-dio-capcolor').value = c.color;
        $('.dangan-dio-caprow').classList.toggle('is-off', c.cap === false);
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
    });

    function setMode(m) {
        mode = m;
        if (ghost) { marks.remove(ghost); ghost = null; }
        if (m?.kind === 'place') {
            ghost = doorFrame(PINK, 0.9);
            ghost.visible = false;
            marks.add(ghost);
            const t = (opts.doorTargets?.(st.pin) || []).find(x => x.pin.id === m.targetPinId);
            hint.textContent = `Click a wall for the door to ${t?.pin.label || 'the room'} · Esc to cancel`;
        } else if (m?.kind === 'spawn') {
            ghost = startArrow(PINK);
            ghost.visible = false;
            marks.add(ghost);
            hint.textContent = 'Click the floor where you start · you face the way the camera looks · Esc to cancel';
        } else if (st) {
            hint.textContent = 'Drag to orbit · right-drag to pan · wheel to zoom';
        }
        stage.classList.toggle('is-placing', !!m);
        if (st) syncSide();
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
        const hits = raycaster.intersectObject(st.model, true);
        for (const h of hits) {
            if (!h.object.visible || h.point.y > cut.constant) continue;   // cut away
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
        if (!hit || Math.abs(hit.normal.y) > 0.5) return null;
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
        if (mode && e.button === 0 && !e.shiftKey) {
            const hit = pick(e);
            if (mode.kind === 'place') {
                const d = doorFromHit(hit);
                if (!d) { flashHint('That is not a wall. Click the side of a wall.'); return; }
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
        drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey, id: e.pointerId };
        canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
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
    const endDrag = () => { drag = null; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        orbit.r = Math.max(1, Math.min(5000, orbit.r * Math.exp(e.deltaY * 0.0012)));
    }, { passive: false });
    function onKey(e) {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        if (mode) { selectedDoor = null; setMode(null); rebuildMarks(); } else close();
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
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
        }
        if (!st) return;
        const { theta, phi, r: rad, target } = orbit;
        camera.position.set(target.x + rad * Math.sin(phi) * Math.sin(theta), target.y + rad * Math.cos(phi), target.z + rad * Math.sin(phi) * Math.cos(theta));
        camera.lookAt(target);
        camera.near = Math.max(0.01, rad / 500);
        camera.far = rad * 20 + st.size.length() * 4;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
        updateLabels();
    }

    function close() {
        if (closed) return;
        closed = true;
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
    return { close, _state: () => ({ mode, pin: st?.pin?.id, orbit, cut: cut.constant }), _pick: pick, _camera: () => camera };
}
