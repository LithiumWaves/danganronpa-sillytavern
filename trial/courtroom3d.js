// trial/courtroom3d.js
//
// Optional 3D courtroom backdrop for the Class Trial carousel. It replaces the
// tiled 2D panorama (#dangan-gcp-bg-loop) with a WebGL view of a user-supplied
// glTF/GLB model. The camera stands near the middle of the room and turns to
// face whichever seat the carousel is centred on.
//
// Three.js is vendored (vendor/three) and only imported the first time 3D
// mode is used, so the extension pays nothing for it while the option is off.
//
// No courtroom model ships with the extension. The user points the setting
// at their own .glb/.gltf file (URL or path relative to the extension folder).
//
// Every model is normalised on load: centred on the origin, floor at y=0,
// scaled so its horizontal radius is ROOM_RADIUS units. That way the camera
// settings below mean the same thing for any model.

const ROOM_RADIUS = 10;

export const COURTROOM_3D_DEFAULTS = Object.freeze({
    enabled: false,
    modelUrl: 'assets/courtroom3d/courtroom.glb',
    // Tuned for the Sketchfab "Danganronpa Trial Grounds" model (CC-BY-4.0,
    // timedrfreeman): after normalising, its 16 podiums sit on a ring of
    // radius ~1.8 with tops at ~1.3, and the walls are at ~9.5. The camera
    // stands at the centre at standing eye level and looks out past the
    // speaker's podium toward the wall, like the 2D panorama.
    rotationDeg: 0,       // which direction seat 0 sits in
    ringRadius: 6,        // how far out the camera aims (room radius = 10)
    seatHeight: 2,        // height of the point the camera aims at
    cameraBack: 0,        // camera distance behind the centre, away from the speaker
    cameraHeight: 2.1,    // camera eye height
    fov: 50,
    direction: 1,         // 1 = seats run clockwise, -1 = counter-clockwise
});

export function normalizeCourtroom3dSettings(raw) {
    const out = { ...COURTROOM_3D_DEFAULTS };
    if (!raw || typeof raw !== 'object') return out;
    if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled;
    if (typeof raw.modelUrl === 'string') out.modelUrl = raw.modelUrl.trim();
    for (const k of ['rotationDeg', 'ringRadius', 'seatHeight', 'cameraBack', 'cameraHeight', 'fov']) {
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

        // Normalise: centre horizontally, floor at y=0, radius ROOM_RADIUS.
        const box = new THREE.Box3().setFromObject(root);
        if (box.isEmpty()) throw new Error('model is empty');
        const size = box.getSize(new THREE.Vector3());
        const centre = box.getCenter(new THREE.Vector3());
        const radius = Math.max(size.x, size.z) / 2 || 1;
        const scale = ROOM_RADIUS / radius;
        const holder = new THREE.Group();
        root.position.set(-centre.x, -box.min.y, -centre.z);
        holder.add(root);
        holder.scale.setScalar(scale);

        // Game-rip rooms usually have their lighting baked into the textures.
        // Lit PBR materials tend to come out dark or shiny, so render every
        // textured or vertex-coloured mesh unlit.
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

// Attach a 3D view inside `container` (the existing #dangan-gcp-bg-loop div,
// so the CSS camera-shot classes and Monokuma fade keep working on it).
// Resolves to a controller, or throws if Three.js or the model won't load.
export async function createCourtroom3d({ container, settings, extensionFolderPath }) {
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

    const camera = new THREE.PerspectiveCamera(cfg.fov, 16 / 9, 0.05, ROOM_RADIUS * 20);

    let seatCount = 1;
    let angle = 0;          // current camera angle (radians, unwrapped)
    let targetAngle = 0;
    let rafId = 0;
    let disposed = false;
    let lastTick = 0;
    const reducedMotion = !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    function seatAngle(idx) {
        const step = (Math.PI * 2) / Math.max(1, seatCount);
        return THREE.MathUtils.degToRad(cfg.rotationDeg) + cfg.direction * idx * step;
    }

    function placeCamera() {
        const sx = Math.sin(angle), sz = Math.cos(angle);
        camera.position.set(-sx * cfg.cameraBack, cfg.cameraHeight, -sz * cfg.cameraBack);
        camera.lookAt(sx * cfg.ringRadius, cfg.seatHeight, sz * cfg.ringRadius);
    }

    function resize() {
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / Math.max(1, h);
        camera.fov = cfg.fov;
        camera.updateProjectionMatrix();
    }

    function render() {
        if (disposed) return;
        placeCamera();
        renderer.render(scene, camera);
    }

    // Critically damped ease toward targetAngle. Only runs while moving.
    function tick(now) {
        rafId = 0;
        if (disposed) return;
        const dt = Math.min(0.1, (now - (lastTick || now)) / 1000);
        lastTick = now;
        const diff = targetAngle - angle;
        if (Math.abs(diff) < 0.0005) {
            angle = targetAngle;
            render();
            return;
        }
        angle += diff * (1 - Math.exp(-dt * 9));
        render();
        rafId = requestAnimationFrame(tick);
    }

    function startTween() {
        if (rafId || disposed) return;
        lastTick = 0;
        rafId = requestAnimationFrame(tick);
    }

    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { resize(); render(); }) : null;
    ro?.observe(container);
    const onWinResize = () => { resize(); render(); };
    if (!ro) window.addEventListener('resize', onWinResize);

    container.appendChild(canvas);
    resize();
    render();

    return {
        setSeatCount(n) {
            seatCount = Math.max(1, Math.floor(Number(n) || 1));
        },
        // Turn toward seat `idx`, taking the short way round.
        panToSeat(idx, animate = true) {
            const raw = seatAngle(idx);
            const TAU = Math.PI * 2;
            let d = (raw - targetAngle) % TAU;
            if (d > Math.PI) d -= TAU;
            if (d < -Math.PI) d += TAU;
            targetAngle += d;
            if (!animate || reducedMotion) {
                angle = targetAngle;
                if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
                render();
            } else {
                startTween();
            }
        },
        // Live-apply calibration changes from the Controls Panel.
        updateSettings(next) {
            const prevSeat = (targetAngle - THREE.MathUtils.degToRad(cfg.rotationDeg)) * cfg.direction;
            Object.assign(cfg, normalizeCourtroom3dSettings({ ...cfg, ...next }));
            const step = (Math.PI * 2) / Math.max(1, seatCount);
            const seatIdx = Math.round(prevSeat / step);
            targetAngle = angle = seatAngle(seatIdx);
            resize();
            render();
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            if (rafId) cancelAnimationFrame(rafId);
            ro?.disconnect();
            window.removeEventListener('resize', onWinResize);
            scene.remove(model); // keep the cached model's geometry alive for reuse
            renderer.dispose();
            renderer.forceContextLoss?.();
            canvas.remove();
        },
    };
}
