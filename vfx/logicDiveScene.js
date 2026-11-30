// Logic Dive's 3D scene, on the vendored Three.js. vfx/logicDive.js drives
// it each frame with the rider's state; vfx/logicDiveCore.js has the course.
//
// The look follows DR2 footage: a 12-sided tube of translucent panels with
// thick neon edges, cracked rather than gridded; deep space with a purple
// nebula at the vanishing point, stars and warp streaks; a glowing white
// rider on a white board. In a question zone the sky turns to a blue grid with
// glowing squares drifting past, the tube splits into one branch per answer,
// and the branch the rider is lined up with turns orange.
//
// Everything is unlit (MeshBasicMaterial). The glow is a second, wider copy of
// each edge drawn additively; text is drawn to canvas textures.

import { loadThree } from "./threeLoader.js";
import {
    TUBE_RADIUS, SLOT_ANGLE, STEP, BRANCH_LENGTH, sampleCourse, sectionAt, branchPath, slotsFor,
    hazardAt, wallDir, mulberry32, wrapAngle, ringEdges,
} from "./logicDiveCore.js";

const RING = 6;            // panel length along the track
const CHUNK_RINGS = 16;    // rings per mesh, so far chunks get culled
const EDGE_W = 0.3;
const GLOW_W = 1.15;

const COLORS = {
    yellow: [0.93, 1.0, 0.16],
    green: [0.24, 1.0, 0.22],
    blue: [0.25, 0.45, 1.0],
    white: [1, 1, 1],
};
const BRANCH_GREEN = 0x3cff38;
const BRANCH_PICK = 0xff4a1a;

function hsl(h) {
    const f = (n) => { const k = (n + h * 12) % 12; return 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0), f(8), f(4)];
}

// ── Canvas textures ────────────────────────────────────────────────────

function canvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
}

function nebulaCanvas() {
    const c = canvas(512, 512), g = c.getContext("2d");
    const rand = mulberry32(11);
    let grd = g.createRadialGradient(256, 256, 0, 256, 256, 256);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.08, "rgba(236,214,255,0.95)");
    grd.addColorStop(0.25, "rgba(170,90,240,0.65)");
    grd.addColorStop(0.5, "rgba(80,40,190,0.35)");
    grd.addColorStop(1, "rgba(10,10,60,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 512);
    // Swirl arms.
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 260; i++) {
        const a = rand() * Math.PI * 2, r = 30 + rand() * 200;
        const x = 256 + Math.cos(a + r / 90) * r, y = 256 + Math.sin(a + r / 90) * r;
        const s = 8 + rand() * 26;
        const gg = g.createRadialGradient(x, y, 0, x, y, s);
        gg.addColorStop(0, `rgba(${140 + rand() * 80 | 0},${80 + rand() * 60 | 0},255,0.10)`);
        gg.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gg;
        g.fillRect(x - s, y - s, s * 2, s * 2);
    }
    return c;
}

function gridCanvas() {
    const c = canvas(512, 512), g = c.getContext("2d");
    const grd = g.createRadialGradient(256, 256, 20, 256, 256, 360);
    grd.addColorStop(0, "#0a3fd0");
    grd.addColorStop(1, "#041a6a");
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = "rgba(90,170,255,0.35)";
    g.lineWidth = 1;
    for (let i = 0; i <= 512; i += 16) {
        g.beginPath(); g.moveTo(i + 0.5, 0); g.lineTo(i + 0.5, 512); g.stroke();
        g.beginPath(); g.moveTo(0, i + 0.5); g.lineTo(512, i + 0.5); g.stroke();
    }
    return c;
}

function squareCanvas() {
    const c = canvas(64, 64), g = c.getContext("2d");
    g.shadowColor = "#4fd8ff";
    g.shadowBlur = 8;
    g.strokeStyle = "#8fe8ff";
    g.lineWidth = 6;
    g.strokeRect(12, 12, 40, 40);
    g.fillStyle = "rgba(60,170,255,0.18)";
    g.fillRect(12, 12, 40, 40);
    return c;
}

function chevronCanvas() {
    const c = canvas(64, 128), g = c.getContext("2d");
    g.fillStyle = "#f4f21e";
    g.fillRect(0, 0, 64, 128);
    g.fillStyle = "#3a3a8c";
    for (let y = -16; y < 128; y += 32) {
        g.beginPath();
        g.moveTo(8, y + 28); g.lineTo(32, y + 8); g.lineTo(56, y + 28);
        g.lineTo(56, y + 40); g.lineTo(32, y + 20); g.lineTo(8, y + 40);
        g.closePath(); g.fill();
    }
    return c;
}

function dotCanvas() {
    const c = canvas(32, 32), g = c.getContext("2d");
    const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.35, "rgba(255,255,255,0.8)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 32, 32);
    return c;
}

// The answer label at a branch mouth: serif text, orange when picked.
function labelCanvas(text, picked) {
    const c = canvas(1024, 128), g = c.getContext("2d");
    g.font = `600 64px "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    g.lineWidth = 10;
    g.strokeStyle = picked ? "rgba(90,10,0,0.9)" : "rgba(10,20,70,0.85)";
    g.strokeText(text, 512, 64, 1000);
    g.shadowColor = picked ? "#ff7a2a" : "#7fd0ff";
    g.shadowBlur = 18;
    g.fillStyle = picked ? "#ff8a3a" : "#e8f4ff";
    g.fillText(text, 512, 64, 1000);
    return c;
}

// The player's sprite, filled white with a soft white glow. A drawn figure
// when there's no sprite.
function silhouetteCanvas(img) {
    const H = 512;
    const w = img ? Math.max(64, Math.round((img.naturalWidth / img.naturalHeight) * H)) : 256;
    const c = canvas(w + 48, H + 48), g = c.getContext("2d");
    const tmp = canvas(w, H), t = tmp.getContext("2d");
    if (img) {
        t.drawImage(img, 0, 0, w, H);
    } else {
        // Head, shoulders, arms out for balance, legs down to the board.
        t.fillStyle = "#fff";
        t.beginPath(); t.arc(w / 2, 70, 44, 0, Math.PI * 2); t.fill();
        t.beginPath();
        t.moveTo(w / 2 - 50, 130); t.lineTo(w / 2 + 50, 130); t.lineTo(w - 6, 230); t.lineTo(w - 22, 246);
        t.lineTo(w / 2 + 40, 190); t.lineTo(w / 2 + 34, 330); t.lineTo(w / 2 + 52, 500); t.lineTo(w / 2 + 14, 500);
        t.lineTo(w / 2, 360); t.lineTo(w / 2 - 14, 500); t.lineTo(w / 2 - 52, 500); t.lineTo(w / 2 - 34, 330);
        t.lineTo(w / 2 - 40, 190); t.lineTo(22, 246); t.lineTo(6, 230);
        t.closePath(); t.fill();
    }
    t.globalCompositeOperation = "source-in";
    t.fillStyle = "#ffffff";
    t.fillRect(0, 0, w, H);
    g.shadowColor = "rgba(200,240,255,0.95)";
    g.shadowBlur = 22;
    g.drawImage(tmp, 24, 24);
    g.shadowBlur = 0;
    g.drawImage(tmp, 24, 24);
    return c;
}

function loadImage(url) {
    return new Promise((resolve) => {
        if (!url) return resolve(null);
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
    });
}

// ── The scene ──────────────────────────────────────────────────────────

export async function createLogicDiveScene({ container, course, questions = [], spriteUrl = null, coarse = false }) {
    const { THREE } = await loadThree();
    const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
    const disposables = [];
    const keep = (x) => { disposables.push(x); return x; };
    const tex = (c) => {
        const t = keep(new THREE.CanvasTexture(c));
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
    };

    const cv = document.createElement("canvas");
    cv.className = "ld-canvas";
    container.appendChild(cv);
    const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: false, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const SPACE = new THREE.Color(0x050a2c), ZONE = new THREE.Color(0x0a2c95);
    scene.background = SPACE.clone();
    const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.1, 2400);
    scene.add(camera);

    // ── Backdrops (children of the camera, drawn first) ──
    const backdrop = (map, size, z, opacity, blending = THREE.NormalBlending) => {
        const m = keep(new THREE.MeshBasicMaterial({ map, transparent: true, opacity, depthTest: false, depthWrite: false, blending }));
        const mesh = new THREE.Mesh(keep(new THREE.PlaneGeometry(size, size)), m);
        mesh.position.z = z;
        mesh.renderOrder = -10;
        camera.add(mesh);
        return mesh;
    };
    const gridBd = backdrop(tex(gridCanvas()), 3400, -1500, 0);
    gridBd.material.map.wrapS = gridBd.material.map.wrapT = THREE.RepeatWrapping;
    gridBd.material.map.repeat.set(3, 3);
    const nebula = backdrop(tex(nebulaCanvas()), 2000, -1400, 1, THREE.AdditiveBlending);
    nebula.renderOrder = -9;

    // Stars: fixed round the camera; the streaks give the speed.
    {
        const rand = mulberry32(5), n = coarse ? 800 : 1500, pos = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
            const u = rand() * 2 - 1, a = rand() * Math.PI * 2, r = 600 + rand() * 600;
            const k = Math.sqrt(1 - u * u);
            pos.set([Math.cos(a) * k * r, Math.sin(a) * k * r, -Math.abs(u) * r - 100], i * 3);
        }
        const g = keep(new THREE.BufferGeometry());
        g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        const m = keep(new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0.85, depthWrite: false }));
        const pts = new THREE.Points(g, m);
        pts.renderOrder = -8;
        pts.frustumCulled = false;
        camera.add(pts);
    }

    // Warp streaks flowing toward the camera.
    const STREAKS = 60;
    const streakPos = new Float32Array(STREAKS * 6);
    const streakSeed = [];
    {
        const rand = mulberry32(9);
        for (let i = 0; i < STREAKS; i++) streakSeed.push({ a: rand() * Math.PI * 2, r: 25 + rand() * 120, z: -rand() * 500, len: 14 + rand() * 30 });
    }
    const streakGeo = keep(new THREE.BufferGeometry());
    streakGeo.setAttribute("position", new THREE.BufferAttribute(streakPos, 3));
    const streakMat = keep(new THREE.LineBasicMaterial({ color: 0xbfd8ff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
    const streaks = new THREE.LineSegments(streakGeo, streakMat);
    streaks.frustumCulled = false;
    camera.add(streaks);

    // Question zone: glowing squares drifting past.
    const SQUARES = coarse ? 50 : 90;
    const sqMat = keep(new THREE.MeshBasicMaterial({ map: tex(squareCanvas()), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    const squares = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(1, 1)), sqMat, SQUARES);
    squares.frustumCulled = false;
    camera.add(squares);
    const sqSeed = [];
    {
        const rand = mulberry32(21);
        for (let i = 0; i < SQUARES; i++) sqSeed.push({ x: (rand() * 2 - 1) * 160, y: (rand() * 2 - 1) * 100, z: -40 - rand() * 460, s: 6 + rand() * 16, spin: (rand() - 0.5) * 0.6 });
    }
    const sqDummy = new THREE.Object3D();

    // ── Track geometry ──
    const fillMat = keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }));
    const edgeMat = keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const glowMat = keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }));
    const track = new THREE.Group();
    scene.add(track);

    // Builds the panels for [s0, s1] of a path: one fill, edge and glow mesh
    // per chunk. `opt.kindAt(s)`, `opt.colorAt(s)`, `opt.gapAt(s, m)`.
    function buildTube(path, s0, s1, opt, mats = { fill: fillMat, edge: edgeMat, glow: glowMat }, parent = track) {
        const rand = mulberry32(opt.seed || 1);
        // Ring i spans cut[i]..cut[i+1]. Gap and section edges are ring edges, so a
        // drawn gap starts and ends exactly where the rules say it does.
        const cut = ringEdges(s0, s1, opt.cuts || [], RING);
        const rings = cut.length - 1;
        const ringMid = (i) => (cut[i] + cut[i + 1]) / 2;
        const exactAt = (s) => (opt.cuts || []).some((c) => Math.abs(c - s) < 1e-6);
        const wrapSlot = (m) => ((m + 5 + 12) % 12) - 5;
        const verts = [];   // [ring][j] → { p, n }
        for (let i = 0; i <= rings; i++) {
            const row = [];
            const edge = i === 0 || i === rings || exactAt(cut[i]);
            // Panels past a section's open edge don't exist, so the vertices on that
            // edge stay put (a wobble there would draw the edge somewhere the rules don't).
            const open = slotsFor(opt.kindAt(i < rings ? cut[i] + 0.01 : cut[i] - 0.01));
            for (let j = 0; j < 12; j++) {
                const rds = rand(), rdphi = rand();
                const ds = edge ? 0 : (rds - 0.5) * RING * 0.7;
                const onOpenEdge = open.includes(wrapSlot(j - 6)) !== open.includes(wrapSlot(j - 5));
                const dphi = onOpenEdge ? 0 : (rdphi - 0.5) * SLOT_ANGLE * 0.45;
                const s = cut[i] + ds;
                const f = sampleCourse({ path }, s);
                const phi = -Math.PI + SLOT_ANGLE / 2 + j * SLOT_ANGLE + dphi;
                const w = wallDir(f, phi);
                row.push({ p: V(f.pos).addScaledVector(V(w), TUBE_RADIUS), n: V(w) });
            }
            verts.push(row);
        }
        const present = (i, m) => {
            if (i < 0 || i >= rings) return false;
            const s = ringMid(i);
            const mm = ((m + 5 + 12) % 12) - 5;
            if (!slotsFor(opt.kindAt(s)).includes(mm)) return false;
            return !opt.gapAt?.(s, mm);
        };
        for (let c0 = 0; c0 < rings; c0 += CHUNK_RINGS) {
            const c1 = Math.min(rings, c0 + CHUNK_RINGS);
            const fp = [], fc = [], ep = [], ec = [], gp = [], gc = [];
            const quad = (P, C, a, b, cc, d, col) => {
                P.push(...a, ...b, ...cc, ...a, ...cc, ...d);
                for (let k = 0; k < 6; k++) C.push(...col);
            };
            const strip = (A, B, w, col) => {
                const dir = B.p.clone().sub(A.p);
                const n = A.n.clone().add(B.n).normalize();
                const side = dir.clone().cross(n).normalize();
                const inset = n.clone().multiplyScalar(-0.03);
                const mk = (P, C, ww) => {
                    const h = side.clone().multiplyScalar(ww / 2);
                    const a = A.p.clone().add(inset).sub(h), b = A.p.clone().add(inset).add(h);
                    const c = B.p.clone().add(inset).add(h), d = B.p.clone().add(inset).sub(h);
                    quad(P, C, a.toArray(), b.toArray(), c.toArray(), d.toArray(), col);
                };
                mk(ep, ec, EDGE_W);
                mk(gp, gc, GLOW_W);
            };
            for (let i = c0; i < c1; i++) {
                const s = ringMid(i);
                const col = opt.colorAt(s);
                const dim = col.map((x) => x * 0.7);
                for (let j = 0; j < 12; j++) {
                    const m = j - 5;            // slot between vertex j and j+1
                    const jn = (j + 1) % 12;
                    if (present(i, m)) {
                        quad(fp, fc, verts[i][j].p.toArray(), verts[i][jn].p.toArray(), verts[i + 1][jn].p.toArray(), verts[i + 1][j].p.toArray(), dim);
                    }
                    // Long edge along vertex j: if a panel either side of it is there.
                    if (present(i, m) || present(i, m - 1)) strip(verts[i][j], verts[i + 1][j], 0, col);
                    // Ring edge across slot m at ring i: the panel ahead or behind.
                    if (present(i, m) || present(i - 1, m)) strip(verts[i][j], verts[i][jn], 0, col);
                }
                // The far end of the last ring.
                if (i === rings - 1) for (let j = 0; j < 12; j++) if (present(i, j - 5)) strip(verts[i + 1][j], verts[i + 1][(j + 1) % 12], 0, col);
            }
            const chunkS0 = cut[c0];
            const mesh = (P, C, mat, order) => {
                if (!P.length) return;
                const g = keep(new THREE.BufferGeometry());
                g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
                g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
                g.computeBoundingSphere();
                const me = new THREE.Mesh(g, mat);
                me.renderOrder = order;
                me.userData.s0 = chunkS0; // where it starts, for hiding what's past a fork
                parent.add(me);
            };
            mesh(fp, fc, mats.fill, 1);
            mesh(ep, ec, mats.edge, 2);
            mesh(gp, gc, mats.glow, 3);
        }
    }

    const colorOf = (s) => {
        const sec = sectionAt(course, s);
        if (sec.color === "rainbow") return hsl(((s - sec.s0) / 60) % 1);
        return COLORS[sec.color] || COLORS.green;
    };
    const kindOf = (s) => sectionAt(course, s).kind;
    const gapOf = (s, m) => course.hazards.some((h) => h.type === "gap" && s >= h.s0 && s <= h.s1 && h.slots.includes(m));

    // The main course, minus each fork's first BRANCH_LENGTH (built below as a branch).
    {
        const cuts = [...course.hazards.filter((h) => h.type === "gap").flatMap((h) => [h.s0, h.s1]), ...course.sections.map((x) => x.s0)];
        let s = 0, seed = 1;
        for (const f of course.forks) {
            buildTube(course.path, s, f.s, { kindAt: kindOf, colorAt: colorOf, gapAt: gapOf, cuts, seed: seed++ });
            s = f.s + BRANCH_LENGTH;
        }
        buildTube(course.path, s, course.length, { kindAt: kindOf, colorAt: colorOf, gapAt: gapOf, cuts, seed: seed++ });
    }

    // Branches: per fork, one per answer. The correct one is the course.
    const forkViews = course.forks.map((f) => {
        const group = new THREE.Group();
        scene.add(group);
        const branches = [];
        for (let k = 0; k < f.n; k++) {
            const path = k === f.correct
                ? { points: course.path.points, tangents: course.path.tangents, banks: course.path.banks }
                : branchPath(course, f, k);
            const sA = k === f.correct ? f.s : 0;
            const sB = sA + BRANCH_LENGTH;
            const mats = {
                fill: keep(new THREE.MeshBasicMaterial({ color: BRANCH_GREEN, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, vertexColors: true })),
                edge: keep(new THREE.MeshBasicMaterial({ color: BRANCH_GREEN, side: THREE.DoubleSide, vertexColors: true })),
                glow: keep(new THREE.MeshBasicMaterial({ color: BRANCH_GREEN, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, vertexColors: true })),
            };
            // Every branch looks the same (a full tube of the same length with
            // an open end), so the shape never gives the answer away. A wrong
            // one just ends: the rider rides off it into the void.
            buildTube(path, sA, sB, { kindAt: () => "tube", colorAt: () => COLORS.white, seed: 100 + f.index * 10 + k }, mats, group);
            // The label at the branch mouth, toward the tube's middle.
            // Out to the branch's side, as in the footage (left and right of the junction).
            const mouth = sampleCourse({ path }, sA + 26);
            const at = V(mouth.pos).addScaledVector(V(wallDir(mouth, f.centers[k])), TUBE_RADIUS * 0.9);
            const text = (questions[f.index]?.answers || [])[k] || "";
            const texN = tex(labelCanvas(text, false)), texP = tex(labelCanvas(text, true));
            const lm = keep(new THREE.SpriteMaterial({ map: texN, transparent: true, depthTest: false, depthWrite: false }));
            const label = new THREE.Sprite(lm);
            label.scale.set(34, 4.25, 1);
            label.position.copy(at);
            label.renderOrder = 20;
            group.add(label);
            branches.push({ mats, label, texN, texP, picked: null });
        }
        // The junction: a dark orb with a glowing ring and a red crescent.
        const j = sampleCourse(course, f.s);
        const orb = new THREE.Mesh(keep(new THREE.SphereGeometry(0.9, 24, 16)), keep(new THREE.MeshBasicMaterial({ color: 0x0b1a6e })));
        orb.position.copy(V(j.pos));
        group.add(orb);
        const ring = new THREE.Mesh(keep(new THREE.TorusGeometry(1.6, 0.07, 6, 48)), keep(new THREE.MeshBasicMaterial({ color: 0xd8ff6a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })));
        ring.position.copy(orb.position);
        ring.lookAt(orb.position.clone().add(V(j.tangent)));
        group.add(ring);
        const cres = new THREE.Mesh(keep(new THREE.TorusGeometry(0.9, 0.24, 8, 24, Math.PI * 0.8)), keep(new THREE.MeshBasicMaterial({ color: 0xff2a1a })));
        cres.position.copy(orb.position);
        cres.quaternion.copy(ring.quaternion);
        cres.rotateZ(Math.PI * 0.55);
        group.add(cres);
        return { fork: f, group, branches, ring, orb, cres };
    });

    // Boost pads: yellow chevron panels laid on their slot.
    const chevTex = tex(chevronCanvas());
    chevTex.wrapS = chevTex.wrapT = THREE.RepeatWrapping;
    const boostMat = keep(new THREE.MeshBasicMaterial({ map: chevTex, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false }));
    for (const h of course.hazards.filter((x) => x.type === "boost")) {
        const P = [], UV = [];
        {
            for (const m of h.slots) {
                const n = 6;
                for (let i = 0; i < n; i++) {
                    const sa = h.s0 + ((h.s1 - h.s0) * i) / n, sb = h.s0 + ((h.s1 - h.s0) * (i + 1)) / n;
                    const pt = (s, phi) => {
                        const f = sampleCourse(course, s);
                        return V(f.pos).addScaledVector(V(wallDir(f, phi)), TUBE_RADIUS - 0.05).toArray();
                    };
                    const pl = m * SLOT_ANGLE - SLOT_ANGLE * 0.42, pr = m * SLOT_ANGLE + SLOT_ANGLE * 0.42;
                    const a = pt(sa, pl), b = pt(sa, pr), c = pt(sb, pr), d = pt(sb, pl);
                    const va = -(sa - h.s0) / 5, vb = -(sb - h.s0) / 5;
                    P.push(...a, ...b, ...c, ...a, ...c, ...d);
                    UV.push(0, va, 1, va, 1, vb, 0, va, 1, vb, 0, vb);
                }
            }
        }
        if (P.length) {
            const g = keep(new THREE.BufferGeometry());
            g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
            g.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2));
            g.computeBoundingSphere();
            const me = new THREE.Mesh(g, boostMat);
            me.renderOrder = 4;
            me.userData.s0 = h.s0;
            track.add(me);
        }
    }

    // ── The rider ──
    const rider = new THREE.Group();
    scene.add(rider);
    const riderMat = keep(new THREE.MeshBasicMaterial({ map: tex(silhouetteCanvas(null)), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    const riderH = 2.3;
    const body = new THREE.Mesh(keep(new THREE.PlaneGeometry(1, 1)), riderMat);
    body.renderOrder = 10;
    rider.add(body);
    const setBodyAspect = (c) => { const a = c.width / c.height; body.scale.set(riderH * a, riderH, 1); body.position.y = riderH / 2 + 0.12; };
    setBodyAspect(riderMat.map.image);
    loadImage(spriteUrl).then((img) => {
        if (!img || disposed) return;
        const c = silhouetteCanvas(img);
        riderMat.map.dispose();
        riderMat.map = tex(c);
        riderMat.needsUpdate = true;
        setBodyAspect(c);
    });
    const board = new THREE.Mesh(keep(new THREE.BoxGeometry(0.62, 0.1, 1.7)), keep(new THREE.MeshBasicMaterial({ color: 0xf4fbff })));
    board.position.y = 0.06;
    rider.add(board);
    const boardGlow = new THREE.Mesh(keep(new THREE.BoxGeometry(0.95, 0.12, 2.1)), keep(new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })));
    boardGlow.position.y = 0.05;
    rider.add(boardGlow);

    // Sparkles off the board.
    const SPARKS = 140;
    const sparkPos = new Float32Array(SPARKS * 3);
    const sparkVel = new Float32Array(SPARKS * 3);
    const sparkLife = new Float32Array(SPARKS);
    const sparkGeo = keep(new THREE.BufferGeometry());
    sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
    const sparkMat = keep(new THREE.PointsMaterial({ map: tex(dotCanvas()), color: 0xffffff, size: 0.38, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    const sparks = new THREE.Points(sparkGeo, sparkMat);
    sparks.frustumCulled = false;
    scene.add(sparks);
    let sparkNext = 0, sparkAcc = 0;
    const sparkRand = mulberry32(3);
    for (let i = 0; i < SPARKS; i++) sparkPos[i * 3 + 1] = -1e5;

    // ── Frame state ──
    let disposed = false;
    const camPos = new THREE.Vector3(), camUp = new THREE.Vector3(0, 1, 0), camLook = new THREE.Vector3();
    let camInit = false, zoneMix = 0, t = 0, fov = 68, lastHideFrom = null;
    const branchCache = new Map();
    const pathFor = (state) => {
        if (!state.branch) return course;
        const key = `${state.branch.fork}:${state.branch.k}`;
        if (!branchCache.has(key)) branchCache.set(key, { path: branchPath(course, course.forks[state.branch.fork], state.branch.k) });
        return branchCache.get(key);
    };

    // state: { s, theta, h, steer, speed (0…1.5), fall (0…1), branch: {fork,k}|null,
    //          pick: {fork,k}|null, zone (bool), still (bool) }
    function update(state, dt) {
        if (disposed) return;
        t += dt;
        const src = pathFor(state);
        const f = sampleCourse(src, state.branch ? state.s : state.s);
        const T = V(f.tangent), W = V(wallDir(f, state.theta)), up = W.clone().negate();
        const center = V(f.pos);
        const ground = center.clone().addScaledVector(W, TUBE_RADIUS - 0.12);
        const riderPos = ground.clone().addScaledVector(up, state.h || 0);
        if (state.fall > 0) {
            // Thrown off: away from the track, tumbling.
            riderPos.addScaledVector(W, state.fall * state.fall * 26).addScaledVector(T, state.fall * 6);
        }
        rider.position.copy(riderPos);
        const fwd = T.clone().addScaledVector(up, -T.dot(up)).normalize();
        const Z = fwd.clone().negate();
        const X = up.clone().cross(Z).normalize();
        rider.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, up, Z));
        rider.rotateZ(-(state.steer || 0) * 0.22 + (state.fall > 0 ? state.fall * 5 : 0));
        rider.visible = state.fall < 0.95;

        // Camera: behind and above, its "up" toward the tube's middle.
        const wantPos = ground.clone().addScaledVector(up, 2.7).addScaledVector(fwd, -7.6);
        const wantLook = ground.clone().addScaledVector(up, 1.1).addScaledVector(fwd, 9);
        const k = camInit ? 1 - Math.exp(-dt * 9) : 1;
        if (state.fall > 0) {
            camLook.lerp(riderPos, 1 - Math.exp(-dt * 3));
        } else {
            camPos.lerp(wantPos, k);
            camLook.lerp(wantLook, k);
            camUp.lerp(up, camInit ? 1 - Math.exp(-dt * 6) : 1).normalize();
        }
        camInit = true;
        camera.position.copy(camPos);
        camera.up.copy(camUp);
        camera.lookAt(camLook);
        const wantFov = 66 + Math.max(0, (state.speed || 0) - 1) * 26 + (state.finishing ? 18 : 0);
        fov += (wantFov - fov) * (1 - Math.exp(-dt * 4));
        if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }

        // Sky: space ↔ the question zone's blue grid.
        zoneMix += ((state.zone ? 1 : 0) - zoneMix) * (1 - Math.exp(-dt * 3));
        scene.background.copy(SPACE).lerp(ZONE, zoneMix);
        gridBd.material.opacity = zoneMix;
        nebula.material.opacity = 1 - zoneMix * 0.85;
        nebula.rotation.z = t * 0.03;
        sqMat.opacity = zoneMix;
        const v = (state.still ? 0 : 1) * (8 + (state.speed || 0) * 70);
        for (let i = 0; i < SQUARES; i++) {
            const q = sqSeed[i];
            q.z += dt * v * 0.8;
            if (q.z > -8) q.z -= 500;
            sqDummy.position.set(q.x, q.y, q.z);
            sqDummy.rotation.set(0, 0, t * q.spin);
            sqDummy.scale.setScalar(q.s);
            sqDummy.updateMatrix();
            squares.setMatrixAt(i, sqDummy.matrix);
        }
        squares.instanceMatrix.needsUpdate = true;

        // Streaks
        streakMat.opacity = 0.2 + Math.min(1, (state.speed || 0)) * 0.4;
        for (let i = 0; i < STREAKS; i++) {
            const q = streakSeed[i];
            q.z += dt * v * 3;
            if (q.z > 0) q.z -= 500;
            const x = Math.cos(q.a) * q.r, y = Math.sin(q.a) * q.r;
            streakPos.set([x, y, q.z, x, y, q.z - q.len * (0.5 + (state.speed || 0))], i * 6);
        }
        streakGeo.attributes.position.needsUpdate = true;

        // Sparkles
        sparkAcc += dt * (state.still || state.fall > 0 || state.h > 0.3 ? 0 : 60 + (state.speed || 0) * 80);
        while (sparkAcc >= 1) {
            sparkAcc -= 1;
            const i = sparkNext++ % SPARKS;
            const p = ground.clone().addScaledVector(X, (sparkRand() - 0.5) * 0.7).addScaledVector(fwd, -0.8);
            sparkPos.set(p.toArray(), i * 3);
            const vel = fwd.clone().multiplyScalar(-4 - sparkRand() * 6).addScaledVector(up, 1 + sparkRand() * 3).addScaledVector(X, (sparkRand() - 0.5) * 4);
            sparkVel.set(vel.toArray(), i * 3);
            sparkLife[i] = 0.55;
        }
        for (let i = 0; i < SPARKS; i++) {
            if (sparkLife[i] <= 0) continue;
            sparkLife[i] -= dt;
            if (sparkLife[i] <= 0) { sparkPos[i * 3 + 1] = -1e5; continue; }
            for (let a = 0; a < 3; a++) sparkPos[i * 3 + a] += sparkVel[i * 3 + a] * dt;
        }
        sparkGeo.attributes.position.needsUpdate = true;

        // Nothing past the next junction shows until the rider is through it:
        // otherwise the right branch is the one that keeps going.
        const hideFrom = state.branch
            ? course.forks[state.branch.fork].s
            : (course.forks.find((f) => f.s > state.s)?.s ?? Infinity);
        if (hideFrom !== lastHideFrom) {
            lastHideFrom = hideFrom;
            for (const m of track.children) m.visible = !(m.userData.s0 >= hideFrom - 0.5);
        }

        // Branches: the one lined up turns orange; labels fade after the junction.
        for (const fv of forkViews) {
            const f = fv.fork;
            const near = state.s > f.zoneS0 - 200 && state.s < f.s + BRANCH_LENGTH + 40;
            fv.group.visible = f.s <= hideFrom && (near || !!state.branch && state.branch.fork === f.index);
            if (!fv.group.visible) continue;
            const pickK = state.pick && state.pick.fork === f.index ? state.pick.k : -1;
            const past = state.branch ? state.branch.fork === f.index : state.s > f.s + 4;
            fv.branches.forEach((b, k) => {
                const on = k === pickK;
                if (b.picked !== on) {
                    b.picked = on;
                    for (const m of [b.mats.fill, b.mats.edge, b.mats.glow]) m.color.setHex(on ? BRANCH_PICK : BRANCH_GREEN);
                    b.label.material.map = on ? b.texP : b.texN;
                    b.label.material.needsUpdate = true;
                }
                b.label.visible = !past;
            });
            fv.ring.rotation.z = t * 1.5;
            // The junction shrinks away as the rider reaches it, so it never fills the view.
            const dj = f.s - state.s;
            const js = state.branch || dj < 0 ? 0 : Math.min(1, Math.max(0, (dj - 4) / 26));
            for (const o of [fv.orb, fv.cres, fv.ring]) { o.visible = js > 0.01; o.scale.setScalar(Math.max(0.01, js)); }
        }
        chevTex.offset.y = (chevTex.offset.y + dt * 2.2) % 1;

        renderer.render(scene, camera);
    }

    function resize() {
        const w = container.clientWidth || window.innerWidth, h = container.clientHeight || window.innerHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
    }
    resize();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    ro?.observe(container);
    window.addEventListener("resize", resize);

    function dispose() {
        if (disposed) return;
        disposed = true;
        ro?.disconnect();
        window.removeEventListener("resize", resize);
        for (const d of disposables) { try { d.dispose(); } catch {} }
        try { riderMat.map?.dispose(); } catch {}
        renderer.dispose();
        try { renderer.forceContextLoss(); } catch {}
        cv.remove();
    }

    // A copy of the current frame as a 2D canvas. Rendered and copied in the
    // same task, so the drawing buffer is intact without preserveDrawingBuffer.
    function snapshot() {
        if (disposed || !cv.width || !cv.height) return null;
        renderer.render(scene, camera);
        const copy = document.createElement("canvas");
        copy.width = cv.width;
        copy.height = cv.height;
        copy.getContext("2d").drawImage(cv, 0, 0);
        return copy;
    }

    return { update, resize, dispose, snapshot, canvas: cv, wrapAngle, hazardAt };
}
