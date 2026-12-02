// trial/aiMinigames.js
//
// AI-started minigames (pure, no DOM). With "AI starts minigames" on, the AI
// is told during a Class Trial that it may start one of four minigames when
// the story calls for it, by ending its reply with a hidden marker:
//
//   V3C| MINIGAME: hangmans_gambit | the culprit's alibi
//
// and, only right after the protagonist has asserted something (a debate's
// explanation, or a minigame's answer), that a character who doubts it may
// interrupt and start a Rebuttal Showdown, as in the games:
//
//   V3C| REBUTTAL: Kaede Akamatsu
//
// Before a minigame the camera goes to the player's character and a thought
// line shows in the text box ("...The murder weapon. If I can just point
// that out..."); the generic lines for that are here too.

export const AI_MINIGAME_PROMPT_KEY = "dangan_ai_minigames";
export const MINIGAME_RESULT_PROMPT_KEY = "dangan_minigame_result";

// id → what the launcher is, and the names the AI might write instead.
export const AI_MINIGAMES = Object.freeze({
    question_time: { label: "Question Time", aliases: ["questiontime", "qt", "question"] },
    question_truth: { label: "Question Truth", aliases: ["questiontruth", "qtruth", "truth"] },
    mind_mine: { label: "Mind Mine", aliases: ["mindmine", "mine", "mm"] },
    hangmans_gambit: { label: "Hangman's Gambit", aliases: ["hangmansgambit", "hangman", "hangmans", "gambit", "hg"] },
    logic_dive: { label: "Logic Dive", aliases: ["logicdive", "dive", "ld"] },
    psyche_taxi: { label: "Psyche Taxi", aliases: ["psychetaxi", "taxi", "pt"] },
});

function canonicalKey(s) {
    return String(s || "").toLowerCase().replace(/[^a-z]/g, "");
}

// The id for whatever name the AI wrote, or null.
export function resolveMinigameId(name) {
    const key = canonicalKey(name);
    if (!key) return null;
    for (const [id, def] of Object.entries(AI_MINIGAMES)) {
        if (canonicalKey(id) === key || def.aliases.includes(key)) return id;
    }
    return null;
}

const MINIGAME_RE = /V3C\s*[|｜]\s*MINI[\s_-]?GAME\s*:\s*([^|｜\n\r]*)(?:[|｜]\s*([^\n\r]*))?/gi;
const REBUTTAL_RE = /V3C\s*[|｜]\s*REBUTTAL\s*:\s*([^\n\r]*)/gi;

function cleanFocus(s) {
    return String(s || "").replace(/[*_`"“”]+/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
}

function cleanName(s) {
    return String(s || "").replace(/[*_`"“”[\]()]+/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
}

// [{ type: "minigame", id, focus, index } | { type: "rebuttal", name, index }]
// in reply order. Unknown minigames and empty names are dropped.
export function parseAiMinigameMarkers(text) {
    const src = String(text || "");
    const out = [];
    for (const m of src.matchAll(MINIGAME_RE)) {
        const id = resolveMinigameId(m[1]);
        if (id) out.push({ type: "minigame", id, focus: cleanFocus(m[2]), index: m.index });
    }
    for (const m of src.matchAll(REBUTTAL_RE)) {
        const name = cleanName(m[1]);
        if (name) out.push({ type: "rebuttal", name, index: m.index });
    }
    return out.sort((a, b) => a.index - b.index);
}

// Removes the markers from shown text (whole marker lines, then any inline).
export function stripAiMinigameMarkers(text) {
    return String(text || "")
        .split(/\r?\n/)
        .filter((line) => !/^[\s*_`~]*V3C\s*[|｜]\s*(?:MINI[\s_-]?GAME|REBUTTAL)\s*:/i.test(line))
        .join("\n")
        .replace(/V3C\s*[|｜]\s*(?:MINI[\s_-]?GAME|REBUTTAL)\s*:[^\n\r]*/gi, "");
}

// Finds `name` among the cast (case- and accent-insensitive, first names
// too). Returns the cast's spelling, or null.
export function matchCastName(name, cast = []) {
    const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
    const want = norm(name);
    if (!want) return null;
    const list = (cast || []).map((c) => String(c || "")).filter(Boolean);
    const exact = list.find((c) => norm(c) === want);
    if (exact) return exact;
    const partial = list.filter((c) => norm(c).split(/\s+/).includes(want) || want.split(/\s+/).includes(norm(c).split(/\s+/)[0]));
    return partial.length === 1 ? partial[0] : null;
}

export const DEFAULT_AI_MINIGAME_TEMPLATE = `[TRIAL MINIGAMES]
When — and only when — the trial's story naturally calls for it, you may start one of these by ending your reply with its marker on its own line. Write the lead-up in the story (the question being asked, {{player}} struggling to recall), then the marker. Don't write the answer; {{player}} works it out in the minigame.
- Hangman's Gambit: {{player}} is grasping for a word or name they can't quite bring to mind.
  V3C| MINIGAME: hangmans_gambit | what they are trying to recall
- Mind Mine: {{player}} is piecing scattered thoughts together into one idea.
  V3C| MINIGAME: mind_mine | the idea taking shape
- Question Time: someone puts a direct question to {{player}} that has one right answer (who, where, what).
  V3C| MINIGAME: question_time | what the question is about
- Question Truth: someone asks {{player}} to point out the piece of evidence that settles a question.
  V3C| MINIGAME: question_truth | what the evidence has to show
- Logic Dive: {{player}} has to reason step by step through a chain of questions to reach a conclusion.
  V3C| MINIGAME: logic_dive | the conclusion being worked toward
- Psyche Taxi: {{player}}'s thoughts are a jumble of several questions that need answering to see the whole picture.
  V3C| MINIGAME: psyche_taxi | what the whole picture is about
The part after the second bar is a short topic (a few words). Most replies need no marker; use these sparingly, at real turning points.`;

export const DEFAULT_AI_REBUTTAL_TEMPLATE = `[REBUTTAL SHOWDOWN]
{{player}} has just asserted: {{assertion}}
If, and only if, one of the others ({{cast}}) would genuinely doubt or reject this, have that character cut in to object, in character and forcefully, then end your reply with this marker on its own line:
V3C| REBUTTAL: Their Full Name
That starts a one-on-one Rebuttal Showdown between them and {{player}}. If nobody would object, write no marker.`;

const HEADER = "The lines below describe hidden markers this game reads from your replies. Write a marker exactly as shown, on its own line, at the very end. The reader never sees markers, so never mention or explain them, and characters never react to them. Use at most one marker per reply.";

function fill(template, vars) {
    return String(template || "").replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? ""));
}

// The prompt for this reply. "" when neither is allowed.
export function buildAiMinigamePrompt({
    allowMinigame = false,
    allowRebuttal = false,
    assertion = "",
    player = "",
    cast = [],
    minigameTemplate = DEFAULT_AI_MINIGAME_TEMPLATE,
    rebuttalTemplate = DEFAULT_AI_REBUTTAL_TEMPLATE,
} = {}) {
    const who = String(player || "").trim() || "the protagonist";
    const others = (cast || []).map((c) => String(c || "").trim()).filter((c) => c && c !== who);
    const parts = [];
    if (allowRebuttal && String(assertion || "").trim() && others.length) {
        parts.push(fill(rebuttalTemplate || DEFAULT_AI_REBUTTAL_TEMPLATE, {
            player: who,
            assertion: String(assertion).trim().replace(/\s+/g, " ").slice(0, 600),
            cast: others.join(", "),
        }).trim());
    }
    if (allowMinigame) {
        parts.push(fill(minigameTemplate || DEFAULT_AI_MINIGAME_TEMPLATE, { player: who }).trim());
    }
    const body = parts.filter(Boolean);
    return body.length ? `${HEADER}\n\n${body.join("\n\n")}` : "";
}

// Generic thought lines before each minigame. `{focus}` lines need a topic.
export const THOUGHT_LINES = Object.freeze({
    question_time: {
        focus: [
            "...{focus}. If I can just point that out...",
            "...{focus}... There's only one answer to that.",
            "...It all comes down to {focus}. I have to get this right.",
        ],
        plain: [
            "...There's only one answer. I have to get this right...",
            "...Think. Who could it be...?",
            "...I know this. I just have to say it.",
        ],
    },
    question_truth: {
        focus: [
            "...{focus}... There's evidence that proves it.",
            "...{focus}. I've seen something that shows it...",
            "...If I'm right about {focus}, the proof is right in front of me.",
        ],
        plain: [
            "...There's evidence that answers this. Which one...?",
            "...I've got proof. I just need the right piece.",
            "...One of the clues settles this. Think!",
        ],
    },
    mind_mine: {
        focus: [
            "...{focus}... It's all tangled up. I need to clear my head.",
            "...{focus}... The pieces are there. I just have to dig them out.",
            "...Something about {focus}... It's right on the tip of my mind.",
        ],
        plain: [
            "...My thoughts are all over the place. I need to sort them out.",
            "...There's an idea buried in here somewhere...",
            "...It's starting to come together... Just a little more.",
        ],
    },
    hangmans_gambit: {
        focus: [
            "...{focus}... What was it? It's on the tip of my tongue...",
            "...{focus}... I know the word. I just have to grab it.",
            "...{focus}... Come on, remember!",
        ],
        plain: [
            "...What was it...? It's on the tip of my tongue...",
            "...There's a word for it... I just need to find it.",
            "...Come on... Remember!",
        ],
    },
    logic_dive: {
        focus: [
            "...{focus}... One step at a time. I can get there.",
            "...{focus}. If I follow the logic all the way down...",
            "...{focus}... Each answer leads to the next. Dive in!",
        ],
        plain: [
            "...One question leads to the next. I just have to follow it down.",
            "...Step by step... the logic will get me there.",
            "...Focus. Answer each one and keep going.",
        ],
    },
    psyche_taxi: {
        focus: [
            "...{focus}... I have to put my thoughts in order.",
            "...{focus}. The answers are out there. I just have to pick them up.",
            "...{focus}... Let's take this one question at a time.",
        ],
        plain: [
            "...My head's a mess. Time to sort it out, one question at a time.",
            "...The answers are scattered. I'll gather them up.",
            "...Let's get these thoughts where they need to go.",
        ],
    },
    // Someone doubted what you said (AI-started Rebuttal Showdown).
    rebuttal: {
        focus: [
            "...{focus}... They think I'm wrong? Then I'll cut right through it.",
            "...{focus}. I won't back down on this.",
            "...They're doubting {focus}... I just have to find the flaw in what they say.",
        ],
        plain: [
            "...They think I'm wrong? Then I'll cut right through their argument.",
            "...I won't back down. There has to be a flaw in what they're saying.",
            "...Fine. If they want a fight, I'll prove it.",
        ],
    },
});

// One generic thought line for `id`, using `focus` when there is one.
export function pickThoughtLine(id, focus = "", rng = Math.random) {
    const set = THOUGHT_LINES[id] || THOUGHT_LINES.question_time;
    const f = cleanFocus(focus);
    const pool = f ? set.focus : set.plain;
    let line = pool[Math.floor(rng() * pool.length) % pool.length];
    if (f) {
        // Capitalise when the topic opens the sentence ("...The murder weapon.").
        line = line.replace(/\.\.\.\{focus\}/, `...${f.charAt(0).toUpperCase()}${f.slice(1)}`).replace(/\{focus\}/g, f);
    }
    return line;
}

// The prompt for an AI-written thought line.
export function buildThoughtLinePrompt({ id, focus = "", player = "", recent = "" } = {}) {
    const label = AI_MINIGAMES[id]?.label || (id === "rebuttal" ? "Rebuttal Showdown" : "a trial minigame");
    const who = String(player || "").trim() || "the protagonist";
    const why = {
        question_time: `${who} is about to answer a direct question with one right answer.`,
        question_truth: `${who} is about to point out the evidence that settles a question.`,
        mind_mine: `${who} is about to sort scattered thoughts into one idea.`,
        hangmans_gambit: `${who} is grasping for a word or name on the tip of their tongue.`,
        rebuttal: `Someone just objected to what ${who} said, and ${who} is about to argue back and prove them wrong.`,
    }[id] || `${who} is about to work something out.`;
    return `A Danganronpa class trial. ${why} (${label}.)
${focus ? `It's about: ${cleanFocus(focus)}\n` : ""}${recent ? `\nRECENT TRIAL:\n${String(recent).slice(-1500)}\n` : ""}
Write ${who}'s one short inner thought just before (under 15 words), in first person, trailing off with "..." like the games (e.g. "...The murder weapon. If I can just point that out..."). Don't give away any answer. No name, no quotes, no narration.
Reply with ONLY the line.`;
}

// Cleans an AI-written thought line; "" if unusable.
export function cleanThoughtLine(raw) {
    const line = String(raw || "")
        .split(/\r?\n/).map((l) => l.trim()).find((l) => l && !/^(?:here|sure|okay)\b/i.test(l)) || "";
    const out = line.replace(/^[A-Za-z .'-]{1,40}:\s+/, "").replace(/^[*"“'\s]+|[*"”'\s]+$/g, "").trim();
    return out.length >= 3 && out.length <= 200 ? out : "";
}

// The one-shot note the AI gets after a minigame is won, so the story
// follows the answer.
export function buildMinigameResultNote({ id, player = "", answer = "", question = "" } = {}) {
    const who = String(player || "").trim() || "The protagonist";
    const a = String(answer || "").trim();
    if (!a) return "";
    const q = String(question || "").trim();
    const what = {
        question_time: q ? `answered "${q}" with: ${a}` : `worked out the answer: ${a}`,
        question_truth: q ? `answered "${q}" with the evidence: ${a}` : `pointed out the evidence: ${a}`,
        hangmans_gambit: q ? `realised the answer to "${q}": ${a}` : `realised: ${a}`,
        mind_mine: `realised: ${a}`,
    }[id] || `worked out: ${a}`;
    return `[TRIAL] ${who} just ${what}. This is now part of the trial: let the story follow it.`;
}

// The assertion a minigame's answer makes, for the Rebuttal Showdown window.
export function minigameAssertion({ id, answer = "", question = "" } = {}) {
    const a = String(answer || "").trim();
    if (!a) return "";
    const q = String(question || "").trim();
    if (id === "question_truth") return q ? `${q} — the evidence "${a}" proves it.` : `The evidence "${a}" settles it.`;
    return q ? `${q} — ${a}.` : a;
}
