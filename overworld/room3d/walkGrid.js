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
    // Hidden meshes count too: the room entrance hides parts for a moment.
    root.traverse((o) => { if (o.isMesh) out.push(o); });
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

// Every triangle of `meshes` in world space, in one geometry (positions only).
function bakeWorld(THREE, meshes) {
    let total = 0;
    for (const m of meshes) {
        const g = m.geometry;
        const pos = g?.attributes?.position;
        if (!pos) continue;
        total += g.index ? g.index.count : pos.count;
    }
    const arr = new Float32Array(total * 3);
    const v = new THREE.Vector3();
    let k = 0;
    for (const m of meshes) {
        const g = m.geometry;
        const pos = g?.attributes?.position;
        if (!pos) continue;
        const idx = g.index;
        const n = idx ? idx.count : pos.count;
        for (let i = 0; i < n; i++) {
            v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
            arr[k++] = v.x; arr[k++] = v.y; arr[k++] = v.z;
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return geo;
}

// Rays against a room. The whole model is baked once into one world-space
// geometry with one bounding-volume tree, so a ray is a single tree walk:
// no loop over the model's meshes and no matrix maths per mesh (that cost
// frames while walking, a dozen rays a frame over ~80 meshes each).
function makeProbe(THREE, root) {
    const meshes = meshesOf(root);
    accelerate(meshes);              // findFloorAt still raycasts these
    const geo = bakeWorld(THREE, meshes);
    const bvh = geo.attributes.position.count ? new MeshBVH(geo) : null;
    let extraBvh = null;
    const ray = new THREE.Ray();
    // First hit along a ray within `far`, with the face normal in world space.
    // Alpha-cut faces count (fences are real geometry for collision).
    function cast(ox, oy, oz, dx, dy, dz, far) {
        ray.origin.set(ox, oy, oz);
        ray.direction.set(dx, dy, dz).normalize();
        let h = bvh ? bvh.raycastFirst(ray, THREE.DoubleSide, 0, far) : null;
        if (extraBvh) {
            const e = extraBvh.raycastFirst(ray, THREE.DoubleSide, 0, far);
            if (e && (!h || e.distance < h.distance)) h = e;
        }
        if (!h || !(h.distance <= far)) return null;
        const nrm = h.face?.normal;
        const len = nrm ? Math.hypot(nrm.x, nrm.y, nrm.z) || 1 : 1;
        const normal = nrm ? { x: nrm.x / len, y: nrm.y / len, z: nrm.z / len } : { x: 0, y: 0, z: 0 };
        return { distance: h.distance, point: { x: h.point.x, y: h.point.y, z: h.point.z }, ny: normal.y, normal };
    }
    // Extra solid meshes on top of the model (walls and floor patches the
    // player added); replaced as a whole.
    function setExtra(list = []) {
        const extra = list.filter(m => m?.isMesh);
        extra.forEach(m => m.updateMatrixWorld(true));
        const g = extra.length ? bakeWorld(THREE, extra) : null;
        extraBvh?.geometry?.dispose?.();
        extraBvh = g && g.attributes.position.count ? new MeshBVH(g) : null;
    }
    return { cast, meshes, setExtra };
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

// Push a walker at `pos` (feet) out of any wall closer than radiusM, testing
// eight directions at knee and chest height. moveWithCollision only looks
// along the way you move, so a corner or pillar beside you can still end up
// inside the camera's near plane; this keeps the gap all round. Mutates pos.
export function keepClear(probe, pos, u, radiusM = 0.3) {
    if (!probe?.cast || !pos) return pos;
    const r = radiusM * u;
    // Step away from the closest wall each pass (summing every direction
    // would overshoot: the diagonals see the same wall too).
    for (let pass = 0; pass < 4; pass++) {
        let best = null;
        for (let i = 0; i < 8; i++) {
            const a = i * Math.PI / 4;
            const dx = Math.cos(a), dz = Math.sin(a);
            // Knee height catches walls, pillars and railings alike; one
            // height keeps this to 8 rays a frame while walking.
            const h = probe.cast(pos.x, pos.y + KNEE_M * u, pos.z, dx, 0, dz, r);
            if (h && h.distance < r - 1e-4 && (!best || h.distance < best.d)) best = { d: h.distance, dx, dz };
        }
        if (!best) break;
        const px = -best.dx * (r - best.d), pz = -best.dz * (r - best.d);
        const ny = floorBelow(probe, pos.x + px, pos.y, pos.z + pz, u);
        if (ny == null) break;
        pos.x += px; pos.z += pz; pos.y = ny;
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
//   mask    optional booleans per cell (mainFloorMask): where people may stand
export function placeGroups(grid, groups, { seed = '', view = null, u = 1, mask = null } = {}) {
    const out = new Map();
    const used = [];
    // Rooms (a view given) spread people more, so they don't stack up
    // behind each other from the camera's point of view.
    const minGap = (view ? 1.9 : 1.3) * u;
    const ok = mask || grid.standable;
    let cands = grid.cells.filter((c, i) => ok[i]);
    if (!cands.length) cands = grid.cells.filter((c, i) => grid.standable[i]);
    const inView = (c) => {
        if (!view) return true;
        const dx = c[0] - view.pos[0], dz = c[2] - view.pos[2];
        const dist = Math.hypot(dx, dz);
        if (dist < 4 * u || dist > 10 * u) return false;
        // yaw 0 looks down -Z (Three.js camera convention). Keep people in
        // the middle of the view, not squeezed against its sides.
        const ang = Math.atan2(-dx, -dz);
        let diff = Math.abs(((ang - view.yaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
        const hHalf = Math.atan(Math.tan((view.fovDeg || 60) * Math.PI / 360) * (view.aspect || 16 / 9));
        return diff < hHalf * 0.6;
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

// Bump when the grid or how it's built changes: cached grids from an older
// version (or a different scale or floor) are then rebuilt.
export const GRID_VERSION = 4;
export function gridCacheKey(modelId, floorY, u) {
    const f = Number.isFinite(floorY) ? floorY.toFixed(2) : 'x';
    return `${modelId}|v${GRID_VERSION}|${f}|${Number(u).toFixed(3)}`;
}

// Cells where people stand and cameras go: standable, on the room's main
// floor (not a stage, bench or table top), and not against a wall (all
// four neighbours walkable). Returns booleans per cell.
export function mainFloorMask(grid, floorY, u, { levelM = 0.35 } = {}) {
    const cells = grid.cells;
    if (!cells.length) return [];
    const o = cells[0];
    const k = (x, z) => `${Math.round((x - o[0]) / grid.cell)},${Math.round((z - o[2]) / grid.cell)}`;
    const have = new Set(cells.map(c => k(c[0], c[2])));
    const level = Number.isFinite(floorY) ? floorY : Math.min(...cells.map(c => c[1]));
    return cells.map((c, i) => {
        if (!grid.standable[i]) return false;
        if (Math.abs(c[1] - level) > levelM * u) return false;
        const d = grid.cell;
        return have.has(k(c[0] + d, c[2])) && have.has(k(c[0] - d, c[2]))
            && have.has(k(c[0], c[2] + d)) && have.has(k(c[0], c[2] - d));
    });
}

// The room view the game uses: standing back at the edge of the floor at
// eye height, looking across the room, tilted slightly down. Picks the edge
// spot that sees the most floor (the long way across). Without `pitch`,
// the view is tilted so its top edge is level. Returns
// { pos: [x, y, z] (camera), yaw, pitch } or null.
export function roomViewpoint(grid, mask, u, { heightM = 1.6, fovDeg = 45, aspect = 16 / 9, insetM = 0.8, pitch: fixedPitch = null, all = false } = {}) {
    const floor = grid.cells.filter((c, i) => mask[i]);
    if (floor.length < 4) return null;
    const o = grid.cells[0];
    const k = (x, z) => `${Math.round((x - o[0]) / grid.cell)},${Math.round((z - o[2]) / grid.cell)}`;
    const inFloor = new Set(floor.map(c => k(c[0], c[2])));
    let cx = 0, cz = 0, cy = 0;
    for (const c of floor) { cx += c[0]; cz += c[2]; cy += c[1]; }
    cx /= floor.length; cz /= floor.length; cy /= floor.length;
    // Edge cells: on the main floor with a neighbour that isn't.
    const d = grid.cell;
    const edges = floor.filter(c => !(inFloor.has(k(c[0] + d, c[2])) && inFloor.has(k(c[0] - d, c[2]))
        && inFloor.has(k(c[0], c[2] + d)) && inFloor.has(k(c[0], c[2] - d))));
    const vfov = fovDeg * Math.PI / 180;
    const hHalf = Math.atan(Math.tan(vfov / 2) * aspect);
    const pitch = fixedPitch ?? -vfov / 2 - 0.02;
    const step = Math.max(1, Math.floor(edges.length / 120));
    const cands = [];
    for (let i = 0; i < edges.length; i += step) {
        const e = edges[i];
        const len = Math.hypot(cx - e[0], cz - e[2]) || 1;
        const px = e[0] + (cx - e[0]) / len * insetM * u, pz = e[2] + (cz - e[2]) / len * insetM * u;
        const yaw = Math.atan2(-(cx - px), -(cz - pz));
        let seen = 0, depth = 0;
        for (const c of floor) {
            const dx = c[0] - px, dz = c[2] - pz;
            const dist = Math.hypot(dx, dz);
            if (dist < 1.0 * u) continue;
            let diff = Math.atan2(-dx, -dz) - yaw;
            diff = Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff)));
            // In front, inside the horizontal view, and below the top edge.
            const down = Math.atan2(heightM * u, dist);
            if (diff < hHalf && down >= -pitch - vfov / 2 && down <= -pitch + vfov / 2) {
                seen++;
                if (diff < hHalf * 0.3) depth = Math.max(depth, dist);
            }
        }
        // The game looks the long way across a room: floor seen, weighted
        // by how deep the view goes straight ahead.
        const score = seen * (0.6 + depth / (depth + 6 * u));
        cands.push({ score, pos: [px, e[1] + heightM * u, pz], yaw, pitch });
    }
    cands.sort((a, b) => b.score - a.score);
    if (all) return cands;
    return cands[0] ? { pos: cands[0].pos, yaw: cands[0].yaw, pitch: cands[0].pitch } : null;
}

// A stand-in root holding only some of a model's meshes, for probes that
// should ignore e.g. furniture (where a room's floor extends under tables).
export function partsView(model, keep) {
    return {
        updateMatrixWorld: (f) => model.updateMatrixWorld(f),
        traverse: (fn) => model.traverse((o) => { if (!o.isMesh || keep(o.userData?.part)) fn(o); }),
    };
}

// Cells with nothing on them: straight down from just under head height
// lands on the floor, not a chair, table or counter.
export function clearCells(probeOrRoot, THREE, grid, floorY, u, { headM = 1.9 } = {}) {
    const probe = probeOrRoot.cast ? probeOrRoot : makeProbe(THREE, probeOrRoot);
    return grid.cells.map((c) => {
        const h = probe.cast(c[0], floorY + headM * u, c[2], 0, -1, 0, (headM + 0.5) * u);
        return !!h && Math.abs(h.point.y - c[1]) < 0.12 * u;
    });
}
