// overworld/room3d/room3dScene.js
//
// The 3D layer behind the overworld sprites. One persistent element
// (#dangan-room3d, z-index just under #dangan-overworld) holds a WebGL canvas;
// the overworld root is rebuilt on every render, this layer is not.
//
// It plays like Trigger Happy Havoc's exploration (docs/room3d-reference.md):
//
//   room     a fixed camera standing back near the edge of the floor, a bit
//            above head height, tilted so no ceiling shows. It pans a short
//            way: push the cursor to a screen edge, or WASD/arrows
//            (chevrons show where it can still go). NOTICE rings on every
//            person and examined spot (Q, and on arrival), EXIT / Esc ->
//            "Leave the area?". Arriving, the room assembles: floor, then
//            furniture rising, then walls dropping in, then the people.
//   hallway  first person, level view: moving the mouse turns (the first
//            click captures the cursor, Esc frees it), WASD walk, arrows
//            turn, Shift runs, Tab shows or hides the floor map. E / Enter /
//            click talks to whoever you face, or goes through the door you
//            face (the camera pushes toward it first). Leaving a room puts
//            you outside its door, facing it.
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
import { buildWalkGrid, findFloorAt, moveWithCollision, createProbe, placeGroups, nearestCell, bestViewpoint, mainFloorMask, roomViewpoint, gridCacheKey, partsView, clearCells } from './walkGrid.js';
import { createFloorMapOverlay } from './floorMapOverlay.js';
import { figureBounds, fitSprite } from './spriteFit.js';
import { fitSimilarity, mapHeading } from './mapFit.js';
import { room3dStore, roomCfg } from './room3dConfig.js';

const LAYER_ID = 'dangan-room3d';
const UI_ID = 'dangan-room3d-ui';
const FOV = 45;                  // vertical, both modes
// Eye height, measured from Vita footage: the view is level and the
// horizon sits at about two-thirds of a standing student's height. The
// Camera height setting overrides it.
const EYE_M = 1.1;
const WALK_MPS = 1.7;
const RUN_MPS = 3.6;
const LOOK_SPEED = 0.0045;
const MOUSE_TURN = 0.0028;       // rad per pixel of mouse movement (hallways)
const KEY_TURN = 1.9;            // rad/s with the arrow keys (hallways)
const KEY_PAN = 0.7;             // rad/s with WASD/arrows (rooms)
const HALL_PITCH = -0.06;        // hallways look level, a touch down
const ROOM_PITCH = -0.08;        // and nearly level
const TALK_REACH_M = 2.6;
const PITCH_LIMIT = 35 * Math.PI / 180;
const DOOR_REACH_M = 3.5;
const MEMBER_GAP_M = 0.7;
// Rooms pan a short way around their fixed view, like the game.
// Most a room pans from its fixed view; each room's own limits are tighter
// where panning further would show past the edge of the model.
const ROOM_PAN_YAW = 0.3;
const ROOM_PAN_DOWN = 0.12;
const ROOM_PAN_UP = 0.06;
const EDGE_ZONE = 0.06;          // share of the screen at each edge that pans
const EDGE_PAN_SPEED = 0.9;      // rad/s at the very edge
const DOOR_FACING = Math.cos(55 * Math.PI / 180);
const NOTICE_MS = 2000;

const isTyping = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

// deps:
//   extensionFolderPath
//   getSettingsRoot() -> extension_settings[ext]
//   saveSettings()
//   getPinById(id), getFloorPins(hubPin) -> room pins a hallway's doors may lead to
//   onEnterDoor(pin)            enter a room from a hallway door
//   onExitToHallway(fromPin)    leave a room for its floor's hallway (or null if none)
//   canExitToHallway(pin)       -> bool
//   onLeaveRoom(pin)            leave a room that has no 3D hallway (opens the map)
//   displayName(name)           a character's shown name (masked until introduced)
//   getFloorMap()               mapPanelController.getMinimapState(here), for the Tab map
//   getLocationId()             the player's current location id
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
    let panLimits = { left: ROOM_PAN_YAW, right: ROOM_PAN_YAW, up: ROOM_PAN_UP, down: ROOM_PAN_DOWN };
    let baseYaw = 0;                    // a room's fixed view, which panning
    let basePitch = 0;                  //   stays near
    let edge = { x: 0, y: 0 };          // edge-pan direction (-1..1 each)
    let pointer = null;                 // last pointer position over the room
    let build = null;                   // room entrance animation state
    let noticeUntil = 0;                // NOTICE rings showing until (ms)
    let mapOpen = true;                 // hallway floor map (Tab)
    let entering = null;                // door push-in before entering
    let activeDoor = null;              // the door you're facing up close
    let hintTimer = 0;
    let vcur = null;                    // rooms: the on-screen cursor while captured
    let vHover = null;                  // element under it
    let unlockedAt = 0;
    let lockWatch = 0;
    const floorMap = createFloorMapOverlay({ getState: () => deps.getFloorMap?.(), getHere: () => deps.getLocationId?.() });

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
        window.addEventListener('pointerdown', onAnyPointerDown, true);
        window.addEventListener('focusin', onFocusIn);
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('keyup', onKeyUp, true);
        window.addEventListener('blur', onBlur);
        window.addEventListener('resize', onResize);
        document.addEventListener('visibilitychange', wake);
        document.addEventListener('pointerlockchange', onLockChange);
        onResize();
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        cancelAnimationFrame(rafId);
        rafId = 0;
        layer?.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointerdown', onAnyPointerDown, true);
        window.removeEventListener('focusin', onFocusIn);
        clearInterval(lockWatch);
        setVHover(null);
        vcur = null;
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
        build = null;
        entering = null;
        activeDoor = null;
        floorMap.destroy();
        if (capMesh) { capMesh.geometry.dispose(); capMesh.material.dispose(); capMesh = null; }
        clearTimeout(hintTimer);
        if (document.pointerLockElement) document.exitPointerLock?.();
        document.removeEventListener('pointerlockchange', onLockChange);
        setBodyMode(null);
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
    // Eye height in metres: the Camera height setting, else the default.
    function eyeM() {
        const v = Number(store().cameraHeight);
        return v > 0 ? v : EYE_M;
    }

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
    async function walkGridFor(id, ref, model, u, box, floorY, hallway) {
        const cacheKey = gridCacheKey(id || ref, floorY, u);
        if (memGrids.has(cacheKey)) return memGrids.get(cacheKey);
        let grid = id ? await getWalkGrid(cacheKey) : null;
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
                // Rooms: the floor runs under tables and chairs (people are
                // kept off furniture separately); hallways collide with all.
                const root = hallway ? model : partsView(model, (part) => part !== 'furniture');
                const g = await buildWalkGrid(THREE, root, { start, box, u });
                if (g.cells.length > grid.cells.length) grid = g;
                // Big enough to be the room's main floor: stop looking.
                if (grid.cells.length * grid.cell * grid.cell > 0.35 * sx * sz) break;
            }
            if (id && grid.cells.length) putWalkGrid(cacheKey, grid);
        }
        memGrids.set(cacheKey, grid);
        return grid;
    }

    // Load and show the model for `pin`. Resolves true when the 3D view is up,
    // false if it isn't (no model, WebGL or load failure; 2D stays).
    async function show(pin, { quiet = false } = {}) {
        const ref = String(pin?.model || '').trim();
        if (!pin || !ref) { hide(); return false; }
        if (current?.pin?.id === pin.id && current.ref === ref && !disposed) return true;
        const token = ++showToken;
        // A new room: cover the screen (black, a small spinner bottom right,
        // as the game does between areas) before the heavy work starts, and
        // let it paint first so the load never shows as a stutter.
        const covering = !quiet && current?.pin?.id !== pin.id;
        if (covering) await showCover();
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
            const grid = await walkGridFor(info.id, ref, model, u, box, info.floorY, info.hallway);
            if (token !== showToken) return false;

            const arriving = !quiet && current?.pin?.id !== pin.id;
            if (current?.model && current.model !== model) scene.remove(current.model);
            scene.add(model);
            setCeilingCap(model, box);
            const floorY = Number.isFinite(info.floorY) ? info.floorY : box.min.y;
            const floorMask = mainFloorMask(grid, floorY, u);
            current = { pin, ref, model, u, hallway: info.hallway, grid, box, cfg, floorY, floorMask, mask: floorMask };
            setBodyMode(info.hallway ? 'hallway' : 'room');
            resetParts(model);
            probe = createProbe(THREE, model);
            // People stand only where nothing is (not in chairs or tables).
            if (!info.hallway) {
                const clear = clearCells(probe, THREE, grid, floorY, u);
                current.mask = floorMask.map((m, i) => m && clear[i]);
            }
            camera.fov = FOV;
            camera.near = Math.max(0.01, 0.05 * u);
            camera.far = Math.max(200, size.length() * 4);
            camera.updateProjectionMatrix();
            placeCamera();
            // The entrance animation moves and hides parts of the room, so it
            // starts only after the probe and the camera have used it whole.
            if (arriving && !info.hallway) startBuild(model, floorY);
            lastActorSig = '';
            renderUi();
            layer.classList.add('is-ready');
            wake();
            // Lift the cover once the room has been drawn; the entrance
            // animation starts as it fades.
            if (covering) requestAnimationFrame(() => requestAnimationFrame(() => {
                if (token !== showToken) return;
                if (build) build.t0 = performance.now();
                hideCover();
                wake();
            }));
            return true;
        } catch (err) {
            hideCover();
            if (token === showToken) {
                console.warn('[3D rooms] could not show', pin?.label, err);
                deps.toast?.('warning', `3D model for ${pin?.label || 'this room'} didn't load, so it's shown in 2D. ${err?.message || ''}`);
                hide();
            }
            return false;
        }
    }

    // ── Loading cover ────────────────────────────────────────────────────
    let coverEl = null;
    let coverTimer = 0;
    const nextPaint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    async function showCover() {
        clearTimeout(coverTimer);
        if (!coverEl || !coverEl.isConnected) {
            coverEl = document.createElement('div');
            coverEl.id = 'dangan-r3d-cover';
            coverEl.innerHTML = '<div class="dangan-r3d-spinner" aria-hidden="true"></div>';
            coverEl.setAttribute('role', 'status');
            coverEl.setAttribute('aria-label', 'Loading');
            document.body.appendChild(coverEl);
        }
        // Instant black: the room-change fade has already covered the swap.
        coverEl.classList.remove('is-fading');
        coverEl.classList.add('is-on');
        await nextPaint();
    }
    function hideCover() {
        if (!coverEl) return;
        coverEl.classList.add('is-fading');
        coverEl.classList.remove('is-on');
        clearTimeout(coverTimer);
        const el = coverEl;
        coverTimer = setTimeout(() => { if (!el.classList.contains('is-on')) el.remove(); if (coverEl === el) coverEl = null; }, 500);
    }

    function hide() {
        hideCover();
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
                    // Just outside the door, facing it, as the game leaves you.
                    const nx = door.normal[0] || 0, nz = door.normal[1] || 0;
                    pos = [door.pos[0] + nx * 1.4 * u, door.pos[1], door.pos[2] + nz * 1.4 * u];
                    face = Math.atan2(nx, nz);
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
            pitch = HALL_PITCH;
        } else if (cfg.camera) {
            camera.position.fromArray(cfg.camera.pos);
            yaw = cfg.camera.yaw;
            pitch = cfg.camera.pitch;
        } else {
            // Like the game's room views: standing back near the edge of the
            // floor at eye height, looking the long way across. Of the best
            // few views, take the first that ends on a wall and shows
            // nothing past the edge of the model.
            const cands = roomViewpoint(grid, current.floorMask, u, { heightM: eyeM(), fovDeg: FOV, aspect: camera.aspect || 16 / 9, pitch: ROOM_PITCH, all: true }) || [];
            const endsOnWall = (c) => [-0.25, 0, 0.25].every((off) => {
                const a = c.yaw + off;
                return !!probe.cast(c.pos[0], c.pos[1], c.pos[2], -Math.sin(a), 0, -Math.cos(a), 80 * u);
            });
            // Of the best views, the one showing the least empty space past
            // the model (each tried turned a little either way too).
            let rv = null;
            for (const c of cands.slice(0, 40).filter(endsOnWall)) {
                for (let off = -0.4; off <= 0.4 + 1e-9; off += 0.1) {
                    const v = voidShare(c.pos, c.yaw + off, c.pitch);
                    const score = v + Math.abs(off) * 2;
                    if (!rv || score < rv.score) rv = { ...c, yaw: c.yaw + off, score };
                }
                if (rv && rv.score === 0) break;
            }
            rv ||= cands[0] || null;
            if (rv) {
                camera.position.fromArray(rv.pos);
                yaw = rv.yaw;
                pitch = rv.pitch;
            } else {
                const vp = defaultView();
                const c = vp ? vp.pos : (nearestCell(grid, cx, cz) || [cx, box.min.y, cz]);
                camera.position.set(c[0], c[1] + eyeM() * u, c[2]);
                yaw = vp ? vp.yaw : 0;
                pitch = ROOM_PITCH;
            }
        }
        baseYaw = yaw;
        basePitch = pitch;
        if (!hallway) computePanLimits();
        applyCamera();
    }

    // How much of a view looks out past where the model stops: rays on a
    // 9x6 grid over the lower two-thirds of the screen (where walls and
    // floor are; the black above the walls is the game's own look) that
    // hit nothing. Returns the count.
    function voidShare(pos, y, p) {
        const vHalf = FOV / 2 * Math.PI / 180;
        const hHalf = Math.atan(Math.tan(vHalf) * (camera.aspect || 16 / 9));
        let n = 0;
        for (let i = 0; i < 9; i++) {
            const sx = -1 + (i / 8) * 2;
            for (let j = 0; j < 6; j++) {
                const sy = -1 + (j / 5) * 1.3;
                const a = y - sx * hHalf * 0.98;
                const e = p + sy * vHalf * 0.98;
                const dx = -Math.sin(a) * Math.cos(e), dy = Math.sin(e), dz = -Math.cos(a) * Math.cos(e);
                if (!probe.cast(pos[0], pos[1], pos[2], dx, dy, dz, 80 * current.u)) n++;
            }
        }
        return n;
    }

    // How far a room can pan each way: until the view would show more empty
    // space past the model than it does at rest, capped at the game-like
    // maximums.
    function computePanLimits() {
        const pos = camera.position.toArray();
        const base = voidShare(pos, baseYaw, basePitch);
        const reach = (max, view) => {
            let ok = 0;
            for (let t = 0.02; t <= max + 1e-9; t += 0.02) {
                if (voidShare(pos, ...view(t)) > base) break;
                ok = t;
            }
            return ok;
        };
        panLimits = {
            left: reach(ROOM_PAN_YAW, (t) => [baseYaw + t, basePitch]),
            right: reach(ROOM_PAN_YAW, (t) => [baseYaw - t, basePitch]),
            up: reach(ROOM_PAN_UP, (t) => [baseYaw, basePitch + t]),
            down: reach(ROOM_PAN_DOWN, (t) => [baseYaw, basePitch - t]),
        };
    }

    // ── Ceiling cap ──────────────────────────────────────────────────────
    // Rips often leave parts of a ceiling open, which shows as empty black
    // above the walls. A flat plane just under the top of the model, facing
    // down, covers that from below. It is rendering only: not part of the
    // model, so the ray probe, walk grid and pan limits never see it.
    let capMesh = null;
    function averageCeilingColor(model) {
        let r = 0, g = 0, b = 0, n = 0;
        const cnv = document.createElement('canvas');
        cnv.width = cnv.height = 16;
        const ctx = cnv.getContext('2d', { willReadFrequently: true });
        model.traverse((o) => {
            if (!o.isMesh || o.userData.part !== 'ceiling') return;
            const mat = [].concat(o.material)[0];
            let tr = 1, tg = 1, tb = 1;
            const img = mat?.map?.image;
            if (img?.width) {
                try {
                    ctx.clearRect(0, 0, 16, 16);
                    ctx.drawImage(img, 0, 0, 16, 16);
                    const d = ctx.getImageData(0, 0, 16, 16).data;
                    let sr = 0, sg = 0, sb = 0;
                    for (let i = 0; i < d.length; i += 4) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; }
                    const px = d.length / 4;
                    tr = sr / px / 255; tg = sg / px / 255; tb = sb / px / 255;
                } catch { /* unreadable texture: use the vertex colours only */ }
            }
            const col = o.geometry.attributes.color;
            let vr = 1, vg = 1, vb = 1;
            if (col && mat?.vertexColors) {
                vr = vg = vb = 0;
                const step = Math.max(1, Math.floor(col.count / 200));
                let k = 0;
                for (let i = 0; i < col.count; i += step, k++) { vr += col.getX(i); vg += col.getY(i); vb += col.getZ(i); }
                vr /= k; vg /= k; vb /= k;
            }
            r += tr * vr; g += tg * vg; b += tb * vb; n++;
        });
        return n ? new THREE.Color(r / n, g / n, b / n) : new THREE.Color(0x2a2a2e);
    }

    function setCeilingCap(model, box) {
        if (capMesh) { scene.remove(capMesh); capMesh.geometry.dispose(); capMesh.material.dispose(); capMesh = null; }
        const sx = box.max.x - box.min.x, sz = box.max.z - box.min.z;
        if (!(sx > 0 && sz > 0)) return;
        const geo = new THREE.PlaneGeometry(sx * 1.2, sz * 1.2);
        // Face down (normal -Y) so it is seen from below only.
        geo.rotateX(Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({ color: averageCeilingColor(model), side: THREE.FrontSide });
        capMesh = new THREE.Mesh(geo, mat);
        capMesh.position.set((box.min.x + box.max.x) / 2, box.max.y - 0.001 * (box.max.y - box.min.y), (box.min.z + box.max.z) / 2);
        capMesh.renderOrder = -1;
        scene.add(capMesh);
    }

    function defaultView() {
        if (!current.defaultView) {
            // Only main-floor cells away from walls (not a stage or bench).
            const g = current.grid;
            const main = { cell: g.cell, cells: g.cells, standable: current.mask.some(Boolean) ? current.mask : g.standable };
            current.defaultView = bestViewpoint(THREE, probe, main, current.u, { eyeM: eyeM() }) || false;
        }
        return current.defaultView || null;
    }

    function applyCamera() {
        if (current?.hallway && player.pos) {
            camera.position.set(player.pos.x, player.pos.y + eyeM() * current.u, player.pos.z);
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
                    act.bounds = spriteBounds(want, img);
                    act.mesh.visible = !build;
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
        const view = current.hallway ? null : { pos: camera.position.toArray(), yaw: baseYaw, fovDeg: FOV, aspect: camera.aspect || 16 / 9 };
        groupSpots = placeGroups(current.grid, [...groups.values()], { seed: current.pin.id, view, u: current.u, mask: current.mask });
        layoutActors();
        wake();
    }

    // The character's height in world units (head to feet).
    function actorHeight(a) {
        const cm = Number(a.heightCm) > 0 ? Number(a.heightCm) : 165;
        return (cm / 100) * current.u * store().charScale * (a.customScale || 1);
    }

    // Where the figure is inside a sprite image (cached per URL): padding
    // around it, and whether it's cropped at the bottom.
    const boundsCache = new Map();
    function spriteBounds(url, img) {
        if (boundsCache.has(url)) return boundsCache.get(url);
        let b = null;
        try {
            const w = 96, h = Math.max(8, Math.round(96 * img.height / img.width));
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            const g = c.getContext('2d', { willReadFrequently: true });
            g.drawImage(img, 0, 0, w, h);
            b = figureBounds(g.getImageData(0, 0, w, h).data, w, h);
        } catch { /* cross-origin image: size by the whole image */ }
        boundsCache.set(url, b);
        return b;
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
                // The figure is the character's height, feet on the floor
                // (a cropped sprite's cut sits at thigh height).
                const fit = fitSprite(m.bounds, m.aspect || 0.5, actorHeight(m));
                m.mesh.position.set(x, y + fit.lift, z);
                m.mesh.scale.set(fit.planeW, fit.planeH, 1);
                if (m.mesh.material.map) m.mesh.visible = !build;
            });
        }
    }

    function faceCamera() {
        for (const a of actors.values()) {
            a.mesh.rotation.set(0, Math.atan2(camera.position.x - a.mesh.position.x, camera.position.z - a.mesh.position.z), 0);
        }
    }

    // The overworld's own sprite element becomes an invisible click target
    // laid exactly over the 3D sprite. Inline !important beats every
    // overworld rule (positioned groups' translateX, pair overlaps, margins),
    // and clearing transforms on its ancestors keeps position: fixed
    // measured from the viewport. The overworld root is rebuilt on each
    // render, so none of this outlives 3D mode.
    const IMP = 'important';
    function placeProxy(el, rect) {
        const st = el.style;
        st.setProperty('position', 'fixed', IMP);
        st.setProperty('left', `${rect.x}px`, IMP);
        st.setProperty('top', `${rect.y}px`, IMP);
        st.setProperty('width', `${rect.w}px`, IMP);
        st.setProperty('height', `${rect.h}px`, IMP);
        st.setProperty('right', 'auto', IMP);
        st.setProperty('bottom', 'auto', IMP);
        st.setProperty('margin', '0', IMP);
        st.setProperty('transform', 'none', IMP);
        st.setProperty('transition', 'none', IMP);
        for (let p = el.parentElement; p && p.id !== 'dangan-overworld'; p = p.parentElement) {
            if (p.dataset.r3dFlat) continue;
            p.dataset.r3dFlat = '1';
            p.style.setProperty('transform', 'none', IMP);
            p.style.setProperty('filter', 'none', IMP);
            p.style.setProperty('will-change', 'auto', IMP);
            p.style.setProperty('contain', 'none', IMP);
            p.style.setProperty('margin', '0', IMP);
        }
    }

    // Screen rect of each sprite -> its DOM proxy.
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
                // The click target covers the figure, not the image's padding.
                const fb = a.bounds || { top: 0, bottom: 1, left: 0, right: 1 };
                const x0 = fb.left - 0.5, x1 = fb.right - 0.5, y0 = 1 - fb.bottom, y1 = 1 - fb.top;
                for (const [px, py] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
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
            if (rect) placeProxy(el, rect);
            if (groupEl) groupsSeen.set(groupEl, (groupsSeen.get(groupEl) || false) || !!rect);
            el.style.visibility = rect ? '' : 'hidden';
        }
        for (const [g, any] of groupsSeen) g.classList.toggle('is-offscreen', !any);
        updateDoorLabels();
    }

    // ── Render loop ──────────────────────────────────────────────────────
    function render(now = performance.now()) {
        if (disposed || !current) return;
        stepBuild(now);
        applyCamera();
        faceCamera();
        renderer.render(scene, camera);
        updateProxies();
        updateRoomUi(now);
        if (current?.hallway && mapOpen) updateMapPlayer();
        for (const cb of viewListeners) { try { cb(); } catch { /* ignore */ } }
    }

    function animating() {
        return !!looking || !!dragging || !!build || !!entering
            || (!!current && keys.size > 0)
            || (!current?.hallway && (edge.x || edge.y))
            || performance.now() < noticeUntil;
    }

    function tick(now) {
        rafId = 0;
        if (disposed) return;
        const dt = Math.min(100, lastNow ? now - lastNow : 16) / 1000;
        lastNow = now;
        if (entering) stepEnter(now);
        else if (current?.hallway && keys.size) stepWalk(dt);
        else if (current && !current.hallway && keys.size && !build) stepRoomKeys(dt);
        if (current && !current.hallway && (edge.x || edge.y) && !looking && !build) {
            yaw -= edge.x * EDGE_PAN_SPEED * dt;
            pitch -= edge.y * EDGE_PAN_SPEED * 0.6 * dt;
            clampRoomView();
        }
        render(now);
        if (animating()) rafId = requestAnimationFrame(tick);
        else lastNow = 0;
    }

    function wake() {
        if (disposed || rafId) return;
        rafId = requestAnimationFrame(tick);
    }

    // ── Input ────────────────────────────────────────────────────────────
    // The cursor is captured (Pointer Lock) as in the original games, so it
    // can't wander onto SillyTavern's top bar or the chat capsule:
    //   - any click on the scene, or the first movement key, captures it
    //   - Esc frees it; a dialogue, examine mode, the Monopad, a popup or a
    //     text field taking focus frees it too
    // Hallways: captured mouse movement turns the camera; a click or E acts
    // on what's ahead. Rooms: we draw the game's own on-screen cursor, kept
    // inside the screen; pushing it to an edge pans, and whatever is under
    // it gets the usual hover and click (people, MENU, EXAMINE...).
    // While editing, the cursor stays free and dragging turns the view.
    const isLocked = () => !!layer && document.pointerLockElement === layer;

    const NOT_SCENE = 'button, a, input, textarea, select, label, [contenteditable], [role="button"], #top-bar, #top-settings-holder, #sheld, #send_form, #dangan_monopad_panel, #dangan-room3d-ui, #dangan-examine, .popup, dialog, .dangan-ow-room-btn';
    function isSceneTarget(t) {
        if (!t || !layer) return false;
        if (t === layer || layer.contains(t)) return true;
        if (t.closest?.('#dangan-overworld.is-3d .dangan-ow-sprite')) return true;
        if (t.closest?.(NOT_SCENE)) return false;
        // Bare page or background behind everything.
        return t === document.body || t === document.documentElement || /^bg/.test(t.id || '');
    }

    function blockers() {
        return !!document.querySelector('#dangan-examine, #dangan_monopad_panel.open, .popup:not([hidden]), dialog[open], .dangan-r3d-leave')
            || isTyping(document.activeElement);
    }

    function capture(at) {
        if (!layer || isLocked() || editing || placingDoor || !current) return;
        if (blockers()) return;
        if (!current.hallway) {
            vcur = at ? { x: at.x, y: at.y } : (vcur || { x: window.innerWidth / 2, y: window.innerHeight / 2 });
        }
        try {
            const r = layer.requestPointerLock?.();
            r?.catch?.((err) => console.warn('[3D rooms] cursor capture refused', err));
        } catch (err) {
            console.warn('[3D rooms] cursor capture refused', err);
        }
    }

    function release() {
        if (isLocked()) document.exitPointerLock?.();
    }

    // Capture phase on window: the click is caught even when the HUD or the
    // overworld sits over the 3D layer, without stopping it (a click on a
    // person still talks).
    function onAnyPointerDown(e) {
        if (!current || isLocked() || e.button !== 0) return;
        if (!isSceneTarget(e.target)) return;
        if (isTyping(document.activeElement)) document.activeElement.blur();
        capture({ x: e.clientX, y: e.clientY });
    }

    function onFocusIn(e) {
        if (isTyping(e.target)) release();
    }

    function onPointerDown(e) {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (placingDoor && current?.hallway) { placeDoorAt(e); return; }
        if (editing) {
            looking = { x: e.clientX, y: e.clientY };
            layer.classList.add('is-looking');
            wake();
            return;
        }
        if (!isLocked()) return;
        if (current?.hallway) interact();
        else clickVirtual();
    }

    function onLockChange() {
        const locked = isLocked();
        document.body.classList.toggle('dangan-r3d-locked', locked);
        keys.clear();
        clearInterval(lockWatch);
        if (locked) {
            // Let go whenever something else needs the mouse.
            lockWatch = setInterval(() => { if (!isLocked()) clearInterval(lockWatch); else if (blockers()) release(); }, 250);
        } else {
            unlockedAt = performance.now();
            setVHover(null);
            edge = { x: 0, y: 0 };
        }
        updateCursorUi();
        wake();
    }

    // ── Rooms: the on-screen cursor ──────────────────────────────────────
    // Only the scene's own elements: people and the room buttons
    // (#dangan-overworld), our NOTICE/EXIT/toolbar, examine mode. SillyTavern's
    // top bar, drawers and chat capsule never get hover or clicks from it.
    const SCENE_UI = '#dangan-overworld, #dangan-room3d-ui, #dangan-examine';
    function elementUnder(x, y) {
        const el = document.elementFromPoint(x, y);
        if (!el || el === layer || layer.contains(el)) return null;
        return el.closest(SCENE_UI) ? el : null;
    }

    function fire(el, type, x, y, bubbles = true) {
        el?.dispatchEvent(new MouseEvent(type, { bubbles, cancelable: true, clientX: x, clientY: y, view: window, button: 0 }));
    }

    function setVHover(el) {
        if (vHover === el) return;
        const x = vcur?.x ?? 0, y = vcur?.y ?? 0;
        if (vHover) { fire(vHover, 'mouseout', x, y); fire(vHover, 'mouseleave', x, y, false); }
        vHover = el;
        if (el) { fire(el, 'mouseover', x, y); fire(el, 'mouseenter', x, y, false); }
    }

    function moveVirtual(dx, dy) {
        const w = window.innerWidth, h = window.innerHeight;
        vcur.x = Math.max(0, Math.min(w - 1, vcur.x + dx));
        vcur.y = Math.max(0, Math.min(h - 1, vcur.y + dy));
        // Pushing against an edge pans, as in the game.
        const ex = vcur.x < w * EDGE_ZONE ? -1 : vcur.x > w * (1 - EDGE_ZONE) ? 1 : 0;
        const ey = vcur.y < h * EDGE_ZONE ? -1 : vcur.y > h * (1 - EDGE_ZONE) ? 1 : 0;
        edge = { x: ex, y: ey };
        const el = elementUnder(vcur.x, vcur.y);
        setVHover(el);
        if (el) fire(el, 'mousemove', vcur.x, vcur.y);
        updateCursorUi();
        wake();
    }

    function clickVirtual() {
        if (!vcur) return;
        const el = elementUnder(vcur.x, vcur.y);
        if (!el) return;
        fire(el, 'mousedown', vcur.x, vcur.y);
        fire(el, 'mouseup', vcur.x, vcur.y);
        if (typeof el.click === 'function' && el.closest('button, a, [role="button"]')) el.closest('button, a, [role="button"]').click();
        else fire(el, 'click', vcur.x, vcur.y);
    }

    function updateCursorUi() {
        if (!ui) return;
        const locked = isLocked();
        const vc = ui.querySelector('.dangan-r3d-vcursor');
        if (vc) {
            const on = locked && !!vcur && !current?.hallway;
            vc.classList.toggle('is-on', on);
            if (on) vc.style.transform = `translate(${vcur.x}px, ${vcur.y}px)`;
            vc.classList.toggle('is-hot', on && !!vHover?.closest?.('.dangan-ow-sprite, button, [role="button"]'));
        }
        const note = ui.querySelector('.dangan-r3d-free');
        if (note) note.classList.toggle('is-on', !locked && !editing && !!current);
    }

    function onPointerMove(e) {
        if (dragging) { dragMove(e); return; }
        if (!current) return;
        const locked = isLocked();
        if (current.hallway) {
            if (editing || entering || build) return;
            // Turn with the mouse: captured, or just moving over the view.
            if (!locked && !overRoom(e.target)) return;
            const dx = Number(e.movementX) || 0;
            if (!dx) return;
            yaw -= dx * MOUSE_TURN;
            wake();
            return;
        }
        if (locked && vcur) { moveVirtual(Number(e.movementX) || 0, Number(e.movementY) || 0); return; }
        trackRoomPointer(e);
        if (!looking) return;
        yaw -= (e.clientX - looking.x) * LOOK_SPEED;
        pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch - (e.clientY - looking.y) * LOOK_SPEED));
        clampRoomView();
        looking = { x: e.clientX, y: e.clientY };
        wake();
    }

    // Rooms only pan a little around their fixed view.
    function clampRoomView() {
        if (!current || current.hallway || editing) return;
        let d = yaw - baseYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        yaw = baseYaw + Math.max(-panLimits.right, Math.min(panLimits.left, d));
        pitch = Math.max(basePitch - panLimits.down, Math.min(basePitch + panLimits.up, pitch));
    }

    // Is the pointer over the room itself (the 3D view or a person in it),
    // not over chat, menus or our own buttons?
    function overRoom(target) {
        return !!target && (target === layer || layer?.contains(target)
            || !!target.closest?.('#dangan-overworld.is-3d .dangan-ow-sprite'));
    }

    function trackRoomPointer(e) {
        const inRoom = overRoom(e.target);
        pointer = inRoom ? { x: e.clientX, y: e.clientY, target: e.target } : null;
        const w = window.innerWidth, h = window.innerHeight;
        const ex = !inRoom ? 0 : e.clientX < w * EDGE_ZONE ? -1 : e.clientX > w * (1 - EDGE_ZONE) ? 1 : 0;
        const ey = !inRoom ? 0 : e.clientY < h * EDGE_ZONE ? -1 : e.clientY > h * (1 - EDGE_ZONE) ? 1 : 0;
        if (ex !== edge.x || ey !== edge.y) { edge = { x: ex, y: ey }; }
        wake();
    }

    function onPointerUp() {
        if (dragging) { dragEnd(); return; }
        if (!looking) return;
        looking = null;
        layer?.classList.remove('is-looking');
    }

    // E / Enter / click in a hallway: talk to whoever is right in front of
    // you (their sprite's own click, so talking works as usual), else go
    // through the door you're facing.
    function personAhead() {
        if (!current?.hallway || !player.pos) return null;
        const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        let best = null, bd = Infinity;
        for (const a of actors.values()) {
            if (!a.mesh.visible) continue;
            const dx = a.mesh.position.x - player.pos.x, dz = a.mesh.position.z - player.pos.z;
            const dist = Math.hypot(dx, dz);
            if (dist > TALK_REACH_M * current.u || dist < 1e-3) continue;
            if ((dx * fx + dz * fz) / dist < Math.cos(25 * Math.PI / 180)) continue;
            if (dist < bd) { bd = dist; best = a; }
        }
        return best;
    }

    function interact() {
        if (entering || build) return;
        const who = personAhead();
        if (who) {
            const el = document.querySelector(`#dangan-overworld .dangan-ow-sprite[data-key="${CSS.escape(who.key)}"]`);
            if (el) {
                if (document.pointerLockElement) document.exitPointerLock?.();
                el.click();
                return;
            }
        }
        if (activeDoor) enterDoor(activeDoor);
    }

    const WALK_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', 'r', 'f']);
    function onKeyDown(e) {
        if (!current || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
        // Don't steal keys from an open dialog, the Monopad or examine mode.
        if (document.querySelector('.popup:not([hidden]), dialog[open], #dangan_monopad_panel.open, #dangan-examine')) return;
        const k = e.key.toLowerCase();
        // The Esc that just freed the cursor shouldn't also leave the room.
        if (k === 'escape' && performance.now() - unlockedAt < 400) return;
        if (k === 'escape' && document.querySelector('.dangan-r3d-leave')) { e.preventDefault(); closeLeave(); return; }
        if (entering || build) return;
        if (current.hallway) {
            if (k === 'tab') { e.preventDefault(); mapOpen = !mapOpen; syncFloorMap(); showHint(); return; }
            if (k === 'e' || k === 'enter' || k === ' ') { e.preventDefault(); interact(); return; }
        } else {
            if (k === 'q') { e.preventDefault(); notice(); return; }
            if (k === 'escape') { e.preventDefault(); askLeave(); return; }
        }
        if (!WALK_KEYS.has(k)) return;
        // The first movement key captures the cursor too.
        if (!isLocked() && !editing && k !== 'shift') capture(null);
        keys.add(k);
        if (k !== 'shift') e.preventDefault();
        wake();
    }
    function onKeyUp(e) {
        keys.delete(e.key.toLowerCase());
        if (!keys.size) rememberHallway();
    }
    function onBlur() { keys.clear(); looking = null; }

    // Hallways: W/S walk, A/D sidestep, arrows walk and turn.
    function stepWalk(dt) {
        if (keys.has('arrowleft')) yaw += KEY_TURN * dt;
        if (keys.has('arrowright')) yaw -= KEY_TURN * dt;
        let f = 0, s = 0;
        if (keys.has('w') || keys.has('arrowup')) f += 1;
        if (keys.has('s') || keys.has('arrowdown')) f -= 1;
        if (keys.has('d')) s += 1;
        if (keys.has('a')) s -= 1;
        if (!f && !s) return;
        const len = Math.hypot(f, s);
        const speed = (keys.has('shift') ? RUN_MPS : WALK_MPS) * current.u * dt / len;
        // yaw 0 looks down -Z
        const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        const rx = Math.cos(yaw), rz = -Math.sin(yaw);
        moveWithCollision(THREE, probe, player.pos, (fx * f + rx * s) * speed, (fz * f + rz * s) * speed, current.u);
    }

    // Rooms: WASD/arrows pan within the limits. While editing, they fly the
    // camera instead (R/F up and down, drag to look) so "Save view" can
    // match the game's angle for that room exactly.
    function stepRoomKeys(dt) {
        if (editing) {
            const f = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
            const r = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
            const up = (keys.has('r') ? 1 : 0) - (keys.has('f') ? 1 : 0);
            if (keys.has('arrowleft')) yaw += KEY_TURN * 0.6 * dt;
            if (keys.has('arrowright')) yaw -= KEY_TURN * 0.6 * dt;
            const sp = (keys.has('shift') ? 4 : 1.5) * current.u * dt;
            camera.position.x += (-Math.sin(yaw) * f + Math.cos(yaw) * r) * sp;
            camera.position.z += (-Math.cos(yaw) * f - Math.sin(yaw) * r) * sp;
            camera.position.y += up * sp;
            return;
        }
        const x = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
        const y = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
        if (!x && !y) return;
        yaw -= x * KEY_PAN * dt;
        pitch -= y * KEY_PAN * 0.6 * dt;
        clampRoomView();
    }

    function syncFloorMap() {
        if (current?.hallway && mapOpen && !entering && !build) { floorMap.show(); updateMapPlayer(); }
        else floorMap.hide();
    }

    // Where you are on the floor map: once two or more doors are placed, the
    // hallway is fitted onto the map from each door's spot to its room's pin
    // and the arrow follows you; before that it sits on the hallway's pin.
    let mapFitCache = { sig: '', fit: null };
    function hallwayMapFit() {
        const doors = current?.cfg?.doors || [];
        const sig = doors.map(d => `${d.targetPinId}:${d.pos.join(',')}`).join(';');
        if (mapFitCache.sig !== sig) {
            const pairs = doors.map((d) => {
                const pin = deps.getPinById?.(d.targetPinId);
                return pin && Number.isFinite(pin.x) && Number.isFinite(pin.y) ? { a: [d.pos[0], d.pos[2]], b: [pin.x, pin.y] } : null;
            }).filter(Boolean);
            mapFitCache = { sig, fit: fitSimilarity(pairs) };
        }
        return mapFitCache.fit;
    }

    function updateMapPlayer() {
        if (!current?.hallway || !player.pos) return;
        const fit = hallwayMapFit();
        if (fit) {
            const [x, y] = fit.apply([player.pos.x, player.pos.z]);
            floorMap.setPlayer({ x, y, heading: mapHeading(fit, yaw) });
        } else {
            floorMap.setPlayer(null);
        }
    }

    function showHint() {
        const hint = ui?.querySelector('.dangan-r3d-hint');
        if (!hint) return;
        hint.classList.remove('is-gone');
        clearTimeout(hintTimer);
        hintTimer = setTimeout(() => hint.classList.add('is-gone'), 6000);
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
        bar.appendChild(btn(editing ? 'Done' : '3D', editing ? 'Stop editing the 3D view' : 'Edit this room\'s 3D view', () => {
            editing = !editing; placingDoor = null;
            if (editing) release();
            renderUi(); wake();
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
                    baseYaw = yaw;
                    basePitch = pitch;
                    computePanLimits();
                    deps.saveSettings?.();
                    deps.toast?.('success', 'Room view saved.');
                }));
                const tip = document.createElement('span');
                tip.className = 'dangan-r3d-edit-tip';
                tip.textContent = 'WASD move · R/F up/down · drag to look';
                bar.appendChild(tip);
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
        const vc = document.createElement('div');
        vc.className = 'dangan-r3d-vcursor';
        ui.appendChild(vc);
        const free = document.createElement('div');
        free.className = 'dangan-r3d-free';
        free.textContent = 'Click the scene or press a movement key to look around · Esc frees the cursor';
        ui.appendChild(free);

        if (!hallway) {
            // EXIT (bottom right), NOTICE (bottom left) and edge chevrons,
            // as in the game's room view. The overworld's own cursor names
            // whoever you point at.
            const exit = btn('EXIT', 'Leave this room (Esc)', () => askLeave(), 'dangan-r3d-exit');
            ui.appendChild(exit);
            const badge = btn('NOTICE', 'Show everything you can look at or talk to (Q)', () => notice(), 'dangan-r3d-notice-btn');
            ui.appendChild(badge);
            for (const dir of ['left', 'right', 'up', 'down']) {
                const c = document.createElement('div');
                c.className = `dangan-r3d-chev is-${dir}`;
                ui.appendChild(c);
            }
            const rings = document.createElement('div');
            rings.className = 'dangan-r3d-rings';
            ui.appendChild(rings);
        }

        if (hallway) {
            for (const door of cfg.doors) {
                const target = deps.getPinById?.(door.targetPinId);
                const el = document.createElement('button');
                el.type = 'button';
                el.className = 'dangan-r3d-door' + (editing ? ' is-editing' : '');
                el.innerHTML = '';
                el.dataset.doorId = door.id;
                if (!editing) {
                    const spark = document.createElement('span');
                    spark.className = 'dangan-r3d-door-spark';
                    spark.textContent = '?';
                    el.appendChild(spark);
                }
                el.appendChild(document.createTextNode(editing ? `✕ ${door.label || target?.label || '?'}` : (door.label || target?.label || 'Door')));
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
                    if (activeDoor?.id === door.id) enterDoor(door);
                });
                ui.appendChild(el);
            }
            const dot = document.createElement('div');
            dot.className = 'dangan-r3d-dot';
            ui.appendChild(dot);
            const hint = document.createElement('div');
            hint.className = 'dangan-r3d-hint';
            hint.textContent = placingDoor ? 'Click a wall to place the door.'
                : 'Mouse to look · WASD walk · Shift run · E talk / enter · Tab map · Esc frees the cursor';
            ui.appendChild(hint);
            if (!placingDoor) showHint();
        }
        updateDoorLabels();
        updateCursorUi();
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

    // The door you can go through: close, and roughly in front of you.
    function findActiveDoor() {
        if (!current?.hallway || !player.pos || editing || entering) return null;
        const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        let best = null, bd = Infinity;
        for (const door of current.cfg.doors) {
            const dx = door.pos[0] - player.pos.x, dz = door.pos[2] - player.pos.z;
            const dist = Math.hypot(dx, dz);
            if (dist > DOOR_REACH_M * current.u) continue;
            if (dist > 0.3 * current.u && (dx * fx + dz * fz) / dist < DOOR_FACING) continue;
            if (dist < bd) { bd = dist; best = door; }
        }
        return best;
    }

    function updateDoorLabels() {
        if (!ui || !current?.hallway) return;
        activeDoor = findActiveDoor();
        const w = window.innerWidth, h = window.innerHeight;
        for (const door of current.cfg.doors) {
            const el = ui.querySelector(`.dangan-r3d-door[data-door-id="${CSS.escape(door.id)}"]`);
            if (!el) continue;
            const show = editing || activeDoor?.id === door.id;
            const p = new THREE.Vector3(door.pos[0], door.pos[1] + 1.2 * current.u, door.pos[2]);
            const view = p.clone().applyMatrix4(camera.matrixWorldInverse);
            if (!show || view.z > -camera.near) { el.style.display = 'none'; continue; }
            p.project(camera);
            const sx = (p.x + 1) / 2 * w, sy = (1 - p.y) / 2 * h;
            if (sx < -50 || sx > w + 50 || sy < -50 || sy > h + 50) { el.style.display = 'none'; continue; }
            el.style.display = '';
            el.style.left = `${Math.max(80, Math.min(w - 80, sx))}px`;
            el.style.top = `${Math.max(60, Math.min(h - 40, sy))}px`;
            el.classList.toggle('is-active', !editing);
        }
    }

    // ── Going through a door ─────────────────────────────────────────────
    // The camera turns to the door and pushes toward it, then the normal
    // arrival fade takes over (the door opening is the fade's job).
    function enterDoor(door) {
        const target = deps.getPinById?.(door.targetPinId);
        if (!target || entering) return;
        const toYaw = Math.atan2(-(door.pos[0] - player.pos.x), -(door.pos[2] - player.pos.z));
        entering = {
            t0: performance.now(), dur: reducedMotion() ? 0 : 650,
            from: player.pos.clone(), fromYaw: yaw, toYaw,
            to: new THREE.Vector3(door.pos[0], player.pos.y, door.pos[2]).lerp(player.pos, 0.35),
            target,
        };
        keys.clear();
        syncFloorMap();
        if (document.pointerLockElement) document.exitPointerLock?.();
        wake();
    }

    function stepEnter(now) {
        const e = entering;
        const t = e.dur ? Math.min(1, (now - e.t0) / e.dur) : 1;
        const k = 1 - Math.pow(1 - t, 3);
        player.pos.lerpVectors(e.from, e.to, k);
        let d = e.toYaw - e.fromYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        yaw = e.fromYaw + d * Math.min(1, k * 1.6);
        pitch *= 1 - k;
        if (t >= 1) {
            entering = null;
            rememberHallwayAt(e.from, e.toYaw);
            deps.onEnterDoor?.(e.target);
        }
    }

    function rememberHallwayAt(pos, y) {
        if (current?.hallway) hallwayMemory.set(current.pin.id, { pos: pos.toArray(), yaw: y });
    }

    // ── Room entrance: the room assembles ────────────────────────────────
    // Floor first, then furniture rises out of it, then walls and ceiling
    // drop into place, then the people appear (THH's pop-up-book entrance).
    // Merged meshes carry userData.part from the importer; anything else
    // counts as furniture.
    const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    function resetParts(model) {
        model.traverse((o) => {
            if (!o.isMesh) return;
            o.userData.restY ??= o.position.y;
            o.userData.restScaleY ??= o.scale.y;
            o.position.y = o.userData.restY;
            o.scale.y = o.userData.restScaleY;
            o.visible = true;
        });
    }

    function startBuild(model, floorY) {
        if (reducedMotion()) { build = null; return; }
        const parts = { floor: [], furniture: [], walls: [], ceiling: [] };
        model.traverse((o) => { if (o.isMesh) (parts[o.userData.part] || parts.furniture).push(o); });
        const order = (list) => list
            .map(m => ({ m, d: m.geometry.boundingSphere ? m.geometry.boundingSphere.center.distanceTo(camera.position) : 0 }))
            .sort((a, b) => a.d - b.d).map(x => x.m);
        build = {
            t0: performance.now(),
            floorY,
            floor: parts.floor,
            furniture: order(parts.furniture),
            walls: order(parts.walls.concat(parts.ceiling)),
            drop: 3.0 * current.u,
        };
        stepBuild(build.t0);
    }

    // Timings from the footage: floor 0-0.4 s, furniture 0.3-1.6 s, walls
    // 0.9-2.3 s, people at 2.5 s, NOTICE right after.
    function stepBuild(now) {
        const b = build;
        if (!b) return;
        const t = (now - b.t0) / 1000;
        const ease = (x) => { const c = 1.7; x = Math.min(1, Math.max(0, x)); return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
        const fade = Math.min(1, t / 0.4);
        layer.style.opacity = String(fade);
        b.floor.forEach(m => { m.visible = t >= 0; });
        b.furniture.forEach((m, i) => {
            const start = 0.3 + (i / Math.max(1, b.furniture.length)) * 0.9;
            const k = ease((t - start) / 0.4);
            m.visible = t >= start;
            // Grow upward from the floor.
            const s = Math.max(0.001, k);
            m.scale.y = m.userData.restScaleY * s;
            m.position.y = m.userData.restY + (b.floorY - m.userData.restY) * (1 - s);
        });
        b.walls.forEach((m, i) => {
            const start = 0.9 + (i / Math.max(1, b.walls.length)) * 1.0;
            const k = ease((t - start) / 0.45);
            m.visible = t >= start;
            m.position.y = m.userData.restY + b.drop * (1 - k);
        });
        if (capMesh) capMesh.visible = t >= 2.3;
        if (t >= 2.5) {
            layer.style.opacity = '';
            resetParts(current.model);
            build = null;
            for (const a of actors.values()) if (a.mesh.material.map) a.mesh.visible = true;
            notice();
        }
    }

    // ── NOTICE: rings on everything you can look at ──────────────────────
    function notice() {
        if (!current || current.hallway) return;
        noticeUntil = performance.now() + NOTICE_MS;
        wake();
    }

    function updateRoomUi(now) {
        if (!ui || !current || current.hallway) return;
        const w = window.innerWidth, h = window.innerHeight;
        // Chevrons where the view can still pan.
        let d = yaw - baseYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        const slack = { left: d < panLimits.left - 0.01, right: d > -panLimits.right + 0.01, up: pitch < basePitch + panLimits.up - 0.01, down: pitch > basePitch - panLimits.down + 0.01 };
        for (const [dir, on] of Object.entries(slack)) {
            ui.querySelector(`.dangan-r3d-chev.is-${dir}`)?.classList.toggle('is-on', on && !build && !editing);
        }
        // Rings.
        const rings = ui.querySelector('.dangan-r3d-rings');
        if (rings) {
            const on = now < noticeUntil;
            rings.classList.toggle('is-on', on);
            ui.querySelector('.dangan-r3d-notice-btn')?.classList.toggle('is-on', on);
            if (on && !rings.dataset.built) {
                rings.dataset.built = '1';
                rings.innerHTML = '';
                const add = (x, y, kind) => {
                    const r = document.createElement('div');
                    r.className = `dangan-r3d-ring is-${kind}`;
                    r.style.left = `${x}px`;
                    r.style.top = `${y}px`;
                    rings.appendChild(r);
                };
                for (const el of document.querySelectorAll('#dangan-overworld.is-3d .dangan-ow-sprite')) {
                    if (el.style.visibility === 'hidden') continue;
                    const r = el.getBoundingClientRect();
                    if (r.width) add(r.left + r.width / 2, r.top + r.height * 0.3, 'person');
                }
                for (const p of Object.values(current.cfg.examine)) {
                    const s = toScreenPct(p);
                    if (s) add(s.x / 100 * w, s.y / 100 * h, 'thing');
                }
            } else if (!on && rings.dataset.built) {
                delete rings.dataset.built;
                rings.innerHTML = '';
            }
        }
    }

    // ── Leaving a room ───────────────────────────────────────────────────
    function askLeave() {
        if (!ui || !current || current.hallway || build) return;
        if (ui.querySelector('.dangan-r3d-leave')) return;
        const box = document.createElement('div');
        box.className = 'dangan-r3d-leave';
        box.innerHTML = '<div class="dangan-r3d-leave-q">Leave the area?</div><div class="dangan-r3d-leave-opts"><button type="button" data-a="yes">Yes</button><button type="button" data-a="no">No</button></div>';
        box.addEventListener('click', (e) => {
            const a = e.target.closest('[data-a]')?.dataset.a;
            if (!a) return;
            e.stopPropagation();
            closeLeave();
            if (a === 'yes') leaveRoom();
        });
        ui.appendChild(box);
        box.querySelector('[data-a="yes"]')?.focus();
    }

    function closeLeave() {
        ui?.querySelector('.dangan-r3d-leave')?.remove();
    }

    function leaveRoom() {
        const pin = current?.pin;
        if (!pin) return;
        if (deps.canExitToHallway?.(pin)) {
            pendingSpawnFrom = pin.id;
            deps.onExitToHallway?.(pin);
        } else {
            deps.onLeaveRoom?.(pin);
        }
    }

    function setBodyMode(mode) {
        const b = document.body.classList;
        b.toggle('dangan-r3d-room', mode === 'room');
        b.toggle('dangan-r3d-hallway', mode === 'hallway');
        syncFloorMap();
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
                clampRoomView();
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
        // Settings changed (scale, camera height, character size): re-place
        // the camera and the people now.
        refresh: async () => {
            if (!isActive()) return;
            const pin = current.pin;
            current = null;
            await show(pin, { quiet: true });
        },
        wake,
        // Test/debug hooks.
        _debug: () => ({
            pin: current?.pin?.id, hallway: current?.hallway, u: current?.u,
            cells: current?.grid?.cells?.length, player: player.pos?.toArray(), yaw, pitch,
            camera: camera?.position?.toArray(), actors: [...actors.values()].map(a => ({ key: a.key, gid: a.gid, pos: a.mesh.position.toArray(), scale: a.mesh.scale.toArray(), bounds: a.bounds, visible: a.mesh.visible })),
            vcur: vcur && { ...vcur }, vHover: vHover?.className || null, edge: { ...edge },
        }),
        _setLook: (y, p) => { yaw = y; pitch = p; wake(); },
        _camera: () => camera,
        _floorY: () => current?.floorY,
        _panLimits: () => ({ ...panLimits }),
        _voidShare: (y, p) => voidShare(camera.position.toArray(), y, p),
        _probe: () => probe,
        _grid: () => current && { grid: current.grid, mask: current.mask },
        _state: () => ({ build: !!build, entering: !!entering, activeDoor: activeDoor?.id || null, notice: performance.now() < noticeUntil, mapOpen, baseYaw, basePitch, edge }),
        _player: () => player,
    };
}

function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const escapeAttr = escapeHtml;
