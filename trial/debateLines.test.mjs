import { WRONG_REPLY_LINES, WRONG_SELF_LINES, LOOP_ASIDE_LINES, SILENCE_REPLY_LINES, SILENCE_SELF_LINES, createPicker, parseReactionLines, parseLoopAsides, autoAdvanceMs } from "./debateLines.js";

function assert(cond, msg) { if (!cond) throw new Error(msg); }

assert(SILENCE_REPLY_LINES.length >= 8 && SILENCE_SELF_LINES.length >= 6, "silence pools");
assert(WRONG_REPLY_LINES.length >= 10 && WRONG_SELF_LINES.length >= 6 && LOOP_ASIDE_LINES.length >= 6, "pools");
{
    const pick = createPicker(["a", "b", "c"]);
    let prev = pick();
    for (let i = 0; i < 200; i++) { const n = pick(); assert(n !== prev, "no back-to-back repeat"); prev = n; }
    assert(createPicker(["x"])() === "x" && createPicker([])() === "", "edge pools");
}
{
    const r = parseReactionLines('Sure: {"reply": ["\\"Hah!\\"", "That proves nothing."], "self": "I made a mistake..."}');
    assert(r && r.reply.length === 2 && r.reply[0] === "Hah!" && r.self.startsWith("I made"), "reaction json");
    assert(parseReactionLines('{"reply": "Only one."}').reply.length === 1, "single reply");
    assert(parseReactionLines("nope") === null, "junk");
}
{
    assert(parseLoopAsides('{"lines": ["One.", "Two."]}').length === 2, "json asides");
    assert(parseLoopAsides("1. First line\n2. Second line\n").join("|") === "First line|Second line", "numbered asides");
}
assert(autoAdvanceMs("") === 1600 && autoAdvanceMs("x".repeat(500)) === 6000, "auto bounds");
console.log("debateLines tests passed");
