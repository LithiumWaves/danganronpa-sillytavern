// trial/closingArgument.js
//
// Closing Argument (Danganronpa V3), the pure part: the comic's shape, the
// rules for placing panels (judged on the spot), the V3 panel locks
// ("In N more right answer(s), the lock will be released."), the narration
// highlights, the prompts and the hidden notes. No DOM.
//
// A comic:
//   { culprit, culpritTitle, finale,
//     pages: [{ act, frames: [{ caption, art }], blank: { question, answerId }, narration: [line] }],
//     panels: [{ id, name, art, correct, pageIndex, lockedUntil }] }
// art: { kind: 'location'|'sprite'|'silhouette'|'item'|'text', ref, who: [names], imagePrompt }
// A narration line marks its keywords with [[double brackets]].

export const ART_KINDS = Object.freeze(["location", "sprite", "silhouette", "item", "text"]);
export const MIN_PAGES = 4;
export const MAX_PAGES = 10;
export const MAX_DECOYS = 6;
export const MAX_FRAMES = 4;
export const SHOTS = Object.freeze(["close", "medium", "wide"]);

const text = (v, max = 400) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const list = (v) => (Array.isArray(v) ? v : []);
const key = (v) => text(v).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function sameName(a, b) {
    const ka = key(a), kb = key(b);
    if (!ka || !kb) return false;
    return ka === kb || ka.split(" ")[0] === kb.split(" ")[0];
}

// The cast member a model's name means ("Kirumi" → "Kirumi Tojo"), or the
// name as given.
export function matchCast(name, cast = []) {
    const n = text(name, 80);
    if (!n) return "";
    return cast.find((c) => key(c) === key(n)) || cast.find((c) => sameName(c, n)) || n;
}

// A panel's art, made safe. The culprit never shows their face before the
// finale: a sprite of them becomes a silhouette.
export function normalizeArt(raw, { cast = [], culprit = "" } = {}) {
    const a = raw && typeof raw === "object" ? raw : { kind: "text" };
    let kind = ART_KINDS.includes(a.kind) ? a.kind : "text";
    const who = [...new Set(list(a.who).concat(kind === "sprite" || kind === "silhouette" ? [a.ref] : [])
        .map((n) => matchCast(n, cast)).filter(Boolean))].slice(0, 3);
    let ref = text(a.ref, 120);
    if (kind === "sprite" || kind === "silhouette") ref = who[0] || matchCast(ref, cast);
    if (kind === "sprite" && culprit && who.some((n) => sameName(n, culprit))) kind = "silhouette";
    if ((kind === "sprite" || kind === "silhouette") && !ref) kind = "text";
    return {
        kind,
        ref,
        who,
        location: text(a.location, 120),
        imagePrompt: text(a.imagePrompt, 300),
        // Manga dressing: an onomatopoeia drawn over the panel, the sprite's
        // expression, and how close the shot is.
        sfx: text(a.sfx, 16).replace(/[^\p{L}\p{N}!?.\- ]/gu, ""),
        expression: text(a.expression, 30).toLowerCase(),
        shot: SHOTS.includes(a.shot) ? a.shot : (kind === "sprite" || kind === "silhouette" ? "medium" : "wide"),
    };
}

// The model's comic, made playable: 4–10 pages, each with one blank and its
// right panel, 0–6 decoys that match no answer, unique panel names.
// Returns null when too little survived.
export function normalizeComic(raw, { cast = [], player = "" } = {}) {
    if (!raw || typeof raw !== "object") return null;
    const culprit = matchCast(raw.culprit, cast);
    const ctx = { cast, culprit };
    const names = new Set();
    const panels = [];
    const pages = [];
    let act = 0;
    for (const p of list(raw.pages)) {
        if (pages.length >= MAX_PAGES) break;
        const answer = p?.answer || p?.blank?.answer;
        const name = text(answer?.name, 60);
        const question = text(p?.question || p?.blank?.question, 160);
        if (!name || !question || names.has(key(name))) continue;
        names.add(key(name));
        act = Math.max(act || 1, Math.round(Number(p.act) || act || 1));
        const id = `p${panels.length + 1}`;
        panels.push({ id, name, art: normalizeArt(answer.art || answer, ctx), correct: true, pageIndex: pages.length, lockedUntil: 0 });
        pages.push({
            act,
            frames: list(p.frames).slice(0, MAX_FRAMES).map((f) => ({ caption: text(f?.caption, 160), art: normalizeArt(f?.art || f, ctx) }))
                .filter((f) => f.caption || f.art.kind !== "text"),
            blank: { question, answerId: id },
            narration: list(p.narration).map((l) => text(l, 300)).filter(Boolean).slice(0, 4),
        });
    }
    if (pages.length < MIN_PAGES) return null;
    for (const d of list(raw.decoys)) {
        if (panels.filter((x) => !x.correct).length >= MAX_DECOYS) break;
        const name = text(d?.name, 60);
        if (!name || names.has(key(name))) continue;
        names.add(key(name));
        panels.push({ id: `p${panels.length + 1}`, name, art: normalizeArt(d.art || d, ctx), correct: false, pageIndex: null, lockedUntil: 0 });
    }
    // Acts are numbered 1..n in order, without gaps.
    const actMap = new Map();
    for (const p of pages) { if (!actMap.has(p.act)) actMap.set(p.act, actMap.size + 1); p.act = actMap.get(p.act); }
    for (const p of pages) if (!p.narration.length) p.narration = [p.frames[0]?.caption || p.blank.question];
    const culpritTitle = text(raw.culpritTitle, 80);
    const comic = {
        culprit,
        culpritTitle,
        player: text(player, 80),
        finale: text(raw.finale, 300) || defaultFinale(culprit, culpritTitle),
        pages,
        panels,
    };
    pickLocks(comic);
    return comic;
}

export function defaultFinale(culprit, title) {
    if (!culprit) return "That's the whole story. That is the truth behind this case!";
    return `That's the whole story. Am I wrong, [[${culprit}${title ? `, ${title}` : ""}]]!?`;
}

// V3 locks one or two stock panels until enough right answers are in: the
// answer to a late page (and a decoy, on longer comics).
export function pickLocks(comic) {
    const n = comic.pages.length;
    for (const p of comic.panels) p.lockedUntil = 0;
    if (n < 5) return comic;
    const late = comic.panels.find((p) => p.correct && p.pageIndex === n - 1);
    if (late) late.lockedUntil = Math.max(2, Math.floor(n / 2));
    const decoy = n >= 8 ? comic.panels.find((p) => !p.correct) : null;
    if (decoy) decoy.lockedUntil = Math.max(2, Math.floor(n / 3));
    return comic;
}

// ── Play state ─────────────────────────────────────────────────────────
export function createPlayState(comic, { hearts = 5 } = {}) {
    return {
        placed: comic.pages.map(() => null), // page → panel id (only right ones stay)
        right: 0,
        wrong: 0,
        hearts,
    };
}

export function rightNeeded(comic, state, panelId) {
    const p = comic.panels.find((x) => x.id === panelId);
    return p ? Math.max(0, p.lockedUntil - state.right) : 0;
}

export function isLocked(comic, state, panelId) {
    return rightNeeded(comic, state, panelId) > 0;
}

export function isPlaced(state, panelId) {
    return state.placed.includes(panelId);
}

// Judged on the spot. Returns { ok, wrong, unlocked, done, reason }. A
// wrong panel costs a heart and stays in the stock.
export function placePanel(comic, state, panelId, pageIndex) {
    const panel = comic.panels.find((p) => p.id === panelId);
    const page = comic.pages[pageIndex];
    if (!panel || !page) return { ok: false, reason: "invalid" };
    if (state.placed[pageIndex]) return { ok: false, reason: "filled" };
    if (isPlaced(state, panelId)) return { ok: false, reason: "used" };
    if (isLocked(comic, state, panelId)) return { ok: false, reason: "locked" };
    if (page.blank.answerId !== panelId) {
        state.wrong += 1;
        state.hearts = Math.max(0, state.hearts - 1);
        return { ok: false, wrong: true, unlocked: [], done: false, dead: state.hearts <= 0 };
    }
    const lockedBefore = comic.panels.filter((p) => isLocked(comic, state, p.id)).map((p) => p.id);
    state.placed[pageIndex] = panelId;
    state.right += 1;
    const unlocked = lockedBefore.filter((id) => !isLocked(comic, state, id));
    return { ok: true, wrong: false, unlocked, done: state.placed.every(Boolean) };
}

// The next page that still has its blank, from `from` onward (wrapping).
export function nextOpenPage(state, from = 0) {
    const n = state.placed.length;
    for (let i = 0; i < n; i += 1) {
        const k = (from + i) % n;
        if (!state.placed[k]) return k;
    }
    return -1;
}

// ── Narration ──────────────────────────────────────────────────────────
// "the [[glass lid]] to put" → [{text:'the '},{text:'glass lid',hot:true},{text:' to put'}]
export function splitHighlights(line) {
    const out = [];
    const re = /\[\[(.+?)\]\]|\{\{imp\|(.+?)\}\}/g;
    const s = String(line ?? "");
    let at = 0;
    let m;
    while ((m = re.exec(s))) {
        if (m.index > at) out.push({ text: s.slice(at, m.index) });
        out.push({ text: m[1] ?? m[2], hot: true });
        at = re.lastIndex;
    }
    if (at < s.length) out.push({ text: s.slice(at) });
    return out;
}

export const plainNarration = (line) => splitHighlights(line).map((s) => s.text).join("");

// The whole narration, in order, as plain text ("Act 1: …").
export function narrationScript(comic) {
    const out = [];
    let act = 0;
    for (const p of comic.pages) {
        if (p.act !== act) { act = p.act; out.push(`Act ${act}:`); }
        out.push(...p.narration.map(plainNarration));
    }
    out.push(plainNarration(comic.finale));
    return out.join("\n");
}

// ── Prompts ────────────────────────────────────────────────────────────
export const DEFAULT_COMIC_PROMPT = `You are building the Closing Argument of a Danganronpa V3 class trial: {{playerName}} rebuilds the whole crime as a manga, page by page, from the start of the incident to the murder and the cover-up.

{{caseTruth}}

TRIAL SO FAR
Topic: {{trialTopic}}
Truth Bullets: {{evidenceList}}
Debate history: {{debateHistory}}
Recent lines:
{{contextLines}}

Cast (use these exact names): {{castList}}
Culprit: the person the evidence points to (the case truth above, if given).

Write 6 to 9 pages in time order, grouped into 3 to 5 acts. Each page is one beat of the crime: a few frames that set it up, and ONE blank the player must fill with the right panel. The blank asks a short question about that beat ("What was used as a partition in the piranha tank?"); its answer is a short panel name (2-5 words, "Glass tank lid") taken from the evidence. Narration is 1-3 lines in {{playerName}}'s voice, past tense, with key words in [[double brackets]]. Refer to the culprit only as "the culprit" until the finale. Add 4 to 6 decoy panels: plausible pictures from the case that answer no blank.

Each page has 1 to 4 frames. Art for frames and panels: {"kind": "location" | "sprite" | "silhouette" | "item" | "text", "ref": room name, character name or object, "who": [characters in it], "location": the room it happens in, "shot": "close" | "medium" | "wide", "expression": the character's face (shocked, angry, sad, smug, scared, determined...), "sfx": an optional manga sound effect for dramatic frames (SPLOOSH, DUN DUN, KICK, WOOSH, THUD, TAP, CHOMP), "imagePrompt": one sentence describing the picture}. The culprit is always "silhouette".

Answer with JSON only:
{"culprit": "Name", "culpritTitle": "the Ultimate ...", "pages": [{"act": 1, "frames": [{"caption": "...", "art": {...}}], "question": "...?", "answer": {"name": "...", "art": {...}}, "narration": ["..."]}], "decoys": [{"name": "...", "art": {...}}], "finale": "That's the whole story. Am I wrong, [[Name, the Ultimate ...]]!?"}`;

export function renderTemplate(tpl, vars = {}) {
    return String(tpl || "").replace(/\{\{(\w+)\}\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
}

// The hidden note the cast gets for the next few replies.
//   mode 'chat': the player's message in chat IS the argument.
//   mode 'note': the argument is only in this note; react to it.
export function buildClosingNote({ mode = "chat", text: body = "", culprit = "", player = "" } = {}) {
    const who = player || "The player";
    const lines = [
        "[CLOSING ARGUMENT]",
        mode === "note"
            ? `${who} has just delivered the closing argument, laying out the whole case from start to finish:\n"""${text(body, 3000)}"""`
            : mode === "summary"
                ? `${who} has just delivered the closing argument out loud, retelling the whole case from start to finish. In short:\n"""${text(body, 900)}"""`
                : `${who} is delivering (or has just delivered) the closing argument in their message: the whole case, laid out from start to finish.`,
        culprit ? `It names ${culprit} as the culprit.` : "",
        "React in character to the full picture: shock, grief, the pieces finally fitting together.",
        culprit ? `${culprit} responds: denial, a last struggle, or breaking down and confessing.` : "",
        "The trial is heading to the vote; Monokuma may call for it. Don't retell the case again.",
    ];
    return lines.filter(Boolean).join("\n");
}

// ── Sample ─────────────────────────────────────────────────────────────
// A fixed comic for /closingargument test (no AI call).
export const SAMPLE_COMIC_RAW = {
    culprit: "Kirumi Tojo",
    culpritTitle: "the Ultimate Maid",
    pages: [
        { act: 1, frames: [{ caption: "The body was found during the Underwater Escape Act.", art: { kind: "location", ref: "Gym" } }, { caption: "Piranhas swarmed the tank.", art: { kind: "item", ref: "Piranha tank" } }],
            question: "What made us think the escape had failed?", answer: { name: "Piranhas in the tank", art: { kind: "item", ref: "Piranha tank" } },
            narration: ["The victim's body was found this morning, during the [[Underwater Escape Act]].", "When we saw the [[piranhas]] in the tank, we thought the escape had failed."] },
        { act: 1, frames: [{ caption: "Before anyone could react, the piranhas devoured the body.", art: { kind: "text" } }],
            question: "The evidence made of metal the piranhas didn't eat.", answer: { name: "Handcuffs in the water", art: { kind: "item", ref: "Handcuffs" } },
            narration: ["Only the [[metal handcuffs]] were left in the water.", "That horrifying sight was the [[finishing touch]] on the culprit's own trick."] },
        { act: 2, frames: [{ caption: "Last night, around 8:55 p.m., in the gym.", art: { kind: "location", ref: "Gym" } }, { caption: "The culprit climbed the ladder to the tank.", art: { kind: "silhouette", ref: "Kirumi Tojo" } }],
            question: "What was used as a partition in the piranha tank?", answer: { name: "Glass tank lid", art: { kind: "item", ref: "Glass lid" } },
            narration: ["In truth, the crime began [[last night]], around 8:55 p.m.", "The culprit used the [[ladder]] to reach the tank, and removed the [[glass lid]] to use as a partition."] },
        { act: 2, frames: [{ caption: "The rope ran out through the window.", art: { kind: "location", ref: "Gym" } }],
            question: "Where in the gym was the rope tied?", answer: { name: "Window frame and rope", art: { kind: "item", ref: "Rope" } },
            narration: ["They tied a [[rope]] to the gym's [[window frame]]."] },
        { act: 3, frames: [{ caption: "The victim was already waiting.", art: { kind: "sprite", ref: "Ryoma Hoshi" } }],
            question: "Before the murder, what was put on the victim's wrists?", answer: { name: "Handcuffed victim", art: { kind: "sprite", ref: "Ryoma Hoshi" } },
            narration: ["The culprit put the [[handcuffs]] on the victim's wrists."] },
        { act: 3, frames: [{ caption: "Down by the pool, at night.", art: { kind: "location", ref: "Pool" } }],
            question: "What was taken from the pool?", answer: { name: "Rubber inner tube", art: { kind: "item", ref: "Inner tube" } },
            narration: ["Then they took a [[rubber inner tube]] from the pool."] },
        { act: 4, frames: [{ caption: "The body slid down the rope like a ropeway.", art: { kind: "silhouette", ref: "Kirumi Tojo" } }],
            question: "Hitting the brakes was tougher than expected.", answer: { name: "Friction on the glove", art: { kind: "item", ref: "Glove" } },
            narration: ["They sent the body down the rope like a [[ropeway]].", "Braking left [[friction marks]] on the glove."] },
        { act: 4, frames: [{ caption: "Into the gym, through the window.", art: { kind: "location", ref: "Gym" } }],
            question: "Where was the body carried to?", answer: { name: "Into the piranha tank", art: { kind: "item", ref: "Piranha tank" } },
            narration: ["And so the body was carried into the [[piranha tank]], ready for the show.", "They couldn't retrieve the evidence because of the [[rule against swimming at nighttime]]."] },
    ],
    decoys: [
        { name: "Carried the rope", art: { kind: "item", ref: "Rope" } },
        { name: "Hanged inner tube", art: { kind: "item", ref: "Inner tube" } },
        { name: "Broken ladder", art: { kind: "item", ref: "Ladder" } },
        { name: "Wet magic cape", art: { kind: "item", ref: "Cape" } },
    ],
};

// ── Page layouts ───────────────────────────────────────────────────────
// V3-style comic pages: cells as polygons in page percentages (x, y), the
// black gutters built in. Cell 0 is read first (manga order: the right
// strip or the top right), then right to left, top to bottom.
export const PAGE_LAYOUTS = Object.freeze({
    2: [
        [[[47, 1], [99, 1], [99, 99], [43, 99]], [[1, 1], [45.5, 1], [41.5, 99], [1, 99]]],
    ],
    3: [
        [[[72, 1], [99, 1], [99, 99], [70, 99]], [[1, 1], [70.5, 1], [69.5, 47], [1, 53]], [[1, 55], [69.4, 49], [68.5, 99], [1, 99]]],
        [[[45, 1], [99, 1], [99, 56], [47, 62]], [[1, 1], [43, 1], [45, 62.5], [1, 66]], [[1, 68], [99, 58], [99, 99], [1, 99]]],
        [[[60, 1], [99, 1], [99, 99], [52, 99]], [[1, 1], [58, 1], [54, 48], [1, 52]], [[1, 54], [53.6, 50], [50, 99], [1, 99]]],
    ],
    4: [
        [[[74, 1], [99, 1], [99, 99], [72.5, 99]], [[36, 1], [72.5, 1], [71.8, 40], [38, 37]], [[1, 1], [34.5, 1], [36.5, 37], [1, 43]], [[1, 45], [37, 39], [71.5, 42], [70.8, 99], [1, 99]]],
        [[[62, 1], [99, 1], [99, 44], [62, 44]], [[62, 46], [99, 46], [99, 99], [62, 99]], [[1, 1], [60, 1], [60, 66], [1, 58]], [[1, 60], [60, 68], [60, 99], [1, 99]]],
        [[[52, 1], [99, 1], [99, 50], [56, 55]], [[1, 1], [50, 1], [54, 55.5], [1, 60]], [[57.5, 57], [99, 52], [99, 99], [61, 99]], [[1, 62], [55.5, 57.5], [59, 99], [1, 99]]],
    ],
    5: [
        [[[76, 1], [99, 1], [99, 99], [74.5, 99]], [[38, 1], [74.5, 1], [73.8, 48], [39, 52]], [[1, 1], [36.5, 1], [37.5, 52], [1, 56]], [[39, 54], [73.7, 50], [73, 99], [40, 99]], [[1, 58], [37.6, 54], [38.5, 99], [1, 99]]],
        [[[68, 1], [99, 1], [99, 47], [66, 50]], [[35, 1], [66.5, 1], [64.5, 50], [33, 52]], [[1, 1], [33.5, 1], [31.5, 52], [1, 54]], [[45, 54], [99, 49], [99, 99], [48, 99]], [[1, 56], [43.5, 54], [46.5, 99], [1, 99]]],
    ],
});

// A page's layout: its cells, which cell is the blank, and which frame
// (by index) goes in every other cell. Deterministic per page index.
export function pickPageLayout(page, index = 0) {
    const n = Math.max(2, Math.min(5, (page?.frames?.length || 0) + 1));
    const options = PAGE_LAYOUTS[n];
    const cells = options[index % options.length];
    // The blank never takes the first cell (the act title lives there on
    // an act's first page) and moves around from page to page.
    const blank = 1 + ((index * 2 + 1) % (n - 1));
    const frameOf = [];
    let f = 0;
    for (let c = 0; c < n; c += 1) frameOf.push(c === blank ? -1 : f++);
    return { cells, blank, frameOf };
}

// The centre of a polygon (for the reticle and the effects).
export function cellCentre(poly) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

// ── Explanation ────────────────────────────────────────────────────────
// The player's own lines, page by page ([[line, …], …] plus the finale),
// as paragraphs: one per act.
export function compileExplanation(comic, pageLines = [], finale = "") {
    const acts = new Map();
    comic.pages.forEach((p, i) => {
        const lines = (pageLines[i] || []).map((l) => text(l, 600)).filter(Boolean);
        if (!lines.length) return;
        if (!acts.has(p.act)) acts.set(p.act, []);
        acts.get(p.act).push(...lines);
    });
    const paras = [...acts.values()].map((ls) => ls.join(" "));
    const end = text(finale, 300);
    if (end) paras.push(end);
    return paras.join("\n\n");
}

export const DEFAULT_CONDENSE_PROMPT = `Condense this closing argument from a Danganronpa class trial into a short note of 3 to 5 sentences: what happened, in order, and who the culprit is. Keep the speaker's conclusions; add nothing. Plain prose, no lists, no quotation marks.

SPEAKER: {{playerName}}
CLOSING ARGUMENT:
{{text}}`;

export function buildCondensePrompt(template, { text: body = "", playerName = "" } = {}) {
    return renderTemplate(template || DEFAULT_CONDENSE_PROMPT, { text: text(body, 6000), playerName: playerName || "the protagonist" });
}

// A note's fallback when the condense call fails: the words, trimmed.
export function trimNote(body, max = 600) {
    const t = text(body, 10000);
    if (t.length <= max) return t;
    const cut = t.slice(0, max);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    return (end > max * 0.5 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`);
}

export const EXPLAIN_MODES = Object.freeze(["self-note", "self-message", "ai"]);
// Old saves stored who + how; map them onto the three modes.
export function explainModeFrom(settings = {}) {
    if (EXPLAIN_MODES.includes(settings.closingExplainMode)) return settings.closingExplainMode;
    if (settings.closingExplainWriter === "ai") return "ai";
    if (settings.closingExplainDelivery === "chat" && settings.closingExplainWriter === "me") return "self-message";
    return "self-note";
}
