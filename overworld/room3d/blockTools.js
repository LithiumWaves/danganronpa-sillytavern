// overworld/room3d/blockTools.js
//
// Btools-style editing for the diorama's walls and floor patches: click one
// to select it, then
//   Move    (1)  drag a coloured arrow: red X, green up, blue Z (world axes)
//   Rotate  (2)  drag the gold ring round the block
//   Resize  (3)  drag a face handle: that face moves, the opposite one stays
// Snap rounds moves and sizes to 0.25 m and turns to 15°. Delete removes the
// selected block, Ctrl+D duplicates it.
//
// The block math is pure and exported for tests; the handles are THREE
// objects drawn on top of everything, kept the same size on screen.

const SNAP_M = 0.25;
const SNAP_DEG = 15;
const MIN_M = 0.05;

// ── Pure block math (positions in model units, u units per metre) ──────────

// A block's centre: walls stand on pos, floor patches hang from pos (top).
export function blockCenter(b) {
    const h = b.size[1];
    return [b.pos[0], b.kind === 'floor' ? b.pos[1] - h / 2 : b.pos[1] + h / 2, b.pos[2]];
}

export function setBlockCenter(b, c) {
    const h = b.size[1];
    b.pos = [c[0], b.kind === 'floor' ? c[1] + h / 2 : c[1] - h / 2, c[2]];
}

// The block's own axes in the world (rotation.y = yaw): x along its length,
// y up, z through its thickness.
export function blockAxes(yaw = 0) {
    return [[Math.cos(yaw), 0, -Math.sin(yaw)], [0, 1, 0], [Math.sin(yaw), 0, Math.cos(yaw)]];
}

// Where along the line P0 + t·A the ray O + s·D passes closest.
export function closestOnAxis(O, D, P0, A) {
    const w = [O[0] - P0[0], O[1] - P0[1], O[2] - P0[2]];
    const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const a = dot(A, A), b = dot(A, D), c = dot(D, D), d = dot(A, w), e = dot(D, w);
    const den = a * c - b * b;
    if (Math.abs(den) < 1e-9) return null;      // looking straight down the axis
    return (c * d - b * e) / den;
}

const snapTo = (v, step) => Math.round(v / step) * step;

// Move the block `t` units along world axis `axis` (0 x, 1 y, 2 z) from where
// it was (start = a copy of the block when the drag began).
export function moveBlock(b, start, axis, t, { snap = false, u = 1 } = {}) {
    const c = blockCenter(start);
    c[axis] += t;
    if (snap) c[axis] = snapTo(c[axis] / u, SNAP_M) * u;
    setBlockCenter(b, c);
}

// Turn the block to start.yaw + delta (radians).
export function rotateBlock(b, start, delta, { snap = false } = {}) {
    let y = start.yaw + delta;
    if (snap) y = snapTo(y * 180 / Math.PI, SNAP_DEG) * Math.PI / 180;
    b.yaw = y;
}

// Drag the face on local axis `axis` (0, 1, 2) side `sign` (±1) out by `t`
// units: that face moves, the opposite one stays put.
export function resizeBlock(b, start, axis, sign, t, { snap = false, u = 1 } = {}) {
    let size = start.size[axis] + t;
    if (snap) size = Math.max(SNAP_M, snapTo(size / u, SNAP_M)) * u;
    size = Math.max(MIN_M * u, size);
    const grow = size - start.size[axis];
    const ax = blockAxes(start.yaw)[axis];
    const c0 = blockCenter(start);
    const c = [0, 1, 2].map(i => c0[i] + ax[i] * sign * grow / 2);
    b.size = start.size.slice();
    b.size[axis] = size;
    setBlockCenter(b, c);
}

// ── Handles ────────────────────────────────────────────────────────────────

const AXIS_COLORS = [0xff4040, 0x40ff60, 0x4080ff];

export function createBlockTools({ THREE, scene, camera, canvas, getU, getBlocks, onChange, onSelect, axes = [0, 1, 2], initialTool = 'move' }) {
    let tool = initialTool;
    let snap = true;
    let selectedId = null;
    let drag = null;
    const gizmo = new THREE.Group();
    gizmo.renderOrder = 20;
    scene.add(gizmo);
    const outline = new THREE.Group();
    scene.add(outline);
    const ray = new THREE.Raycaster();
    const mats = new Map();
    const mat = (color, opacity = 1) => {
        const k = `${color}|${opacity}`;
        if (!mats.has(k)) mats.set(k, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity }));
        return mats.get(k);
    };

    const selected = () => (getBlocks() || []).find(b => b.id === selectedId) || null;

    function clear(g) {
        for (const o of [...g.children]) {
            g.remove(o);
            o.traverse?.((x) => { if (x.geometry) x.geometry.dispose(); });
        }
    }

    // Rebuild the handles for the selected block and tool (unit size; scaled
    // to the camera distance in update()).
    function rebuild() {
        clear(gizmo);
        clear(outline);
        const b = selected();
        if (!b) return;
        const c = blockCenter(b);
        // A gold box outline round the selection.
        const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...b.size)),
            new THREE.LineBasicMaterial({ color: 0xffc21a, depthTest: false }));
        box.position.set(...c);
        box.rotation.y = b.yaw || 0;
        box.renderOrder = 19;
        outline.add(box);
        gizmo.position.set(...c);
        gizmo.rotation.set(0, 0, 0);
        if (tool === 'move') {
            for (const axis of [0, 1, 2]) {
                for (const sign of [1, -1]) {
                    const g = new THREE.Group();
                    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 8), mat(AXIS_COLORS[axis]));
                    shaft.position.y = 0.4;
                    const head = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.25, 12), mat(AXIS_COLORS[axis]));
                    head.position.y = 0.9;
                    g.add(shaft, head);
                    if (axis === 0) g.rotation.z = -sign * Math.PI / 2;
                    else if (axis === 2) g.rotation.x = sign * Math.PI / 2;
                    else if (sign < 0) g.rotation.x = Math.PI;
                    g.traverse((o) => { o.renderOrder = 21; o.userData.handle = { kind: 'move', axis }; });
                    gizmo.add(g);
                }
            }
        } else if (tool === 'rotate') {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 8, 48), mat(0xffc21a));
            ring.rotation.x = Math.PI / 2;
            ring.renderOrder = 21;
            ring.userData.handle = { kind: 'rotate' };
            gizmo.add(ring);
        } else if (tool === 'scale') {
            gizmo.rotation.y = b.yaw || 0;
            for (const axis of axes) {
                for (const sign of [1, -1]) {
                    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), mat(AXIS_COLORS[axis]));
                    knob.renderOrder = 21;
                    knob.userData.handle = { kind: 'scale', axis, sign };
                    knob.userData.face = true;
                    gizmo.add(knob);
                }
            }
        }
        update();
    }

    // Keep handles the same size on screen; scale knobs sit on the faces.
    function update() {
        const b = selected();
        if (!b) return;
        const c = blockCenter(b);
        const dist = camera.position.distanceTo(new THREE.Vector3(...c));
        const k = dist * 0.09;
        if (tool === 'scale') {
            gizmo.scale.set(1, 1, 1);
            for (const knob of gizmo.children) {
                const { axis, sign } = knob.userData.handle;
                const p = [0, 0, 0];
                p[axis] = sign * (b.size[axis] / 2 + k * 0.15);
                knob.position.set(...p);
                knob.scale.setScalar(k);
            }
        } else if (tool === 'rotate') {
            const r = Math.max(b.size[0], b.size[2]) / 2 + k * 0.4;
            gizmo.scale.set(r, r, r);
            gizmo.children[0].scale.set(1, 1, k / r * 1.5);
        } else {
            gizmo.scale.setScalar(k);
        }
    }

    function rayFrom(e) {
        const r = canvas.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
        return ray;
    }

    function hitHandle(e) {
        if (!gizmo.children.length) return null;
        const hits = rayFrom(e).intersectObjects(gizmo.children, true);
        return hits[0]?.object?.userData?.handle || null;
    }

    // Returns true when the press was ours (a handle).
    function pointerDown(e) {
        const b = selected();
        if (!b || e.button !== 0) return false;
        const h = hitHandle(e);
        if (!h) return false;
        const start = JSON.parse(JSON.stringify(b));
        const c = blockCenter(b);
        const r = rayFrom(e).ray;
        const O = r.origin.toArray(), D = r.direction.toArray();
        if (h.kind === 'move') {
            const A = [0, 0, 0]; A[h.axis] = 1;
            drag = { h, start, P0: c, A, t0: closestOnAxis(O, D, c, A) };
        } else if (h.kind === 'scale') {
            const A = blockAxes(b.yaw)[h.axis].map(v => v * h.sign);
            drag = { h, start, P0: c, A, t0: closestOnAxis(O, D, c, A) };
        } else {
            const p = r.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -c[1]), new THREE.Vector3());
            if (!p) return false;
            drag = { h, start, a0: Math.atan2(p.x - c[0], p.z - c[2]), c };
        }
        if (drag.t0 === null) { drag = null; return false; }
        canvas.setPointerCapture?.(e.pointerId);
        return true;
    }

    function pointerMove(e) {
        if (!drag) return false;
        const b = selected();
        if (!b) { drag = null; return false; }
        const u = getU();
        const r = rayFrom(e).ray;
        const O = r.origin.toArray(), D = r.direction.toArray();
        const opt = { snap: snap && !e.altKey, u };
        if (drag.h.kind === 'move') {
            const t = closestOnAxis(O, D, drag.P0, drag.A);
            if (t !== null) moveBlock(b, drag.start, drag.h.axis, t - drag.t0, opt);
        } else if (drag.h.kind === 'scale') {
            const t = closestOnAxis(O, D, drag.P0, drag.A);
            if (t !== null) resizeBlock(b, drag.start, drag.h.axis, drag.h.sign, t - drag.t0, opt);
        } else {
            const p = r.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -drag.c[1]), new THREE.Vector3());
            if (p) rotateBlock(b, drag.start, Math.atan2(p.x - drag.c[0], p.z - drag.c[2]) - drag.a0, opt);
        }
        onChange?.(false);
        rebuild();
        return true;
    }

    function pointerUp() {
        if (!drag) return false;
        drag = null;
        onChange?.(true);
        return true;
    }

    return {
        select(id) { selectedId = id || null; rebuild(); onSelect?.(selected()); },
        selected,
        get tool() { return tool; },
        setTool(t) { tool = t; rebuild(); },
        get snap() { return snap; },
        setSnap(v) { snap = !!v; },
        isDragging: () => !!drag,
        pointerDown, pointerMove, pointerUp, update, rebuild,
        dispose() { clear(gizmo); clear(outline); scene.remove(gizmo); scene.remove(outline); mats.forEach(m => m.dispose()); },
    };
}
