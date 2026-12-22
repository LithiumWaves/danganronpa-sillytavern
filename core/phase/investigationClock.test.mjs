import {
    allPlanCluesFound, clampInvestigationMinutes, createClock, formatClock,
    isClockExpired, normalizeClock, normalizeInvestigationMode, tickClock,
} from "./investigationClock.js";

function assert(cond, msg) {
    if (!cond) throw new Error(msg);
}

assert(normalizeInvestigationMode("TIMED") === "timed", "mode is case-insensitive");
assert(normalizeInvestigationMode("nope") === "manual", "unknown mode is manual");
assert(normalizeInvestigationMode(undefined) === "manual", "missing mode is manual");

assert(clampInvestigationMinutes("x") === 20, "bad minutes default to 20");
assert(clampInvestigationMinutes(0) === 1, "minutes floor at 1");
assert(clampInvestigationMinutes(999) === 180, "minutes cap at 180");

const manual = createClock({ mode: "manual", minutes: 10 });
assert(manual.totalMs === 0 && !isClockExpired(manual), "manual never expires");
assert(tickClock(manual, 99999) === manual, "manual doesn't tick");

let timed = createClock({ mode: "timed", minutes: 2 });
assert(timed.totalMs === 120000 && timed.remainingMs === 120000, "timed starts full");
timed = tickClock(timed, 1000);
assert(timed.remainingMs === 119000, "tick subtracts");
assert(formatClock(timed.remainingMs) === "01:59", "formats MM:SS");
timed = tickClock(timed, 500000);
assert(timed.remainingMs === 0 && isClockExpired(timed), "expires at 0, never below");
assert(formatClock(1) === "00:01", "partial seconds round up");

assert(normalizeClock(null) === null, "no stored clock");
const restored = normalizeClock({ mode: "timed", totalMs: 60000, remainingMs: 90000 });
assert(restored.remainingMs === 60000, "remaining clamps to total");
assert(normalizeClock({ mode: "bullets", remainingMs: 5 }).remainingMs === 0, "bullets has no time");

assert(!allPlanCluesFound(null), "no case, not done");
assert(!allPlanCluesFound({ clues: [] }), "no clues, not done");
assert(!allPlanCluesFound({ clues: [{ found: true }, { found: false }] }), "one left");
assert(allPlanCluesFound({ clues: [{ found: true }, { found: true }] }), "all found");

console.log("investigationClock tests passed");
