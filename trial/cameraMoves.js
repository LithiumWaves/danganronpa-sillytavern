// trial/cameraMoves.js
//
// Keyframed camera moves for the 3D courtroom, as plain data, so the same
// format serves the built-in V3 shots and the moves users make in the camera
// editor (vfx/cameraMoveEditor.js). Pure maths: no DOM, no Three.js. A
// compiled move has the same shape as trial/cameraShots.js intros:
//     compileMove(spec)(ctx, rand) -> { rigAt(t), duration }
// with plain-array rigs { pos: [x,y,z], look: [x,y,z], roll (rad), fov }.
//
// Spec:
//   { id, name, anchor: "target" | "ring" | "throne",
//     end: "hold" | "loop",
//     mirror: true,            // randomly flip yaw / lookYaw / roll per use
//     uses: ["talkLine", ...], // where the pickers may use it (see MOVE_USES)
//     weight: 1,
//     keys: [{ t (ms), yaw, dist, height, lookYaw, lookHeight, lookR, roll, fov, ease, cut }] }
// A key field left out carries the previous key's value. A number field may
// be [min, max]: sampled once each time the move plays (variety).
//
// Anchors (angles in degrees, heights in character heights of a 170 cm
// reference, so they follow the 3D calibration sliders):
//   target  framed on one character. dist 1 / yaw 0 / height 0 is exactly
//           the standard dialogue framing; yaw swings the camera around
//           them, dist scales the distance, lookYaw turns the aim (puts
//           them off-centre), lookHeight raises the aim.
//   ring    from inside the ring looking out at the target's side: dist is
//           how far behind the centre the camera stands (ring radii),
//           yaw turns the whole view around the ring, lookR is the aim's
//           distance from the centre (ring radii).
//   throne  like target, on Monokuma's throne.
//
// ctx (built by courtroom3d.playMove):
//   targetAng, targetR, lookY, camY, d0, fov0   the target's dialogue framing
//   ringR, chestY, unit, dir                    the room
//   throne: { ang, r, lookY, camY, d0 }         Monokuma's framing

const DEG = Math.PI / 180;

export const MOVE_USES = Object.freeze({
    intro: "Debate intro",
    debateStatement: "Debate statement",
    debatePhrase: "Debate phrase",
    talkLine: "Talk line",
    talkSpeaker: "Talk speaker change",
    monokuma: "Monokuma",
    pullIn: "Pull-in to the player",
});

export const KEY_FIELDS = ["yaw", "dist", "height", "lookYaw", "lookHeight", "lookR", "roll", "fov"];
const KEY_DEFAULTS = { yaw: 0, dist: 1, height: 0, lookYaw: 0, lookHeight: 0, lookR: 1, roll: 0, fov: 0 };
const MIRRORED = new Set(["yaw", "lookYaw", "roll"]);

export const EASES = {
    linear: (t) => t,
    in: (t) => t * t * t,
    out: (t) => 1 - Math.pow(1 - t, 3),
    inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    sine: (t) => (1 - Math.cos(Math.PI * t)) / 2,
};

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// A spec made safe to compile: sorted keys, known fields, sane ranges.
export function normalizeMove(spec = {}) {
    const anchor = ["target", "ring", "throne"].includes(spec.anchor) ? spec.anchor : "target";
    const rawKeys = Array.isArray(spec.keys) && spec.keys.length ? spec.keys : [{ t: 0 }];
    const keys = rawKeys
        .filter((k) => k && typeof k === "object")
        .map((k) => {
            const out = { t: Math.max(0, num(k.t, 0)) };
            for (const f of KEY_FIELDS) {
                const v = k[f];
                if (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(Number(x)))) out[f] = [Number(v[0]), Number(v[1])];
                else if (v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v))) out[f] = Number(v);
            }
            if (k.ease && EASES[k.ease]) out.ease = k.ease;
            if (k.cut) out.cut = true;
            return out;
        })
        .sort((a, b) => a.t - b.t);
    if (!keys.length) keys.push({ t: 0 });
    keys[0].t = 0;
    delete keys[0].cut;
    const uses = Array.isArray(spec.uses) ? spec.uses.filter((u) => u in MOVE_USES) : [];
    return {
        id: String(spec.id || ""),
        name: String(spec.name || spec.id || "Untitled move"),
        anchor,
        end: spec.end === "loop" ? "loop" : "hold",
        mirror: spec.mirror !== false,
        uses,
        weight: clamp(num(spec.weight, 1), 0, 10),
        builtin: !!spec.builtin,
        keys,
    };
}

// Fill every key's fields forward (sampling ranges and the mirror once).
function resolveKeys(spec, rand) {
    const flip = spec.mirror && rand() < 0.5 ? -1 : 1;
    const samples = new Map();   // one sample per [min,max] literal position
    let prev = { ...KEY_DEFAULTS };
    return spec.keys.map((k, i) => {
        const cur = { t: k.t, ease: k.ease || "inOut", cut: !!k.cut };
        for (const f of KEY_FIELDS) {
            let v = k[f];
            if (Array.isArray(v)) {
                const id = `${i}:${f}`;
                if (!samples.has(id)) samples.set(id, v[0] + (v[1] - v[0]) * rand());
                v = samples.get(id);
            }
            if (v === undefined) cur[f] = prev[f];
            else cur[f] = MIRRORED.has(f) ? v * flip : v;
        }
        prev = cur;
        return cur;
    });
}

function valuesAt(keys, t) {
    if (t <= keys[0].t) return keys[0];
    for (let i = 1; i < keys.length; i++) {
        const k1 = keys[i];
        if (t < k1.t) {
            const k0 = keys[i - 1];
            if (k1.cut) return k0;                       // hold until the cut
            const span = k1.t - k0.t || 1;
            const e = (EASES[k1.ease] || EASES.inOut)((t - k0.t) / span);
            const out = {};
            for (const f of KEY_FIELDS) out[f] = k0[f] + (k1[f] - k0[f]) * e;
            return out;
        }
    }
    return keys[keys.length - 1];
}

const rotY = (x, z, a) => [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];

function targetRig(frame, v, unit, dir) {
    const { ang, r, lookY, camY, d0, fov0 } = frame;
    const T = [Math.sin(ang) * r, lookY, Math.cos(ang) * r];
    // From the target back toward the ring centre, swung by yaw.
    const [ux, uz] = rotY(-Math.sin(ang), -Math.cos(ang), v.yaw * DEG * dir);
    const d = d0 * Math.max(0.05, v.dist);
    const pos = [T[0] + ux * d, camY + v.height * unit, T[2] + uz * d];
    let look = [T[0], lookY + v.lookHeight * unit, T[2]];
    if (v.lookYaw) {
        const [lx, lz] = rotY(look[0] - pos[0], look[2] - pos[2], v.lookYaw * DEG * dir);
        look = [pos[0] + lx, look[1], pos[2] + lz];
    }
    return { pos, look, roll: v.roll * DEG, fov: v.fov > 0 ? v.fov : fov0 };
}

function ringRig(ctx, v) {
    const a = ctx.targetAng + v.yaw * DEG * ctx.dir;
    const back = v.dist * ctx.ringR;
    const pos = [-Math.sin(a) * back, ctx.chestY + v.height * ctx.unit, -Math.cos(a) * back];
    const la = a + v.lookYaw * DEG * ctx.dir;
    const lr = v.lookR * ctx.ringR;
    const look = [Math.sin(la) * lr, ctx.chestY + v.lookHeight * ctx.unit, Math.cos(la) * lr];
    return { pos, look, roll: v.roll * DEG, fov: v.fov > 0 ? v.fov : 52 };
}

export function compileMove(rawSpec) {
    const spec = normalizeMove(rawSpec);
    const last = spec.keys[spec.keys.length - 1].t;
    const fn = (ctx, rand = Math.random) => {
        const keys = resolveKeys(spec, rand);
        const unit = ctx.unit || 1;
        const dir = ctx.dir || 1;
        const frame = spec.anchor === "throne" && ctx.throne
            ? { ...ctx.throne, fov0: ctx.fov0 }
            : { ang: ctx.targetAng, r: ctx.targetR, lookY: ctx.lookY, camY: ctx.camY, d0: ctx.d0, fov0: ctx.fov0 };
        return {
            duration: last,
            rigAt(t) {
                let tt = Math.max(0, t);
                if (spec.end === "loop" && last > 0) tt %= last;
                const v = valuesAt(keys, tt);
                return spec.anchor === "ring" ? ringRig(ctx, v) : targetRig(frame, v, unit, dir);
            },
        };
    };
    fn.spec = spec;
    return fn;
}

// Times at which a compiled move is allowed to jump (its cut keys).
export function cutTimes(rawSpec) {
    return normalizeMove(rawSpec).keys.filter((k) => k.cut).map((k) => k.t);
}

// ── Built-in V3 shots ─────────────────────────────────────────────────────
// Read off the Chapter 2 reference: talk-phase lines each get a new framing
// (medium close-ups from slightly below with a Dutch tilt, waist-ups with a
// neighbour cut by the frame, high angles across three podiums, low wides of
// the podium arc, slow push-ins/pans with a little roll); Nonstop Debate
// statements stay closer to the standard framing (the text is placed
// against it) with a stronger tilt and a slow arc.
export const BUILTIN_MOVES = [
    // Every built-in is framed on the speaker: target (or throne) anchor,
    // camera at or above the standard eye level, the aim never turned more
    // than a few degrees off them (cameraMoves.test.mjs enforces this).

    // ── Talk phase ──
    { id: "standard", name: "Standard, slow push-in", uses: ["talkLine", "talkSpeaker"], weight: 3,
        keys: [
            { t: 0, yaw: [-3, 3], dist: 1.04, height: 0.02 },
            { t: 6000, dist: 0.94, ease: "sine" },
        ] },
    { id: "mcuDutch", name: "Medium close-up, Dutch tilt", uses: ["talkLine", "talkSpeaker"], weight: 2,
        keys: [
            { t: 0, yaw: [-6, -2], dist: 0.86, height: 0.04, lookHeight: 0.14, roll: [4, 7] },
            { t: 5200, yaw: [1, 4], dist: 0.76, roll: [3, 6], ease: "sine" },
        ] },
    { id: "angledMedium", name: "Angled medium", uses: ["talkLine", "talkSpeaker"], weight: 2,
        keys: [
            { t: 0, yaw: [10, 14], dist: 1.2, height: 0.04, lookYaw: [-2, 0], roll: [-2, 2] },
            { t: 5600, yaw: [8, 11], dist: 1.12, ease: "sine" },
        ] },
    { id: "highAngle", name: "Slightly from above", uses: ["talkLine", "talkSpeaker"], weight: 1.2,
        keys: [
            { t: 0, yaw: [-8, 8], dist: 1.35, height: 0.3, lookHeight: 0.04, roll: [-3, 3] },
            { t: 6000, dist: 1.26, ease: "sine" },
        ] },
    { id: "closeUpPush", name: "Close-up push-in", uses: ["talkLine", "talkSpeaker"], weight: 1.2,
        keys: [
            { t: 0, yaw: [-4, 4], dist: 0.76, height: 0.08, lookHeight: 0.32, roll: [-3, 3] },
            { t: 4500, dist: 0.66, ease: "sine" },
        ] },
    { id: "slowOrbit", name: "Slow orbit", uses: ["talkLine"], weight: 1,
        keys: [
            { t: 0, yaw: -8, dist: 1.08, height: 0.04, roll: [-2, 2] },
            { t: 7000, yaw: 8, ease: "sine" },
        ] },
    { id: "throneLevel", name: "Monokuma, level push-in", uses: ["monokuma"], weight: 1, anchor: "throne",
        keys: [
            { t: 0, yaw: [-5, 5], dist: 1.0, height: 0, roll: [-3, 3] },
            { t: 6000, dist: 0.9, ease: "sine" },
        ] },

    // ── Pull-in to the player ──
    // After the Closing Argument (and a debate or showdown won): from very
    // far and high across the ring, behind the far podiums, a steady push-in
    // that settles on the player's standard framing.
    { id: "pullInPlayer", name: "Pull-in to the player", uses: ["pullIn"], weight: 1, mirror: false,
        keys: [
            // One steady push-in, then a glide to a stop on the player. The
            // two segments meet at the same speed (linear 1.67/2.4 s ≈ the
            // start of "out": 3 × 0.33 / 1.4 s), so the camera never slows
            // to a halt in the middle (it did with ease-in-out on both).
            { t: 0, yaw: [-4, 4], dist: 3.0, height: 2.0, lookHeight: 0.02 },
            { t: 2400, yaw: 0, dist: 1.33, height: 0.35, ease: "linear" },
            { t: 3800, dist: 1, height: 0.03, lookHeight: 0, ease: "out" },
        ] },

    // Debates keep the classic camera: there are no built-in debate shots.
    // Moves users tag "Debate statement" / "Debate phrase" replace it.
].map((m) => Object.freeze(normalizeMove({ ...m, builtin: true })));

const COMPILED = new Map();
export function compiledMove(spec) {
    const key = spec?.id ? `${spec.id}:${JSON.stringify(spec.keys)}:${spec.anchor}:${spec.end}:${spec.mirror}` : null;
    if (key && COMPILED.has(key)) return COMPILED.get(key);
    const fn = compileMove(spec);
    if (key) COMPILED.set(key, fn);
    return fn;
}

// Weighted pick from the moves tagged for `use`, never `avoid` (the last
// one) when there is another choice. `extra` adds user moves.
export function pickMove(use, { extra = [], avoid = null, rand = Math.random, builtins = true } = {}) {
    const pool = [...(builtins ? BUILTIN_MOVES : []), ...extra.map(normalizeMove)]
        .filter((m) => m.uses.includes(use) && m.weight > 0);
    const list = pool.length > 1 && avoid ? pool.filter((m) => m.id !== avoid) : pool;
    if (!list.length) return null;
    const total = list.reduce((s, m) => s + m.weight, 0);
    let r = rand() * total;
    for (const m of list) { r -= m.weight; if (r <= 0) return m; }
    return list[list.length - 1];
}

export function builtinMove(id) {
    return BUILTIN_MOVES.find((m) => m.id === id) || null;
}

// A move's keys with every field filled and ranges / mirror sampled: the 2D
// stage camera maps these onto CSS transforms.
export function resolveMoveKeys(spec, rand = Math.random) {
    const n = normalizeMove(spec);
    return { anchor: n.anchor, end: n.end, duration: n.keys[n.keys.length - 1].t, keys: resolveKeys(n, rand) };
}

// 2D approximation of a key: the stage is a flat picture, so distance
// becomes scale, yaw/lookYaw a sideways pan, height a vertical shift and
// roll a counter-rotation. Wide ring shots read as a pulled-back frame.
export function keyToTransform2d(k, anchor = "target") {
    const scale = anchor === "ring" ? 0.94 : Math.max(0.82, Math.min(1.5, 1 / Math.max(0.3, k.dist) ** 0.55));
    const tx = -(k.yaw * 2.2 + k.lookYaw * 3.2);
    const ty = (k.height * 70) - (k.lookHeight * 60);
    const rot = -k.roll * 0.7;
    return `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
}
