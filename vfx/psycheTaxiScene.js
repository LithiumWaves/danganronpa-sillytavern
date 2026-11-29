// Psyche Taxi's 3D scene, on the vendored Three.js. vfx/psycheTaxi.js drives
// it each frame with the run's state; vfx/psycheTaxiCore.js has the road.
//
// The look follows V3 footage, drawn from scratch here (no game assets):
// - a chase camera low behind a yellow convertible on a two-lane road;
// - question 1: a neon wireframe city at night (cyan grid towers, pink
//   glass blocks, street lamps, a moon); question 2: a desert at noon
//   (a magenta-to-blue sky, a white sun, orange sand, mesas, dead trees,
//   billboards); question 3: a synthwave sunset (a pink sky, mint clouds,
//   palm trees, green and yellow road edges); a 4th: the city, teal;
// - the answer zone: night, a big orange sun, magenta slabs and light
//   streaks, the passengers standing across the road;
// - translucent iridescent letter cubes, translucent purple traffic, green
//   NEXT QUESTION gantry signs.
//
// Everything is unlit (MeshBasicMaterial); glows are additive copies.

import { loadThree } from "./threeLoader.js";
import { roadPos, roadAt, ROAD_HALF, mulberry32 } from "./psycheTaxiCore.js";

const CHUNK = 160;          // road units per mesh chunk
const AHEAD = 1100, BEHIND = 60;
const SEG = 4;              // ribbon segment length

// ── Palettes ───────────────────────────────────────────────────────────

export const BIOMES = {
    city: {
        sky: [[0, "#060a1e"], [0.45, "#0d1640"], [0.62, "#2a2a7a"], [0.7, "#0a1030"]],
        fog: 0x0e1848, fogNear: 260, fogFar: 1000, ground: "#0a1a6a", ground2: "#1f5cff", groundStripe: 34,
        road: 0x1a1640, edge: 0x3fe8ff, edge2: 0x3fe8ff, dash: 0x2a8cff, shoulder: 0x0b2fb0,
    },
    desert: {
        sky: [[0, "#c21cf0"], [0.3, "#8a4cf6"], [0.55, "#3f9cff"], [0.66, "#bfe6ff"]],
        fog: 0xf3c27a, fogNear: 300, fogFar: 1100, ground: "#f2a21c", ground2: "#e5780e", groundStripe: 22,
        road: 0x2b2b33, edge: 0xf2f2f2, edge2: 0xf2f2f2, dash: 0xffd23a, shoulder: 0xd86a10,
    },
    sunset: {
        sky: [[0, "#ff2f6e"], [0.35, "#ff5a86"], [0.58, "#ffa0b0"], [0.66, "#ffd0c8"]],
        fog: 0xff6f9c, fogNear: 280, fogFar: 1000, ground: "#ff3f8e", ground2: "#e0207a", groundStripe: 26,
        road: 0x2a0f3a, edge: 0x4dff7a, edge2: 0xffd23a, dash: 0xffd23a, shoulder: 0xff3f8e,
    },
    answer: {
        sky: [[0, "#141530"], [0.4, "#2a1a46"], [0.58, "#5a1f4a"], [0.66, "#ff6a3a"]],
        fog: 0x3a1238, fogNear: 220, fogFar: 900, ground: "#0a0410", ground2: "#ff22d6", groundStripe: 18,
        road: 0x1a0a2a, edge: 0xff3ae0, edge2: 0xff3ae0, dash: 0xff9af0, shoulder: 0xff22d6,
    },
    cityTeal: {
        sky: [[0, "#04141c"], [0.45, "#0a2a3a"], [0.62, "#1a6a7a"], [0.7, "#06202a"]],
        fog: 0x0a3038, fogNear: 260, fogFar: 1000, ground: "#06303a", ground2: "#1fd0ff", groundStripe: 34,
        road: 0x10202a, edge: 0x6affe0, edge2: 0x6affe0, dash: 0x2affc0, shoulder: 0x0b6a80,
    },
};
export const QUESTION_BIOMES = ["city", "desert", "sunset", "cityTeal"];

// ── Canvas textures ────────────────────────────────────────────────────

function canvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
}

// The sky with its far scenery, horizon at 66% down.
function skyCanvas(name) {
    const B = BIOMES[name];
    const W = 1024, H = 512, HZ = H * 0.66;
    const c = canvas(W, H), g = c.getContext("2d");
    const grd = g.createLinearGradient(0, 0, 0, H);
    for (const [t, col] of B.sky) grd.addColorStop(t, col);
    grd.addColorStop(1, B.sky[B.sky.length - 1][1]);
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    const rand = mulberry32(name.length * 31 + 7);
    const glow = (x, y, r, inner, outer) => {
        const gg = g.createRadialGradient(x, y, 0, x, y, r);
        gg.addColorStop(0, inner); gg.addColorStop(0.35, inner); gg.addColorStop(1, outer);
        g.fillStyle = gg;
        g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    if (name === "city" || name === "cityTeal") {
        glow(W * 0.5, H * 0.16, 70, "rgba(255,255,255,0.95)", "rgba(160,200,255,0)");
        g.fillStyle = "#f4f6ff";
        g.beginPath(); g.arc(W * 0.5, H * 0.16, 20, 0, Math.PI * 2); g.fill();
        // A magenta haze low on the left, as in the footage.
        glow(W * 0.12, HZ - 30, 220, "rgba(200,40,180,0.35)", "rgba(200,40,180,0)");
        // A far skyline of lit grids.
        for (let x = 0; x < W; x += 14 + rand() * 20) {
            const h = 30 + rand() * 120, w = 12 + rand() * 26;
            g.fillStyle = name === "city" ? "rgba(40,120,255,0.35)" : "rgba(40,220,220,0.35)";
            g.fillRect(x, HZ - h, w, h);
            g.fillStyle = "rgba(200,240,255,0.5)";
            for (let y = HZ - h + 4; y < HZ - 4; y += 7) for (let xx = x + 3; xx < x + w - 3; xx += 6) if (rand() < 0.5) g.fillRect(xx, y, 2, 2);
        }
    } else if (name === "desert") {
        glow(W * 0.5, H * 0.18, 140, "rgba(255,255,255,1)", "rgba(255,255,255,0)");
        // Low mountains on the horizon.
        g.fillStyle = "#c8742a";
        g.beginPath(); g.moveTo(0, HZ);
        for (let x = 0; x <= W; x += 16) g.lineTo(x, HZ - 10 - Math.abs(Math.sin(x / 90 + 1)) * 22 - rand() * 4);
        g.lineTo(W, HZ); g.closePath(); g.fill();
    } else if (name === "sunset") {
        glow(W * 0.5, HZ - 40, 260, "rgba(255,240,200,0.65)", "rgba(255,160,160,0)");
        // Mint clouds.
        for (let i = 0; i < 22; i++) {
            const x = rand() * W, y = HZ - 60 - rand() * 120, r = 26 + rand() * 46;
            g.fillStyle = `rgba(150,240,190,${0.55 + rand() * 0.3})`;
            g.beginPath(); g.ellipse(x, y, r * 1.6, r * 0.7, 0, 0, Math.PI * 2); g.fill();
        }
        // A pale skyline.
        for (let x = 0; x < W; x += 6 + rand() * 12) {
            const h = 6 + rand() * 40;
            g.fillStyle = "rgba(190,110,220,0.75)";
            g.fillRect(x, HZ - h, 4 + rand() * 9, h);
        }
    } else if (name === "answer") {
        glow(W * 0.5, HZ - 70, 200, "rgba(255,140,60,0.9)", "rgba(255,80,40,0)");
        g.fillStyle = "#ff7a2c";
        g.beginPath(); g.arc(W * 0.5, HZ - 70, 64, 0, Math.PI * 2); g.fill();
        // Hazy lamps in the night.
        for (let i = 0; i < 9; i++) glow(rand() * W, H * (0.12 + rand() * 0.25), 30, "rgba(255,200,120,0.45)", "rgba(255,200,120,0)");
        // A skyline against the sun.
        for (let x = 0; x < W; x += 10 + rand() * 14) {
            const h = 8 + rand() * 50;
            g.fillStyle = "rgba(60,20,70,0.95)";
            g.fillRect(x, HZ - h, 6 + rand() * 10, h);
        }
    }
    return c;
}

function groundCanvas(name) {
    const B = BIOMES[name];
    const c = canvas(256, 256), g = c.getContext("2d");
    g.fillStyle = B.ground;
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = B.ground2;
    if (name === "answer") {
        // Magenta slabs on black.
        for (let y = 0; y < 256; y += 64) g.fillRect(0, y + 10, 256, 26);
    } else if (name === "city" || name === "cityTeal") {
        for (let y = 0; y < 256; y += 64) { g.fillRect(0, y, 256, 30); g.fillStyle = "#000"; g.fillRect(0, y + 30, 256, 6); g.fillStyle = B.ground2; }
    } else {
        for (let y = 0; y < 256; y += 64) g.fillRect(0, y + 20, 256, 18);
    }
    return c;
}

// The tall city towers: a lit grid of windows.
function windowsCanvas(pink) {
    const c = canvas(64, 128), g = c.getContext("2d");
    g.fillStyle = pink ? "rgba(255,60,200,0.25)" : "rgba(20,80,200,0.25)";
    g.fillRect(0, 0, 64, 128);
    const rand = mulberry32(pink ? 3 : 9);
    for (let y = 2; y < 128; y += 8) for (let x = 2; x < 64; x += 8) {
        if (rand() < 0.55) { g.fillStyle = pink ? "rgba(255,200,240,0.95)" : "rgba(200,240,255,0.95)"; g.fillRect(x, y, 5, 5); }
    }
    g.strokeStyle = pink ? "#ff7ae0" : "#6ad8ff";
    g.lineWidth = 2;
    g.strokeRect(1, 1, 62, 126);
    return c;
}

function billboardCanvas(seed) {
    const c = canvas(256, 128), g = c.getContext("2d");
    const rand = mulberry32(seed);
    const grd = g.createLinearGradient(0, 0, 256, 128);
    grd.addColorStop(0, "#4a1a6a"); grd.addColorStop(0.5, `hsl(${300 + rand() * 40},80%,55%)`); grd.addColorStop(1, "#1a0a3a");
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 128);
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 14; i++) {
        g.strokeStyle = `rgba(255,${150 + rand() * 100 | 0},255,0.35)`;
        g.lineWidth = 2 + rand() * 6;
        g.beginPath(); g.moveTo(rand() * 256, rand() * 128); g.lineTo(rand() * 256, rand() * 128); g.stroke();
    }
    g.globalCompositeOperation = "source-over";
    g.strokeStyle = "#111"; g.lineWidth = 8; g.strokeRect(0, 0, 256, 128);
    return c;
}

// A green highway sign, white capitals.
function signCanvas(text, w = 256) {
    const c = canvas(w, 96), g = c.getContext("2d");
    g.fillStyle = "#1e6a3a";
    g.fillRect(0, 0, w, 96);
    g.strokeStyle = "#e8f4ea"; g.lineWidth = 4;
    g.strokeRect(6, 6, w - 12, 84);
    g.fillStyle = "#f4fff4";
    g.font = `600 ${text.length > 3 ? 44 : 60}px "Times New Roman", Georgia, serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, w / 2, 52);
    return c;
}

// The passenger when there's no sprite: an original figure drawn here,
// a glowing pink silhouette with a sign held up.
function figureCanvas(img) {
    const H = 512;
    const w = img ? Math.max(96, Math.round((img.naturalWidth / img.naturalHeight) * H)) : 220;
    const c = canvas(w + 40, H + 40), g = c.getContext("2d");
    if (img) {
        g.shadowColor = "rgba(255,120,220,0.9)";
        g.shadowBlur = 18;
        g.drawImage(img, 20, 20, w, H);
        g.shadowBlur = 0;
        g.drawImage(img, 20, 20, w, H);
        return c;
    }
    const cx = 20 + w / 2;
    g.shadowColor = "rgba(255,120,220,0.95)";
    g.shadowBlur = 20;
    g.fillStyle = "#ffd6f2";
    g.beginPath(); g.arc(cx, 90, 40, 0, Math.PI * 2); g.fill();
    g.beginPath();
    g.moveTo(cx - 44, 140); g.lineTo(cx + 44, 140); g.lineTo(cx + 62, 330); g.lineTo(cx + 30, 330);
    g.lineTo(cx + 26, 510); g.lineTo(cx + 6, 510); g.lineTo(cx, 360); g.lineTo(cx - 6, 510); g.lineTo(cx - 26, 510);
    g.lineTo(cx - 30, 330); g.lineTo(cx - 62, 330); g.closePath(); g.fill();
    // One arm up.
    g.beginPath(); g.moveTo(cx + 36, 150); g.lineTo(cx + 80, 40); g.lineTo(cx + 96, 48); g.lineTo(cx + 52, 170); g.closePath(); g.fill();
    return c;
}

function sparkCanvas() {
    const c = canvas(64, 64), g = c.getContext("2d");
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.25, "rgba(255,255,255,0.8)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = "#fff";
    g.fillRect(30, 0, 4, 64); g.fillRect(0, 30, 64, 4);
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

export async function createPsycheTaxiScene({ container, road, passengerUrls = [], coarse = false }) {
    const { THREE } = await loadThree();
    const disposables = [];
    const keep = (x) => { disposables.push(x); return x; };
    const tex = (c) => {
        const t = keep(new THREE.CanvasTexture(c));
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
    };
    const basic = (o) => keep(new THREE.MeshBasicMaterial(o));

    const cv = document.createElement("canvas");
    cv.className = "pt-canvas";
    container.appendChild(cv);
    const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: false, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x000000, 200, 1000);
    const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 3000);
    scene.add(camera);

    // ── Sky (on the camera, drawn first) and ground ──
    const skyTex = {}, groundTex = {};
    for (const name of Object.keys(BIOMES)) {
        skyTex[name] = tex(skyCanvas(name));
        const gt = tex(groundCanvas(name));
        gt.wrapS = gt.wrapT = THREE.RepeatWrapping;
        groundTex[name] = gt;
    }
    const skyMat = basic({ map: skyTex.city, depthTest: false, depthWrite: false, fog: false });
    const sky = new THREE.Mesh(keep(new THREE.PlaneGeometry(4200, 2100)), skyMat);
    sky.position.set(0, 300, -1600);
    sky.renderOrder = -10;
    camera.add(sky);

    const groundMat = basic({ map: groundTex.city, depthWrite: false });
    const ground = new THREE.Mesh(keep(new THREE.PlaneGeometry(3200, 3200)), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.renderOrder = -5;
    scene.add(ground);

    // ── Road materials, shared and recoloured per scene ──
    const roadMat = basic({ color: 0x1a1640, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const shoulderMat = basic({ color: 0x0b2fb0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const edgeMatL = basic({ color: 0x3fe8ff, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const edgeMatR = basic({ color: 0x3fe8ff, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const dashMat = basic({ color: 0x2a8cff, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const glowMat = basic({ color: 0x3fe8ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });

    // A ribbon along the road between lateral offsets a..b (in x units).
    function ribbon(s0, s1, a, b, up = 0.02, dash = null) {
        const pos = [], idx = [];
        let n = 0;
        for (let s = s0; s <= s1 + 1e-6; s += SEG) {
            if (dash && Math.floor(s / dash[0]) % 2 === 1) continue;
            const s2 = Math.min(s1, s + (dash ? dash[1] : SEG));
            const p0 = roadPos(road, s, a, up), p1 = roadPos(road, s, b, up);
            const q0 = roadPos(road, s2, a, up), q1 = roadPos(road, s2, b, up);
            pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, q0.x, q0.y, q0.z, q1.x, q1.y, q1.z);
            idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
            n += 4;
        }
        const geo = keep(new THREE.BufferGeometry());
        geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx);
        return geo;
    }

    // ── Props ──
    const windowTex = tex(windowsCanvas(false)), windowPinkTex = tex(windowsCanvas(true));
    const billTex = [tex(billboardCanvas(1)), tex(billboardCanvas(2)), tex(billboardCanvas(3))];
    const sparkTex = tex(sparkCanvas());
    const boxGeo = keep(new THREE.BoxGeometry(1, 1, 1));
    const boxEdges = keep(new THREE.EdgesGeometry(boxGeo));
    const planeGeo = keep(new THREE.PlaneGeometry(1, 1));
    const cylGeo = keep(new THREE.CylinderGeometry(0.5, 0.5, 1, 8));
    const coneGeo = keep(new THREE.ConeGeometry(0.5, 1, 6));
    const M = {
        tower: basic({ map: windowTex, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
        towerPink: basic({ map: windowPinkTex, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }),
        towerTeal: basic({ map: windowTex, color: 0x9affe8, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
        lineCyan: keep(new THREE.LineBasicMaterial({ color: 0x8ff0ff })),
        linePink: keep(new THREE.LineBasicMaterial({ color: 0xff8ae8 })),
        pole: basic({ color: 0x0a0a14 }),
        lampCyan: basic({ color: 0x9ff4ff }),
        lampOrange: basic({ color: 0xffc070 }),
        mesa: basic({ color: 0xb8561c }),
        mesaDark: basic({ color: 0x7a3010 }),
        tree: basic({ color: 0x3a2214 }),
        rock: basic({ color: 0x5a2a10 }),
        billFrame: basic({ color: 0x111118 }),
        bill: billTex.map((t) => basic({ map: t })),
        palm: basic({ color: 0x1a0a1e, side: THREE.DoubleSide }),
        slab: basic({ color: 0xff22d6 }),
        slabDark: basic({ color: 0x2a0a30 }),
        streak: basic({ color: 0xffb8f4, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }),
        signPost: basic({ color: 0x2a3a2a }),
    };

    function addBox(group, mat, x, y, z, sx, sy, sz, h = 0) {
        const m = new THREE.Mesh(boxGeo, mat);
        m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.y = -h;
        group.add(m);
        return m;
    }
    function addEdges(group, mat, x, y, z, sx, sy, sz, h = 0) {
        const l = new THREE.LineSegments(boxEdges, mat);
        l.position.set(x, y, z); l.scale.set(sx, sy, sz); l.rotation.y = -h;
        group.add(l);
    }

    // Roadside scenery for one chunk, per scene. `side` is ±1.
    function buildProps(group, name, s0, s1, seed) {
        const rand = mulberry32(seed);
        const at = (s, xUnits, up = 0) => roadPos(road, s, xUnits, up);
        if (name === "city" || name === "cityTeal") {
            for (let s = s0; s < s1; s += 34 + rand() * 30) {
                for (const side of [-1, 1]) {
                    const off = side * (3.4 + rand() * 4);
                    const p = at(s, off);
                    const w = 10 + rand() * 16, h = 30 + rand() * 90, d = 10 + rand() * 14;
                    const pink = rand() < 0.35;
                    const mat = name === "cityTeal" ? M.towerTeal : pink ? M.towerPink : M.tower;
                    addBox(group, mat, p.x, p.y + h / 2, p.z, w, h, d, p.h);
                    addEdges(group, pink ? M.linePink : M.lineCyan, p.x, p.y + h / 2, p.z, w, h, d, p.h);
                    if (rand() < 0.5) {
                        // A low pink glass block in front.
                        const q = at(s + 6, side * (2.3 + rand() * 0.6));
                        const bw = 6 + rand() * 6, bh = 4 + rand() * 8;
                        addBox(group, M.towerPink, q.x, q.y + bh / 2, q.z, bw, bh, bw, q.h);
                        addEdges(group, M.linePink, q.x, q.y + bh / 2, q.z, bw, bh, bw, q.h);
                    }
                }
            }
            lamps(group, s0, s1, M.lampCyan, 40);
        } else if (name === "desert") {
            for (let s = s0; s < s1; s += 20 + rand() * 40) {
                const side = rand() < 0.5 ? -1 : 1;
                const r = rand();
                if (r < 0.2) {
                    // A mesa, far out.
                    const p = at(s, side * (8 + rand() * 18));
                    const w = 20 + rand() * 30, h = 25 + rand() * 45;
                    addBox(group, M.mesa, p.x, p.y + h / 2, p.z, w, h, w * 0.7, p.h);
                    addBox(group, M.mesaDark, p.x, p.y + h + 2, p.z, w * 0.8, 4, w * 0.6, p.h);
                } else if (r < 0.45) {
                    deadTree(group, at(s, side * (1.5 + rand() * 3)), rand);
                } else if (r < 0.6) {
                    const p = at(s, side * (1.7 + rand() * 1.5));
                    billboard(group, p, side, M.bill[Math.floor(rand() * 3)]);
                } else {
                    const p = at(s, side * (1.4 + rand() * 4));
                    const k = 0.8 + rand() * 2;
                    addBox(group, M.rock, p.x, p.y + k * 0.3, p.z, k * 1.6, k * 0.7, k, p.h + rand());
                }
            }
        } else if (name === "sunset") {
            for (let s = s0; s < s1; s += 26 + rand() * 16) {
                for (const side of [-1, 1]) {
                    if (rand() < 0.15) continue;
                    palm(group, at(s + rand() * 8, side * (1.45 + rand() * 0.6)), rand);
                }
                if (rand() < 0.12) billboard(group, at(s, (rand() < 0.5 ? -1 : 1) * 2.2), 1, M.bill[Math.floor(rand() * 3)]);
            }
        } else if (name === "answer") {
            for (let s = s0; s < s1; s += 18 + rand() * 18) {
                for (const side of [-1, 1]) {
                    const p = at(s, side * (1.3 + rand() * 2.5));
                    const w = 10 + rand() * 20;
                    addBox(group, rand() < 0.75 ? M.slab : M.slabDark, p.x, p.y + 0.3, p.z, w, 0.6, 6 + rand() * 8, p.h);
                    if (rand() < 0.5) {
                        // A light streak, long and low.
                        const q = at(s, side * (1.25 + rand() * 2), 1 + rand() * 6);
                        addBox(group, M.streak, q.x, q.y, q.z, 0.25, 0.25, 30 + rand() * 40, q.h);
                    }
                }
            }
            lamps(group, s0, s1, M.lampOrange, 46);
        }
    }
    function lamps(group, s0, s1, lampMat, every) {
        for (let s = Math.ceil(s0 / every) * every; s < s1; s += every) {
            for (const side of [-1, 1]) {
                const p = roadPos(road, s, side * 1.12);
                addBox(group, M.pole, p.x, p.y + 5, p.z, 0.25, 10, 0.25, p.h);
                const arm = roadPos(road, s, side * 0.95, 10);
                addBox(group, M.pole, (p.x + arm.x) / 2, arm.y, (p.z + arm.z) / 2, 2.6, 0.2, 0.2, p.h);
                addBox(group, lampMat, arm.x, arm.y - 0.2, arm.z, 1.4, 0.15, 0.5, p.h);
            }
        }
    }
    function deadTree(group, p, rand) {
        const h = 3 + rand() * 4;
        addBox(group, M.tree, p.x, p.y + h / 2, p.z, 0.25, h, 0.25, p.h);
        for (let i = 0; i < 4; i++) {
            const a = rand() * Math.PI * 2, l = 1 + rand() * 2;
            const m = addBox(group, M.tree, p.x + Math.cos(a) * l * 0.4, p.y + h * (0.6 + rand() * 0.4), p.z + Math.sin(a) * l * 0.4, 0.12, l, 0.12, 0);
            m.rotation.z = Math.cos(a) * 0.8; m.rotation.x = Math.sin(a) * 0.8;
        }
    }
    function billboard(group, p, side, mat) {
        const w = 9, h = 4.5, up = 4;
        addBox(group, M.billFrame, p.x, p.y + up / 2, p.z, 0.3, up, 0.3, p.h);
        const b = new THREE.Mesh(planeGeo, mat);
        b.position.set(p.x, p.y + up + h / 2, p.z);
        b.scale.set(w, h, 1);
        b.rotation.y = -p.h + side * 0.5;
        group.add(b);
    }
    function palm(group, p, rand) {
        const h = 9 + rand() * 7, lean = (rand() - 0.5) * 0.3;
        const t = new THREE.Mesh(cylGeo, M.palm);
        t.position.set(p.x, p.y + h / 2, p.z); t.scale.set(0.45, h, 0.45); t.rotation.z = lean;
        group.add(t);
        const top = { x: p.x - Math.sin(lean) * h / 2, y: p.y + h, z: p.z };
        for (let i = 0; i < 7; i++) {
            const a = (i / 7) * Math.PI * 2 + rand();
            const f = new THREE.Mesh(coneGeo, M.palm);
            f.scale.set(0.9, 5.5, 0.15);
            f.position.set(top.x + Math.cos(a) * 2, top.y - 0.6, top.z + Math.sin(a) * 2);
            f.rotation.set(Math.sin(a) * 1.9, 0, -Math.cos(a) * 1.9);
            group.add(f);
        }
    }

    // ── Road chunks ──
    const chunks = new Map();   // index → group
    let biome = "city";
    function buildChunk(i) {
        const s0 = i * CHUNK, s1 = Math.min(road.length - 1, s0 + CHUNK);
        const g = new THREE.Group();
        const add = (geo, mat, order = 0) => { const m = new THREE.Mesh(geo, mat); m.renderOrder = order; g.add(m); };
        add(ribbon(s0, s1, -1.35, 1.35, -0.02), shoulderMat, -4);
        add(ribbon(s0, s1, -1, 1, 0), roadMat, -3);
        add(ribbon(s0, s1, -1.02, -0.94, 0.02), edgeMatL, -2);
        add(ribbon(s0, s1, 0.94, 1.02, 0.02), edgeMatR, -2);
        add(ribbon(s0, s1, -1.1, -0.9, 0.03), glowMat, -1);
        add(ribbon(s0, s1, 0.9, 1.1, 0.03), glowMat, -1);
        add(ribbon(s0, s1, -0.015, 0.015, 0.02, [16, 8]), dashMat, -2);
        if (biome === "sunset") add(ribbon(s0, s1, 1.05, 1.22, 0.01), edgeMatR, -2), add(ribbon(s0, s1, -1.22, -1.05, 0.01), edgeMatR, -2);
        buildProps(g, biome, s0, s1, i * 131 + biome.length * 17);
        scene.add(g);
        chunks.set(i, g);
    }
    function dropChunk(i) {
        const g = chunks.get(i);
        if (!g) return;
        scene.remove(g);
        g.traverse((o) => { if (o.geometry && o.geometry !== boxGeo && o.geometry !== boxEdges && o.geometry !== planeGeo && o.geometry !== cylGeo && o.geometry !== coneGeo) o.geometry.dispose(); });
        chunks.delete(i);
    }
    function syncChunks(s) {
        const a = Math.max(0, Math.floor((s - BEHIND) / CHUNK)), b = Math.floor((s + AHEAD) / CHUNK);
        for (const i of [...chunks.keys()]) if (i < a || i > b) dropChunk(i);
        for (let i = a; i <= b; i++) if (!chunks.has(i)) buildChunk(i);
    }

    function setBiome(name) {
        if (!BIOMES[name]) name = "city";
        biome = name;
        const B = BIOMES[name];
        skyMat.map = skyTex[name]; skyMat.needsUpdate = true;
        groundMat.map = groundTex[name]; groundMat.needsUpdate = true;
        scene.fog.color.setHex(B.fog); scene.fog.near = B.fogNear; scene.fog.far = B.fogFar;
        scene.background = new THREE.Color(B.fog);
        roadMat.color.setHex(B.road); shoulderMat.color.setHex(B.shoulder);
        edgeMatL.color.setHex(B.edge); edgeMatR.color.setHex(B.edge2); dashMat.color.setHex(B.dash);
        glowMat.color.setHex(B.edge); glowMat.opacity = name === "desert" ? 0 : 0.35;
        for (const i of [...chunks.keys()]) dropChunk(i);
    }

    // ── The taxi: an original convertible built from boxes ──
    const carYellow = basic({ color: 0xffd21e });
    const carShade = basic({ color: 0xe0a812 });
    const carDark = basic({ color: 0x1a1a20 });
    const carSeat = basic({ color: 0x2a2a34 });
    const chrome = basic({ color: 0xdfe4ec });
    const tail = basic({ color: 0xff2a2a });
    const tailGlow = basic({ color: 0xff4040, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    function buildCar(mats) {
        const g = new THREE.Group();
        const b = (mat, x, y, z, sx, sy, sz) => addBox(g, mat, x, y, z, sx, sy, sz);
        b(mats.body, 0, 0.62, 0, 2.0, 0.55, 4.4);            // lower body
        b(mats.shade, 0, 0.36, 0, 2.02, 0.12, 4.42);         // a darker sill
        b(mats.body, 0, 0.95, -1.35, 1.9, 0.18, 1.6);        // hood
        b(mats.body, 0, 0.95, 1.55, 1.9, 0.18, 1.2);         // trunk deck
        b(mats.body, -0.93, 1.0, 0.25, 0.14, 0.2, 1.8);      // doors' top rails
        b(mats.body, 0.93, 1.0, 0.25, 0.14, 0.2, 1.8);
        b(mats.dark, 0, 1.25, -0.45, 1.8, 0.42, 0.06);       // windscreen frame
        b(mats.dark, 0, 0.36, 2.22, 2.0, 0.14, 0.04);
        for (const x of [-0.85, 0.85]) for (const z of [-1.4, 1.45]) {
            const w = new THREE.Mesh(cylGeo, mats.dark);
            w.rotation.z = Math.PI / 2; w.scale.set(0.72, 0.36, 0.72); w.position.set(x, 0.36, z);
            g.add(w);
        }
        return g;
    }
    const car = buildCar({ body: carYellow, shade: carShade, dark: carDark });
    addBox(car, carSeat, -0.45, 1.0, 0.45, 0.7, 0.5, 0.7);
    addBox(car, carSeat, 0.45, 1.0, 0.45, 0.7, 0.5, 0.7);
    addBox(car, chrome, 0, 0.5, 2.24, 2.04, 0.16, 0.08);   // rear bumper
    addBox(car, carDark, 0, 0.72, 2.22, 0.6, 0.22, 0.03);   // the plate's recess
    addBox(car, chrome, 0, 0.72, 2.235, 0.5, 0.16, 0.02);
    for (const x of [-0.72, 0.72]) {
        addBox(car, tail, x, 0.78, 2.21, 0.42, 0.12, 0.04);
        addBox(car, tailGlow, x, 0.78, 2.26, 0.7, 0.3, 0.02);
    }
    // Two people: the driver (white) and, once picked up, the passenger (pink).
    const driverMat = basic({ color: 0xf4f6ff });
    const riderMat = basic({ color: 0xffb0dc });
    const person = (mat, x) => {
        const p = new THREE.Group();
        addBox(p, mat, 0, 1.5, 0, 0.5, 0.55, 0.32);
        const head = new THREE.Mesh(keep(new THREE.SphereGeometry(0.2, 10, 8)), mat);
        head.position.set(0, 1.98, 0);
        p.add(head);
        p.position.set(x, 0, 0.5);
        car.add(p);
        return p;
    };
    person(driverMat, -0.45);
    const riderFig = person(riderMat, 0.45);
    riderFig.visible = false;
    scene.add(car);

    // ── Pools: cubes, traffic, passengers, sparks ──
    const cubeGeo = keep(new THREE.BoxGeometry(1.7, 1.7, 1.7).toNonIndexed());
    {
        const cols = [], pal = [[0.7, 0.95, 1], [1, 0.75, 0.95], [0.8, 1, 0.85], [1, 1, 0.8], [0.75, 0.8, 1], [1, 0.85, 0.7]];
        for (let f = 0; f < 6; f++) for (let v = 0; v < 6; v++) cols.push(...pal[(f + (v > 2 ? 1 : 0)) % 6]);
        cubeGeo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    }
    const cubeMat = basic({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    const cubeEdgeMat = keep(new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending }));
    const cubeEdges = keep(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.75, 1.75, 1.75)));
    const cubeGlowMat = basic({ map: sparkTex, color: 0xbfefff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    const cubeMeshes = new Map();
    function cubeMesh(id) {
        let m = cubeMeshes.get(id);
        if (m) return m;
        m = new THREE.Group();
        m.add(new THREE.Mesh(cubeGeo, cubeMat));
        m.add(new THREE.LineSegments(cubeEdges, cubeEdgeMat));
        const glow = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: sparkTex, color: 0xbfefff, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false })));
        glow.scale.set(3.4, 3.4, 1);
        m.add(glow);
        scene.add(m);
        cubeMeshes.set(id, m);
        return m;
    }

    const trafficMat = basic({ color: 0xb070ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
    const trafficShade = basic({ color: 0x6a30c0, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
    const trafficMeshes = new Map();
    function trafficMesh(id) {
        let m = trafficMeshes.get(id);
        if (m) return m;
        m = buildCar({ body: trafficMat, shade: trafficShade, dark: trafficShade });
        // A trail behind.
        addBox(m, trafficShade, 0, 0.7, 4.8, 1.6, 0.5, 5);
        scene.add(m);
        trafficMeshes.set(id, m);
        return m;
    }

    // Passengers: a sprite per answer (the cast's sprites, or the drawn figure).
    const imgs = await Promise.all(passengerUrls.slice(0, 4).map(loadImage));
    const figTex = [0, 1, 2, 3].map((i) => tex(figureCanvas(imgs[i] || null)));
    const passengers = figTex.map((t) => {
        const c = t.image;
        const sp = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false })));
        const h = 4.2;
        sp.scale.set(h * (c.width / c.height), h, 1);
        sp.center.set(0.5, 0.02);
        sp.visible = false;
        scene.add(sp);
        return sp;
    });
    const zoneRingMat = basic({ map: sparkTex, color: 0xff6ad8, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    const zoneRings = passengers.map(() => {
        const r = new THREE.Mesh(planeGeo, zoneRingMat);
        r.rotation.x = -Math.PI / 2; r.scale.set(5, 5, 1); r.visible = false;
        scene.add(r);
        return r;
    });

    // NEXT QUESTION gantries: two, one behind the other.
    const signWords = ["N", "EXT", "Q", "UESTION"];
    const signTex = signWords.map((w) => tex(signCanvas(w, w.length > 3 ? 384 : w.length > 1 ? 256 : 128)));
    const gantries = [0, 1].map(() => {
        const g = new THREE.Group();
        addBox(g, M.signPost, -8.2, 4.5, 0, 0.5, 9, 0.5);
        addBox(g, M.signPost, 8.2, 4.5, 0, 0.5, 9, 0.5);
        addBox(g, M.signPost, 0, 8.6, 0, 16.8, 0.5, 0.5);
        let x = -6.6;
        signWords.forEach((w, i) => {
            const t = signTex[i], ww = t.image.width / 96 * 1.9;
            const p = new THREE.Mesh(planeGeo, basic({ map: t, side: THREE.DoubleSide }));
            p.scale.set(ww, 1.9, 1);
            p.position.set(x + ww / 2, i % 2 ? 7.0 : 7.6, 0.3);
            x += ww + 0.2;
            g.add(p);
        });
        g.visible = false;
        scene.add(g);
        return g;
    });

    // Sparkle bursts.
    const bursts = [];
    function burst(pos, color = 0xffffff, n = 26) {
        const geo = keep(new THREE.BufferGeometry());
        const p = new Float32Array(n * 3), vel = [];
        for (let i = 0; i < n; i++) {
            p[i * 3] = pos.x; p[i * 3 + 1] = pos.y; p[i * 3 + 2] = pos.z;
            const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, sp = 6 + Math.random() * 10;
            vel.push(Math.cos(a) * Math.sqrt(1 - u * u) * sp, Math.abs(u) * sp + 3, Math.sin(a) * Math.sqrt(1 - u * u) * sp);
        }
        geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
        const mat = keep(new THREE.PointsMaterial({ map: sparkTex, color, size: 0.45, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        const pts = new THREE.Points(geo, mat);
        scene.add(pts);
        bursts.push({ pts, vel, t: 0 });
    }

    // Speed streaks round the camera.
    const streakN = coarse ? 40 : 80;
    const streakGeo = keep(new THREE.BufferGeometry());
    const streakPos = new Float32Array(streakN * 6);
    const streakSeed = [];
    for (let i = 0; i < streakN; i++) {
        const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 10;
        streakSeed.push({ x: Math.cos(a) * r * 1.4, y: -1.5 + Math.random() * 5, z: -Math.random() * 120 });
    }
    streakGeo.setAttribute("position", new THREE.BufferAttribute(streakPos, 3));
    const streakMat = keep(new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    const streaks = new THREE.LineSegments(streakGeo, streakMat);
    streaks.frustumCulled = false;
    camera.add(streaks);

    // ── Per frame ──
    let disposed = false;
    let shakeT = 0, camRoll = 0, fov = 58, squash = 0, time = 0;
    const look = new THREE.Vector3();

    // state: { car: {s,x,v,steer,topSpeed}, cubes, traffic, zone, gateS,
    //          rider, still, answerSet }
    function update(state, dt) {
        if (disposed) return;
        time += dt;
        const c = state.car;
        syncChunks(c.s);

        // The taxi on the road.
        const p = roadPos(road, c.s, c.x, 0);
        const ahead = roadPos(road, c.s + 3, c.x + c.steer * 0.02, 0);
        car.position.set(p.x, p.y + Math.sin(time * 18) * 0.02 * (c.v / 60), p.z);
        car.rotation.set(0, Math.atan2(-(ahead.x - p.x), -(ahead.z - p.z)), 0);
        car.rotation.y -= c.steer * 0.12;
        car.rotation.z = -c.steer * 0.04;
        squash = Math.max(0, squash - dt * 3);
        car.scale.set(1 + squash * 0.08, 1 - squash * 0.12, 1);
        riderFig.visible = !!state.rider;

        // The camera: low behind, rolling into swerves, wider with speed.
        const sp = Math.min(1, c.v / 60);
        const back = roadPos(road, c.s - 7.6, c.x * 0.82, 2.9);
        const tgt = roadPos(road, c.s + 16, c.x * 0.6, 1.5);
        shakeT = Math.max(0, shakeT - dt);
        const sh = shakeT * 0.6;
        camera.position.set(back.x + (Math.random() - 0.5) * sh, back.y + (Math.random() - 0.5) * sh, back.z);
        look.set(tgt.x, tgt.y, tgt.z);
        camera.lookAt(look);
        camRoll += (-c.steer * 0.05 * sp - camRoll) * Math.min(1, dt * 4);
        camera.rotateZ(camRoll);
        const f = 56 + sp * 14;
        if (Math.abs(f - fov) > 0.05) { fov += (f - fov) * Math.min(1, dt * 3); camera.fov = fov; camera.updateProjectionMatrix(); }
        ground.position.set(p.x, p.y - 0.4, p.z);
        groundMat.map.offset.set(p.x / 160, -p.z / 160);
        groundMat.map.repeat.set(20, 20);

        // Cubes.
        const live = new Set();
        for (const cb of state.cubes) {
            if (cb.taken) continue;
            live.add(cb.id);
            const m = cubeMesh(cb.id);
            const q = roadPos(road, cb.s, cb.x, 1.5 + Math.sin(time * 3 + cb.s) * 0.25);
            m.position.set(q.x, q.y, q.z);
            m.rotation.set(time * 0.9 + cb.s, time * 1.3, 0.4);
        }
        for (const [id, m] of cubeMeshes) if (!live.has(id)) {
            const cb = state.cubes.find((x) => x.id === id);
            if (cb && cb.taken && cb.s > c.s - 6) burst(m.position, 0xffffff);
            scene.remove(m);
            cubeMeshes.delete(id);
        }

        // Traffic.
        const liveT = new Set();
        for (const t of state.traffic) {
            liveT.add(t.id);
            const m = trafficMesh(t.id);
            const q = roadPos(road, t.s, t.x, 0);
            const q2 = roadPos(road, t.s + 3, t.x, 0);
            m.position.set(q.x, q.y, q.z);
            m.rotation.y = Math.atan2(-(q2.x - q.x), -(q2.z - q.z));
        }
        for (const [id, m] of trafficMeshes) if (!liveT.has(id)) { scene.remove(m); trafficMeshes.delete(id); }

        // Passengers.
        passengers.forEach((sp2, k) => {
            const z = state.zone;
            const on = !!z && z.standing.includes(k);
            sp2.visible = on;
            zoneRings[k].visible = on;
            if (!on) return;
            const lay = z.layout[k];
            const q = roadPos(road, z.s, lay.x, 0.05);
            sp2.position.set(q.x, q.y, q.z);
            zoneRings[k].position.set(q.x, q.y + 0.06, q.z);
            zoneRings[k].rotation.z = time;
        });

        // Gantries.
        gantries.forEach((g, i) => {
            g.visible = state.gateS != null;
            if (!g.visible) return;
            const s = state.gateS + i * 40;
            const q = roadPos(road, s, 0, 0), q2 = roadPos(road, s + 3, 0, 0);
            g.position.set(q.x, q.y, q.z);
            g.rotation.y = Math.atan2(-(q2.x - q.x), -(q2.z - q.z));
        });

        // Bursts.
        for (let i = bursts.length - 1; i >= 0; i--) {
            const b = bursts[i];
            b.t += dt;
            const a = b.pts.geometry.attributes.position;
            for (let j = 0; j < b.vel.length / 3; j++) {
                a.array[j * 3] += b.vel[j * 3] * dt;
                a.array[j * 3 + 1] += (b.vel[j * 3 + 1] -= 18 * dt) * dt;
                a.array[j * 3 + 2] += b.vel[j * 3 + 2] * dt;
            }
            a.needsUpdate = true;
            b.pts.material.opacity = Math.max(0, 1 - b.t / 0.8);
            if (b.t > 0.8) { scene.remove(b.pts); b.pts.geometry.dispose(); b.pts.material.dispose(); bursts.splice(i, 1); }
        }

        // Streaks: faster and brighter with speed, and always in the answer zone.
        const streakOn = Math.max(0, (sp - 0.7) / 0.3) * (biome === "answer" ? 1 : biome === "desert" ? 0 : 0.35);
        streakMat.opacity = streakOn * 0.55;
        streakMat.color.setHex(biome === "answer" ? 0xffb0f0 : biome === "desert" ? 0xfff4d0 : 0xd0f4ff);
        for (let i = 0; i < streakN; i++) {
            const s = streakSeed[i];
            s.z += c.v * dt * 2.2;
            if (s.z > 4) s.z -= 124;
            const len = 4 + sp * 14;
            streakPos.set([s.x, s.y, s.z, s.x, s.y, s.z - len], i * 6);
        }
        streakGeo.attributes.position.needsUpdate = true;

        renderer.render(scene, camera);
    }

    // Screen position of a point on the road (for the answer labels' tethers).
    const tmp = new THREE.Vector3();
    function project(s, x, up = 0) {
        const q = roadPos(road, s, x, up);
        tmp.set(q.x, q.y, q.z).project(camera);
        return { x: (tmp.x + 1) / 2, y: (1 - tmp.y) / 2, behind: tmp.z > 1 };
    }

    function hitFx() { shakeT = 0.35; squash = 1; }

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
        for (const i of [...chunks.keys()]) dropChunk(i);
        for (const d of disposables) { try { d.dispose(); } catch {} }
        renderer.dispose();
        try { renderer.forceContextLoss(); } catch {}
        cv.remove();
    }

    function snapshot() {
        if (disposed || !cv.width || !cv.height) return null;
        renderer.render(scene, camera);
        const copy = document.createElement("canvas");
        copy.width = cv.width;
        copy.height = cv.height;
        copy.getContext("2d").drawImage(cv, 0, 0);
        return copy;
    }

    setBiome("city");
    return { update, setBiome, project, hitFx, burstAt: (s, x) => burst(roadPos(road, s, x, 1.5)), resize, dispose, snapshot, canvas: cv };
}

export { roadAt };
