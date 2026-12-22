import assert from "node:assert/strict";
import {
    buildCourse, sampleCourse, branchPath, forkCenters, sectorOf, slotsFor, edgeLimit, slotOf,
    hasPanel, hazardAt, isSupported, ringEdges, BOARD_HALF_LEN, BOARD_HALF_ANGLE, createRider, stepRider, respawnPoint, respawn, parseLogicDive,
    questionsFromArgs, SAMPLE_QUESTIONS, fmtDiveTime, wrapAngle, STEP, SLOT_ANGLE, frameFor, BRANCH_LENGTH,
} from "./logicDiveCore.js";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// Angles and slots
near(Math.abs(wrapAngle(Math.PI * 3)), Math.PI, 1e-9);
near(wrapAngle(Math.PI * 2.5), Math.PI / 2, 1e-9);
assert.equal(slotOf(0), 0);
assert.equal(slotOf(SLOT_ANGLE * 2.2), 2);
assert.equal(slotOf(Math.PI * 0.97), 6);                  // straight up is slot 6 from either side
assert.equal(slotOf(-Math.PI * 0.97), 6);
assert.equal(slotOf(-SLOT_ANGLE * 5), -5);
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

// The rider falls only once the whole board is over the void.
assert.equal(isSupported(ribbon, 50.2, 0), true);                              // the nose is over the gap, the tail on the panel
assert.equal(isSupported(ribbon, 50 + BOARD_HALF_LEN + 0.05, 0), false);      // the tail has left the panel too
assert.equal(isSupported(ribbon, 60 - BOARD_HALF_LEN - 0.05, 0), false);
assert.equal(isSupported(ribbon, 60 - BOARD_HALF_LEN + 0.05, 0), true);       // the nose has reached the far side
const lim = edgeLimit("ribbon");
assert.equal(hasPanel(ribbon, 10, lim + 0.01), false);                         // the centre is off the edge...
assert.equal(isSupported(ribbon, 10, lim + 0.01), true);                       // ...but half the board is still on the panel
assert.equal(isSupported(ribbon, 10, lim + BOARD_HALF_ANGLE * 0.9), true);
assert.equal(isSupported(ribbon, 10, lim + BOARD_HALF_ANGLE + 0.01), false);
assert.equal(isSupported(ribbon, 10, -(lim + BOARD_HALF_ANGLE + 0.01)), false);
// Anything the old test called supported still is (it only got more forgiving).
for (let th = -3; th <= 3; th += 0.05) for (const x of [5, 30, 55, 80]) if (hasPanel(ribbon, x, th)) assert.ok(isSupported(ribbon, x, th));

// Ring layout for the scene: gap and section edges are always ring edges.
{
    const e = ringEdges(0, 100, [37.3, 52.9, 200, -5], 6);
    assert.equal(e[0], 0); near(e.at(-1), 100);
    for (const c of [37.3, 52.9]) assert.ok(e.some((x) => Math.abs(x - c) < 1e-9), `cut ${c}`);
    for (let i = 1; i < e.length; i++) assert.ok(e[i] > e[i - 1] && e[i] - e[i - 1] < 9);
    assert.deepEqual(ringEdges(0, 4, [], 6), [0, 4]);
    for (const seed of [1, 2, 3, 9, 21]) {
        const c = buildCourse({ questions: SAMPLE_QUESTIONS, seed });
        const cuts = [...c.hazards.filter((h) => h.type === "gap").flatMap((h) => [h.s0, h.s1]), ...c.sections.map((x) => x.s0)];
        const edges = ringEdges(0, c.length, cuts, 6);
        for (const x of cuts) if (x > 0 && x < c.length) assert.ok(edges.some((y) => Math.abs(y - x) < 1e-9), `seed ${seed} cut ${x}`);
        // So a ring is wholly inside or outside every gap: what's drawn is what the rules test.
        for (const h of c.hazards.filter((q) => q.type === "gap")) {
            for (let i = 0; i < edges.length - 1; i++) {
                const a = edges[i], b = edges[i + 1];
                assert.ok(!(a < h.s0 - 1e-6 && b > h.s0 + 1e-6) && !(a < h.s1 - 1e-6 && b > h.s1 + 1e-6), `seed ${seed} ring ${a}-${b} straddles ${h.s0}-${h.s1}`);
            }
        }
    }
}

// After a question the first BRANCH_LENGTH is drawn as the answer's own plain tube, so
// the rules must have nothing there: no gap, no pad, floor under every angle.
for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]) {
    const c = buildCourse({ questions: SAMPLE_QUESTIONS, seed });
    for (const f of c.forks) {
        for (const h of c.hazards) assert.ok(h.s1 < f.s - 1 || h.s0 > f.s + BRANCH_LENGTH + 1, `seed ${seed}: hazard ${h.s0}-${h.s1} in the junction stretch at ${f.s}`);
        for (let x = f.s; x <= f.s + BRANCH_LENGTH; x += 2) for (let th = -3.1; th <= 3.1; th += 0.1) assert.ok(isSupported(c, x, th), `seed ${seed}: no floor at ${x}, ${th}`);
    }
}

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
// How models actually dress it up: bold labels, bullets, a "(correct)" or ✓
// for the right one, a reasoning block first. ** is bold, never the mark.
assert.deepEqual(parseLogicDive("**QUESTION:** Who did it?\n**ANSWER:** Kaede\n*ANSWER:* Shuichi"),
    [{ q: "Who did it?", answers: ["Kaede", "Shuichi"], correct: 1 }]);
const dressed = parseLogicDive("<think>QUESTION: x\n*ANSWER: y</think>\nQUESTION 1: When?\n- ANSWER: Night (correct)\n- ANSWER: Day\n**Question 2**: Where?\n1. Answer: Pool ✓\n2. Answer: Gym");
assert.deepEqual(dressed, [
    { q: "When?", answers: ["Night", "Day"], correct: 0 },
    { q: "Where?", answers: ["Pool", "Gym"], correct: 0 },
]);
assert.deepEqual(parseLogicDive("QUESTION: Why?\nANSWER: **Because** of x\nANSWER: *It was hidden"),
    [{ q: "Why?", answers: ["Because of x", "It was hidden"], correct: 1 }]);

assert.deepEqual(questionsFromArgs({ q1: "Why?", a1: "Because|*It was hidden", q2: "x", a2: "only" }), [
    { q: "Why?", answers: ["Because", "It was hidden"], correct: 1 },
]);

assert.equal(fmtDiveTime(240000), "04:00:000");
assert.equal(fmtDiveTime(213050), "03:33:050");

console.log("logicDiveCore: ok");
