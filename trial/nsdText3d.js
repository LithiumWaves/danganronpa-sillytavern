// trial/nsdText3d.js
//
// Nonstop Debate statements as real 3D text inside the courtroom, the way
// Danganronpa V3 shows them: a statement arrives as 1–3 phrases that pile up
// around the speaker, each flying in its own way (letters tightening into
// place, rushing in from the camera, sweeping in from behind the cast, a
// mirrored flip for the weak-point line, vertical columns dropping in). The
// text lives in the scene, so it drifts with the camera; it is drawn on top of
// the room and the cast so it never clips into them.
//
// Each phrase is drawn once into a canvas (the same word sizes / tilts /
// vertical layouts as the 2D statements, vfx/nsdStatementLayout.js), then cut
// into one textured quad per glyph so letters can move on their own and
// shatter on a refute.
//
// The DOM side keeps working unchanged: every weak / agree span gets an
// invisible stand-in <span class="dangan-weak-point"> (or agree) moved over
// the span's projected screen box every frame, so aiming, White Noise
// blocking, absorb and lie scans hit-test exactly as before.

import { layoutStatement, TIER_SCALE } from "../vfx/nsdStatementLayout.js";

const BASE_PX = 96;              // atlas size of a tier-1 word
const MAX_ATLAS = 2048;
let instanceSeq = 0;
const STROKE_EM = 0.14;
const TEXT_HEIGHT_FRAC = 0.072;  // tier-1 line height as a fraction of the screen
const ENTRANCES = ["track", "camera", "behind", "assemble", "wordPop"];
const ENTRANCE_MS = { track: 560, camera: 520, behind: 620, flip: 720, drop: 480, assemble: 900, wordPop: 760 };
const EXITS = ["fly", "scatter", "slide"];

// Where phrases settle, in normalised screen space of the speaker's shot
// (x right, y up, -1..1). Picked in order so a section's phrases don't stack.
// Candidate spots, in normalised screen space of the speaker's shot (x right,
// y up, -1..1). Each phrase takes the one that overlaps the section's
// earlier phrases least (vertical columns favour the sides).
const SLOTS = [[-0.3, 0.5], [0.38, 0.14], [-0.12, -0.34], [0.32, 0.58], [-0.46, 0.04], [0.42, -0.3], [0, 0.62]];
const SIDE_SLOTS = [[0.66, 0.08], [-0.66, 0.1], [0.5, 0.3], [-0.5, 0.3]];

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeOutQuad = (t) => 1 - (1 - t) * (1 - t);
const rand = (a, b) => a + Math.random() * (b - a);

async function ensureFont(family) {
    try {
        await Promise.race([
            document.fonts.load(`800 ${BASE_PX}px ${family}`),
            new Promise((r) => setTimeout(r, 350)),
        ]);
    } catch { /* fall back to whatever the canvas has */ }
}

// Options (Mass Panic Debate split screen; omitted for the Nonstop Debate):
//   camera   the camera this text is seen through (a panel's), for placing,
//            projecting and picking. Default: the courtroom's main camera.
//   layer    render layer for the glyphs, so only that camera draws them.
export function createNsdText3d(court, { camera: viewCamera = null, layer = 0 } = {}) {
    const THREE = court.three;
    const { scene } = court;
    const camera = viewCamera || court.camera;
    const root = new THREE.Group();
    root.name = "nsd-text";
    scene.add(root);

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(layer);
    const live = [];      // phrases on screen (entering, resting or leaving)
    const shards = [];    // glyphs flying apart after a refute
    let lastEntrance = "";
    let placed = [];      // normalised screen boxes of this section's phrases
    let disposed = false;
    const HOLD_KEY = `nsd-text-${++instanceSeq}`;   // per instance: MPD panels mustn't release each other's hold
    let epoch = 0;                                     // bumped by clearAll/shatter: drops phrases still waiting on the font

    const removeHook = court.addFrameHook((dt, raw, now) => update(dt, raw, now));

    // ── Building a phrase ────────────────────────────────────────────────
    function drawAtlas(layout, family) {
        const measure = document.createElement("canvas").getContext("2d");
        const fontFor = (px) => `800 ${px}px ${family}`;
        const spacePx = BASE_PX * 0.28;

        // Measure words and glyph advances in atlas pixels, then lay them
        // out: rows of words (most layouts) or columns of stacked words.
        const columns = layout.layout === "columns";
        const measureWord = (t, lineScale) => {
            const px = BASE_PX * TIER_SCALE[t.tier] * (lineScale || 1);
            measure.font = fontFor(px);
            const adv = [0];
            for (let k = 1; k <= t.text.length; k++) adv.push(measure.measureText(t.text.slice(0, k)).width);
            return { token: t, px, adv, width: adv[adv.length - 1] };
        };
        const placedWords = [];   // { w, x, top, h }
        let blockW, blockH;
        if (columns) {
            const gap = BASE_PX * 0.3;
            const cols = layout.lines.map((line) => {
                const ws = line.tokens.map((t) => measureWord(t, line.scale));
                return { ws, width: Math.max(...ws.map((w) => w.width), 1), height: ws.reduce((s, w) => s + w.px * 1.02, 0), offsetPx: (line.offset || 0) * BASE_PX };
            });
            blockW = cols.reduce((s, c) => s + c.width, 0) + gap * (cols.length - 1);
            blockH = Math.max(...cols.map((c) => c.height + Math.max(0, c.offsetPx)), 1);
            let cx = 0;
            for (const c of cols) {
                let top = c.offsetPx;
                for (const w of c.ws) {
                    placedWords.push({ w, x: cx + (c.width - w.width) / 2, top, h: w.px * 1.02 });
                    top += w.px * 1.02;
                }
                cx += c.width + gap;
            }
        } else {
            const rows = layout.lines.map((line) => {
                let x = 0, maxPx = 0;
                const ws = line.tokens.map((t, i) => {
                    const w = measureWord(t, line.scale);
                    maxPx = Math.max(maxPx, w.px);
                    if (i > 0 && !t.tail) x += spacePx * (line.scale || 1);
                    w.x = x;
                    x += w.width;
                    return w;
                });
                return { ws, width: x, height: maxPx * 1.06, offsetPx: (line.offset || 0) * BASE_PX };
            });
            blockW = Math.max(...rows.map((l) => l.width + Math.abs(l.offsetPx) * 2), 1);
            blockH = rows.reduce((s, l) => s + l.height, 0);
            let top = 0;
            for (const r of rows) {
                const lineX = (blockW - r.width) / 2 + r.offsetPx;
                for (const w of r.ws) placedWords.push({ w, x: lineX + w.x, top, h: r.height });
                top += r.height;
            }
        }
        const pad = Math.ceil(BASE_PX * TIER_SCALE[2] * 1.25 * STROKE_EM) + 4;
        let W = Math.ceil(blockW + pad * 2);
        let H = Math.ceil(blockH + pad * 2);
        const scale = Math.min(1, MAX_ATLAS / W, MAX_ATLAS / H);
        W = Math.ceil(W * scale);
        H = Math.ceil(H * scale);

        const cnv = document.createElement("canvas");
        cnv.width = W;
        cnv.height = H;
        const ctx = cnv.getContext("2d");
        ctx.scale(scale, scale);
        ctx.lineJoin = "round";
        ctx.textBaseline = "alphabetic";

        const glyphs = [];   // { x0, x1, y0, y1, word } in unscaled atlas px
        const words = [];    // { kind, text, glyphIdx: [] }
        for (const { w, x: wx, top, h } of placedWords) {
            const t = w.token;
            const x = pad + wx, y = pad + top;
            const baseline = y + h * 0.8;
            ctx.font = fontFor(w.px);
            ctx.lineWidth = w.px * STROKE_EM * 2;
            ctx.strokeStyle = t.kind === "weak" ? "#3a1500" : t.kind === "agree" ? "#002a3a" : "#0b1238";
            ctx.strokeText(t.text, x, baseline);
            if (t.kind === "weak" || t.kind === "agree") {
                const g = ctx.createLinearGradient(0, baseline - w.px * 0.8, 0, baseline);
                if (t.kind === "weak") { g.addColorStop(0, "#ffcd03"); g.addColorStop(1, "#ff8605"); }
                else { g.addColorStop(0, "#b6faff"); g.addColorStop(1, "#05e6ff"); }
                ctx.fillStyle = g;
            } else {
                ctx.fillStyle = "#ffffff";
            }
            ctx.fillText(t.text, x, baseline);

            const entry = { kind: t.kind, text: t.text, glyphIdx: [] };
            words.push(entry);
            const half = w.px * STROKE_EM + 2;
            for (let k = 0; k < t.text.length; k++) {
                // Spaces only matter inside a weak / agree span (so a shot
                // between its words still lands); elsewhere skip them.
                if (/\s/.test(t.text[k]) && t.kind === "plain") continue;
                // Cut at advance boundaries so glyphs tile seamlessly at
                // rest; the outer glyphs carry the stroke overhang.
                const x0 = x + w.adv[k] - (k === 0 ? half : 0);
                const x1 = x + w.adv[k + 1] + (k === t.text.length - 1 ? half : 0);
                entry.glyphIdx.push(glyphs.length);
                glyphs.push({ x0, x1, y0: y - 2, y1: y + h + 4, word: words.length - 1 });
            }
        }
        return { canvas: cnv, glyphs, words, W: W / scale, H: H / scale, blockCx: pad + blockW / 2, blockCy: pad + blockH / 2, blockW, blockH };
    }

    function shotBasis(speaker) {
        const shot = court.getActorShot(speaker);
        const pos = shot ? shot.pos : camera.position.clone();
        const look = shot ? shot.look : camera.getWorldDirection(new THREE.Vector3()).add(camera.position);
        const fov = shot ? shot.fov : camera.fov;
        const aspect = camera.aspect || 16 / 9;
        const fwd = look.clone().sub(pos).normalize();
        const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
        const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
        return { pos, look, fov, aspect, fwd, right, up, dist: pos.distanceTo(look) };
    }

    function pickEntrance({ isWeakPoint, vertical, columns, first }) {
        if (isWeakPoint) return "flip";
        if (vertical) return "drop";
        if (columns) return Math.random() < 0.5 ? "drop" : "wordPop";
        const pool = (first ? ["behind", "camera", "assemble"] : ENTRANCES).filter((e) => e !== lastEntrance);
        return pool[Math.floor(Math.random() * pool.length)];
    }

    // Screen-anchored placement: the phrase rests at viewport point (x, y),
    // turned by `rot` degrees and at most `width` px wide, at the depth of the
    // speaker's shot in front of `camera`. Returns the same quantities the
    // shot-slot placement produces.
    function screenPlacement(speaker, screen, atlas, layout) {
        const rect = court.canvas.getBoundingClientRect();
        camera.updateMatrixWorld();
        const shot = court.getActorShot(speaker);
        const depth = shot ? shot.pos.distanceTo(shot.look) * 0.8 : 2.5;
        const fwd = camera.getWorldDirection(new THREE.Vector3());
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
        const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
        const ray = new THREE.Vector3(
            ((screen.x - rect.left) / rect.width) * 2 - 1,
            -((screen.y - rect.top) / rect.height) * 2 + 1,
            0.5,
        ).unproject(camera).sub(camera.position).normalize();
        const rest = camera.position.clone().addScaledVector(ray, depth / Math.max(0.2, ray.dot(fwd)));
        // World units per screen pixel at that depth.
        const unitsPerPx = (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, rect.height);
        // Panels are smaller than the screen: a little smaller than the NSD text.
        let k = (TEXT_HEIGHT_FRAC * 0.82 * rect.height * unitsPerPx) / (BASE_PX * 1.06);
        const maxW = Math.max(60, Number(screen.width) || rect.width * 0.4) * unitsPerPx;
        if (atlas.blockW * k > maxW) k = maxW / atlas.blockW;
        const vertical = layout.layout === "vertical";
        return {
            k, rest,
            roll: vertical ? 0 : Number(screen.rot) || 0,
            basis: { pos: camera.position.clone(), fwd, right, up, dist: depth / 0.8 },
        };
    }

    // Show one phrase. Returns a handle once it has been built and placed:
    //   { markup: [{ kind, text, el }], landed: Promise, screenCenter() }
    // `screen` ({ x, y, rot, width }, viewport px / degrees) pins it to a
    // spot on screen instead of a free slot in the speaker's shot.
    async function showPhrase({ raw, isWeakPoint = false, font, speaker, first = false, proxyContainer, scream = false, screen = null, layouts = null, entrance: forceEntrance = null, spawn = null, spawnScale = 1 }) {
        const family = font || "'Noto Sans', sans-serif";
        const myEpoch = epoch;
        await ensureFont(family);
        if (disposed || myEpoch !== epoch) return null;
        const source = isWeakPoint ? raw : String(raw).replace(/\[\[|\]\]/g, "");
        const allow = layouts || (spawn?.layouts?.length ? spawn.layouts : null);
        const layout = layoutStatement(source, allow ? { allow } : {});
        const atlas = drawAtlas(layout, family);
        const tex = new THREE.CanvasTexture(atlas.canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        // Drawn over everything (no depth test): the text never cuts into the
        // cast or the room, even while it flies in from behind them.
        const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });

        const vertical = layout.layout === "vertical";
        const tall = vertical || layout.layout === "columns";   // prefers the sides of the shot
        const pinned = screen ? screenPlacement(speaker, screen, atlas, layout) : null;
        const basis = pinned ? pinned.basis : shotBasis(speaker);
        if (first) placed = [];
        const depth = basis.dist * 0.8;     // a little in front of the speaker
        const hh = depth * Math.tan(THREE.MathUtils.degToRad(basis.fov) / 2);
        const hw = hh * basis.aspect;

        // World units per atlas pixel: tier-1 text ~7% of the screen tall,
        // shrunk if the phrase would run off the side of the shot.
        let k = (2 * hh * TEXT_HEIGHT_FRAC) / (BASE_PX * 1.06);
        const span = vertical ? atlas.blockW * k / (1.6 * hh)
            : layout.layout === "columns" ? Math.max(atlas.blockH * k / (1.5 * hh), atlas.blockW * k / (1.3 * hw))
            : atlas.blockW * k / (1.3 * hw);
        if (span > 1) k /= span;
        if (pinned) k = pinned.k;

        // Screen box of the (tilted) phrase, in the same normalised units.
        const th = THREE.MathUtils.degToRad(layout.tilt);
        const bw = atlas.blockW * k, bh = atlas.blockH * k;
        const halfX = (Math.abs(bw * Math.cos(th)) + Math.abs(bh * Math.sin(th))) / 2 / hw;
        const halfY = (Math.abs(bw * Math.sin(th)) + Math.abs(bh * Math.cos(th))) / 2 / hh;
        const clampX = (x) => Math.max(-0.88 + halfX, Math.min(0.88 - halfX, x));
        const clampY = (y) => Math.max(-0.82 + halfY, Math.min(0.9 - halfY, y));
        const overlap = (cx, cy) => placed.reduce((sum, b) => {
            const ox = Math.min(cx + halfX, b.x + b.hx) - Math.max(cx - halfX, b.x - b.hx);
            const oy = Math.min(cy + halfY, b.y + b.hy) - Math.max(cy - halfY, b.y - b.hy);
            return sum + (ox > 0 && oy > 0 ? ox * oy : 0);
        }, 0);
        const candidates = (tall ? [...SIDE_SLOTS, ...SLOTS] : SLOTS).map(([x, y], i) => {
            const cx = clampX(x + rand(-0.05, 0.05));
            const cy = clampY(y + rand(-0.05, 0.05));
            // Small random term so equally free spots vary between statements;
            // the sides are preferred for vertical columns.
            const bias = tall && i < SIDE_SLOTS.length ? -0.02 : 0;
            return { cx, cy, cost: overlap(cx, cy) + bias + Math.random() * 0.01 };
        });
        candidates.sort((a, b) => a.cost - b.cost);
        const slot = [candidates[0].cx, candidates[0].cy];
        if (!pinned) placed.push({ x: slot[0], y: slot[1], hx: halfX, hy: halfY });

        const group = new THREE.Group();
        const tilt = new THREE.Group();
        tilt.rotation.z = THREE.MathUtils.degToRad(-layout.tilt - (pinned ? pinned.roll : 0));
        // Receding lines: turned away from the camera, toward the room.
        if (layout.yaw) tilt.rotation.y = THREE.MathUtils.degToRad(layout.yaw);
        group.add(tilt);
        const wordFly = atlas.words.map(() => new THREE.Vector3(rand(-1.4, 1.4), rand(-0.9, 0.9), rand(1.4, 2.8)));
        const meshes = atlas.glyphs.map((g, i) => {
            const geo = new THREE.PlaneGeometry((g.x1 - g.x0) * k, (g.y1 - g.y0) * k);
            const u0 = g.x0 / atlas.W, u1 = g.x1 / atlas.W;
            const v0 = 1 - g.y1 / atlas.H, v1 = 1 - g.y0 / atlas.H;
            geo.setAttribute("uv", new THREE.Float32BufferAttribute([u0, v1, u1, v1, u0, v0, u1, v0], 2));
            const m = new THREE.Mesh(geo, mat);
            m.position.set(((g.x0 + g.x1) / 2 - atlas.blockCx) * k, -((g.y0 + g.y1) / 2 - atlas.blockCy) * k, 0);
            m.userData = {
                rest: m.position.clone(), word: g.word, kind: atlas.words[g.word].kind, idx: i,
                // Where this glyph's word flies in from (assemble).
                fly: wordFly[g.word],
            };
            m.renderOrder = 1000;
            m.layers.set(layer);
            tilt.add(m);
            return m;
        });

        const rest = pinned ? pinned.rest : basis.pos.clone()
            .addScaledVector(basis.fwd, depth)
            .addScaledVector(basis.right, slot[0] * hw)
            .addScaledVector(basis.up, slot[1] * hh);
        group.position.copy(rest);
        if (pinned) {
            // Square to the panel's camera, with a slight lean for depth.
            group.quaternion.copy(camera.quaternion);
            group.rotateY(THREE.MathUtils.degToRad(rand(-9, 9)));
            group.rotateX(THREE.MathUtils.degToRad(rand(-6, 6)));
        } else {
            group.lookAt(basis.pos);
            group.rotateY(THREE.MathUtils.degToRad(rand(10, 24) * (slot[0] < 0 ? 1 : -1)));
            group.rotateX(THREE.MathUtils.degToRad(rand(-10, 10)));
        }
        const restQuat = group.quaternion.clone();
        root.add(group);

        const entrance = (forceEntrance && ENTRANCE_MS[forceEntrance]) ? forceEntrance : pickEntrance({ isWeakPoint, vertical, columns: layout.layout === "columns", first });
        lastEntrance = entrance;
        const sideways = basis.right.clone().multiplyScalar(rand(-0.9, 0.9));
        let from;
        if (entrance === "camera") from = basis.pos.clone().addScaledVector(basis.fwd, 0.45).addScaledVector(basis.up, -0.05);
        else if (entrance === "behind" || entrance === "flip") from = rest.clone().addScaledVector(basis.fwd, 3.4).add(sideways);
        else if (entrance === "drop") from = rest.clone().addScaledVector(basis.up, 1.1);
        else if (entrance === "assemble") from = rest.clone().addScaledVector(basis.fwd, 0.6);
        else from = rest.clone();

        // Invisible DOM stand-ins for the hit-testable spans.
        const markup = [];
        atlas.words.forEach((w, wi) => {
            if (w.kind !== "weak" && w.kind !== "agree") return;
            const el = document.createElement("span");
            el.className = `nsd3d-proxy ${w.kind === "weak" ? "dangan-weak-point" : "dangan-agree-text"}`;
            el.textContent = w.text;
            proxyContainer?.appendChild(el);
            markup.push({ kind: w.kind, text: w.text, el, word: wi });
        });

        let resolveLanded;
        const landed = new Promise((r) => { resolveLanded = r; });
        const ph = {
            group, tilt, meshes, mat, tex, rest, restQuat, from, entrance, markup, atlas,
            t: 0, duration: ENTRANCE_MS[entrance] || 900,
            leaving: null, scream, resolveLanded, landedDone: false, basis,
        };
        if (spawn) {
            // A user line spawn (trial/lineSpawns.js) drives this phrase:
            // offsets in screen fractions at its depth, toward the camera by z.
            const sd = pinned ? basis.dist * 0.8 : depth;
            const shh = sd * Math.tan(THREE.MathUtils.degToRad(pinned ? camera.fov : basis.fov) / 2);
            ph.spawn = spawn;
            ph.age = 0;
            ph.sp = { hw: shh * (camera.aspect || 16 / 9) * spawnScale, hh: shh * spawnScale, depth: sd, tilt0: tilt.rotation.z };
            ph.entrance = "spawn";
            applySpawn(ph, spawn.valuesAt(0, Infinity));
        }
        live.push(ph);
        court.hold(HOLD_KEY, true);
        if (!ph.spawn) applyEntrance(ph, 0);
        return {
            markup,
            landed,
            screenCenter: () => projectCenter(ph),
            entrance,
        };
    }

    // ── Animation ────────────────────────────────────────────────────────
    const tmpQ = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);

    const tmpV = new THREE.Vector3();
    function applySpawn(ph, v) {
        const { hw, hh, depth, tilt0 } = ph.sp;
        const b = ph.basis;
        ph.group.position.copy(ph.rest)
            .addScaledVector(b.right, v.x * 2 * hw)
            .addScaledVector(b.up, -v.y * 2 * hh)
            .addScaledVector(tmpV.copy(b.fwd), -Math.min(0.85, v.z) * depth);
        ph.group.quaternion.copy(ph.restQuat);
        if (v.rotY) { tmpQ.setFromAxisAngle(yAxis, THREE.MathUtils.degToRad(v.rotY)); ph.group.quaternion.multiply(tmpQ); }
        ph.tilt.rotation.z = tilt0 - THREE.MathUtils.degToRad(v.rot);
        ph.group.scale.setScalar(Math.max(0.0001, v.scale));
        ph.mat.opacity = Math.max(0, Math.min(1, v.opacity));
    }

    function applyEntrance(ph, p) {
        // Travel eases out gently so the flight reads; tracking letters snap
        // in harder.
        const e = ph.entrance === "track" ? easeOut(p) : easeOutQuad(p);
        ph.group.position.lerpVectors(ph.from, ph.rest, e);
        ph.group.quaternion.copy(ph.restQuat);
        if (ph.entrance === "flip") {
            // Mirrored and spinning round to face the camera.
            tmpQ.setFromAxisAngle(yAxis, Math.PI * (1 - e) * 1.0);
            ph.group.quaternion.multiply(tmpQ);
        }
        const spread = ph.entrance === "track" ? 1 + 2.2 * (1 - e) : 1;
        if (ph.entrance === "assemble" || ph.entrance === "wordPop") {
            // Word by word: each word's window starts a little after the last.
            const nWords = Math.max(1, ph.atlas.words.length);
            for (const m of ph.meshes) {
                const w = m.userData.word;
                const start = (w / nWords) * 0.55;
                const q = Math.max(0, Math.min(1, (p - start) / 0.45));
                const r = m.userData.rest;
                if (ph.entrance === "assemble") {
                    const k = 1 - easeOut(q);
                    const f = m.userData.fly;
                    m.position.set(r.x + f.x * k, r.y + f.y * k, f.z * k);
                    m.scale.setScalar(q > 0 ? 1 : 0.0001);
                } else {
                    // Pop: overshoot then settle.
                    const sc = q <= 0 ? 0.0001 : q < 0.6 ? easeOut(q / 0.6) * 1.25 : 1.25 - 0.25 * easeOut((q - 0.6) / 0.4);
                    m.position.set(r.x, r.y, 0);
                    m.scale.setScalar(sc);
                }
            }
        } else {
            for (const m of ph.meshes) {
                m.position.set(m.userData.rest.x * spread, m.userData.rest.y, 0);
            }
        }
        ph.mat.opacity = ph.entrance === "camera" ? Math.min(1, 0.35 + p * 3)
            : (ph.entrance === "assemble" || ph.entrance === "wordPop") ? 1
            : Math.min(1, p * 2.5);
    }

    function update(dt, raw, now) {
        if (disposed) return;
        for (let i = live.length - 1; i >= 0; i--) {
            const ph = live[i];
            if (ph.spawn) {
                if (ph.leaving) {
                    // The preset's exit, from where the hold left it.
                    ph.leaving.t += raw;
                    const L = ph.leaving;
                    applySpawn(ph, ph.spawn.valuesAt(L.at + L.t, L.at + ph.spawn.exitMs));
                    if (L.t >= L.duration) { destroyPhrase(ph); live.splice(i, 1); }
                    continue;
                }
                ph.age += dt;
                applySpawn(ph, ph.spawn.valuesAt(ph.age, Infinity));
                if (!ph.landedDone && ph.age >= ph.spawn.enterMs) { ph.landedDone = true; ph.resolveLanded(); }
                continue;
            }
            if (ph.leaving) {
                ph.leaving.t += raw;
                const q = Math.min(1, ph.leaving.t / ph.leaving.duration);
                const L = ph.leaving;
                if (L.kind === "scatter") {
                    // Words fly apart from the phrase's centre.
                    ph.group.position.copy(L.start);
                    for (const m of ph.meshes) {
                        const f = m.userData.fly, r = m.userData.rest;
                        m.position.set(r.x + f.x * q * 1.4, r.y + f.y * q * 1.4, f.z * q * 0.6);
                    }
                } else if (L.kind === "slide") {
                    ph.group.position.copy(L.start).addScaledVector(ph.basis.right, L.dir * 2.2 * q * q);
                } else {
                    ph.group.position.copy(L.start).addScaledVector(ph.basis.fwd, -0.6 * q);
                }
                ph.mat.opacity = L.opacity * (1 - q);
                if (q >= 1) { destroyPhrase(ph); live.splice(i, 1); }
                continue;
            }
            if (ph.t < ph.duration) {
                ph.t = Math.min(ph.duration, ph.t + dt);
                applyEntrance(ph, ph.t / ph.duration);
                if (ph.t >= ph.duration && !ph.landedDone) {
                    ph.landedDone = true;
                    ph.resolveLanded();
                }
            } else if (ph.scream) {
                ph.group.position.copy(ph.rest);
                ph.group.position.x += Math.sin(now / 28) * 0.012;
                ph.group.position.y += Math.cos(now / 24) * 0.009;
            }
        }
        for (let i = shards.length - 1; i >= 0; i--) {
            const s = shards[i];
            s.t += raw;
            const q = s.t / s.life;
            s.mesh.position.addScaledVector(s.vel, raw / 1000);
            s.vel.multiplyScalar(0.985);
            s.mesh.rotation.x += s.spin.x * raw / 1000;
            s.mesh.rotation.y += s.spin.y * raw / 1000;
            s.mesh.rotation.z += s.spin.z * raw / 1000;
            s.mesh.material.opacity = Math.max(0, 1 - q * q);
            if (q >= 1) {
                root.remove(s.mesh);
                s.mesh.geometry.dispose();
                s.mesh.material.dispose();
                releaseShardTex(s);
                shards.splice(i, 1);
            }
        }
        updateProxies();
        if (!live.length && !shards.length) court.hold(HOLD_KEY, false);
    }

    // ── Projection / picking ─────────────────────────────────────────────
    const v = new THREE.Vector3();
    function screenRectOf(meshes, canvasRect = null) {
        const rect = canvasRect || court.canvas.getBoundingClientRect();
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const m of meshes) {
            m.updateMatrixWorld();
            const p = m.geometry.parameters;
            for (const [cx, cy] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
                v.set(cx * p.width, cy * p.height, 0).applyMatrix4(m.matrixWorld).project(camera);
                if (v.z > 1) return null;
                const x = rect.left + (v.x + 1) / 2 * rect.width;
                const y = rect.top + (1 - v.y) / 2 * rect.height;
                minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                minY = Math.min(minY, y); maxY = Math.max(maxY, y);
            }
        }
        if (!Number.isFinite(minX)) return null;
        return { left: minX, top: minY, width: maxX - minX, height: maxY - minY };
    }

    // Canvas rect from this frame's proxy pass (screenCenter is read every
    // frame by the white-noise anchors: no extra layout reads).
    let lastCanvasRect = null;
    function projectCenter(ph) {
        const r = screenRectOf(ph.meshes, lastCanvasRect);
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    }

    // Hit-test stand-ins follow their words. All rects are computed first
    // (one canvas measure per frame), then written, so the page lays out at
    // most once. Each proxy keeps its rect in `_rect` for readers that must
    // not touch layout (the white-noise anchors).
    function updateProxies() {
        let any = false;
        for (const ph of live) if (ph.markup.length) { any = true; break; }
        if (!any) return;
        const canvasRect = court.canvas.getBoundingClientRect();
        lastCanvasRect = canvasRect;
        const out = [];
        for (const ph of live) {
            for (const mk of ph.markup) {
                const r = ph.leaving ? null : screenRectOf(ph.meshes.filter((m) => m.userData.word === mk.word), canvasRect);
                out.push([mk.el, r]);
            }
        }
        for (const [el, r] of out) {
            const st = el.style;
            el._rect = r;
            if (!r) { st.display = "none"; continue; }
            st.display = "";
            st.left = `${r.left.toFixed(1)}px`;
            st.top = `${r.top.toFixed(1)}px`;
            st.width = `${r.width.toFixed(1)}px`;
            st.height = `${r.height.toFixed(1)}px`;
        }
    }

    // What's under a screen point: 'weak' | 'agree' | 'text' | null.
    function pick(x, y) {
        const rect = court.canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        const targets = [];
        for (const ph of live) if (!ph.leaving) targets.push(...ph.meshes);
        const hit = raycaster.intersectObjects(targets, false)[0];
        if (!hit) return null;
        const kind = hit.object.userData.kind;
        return kind === "weak" || kind === "agree" ? kind : "text";
    }

    // ── Clearing / shattering ────────────────────────────────────────────
    function releaseShardTex(s) {
        if (s.texRef && --s.texRef.n === 0) s.texRef.tex.dispose();
        s.texRef = null;
    }
    function destroyPhrase(ph) {
        root.remove(ph.group);
        for (const m of ph.meshes) m.geometry.dispose();
        ph.mat.dispose();
        ph.tex.dispose();
        for (const mk of ph.markup) mk.el.remove();
        if (!ph.landedDone) { ph.landedDone = true; ph.resolveLanded(); }
    }

    // Fly every phrase on screen out toward the camera and fade it.
    function clearAll({ animate = true, exit = null } = {}) {
        epoch++;
        // One exit for the whole statement, varied between statements.
        const exitKind = EXITS.includes(exit) ? exit : EXITS[Math.floor(Math.random() * EXITS.length)];
        for (let i = live.length - 1; i >= 0; i--) {
            const ph = live[i];
            for (const mk of ph.markup) mk.el.remove();
            ph.markup = [];
            if (!animate) { destroyPhrase(ph); live.splice(i, 1); continue; }
            if (ph.leaving) continue;
            if (ph.spawn && ph.spawn.exitMs > 0) { ph.leaving = { t: 0, duration: ph.spawn.exitMs, at: ph.age, kind: "spawn" }; continue; }
            if (ph.spawn) { destroyPhrase(ph); live.splice(i, 1); continue; }
            ph.leaving = { t: 0, duration: 340, start: ph.group.position.clone(), opacity: ph.mat.opacity, kind: exitKind, dir: Math.random() < 0.5 ? -1 : 1 };
        }
        placed = [];
    }

    // The refute: every glyph breaks off and flies away from the impact
    // point (weak-point glyphs keep their orange). Runs on real time, so it
    // plays through the hit-stop.
    function shatter(impactX, impactY) {
        const rect = court.canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(((impactX - rect.left) / rect.width) * 2 - 1, -((impactY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        const toCam = camera.getWorldDirection(new THREE.Vector3()).negate();
        epoch++;
        for (const ph of live.splice(0)) {
            for (const mk of ph.markup) mk.el.remove();
            const center = ph.group.getWorldPosition(new THREE.Vector3());
            const impact = raycaster.ray.closestPointToPoint(center, new THREE.Vector3());
            const texRef = { tex: ph.tex, n: ph.meshes.length };
            for (const m of ph.meshes) {
                const mat = ph.mat.clone();
                mat.opacity = 1;
                m.material = mat;
                root.attach(m);
                const out = m.getWorldPosition(new THREE.Vector3()).sub(impact);
                if (out.lengthSq() < 1e-6) out.set(rand(-1, 1), rand(-1, 1), 0);
                out.normalize().multiplyScalar(rand(1.6, 3.4)).addScaledVector(toCam, rand(0.4, 1.6));
                out.y += rand(-0.4, 0.8);
                shards.push({
                    mesh: m, vel: out, t: 0, life: rand(650, 950), texRef,
                    spin: new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-12, 12)),
                });
            }
            root.remove(ph.group);
            ph.mat.dispose();
            if (!texRef.n) ph.tex.dispose();      // the shards still draw it otherwise
            if (!ph.landedDone) { ph.landedDone = true; ph.resolveLanded(); }
        }
        court.hold(HOLD_KEY, true);
        return new Promise((r) => setTimeout(r, 950));
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        removeHook();
        for (const ph of live.splice(0)) destroyPhrase(ph);
        for (const s of shards.splice(0)) { s.mesh.geometry.dispose(); s.mesh.material.dispose(); releaseShardTex(s); }
        scene.remove(root);
        court.hold(HOLD_KEY, false);
    }

    return {
        court,
        showPhrase,
        clearAll,
        pick,
        shatter,
        hasPhrases: () => live.some((p) => !p.leaving),
        stats: () => ({ phrases: live.length, leaving: live.filter((p) => p.leaving).length, shards: shards.length }),
        dispose,
    };
}
