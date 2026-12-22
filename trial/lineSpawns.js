// trial/lineSpawns.js
//
// User-made line spawn variations for the debate games: where a line
// appears, how it enters, how it moves while it's up, and how it leaves.
// Pure data and maths (no DOM), shared by the Nonstop Debate (2D and 3D),
// the Mass Panic Debate and the Rebuttal Showdown, and by the editor
// (vfx/lineSpawnEditor.js).
//
// A line's life has three parts:
//   enter  keyframes in ms from the spawn; the last key is the resting state
//   hold   drift per second from the end of the entrance (x, y, rot, scale)
//   exit   keyframes in ms counted from the moment it starts leaving; they
//          start from wherever the hold left the line
// Values: x / y offsets in fractions of the screen (MPD: of the panel), z
// depth (1 = at the camera, negative = further away), rot / rotY degrees,
// scale, opacity 0-1, blur px. A field left out carries the previous key's
// value; a number may be [min, max], sampled once per line.
//
//   { id, name, modes: ["nsd","mpd","rs"], weight, mirror,
//     layouts: [],                      // NSD text layouts allowed (empty = any)
//     spawn: { x: [min,max], y: [min,max] } | null,   // screen fractions
//     enter: [{ t, x, y, z, rot, rotY, scale, opacity, blur, ease }],
//     hold: { x, y, rot, scale },
//     exit: [{ t, ... }] }

export const SPAWN_MODES = Object.freeze({ nsd: "Nonstop Debate", mpd: "Mass Panic Debate", rs: "Rebuttal Showdown" });
export const SPAWN_FIELDS = ["x", "y", "z", "rot", "rotY", "scale", "opacity", "blur"];
export const HOLD_FIELDS = ["x", "y", "rot", "scale"];
export const SPAWN_DEFAULTS = Object.freeze({ x: 0, y: 0, z: 0, rot: 0, rotY: 0, scale: 1, opacity: 1, blur: 0 });
const MIRRORED = new Set(["x", "rot", "rotY"]);
const LAYOUT_NAMES = ["vertical", "flat", "tilt", "columns", "rise", "recede", "stack"];

export const SPAWN_EASES = {
    linear: (t) => t,
    in: (t) => t * t * t,
    out: (t) => 1 - Math.pow(1 - t, 3),
    inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    sine: (t) => (1 - Math.cos(Math.PI * t)) / 2,
    back: (t) => { const c = 1.70158, c3 = c + 1; return 1 + c3 * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
};

const LIMITS = { x: [-2, 2], y: [-2, 2], z: [-4, 0.85], rot: [-1080, 1080], rotY: [-180, 180], scale: [0, 8], opacity: [0, 1], blur: [0, 40] };
const HOLD_LIMITS = { x: [-1, 1], y: [-1, 1], rot: [-720, 720], scale: [-2, 2] };
const num = (v) => (v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
const clamp = (v, [a, b]) => Math.max(a, Math.min(b, v));

function cleanValue(v, lim) {
    if (Array.isArray(v) && v.length === 2) {
        const a = num(v[0]), b = num(v[1]);
        if (a === undefined || b === undefined) return undefined;
        return [clamp(Math.min(a, b), lim), clamp(Math.max(a, b), lim)];
    }
    const n = num(v);
    return n === undefined ? undefined : clamp(n, lim);
}

function cleanKeys(list, { first0 = false } = {}) {
    const keys = (Array.isArray(list) ? list : []).filter((k) => k && typeof k === "object").map((k) => {
        const out = { t: Math.max(0, Math.min(20000, num(k.t) ?? 0)) };
        for (const f of SPAWN_FIELDS) {
            const v = cleanValue(k[f], LIMITS[f]);
            if (v !== undefined) out[f] = v;
        }
        if (k.ease && SPAWN_EASES[k.ease]) out.ease = k.ease;
        return out;
    }).sort((a, b) => a.t - b.t);
    if (first0 && keys.length) keys[0].t = 0;
    return keys;
}

function cleanRange(r, d) {
    if (!r) return d;
    const v = cleanValue(Array.isArray(r) ? r : [r, r], [0, 1]);
    return Array.isArray(v) ? v : d;
}

export function normalizeSpawn(spec = {}) {
    const enter = cleanKeys(spec.enter, { first0: true });
    if (!enter.length) enter.push({ t: 0 });
    const hold = {};
    for (const f of HOLD_FIELDS) {
        const v = cleanValue(spec.hold?.[f], HOLD_LIMITS[f]);
        if (v !== undefined) hold[f] = v;
    }
    const exit = cleanKeys(spec.exit).filter((k) => k.t > 0);
    const modes = Array.isArray(spec.modes) ? spec.modes.filter((m) => m in SPAWN_MODES) : [];
    const sp = spec.spawn && typeof spec.spawn === "object" ? spec.spawn : null;
    return {
        id: String(spec.id || ""),
        name: String(spec.name || spec.id || "Untitled spawn"),
        modes: modes.length ? [...new Set(modes)] : ["nsd"],
        weight: Math.max(0, Math.min(10, num(spec.weight) ?? 1)),
        mirror: spec.mirror !== false,
        layouts: Array.isArray(spec.layouts) ? spec.layouts.filter((l) => LAYOUT_NAMES.includes(l)) : [],
        spawn: sp && (sp.x != null || sp.y != null) ? { x: cleanRange(sp.x, null), y: cleanRange(sp.y, null) } : null,
        enter,
        hold,
        exit,
        builtin: !!spec.builtin,
    };
}

function sampler(rand) {
    return (v) => (Array.isArray(v) ? v[0] + (v[1] - v[0]) * rand() : v);
}

// Fill every key's fields forward from `start`, sampling ranges, mirroring.
function resolve(keys, start, pick, flip) {
    let prev = { ...start };
    return keys.map((k) => {
        const cur = { t: k.t, ease: k.ease || "inOut" };
        for (const f of SPAWN_FIELDS) {
            const v = k[f] === undefined ? undefined : pick(k[f]);
            cur[f] = v === undefined ? prev[f] : (MIRRORED.has(f) ? v * flip : v);
        }
        prev = cur;
        return cur;
    });
}

function interp(keys, t) {
    if (t <= keys[0].t) return keys[0];
    for (let i = 1; i < keys.length; i++) {
        if (t < keys[i].t) {
            const a = keys[i - 1], b = keys[i];
            const e = (SPAWN_EASES[b.ease] || SPAWN_EASES.inOut)((t - a.t) / ((b.t - a.t) || 1));
            const out = {};
            for (const f of SPAWN_FIELDS) out[f] = a[f] + (b[f] - a[f]) * e;
            return out;
        }
    }
    return keys[keys.length - 1];
}

// A playable instance of a spawn: sampled once.
//   { spec, spawn: {x, y} | null, enterMs, exitMs, layouts, valuesAt(t, lifeMs) }
// valuesAt -> { x, y, z, rot, rotY, scale, opacity, blur }; lifeMs is how
// long the mode keeps the line up (the exit ends at lifeMs).
export function compileSpawn(raw, rand = Math.random) {
    const spec = normalizeSpawn(raw);
    const pick = sampler(rand);
    const flip = spec.mirror && rand() < 0.5 ? -1 : 1;
    const enter = resolve(spec.enter, SPAWN_DEFAULTS, pick, flip);
    const rest = enter[enter.length - 1];
    const hold = {};
    for (const f of HOLD_FIELDS) {
        const v = spec.hold[f] === undefined ? 0 : pick(spec.hold[f]);
        hold[f] = MIRRORED.has(f) ? v * flip : v;
    }
    const exitRaw = spec.exit;
    const enterMs = rest.t;
    const exitMs = exitRaw.length ? exitRaw[exitRaw.length - 1].t : 0;
    const exitPicks = exitRaw.map((k) => {
        const out = { t: k.t, ease: k.ease };
        for (const f of SPAWN_FIELDS) if (k[f] !== undefined) out[f] = MIRRORED.has(f) ? pick(k[f]) * flip : pick(k[f]);
        return out;
    });
    let spawn = null;
    if (spec.spawn) {
        let x = spec.spawn.x ? pick(spec.spawn.x) : null;
        const y = spec.spawn.y ? pick(spec.spawn.y) : null;
        if (x != null && flip < 0) x = 1 - x;
        spawn = { x, y };
    }
    const exitCache = { at: NaN, keys: null };
    const heldAt = (t) => {
        const s = (t - enterMs) / 1000;
        return {
            ...rest,
            x: rest.x + hold.x * s, y: rest.y + hold.y * s,
            rot: rest.rot + hold.rot * s, scale: Math.max(0, rest.scale + hold.scale * s),
        };
    };
    return {
        spec, spawn, enterMs, exitMs, flip,
        layouts: spec.layouts,
        valuesAt(t, lifeMs = Infinity) {
            const tt = Math.max(0, t);
            const exitStart = Math.max(enterMs, (Number.isFinite(lifeMs) ? lifeMs : Infinity) - exitMs);
            if (tt < enterMs) return interp(enter, tt);
            if (!exitMs || tt < exitStart) return heldAt(tt);
            // Exit: from the held state at exitStart, through the exit keys
            // (resolved once per exit start).
            if (exitCache.at !== exitStart) {
                const base = heldAt(exitStart);
                exitCache.at = exitStart;
                exitCache.keys = [{ ...base, t: 0 }, ...resolve(exitPicks, base, (v) => v, 1)];
            }
            return interp(exitCache.keys, tt - exitStart);
        },
    };
}

// Weighted pick for a mode: a user preset, or null for the game's own
// built-in behaviour (which takes `builtinWeight` of the pool). Presets
// marked builtin (the editor's templates) are never picked.
export function pickSpawn(mode, { extra = [], builtinWeight = 1, avoid = null, rand = Math.random } = {}) {
    let pool = (Array.isArray(extra) ? extra : []).map(normalizeSpawn)
        .filter((p) => !p.builtin && p.modes.includes(mode) && p.weight > 0);
    if (pool.length > 1 && avoid) pool = pool.filter((p) => p.id !== avoid);
    if (!pool.length) return null;
    const bw = Math.max(0, Number(builtinWeight) || 0);
    const total = pool.reduce((s, p) => s + p.weight, 0) + bw;
    let r = rand() * total;
    for (const p of pool) { r -= p.weight; if (r <= 0) return p; }
    return null;
}

// Where a spawn rests, on screen (fractions), for a spawn point: used by the
// editor's "off screen" warning and the tests.
export function restPoint(raw, base = { x: 0.5, y: 0.5 }) {
    const c = compileSpawn(raw, () => 0.5);
    const v = c.valuesAt(c.enterMs, Infinity);
    const sx = c.spawn?.x ?? base.x, sy = c.spawn?.y ?? base.y;
    return { x: sx + v.x, y: sy + v.y };
}

// ── Templates (read-only starting points in the editor) ───────────────────
export const SPAWN_TEMPLATES = [
    { id: "tpl:slideLeft", name: "Slide in from the left", modes: ["nsd", "mpd", "rs"],
        enter: [{ t: 0, x: -0.35, opacity: 0, blur: 4 }, { t: 450, x: 0, opacity: 1, blur: 0, ease: "out" }],
        hold: { x: 0.012 }, exit: [{ t: 320, x: 0.25, opacity: 0, ease: "in" }] },
    { id: "tpl:dropSettle", name: "Drop and settle", modes: ["nsd", "mpd", "rs"],
        enter: [{ t: 0, y: -0.3, opacity: 0, rot: [-8, 8] }, { t: 380, y: 0.02, opacity: 1, ease: "out" }, { t: 540, y: 0, rot: 0, ease: "sine" }],
        hold: { y: -0.004 }, exit: [{ t: 300, y: 0.2, opacity: 0, ease: "in" }] },
    { id: "tpl:zoomPunch", name: "Zoom punch", modes: ["nsd", "mpd", "rs"],
        enter: [{ t: 0, scale: 2.4, opacity: 0, blur: 6 }, { t: 260, scale: 0.95, opacity: 1, blur: 0, ease: "out" }, { t: 380, scale: 1, ease: "sine" }],
        hold: { scale: 0.01 }, exit: [{ t: 260, scale: 1.6, opacity: 0, ease: "in" }] },
    { id: "tpl:riseBelow", name: "Rise from below", modes: ["nsd", "mpd", "rs"],
        enter: [{ t: 0, y: 0.35, opacity: 0, rot: [-6, -2] }, { t: 600, y: 0, opacity: 1, ease: "out" }],
        hold: { y: -0.008 }, exit: [{ t: 350, y: -0.2, opacity: 0, ease: "in" }] },
    { id: "tpl:spinIn", name: "Spin in", modes: ["nsd", "mpd", "rs"],
        enter: [{ t: 0, rot: [-200, -140], scale: 0.3, opacity: 0 }, { t: 550, rot: 0, scale: 1, opacity: 1, ease: "out" }],
        hold: { rot: 0.6 }, exit: [{ t: 300, rot: 90, scale: 0.4, opacity: 0, ease: "in" }] },
    { id: "tpl:fromDepth", name: "Fly in from the back", modes: ["nsd", "mpd"],
        enter: [{ t: 0, z: -3, opacity: 0, rotY: [-30, -15] }, { t: 650, z: 0, rotY: 0, opacity: 1, ease: "out" }],
        hold: { x: 0.008 }, exit: [{ t: 380, z: 0.7, opacity: 0, blur: 8, ease: "in" }] },
    { id: "tpl:columnsEdge", name: "Columns at the edge", modes: ["nsd"], layouts: ["columns", "vertical"],
        spawn: { x: [0.2, 0.27], y: [0.36, 0.5] },
        enter: [{ t: 0, y: -0.25, opacity: 0 }, { t: 500, y: 0, opacity: 1, ease: "out" }],
        hold: { y: 0.006 }, exit: [{ t: 300, y: 0.1, opacity: 0, ease: "in" }] },
].map((t) => Object.freeze(normalizeSpawn({ ...t, builtin: true })));
