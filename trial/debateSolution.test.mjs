import { buildSolvePrompt, matchBullet, parseSolution, bulletMatches, isCorrectShot, buildPlanPrompt, parsePlan } from "./debateSolution.js";

function assert(cond, msg) { if (!cond) throw new Error(msg); }

const bullets = [
    { id: 1, title: "Marker Stone", description: "A stone used as a marker." },
    { id: 2, title: "Iron Cage", description: "The cage over the body." },
    { id: 3, title: "Iron Cage Key", description: "Opens the cage." },
    { id: 4, title: "Korekiyo's Account", description: "He says he never left." },
];
const points = [
    { key: "s0", speaker: "Kaito", statement: "The [[door was locked]]!", weakText: "door was locked", kind: "refute" },
    { key: "s1", speaker: "Maki", statement: "He ((left early)).", weakText: "left early", kind: "agree" },
];

// Prompt lists both points and the evidence.
{
    const p = buildSolvePrompt({ points, bullets, contextLines: "YOU: hi" });
    assert(p.includes("s0 [weak point]") && p.includes("s1 [AGREEMENT point]") && p.includes("Iron Cage Key: Opens the cage."), "prompt content");
}

// Bullet matching.
assert(matchBullet("Iron Cage", bullets).id === 2, "exact");
assert(matchBullet("iron  cage", bullets).id === 2, "case/space");
assert(matchBullet("korekiyos account", bullets).id === 4, "punctuation");
assert(matchBullet("Marker", bullets).id === 1, "unique prefix");
assert(matchBullet("Iron", bullets) === null, "ambiguous prefix rejected");
assert(matchBullet("Dog Statue", bullets) === null, "unknown rejected");
assert(matchBullet("", bullets) === null, "empty");

// Parsing replies.
{
    const a = parseSolution('Sure!\n```json\n{"point": "s0", "bullet": "Iron Cage", "reason": "The cage was lifted."}\n```', points, bullets);
    assert(a && a.key === "s0" && a.bulletId === 2 && a.reason.startsWith("The cage"), "json in fences");
    assert(parseSolution('{"point":"s9","bullet":"Iron Cage"}', points, bullets) === null, "unknown point");
    assert(parseSolution('{"point":"s1","bullet":"Iron"}', points, bullets) === null, "ambiguous bullet");
    assert(parseSolution("no json here", points, bullets) === null, "junk");
    const b = parseSolution('text {"point": "S1", "bullet": "marker stone", "reason": "has a } brace"} more', points, bullets);
    assert(b && b.key === "s1" && b.bulletId === 1, "lenient key + brace in string");
}

// Shot checks.
{
    const sol = { key: "s0", bulletId: 2, bulletTitle: "Iron Cage" };
    assert(isCorrectShot(sol, "s0", bullets[1]), "right point, right bullet");
    assert(!isCorrectShot(sol, "s1", bullets[1]), "wrong point");
    assert(!isCorrectShot(sol, "s0", bullets[0]), "wrong bullet");
    assert(!isCorrectShot(null, "s0", bullets[1]), "no solution");
    assert(bulletMatches({ title: "iron cage" }, { bulletId: null, bulletTitle: "Iron Cage" }), "title fallback");
}

// Absorb answers.
{
    const a = parseSolution('{"point": "s0", "absorb": "s1", "reason": "Maki said so."}', points, bullets);
    assert(a && a.absorbKey === "s1" && a.key === "s0", "absorb parsed");
    assert(parseSolution('{"point": "s0", "absorb": "s0"}', points, bullets) === null, "absorb from itself rejected");
    const sol = { key: "s0", absorbKey: "s1" };
    assert(isCorrectShot(sol, "s0", { title: "left early", isTemporary: true, sourceKey: "s1" }), "absorbed from the right point");
    assert(!isCorrectShot(sol, "s0", { title: "x", isTemporary: true, sourceKey: "s2" }), "absorbed from the wrong point");
    assert(!isCorrectShot(sol, "s0", bullets[1]), "a real bullet doesn't do when absorbing is the answer");
    assert(!isCorrectShot(sol, "s0", { title: "lie", isTemporary: true, isLie: true, sourceKey: "s1" }), "lies never count");
    assert(!isCorrectShot({ key: "s0", bulletId: 2, bulletTitle: "Iron Cage" }, "s0", { title: "Iron Cage", isTemporary: true }), "absorbed copy isn't the bullet");
}

// Plan first.
{
    const p = buildPlanPrompt({ game: "nsd", count: 5, speakers: ["Kaito"], bullets, contextLines: "x" });
    assert(p.includes("5 statements") && p.includes("absorbFrom") && p.includes("Iron Cage"), "nsd plan prompt");
    assert(!buildPlanPrompt({ game: "mpd", count: 4, bullets }).includes("absorbFrom"), "mpd plan has no absorb");
    const a = parsePlan('{"target": 3, "claim": "The door was locked.", "bullet": "iron cage"}', { count: 5, bullets });
    assert(a && a.targetIdx === 2 && a.mode === "bullet" && a.bulletId === 2, "bullet plan");
    const b = parsePlan('{"target": 4, "claim": "He was alone.", "absorbFrom": 1, "truth": "Maki saw him."}', { count: 5, bullets });
    assert(b && b.mode === "absorb" && b.absorbIdx === 0 && b.targetIdx === 3, "absorb plan");
    assert(parsePlan('{"target": 9, "claim": "x", "bullet": "Iron Cage"}', { count: 5, bullets }) === null, "target out of range");
    assert(parsePlan('{"target": 2, "claim": "x", "bullet": "Dog Statue"}', { count: 5, bullets }) === null, "unknown bullet");
    assert(parsePlan('{"target": 2, "claim": "x", "absorbFrom": 2, "truth": "y"}', { count: 5, bullets }) === null, "absorb from target");
    assert(parsePlan('{"target": 2, "claim": "x", "absorbFrom": 1, "truth": "y"}', { count: 5, bullets, allowAbsorb: false }) === null, "absorb not allowed");
}

console.log("debateSolution tests passed");
