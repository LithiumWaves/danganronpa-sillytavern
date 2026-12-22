import {
    normalizeComic, normalizeArt, matchCast, createPlayState, placePanel, isLocked, rightNeeded,
    nextOpenPage, splitHighlights, plainNarration, narrationScript, buildClosingNote, renderTemplate,
    SAMPLE_COMIC_RAW, DEFAULT_COMIC_PROMPT, MAX_PAGES, MAX_DECOYS,
    PAGE_LAYOUTS, pickPageLayout, cellCentre, compileExplanation, buildCondensePrompt, trimNote, explainModeFrom,
} from "./closingArgument.js";

function assert(cond, msg) { if (!cond) throw new Error(msg); }
const cast = ["Kirumi Tojo", "Ryoma Hoshi", "Shuichi Saihara", "Himiko Yumeno"];

// Cast matching: full names from first names, unknown names kept.
assert(matchCast("kirumi", cast) === "Kirumi Tojo", "first name matches");
assert(matchCast("Nobody", cast) === "Nobody", "unknown kept");

// The culprit never shows their face before the finale.
{
    const a = normalizeArt({ kind: "sprite", ref: "Kirumi" }, { cast, culprit: "Kirumi Tojo" });
    assert(a.kind === "silhouette" && a.ref === "Kirumi Tojo", "culprit sprite becomes a silhouette");
    const b = normalizeArt({ kind: "sprite", ref: "Ryoma" }, { cast, culprit: "Kirumi Tojo" });
    assert(b.kind === "sprite" && b.ref === "Ryoma Hoshi", "others stay sprites");
    assert(normalizeArt({ kind: "weird" }).kind === "text", "unknown kind is text");
    assert(normalizeArt({ kind: "sprite" }).kind === "text", "a sprite with no one is text");
}

// The sample normalizes into a playable comic.
const comic = normalizeComic(SAMPLE_COMIC_RAW, { cast, player: "Shuichi Saihara" });
{
    assert(comic && comic.pages.length === 8, "8 pages");
    assert(comic.culprit === "Kirumi Tojo", "culprit matched");
    assert(comic.panels.filter((p) => p.correct).length === 8, "one right panel per page");
    assert(comic.panels.filter((p) => !p.correct).length === 4, "4 decoys");
    const names = comic.panels.map((p) => p.name.toLowerCase());
    assert(new Set(names).size === names.length, "unique panel names");
    assert(comic.pages.every((p, i) => comic.panels.find((x) => x.id === p.blank.answerId).pageIndex === i), "answers point at their page");
    assert(comic.pages.map((p) => p.act).join() === "1,1,2,2,3,3,4,4", "acts in order");
    assert(comic.panels.some((p) => p.lockedUntil > 0), "a panel is locked");
}

// Junk and limits.
{
    assert(normalizeComic(null) === null && normalizeComic({ pages: [] }) === null, "nothing → null");
    const many = {
        pages: Array.from({ length: 14 }, (_, i) => ({ question: `Q${i}?`, answer: { name: `A${i}` } })),
        decoys: [{ name: "A1" }, ...Array.from({ length: 10 }, (_, i) => ({ name: `D${i}` }))],
    };
    const c = normalizeComic(many, { cast });
    assert(c.pages.length === MAX_PAGES, "pages clamped");
    assert(c.panels.filter((p) => !p.correct).length === MAX_DECOYS, "decoys clamped");
    assert(!c.panels.some((p) => !p.correct && p.name === "A1"), "a decoy never matches an answer");
    assert(c.pages.every((p) => p.narration.length), "every page has narration");
    const dup = normalizeComic({ pages: [1, 1, 2, 3, 4].map((n) => ({ question: "q?", answer: { name: `X${n}` } })) });
    assert(dup.pages.length === 4, "duplicate answers dropped");
}

// Placement is judged on the spot.
{
    const st = createPlayState(comic, { hearts: 5 });
    const ans = (i) => comic.pages[i].blank.answerId;
    const decoy = comic.panels.find((p) => !p.correct && !p.lockedUntil).id;
    let r = placePanel(comic, st, decoy, 0);
    assert(!r.ok && r.wrong && st.hearts === 4 && !st.placed[0], "wrong costs a heart and bounces back");
    r = placePanel(comic, st, ans(1), 0);
    assert(r.wrong && st.hearts === 3, "another page's answer is wrong here");
    const lateId = ans(comic.pages.length - 1);
    assert(isLocked(comic, st, lateId), "the last answer starts locked");
    r = placePanel(comic, st, lateId, comic.pages.length - 1);
    assert(!r.ok && r.reason === "locked" && st.hearts === 3, "locked panels can't be placed and cost nothing");
    const need = rightNeeded(comic, st, lateId);
    let unlockedSeen = false;
    for (let i = 0; i < comic.pages.length - 1; i += 1) {
        r = placePanel(comic, st, ans(i), i);
        assert(r.ok, `page ${i} accepts its answer`);
        if (r.unlocked.includes(lateId)) unlockedSeen = i + 1 === need;
    }
    assert(unlockedSeen, "the lock opens after exactly N right answers");
    assert(placePanel(comic, st, ans(0), 0).reason === "filled", "a filled page stays filled");
    assert(nextOpenPage(st, 0) === comic.pages.length - 1, "next open page");
    r = placePanel(comic, st, lateId, comic.pages.length - 1);
    assert(r.ok && r.done && nextOpenPage(st) === -1, "done when every page is right");
}

// Losing every heart.
{
    const st = createPlayState(comic, { hearts: 1 });
    const decoy = comic.panels.find((p) => !p.correct && !p.lockedUntil).id;
    assert(placePanel(comic, st, decoy, 0).dead, "out of hearts");
}

// Highlights.
{
    const s = splitHighlights("the [[glass lid]] to put {{imp|inside}}.");
    assert(s.length === 5 && s[1].hot && s[1].text === "glass lid" && s[3].text === "inside", "highlights split");
    assert(plainNarration("a [[b]] c") === "a b c", "plain text");
    const script = narrationScript(comic);
    assert(script.startsWith("Act 1:") && script.includes("Act 4:") && !script.includes("[["), "script");
}

// Notes and templates.
{
    const n = buildClosingNote({ mode: "note", text: "It was her.", culprit: "Kirumi Tojo", player: "Shuichi" });
    assert(n.includes("[CLOSING ARGUMENT]") && n.includes("It was her.") && n.includes("Kirumi Tojo"), "hidden note carries the argument");
    assert(!buildClosingNote({ mode: "chat" }).includes('"""'), "chat mode doesn't repeat the text");
    assert(renderTemplate("{{a}} {{b}}", { a: 1 }) === "1 {{b}}", "template");
    assert(DEFAULT_COMIC_PROMPT.includes("{{caseTruth}}"), "comic prompt has the truth slot");
}

// Page layouts: every polygon inside the page, the blank never first, every
// frame placed exactly once.
{
    for (const [n, opts] of Object.entries(PAGE_LAYOUTS)) {
        for (const cells of opts) {
            assert(cells.length === Number(n), `layout ${n} has ${n} cells`);
            for (const poly of cells) assert(poly.length >= 3 && poly.every(([x, y]) => x >= 0 && x <= 100 && y >= 0 && y <= 100), "cells inside the page");
        }
    }
    for (let frames = 0; frames <= 6; frames += 1) {
        for (let i = 0; i < 9; i += 1) {
            const page = { frames: Array.from({ length: frames }, () => ({})) };
            const l = pickPageLayout(page, i);
            assert(l.blank > 0 && l.blank < l.cells.length, "blank never first");
            const used = l.frameOf.filter((f) => f >= 0);
            assert(l.frameOf[l.blank] === -1 && new Set(used).size === used.length, "frames placed once");
            assert(used.length === l.cells.length - 1, "every other cell has a frame");
        }
    }
    const [cx, cy] = cellCentre([[0, 0], [10, 0], [10, 20], [0, 20]]);
    assert(cx === 5 && cy === 10, "cell centre");
}

// New art fields.
{
    const a = normalizeArt({ kind: "sprite", ref: "Ryoma", sfx: "KICK!<b>", expression: "Shocked", shot: "close" }, { cast });
    assert(a.sfx === "KICK!b" && a.expression === "shocked" && a.shot === "close", "sfx, expression, shot");
    assert(normalizeArt({ kind: "item", ref: "x", shot: "zoom" }).shot === "wide", "unknown shot falls back");
}

// The player's own explanation.
{
    const lines = comic.pages.map((_, i) => (i === 0 ? ["It began at the show.", ""] : i === 2 ? ["The lid was moved."] : []));
    const out = compileExplanation(comic, lines, "Am I wrong, Kirumi?");
    assert(out.split("\n\n").length === 3 && out.startsWith("It began at the show.") && out.endsWith("Am I wrong, Kirumi?"), "paragraphs per act");
    assert(buildCondensePrompt("", { text: "abc", playerName: "S" }).includes("abc"), "condense prompt");
    const long = "One sentence here. ".repeat(60);
    const t = trimNote(long, 100);
    assert(t.length <= 101 && t.endsWith("."), "trimmed at a sentence");
    assert(explainModeFrom({ closingExplainWriter: "ai" }) === "ai", "old ai");
    assert(explainModeFrom({ closingExplainWriter: "me", closingExplainDelivery: "chat" }) === "self-message", "old me+chat");
    assert(explainModeFrom({}) === "self-note", "default");
    assert(buildClosingNote({ mode: "summary", text: "short" }).includes("short"), "summary note");
}

console.log("closingArgument tests passed");
