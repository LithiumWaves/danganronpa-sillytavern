// Logic Dive (DR2): the rules and the course, with no DOM and no Three.js.
// vfx/logicDiveScene.js draws it; vfx/logicDive.js runs it.
//
// From the wiki (Class Trials/Danganronpa 2) and DR2 Chapter 2 footage:
// Hajime rides a board down a neon tube in his mind. The tube turns into an
// open half-pipe or a narrow ribbon over the void, with gaps to jump and
// yellow boost pads. Every few sections a question comes up and the tube
// splits into one branch per answer; riding into a wrong branch throws him
// off and costs time. Three questions, a 4:00 limit.
//
// The course is a centreline sampled every STEP units along `s`. The rider is
// at (s, θ): θ is the angle around the tube, 0 = the bottom, positive = to
// the right. "Down" at a point is the world's down, made square to the
// direction of travel, then rolled by the section's bank.

export const TUBE_RADIUS = 5;
export const STEP = 4;               // centreline sample spacing
export const SLOTS = 12;             // panels around the tube
export const SLOT_ANGLE = (Math.PI * 2) / SLOTS;
export const HALFPIPE_SLOTS = 3;     // |m| ≤ 3 → 7 panels, about ±105°
export const RIBBON_SLOTS = 1;       // |m| ≤ 1 → 3 panels, about ±45°
export const ZONE_LENGTH = 200;      // the question zone before a fork
export const BRANCH_LENGTH = 90;     // a wrong branch, before it breaks off
export const BRANCH_BEND = 0.55;     // how hard a branch turns toward its wall

export const DEFAULT_PHYSICS = Object.freeze({
    accel: 22,      // units/s²
    topSpeed: 42,   // units/s
    turn: 2.6,      // rad/s around the tube
    jump: 10,       // initial jump speed, units/s
    gravity: 28,
    boost: 1.45,    // × top speed on a boost pad
    brake: 0.45,    // × top speed while braking
});

export const FALL_PENALTY_MS = 5000;
export const WRONG_PENALTY_MS = 10000;
export const DEFAULT_LIFE = 5;
export const DEFAULT_TIME_S = 240;

// ── Helpers ────────────────────────────────────────────────────────────

export function mulberry32(seed) {
    let a = (seed >>> 0) || 1;
    return function rand() {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function wrapAngle(a) {
    let x = (a + Math.PI) % (Math.PI * 2);
    if (x < 0) x += Math.PI * 2;
    return x - Math.PI;
}

// The panel slot (−5…6) under an angle. Straight up is slot 6, from both sides:
// rounding alone would call the far side of it slot −6, which no section has, so
// a gap drawn across the top of the tube was only counted on one side.
export function slotOf(theta) {
    const m = Math.round(wrapAngle(theta) / SLOT_ANGLE);
    return m < -5 ? m + 12 : m;
}

// Panel slot m (−5…6) is centred on m × 30°. Which slots a section keeps.
export function slotsFor(kind) {
    const all = [];
    for (let m = -5; m <= 6; m++) all.push(m);
    if (kind === "halfpipe") return all.filter((m) => Math.abs(m) <= HALFPIPE_SLOTS);
    if (kind === "ribbon") return all.filter((m) => Math.abs(m) <= RIBBON_SLOTS);
    return all;
}

// How far round the rider can go before riding off the edge (Infinity in a
// closed tube).
export function edgeLimit(kind) {
    if (kind === "halfpipe") return (HALFPIPE_SLOTS + 0.5) * SLOT_ANGLE;
    if (kind === "ribbon") return (RIBBON_SLOTS + 0.5) * SLOT_ANGLE;
    return Infinity;
}

// Where a fork's branches leave: n answers spread evenly round the tube.
// Two answers sit on the left and right walls (as in the footage); three are
// bottom, upper-left and upper-right.
export function forkCenters(n) {
    // Answer order runs left to right: 2 → left, right; 3 → upper-left,
    // bottom, upper-right; 4 → four quarters.
    const k = Math.max(2, Math.min(4, n | 0));
    return Array.from({ length: k }, (_, i) => -Math.PI + ((2 * i + 1) * Math.PI) / k);
}

// The branch the rider takes: the nearest centre.
export function sectorOf(theta, centers) {
    let best = 0, bestD = Infinity;
    centers.forEach((c, i) => {
        const d = Math.abs(wrapAngle(theta - c));
        if (d < bestD) { bestD = d; best = i; }
    });
    return best;
}

// ── Vectors (plain arrays) ──────────────────────────────────────────────

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function headingVec(yaw, pitch) {
    return [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
}

// The frame at a tangent: right (θ = +90°) and down (θ = 0), rolled by bank.
export function frameFor(tangent, bank = 0) {
    const t = norm(tangent);
    let right = cross(t, [0, 1, 0]);
    if (Math.hypot(...right) < 1e-4) right = [1, 0, 0];
    right = norm(right);
    const up = cross(right, t);
    const c = Math.cos(bank), s = Math.sin(bank);
    const r2 = add(scale(right, c), scale(up, -s));
    const down = norm(cross(r2, t));
    return { tangent: t, right: r2, down };
}

// Outward direction to the wall at θ.
export function wallDir(frame, theta) {
    return add(scale(frame.down, Math.cos(theta)), scale(frame.right, Math.sin(theta)));
}

// A heading bent toward the wall at θ (a branch leaving the junction).
export function bendToward(tangent, frame, theta, k = BRANCH_BEND) {
    return norm(add(tangent, scale(wallDir(frame, theta), k)));
}

// ── The course ─────────────────────────────────────────────────────────

// questions: [{ q, answers: [..], correct }]. Returns sections (with s0/len),
// hazards, forks and the centreline (points, tangents, banks every STEP).
export function buildCourse({ questions = [], seed = 1, sectionsPerQuestion = null } = {}) {
    const rand = mulberry32(seed);
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const sections = [];
    const hazards = [];
    const forks = [];
    let s = 0;

    const push = (sec) => { sec.s0 = s; sections.push(sec); s += sec.len; return sec; };

    // The yellow run-in.
    push({ kind: "tube", len: 120, color: "yellow", turn: 0, pitch: -0.08, bank: 0, role: "start" });

    const qs = questions.length ? questions : [{ q: "", answers: ["", ""], correct: 0 }];
    qs.forEach((q, qi) => {
        const count = sectionsPerQuestion ?? (2 + Math.floor(rand() * 2));
        for (let i = 0; i < count; i++) {
            // After a fork the rider is up on a wall, so the next stretch is a closed tube.
            const kind = qi > 0 && i === 0 ? "tube" : pick(["tube", "tube", "halfpipe", "halfpipe", "ribbon"]);
            const sec = push({
                kind,
                len: 180 + Math.floor(rand() * 4) * 30,
                color: rand() < 0.18 ? "blue" : "green",
                turn: (rand() * 2 - 1) * 0.9,     // yaw over the section
                pitch: -0.05 - rand() * 0.18,     // always a little downhill
                bank: (rand() * 2 - 1) * 0.5,
                role: "course",
            });
            // The scene draws the first BRANCH_LENGTH after a junction as the answer's own
            // plain tube (no gaps, no pads), so nothing may be placed in it: a gap there
            // would drop the rider through floor that is drawn solid.
            placeHazards(sec, hazards, rand, qi > 0 && i === 0 ? BRANCH_LENGTH + 20 : 45);
        }
        const n = Math.max(2, Math.min(4, (q.answers || []).length || 2));
        const zone = push({ kind: "tube", len: ZONE_LENGTH, color: "green", turn: 0, pitch: -0.06, bank: 0, role: "zone", question: qi });
        forks.push({
            index: qi,
            zoneS0: zone.s0,
            s: zone.s0 + zone.len,
            n,
            correct: Math.max(0, Math.min(n - 1, q.correct | 0)),
            centers: forkCenters(n),
        });
    });
    // The rainbow run-out.
    const fin = push({ kind: "tube", len: 160, color: "rainbow", turn: 0, pitch: -0.05, bank: 0, role: "finish" });

    const course = { sections, hazards, forks, length: s, finishS0: fin.s0, seed };
    course.path = buildCenterline(course);
    return course;
}

function placeHazards(sec, hazards, rand, clear = 45) {
    const open = slotsFor(sec.kind);
    const count = sec.kind === "ribbon" ? 1 + Math.floor(rand() * 2) : 1 + Math.floor(rand() * 3);
    // Keep `clear` units clear at the start (where a fall respawns you; more after a
    // junction) and 50 at the end.
    const end = sec.s0 + sec.len - 50;
    if (end - (sec.s0 + clear) < 20) return;
    const span = (end - (sec.s0 + clear)) / count;
    for (let i = 0; i < count; i++) {
        // One hazard per stretch of the section, somewhere inside it.
        const at = sec.s0 + clear + i * span + rand() * Math.max(0, span - 30);
        if (at + 20 > end) break;
        if (rand() < 0.55) {
            const len = 10 + Math.floor(rand() * 7);
            let slots = open;
            if (sec.kind === "tube") {
                // A tube never has a full gap: a hole across part of it, so you steer or jump.
                const start = Math.floor(rand() * SLOTS);
                const w = 4 + Math.floor(rand() * 4);
                slots = Array.from({ length: w }, (_, k) => ((start + k) % SLOTS) - 5);
            }
            hazards.push({ type: "gap", s0: at, s1: at + len, slots });
        } else {
            const m = open[Math.floor(rand() * open.length)];
            hazards.push({ type: "boost", s0: at, s1: at + 14, slots: [m] });
        }
    }
}

export function sectionAt(course, s) {
    const secs = course.sections;
    for (let i = secs.length - 1; i >= 0; i--) if (s >= secs[i].s0) return secs[i];
    return secs[0];
}

function buildCenterline(course) {
    const n = Math.ceil(course.length / STEP) + 1;
    const points = new Array(n), tangents = new Array(n), banks = new Array(n);
    let p = [0, 0, 0], yaw = 0, pitch = 0;
    const forkAt = new Map(course.forks.map((f) => [Math.round(f.s / STEP), f]));
    let bend = null; // { from, to, i0 } while leaving a junction
    for (let i = 0; i < n; i++) {
        const s = i * STEP;
        const sec = sectionAt(course, s);
        const local = (s - sec.s0) / sec.len;
        // Ease the bank in and out so sections join smoothly.
        const bank = sec.bank * Math.sin(Math.PI * Math.min(1, Math.max(0, local)));
        const fork = forkAt.get(i);
        if (fork) {
            // The correct branch is the course: it turns toward its wall the
            // same way branchPath() turns the wrong ones.
            const t0 = headingVec(yaw, pitch);
            const fr = frameFor(t0, 0);
            bend = { from: t0, to: bendToward(t0, fr, fork.centers[fork.correct], BRANCH_BEND * 1.6), i0: i };
        }
        let t;
        if (bend) {
            const u = Math.min(1, (i - bend.i0) / 8);
            t = norm(add(scale(bend.from, 1 - u), scale(bend.to, u)));
            if (u >= 1) {
                yaw = Math.atan2(t[0], -t[2]);
                pitch = Math.max(-0.45, Math.min(0.3, Math.asin(Math.max(-1, Math.min(1, t[1])))));
                bend = null;
            }
        } else {
            yaw += (sec.turn / sec.len) * STEP * Math.sin(Math.PI * local) * 1.5;
            pitch += (sec.pitch - pitch) * 0.04;
            t = headingVec(yaw, pitch);
        }
        points[i] = p;
        tangents[i] = t;
        banks[i] = bank;
        p = add(p, scale(t, STEP));
    }
    return { points, tangents, banks };
}

// Position and frame on the course at s (linear between samples).
export function sampleCourse(course, s) {
    const { points, tangents, banks } = course.path;
    const f = Math.max(0, Math.min(points.length - 1.0001, s / STEP));
    const i = Math.floor(f), u = f - i;
    const lerp = (a, b) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
    const pos = lerp(points[i], points[i + 1]);
    const tan = norm(lerp(tangents[i], tangents[i + 1]));
    const bank = banks[i] + (banks[i + 1] - banks[i]) * u;
    return { pos, ...frameFor(tan, bank) };
}

// A wrong branch: from the junction, turning toward its wall, then straight.
export function branchPath(course, fork, k) {
    const j = sampleCourse(course, fork.s);
    const n = Math.ceil(BRANCH_LENGTH / STEP) + 1;
    const points = [], tangents = [], banks = [];
    let p = j.pos;
    const t0 = j.tangent;
    const target = bendToward(t0, j, fork.centers[k], BRANCH_BEND * 1.6);
    for (let i = 0; i < n; i++) {
        const u = Math.min(1, i / 8);
        const t = norm(add(scale(t0, 1 - u), scale(target, u)));
        points.push(p); tangents.push(t); banks.push(0);
        p = add(p, scale(t, STEP));
    }
    return { points, tangents, banks, length: (n - 1) * STEP };
}

// ── Hazards and the rider ───────────────────────────────────────────────

export function hazardAt(course, s, theta, type) {
    const m = slotOf(theta);
    return course.hazards.find((h) => h.type === type && s >= h.s0 && s <= h.s1 && h.slots.includes(m)) || null;
}

export function hasPanel(course, s, theta) {
    const sec = sectionAt(course, s);
    if (Math.abs(wrapAngle(theta)) > edgeLimit(sec.kind)) return false;
    return !hazardAt(course, s, theta, "gap");
}

// The board the scene draws is about 1.7 long and 0.62 wide. The rider is held up
// by any panel under any part of it, and falls only once the whole board is over
// the void (or off the edge), so the fall, the damage and what's on screen agree.
export const BOARD_HALF_LEN = 0.85;
export const BOARD_HALF_ANGLE = 0.31 / TUBE_RADIUS;   // radians round the tube
export function isSupported(course, s, theta) {
    for (const ds of [0, -BOARD_HALF_LEN, BOARD_HALF_LEN]) {
        for (const dt of [0, -BOARD_HALF_ANGLE, BOARD_HALF_ANGLE]) {
            if (hasPanel(course, s + ds, theta + dt)) return true;
        }
    }
    return false;
}

// Where the scene cuts [s0, s1] into rings of about `ring` units. `cuts` are
// places a ring must start or end (the edges of gaps and sections), so what is
// drawn as a gap or a section is exactly what the rules treat as one. Ring i
// spans out[i]..out[i+1].
export function ringEdges(s0, s1, cuts = [], ring = 6) {
    const pts = [s0];
    for (const c of [...cuts].sort((a, b) => a - b)) if (c > pts.at(-1) + 1e-6 && c < s1 - 1e-6) pts.push(c);
    pts.push(s1);
    const out = [s0];
    for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1];
        const n = Math.max(1, Math.round((b - a) / ring));
        for (let i = 1; i <= n; i++) out.push(a + ((b - a) * i) / n);
    }
    return out;
}

export function createRider(physics = DEFAULT_PHYSICS) {
    return { s: 0, theta: 0, h: 0, vh: 0, v: 0, boostT: 0, falling: 0, respawnS: 0, physics: { ...DEFAULT_PHYSICS, ...physics } };
}

// One step on the main course. input: { left, right, jump, brake }.
// Returns an event: null | "boost" | "jump" | "fall" | "land".
export function stepRider(r, course, input, dt) {
    const P = r.physics;
    if (r.falling > 0) return null;
    let event = null;
    const target = input.brake ? P.topSpeed * P.brake : P.topSpeed;
    if (r.boostT > 0) {
        r.boostT = Math.max(0, r.boostT - dt);
        r.v = Math.max(r.v, P.topSpeed * P.boost);
    } else if (r.v < target) {
        r.v = Math.min(target, r.v + P.accel * dt);
    } else {
        r.v = Math.max(target, r.v - P.accel * 1.5 * dt);
    }
    const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    r.theta = wrapAngle(r.theta + steer * P.turn * dt);
    if (input.jump && r.h <= 0) { r.vh = P.jump; event = "jump"; }
    if (r.h > 0 || r.vh > 0) {
        r.h += r.vh * dt;
        r.vh -= P.gravity * dt;
        if (r.h <= 0) { r.h = 0; r.vh = 0; event = event || "land"; }
    }
    r.s += r.v * dt;
    if (r.h <= 0) {
        if (!isSupported(course, r.s, r.theta)) { r.falling = 1; return "fall"; }
        if (hazardAt(course, r.s, r.theta, "boost") && r.boostT <= 0) { r.boostT = 0.9; event = "boost"; }
    }
    return event;
}

// Back on the course after a fall: the start of the section (or, for a
// question, the start of its zone), facing the bottom, slow.
export function respawnPoint(course, s, forkIndex = null) {
    if (forkIndex != null) return course.forks[forkIndex].zoneS0;
    const sec = sectionAt(course, s);
    return sec.s0 + 2;
}

export function respawn(r, s) {
    r.s = s; r.theta = 0; r.h = 0; r.vh = 0; r.v = r.physics.topSpeed * 0.4; r.boostT = 0; r.falling = 0;
}

// ── Questions ──────────────────────────────────────────────────────────

// QUESTION: … then ANSWER: lines, the right one marked with a leading *.
// Up to `max` questions; each needs 2–4 answers with exactly one marked.
export function parseLogicDive(text, max = 3) {
    const out = [];
    let cur = null;
    const flush = () => {
        if (!cur) return;
        const marked = cur.answers.filter((a) => a.ok).length;
        if (cur.q && cur.answers.length >= 2 && marked === 1) {
            const answers = cur.answers.slice(0, 4);
            const correct = answers.findIndex((a) => a.ok);
            if (correct >= 0) out.push({ q: cur.q, answers: answers.map((a) => a.text), correct });
        }
        cur = null;
    };
    // Models dress the lines up: **bold** labels, list bullets, a
    // "(correct)" or ✓ instead of the star, a reasoning block first. A single
    // * before ANSWER (or its text) marks the right one; ** is only bold.
    const body = String(text || "").replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1>/gi, "");
    const RIGHT = /\s*(?:\((?:correct|right|true)\)|\[(?:correct|right)\]|[✓✔]|<-+\s*correct)\s*/i;
    for (const raw of body.split(/\r?\n/)) {
        let s = raw.trim().replace(/^(?:[-•>]+|\d+[.)])\s+/, "");
        const lead = (s.match(/^\*+/) || [""])[0].length;
        s = s.replace(/^\*+\s*/, "");
        let m = s.match(/^(?:QUESTION|Q)\s*\d*\s*\**\s*[:：]\s*\**\s*(.+)$/i);
        if (m) { flush(); cur = { q: clean(m[1]), answers: [] }; continue; }
        m = s.match(/^(?:ANSWER|ANS|A)\s*\d*\s*(\**)\s*[:：]\s*(\**)\s*(.+)$/i);
        if (m && cur) {
            let t = m[3].trim();
            const lone = (n) => n % 2 === 1;
            let ok = lone(lead) || (lead === 0 && (lone(m[1].length) || lone(m[2].length)));
            if (/^\*(?!\*)/.test(t)) ok = true;
            if (RIGHT.test(t)) { ok = true; t = t.replace(RIGHT, " "); }
            t = clean(t.replace(/^\*+\s*/, "").replace(/\s*\*+$/, ""));
            if (t) cur.answers.push({ text: t, ok });
        }
    }
    flush();
    return out.slice(0, max);
}

function clean(s) {
    return String(s || "").replace(/\*\*/g, "").replace(/^["“]|["”]$/g, "").trim();
}

// `/logicdive q1=… a1=*right|wrong` → the same shape.
// Up to `max` questions (Logic Dive 3, Psyche Taxi 4).
export function questionsFromArgs(args = {}, max = 3) {
    const out = [];
    for (let i = 1; i <= max; i++) {
        const q = String(args[`q${i}`] || "").trim();
        const a = String(args[`a${i}`] || "").split("|").map((x) => x.trim()).filter(Boolean);
        if (!q || a.length < 2) continue;
        let correct = a.findIndex((x) => x.startsWith("*"));
        if (correct < 0) correct = 0;
        out.push({ q, answers: a.map((x) => x.replace(/^\*+\s*/, "")).slice(0, 4), correct: Math.min(correct, 3) });
    }
    return out;
}

// DR2 Chapter 2's Logic Dive, for `/logicdive test`.
export const SAMPLE_QUESTIONS = [
    { q: "When did the killer arrive at the beach house?", answers: ["Before Hiyoko arrived", "After Hiyoko arrived"], correct: 0 },
    { q: "When did the killer leave the beach house?", answers: ["Before Hiyoko left", "After Hiyoko left"], correct: 1 },
    { q: "Where was the killer hiding while Hiyoko was unconscious?", answers: ["The beach", "Beach house"], correct: 1 },
];

export function fmtDiveTime(ms) {
    const t = Math.max(0, Math.round(ms));
    const m = Math.floor(t / 60000), s = Math.floor((t % 60000) / 1000), x = t % 1000;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}:${String(x).padStart(3, "0")}`;
}

export const DEFAULT_LOGIC_DIVE_PROMPT = `You are writing a Danganronpa-style Logic Dive for a class trial: {{count}} multiple-choice questions that, answered in order, walk {{playerName}} one step at a time toward the next deduction (like "When did the killer arrive?" then "When did the killer leave?" then "Where was the killer hiding?").

Topic: {{topic}}
Goal: {{goal}}
Suspects: {{suspects}}{{caseTruth}}{{extraContext}}

Rules:
- Each question is short (under 70 characters) and builds on the one before.
- Each has 2 or 3 answers, each under 28 characters. Exactly one is right: put a * before its ANSWER.
- The wrong answers must be plausible.
- Output only these lines, nothing else:

QUESTION: ...
*ANSWER: ...
ANSWER: ...
(and so on for each question)`;
