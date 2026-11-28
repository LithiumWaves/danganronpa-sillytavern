// trial/debateLines.js
//
// Built-in lines for the trial's scripted beats (pure, no DOM):
//   - the contradicted character's reply to a wrong shot,
//   - the player's line after a wrong shot ("I made a mistake..."),
//   - the player's line when a Non-Stop Debate runs out and replays.
// Plus parsing for the AI-written versions.

export const WRONG_REPLY_LINES = [
    "That has nothing to do with what I said!",
    "Such hollow evidence won't change anything.",
    "Huh? What are you even trying to prove with that?",
    "Are you even listening to me? That doesn't contradict a thing.",
    "Nice try, but that doesn't prove me wrong at all.",
    "...That's it? That's your big rebuttal?",
    "You're way off. Think before you start pointing fingers!",
    "That doesn't make any sense. Don't waste our time.",
    "I don't see how that changes what I said one bit.",
    "Hah! You'll have to do better than that.",
    "If that's all you've got, I stand by my statement.",
    "Do you even understand what we're talking about?",
];

export const WRONG_SELF_LINES = [
    "I made a mistake... I need to think it over again!",
    "No, that wasn't it... I have to calm down and think.",
    "Wrong evidence... Let me look at this again.",
    "Damn, that's not it... There has to be something else.",
    "I rushed it... I need to listen more carefully.",
    "That wasn't the right contradiction... Think!",
    "Not that... The answer's in there somewhere.",
    "I can't afford another mistake like that...",
];

// Rebuttal Showdown: the weak point reached you and you said nothing.
export const SILENCE_REPLY_LINES = [
    "What's the matter? Nothing to say?",
    "Hmph. Your silence speaks for itself.",
    "Cat got your tongue? I thought so.",
    "Well? I'm waiting for that brilliant rebuttal of yours.",
    "No answer? Then I'm right, aren't I?",
    "See? You can't argue with the truth.",
    "Quiet all of a sudden... How convenient.",
    "If you've got nothing, stop wasting everyone's time.",
    "That's what I thought. You've got no proof.",
    "Lost your nerve already?",
];

export const SILENCE_SELF_LINES = [
    "I couldn't answer... I need to find the right evidence.",
    "I froze... I have to go over their argument again.",
    "Damn... I let that slip right past me.",
    "There was something wrong in what they said... I just missed it.",
    "I can't stay silent next time. Think!",
    "That was the contradiction... and I said nothing. Again, from the top.",
    "Focus... Listen to every word this time.",
    "I need the right blade for that claim...",
];

export const LOOP_ASIDE_LINES = [
    "There's definitely a contradiction in one of those statements...",
    "If I present the right evidence, I can blow that contradiction away...",
    "Something they said doesn't add up. I just have to find it.",
    "Calm down... Listen to every word. The truth is in there somewhere.",
    "One of those statements is wrong. I'm sure of it.",
    "I can't let anything slip past me. Let's hear it again.",
    "Think... Which statement clashes with what I already know?",
    "There's a weak point in there. I need to aim for it.",
];

// A picker that never repeats the previous pick (when it has a choice).
export function createPicker(lines, rand = Math.random) {
    let last = -1;
    return () => {
        if (!lines.length) return "";
        let i;
        do { i = Math.floor(rand() * lines.length); } while (i === last && lines.length > 1);
        last = i;
        return lines[i];
    };
}

const cleanLine = (s) => String(s ?? "")
    .replace(/^\s*["“'‘]+|["”'’]+\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();

function firstJson(text) {
    const s = String(text ?? "");
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

// AI reaction to a wrong shot: {"reply": [..1-2 lines..], "self": "..."}.
export function parseReactionLines(text) {
    const obj = firstJson(text);
    if (!obj) return null;
    const reply = (Array.isArray(obj.reply) ? obj.reply : [obj.reply]).map(cleanLine).filter(Boolean).slice(0, 2);
    const self = cleanLine(Array.isArray(obj.self) ? obj.self[0] : obj.self);
    if (!reply.length && !self) return null;
    return { reply, self };
}

// AI loop asides: {"lines": ["...", ...]} or one line per row.
export function parseLoopAsides(text) {
    const obj = firstJson(text);
    const raw = obj && Array.isArray(obj.lines) ? obj.lines
        : String(text ?? "").split(/\r?\n/).map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, ""));
    return raw.map(cleanLine).filter((l) => l && l.length <= 200).slice(0, 4);
}

// Reading time for a line in the talk box (AUTO).
export function autoAdvanceMs(text) {
    const n = String(text ?? "").length;
    return Math.max(1600, Math.min(6000, 900 + n * 45));
}
