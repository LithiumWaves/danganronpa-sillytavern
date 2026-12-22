// Phase N: trial results — pure helpers (no DOM).
//
// A trial is a list of segments, one per debate or minigame played:
//   { kind, label?, won, misses, retries, timeLeftMs, timeTotalMs, vPoints, startedAt, endedAt }
// Each segment gets a score, a total (score × the difficulty multipliers)
// and a rank letter; the trial gets a final score, a rank and a Monocoin
// payout. vfx/trialResults.js draws it in V3's "Rank" screen.

// icon: the word-logo drawn by vfx/trialResultsArt.js.
export const SEGMENT_KINDS = {
    nonStop:       { label: 'Non-Stop Debate',    icon: 'debate',   base: 3000 },
    massPanic:     { label: 'Mass Panic Debate',  icon: 'panic',    base: 3200 },
    rebuttal:      { label: 'Rebuttal Showdown',  icon: 'rebuttal', base: 2800 },
    hangman:       { label: "Hangman's Gambit",   icon: 'hangman',  base: 2400 },
    armament:      { label: 'Argument Armament',  icon: 'armament', base: 3000 },
    scrum:         { label: 'Scrum Debate',       icon: 'scrum',    base: 2800 },
    mindMine:      { label: 'Mind Mine',          icon: 'mind',     base: 2600 },
    logicDive:     { label: 'Logic Dive',         icon: 'dive',     base: 2600 },
    psycheTaxi:    { label: 'Psyche Taxi',        icon: 'taxi',     base: 2600 },
    questionTime:  { label: 'Question Time',      icon: 'question', base: 1500 },
    questionTruth: { label: 'Question Truth',     icon: 'question', base: 1800 },
    closing:       { label: 'Closing Argument',   icon: 'closing',  base: 3000 },
};

export const RANKS = ['S', 'A', 'B', 'C', 'D'];
const RANK_FLOORS = [['S', 0.9], ['A', 0.75], ['B', 0.55], ['C', 0.35]];

export const MISS_PENALTY = 300;
export const RETRY_PENALTY = 600;
export const TIME_BONUS_MAX = 1000;
export const VPOINT_BONUS = 150;

const DEFAULT_PROFILE = {
    logic:  { name: 'Normal', mult: 1.2 },
    action: { name: 'Normal', mult: 1.2 },
    coinDivisor: 200,
};

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const nonNeg = (v) => Math.max(0, Math.round(num(v)));

export function kindInfo(kind) {
    return SEGMENT_KINDS[kind] || { label: String(kind || 'Trial Segment'), icon: 'debate', base: 2500 };
}

export function rankFor(ratio) {
    const r = num(ratio);
    for (const [letter, floor] of RANK_FLOORS) if (r >= floor) return letter;
    return 'D';
}

export function normalizeSegment(raw = {}) {
    const info = kindInfo(raw.kind);
    return {
        kind: String(raw.kind || 'nonStop'),
        label: String(raw.label || info.label),
        won: raw.won !== false,
        misses: nonNeg(raw.misses),
        retries: nonNeg(raw.retries),
        timeLeftMs: raw.timeLeftMs == null ? null : nonNeg(raw.timeLeftMs),
        timeTotalMs: raw.timeTotalMs == null ? null : nonNeg(raw.timeTotalMs),
        vPoints: nonNeg(raw.vPoints),
        startedAt: num(raw.startedAt) || null,
        endedAt: num(raw.endedAt) || null,
    };
}

// Add one attempt to the tally. A failed attempt counts as a retry; the
// next attempt at the same kind folds into that row instead of adding one.
export function mergeSegment(list = [], attempt = {}) {
    const out = Array.isArray(list) ? list.map(normalizeSegment) : [];
    const a = normalizeSegment(attempt);
    const entry = { ...a, retries: a.retries + (a.won ? 0 : 1) };
    const last = out[out.length - 1];
    if (last && !last.won && last.kind === entry.kind) {
        out[out.length - 1] = {
            ...entry,
            label: last.label,
            misses: last.misses + entry.misses,
            retries: last.retries + entry.retries,
            vPoints: last.vPoints + entry.vPoints,
            startedAt: last.startedAt ?? entry.startedAt,
        };
    } else {
        out.push(entry);
    }
    return out;
}

function timeBonus(seg) {
    if (seg.timeTotalMs > 0 && seg.timeLeftMs != null) {
        return Math.round(TIME_BONUS_MAX * Math.min(1, seg.timeLeftMs / seg.timeTotalMs));
    }
    return Math.round(TIME_BONUS_MAX / 2); // untimed: half the bonus
}

export function scoreSegment(raw, profile = DEFAULT_PROFILE) {
    const seg = normalizeSegment(raw);
    const p = { ...DEFAULT_PROFILE, ...(profile || {}) };
    const info = kindInfo(seg.kind);
    const floor = Math.round(info.base * 0.2);
    const bonus = timeBonus(seg);
    const raw_ = info.base - seg.misses * MISS_PENALTY - seg.retries * RETRY_PENALTY + bonus + seg.vPoints * VPOINT_BONUS;
    const score = seg.won ? Math.max(floor, raw_) : floor;
    const logicMult = num(p.logic?.mult, 1);
    const actionMult = num(p.action?.mult, 1);
    const total = Math.round(score * logicMult * actionMult);
    const ratio = Math.min(1, score / (info.base + TIME_BONUS_MAX));
    return {
        segment: seg,
        label: seg.label,
        icon: info.icon,
        score,
        total,
        ratio,
        rank: rankFor(ratio),
        parts: {
            score,
            timeLeftMs: seg.timeLeftMs,
            logic: { name: p.logic?.name || 'Normal', mult: logicMult },
            action: { name: p.action?.name || 'Normal', mult: actionMult },
            misses: seg.misses,
            retries: seg.retries,
            vPoints: seg.vPoints,
        },
    };
}

// vPointCoins: Monocoins per V-Point (they used to be paid on the spot).
export function totalResults(segments = [], profile = DEFAULT_PROFILE, { vPointCoins = 0 } = {}) {
    const p = { ...DEFAULT_PROFILE, ...(profile || {}) };
    const rows = (Array.isArray(segments) ? segments : []).map(s => scoreSegment(s, p));
    const finalScore = rows.reduce((a, r) => a + r.total, 0);
    const meanRatio = rows.length ? rows.reduce((a, r) => a + r.ratio, 0) / rows.length : 0;
    const miss = rows.reduce((a, r) => a + r.segment.misses, 0);
    const retry = rows.reduce((a, r) => a + r.segment.retries, 0);
    const vPoints = rows.reduce((a, r) => a + r.segment.vPoints, 0);
    const divisor = Math.max(1, num(p.coinDivisor, 200));
    const coins = Math.floor(finalScore / divisor) + vPoints * nonNeg(vPointCoins);
    return { rows, finalScore, rank: rows.length ? rankFor(meanRatio) : 'D', coins, miss, retry, vPoints };
}

// "PERFECT" when nothing was missed, else the count.
export function perfectOr(n) {
    return nonNeg(n) === 0 ? 'PERFECT' : String(nonNeg(n));
}

export function ordinal(n) {
    const v = Math.max(1, Math.round(num(n, 1)));
    const t = v % 100;
    const suf = (t >= 11 && t <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[v % 10] || 'th');
    return `${v}${suf}`;
}

export function ordinalTrial(n) {
    return `${ordinal(n)} Class Trial`;
}

// 300366 ms → "5 : 00 : 366" (V3's Time Remaining).
export function formatTimeLeft(ms) {
    if (ms == null || !Number.isFinite(Number(ms))) return '—';
    const v = nonNeg(ms);
    const m = Math.floor(v / 60000);
    const s = Math.floor((v % 60000) / 1000);
    const x = v % 1000;
    return `${m} : ${String(s).padStart(2, '0')} : ${String(x).padStart(3, '0')}`;
}

export function formatMult(m) {
    return `x${num(m, 1).toFixed(1)}`;
}

// Force every row (and so the trial) to a rank, for /trialresults rank=X.
export function segmentsForRank(segments, rank) {
    const target = String(rank || '').toUpperCase();
    if (!RANKS.includes(target)) return segments;
    const misses = { S: 0, A: 1, B: 3, C: 5, D: 9 }[target];
    const left = { S: 1, A: 0.6, B: 0.3, C: 0.1, D: 0 }[target];
    return segments.map(s => ({
        ...s, won: true, misses, retries: target === 'D' ? 2 : 0, vPoints: target === 'S' ? 1 : 0,
        timeTotalMs: s.timeTotalMs || 300000, timeLeftMs: Math.round((s.timeTotalMs || 300000) * left),
    }));
}

// A full trial like the clip's: 16 rows, all cleared.
export const SAMPLE_SEGMENTS = [
    { kind: 'nonStop',   misses: 0, timeLeftMs: 241000, timeTotalMs: 300000, vPoints: 1 },
    { kind: 'nonStop',   misses: 0, timeLeftMs: 222000, timeTotalMs: 300000 },
    { kind: 'hangman',   misses: 0, timeLeftMs: 90000,  timeTotalMs: 180000 },
    { kind: 'nonStop',   misses: 1, timeLeftMs: 260000, timeTotalMs: 300000 },
    { kind: 'nonStop',   misses: 0, timeLeftMs: 150000, timeTotalMs: 300000 },
    { kind: 'massPanic', misses: 0, timeLeftMs: 250000, timeTotalMs: 300000, vPoints: 1 },
    { kind: 'nonStop',   misses: 0, timeLeftMs: 280000, timeTotalMs: 300000 },
    { kind: 'scrum',     misses: 1, timeLeftMs: 60000,  timeTotalMs: 180000 },
    { kind: 'nonStop',   misses: 0, timeLeftMs: 200000, timeTotalMs: 300000 },
    { kind: 'rebuttal',  misses: 1, timeLeftMs: 40000,  timeTotalMs: 120000 },
    { kind: 'mindMine',  misses: 0 },
    { kind: 'armament',  misses: 2, timeLeftMs: 30000,  timeTotalMs: 120000 },
    { kind: 'nonStop',   misses: 0, timeLeftMs: 190000, timeTotalMs: 300000 },
    { kind: 'hangman',   misses: 1, timeLeftMs: 40000,  timeTotalMs: 180000 },
    { kind: 'questionTruth', misses: 0 },
    { kind: 'closing',   misses: 0, timeLeftMs: 300366, timeTotalMs: 600000 },
];
