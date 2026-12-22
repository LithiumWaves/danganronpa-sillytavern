// Psyche Taxi (V3): the rules, with no DOM and no Three.js.
// vfx/psycheTaxiScene.js draws it; vfx/psycheTaxi.js runs it.
//
// From the wiki (Class Trials/Danganronpa V3) and V3 Chapter 5 footage:
// the player drives a taxi down a lonely road, picking up letter cubes that
// spell out a question a few letters at a time. Hitting the road edge or
// another car costs Influence. When the question is complete ("Thinking
// Time"), passengers stand across the road, each holding an answer; the
// player drives into the right one and she rides along. Then NEXT QUESTION
// signs, a new scene, the next question. Three questions (two to four in
// the chapters), a 7:00 limit.
//
// Skills: Clear Mind (more letters per cube), Twin Six (a faster car),
// Spacewalk (less shock when you hit something).
//
// The car is at (s, x): s is the distance along the road, x the place
// across it, -1 at the left edge and 1 at the right. Lanes are at x = ±0.5.

export const ROAD_HALF = 7;          // world units from the centre to an edge
export const STEP = 4;               // centreline sample spacing
export const ROAD_LENGTH = 40000;    // long enough for the whole time limit
export const CAR_HALF_W = 1.0;       // world units
export const CAR_HALF_L = 2.2;
export const KMH = 3.5;              // km/h shown per unit/s
export const CUBE_EVERY = 64;        // units between rows of letter cubes
export const TRAFFIC_EVERY = [150, 260];
// The Thinking Time sign (from the footage): it appears a beat after the question
// turns gold, sits unlit for a second, lights up, and cuts away 5.65 s after it
// appeared. The timer stops for all of it.
export const THINK_SIGN_DELAY_S = 0.75;
export const THINK_SIGN_S = 5.65;
export const THINK_S = THINK_SIGN_DELAY_S + THINK_SIGN_S;
export const GOOD_S = 1.7;           // "Good" before the NEXT QUESTION signs
export const ZONE_AHEAD = 150;       // the passengers stand this far ahead
export const GATE_AHEAD = 140;       // the NEXT QUESTION gantry
export const WRONG_PENALTY_MS = 10000;
export const DEFAULT_TIME_S = 420;   // 07:00:000
export const DEFAULT_LIFE = 5;
export const DEFAULT_LETTERS = 2;    // per cube; Clear Mind makes it 3
export const HIT_COOLDOWN = 0.9;

export const DEFAULT_PHYSICS = Object.freeze({
    accel: 16,      // units/s²
    topSpeed: 60,   // units/s, 210 km/h
    brake: 42,
    drag: 5,        // off the gas
    turn: 1.5,      // x per second at full speed
    shock: 1,       // Spacewalk lowers it
});

// Twin Six: the better car.
export const TWIN_SIX = Object.freeze({ topSpeed: 69, accel: 22 });

export function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ── The road ───────────────────────────────────────────────────────────

// A centreline sampled every STEP units: gentle curves (a sum of slow sines
// with seeded phases) and low hills. Each sample: x, y, z, the heading
// (radians, 0 = toward -z) and a bank that leans into the curve.
export function buildRoad(seed = 1, length = ROAD_LENGTH) {
    const rand = mulberry32(seed);
    const ph = Array.from({ length: 6 }, () => rand() * Math.PI * 2);
    const n = Math.ceil(length / STEP) + 1;
    const xs = new Float32Array(n), ys = new Float32Array(n), zs = new Float32Array(n), hs = new Float32Array(n), bs = new Float32Array(n);
    let x = 0, z = 0, h = 0;
    for (let i = 0; i < n; i++) {
        const s = i * STEP;
        // Straight for the first stretch (the start line and the countdown).
        const ramp = clamp((s - 200) / 400, 0, 1);
        const curve = ramp * (
            0.0026 * Math.sin(s / 610 + ph[0]) +
            0.0018 * Math.sin(s / 260 + ph[1]) +
            0.0009 * Math.sin(s / 140 + ph[2])
        );
        const y = ramp * (6 * Math.sin(s / 520 + ph[3]) + 2.5 * Math.sin(s / 190 + ph[4]));
        h += curve * STEP;
        xs[i] = x; ys[i] = y; zs[i] = z; hs[i] = h; bs[i] = clamp(-curve * 90, -0.12, 0.12);
        x += Math.sin(h) * STEP;
        z -= Math.cos(h) * STEP;
    }
    return { xs, ys, zs, hs, bs, n, length: (n - 1) * STEP };
}

// The point at distance s: { x, y, z, h, bank }.
export function roadAt(road, s) {
    const f = clamp(s / STEP, 0, road.n - 1.001);
    const i = Math.floor(f), u = f - i;
    const L = (a) => a[i] + (a[i + 1] - a[i]) * u;
    return { x: L(road.xs), y: L(road.ys), z: L(road.zs), h: L(road.hs), bank: L(road.bs) };
}

// World position of (s, x across, up) on the road.
export function roadPos(road, s, x = 0, up = 0) {
    const p = roadAt(road, s);
    const rx = Math.cos(p.h), rz = Math.sin(p.h); // right vector
    const w = x * ROAD_HALF;
    return { x: p.x + rx * w, y: p.y + up + w * p.bank * 0.4, z: p.z + rz * w, h: p.h, bank: p.bank };
}

// ── The car ────────────────────────────────────────────────────────────

export function createCar(physics = {}) {
    return { s: 30, x: 0.5, v: 0, vx: 0, physics: { ...DEFAULT_PHYSICS, ...physics }, hitT: 0, steer: 0 };
}

// input: { left, right, gas, brake }. Returns "edge" when it hits the road
// edge, else null. Steering is weaker at low speed, as a car's is.
export function stepCar(car, input, dt) {
    const P = car.physics;
    if (input.gas) car.v += P.accel * dt * (1 - 0.55 * car.v / P.topSpeed);
    else car.v -= P.drag * dt;
    if (input.brake) car.v -= P.brake * dt;
    car.v = clamp(car.v, 0, P.topSpeed);
    const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    car.steer += (steer - car.steer) * Math.min(1, dt * 9);
    const grip = 0.35 + 0.65 * Math.min(1, car.v / (P.topSpeed * 0.6));
    car.vx = car.steer * P.turn * grip;
    car.x += car.vx * dt;
    car.s += car.v * dt;
    car.hitT = Math.max(0, car.hitT - dt);
    const lim = 1 - CAR_HALF_W / ROAD_HALF;
    if (Math.abs(car.x) > lim) {
        const side = Math.sign(car.x);
        car.x = side * (lim - 0.06);
        car.steer = -side * 0.4;
        if (car.hitT <= 0) {
            car.hitT = HIT_COOLDOWN;
            car.v *= 1 - 0.35 * P.shock;
            return "edge";
        }
    }
    return null;
}

// What a hit costs in Influence: an edge half a point, a car a full one,
// both scaled by the car's shock (Spacewalk).
export function hitCost(kind, shock = 1) {
    return (kind === "car" ? 1 : 0.5) * shock;
}

// ── The question ───────────────────────────────────────────────────────

// One slot per character. Spaces aren't slots; letters, digits and
// punctuation are, and start hidden.
export function buildSlots(question) {
    return [...String(question || "")].map((ch) => ({ ch, slot: ch.trim() !== "", shown: false }));
}

export function slotsLeft(slots) {
    return slots.reduce((n, c) => n + (c.slot && !c.shown ? 1 : 0), 0);
}

// A letter cube fills k random hidden slots. Returns their indices.
export function revealFromCube(slots, k = DEFAULT_LETTERS, rng = Math.random) {
    const hidden = [];
    slots.forEach((c, i) => { if (c.slot && !c.shown) hidden.push(i); });
    const out = [];
    for (let n = 0; n < k && hidden.length; n++) {
        const j = Math.floor(rng() * hidden.length);
        const i = hidden.splice(j, 1)[0];
        slots[i].shown = true;
        out.push(i);
    }
    return out.sort((a, b) => a - b);
}

export function cubesNeeded(slots, k = DEFAULT_LETTERS) {
    return Math.ceil(slotsLeft(slots) / Math.max(1, k));
}

// Wraps a question greedily at 30 characters a line, as the game does ("How many
// arrows did Himiko" / "give Kaito?", "Were all the arrows inside the" / "hangar
// from the start?", "Who brought the two arrows?" on one line).
export const QUESTION_WRAP = 30;
export function splitLines(text, width = QUESTION_WRAP) {
    const words = String(text || "").split(" ");
    const lines = [];
    let cur = "";
    for (const w of words) {
        if (cur && (cur + " " + w).length > width) { lines.push(cur); cur = w; } else cur = cur ? cur + " " + w : w;
    }
    if (cur || !lines.length) lines.push(cur);
    return lines;
}

// ── The answer zone ────────────────────────────────────────────────────

// Where the passengers stand across the road (x) and where each one's label
// floats (row 0 low, row 1 high), as in the footage: four answers 1 and 4
// low and outside, 2 and 3 high and inside; two side by side; three with
// the middle one on top.
export function answerLayout(n) {
    if (n <= 2) return [{ x: -0.5, row: 0 }, { x: 0.5, row: 0 }].slice(0, Math.max(1, n));
    if (n === 3) return [{ x: -0.62, row: 0 }, { x: 0, row: 1 }, { x: 0.62, row: 0 }];
    return [{ x: -0.72, row: 0 }, { x: -0.24, row: 1 }, { x: 0.24, row: 1 }, { x: 0.72, row: 0 }];
}

// Which passenger the car ran into, from the ones still standing
// (`standing`: indices), or -1.
export function pickedAnswer(carX, layout, standing) {
    let best = -1, bd = Infinity;
    for (const k of standing) {
        const d = Math.abs(layout[k].x - carX) * ROAD_HALF;
        if (d < CAR_HALF_W + 1.2 && d < bd) { bd = d; best = k; }
    }
    return best;
}

// ── A run ──────────────────────────────────────────────────────────────

// The whole game state. stepRun moves it on and returns what happened, for
// the overlay's sounds and pop-ups:
//   { type: "cube", revealed: [i…] }  { type: "hit", kind: "edge"|"car" }
//   { type: "complete" }  { type: "zone" }  { type: "answer", k, correct }
//   { type: "missed" }  { type: "gate" }  { type: "phase", q }
//   { type: "finish" }  { type: "lose", why: "time"|"influence" }
export function createRun({
    questions, seed = 1, physics = {}, letters = DEFAULT_LETTERS,
    time = DEFAULT_TIME_S, life = DEFAULT_LIFE,
} = {}) {
    const qs = (questions && questions.length ? questions : SAMPLE_QUESTIONS).slice(0, 4);
    const rng = mulberry32(seed + 77);
    const car = createCar(physics);
    const run = {
        qs, rng, car, road: buildRoad(seed),
        letters: Math.max(1, letters | 0),
        timeLeft: Math.max(20, Number(time) || DEFAULT_TIME_S) * 1000,
        time0: 0, life0: Math.max(1, life), life: Math.max(1, life),
        q: 0, phase: "letters", phaseT: 0,
        slots: buildSlots(qs[0].q),
        cubes: [], traffic: [], nextCubeS: car.s + 110, nextTrafficS: car.s + 380,
        zone: null,          // { s, layout, standing: [k…], wrongs: [k…] }
        gateS: null,
        answers: new Array(qs.length).fill(null),
        wrong: 0, hits: 0, done: false,
        rider: false,        // a passenger in the car
    };
    run.time0 = run.timeLeft;
    return run;
}

function spawnAhead(run) {
    const { car, rng } = run;
    const horizon = car.s + 420;
    if (run.phase === "letters") {
        while (run.nextCubeS < horizon) {
            const lanes = [-0.5, 0, 0.5];
            const a = lanes[Math.floor(rng() * 3)];
            run.cubes.push({ s: run.nextCubeS, x: a, taken: false, id: run.nextCubeS });
            if (rng() < 0.35) {
                const b = lanes.filter((l) => l !== a)[Math.floor(rng() * 2)];
                run.cubes.push({ s: run.nextCubeS + 12, x: b, taken: false, id: run.nextCubeS + 12 });
            }
            run.nextCubeS += CUBE_EVERY * (0.8 + rng() * 0.5);
        }
    } else {
        run.nextCubeS = Math.max(run.nextCubeS, horizon);
    }
    if (run.phase === "letters" || run.phase === "gate") {
        while (run.nextTrafficS < horizon) {
            const x = rng() < 0.5 ? -0.5 : 0.5;
            // Keep a lane clear round any cube near it.
            run.traffic.push({ s: run.nextTrafficS, x, v: run.car.physics.topSpeed * (0.42 + rng() * 0.16), id: run.nextTrafficS, hit: false });
            const [a, b] = TRAFFIC_EVERY;
            run.nextTrafficS += a + rng() * (b - a);
        }
    } else {
        run.nextTrafficS = Math.max(run.nextTrafficS, horizon);
    }
}

export function stepRun(run, input, dt) {
    const ev = [];
    if (run.done) return ev;
    const { car } = run;
    run.phaseT += dt;
    const timed = run.phase !== "think" && run.phase !== "good" && run.phase !== "finish";
    if (timed) {
        run.timeLeft -= dt * 1000;
        if (run.timeLeft <= 0) {
            run.timeLeft = 0;
            run.done = true;
            ev.push({ type: "lose", why: "time" });
            return ev;
        }
    }
    const prevS = car.s;
    if (stepCar(car, input, dt) === "edge") hit(run, "edge", ev);

    spawnAhead(run);

    // Letter cubes.
    for (const c of run.cubes) {
        if (c.taken || run.phase !== "letters") continue;
        if (Math.abs(c.s - car.s) < CAR_HALF_L + 1.2 && Math.abs(c.x - car.x) * ROAD_HALF < CAR_HALF_W + 1.0) {
            c.taken = true;
            const revealed = revealFromCube(run.slots, run.letters, run.rng);
            ev.push({ type: "cube", revealed });
            if (slotsLeft(run.slots) === 0) {
                run.phase = "think";
                run.phaseT = 0;
                ev.push({ type: "complete" });
            }
        }
    }
    // A missed cube comes back further on, so a question can always be finished.
    for (const c of run.cubes) {
        if (!c.taken && c.s < car.s - 20 && run.phase === "letters") {
            c.taken = true;
            run.nextCubeS = Math.max(run.nextCubeS, car.s + 300);
        }
    }
    run.cubes = run.cubes.filter((c) => !(c.taken && c.s < car.s - 30) && c.s > car.s - 40);
    if (run.phase !== "letters") run.cubes = run.cubes.filter((c) => c.s < car.s);

    // Traffic drives on ahead, slower than the taxi.
    for (const t of run.traffic) {
        t.s += t.v * dt;
        if (!t.hit && Math.abs(t.s - car.s) < CAR_HALF_L * 2 && Math.abs(t.x - car.x) * ROAD_HALF < CAR_HALF_W * 2 - 0.2) {
            t.hit = true;
            car.v *= 1 - 0.45 * car.physics.shock;
            car.x += Math.sign(car.x - t.x || 1) * 0.12;
            t.x += Math.sign(t.x - car.x || 1) * 0.3;
            hit(run, "car", ev);
        }
    }
    run.traffic = run.traffic.filter((t) => t.s > car.s - 60 && t.s < car.s + 900);
    if (run.done) return ev;

    // Phases.
    if (run.phase === "think" && run.phaseT >= THINK_S) {
        run.phase = "answers";
        run.phaseT = 0;
        run.traffic = run.traffic.filter((t) => t.s < car.s);
        placeZone(run, run.qs[run.q].answers.map((_, k) => k));
        ev.push({ type: "zone" });
    } else if (run.phase === "answers" && run.zone && prevS < run.zone.s && car.s >= run.zone.s) {
        const k = pickedAnswer(car.x, run.zone.layout, run.zone.standing);
        if (k < 0) {
            placeZone(run, run.zone.standing, run.zone.wrongs);
            ev.push({ type: "missed" });
        } else if (k === run.qs[run.q].correct) {
            run.answers[run.q] = k;
            run.rider = true;
            run.phase = run.q + 1 >= run.qs.length ? "finish" : "good";
            run.phaseT = 0;
            ev.push({ type: "answer", k, correct: true });
            if (run.phase === "finish") { run.done = true; ev.push({ type: "finish" }); }
        } else {
            run.wrong++;
            run.timeLeft = Math.max(0, run.timeLeft - WRONG_PENALTY_MS);
            run.life = Math.max(0, run.life - 1);
            ev.push({ type: "answer", k, correct: false });
            if (run.life <= 0) { run.done = true; ev.push({ type: "lose", why: "influence" }); return ev; }
            placeZone(run, run.zone.standing.filter((x) => x !== k), [...run.zone.wrongs, k]);
        }
    } else if (run.phase === "good" && run.phaseT >= GOOD_S) {
        run.phase = "gate";
        run.phaseT = 0;
        run.zone = null;
        run.gateS = car.s + GATE_AHEAD;
        ev.push({ type: "gate" });
    } else if (run.phase === "gate" && car.s >= run.gateS) {
        run.q++;
        run.slots = buildSlots(run.qs[run.q].q);
        run.phase = "letters";
        run.phaseT = 0;
        run.gateS = null;
        run.nextCubeS = car.s + 70;
        ev.push({ type: "phase", q: run.q });
    }
    return ev;
}

function hit(run, kind, ev) {
    run.hits++;
    run.life = Math.max(0, run.life - hitCost(kind, run.car.physics.shock));
    ev.push({ type: "hit", kind });
    if (run.life <= 0) { run.done = true; ev.push({ type: "lose", why: "influence" }); }
}

function placeZone(run, standing, wrongs = []) {
    const n = run.qs[run.q].answers.length;
    run.zone = { s: run.car.s + ZONE_AHEAD, layout: answerLayout(n), standing: [...standing], wrongs: [...wrongs] };
}

// ── Questions ──────────────────────────────────────────────────────────

// The time as mm:ss:mmm, as the HUD shows it.
export function fmtTaxiTime(ms) {
    const t = Math.max(0, Math.round(ms));
    const m = Math.floor(t / 60000), s = Math.floor((t % 60000) / 1000), x = t % 1000;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}:${String(x).padStart(3, "0")}`;
}

// An original sample case, for `/psychetaxi test`.
export const SAMPLE_QUESTIONS = [
    { q: "How many keys to the storeroom were there?", answers: ["1", "2", "3", "4"], correct: 1 },
    { q: "Was the storeroom locked all night?", answers: ["Yes", "No"], correct: 1 },
    { q: "Who had the spare key that night?", answers: ["The victim", "The nurse", "Nobody"], correct: 0 },
];

export const DEFAULT_PSYCHE_TAXI_PROMPT = `You are writing a Danganronpa V3-style Psyche Taxi for a class trial: {{count}} short questions that, answered in order, walk {{playerName}} one step at a time toward the next deduction (like "How many cups were on the table?" then "Were they all used?" then "Who washed the last one?").

Topic: {{topic}}
Goal: {{goal}}
Suspects: {{suspects}}{{caseTruth}}{{extraContext}}

Rules:
- Each question is short (under 50 characters) and builds on the one before.
- Each has 2 to 4 answers, each under 24 characters: a name, a number, yes/no, a place or a short phrase. Exactly one is right: put a * before its ANSWER.
- The wrong answers must be plausible.
- Output only these lines, nothing else:

QUESTION: ...
*ANSWER: ...
ANSWER: ...
(and so on for each question)`;
