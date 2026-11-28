import { buildSolvePrompt, matchBullet, parseSolution, bulletMatches, isCorrectShot } from "./debateSolution.js";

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

console.log("debateSolution tests passed");
