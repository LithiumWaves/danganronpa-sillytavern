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

The answer may instead be another point's highlighted words, "absorbed" and fired back: use that only if a highlighted TRUE statement in the debate contradicts the target better than any evidence.

Reply with ONLY this JSON, using a point id and the evidence title exactly as listed:
{"point": "<id>", "bullet": "<evidence title>", "reason": "<one sentence: why this evidence breaks (or backs) that point>"}
or, for an absorbed statement:
{"point": "<id>", "absorb": "<id of the point whose words are the answer>", "reason": "<one sentence>"}`;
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

const findPoint = (points, raw) => points.find((p) => p.key === raw) || points.find((p) => norm(p.key) === norm(raw));

// { key, bulletId, bulletTitle, reason, absorbKey? } or null.
export function parseSolution(text, points = [], bullets = []) {
    const obj = firstJsonObject(text);
    if (!obj || typeof obj !== "object") return null;
    const rawKey = String(obj.point ?? obj.id ?? obj.key ?? "").trim();
    const point = findPoint(points, rawKey);
    if (!point) return null;
    const absorbRaw = obj.absorb ?? obj.absorbFrom;
    if (absorbRaw != null && String(absorbRaw).trim()) {
        const src = findPoint(points, String(absorbRaw).trim());
        if (!src || src.key === point.key) return null;
        return { key: point.key, bulletId: null, bulletTitle: src.weakText || "", absorbKey: src.key, reason: String(obj.reason ?? "").trim() };
    }
    const bullet = matchBullet(obj.bullet ?? obj.evidence ?? obj.truthBullet, bullets);
    if (!bullet) return null;
    return { key: point.key, bulletId: bullet.id ?? null, bulletTitle: bullet.title, absorbKey: null, reason: String(obj.reason ?? "").trim() };
}

// Does `bullet` match the solution's bullet (by id, else by title)?
export function bulletMatches(bullet, solution) {
    if (!bullet || !solution) return false;
    if (solution.bulletId != null && bullet.id != null) return String(bullet.id) === String(solution.bulletId);
    return norm(bullet.title) === norm(solution.bulletTitle);
}

// Right point and right bullet. An absorb answer needs a bullet absorbed from
// that point (lie bullets never count).
export function isCorrectShot(solution, key, bullet) {
    if (!solution || key == null || String(key) !== String(solution.key) || !bullet) return false;
    if (solution.absorbKey) return !!bullet.isTemporary && !bullet.isLie && String(bullet.sourceKey ?? "") === String(solution.absorbKey);
    if (bullet.isTemporary || bullet.isLie) return false;
    return bulletMatches(bullet, solution);
}

// ── Plan first: the answer is chosen before the lines are written ─────────
// game: "nsd" (count statements) or "mpd" (count scenarios). Numbers are 1-based.
export function buildPlanPrompt({ game = "nsd", count = 4, speakers = [], bullets = [], contextLines = "" } = {}) {
    const unit = game === "mpd" ? "scenario" : "statement";
    const ev = bullets.map((b) => `- ${b.title}${b.description ? `: ${b.description}` : ""}`).join("\n");
    return `You are designing a Danganronpa ${game === "mpd" ? "Mass Panic Debate" : "Non-Stop Debate"} before its lines are written.
It will have ${count} ${unit}s (numbered 1-${count})${speakers.length ? `, spoken by: ${speakers.join(", ")}` : ""}.
Exactly ONE ${unit} will contain a false claim the player must break, and the player's evidence must prove it false.

EVIDENCE THE PLAYER HOLDS (Truth Bullets):
${ev || "NONE"}

RECENT TRIAL CONTEXT:
${contextLines || "NONE"}

Pick, from the case so far:
- "target": the ${unit} number that will carry the false claim;
- "claim": that false claim, as one short sentence a suspect could plausibly say;
- "bullet": the exact title of the evidence above that proves the claim false.
${game === "nsd" ? `Alternatively, if it suits the case better, the answer can be another statement's TRUE words fired back at the claim ("absorbed"): then give "absorbFrom" (that statement's number, different from target) and "truth" (the true fact it states) instead of "bullet".
` : ""}
Reply with ONLY JSON, e.g.
{"target": 3, "claim": "...", "bullet": "<evidence title>"}${game === "nsd" ? `
or {"target": 4, "claim": "...", "absorbFrom": 2, "truth": "..."}` : ""}`;
}

// { targetIdx, claim, mode, bulletId, bulletTitle, absorbIdx, truth } (0-based) or null.
export function parsePlan(text, { count = 0, bullets = [], allowAbsorb = true } = {}) {
    const obj = firstJsonObject(text);
    if (!obj || typeof obj !== "object") return null;
    const idx = (v) => { const n = Number.parseInt(v, 10); return Number.isInteger(n) && n >= 1 && n <= count ? n - 1 : null; };
    const targetIdx = idx(obj.target);
    const claim = String(obj.claim ?? "").trim();
    if (targetIdx == null || !claim) return null;
    if (allowAbsorb && obj.absorbFrom != null && obj.bullet == null) {
        const absorbIdx = idx(obj.absorbFrom);
        const truth = String(obj.truth ?? "").trim();
        if (absorbIdx == null || absorbIdx === targetIdx || !truth) return null;
        return { targetIdx, claim, mode: "absorb", bulletId: null, bulletTitle: "", absorbIdx, truth };
    }
    const b = matchBullet(obj.bullet, bullets);
    if (!b) return null;
    return { targetIdx, claim, mode: "bullet", bulletId: b.id ?? null, bulletTitle: b.title, absorbIdx: null, truth: "" };
}
