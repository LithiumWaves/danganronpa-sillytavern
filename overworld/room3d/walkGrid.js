// overworld/room3d/walkGrid.js
//
// Where can people stand in an arbitrary room rip? We don't get a navmesh
// with a game rip, so probe the geometry with rays:
//
//   - start from one floor point and flood-fill a grid of cells (~0.5 m)
//   - a cell is floor if a short downward ray from just above the
//     neighbour's floor height hits a roughly horizontal face (stairs and
//     small steps are fine, ceilings are out of reach)
//   - it is standable if there is head room above it (not under a desk)
//   - two cells connect if horizontal rays at knee and chest height between
//     their centres hit nothing (walls, railings, furniture)
//
// The same probes give hallway collision (moveWithCollision): rays in the
// direction of travel at knee and chest height, sliding along whatever wall
// they hit, and a downward ray to follow the floor.
//
// Everything takes THREE and the model root as arguments, so it runs in
// Node for tests. Units: model units; `u` is units per metre.

import { MeshBVH, acceleratedRaycast } from '../../vendor/three-mesh-bvh/index.module.js';

const STEP_UP_M = 0.45;
const STEP_DOWN_M = 0.9;
const HEADROOM_M = 1.7;
const KNEE_M = 0.4;
const CHEST_M = 1.2;
const MAX_CELLS = 4000;

function meshesOf(root) {
    const out = [];
    root.updateMatrixWorld(true);
    root.traverse((o) => { if (o.isMesh && o.visible !== false) out.push(o); });
    return out;
}

// Give every mesh a bounding-volume tree so rays test a handful of
// triangles instead of all of them (real rooms have 10-20k).
function accelerate(meshes) {
    for (const m of meshes) {
        const g = m.geometry;
        if (!g?.attributes?.position || g.boundsTree) continue;
        try {
            g.boundsTree = new MeshBVH(g);
            m.raycast = acceleratedRaycast;
        } catch { /* odd geometry: plain raycast still works */ }
    }
}

function makeProbe(THREE, root) {
    const meshes = meshesOf(root);
    accelerate(meshes);
    const ray = new THREE.Raycaster();
    ray.firstHitOnly = true;
    const o = new THREE.Vector3();
    const d = new THREE.Vector3();
    const nm = new THREE.Matrix3();
    const n = new THREE.Vector3();
    // First hit along a ray within `far`, with the face normal in world space.
    function cast(ox, oy, oz, dx, dy, dz, far) {
        o.set(ox, oy, oz);
        d.set(dx, dy, dz).normalize();
        ray.set(o, d);
        ray.near = 0;
        ray.far = far;
        const hits = ray.intersectObjects(meshes, false);
        // Skip alpha-cut faces? They are real geometry for collision (fences),
        // so keep them.
        const h = hits[0];
        if (!h) return null;
        let ny = 0;
        if (h.face) {
            nm.getNormalMatrix(h.object.matrixWorld);
            n.copy(h.face.normal).applyMatrix3(nm).normalize();
            ny = n.y;
        }
        return { distance: h.distance, point: h.point.clone(), ny, normal: n.clone() };
    }
    return { cast, meshes };
}

// Floor height under (x, z) for someone whose feet are near `fromY`, or null.
function floorBelow(probe, x, fromY, z, u) {
    const top = fromY + STEP_UP_M * u;
    const h = probe.cast(x, top, z, 0, -1, 0, (STEP_UP_M + STEP_DOWN_M) * u);
    if (!h || Math.abs(h.ny) < 0.6) return null;
    return h.point.y;
}

function hasHeadroom(probe, x, y, z, u) {
    const h = probe.cast(x, y + 0.05 * u, z, 0, 1, 0, HEADROOM_M * u);
    return !h;
}

function clearBetween(probe, ax, ay, az, bx, by, bz, u) {
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (!len) return true;
    for (const hM of [KNEE_M, CHEST_M]) {
        const y = Math.max(ay, by) + hM * u;
        if (probe.cast(ax, y, az, dx, 0, dz, len)) return false;
    }
    return true;
}

// A floor point to start from: cast straight down from above the model at
// (x, z) and take the highest roughly-horizontal face that has a ceiling
// above it, at least head height up. That skips the roof (nothing above it),
// the ceiling's own faces (too close to the roof) and the underside of a
// thick floor slab (the floor's top surface is right above it).
export function findFloorAt(THREE, root, x, z, box, u = 1) {
    const probe = makeProbe(THREE, root);
    const ray = new THREE.Raycaster(new THREE.Vector3(x, box.max.y + 1, z), new THREE.Vector3(0, -1, 0));
    const hits = ray.intersectObjects(probe.meshes, false);
    const nm = new THREE.Matrix3();
    const flat = [];
    for (const h of hits) {
        if (!h.face) continue;
        nm.getNormalMatrix(h.object.matrixWorld);
        const ny = h.face.normal.clone().applyMatrix3(nm).normalize().y;
        if (Math.abs(ny) > 0.6) flat.push(h.point);
    }
    // flat[] runs top to bottom.
    for (let i = 1; i < flat.length; i++) {
        if (flat[i - 1].y - flat[i].y >= HEADROOM_M * u) return flat[i].clone();
    }
    // Open-topped model (no ceiling): its top flat face is the floor.
    return flat.length ? flat[0].clone() : null;
}

// Flood-fill the walkable grid from `start` (a Vector3 on the floor).
// Returns { cell, cells: [[x, y, z], ...], standable: [bool...] } where
// cells are centres in model space. Async: yields every few hundred cells so
// a big room doesn't freeze the page.
export async function buildWalkGrid(THREE, root, { start, box, u = 1, cellM = 0.5, yieldEvery = 300 } = {}) {
    const probe = makeProbe(THREE, root);
    const sx = box.max.x - box.min.x;
    const sz = box.max.z - box.min.z;
    // Coarsen the grid for big rooms so the probe count stays bounded.
    let cell = cellM * u;
    while ((sx / cell) * (sz / cell) > MAX_CELLS * 2) cell *= 1.25;
    const key = (i, j) => `${i},${j}`;
    const ox = start.x, oz = start.z;
    const y0 = floorBelow(probe, ox, start.y, oz, u) ?? start.y;
    const seen = new Map([[key(0, 0), y0]]);
    const queue = [[0, 0, y0]];
    const cells = [];
    const standable = [];
    let n = 0;
    while (queue.length && cells.length < MAX_CELLS) {
        const [i, j, y] = queue.shift();
        const x = ox + i * cell, z = oz + j * cell;
        cells.push([x, y, z]);
        standable.push(hasHeadroom(probe, x, y, z, u));
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const ni = i + di, nj = j + dj;
            const k = key(ni, nj);
            if (seen.has(k)) continue;
            const nx = ox + ni * cell, nz = oz + nj * cell;
            if (nx < box.min.x || nx > box.max.x || nz < box.min.z || nz > box.max.z) continue;
            const ny = floorBelow(probe, nx, y, nz, u);
            if (ny == null) continue;
            if (!clearBetween(probe, x, y, z, nx, ny, nz, u)) continue;
            seen.set(k, ny);
            queue.push([ni, nj, ny]);
        }
        if (yieldEvery && ++n % yieldEvery === 0) await new Promise(r => setTimeout(r, 0));
    }
    return { cell, cells, standable };
}

// Move a walker at `pos` (Vector3, feet) by (dx, dz), sliding along walls and
// following the floor. Mutates and returns pos. radiusM keeps a gap to walls.
export function moveWithCollision(THREE, probeOrRoot, pos, dx, dz, u, radiusM = 0.3) {
    const probe = probeOrRoot.cast ? probeOrRoot : makeProbe(THREE, probeOrRoot);
    let mx = dx, mz = dz;
    for (let pass = 0; pass < 3; pass++) {
        const len = Math.hypot(mx, mz);
        if (len < 1e-6) break;
        let hit = null;
        for (const hM of [KNEE_M, CHEST_M]) {
            const h = probe.cast(pos.x, pos.y + hM * u, pos.z, mx, 0, mz, len + radiusM * u);
            if (h && (!hit || h.distance < hit.distance)) hit = h;
        }
        if (!hit) {
            const ny = floorBelow(probe, pos.x + mx, pos.y, pos.z + mz, u);
            if (ny == null) break; // a drop or a hole: stay put
            pos.x += mx; pos.z += mz; pos.y = ny;
            return pos;
        }
        // Move up to the wall (minus the radius), then slide along it.
        const free = Math.max(0, hit.distance - radiusM * u);
        const k = free / len;
        const ny = floorBelow(probe, pos.x + mx * k, pos.y, pos.z + mz * k, u);
        if (ny != null) { pos.x += mx * k; pos.z += mz * k; pos.y = ny; }
        const wn = new THREE.Vector2(hit.normal.x, hit.normal.z);
        if (wn.lengthSq() < 1e-6) break;
        wn.normalize();
        const rx = mx * (1 - k), rz = mz * (1 - k);
        const dot = rx * wn.x + rz * wn.y;
        mx = rx - dot * wn.x;
        mz = rz - dot * wn.y;
    }
    return pos;
}

export function createProbe(THREE, root) {
    return makeProbe(THREE, root);
}

// Deterministic pseudo-random in [0, 1) from a string seed.
export function seeded(seed) {
    let h = 2166136261;
    for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    return () => {
        h += 0x6d2b79f5;
        let t = h;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Pick a spot for each group in a room. Stable for the same room + groups.
//   grid    walk grid ({ cells, standable })
//   groups  [{ gid, size, fixed?: [x, z] }]
//   view    { pos: [x, y, z], yaw, fovDeg } or null (hallway: anywhere)
// Returns Map gid -> [x, y, z] (the group's centre on the floor).
export function placeGroups(grid, groups, { seed = '', view = null, u = 1 } = {}) {
    const out = new Map();
    const used = [];
    const minGap = 1.3 * u;
    const cands = grid.cells.map((c, i) => ({ c, ok: grid.standable[i] })).filter(x => x.ok).map(x => x.c);
    const inView = (c) => {
        if (!view) return true;
        const dx = c[0] - view.pos[0], dz = c[2] - view.pos[2];
        const dist = Math.hypot(dx, dz);
        if (dist < 2.2 * u || dist > 10 * u) return false;
        // yaw 0 looks down -Z (Three.js camera convention)
        const ang = Math.atan2(-dx, -dz);
        let diff = Math.abs(((ang - view.yaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
        return diff < ((view.fovDeg || 60) * Math.PI / 180) * 0.7;
    };
    const visible = cands.filter(inView);
    const pool = visible.length ? visible : cands;
    for (const g of groups) {
        if (g.fixed) {
            const near = nearestCell(grid, g.fixed[0], g.fixed[1]);
            const p = [g.fixed[0], near ? near[1] : 0, g.fixed[1]];
            out.set(g.gid, p);
            used.push(p);
            continue;
        }
        const rnd = seeded(`${seed}|${g.gid}`);
        let pick = null;
        for (let tries = 0; tries < 40 && pool.length; tries++) {
            const c = pool[Math.floor(rnd() * pool.length)];
            const need = minGap + (g.size - 1) * 0.35 * u;
            if (used.every(p => Math.hypot(p[0] - c[0], p[2] - c[2]) >= need)) { pick = c; break; }
            pick ||= c;
        }
        if (pick) { out.set(g.gid, pick.slice()); used.push(pick); }
    }
    return out;
}

export function nearestCell(grid, x, z) {
    let best = null, bd = Infinity;
    for (const c of grid.cells) {
        const d = (c[0] - x) ** 2 + (c[2] - z) ** 2;
        if (d < bd) { bd = d; best = c; }
    }
    return best;
}

// A good default viewpoint: among standable cells near the middle of the
// floor, the one with the longest clear sightline at eye height, facing
// down it (a hallway's length, a room's far corner). Returns
// { pos: [x, y, z], yaw } or null. yaw 0 looks down -Z.
export function bestViewpoint(THREE, probeOrRoot, grid, u, { eyeM = 1.5, samples = 160, directions = 16, maxM = 40 } = {}) {
    const probe = probeOrRoot.cast ? probeOrRoot : makeProbe(THREE, probeOrRoot);
    const open = grid.cells.filter((c, i) => grid.standable[i]);
    if (!open.length) return null;
    // Prefer cells away from walls: sample evenly, then score.
    let cx = 0, cz = 0;
    for (const c of open) { cx += c[0]; cz += c[2]; }
    cx /= open.length; cz /= open.length;
    const byCentre = open.slice().sort((a, b) => ((a[0] - cx) ** 2 + (a[2] - cz) ** 2) - ((b[0] - cx) ** 2 + (b[2] - cz) ** 2));
    const pool = byCentre.slice(0, Math.max(samples, 1));
    let best = null;
    for (const c of pool) {
        const y = c[1] + eyeM * u;
        // Clearance: the shortest of 8 rays must leave room to stand.
        let minD = Infinity, bestD = 0, bestYaw = 0;
        for (let k = 0; k < directions; k++) {
            const a = (k / directions) * Math.PI * 2;
            const dx = -Math.sin(a), dz = -Math.cos(a);
            const h = probe.cast(c[0], y, c[2], dx, 0, dz, maxM * u);
            const d = h ? h.distance : maxM * u;
            minD = Math.min(minD, d);
            if (d > bestD) { bestD = d; bestYaw = a; }
        }
        if (minD < 0.5 * u) continue;
        const score = bestD + Math.min(minD, 3 * u);
        if (!best || score > best.score) best = { score, pos: c.slice(), yaw: bestYaw };
    }
    return best && { pos: best.pos, yaw: best.yaw };
}
