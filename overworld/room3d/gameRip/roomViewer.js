// overworld/room3d/gameRip/roomViewer.js
//
// PREVIEW in the game picker: a room from the player's game, full window,
// moved around the way the 3D diorama is (diorama.js), before it's imported.
//   drag: orbit · right-drag / Shift-drag: pan · wheel: zoom
//   WASD / arrows: move · Q / E: turn · R / F: up / down · Shift: faster
//   + / -: zoom · Home or double-click: back to the start · Esc: close
//   click: inspect what's under the cursor (which part and texture it is,
//   for reports) · H: hide it · U: show everything again · L: lightmaps
//   on/off (V3)
// The shape shows at once in flat grey; textures fill in one at a time
// (quick, smaller copies, see assembleRoom's previewSize), so a big room is
// never a long blank wait. The ceiling is cut away like the diorama's.

import { alphaKind, imageAlphaKind } from '../alphaKind.js';
import { asLightmap, LIGHTMAP_INTENSITY } from './toThree.js';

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
            <div class="dangan-dio-hint">Drag to orbit · right-drag to pan · wheel to zoom · WASD to move · Q/E to turn · R/F up/down · Shift faster · click to inspect, H hides it, U shows all${assembled.meshes.some(m => m.lightKey) ? ' · L lightmaps' : ''}</div>
            <aside class="dangan-gview-info" hidden aria-live="polite">
                <div class="dangan-gview-info-text"></div>
                <div class="dangan-gview-info-btns">
                    <button type="button" class="settings-small-button" data-a="hide">Hide (H)</button>
                    <button type="button" class="settings-small-button" data-a="showall">Show all (U)</button>
                    <button type="button" class="settings-small-button" data-a="copy">Copy</button>
                    <button type="button" class="settings-small-button" data-a="unpick" aria-label="Close">×</button>
                </div>
            </aside>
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
    const byLight = new Map(); // lightmap textureKey -> [material]
    for (const m of assembled.meshes) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
        if (m.uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uvs, 2));
        if (m.uv1) g.setAttribute('uv1', new THREE.Float32BufferAttribute(m.uv1, 2));
        if (m.colors) {
            const rgb = new Float32Array((m.colors.length / 4) * 3);
            for (let i = 0, j = 0; i < m.colors.length; i += 4, j += 3) { rgb[j] = m.colors[i]; rgb[j + 1] = m.colors[i + 1]; rgb[j + 2] = m.colors[i + 2]; }
            g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
        }
        g.setIndex(new THREE.BufferAttribute(m.indices, 1));
        const lightKey = m.uv1 ? m.lightKey || '' : '';
        const key = `${m.textureKey || ''}|${m.color.join(',')}|${m.colors ? 1 : 0}|${lightKey}|${m.blend || ''}`;
        if (!materials.has(key)) {
            const mat = m.textureKey || m.colors || lightKey || m.color.some(v => v !== 1)
                ? new THREE.MeshBasicMaterial({
                    color: m.textureKey ? 0x8a8a94 : new THREE.Color(m.color[0], m.color[1], m.color[2]),
                    transparent: m.color[3] < 1, opacity: m.color[3],
                    vertexColors: !!m.colors, side: THREE.DoubleSide,
                })
                : grey;
            mat.userData.tint = new THREE.Color(m.color[0], m.color[1], m.color[2]);
            if (m.blend === 'add' && mat !== grey) mat.userData.blend = 'add';
            materials.set(key, mat);
            if (m.textureKey) {
                if (!byTexture.has(m.textureKey)) byTexture.set(m.textureKey, []);
                byTexture.get(m.textureKey).push(mat);
            }
            if (lightKey) {
                if (!byLight.has(lightKey)) byLight.set(lightKey, []);
                byLight.get(lightKey).push(mat);
            }
        }
        const mesh = new THREE.Mesh(g, materials.get(key));
        mesh.userData.src = m;
        group.add(mesh);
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
    const kinds = new Map(); // textureKey -> alpha kind / size, for the inspector
    let lightmapsOn = true;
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
                kinds.set(key, `${kind}, ${d.png ? 'png' : `${d.width}x${d.height}`}`);
                if (byLight.has(key)) {
                    // Lightmaps go on the second set of texture coordinates.
                    // MeshBasicMaterial divides a lightmap by pi.
                    const lt = asLightmap(THREE, t);
                    textures.push(lt);
                    for (const mat of byLight.get(key)) {
                        mat.userData.lightMap = lt;
                        if (lightmapsOn) mat.lightMap = lt;
                        mat.lightMapIntensity = LIGHTMAP_INTENSITY;
                        mat.needsUpdate = true;
                    }
                }
                for (const mat of byTexture.get(key) || []) {
                    mat.map = t;
                    mat.color.copy(mat.userData.tint);
                    // As the importer draws it (modelImporter.js unlitMaterial):
                    // soft see-through blends, hard-edged cuts out.
                    if (mat.userData.blend === 'add') {
                        mat.transparent = true;
                        mat.blending = THREE.AdditiveBlending;
                        mat.depthWrite = false;
                    } else if (kind === 'blend') {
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

    // ── Inspector: what is this? ──────────────────────────────────────────
    // A click (not a drag) names the piece under the cursor: its part file,
    // texture and what the reader made of them. Enough to report a piece
    // that comes out wrong, and H hides it to see what's behind.
    const $info = $('.dangan-gview-info');
    const $infoText = $('.dangan-gview-info-text');
    const ray = new THREE.Raycaster();
    const hiddenMeshes = [];
    const hiMat = new THREE.MeshBasicMaterial({ color: 0xff3df0, wireframe: true, depthTest: false, transparent: true, opacity: 0.8 });
    let picked = null, hiMesh = null, infoText = '';
    const describe = (mesh) => {
        const m = mesh.userData.src;
        const s = m.source || {};
        const tris = m.indices.length / 3;
        const bb = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position).getSize(new THREE.Vector3());
        const rows = [
            ['Part', `${s.part || '?'}${s.flags ? ` [${s.flags}]` : ''}${s.base === false ? ' (unticked by default)' : ''}`],
            s.mesh != null ? ['Mesh', `${s.mesh}${s.vertex ? ` · vertices ${s.vertex}` : ''}${s.material ? ` · material ${s.material}` : ''}`] : null,
            ['Texture', s.texture ? `${s.texture} — ${s.status}${s.textureFile && s.textureFile !== s.texture ? ` (${s.textureFile})` : ''}` : 'none'],
            s.textureInfo ? ['File', s.textureInfo] : null,
            m.textureKey && kinds.has(m.textureKey) ? ['Alpha', kinds.get(m.textureKey)] : null,
            s.lightmap ? ['Lightmap', `${s.lightmap} — ${s.lightmapStatus}${s.uv1At ? ` · uv2 at ${s.uv1At}` : ''}`] : null,
            s.maps?.length ? ['Maps', s.maps.join(', ')] : null,
            s.meshType != null ? ['Layout', `type ${s.meshType}, stride ${s.layout}, uv at ${s.uvAt || '-'}`] : null,
            ['Colour', `${m.color.map(v => v.toFixed(2)).join(', ')}${m.colors ? ' · vertex colours' : ''}`],
            ['Size', `${tris.toLocaleString()} tris · ${bb.x.toFixed(2)} × ${bb.y.toFixed(2)} × ${bb.z.toFixed(2)}`],
            s.bone != null ? ['Bone', `${s.bone}${s.hidden ? ' — switched off in the model (the game may not draw this)' : ''}${s.vtype ? ` · vtype ${s.vtype}` : ''}`] : null,
            s.materialProps?.length ? ['Props', s.materialProps.join(' ')] : null,
        ].filter(Boolean);
        infoText = rows.map(([k, v]) => `${k}: ${v}`).join('\n');
        $infoText.innerHTML = rows.map(([k, v]) => `<div><b>${esc(k)}</b> ${esc(v)}</div>`).join('');
    };
    const unpick = () => {
        picked = null;
        if (hiMesh) { scene.remove(hiMesh); hiMesh = null; }
        $info.hidden = true;
        touch();
    };
    const select = (mesh) => {
        unpick();
        picked = mesh;
        hiMesh = new THREE.Mesh(mesh.geometry, hiMat);
        hiMesh.renderOrder = 999;
        scene.add(hiMesh);
        describe(mesh);
        $info.hidden = false;
        touch();
    };
    function pick(x, y) {
        const r = canvas.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
        const hit = ray.intersectObjects(group.children.filter(o => o.visible), false)
            .find(h => h.point.y <= cut.constant + 1e-6); // not in the cut-away part
        if (hit) select(hit.object); else unpick();
    }
    const hidePicked = () => {
        if (!picked) return;
        picked.visible = false;
        hiddenMeshes.push(picked);
        unpick();
    };
    const showAll = () => {
        for (const m of hiddenMeshes.splice(0)) m.visible = true;
        touch();
    };
    const toggleLightmaps = () => {
        lightmapsOn = !lightmapsOn;
        for (const mats of byLight.values()) for (const mat of mats) {
            mat.lightMap = lightmapsOn ? mat.userData.lightMap || null : null;
            mat.needsUpdate = true;
        }
        touch();
    };
    $info.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'hide') hidePicked();
        else if (a === 'showall') showAll();
        else if (a === 'unpick') unpick();
        else if (a === 'copy') navigator.clipboard?.writeText(infoText).catch(() => {});
        canvas.focus({ preventScroll: true });
    });

    // ── Input: the diorama's mouse controls, plus keys ───────────────────
    let drag = null, click = null;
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
        click = e.button === 0 && pointers.size === 1 ? { x: e.clientX, y: e.clientY } : null;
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
        if (click && e.type === 'pointerup' && Math.hypot(e.clientX - click.x, e.clientY - click.y) < 5) pick(e.clientX, e.clientY);
        click = null;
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
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (picked) unpick(); else close(); return; }
        if (e.code === 'KeyH') { hidePicked(); e.preventDefault(); e.stopPropagation(); return; }
        if (e.code === 'KeyU') { showAll(); e.preventDefault(); e.stopPropagation(); return; }
        if (e.code === 'KeyL') { toggleLightmaps(); e.preventDefault(); e.stopPropagation(); return; }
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
        hiMat.dispose();
        for (const t of textures) { t.image?.close?.(); t.dispose(); }
        try { renderer.dispose(); renderer.forceContextLoss?.(); } catch { /* gone already */ }
        root.remove();
        if (current?.root === root) current = null;
        try { onClose?.(); } catch (e) { console.warn('[3D rooms] after closing the preview', e); }
    }
    current = { root, close };
    return current;
}
