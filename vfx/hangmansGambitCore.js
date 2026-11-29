// The rules behind DR1's and DR2's Hangman's Gambit, without the DOM.
// - DR1: letters float across the screen; shoot the next letter of the
//   answer. Any other letter is a penalty.
// - DR2: letters cross the screen from every side. Two of the same letter
//   touching merge into a big letter, which is what goes into the blanks;
//   different letters touching explode. Big letters you don't want can be
//   destroyed.
// Answers can be phrases (CHESS PIECE, UNDER THE FLOOR); the blanks fill in
// order and spaces are skipped.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function shuffle(arr, rng = Math.random) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function pickFrom(arr, rng = Math.random) {
    return arr[Math.floor(rng() * arr.length) % arr.length];
}

// Uppercase A–Z and single spaces only.
export function normalizeAnswer(answer) {
    return String(answer ?? "").toUpperCase().replace(/[^A-Z ]+/g, " ").replace(/\s+/g, " ").trim();
}

export function isPhraseAnswer(answer) {
    return normalizeAnswer(answer).includes(" ");
}

// One slot per character: { char, space, index }.
export function answerSlots(answer) {
    return normalizeAnswer(answer).split("").map((char, index) => ({ char, space: char === " ", index }));
}

// The answer's letter positions, in order (spaces left out).
export function letterTargets(answer) {
    return answerSlots(answer).filter((s) => !s.space).map((s) => s.index);
}

// The slot index of the next blank, or -1 once the answer is complete.
export function nextBlankIndex(answer, filledCount) {
    const targets = letterTargets(answer);
    return filledCount >= 0 && filledCount < targets.length ? targets[filledCount] : -1;
}

// The letter that fills the next blank, or null once the answer is complete.
export function nextNeededLetter(answer, filledCount) {
    const idx = nextBlankIndex(answer, filledCount);
    return idx < 0 ? null : normalizeAnswer(answer)[idx];
}

// Every letter of the answer once, plus `fillerCount` others.
export function buildLetterPool(answer, fillerCount, rng = Math.random) {
    const needed = [...new Set(normalizeAnswer(answer).replace(/ /g, "").split(""))];
    const others = shuffle(ALPHABET.filter((l) => !needed.includes(l)), rng);
    return needed.concat(others.slice(0, Math.max(0, fillerCount | 0)));
}

export const CLASSIC_PRESETS = Object.freeze({
    dr1: [null,
        { maxLetters: 5,  spawnMs: 1300, speed: 70,  fillers: 4,  guaranteeEvery: 3 },
        { maxLetters: 7,  spawnMs: 1100, speed: 95,  fillers: 6,  guaranteeEvery: 4 },
        { maxLetters: 9,  spawnMs: 900,  speed: 125, fillers: 8,  guaranteeEvery: 5 },
        { maxLetters: 11, spawnMs: 760,  speed: 155, fillers: 10, guaranteeEvery: 6 },
        { maxLetters: 13, spawnMs: 620,  speed: 190, fillers: 12, guaranteeEvery: 7 },
    ],
    dr2: [null,
        { maxLetters: 4,  spawnMs: 1800, speed: 55,  fillers: 3, guaranteeEvery: 2 },
        { maxLetters: 5,  spawnMs: 1600, speed: 65,  fillers: 4, guaranteeEvery: 2 },
        { maxLetters: 6,  spawnMs: 1400, speed: 80,  fillers: 5, guaranteeEvery: 3 },
        { maxLetters: 8,  spawnMs: 1200, speed: 100, fillers: 7, guaranteeEvery: 3 },
        { maxLetters: 10, spawnMs: 1000, speed: 120, fillers: 8, guaranteeEvery: 4 },
    ],
});

export function classicPreset(style, difficulty) {
    const list = CLASSIC_PRESETS[style === "dr2" ? "dr2" : "dr1"];
    return list[Math.min(5, Math.max(1, (difficulty | 0) || 2))];
}

// DR1: the next letter to float in. The needed letter turns up at least once
// every `guaranteeEvery` spawns unless one is already on screen.
export function pickDr1Letter({ needed, pool, spawnsSinceNeeded = 0, guaranteeEvery = 4, neededOnScreen = false, rng = Math.random }) {
    if (needed && !neededOnScreen && spawnsSinceNeeded >= guaranteeEvery - 1) return needed;
    const list = pool && pool.length ? pool : ALPHABET;
    return pickFrom(list, rng);
}

// DR2: the next wave, one letter or two of the same. The needed letter comes
// as a twin pair at least every `guaranteeEvery` waves, so a merge is always
// possible.
export function pickDr2Wave({ needed, pool, wavesSinceNeeded = 0, guaranteeEvery = 3, pairChance = 0.45, rng = Math.random }) {
    if (needed && wavesSinceNeeded >= guaranteeEvery - 1) return [needed, needed];
    const list = pool && pool.length ? pool : ALPHABET;
    const letter = pickFrom(list, rng);
    return rng() < pairChance ? [letter, letter] : [letter];
}

// DR2: a letter entering from one of the four edges, headed across the screen
// toward a point in the middle area. `side` 0 top, 1 right, 2 bottom, 3 left.
export function edgeSpawn({ width, height }, speed, rng = Math.random, margin = 40) {
    const side = Math.floor(rng() * 4) % 4;
    const along = 0.12 + rng() * 0.76;
    let x, y;
    if (side === 0)      { x = width * along;  y = -margin; }
    else if (side === 1) { x = width + margin; y = height * along; }
    else if (side === 2) { x = width * along;  y = height + margin; }
    else                 { x = -margin;        y = height * along; }
    const tx = width  * (0.25 + rng() * 0.5);
    const ty = height * (0.25 + rng() * 0.5);
    const dx = tx - x, dy = ty - y;
    const len = Math.hypot(dx, dy) || 1;
    return { x, y, vx: (dx / len) * speed, vy: (dy / len) * speed, side };
}

// A twin entering beside another letter, same heading, offset sideways so the
// two don't touch on their own.
export function twinOf(spawn, gap) {
    const len = Math.hypot(spawn.vx, spawn.vy) || 1;
    const nx = -spawn.vy / len, ny = spawn.vx / len;
    return { ...spawn, x: spawn.x + nx * gap, y: spawn.y + ny * gap };
}

export function circlesTouch(a, b) {
    const r = (a.r || 0) + (b.r || 0);
    const dx = a.x - b.x, dy = a.y - b.y;
    return dx * dx + dy * dy <= r * r;
}

// Off screen by more than `margin`, and moving away.
export function isGone(l, { width, height }, margin = 80) {
    return (l.x < -margin && l.vx <= 0) || (l.x > width + margin && l.vx >= 0)
        || (l.y < -margin && l.vy <= 0) || (l.y > height + margin && l.vy >= 0);
}

// DR2: what happens when two letters touch.
// - "merge":   two small, same letter → one big letter;
// - "absorb":  a small letter runs into a big one of the same letter and is
//              swallowed (no harm);
// - "explode": different letters → both are destroyed and the player is hurt;
// - "none":    two big letters of the same kind pass through each other.
export function resolveCollision(a, b) {
    if (a.letter !== b.letter) return "explode";
    if (!a.big && !b.big) return "merge";
    if (a.big && b.big) return "none";
    return "absorb";
}

// Where a merge leaves the big letter: the midpoint, at the average heading,
// slowed down so it can be clicked.
export function mergedLetter(a, b, slow = 0.55) {
    return {
        letter: a.letter,
        big: true,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        vx: ((a.vx + b.vx) / 2) * slow,
        vy: ((a.vy + b.vy) / 2) * slow,
    };
}

// The outcome of putting a letter into the next blank.
export function placeLetter(answer, filledCount, letter) {
    const needed = nextNeededLetter(answer, filledCount);
    if (!needed) return { ok: false, done: true, filledCount };
    if (String(letter).toUpperCase() !== needed) return { ok: false, done: false, filledCount };
    const next = filledCount + 1;
    return { ok: true, done: next >= letterTargets(answer).length, filledCount: next, index: nextBlankIndex(answer, filledCount) };
}

// ── The puzzle prompt (editable in EDIT HANGMAN'S GAMBIT PROMPT) ───────────
// DR1 and DR2 answers are often phrases (CHESS PIECE, UNDER THE FLOOR); V3's
// stay one word.
export const DEFAULT_HANGMAN_PROMPT = `You are generating a Hangman's Gambit puzzle for a Danganronpa-style class trial.

TRIAL CONTEXT
Topic: {{topic}}
Goal: {{goal}}
Suspects: {{suspects}}{{caseTruth}}

Generate ONE puzzle: a short question relevant to this trial, and its answer.

REQUIREMENTS
- Question is 4–12 words and ends with a question mark.
{{answerRules}}
- The answer must plausibly answer the question.

Respond in EXACTLY this format and nothing else:
QUESTION: <your question>
ANSWER: <ANSWER IN UPPERCASE>{{extraContext}}`;

const ANSWER_LIMITS = Object.freeze({
    v3:  { maxWords: 1, minLetters: 5, maxLetters: 10 },
    dr1: { maxWords: 3, minLetters: 4, maxLetters: 16 },
    dr2: { maxWords: 3, minLetters: 4, maxLetters: 16 },
});

function answerLimits(style) {
    return ANSWER_LIMITS[style] || ANSWER_LIMITS.v3;
}

export function hangmanAnswerRules(style) {
    const { maxWords, minLetters, maxLetters } = answerLimits(style);
    return maxWords === 1
        ? `- Answer is a SINGLE English word, ${minLetters}–${maxLetters} letters, UPPERCASE, letters A–Z only (no spaces, hyphens, numbers, or punctuation).`
        : `- Answer is 1–${maxWords} English words (a word or a short phrase, like CHESS PIECE or UNDER THE FLOOR), ${minLetters}–${maxLetters} letters in all not counting spaces, UPPERCASE, letters A–Z and single spaces only (no hyphens, numbers, or punctuation).`;
}

// { question, answer } from the AI's reply, or null if it doesn't fit.
export function parseHangmanPuzzle(text, style = "v3") {
    const raw = String(text ?? "");
    const q = raw.match(/QUESTION:\s*(.+)/i);
    const a = raw.match(/ANSWER:\s*(.+)/i);
    if (!q || !a) return null;
    const { maxWords, minLetters, maxLetters } = answerLimits(style);
    const answer = maxWords === 1
        ? (a[1].match(/[A-Za-z]+/)?.[0] || "").toUpperCase()
        : normalizeAnswer(a[1].replace(/[<>*_"']/g, ""));
    const question = q[1].trim().replace(/^["']|["']$/g, "");
    const words = answer.split(" ").filter(Boolean).length;
    const letters = answer.replace(/ /g, "").length;
    if (!question || words < 1 || words > maxWords || letters < minLetters || letters > maxLetters) return null;
    return { question, answer };
}
