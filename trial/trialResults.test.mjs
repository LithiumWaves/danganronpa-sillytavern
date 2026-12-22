import {
    rankFor, scoreSegment, totalResults, mergeSegment, perfectOr, ordinalTrial, formatTimeLeft,
    formatMult, segmentsForRank, SAMPLE_SEGMENTS, normalizeSegment,
} from "./trialResults.js";

function assert(cond, msg) { if (!cond) throw new Error(msg); }
const NORMAL = { logic: { name: 'Normal', mult: 1.2 }, action: { name: 'Normal', mult: 1.2 }, coinDivisor: 200 };

// Rank thresholds.
assert(rankFor(1) === 'S' && rankFor(0.9) === 'S', 'S at 90%');
assert(rankFor(0.8) === 'A' && rankFor(0.6) === 'B' && rankFor(0.4) === 'C' && rankFor(0.1) === 'D', 'A–D');

// The clip's Details panel: a score of 3003 on Normal/Normal → 4324.
{
    // closing base 3000 + 3 from the time bonus: 3 / 1000 of the time left.
    const r = scoreSegment({ kind: 'closing', timeLeftMs: 3, timeTotalMs: 1000 }, NORMAL);
    assert(r.score === 3003, `score 3003, got ${r.score}`);
    assert(r.total === 4324, `total 4324, got ${r.total}`);
    assert(r.parts.logic.name === 'Normal' && formatMult(r.parts.logic.mult) === 'x1.2', 'details parts');
}

// The clip's payout: 74156 → 370 coins.
{
    const t = totalResults([], { ...NORMAL });
    assert(t.coins === 0 && t.rank === 'D' && t.finalScore === 0, 'empty trial');
    assert(Math.floor(74156 / NORMAL.coinDivisor) === 370, 'coin divisor');
}

// Misses, retries and V-Points move the score; a loss gets the floor.
{
    const clean = scoreSegment({ kind: 'nonStop', timeLeftMs: 150000, timeTotalMs: 300000 }, NORMAL);
    const missy = scoreSegment({ kind: 'nonStop', misses: 2, timeLeftMs: 150000, timeTotalMs: 300000 }, NORMAL);
    const vp = scoreSegment({ kind: 'nonStop', vPoints: 1, timeLeftMs: 150000, timeTotalMs: 300000 }, NORMAL);
    const lost = scoreSegment({ kind: 'nonStop', won: false }, NORMAL);
    assert(clean.score === 3500, `clean 3500, got ${clean.score}`);
    assert(missy.score === 2900, 'two misses cost 600');
    assert(vp.score === 3650, 'a V-Point adds 150');
    assert(lost.score === 600 && lost.rank === 'D', 'a loss is the floor');
}

// A failed attempt folds into the next attempt of the same kind as a retry.
{
    let list = mergeSegment([], { kind: 'nonStop', won: false, misses: 3 });
    assert(list.length === 1 && list[0].retries === 1 && !list[0].won, 'fail recorded as a retry');
    list = mergeSegment(list, { kind: 'nonStop', won: true, misses: 1, timeLeftMs: 1, timeTotalMs: 2 });
    assert(list.length === 1, 'one row');
    assert(list[0].won && list[0].retries === 1 && list[0].misses === 4, 'merged');
    list = mergeSegment(list, { kind: 'hangman', won: true });
    assert(list.length === 2 && list[1].retries === 0, 'a new kind is a new row');
    list = mergeSegment(list, { kind: 'hangman', won: true });
    assert(list.length === 3, 'two wins are two rows');
}

// Totals.
{
    const t = totalResults(SAMPLE_SEGMENTS, NORMAL, { vPointCoins: 20 });
    assert(t.rows.length === 16, '16 rows');
    assert(t.finalScore === t.rows.reduce((a, r) => a + r.total, 0), 'final = sum of totals');
    assert(t.coins === Math.floor(t.finalScore / 200) + t.vPoints * 20, 'coins with V-Points');
    assert(t.miss === SAMPLE_SEGMENTS.reduce((a, s) => a + (s.misses || 0), 0), 'miss total');
    assert(t.retry === 0, 'no retries in the sample');
}

// Forced ranks for /trialresults rank=X.
for (const r of ['S', 'A', 'B', 'C', 'D']) {
    const t = totalResults(segmentsForRank(SAMPLE_SEGMENTS, r), NORMAL);
    assert(t.rank === r, `forced ${r}, got ${t.rank}`);
}

// Text helpers.
assert(perfectOr(0) === 'PERFECT' && perfectOr(3) === '3', 'PERFECT or count');
assert(ordinalTrial(1) === '1st Class Trial' && ordinalTrial(2) === '2nd Class Trial'
    && ordinalTrial(3) === '3rd Class Trial' && ordinalTrial(11) === '11th Class Trial', 'ordinals');
assert(formatTimeLeft(300366) === '5 : 00 : 366', 'time left');
assert(formatTimeLeft(null) === '—', 'untimed');
assert(normalizeSegment({ kind: 'mindMine', misses: -2 }).misses === 0, 'no negative misses');

console.log('trialResults tests passed');
