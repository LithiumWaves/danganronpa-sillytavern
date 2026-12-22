import { findJumps, parseImportedMoves } from "./cameraMoveEditor.js";
import { BUILTIN_MOVES } from "../trial/cameraMoves.js";

function assert(c, m) { if (!c) throw new Error(m); }

// Built-ins are smooth; a fast swing without a cut is flagged; with a cut it's fine.
for (const m of BUILTIN_MOVES) assert(!findJumps(m).length, `${m.id} smooth`);
const snap = { keys: [{ t: 0, yaw: -40 }, { t: 20, yaw: 40 }] };
assert(findJumps(snap).length > 0, "snap flagged");
assert(!findJumps({ keys: [{ t: 0, yaw: -40 }, { t: 2000, yaw: 40, cut: true }] }).length, "cut allowed");

// Import: single move, list, wrapper; ids made unique and user-prefixed; junk dropped.
const one = parseImportedMoves(JSON.stringify({ id: "mine", name: "A", uses: ["intro"], keys: [{ t: 0 }] }));
assert(one.length === 1 && one[0].id.startsWith("user:") && one[0].uses[0] === "intro" && !("builtin" in one[0]), "single move");
const two = parseImportedMoves({ cameraMoves: [{ id: "user:x", keys: [{ t: 0 }] }, { id: "user:x", keys: [{ t: 0 }] }, { nope: 1 }] }, new Set());
assert(two.length === 2 && two[0].id === "user:x" && two[1].id !== "user:x", "dupes renamed, junk dropped");
const clash = parseImportedMoves([{ id: "user:x", keys: [{ t: 0 }] }], new Set(["user:x"]));
assert(clash[0].id !== "user:x", "existing id renamed");
let threw = false; try { parseImportedMoves("{not json"); } catch { threw = true; }
assert(threw, "bad json throws");

console.log("cameraMoveEditor tests passed");
