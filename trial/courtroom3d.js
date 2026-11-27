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

import { buildShot, createShotPicker, SHOT_WEIGHTS, INTRO_SEQUENCES } from './cameraShots.js';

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
const DEAD_PORTRAIT_H = 0.85;  // memorial portraits are a fixed size
const DEAD_PORTRAIT_Y = 1.05;  // ...propped up on the podium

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

let threePromise = null;
function loadThree() {
    if (!threePromise) {
        threePromise = Promise.all([
            import('../vendor/three/three.module.min.js'),
            import('../vendor/three/GLTFLoader.js'),
        ]).then(([THREE, { GLTFLoader }]) => ({ THREE, GLTFLoader }))
          .catch((err) => { threePromise = null; throw err; });
    }
    return threePromise;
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

    function actorAngle(a) {
        return a.seat === 'throne' ? podiumAngle(PODIUMS / 2) : seatAngle(a.seat);
    }

    function actorHeight(a) {
        if (a.dead) return DEAD_PORTRAIT_H;
        const cm = Number(a.heightCm) > 0 ? Number(a.heightCm) : (a.seat === 'throne' ? 65 : 170);
        return (cm / 170) * UNITS_PER_170CM * cfg.charScale;
    }

    function actorBase(a) {
        if (a.seat === 'throne') return THRONE_SEAT_Y + cfg.throneLift;
        if (a.dead) return DEAD_PORTRAIT_Y;
        return cfg.spriteBase + (a.lift || 0);
    }

    function actorRadius(a) {
        return a.seat === 'throne' ? THRONE_RADIUS : cfg.charDistance;
    }

    function layoutActor(a) {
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
            settled: new Map(), // actor name -> rig the latest shot of them settles on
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
        if (cam.fov !== rig.fov) { cam.fov = rig.fov; cam.updateProjectionMatrix(); }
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

    function rigForActor(a, opts) {
        if (a.seat === 'throne') return throneRig();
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
        renderer.render(scene, camera);
        projectActors();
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

    function wake() {
        if (rafId || disposed) return;
        lastNow = 0;
        rafId = requestAnimationFrame(tick);
    }

    function chSetShot(ch, rigAt, duration = 0, loop = false) {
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
    function idleDrift() {
        let i;
        do { i = Math.floor(Math.random() * IDLE_DRIFTS.length); } while (i === lastIdle && IDLE_DRIFTS.length > 1);
        lastIdle = i;
        startDrift(IDLE_DRIFTS[i], 9000);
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

    // Plain-array rig (cameraShots.js) -> Vector3 rig.
    function toRig(p) {
        return { pos: new THREE.Vector3(...p.pos), look: new THREE.Vector3(...p.look), roll: p.roll || 0, fov: p.fov };
    }

    function refChestY() {
        return cfg.spriteBase + UNITS_PER_170CM * cfg.charScale * REF_LOOK_FRAC;
    }

    // Everything the shot library needs to frame one actor.
    function shotCtx(a) {
        const hasMesh = !!a.mesh;
        return {
            ang: actorAngle(a),
            r: hasMesh ? actorRadius(a) : cfg.charDistance,
            chestY: refChestY(),
            headY: hasMesh ? actorBase(a) + actorHeight(a) * 0.9 : cfg.spriteBase + UNITS_PER_170CM * cfg.charScale * 0.9,
            ringR: cfg.charDistance,
            fov: cfg.fov,
            visible: REF_VISIBLE * cfg.charScale,
            distMul: cfg.shotDistance,
            lift: cfg.shotHeight,
        };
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
        // optionally { name, seat: 'throne' } for Monokuma. Seated entries are
        // spread evenly over the podiums.
        setActors(list) {
            const seated = list.filter(x => x && x.seat !== 'throne');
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
            for (const [name, a] of actors) {
                if (keep.has(name)) continue;
                castGroup.remove(a.mesh);
                a.mesh.material.dispose();
                actors.delete(name);
            }
            render();
        },
        hasActor(name) { return actors.has(String(name || '')); },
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
                layoutActor(a);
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
            main.lastSettled = null;
            setShot(() => r);
            main.drift = null;
            if (withDrift) idleDrift();
            else render();
            return true;
        },
        // Monokuma on the throne.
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
            main.lastSettled = null;
            setShot(makeSwoop(currentRig(), endRig, duration), reducedMotion ? 0 : duration);
            if (reducedMotion) main.shot.t = duration;
            main.drift = null;
            return true;
        },
        // Varied framing of `target` from the shot library (trial/cameraShots.js).
        //   kind        a SHOT_KINDS name; omitted = pick with the channel's picker
        //   transition  'cut' (default) or 'swoop' (punchy kinds always cut)
        //   panel       index of a split-screen panel instead of the main view
        // Returns the kind used, or false.
        shotKind(target, kind, { transition = 'cut', swoopMs = 520, panel = -1, weights = 'nsd' } = {}) {
            const ch = panel >= 0 ? panelChannels[panel] : main;
            if (!ch) return false;
            const a = actors.get(String(target || ''));
            if (!a) return false;
            if (a.seat === 'throne') {
                const r = throneRig();
                chSetShot(ch, () => r);
                ch.drift = null;
                chStartDrift(ch, { dolly: 0.06 }, 9000);
                ch.lastSettled = null;
                return 'throne';
            }
            if (!kind) {
                if (!ch.pickers) ch.pickers = {};
                const w = SHOT_WEIGHTS[weights] || SHOT_WEIGHTS.nsd;
                ch.pickers[weights] ||= createShotPicker({ weights: w });
                kind = ch.pickers[weights].next();
            }
            const built = buildShot(kind, shotCtx(a));
            const rigAt = (t) => toRig(built.rigAt(t));
            ch.lastSettled = { name: a.name, rig: rigAt(built.duration || 0) };
            const swoopIt = transition === 'swoop' && !built.punch && !reducedMotion;
            if (swoopIt) {
                const lead = makeSwoop(chCurrent(ch), rigAt(0), swoopMs);
                chSetShot(ch, (t) => (t < swoopMs ? lead(t) : rigAt(t - swoopMs)), swoopMs + (built.duration || 0));
            } else {
                chSetShot(ch, rigAt, reducedMotion ? 0 : (built.duration || 0));
                if (reducedMotion) ch.shot.t = built.duration || 0;
            }
            ch.drift = null;
            if (built.drift) chStartDrift(ch, built.drift, built.driftMs || 8000);
            return built.kind;
        },
        // Opening move for a debate (trial/cameraShots.js INTRO_SEQUENCES).
        // Loops until another shot replaces it. Returns { name, settle }.
        playIntro(name, { startTarget } = {}) {
            main.lastSettled = null;
            main.drift = null;
            const seated = [...actors.values()].filter(a => a.seat !== 'throne').sort((x, y) => x.seat - y.seat);
            const seats = seated.length
                ? seated.map(shotCtx)
                : Array.from({ length: Math.max(1, seatCount) }, (_, i) => shotCtx({ seat: i, name: '' }));
            let start = Math.max(0, seated.findIndex(a => a.name === String(startTarget || '')));
            if (typeof startTarget === 'number') start = Math.max(0, Math.min(seats.length - 1, startTarget));
            const intro = INTRO_SEQUENCES[name] ? name : 'orbit';
            if (reducedMotion) { api.wide(seated[start]?.name ?? start); return { name: 'wide', settle: 0 }; }
            const seq = INTRO_SEQUENCES[intro]({
                seats,
                start,
                ringR: cfg.charDistance,
                chestY: refChestY(),
                dir: cfg.direction,
                throneAng: podiumAngle(PODIUMS / 2),
                throneY: THRONE_SEAT_Y + cfg.throneLift + 0.45,
            }, Math.random);
            setShot((t) => toRig(seq.rigAt(t)), 0, true);
            return { name: intro, settle: seq.settle || 0 };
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
        hold(key, on) {
            if (on) { holds.add(key); wake(); } else holds.delete(key);
        },
        // The settled dialogue framing for an actor, whatever the camera is
        // doing right now (text is placed against the shot it will end in).
        getActorShot(name) {
            const a = actors.get(String(name || ''));
            if (!a) return null;
            const r = main.lastSettled?.name === a.name ? main.lastSettled.rig : rigForActor(a);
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
