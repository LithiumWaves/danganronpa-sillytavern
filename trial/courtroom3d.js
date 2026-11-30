// trial/courtroom3d.js
//
// Optional 3D courtroom for the Class Trial. A user-supplied glTF/GLB room is
// drawn with WebGL, the cast stand in it as flat sprites behind the podium
// railing, all facing the centre of the ring, and a small "director" moves the
// camera the way Danganronpa does: hard cuts to a waist-up framing of whoever
// is talking, slow drifts while they talk, an orbit around the ring for the
// Nonstop Debate intro, fast swoops along the ring between debate speakers,
// and a level shot of Monokuma on his throne.
//
// Three.js is vendored (vendor/three) and only imported the first time 3D
// mode is used, so the extension pays nothing for it while the option is off.
// No courtroom model ships with the extension; the user points the setting at
// their own .glb/.gltf file.
//
// Every model is normalised on load: centred on the origin, floor at y=0,
// scaled so its horizontal radius is ROOM_RADIUS units. Numbers below are in
// those units. The defaults are measured from the Sketchfab "Danganronpa Trial
// Grounds" model (CC-BY-4.0, timedrfreeman): podium railing at r 1.67-1.91
// with its top at y~1.29, 16 podium centres at 22.5deg steps, throne at
// 180deg, r~5.6.

import { INTRO_SEQUENCES, CAMERA_MOVES } from './cameraShots.js';
import { compiledMove } from './cameraMoves.js';
import { loadThree } from '../vfx/threeLoader.js';

const ROOM_RADIUS = 10;
const PODIUMS = 16;
const UNITS_PER_170CM = 2.0;   // a 170 cm character's sprite image is this tall
// Danganronpa sprites stop around mid-thigh or the knees, so the image bottom
// sits below the railing (spriteBase) rather than on the floor; the railing
// top (y~1.29) then crosses the sprite around the hips.
// Dialogue shots frame this reference character, whatever the speaker's size,
// so Character Size changes how big people are, not the zoom.
const REF_LOOK_FRAC = 0.66;    // aim at the chest of a 170 cm sprite
const REF_VISIBLE = 1.8;       // world units visible top-to-bottom in a dialogue shot
const THRONE_RADIUS = 5.1;    // seat cushion, in front of the backrest
const THRONE_SEAT_Y = 1.45;
// Other hosts (the Monokubs…) stand on the floor either side of the throne, taking turns
// left and right and working outwards.
const HOST_RADIUS = 4.9;       // at the foot of the throne
const HOST_STEP = 0.2;         // radians between neighbours (~1 unit)
const HOST_BASE_Y = 0.22;      // standing on the floor
const DEAD_PORTRAIT_H = 0.85;  // memorial portraits are a fixed size
const DEAD_PORTRAIT_Y = 1.05;  // ...propped up on the podium
// After the verdict (Phase N) the living stand on the floor in front of the
// podium ring, on the side across from the throne, facing out (the camera).
const STAND_RADIUS = 3.7;      // first row, just outside the podiums
const STAND_ROW_GAP = 0.9;     // a second row behind it when the class is large
const STAND_SPACING = 0.78;    // world units between neighbours
const STAND_PER_ROW = 9;
const STAND_BASE_Y = 0.02;

// Bump when the meaning of the numeric settings changes, so values saved by
// an older version fall back to the new defaults instead of misframing.
const SETTINGS_VERSION = 3;

export const COURTROOM_3D_DEFAULTS = Object.freeze({
    version: SETTINGS_VERSION,
    enabled: false,
    modelUrl: 'assets/courtroom3d/courtroom.glb',
    rotationDeg: 0,       // which direction podium 0 faces
    direction: 1,         // 1 = seats run clockwise, -1 = counter-clockwise
    charScale: 1,         // multiplies every character's height
    charDistance: 2.2,    // how far from the centre characters stand
    spriteBase: 0.4,      // height of the sprite image's bottom edge
    fov: 32,              // dialogue shot field of view
    shotDistance: 1,      // multiplies the camera's distance in dialogue shots
    shotHeight: 0,        // raises or lowers the dialogue camera
    throneLift: 0,        // raises or lowers Monokuma on the throne
});

const NUMERIC_KEYS = ['rotationDeg', 'charScale', 'charDistance', 'spriteBase', 'fov', 'shotDistance', 'shotHeight', 'throneLift'];

export function normalizeCourtroom3dSettings(raw) {
    const out = { ...COURTROOM_3D_DEFAULTS };
    if (!raw || typeof raw !== 'object') return out;
    if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled;
    if (typeof raw.modelUrl === 'string') out.modelUrl = raw.modelUrl.trim();
    if (raw.version !== SETTINGS_VERSION) return out;
    for (const k of NUMERIC_KEYS) {
        const v = Number(raw[k]);
        if (Number.isFinite(v)) out[k] = v;
    }
    out.direction = Number(raw.direction) === -1 ? -1 : 1;
    return out;
}


// Parsed + normalised model, cached by resolved URL so rebuilding the
// carousel (speaker changes, re-entering a trial) doesn't re-download it.
const modelCache = new Map();

function resolveModelUrl(url, extensionFolderPath) {
    const u = String(url || '').trim();
    if (!u) return '';
    if (/^(https?:|blob:|data:|\/)/i.test(u)) return u;
    const base = String(extensionFolderPath || '').replace(/\/+$/, '');
    return base ? `${base}/${u.replace(/^\.?\/+/, '')}` : u;
}

async function loadModel(url) {
    if (modelCache.has(url)) return modelCache.get(url);
    const promise = (async () => {
        const { THREE, GLTFLoader } = await loadThree();
        const gltf = await new GLTFLoader().loadAsync(url);
        const root = gltf.scene || gltf.scenes?.[0];
        if (!root) throw new Error('model has no scene');

        const box = new THREE.Box3().setFromObject(root);
        if (box.isEmpty()) throw new Error('model is empty');
        const size = box.getSize(new THREE.Vector3());
        const centre = box.getCenter(new THREE.Vector3());
        const radius = Math.max(size.x, size.z) / 2 || 1;
        const holder = new THREE.Group();
        root.position.set(-centre.x, -box.min.y, -centre.z);
        holder.add(root);
        holder.scale.setScalar(ROOM_RADIUS / radius);
        // The room's height in scene units, so camera moves stay inside it.
        holder.userData.roomHeight = size.y * (ROOM_RADIUS / radius);

        // Game-rip rooms have their lighting baked into the textures; lit PBR
        // materials come out dark or shiny, so render everything unlit.
        root.traverse((obj) => {
            if (!obj.isMesh) return;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            const next = mats.map((m) => {
                if (!m) return m;
                const basic = new THREE.MeshBasicMaterial({
                    map: m.map || null,
                    color: m.color ? m.color.clone() : 0xffffff,
                    vertexColors: !!m.vertexColors,
                    transparent: !!m.transparent,
                    opacity: m.opacity ?? 1,
                    alphaTest: m.alphaTest || 0,
                    side: m.side ?? THREE.FrontSide,
                });
                m.dispose?.();
                return basic;
            });
            obj.material = Array.isArray(obj.material) ? next : next[0];
        });
        return holder;
    })();
    modelCache.set(url, promise);
    promise.catch(() => modelCache.delete(url));
    return promise;
}

// Sprite textures, shared across trials and keyed by URL.
const textureCache = new Map();

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

// Attach a 3D view inside `container` (the existing #dangan-gcp-bg-loop div,
// so the Monokuma fade and other opacity rules keep working on it).
// Resolves to a controller, or throws if Three.js or the model won't load.
//
// Options:
//   timeScale(dtMs) -> dtMs   camera clock (NSD passes debateDelta so hit-stop
//                             and slow-mo freeze or slow the camera)
//   isPaused() -> bool        skip rendering while an opaque UI covers the room
//   onFrame(rects)            after each render: Map name -> {x,y,w,h,visible}
//                             in viewport pixels, for lining up DOM proxies
export async function createCourtroom3d({ container, settings, extensionFolderPath, timeScale, isPaused, onFrame }) {
    const cfg = normalizeCourtroom3dSettings(settings);
    const url = resolveModelUrl(cfg.modelUrl, extensionFolderPath);
    if (!url) throw new Error('no model URL set');

    const { THREE } = await loadThree();
    const model = await loadModel(url);

    const canvas = document.createElement('canvas');
    canvas.className = 'dangan-courtroom3d-canvas';
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);
    scene.add(model);
    const castGroup = new THREE.Group();
    scene.add(castGroup);

    const camera = new THREE.PerspectiveCamera(cfg.fov, 16 / 9, 0.05, ROOM_RADIUS * 20);
    const texLoader = new THREE.TextureLoader();
    const planeGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0); // origin at bottom centre

    let clockScale = typeof timeScale === 'function' ? timeScale : null;
    let disposed = false;
    let rafId = 0;
    let lastNow = 0;
    let seatCount = PODIUMS;
    const reducedMotion = !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    // ── Cast ──────────────────────────────────────────────────────────────
    // name -> { name, seat, heightCm, lift, dead, mesh, url, aspect }
    const actors = new Map();

    function podiumAngle(podium) {
        const step = (Math.PI * 2) / PODIUMS;
        return THREE.MathUtils.degToRad(cfg.rotationDeg) + cfg.direction * podium * step;
    }

    // Seated index -> angle. Up to 16 people stand at podium centres, spread
    // evenly over the 16 podiums; more than that are spaced evenly around the
    // ring so nobody shares a podium.
    function seatAngle(idx) {
        const n = Math.max(1, seatCount);
        const i = ((Math.round(idx) % n) + n) % n;
        if (n <= PODIUMS) return podiumAngle(Math.round(i * PODIUMS / n) % PODIUMS);
        return THREE.MathUtils.degToRad(cfg.rotationDeg) + cfg.direction * i * (Math.PI * 2 / n);
    }

    function hostOffset(a) {
        const i = Math.max(0, Math.floor(Number(a.hostSlot) || 0));
        const side = i % 2 === 0 ? 1 : -1;
        return side * HOST_STEP * (Math.floor(i / 2) + 1);
    }

    function actorAngle(a) {
        if (a.seat === 'host') return podiumAngle(PODIUMS / 2) + cfg.direction * hostOffset(a);
        return a.seat === 'throne' ? podiumAngle(PODIUMS / 2) : seatAngle(a.seat);
    }

    function actorHeight(a) {
        if (a.dead) return DEAD_PORTRAIT_H;
        const cm = Number(a.heightCm) > 0 ? Number(a.heightCm) : (a.seat === 'throne' || a.seat === 'host' ? 65 : 170);
        return (cm / 170) * UNITS_PER_170CM * cfg.charScale;
    }

    function actorBase(a) {
        if (a.seat === 'throne') return THRONE_SEAT_Y + cfg.throneLift;
        if (a.seat === 'host') return HOST_BASE_Y + cfg.throneLift;
        if (a.dead) return DEAD_PORTRAIT_Y;
        return cfg.spriteBase + (a.lift || 0);
    }

    function actorRadius(a) {
        if (a.seat === 'host') return HOST_RADIUS;
        return a.seat === 'throne' ? THRONE_RADIUS : cfg.charDistance;
    }

    let standing = false;
    // Where a living, seated actor stands after the verdict, or null.
    function standSpot(a) {
        if (!standing || a.dead || a.seat === 'throne' || a.seat === 'host' || typeof a.seat !== 'number') return null;
        const living = [...actors.values()]
            .filter(x => !x.dead && typeof x.seat === 'number')
            .sort((x, y) => x.seat - y.seat);
        const i = living.indexOf(a);
        if (i < 0) return null;
        const rows = Math.ceil(living.length / STAND_PER_ROW);
        const perRow = Math.ceil(living.length / rows);
        const row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, living.length - row * perRow);
        const col = i % perRow;
        // The last row stands just outside the podiums; earlier rows stand in
        // front of it (nearer the camera), offset by half a step.
        const r = STAND_RADIUS + (rows - 1 - row) * STAND_ROW_GAP;
        // Wide sprites need more room; the body is about 60% of the image.
        const widest = Math.max(...living.map(x => actorHeight(x) * (x.aspect || 0.6)));
        const step = Math.min(1.3, Math.max(STAND_SPACING, widest * 0.62)) / r;
        const mid = podiumAngle(PODIUMS / 2) + Math.PI;
        const ang = mid + (col - (inRow - 1) / 2 + (row % 2 ? 0.5 : 0)) * step;
        return { ang, r };
    }

    function layoutActor(a) {
        const spot = standSpot(a);
        if (spot) {
            const h = actorHeight(a);
            a.mesh.position.set(Math.sin(spot.ang) * spot.r, STAND_BASE_Y, Math.cos(spot.ang) * spot.r);
            // Facing out of the ring, toward the standing camera.
            a.mesh.rotation.set(0, Math.atan2(a.mesh.position.x, a.mesh.position.z), 0);
            a.mesh.scale.set(h * (a.aspect || 0.6), h, 1);
            return;
        }
        const ang = actorAngle(a);
        const r = actorRadius(a);
        const h = actorHeight(a);
        a.mesh.position.set(Math.sin(ang) * r, actorBase(a), Math.cos(ang) * r);
        // Everyone faces the centre of the ring (no billboarding), so the
        // cast keeps a fixed orientation as the camera moves around them.
        a.mesh.rotation.set(0, Math.atan2(-a.mesh.position.x, -a.mesh.position.z), 0);
        a.mesh.scale.set(h * (a.aspect || 0.6), h, 1);
    }

    function makeActorMesh() {
        const mat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.5, depthWrite: true, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(planeGeo, mat);
        mesh.visible = false; // until a texture arrives
        castGroup.add(mesh);
        return mesh;
    }

    function loadTexture(src) {
        if (textureCache.has(src)) return textureCache.get(src);
        const p = new Promise((resolve, reject) => {
            texLoader.load(src, (tex) => {
                tex.colorSpace = THREE.SRGBColorSpace;
                tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
                resolve(tex);
            }, undefined, reject);
        });
        textureCache.set(src, p);
        p.catch(() => textureCache.delete(src));
        return p;
    }

    // ── Camera rig ────────────────────────────────────────────────────────
    // A "rig" is { pos: Vector3, look: Vector3, roll: rad, fov: deg }.
    //
    // A channel is one camera plus its motion state: the active shot
    // (rigAt(tMs) gives the base framing) and a drift (a slow offset layered
    // on top). Both run on the (scaled) camera clock. The main view is
    // channel `main`; Mass Panic Debate adds one channel per split-screen
    // panel (see setPanels).
    const ZERO_DRIFT = { dolly: 0, truck: 0, pedestal: 0, roll: 0 };

    function makeChannel(cam) {
        const ch = {
            cam,
            rig: { pos: new THREE.Vector3(), look: new THREE.Vector3(0, 1.6, 1), roll: 0, fov: cfg.fov },
            shot: null,   // { rigAt(t), t, duration, loop }
            drift: null,  // { from, to, t, duration }
        };
        return ch;
    }

    function chDriftOffset(ch) {
        const drift = ch.drift;
        if (!drift) return ZERO_DRIFT;
        const k = easeInOut(Math.min(1, drift.t / drift.duration));
        const out = {};
        for (const key of Object.keys(ZERO_DRIFT)) out[key] = drift.from[key] + (drift.to[key] - drift.from[key]) * k;
        return out;
    }

    const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _move = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
    function chApply(ch) {
        const rig = ch.rig, cam = ch.cam;
        const base = ch.shot ? ch.shot.rigAt(ch.shot.t) : rig;
        const off = chDriftOffset(ch);
        _fwd.copy(base.look).sub(base.pos);
        const dist = _fwd.length() || 1;
        _fwd.normalize();
        _right.crossVectors(_fwd, _up).normalize();
        _move.copy(_fwd).multiplyScalar(off.dolly * dist)
            .addScaledVector(_right, off.truck)
            .add(_up.clone().multiplyScalar(off.pedestal));
        if (base !== rig) { rig.pos.copy(base.pos); rig.look.copy(base.look); }
        rig.pos.add(_move);
        rig.look.add(_move);
        rig.roll = base.roll + off.roll;
        rig.fov = base.fov;

        cam.position.copy(rig.pos);
        cam.up.set(0, 1, 0);
        cam.lookAt(rig.look);
        if (rig.roll) cam.rotateZ(rig.roll);
        // Split-screen panels frame their subject smaller (wider lens) and
        // off-centre (view offset), so it sits in the panel's own area.
        const fov = ch.fovScale && ch.fovScale !== 1
            ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(rig.fov) / 2) / ch.fovScale))
            : rig.fov;
        if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    }

    function chStep(ch, dt) {
        const { shot, drift } = ch;
        if (shot) shot.t = shot.loop ? shot.t + dt : Math.min(shot.duration, shot.t + dt);
        if (drift) drift.t = Math.min(drift.duration, drift.t + dt);
    }

    function chAnimating(ch) {
        const { shot, drift } = ch;
        return !!(shot && (shot.loop || shot.t < shot.duration)) || !!(drift && drift.t < drift.duration);
    }

    const main = makeChannel(camera);
    const rig = main.rig;

    function copyRig(r) {
        return { pos: r.pos.clone(), look: r.look.clone(), roll: r.roll, fov: r.fov };
    }

    function lerpRig(a, b, t) {
        return {
            pos: a.pos.clone().lerp(b.pos, t),
            look: a.look.clone().lerp(b.look, t),
            roll: a.roll + (b.roll - a.roll) * t,
            fov: a.fov + (b.fov - a.fov) * t,
        };
    }

    // Dialogue framing of whoever stands at angle `ang`, radius `r`: the
    // camera sits across the ring centre at chest height and frames a
    // standard 170 cm character from the podium railing to above the head.
    function dialogueRig(ang, r, { fov = cfg.fov, distMul = 1 } = {}) {
        const sx = Math.sin(ang), sz = Math.cos(ang);
        const lookY = cfg.spriteBase + UNITS_PER_170CM * cfg.charScale * REF_LOOK_FRAC;
        const d = (REF_VISIBLE * cfg.charScale / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2))) * cfg.shotDistance * distMul;
        const camY = lookY - 0.05 + cfg.shotHeight;
        return {
            pos: new THREE.Vector3(sx * (r - d), camY, sz * (r - d)),
            look: new THREE.Vector3(sx * r, lookY, sz * r),
            roll: 0,
            fov,
        };
    }

    // A standing actor (after the verdict): framed from outside the ring,
    // looking in at them, the same size as a podium shot.
    function standingDialogueRig(spot, { fov = cfg.fov, distMul = 1 } = {}) {
        const sx = Math.sin(spot.ang), sz = Math.cos(spot.ang);
        const lookY = STAND_BASE_Y + UNITS_PER_170CM * cfg.charScale * REF_LOOK_FRAC;
        const d = (REF_VISIBLE * cfg.charScale / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2))) * cfg.shotDistance * distMul;
        return {
            pos: new THREE.Vector3(sx * (spot.r + d), lookY - 0.05 + cfg.shotHeight, sz * (spot.r + d)),
            look: new THREE.Vector3(sx * spot.r, lookY, sz * spot.r),
            roll: 0,
            fov,
        };
    }

    function rigForActor(a, opts) {
        const spot = standSpot(a);
        if (spot) return standingDialogueRig(spot, opts);
        if (a.seat === 'throne') return throneRig();
        if (a.seat === 'host') return hostRig(a);
        return dialogueRig(actorAngle(a), actorRadius(a), opts);
    }

    // Framing for a seat index (whether or not anyone is standing there).
    function rigForSeat(idx, opts) {
        return dialogueRig(seatAngle(idx), cfg.charDistance, opts);
    }

    // Monokuma: a level shot from just behind the podiums in front of the
    // throne, at his eye height.
    function throneRig() {
        const ang = podiumAngle(PODIUMS / 2);
        const sx = Math.sin(ang), sz = Math.cos(ang);
        const throneActor = [...actors.values()].find(a => a.seat === 'throne');
        const eyeY = THRONE_SEAT_Y + cfg.throneLift + (throneActor ? actorHeight(throneActor) : 0.75) * 0.55;
        const camR = cfg.charDistance + 0.6;
        return {
            pos: new THREE.Vector3(sx * camR, eyeY, sz * camR),
            look: new THREE.Vector3(sx * THRONE_RADIUS, eyeY, sz * THRONE_RADIUS),
            roll: 0,
            fov: cfg.fov,
        };
    }

    // A host beside the throne: the same level shot, at their eye height.
    function hostRig(a) {
        const ang = actorAngle(a);
        const sx = Math.sin(ang), sz = Math.cos(ang);
        const eyeY = actorBase(a) + actorHeight(a) * 0.6;
        const camR = cfg.charDistance + 0.6;
        return {
            pos: new THREE.Vector3(sx * camR, eyeY, sz * camR),
            look: new THREE.Vector3(sx * HOST_RADIUS, eyeY, sz * HOST_RADIUS),
            roll: 0,
            fov: cfg.fov,
        };
    }

    // After the verdict: from beyond the standing class, looking across the
    // ring at the throne, the class in front (the last frame of the results clip).
    function standingRig() {
        const ang = podiumAngle(PODIUMS / 2);
        const sx = Math.sin(ang), sz = Math.cos(ang);
        const camR = Math.min(ROOM_RADIUS - 0.8, STAND_RADIUS + STAND_ROW_GAP + 4.4);
        return {
            pos: new THREE.Vector3(-sx * camR, 1.9, -sz * camR),
            look: new THREE.Vector3(sx * 1.5, 1.35, sz * 1.5),
            roll: 0,
            fov: 52,
        };
    }

    // Elevated view from behind the centre, looking across the ring toward
    // angle `ang` (the NSD intro / wide establishing shot in the reference).
    function wideRig(ang) {
        const sx = Math.sin(ang), sz = Math.cos(ang);
        const back = 1.6;
        return {
            pos: new THREE.Vector3(-sx * back, 3.3, -sz * back),
            look: new THREE.Vector3(sx * cfg.charDistance, 1.15, sz * cfg.charDistance),
            roll: 0,
            fov: 52,
        };
    }

    function applyRig() { chApply(main); }

    // ── Render + projection ───────────────────────────────────────────────
    const corner = new THREE.Vector3();
    function projectActors() {
        if (typeof onFrame !== 'function') return;
        const rect = canvas.getBoundingClientRect();
        const out = new Map();
        for (const a of actors.values()) {
            if (!a.mesh.visible || !castGroup.visible) { out.set(a.name, { visible: false }); continue; }
            a.mesh.updateMatrixWorld();
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, behind = false;
            for (const [cx, cy] of [[-0.5, 0], [0.5, 0], [-0.5, 1], [0.5, 1]]) {
                corner.set(cx, cy, 0).applyMatrix4(a.mesh.matrixWorld).project(camera);
                if (corner.z > 1) behind = true;
                const px = rect.left + (corner.x + 1) / 2 * rect.width;
                const py = rect.top + (1 - corner.y) / 2 * rect.height;
                minX = Math.min(minX, px); maxX = Math.max(maxX, px);
                minY = Math.min(minY, py); maxY = Math.max(maxY, py);
            }
            out.set(a.name, behind ? { visible: false } : { visible: true, x: minX, y: minY, w: maxX - minX, h: maxY - minY });
        }
        try { onFrame(out); } catch (err) { console.warn('[Dangan][3D] onFrame failed', err); }
    }

    function render() {
        if (disposed) return;
        applyRig();
        if (isPaused?.()) return;
        if (split) renderSplit();
        else renderer.render(scene, camera);
        projectActors();
    }

    // ── Split screen (Mass Panic Debate) ──────────────────────────────────
    // Each panel has its own camera channel, rendered full-size into its own
    // target; one full-screen pass then picks the panel for every pixel from
    // two slash lines (normalised screen space, y down; same rule as
    // vfx/mpdPanels.js panelAtNorm), dims chained panels and draws the slashes.
    let split = null; // { chans, rts, mat, quadScene, quadCam }

    const SPLIT_VERT = `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
    const SPLIT_FRAG = `
        uniform sampler2D t0;
        uniform sampler2D t1;
        uniform sampler2D t2;
        uniform vec4 l1;
        uniform vec4 l2;
        uniform vec2 res;
        uniform vec3 dim;
        uniform float bw;
        uniform float count;
        varying vec2 vUv;
        float side(vec4 l, vec2 p) { return (l.z - l.x) * (p.y - l.y) - (l.w - l.y) * (p.x - l.x); }
        float pxDist(vec4 l, vec2 p) {
            vec2 a = l.xy * res, b = l.zw * res, q = p * res, d = b - a;
            return abs(d.x * (q.y - a.y) - d.y * (q.x - a.x)) / max(length(d), 1e-4);
        }
        void main() {
            vec2 p = vec2(vUv.x, 1.0 - vUv.y);
            float s1 = side(l1, p);
            vec4 c;
            float dm;
            if (s1 > 0.0) { c = texture2D(t0, vUv); dm = dim.x; }
            else if (count < 2.5 || side(l2, p) < 0.0) { c = texture2D(t1, vUv); dm = dim.y; }
            else { c = texture2D(t2, vUv); dm = dim.z; }
            c.rgb *= 1.0 - dm;
            float d = min(pxDist(l1, p), (s1 > 0.0 || count < 2.5) ? 1e5 : pxDist(l2, p));
            float edge = bw > 0.0 ? 1.0 - smoothstep(bw * 0.5, bw * 0.5 + 1.0, d) : 0.0;
            vec3 slash = mix(vec3(0.22, 0.0, 0.02), vec3(0.9, 0.06, 0.12), 1.0 - smoothstep(0.0, bw * 0.22, d));
            gl_FragColor = vec4(mix(c.rgb, slash, edge), 1.0);
            #include <colorspace_fragment>
        }`;

    function splitSize() {
        return renderer.getDrawingBufferSize(new THREE.Vector2());
    }

    function applyPanelView(ch, size) {
        const [fx, fy] = ch.focus || [0.5, 0.5];
        ch.cam.aspect = size.x / Math.max(1, size.y);
        ch.cam.setViewOffset(size.x, size.y, (0.5 - fx) * size.x, (0.5 - fy) * size.y, size.x, size.y);
    }

    function renderSplit() {
        const size = splitSize();
        for (let i = 0; i < split.chans.length; i++) {
            const ch = split.chans[i];
            chApply(ch);
            renderer.setRenderTarget(split.rts[i]);
            renderer.render(scene, ch.cam);
        }
        renderer.setRenderTarget(null);
        split.mat.uniforms.res.value.set(size.x, size.y);
        renderer.render(split.quadScene, split.quadCam);
    }

    function disposeSplit() {
        if (!split) return;
        for (const rt of split.rts) rt.dispose();
        split.mat.dispose();
        split.quad.geometry.dispose();
        split = null;
        panelChannels = [];
    }

    // spec: { lines: { slash1: [x0,y0,x1,y1], slash2: [...] },
    //         panels: [{ focus: [x, y], scale }, ...],   2 or 3 panels
    //         border }                                    slash width in px (default 5; 0 = none)
    // or null to end. Three panels: slash1 splits off panel 0, slash2 splits
    // 1 from 2 (Mass Panic). Two panels: slash1 alone, panel 0 on its
    // positive side (Rebuttal Showdown).
    function setSplit(spec) {
        disposeSplit();
        const count = Array.isArray(spec?.panels) ? spec.panels.length : 0;
        if (count !== 2 && count !== 3) { render(); return false; }
        const size = splitSize();
        const from = currentRig();
        const chans = [], rts = [];
        for (const layout of spec.panels) {
            const cam = new THREE.PerspectiveCamera(cfg.fov, camera.aspect, 0.05, ROOM_RADIUS * 20);
            // Layer i+1 carries panel i's own statement text (nsdText3d `layer`).
            cam.layers.enable(chans.length + 1);
            const ch = makeChannel(cam);
            ch.focus = layout.focus;
            ch.fovScale = Number(layout.scale) || 1;
            applyPanelView(ch, size);
            chSetShot(ch, () => from);
            chans.push(ch);
            rts.push(new THREE.WebGLRenderTarget(size.x, size.y));
        }
        const l = spec.lines || {};
        const mat = new THREE.ShaderMaterial({
            uniforms: {
                t0: { value: rts[0].texture },
                t1: { value: rts[1].texture },
                t2: { value: rts[count - 1].texture },
                l1: { value: new THREE.Vector4(...(l.slash1 || [0.5, 0, 0.22, 1])) },
                l2: { value: new THREE.Vector4(...(l.slash2 || [0.42, 0.4, 1, 0.92])) },
                res: { value: new THREE.Vector2(size.x, size.y) },
                dim: { value: new THREE.Vector3(0, 0, 0) },
                bw: { value: (spec.border ?? 5) * Math.min(window.devicePixelRatio || 1, 2) },
                count: { value: count },
            },
            vertexShader: SPLIT_VERT,
            fragmentShader: SPLIT_FRAG,
            depthTest: false,
            depthWrite: false,
        });
        const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
        const quadScene = new THREE.Scene();
        quadScene.add(quad);
        split = { chans, rts, mat, quad, quadScene, quadCam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
        panelChannels = chans;
        wake();
        render();
        return true;
    }

    // Extra per-frame work (e.g. the 3D debate text) and keep-alive holds.
    const frameHooks = new Set();
    const holds = new Set();

    // Extra cameras (Mass Panic Debate split screen), set by setPanels.
    let panelChannels = [];

    function animating() {
        if (holds.size) return true;
        return chAnimating(main) || panelChannels.some(chAnimating);
    }

    function tick(now) {
        rafId = 0;
        if (disposed) return;
        const raw = Math.min(100, now - (lastNow || now));
        lastNow = now;
        let dt = clockScale ? clockScale(raw) : raw;
        if (!Number.isFinite(dt) || dt < 0) dt = 0;
        chStep(main, dt);
        for (const ch of panelChannels) chStep(ch, dt);
        applyRig();
        for (const hook of frameHooks) {
            try { hook(dt, raw, now); } catch (err) { console.warn('[Dangan][3D] frame hook failed', err); }
        }
        render();
        if (animating()) rafId = requestAnimationFrame(tick);
    }

    let currentMove = null;   // { id, target } of the last playMove (cleared by any other shot)
    function wake() {
        if (rafId || disposed) return;
        lastNow = 0;
        rafId = requestAnimationFrame(tick);
    }

    function chSetShot(ch, rigAt, duration = 0, loop = false) {
        if (ch === main) currentMove = null;
        ch.shot = { rigAt, t: 0, duration, loop };
        wake();
        if (!duration && !loop) render();
    }

    function chStartDrift(ch, to, duration) {
        if (reducedMotion) { ch.drift = null; return; }
        // Continue from wherever the current drift has got to, so chained
        // drifts within one shot never snap back to the base framing.
        ch.drift = { from: { ...chDriftOffset(ch) }, to: { ...ZERO_DRIFT, ...to }, t: 0, duration };
        wake();
    }

    function chCurrent(ch) {
        chApply(ch);
        return copyRig(ch.rig);
    }

    const setShot = (rigAt, duration, loop) => chSetShot(main, rigAt, duration, loop);
    const startDrift = (to, duration) => chStartDrift(main, to, duration);

    function currentRig() {
        applyRig();
        return copyRig(rig);
    }

    // Slow push-in / truck / tilt while someone talks (the reference video's
    // dialogue shots never sit perfectly still).
    const IDLE_DRIFTS = [
        { dolly: 0.08 }, { dolly: 0.05, truck: 0.12 }, { dolly: 0.05, truck: -0.12 },
        { pedestal: 0.08, dolly: 0.04 }, { roll: THREE.MathUtils.degToRad(1.2), dolly: 0.04 },
        { roll: THREE.MathUtils.degToRad(-1.2), dolly: 0.04 },
    ];
    let lastIdle = -1;
    function idleDrift(ch = main) {
        let i;
        do { i = Math.floor(Math.random() * IDLE_DRIFTS.length); } while (i === lastIdle && IDLE_DRIFTS.length > 1);
        lastIdle = i;
        chStartDrift(ch, IDLE_DRIFTS[i], 9000);
    }

    function resolveTarget(target) {
        if (target && typeof target === 'object' && 'pos' in target) return target;
        if (typeof target === 'number') {
            const n = Math.max(1, seatCount);
            const i = ((Math.round(target) % n) + n) % n;
            const a = [...actors.values()].find(x => x.seat === i);
            return a ? rigForActor(a) : rigForSeat(i);
        }
        const a = actors.get(String(target || ''));
        return a ? rigForActor(a) : null;
    }

    function angleOfTarget(target) {
        if (typeof target === 'number') return seatAngle(target);
        const a = actors.get(String(target || ''));
        return a ? actorAngle(a) : 0;
    }

    // Context for a keyframed move (trial/cameraMoves.js) framed on `target`.
    function moveCtx(target) {
        const unit = UNITS_PER_170CM * cfg.charScale;
        const room = {
            ringR: cfg.charDistance,
            chestY: cfg.spriteBase + unit * REF_LOOK_FRAC,
            unit,
            dir: cfg.direction || 1,
        };
        const frameOf = (std, ang, r) => ({
            ang, r, lookY: std.look.y, camY: std.pos.y,
            d0: Math.max(0.2, Math.hypot(std.pos.x - std.look.x, std.pos.z - std.look.z)),
        });
        const thr = throneRig();
        const throne = frameOf(thr, podiumAngle(PODIUMS / 2), THRONE_RADIUS);
        let std, ang, r;
        const a = typeof target === 'number' ? null : actors.get(String(target || ''));
        if (a && a.seat === 'throne') {
            return { ...room, targetAng: throne.ang, targetR: throne.r, lookY: throne.lookY, camY: throne.camY, d0: throne.d0, fov0: thr.fov, throne };
        }
        if (a) { std = rigForActor(a); ang = actorAngle(a); r = actorRadius(a); }
        else {
            const idx = typeof target === 'number' ? target : 0;
            std = resolveTarget(idx) || rigForSeat(idx);
            ang = angleOfTarget(idx);
            r = Math.hypot(std.look.x, std.look.z) || cfg.charDistance;
        }
        const f = frameOf(std, ang, r);
        return { ...room, targetAng: f.ang, targetR: f.r, lookY: f.lookY, camY: f.camY, d0: f.d0, fov0: std.fov, throne };
    }

    // Plain-array rig (cameraShots.js) -> Vector3 rig.
    function toRig(p) {
        return { pos: new THREE.Vector3(...p.pos), look: new THREE.Vector3(...p.look), roll: p.roll || 0, fov: p.fov };
    }

    // Fast move along the ring from `from` to `endRig`, pulling wider
    // mid-way. Interpolates around the ring centre, then blends out the
    // difference so off-axis framings (yaw, lateral) start and end exactly.
    function makeSwoop(from, endRig, duration) {
        const angFrom = Math.atan2(from.look.x, from.look.z);
        const angTo = Math.atan2(endRig.look.x, endRig.look.z);
        let d = angTo - angFrom;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        const r0 = Math.hypot(from.look.x, from.look.z) || cfg.charDistance;
        const r1 = Math.hypot(endRig.look.x, endRig.look.z) || cfg.charDistance;
        const camR0 = Math.hypot(from.pos.x, from.pos.z) * Math.sign(from.pos.x * from.look.x + from.pos.z * from.look.z || 1);
        const camR1 = Math.hypot(endRig.pos.x, endRig.pos.z) * Math.sign(endRig.pos.x * endRig.look.x + endRig.pos.z * endRig.look.z || 1);
        const polar = (ang, camR, y) => new THREE.Vector3(Math.sin(ang) * camR, y, Math.cos(ang) * camR);
        const err0 = from.pos.clone().sub(polar(angFrom, camR0, from.pos.y));
        const err1 = endRig.pos.clone().sub(polar(angTo, camR1, endRig.pos.y));
        return (t) => {
            const k = easeInOut(Math.min(1, t / duration));
            const ang = angFrom + d * k;
            const sx = Math.sin(ang), sz = Math.cos(ang);
            const bulge = Math.sin(Math.PI * k);          // widest mid-move
            const lookR = r0 + (r1 - r0) * k;
            const camR = camR0 + (camR1 - camR0) * k - bulge * 0.6;
            const pos = new THREE.Vector3(sx * camR, from.pos.y + (endRig.pos.y - from.pos.y) * k + bulge * 0.25, sz * camR)
                .addScaledVector(err0, 1 - k).addScaledVector(err1, k);
            return {
                pos,
                look: new THREE.Vector3(sx * lookR, from.look.y + (endRig.look.y - from.look.y) * k, sz * lookR),
                roll: from.roll + (endRig.roll - from.roll) * k,
                fov: from.fov + (endRig.fov - from.fov) * k + bulge * 10,
            };
        };
    }

    // ── Resize ────────────────────────────────────────────────────────────
    function resize() {
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
        if (split) {
            const size = splitSize();
            for (const rt of split.rts) rt.setSize(size.x, size.y);
            for (const ch of split.chans) applyPanelView(ch, size);
        }
    }
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { resize(); render(); }) : null;
    ro?.observe(container);
    const onWinResize = () => { resize(); render(); };
    if (!ro) window.addEventListener('resize', onWinResize);
    const onVisibility = () => { if (!document.hidden) { lastNow = 0; render(); } };
    document.addEventListener('visibilitychange', onVisibility);

    container.appendChild(canvas);
    resize();
    setShot(() => rigForSeat(0));

    const api = {
        // ── Cast ──
        // list: [{ name, index, heightCm, lift, dead }] in seating order, plus
        // optionally { name, seat: 'throne' } for Monokuma and { name, seat:
        // 'host' } for the other hosts, who stand beside the throne. Seated
        // entries are spread evenly over the podiums.
        setActors(list) {
            const seated = list.filter(x => x && x.seat !== 'throne' && x.seat !== 'host');
            seatCount = Math.max(1, seated.length);
            const keep = new Set();
            const place = (entry, seat) => {
                const name = String(entry.name || '');
                if (!name) return;
                keep.add(name);
                let a = actors.get(name);
                if (!a) { a = { name, mesh: makeActorMesh(), url: '', aspect: 0.6 }; actors.set(name, a); }
                a.seat = seat;
                a.heightCm = entry.heightCm;
                a.lift = Number(entry.lift) || 0;
                a.dead = !!entry.dead;
                layoutActor(a);
            };
            seated.forEach((entry, i) => place(entry, i));
            list.filter(x => x && x.seat === 'throne').forEach(entry => place(entry, 'throne'));
            list.filter(x => x && x.seat === 'host').forEach((entry, i) => {
                place(entry, 'host');
                const a = actors.get(String(entry.name || ''));
                if (a) { a.hostSlot = i; layoutActor(a); }
            });
            for (const [name, a] of actors) {
                if (keep.has(name)) continue;
                castGroup.remove(a.mesh);
                a.mesh.material.dispose();
                actors.delete(name);
            }
            render();
        },
        hasActor(name) { return actors.has(String(name || '')); },
        getActorTexture(name) { return actors.get(String(name || ''))?.url ?? null; },
        setActorTexture(name, src) {
            const a = actors.get(String(name || ''));
            if (!a) return;
            const s = String(src || '');
            if (s === a.url) return;
            a.url = s;
            if (!s) { a.mesh.visible = false; render(); return; }
            loadTexture(s).then((tex) => {
                if (disposed || a.url !== s) return;
                a.mesh.material.map = tex;
                a.mesh.material.needsUpdate = true;
                const img = tex.image;
                if (img?.width && img?.height) a.aspect = img.width / img.height;
                a.mesh.visible = a.hidden !== true;
                // Standing spacing depends on everyone's width.
                if (standing) for (const x of actors.values()) layoutActor(x);
                else layoutActor(a);
                render();
            }).catch((err) => console.warn(`[Dangan][3D] sprite failed to load for ${a.name}:`, s, err));
        },
        setActorState(name, { dead, heightCm, lift } = {}) {
            const a = actors.get(String(name || ''));
            if (!a) return;
            if (dead !== undefined) a.dead = !!dead;
            if (heightCm !== undefined) a.heightCm = heightCm;
            if (lift !== undefined) a.lift = Number(lift) || 0;
            layoutActor(a);
            render();
        },
        setActorVisible(name, visible) {
            const a = actors.get(String(name || ''));
            if (!a) return;
            a.hidden = !visible;
            a.mesh.visible = !!visible && !!a.mesh.material.map;
            render();
        },
        setActorsVisible(visible) {
            if (castGroup.visible === !!visible) return;
            castGroup.visible = !!visible;
            render();
        },

        // ── Camera ──
        setTimeScale(fn) { clockScale = typeof fn === 'function' ? fn : null; },
        // Hard cut to a dialogue framing of `target` (actor name or seat index),
        // then a slow idle drift.
        cut(target, { drift: withDrift = true } = {}) {
            const r = resolveTarget(target);
            if (!r) return false;
            setShot(() => r);
            main.drift = null;
            if (withDrift) idleDrift();
            else render();
            return true;
        },
        // Monokuma on the throne.
        // Phase N: everyone off the podiums and onto the floor, or back.
        setStanding(on) {
            standing = !!on;
            for (const a of actors.values()) layoutActor(a);
            render();
        },
        isStanding() { return standing; },
        standingShot() {
            const r = standingRig();
            setShot(() => r);
            main.drift = null;
            startDrift({ dolly: 0.04 }, 12000);
            return true;
        },
        throne() {
            const r = throneRig();
            setShot(() => r);
            main.drift = null;
            startDrift({ dolly: 0.06 }, 9000);
            return true;
        },
        // Elevated establishing shot looking across at `target`, panning slowly.
        wide(target) {
            const ang0 = angleOfTarget(target);
            setShot((t) => wideRig(ang0 + cfg.direction * (t / 1000) * THREE.MathUtils.degToRad(2.5)), 0, true);
            main.drift = null;
        },
        // Continuous orbit around the room (Nonstop Debate intro). Runs until
        // another shot replaces it.
        orbit({ degPerSec = 150, startTarget } = {}) {
            const ang0 = startTarget !== undefined ? angleOfTarget(startTarget) : angleOfTarget(0);
            const from = currentRig();
            const blend = 600;
            setShot((t) => {
                const r = wideRig(ang0 + cfg.direction * (t / 1000) * THREE.MathUtils.degToRad(degPerSec));
                return t < blend ? lerpRig(from, r, easeOut(t / blend)) : r;
            }, 0, true);
            main.drift = null;
        },
        // Fast move along the ring from wherever the camera is to `target`,
        // pulling wider mid-way. Resolves the framing at the end, then drifts.
        swoop(target, { duration = 520 } = {}) {
            const endRig = resolveTarget(target);
            if (!endRig) return false;
            setShot(makeSwoop(currentRig(), endRig, duration), reducedMotion ? 0 : duration);
            if (reducedMotion) main.shot.t = duration;
            main.drift = null;
            return true;
        },
        // A smooth turn around the ring onto `target` (an actor, a seat, or
        // "throne"), then that shot's usual slow drift. The camera focus
        // controls use it instead of a hard cut. Longer for a wider turn.
        turnTo(target, { duration = null } = {}) {
            const throne = target === 'throne';
            const endRig = throne ? throneRig() : resolveTarget(target);
            if (!endRig) return false;
            if (reducedMotion) return throne ? api.throne() : api.cut(target);
            const from = currentRig();
            let d = Math.atan2(endRig.look.x, endRig.look.z) - Math.atan2(from.look.x, from.look.z);
            while (d > Math.PI) d -= Math.PI * 2;
            while (d < -Math.PI) d += Math.PI * 2;
            const deg = Math.abs(THREE.MathUtils.radToDeg(d));
            const ms = Number.isFinite(duration) && duration > 0 ? duration : Math.min(1300, 480 + deg * 4.5);
            setShot(makeSwoop(from, endRig, ms), ms);
            main.drift = null;
            const shot = main.shot;
            setTimeout(() => {
                if (main.shot !== shot) return;   // another shot took over
                setShot(() => endRig);
                if (throne) startDrift({ dolly: 0.06 }, 9000);
                else idleDrift();
            }, ms + 20);
            return true;
        },
        // Keyframed move (trial/cameraMoves.js spec) framed on `target`.
        // A hard cut by default; `blend` (ms) eases in from the current shot.
        // Returns a handle: { id, duration, seek(t) } (seek freezes the shot
        // at time t: the editor's scrubber), or null.
        playMove(spec, { target = 0, blend = 0, rand = Math.random } = {}) {
            if (!spec) return null;
            let seq;
            try { seq = compiledMove(spec)(moveCtx(target), rand); } catch (err) { console.warn('[Dangan][3D] bad camera move:', err); return null; }
            // One scratch rig per move (chApply copies out of it), so a
            // running move allocates no vectors per frame.
            const scratch = { pos: new THREE.Vector3(), look: new THREE.Vector3(), roll: 0, fov: cfg.fov };
            // Keep the camera inside the courtroom model: a far or high key
            // must never put it behind a wall or above the ceiling.
            const maxR = ROOM_RADIUS * 0.85;
            const maxY = (model.userData?.roomHeight || Infinity) * 0.85;
            const rigAt = (t) => {
                const p = seq.rigAt(t);
                let [px, py, pz] = p.pos;
                const r = Math.hypot(px, pz);
                if (r > maxR) { px *= maxR / r; pz *= maxR / r; }
                if (py > maxY) py = maxY;
                scratch.pos.set(px, py, pz);
                scratch.look.set(p.look[0], p.look[1], p.look[2]);
                scratch.roll = p.roll || 0;
                scratch.fov = p.fov;
                return scratch;
            };
            const loop = spec.end === 'loop';
            main.drift = null;
            if (reducedMotion) { const r = rigAt(0); setShot(() => r); }
            else if (blend > 0) {
                const from = currentRig();
                setShot((t) => (t < blend ? lerpRig(from, rigAt(t), easeOut(t / blend)) : rigAt(t)), Math.max(seq.duration, blend), loop);
            } else setShot(rigAt, seq.duration, loop);
            currentMove = { id: spec.id || '', target };
            const shot = main.shot;
            return {
                id: spec.id || '',
                duration: seq.duration,
                seek(t) {
                    if (main.shot !== shot) return;
                    shot.loop = false;
                    shot.duration = Math.max(0, t);
                    shot.t = Math.max(0, t);
                    render();
                },
                // Run the move from time t (the editor's Play from the playhead).
                play(t = 0) {
                    if (main.shot !== shot) return;
                    shot.loop = loop;
                    shot.duration = Math.max(seq.duration, blend);
                    shot.t = Math.max(0, t);
                    wake();
                },
            };
        },
        currentMove() { return main.shot && currentMove ? { ...currentMove } : null; },
        // Opening move for a debate (trial/cameraShots.js INTRO_SEQUENCES):
        // each opens differently, then turns smoothly across the cast. Loops
        // until another shot replaces it. Returns the intro's name.
        playIntro(name, { startTarget } = {}) {
            main.drift = null;
            const seqFor = (n) => INTRO_SEQUENCES[n] || CAMERA_MOVES[n];
            const intro = seqFor(name) ? name : 'orbit';
            const startAng = angleOfTarget(startTarget ?? 0);
            if (reducedMotion) { api.wide(startTarget ?? 0); return 'wide'; }
            const seq = seqFor(intro)({
                startAng,
                ringR: cfg.charDistance,
                chestY: cfg.spriteBase + UNITS_PER_170CM * cfg.charScale * REF_LOOK_FRAC,
                dir: cfg.direction,
                throneAng: podiumAngle(PODIUMS / 2),
                throneY: THRONE_SEAT_Y + cfg.throneLift + 0.45,
            }, Math.random);
            setShot((t) => toRig(seq.rigAt(t)), 0, true);
            return intro;
        },
        // Layered move on top of the current shot. Takes the 2D debate camera's
        // preset shape { s, x, y, r } (scale, px pan, px tilt, degrees roll).
        drift(preset = {}, duration = 6500) {
            const s = Number(preset.s) || 1;
            startDrift({
                dolly: (1 - 1 / s) * 1.6,
                truck: (Number(preset.x) || 0) * 0.006,
                pedestal: -(Number(preset.y) || 0) * 0.006,
                roll: THREE.MathUtils.degToRad(Number(preset.r) || 0),
            }, duration);
        },
        stopDrift() { main.drift = null; render(); },

        // ── Split screen (Mass Panic Debate) ──
        setPanels(spec) { return setSplit(spec); },
        // Move a split line without rebuilding the panels (Rebuttal Showdown's advantage border).
        setPanelLine(name, coords) {
            const u = split?.mat?.uniforms?.[name === 'slash2' ? 'l2' : 'l1'];
            if (!u || !Array.isArray(coords) || coords.length !== 4) return false;
            u.value.set(...coords);
            render();
            return true;
        },
        panelsActive() { return !!split; },
        // A copy of what's on screen right now (split screen included), as a
        // 2D canvas. Rendered and copied in the same task, so the drawing
        // buffer is still intact without preserveDrawingBuffer.
        snapshot() {
            if (disposed || !canvas.width || !canvas.height) return null;
            applyRig();
            if (split) renderSplit(); else renderer.render(scene, camera);
            const copy = document.createElement('canvas');
            copy.width = canvas.width;
            copy.height = canvas.height;
            copy.getContext('2d').drawImage(canvas, 0, 0);
            return copy;
        },
        // Panel i's camera (for text placed in that panel; its glyphs go on
        // render layer i + 1, which only that camera draws).
        panelCamera(i) { return split?.chans[i]?.cam || null; },
        // Hard cut panel `i` to a dialogue framing of `target`, then a slow drift.
        panelCut(i, target, { drift: withDrift = true } = {}) {
            const ch = split?.chans[i];
            const r = ch && resolveTarget(target);
            if (!r) return false;
            chSetShot(ch, () => r);
            ch.drift = null;
            if (withDrift) idleDrift(ch);
            else render();
            return true;
        },
        // Fast move along the ring in panel `i` to `target`.
        panelSwoop(i, target, { duration = 420 } = {}) {
            const ch = split?.chans[i];
            const endRig = ch && resolveTarget(target);
            if (!endRig) return false;
            chSetShot(ch, makeSwoop(chCurrent(ch), endRig, duration), reducedMotion ? 0 : duration);
            if (reducedMotion) ch.shot.t = duration;
            ch.drift = null;
            return true;
        },
        // 0 = normal, 1 = black. Chained panels sit around 0.7.
        setPanelDim(i, amount) {
            if (!split) return;
            const d = split.mat.uniforms.dim.value;
            const v = Math.max(0, Math.min(1, Number(amount) || 0));
            if (i === 0) d.x = v; else if (i === 1) d.y = v; else if (i === 2) d.z = v;
            render();
        },

        // Background-only behaviour from v1, kept for callers that still pan by
        // seat index.
        setSeatCount(n) {
            if (actors.size) return;
            seatCount = Math.max(1, Math.floor(Number(n) || 1));
        },
        panToSeat(idx, animate = true) {
            if (animate) api.swoop(idx); else api.cut(idx);
        },

        // Live-apply calibration changes from the Controls Panel.
        updateSettings(next) {
            Object.assign(cfg, normalizeCourtroom3dSettings({ ...cfg, ...next }));
            for (const a of actors.values()) layoutActor(a);
            resize();
            render();
        },
        render,

        // ── Extension points (used by trial/nsdText3d.js) ──
        three: THREE,
        camera,
        scene,
        canvas,
        addFrameHook(fn) { frameHooks.add(fn); wake(); return () => frameHooks.delete(fn); },
        stats() {
            const info = renderer.info;
            return {
                frameHooks: frameHooks.size, holds: [...holds], textureCache: textureCache.size,
                gpuTextures: info.memory.textures, gpuGeometries: info.memory.geometries,
                drawCalls: info.render.calls, actors: actors.size,
            };
        },
        hold(key, on) {
            if (on) { holds.add(key); wake(); } else holds.delete(key);
        },
        // The settled dialogue framing for an actor, whatever the camera is
        // doing right now (text is placed against the shot it will end in).
        getActorShot(name) {
            const a = actors.get(String(name || ''));
            if (!a) return null;
            const r = rigForActor(a);
            return { pos: r.pos.clone(), look: r.look.clone(), fov: r.fov, aspect: camera.aspect };
        },
        // World-space head point and height of an actor.
        getActorHead(name) {
            const a = actors.get(String(name || ''));
            if (!a) return null;
            const ang = actorAngle(a), r = actorRadius(a), h = actorHeight(a);
            return { pos: new THREE.Vector3(Math.sin(ang) * r, actorBase(a) + h * 0.85, Math.cos(ang) * r), height: h };
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            if (rafId) cancelAnimationFrame(rafId);
            ro?.disconnect();
            window.removeEventListener('resize', onWinResize);
            document.removeEventListener('visibilitychange', onVisibility);
            disposeSplit();
            for (const a of actors.values()) a.mesh.material.dispose();
            actors.clear();
            planeGeo.dispose();
            scene.remove(model); // keep the cached model's geometry alive for reuse
            renderer.dispose();
            renderer.forceContextLoss?.();
            canvas.remove();
        },
    };
    return api;
}
