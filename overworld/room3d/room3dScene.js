// overworld/room3d/room3dScene.js
//
// The 3D layer behind the overworld sprites. One persistent element
// (#dangan-room3d, z-index just under #dangan-overworld) holds a WebGL canvas;
// the overworld root is rebuilt on every render, this layer is not.
//
//   room     the camera stands at one spot (saved per room, or a default near
//            the middle) and the player drags to look around
//   hallway  the player walks with WASD/arrows (Shift runs) and drags to look;
//            doors the user placed are labels in the scene, clickable when
//            close, that enter their room through the normal arrival fade
//
// Characters are flat sprites standing on the floor and turned to face the
// camera. The overworld's own .dangan-ow-sprite elements stay in the DOM as
// invisible proxies laid over them every frame, so clicking, hovering and
// the edit overlay keep working unchanged.
//
// Rendering is on demand (pointer drag, a held key, a model or sprite
// arriving), like the courtroom, so an idle room costs nothing.

import { loadThree } from '../../vfx/threeLoader.js';
import { resolveModelUrlAsync, loadModel, loadTexture, makeSpritePlane } from '../../vfx/three/modelUtils.js';
import { getModel, idFromRef, getWalkGrid, putWalkGrid, listModels } from './modelStore.js';
import { estimateUnitsPerMeter, sharedUnitsPerMeter } from './modelMeta.js';
import { buildWalkGrid, findFloorAt, moveWithCollision, createProbe, placeGroups, nearestCell, bestViewpoint } from './walkGrid.js';
import { room3dStore, roomCfg } from './room3dConfig.js';

const LAYER_ID = 'dangan-room3d';
const UI_ID = 'dangan-room3d-ui';
const FOV = 60;
const EYE_M = 1.5;
const WALK_MPS = 1.7;
const RUN_MPS = 3.6;
const LOOK_SPEED = 0.0045;
const PITCH_LIMIT = 35 * Math.PI / 180;
const DOOR_REACH_M = 3.5;
const MEMBER_GAP_M = 0.7;
// Sprite images include some space above the head.
const SPRITE_HEADROOM = 1.06;

const isTyping = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

// deps:
//   extensionFolderPath
//   getSettingsRoot() -> extension_settings[ext]
//   saveSettings()
//   getPinById(id), getFloorPins(hubPin) -> room pins a hallway's doors may lead to
//   onEnterDoor(pin)            enter a room from a hallway door
//   onExitToHallway(fromPin)    leave a room for its floor's hallway (or null if none)
//   canExitToHallway(pin)       -> bool
//   toast(type, msg)
export function createRoom3d(deps) {
    let THREE = null;
    let renderer = null;
    let scene = null;
    let camera = null;
    let layer = null;
    let ui = null;
    let planeGeo = null;
    let castGroup = null;
    let probe = null;

    let current = null;        // { pin, ref, model, u, hallway, grid, box, cfg }
    let showToken = 0;
    let rafId = 0;
    let lastNow = 0;
    let disposed = true;
    let yaw = 0;
    let pitch = 0;
    const player = { pos: null };       // hallway feet position (Vector3)
    const hallwayMemory = new Map();    // hub pin id -> { pos: [x,y,z], yaw }
    let pendingSpawnFrom = null;        // room pin id we exited from
    const keys = new Set();
    let looking = null;                 // { x, y } while dragging to look
    let dragging = null;                // edit-mode group drag
    let editing = false;                // the 3D toolbar's edit state
    let placingDoor = null;             // target pin id while placing a door

    // actors: key -> { key, gid, url, heightCm, customScale, mesh, aspect }
    const actors = new Map();
    let groupSpots = new Map();         // gid -> [x, y, z]
    let lastActorSig = '';
    const viewListeners = new Set();     // examine mode, while open

    // ── Layer / renderer lifecycle ───────────────────────────────────────
    function ensureLayer() {
        if (!disposed && layer?.isConnected) return;
        layer = document.createElement('div');
        layer.id = LAYER_ID;
        const canvas = document.createElement('canvas');
        layer.appendChild(canvas);
        // Under #dangan-overworld, which is appended to body later; insert
        // first so stacking ties fall our way too.
        document.body.insertBefore(layer, document.body.firstChild);
        ui = document.createElement('div');
        ui.id = UI_ID;
        document.body.appendChild(ui);

        renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0x000000);
        camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.02, 2000);
        camera.rotation.order = 'YXZ';
        castGroup = new THREE.Group();
        scene.add(castGroup);
        planeGeo = makeSpritePlane(THREE);
        disposed = false;

        layer.addEventListener('pointerdown', onPointerDown);
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('keyup', onKeyUp, true);
        window.addEventListener('blur', onBlur);
        window.addEventListener('resize', onResize);
        document.addEventListener('visibilitychange', wake);
        onResize();
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        cancelAnimationFrame(rafId);
        rafId = 0;
        layer?.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('keyup', onKeyUp, true);
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('resize', onResize);
        document.removeEventListener('visibilitychange', wake);
        for (const a of actors.values()) a.mesh?.material?.dispose();
        actors.clear();
        lastActorSig = '';
        planeGeo?.dispose();
        renderer?.dispose();
        renderer?.forceContextLoss?.();
        layer?.remove();
        ui?.remove();
        layer = ui = renderer = scene = camera = castGroup = planeGeo = null;
        current = null;
        probe = null;
        keys.clear();
    }

    function onResize() {
        if (!renderer) return;
        const w = window.innerWidth, h = window.innerHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
        wake();
    }

    // ── Showing a room ───────────────────────────────────────────────────
    function store() {
        return room3dStore(deps.getSettingsRoot());
    }

    async function modelInfo(ref) {
        const id = idFromRef(ref);
        if (!id) return { id: null, hallway: false, unitsPerMeter: null, floorY: null };
        const rec = await getModel(id).catch(() => null);
        const m = rec?.meta || {};
        return { id, hallway: !!m.hallway, unitsPerMeter: m.unitsPerMeter || null, floorY: Number.isFinite(m.floorY) ? m.floorY : null };
    }

    // One world scale for every room: the user's setting, else the median of
    // the imported models' estimates (rips of one game share units).
    async function worldUnitsPerMeter(fallback) {
        const set = Number(store().worldScale);
        if (set > 0) return set;
        const all = await listModels().catch(() => []);
        return sharedUnitsPerMeter(all.map(m => m.meta?.unitsPerMeter)) || fallback;
    }

    const memGrids = new Map();
    async function walkGridFor(id, ref, model, u, box, floorY) {
        const cacheKey = id || ref;
        if (memGrids.has(cacheKey)) return memGrids.get(cacheKey);
        let grid = id ? await getWalkGrid(id) : null;
        if (!grid?.cells?.length) {
            const cx = (box.min.x + box.max.x) / 2;
            const cz = (box.min.z + box.max.z) / 2;
            const sx = box.max.x - box.min.x, sz = box.max.z - box.min.z;
            // The middle can be inside a pillar or under a table, so flood
            // from a few points and keep the biggest connected floor.
            grid = { cell: u, cells: [], standable: [] };
            for (const [fx, fz] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3], [0.3, 0.3], [-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3]]) {
                // The importer measured the floor height; start just above it
                // (buildWalkGrid settles onto the floor), else search down.
                const x = cx + fx * sx, z = cz + fz * sz;
                const start = Number.isFinite(floorY)
                    ? new THREE.Vector3(x, floorY, z)
                    : findFloorAt(THREE, model, x, z, box, u);
                if (!start) continue;
                // Already covered by a grid we built: same region.
                const near = grid.cells.length ? nearestCell(grid, start.x, start.z) : null;
                if (near && Math.hypot(near[0] - start.x, near[2] - start.z) < grid.cell) continue;
                const g = await buildWalkGrid(THREE, model, { start, box, u });
                if (g.cells.length > grid.cells.length) grid = g;
                // Big enough to be the room's main floor: stop looking.
                if (grid.cells.length * grid.cell * grid.cell > 0.35 * sx * sz) break;
            }
            if (id && grid.cells.length) putWalkGrid(id, grid);
        }
        memGrids.set(cacheKey, grid);
        return grid;
    }

    // Load and show the model for `pin`. Resolves true when the 3D view is up,
    // false if it isn't (no model, WebGL or load failure; 2D stays).
    async function show(pin) {
        const ref = String(pin?.model || '').trim();
        if (!pin || !ref) { hide(); return false; }
        if (current?.pin?.id === pin.id && current.ref === ref && !disposed) return true;
        const token = ++showToken;
        try {
            ({ THREE } = await loadThree());
            const url = await resolveModelUrlAsync(ref, deps.extensionFolderPath);
            const [model, info] = await Promise.all([loadModel(url), modelInfo(ref)]);
            if (token !== showToken) return false;
            ensureLayer();
            const cfg = roomCfg(store(), pin.id);
            const box = model.userData.box.clone();
            const size = box.getSize(new THREE.Vector3());
            const u = (await worldUnitsPerMeter(info.unitsPerMeter || estimateUnitsPerMeter(size))) * cfg.scale;
            const grid = await walkGridFor(info.id, ref, model, u, box, info.floorY);
            if (token !== showToken) return false;

            if (current?.model && current.model !== model) scene.remove(current.model);
            scene.add(model);
            current = { pin, ref, model, u, hallway: info.hallway, grid, box, cfg };
            probe = createProbe(THREE, model);
            camera.near = Math.max(0.01, 0.05 * u);
            camera.far = Math.max(200, size.length() * 4);
            camera.updateProjectionMatrix();
            placeCamera();
            lastActorSig = '';
            renderUi();
            layer.classList.add('is-ready');
            wake();
            return true;
        } catch (err) {
            if (token === showToken) {
                console.warn('[3D rooms] could not show', pin?.label, err);
                deps.toast?.('warning', `3D model for ${pin?.label || 'this room'} didn't load, so it's shown in 2D. ${err?.message || ''}`);
                hide();
            }
            return false;
        }
    }

    function hide() {
        ++showToken;
        rememberHallway();
        dispose();
    }

    function isActive() {
        return !disposed && !!current;
    }

    function rememberHallway() {
        if (current?.hallway && player.pos) {
            hallwayMemory.set(current.pin.id, { pos: player.pos.toArray(), yaw });
        }
    }

    // Where the camera starts in this room.
    function placeCamera() {
        const { cfg, grid, box, u, hallway, pin } = current;
        const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
        if (hallway) {
            let pos = null;
            let face = null;
            if (pendingSpawnFrom) {
                const door = cfg.doors.find(d => d.targetPinId === pendingSpawnFrom);
                if (door) {
                    // A step out from the door, facing away from it.
                    const nx = door.normal[0] || 0, nz = door.normal[1] || 0;
                    pos = [door.pos[0] + nx * 1.0 * u, door.pos[1], door.pos[2] + nz * 1.0 * u];
                    face = Math.atan2(-nx, -nz);
                }
            }
            pendingSpawnFrom = null;
            const mem = hallwayMemory.get(pin.id);
            if (!pos && mem) { pos = mem.pos; face = mem.yaw; }
            if (!pos && cfg.spawn) { pos = cfg.spawn.pos; face = cfg.spawn.yaw; }
            if (!pos) {
                const vp = defaultView();
                pos = vp ? vp.pos : (nearestCell(grid, cx, cz) || [cx, box.min.y, cz]);
                face = vp ? vp.yaw : 0;
            }
            // Snap onto the floor near that point.
            const c = nearestCell(grid, pos[0], pos[2]);
            player.pos = new THREE.Vector3(pos[0], c && Math.hypot(c[0] - pos[0], c[2] - pos[2]) < 1.5 * u ? c[1] : pos[1], pos[2]);
            yaw = face ?? 0;
            pitch = 0;
        } else if (cfg.camera) {
            camera.position.fromArray(cfg.camera.pos);
            yaw = cfg.camera.yaw;
            pitch = cfg.camera.pitch;
        } else {
            // Like the game's room views: a fixed spot looking across the
            // room, here the spot with the longest clear view.
            const vp = defaultView();
            const c = vp ? vp.pos : (nearestCell(grid, cx, cz) || [cx, box.min.y, cz]);
            camera.position.set(c[0], c[1] + EYE_M * u, c[2]);
            yaw = vp ? vp.yaw : 0;
            pitch = -0.12;
        }
        applyCamera();
    }

    function defaultView() {
        if (!current.defaultView) {
            current.defaultView = bestViewpoint(THREE, probe, current.grid, current.u, { eyeM: EYE_M }) || false;
        }
        return current.defaultView || null;
    }

    function applyCamera() {
        if (current?.hallway && player.pos) {
            camera.position.set(player.pos.x, player.pos.y + EYE_M * current.u, player.pos.z);
        }
        camera.rotation.set(pitch, yaw, 0);
    }

    // ── Actors ───────────────────────────────────────────────────────────
    // list: [{ key, gid, name, url, heightCm, customScale, pos3d: [x, z] | null }]
    function setActors(list) {
        if (!isActive()) return;
        const sig = JSON.stringify(list.map(a => [a.key, a.gid, a.url, a.heightCm, a.customScale, a.pos3d]));
        if (sig === lastActorSig) { wake(); return; }
        lastActorSig = sig;
        const keep = new Set(list.map(a => a.key));
        for (const [k, a] of actors) {
            if (!keep.has(k)) { castGroup.remove(a.mesh); a.mesh.material.dispose(); actors.delete(k); }
        }
        for (const a of list) {
            let act = actors.get(a.key);
            if (!act) {
                const mat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.5, depthWrite: true, side: THREE.DoubleSide });
                const mesh = new THREE.Mesh(planeGeo, mat);
                mesh.visible = false;
                castGroup.add(mesh);
                act = { key: a.key, mesh, aspect: 0.5 };
                actors.set(a.key, act);
            }
            Object.assign(act, { gid: a.gid, heightCm: a.heightCm, customScale: a.customScale || 1, pos3d: a.pos3d || null });
            if (act.url !== a.url) {
                act.url = a.url;
                const want = a.url;
                loadTexture(THREE, renderer, want).then((tex) => {
                    if (disposed || act.url !== want) return;
                    act.mesh.material.map = tex;
                    act.mesh.material.needsUpdate = true;
                    const img = tex.image;
                    if (img?.width && img?.height) act.aspect = img.width / img.height;
                    act.mesh.visible = true;
                    layoutActors();
                    wake();
                }).catch(() => {});
            }
        }
        // Group spots: a saved pos3d wins, else a stable spot for this room.
        const groups = new Map();
        for (const a of actors.values()) {
            if (!groups.has(a.gid)) groups.set(a.gid, { gid: a.gid, size: 0, fixed: null });
            const g = groups.get(a.gid);
            g.size++;
            if (a.pos3d && !g.fixed) g.fixed = a.pos3d;
        }
        const view = current.hallway ? null : { pos: camera.position.toArray(), yaw, fovDeg: FOV };
        groupSpots = placeGroups(current.grid, [...groups.values()], { seed: current.pin.id, view, u: current.u });
        layoutActors();
        wake();
    }

    function actorHeight(a) {
        const cm = Number(a.heightCm) > 0 ? Number(a.heightCm) : 165;
        return (cm / 100) * SPRITE_HEADROOM * current.u * store().charScale * (a.customScale || 1);
    }

    function layoutActors() {
        if (!current) return;
        const byGroup = new Map();
        for (const a of actors.values()) {
            if (!byGroup.has(a.gid)) byGroup.set(a.gid, []);
            byGroup.get(a.gid).push(a);
        }
        for (const [gid, members] of byGroup) {
            const spot = groupSpots.get(gid);
            if (!spot) { members.forEach(m => { m.mesh.visible = false; }); continue; }
            // Members stand side by side across the line of sight.
            const toCam = Math.atan2(camera.position.x - spot[0], camera.position.z - spot[2]);
            const rx = Math.cos(toCam), rz = -Math.sin(toCam);
            members.forEach((m, i) => {
                const off = (i - (members.length - 1) / 2) * MEMBER_GAP_M * current.u;
                const x = spot[0] + rx * off, z = spot[2] + rz * off;
                const c = nearestCell(current.grid, x, z);
                const y = c && Math.hypot(c[0] - x, c[2] - z) < current.grid.cell * 1.5 ? c[1] : spot[1];
                const h = actorHeight(m);
                m.mesh.position.set(x, y, z);
                m.mesh.scale.set(h * (m.aspect || 0.5), h, 1);
                if (m.mesh.material.map) m.mesh.visible = true;
            });
        }
    }

    function faceCamera() {
        for (const a of actors.values()) {
            a.mesh.rotation.set(0, Math.atan2(camera.position.x - a.mesh.position.x, camera.position.z - a.mesh.position.z), 0);
        }
    }

    // Screen rect of each sprite -> CSS vars on its DOM proxy.
    const tmpV = () => new THREE.Vector3();
    function updateProxies() {
        const root = document.getElementById('dangan-overworld');
        if (!root || !root.classList.contains('is-3d')) return;
        const w = window.innerWidth, h = window.innerHeight;
        const groupsSeen = new Map();
        for (const a of actors.values()) {
            const el = root.querySelector(`.dangan-ow-sprite[data-key="${CSS.escape(a.key)}"]`);
            if (!el) continue;
            const groupEl = el.closest('.dangan-ow-group');
            let rect = null;
            if (a.mesh.visible) {
                a.mesh.updateMatrixWorld();
                let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, behind = false;
                for (const [px, py] of [[-0.5, 0], [0.5, 0], [-0.5, 1], [0.5, 1]]) {
                    const v = tmpV().set(px, py, 0).applyMatrix4(a.mesh.matrixWorld);
                    const view = v.clone().applyMatrix4(camera.matrixWorldInverse);
                    if (view.z > -camera.near) { behind = true; break; }
                    v.project(camera);
                    const sx = (v.x + 1) / 2 * w, sy = (1 - v.y) / 2 * h;
                    minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
                    minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
                }
                if (!behind && maxX > 0 && minX < w && maxY > 0 && minY < h) rect = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
            }
            if (rect) {
                el.style.setProperty('--r3d-x', `${rect.x}px`);
                el.style.setProperty('--r3d-y', `${rect.y}px`);
                el.style.setProperty('--r3d-w', `${rect.w}px`);
                el.style.setProperty('--r3d-h', `${rect.h}px`);
            }
            if (groupEl) groupsSeen.set(groupEl, (groupsSeen.get(groupEl) || false) || !!rect);
            el.style.visibility = rect ? '' : 'hidden';
        }
        for (const [g, any] of groupsSeen) g.classList.toggle('is-offscreen', !any);
        updateDoorLabels();
    }

    // ── Render loop ──────────────────────────────────────────────────────
    function render() {
        if (disposed || !current) return;
        applyCamera();
        faceCamera();
        renderer.render(scene, camera);
        updateProxies();
        for (const cb of viewListeners) { try { cb(); } catch { /* ignore */ } }
    }

    function animating() {
        return !!looking || !!dragging || (current?.hallway && keys.size > 0);
    }

    function tick(now) {
        rafId = 0;
        if (disposed) return;
        const dt = Math.min(100, lastNow ? now - lastNow : 16) / 1000;
        lastNow = now;
        if (current?.hallway && keys.size) stepWalk(dt);
        render();
        if (animating()) rafId = requestAnimationFrame(tick);
        else lastNow = 0;
    }

    function wake() {
        if (disposed || rafId) return;
        rafId = requestAnimationFrame(tick);
    }

    // ── Input ────────────────────────────────────────────────────────────
    function onPointerDown(e) {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        // Typing in chat must never walk; clicking the room takes focus back.
        if (isTyping(document.activeElement)) document.activeElement.blur();
        if (placingDoor && current?.hallway) { placeDoorAt(e); return; }
        looking = { x: e.clientX, y: e.clientY };
        layer.classList.add('is-looking');
        wake();
    }

    function onPointerMove(e) {
        if (dragging) { dragMove(e); return; }
        if (!looking) return;
        yaw -= (e.clientX - looking.x) * LOOK_SPEED;
        pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch - (e.clientY - looking.y) * LOOK_SPEED));
        looking = { x: e.clientX, y: e.clientY };
        wake();
    }

    function onPointerUp() {
        if (dragging) { dragEnd(); return; }
        if (!looking) return;
        looking = null;
        layer?.classList.remove('is-looking');
        // Rooms re-place unpinned groups in front of the new view? No: they
        // stay put, as people in a room don't move because you turned.
        rememberHallway();
    }

    const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift']);
    function onKeyDown(e) {
        if (!current?.hallway || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
        const k = e.key.toLowerCase();
        if (!MOVE_KEYS.has(k)) return;
        // Don't steal keys from an open dialog or the Monopad.
        if (document.querySelector('.popup:not([hidden]), dialog[open]')) return;
        keys.add(k);
        if (k !== 'shift') e.preventDefault();
        wake();
    }
    function onKeyUp(e) {
        keys.delete(e.key.toLowerCase());
        if (!keys.size) rememberHallway();
    }
    function onBlur() { keys.clear(); looking = null; }

    function stepWalk(dt) {
        let f = 0, s = 0;
        if (keys.has('w') || keys.has('arrowup')) f += 1;
        if (keys.has('s') || keys.has('arrowdown')) f -= 1;
        if (keys.has('d') || keys.has('arrowright')) s += 1;
        if (keys.has('a') || keys.has('arrowleft')) s -= 1;
        if (!f && !s) return;
        const len = Math.hypot(f, s);
        const speed = (keys.has('shift') ? RUN_MPS : WALK_MPS) * current.u * dt / len;
        // yaw 0 looks down -Z
        const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        const rx = Math.cos(yaw), rz = -Math.sin(yaw);
        moveWithCollision(THREE, probe, player.pos, (fx * f + rx * s) * speed, (fz * f + rz * s) * speed, current.u);
    }

    // ── Edit-mode group drag (Edit Positions) ────────────────────────────
    const ray = () => new THREE.Raycaster();
    function floorPointAt(clientX, clientY) {
        const ndc = new THREE.Vector2(clientX / window.innerWidth * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
        const r = ray();
        r.setFromCamera(ndc, camera);
        const hits = r.intersectObject(current.model, true);
        for (const h of hits) {
            if (!h.face) continue;
            const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
            if (n.y > 0.6 || n.y < -0.6) return h.point;
        }
        return null;
    }

    // Start dragging the group containing actor `key`; onDone([x, z]) saves.
    function beginGroupDrag(key, e, onDone) {
        const a = actors.get(key);
        if (!a || !isActive()) return false;
        e.preventDefault();
        e.stopPropagation();
        dragging = { gid: a.gid, onDone, moved: false };
        wake();
        return true;
    }

    function dragMove(e) {
        const p = floorPointAt(e.clientX, e.clientY);
        if (!p) return;
        const c = nearestCell(current.grid, p.x, p.z);
        groupSpots.set(dragging.gid, [p.x, c ? c[1] : p.y, p.z]);
        dragging.moved = true;
        layoutActors();
        wake();
    }

    function dragEnd() {
        const d = dragging;
        dragging = null;
        if (d.moved) {
            const spot = groupSpots.get(d.gid);
            if (spot) d.onDone?.([spot[0], spot[2]]);
        }
        wake();
    }

    // ── Toolbar, doors, exit ─────────────────────────────────────────────
    function btn(label, title, onClick, cls = '') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `dangan-ow-room-btn dangan-r3d-btn ${cls}`;
        b.title = title || '';
        const span = document.createElement('span');
        span.className = 'dangan-ow-room-btn-label';
        span.textContent = label;
        b.appendChild(span);
        b.addEventListener('click', (e) => { e.stopPropagation(); onClick(e); });
        return b;
    }

    function renderUi() {
        if (!ui) return;
        ui.innerHTML = '';
        if (!current) return;
        const bar = document.createElement('div');
        bar.className = 'dangan-r3d-toolbar';
        const { pin, hallway, cfg } = current;
        if (!hallway && deps.canExitToHallway?.(pin)) {
            bar.appendChild(btn('Exit to hallway', 'Go back out to this floor\'s hallway', () => {
                pendingSpawnFrom = pin.id;
                deps.onExitToHallway?.(pin);
            }));
        }
        bar.appendChild(btn(editing ? 'Done' : '3D', editing ? 'Stop editing the 3D view' : 'Edit this room\'s 3D view', () => {
            editing = !editing; placingDoor = null; renderUi(); wake();
        }, editing ? 'is-on' : ''));
        if (editing) {
            if (hallway) {
                bar.appendChild(btn('Start here', 'Players arriving from the map start here, facing this way', () => {
                    cfg.spawn = { pos: player.pos.toArray(), yaw };
                    deps.saveSettings?.();
                    deps.toast?.('success', 'Hallway start point saved.');
                }));
                const sel = document.createElement('select');
                sel.className = 'settings-select dangan-r3d-door-target';
                sel.innerHTML = `<option value="">Add a door to…</option>` + (deps.getFloorPins?.(pin) || [])
                    .map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(p.label)}</option>`).join('');
                sel.value = placingDoor || '';
                sel.addEventListener('change', () => {
                    placingDoor = sel.value || null;
                    renderUi();
                });
                bar.appendChild(sel);
            } else {
                bar.appendChild(btn('Save view', 'Always start this room from this spot and angle', () => {
                    cfg.camera = { pos: camera.position.toArray(), yaw, pitch };
                    deps.saveSettings?.();
                    deps.toast?.('success', 'Room view saved.');
                }));
                bar.appendChild(btn('Reset view', 'Forget the saved view', () => {
                    cfg.camera = null;
                    deps.saveSettings?.();
                    placeCamera();
                    lastActorSig = '';
                    wake();
                }));
            }
        }
        ui.appendChild(bar);

        if (hallway) {
            for (const door of cfg.doors) {
                const target = deps.getPinById?.(door.targetPinId);
                const el = document.createElement('button');
                el.type = 'button';
                el.className = 'dangan-r3d-door' + (editing ? ' is-editing' : '');
                el.dataset.doorId = door.id;
                el.textContent = editing ? `✕ ${door.label || target?.label || '?'}` : (door.label || target?.label || 'Door');
                el.title = editing ? 'Remove this door' : `Enter ${target?.label || 'room'}`;
                el.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (editing) {
                        cfg.doors = cfg.doors.filter(d => d.id !== door.id);
                        deps.saveSettings?.();
                        renderUi();
                        wake();
                        return;
                    }
                    if (!el.classList.contains('is-far') && target) deps.onEnterDoor?.(target);
                });
                ui.appendChild(el);
            }
            const hint = document.createElement('div');
            hint.className = 'dangan-r3d-hint';
            hint.textContent = placingDoor ? 'Click a wall to place the door.' : 'WASD / arrows to walk · Shift to run · drag to look';
            ui.appendChild(hint);
        }
        updateDoorLabels();
    }

    function placeDoorAt(e) {
        const ndc = new THREE.Vector2(e.clientX / window.innerWidth * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
        const r = ray();
        r.setFromCamera(ndc, camera);
        const hit = r.intersectObject(current.model, true)[0];
        if (!hit) return;
        // The door's normal is the wall's, turned to face the player (into
        // the hallway), so leaving the room puts you a step out from it.
        const fn = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3();
        const n = new THREE.Vector2(fn.x, fn.z);
        const toCam = new THREE.Vector2(camera.position.x - hit.point.x, camera.position.z - hit.point.z);
        if (n.lengthSq() < 1e-4) n.copy(toCam);
        if (n.dot(toCam) < 0) n.negate();
        n.normalize();
        const c = nearestCell(current.grid, hit.point.x, hit.point.z);
        const target = deps.getPinById?.(placingDoor);
        current.cfg.doors.push({
            id: `door${Date.now().toString(36)}`,
            pos: [hit.point.x, c ? c[1] : player.pos.y, hit.point.z],
            normal: [n.x, n.y],
            targetPinId: placingDoor,
            label: target?.label || '',
        });
        deps.saveSettings?.();
        placingDoor = null;
        renderUi();
        wake();
    }

    function updateDoorLabels() {
        if (!ui || !current?.hallway) return;
        const w = window.innerWidth, h = window.innerHeight;
        for (const door of current.cfg.doors) {
            const el = ui.querySelector(`.dangan-r3d-door[data-door-id="${CSS.escape(door.id)}"]`);
            if (!el) continue;
            const p = new THREE.Vector3(door.pos[0], door.pos[1] + 2.0 * current.u, door.pos[2]);
            const view = p.clone().applyMatrix4(camera.matrixWorldInverse);
            if (view.z > -camera.near) { el.style.display = 'none'; continue; }
            p.project(camera);
            const sx = (p.x + 1) / 2 * w, sy = (1 - p.y) / 2 * h;
            if (sx < -50 || sx > w + 50 || sy < -50 || sy > h + 50) { el.style.display = 'none'; continue; }
            el.style.display = '';
            el.style.left = `${sx}px`;
            el.style.top = `${sy}px`;
            const dist = Math.hypot(player.pos.x - door.pos[0], player.pos.z - door.pos[2]);
            el.classList.toggle('is-far', !editing && dist > DOOR_REACH_M * current.u);
        }
    }

    // ── Examine mode in 3D ───────────────────────────────────────────────
    // Spots are pinned to points in the room (room cfg `examine`), so they
    // stay on their objects as the camera turns. A spot without a 3D point
    // gets one the first time it's shown: whatever is under its 2D position.
    function surfaceAt(xPct, yPct) {
        const ndc = new THREE.Vector2(xPct / 100 * 2 - 1, -(yPct / 100) * 2 + 1);
        const r = ray();
        r.setFromCamera(ndc, camera);
        const hit = r.intersectObject(current.model, true)[0];
        return hit ? hit.point.toArray() : null;
    }

    function toScreenPct(p) {
        const v = new THREE.Vector3().fromArray(p);
        if (v.clone().applyMatrix4(camera.matrixWorldInverse).z > -camera.near) return null;
        v.project(camera);
        const x = (v.x + 1) / 2 * 100, y = (1 - v.y) / 2 * 100;
        return x < -2 || x > 102 || y < -2 || y > 102 ? null : { x, y };
    }

    function examineView() {
        if (!isActive()) return null;
        const cfg = current.cfg;
        const keyOf = (spot) => String(spot?.label || '').toLowerCase();
        return {
            project(spot) {
                const k = keyOf(spot);
                if (!cfg.examine[k]) {
                    const p = surfaceAt(Number(spot.x) || 50, Number(spot.y) || 50);
                    if (!p) return null;
                    cfg.examine[k] = p;
                    deps.saveSettings?.();
                }
                return toScreenPct(cfg.examine[k]);
            },
            place(spot, x, y) {
                const p = surfaceAt(x, y);
                if (!p) return;
                cfg.examine[keyOf(spot)] = p;
                deps.saveSettings?.();
            },
            look(dx, dy) {
                yaw -= dx * LOOK_SPEED;
                pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch - dy * LOOK_SPEED));
                wake();
            },
            onChange(cb) {
                viewListeners.add(cb);
                return () => viewListeners.delete(cb);
            },
        };
    }

    return {
        show,
        hide,
        examineView,
        isActive,
        isHallway: () => !!current?.hallway,
        activePinId: () => current?.pin?.id || null,
        setActors,
        beginGroupDrag,
        refreshUi: () => { renderUi(); wake(); },
        wake,
        // Test/debug hooks.
        _debug: () => ({
            pin: current?.pin?.id, hallway: current?.hallway, u: current?.u,
            cells: current?.grid?.cells?.length, player: player.pos?.toArray(), yaw, pitch,
            camera: camera?.position?.toArray(), actors: [...actors.values()].map(a => ({ key: a.key, gid: a.gid, pos: a.mesh.position.toArray(), visible: a.mesh.visible })),
        }),
        _setLook: (y, p) => { yaw = y; pitch = p; wake(); },
        _camera: () => camera,
        _player: () => player,
    };
}

function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const escapeAttr = escapeHtml;
