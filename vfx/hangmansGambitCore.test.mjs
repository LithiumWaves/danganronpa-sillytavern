import assert from "node:assert/strict";
import {
    normalizeAnswer, isPhraseAnswer, answerSlots, letterTargets, nextBlankIndex, nextNeededLetter,
    buildLetterPool, classicPreset, pickDr1Letter, pickDr2Wave, edgeSpawn, twinOf, circlesTouch,
    isGone, resolveCollision, mergedLetter, placeLetter,
} from "./hangmansGambitCore.js";

function seq(...vals) { let i = 0; return () => vals[i++ % vals.length]; }

// Answers
assert.equal(normalizeAnswer("  under  the-floor! "), "UNDER THE FLOOR");
assert.equal(isPhraseAnswer("CHESS PIECE"), true);
assert.equal(isPhraseAnswer("WOLF"), false);
assert.deepEqual(answerSlots("AB C").map((s) => s.space), [false, false, true, false]);
assert.deepEqual(letterTargets("AB C"), [0, 1, 3]);
assert.equal(nextBlankIndex("AB C", 2), 3);
assert.equal(nextBlankIndex("AB C", 3), -1);
assert.equal(nextNeededLetter("KILL US ALL", 4), "U");
assert.equal(nextNeededLetter("KILL US ALL", 9), null);

// Pool: every answer letter once, plus fillers that aren't in it.
const pool = buildLetterPool("CHESS PIECE", 4, seq(0.1, 0.7, 0.3, 0.9));
assert.deepEqual(pool.slice(0, 5), ["C", "H", "E", "S", "P"].concat().slice(0, 5));
assert.equal(pool.length, 6 + 4);
assert.ok(!pool.includes(" "));
assert.equal(new Set(pool).size, pool.length);

// Presets clamp the difficulty.
assert.equal(classicPreset("dr1", 9), classicPreset("dr1", 5));
assert.equal(classicPreset("dr2", 0), classicPreset("dr2", 2));
assert.equal(classicPreset("v3", 2), classicPreset("dr1", 2));

// DR1 spawns: the needed letter is guaranteed.
assert.equal(pickDr1Letter({ needed: "Q", pool: ["A", "B"], spawnsSinceNeeded: 3, guaranteeEvery: 4 }), "Q");
assert.equal(pickDr1Letter({ needed: "Q", pool: ["A"], spawnsSinceNeeded: 3, guaranteeEvery: 4, neededOnScreen: true }), "A");
assert.equal(pickDr1Letter({ needed: "Q", pool: ["A"], spawnsSinceNeeded: 0, guaranteeEvery: 4 }), "A");

// DR2 waves: twins of the needed letter, else one or two of a pool letter.
assert.deepEqual(pickDr2Wave({ needed: "Z", pool: ["A"], wavesSinceNeeded: 2, guaranteeEvery: 3 }), ["Z", "Z"]);
assert.deepEqual(pickDr2Wave({ needed: "Z", pool: ["A"], wavesSinceNeeded: 0, rng: seq(0, 0.1) }), ["A", "A"]);
assert.deepEqual(pickDr2Wave({ needed: "Z", pool: ["A"], wavesSinceNeeded: 0, rng: seq(0, 0.9) }), ["A"]);

// Edge spawns come in from outside and head inward.
const rect = { width: 1000, height: 600 };
for (let side = 0; side < 4; side++) {
    const s = edgeSpawn(rect, 100, seq(side / 4 + 0.01, 0.5, 0.5, 0.5));
    assert.equal(s.side, side);
    assert.ok(Math.abs(Math.hypot(s.vx, s.vy) - 100) < 1e-6);
    const after = { x: s.x + s.vx, y: s.y + s.vy };
    const dist = (p) => Math.hypot(p.x - 500, p.y - 300);
    assert.ok(dist(after) < dist(s), `side ${side} heads inward`);
    assert.ok(!isGone(s, rect), "a fresh spawn isn't gone");
}
const t = twinOf({ x: 0, y: 0, vx: 10, vy: 0 }, 50);
assert.deepEqual([t.x, t.y, t.vx], [0, 50, 10]);
assert.ok(!circlesTouch({ x: 0, y: 0, r: 20 }, { ...t, r: 20 }));
assert.ok(circlesTouch({ x: 0, y: 0, r: 20 }, { x: 30, y: 0, r: 20 }));
assert.ok(isGone({ x: -200, y: 10, vx: -5, vy: 0 }, rect));
assert.ok(!isGone({ x: -200, y: 10, vx: 5, vy: 0 }, rect));

// Collisions
assert.equal(resolveCollision({ letter: "A" }, { letter: "A" }), "merge");
assert.equal(resolveCollision({ letter: "A" }, { letter: "B" }), "explode");
assert.equal(resolveCollision({ letter: "A", big: true }, { letter: "B" }), "explode");
assert.equal(resolveCollision({ letter: "A", big: true }, { letter: "A" }), "absorb");
assert.equal(resolveCollision({ letter: "A", big: true }, { letter: "A", big: true }), "none");
const m = mergedLetter({ letter: "A", x: 0, y: 0, vx: 10, vy: 0 }, { letter: "A", x: 10, y: 10, vx: 10, vy: 20 }, 0.5);
assert.deepEqual(m, { letter: "A", big: true, x: 5, y: 5, vx: 5, vy: 5 });

// Placing letters
assert.deepEqual(placeLetter("AB C", 0, "a"), { ok: true, done: false, filledCount: 1, index: 0 });
assert.deepEqual(placeLetter("AB C", 1, "C"), { ok: false, done: false, filledCount: 1 });
assert.deepEqual(placeLetter("AB C", 2, "C"), { ok: true, done: true, filledCount: 3, index: 3 });
assert.equal(placeLetter("AB C", 3, "C").done, true);

console.log("hangmansGambitCore tests passed");

// The puzzle prompt and its parser
import { DEFAULT_HANGMAN_PROMPT, hangmanAnswerRules, parseHangmanPuzzle } from "./hangmansGambitCore.js";
for (const k of ["{{topic}}", "{{goal}}", "{{suspects}}", "{{caseTruth}}", "{{answerRules}}", "{{extraContext}}"]) assert.ok(DEFAULT_HANGMAN_PROMPT.includes(k), k);
assert.match(hangmanAnswerRules("v3"), /SINGLE/);
assert.match(hangmanAnswerRules("dr2"), /UNDER THE FLOOR/);
assert.deepEqual(parseHangmanPuzzle("QUESTION: What was the weapon?\nANSWER: IRON SKEWER", "dr2"), { question: "What was the weapon?", answer: "IRON SKEWER" });
assert.equal(parseHangmanPuzzle("QUESTION: What was the weapon?\nANSWER: IRON SKEWER", "v3"), null, "V3 takes the first word only, and IRON is too short");
assert.equal(parseHangmanPuzzle("QUESTION: What was it?\nANSWER: Wristwatch", "v3").answer, "WRISTWATCH");
assert.equal(parseHangmanPuzzle("QUESTION: Where?\nANSWER: under the old floor boards", "dr1"), null, "too many words");
assert.equal(parseHangmanPuzzle("QUESTION: Where?\nANSWER: <UNDER THE FLOOR>", "dr1").answer, "UNDER THE FLOOR");
assert.equal(parseHangmanPuzzle("ANSWER: WOLF", "dr1"), null);
assert.equal(parseHangmanPuzzle("QUESTION: x?\nANSWER: CAT", "dr1"), null, "too short");
console.log("hangman prompt tests passed");

// DR1's shown letters and DR2's gems
import { pickRevealed, dr2GemFor } from "./hangmansGambitCore.js";
const rev = pickRevealed("SCHIZO", seq(0.5, 0.1, 0.9, 0.3));
assert.equal(rev.length, 2);
assert.ok(!rev.includes(0), "never the first letter");
assert.deepEqual(rev, [...rev].sort((a, b) => a - b));
assert.deepEqual(pickRevealed("AB"), []);
assert.equal(pickRevealed("UNDER THE FLOOR").every((i) => "UNDER THE FLOOR"[i] !== " "), true);
assert.deepEqual(letterTargets("SCHIZO", [2, 3]), [0, 1, 4, 5]);
assert.equal(nextNeededLetter("SCHIZO", 2, [2, 3]), "Z");
assert.deepEqual(placeLetter("SCHIZO", 3, "o", [2, 3]), { ok: true, done: true, filledCount: 4, index: 5 });
assert.deepEqual(dr2GemFor("A"), { shape: "pentagon", color: "pink" });
assert.deepEqual(dr2GemFor("w"), { shape: "clover", color: "purple" });
assert.ok(dr2GemFor("Q").shape);
console.log("DR1 reveal / DR2 gem tests passed");

import { pathsClash } from "./hangmansGambitCore.js";
assert.equal(pathsClash({ x: 0, y: 0, vx: 10, vy: 0, r: 5 }, { x: 100, y: 0, vx: -10, vy: 0, r: 5 }), true, "head-on");
assert.equal(pathsClash({ x: 0, y: 0, vx: 10, vy: 0, r: 5 }, { x: 0, y: 100, vx: 10, vy: 0, r: 5 }), false, "parallel");
assert.equal(pathsClash({ x: 0, y: 0, vx: 1, vy: 0, r: 5 }, { x: 1000, y: 0, vx: -1, vy: 0, r: 5 }, 6), false, "too far to meet in time");
console.log("pathsClash tests passed");
