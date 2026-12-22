// overworld/room3d/room3dScene.js
//
// The 3D layer behind the overworld sprites. One persistent element
// (#dangan-room3d, z-index just under #dangan-overworld) holds a WebGL canvas;
// the overworld root is rebuilt on every render, this layer is not.
//
// It plays like Trigger Happy Havoc's exploration (docs/room3d-reference.md):
//
//   room     a fixed camera standing back near the edge of the floor at
//            eye height, nearly level, so the black ceiling and its lamps
//            frame the top of the view as in the game. It pans a short
//            way: push the cursor to a screen edge, or WASD/arrows
//            (chevrons show where it can still go). Tab: NOTICE rings on
//            every person and examine spot. Examine spots are made when
//            the room is ready (index.js, from a picture of the view) and
//            found with the cursor. R -> "Leave the area?"; while talking,
//            R or Esc ends the conversation. Arriving, the room assembles:
//            floor, then furniture rising, then walls dropping in, then
//            the people.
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
import { buildWalkGrid, findFloorAt, moveWithCollision, keepClear, createProbe, placeGroups, nearestCell, bestViewpoint, mainFloorMask, roomViewpoint, gridCacheKey, partsView, clearCells } from './walkGrid.js';
import { createFloorMapOverlay } from './floorMapOverlay.js';
import { applyAssetOverrides } from './assetOverrides.js';
import { figureBounds, fitSprite } from './spriteFit.js';
import { fitSimilarity, mapHeading, hallwayFit } from './mapFit.js';
import { room3dStore, roomCfg } from './room3dConfig.js';
import { createReticle } from './reticle.js';
import { createPauseMenu } from './pauseMenu.js';
import { buildBlockMeshes, disposeBlockMeshes } from './blocks.js';
import { keysWithinEarshot } from '../roomPresence.js';
import { getTopSkippable, skipTopSequence } from '../../core/skip/skipRegistry.js';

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
// Turning, from the THH footage: about a second for a quarter turn, eased
// in and out rather than snapping. The Turn speed setting scales both.
const MOUSE_TURN = 0.0022;       // rad per pixel of mouse movement (hallways)
const KEY_TURN = 1.7;            // rad/s with the arrow keys (hallways)
const TURN_TAU = 0.028;          // s: just enough easing to take the edge off, no felt delay
// The game never lets the camera near a wall; keep this much room.
const WALL_GAP_M = 0.45;
const KEY_PAN = 0.7;             // rad/s with WASD/arrows (rooms)
const HALL_PITCH = -0.06;        // hallways look level, a touch down
const HALL_LOOK_UP = 0.14;       // rad the mouse may tilt the view up from there
const HALL_LOOK_DOWN = 0.42;     //   and down (enough to point at Monokuma)
const MOUSE_PITCH = 0.0016;      // rad per pixel, a little stiffer than turning
const HOST_RISE_MS = 600;        // hosts come up through the floor (2D: dgn-host-rise)
// Arriving in a room: once it has assembled, the people there fade in, one
// just after another (as in the game, rather than all at once).
const APPEAR_MS = 480;
const APPEAR_STAGGER_MS = 110;
const SHADOW_LEAD_MS = 160;       // the shadow is down first, then the figure
// People's shadows: their own picture laid on the floor, dark and see-through,
// falling away from the camera a little to one side (as the game draws them).
const SHADOW_OPACITY = 0.32;
const SHADOW_LEN = 0.45;          // shadow length, as a share of their height
const SHADOW_SKEW = 0.55;         // rad off straight away from the camera
const HOST_SINK_MS = 380;
const ARRIVE_NEAR_M = 2.4;       // called-in people stand this far in front of you
const ROOM_ARRIVE_M = 5;
const CORPSE_LEN_M = 1.8;        // a corpse sprite's width in the room         // in a room, this far in front of its camera
const ROOM_PITCH = -0.08;        // and nearly level
const PITCH_LIMIT = 35 * Math.PI / 180;
const DOOR_REACH_M = 4.5;
const AIM_PERSON_M = 6;          // hallways: how far away you can point at someone
const MEMBER_GAP_M = 0.7;
const CROWD_MIN = 4;             // groups this big stand bunched up, not in a line
const CROWD_GAP_M = 0.75;        // how close people in a bunch stand
// Rooms pan a short way around their fixed view, like the game.
// Most a room pans from its fixed view; each room's own limits are tighter
// where panning further would show past the edge of the model.
const ROOM_PAN_YAW = 0.3;
const ROOM_PAN_DOWN = 0.12;
const ROOM_PAN_UP = 0.25;        // enough to see the ceiling and its lamps
const EDGE_ZONE = 0.06;          // share of the screen at each edge that pans
const EDGE_PAN_SPEED = 0.9;      // rad/s at the very edge
const NOTICE_MS = 2000;
const PREPARE_TIMEOUT_MS = 60000;   // longest the cover waits for a room's spots

// The loading cover's spinner: a revolver's cylinder seen end on, six
// chambers round the centre pin, flutes between them.
export const CYLINDER_SVG = `<svg viewBox="-50 -50 100 100">
  <circle r="46" fill="#f6c81f"/>
  <circle r="46" fill="none" stroke="#7a5a00" stroke-width="3"/>
  ${[0, 60, 120, 180, 240, 300].map(a => `<g transform="rotate(${a})"><circle cy="-27" r="11.5" fill="#000"/><circle cy="-27" r="11.5" fill="none" stroke="#7a5a00" stroke-width="2"/><path d="M -4 -45.5 Q 0 -38 4 -45.5" fill="#000" transform="rotate(30)"/></g>`).join('')}
  <circle r="8" fill="#7a5a00"/>
  <circle r="3.5" fill="#000"/>
</svg>`;

const isTyping = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

// deps:
//   extensionFolderPath
//   getSettingsRoot() -> extension_settings[ext]
//   saveSettings()
//   getPinById(id), getFloorPins(hubPin) -> room pins a hallway's doors may lead to
//   onEnterDoor(pin, door)      enter a room from a hallway door (door: its cfg, with its sounds)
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
    let turnLag = 0;                    // hallway turn still to be eased in (rad)
    const player = { pos: null };       // hallway feet position (Vector3)
    const hallwayMemory = new Map();    // hub pin id -> { pos: [x,y,z], yaw }
    let pendingSpawnFrom = null;        // room pin id we exited from
    let examining = false;              // a spot's narration is under way
    let asideHold = false;              // a VN aside is up: the mouse stays, M1 moves it on
    let spotsBusy = false;              // the room's spots are being made again
    // Examining or rebuilding spots: the room takes no clicks and its view
    // holds still (no edge or key panning, the cursor stays put).
    const roomFrozen = () => examining || spotsBusy;
    // Rooms gone through by a room's door (dining hall -> kitchen), newest
    // last: R in a room walks back the way you came. Cleared in a hallway.
    let roomTrail = [];                 // [{ from: pinId, to: pinId }]
    // A door just used (gone through, or just come out of, facing it): its
    // hover sound stays off until you've walked or turned away from where
    // you stood and the cursor is off it. The cursor still targets it.
    let quietDoor = null;               // { id, pos: Vector3 | null, yaw }
    function quietenDoor(id) { quietDoor = id ? { id, pos: player.pos ? player.pos.clone() : null, yaw } : null; }
    // The door in reach straight ahead, on the side it opens onto.
    function facingDoor() {
        if (!current?.hallway || !player.pos) return null;
        const u = current.u, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        let best = null;
        for (const door of current.cfg.doors) {
            const dx = door.pos[0] - player.pos.x, dz = door.pos[2] - player.pos.z;
            const d = Math.hypot(dx, dz);
            if (d > DOOR_REACH_M * u * 1.5 || (best && d >= best.d)) continue;
            if (dx * door.normal[0] + dz * door.normal[1] > 0) continue;
            if (d > 1e-6 && (dx * fx + dz * fz) / d < Math.cos(0.7)) continue;
            best = { id: door.id, d };
        }
        return best;
    }
    function releaseQuietDoor() {
        if (!quietDoor || !current?.hallway || !player.pos) return;
        if (!quietDoor.pos) { quietDoor.pos = player.pos.clone(); quietDoor.yaw = yaw; return; }
        const moved = Math.hypot(player.pos.x - quietDoor.pos.x, player.pos.z - quietDoor.pos.z) > 0.4 * current.u;
        const dy = Math.atan2(Math.sin(yaw - quietDoor.yaw), Math.cos(yaw - quietDoor.yaw));
        if ((moved || Math.abs(dy) > 0.35) && aim?.door?.id !== quietDoor.id) quietDoor = null;
    }
    // Run once the next arrival has finished showing (a room: when it has
    // assembled; a hallway: when the cover lifts). For the door-close sound.
    let arrivalCb = null;
    function afterArrival(fn) { arrivalCb = typeof fn === 'function' ? fn : null; }
    function flushArrival() {
        const fn = arrivalCb;
        arrivalCb = null;
        if (fn) { try { fn(); } catch { /* sfx is non-critical */ } }
    }
    let pendingSpawnOut = false;
    let appliedSpawnKey = null;         // the last show()'s spawnFrom, already used        //   true: we came *out* of that door (stairs), so face away
    const keys = new Set();
    let looking = null;                 // { x, y } while dragging to look
    let dragging = null;                // edit-mode group drag
    let editing = false;                // the 3D toolbar's edit state
    let panLimits = { left: ROOM_PAN_YAW, right: ROOM_PAN_YAW, up: ROOM_PAN_UP, down: ROOM_PAN_DOWN };
    let baseYaw = 0;                    // a room's fixed view, which panning
    let basePitch = 0;                  //   stays near
    let edge = { x: 0, y: 0 };          // edge-pan direction (-1..1 each)
    let pointer = null;                 // last pointer position over the room
    let build = null;                   // room entrance animation state
    let noticeUntil = 0;                // NOTICE rings showing until (ms)
    let mapOpen = false;                // hallway floor map (Tab)
    let entering = null;                // door push-in before entering
    let activeDoor = null;              // the door you're facing up close
    let vcur = null;                    // rooms: the on-screen cursor while captured
    let vHover = null;                  // element under it
    let reticle = null;                 // the gear cursor (both modes)
    let talkLock = false;               // a conversation holds the view still
    let talk = null;                    // { key, onEnd, el, heard, cast, sides } while talking
    let aim = null;                     // hallways: what the centre cursor is on
    let blockMeshes = null;             // the player's walls and floor patches
    let unlockedAt = 0;
    let lockWatch = 0;
    let freeing = false;                // we asked for the mouse back (not Esc)
    let pause = null;                   // the Esc menu, while open
    let lastShownId = null;             // the last place shown (refresh keeps it)
    let shownAt = 0;                    // when this place was shown
    let actorsPinId = null;             // the place the actors were laid out for
    const floorMap = createFloorMapOverlay({ getState: () => deps.getFloorMap?.(), getHere: () => deps.getLocationId?.() });

    // actors: key -> { key, gid, url, heightCm, customScale, mesh, aspect }
    const actors = new Map();
    let groupSpots = new Map();         // gid -> [x, y, z]
    let lastActorSig = '';
    // Bodies lying in the room (a victim's corpse sprite): key -> { mesh,
    // url, aspect, spot }. Scenery: no click proxy, never in a talk.
    const corpses = new Map();
    const corpseSpots = new Map();      // `${pinId}|${key}` -> [x, y, z], so a body stays put
    const viewListeners = new Set();     // examine mode, while open
    // Examine spots (rooms): [{ id, label, examined, point: [x, y, z] }],
    // pinned to the model; hovered and clicked with the room's cursor.
    let spots = [];
    let spotPinId = null;               // the room they belong to
    let spotHandlers = {};              // { onExamine(spot) }
    let spotAdding = false;             // edit mode: the next click places one
    let spotDrag = null;                // edit mode: { id, moved, x0, y0 }
    let ringAnchors = [];               // NOTICE rings: [{ el, kind, sprite?, point? }]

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

        // The faster GPU where there are two (laptops): walking redraws the
        // whole room every frame.
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
        resScale = startScale();
        renderer.setPixelRatio(resScale);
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
        window.addEventListener('mousedown', onMiddleDown, true);
        window.addEventListener('wheel', onEditWheel, { capture: true, passive: false });
        window.addEventListener('auxclick', onMiddleDown, true);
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
        if (talk) endTalk();
        document.body.classList.remove('dangan-r3d-examining');
        if (editing) { editing = false; try { deps.onEditChange?.(false); } catch { /* ignore */ } }
        disposed = true;
        cancelAnimationFrame(rafId);
        rafId = 0;
        layer?.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointerdown', onAnyPointerDown, true);
        window.removeEventListener('mousedown', onMiddleDown, true);
        window.removeEventListener('wheel', onEditWheel, { capture: true });
        window.removeEventListener('auxclick', onMiddleDown, true);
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
        for (const a of actors.values()) { a.mesh?.material?.dispose(); a.shadow?.material?.dispose(); }
        actors.clear();
        for (const c of corpses.values()) c.mesh?.material?.dispose();
        corpses.clear();
        disposeBlockMeshes(blockMeshes);
        blockMeshes = null;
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
        pause?.close({ silent: true });
        pause = null;
        if (document.pointerLockElement) { freeing = true; document.exitPointerLock?.(); }
        document.removeEventListener('pointerlockchange', onLockChange);
        setBodyMode(null);
        probe = null;
        keys.clear();
    }

    // ── Performance check ────────────────────────────────────────────────
    // Turns the view for a moment as it is, then with each part switched
    // off in turn, and shows the frame times side by side: whatever makes
    // the big difference is what slows walking down on this machine.
    let perf = null;     // { samples: [], skipDraw }
    async function perfCheck() {
        if (!current || perf) return;
        if (editing) toggleEditing();
        release();
        const body = document.body.classList;
        const variants = [
            ['Page alone (3D standing still)', () => { perf.idle = true; }, () => { perf.idle = false; }],
            ['Turning, as it is', () => {}, () => {}],
            ['Walking, as it is', () => { perf.walk = true; }, () => { perf.walk = false; keys.delete('w'); }],
            ['Walking, without the cursor and room buttons', () => body.add('dangan-r3d-perf-noui'), () => body.remove('dangan-r3d-perf-noui')],
            ['Walking, without the floor map', () => floorMap.hide(), () => syncFloorMap()],
            ['Walking, without the overworld layer', () => body.add('dangan-r3d-perf-noow'), () => body.remove('dangan-r3d-perf-noow')],
            ['Walking, with nothing over the 3D view', () => body.add('dangan-r3d-perf-bare'), () => body.remove('dangan-r3d-perf-bare')],
            ['Walking, 3D at very low resolution', () => { renderer.setPixelRatio(0.35); onResize(); }, () => { renderer.setPixelRatio(resScale); onResize(); }],
            ['Walking, 3D not drawn at all', () => { perf.skipDraw = true; }, () => { perf.skipDraw = false; }],
        ];
        const yaw0 = yaw;
        const rows = [];
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        deps.toast?.('info', 'Checking 3D performance (about 15 seconds)…');
        const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
        for (const [vi, [name, on, off]] of variants.entries()) {
            perf = { samples: [], walkMs: [], renderMs: [], scriptMs: [], skipDraw: false, walk: vi >= 3, idle: false };
            on();
            if (perf.idle) {
                // Just the page's own frame rate, with our loop not running.
                const xs0 = [];
                await new Promise((res) => { let last = 0; const t0 = performance.now(); const f = (t) => { if (last) xs0.push(t - last); last = t; if (t - t0 < 1600) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
                perf.samples = xs0;
            } else {
                wake();
                await wait(350);
                perf.samples = []; perf.walkMs = []; perf.renderMs = []; perf.scriptMs = [];
                await wait(1600);
            }
            const xs = perf.samples.slice().sort((a, b) => a - b);
            const walkMs = avg(perf.walkMs), renderMs = avg(perf.renderMs), scriptMs = avg(perf.scriptMs);
            off();
            perf = null;
            keys.delete('w');
            const med = xs.length ? xs[xs.length >> 1] : NaN;
            const p90 = xs.length ? xs[Math.floor(xs.length * 0.9)] : NaN;
            rows.push({ name, med, p90, fps: 1000 / med, walkMs, renderMs, scriptMs });
            if (disposed || !current) return;
        }
        yaw = yaw0;
        wake();
        console.table(rows.map(r => ({ test: r.name, 'ms/frame': r.med.toFixed(1), 'slow frames (ms)': r.p90.toFixed(1), fps: r.fps.toFixed(0) })));
        showPerf(rows);
    }
    function showPerf(rows) {
        document.getElementById('dangan-r3d-perf')?.remove();
        const base = rows.find(r => r.name.startsWith('Walking'))?.med || rows[0]?.med || 1;
        const box = document.createElement('div');
        box.id = 'dangan-r3d-perf';
        const text = rows.map(r => `${r.name}: ${r.med.toFixed(1)} ms/frame (${r.fps.toFixed(0)} fps), slow frames ${r.p90.toFixed(1)} ms; our script ${r.scriptMs.toFixed(2)} ms (walking ${r.walkMs.toFixed(2)}, drawing ${r.renderMs.toFixed(2)})`).join('\n');
        box.innerHTML = `<div class="dangan-r3d-perf-title">3D PERFORMANCE</div>
            <table>${rows.map(r => `<tr class="${r.med < base * 0.75 ? 'is-big' : ''}"><td>${escapeHtml(r.name)}</td><td>${r.med.toFixed(1)} ms</td><td>${r.fps.toFixed(0)} fps</td><td title="Our own script per frame: walking + drawing">${r.scriptMs ? r.scriptMs.toFixed(1) + ' ms ours' : ''}</td></tr>`).join('')}</table>
            <div class="dangan-r3d-perf-note">Highlighted: switching that part off made frames much quicker. Copy this and send it over.</div>
            <div class="dangan-r3d-perf-btns"><button type="button" data-a="copy">Copy results</button><button type="button" data-a="close">Close</button></div>`;
        box.addEventListener('click', (e) => {
            const a = e.target.closest('[data-a]')?.dataset.a;
            if (a === 'copy') navigator.clipboard?.writeText(text).then(() => deps.toast?.('success', 'Copied.')).catch(() => {});
            if (a === 'close') box.remove();
        });
        document.body.appendChild(box);
    }

    // ── Resolution ───────────────────────────────────────────────────────
    // The 3D quality setting caps how many pixels a frame draws. Auto starts
    // at the screen's density (at most 1.5) and steps down while frames run
    // slow, back up when they're quick again: walking stays smooth on a weak
    // GPU at the cost of a softer picture.
    let resScale = 1;
    let frameEma = 16;
    let slowFrames = 0, fastFrames = 0;
    function qualityMax() {
        const dpr = window.devicePixelRatio || 1;
        const q = store().quality || 'auto';
        if (q === 'high') return Math.min(dpr, 2);
        if (q === 'balanced') return Math.min(dpr, 1);
        if (q === 'low') return Math.min(dpr, 0.7);
        return Math.min(dpr, 1.5);
    }
    function startScale() { return qualityMax(); }
    function adaptResolution(frameMs) {
        if (!renderer || (store().quality || 'auto') !== 'auto') return;
        frameEma += (Math.min(frameMs, 100) - frameEma) * 0.1;
        const max = qualityMax();
        if (frameEma > 21) { slowFrames++; fastFrames = 0; } else if (frameEma < 15) { fastFrames++; slowFrames = 0; } else { slowFrames = fastFrames = 0; }
        let next = resScale;
        if (slowFrames > 20 && resScale > 0.55) next = Math.max(0.55, resScale * 0.85);
        else if (fastFrames > 120 && resScale < max) next = Math.min(max, resScale * 1.1);
        if (next !== resScale) {
            resScale = next;
            slowFrames = fastFrames = 0;
            renderer.setPixelRatio(resScale);
            onResize();
        }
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
    function turnScale() {
        const v = Number(store().turnSpeed);
        return v > 0 ? v : 1;
    }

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
    //   spawnFrom   a pin id whose door in this hallway you appear at, having
    //               just come out of it (stairs from another floor, or a
    //               transition pin shown inside its parent's hallway)
    async function show(pin, { quiet = false, spawnFrom = null } = {}) {
        const ref = String(pin?.model || '').trim();
        if (!pin || !ref) { hide(); return false; }
        // The overworld re-renders often; place you at the door only on the
        // render that arrives there, not on every one after.
        const spawnKey = spawnFrom ? `${pin.id}|${spawnFrom}` : null;
        const freshSpawn = !!spawnKey && spawnKey !== appliedSpawnKey;
        if (freshSpawn) spawnAtDoor(spawnFrom);
        appliedSpawnKey = spawnKey;
        if (current?.pin?.id === pin.id && current.ref === ref && !disposed) {
            // Same hallway, new door to stand at (this call's spawnFrom). A
            // spawn set by a door on the way to another floor is left for
            // that floor's hallway.
            if (freshSpawn && pendingSpawnFrom) {
                if (current.hallway && current.cfg.doors.some(d => d.targetPinId === pendingSpawnFrom)) { placeCamera(); wake(); }
                else spawnAtDoor(null);
            }
            flushArrival();
            return true;
        }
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
            setCeilingCap(model, box, cfg);
            const floorY = Number.isFinite(info.floorY) ? info.floorY : box.min.y;
            const floorMask = mainFloorMask(grid, floorY, u);
            // A new hallway opens with the floor map shown or not, as set.
            if (info.hallway && lastShownId !== pin.id) mapOpen = store().showMapOnArrival === true;
            if (lastShownId !== pin.id) shownAt = performance.now();
            lastShownId = pin.id;
            current = { pin, ref, model, u, hallway: info.hallway, grid, box, cfg, floorY, floorMask, mask: floorMask };
            if (info.hallway) roomTrail = [];
            setBodyMode(info.hallway ? 'hallway' : 'room');
            // Arriving in a room with the mouse still captured: its cursor
            // starts in the middle, shown at once.
            if (!info.hallway && isLocked()) vcur = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
            resetParts(model);
            probe = createProbe(THREE, model);
            syncBlocks();
            syncAssets();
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
            if (spotPinId !== pin.id) { spots = []; spotPinId = null; spotAdding = false; }
            lastActorSig = '';
            renderUi();
            layer.classList.add('is-ready');
            wake();
            // A room that still needs its examine spots keeps the loading
            // cover up while they're made (from a picture of the whole room,
            // so before the entrance animation takes it apart).
            if (covering && !info.hallway && deps.prepareRoom) {
                await nextPaint();
                if (token !== showToken) return false;
                try {
                    await Promise.race([deps.prepareRoom(pin), new Promise(r => setTimeout(r, PREPARE_TIMEOUT_MS))]);
                } catch (err) {
                    console.warn('[3D rooms] preparing the room', err);
                }
                if (token !== showToken) return false;
            }
            if (arriving && !info.hallway) startBuild(model, floorY);
            if (!info.hallway && !build) requestAnimationFrame(() => { if (token === showToken) roomReady(); });
            // Lift the cover once the room has been drawn; the entrance
            // animation starts as it fades.
            if (covering) requestAnimationFrame(() => requestAnimationFrame(() => {
                if (token !== showToken) return;
                if (build) build.t0 = performance.now();
                hideCover();
                wake();
                // A hallway has no entrance animation: the door shuts as it
                // comes into view.
                if (info.hallway) setTimeout(() => { if (token === showToken) flushArrival(); }, 350);
            }));
            else if (info.hallway) flushArrival();
            return true;
        } catch (err) {
            hideCover();
            flushArrival();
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
            coverEl.innerHTML = `<div class="dangan-r3d-spinner" aria-hidden="true">${CYLINDER_SVG}</div>`;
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
        flushArrival();
        hideCover();
        ++showToken;
        appliedSpawnKey = null;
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
                    // Just outside the door, facing it, as the game leaves you
                    // out of a room; coming up or down stairs you face away.
                    const nx = door.normal[0] || 0, nz = door.normal[1] || 0;
                    const out = pendingSpawnOut ? 1.0 : 1.4;
                    pos = [door.pos[0] + nx * out * u, door.pos[1], door.pos[2] + nz * out * u];
                    face = pendingSpawnOut ? Math.atan2(-nx, -nz) : Math.atan2(nx, nz);
                }
            }
            pendingSpawnFrom = null;
            pendingSpawnOut = false;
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
            keepClear(probe, player.pos, u, WALL_GAP_M);
            yaw = face ?? 0;
            turnLag = 0;
            pitch = HALL_PITCH;
            // Arriving facing a door (out of a room, however you left it):
            // its hover sound waits.
            quietenDoor(facingDoor()?.id);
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
                if (!probe.cast(pos[0], pos[1], pos[2], dx, dy, dz, 80 * current.u) && !hitsCap(pos, dx, dy, dz)) n++;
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

    // Would a ray from pos reach the ceiling cap (which the probe can't see)?
    function hitsCap(pos, dx, dy, dz) {
        if (!capMesh || dy <= 1e-4) return false;
        const t = (capMesh.position.y - pos[1]) / dy;
        if (!(t > 0)) return false;
        const p = capMesh.geometry.parameters;
        const x = pos[0] + dx * t - capMesh.position.x, z = pos[2] + dz * t - capMesh.position.z;
        return Math.abs(x) <= p.width / 2 && Math.abs(z) <= p.height / 2;
    }

    // The player's walls and floor patches (set in the diorama): drawn when
    // visible, solid to walk into either way.
    // This room's changed pictures (diorama ASSETS): the model may be shared
    // with other rooms, so it's set right for this one each time.
    function syncAssets() {
        if (!current?.model || !THREE) return;
        applyAssetOverrides(THREE, current.model, current.cfg.assets, { onLoad: () => wake() });
        wake();
    }

    function syncBlocks() {
        disposeBlockMeshes(blockMeshes);
        blockMeshes = null;
        if (!current || !scene || !THREE) return;
        const list = current.cfg.blocks || [];
        if (list.length) {
            blockMeshes = buildBlockMeshes(THREE, list);
            scene.add(blockMeshes);
        }
        probe?.setExtra?.(blockMeshes ? blockMeshes.children : []);
    }

    // ── Ceiling cap ──────────────────────────────────────────────────────
    // Rips often leave parts of a ceiling open. A flat plane just under the
    // top of the model, facing down, covers that from below. It is black, as
    // THH's ceilings read in every hallway and room (the rip's own beams,
    // trim and lamps stay drawn in front of it); a room's 3D settings can
    // tint it or turn it off. It is rendering only: not part of the model,
    // so the ray probe and walk grid never see it (voidShare asks hitsCap).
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

    function setCeilingCap(model, box, cfg) {
        if (capMesh) { scene.remove(capMesh); capMesh.geometry.dispose(); capMesh.material.dispose(); capMesh = null; }
        const sx = box.max.x - box.min.x, sz = box.max.z - box.min.z;
        if (!(sx > 0 && sz > 0)) return;
        const geo = new THREE.PlaneGeometry(sx * 1.2, sz * 1.2);
        // Face down (normal -Y) so it is seen from below only.
        geo.rotateX(Math.PI / 2);
        const cap = cfg?.ceiling || null;
        if (cap?.cap === false) return;
        const color = cap?.color === 'auto' ? averageCeilingColor(model) : new THREE.Color(cap?.color || '#050505');
        const mat = new THREE.MeshBasicMaterial({ color, side: THREE.FrontSide });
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
        const sig = JSON.stringify(list.map(a => [a.key, a.gid, a.url, a.heightCm, a.customScale, a.pos3d, !!a.isHost]));
        if (sig === lastActorSig) { wake(); return; }
        lastActorSig = sig;
        // Whoever turns up while you're already here (called in, a host)
        // isn't part of the room as you found it.
        const settled = performance.now() - shownAt > 1500 && actorsPinId === current.pin.id;
        actorsPinId = current.pin.id;
        const keep = new Set(list.map(a => a.key));
        for (const [k, a] of actors) {
            if (keep.has(k)) continue;
            // Someone walking out of a room you're in fades away, as people
            // fade in when you arrive; anyone else just goes.
            const seen = settled && !build && a.mesh.visible && !a.sunk && !a.isHost && !reducedMotion();
            if (seen) {
                if (a.anim?.kind !== 'vanish') a.anim = { kind: 'vanish', t0: performance.now() };
                continue;
            }
            dropActor(k, a);
        }
        for (const a of list) {
            let act = actors.get(a.key);
            // Back before they'd faded out: they stay.
            if (act?.anim?.kind === 'vanish') act.anim = null;
            if (!act) {
                const mat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.5, depthWrite: true, side: THREE.DoubleSide });
                const mesh = new THREE.Mesh(planeGeo, mat);
                mesh.visible = false;
                castGroup.add(mesh);
                // Their shadow: the same picture, black and see-through, on the floor.
                const shadow = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({
                    color: 0x000000, transparent: true, opacity: SHADOW_OPACITY, alphaTest: 0.02, depthWrite: false, side: THREE.DoubleSide,
                }));
                shadow.visible = false;
                shadow.renderOrder = -1;
                castGroup.add(shadow);
                act = { key: a.key, mesh, shadow, aspect: 0.5 };
                actors.set(a.key, act);
            }
            Object.assign(act, { gid: a.gid, heightCm: a.heightCm, customScale: a.customScale || 1, pos3d: a.pos3d || null, isHost: !!a.isHost });
            // A host coming on stage rises through the floor, from the
            // moment their sprite is first drawn (or as far in as 2D is).
            if (a.isHost && a.enterMs != null && !act.anim && !act.risen) {
                act.anim = { kind: 'rise', t0: null, skip: Number(a.enterMs) || 0 };
            }
            act.risen = true;
            if (act.url !== a.url) {
                act.url = a.url;
                const want = a.url;
                loadTexture(THREE, renderer, want).then((tex) => {
                    if (disposed || act.url !== want) return;
                    act.mesh.material.map = tex;
                    act.mesh.material.needsUpdate = true;
                    act.shadow.material.map = tex;
                    act.shadow.material.needsUpdate = true;
                    const img = tex.image;
                    if (img?.width && img?.height) act.aspect = img.width / img.height;
                    act.bounds = spriteBounds(want, img);
                    act.mesh.visible = !build;
                    if (act.anim && act.anim.t0 == null) act.anim.t0 = performance.now() - act.anim.skip;
                    layoutActors();
                    wake();
                }).catch(() => {});
            }
        }
        // The class gathering by the red door (or the elevator): everyone
        // without a saved spot stands in one bunch, whoever they came with.
        const doorsHere = current.cfg.doors || [];
        const gathering = deps.isTrialGathering?.() && doorsHere.some(d => d.kind === 'trial' || d.kind === 'elevator');
        if (gathering) {
            for (const a of actors.values()) if (!a.pos3d && !a.isHost) a.gid = '__gather';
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
        const fresh = placeGroups(current.grid, [...groups.values()], { seed: current.pin.id, view, u: current.u, mask: current.mask });
        const before = groupSpots;
        groupSpots = new Map();
        // The investigation is over: by the red door, then (through it) by the elevator.
        const doors = current.cfg.doors || [];
        const gatherDoor = deps.isTrialGathering?.() ? (doors.find(d => d.kind === 'trial') || doors.find(d => d.kind === 'elevator')) : null;
        const gatherTaken = [];
        for (const g of groups.values()) {
            // The investigation is over: everyone waits by the red door.
            const atDoor = gatherDoor && !g.fixed ? spotNearDoor(gatherDoor, gatherTaken) : null;
            if (atDoor) { gatherTaken.push(atDoor); groupSpots.set(g.gid, atDoor); continue; }
            // Everyone already standing somewhere stays put.
            if (!g.fixed && before.has(g.gid)) { groupSpots.set(g.gid, before.get(g.gid)); continue; }
            // New arrivals (called in, walking in): just in front of you,
            // not wherever the room's layout would have had them.
            const near = !g.fixed && settled ? spotNearPlayer([...groupSpots.values(), ...fresh.values()]) : null;
            groupSpots.set(g.gid, near || fresh.get(g.gid));
        }
        layoutActors();
        wake();
    }

    // list: [{ key, url }]: the bodies lying in this room.
    function setCorpses(list) {
        if (!isActive() || !castGroup) return;
        const want = new Map((Array.isArray(list) ? list : []).filter(c => c?.key && c.url).map(c => [c.key, c]));
        for (const [k, c] of corpses) {
            if (want.has(k) && c.pinId === current.pin.id) continue;
            castGroup.remove(c.mesh);
            c.mesh.material.dispose();
            corpses.delete(k);
        }
        for (const [k, w] of want) {
            let c = corpses.get(k);
            if (!c) {
                const mat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.5, depthWrite: true, side: THREE.DoubleSide });
                const mesh = new THREE.Mesh(planeGeo, mat);
                mesh.visible = false;
                castGroup.add(mesh);
                c = { key: k, mesh, aspect: 2, pinId: current.pin.id, url: null };
                corpses.set(k, c);
            }
            if (c.url !== w.url) {
                c.url = w.url;
                const url = w.url;
                loadTexture(THREE, renderer, url).then((tex) => {
                    if (disposed || c.url !== url || !corpses.has(k)) return;
                    c.mesh.material.map = tex;
                    c.mesh.material.needsUpdate = true;
                    const img = tex.image;
                    if (img?.width && img?.height) c.aspect = img.width / img.height;
                    layoutCorpses();
                    wake();
                }).catch(() => {});
            }
        }
        layoutCorpses();
        wake();
    }

    function layoutCorpses() {
        if (!current?.grid) return;
        const u = current.u;
        let i = 0;
        for (const c of corpses.values()) {
            const memo = `${current.pin.id}|${c.key}`;
            let spot = corpseSpots.get(memo);
            if (!spot) {
                const view = current.hallway ? null : { pos: camera.position.toArray(), yaw: baseYaw, fovDeg: FOV, aspect: camera.aspect || 16 / 9 };
                const taken = [...groupSpots.values()].map(p => ({ gid: `taken:${p.join(',')}`, size: 1, fixed: [p[0], p[2]] }));
                const placed = placeGroups(current.grid, [...taken, { gid: c.key, size: 1, fixed: null }], { seed: `${current.pin.id}|corpse|${i}`, view, u, mask: current.mask });
                spot = placed.get(c.key) || null;
                if (spot) corpseSpots.set(memo, spot);
            }
            i += 1;
            if (!spot || !c.mesh.material.map) { c.mesh.visible = false; continue; }
            // About a body's length across, lying on the floor.
            const w = CORPSE_LEN_M * u * store().charScale;
            const h = w / Math.max(0.2, c.aspect || 2);
            c.mesh.scale.set(w, h, 1);
            c.mesh.position.set(spot[0], spot[1] + 0.01 * u, spot[2]);
            c.mesh.visible = !build;
        }
    }

    function dropActor(k, a) {
        castGroup.remove(a.mesh); a.mesh.material.dispose();
        if (a.shadow) { castGroup.remove(a.shadow); a.shadow.material.dispose(); }
        actors.delete(k);
    }

    // Faded-out actors go for good.
    function reapActors() {
        let gone = false;
        for (const [k, a] of actors) if (a.gone) { dropActor(k, a); gone = true; }
        return gone;
    }

    // A free floor spot 1.5 to 3.5 m in front of a door, clear of `taken`:
    // where the class waits by the red door.
    function spotNearDoor(door, taken = []) {
        if (!current?.grid) return null;
        const u = current.u;
        const nx = door.normal?.[0] || 0, nz = door.normal?.[1] || 0;
        const tx = -nz, tz = nx;
        for (const dist of [2, 1.5, 2.6, 3.2, 3.6]) {
            for (const side of [0, 0.9, -0.9, 1.8, -1.8]) {
                const x = door.pos[0] + (nx * dist + tx * side) * u, z = door.pos[2] + (nz * dist + tz * side) * u;
                const c = nearestCell(current.grid, x, z);
                if (!c || Math.hypot(c[0] - x, c[2] - z) > 0.7 * u) continue;
                const idx = current.grid.cells.indexOf(c);
                if (current.mask && idx >= 0 && !current.mask[idx]) continue;
                if (taken.some(t => Math.hypot(t[0] - c[0], t[2] - c[2]) < 1.1 * u)) continue;
                return [c[0], c[1], c[2]];
            }
        }
        return null;
    }

    // Moved within the room you're in: they fade in again where they now stand.
    function reappear(keys) {
        const now = performance.now();
        for (const k of keys || []) {
            const a = actors.get(k);
            if (a && !a.isHost) a.anim = { kind: 'appear', t0: now };
        }
        wake();
    }

    // The red door in any room's model: { pinId, door }, or null.
    function findTrialDoor() {
        for (const [pinId, r] of Object.entries(store().rooms || {})) {
            const door = (r?.doors || []).find(d => d?.kind === 'trial' && d.targetPinId);
            if (door) return { pinId, door };
        }
        return null;
    }

    // A free spot a couple of metres in front of you, in sight, clear of
    // the others: where someone you called in walks up to.
    // In a room (fixed camera) it's in front of the camera, a little further
    // out so they're seen whole, near the middle of what you're looking at.
    function spotNearPlayer(taken) {
        if (!probe || !current) return null;
        const inRoom = !current.hallway;
        if (!inRoom && !player.pos) return null;
        const u = current.u;
        const from = inRoom ? camera.position : player.pos;
        const eyeY = inRoom ? camera.position.y : player.pos.y + eyeM() * u;
        const dists = inRoom
            ? [ROOM_ARRIVE_M, ROOM_ARRIVE_M * 0.85, ROOM_ARRIVE_M * 1.25, ROOM_ARRIVE_M * 1.5, ROOM_ARRIVE_M * 0.7]
            : [ARRIVE_NEAR_M, ARRIVE_NEAR_M * 0.75, ARRIVE_NEAR_M * 1.4, ARRIVE_NEAR_M * 0.55];
        const offs = inRoom ? [0, 0.18, -0.18, 0.32, -0.32, 0.45, -0.45] : [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05];
        for (const dist of dists) {
            for (const off of offs) {
                const a = yaw + off;
                const x = from.x - Math.sin(a) * dist * u, z = from.z - Math.cos(a) * dist * u;
                const c = nearestCell(current.grid, x, z);
                if (!c || Math.hypot(c[0] - x, c[2] - z) > 0.6 * u) continue;
                const idx = current.grid.cells.indexOf(c);
                if (current.mask && idx >= 0 && !current.mask[idx]) continue;
                if (taken.some(t => Math.hypot(t[0] - c[0], t[2] - c[2]) < 1.1 * u)) continue;
                // In sight: nothing between your eyes and their chest.
                const dx = c[0] - from.x, dy = c[1] + 1.2 * u - eyeY, dz = c[2] - from.z;
                const len = Math.hypot(dx, dy, dz);
                const hit = probe.cast(from.x, eyeY, from.z, dx / len, dy / len, dz / len, len);
                if (hit && hit.distance < len - 0.3 * u) continue;
                return [c[0], c[1], c[2]];
            }
        }
        return null;
    }

    // Hosts entering or leaving: { dy (fraction of the plane's height),
    // sx, sy } for this moment; null once it's over.
    function actorAnim(a, now) {
        const an = a.anim;
        if (!an || an.t0 == null) return an ? { dy: -1.1, sx: 1, sy: 1 } : null;
        const t = now - an.t0;
        if (an.kind === 'appear') {
            if (t >= SHADOW_LEAD_MS + APPEAR_MS) { a.anim = null; return null; }
            const k = Math.min(1, Math.max(0, (t - SHADOW_LEAD_MS) / APPEAR_MS));
            return { dy: 0, sx: 1, sy: 1, op: k * k * (3 - 2 * k), shadowOp: Math.min(1, Math.max(0, t / SHADOW_LEAD_MS)) };
        }
        if (an.kind === 'vanish') {
            const k = Math.min(1, Math.max(0, t / APPEAR_MS));
            if (k >= 1) { a.gone = true; return { dy: 0, sx: 1, sy: 1, op: 0, shadowOp: 0 }; }
            const e = 1 - k * k * (3 - 2 * k);
            return { dy: 0, sx: 1, sy: 1, op: e, shadowOp: e };
        }
        if (an.kind === 'sink') {
            const k = Math.min(1, t / HOST_SINK_MS);
            if (k >= 1) { a.anim = null; a.sunk = true; }
            return { dy: -1.1 * k * k, sx: 1, sy: 1, shadowOp: 1 - k };
        }
        const bounce = document.body.classList.contains('dangan-host-bounce');
        const riseMs = bounce ? 400 : HOST_RISE_MS;
        if (t >= riseMs + (bounce ? 550 : 0)) { a.anim = null; return null; }
        if (t < riseMs) {
            // Up with a little overshoot (2D's cubic-bezier(0.2, 1.35, 0.4, 1)).
            const k = t / riseMs, c1 = bounce ? 0.6 : 1.4, c3 = c1 + 1;
            const e = 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2;
            return { dy: -1.1 * (1 - e), sx: 1, sy: 1 };
        }
        // Land squashed, spring up taller, dip, settle (dgn-host-bounce).
        const k = (t - riseMs) / 550;
        const sy = 1 - 0.16 * Math.exp(-5 * k) * Math.cos(k * Math.PI * 3.2);
        return { dy: 0, sx: 2 - sy, sy };
    }
    function actorsAnimating() {
        for (const a of actors.values()) if (a.anim) return true;
        return false;
    }

    // Dismissed hosts sink back through the floor, then go.
    function sinkActors(keys) {
        const now = performance.now();
        for (const k of keys || []) {
            const a = actors.get(k);
            if (a) a.anim = { kind: 'sink', t0: now };
        }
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
            const w = 128, h = Math.max(8, Math.round(128 * img.height / img.width));
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            const g = c.getContext('2d', { willReadFrequently: true });
            g.drawImage(img, 0, 0, w, h);
            b = figureBounds(g.getImageData(0, 0, w, h).data, w, h);
        } catch { /* cross-origin image: size by the whole image */ }
        boundsCache.set(url, b);
        return b;
    }

    function layoutActors(now = performance.now()) {
        if (!current) return;
        const byGroup = new Map();
        for (const a of actors.values()) {
            if (!byGroup.has(a.gid)) byGroup.set(a.gid, []);
            byGroup.get(a.gid).push(a);
        }
        for (const [gid, members] of byGroup) {
            const spot = groupSpots.get(gid);
            if (!spot) { members.forEach(m => { m.mesh.visible = false; }); continue; }
            // Members stand side by side across the line of sight; a big
            // group (the class gathering) stands bunched up on the floor
            // around the spot instead, so nobody ends up inside a wall.
            const toCam = Math.atan2(camera.position.x - spot[0], camera.position.z - spot[2]);
            const rx = Math.cos(toCam), rz = -Math.sin(toCam);
            const bunch = members.length >= CROWD_MIN ? crowdSpots(gid, spot, members.length) : null;
            if (bunch) members.sort((a, b) => String(a.key).localeCompare(String(b.key)));
            members.forEach((m, i) => {
                const off = (i - (members.length - 1) / 2) * MEMBER_GAP_M * current.u;
                const x = bunch?.[i] ? bunch[i][0] : spot[0] + rx * off;
                const z = bunch?.[i] ? bunch[i][2] : spot[2] + rz * off;
                const c = nearestCell(current.grid, x, z);
                const y = c && Math.hypot(c[0] - x, c[2] - z) < current.grid.cell * 1.5 ? c[1] : spot[1];
                // The figure is the character's height, feet on the floor
                // (a cropped sprite's cut sits at thigh height).
                // Hosts are whole figures, however squat (Monokuma touches
                // the image's bottom edge and is nearly as wide as tall: not
                // a cut-off bust to lift to thigh height).
                const bounds = m.isHost && m.bounds ? { ...m.bounds, cropped: false } : m.bounds;
                const fit = fitSprite(bounds, m.aspect || 0.5, actorHeight(m));
                const an = actorAnim(m, now);
                m.mesh.position.set(x, y + fit.lift + (an ? an.dy * fit.planeH : 0), z);
                m.mesh.scale.set(fit.planeW * (an ? an.sx : 1), fit.planeH * (an ? an.sy : 1), 1);
                // Fading in: the cut-out's alpha test drops while see-through
                // (at its usual 0.5 the figure would pop in halfway).
                // Where the shadow falls from (faceCamera lays it each frame).
                m.feet = [x, y, z];
                m.shadowFit = { w: fit.planeW, h: fit.planeH, lift: fit.lift };
                m.noShadow = !!bounds?.cropped;
                m.shadowOp = an?.shadowOp ?? (an?.op ?? 1);
                const op = an?.op ?? 1;
                if (m.mesh.material.opacity !== op) {
                    m.mesh.material.opacity = op;
                    m.mesh.material.alphaTest = op < 1 ? 0.02 : 0.5;
                }
                // The one you're talking to stands in the talk sprite instead.
                if (m.mesh.material.map) m.mesh.visible = !build && m.key !== talk?.key && !m.sunk;
            });
        }
    }

    // `n` free floor cells bunched around `spot`, nearest first, each a
    // step apart (cached: the layout runs every animated frame).
    const crowdCache = new Map();
    function crowdSpots(gid, spot, n) {
        const grid = current?.grid;
        if (!grid) return null;
        const key = `${current.pin.id}|${gid}|${spot.map(v => v.toFixed(2)).join(',')}|${n}`;
        if (crowdCache.has(key)) return crowdCache.get(key);
        const u = current.u;
        const gap = CROWD_GAP_M * u;
        const ok = current.mask || grid.standable;
        const near = [];
        grid.cells.forEach((c, i) => {
            if (ok && !ok[i]) return;
            const d = Math.hypot(c[0] - spot[0], c[2] - spot[2]);
            if (d <= 4 * u) near.push([d, c]);
        });
        near.sort((a, b) => a[0] - b[0]);
        const picked = [];
        for (const [, c] of near) {
            if (picked.length >= n) break;
            if (picked.every(p => Math.hypot(p[0] - c[0], p[2] - c[2]) >= gap)) picked.push(c);
        }
        // Not enough room: the rest squeeze in on the closest cells.
        for (const [, c] of near) {
            if (picked.length >= n) break;
            if (!picked.includes(c)) picked.push(c);
        }
        const out = picked.length ? picked.map(c => [c[0], c[1], c[2]]) : null;
        if (crowdCache.size > 64) crowdCache.clear();
        crowdCache.set(key, out);
        return out;
    }

    function faceCamera() {
        for (const c of corpses.values()) {
            c.mesh.rotation.set(0, Math.atan2(camera.position.x - c.mesh.position.x, camera.position.z - c.mesh.position.z), 0);
        }
        for (const a of actors.values()) {
            a.mesh.rotation.set(0, Math.atan2(camera.position.x - a.mesh.position.x, camera.position.z - a.mesh.position.z), 0);
            layShadow(a);
        }
    }

    // A person's shadow flat on the floor at their feet, falling away from
    // the camera a little to one side: the picture's bottom edge (below the
    // feet by the picture's padding) at the feet, its top along the floor.
    function layShadow(a) {
        const sh = a.shadow;
        if (!sh) return;
        const on = a.mesh.visible && !a.noShadow && !!a.feet && !!a.shadowFit && !!sh.material.map && (a.shadowOp ?? 1) > 0;
        if (sh.visible !== on) sh.visible = on;
        if (!on) return;
        const [x, y, z] = a.feet;
        const th = Math.atan2(camera.position.x - x, camera.position.z - z) + SHADOW_SKEW;
        const dx = -Math.sin(th), dz = -Math.cos(th);
        const { w, h, lift } = a.shadowFit;
        const back = lift * SHADOW_LEN;
        sh.position.set(x + dx * back, y + 0.01 * current.u, z + dz * back);
        // Lying flat (X), then turned to fall that way (Y): the picture's
        // up runs along (dx, dz).
        sh.rotation.set(-Math.PI / 2, th, 0, 'YXZ');
        sh.scale.set(w, h * SHADOW_LEN, 1);
        const op = SHADOW_OPACITY * (a.shadowOp ?? 1);
        if (sh.material.opacity !== op) sh.material.opacity = op;
    }

    // The overworld's own sprite element becomes an invisible click target
    // laid exactly over the 3D sprite. Inline !important beats every
    // overworld rule (positioned groups' translateX, pair overlaps, margins),
    // and clearing transforms on its ancestors keeps position: fixed
    // measured from the viewport. The overworld root is rebuilt on each
    // render, so none of this outlives 3D mode.
    const IMP = 'important';
    // Pinned once, then moved with a transform, and only when it actually
    // moved: these run every frame you walk, and style writes cost frames.
    function placeProxy(el, rect) {
        const st = el.style;
        if (!el.dataset.r3dPinned) {
            el.dataset.r3dPinned = '1';
            st.setProperty('position', 'fixed', IMP);
            st.setProperty('left', '0', IMP);
            st.setProperty('top', '0', IMP);
            st.setProperty('right', 'auto', IMP);
            st.setProperty('bottom', 'auto', IMP);
            st.setProperty('margin', '0', IMP);
            st.setProperty('transition', 'none', IMP);
        }
        const x = Math.round(rect.x), y = Math.round(rect.y), w = Math.round(rect.w), h = Math.round(rect.h);
        const k = `${x},${y},${w},${h}`;
        if (el._r3dRect !== k) {
            el._r3dRect = k;
            st.setProperty('transform', `translate(${x}px, ${y}px)`, IMP);
            st.setProperty('width', `${w}px`, IMP);
            st.setProperty('height', `${h}px`, IMP);
        }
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
    // Scratch vectors, reused every frame (no garbage while walking).
    let scratchA = null, scratchB = null;
    const tmpV = () => (scratchA ||= new THREE.Vector3());
    const viewV = () => (scratchB ||= new THREE.Vector3());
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
                    const view = viewV().copy(v).applyMatrix4(camera.matrixWorldInverse);
                    if (view.z > -camera.near) { behind = true; break; }
                    v.project(camera);
                    const sx = (v.x + 1) / 2 * w, sy = (1 - v.y) / 2 * h;
                    minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
                    minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
                }
                if (!behind && maxX > 0 && minX < w && maxY > 0 && minY < h) rect = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
            }
            // Kept for aiming, so it never has to ask the page for layout.
            a.rect = rect;
            a.el = el;
            if (rect) placeProxy(el, rect);
            if (groupEl) groupsSeen.set(groupEl, (groupsSeen.get(groupEl) || false) || !!rect);
            const vis = rect ? '' : 'hidden';
            if (el.style.visibility !== vis) el.style.visibility = vis;
        }
        for (const [g, any] of groupsSeen) if (g.classList.contains('is-offscreen') === any) g.classList.toggle('is-offscreen', !any);
        updateDoorLabels();
    }

    // ── Render loop ──────────────────────────────────────────────────────
    function render(now = performance.now()) {
        if (disposed || !current) return;
        stepBuild(now);
        if (actorsAnimating()) layoutActors(now);
        if (reapActors()) layoutActors(now);
        if (corpses.size) layoutCorpses();
        applyCamera();
        faceCamera();
        if (!perf?.skipDraw) renderer.render(scene, camera);
        updateProxies();
        updateRoomUi(now);
        updateReticle();
        if (current?.hallway && mapOpen) updateMapPlayer();
        for (const cb of viewListeners) { try { cb(); } catch { /* ignore */ } }
    }

    function animating() {
        return !!perf || !!looking || !!dragging || !!build || !!entering || !!turnLag || actorsAnimating()
            || (!!current && keys.size > 0)
            || (!current?.hallway && (edge.x || edge.y))
            || performance.now() < noticeUntil;
    }

    function tick(now) {
        rafId = 0;
        if (disposed) return;
        const dt = Math.min(100, lastNow ? now - lastNow : 16) / 1000;
        const tStart = perf ? performance.now() : 0;
        if (perf) {
            if (lastNow) perf.samples.push(now - lastNow);
            yaw += 0.9 * dt;          // keep the view moving, like walking
            if (perf.walk) keys.add('w'); else keys.delete('w');
        } else if (lastNow) adaptResolution(now - lastNow);
        lastNow = now;
        if (entering) { stepEnter(now); turnLag = 0; }
        else if (current?.hallway && keys.size) {
            const tw = perf ? performance.now() : 0;
            stepWalk(dt);
            if (perf) perf.walkMs.push(performance.now() - tw);
        }
        if (turnLag && current?.hallway && !entering) {
            const take = Math.abs(turnLag) < 1e-4 ? turnLag : turnLag * (1 - Math.exp(-dt / TURN_TAU));
            yaw += take;
            turnLag -= take;
        }
        else if (current && !current.hallway && keys.size && !build && !roomFrozen()) stepRoomKeys(dt);
        if (current && !current.hallway && (edge.x || edge.y) && !looking && !build && !roomFrozen()) {
            yaw -= edge.x * EDGE_PAN_SPEED * dt;
            pitch -= edge.y * EDGE_PAN_SPEED * 0.6 * dt;
            clampRoomView();
        }
        const tr = perf ? performance.now() : 0;
        render(now);
        if (perf) { const e = performance.now(); perf.renderMs.push(e - tr); perf.scriptMs.push(e - tStart); }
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

    const NOT_SCENE = 'button, a, input, textarea, select, label, [contenteditable], [role="button"], #dangan-expr-picker, #top-bar, #top-settings-holder, #sheld, #send_form, #dangan_monopad_panel, #dangan-room3d-ui, #dangan-examine, .popup, dialog, .dangan-ow-room-btn';
    function isSceneTarget(t) {
        if (!t || !layer) return false;
        if (t === layer || layer.contains(t)) return true;
        if (t.closest?.('#dangan-overworld.is-3d .dangan-ow-sprite')) return true;
        if (t.closest?.(NOT_SCENE)) return false;
        // Bare page or background behind everything.
        return t === document.body || t === document.documentElement || /^bg/.test(t.id || '');
    }

    function blockers() {
        // The Leave prompt and the Talk menu keep the mouse: the room's own
        // cursor (or, in hallways, the mouse moving up/down) works them.
        return !!document.querySelector('#dangan-examine, #dangan_monopad_panel.open, .popup:not([hidden]), dialog[open], #dangan-r3d-pause, .dangan-grab-modal, #dangan-diorama, #dangan-expr-picker.open')
            || isTyping(document.activeElement);
    }

    // A one-off line in the VN box (Monokuma's package, a gift's reply, the
    // room closing at night...): as while examining, the room keeps the
    // mouse and a left click moves the box on; walking waits. Not while
    // talking (the typing bar needs the mouse) or editing.
    function setAsideHold(on) {
        const next = !!on && !!current && !talk && !editing;
        if (next === asideHold) return;
        asideHold = next;
        keys.clear();
        // Without a recent click the browser may refuse; the next click on
        // the room then takes the mouse and moves the line on (onAnyPointerDown).
        if (asideHold && !isLocked()) capture(null);
        updateReticle();
        wake();
    }

    // Time passing (Pass Time, Sleep): the screen is black and the room
    // takes no input until it fades back in.
    let frozen = false;
    function setFrozen(on) {
        frozen = !!on;
        keys.clear();
        if (frozen) { closeLeave(); if (pause?.isOpen()) closePause(); release(); }
        wake();
    }

    function capture(at) {
        if (!layer || isLocked() || editing || !current || talk || frozen) return;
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
        if (!isLocked()) return;
        freeing = true;
        document.exitPointerLock?.();
    }

    // Capture phase on window: the click is caught even when the HUD or the
    // overworld sits over the 3D layer, without stopping it (a click on a
    // person still talks).
    function onAnyPointerDown(e) {
        if (spotsBusy) return;
        // The diorama over the view works its own mouse (a middle drag
        // orbits it): nothing here frees or captures the mouse meanwhile.
        if (document.getElementById('dangan-diorama')) return;
        // Middle click frees the mouse, or takes it back (Esc still frees it
        // too: browsers always let Esc out of a captured mouse).
        if (e.button === 1 && current && !editing) {
            e.preventDefault();
            if (pause?.isOpen()) { closePause(); capture({ x: e.clientX, y: e.clientY }); return; }
            if (isLocked()) release();
            else if (!blockers()) capture({ x: e.clientX, y: e.clientY });
            return;
        }
        if (!current || isLocked() || e.button !== 0) return;
        if (!isSceneTarget(e.target)) return;
        if (isTyping(document.activeElement)) document.activeElement.blur();
        capture({ x: e.clientX, y: e.clientY });
        // A line in the VN box: this click also moves it on.
        if (asideHold) deps.advanceAside?.();
    }

    // No autoscroll or paste on the middle button while exploring.
    function onMiddleDown(e) {
        if (e.button === 1 && current) e.preventDefault();
    }

    function onFocusIn(e) {
        if (isTyping(e.target)) release();
    }

    // Rebuild spots: editing ends and the mouse is captured again (this
    // click is the gesture that allows it), and as while examining nothing in
    // the room takes a click until it's done (the cylinder spins meanwhile).
    async function rebuildSpots() {
        if (spotsBusy || !deps.onSpotsRebuild) return;
        if (editing) toggleEditing();
        capture(null);
        spotsBusy = true;
        updateReticle();
        try { await deps.onSpotsRebuild(); }
        finally {
            spotsBusy = false;
            updateReticle();
        }
    }

    function onPointerDown(e) {
        if (spotsBusy || frozen) return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (editing && spotAdding && current && !current.hallway) {
            e.preventDefault();
            const p = surfaceAt(e.clientX / window.innerWidth * 100, e.clientY / window.innerHeight * 100);
            if (p) { setSpotAdding(false); openSpotForm({ point: p, x: e.clientX, y: e.clientY }); }
            return;
        }
        if (editing) {
            looking = { x: e.clientX, y: e.clientY };
            layer.classList.add('is-looking');
            wake();
            return;
        }
        if (!isLocked()) return;
        // Examining: a click moves the VN box on (the narration); nothing
        // else in the room takes clicks until it's done.
        if (examining || asideHold) { deps.advanceAside?.(); return; }
        // The Talk menu is open: a click picks (hallway: the selected one;
        // room: whatever the cursor is on, or closes it when that's not
        // the menu).
        const menu = document.getElementById('dangan-r3d-talkmenu');
        if (menu) {
            if (current?.hallway) menuKey('Enter');
            else if (vHover?.closest?.('#dangan-r3d-talkmenu')) clickVirtual();
            else menuKey('Escape');
            return;
        }
        if (current?.hallway) interact();
        else clickVirtual();
    }

    // Drive the Talk menu as its own keys do (overworldScene listens).
    function menuKey(key) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    }
    let menuScroll = 0;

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
            // Freed without us asking: Esc (browsers keep that key to
            // themselves while the mouse is captured), or the window lost
            // focus. Either way, the game pauses.
            const asked = freeing;
            freeing = false;
            if (!asked) onEscFree();
        }
        if (locked) freeing = false;
        updateCursorUi();
        wake();
    }

    // Esc, as the browser lets us see it: it closes whatever is open
    // (the Talk menu, the Leave prompt) and otherwise opens the pause menu.
    function onEscFree() {
        if (!current || disposed) return;
        // The browser kept that Escape to free the cursor: it still skips
        // an announcement that's playing, instead of pausing.
        if (skipTopSequence()) return;
        if (document.getElementById('dangan-r3d-talkmenu')) { menuKey('Escape'); return; }
        if (ui?.querySelector('.dangan-r3d-leave')) { closeLeave(); return; }
        if (talk || editing || perf || entering) return;
        if (document.querySelector('#dangan-examine, #dangan_monopad_panel.open, .popup:not([hidden]), dialog[open], .dangan-grab-modal')) return;
        openPause();
    }

    // ── Rooms: the on-screen cursor ──────────────────────────────────────
    // Only the scene's own elements: people and the room buttons
    // (#dangan-overworld), our NOTICE/EXIT/toolbar, examine mode. SillyTavern's
    // top bar, drawers and chat capsule never get hover or clicks from it.
    const SCENE_UI = '#dangan-overworld, #dangan-room3d-ui, #dangan-examine, #dangan-r3d-talkmenu';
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
        if (!vcur || spotsBusy) return;
        const el = elementUnder(vcur.x, vcur.y);
        // A spot, when the cursor isn't on a person or a button.
        if (!el?.closest?.('.dangan-ow-sprite, button, a, [role="button"], #dangan-r3d-talkmenu')) {
            const d = roomDoorAt(vcur.x, vcur.y);
            if (d) { enterDoor(d, { x: vcur.x, y: vcur.y }); return; }
            const s = spotAt(vcur.x, vcur.y);
            if (s) { examineSpotAt(s, vcur.x, vcur.y); return; }
        }
        if (!el) return;
        fire(el, 'mousedown', vcur.x, vcur.y);
        fire(el, 'mouseup', vcur.x, vcur.y);
        if (typeof el.click === 'function' && el.closest('button, a, [role="button"]')) el.closest('button, a, [role="button"]').click();
        else fire(el, 'click', vcur.x, vcur.y);
    }

    // A sprite proxy's shown name (masked until introduced).
    function spriteName(el) {
        return el?.querySelector?.('.dangan-ow-sprite-img')?.alt || el?.dataset?.name || '';
    }

    function updateReticle() {
        if (!reticle) return;
        const locked = isLocked();
        if (!current || editing || entering || build || talkLock || examining || asideHold || spotsBusy) { reticle.update({ visible: false }); return; }
        if (current.hallway) {
            const w = window.innerWidth, h = window.innerHeight;
            let target = null;
            if (aim?.kind === 'person') target = { kind: 'person', id: aim.key, label: spriteName(aim.el) };
            else if (aim?.kind === 'door') {
                const pin = deps.getPinById?.(aim.door.targetPinId);
                target = { kind: 'door', id: aim.door.id, label: aim.door.label || pin?.label || 'Door' };
            }
            reticle.update({ visible: true, dim: !locked, x: w / 2, y: h / 2, target });
            return;
        }
        if (!locked || !vcur) { reticle.update({ visible: false }); return; }
        const sprite = vHover?.closest?.('.dangan-ow-sprite');
        let target = sprite ? { kind: 'person', id: sprite.dataset.key, label: spriteName(sprite) } : null;
        const onButton = !!vHover?.closest?.('button, [role="button"]');
        const leaveBtn = vHover?.closest?.('.dangan-r3d-leave button[data-a]');
        if (leaveBtn && !leaveBtn.classList.contains('is-sel')) selectLeave(leaveBtn.dataset.a);
        // A door first: a spot made from a picture of the room can sit right
        // on it ("White door"), and the door is what it's there for.
        if (!target && !onButton) {
            const d = roomDoorAt(vcur.x, vcur.y);
            if (d) target = { kind: 'door', id: d.id, label: d.label || deps.getPinById?.(d.targetPinId)?.label || 'Door' };
        }
        if (!target && !onButton) {
            const s = spotAt(vcur.x, vcur.y);
            if (s) target = { kind: 'thing', id: `spot:${s.id}`, label: s.examined ? `${s.label} ✓` : s.label };
        }
        reticle.update({ visible: true, x: vcur.x, y: vcur.y, target, hot: onButton });
    }

    function updateCursorUi() {
        if (!ui) return;
        const locked = isLocked();
        updateReticle();
        const note = ui.querySelector('.dangan-r3d-free');
        if (note) note.classList.toggle('is-on', !locked && !editing && !!current);
    }

    function onPointerMove(e) {
        if (spotDrag) { spotDragMove(e); return; }
        if (dragging) { dragMove(e); return; }
        if (!current) return;
        const locked = isLocked();
        if (current.hallway) {
            if (editing || entering || build) return;
            // Turn only while the mouse is captured; free, it's just a pointer.
            if (!locked) return;
            // Talk menu open: moving the mouse up/down picks, the view stays.
            if (document.getElementById('dangan-r3d-talkmenu')) {
                menuScroll += Number(e.movementY) || 0;
                if (Math.abs(menuScroll) > 45) { menuKey(menuScroll > 0 ? 'ArrowDown' : 'ArrowUp'); menuScroll = 0; }
                return;
            }
            const dx = Number(e.movementX) || 0, dy = Number(e.movementY) || 0;
            if (!dx && !dy) return;
            turnLag -= dx * MOUSE_TURN * turnScale();
            // A little up and down too, to point at someone short.
            if (dy) pitch = Math.max(HALL_PITCH - HALL_LOOK_DOWN, Math.min(HALL_PITCH + HALL_LOOK_UP, pitch - dy * MOUSE_PITCH * turnScale()));
            wake();
            return;
        }
        if (locked && vcur) {
            if (roomFrozen()) { if (edge.x || edge.y) edge = { x: 0, y: 0 }; return; }
            moveVirtual(Number(e.movementX) || 0, Number(e.movementY) || 0);
            return;
        }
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
        // A free mouse is just a pointer: only the captured cursor pans at
        // the screen edges.
        if (edge.x || edge.y) edge = { x: 0, y: 0 };
        wake();
    }

    function onPointerUp(e) {
        if (spotDrag) { spotDragEnd(e); return; }
        if (dragging) { dragEnd(); return; }
        if (!looking) return;
        looking = null;
        layer?.classList.remove('is-looking');
    }

    function interact() {
        if (entering || build || talk || flying) return;
        const a = aimAt(window.innerWidth / 2, window.innerHeight / 2);
        if (a?.kind === 'person' && a.el) {
            a.el.click();
            return;
        }
        if (a?.kind === 'door') enterDoor(a.door);
    }

    const WALK_KEYS = new Set(['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', 'r', 'f']);
    function onKeyDown(e) {
        // An announcement (or any skippable sequence) is playing: Escape
        // skips it (core/skip), even while time passes; no pause menu.
        if (e.key === 'Escape' && getTopSkippable()?.kind === 'sequence') return;
        // Talking with the typing bar focused: R types, Esc still ends it.
        if (talk && e.key === 'Escape' && isTyping(e.target) && !pause?.isOpen()
            && !document.querySelector('.popup:not([hidden]), dialog[open], #dangan_monopad_panel.open, .dangan-grab-modal')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            e.target.blur?.();
            endTalk();
            capture(null);
            return;
        }
        if (!current || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
        if (frozen) { if (WALK_KEYS.has(e.key.toLowerCase()) || e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); } return; }
        // The pause menu works its own keys.
        if (pause?.isOpen()) return;
        // Don't steal keys from an open dialog, the Monopad or examine mode.
        if (document.querySelector('.popup:not([hidden]), dialog[open], #dangan_monopad_panel.open, #dangan-examine, .dangan-grab-modal, #dangan-diorama')) return;
        const k = e.key.toLowerCase();
        // A line in the VN box: no walking or room keys until it's read
        // (Enter and Space still move the box on).
        if (asideHold && !talk && (WALK_KEYS.has(k) || k === 'tab')) { e.preventDefault(); e.stopImmediatePropagation(); return; }
        // The Talk / Gift menu takes the keys while it's open; R backs out
        // of it as Esc does.
        if (document.getElementById('dangan-r3d-talkmenu')) {
            if (k === 'r' && !e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); menuKey('Escape'); }
            return;
        }
        // Talking: Esc or R ends it; every other key belongs to the dialogue
        // box (typing an "r" in it never gets here: isTyping above).
        if (talk) {
            if (k === 'escape' || (k === 'r' && !e.repeat)) { e.preventDefault(); e.stopImmediatePropagation(); endTalk(); capture(null); }
            return;
        }
        // The Esc that just freed the cursor has already been dealt with.
        if (k === 'escape' && performance.now() - unlockedAt < 400) return;
        // Leave the area? Y = yes, N / R / Esc = no, arrows (or W/S, A/D)
        // move the highlight and Enter picks it (the mouse stays captured).
        if (document.querySelector('.dangan-r3d-leave')) {
            const move = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 's', 'a', 'd'].includes(k);
            if (move) {
                e.preventDefault();
                e.stopImmediatePropagation();
                selectLeave(leaveSelected() === 'yes' ? 'no' : 'yes');
                deps.playSfx?.('move');
                return;
            }
            if (['y', 'enter', 'n', 'r', 'escape'].includes(k)) {
                e.preventDefault();
                e.stopImmediatePropagation();
                answerChoice(k === 'y' || (k === 'enter' && leaveSelected() === 'yes'));
                return;
            }
        }
        // Esc with the mouse already free: the pause menu.
        if (k === 'escape' && !editing && !perf) { e.preventDefault(); openPause(); return; }
        if (entering || build) return;
        if (current.hallway) {
            if (k === 'tab') { e.preventDefault(); mapOpen = !mapOpen; syncFloorMap(); return; }
            if (k === 'enter') { e.preventDefault(); interact(); return; }
        } else {
            if (k === 'tab') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) notice(); return; }
            // R leaves, as in THH (in edit mode it flies the camera up).
            if (k === 'r' && !editing) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) askLeave(); return; }
        }
        if (!WALK_KEYS.has(k)) return;
        // Movement keys are ours alone while exploring: held down they
        // repeat ~30 times a second, and every repeat used to run all of
        // SillyTavern's and the other extensions' key handlers too.
        if (k !== 'shift') { e.preventDefault(); e.stopImmediatePropagation(); }
        if (e.repeat) return;
        // The first movement key captures the cursor too.
        if (!isLocked() && !editing && k !== 'shift') capture(null);
        keys.add(k);
        wake();
    }
    function onKeyUp(e) {
        const k = e.key.toLowerCase();
        if (current && WALK_KEYS.has(k) && k !== 'shift' && !isTyping(e.target)) e.stopImmediatePropagation();
        keys.delete(k);
        if (!keys.size) rememberHallway();
    }
    function onBlur() { keys.clear(); looking = null; }

    // Hallways: W/S walk, A/D sidestep, arrows walk and turn.
    function stepWalk(dt) {
        // Q / E turn, as in THH (and the arrow keys).
        if (keys.has('arrowleft') || keys.has('q')) turnLag += KEY_TURN * turnScale() * dt;
        if (keys.has('arrowright') || keys.has('e')) turnLag -= KEY_TURN * turnScale() * dt;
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
        const px = player.pos.x, pz = player.pos.z;
        moveWithCollision(THREE, probe, player.pos, (fx * f + rx * s) * speed, (fz * f + rz * s) * speed, current.u, WALL_GAP_M);
        // Pressed against a wall, nothing moved: nothing to keep clear of.
        if (player.pos.x !== px || player.pos.z !== pz) keepClear(probe, player.pos, current.u, WALL_GAP_M);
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
        const x = (keys.has('d') || keys.has('e') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('q') || keys.has('arrowleft') ? 1 : 0);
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
        // The map laid on the floor in the diorama wins; else the doors.
        // Matched points (or the older laid-on map) win over the doors.
        const cfg = current?.cfg;
        if (cfg && ((cfg.mapPoints || []).filter(p => p.map && p.at).length >= 2 || cfg.mapFit)) {
            const k = 'cfg:' + JSON.stringify([cfg.mapPoints, cfg.mapFit, cfg.mapPieces || []]);
            if (mapFitCache.sig !== k) mapFitCache = { sig: k, fit: hallwayFit(cfg) };
            return mapFitCache.fit;
        }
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
            floorMap.setPlayer({ x, y, heading: mapHeading(fit, yaw, [player.pos.x, player.pos.z]) });
        } else {
            // Without a way to place you, no marker (not a fixed one).
            floorMap.setPlayer(null);
        }
    }

    function toggleEditing() {
        editing = !editing;
        setSpotAdding(false);
        closeSpotForm();
        if (editing) release();
        // People are dragged and resized through the overworld's own
        // position editing.
        try { deps.onEditChange?.(editing); } catch (err) { console.warn('[3D rooms] edit mode', err); }
        renderUi(); wake();
    }

    // Editing: the mouse wheel over someone resizes them.
    function onEditWheel(e) {
        if (!editing || !current) return;
        const sprite = e.target?.closest?.('#dangan-overworld .dangan-ow-sprite[data-key]');
        if (!sprite) return;
        e.preventDefault();
        e.stopPropagation();
        const next = deps.onScaleActor?.(sprite.dataset.key, e.deltaY < 0 ? 1.05 : 1 / 1.05);
        if (next != null) showEditTip(`Size ${Math.round(next * 100)}%`);
    }
    let editTipTimer = 0;
    function showEditTip(text) {
        const tip = ui?.querySelector('.dangan-r3d-edit-tip');
        if (!tip) return;
        tip.textContent = text;
        clearTimeout(editTipTimer);
        editTipTimer = setTimeout(() => { tip.textContent = tip.dataset.base || ''; }, 1200);
    }

    // ── Talking ──────────────────────────────────────────────────────────
    // As in THH: a pink burst on the person, then the dialogue box over the
    // live 3D view with their sprite large in front of it. Whoever else is
    // in earshot (close by and not behind a wall) stands in smaller beside
    // them and can join in; the overworld mutes everyone else meanwhile.

    // THH's interaction cue (from the footage, 30 fps): the cursor flashes on
    // what you clicked, then a huge pink neon "?" drops in from the top right,
    // spinning and shrinking, into that point, where a white-pink starburst
    // goes off. The interaction (door, talk) happens as the burst does.
    // Resolves when it's time to go on.
    let flying = false;
    function flyQuestion(x, y) {
        return new Promise((resolve) => {
            if (flying) { resolve(); return; }
            if (reducedMotion() || typeof Element.prototype.animate !== 'function') { burstAt(x, y); resolve(); return; }
            flying = true;
            const W = window.innerWidth, H = window.innerHeight;
            const q = document.createElement('div');
            q.className = 'dangan-r3d-flyq';
            q.innerHTML = neonQuestion();
            q.style.left = `${x}px`;
            q.style.top = `${y}px`;
            document.body.appendChild(q);
            const dx = W * 0.3, dy = -(y + H * 0.35);
            const anim = q.animate([
                { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(5.5) rotate(-170deg)`, opacity: 0 },
                { transform: `translate(-50%, -50%) translate(${dx * 0.85}px, ${dy * 0.85}px) scale(4.6) rotate(-140deg)`, opacity: 1, offset: 0.1 },
                { transform: 'translate(-50%, -50%) translate(0px, 0px) scale(0.5) rotate(30deg)', opacity: 1 },
            ], { duration: 360, delay: 120, easing: 'cubic-bezier(.4, 0, .75, 1)', fill: 'both' });
            const done = () => {
                q.remove();
                burstAt(x, y);
                setTimeout(() => { flying = false; resolve(); }, 140);
            };
            anim.onfinish = done;
            anim.oncancel = done;
        });
    }

    // A pink sparkle burst at a screen point.
    function burstAt(x, y) {
        const b = document.createElement('div');
        b.className = 'dangan-r3d-burst';
        b.style.left = `${x}px`;
        b.style.top = `${y}px`;
        document.body.appendChild(b);
        setTimeout(() => b.remove(), 700);
    }

    // Keys of the people who hear a conversation with `key` (it first).
    function earshot(key) {
        if (!current) return [key];
        const visible = [...actors.values()].filter(a => a.mesh.visible);
        // A room's people all share one fixed view: everyone hears.
        if (!current.hallway || !player.pos) return [key, ...visible.map(a => a.key).filter(k => k !== key)];
        const u = current.u;
        const ear = player.pos.y + 1.5 * u;
        const canHear = (k) => {
            const a = actors.get(k);
            if (!a || !probe) return true;
            const p = a.mesh.position;
            const dx = p.x - player.pos.x, dz = p.z - player.pos.z;
            const dy = (p.y + 1.5 * u) - ear;
            const dist = Math.hypot(dx, dy, dz);
            if (dist < 1e-3) return true;
            const hit = probe.cast(player.pos.x, ear, player.pos.z, dx, dy, dz, dist);
            return !hit || hit.distance > dist - 0.4 * u;
        };
        return keysWithinEarshot({
            from: [player.pos.x, player.pos.z],
            actors: visible.map(a => ({ key: a.key, pos: [a.mesh.position.x, a.mesh.position.z] })),
            target: key,
            radius: (store().earshotM || 6) * u,
            canHear,
        });
    }

    // Start talking to `key`. cast: [{ key, name, raw, url }] for the
    // sprites (name as shown, raw the card's name).
    // Returns the keys of everyone in earshot (the target first).
    function beginTalk(key, { cast = [], onEnd = null } = {}) {
        if (talk) endTalk({ silent: true });
        release();
        keys.clear();
        const heard = earshot(key);
        // Turn to face them (eased like any hallway turn).
        const a = actors.get(key);
        if (a && current?.hallway && player.pos) {
            const dx = a.mesh.position.x - player.pos.x, dz = a.mesh.position.z - player.pos.z;
            let d = Math.atan2(-dx, -dz) - yaw;
            d = Math.atan2(Math.sin(d), Math.cos(d));
            turnLag = d;
        }
        const byKey = new Map(cast.map(c => [c.key, c]));
        const el = document.createElement('div');
        el.id = 'dangan-r3d-talk';
        const main = byKey.get(key);
        const side = heard.filter(k => k !== key).map(k => byKey.get(k)).filter(c => c?.url);
        const img = (c, cls) => `<img class="${cls}" data-key="${escapeHtml(c.key)}" data-raw="${escapeHtml(c.raw || '')}" src="${escapeHtml(c.url)}" alt="${escapeHtml(c.name)}">`;
        el.innerHTML = `<div class="dangan-r3d-talk-cast">
                ${side.filter((_, i) => i % 2 === 0).map(c => img(c, 'is-side is-left')).join('')}
                ${main?.url ? img(main, 'is-main is-speaking') : ''}
                ${side.filter((_, i) => i % 2 === 1).map(c => img(c, 'is-side is-right')).join('')}
            </div>`;
        document.body.appendChild(el);
        talk = { key, onEnd, el, heard, cast: byKey, sides: side.length };
        talkLock = true;
        layoutActors();
        document.body.classList.add('dangan-r3d-talk');
        updateReticle();
        wake();
        return heard;
    }

    // Whoever's line the dialogue box shows steps forward (index.js calls
    // this with the speaker's card name). Someone out of earshot who speaks
    // joins at the side. Nobody in the cast (the player, a narrator): the
    // spotlight stays where it is.
    function setTalkSpeaker(rawName) {
        if (!talk || !rawName) return false;
        const norm = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
        const who = norm(rawName);
        const cast = [...talk.cast.values()];
        const c = cast.find(x => norm(x.raw) === who)
            || cast.find(x => norm(x.name) === who && who !== '???')
            || cast.find(x => x.raw && norm(x.raw).split(' ')[0] === who.split(' ')[0]);
        if (!c) return false;
        const row = talk.el.querySelector('.dangan-r3d-talk-cast');
        let hit = [...row.querySelectorAll('img')].find(i => i.dataset.key === c.key);
        if (!hit && c.url && row) {
            hit = document.createElement('img');
            const left = talk.sides % 2 === 0;
            talk.sides += 1;
            hit.className = `is-side ${left ? 'is-left' : 'is-right'}`;
            hit.dataset.key = c.key;
            hit.dataset.raw = c.raw || '';
            hit.src = c.url;
            hit.alt = c.name || '';
            if (left) row.prepend(hit); else row.appendChild(hit);
        }
        if (!hit) return false;
        for (const i of row.querySelectorAll('img')) i.classList.toggle('is-speaking', i === hit);
        return true;
    }

    function endTalk({ silent = false } = {}) {
        if (!talk) return;
        const t = talk;
        talk = null;
        talkLock = false;
        t.el.remove();
        layoutActors();
        document.body.classList.remove('dangan-r3d-talk');
        updateReticle();
        wake();
        if (!silent) { try { t.onEnd?.(); } catch (err) { console.warn('[3D rooms] talk end', err); } }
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
        if (editing) bar.appendChild(btn('Done', 'Stop editing the 3D view', () => toggleEditing(), 'is-on'));
        if (editing) bar.appendChild(btn('Performance check', 'Time the view turning with each part switched off in turn, to find what slows walking down', () => perfCheck()));
        if (editing) {
            // Doors, the start point and the ceiling are set up in the
            // floor's 3D diorama (Map tab), not here.
            if (deps.openDiorama) {
                bar.appendChild(btn('Diorama…', 'Doors, start point and ceiling for this model', () => {
                    toggleEditing();
                    deps.openDiorama(pin);
                }));
            }
            if (hallway) {
                const tip = document.createElement('span');
                tip.className = 'dangan-r3d-edit-tip';
                tip.textContent = tip.dataset.base = 'Drag people to move them · mouse wheel over someone to resize them';
                bar.appendChild(tip);
            } else {
                bar.appendChild(btn('Save view', 'Always start this room from this spot and angle', () => {
                    cfg.camera = { pos: camera.position.toArray(), yaw, pitch };
                    baseYaw = yaw;
                    basePitch = pitch;
                    computePanLimits();
                    deps.saveSettings?.();
                    deps.toast?.('success', 'Room view saved.');
                }));
                if (deps.onSpotsRebuild) {
                    bar.appendChild(btn('Rebuild spots', 'Make this room\'s examine spots again from a fresh look at it (evidence you found stays found)', () => rebuildSpots()));
                }
                if (deps.onSpotAdd) {
                    bar.appendChild(btn('Add spot', 'Place an examine spot: click on the room where it goes', () => {
                        closeSpotForm();
                        setSpotAdding(!spotAdding);
                    }, 'dangan-r3d-addspot'));
                }
                bar.appendChild(btn('Reset view', 'Forget the saved view', () => {
                    cfg.camera = null;
                    deps.saveSettings?.();
                    placeCamera();
                    lastActorSig = '';
                    wake();
                }));
                // Empty until resizing someone shows their size there.
                const tip = document.createElement('span');
                tip.className = 'dangan-r3d-edit-tip';
                tip.dataset.base = '';
                bar.appendChild(tip);
                // The controls, on hover rather than as a banner.
                bar.appendChild(btn('?', 'WASD move · R/F up/down · drag to look · mouse wheel over someone to resize them · drag a spot to move it, click it to rename or delete', () => {}, 'dangan-r3d-edit-help'));
            }
        }
        if (editing) ui.appendChild(bar);
        reticle = createReticle(ui, { onTarget: (t) => { if (t.kind === 'thing') deps.playSfx?.('thing_hover'); else if (t.kind === 'door') { if (t.id !== quietDoor?.id) deps.playSfx?.('door_hover'); } else if (t.kind === 'person') deps.playSfx?.('person_hover'); } });
        // Editing the live view (room camera, people's spots): a small pencil
        // that only shows while the mouse is free, so play stays clean.
        if (!editing) ui.appendChild(btn('EDIT 3D', 'Edit this 3D view (camera, people\'s spots)', () => toggleEditing(), 'dangan-r3d-edit-btn'));
        const free = document.createElement('div');
        free.className = 'dangan-r3d-free';
        free.textContent = 'Click the scene or middle-click to look around again';
        ui.appendChild(free);

        if (!hallway) {
            // NOTICE / OBSERVING (bottom left, only while Tab's rings show)
            // and edge chevrons, as in the game's room view. R leaves.
            const badge = document.createElement('div');
            badge.className = 'dangan-r3d-notice-btn';
            badge.innerHTML = '<span class="dangan-ow-room-btn-label">NOTICE</span>';
            ui.appendChild(badge);
            for (const dir of ['left', 'right', 'up', 'down']) {
                const c = document.createElement('div');
                c.className = `dangan-r3d-chev is-${dir}`;
                ui.appendChild(c);
            }
            const rings = document.createElement('div');
            rings.className = 'dangan-r3d-rings';
            ui.appendChild(rings);
            if (editing) renderSpotMarks();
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
                if (editing) el.appendChild(document.createTextNode(door.label || target?.label || '?'));
                el.title = editing ? 'Move or remove doors in the diorama' : door.kind === 'elevator' ? 'Trial elevator' : `Enter ${target?.label || 'room'}`;
                el.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (editing) {
                        if (deps.openDiorama) { toggleEditing(); deps.openDiorama(pin); }
                        return;
                    }
                    if (activeDoor?.id === door.id) enterDoor(door);
                });
                ui.appendChild(el);
            }
        }
        updateDoorLabels();
        updateCursorUi();
    }

    // Hallways, as in THH: what the cursor is actually on. A person whose
    // sprite it covers, or a door whose frame it covers, within reach; the
    // nearer wins.
    function doorScreenRect(door) {
        const u = current.u;
        const tx = -door.normal[1], tz = door.normal[0];        // along the wall
        const sz = door.size || [1.1, 2.1];
        const hw = (sz[0] / 2 + 0.05) * u, top = (sz[1] + 0.05) * u;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        const v = tmpV();
        const w = window.innerWidth, h = window.innerHeight;
        for (let i = 0; i < 4; i++) {
            const a = i & 1 ? 1 : -1, y = i & 2 ? top : 0;
            v.set(door.pos[0] + tx * hw * a, door.pos[1] + y, door.pos[2] + tz * hw * a);
            if (viewV().copy(v).applyMatrix4(camera.matrixWorldInverse).z > -camera.near) return null;
            v.project(camera);
            const sx = (v.x + 1) / 2 * w, sy = (1 - v.y) / 2 * h;
            minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
        }
        return { minX, minY, maxX, maxY };
    }

    // Rooms: the door under the room's cursor (a room leading on to another,
    // like a kitchen off the dining hall). The nearest one if they overlap.
    function roomDoorAt(x, y) {
        if (!current || current.hallway || !current.cfg.doors?.length) return null;
        let best = null;
        for (const door of current.cfg.doors) {
            if (!door.targetPinId && door.kind !== 'elevator') continue;
            const r = doorScreenRect(door);
            if (!r || x < r.minX || x > r.maxX || y < r.minY || y > r.maxY) continue;
            const d = camera.position.distanceTo(tmpV().set(door.pos[0], door.pos[1], door.pos[2]));
            if (!best || d < best.d) best = { door, d };
        }
        return best?.door || null;
    }

    function aimAt(x, y) {
        if (!current?.hallway || !player.pos) return null;
        const u = current.u;
        let best = null;
        for (const a of actors.values()) {
            if (!a.mesh.visible) continue;
            const d = Math.hypot(a.mesh.position.x - player.pos.x, a.mesh.position.z - player.pos.z);
            if (d > AIM_PERSON_M * u || (best && d >= best.d)) continue;
            const r = a.rect;
            // The figure, not the whole image box: the middle 60% across.
            if (!r || !r.w || x < r.x + r.w * 0.2 || x > r.x + r.w * 0.8 || y < r.y || y > r.y + r.h) continue;
            best = { kind: 'person', key: a.key, el: a.el, d };
        }
        for (const door of current.cfg.doors) {
            const d = Math.hypot(door.pos[0] - player.pos.x, door.pos[2] - player.pos.z);
            if (d > DOOR_REACH_M * u || (best && d >= best.d)) continue;
            // Only from the side it opens onto.
            if ((player.pos.x - door.pos[0]) * door.normal[0] + (player.pos.z - door.pos[2]) * door.normal[1] < 0) continue;
            const r = doorScreenRect(door);
            if (!r || x < r.minX || x > r.maxX || y < r.minY || y > r.maxY) continue;
            best = { kind: 'door', door, d };
        }
        return best;
    }

    function updateDoorLabels() {
        if (!ui || !current?.hallway) return;
        aim = (editing || entering || build || talk) ? null : aimAt(window.innerWidth / 2, window.innerHeight / 2);
        activeDoor = aim?.door || null;
        releaseQuietDoor();
        const w = window.innerWidth, h = window.innerHeight;
        for (const door of current.cfg.doors) {
            const el = ui.querySelector(`.dangan-r3d-door[data-door-id="${CSS.escape(door.id)}"]`);
            if (!el) continue;
            const show = editing || activeDoor?.id === door.id;
            const p = new THREE.Vector3(door.pos[0], door.pos[1] + (editing ? 1.2 : 1.0) * current.u, door.pos[2]);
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
    async function enterDoor(door, at = null) {
        // The trial elevator leads nowhere on the map: it asks, then the app
        // takes the ride down to the courtroom.
        if (door.kind === 'elevator') {
            if (entering || flying || examining) return;
            deps.playSfx?.('door_click');
            if (!deps.isElevatorOpen?.()) { deps.onElevatorLocked?.(door); return; }
            askChoice({ kicker: 'Trial elevator', title: 'Ready to enter the courtroom?', onYes: () => deps.onElevatorRide?.(door) });
            return;
        }
        const target = deps.getPinById?.(door.targetPinId);
        if (!target || entering || flying || examining) return;
        deps.playSfx?.('door_click');
        // Locked or closed: no walking in; the app plays the lock and says why.
        if (deps.isDoorBlocked?.(target, door)) { deps.onEnterDoor?.(target, door); return; }
        keys.clear();
        // The neon "?" flies into the door, bursts, then it opens.
        await flyQuestion(at?.x ?? window.innerWidth / 2, at?.y ?? window.innerHeight / 2);
        if (!current || entering) return;
        if (!current.hallway) { enterRoomDoor(door, target); return; }
        const toYaw = Math.atan2(-(door.pos[0] - player.pos.x), -(door.pos[2] - player.pos.z));
        entering = {
            t0: performance.now(), dur: reducedMotion() ? 0 : 650,
            from: player.pos.clone(), fromYaw: yaw, toYaw,
            to: new THREE.Vector3(door.pos[0], player.pos.y, door.pos[2]).lerp(player.pos, 0.35),
            target, door,
        };
        keys.clear();
        syncFloorMap();
        wake();
    }

    // A room's door: from where the room's camera stands, it turns to the
    // door and pushes part of the way in; the arrival fade takes over, and
    // behind the black the view goes back to exactly how it was.
    function enterRoomDoor(door, target) {
        const mid = new THREE.Vector3(door.pos[0], door.pos[1] + 0.5 * (door.size?.[1] || 2.1) * current.u, door.pos[2]);
        const from = camera.position.clone();
        const dir = mid.clone().sub(from);
        const toYaw = Math.atan2(-dir.x, -dir.z);
        const toPitch = Math.atan2(dir.y, Math.hypot(dir.x, dir.z));
        entering = {
            room: true, t0: performance.now(), dur: reducedMotion() ? 0 : 650,
            from, to: from.clone().lerp(mid, 0.45),
            fromYaw: yaw, toYaw, fromPitch: pitch, toPitch,
            target, door,
        };
        wake();
    }

    function stepEnter(now) {
        const e = entering;
        const t = e.dur ? Math.min(1, (now - e.t0) / e.dur) : 1;
        const k = 1 - Math.pow(1 - t, 3);
        if (e.room) {
            camera.position.lerpVectors(e.from, e.to, k);
            const turn = Math.min(1, k * 1.6);
            let d = e.toYaw - e.fromYaw;
            d = Math.atan2(Math.sin(d), Math.cos(d));
            yaw = e.fromYaw + d * turn;
            pitch = e.fromPitch + (e.toPitch - e.fromPitch) * turn;
            if (t >= 1) {
                entering = null;
                const pinId = current?.pin?.id;
                if (pinId) roomTrail.push({ from: pinId, to: e.target.id });
                deps.onEnterDoor?.(e.target, e.door);
                // Once the fade has covered it, put this room's view back.
                setTimeout(() => {
                    if (current?.pin?.id !== pinId) return;
                    camera.position.copy(e.from);
                    yaw = e.fromYaw;
                    pitch = e.fromPitch;
                    wake();
                }, 260);
            }
            return;
        }
        player.pos.lerpVectors(e.from, e.to, k);
        let d = e.toYaw - e.fromYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        yaw = e.fromYaw + d * Math.min(1, k * 1.6);
        pitch *= 1 - k;
        if (t >= 1) {
            entering = null;
            quietenDoor(e.door.id);
            rememberHallwayAt(e.from, e.toYaw);
            deps.onEnterDoor?.(e.target, e.door);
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
            let i = 0;
            for (const a of actors.values()) {
                if (!a.mesh.material.map) continue;
                a.mesh.visible = true;
                // Not someone already rising in (a host).
                if (!a.anim) a.anim = { kind: 'appear', t0: now + (i++) * APPEAR_STAGGER_MS };
            }
            layoutActors(now);
            roomReady();
        }
    }

    // ── NOTICE: rings on everything you can look at ──────────────────────
    function notice() {
        if (!current || current.hallway) return;
        // Once per showing: Tab again only once the rings have gone.
        if (performance.now() < noticeUntil) return;
        deps.playSfx?.('observe');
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
        // Rings (Tab): built once per NOTICE, each pinned to its person or
        // spot and placed again every frame, so they stay on them as the
        // view pans.
        const rings = ui.querySelector('.dangan-r3d-rings');
        if (rings) {
            const on = now < noticeUntil;
            rings.classList.toggle('is-on', on);
            ui.querySelector('.dangan-r3d-notice-btn')?.classList.toggle('is-on', on);
            if (on && !rings.dataset.built) {
                rings.dataset.built = '1';
                rings.innerHTML = '';
                ringAnchors = [];
                const add = (kind, anchor) => {
                    const r = document.createElement('div');
                    r.className = `dangan-r3d-ring is-${kind}`;
                    rings.appendChild(r);
                    ringAnchors.push({ el: r, kind, ...anchor });
                };
                for (const el of document.querySelectorAll('#dangan-overworld.is-3d .dangan-ow-sprite')) {
                    if (el.style.visibility !== 'hidden') add('person', { sprite: el });
                }
                for (const sp of spots) add('thing', { point: sp.point });
            } else if (!on && rings.dataset.built) {
                delete rings.dataset.built;
                rings.innerHTML = '';
                ringAnchors = [];
            }
            if (on) {
                for (const a of ringAnchors) {
                    let at = null;
                    if (a.sprite) {
                        if (a.sprite.isConnected && a.sprite.style.visibility !== 'hidden') {
                            const r = a.sprite.getBoundingClientRect();
                            if (r.width) at = { x: r.left + r.width / 2, y: r.top + r.height * 0.3 };
                        }
                    } else {
                        at = pointToScreen(a.point);
                    }
                    a.el.style.display = at ? '' : 'none';
                    if (at) { a.el.style.left = `${at.x}px`; a.el.style.top = `${at.y}px`; }
                }
            }
        }
        if (editing) placeSpotMarks();
    }

    // Settings changed (scale, camera height, character size): re-place the
    // camera and the people now, where you stand.
    async function refreshView() {
        if (!isActive()) return;
        applyQuality();
        rememberHallway();
        const pin = current.pin;
        current = null;
        await show(pin, { quiet: true });
    }

    function applyQuality() {
        if (!renderer) return;
        resScale = startScale();
        renderer.setPixelRatio(resScale);
        onResize();
        wake();
    }

    // ── Pause menu (Esc) ─────────────────────────────────────────────────
    function openPause(startTab = 0) {
        if (!current || disposed || pause?.isOpen()) return;
        if (talk || editing || perf) return;
        keys.clear();
        closeLeave();
        release();
        pause = createPauseMenu({
            sections: pauseSections(),
            onClose: () => { pause = null; updateCursorUi(); wake(); },
            onResume: (e) => resumeFromPause(e),
            sfx: (name) => deps.playSfx?.(name),
        });
        pause.open(startTab);
        updateCursorUi();
        wake();
    }

    function closePause() {
        pause?.close({ silent: true });
        pause = null;
        updateCursorUi();
        wake();
    }

    // Resume: back to looking around (a click or Enter may take the mouse).
    function resumeFromPause(e) {
        closePause();
        deps.playSfx?.('close');
        capture(e?.clientX != null ? { x: e.clientX, y: e.clientY } : null);
    }

    // Close the menu, then do `fn` (another picker, a trip, a mode).
    const thenDo = (fn) => () => { closePause(); fn(); };

    function settingsSave() { deps.saveSettings?.(); }

    function pauseSections() {
        const st = () => store();
        const pct = (v) => `${Math.round(v * 100)}%`;
        const room = !!current && !current.hallway;
        const pin = () => current?.pin;
        const play = () => {
            const rows = [
                { kind: 'action', label: 'Resume', key: 'Esc', run: () => resumeFromPause() },
            ];
            if (deps.getTravelPlaces) rows.push({ kind: 'page', label: 'Fast travel', note: 'Go straight to a room', title: 'FAST TRAVEL', rows: travelRows });
            if (deps.openCall) rows.push({ kind: 'action', label: 'Call someone here', key: 'C', run: thenDo(() => deps.openCall()) });
            if (deps.openTagAlong) rows.push({ kind: 'action', label: 'Tag Along', note: 'Who walks with you', run: thenDo(() => deps.openTagAlong()) });
            // Pass Time by day, Sleep at night (asks first, as the Phase HUD does).
            const time = deps.getTimeAction?.();
            if (time) rows.push({ kind: 'action', label: time.label, note: time.note || '', disabled: !!time.disabled, run: thenDo(() => time.run()) });
            if (room) rows.push({ kind: 'action', label: 'Leave area', key: 'R', run: thenDo(() => leaveRoom()) });
            return rows;
        };
        const settings = () => [
            { kind: 'heading', label: 'View' },
            {
                kind: 'choice', label: '3D quality',
                options: [{ value: 'auto', label: 'Auto' }, { value: 'high', label: 'High' }, { value: 'balanced', label: 'Balanced' }, { value: 'low', label: 'Low' }],
                get: () => st().quality || 'auto',
                set: (v) => { st().quality = v; settingsSave(); applyQuality(); },
            },
            {
                kind: 'slider', label: 'Camera height', min: 0.6, max: 2.2, step: 0.05,
                get: () => st().cameraHeight || EYE_M,
                set: (v) => { st().cameraHeight = Math.abs(v - EYE_M) < 0.001 ? 0 : v; },
                format: (v) => `${Number(v).toFixed(2)} m`,
                commit: () => { settingsSave(); refreshView(); },
            },
            {
                kind: 'slider', label: 'People size', min: 0.5, max: 1.6, step: 0.05,
                get: () => st().charScale || 1,
                set: (v) => { st().charScale = v; },
                format: pct,
                commit: () => { settingsSave(); refreshView(); },
            },
            { kind: 'heading', label: 'Controls' },
            {
                kind: 'slider', label: 'Turn speed', min: 0.4, max: 2.5, step: 0.05,
                get: () => st().turnSpeed || 1,
                set: (v) => { st().turnSpeed = v; },
                format: pct,
                commit: settingsSave,
            },
            { kind: 'heading', label: 'Exploring' },
            {
                kind: 'slider', label: 'Earshot', min: 2, max: 20, step: 0.5,
                get: () => st().earshotM || 6,
                set: (v) => { st().earshotM = v; },
                format: (v) => `${Number(v).toFixed(1)} m`,
                commit: settingsSave,
            },
            {
                kind: 'toggle', label: 'Floor map on arrival', note: 'Tab shows or hides it',
                get: () => st().showMapOnArrival === true,
                set: (on) => { st().showMapOnArrival = on; settingsSave(); mapOpen = on; syncFloorMap(); },
            },
            { kind: 'heading', label: 'Mode' },
            ...(deps.setRoom3dEnabled ? [{ kind: 'action', label: 'Switch to 2D', note: 'Turn the 3D rooms off', run: thenDo(() => deps.setRoom3dEnabled(false)) }] : []),
            ...(deps.openDiorama ? [{ kind: 'action', label: 'Open diorama', note: 'Doors, ceilings, the floor map', run: thenDo(() => deps.openDiorama(pin())) }] : []),
        ];
        const buildRows = () => [
            { kind: 'action', label: 'Edit 3D view', note: room ? 'Camera, people\'s spots' : 'People\'s spots', run: thenDo(() => toggleEditing()) },
            ...(deps.openDiorama ? [{ kind: 'action', label: 'Diorama', note: 'This floor in miniature', run: thenDo(() => deps.openDiorama(pin())) }] : []),
            { kind: 'action', label: 'Performance check', note: 'Find what slows walking down', run: thenDo(() => perfCheck()) },
        ];
        return [
            { id: 'play', label: 'PLAY', rows: play },
            { id: 'settings', label: 'SETTINGS', rows: settings },
            { id: 'build', label: 'BUILD', rows: buildRows },
        ];
    }

    function travelRows() {
        const places = deps.getTravelPlaces?.() || [];
        if (!places.length) return [{ kind: 'heading', label: 'Nowhere else to go from here' }];
        const rows = [];
        let floor = null;
        for (const p of places) {
            if (p.floor !== floor) { floor = p.floor; if (floor) rows.push({ kind: 'heading', label: floor }); }
            rows.push({
                kind: 'action',
                label: p.pin.label || 'Room',
                note: p.closed ? 'Closed at night' : '',
                disabled: p.closed,
                run: thenDo(() => deps.travelTo?.(p.pin)),
            });
        }
        return rows;
    }

    // ── Leaving a room ───────────────────────────────────────────────────
    // Behind the red door: no going back.
    function leaveLocked() {
        if (!deps.isLeaveLocked?.()) return false;
        deps.playSfx?.('door_click');
        deps.toast?.('info', "There's no turning back now.");
        return true;
    }

    function askLeave() {
        if (!ui || !current || current.hallway || build) return;
        if (leaveLocked()) return;
        askChoice({ title: 'Leave the area?', onYes: leaveRoom });
    }

    // A YES / NO question in the room's style (Leave the area?, the trial
    // elevator). Y / Enter = yes, N / R / Esc = no.
    let choiceOnYes = null;
    function askChoice({ kicker = '', title = '', onYes = null } = {}) {
        if (!ui || !current || build) return;
        if (ui.querySelector('.dangan-r3d-leave')) return;
        choiceOnYes = onYes;
        const box = document.createElement('div');
        box.className = 'dangan-r3d-leave';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-label', title);
        const opt = (a, key, label, i) => `<button type="button" data-a="${a}" style="--i:${i}"${a === 'yes' ? ' class="is-sel"' : ''}><span class="dangan-r3d-leave-key">${key}</span><span class="dangan-r3d-leave-label">${label}</span></button>`;
        box.innerHTML = `<div class="dangan-r3d-leave-q"><span class="dangan-r3d-leave-kicker">${escapeHtml(kicker || current.pin?.label || 'Exit')}</span><span class="dangan-r3d-leave-title">${escapeHtml(title)}</span></div>`
            + `<div class="dangan-r3d-leave-opts">${opt('yes', 'Y', 'YES', 1)}${opt('no', 'N', 'NO', 2)}</div>`;
        box.addEventListener('pointerover', (e) => { const b = e.target.closest('button[data-a]'); if (b) selectLeave(b.dataset.a); });
        box.addEventListener('click', (e) => {
            const a = e.target.closest('[data-a]')?.dataset.a;
            if (!a) return;
            e.stopPropagation();
            answerChoice(a === 'yes');
        });
        ui.appendChild(box);
        box.querySelector('[data-a="yes"]')?.focus();
    }

    function closeLeave() {
        ui?.querySelector('.dangan-r3d-leave')?.remove();
    }

    function answerChoice(yes) {
        const fn = choiceOnYes;
        choiceOnYes = null;
        closeLeave();
        if (yes) fn?.();
    }

    // The highlighted choice: arrows, the mouse or the room's cursor move it.
    function selectLeave(a) {
        const box = ui?.querySelector('.dangan-r3d-leave');
        if (!box) return;
        for (const b of box.querySelectorAll('button[data-a]')) b.classList.toggle('is-sel', b.dataset.a === a);
    }
    function leaveSelected() {
        return ui?.querySelector('.dangan-r3d-leave button.is-sel')?.dataset.a || 'yes';
    }

    // The next hallway shown puts you at the door leading to `pinId`, as if
    // you had just come out of it.
    function spawnAtDoor(pinId, { out = true } = {}) {
        pendingSpawnFrom = pinId || null;
        pendingSpawnOut = !!pinId && out;
    }

    function leaveRoom() {
        const pin = current?.pin;
        if (!pin) return;
        if (leaveLocked()) return;
        // Came in by another room's door: back through it to that room, with
        // that door's sounds.
        const last = roomTrail[roomTrail.length - 1];
        if (last && last.to === pin.id) {
            const back = deps.getPinById?.(last.from);
            if (back) {
                roomTrail.pop();
                const door = (store().rooms?.[back.id]?.doors || []).find(d => d.targetPinId === pin.id) || null;
                deps.onEnterDoor?.(back, door);
                return;
            }
        }
        roomTrail = [];
        if (deps.canExitToHallway?.(pin)) {
            spawnAtDoor(pin.id, { out: false });
            // The door you came in by: its sounds play again going out.
            let door = null;
            for (const r of Object.values(store().rooms || {})) {
                door = (r.doors || []).find(d => d.targetPinId === pin.id);
                if (door) break;
            }
            deps.onExitToHallway?.(pin, door);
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


    // ── Examine spots (rooms) ────────────────────────────────────────────
    // index.js makes them (from a picture of the room, §captureView) and
    // hands them here with their points on the model. No button: hovering
    // one turns the cursor into the magnifier with its name, clicking
    // examines it, Tab rings them.
    const SPOT_HIT_VMIN = 6.5;

    function roomReady() {
        if (!current || current.hallway || disposed) return;
        flushArrival();
        const pin = current.pin;
        try { deps.onRoomReady?.(pin); } catch (err) { console.warn('[3D rooms] room ready', err); }
    }

    function setExamineSpots(list, handlers = {}) {
        if (!current || current.hallway) { spots = []; return; }
        spotPinId = current.pin.id;
        spots = (Array.isArray(list) ? list : [])
            .filter(sp => sp && Array.isArray(sp.point) && sp.point.length === 3 && sp.point.every(Number.isFinite))
            .map(sp => ({ id: String(sp.id), label: String(sp.label || ''), examined: !!sp.examined, point: sp.point.slice() }));
        spotHandlers = handlers || {};
        if (editing) renderSpotMarks();
        updateReticle();
        wake();
    }

    function pointToScreen(point) {
        if (!point || !camera) return null;
        const p = toScreenPct(point);
        return p ? { x: p.x / 100 * window.innerWidth, y: p.y / 100 * window.innerHeight } : null;
    }

    // The spot nearest a screen point, within reach of the cursor.
    function spotAt(x, y) {
        if (!current || current.hallway || !spots.length || build) return null;
        let best = null, bd = SPOT_HIT_VMIN / 100 * Math.min(window.innerWidth, window.innerHeight);
        for (const sp of spots) {
            const p = pointToScreen(sp.point);
            if (!p) continue;
            const d = Math.hypot(p.x - x, p.y - y);
            if (d <= bd) { bd = d; best = sp; }
        }
        return best;
    }

    async function examineSpotAt(sp, x, y) {
        if (examining || flying || talk) return;
        examining = true;
        deps.playSfx?.('thing_click');
        // EDIT 3D and the "click to look around" note stay hidden until the
        // examining ends.
        document.body.classList.add('dangan-r3d-examining');
        updateReticle();
        try {
            await flyQuestion(x, y);
            // The narration shows in the VN box: nothing to type, so the mouse
            // stays captured and a click moves it on. Without the VN box it
            // shows in the examine panel, which needs the mouse.
            if (!deps.canShowAside?.()) release();
            sp.examined = true;
            updateReticle();
            await spotHandlers.onExamine?.(sp, { x, y });
        } catch (err) {
            console.warn('[3D rooms] examine', err);
        } finally {
            examining = false;
            document.body.classList.remove('dangan-r3d-examining');
            updateReticle();
        }
    }

    // Draw the room at its fixed view and hand back a picture of it (JPEG
    // data URL), without the people, for the AI to look at. Points it names
    // in the picture (percent) go through viewPoint() onto the model.
    function captureView({ maxW = 768, quality = 0.82 } = {}) {
        if (!isActive() || current.hallway || !renderer) return null;
        const saved = { yaw, pitch };
        const hidden = [];
        for (const a of actors.values()) {
            for (const m of [a.mesh, a.shadow]) if (m?.visible) { m.visible = false; hidden.push(m); }
        }
        try {
            yaw = baseYaw; pitch = basePitch;
            applyCamera();
            camera.updateMatrixWorld();
            renderer.render(scene, camera);
            const src = renderer.domElement;
            const k = Math.min(1, maxW / Math.max(1, src.width));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(src.width * k));
            c.height = Math.max(1, Math.round(src.height * k));
            c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
            return { image: c.toDataURL('image/jpeg', quality), width: c.width, height: c.height };
        } catch (err) {
            console.warn('[3D rooms] capture', err);
            return null;
        } finally {
            for (const m of hidden) m.visible = true;
            yaw = saved.yaw; pitch = saved.pitch;
            applyCamera();
            camera.updateMatrixWorld();
            wake();
        }
    }

    // Run fn with the camera at the room's fixed view (what captureView saw).
    function atBaseView(fn) {
        const saved = { yaw, pitch };
        yaw = baseYaw; pitch = basePitch;
        applyCamera();
        camera.updateMatrixWorld();
        try { return fn(); } finally {
            yaw = saved.yaw; pitch = saved.pitch;
            applyCamera();
            camera.updateMatrixWorld();
        }
    }

    // A point in the picture (percent) onto the model's surface, or null.
    function viewPoint(xPct, yPct) {
        if (!isActive() || current.hallway) return null;
        return atBaseView(() => surfaceAt(xPct, yPct));
    }

    // Without a model that can see pictures: what the fixed view shows, as
    // regions of the model's parts. A grid of rays from the camera; next
    // cells that hit the same part join up. [{ id, name, part, x, y, cells, heightM }]
    function describeView({ cols = 16, rows = 9 } = {}) {
        if (!isActive() || current.hallway) return [];
        return atBaseView(() => {
            const r = ray();
            const ndc = new THREE.Vector2();
            const grid = [];
            for (let j = 0; j < rows; j++) {
                for (let i = 0; i < cols; i++) {
                    const x = (i + 0.5) / cols * 100, y = (j + 0.5) / rows * 100;
                    ndc.set(x / 100 * 2 - 1, -(y / 100) * 2 + 1);
                    r.setFromCamera(ndc, camera);
                    const hit = r.intersectObject(current.model, true).find(h => h.object.visible && !String(h.object.material?.name || '').endsWith('_shadow'));
                    grid.push(hit ? { name: hit.object.name || 'part', part: hit.object.userData.part || 'furniture', x, y, h: (hit.point.y - current.floorY) / current.u } : null);
                }
            }
            const seen = new Array(grid.length).fill(false);
            const regions = [];
            for (let k = 0; k < grid.length; k++) {
                if (!grid[k] || seen[k]) continue;
                const cells = [];
                const stack = [k];
                seen[k] = true;
                while (stack.length) {
                    const c = stack.pop();
                    cells.push(grid[c]);
                    const ci = c % cols, cj = Math.floor(c / cols);
                    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                        const ni = ci + di, nj = cj + dj;
                        if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue;
                        const n = nj * cols + ni;
                        if (!seen[n] && grid[n] && grid[n].name === grid[k].name) { seen[n] = true; stack.push(n); }
                    }
                }
                const mx = cells.reduce((a, c) => a + c.x, 0) / cells.length;
                const my = cells.reduce((a, c) => a + c.y, 0) / cells.length;
                // The cell nearest the middle, so the point is on the part.
                const mid = cells.reduce((b, c) => (Math.hypot(c.x - mx, c.y - my) < Math.hypot(b.x - mx, b.y - my) ? c : b), cells[0]);
                regions.push({
                    id: `r${regions.length + 1}`, name: grid[k].name, part: grid[k].part,
                    x: Math.round(mid.x), y: Math.round(mid.y), cells: cells.length,
                    heightM: Math.round(cells.reduce((a, c) => a + c.h, 0) / cells.length * 10) / 10,
                });
            }
            return regions;
        });
    }

    // ── Examine spots: edit mode (place, move, rename, delete) ──────────
    function renderSpotMarks() {
        if (!ui) return;
        ui.querySelector('.dangan-r3d-spotmarks')?.remove();
        if (!editing || !current || current.hallway) return;
        const box = document.createElement('div');
        box.className = 'dangan-r3d-spotmarks';
        for (const sp of spots) {
            const m = document.createElement('button');
            m.type = 'button';
            m.className = 'dangan-r3d-spotmark';
            m.dataset.id = sp.id;
            m.title = 'Drag to move · click to rename or delete';
            m.innerHTML = `<span class="dangan-r3d-spotmark-dia"></span><span class="dangan-r3d-spotmark-name">${escapeHtml(sp.label)}</span>`;
            m.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                closeSpotForm();
                spotDrag = { id: sp.id, moved: false, x0: e.clientX, y0: e.clientY };
            });
            box.appendChild(m);
        }
        ui.appendChild(box);
        placeSpotMarks();
    }

    function placeSpotMarks() {
        const box = ui?.querySelector('.dangan-r3d-spotmarks');
        if (!box) return;
        for (const m of box.children) {
            const sp = spots.find(x => x.id === m.dataset.id);
            const at = sp && pointToScreen(sp.point);
            m.style.display = at ? '' : 'none';
            if (at) { m.style.left = `${at.x}px`; m.style.top = `${at.y}px`; }
        }
    }

    function spotDragMove(e) {
        const d = spotDrag;
        if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
        d.moved = true;
        const p = surfaceAt(e.clientX / window.innerWidth * 100, e.clientY / window.innerHeight * 100);
        const sp = spots.find(x => x.id === d.id);
        if (p && sp) { sp.point = p; placeSpotMarks(); wake(); }
    }

    function spotDragEnd(e) {
        const d = spotDrag;
        spotDrag = null;
        const sp = spots.find(x => x.id === d.id);
        if (!sp) return;
        if (d.moved) { try { deps.onSpotMove?.(sp.id, sp.point); } catch (err) { console.warn('[3D rooms] spot move', err); } return; }
        openSpotForm({ spot: sp, x: e?.clientX ?? d.x0, y: e?.clientY ?? d.y0 });
    }

    // A small form by the spot: name it (new) or rename / delete it.
    function openSpotForm({ spot = null, point = null, x, y }) {
        closeSpotForm();
        if (!ui) return;
        const f = document.createElement('form');
        f.className = 'dangan-r3d-spotform';
        f.innerHTML = `<input type="text" maxlength="40" placeholder="What is it? (e.g. Bookshelf)" value="${escapeHtml(spot?.label || '')}">
            <button type="submit">${spot ? 'Rename' : 'Add'}</button>
            ${spot && deps.onSpotDelete ? '<button type="button" data-a="delete">Delete</button>' : ''}
            <button type="button" data-a="cancel">Cancel</button>`;
        f.style.left = `${Math.max(8, Math.min(window.innerWidth - 340, x + 14))}px`;
        f.style.top = `${Math.max(8, Math.min(window.innerHeight - 60, y + 14))}px`;
        const input = f.querySelector('input');
        f.addEventListener('pointerdown', (e) => e.stopPropagation());
        f.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSpotForm(); } });
        f.addEventListener('click', (e) => {
            const a = e.target.closest('[data-a]')?.dataset.a;
            if (!a) return;
            e.preventDefault();
            e.stopPropagation();
            if (a === 'delete' && spot) {
                spots = spots.filter(s => s.id !== spot.id);
                renderSpotMarks();
                try { deps.onSpotDelete?.(spot.id); } catch (err) { console.warn('[3D rooms] spot delete', err); }
            }
            closeSpotForm();
        });
        f.addEventListener('submit', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const label = input.value.trim().slice(0, 40);
            if (!label) { input.focus(); return; }
            closeSpotForm();
            try {
                if (spot) { spot.label = label; renderSpotMarks(); deps.onSpotRename?.(spot.id, label); }
                else deps.onSpotAdd?.(label, point);
            } catch (err) { console.warn('[3D rooms] spot edit', err); }
        });
        ui.appendChild(f);
        input.focus();
        input.select();
    }

    function setSpotAdding(on) {
        spotAdding = !!on;
        layer?.classList.toggle('is-placing', spotAdding);
        const b = ui?.querySelector('.dangan-r3d-addspot');
        if (b) {
            b.classList.toggle('is-on', spotAdding);
            b.querySelector('.dangan-ow-room-btn-label').textContent = spotAdding ? 'Click the room…' : 'Add spot';
        }
    }

    function closeSpotForm() {
        ui?.querySelector('.dangan-r3d-spotform')?.remove();
    }

    return {
        show,
        hide,
        spawnAtDoor,
        afterArrival,
        beginTalk,
        setTalkSpeaker,
        endTalk,
        isTalking: () => !!talk,
        earshot,
        burstAt,
        flyQuestion,
        examineView,
        setExamineSpots,
        getExamineSpots: () => spots.map(sp => ({ ...sp, point: sp.point.slice() })),
        // Where each spot sits on this room's model, by label (room cfg
        // `examine`, shared by every save as the model is).
        spotPoint: (label) => { const p = current?.cfg?.examine?.[String(label || '').toLowerCase()]; return p ? p.slice() : null; },
        setSpotPoint: (label, point) => {
            if (!current?.cfg || !Array.isArray(point)) return;
            current.cfg.examine[String(label || '').toLowerCase()] = point.slice();
            deps.saveSettings?.();
        },
        forgetSpotPoint: (label) => {
            if (!current?.cfg) return;
            delete current.cfg.examine[String(label || '').toLowerCase()];
            deps.saveSettings?.();
        },
        captureView,
        viewPoint,
        describeView,
        isActive,
        isHallway: () => !!current?.hallway,
        activePinId: () => current?.pin?.id || null,
        setActors,
        setCorpses,
        setFrozen,
        setAsideHold,
        sinkActors,
        reappear,
        findTrialDoor,
        beginGroupDrag,
        refreshUi: () => { syncBlocks(); syncAssets(); renderUi(); wake(); },
        // Settings changed (scale, camera height, character size): re-place
        // the camera and the people now.
        refresh: refreshView,
        // Free the mouse for something else (the Call key's picker), without
        // that counting as Esc.
        releaseMouse: release,
        openPause,
        isPaused: () => !!pause?.isOpen(),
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
        _res: () => ({ resScale, frameEma }),
        perfCheck,
    };
}

// THH's pink neon "?" (loading between areas, and as a talk starts): a
// glowing tube outline of a question mark.
let neonSeq = 0;
function neonQuestion(cls = '') {
    const d = 'M -24 -30 C -24 -62 30 -66 32 -34 C 34 -10 6 -8 6 14 L 6 22';
    const id = `dangan-neon-${++neonSeq}`;
    // A tube: the thick stroke with its middle cut out, so the scene shows
    // through, plus a soft glow.
    return `<svg class="dangan-r3d-neon ${cls}" viewBox="-60 -80 120 140" aria-hidden="true">
        <defs><mask id="${id}" maskUnits="userSpaceOnUse" x="-60" y="-80" width="120" height="140">
            <rect x="-60" y="-80" width="120" height="140" fill="#000"/>
            <path d="${d}" fill="none" stroke="#fff" stroke-width="17" stroke-linecap="round"/><circle cx="6" cy="44" r="10.5" fill="#fff"/>
            <path d="${d}" fill="none" stroke="#000" stroke-width="8" stroke-linecap="round"/><circle cx="6" cy="44" r="5" fill="#000"/>
        </mask></defs>
        <path class="n-glow" d="${d}"/><circle class="n-glow" cx="6" cy="44" r="7"/>
        <rect class="n-tube" x="-60" y="-80" width="120" height="140" mask="url(#${id})"/>
    </svg>`;
}

function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
