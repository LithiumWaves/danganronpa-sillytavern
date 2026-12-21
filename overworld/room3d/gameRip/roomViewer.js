// overworld/room3d/gameRip/roomViewer.js
//
// PREVIEW in the game picker: a room from the player's game, full window,
// moved around the way the 3D diorama is (diorama.js), before it's imported.
//   drag: orbit · right-drag / Shift-drag: pan · wheel: zoom
//   WASD / arrows: move · Q / E: turn · R / F: up / down · Shift: faster
//   + / -: zoom · Home or double-click: back to the start · Esc: close
// The shape shows at once in flat grey; textures fill in one at a time
// (quick, smaller copies, see assembleRoom's previewSize), so a big room is
// never a long blank wait. The ceiling is cut away like the diorama's.

import { alphaKind, imageAlphaKind } from '../alphaKind.js';

const ROOT_CLASS = 'dangan-gview';
export const PREVIEW_TEXTURE_SIZE = 512;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let current = null;
export function closeRoomViewer() { current?.close(); }

// opts: { THREE, assembled, title, subtitle, onClose() }
export function openRoomViewer({ THREE, assembled, title = '', subtitle = '', onClose }) {
    closeRoomViewer();
    const root = document.createElement('div');
    root.className = ROOT_CLASS;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', `Preview of ${title}`);
    root.innerHTML = `
        <header class="dangan-dio-header">
            <div class="dangan-dio-brand">
                <span class="dangan-dio-kicker">FROM YOUR GAME · PREVIEW</span>
                <span class="dangan-dio-title">${esc(title.replace(/_/g, " "))}</span>
            </div>
            <div class="dangan-gview-sub">${esc(subtitle)}</div>
            <label class="dangan-gview-cut" title="Cut away the top of the room to see inside (view only)"><span>CUTAWAY</span><input type="range" min="0.2" max="1" step="0.01" value="0.62"></label>
            <span class="dangan-gview-tex" aria-live="polite"></span>
            <button type="button" class="dangan-dio-done" data-a="close"><span>DONE</span></button>
        </header>
        <div class="dangan-dio-stage dangan-gview-stage">
            <canvas tabindex="0"></canvas>
            <div class="dangan-dio-corner">PREVIEW<b>${esc(assembled.stats ? `${assembled.stats.triangles.toLocaleString()} tris` : '')}</b></div>
            <div class="dangan-dio-hint">Drag to orbit · right-drag to pan · wheel to zoom · WASD to move · Q/E to turn · R/F up/down · Shift faster</div>
        </div>`;
    document.body.appendChild(root);
    const $ = (s) => root.querySelector(s);
    const canvas = $('canvas');
    const stage = $('.dangan-gview-stage');
    const $tex = $('.dangan-gview-tex');
    const $cut = $('.dangan-gview-cut input');

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x101014);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 5000);
    const cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    renderer.clippingPlanes = [cut];

    // Drawn only when something changed, not every frame.
    let needsDraw = true;
    const touch = () => { needsDraw = true; };
    let shift = false; // Shift held: move faster

    // ── The room: shape now, textures as they come ───────────────────────
    const group = new THREE.Group();
    const grey = new THREE.MeshBasicMaterial({ color: 0x8a8a94, side: THREE.DoubleSide });
    const materials = new Map(); // textureKey|colour -> material
    const byTexture = new Map(); // textureKey -> [material]
    for (const m of assembled.meshes) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
        if (m.uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uvs, 2));
        if (m.colors) {
            const rgb = new Float32Array((m.colors.length / 4) * 3);
            for (let i = 0, j = 0; i < m.colors.length; i += 4, j += 3) { rgb[j] = m.colors[i]; rgb[j + 1] = m.colors[i + 1]; rgb[j + 2] = m.colors[i + 2]; }
            g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
        }
        g.setIndex(new THREE.BufferAttribute(m.indices, 1));
        const key = `${m.textureKey || ''}|${m.color.join(',')}|${m.colors ? 1 : 0}`;
        if (!materials.has(key)) {
            const mat = m.textureKey || m.colors || m.color.some(v => v !== 1)
                ? new THREE.MeshBasicMaterial({
                    color: m.textureKey ? 0x8a8a94 : new THREE.Color(m.color[0], m.color[1], m.color[2]),
                    transparent: m.color[3] < 1, opacity: m.color[3],
                    vertexColors: !!m.colors, side: THREE.DoubleSide,
                })
                : grey;
            mat.userData.tint = new THREE.Color(m.color[0], m.color[1], m.color[2]);
            materials.set(key, mat);
            if (m.textureKey) {
                if (!byTexture.has(m.textureKey)) byTexture.set(m.textureKey, []);
                byTexture.get(m.textureKey).push(mat);
            }
        }
        group.add(new THREE.Mesh(g, materials.get(key)));
    }
    scene.add(group);

    const box = new THREE.Box3().setFromObject(group);
    const size = box.isEmpty() ? new THREE.Vector3(1, 1, 1) : box.getSize(new THREE.Vector3());
    const center = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
    const floorY = box.isEmpty() ? 0 : box.min.y;
    const span = Math.max(size.x, size.z, size.y * 0.5, 1e-3);
    const home = () => ({ theta: 0.6, phi: 0.95, r: span * 0.9, target: new THREE.Vector3(center.x, floorY, center.z) });
    let orbit = home();
    const applyCut = () => {
        const t = Number($cut.value) || 1;
        cut.constant = t >= 0.999 ? box.max.y + span : floorY + (box.max.y - floorY) * t;
        touch();
    };
    $cut.addEventListener('input', applyCut);
    applyCut();

    const textures = [];
    let closed = false;
    (async () => {
        const list = [...assembled.textures];
        let done = 0, failed = 0;
        const say = () => { $tex.textContent = done + failed < list.length ? `TEXTURES ${done}/${list.length}` : failed ? `${failed} TEXTURE${failed === 1 ? '' : 'S'} UNREADABLE` : ''; };
        say();
        for (const [key, src] of list) {
            if (closed) return;
            // Give the page a frame between textures so moving stays smooth.
            await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
            if (closed) return;
            try {
                const d = src.lazy ? src.lazy() : src;
                let t, kind;
                if (d.png) {
                    const bmp = await createImageBitmap(new Blob([d.png], { type: 'image/png' }));
                    t = new THREE.Texture(bmp);
                    kind = imageAlphaKind(bmp);
                } else {
                    t = new THREE.DataTexture(new Uint8Array(d.data.buffer, d.data.byteOffset, d.data.byteLength), d.width, d.height, THREE.RGBAFormat);
                    kind = alphaKind(d.data, { step: Math.max(1, Math.floor(d.width * d.height / 4096)) });
                }
                if (closed) { t.dispose(); return; }
                t.flipY = false;
                t.colorSpace = THREE.SRGBColorSpace;
                t.wrapS = t.wrapT = THREE.RepeatWrapping;
                t.magFilter = THREE.LinearFilter;
                t.minFilter = THREE.LinearMipmapLinearFilter;
                t.generateMipmaps = true;
                t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
                t.needsUpdate = true;
                textures.push(t);
                for (const mat of byTexture.get(key) || []) {
                    mat.map = t;
                    mat.color.copy(mat.userData.tint);
                    // As the importer draws it (modelImporter.js unlitMaterial):
                    // soft see-through blends, hard-edged cuts out.
                    if (kind === 'blend') {
                        mat.transparent = true;
                        mat.depthWrite = false;
                        mat.alphaTest = 0.01;
                        mat.polygonOffset = true;
                        mat.polygonOffsetFactor = -1;
                        mat.polygonOffsetUnits = -4;
                    } else if (kind === 'cutout') mat.alphaTest = 0.5;
                    mat.needsUpdate = true;
                }
                done++;
            } catch (e) {
                failed++;
                console.warn('[3D rooms] preview texture', key, e);
            }
            say();
            touch();
        }
    })();

    // ── Input: the diorama's mouse controls, plus keys ───────────────────
    let drag = null;
    const pointers = new Map();
    let pinch = 0;
    const spread = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const zoom = (k) => { orbit.r = Math.max(span * 0.01, Math.min(span * 12, orbit.r * k)); touch(); };
    const flat = () => ({
        right: new THREE.Vector3(Math.cos(orbit.theta), 0, -Math.sin(orbit.theta)),
        fwd: new THREE.Vector3(-Math.sin(orbit.theta), 0, -Math.cos(orbit.theta)),
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture?.(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 2) { drag = null; pinch = spread(); return; }
        drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey };
        stage.classList.add('is-dragging');
        e.preventDefault();
    });
    canvas.addEventListener('pointermove', (e) => {
        const p = pointers.get(e.pointerId);
        if (p) { p.x = e.clientX; p.y = e.clientY; }
        if (pointers.size === 2) {
            const d = spread();
            if (pinch > 0 && d > 0) zoom(pinch / d);
            pinch = d;
            return;
        }
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        drag.x = e.clientX; drag.y = e.clientY;
        if (drag.pan) {
            const k = orbit.r * 0.0016;
            const { right, fwd } = flat();
            orbit.target.addScaledVector(right, -dx * k).addScaledVector(fwd, dy * k);
        } else {
            orbit.theta -= dx * 0.006;
            orbit.phi = Math.max(0.05, Math.min(1.53, orbit.phi - dy * 0.005));
        }
        touch();
    });
    const up = (e) => {
        pointers.delete(e.pointerId);
        if (!pointers.size) { drag = null; stage.classList.remove('is-dragging'); }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    canvas.addEventListener('dblclick', () => { orbit = home(); touch(); });

    const held = new Set();
    const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
    const onKey = (e) => {
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') && e.target.type !== 'range') return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
        if (MOVE_KEYS.has(e.code)) { held.add(e.code); e.preventDefault(); e.stopPropagation(); return; }
        if (e.key === '+' || e.key === '=') { zoom(0.85); e.preventDefault(); }
        else if (e.key === '-' || e.key === '_') { zoom(1 / 0.85); e.preventDefault(); }
        else if (e.key === 'Home' || e.key === '0') { orbit = home(); touch(); e.preventDefault(); }
        e.stopPropagation();
    };
    const onKeyUp = (e) => { held.delete(e.code); };
    const onBlur = () => held.clear();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    root.querySelector('[data-a="close"]').addEventListener('click', () => close());

    // ── Loop: keys move every frame; drawing only when something changed ─
    let raf = 0, last = performance.now();
    function frame(now) {
        if (closed) return;
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (held.size) {
            // Speed follows the zoom: close in, small steps; far out, big ones.
            const v = Math.max(span * 0.05, orbit.r * 0.9) * (shift ? 2.5 : 1) * dt;
            const { right, fwd } = flat();
            const f = (held.has('KeyW') || held.has('ArrowUp') ? 1 : 0) - (held.has('KeyS') || held.has('ArrowDown') ? 1 : 0);
            const s = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
            const turn = (held.has('KeyQ') || held.has('ArrowLeft') ? 1 : 0) - (held.has('KeyE') || held.has('ArrowRight') ? 1 : 0);
            const lift = (held.has('KeyR') ? 1 : 0) - (held.has('KeyF') ? 1 : 0);
            orbit.target.addScaledVector(fwd, f * v).addScaledVector(right, s * v);
            orbit.target.y += lift * v * 0.6;
            orbit.theta += turn * 1.8 * dt * (shift ? 1.6 : 1);
            needsDraw = true;
        }
        const r = stage.getBoundingClientRect();
        const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
        if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
            renderer.setSize(w, h, false);
            needsDraw = true;
        }
        if (!needsDraw) return;
        needsDraw = false;
        const { theta, phi, r: rad, target } = orbit;
        camera.position.set(target.x + rad * Math.sin(phi) * Math.sin(theta), target.y + rad * Math.cos(phi), target.z + rad * Math.sin(phi) * Math.cos(theta));
        camera.lookAt(target);
        camera.aspect = w / h;
        camera.near = Math.max(span * 1e-4, rad / 500);
        camera.far = rad * 20 + span * 8;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
    }
    // Shift is a modifier, not a movement key: track it on its own.
    const onShift = (e) => { shift = e.shiftKey; };
    window.addEventListener('keydown', onShift, true);
    window.addEventListener('keyup', onShift, true);
    raf = requestAnimationFrame(frame);
    canvas.focus({ preventScroll: true });

    function close() {
        if (closed) return;
        closed = true;
        cancelAnimationFrame(raf);
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('keyup', onKeyUp, true);
        window.removeEventListener('keydown', onShift, true);
        window.removeEventListener('keyup', onShift, true);
        window.removeEventListener('blur', onBlur);
        group.traverse((o) => o.geometry?.dispose?.());
        for (const m of materials.values()) m.dispose();
        grey.dispose();
        for (const t of textures) { t.image?.close?.(); t.dispose(); }
        try { renderer.dispose(); renderer.forceContextLoss?.(); } catch { /* gone already */ }
        root.remove();
        if (current?.root === root) current = null;
        try { onClose?.(); } catch (e) { console.warn('[3D rooms] after closing the preview', e); }
    }
    current = { root, close };
    return current;
}
