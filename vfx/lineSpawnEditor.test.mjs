import { parseImportedSpawns, spawnWarnings } from "./lineSpawnEditor.js";
import { SPAWN_TEMPLATES } from "../trial/lineSpawns.js";
function assert(c, m) { if (!c) throw new Error(m); }

const one = parseImportedSpawns(JSON.stringify({ id: "x", name: "A", modes: ["rs"], enter: [{ t: 0 }] }));
assert(one.length === 1 && one[0].id.startsWith("user:") && one[0].modes[0] === "rs" && !("builtin" in one[0]), "single");
const many = parseImportedSpawns({ lineSpawns: [{ id: "user:a", enter: [] }, { id: "user:a", exit: [{ t: 100 }] }, { junk: 1 }] });
assert(many.length === 2 && many[1].id !== "user:a", "list, dupes renamed, junk dropped");
let threw = false; try { parseImportedSpawns("{"); } catch { threw = true; }
assert(threw, "bad json throws");

for (const t of SPAWN_TEMPLATES) assert(!spawnWarnings(t).length, `${t.id} has no warnings`);
assert(spawnWarnings({ enter: [{ t: 0, x: 0.9 }] }).some((w) => /off screen/.test(w)), "off-screen warned");
assert(spawnWarnings({ enter: [{ t: 0, opacity: 0 }] }).some((w) => /invisible/.test(w)), "invisible warned");
assert(spawnWarnings({ enter: [{ t: 0 }] }).some((w) => /No exit/.test(w)), "no exit warned");
console.log("lineSpawnEditor tests passed");
