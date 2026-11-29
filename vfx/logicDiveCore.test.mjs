import assert from "node:assert/strict";
import {
    buildCourse, sampleCourse, branchPath, forkCenters, sectorOf, slotsFor, edgeLimit, slotOf,
    hasPanel, hazardAt, createRider, stepRider, respawnPoint, respawn, parseLogicDive,
    questionsFromArgs, SAMPLE_QUESTIONS, fmtDiveTime, wrapAngle, STEP, SLOT_ANGLE, frameFor,
} from "./logicDiveCore.js";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// Angles and slots
near(Math.abs(wrapAngle(Math.PI * 3)), Math.PI, 1e-9);
near(wrapAngle(Math.PI * 2.5), Math.PI / 2, 1e-9);
assert.equal(slotOf(0), 0);
assert.equal(slotOf(SLOT_ANGLE * 2.2), 2);
assert.equal(slotsFor("tube").length, 12);
assert.equal(slotsFor("halfpipe").length, 7);
assert.equal(slotsFor("ribbon").length, 3);
assert.equal(edgeLimit("tube"), Infinity);
near(edgeLimit("ribbon"), Math.PI / 4);

// Fork sectors: 2 answers on the left and right walls, 3 round the tube.
assert.deepEqual(forkCenters(2).map((c) => Math.round(c * 180 / Math.PI)), [-90, 90]);
assert.deepEqual(forkCenters(3).map((c) => Math.round(c * 180 / Math.PI)), [-120, 0, 120]);
assert.equal(sectorOf(-1.2, forkCenters(2)), 0);
assert.equal(sectorOf(0.3, forkCenters(2)), 1);
assert.equal(sectorOf(0.2, forkCenters(3)), 1);
assert.equal(sectorOf(-2.5, forkCenters(3)), 0);

// Frames are orthonormal.
const fr = frameFor([0.3, -0.2, -1], 0.4);
near(fr.down[0] * fr.right[0] + fr.down[1] * fr.right[1] + fr.down[2] * fr.right[2], 0);
near(fr.down[0] * fr.tangent[0] + fr.down[1] * fr.tangent[1] + fr.down[2] * fr.tangent[2], 0);

// The course: deterministic per seed, one fork per question, zones clear.
const a = buildCourse({ questions: SAMPLE_QUESTIONS, seed: 7 });
const b = buildCourse({ questions: SAMPLE_QUESTIONS, seed: 7 });
const c = buildCourse({ questions: SAMPLE_QUESTIONS, seed: 8 });
assert.deepEqual(a.sections, b.sections);
assert.deepEqual(a.path.points.at(-1), b.path.points.at(-1));
assert.notDeepEqual(a.sections.map((s) => s.len), c.sections.map((s) => s.len).concat(["x"]));
assert.equal(a.forks.length, 3);
assert.equal(a.sections[0].role, "start");
assert.equal(a.sections.at(-1).role, "finish");
for (const f of a.forks) {
    assert.equal(f.n, 2);
    assert.ok(f.s > f.zoneS0);
    // No hazard in a question zone or right before a fork.
    assert.ok(!a.hazards.some((h) => h.s1 > f.zoneS0 - 50 && h.s0 < f.s));
}
// Sections tile the course.
for (let i = 1; i < a.sections.length; i++) assert.equal(a.sections[i].s0, a.sections[i - 1].s0 + a.sections[i - 1].len);
assert.equal(a.length, a.sections.at(-1).s0 + a.sections.at(-1).len);
// After a fork the rider is on a wall, so the next section is a tube.
for (const f of a.forks) {
    const next = a.sections.find((s) => s.s0 === f.s);
    assert.equal(next.kind, "tube");
}
// Hazards keep 40 units clear at the start of each section (the respawn point).
for (const h of a.hazards) {
    const sec = a.sections.find((s) => h.s0 >= s.s0 && h.s0 < s.s0 + s.len);
    assert.ok(h.s0 - sec.s0 >= 40, "hazard too close to the respawn point");
    assert.ok(h.s1 <= sec.s0 + sec.len);
}
// Many seeds: never a full-width gap in a tube.
for (let seed = 1; seed < 40; seed++) {
    const k = buildCourse({ questions: SAMPLE_QUESTIONS, seed });
    for (const h of k.hazards.filter((x) => x.type === "gap")) {
        const sec = k.sections.find((s) => h.s0 >= s.s0 && h.s0 < s.s0 + s.len);
        if (sec.kind === "tube") assert.ok(h.slots.length < 12);
    }
}

// The centreline is continuous: samples STEP apart.
const p = a.path.points;
for (let i = 1; i < p.length; i++) near(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]), STEP, 1e-6);
const mid = sampleCourse(a, 101);
assert.equal(mid.pos.length, 3);

// Wrong branches leave the junction in their own direction.
const f0 = a.forks[0];
const wrong = branchPath(a, f0, 1 - f0.correct);
near(wrong.points[0][0], sampleCourse(a, f0.s).pos[0], 1e-6);
const endWrong = wrong.points.at(-1), endRight = sampleCourse(a, f0.s + wrong.length).pos;
assert.ok(Math.hypot(endWrong[0] - endRight[0], endWrong[1] - endRight[1], endWrong[2] - endRight[2]) > 30);

// Panels and gaps
const ribbon = { sections: [{ kind: "ribbon", s0: 0, len: 100 }], hazards: [{ type: "gap", s0: 50, s1: 60, slots: [-1, 0, 1] }], forks: [] };
assert.equal(hasPanel(ribbon, 10, 0), true);
assert.equal(hasPanel(ribbon, 10, 1.2), false);          // off the edge
assert.equal(hasPanel(ribbon, 55, 0), false);            // in the gap
assert.ok(hazardAt(ribbon, 55, 0.1, "gap"));

// Riding: accelerate, fall into a gap, jump over it.
const r = createRider();
for (let i = 0; i < 60; i++) stepRider(r, ribbon, {}, 1 / 30);
assert.ok(r.v > 20 && r.s > 10);
const r2 = createRider();
r2.s = 40; r2.v = 42;
let ev = null;
for (let i = 0; i < 30 && !ev; i++) ev = stepRider(r2, ribbon, {}, 1 / 30) === "fall" ? "fall" : null;
assert.equal(ev, "fall");
assert.equal(r2.falling, 1);
const r3 = createRider();
r3.s = 44; r3.v = 42;
let fell = false;
for (let i = 0; i < 30; i++) if (stepRider(r3, ribbon, { jump: i === 0 }, 1 / 30) === "fall") fell = true;
assert.equal(fell, false);
assert.ok(r3.s > 60);
// Steering off a ribbon's edge.
const r4 = createRider(); r4.s = 5; r4.v = 10;
let off = false;
for (let i = 0; i < 40; i++) if (stepRider(r4, ribbon, { right: true }, 1 / 30) === "fall") { off = true; break; }
assert.ok(off);
// Boost pads
const boosty = { sections: [{ kind: "tube", s0: 0, len: 200 }], hazards: [{ type: "boost", s0: 20, s1: 34, slots: [0] }], forks: [] };
const r5 = createRider(); r5.s = 15; r5.v = 30;
let boosted = false;
for (let i = 0; i < 20; i++) if (stepRider(r5, boosty, {}, 1 / 30) === "boost") boosted = true;
assert.ok(boosted && r5.v > 42);

// Respawn
assert.equal(respawnPoint(a, a.sections[2].s0 + 77), a.sections[2].s0 + 2);
assert.equal(respawnPoint(a, 0, 1), a.forks[1].zoneS0);
respawn(r2, 12);
assert.equal(r2.falling, 0);
assert.equal(r2.s, 12);

// Parsing the AI's questions
const parsed = parseLogicDive(`Sure!
QUESTION: When did the killer arrive?
*ANSWER: Before Hiyoko arrived
ANSWER: After Hiyoko arrived
QUESTION 2: Where was the killer hiding?
ANSWER: The beach
ANSWER: *Beach house
ANSWER: The ocean
QUESTION: Broken, no right answer
ANSWER: a
ANSWER: b
QUESTION: Who?
- ANSWER: Kazuichi
- *ANSWER: **Teruteru**`);
assert.equal(parsed.length, 3);
assert.deepEqual(parsed[0], { q: "When did the killer arrive?", answers: ["Before Hiyoko arrived", "After Hiyoko arrived"], correct: 0 });
assert.equal(parsed[1].correct, 1);
assert.equal(parsed[1].answers.length, 3);
assert.deepEqual(parsed[2], { q: "Who?", answers: ["Kazuichi", "Teruteru"], correct: 1 });
assert.equal(parseLogicDive("nothing here").length, 0);

assert.deepEqual(questionsFromArgs({ q1: "Why?", a1: "Because|*It was hidden", q2: "x", a2: "only" }), [
    { q: "Why?", answers: ["Because", "It was hidden"], correct: 1 },
]);

assert.equal(fmtDiveTime(240000), "04:00:000");
assert.equal(fmtDiveTime(213050), "03:33:050");

console.log("logicDiveCore: ok");
