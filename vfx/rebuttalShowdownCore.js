// vfx/rebuttalShowdownCore.js
//
// The pure half of the Rebuttal Showdown (vfx/rebuttalShowdown.js): scenario
// normalising, statement layout into V3's stacked word columns, slash
// hit-testing and timings. No DOM; unit-tested in rebuttalShowdownCore.test.mjs.
//
// Scenario (after normalizeScenario):
//   { opponent, phase1: [Line], phase2: [Line] }
//   Line = { text, hits: 1|2, weak: bool, rows: [[Word]] }
//   Word = { text, tier: 0|1|2, weak: bool }
// Phase 1 is the opponent's attack (no weak point). Phase 2 is the comeback;
// exactly one of its lines carries the weak point (gold), and it's the last.

import { tokenizeStatement, assignTiers } from "./nsdStatementLayout.js";

export const MAX_WORDS = 14;     // longer lines are split in two
export const ROW_CHARS = 11;     // a row of the stacked column holds about this many characters

const clean = (s) => String(s ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“”'‘’]+|["“”'‘’]+$/g, "")
    .trim();

const stripWeak = (s) => String(s).replace(/\[\[\s*([^\]]*?)\s*\]\]/g, "$1");
const hasWeak = (s) => /\[\[[^\]]+\]\]/.test(String(s));

// "[[...]]" kept on one span only: the first, if a line has several.
function keepFirstWeak(s) {
    let seen = false;
    return String(s).replace(/\[\[\s*([^\]]*?)\s*\]\]/g, (m, inner) => {
        if (seen || !inner.trim()) return inner;
        seen = true;
        return `[[${inner.trim()}]]`;
    });
}

// Mark a weak point on a line that has none: its last two or three words
// (minus trailing punctuation), which is usually the claim's object.
export function markDefaultWeak(text) {
    const words = clean(stripWeak(text)).split(" ").filter(Boolean);
    if (!words.length) return "";
    const n = words.length >= 6 ? 3 : Math.min(2, words.length);
    const head = words.slice(0, words.length - n);
    const tail = words.slice(words.length - n);
    const last = tail[tail.length - 1];
    const punct = (last.match(/[^A-Za-z0-9'’]+$/) || [""])[0];
    tail[tail.length - 1] = last.slice(0, last.length - punct.length) || last;
    return [...head, `[[${tail.join(" ")}]]${punct}`].join(" ");
}

// Split a long line at the punctuation (or word) nearest its middle.
export function splitLongLine(text, max = MAX_WORDS) {
    const words = String(text).split(" ").filter(Boolean);
    if (words.length <= max) return [String(text)];
    const mid = Math.floor(words.length / 2);
    let cut = mid;
    for (let d = 0; d <= mid - 2; d++) {
        if (/[,;:.!?…—-]$/.test(words[mid - d - 1] || "")) { cut = mid - d; break; }
        if (/[,;:.!?…—-]$/.test(words[mid + d - 1] || "")) { cut = mid + d; break; }
    }
    // Don't cut inside a weak span.
    const before = words.slice(0, cut).join(" "), after = words.slice(cut).join(" ");
    if ((before.match(/\[\[/g) || []).length !== (before.match(/\]\]/g) || []).length) return [String(text)];
    return [...splitLongLine(before, max), ...splitLongLine(after, max)];
}

const asText = (x) => (typeof x === "string" ? x : x && typeof x === "object" ? (x.text ?? x.line ?? "") : "");
const asHits = (x) => (x && typeof x === "object" && Number(x.hits) === 2 ? 2 : 0);

// Stacked column rows: words packed into rows of about ROW_CHARS characters;
// the weak span's words are flagged and tier 2.
export function layoutRows(text) {
    const tokens = assignTiers(tokenizeStatement(text));
    const words = [];
    for (const t of tokens) {
        if (t.kind === "weak") {
            for (const w of t.text.split(/\s+/).filter(Boolean)) words.push({ text: w, tier: 2, weak: true });
        } else {
            words.push({ text: t.text, tier: t.tier ?? 1, weak: false });
        }
    }
    const rows = [];
    let row = [], len = 0;
    for (const w of words) {
        const l = w.text.length;
        // Big words get a row to themselves, as in V3's columns.
        const alone = w.tier === 2 && !w.weak;
        if (row.length && (len + 1 + l > ROW_CHARS || alone || row[row.length - 1].tier === 2 && !row[row.length - 1].weak)) {
            rows.push(row);
            row = [];
            len = 0;
        }
        row.push(w);
        len += (row.length > 1 ? 1 : 0) + l;
    }
    if (row.length) rows.push(row);
    return rows;
}

function makeLine(text, { weak = false, hits = 1 } = {}) {
    return { text, weak, hits: weak ? 1 : hits, rows: layoutRows(text) };
}

// Normalise any accepted input into a playable scenario, or null.
// Accepts { opponent, phase1, phase2 } with strings or { text, hits } items,
// or the legacy { phaseOneLines: [[chunk, ...], ...] } of the old slash
// commands (which then also become phase 2 if no phase 2 is given).
export function normalizeScenario(raw, { opponent = "" } = {}) {
    if (!raw || typeof raw !== "object") return null;
    let p1 = Array.isArray(raw.phase1) ? raw.phase1 : null;
    let p2 = Array.isArray(raw.phase2) ? raw.phase2 : null;
    if (!p1 && Array.isArray(raw.phaseOneLines)) {
        p1 = raw.phaseOneLines.map((l) => (Array.isArray(l) ? l.join(" ") : asText(l)));
    }
    if (!p1 || !p1.length) return null;

    const lines1 = [];
    for (const item of p1) {
        const t = clean(stripWeak(asText(item)));
        if (!t) continue;
        for (const part of splitLongLine(t)) lines1.push(makeLine(part, { hits: asHits(item) || 1 }));
    }
    if (!lines1.length) return null;

    // Phase 2: one weak line, last. With no phase 2 given, the attack's last
    // line comes back with a weak point.
    let src2 = (p2 && p2.length ? p2 : [p1[p1.length - 1]]).map((item) => ({ text: clean(asText(item)), hits: asHits(item) }))
        .filter((x) => stripWeak(x.text).trim());
    if (!src2.length) return null;
    let weakIdx = -1;
    src2.forEach((x, i) => { if (hasWeak(x.text)) weakIdx = weakIdx < 0 ? i : weakIdx; });
    src2 = src2.map((x, i) => ({ ...x, text: i === weakIdx ? keepFirstWeak(x.text) : stripWeak(x.text) }));
    if (weakIdx < 0) {
        weakIdx = src2.length - 1;
        src2[weakIdx] = { ...src2[weakIdx], text: markDefaultWeak(src2[weakIdx].text) };
    }
    const weakItem = src2.splice(weakIdx, 1)[0];
    const lines2 = [];
    src2.forEach((x, i) => {
        // About one comeback line in three needs two slashes.
        const hits = x.hits || (i % 3 === 1 ? 2 : 1);
        for (const part of splitLongLine(x.text)) lines2.push(makeLine(part, { hits }));
    });
    // A long weak line keeps its weak half last.
    const weakParts = splitLongLine(weakItem.text);
    weakParts.forEach((part) => {
        if (hasWeak(part)) return;
        lines2.push(makeLine(part, { hits: 1 }));
    });
    lines2.push(makeLine(weakParts.find(hasWeak) || weakParts[weakParts.length - 1], { weak: true }));

    return { opponent: String(raw.opponent || opponent || ""), phase1: lines1, phase2: lines2 };
}

// Pull a scenario out of an AI reply: a JSON object (possibly fenced or
// wrapped in prose), or "1:"/"2:" prefixed lines as a fallback.
export function parseScenarioText(text) {
    const s = String(text || "");
    const start = s.indexOf("{"), end = s.lastIndexOf("}");
    if (start >= 0 && end > start) {
        try {
            const obj = JSON.parse(s.slice(start, end + 1));
            const p1 = obj.phase1 || obj.attack || obj.phaseOne;
            const p2 = obj.phase2 || obj.comeback || obj.phaseTwo;
            if (Array.isArray(p1)) return { phase1: p1, phase2: Array.isArray(p2) ? p2 : [] };
        } catch { /* fall through */ }
    }
    const p1 = [], p2 = [];
    for (const line of s.split(/\r?\n/)) {
        const m = line.match(/^\s*(?:phase\s*)?([12])\s*[:.)-]\s*(.+)$/i);
        if (m) (m[1] === "1" ? p1 : p2).push(m[2]);
    }
    return p1.length ? { phase1: p1, phase2: p2 } : null;
}

// The player's typed counter-argument, broken into 1–3 lines of at most
// about ten words for the green playback.
export function splitCounterText(text, maxLines = 3) {
    const t = clean(text);
    if (!t) return [];
    const sentences = t.match(/[^.!?…]+[.!?…]*/g)?.map((x) => x.trim()).filter(Boolean) || [t];
    const out = [];
    for (const sen of sentences) {
        const words = sen.split(" ");
        for (let i = 0; i < words.length; i += 10) out.push(words.slice(i, i + 10).join(" "));
    }
    if (out.length <= maxLines) return out;
    // Too long: merge the tail into the last kept line.
    return [...out.slice(0, maxLines - 1), out.slice(maxLines - 1).join(" ")];
}

// ── Slashing ────────────────────────────────────────────────────────────────

// Does segment (x1,y1)-(x2,y2) cross rect {left,top,right,bottom} (padded)?
export function segmentHitsRect(x1, y1, x2, y2, r, pad = 0) {
    const L = r.left - pad, T = r.top - pad, R = r.right + pad, B = r.bottom + pad;
    const inside = (x, y) => x >= L && x <= R && y >= T && y <= B;
    if (inside(x1, y1) || inside(x2, y2)) return true;
    // Liang–Barsky clip.
    let t0 = 0, t1 = 1;
    const dx = x2 - x1, dy = y2 - y1;
    const edges = [[-dx, x1 - L], [dx, R - x1], [-dy, y1 - T], [dy, B - y1]];
    for (const [p, q] of edges) {
        if (p === 0) { if (q < 0) return false; continue; }
        const t = q / p;
        if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
        else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return t0 <= t1;
}

// Which of `rects` the slash crosses (indices).
export function slashHits(seg, rects, pad = 4) {
    const out = [];
    rects.forEach((r, i) => { if (r && segmentHitsRect(seg[0], seg[1], seg[2], seg[3], r, pad)) out.push(i); });
    return out;
}

// A click without a drag slashes along the cursor's recent movement: a
// segment through (x, y) in the direction of (vx, vy), `len` long; straight
// down-left to up-right when the cursor hasn't moved.
export function flickSegment(x, y, vx, vy, len) {
    let mag = Math.hypot(vx, vy);
    let ux = vx, uy = vy;
    if (mag < 1e-3) { ux = 0.7; uy = -0.7; mag = Math.hypot(ux, uy); }
    ux /= mag; uy /= mag;
    return [x - ux * len / 2, y - uy * len / 2, x + ux * len / 2, y + uy * len / 2];
}

// ── Timing ──────────────────────────────────────────────────────────────────

// How long a line stays before it strikes, in ms: longer lines get more
// reading time; phase 2 is faster.
export function lineHoldMs(line, phase) {
    const words = line.rows.reduce((n, r) => n + r.length, 0);
    const base = phase === 2 ? 2300 : 2900;
    return base + words * (phase === 2 ? 110 : 140) + (line.hits === 2 ? 600 : 0) + (line.weak ? 900 : 0);
}

// Gap before the next line appears.
export function lineGapMs(phase) {
    return phase === 2 ? 350 : 550;
}

// ── Fallback content ────────────────────────────────────────────────────────
// Used when the AI can't write one (and by the test sizes).
export const BUILTIN_SCENARIO = Object.freeze({
    phase1: [
        "If you're going to accuse me, then show me the proof!",
        "I was in my room the entire night.",
        "Nobody saw me anywhere near the scene!",
        "You're grasping at straws and you know it.",
        "The only one with a motive was someone else.",
    ],
    phase2: [
        "Even if that's true, it changes nothing!",
        { text: "You can't connect me to the weapon at all.", hits: 2 },
        "I never even knew where it was kept...",
        "I had [[no reason to go to the library]] that night!",
    ],
});
