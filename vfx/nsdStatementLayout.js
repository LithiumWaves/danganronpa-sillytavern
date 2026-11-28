// V3-style Non-Stop Debate statement layout.
//
// Turns one debate line (with optional [[weak point]] / ((agreement)) markup)
// into a mixed-size, multi-line layout: function words shrink, a few key words
// grow, weak/agree spans are always the biggest, and the whole block is shown
// flat, tilted, or vertical. Pure — no DOM — so it can be unit-tested; the
// trial manager turns the result into HTML with renderStatementHtml().

const STOPWORDS = new Set([
    "a", "an", "the", "and", "or", "but", "so", "if", "of", "to", "in", "on", "at", "by", "for", "with",
    "from", "into", "onto", "about", "as", "than", "then", "that", "this", "these", "those", "there",
    "is", "was", "were", "are", "am", "be", "been", "being", "it", "its", "it's", "he", "she", "they",
    "we", "you", "i", "me", "him", "her", "them", "us", "my", "your", "his", "their", "our",
    "do", "did", "does", "has", "had", "have", "just", "even", "all", "any", "some", "no", "not",
    "can", "could", "would", "should", "will", "what", "who", "how", "why", "when", "where", "which",
    "up", "out", "off", "over", "only", "very", "too", "also", "cuz", "'cause", "because", "right",
]);

// Size tiers, as multiples of the statement's base font size.
export const TIER_SCALE = [0.62, 1, 1.55];

const MARKUP_RE = /\[\[\s*([^\]]+?)\s*\]\]|\(\(\s*([^)]+?)\s*\)\)/g;

function bareWord(text) {
    return String(text).toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "");
}

// Splits a raw line into tokens. A [[weak]] or ((agree)) span stays one token
// (even when it has spaces) so it renders as a single hit-testable element.
// If both kinds appear, agreement wins and weak brackets are dropped — the
// same rule showStatementChunk has always applied.
export function tokenizeStatement(raw) {
    let text = String(raw ?? "");
    if (/\(\([^)]+\)\)/.test(text)) text = text.replace(/\[\[\s*([^\]]+?)\s*\]\]/g, "$1");
    const tokens = [];
    const pushPlain = (chunk) => {
        for (const w of chunk.split(/\s+/)) if (w) tokens.push({ text: w, kind: "plain" });
    };
    let last = 0;
    let m;
    MARKUP_RE.lastIndex = 0;
    while ((m = MARKUP_RE.exec(text)) !== null) {
        const before = text.slice(last, m.index);
        // Punctuation glued to the span ("[[library]].") attaches to the span's
        // neighbours rather than becoming its own word.
        pushPlain(before);
        if (m[1] !== undefined) tokens.push({ text: m[1].trim(), kind: "weak" });
        else tokens.push({ text: m[2].trim(), kind: "agree" });
        last = m.index + m[0].length;
    }
    pushPlain(text.slice(last));
    // Re-attach stray punctuation tokens to the previous token.
    const merged = [];
    for (const t of tokens) {
        if (t.kind === "plain" && /^[^A-Za-z0-9]+$/.test(t.text) && merged.length) {
            const prev = merged[merged.length - 1];
            if (prev.kind === "plain") prev.text += t.text;
            else merged.push({ ...t, tail: true });
        } else {
            merged.push(t);
        }
    }
    return merged;
}

function emphasisScore(token, index) {
    const w = bareWord(token.text);
    if (!w) return -1;
    let score = w.length;
    if (STOPWORDS.has(w)) score -= 10;
    // Capitalised mid-sentence → probably a name or key noun.
    if (index > 0 && /^[A-Z]/.test(token.text.replace(/^[^A-Za-z]+/, ""))) score += 4;
    if (/[!?]$/.test(token.text)) score += 2;
    return score;
}

// Assigns a size tier to each token. Markup spans are tier 2; stopwords are
// tier 0; the top 1–3 remaining words (fewer when a markup span is present)
// are tier 2; the rest tier 1.
export function assignTiers(tokens) {
    const hasMarkup = tokens.some(t => t.kind !== "plain");
    const plainCount = tokens.filter(t => t.kind === "plain").length;
    const maxEmph = hasMarkup
        ? Math.min(1, Math.floor(plainCount / 5))
        : Math.max(1, Math.min(3, Math.ceil(plainCount / 4)));
    const ranked = tokens
        .map((t, i) => ({ i, t, s: t.kind === "plain" ? emphasisScore(t, i) : -Infinity }))
        .filter(x => x.t.kind === "plain" && x.s > 3)
        .sort((a, b) => b.s - a.s)
        .slice(0, maxEmph)
        .map(x => x.i);
    const emph = new Set(ranked);
    return tokens.map((t, i) => {
        if (t.kind !== "plain") return { ...t, tier: 2 };
        if (emph.has(i)) return { ...t, tier: 2 };
        const w = bareWord(t.text);
        return { ...t, tier: STOPWORDS.has(w) || w.length <= 2 ? 0 : 1 };
    });
}

function tokenWeight(t) {
    return (t.text.length + 1) * TIER_SCALE[t.tier];
}

// Greedy balanced split of tokens into `count` lines by weighted width.
export function breakLines(tokens, count) {
    if (count <= 1 || tokens.length <= 1) return [tokens.slice()];
    const total = tokens.reduce((s, t) => s + tokenWeight(t), 0);
    const target = total / count;
    const lines = [];
    let cur = [];
    let acc = 0;
    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        const w = tokenWeight(t);
        const remainingTokens = tokens.length - i;
        const remainingLines = count - lines.length;
        // Break before this token when the current line is full enough, but
        // never leave fewer tokens than lines still to fill.
        if (cur.length && lines.length < count - 1 && acc + w / 2 > target && remainingTokens >= remainingLines - 1) {
            lines.push(cur);
            cur = [];
            acc = 0;
        }
        cur.push(t);
        acc += w;
    }
    if (cur.length) lines.push(cur);
    return lines;
}

function lineCountFor(tokens) {
    const chars = tokens.reduce((s, t) => s + t.text.length + 1, 0);
    if (tokens.length <= 3 || chars < 22) return 1;
    if (chars < 58) return 2;
    return 3;
}

export const VERTICAL_MAX_TOKENS = 6;

// Layouts, read off the V3 reference: flat / tilted stacks, a vertical
// column, columns of stacked words side by side, a rising staircase,
// lines receding in perspective, and loose stacks of one or two big words.
// Weights are relative; ineligible layouts drop out.
export const LAYOUTS = ["vertical", "flat", "tilt", "columns", "rise", "recede", "stack"];
const LAYOUT_WEIGHT = { vertical: 0.12, flat: 0.2, tilt: 0.18, columns: 0.13, rise: 0.12, recede: 0.11, stack: 0.14 };
let lastLayout = "";

function eligibleLayouts(tokens) {
    const longest = tokens.reduce((m, t) => Math.max(m, t.text.length), 0);
    const n = tokens.length;
    return {
        vertical: n > 0 && n <= VERTICAL_MAX_TOKENS && longest <= 18,
        flat: true,
        tilt: true,
        columns: n >= 2 && n <= 9 && longest <= 16,
        rise: n >= 3,
        recede: n >= 3,
        stack: n >= 3 && n <= 14,
    };
}

// Full layout for one line of debate text.
//   { layout, tilt: deg, yaw: deg (recede: turned away in perspective),
//     lines: [{ offset (em; columns: vertical stagger), scale, tokens: [{ text, kind, tier }] }] }
// `allow` limits the choice; `avoid` (default: the previous layout) is
// skipped when there is another option.
export function layoutStatement(raw, { rng = Math.random, allow = null, avoid = lastLayout } = {}) {
    const tokens = assignTiers(tokenizeStatement(raw));
    const ok = eligibleLayouts(tokens);
    let pool = LAYOUTS.filter((l) => ok[l] && (!allow || allow.includes(l)));
    if (!pool.length) pool = ["flat"];
    if (pool.length > 1 && avoid) pool = pool.filter((l) => l !== avoid);
    const total = pool.reduce((sum, l) => sum + LAYOUT_WEIGHT[l], 0);
    let roll = rng() * total;
    let layout = pool[pool.length - 1];
    for (const l of pool) { roll -= LAYOUT_WEIGHT[l]; if (roll <= 0) { layout = l; break; } }
    lastLayout = layout;

    const sign = rng() < 0.5 ? -1 : 1;
    const out = (lines, tilt = 0, yaw = 0) => ({
        layout, tilt, yaw,
        lines: lines.map((l) => ({ offset: 0, scale: 1, ...l })),
    });
    const stagger = (rawLines) => rawLines.map((lineTokens, i) => ({
        offset: rawLines.length === 1 ? 0 : (i % 2 === 0 ? -1 : 1) * (0.4 + rng() * 0.9),
        tokens: lineTokens,
    }));

    if (layout === "columns") {
        // 1-3 columns of words read top to bottom, left to right; each
        // column drops a little lower than the last.
        const cols = tokens.length <= 3 ? 1 : tokens.length <= 6 ? 2 : 3;
        const rawCols = breakLines(tokens, cols);
        return out(rawCols.map((tk, i) => ({ tokens: tk, offset: i * (0.5 + rng() * 0.7) })));
    }
    if (layout === "rise") {
        // A staircase climbing to the right.
        const rawLines = breakLines(tokens, Math.max(2, Math.min(3, lineCountFor(tokens))));
        const n = rawLines.length;
        return out(rawLines.map((tk, i) => ({ tokens: tk, offset: (i - (n - 1) / 2) * (1.2 + rng() * 0.5) })), -(7 + rng() * 7));
    }
    if (layout === "recede") {
        // Lines turned away from the camera, each smaller and further in.
        const rawLines = breakLines(tokens, Math.max(1, lineCountFor(tokens)));
        return out(rawLines.map((tk, i) => ({ tokens: tk, scale: 1 - i * 0.17, offset: i * 0.7 * sign })), sign * rng() * 5, sign * (26 + rng() * 14));
    }
    if (layout === "stack") {
        // One or two words a line; emphasised words get a line of their own
        // and grow, the small ones shrink.
        const lines = [];
        let cur = [];
        for (const t of tokens) {
            if (t.tier === 2 && cur.length) { lines.push(cur); cur = []; }
            cur.push(t);
            if (t.tier === 2 || cur.length >= 2) { lines.push(cur); cur = []; }
        }
        if (cur.length) lines.push(cur);
        // Merge down to at most 5 lines.
        while (lines.length > 5) {
            let best = 0;
            for (let i = 1; i < lines.length - 1; i++) if (lines[i].length + lines[i + 1].length < lines[best].length + lines[best + 1].length) best = i;
            lines.splice(best, 2, [...lines[best], ...lines[best + 1]]);
        }
        return out(lines.map((tk, i) => ({
            tokens: tk,
            offset: (i % 2 === 0 ? -1 : 1) * (0.3 + rng() * 1.1),
            scale: tk.every((t) => t.tier === 2) ? 1.22 : tk.every((t) => t.tier === 0) ? 0.85 : 1,
        })), sign * rng() * 6);
    }
    if (layout === "vertical") {
        return out(stagger(breakLines(tokens, Math.min(2, lineCountFor(tokens)))), -90);
    }
    const rawLines = breakLines(tokens, lineCountFor(tokens));
    return out(stagger(rawLines), layout === "tilt" ? sign * (8 + rng() * 6) : 0);
}

// Turns a layout into the statement's inner HTML. Weak/agree tokens keep the
// .dangan-weak-point / .dangan-agree-text classes the hit-testing relies on.
export function renderStatementHtml(layout, escapeHtml) {
    const columns = layout.layout === "columns";
    const lines = layout.lines.map(line => {
        // Punctuation that trailed a markup span hugs it (no space before).
        const words = line.tokens.map((t, i) => {
            const cls = [`nsd-w`, `nsd-w-t${t.tier}`];
            if (t.kind === "weak") cls.push("dangan-weak-point");
            else if (t.kind === "agree") cls.push("dangan-agree-text");
            const sep = columns || i === 0 || t.tail ? "" : " ";
            return `${sep}<span class="${cls.join(" ")}">${escapeHtml(t.text)}</span>`;
        }).join("");
        const styles = [];
        if (line.offset) styles.push(`transform:${columns ? "translateY" : "translateX"}(${line.offset.toFixed(2)}em)`);
        if (line.scale && line.scale !== 1) styles.push(`font-size:${line.scale.toFixed(2)}em`);
        const style = styles.length ? ` style="${styles.join(";")}"` : "";
        return `<div class="${columns ? "nsd-col" : "nsd-line"}"${style}>${words}</div>`;
    }).join("");
    const yaw = layout.yaw ? `perspective(900px) rotateY(${layout.yaw.toFixed(1)}deg) ` : "";
    return `<div class="nsd-stmt-inner nsd-layout-${layout.layout}" style="transform:${yaw}rotate(${(layout.tilt || 0).toFixed(1)}deg)">${lines}</div>`;
}

// ── Phrases (3D debates) ────────────────────────────────────────────────────
// V3 delivers a statement as 1–3 phrases that pile up on screen one after
// another ("Rantaro's body" / "was found..." / "just before the time limit,
// right!?"). Splits at clause punctuation first, then before conjunctions,
// then at the word nearest a balanced length. A [[weak]] / ((agree)) span is
// never split. Markup is kept in the returned strings.

const PHRASE_CONJUNCTIONS = new Set([
    "and", "but", "so", "because", "cuz", "'cause", "since", "which", "while", "when", "then", "or", "that", "if", "just",
]);

const PHRASE_DANGLERS = new Set([
    "the", "a", "an", "of", "to", "in", "on", "at", "for", "with", "about", "from", "by", "into", "my", "his", "her", "their", "our", "your",
]);

function wordsWithMarkup(raw) {
    const words = [];
    const re = /\[\[[^\]]*\]\]\S*|\(\([^)]*\)\)\S*|\S+/g;
    let m;
    while ((m = re.exec(String(raw ?? ""))) !== null) words.push(m[0]);
    return words;
}

const plainLen = (w) => w.replace(/\[\[|\]\]|\(\(|\)\)/g, "").length;

export function splitStatementIntoPhrases(raw, { maxPhrases = 3 } = {}) {
    const words = wordsWithMarkup(raw);
    if (!words.length) return [];
    const total = words.reduce((s, w) => s + plainLen(w) + 1, -1);
    const count = Math.min(maxPhrases, total < 26 ? 1 : total < 72 ? 2 : 3, words.length);
    if (count <= 1) return [words.join(" ")];

    // Score every gap between words i-1 | i as a break point.
    const prefix = [];
    let acc = 0;
    for (let i = 0; i < words.length; i++) { acc += plainLen(words[i]) + (i ? 1 : 0); prefix.push(acc); }
    const gapScore = (i) => {
        const prev = words[i - 1];
        const next = words[i];
        let s = 0;
        if (/(\.\.\.|…|[,;:—–])$/.test(prev.replace(/\]\]|\)\)/g, ""))) s += 3;
        if (/[.!?]$/.test(prev) && !/\.\.\.$/.test(prev)) s += 4;
        if (PHRASE_CONJUNCTIONS.has(next.toLowerCase().replace(/[^a-z']/g, ""))) s += 2;
        // Never strand an article or preposition at a phrase's end ("before the").
        if (PHRASE_DANGLERS.has(prev.toLowerCase().replace(/[^a-z']/g, ""))) s -= 4;
        return s;
    };

    const breaks = [];
    let start = 0;
    for (let k = 1; k < count; k++) {
        const remaining = count - k + 1;
        const doneChars = start ? prefix[start - 1] + 1 : 0;
        const target = doneChars + (total - doneChars) / remaining;
        let best = -1, bestCost = Infinity;
        for (let i = start + 1; i < words.length - (count - k - 0); i++) {
            const left = prefix[i - 1] - doneChars;
            if (left < 8) continue;                       // phrases need some substance
            if (total - prefix[i - 1] < 8) break;
            const cost = Math.abs(prefix[i - 1] - target) - gapScore(i) * 6;
            if (cost < bestCost) { bestCost = cost; best = i; }
        }
        if (best < 0) break;
        breaks.push(best);
        start = best;
    }
    const phrases = [];
    let from = 0;
    for (const b of breaks) { phrases.push(words.slice(from, b).join(" ")); from = b; }
    phrases.push(words.slice(from).join(" "));
    return phrases.filter(Boolean);
}
