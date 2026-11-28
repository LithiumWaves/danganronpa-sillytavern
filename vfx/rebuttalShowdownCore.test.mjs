import {
    normalizeScenario, parseScenarioText, splitCounterText, splitLongLine, markDefaultWeak, layoutRows,
    segmentHitsRect, slashHits, flickSegment, lineHoldMs, BUILTIN_SCENARIO, MAX_WORDS, ROW_CHARS,
} from "./rebuttalShowdownCore.js";

function assert(cond, msg) {
    if (!cond) throw new Error(msg);
}

const words = (line) => line.rows.flat();
const weakWords = (line) => words(line).filter((w) => w.weak).map((w) => w.text).join(" ");

// The built-in scenario normalises: weak line last, exactly one, 2-hit lines present.
{
    const s = normalizeScenario(BUILTIN_SCENARIO, { opponent: "Kokichi" });
    assert(s && s.opponent === "Kokichi", "opponent kept");
    assert(s.phase1.length === 5 && s.phase1.every((l) => !l.weak && !weakWords(l)), "phase 1 has no weak point");
    assert(s.phase2.filter((l) => l.weak).length === 1, "exactly one weak line");
    assert(s.phase2[s.phase2.length - 1].weak, "weak line is last");
    assert(weakWords(s.phase2[s.phase2.length - 1]) === "no reason to go to the library", "weak words flagged");
    assert(s.phase2.some((l) => l.hits === 2), "some 2-slash lines");
    assert(s.phase2.filter((l) => l.weak).every((l) => l.hits === 1), "weak line is one slash");
}

// Weak marker repairs: none → last line gets one; several → the first stays.
{
    const s = normalizeScenario({ phase1: ["a b c"], phase2: ["First claim here.", "The knife was in the kitchen."] });
    const weak = s.phase2[s.phase2.length - 1];
    assert(weak.weak && weakWords(weak) === "in the kitchen", `default weak marks the tail (${weakWords(weak)})`);
    const s2 = normalizeScenario({ phase1: ["x"], phase2: ["A [[one]] and [[two]].", "Plain line."] });
    const w2 = s2.phase2.find((l) => l.weak);
    assert(weakWords(w2) === "one", "first marker kept, others stripped");
    assert(s2.phase2[s2.phase2.length - 1] === w2, "weak line moved last");
    const s3 = normalizeScenario({ phase1: ["[[stray]] marker in phase one"], phase2: ["[[x]]"] });
    assert(!weakWords(s3.phase1[0]) && s3.phase1[0].text.startsWith("stray"), "phase 1 markers stripped");
}

// Legacy slash-command input (phaseOneLines of chunks) still plays.
{
    const s = normalizeScenario({ phaseOneLines: [["I was", "in my room"], ["Prove it", "then!"]] });
    assert(s && s.phase1.length === 2 && s.phase1[0].text === "I was in my room", "chunks joined");
    assert(s.phase2.length === 1 && s.phase2[0].weak, "attack's last line comes back weak");
}

// Bad input.
assert(normalizeScenario(null) === null && normalizeScenario({ phase1: [] }) === null && normalizeScenario({ phase1: ["  ", '""'] }) === null, "rejects empty");

// Long lines split near the middle, never inside a weak span.
{
    const long = Array.from({ length: 22 }, (_, i) => (i === 9 ? "w9," : `w${i}`)).join(" ");
    const parts = splitLongLine(long);
    assert(parts.length === 2 && parts.every((p) => p.split(" ").length <= MAX_WORDS), "split in two");
    assert(parts[0].endsWith("w9,"), "split at punctuation near the middle");
    const keep = splitLongLine(`${Array.from({ length: 8 }, (_, i) => `a${i}`).join(" ")} [[${Array.from({ length: 10 }, (_, i) => `b${i}`).join(" ")}]]`);
    assert(keep.every((p) => (p.match(/\[\[/g) || []).length === (p.match(/\]\]/g) || []).length), "weak span intact");
}

// markDefaultWeak keeps trailing punctuation outside.
assert(markDefaultWeak("He hid it under the stage!") === "He hid it [[under the stage]]!", markDefaultWeak("He hid it under the stage!"));
assert(markDefaultWeak("Prove it!") === "[[Prove it]]!", markDefaultWeak("Prove it!"));

// Rows: short rows, big words alone, all words kept in order.
{
    const text = "If you are going to claim I am the culprit, then what of the murder weapon?";
    const rows = layoutRows(text);
    const flat = rows.flat().map((w) => w.text).join(" ");
    assert(flat === text, "every word kept in order");
    for (const r of rows) {
        const len = r.map((w) => w.text).join(" ").length;
        assert(r.length === 1 || len <= ROW_CHARS, `row fits (${len})`);
        if (r.some((w) => w.tier === 2 && !w.weak)) assert(r.length === 1, "big words get their own row");
    }
}

// AI reply parsing: JSON in prose, or numbered lines.
{
    const a = parseScenarioText('Sure!\n```json\n{"phase1":["one","two"],"phase2":["three [[four]]"]}\n```');
    assert(a && a.phase1.length === 2 && a.phase2[0].includes("[["), "json");
    const b = parseScenarioText("1: attack one\n1: attack two\n2: back [[here]]");
    assert(b && b.phase1.length === 2 && b.phase2.length === 1, "numbered lines");
    assert(parseScenarioText("nothing useful") === null, "junk");
}

// Counter text: 1–3 lines.
{
    assert(splitCounterText("").length === 0, "empty");
    const one = splitCounterText("That was Himiko.");
    assert(one.length === 1, "short");
    const many = splitCounterText("True, we could've placed the sickle there. But we could not have removed it later. Because we weren't the ones who lifted the cage. That was Himiko.");
    assert(many.length === 3 && many.join(" ").includes("Himiko"), "capped at three, nothing lost");
}

// Slash geometry.
{
    const r = { left: 100, top: 100, right: 200, bottom: 140 };
    assert(segmentHitsRect(50, 120, 250, 120, r), "crosses horizontally");
    assert(segmentHitsRect(150, 50, 150, 200, r), "crosses vertically");
    assert(segmentHitsRect(80, 80, 220, 160, r), "crosses diagonally");
    assert(!segmentHitsRect(50, 50, 250, 60, r), "passes above");
    assert(!segmentHitsRect(50, 200, 90, 90, r), "stops short");
    assert(segmentHitsRect(120, 110, 130, 115, r), "inside");
    assert(segmentHitsRect(50, 96, 250, 96, r, 5), "grazes with padding");
    assert(!segmentHitsRect(50, 96, 250, 96, r, 0), "misses without padding");
    const rects = [r, { left: 300, top: 100, right: 380, bottom: 140 }, null];
    assert(slashHits([0, 120, 260, 120], rects).join() === "0", "only the crossed word");
    assert(slashHits([0, 120, 400, 120], rects).join() === "0,1", "both words");
    const f = flickSegment(500, 300, 10, 0, 200);
    assert(f[0] === 400 && f[2] === 600 && f[1] === 300, "flick along movement");
    const g = flickSegment(500, 300, 0, 0, 200);
    assert(g[0] < 500 && g[1] > 300 && g[2] > 500 && g[3] < 300, "default flick up-right");
}

// Timing: phase 2 faster; 2-slash and weak lines get longer.
{
    const s = normalizeScenario(BUILTIN_SCENARIO);
    const l = s.phase1[0];
    assert(lineHoldMs(l, 2) < lineHoldMs(l, 1), "phase 2 faster");
    const two = s.phase2.find((x) => x.hits === 2);
    assert(lineHoldMs(two, 2) > lineHoldMs({ ...two, hits: 1 }, 2), "2-slash lines last longer");
}

console.log("rebuttalShowdownCore tests passed");
