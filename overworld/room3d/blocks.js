// overworld/room3d/blocks.js
//
// Walls and floor patches the player adds to a model in the diorama
// (room3dConfig `blocks`): an invisible wall to stop people walking through
// a doorway, a black floor patch over a square the rip left white. They are
// solid to walk into either way; only visible ones are drawn in the game.
// In the diorama (editor: true) invisible ones show as see-through cyan.

export const BLOCK_DEFAULTS = Object.freeze({
    wallHeightM: 3,
    wallThickM: 0.15,
    floorThickM: 0.02,
    floorLiftM: 0.012,    // a patch's top sits this far over the floor it covers
});

export function buildBlockMeshes(THREE, blocks = [], { editor = false } = {}) {
    const group = new THREE.Group();
    group.name = 'blocks';
    for (const b of blocks) {
        const [w, h, d] = b.size;
        const geo = b.kind === 'ceiling' ? ceilingGeometry(THREE, b.shape) : new THREE.BoxGeometry(w, h, d);
        const shown = editor || b.visible;
        const mat = new THREE.MeshBasicMaterial({
            color: editor && !b.visible ? 0x45e0ff : b.color,
            side: THREE.DoubleSide,
            transparent: editor && !b.visible,
            opacity: editor && !b.visible ? 0.35 : 1,
            depthWrite: !(editor && !b.visible),
        });
        // Not drawn, still hit by the walking rays.
        mat.visible = shown;
        const mesh = new THREE.Mesh(geo, mat);
        if (b.kind === 'ceiling') {
            // A unit slab (outline in -0.5..0.5, 0..1 up), sized by scale.
            mesh.position.set(b.pos[0], b.pos[1], b.pos[2]);
            mesh.scale.set(w, h, d);
        } else if (b.kind === 'floor') mesh.position.set(b.pos[0], b.pos[1] - h / 2, b.pos[2]);
        else mesh.position.set(b.pos[0], b.pos[1] + h / 2, b.pos[2]);
        mesh.rotation.y = b.yaw || 0;
        mesh.userData.blockId = b.id;
        group.add(mesh);
    }
    group.updateMatrixWorld(true);
    return group;
}

// A ceiling's slab from its outline: flat in x/z, 0..1 up.
function ceilingGeometry(THREE, shape) {
    const sh = new THREE.Shape(shape.map(([x, z]) => new THREE.Vector2(x, -z)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    return geo;
}

// A room's outline and ceiling height from where you click its floor: rays
// out to the walls (gaps such as doorways bridged from their neighbours),
// and rays up from points across the floor. The ceiling is the height most
// of those reach, so lamps hanging lower don't pull it down; it sits just
// above it, filling holes while the model's own ceiling and lamps stay in
// front. probe: walkGrid's ray probe. Returns a ceiling block or null.
export function autoCeiling(probe, at, u, { rays = 72, colour = '#050505', fallbackTop = null } = {}) {
    const ox = at[0], oz = at[2], fy = at[1];
    // Above tables and chair backs, below lamps.
    const y = fy + 1.6 * u;
    const dist = [];
    for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2;
        const h = probe.cast(ox, y, oz, Math.cos(a), 0, Math.sin(a), 60 * u);
        dist.push(h ? h.distance : NaN);
    }
    const ok = dist.filter(Number.isFinite).sort((p, q) => p - q);
    if (ok.length < rays / 4) return null;
    const med = ok[ok.length >> 1];
    // Doorways and openings: rays that run far or out of the model take
    // their neighbours' length.
    const capped = dist.map(v => (Number.isFinite(v) && v <= med * 2.5 ? v : NaN));
    for (let i = 0; i < rays; i++) {
        if (Number.isFinite(capped[i])) continue;
        let l = NaN, r = NaN;
        for (let k = 1; k < rays && !Number.isFinite(l); k++) l = capped[(i - k + rays) % rays];
        for (let k = 1; k < rays && !Number.isFinite(r); k++) r = capped[(i + k) % rays];
        capped[i] = Number.isFinite(l) && Number.isFinite(r) ? (l + r) / 2 : med;
    }
    // Reach slightly into the walls so no seam shows.
    const pts = capped.map((v, i) => {
        const a = (i / rays) * Math.PI * 2, r = v + 0.08 * u;
        return [ox + Math.cos(a) * r, oz + Math.sin(a) * r];
    });
    // Ceiling height: rays up from the middle and part-way out.
    const ups = [];
    const samples = [[ox, oz]];
    for (let i = 0; i < rays; i += Math.max(1, Math.floor(rays / 12))) {
        for (const f of [0.35, 0.7]) samples.push([ox + (pts[i][0] - ox) * f, oz + (pts[i][1] - oz) * f]);
    }
    for (const [sx, sz] of samples) {
        const h = probe.cast(sx, fy + 0.3 * u, sz, 0, 1, 0, 40 * u);
        if (h) ups.push(fy + 0.3 * u + h.distance);
    }
    ups.sort((p, q) => p - q);
    let top = ups.length >= 3 ? ups[Math.floor(ups.length * 0.8)] : fallbackTop;
    if (!Number.isFinite(top)) top = fy + 3 * u;
    const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const w = Math.max(0.1 * u, x1 - x0), d = Math.max(0.1 * u, z1 - z0);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    return {
        id: `block${Date.now().toString(36)}`,
        kind: 'ceiling',
        shape: pts.map(([x, z]) => [(x - cx) / w, (z - cz) / d]),
        pos: [cx, top + 0.01 * u, cz],
        size: [w, 0.05 * u, d],
        yaw: 0,
        visible: true,
        color: colour,
    };
}

export function disposeBlockMeshes(group) {
    if (!group) return;
    group.parent?.remove(group);
    group.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.dispose();
        o.material.dispose();
    });
}
