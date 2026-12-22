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

    // Danganronpa-like rules: the Truth Blade that cuts the weak point, if named.
    const blade = clean(asText(raw.blade ?? raw.truthBlade ?? raw.answer ?? ""));
    return { opponent: String(raw.opponent || opponent || ""), phase1: lines1, phase2: lines2, bladeTitle: blade || null };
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
            if (Array.isArray(p1)) return { phase1: p1, phase2: Array.isArray(p2) ? p2 : [], blade: obj.blade ?? obj.truthBlade ?? obj.answer ?? null };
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

// ── V3 aiming: the blade rides the edge of the player's zone ────────────────
// The zone runs from the advantage border (a fraction of the width) to the
// right edge. The blade sits on its top, right or bottom edge, on the far
// side from the pointer, and aims a ray through the pointer.

export const ADV_MIN = 0.12;      // border pushed all the way: "Advance!"
export const ADV_MAX = 0.55;      // cornered
export const ADV_START = [0.5, 0.4];   // phase 1, phase 2

export function zoneRect(border, W, H, inset = 0) {
    return { left: border * W + inset, top: inset, right: W - inset, bottom: H - inset };
}

// Where the ray (ox,oy)+t(dx,dy), t>0, leaves the rectangle; null if parallel/outside.
function rayExit(ox, oy, dx, dy, r) {
    let best = Infinity, edge = null;
    const tryT = (t, e) => { if (t > 1e-6 && t < best) { best = t; edge = e; } };
    if (dx > 0) tryT((r.right - ox) / dx, "right");
    if (dx < 0) tryT((r.left - ox) / dx, "left");
    if (dy > 0) tryT((r.bottom - oy) / dy, "bottom");
    if (dy < 0) tryT((r.top - oy) / dy, "top");
    if (!edge) return null;
    return { x: ox + dx * best, y: oy + dy * best, edge };
}

// The blade's spot for pointer (px, py): cast from the pointer away from the
// zone centre and take where that leaves the zone. The border side is never
// used — a ray that would end there is pushed onto the top or bottom edge.
export function bladeAnchor(zone, px, py) {
    const cx = (zone.left + zone.right) / 2, cy = (zone.top + zone.bottom) / 2;
    const x = Math.min(zone.right - 1, Math.max(zone.left + 1, px));
    const y = Math.min(zone.bottom - 1, Math.max(zone.top + 1, py));
    let dx = x - cx, dy = y - cy;
    if (Math.hypot(dx, dy) < 1) { dx = -1; dy = 0; }        // centre: blade on the right edge, aiming left
    let hit = rayExit(x, y, -dx, -dy, zone);
    if (!hit) hit = { x: zone.right, y: cy, edge: "right" };
    if (hit.edge === "left") {
        // Slide onto the nearer of top/bottom, at the zone's left end.
        const top = y < cy;
        hit = { x: zone.left + Math.min(24, (zone.right - zone.left) * 0.1), y: top ? zone.top : zone.bottom, edge: top ? "top" : "bottom" };
    }
    hit.x = Math.min(zone.right, Math.max(zone.left, hit.x));
    hit.y = Math.min(zone.bottom, Math.max(zone.top, hit.y));
    let ax = x - hit.x, ay = y - hit.y;
    let m = Math.hypot(ax, ay);
    if (m < 1e-3) { ax = cx - hit.x; ay = cy - hit.y; m = Math.hypot(ax, ay) || 1; }
    return { x: hit.x, y: hit.y, dirX: ax / m, dirY: ay / m, edge: hit.edge };
}

// The beam: from the blade across the whole screen along its aim.
export function beamSegment(anchor, W, H) {
    const end = rayExit(anchor.x, anchor.y, anchor.dirX, anchor.dirY, { left: 0, top: 0, right: W, bottom: H });
    return [anchor.x, anchor.y, end ? end.x : anchor.x + anchor.dirX * (W + H), end ? end.y : anchor.y + anchor.dirY * (W + H)];
}

// Which side of the beam a point is on (+1 / -1).
function sideOf(seg, x, y) {
    return Math.sign((seg[2] - seg[0]) * (y - seg[1]) - (seg[3] - seg[1]) * (x - seg[0])) || 1;
}

// A beam slices a line: the glyphs it crosses die, and so does the smaller
// chunk the beam cuts off (so lines are whittled down a piece at a time).
// `rects` holds the alive glyph rects (null = already gone). Returns killed indices.
export function sliceGlyphs(rects, seg, pad = 2) {
    const crossed = new Set(slashHits(seg, rects, pad));
    if (!crossed.size) return [];
    const sides = { 1: [], [-1]: [] };
    rects.forEach((r, i) => {
        if (!r || crossed.has(i)) return;
        sides[sideOf(seg, (r.left + r.right) / 2, (r.top + r.bottom) / 2)].push(i);
    });
    const a = sides[1], b = sides[-1];
    const smaller = a.length && b.length ? (a.length <= b.length ? a : b) : [];
    return [...crossed, ...smaller].sort((x, y) => x - y);
}

// A line is broken once only a scrap is left.
export function lineBroken(alive, total) {
    return alive <= 3 || alive / Math.max(1, total) < 0.3;
}

// The advantage border after an event: cuts push it toward the opponent,
// whiffs and strikes push it back.
export function applyAdvantage(border, event, { extra = 0 } = {}) {
    const d = event === "cut" ? -0.06 - 0.03 * Math.max(0, extra)
        : event === "whiff" ? 0.03
        : event === "strike" ? 0.08 : 0;
    return Math.min(ADV_MAX, Math.max(ADV_MIN, border + d));
}

export function advanceReady(border) {
    return border <= ADV_MIN + 0.01;
}

// Cutting several phrases in one stroke buys time.
export function timeBonusMs(phrases) {
    return Math.max(0, phrases) * 200;
}

// Did the beam pass over the V-Point?
export function vPointHit(seg, vp, radius = 26) {
    if (!vp) return false;
    const [x1, y1, x2, y2] = seg;
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((vp.x - x1) * dx + (vp.y - y1) * dy) / len2));
    return Math.hypot(x1 + dx * t - vp.x, y1 + dy * t - vp.y) <= radius;
}

// ── Timing ──────────────────────────────────────────────────────────────────

// How long a line takes to cross from the enemy's side to the player, in ms:
// longer lines get more reading time; phase 2 is faster.
export function lineTravelMs(line, phase) {
    const words = line.rows.reduce((n, r) => n + r.length, 0);
    return phase === 2
        ? 2600 + words * 70 + (line.hits === 2 ? 700 : 0)
        : 3200 + words * 90 + (line.hits === 2 ? 700 : 0);
}

// Safety net: a line strikes after this long even if it never arrives.
export function lineHoldMs(line, phase) {
    return Math.round(lineTravelMs(line, phase) * 1.6);
}

// Gap before the next line appears.
export function lineGapMs(phase) {
    return phase === 2 ? 350 : 450;
}

// ── Line motion styles ──────────────────────────────────────────────────────
// How a statement moves across (V3 keeps its delivery lively: tilted lines,
// words spinning in, one word turning in place...). Never the same style
// twice in a row. Phase 2's horizontal rows skip "stagger" (too slow there).
export const LINE_STYLES = ["drift", "tilt", "spin-in", "wave", "dive", "zoom", "spinner", "stagger"];
const PHASE2_STYLES = LINE_STYLES.filter((x) => x !== "stagger");

export function pickLineStyle(rng = Math.random, phase = 1, prev = null) {
    const pool = (phase === 2 ? PHASE2_STYLES : LINE_STYLES).filter((x) => x !== prev);
    return pool[Math.floor(rng() * pool.length) % pool.length];
}

// Five vertical lanes (fractions of the height); never the same twice running.
export function pickLane(rng = Math.random, prev = -1, lanes = 5) {
    let i;
    do { i = Math.floor(rng() * lanes); } while (i === prev && lanes > 1);
    return i;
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
    blade: "Monokuma File",
});
