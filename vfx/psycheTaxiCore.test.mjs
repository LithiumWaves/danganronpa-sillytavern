import assert from "node:assert/strict";
import {
    buildRoad, roadAt, roadPos, createCar, stepCar, hitCost, buildSlots, slotsLeft, revealFromCube, cubesNeeded,
    splitLines, answerLayout, pickedAnswer, createRun, stepRun, fmtTaxiTime, mulberry32,
    DEFAULT_PHYSICS, TWIN_SIX, ROAD_HALF, CAR_HALF_W, KMH, SAMPLE_QUESTIONS, THINK_S, GOOD_S, WRONG_PENALTY_MS,
    DEFAULT_PSYCHE_TAXI_PROMPT,
} from "./psycheTaxiCore.js";
import { parseLogicDive, questionsFromArgs } from "./logicDiveCore.js";

// Road: deterministic, straight at the start, continuous.
{
    const a = buildRoad(5), b = buildRoad(5);
    assert.equal(a.n, b.n);
    assert.equal(roadAt(a, 1234).x, roadAt(b, 1234).x);
    assert.equal(roadAt(a, 100).h, 0);
    const p = roadAt(a, 3000), q = roadAt(a, 3001);
    assert.ok(Math.hypot(p.x - q.x, p.z - q.z) < 1.5);
    const r = roadPos(a, 0, 1);
    assert.ok(Math.abs(r.x - ROAD_HALF) < 1e-6);
}

// Car: accelerates to the top speed (210 km/h), Twin Six to 240.
{
    const car = createCar();
    for (let i = 0; i < 2000; i++) stepCar(car, { gas: true }, 1 / 60);
    assert.ok(Math.abs(car.v - DEFAULT_PHYSICS.topSpeed) < 0.5);
    assert.equal(Math.round(DEFAULT_PHYSICS.topSpeed * KMH), 210);
    const fast = createCar(TWIN_SIX);
    for (let i = 0; i < 2000; i++) stepCar(fast, { gas: true }, 1 / 60);
    assert.ok(fast.v > car.v + 5);
    assert.ok(Math.round(fast.physics.topSpeed * KMH) >= 240);
    const slow = createCar(); slow.v = 30;
    stepCar(slow, { brake: true }, 0.5);
    assert.ok(slow.v < 10);
}

// The edge: a hit, the car pushed back on, speed cut; Spacewalk cuts less.
{
    const hitAt = (shock) => {
        const car = createCar({ shock });
        car.v = 60; car.x = 0.8;
        let ev = null;
        for (let i = 0; i < 120 && !ev; i++) ev = stepCar(car, { right: true, gas: true }, 1 / 60);
        assert.equal(ev, "edge");
        assert.ok(Math.abs(car.x) < 1 - CAR_HALF_W / ROAD_HALF);
        return car.v;
    };
    assert.ok(hitAt(0.5) > hitAt(1));
    assert.equal(hitCost("car"), 1);
    assert.equal(hitCost("edge"), 0.5);
    assert.equal(hitCost("car", 0.5), 0.5);
}

// Slots: spaces aren't slots; cubes fill k at a time.
{
    const slots = buildSlots("Who did it?");
    assert.equal(slotsLeft(slots), 9);
    assert.equal(cubesNeeded(slots, 2), 5);
    assert.equal(cubesNeeded(slots, 3), 3);
    const rng = mulberry32(3);
    const got = revealFromCube(slots, 2, rng);
    assert.equal(got.length, 2);
    assert.ok(got.every((i) => slots[i].slot && slots[i].shown));
    let n = 0;
    while (slotsLeft(slots)) { revealFromCube(slots, 2, rng); n++; }
    assert.equal(n, 4);
    assert.deepEqual(revealFromCube(slots, 2, rng), []);
}

// Lines split at a space near the middle.
{
    assert.deepEqual(splitLines("Short one?"), ["Short one?"]);
    // As the footage wraps: at 30 characters, whole words.
    assert.deepEqual(splitLines("How many arrows did Himiko give Kaito?"), ["How many arrows did Himiko", "give Kaito?"]);
    assert.deepEqual(splitLines("Were all the arrows inside the hangar from the start?"), ["Were all the arrows inside the", "hangar from the start?"]);
    assert.deepEqual(splitLines("Who brought the two arrows?"), ["Who brought the two arrows?"]);
    assert.deepEqual(splitLines(""), [""]);
    for (const q of ["How many keys to the storeroom were there?", "Was the storeroom locked all night?"]) {
        assert.ok(splitLines(q).every((l) => l.length <= 30 || !l.includes(" ")));
        assert.equal(splitLines(q).join(" "), q);
    }
}

// Answer layouts, as in the footage.
{
    assert.deepEqual(answerLayout(2).map((p) => p.row), [0, 0]);
    assert.deepEqual(answerLayout(3).map((p) => p.row), [0, 1, 0]);
    assert.deepEqual(answerLayout(4).map((p) => p.row), [0, 1, 1, 0]);
    for (const n of [2, 3, 4]) {
        const xs = answerLayout(n).map((p) => p.x);
        assert.deepEqual([...xs].sort((a, b) => a - b), xs);
        assert.ok(xs.every((x) => Math.abs(x) < 0.85));
    }
    const L = answerLayout(4);
    assert.equal(pickedAnswer(-0.7, L, [0, 1, 2, 3]), 0);
    assert.equal(pickedAnswer(0.25, L, [0, 1, 2, 3]), 2);
    assert.equal(pickedAnswer(0.25, L, [0, 1, 3]), -1);
}

// A whole run, driven by a bot that steers to cubes and the right answer.
function drive(run, pickWrongFirst = false) {
    const evs = [];
    let wrongTried = !pickWrongFirst;
    for (let i = 0; i < 60 * 600 && !run.done; i++) {
        let target = 0.5;
        if (run.phase === "letters") {
            const c = run.cubes.filter((c) => !c.taken && c.s > run.car.s).sort((a, b) => a.s - b.s)[0];
            if (c) target = c.x;
            const t = run.traffic.find((t) => t.s > run.car.s && t.s - run.car.s < 40 && Math.abs(t.x - target) < 0.3);
            if (t && (!c || c.s > t.s)) target = -t.x;
        } else if (run.phase === "answers" && run.zone) {
            const q = run.qs[run.q];
            const k = wrongTried ? q.correct : run.zone.standing.find((x) => x !== q.correct);
            target = run.zone.layout[k].x;
        }
        const d = target - run.car.x;
        const ev = stepRun(run, { gas: true, left: d < -0.03, right: d > 0.03 }, 1 / 60);
        if (ev.some((e) => e.type === "answer")) wrongTried = true;
        evs.push(...ev);
    }
    return evs;
}
{
    const run = createRun({ seed: 9 });
    const evs = drive(run);
    assert.ok(evs.some((e) => e.type === "finish"), "the bot finishes");
    assert.deepEqual(run.answers, SAMPLE_QUESTIONS.map((q) => q.correct));
    assert.equal(evs.filter((e) => e.type === "complete").length, 3);
    assert.equal(evs.filter((e) => e.type === "phase").length, 2);
    assert.ok(run.timeLeft > 0 && run.timeLeft < run.time0);
}
{
    const run = createRun({ seed: 4 });
    const evs = drive(run, true);
    const wrong = evs.find((e) => e.type === "answer" && !e.correct);
    assert.ok(wrong, "a wrong pick");
    assert.equal(run.wrong, 1);
    assert.ok(evs.some((e) => e.type === "finish"));
}
// The timer stops for Thinking Time and "Good".
{
    const run = createRun({ seed: 2, questions: [{ q: "A?", answers: ["x", "y"], correct: 0 }, { q: "B?", answers: ["x", "y"], correct: 1 }] });
    run.phase = "think"; run.phaseT = 0;
    const t0 = run.timeLeft;
    for (let i = 0; i < 60; i++) stepRun(run, { gas: true }, 1 / 60);
    assert.equal(run.timeLeft, t0);
    for (let i = 0; i < Math.ceil(THINK_S * 60); i++) stepRun(run, { gas: true }, 1 / 60);
    assert.equal(run.phase, "answers");
    assert.ok(run.zone && run.zone.standing.length === 2);
    assert.ok(GOOD_S > 0 && WRONG_PENALTY_MS === 10000);
}
// Losing on time.
{
    const run = createRun({ seed: 1, time: 20 });
    run.timeLeft = 10;
    const ev = stepRun(run, {}, 0.1);
    assert.ok(ev.some((e) => e.type === "lose" && e.why === "time"));
}
// Losing on Influence.
{
    const run = createRun({ seed: 1, life: 1 });
    run.car.v = 60; run.car.x = 0.84;
    let lost = false;
    for (let i = 0; i < 600 && !lost; i++) lost = stepRun(run, { right: true, gas: true }, 1 / 60).some((e) => e.type === "lose");
    assert.ok(lost);
}

// Questions: four from the model's reply or the command.
{
    const text = [1, 2, 3, 4].map((i) => `QUESTION: Q${i}?\n*ANSWER: yes\nANSWER: no`).join("\n");
    assert.equal(parseLogicDive(text, 4).length, 4);
    const qs = questionsFromArgs({ q1: "a", a1: "x|*y", q4: "d", a4: "*1|2|3|4" }, 4);
    assert.equal(qs.length, 2);
    assert.equal(qs[1].correct, 0);
    assert.equal(questionsFromArgs({ q4: "d", a4: "*1|2" }).length, 0);
}

assert.equal(fmtTaxiTime(420000), "07:00:000");
assert.equal(fmtTaxiTime(394800), "06:34:800");
assert.ok(DEFAULT_PSYCHE_TAXI_PROMPT.includes("{{count}}"));
console.log("psycheTaxiCore tests passed");
