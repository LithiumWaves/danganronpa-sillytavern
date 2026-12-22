import {
    resolveMinigameId, parseAiMinigameMarkers, stripAiMinigameMarkers, matchCastName,
    buildAiMinigamePrompt, pickThoughtLine, cleanThoughtLine, buildThoughtLinePrompt,
    buildMinigameResultNote, minigameAssertion, THOUGHT_LINES,
} from "./aiMinigames.js";

function assert(cond, msg) { if (!cond) throw new Error(msg); }

// ── ids and aliases ──
assert(resolveMinigameId("hangmans_gambit") === "hangmans_gambit", "canonical id");
assert(resolveMinigameId("Hangman's Gambit") === "hangmans_gambit", "label spelling");
assert(resolveMinigameId("question-time") === "question_time", "dashes");
assert(resolveMinigameId("Mind Mine") === "mind_mine", "spaces");
assert(resolveMinigameId("QuestionTruth") === "question_truth", "camel");
assert(resolveMinigameId("logic_dive") === "logic_dive" && resolveMinigameId("Logic Dive") === "logic_dive", "Logic Dive");
assert(resolveMinigameId("Psyche Taxi") === "psyche_taxi" && resolveMinigameId("taxi") === "psyche_taxi", "Psyche Taxi");
assert(resolveMinigameId("closing_argument") === null, "not one the AI can start");
assert(resolveMinigameId("") === null && resolveMinigameId(null) === null, "junk");

// ── markers ──
{
    const t = `"Then tell me, who was in the library?"\nV3C| MINIGAME: question_time | who was in the library`;
    const m = parseAiMinigameMarkers(t);
    assert(m.length === 1 && m[0].type === "minigame" && m[0].id === "question_time", "minigame marker");
    assert(m[0].focus === "who was in the library", "focus");
}
{
    const m = parseAiMinigameMarkers("V3C｜ MINIGAME: Hangman's Gambit");
    assert(m.length === 1 && m[0].id === "hangmans_gambit" && m[0].focus === "", "full-width bar, no focus");
}
{
    const m = parseAiMinigameMarkers("**V3C| REBUTTAL: Kaede Akamatsu**");
    assert(m.length === 1 && m[0].type === "rebuttal" && m[0].name === "Kaede Akamatsu", "rebuttal, markdown stripped");
}
assert(parseAiMinigameMarkers("V3C| MINIGAME: closing argument | x").length === 0, "unknown minigame dropped");
assert(parseAiMinigameMarkers("V3C| MINIGAME: logic dive | x")[0]?.id === "logic_dive", "Logic Dive marker");
assert(parseAiMinigameMarkers("V3C| REBUTTAL:   ").length === 0, "empty name dropped");
assert(parseAiMinigameMarkers("no markers here").length === 0, "none");
{
    const m = parseAiMinigameMarkers("V3C| REBUTTAL: A\nV3C| MINIGAME: mind_mine");
    assert(m[0].type === "rebuttal" && m[1].type === "minigame", "reply order");
}

// ── stripping ──
{
    const t = "Line one.\nV3C| MINIGAME: mind_mine | the idea\nLine two. V3C| REBUTTAL: Bob";
    const s = stripAiMinigameMarkers(t);
    assert(!/V3C/.test(s) && s.includes("Line one.") && s.includes("Line two."), "stripped");
}

// ── cast names ──
{
    const cast = ["Kaede Akamatsu", "Shuichi Saihara", "Kokichi Ouma"];
    assert(matchCastName("kaede akamatsu", cast) === "Kaede Akamatsu", "case-insensitive");
    assert(matchCastName("Kokichi", cast) === "Kokichi Ouma", "first name");
    assert(matchCastName("Monokuma", cast) === null, "not in cast");
    assert(matchCastName("", cast) === null, "empty");
}

// ── prompt gating ──
assert(buildAiMinigamePrompt({}) === "", "nothing allowed");
assert(buildAiMinigamePrompt({ allowRebuttal: true, assertion: "", player: "A", cast: ["A", "B"] }) === "", "rebuttal needs an assertion");
assert(buildAiMinigamePrompt({ allowRebuttal: true, assertion: "It was B.", player: "A", cast: ["A"] }) === "", "rebuttal needs someone else");
{
    const p = buildAiMinigamePrompt({ allowMinigame: true, player: "Shuichi" });
    assert(p.includes("V3C| MINIGAME: hangmans_gambit") && p.includes("Shuichi") && !p.includes("REBUTTAL"), "minigame only");
}
{
    const p = buildAiMinigamePrompt({ allowRebuttal: true, assertion: "The knife was planted.", player: "Shuichi", cast: ["Shuichi", "Kaito", "Maki"] });
    assert(p.includes("V3C| REBUTTAL:") && p.includes("The knife was planted.") && p.includes("Kaito, Maki") && !p.includes("(Shuichi"), "rebuttal only, player left out of cast");
    assert(!p.includes("MINIGAME"), "no minigame block");
}
{
    const p = buildAiMinigamePrompt({ allowMinigame: true, allowRebuttal: true, assertion: "x", player: "A", cast: ["B"], minigameTemplate: "MG {{player}}", rebuttalTemplate: "RB {{assertion}} {{cast}}" });
    assert(p.includes("MG A") && p.includes("RB x B"), "edited templates");
}

// ── thought lines ──
{
    const l = pickThoughtLine("question_time", "the murder weapon", () => 0);
    assert(l === "...The murder weapon. If I can just point that out...", `capitalised focus: ${l}`);
    const p = pickThoughtLine("hangmans_gambit", "", () => 0.99);
    assert(THOUGHT_LINES.hangmans_gambit.plain.includes(p), "plain pool");
    for (const id of Object.keys(THOUGHT_LINES)) {
        for (let i = 0; i < 3; i++) assert(!pickThoughtLine(id, "x", () => i / 3).includes("{focus}"), `filled ${id}`);
    }
    assert(pickThoughtLine("nope", "") !== "", "unknown id falls back");
}
assert(cleanThoughtLine('"...The weapon. If I can point that out..."') === "...The weapon. If I can point that out...", "quotes");
assert(cleanThoughtLine("Shuichi: ...Think.") === "...Think.", "name prefix");
assert(cleanThoughtLine("") === "" && cleanThoughtLine("ok") === "", "junk");
assert(buildThoughtLinePrompt({ id: "mind_mine", focus: "the alibi", player: "Shuichi" }).includes("the alibi"), "prompt has focus");
assert(THOUGHT_LINES.rebuttal.plain.includes(pickThoughtLine("rebuttal", "", () => 0)), "rebuttal has its own lines");
{
    const r = buildThoughtLinePrompt({ id: "rebuttal", player: "Kaede" });
    assert(r.includes("Rebuttal Showdown") && r.includes("objected"), "rebuttal prompt");
}

// ── result notes ──
assert(buildMinigameResultNote({ id: "question_time", answer: "" }) === "", "no answer, no note");
assert(buildMinigameResultNote({ id: "question_truth", player: "A", answer: "Bloody Knife", question: "What was used?" }).includes("Bloody Knife"), "note");
assert(minigameAssertion({ id: "hangmans_gambit", answer: "POISON", question: "How did they die?" }) === "How did they die? — POISON.", "assertion");
assert(minigameAssertion({ id: "question_truth", answer: "Knife" }).includes("Knife"), "truth assertion");

console.log("aiMinigames: all tests passed");
