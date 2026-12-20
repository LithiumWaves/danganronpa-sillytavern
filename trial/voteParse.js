// Reads the AI's "who votes for whom" reply into a tally.
//
// Models write the list many ways: "Kaede: Shuichi", "**Kaede Akamatsu**:
// Shuichi Saihara", "1. Kaede - votes for Shuichi", "Kaede votes for
// Shuichi.", "Kaede → Shuichi (because ...)". Names can be first names,
// last names or full names. Each voter counts once, only for a candidate.

const strip = (t) => String(t || "")
    .replace(/[*_`#>~]/g, "")
    .replace(/^\s*(?:[-•–]|\d+[.)])\s*/, "")
    .trim();

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The name in `pool` that `text` refers to, or null: the whole name first,
// then a name part (first or last name) that only one person has.
export function findNameIn(text, pool) {
    const t = strip(text).toLowerCase();
    if (!t) return null;
    const names = (pool || []).filter(Boolean);
    const exact = names.find((n) => n.toLowerCase() === t);
    if (exact) return exact;
    const word = (part) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(part.toLowerCase())}($|[^\\p{L}\\p{N}])`, "u");
    // Earliest whole-name mention wins ("Kaede votes for Shuichi Saihara").
    let best = null;
    for (const n of names) {
        const m = word(n).exec(t);
        if (m && (!best || m.index < best.at)) best = { name: n, at: m.index };
    }
    if (best) return best.name;
    // A name part: first or last name, if no one else shares it.
    for (const n of names) {
        const parts = n.split(/\s+/).filter((p) => p.length >= 2);
        if (parts.length < 2) continue;
        for (const p of parts) {
            const m = word(p).exec(t);
            if (!m) continue;
            const shared = names.some((o) => o !== n && o.toLowerCase().split(/\s+/).includes(p.toLowerCase()));
            if (shared) continue;
            if (!best || m.index < best.at) best = { name: n, at: m.index };
        }
    }
    return best?.name || null;
}

// Splits one line into voter and vote: "A: B", "A - B", "A → B",
// "A votes for B".
const SPLIT_RE = /^(.+?)\s*(?::|->|→|=>|\s[-–—]\s|\bvotes?\s+for\b|\bvoted\s+for\b|\bvotes?\b)\s*(.+)$/i;

// raw: the model's reply. voters: who may vote; candidates: who can be
// voted for. Returns { tally: { name: count }, voted: Set of voters }.
export function parseVoteReply(raw, voters, candidates) {
    const tally = {};
    const voted = new Set();
    for (const line of String(raw || "").split(/\r?\n/)) {
        const m = SPLIT_RE.exec(strip(line));
        if (!m) continue;
        const voter = findNameIn(m[1], voters);
        if (!voter || voted.has(voter)) continue;
        // The vote is what comes first after the split, before any reason.
        const target = findNameIn(m[2].split(/[(\[]|\bbecause\b/i)[0], candidates);
        if (!target) continue;
        voted.add(voter);
        tally[target] = (tally[target] || 0) + 1;
    }
    return { tally, voted };
}
