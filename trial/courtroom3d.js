// trial/courtroom3d.js
//
// Optional 3D courtroom for the Class Trial. A user-supplied glTF/GLB room is
// drawn with WebGL, the cast stand in it as camera-facing billboards behind
// the podium railing, and a small "director" moves the camera the way
// Danganronpa does: hard cuts to a waist-up framing of whoever is talking,
// slow drifts while they talk, an orbit around the ring for the Nonstop Debate
// intro, fast swoops along the ring between debate speakers, and a low angle
// on Monokuma's throne.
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
    const rig = { pos: new THREE.Vector3(), look: new THREE.Vector3(0, 1.6, 1), roll: 0, fov: cfg.fov };

    // The active shot: rigAt(tMs) gives the base framing; drift adds a slow
    // offset on top. Both run on the (scaled) camera clock.
    let shot = null;   // { rigAt(t), t, duration, loop }
    let drift = null;  // { from, to, t, duration }
    const ZERO_DRIFT = { dolly: 0, truck: 0, pedestal: 0, roll: 0 };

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

    function driftOffset() {
        if (!drift) return ZERO_DRIFT;
        const k = easeInOut(Math.min(1, drift.t / drift.duration));
        const out = {};
        for (const key of Object.keys(ZERO_DRIFT)) out[key] = drift.from[key] + (drift.to[key] - drift.from[key]) * k;
        return out;
    }

    function applyRig() {
        const base = shot ? shot.rigAt(shot.t) : rig;
        const off = driftOffset();
        const fwd = base.look.clone().sub(base.pos);
        const dist = fwd.length() || 1;
        fwd.normalize();
        const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
        const move = fwd.clone().multiplyScalar(off.dolly * dist)
            .add(right.multiplyScalar(off.truck))
            .add(new THREE.Vector3(0, off.pedestal, 0));
        rig.pos.copy(base.pos).add(move);
        rig.look.copy(base.look).add(move);
        rig.roll = base.roll + off.roll;
        rig.fov = base.fov;

        camera.position.copy(rig.pos);
        camera.up.set(0, 1, 0);
        camera.lookAt(rig.look);
        if (rig.roll) camera.rotateZ(rig.roll);
        if (camera.fov !== rig.fov) { camera.fov = rig.fov; camera.updateProjectionMatrix(); }
    }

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
        // Billboards turn around Y to face the camera.
        for (const a of actors.values()) {
            const m = a.mesh;
            m.rotation.set(0, Math.atan2(camera.position.x - m.position.x, camera.position.z - m.position.z), 0);
        }
        if (isPaused?.()) return;
        renderer.render(scene, camera);
        projectActors();
    }

    // Extra per-frame work (e.g. the 3D debate text) and keep-alive holds.
    const frameHooks = new Set();
    const holds = new Set();

    function animating() {
        if (holds.size) return true;
        return !!(shot && (shot.loop || shot.t < shot.duration)) || !!(drift && drift.t < drift.duration);
    }

    function tick(now) {
        rafId = 0;
        if (disposed) return;
        const raw = Math.min(100, now - (lastNow || now));
        lastNow = now;
        let dt = clockScale ? clockScale(raw) : raw;
        if (!Number.isFinite(dt) || dt < 0) dt = 0;
        if (shot) shot.t = shot.loop ? shot.t + dt : Math.min(shot.duration, shot.t + dt);
        if (drift) drift.t = Math.min(drift.duration, drift.t + dt);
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

    function setShot(rigAt, duration = 0, loop = false) {
        shot = { rigAt, t: 0, duration, loop };
        wake();
        if (!duration && !loop) render();
    }

    function startDrift(to, duration) {
        if (reducedMotion) { drift = null; return; }
        // Continue from wherever the current drift has got to, so chained
        // drifts within one shot never snap back to the base framing.
        drift = { from: { ...driftOffset() }, to: { ...ZERO_DRIFT, ...to }, t: 0, duration };
        wake();
    }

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
            setShot(() => r);
            drift = null;
            if (withDrift) idleDrift();
            else render();
            return true;
        },
        // Monokuma on the throne.
        throne() {
            const r = throneRig();
            setShot(() => r);
            drift = null;
            startDrift({ dolly: 0.06 }, 9000);
            return true;
        },
        // Elevated establishing shot looking across at `target`, panning slowly.
        wide(target) {
            const ang0 = angleOfTarget(target);
            setShot((t) => wideRig(ang0 + cfg.direction * (t / 1000) * THREE.MathUtils.degToRad(2.5)), 0, true);
            drift = null;
        },
        // High above the podium ring looking steeply down, turning slowly
        // (V3's Nonstop Debate title shot). Runs until replaced.
        overhead({ degPerSec = 14 } = {}) {
            setShot((t) => {
                const ang = cfg.direction * (t / 1000) * THREE.MathUtils.degToRad(degPerSec);
                const sx = Math.sin(ang), sz = Math.cos(ang);
                return {
                    // Not quite straight down: flat sprites seen from directly
                    // above look like cut-outs lying on the floor.
                    pos: new THREE.Vector3(-sx * 3.4, 6.2, -sz * 3.4),
                    look: new THREE.Vector3(sx * 0.7, 0.5, sz * 0.7),
                    roll: 0,
                    fov: 62,
                };
            }, 0, true);
            drift = null;
        },
        // Low and close to the podiums, panning fast along the ring so the
        // cast streams past (V3's "START!" sweep). Runs until replaced.
        ringSweep({ degPerSec = 75, startTarget } = {}) {
            const ang0 = startTarget !== undefined ? angleOfTarget(startTarget) : Math.random() * Math.PI * 2;
            setShot((t) => {
                const ang = ang0 + cfg.direction * (t / 1000) * THREE.MathUtils.degToRad(degPerSec);
                const ahead = ang + cfg.direction * 0.75;
                return {
                    pos: new THREE.Vector3(Math.sin(ang) * 0.9, 2.15, Math.cos(ang) * 0.9),
                    look: new THREE.Vector3(Math.sin(ahead) * cfg.charDistance, 1.55, Math.cos(ahead) * cfg.charDistance),
                    roll: THREE.MathUtils.degToRad(-4 * cfg.direction),
                    fov: 56,
                };
            }, 0, true);
            drift = null;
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
            drift = null;
        },
        // Fast move along the ring from wherever the camera is to `target`,
        // pulling wider mid-way. Resolves the framing at the end, then drifts.
        swoop(target, { duration = 520 } = {}) {
            const endRig = resolveTarget(target);
            if (!endRig) return false;
            const from = currentRig();
            const angFrom = Math.atan2(from.look.x, from.look.z);
            const angTo = Math.atan2(endRig.look.x, endRig.look.z);
            let d = angTo - angFrom;
            while (d > Math.PI) d -= Math.PI * 2;
            while (d < -Math.PI) d += Math.PI * 2;
            const r0 = Math.hypot(from.look.x, from.look.z) || cfg.charDistance;
            const r1 = Math.hypot(endRig.look.x, endRig.look.z) || cfg.charDistance;
            const camR0 = Math.hypot(from.pos.x, from.pos.z) * Math.sign(from.pos.x * from.look.x + from.pos.z * from.look.z || 1);
            const camR1 = Math.hypot(endRig.pos.x, endRig.pos.z) * Math.sign(endRig.pos.x * endRig.look.x + endRig.pos.z * endRig.look.z || 1);
            const rigAt = (t) => {
                const k = easeInOut(Math.min(1, t / duration));
                const ang = angFrom + d * k;
                const sx = Math.sin(ang), sz = Math.cos(ang);
                const bulge = Math.sin(Math.PI * k);          // widest mid-move
                const lookR = r0 + (r1 - r0) * k;
                const camR = camR0 + (camR1 - camR0) * k - bulge * 0.6;
                return {
                    pos: new THREE.Vector3(sx * camR, from.pos.y + (endRig.pos.y - from.pos.y) * k + bulge * 0.25, sz * camR),
                    look: new THREE.Vector3(sx * lookR, from.look.y + (endRig.look.y - from.look.y) * k, sz * lookR),
                    roll: from.roll + (endRig.roll - from.roll) * k,
                    fov: from.fov + (endRig.fov - from.fov) * k + bulge * 10,
                };
            };
            setShot(rigAt, reducedMotion ? 0 : duration);
            if (reducedMotion) shot.t = duration;
            drift = null;
            return true;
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
        stopDrift() { drift = null; render(); },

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
