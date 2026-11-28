// trial/debateSolution.js
//
// "Danganronpa-like" debate rules: as in the games, a debate has one answer —
// one weak point and the one Truth Bullet that refutes it (or, for a blue
// agreement point, supports it). The AI picks that pair once the statements
// are written; the game then checks shots against it. Pure helpers here
// (prompt, parsing, matching); trialManager makes the call.

const norm = (s) => String(s ?? "").toLowerCase().replace(/['‘’]/g, "").replace(/[\s\-_"“”.,!?:;()]+/g, " ").trim();

// The solver prompt. points: [{ key, speaker, statement, weakText, kind }];
// bullets: [{ title, description }].
export function buildSolvePrompt({ points = [], bullets = [], contextLines = "" } = {}) {
    const pts = points.map((p) =>
        `- ${p.key} [${p.kind === "agree" ? "AGREEMENT point" : "weak point"}] ${p.speaker ? `${p.speaker}: ` : ""}"${p.statement}" → highlighted: "${p.weakText}"`).join("\n");
    const ev = bullets.map((b) => `- ${b.title}${b.description ? `: ${b.description}` : ""}`).join("\n");
    return `You are the answer key for a Danganronpa class trial debate.
Exactly ONE highlighted point in the debate below is the real target, and exactly ONE piece of evidence (Truth Bullet) is the answer:
- for a weak point: the evidence that clearly CONTRADICTS that highlighted claim;
- for an agreement point: the evidence that clearly SUPPORTS it.
Pick the single strongest point + evidence pair, judged by the evidence and the case so far.

DEBATE POINTS:
${pts || "NONE"}

EVIDENCE (Truth Bullets):
${ev || "NONE"}

RECENT TRIAL CONTEXT:
${contextLines || "NONE"}

Reply with ONLY this JSON, using a point id and the evidence title exactly as listed:
{"point": "<id>", "bullet": "<evidence title>", "reason": "<one sentence: why this evidence breaks (or backs) that point>"}`;
}

// The Truth Bullet a title names: exact, then ignoring case/spacing/punctuation,
// then a unique prefix either way. null if unknown or ambiguous.
export function matchBullet(title, bullets = []) {
    const t = String(title ?? "").trim();
    if (!t) return null;
    const exact = bullets.find((b) => b?.title === t);
    if (exact) return exact;
    const nt = norm(t);
    if (!nt) return null;
    const same = bullets.filter((b) => norm(b?.title) === nt);
    if (same.length === 1) return same[0];
    if (same.length > 1) return null;
    const pre = bullets.filter((b) => { const nb = norm(b?.title); return nb && (nb.startsWith(nt) || nt.startsWith(nb)); });
    return pre.length === 1 ? pre[0] : null;
}

// The first JSON object in a reply (code fences and prose around it are fine).
function firstJsonObject(text) {
    const s = String(text ?? "");
    for (let i = s.indexOf("{"); i >= 0; i = s.indexOf("{", i + 1)) {
        let depth = 0, inStr = false, esc = false;
        for (let j = i; j < s.length; j++) {
            const c = s[j];
            if (inStr) {
                if (esc) esc = false;
                else if (c === "\\") esc = true;
                else if (c === '"') inStr = false;
                continue;
            }
            if (c === '"') inStr = true;
            else if (c === "{") depth++;
            else if (c === "}" && --depth === 0) {
                try { return JSON.parse(s.slice(i, j + 1)); } catch { break; }
            }
        }
    }
    return null;
}

// { key, bulletId, bulletTitle, reason } or null.
export function parseSolution(text, points = [], bullets = []) {
    const obj = firstJsonObject(text);
    if (!obj || typeof obj !== "object") return null;
    const rawKey = String(obj.point ?? obj.id ?? obj.key ?? "").trim();
    const point = points.find((p) => p.key === rawKey) || points.find((p) => norm(p.key) === norm(rawKey));
    if (!point) return null;
    const bullet = matchBullet(obj.bullet ?? obj.evidence ?? obj.truthBullet, bullets);
    if (!bullet) return null;
    return { key: point.key, bulletId: bullet.id ?? null, bulletTitle: bullet.title, reason: String(obj.reason ?? "").trim() };
}

// Does `bullet` match the solution's bullet (by id, else by title)?
export function bulletMatches(bullet, solution) {
    if (!bullet || !solution) return false;
    if (solution.bulletId != null && bullet.id != null) return String(bullet.id) === String(solution.bulletId);
    return norm(bullet.title) === norm(solution.bulletTitle);
}

// Right point and right bullet.
export function isCorrectShot(solution, key, bullet) {
    return !!solution && key != null && String(key) === String(solution.key) && bulletMatches(bullet, solution);
}
