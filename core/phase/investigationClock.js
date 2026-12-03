// How an investigation ends: by hand (manual), when a countdown runs out
// (timed), or once every clue the case plan listed is found (bullets).
// Clues that turn up during play but weren't in the plan don't count.

export const INVESTIGATION_MODES = Object.freeze(["manual", "timed", "bullets"]);

export function normalizeInvestigationMode(value) {
    const v = String(value || "").trim().toLowerCase();
    return INVESTIGATION_MODES.includes(v) ? v : "manual";
}

export function clampInvestigationMinutes(value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return 20;
    return Math.max(1, Math.min(180, n));
}

export function createClock({ mode = "manual", minutes = 20 } = {}) {
    const m = normalizeInvestigationMode(mode);
    const totalMs = m === "timed" ? clampInvestigationMinutes(minutes) * 60000 : 0;
    return { mode: m, totalMs, remainingMs: totalMs };
}

// A stored clock (from a save), made safe to use.
export function normalizeClock(clock) {
    if (!clock || typeof clock !== "object") return null;
    const mode = normalizeInvestigationMode(clock.mode);
    const totalMs = Math.max(0, Number(clock.totalMs) || 0);
    const remainingMs = Math.max(0, Math.min(totalMs || Infinity, Number(clock.remainingMs) || 0));
    return { mode, totalMs, remainingMs: mode === "timed" ? remainingMs : 0 };
}

export function tickClock(clock, dtMs) {
    if (!clock || clock.mode !== "timed") return clock;
    const dt = Math.max(0, Number(dtMs) || 0);
    return { ...clock, remainingMs: Math.max(0, clock.remainingMs - dt) };
}

export function isClockExpired(clock) {
    return Boolean(clock && clock.mode === "timed" && clock.remainingMs <= 0);
}

export function formatClock(ms) {
    const total = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function countPlanClues(caseFile) {
    const clues = Array.isArray(caseFile?.clues) ? caseFile.clues : [];
    return { found: clues.filter((c) => c?.found).length, total: clues.length };
}

export function allPlanCluesFound(caseFile) {
    const { found, total } = countPlanClues(caseFile);
    return total > 0 && found === total;
}
