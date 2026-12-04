// The hidden Case File: what really happens in a chapter's murder. It's
// planned when Monokuma hands out a motive, before anyone dies, so daily life
// can foreshadow it and the investigation has a real answer. The player never
// sees it unless they choose to (a spoiler-gated editor comes later).
//
// Clues listed here are anchors, facts the story must make findable, not the
// full list: Truth Bullets still come from the chat, and new ones found there
// are added as emergent clues.

import { normalizeExamine } from "./examine.js";

export const CASE_STATUS = Object.freeze({
    PLANNED: "planned",     // motive announced, murder not yet happened
    COMMITTED: "committed", // the murder night has passed
    CLOSED: "closed",       // the trial is over
    AVERTED: "averted",     // the deadline passed with no murder; Monokuma's penalty instead
});

// How a motive works. An announcement is Monokuma's offer or threat; an
// object is a personal item each student gets (DR1's DVDs, V3's motive
// videos); a condition afflicts some of the cast (Despair Disease).
export const MOTIVE_KINDS = Object.freeze({
    announcement: {
        label: "Announcement",
        line: "an announcement: Monokuma's offer or threat, the same for everyone.",
        fields: "",
    },
    object: {
        label: "Personal items",
        line: "personal items: every student (the player too) gets their own item with hidden contents, like DR1's DVDs or V3's motive videos. Only its owner knows what's inside.",
        fields: '"items": [{ "owner": "student name (one per student, the player included)", "title": "what the item is, e.g. \'Leon\'s DVD\'", "contents": "what it shows or says, 1-2 sentences, personal to its owner", "evidence": true only for at most one item that ends up as evidence of the murder }],',
    },
    condition: {
        label: "Condition",
        line: "a condition: some students are afflicted by something (like DR2's Despair Disease, or hunger) until the case is closed.",
        fields: '"afflicted": ["student names who are afflicted (1-3, never the killer\'s victim alone)"], "effect": "how the affliction changes how they act, 1 sentence",',
    },
});
export const MOTIVE_KIND_IDS = Object.freeze(Object.keys(MOTIVE_KINDS));

// The kind of the next motive, per the "Motive kinds" setting.
export function pickMotiveKind({ setting = "mixed", rng = Math.random } = {}) {
    if (setting !== "mixed") return "announcement";
    const r = rng();
    return r < 0.4 ? "announcement" : r < 0.8 ? "object" : "condition";
}

// Days the cast has between the motive and the murder, counting the day it's
// announced. The murder happens on the night of the deadline day at the latest.
export const DEFAULT_MOTIVE_DEADLINE_DAYS = 2;
export const MAX_MOTIVE_DEADLINE_DAYS = 4;

const LIMITS = { clues: 8, foreshadowing: 4, witnesses: 6, timeline: 10, text: 600 };

// How many clues ("key evidence") a plan hides: Settings → Gameplay → Key
// evidence per case. Some cases in the games have 20 or more.
export const DEFAULT_CASE_CLUES = 8;
export const MIN_CASE_CLUES = 3;
export const MAX_CASE_CLUES = 30;

export function clampCaseClueCount(value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return DEFAULT_CASE_CLUES;
    return Math.max(MIN_CASE_CLUES, Math.min(MAX_CASE_CLUES, n));
}

// The range the prompt asks for: up to `count`, and not far short of it.
export function caseClueRange(count) {
    const hi = clampCaseClueCount(count);
    const lo = Math.max(MIN_CASE_CLUES, Math.min(hi, Math.round(hi * 0.75)));
    return { lo, hi };
}

// The Monokuma File fields a killer's trick can hide.
export const FILE_FIELDS = Object.freeze(["timeOfDeath", "cause", "injuries"]);

// How a case is put together. Most are "standard"; the rest are the series'
// twists. `line` is what the planner is told; `fields` the extra JSON it adds.
export const CASE_SHAPES = Object.freeze({
    standard: {
        label: "Standard",
        about: "One student kills another.",
        line: "One student kills another.",
        fields: "",
    },
    wrong_victim: {
        label: "Wrong victim",
        about: "The killer aims at someone else, but the plan goes wrong and the victim dies instead (Teruteru and the Imposter).",
        line: "The killer aims at someone else (\"intendedVictim\"), but the plan goes wrong and \"victim\" dies instead, like Teruteru killing the Imposter instead of Nagito.",
        fields: '"intendedVictim": "the student the killer meant to kill (not the victim)",',
    },
    attacker_victim: {
        label: "The attacker dies",
        about: "The victim attacked the killer first, meaning to kill them, and died in the struggle (Sayaka). The killer is still the blackened.",
        line: "The \"victim\" planned to kill the \"killer\" and attacked first, but died in the struggle, like Sayaka in DR1 Chapter 1. The killer is still the blackened.",
        fields: "",
    },
    double: {
        label: "Two bodies",
        about: "Two bodies, the second found during the investigation, each with its own Monokuma File (DR1 and DR2 Chapter 3). The trial is about the first victim.",
        line: "There are two bodies, like DR1 Chapter 3 and DR2 Chapter 3. Give \"secondVictim\": its own killer (the same student or another), body room and Monokuma File. The second body is found during the investigation of the first. The Class Trial names the first victim's killer.",
        fields: '"secondVictim": { "name": "student name", "killer": "student name", "body": { "room": "room id", "state": "the scene, 1-2 sentences" }, "monokumaFile": { "timeOfDeath": "", "cause": "", "injuries": "" } },',
    },
    suicide: {
        label: "Suicide",
        about: "The victim takes their own life or stages their own death (Sakura, Nagito). The vote's answer is the victim.",
        line: "The \"victim\" takes their own life or stages their own death, like Sakura or Nagito; set \"killer\" to the victim's name. Others may still have touched the scene.",
        fields: "",
    },
    accomplice: {
        label: "Accomplice",
        about: "Someone helps the killer, but only the killer is the blackened (Peko and Fuyuhiko).",
        line: "Someone helps the killer (\"accomplices\"), like Peko and Fuyuhiko. Only the killer is the blackened.",
        fields: '"accomplices": ["student names who help (not the killer or the victim)"],',
    },
    decoy: {
        label: "Decoy",
        about: "Someone tries to kill the victim and believes they did, but the real killer struck (a twist on Kaede).",
        line: "Someone (\"decoy\") tries to kill the victim and believes they succeeded, but their attempt failed and the real killer struck, a twist on Kaede in V3 Chapter 1.",
        fields: '"decoy": "the student who wrongly believes they did it (not the killer or the victim)",',
    },
});
export const SHAPE_IDS = Object.freeze(Object.keys(CASE_SHAPES));

// How often a plan is a twist, per the "Case twists" setting.
const TWIST_CHANCE = { off: 0, sometimes: 0.25, often: 0.55 };

// The shape of the next plan: standard most of the time, else a twist that
// isn't the same as the last case's.
export function pickCaseShape({ twists = "sometimes", lastShape = "", rng = Math.random } = {}) {
    const chance = TWIST_CHANCE[twists] ?? TWIST_CHANCE.sometimes;
    if (rng() >= chance) return "standard";
    const options = SHAPE_IDS.filter((id) => id !== "standard" && id !== lastShape);
    return options[Math.floor(rng() * options.length) % options.length] || "standard";
}

// Times a foreshadowing moment is offered without making it into a reply
// before it's set aside.
export const MAX_BEAT_ATTEMPTS = 3;

function text(value, max = LIMITS.text) {
    return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function list(value) {
    return Array.isArray(value) ? value : [];
}

function nameKey(name) {
    return text(name).toLowerCase();
}

// Matches a name the model wrote to a cast member: exact, then first name.
function matchCastName(raw, castNames) {
    const key = nameKey(raw);
    if (!key) return "";
    const exact = castNames.find((n) => nameKey(n) === key);
    if (exact) return exact;
    const partial = castNames.filter((n) => nameKey(n).split(" ").includes(key) || key.split(" ").includes(nameKey(n).split(" ")[0]));
    return partial.length === 1 ? partial[0] : "";
}

function roomKey(value) {
    return text(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// Matches a room the model wrote to one on the map: its id or name, ignoring
// case, spaces and underscores, then a name contained in the other.
export function matchRoom(raw, rooms) {
    const key = roomKey(raw);
    if (!key) return null;
    const exact = rooms.find((r) => roomKey(r.id) === key || roomKey(r.label) === key);
    if (exact) return exact;
    const loose = rooms.filter((r) => {
        const label = roomKey(r.label);
        return label && (key.includes(label) || label.includes(key));
    });
    return loose.length === 1 ? loose[0] : null;
}

export function buildCaseGenerationPrompt({
    cast = [],
    player = "",
    rooms = [],
    day = 1,
    chapterLabel = "",
    deadlineDays = DEFAULT_MOTIVE_DEADLINE_DAYS,
    recentChat = "",
    routines = [],
    rules = "",
    shape = "standard",
    motiveKind = "announcement",
    closedAtNight = [],
    events = [],
    clueCount = DEFAULT_CASE_CLUES,
} = {}) {
    const caseShape = CASE_SHAPES[shape] || CASE_SHAPES.standard;
    const clueRange = caseClueRange(clueCount);
    const kind = MOTIVE_KINDS[motiveKind] || MOTIVE_KINDS.announcement;
    const castLines = cast
        .map((c) => `- ${c.name}${c.ultimate ? ` (Ultimate ${c.ultimate})` : ""}`)
        .join("\n");
    const roomLines = rooms.map((r) => `- ${r.id}: ${r.label}`).join("\n");
    const lastDay = day + Math.max(0, deadlineDays - 1);

    return `Plan the next murder of a Danganronpa killing game. Nobody has died yet: Monokuma is about to announce a motive, and one student will give in to it.

STORY SO FAR: ${chapterLabel || "Chapter"}, Day ${day}.
THE PLAYER: ${player || "the protagonist"}. The player is never the killer or the victim.

STUDENTS (pick the killer and the victim from these names only):
${castLines || "- (none)"}

ROOMS (copy a room's id exactly, the part before the colon; never invent rooms):
${roomLines || "- (none)"}

${events.length ? `UPCOMING GROUP EVENTS (a public murder's gathering can be one of these; give its id as the gathering's "eventId"):\n${events.join("\n")}\n\n` : ""}${closedAtNight.length ? `ROOMS LOCKED AT NIGHT (nobody can be in them at night; use it for alibis and the timeline): ${closedAtNight.join(", ")}\n\n` : ""}${routines.length ? `WHERE PEOPLE USUALLY ARE (base alibis, witnesses and the timeline on these):\n${routines.join("\n")}\n\n` : ""}${rules ? `SCHOOL REGULATIONS (the plan may exploit them, never openly break one Monokuma would punish):\n${rules}\n\n` : ""}RECENT EVENTS:
${recentChat || "(nothing yet)"}

CASE SHAPE: ${caseShape.line}

MOTIVE KIND: ${kind.line}

Reply with one compact JSON object and nothing else: start your reply with { and end it with }. Keep every text short (under 30 words). The fields:
{
  "motive": { "title": "short name of the motive", "description": "what Monokuma offers or threatens, 1-2 sentences", "announcement": "Monokuma announcing it, in his voice, 2-4 sentences", "penalty": "what Monokuma does if the deadline passes and nobody has killed, in his voice, 1-2 sentences", "timeLimit": true only if the penalty is that everyone dies (V3's time limit), otherwise false },
  ${kind.fields ? `${kind.fields}\n  ` : ""}
  "killer": "student name",
  "victim": "student name",
  "body": { "room": "room id where the body is left", "state": "what the scene looks like when the body is found, 1-2 sentences" },
  "clues": [{ "text": "a fact the investigation can find", "room": "room id", "witness": "student name or empty" }],
  "motiveLink": "why the motive pushes the killer to kill, 1-2 sentences",
  "method": "how the murder is done and covered up, 2-3 sentences",
  "weapon": "the weapon",
  "murderDay": ${day} to ${lastDay},
  "murderTime": "day" or "night" (when on that day the murder happens),
  "murderStyle": "hidden" or "public",
  "gathering": { "room": "room id", "description": "the event that brings everyone together", "eventId": "the id of the upcoming group event it is, or empty" } (only for a public murder, otherwise null),
  "monokumaFile": { "timeOfDeath": "what the file reports", "cause": "what the file reports", "injuries": "other wounds or details, or empty", "concealed": [{ "field": "timeOfDeath, cause or injuries", "truth": "the real fact the file can't state, and why" }] },
  "timeline": ["short events in order, from the killer's preparation to the body being left"],
  "foreshadowing": [{ "text": "a small, innocent-looking moment during the coming days that later turns out to matter", "characters": ["student names involved"] }],
  ${caseShape.fields ? `${caseShape.fields}\n  ` : ""}"witnesses": [{ "name": "student name", "account": "what they saw or heard, and when" }]
}

Rules:
- ${clueRange.lo === clueRange.hi ? `Exactly ${clueRange.hi}` : `${clueRange.lo} to ${clueRange.hi}`} clues${clueRange.hi > 12 ? " (a big case: spread them over many rooms and witnesses, small concrete details each, several red herrings)" : ""}. Each clue sits in a room from the list, or comes from a witness. Together they must make the killer deducible, with at least one red herring.
- 2 to ${LIMITS.foreshadowing} foreshadowing moments that look harmless now.
- Keep the killer in character: the motive has to plausibly break them.
- The monokumaFile is the official autopsy handed to everyone: neutral facts only, nothing that names or points straight at the killer. If the killer's trick hides or fakes something, the file reports only what can be established: "Unknown", a broad range, or what it appears to be (e.g. a body kept cold to hide the time of death gets "Unknown"; a staged suicide reports the apparent cause). Put the hidden truth in "concealed". Usually nothing is concealed.
- Most murders are "hidden": done in secret, the body found later. A "public" murder happens during a gathering with others present, in the dark or in confusion, so nobody sees who did it (like a séance or a blackout at a party); give the gathering, and make one foreshadowing moment someone proposing it. The body room of a public murder is the gathering room.
- The murder may be foiled if someone is with the killer or the victim; the penalty is what happens if it never happens at all.
- Only use the students and rooms listed above.`;
}

// Reads the JSON object out of a model's reply, however it came back:
// wrapped in reasoning (<think>…</think>), prose or code fences, with smart
// quotes or trailing commas, or cut off before the end. A cut-off reply is
// closed at its last complete value; validation decides if enough survived.
// Returns { value, cutOff } or { value: null, reason }.
export function parseLooseJson(raw) {
    let s = String(raw ?? "")
        .replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1>/gi, "")
        .replace(/<(think|thinking|reasoning)>[\s\S]*$/i, (m) => (m.includes("{") ? m.slice(m.indexOf("{")) : ""))
        .replace(/```(?:json)?/gi, "");
    const start = s.indexOf("{");
    if (start < 0) return { value: null, reason: "no-json" };
    s = s.slice(start).replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");

    // Walk the text once: where the outermost object ends, and the commas
    // (outside strings) a cut-off reply can be trimmed back to.
    const stack = [];
    const cuts = [];
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let i = 0; i < s.length; i += 1) {
        const ch = s[i];
        if (inString) {
            if (escaped) escaped = false;
            else if (ch === "\\") escaped = true;
            else if (ch === '"') inString = false;
            continue;
        }
        if (ch === '"') inString = true;
        else if (ch === "{" || ch === "[") stack.push(ch);
        else if (ch === "}" || ch === "]") {
            stack.pop();
            if (!stack.length) { end = i; break; }
        } else if (ch === ",") cuts.push({ at: i, stack: [...stack] });
    }

    const attempt = (text) => {
        for (const t of [text, text.replace(/,\s*([}\]])/g, "$1")]) {
            try { return JSON.parse(t); } catch { /* next */ }
        }
        return undefined;
    };
    const closers = (open) => open.slice().reverse().map((c) => (c === "{" ? "}" : "]")).join("");

    if (end >= 0) {
        const value = attempt(s.slice(0, end + 1));
        return value !== undefined ? { value, cutOff: false } : { value: null, reason: "invalid" };
    }
    // Cut off: close what's open, or trim back to an earlier complete value.
    const whole = attempt(s + (inString ? '"' : "") + closers(stack));
    if (whole !== undefined) return { value: whole, cutOff: true };
    for (let k = cuts.length - 1; k >= 0 && k >= cuts.length - 60; k -= 1) {
        const value = attempt(s.slice(0, cuts[k].at) + closers(cuts[k].stack));
        if (value !== undefined) return { value, cutOff: true };
    }
    return { value: null, reason: "cut-off" };
}

// The parsed object, or null.
export function extractJsonObject(raw) {
    return parseLooseJson(raw).value;
}

// Validates the model's plan against the actual cast and map. Returns
// { caseFile } or { error } with a reason.
export function parseCaseFileResponse(raw, {
    cast = [],
    player = "",
    rooms = [],
    day = 1,
    chapterIndex = 0,
    deadlineDays = DEFAULT_MOTIVE_DEADLINE_DAYS,
    now = Date.now(),
    shape: wantedShape = "",
    motiveKind = "announcement",
    events = [],
    clueCount = DEFAULT_CASE_CLUES,
} = {}) {
    const parsed = typeof raw === "object" && raw !== null ? { value: raw } : parseLooseJson(raw);
    const data = parsed.value;
    if (!data) {
        return {
            error: parsed.reason === "cut-off" ? "The reply was cut off before the plan was complete." : "The reply wasn't a JSON object.",
            reason: parsed.reason,
        };
    }

    const castNames = cast.map((c) => c.name).filter((n) => n && nameKey(n) !== nameKey(player));
    const ownerNames = player ? [...castNames, player] : castNames;
    let shape = SHAPE_IDS.includes(wantedShape) ? wantedShape : SHAPE_IDS.includes(data.shape) ? data.shape : "standard";
    const victim = matchCastName(data.victim, castNames);
    // A suicide's "killer" is the victim, whatever the model wrote.
    const killer = shape === "suicide" ? victim : matchCastName(data.killer, castNames);
    if (!killer) return { error: `The killer "${text(data.killer, 60)}" isn't one of the students.` };
    if (!victim) return { error: `The victim "${text(data.victim, 60)}" isn't one of the students.` };
    if (killer === victim && shape !== "suicide") return { error: "The killer and the victim are the same student." };

    const motive = data.motive || {};
    if (!text(motive.title)) return { error: "The motive has no title." };

    const deadlineDay = day + Math.max(0, Math.min(MAX_MOTIVE_DEADLINE_DAYS, deadlineDays) - 1);
    const murderDay = Math.min(deadlineDay, Math.max(day, Math.round(Number(data.murderDay)) || deadlineDay));

    const bodyRoom = matchRoom(data.body?.room, rooms);
    if (!bodyRoom) return { error: `The body's room "${text(data.body?.room, 60)}" isn't on the map.` };

    // A clue in a room that isn't on the map (and not from a witness) is
    // moved to the crime scene rather than lost.
    const clues = list(data.clues).map((c) => {
        const witness = matchCastName(c?.witness, castNames);
        const room = matchRoom(c?.room, rooms) || (witness ? null : bodyRoom);
        return {
            text: text(c?.text),
            roomId: room?.id || "",
            roomLabel: room?.label || "",
            witness,
        };
    }).filter((c) => c.text && (c.roomId || c.witness)).slice(0, clampCaseClueCount(clueCount));
    if (clues.length < MIN_CASE_CLUES) {
        return {
            error: parsed.cutOff
                ? "The reply was cut off before enough clues were written."
                : "The plan has fewer than 3 clues.",
            reason: parsed.cutOff ? "cut-off" : "",
        };
    }
    // A twist whose extra details are missing or wrong falls back to a
    // standard case rather than losing the whole plan.
    let extras = parseShapeExtras(shape, data, { castNames, rooms, killer, victim });
    let warning = "";
    if (extras.error) {
        warning = `The "${shape}" twist was dropped: ${extras.error}`;
        shape = "standard";
        extras = {};
    }

    const motiveExtras = parseMotiveExtras(motiveKind, data, { ownerNames, castNames });

    const isPublic = data.murderStyle === "public";
    // A gathering that is one of the upcoming group events takes its room
    // and time slot.
    const event = isPublic && data.gathering?.eventId
        ? events.find((e) => e.id === text(data.gathering.eventId, 60) && e.day <= deadlineDay)
        : null;
    const eventRoom = event ? rooms.find((r) => r.id === event.roomId) || { id: event.roomId, label: event.roomLabel || event.roomId } : null;
    const gatheringRoom = isPublic ? (eventRoom || matchRoom(data.gathering?.room, rooms) || bodyRoom) : null;

    const caseFile = normalizeCaseFile({
        ...extras,
        shape,
        status: CASE_STATUS.PLANNED,
        createdAt: now,
        createdDay: day,
        chapterIndex,
        motive: {
            title: motive.title,
            description: motive.description,
            announcement: motive.announcement,
            deadlineDay,
            penalty: motive.penalty,
            timeLimit: motive.timeLimit === true,
            ...motiveExtras,
        },
        killer,
        victim,
        motiveLink: data.motiveLink,
        method: data.method,
        weapon: data.weapon,
        murderDay: event ? Math.max(day, event.day) : murderDay,
        murderTime: event ? event.time : data.murderTime,
        murderStyle: isPublic ? "public" : "hidden",
        gathering: gatheringRoom
            ? { roomId: gatheringRoom.id, roomLabel: gatheringRoom.label, description: data.gathering?.description || event?.title, eventId: event?.id || "" }
            : null,
        body: { roomId: bodyRoom.id, roomLabel: bodyRoom.label, state: data.body?.state },
        monokumaFile: data.monokumaFile,
        timeline: data.timeline,
        clues,
        foreshadowing: list(data.foreshadowing).map((f) => ({
            text: f?.text,
            characters: list(f?.characters).map((n) => matchCastName(n, castNames)).filter(Boolean),
        })),
        witnesses: list(data.witnesses)
            .map((w) => ({ name: matchCastName(w?.name, castNames), account: w?.account }))
            .filter((w) => w.name && w.name !== victim),
    });
    return warning ? { caseFile, warning } : { caseFile };
}

// The motive kind's own fields. A kind whose details are missing falls back
// to a plain announcement.
function parseMotiveExtras(kind, data, { ownerNames, castNames }) {
    if (kind === "object") {
        const items = {};
        let evidence = false;
        for (const it of list(data.items || data.motive?.items)) {
            const owner = matchCastName(it?.owner, ownerNames);
            if (!owner || items[owner] || !text(it?.contents)) continue;
            const isEvidence = it?.evidence === true && !evidence;
            evidence = evidence || isEvidence;
            items[owner] = { title: it?.title, contents: it?.contents, evidence: isEvidence };
        }
        return Object.keys(items).length ? { kind, items } : { kind: "announcement" };
    }
    if (kind === "condition") {
        const afflicted = [...new Set(list(data.afflicted || data.motive?.afflicted).map((n) => matchCastName(n, castNames)).filter(Boolean))];
        const effect = data.effect || data.motive?.effect;
        return afflicted.length && text(effect) ? { kind, afflicted, effect } : { kind: "announcement" };
    }
    return { kind: "announcement" };
}

// The twist's own fields from the model's plan, checked against the cast and
// map. Returns the fields, or { error }.
function parseShapeExtras(shape, data, { castNames, rooms, killer, victim }) {
    const other = (raw) => {
        const name = matchCastName(raw, castNames);
        return name && name !== killer && name !== victim ? name : "";
    };
    switch (shape) {
        case "wrong_victim": {
            const intendedVictim = other(data.intendedVictim);
            return intendedVictim ? { intendedVictim } : { error: "no intended victim among the students." };
        }
        case "accomplice": {
            const accomplices = [...new Set(list(data.accomplices).map(other).filter(Boolean))];
            return accomplices.length ? { accomplices } : { error: "no accomplice among the students." };
        }
        case "decoy": {
            const decoy = other(data.decoy);
            return decoy ? { decoy } : { error: "no decoy among the students." };
        }
        case "double": {
            const sv = data.secondVictim || {};
            const name = other(sv.name);
            const room = matchRoom(sv.body?.room, rooms);
            const secondKiller = matchCastName(sv.killer, castNames) || killer;
            if (!name) return { error: "no second victim among the students." };
            if (!room) return { error: "the second body's room isn't on the map." };
            if (nameKey(secondKiller) === nameKey(name)) return { error: "the second victim can't be their own killer." };
            return {
                secondVictim: {
                    name,
                    killer: secondKiller,
                    body: { roomId: room.id, roomLabel: room.label, state: sv.body?.state },
                    monokumaFile: sv.monokumaFile,
                },
            };
        }
        default:
            return {};
    }
}

// Cleans a stored or edited Case File so later code can trust its shape.
export function normalizeCaseFile(raw) {
    if (!raw || typeof raw !== "object") return null;
    const status = Object.values(CASE_STATUS).includes(raw.status) ? raw.status : CASE_STATUS.PLANNED;
    const createdDay = Math.max(1, Number(raw.createdDay) || 1);
    const deadlineDay = Math.max(createdDay, Number(raw.motive?.deadlineDay) || createdDay);
    // Rows keep their ids; new ones (from generation or the editor) get the
    // next free one.
    const taken = new Set([...list(raw.clues), ...list(raw.foreshadowing), ...list(raw.emergentClues)]
        .map((r) => r?.id).filter((v) => typeof v === "string" && v));
    let n = 0;
    const id = (prefix, value) => {
        if (typeof value === "string" && value) return value;
        let next;
        do { next = `${prefix}${++n}`; } while (taken.has(next));
        taken.add(next);
        return next;
    };
    return {
        version: 1,
        status,
        createdAt: Number(raw.createdAt) || 0,
        createdDay,
        chapterIndex: Math.max(0, Number(raw.chapterIndex) || 0),
        motive: {
            title: text(raw.motive?.title, 80),
            description: text(raw.motive?.description),
            announcement: text(raw.motive?.announcement, 900),
            deadlineDay,
            // Phase D: what kind of motive, and what happens if nobody kills.
            kind: MOTIVE_KIND_IDS.includes(raw.motive?.kind) ? raw.motive.kind : "announcement",
            penalty: text(raw.motive?.penalty),
            timeLimit: raw.motive?.timeLimit === true,
            items: normalizeMotiveItems(raw.motive?.items),
            afflicted: [...new Set(list(raw.motive?.afflicted).map((n) => text(n, 80)).filter(Boolean))].slice(0, 6),
            effect: text(raw.motive?.effect, 300),
        },
        // Murder attempts that were foiled, and the one-time notes about it:
        // the killer hears their attempt failed; everyone hears the penalty.
        attempts: Math.max(0, Math.round(Number(raw.attempts) || 0)),
        foiledNote: Boolean(raw.foiledNote),
        penaltyNote: Boolean(raw.penaltyNote),
        // The player chose to let Monokuma relent instead of a time limit.
        relented: Boolean(raw.relented),
        shape: SHAPE_IDS.includes(raw.shape) ? raw.shape : "standard",
        killer: text(raw.killer, 80),
        victim: text(raw.victim, 80),
        // The twist's own people (only for their shapes; kept otherwise so a
        // shape change in the editor doesn't lose them).
        intendedVictim: text(raw.intendedVictim, 80),
        accomplices: [...new Set(list(raw.accomplices).map((n) => text(n, 80)).filter(Boolean))].slice(0, 3),
        decoy: text(raw.decoy, 80),
        secondVictim: normalizeSecondVictim(raw.secondVictim),
        motiveLink: text(raw.motiveLink),
        method: text(raw.method, 900),
        weapon: text(raw.weapon, 120),
        murderDay: Math.min(deadlineDay, Math.max(createdDay, Number(raw.murderDay) || deadlineDay)),
        murderTime: raw.murderTime === "day" ? "day" : "night",
        murderStyle: raw.murderStyle === "public" && raw.gathering?.roomId ? "public" : "hidden",
        gathering: raw.murderStyle === "public" && raw.gathering?.roomId
            ? {
                roomId: text(raw.gathering.roomId, 120),
                roomLabel: text(raw.gathering.roomLabel, 120),
                description: text(raw.gathering.description),
                eventId: text(raw.gathering.eventId, 60),
            }
            : null,
        // Phase-1 plans had no body room; the first clue's room stands in.
        body: {
            roomId: text(raw.body?.roomId, 120) || firstClueRoom(raw).roomId,
            roomLabel: text(raw.body?.roomLabel, 120) || firstClueRoom(raw).roomLabel,
            state: text(raw.body?.state),
        },
        monokumaFile: normalizeMonokumaFile(raw.monokumaFile),
        committedAt: raw.committedAt && Number(raw.committedAt.day)
            ? { day: Number(raw.committedAt.day), time: raw.committedAt.time === "day" ? "day" : "night" }
            : null,
        discovered: Boolean(raw.discovered),
        // The three-witness rule: the body has been seen (by the player) but
        // not announced yet, and who has seen it, in order.
        bodyFound: Boolean(raw.bodyFound),
        bodySeenBy: seenList(raw.bodySeenBy),
        lastBeatSlot: text(raw.lastBeatSlot, 40),
        pendingNote: raw.pendingNote === "discovered" ? "discovered" : "",
        // How the motive reaches the cast: Monokuma's own reply announcing it
        // (pendingMotiveSpeech, by motiveSpeaker), or the monitors, which the
        // next reply reacts to once (motiveJustAnnounced).
        pendingMotiveSpeech: Boolean(raw.pendingMotiveSpeech),
        motiveSpeaker: text(raw.motiveSpeaker, 80),
        motiveJustAnnounced: raw.motiveJustAnnounced === "monitor" ? "monitor" : "",
        // Where Monokuma's in-person announcement sits in the chat, so
        // cancelling the motive can remove it; -1 when there is none.
        motiveMessageIndex: Number.isInteger(raw.motiveMessageIndex) ? raw.motiveMessageIndex : -1,
        // Examine mode: each room's spots, and the partner who reacts next to
        // what the player just examined (a one-time note for their reply).
        examine: normalizeExamine(raw.examine),
        pendingReaction: raw.pendingReaction?.speaker
            ? {
                speaker: text(raw.pendingReaction.speaker, 80),
                player: text(raw.pendingReaction.player, 80),
                label: text(raw.pendingReaction.label, 120),
                narration: text(raw.pendingReaction.narration, 600),
                found: text(raw.pendingReaction.found, 200),
            }
            : null,
        timeline: list(raw.timeline).map((t) => text(t, 240)).filter(Boolean).slice(0, LIMITS.timeline),
        clues: list(raw.clues).map((c) => ({
            id: id("clue", c?.id),
            text: text(c?.text),
            roomId: text(c?.roomId, 120),
            roomLabel: text(c?.roomLabel, 120),
            witness: text(c?.witness, 80),
            // Turned up by examining its spot; informational only.
            found: Boolean(c?.found),
        })).filter((c) => c.text),
        foreshadowing: list(raw.foreshadowing).map((f) => ({
            id: id("beat", f?.id),
            text: text(f?.text),
            characters: list(f?.characters).map((name) => text(name, 80)).filter(Boolean),
            used: Boolean(f?.used),
            skipped: Boolean(f?.skipped),
            attempts: Math.max(0, Math.round(Number(f?.attempts) || 0)),
        })).filter((f) => f.text).slice(0, LIMITS.foreshadowing),
        witnesses: list(raw.witnesses).map((w) => ({
            name: text(w?.name, 80),
            account: text(w?.account),
            // Has told the player (their "<Name>'s Account" bullet was found).
            told: Boolean(w?.told),
        })).filter((w) => w.name && w.account).slice(0, LIMITS.witnesses),
        // Monokuma has called the end of the investigation.
        trialCalled: Boolean(raw.trialCalled),
        // How the vote went: "correct", "wrong", or "" before it.
        verdict: raw.verdict === "correct" || raw.verdict === "wrong" ? raw.verdict : "",
        emergentClues: list(raw.emergentClues).map((c) => ({
            id: id("found", c?.id),
            title: text(c?.title, 120),
            text: text(c?.text),
            roomId: text(c?.roomId, 120),
        })).filter((c) => c.title || c.text),
    };
}

function normalizeMotiveItems(items) {
    const out = {};
    if (!items || typeof items !== "object" || Array.isArray(items)) return out;
    for (const [owner, it] of Object.entries(items).slice(0, 24)) {
        const name = text(owner, 80);
        const contents = text(it?.contents);
        if (!name || !contents) continue;
        out[name] = { title: text(it?.title, 120) || "Motive", contents, evidence: Boolean(it?.evidence) };
    }
    return out;
}

function normalizeMonokumaFile(mf) {
    return {
        timeOfDeath: text(mf?.timeOfDeath, 120),
        cause: text(mf?.cause, 300),
        injuries: text(mf?.injuries, 300),
        concealed: list(mf?.concealed)
            .map((c) => ({ field: FILE_FIELDS.includes(c?.field) ? c.field : "", truth: text(c?.truth, 300) }))
            .filter((c) => c.field && c.truth),
        revision: Math.max(1, Math.round(Number(mf?.revision) || 1)),
    };
}

// The second body of a "double" case.
function normalizeSecondVictim(sv) {
    const name = text(sv?.name, 80);
    if (!name) return null;
    return {
        name,
        killer: text(sv.killer, 80),
        body: {
            roomId: text(sv.body?.roomId, 120),
            roomLabel: text(sv.body?.roomLabel, 120),
            state: text(sv.body?.state),
        },
        monokumaFile: normalizeMonokumaFile(sv.monokumaFile),
        discovered: Boolean(sv.discovered),
        found: Boolean(sv.found),
        seenBy: seenList(sv.seenBy),
    };
}

function seenList(value) {
    const out = [];
    for (const n of list(value)) {
        const name = text(n, 80);
        if (name && !out.some((o) => nameKey(o) === nameKey(name))) out.push(name);
    }
    return out.slice(0, 40);
}

// Who the vote must name: the killer, or a suicide's victim.
export function caseBlackened(caseFile) {
    if (!caseFile) return "";
    return caseFile.shape === "suicide" ? caseFile.victim : caseFile.killer;
}

// The second body, when this case has one.
export function getSecondVictim(caseFile) {
    return caseFile?.shape === "double" ? caseFile.secondVictim : null;
}

// Everyone who knows more than they should: [{ name, role }]. Roles: killer,
// suicide, accomplice, decoy, attacker (a victim who meant to kill), and
// second_killer. They never count as witnesses of their own crime.
export function caseSecretHolders(caseFile) {
    const cf = caseFile;
    if (!cf) return [];
    const out = [];
    const add = (name, role) => {
        if (name && !out.some((h) => nameKey(h.name) === nameKey(name) && h.role === role)) out.push({ name, role });
    };
    add(cf.killer, cf.shape === "suicide" ? "suicide" : "killer");
    if (cf.shape === "accomplice") cf.accomplices.forEach((n) => add(n, "accomplice"));
    if (cf.shape === "decoy") add(cf.decoy, "decoy");
    if (cf.shape === "attacker_victim") add(cf.victim, "attacker");
    const second = getSecondVictim(cf);
    if (second?.killer && nameKey(second.killer) !== nameKey(cf.killer)) add(second.killer, "second_killer");
    return out;
}

// The roles `name` holds in this case ([] for nobody special).
export function secretRolesOf(caseFile, name) {
    return caseSecretHolders(caseFile).filter((h) => nameKey(h.name) === nameKey(name)).map((h) => h.role);
}

function firstClueRoom(raw) {
    const clue = list(raw?.clues).find((c) => c?.roomId);
    return { roomId: text(clue?.roomId, 120), roomLabel: text(clue?.roomLabel, 120) };
}

// A case is in play until its trial ends.
export function isCaseOpen(caseFile) {
    return Boolean(caseFile) && !isCaseOver(caseFile);
}

// Closed by a trial, or averted when the deadline passed with no murder.
export function isCaseOver(caseFile) {
    return caseFile?.status === CASE_STATUS.CLOSED || caseFile?.status === CASE_STATUS.AVERTED;
}

// ── Motive items and conditions ──
// The item a student got from an object motive, or null.
export function getMotiveItem(caseFile, name) {
    if (caseFile?.motive?.kind !== "object") return null;
    const key = nameKey(name);
    const owner = Object.keys(caseFile.motive.items).find((n) => nameKey(n) === key);
    return owner ? { owner, ...caseFile.motive.items[owner] } : null;
}

export function isAfflicted(caseFile, name) {
    return caseFile?.motive?.kind === "condition" && caseFile.motive.afflicted.some((n) => nameKey(n) === nameKey(name));
}

// ── Foiled murders and the deadline ──
// The slot after the planned one, or null when that's past the deadline
// (the night of the deadline day).
export function nextMurderSlot(caseFile) {
    if (!caseFile) return null;
    const day = Number(caseFile.murderDay) || 1;
    const next = caseFile.murderTime === "day" ? { day, time: "night" } : { day: day + 1, time: "day" };
    return next.day > (Number(caseFile.motive.deadlineDay) || day) ? null : next;
}

// The attempt is foiled when the killer or the victim is with the player:
// following them, or in the room they're in.
export function shouldFoil(caseFile, { followers = [], playerRoomNames = [] } = {}) {
    if (!caseFile || caseFile.status !== CASE_STATUS.PLANNED || caseFile.shape === "suicide") return false;
    const near = new Set([...followers, ...playerRoomNames].map(nameKey));
    return near.has(nameKey(caseFile.killer)) || near.has(nameKey(caseFile.victim));
}

// One more failed attempt. The murder moves to the next slot when there is
// one before the deadline; `moved` is false when there isn't.
export function foilAttempt(caseFile) {
    const next = nextMurderSlot(caseFile);
    const cf = normalizeCaseFile({
        ...caseFile,
        attempts: (caseFile.attempts || 0) + 1,
        foiledNote: true,
        ...(next ? { murderDay: next.day, murderTime: next.time } : {}),
    });
    return { moved: Boolean(next), cf };
}

// Whether leaving the current slot means the deadline has gone by with no
// murder: past the night of the deadline day.
export function isDeadlinePassed(caseFile, { day = 1, from = "night" } = {}) {
    if (!caseFile || caseFile.status !== CASE_STATUS.PLANNED) return false;
    const deadline = Number(caseFile.motive.deadlineDay) || 0;
    return day > deadline || (day === deadline && from === "night");
}

// Nobody killed in time: Monokuma's penalty, and the case is over.
export function avertCase(caseFile, { relented = false } = {}) {
    return normalizeCaseFile({ ...caseFile, status: CASE_STATUS.AVERTED, penaltyNote: true, foiledNote: false, relented });
}

// What Monokuma says on screen.
export function getMotiveAnnouncementText(caseFile) {
    const m = caseFile?.motive || {};
    return m.announcement || [m.title, m.description].filter(Boolean).join(": ");
}

// Day N of the chapter that the motive is due on, for the automatic motive.
// 0 means automatic motives are off.
export function shouldAutoAnnounceMotive({ autoDay = 0, day = 1, chapterStartDay = 1, chapterIndex = 0, caseFile = null } = {}) {
    const n = Math.round(Number(autoDay) || 0);
    if (n <= 0 || chapterIndex <= 0 || isCaseOpen(caseFile)) return false;
    return day - Math.max(1, chapterStartDay) + 1 >= n;
}

// The time slot a moment in the story belongs to, e.g. "d3-night".
export function getTimeSlot(day, time) {
    return `d${Math.max(1, Number(day) || 1)}-${time === "night" ? "night" : "day"}`;
}

// Whether leaving the current slot (`from` is "day" when passing time,
// "night" when sleeping) means the murder has happened. A murder planned for
// a slot that was already left (an earlier day, or the daytime of a day that
// was entered at night) happens at the next transition, so it's never skipped.
export function isMurderSlotOver(caseFile, { day = 1, from = "night" } = {}) {
    if (!caseFile || caseFile.status !== CASE_STATUS.PLANNED) return false;
    const murderDay = Number(caseFile.murderDay) || 0;
    if (day > murderDay) return true;
    if (day < murderDay) return false;
    return from === "night" || caseFile.murderTime === "day";
}

// The motive as the player may change it without seeing the plan: its title,
// what it offers and its deadline (never before today). The murder moves with
// the deadline, keeping its distance from it, and never falls after it.
// Only before the murder; returns the case unchanged otherwise.
export function editMotive(caseFile, { title, description, deadlineDay, kind, penalty, timeLimit, effect, playerItem } = {}, { today = 1, player = "" } = {}) {
    if (!caseFile || caseFile.status !== CASE_STATUS.PLANNED) return caseFile;
    const oldDeadline = Number(caseFile.motive.deadlineDay) || today;
    const newDeadline = Math.max(today, Math.round(Number(deadlineDay)) || oldDeadline);
    const shifted = (Number(caseFile.murderDay) || oldDeadline) + (newDeadline - oldDeadline);
    return normalizeCaseFile({
        ...caseFile,
        // A deadline before the plan's first day moves that day back too.
        createdDay: Math.min(caseFile.createdDay, newDeadline),
        motive: {
            ...caseFile.motive,
            title: title === undefined ? caseFile.motive.title : String(title).trim() || caseFile.motive.title,
            description: description === undefined ? caseFile.motive.description : String(description).trim(),
            deadlineDay: newDeadline,
            kind: kind === undefined ? caseFile.motive.kind : kind,
            penalty: penalty === undefined ? caseFile.motive.penalty : String(penalty).trim(),
            timeLimit: timeLimit === undefined ? caseFile.motive.timeLimit : Boolean(timeLimit),
            effect: effect === undefined ? caseFile.motive.effect : String(effect).trim(),
            items: playerItem === undefined || !player ? caseFile.motive.items : withPlayerItem(caseFile.motive.items, player, playerItem),
        },
        murderDay: Math.min(newDeadline, Math.max(today, shifted)),
    });
}

// The player's own motive item, edited (an empty one removes it).
function withPlayerItem(items, player, item) {
    const out = Object.fromEntries(Object.entries(items || {}).filter(([n]) => nameKey(n) !== nameKey(player)));
    const contents = String(item?.contents || "").trim();
    if (contents) out[player] = { title: String(item?.title || "").trim() || "Motive", contents, evidence: Boolean(items?.[player]?.evidence) };
    return out;
}

export function commitMurder(caseFile, { day = 1, time = "night" } = {}) {
    return normalizeCaseFile({
        ...caseFile,
        status: CASE_STATUS.COMMITTED,
        committedAt: { day, time },
        discovered: false,
    });
}

export function markDiscovered(caseFile, { walkedIn = false } = {}) {
    return normalizeCaseFile({
        ...caseFile,
        status: caseFile.status === CASE_STATUS.PLANNED ? CASE_STATUS.COMMITTED : caseFile.status,
        committedAt: caseFile.committedAt || { day: caseFile.murderDay, time: caseFile.murderTime },
        discovered: true,
        pendingNote: walkedIn ? "discovered" : "",
    });
}

// The next foreshadowing beat to work into the scene: unused, with all its
// characters present (or none named), and at most one per time slot.
export function pickForeshadowingBeat(caseFile, { slot = "", presentNames = [] } = {}) {
    if (!caseFile || caseFile.status !== CASE_STATUS.PLANNED) return null;
    if (slot && caseFile.lastBeatSlot === slot) return null;
    const present = new Set(presentNames.map(nameKey));
    return caseFile.foreshadowing.find((beat) => !beat.used && !beat.skipped
        && beat.characters.every((name) => present.has(nameKey(name)))) || null;
}

export function markBeatUsed(caseFile, beatId, slot = "") {
    return normalizeCaseFile({
        ...caseFile,
        foreshadowing: caseFile.foreshadowing.map((beat) => (beat.id === beatId ? { ...beat, used: true } : beat)),
        lastBeatSlot: slot || caseFile.lastBeatSlot,
    });
}

// ── The three-witness rule ──
// The body discovery announcement plays once three people who aren't the
// killer (or an accomplice) have seen the body, as in the games.
export const BODY_WITNESSES_NEEDED = 3;
const NOT_WITNESS_ROLES = new Set(["killer", "accomplice", "second_killer", "suicide"]);

export function countsAsWitness(caseFile, name) {
    return Boolean(name) && !secretRolesOf(caseFile, name).some((r) => NOT_WITNESS_ROLES.has(r));
}

export function getBodySeenBy(caseFile, index = 0) {
    if (!caseFile) return [];
    return index === 1 ? (getSecondVictim(caseFile)?.seenBy || []) : caseFile.bodySeenBy || [];
}

export function isBodyFound(caseFile, index = 0) {
    if (!caseFile) return false;
    return index === 1 ? Boolean(getSecondVictim(caseFile)?.found) : Boolean(caseFile.bodyFound);
}

export function isBodyAnnounced(caseFile, index = 0) {
    if (!caseFile) return false;
    return index === 1 ? Boolean(getSecondVictim(caseFile)?.discovered) : Boolean(caseFile.discovered);
}

// The body has been seen: marks it found and adds `names` in order.
export function noteBodySeen(caseFile, names = [], { index = 0 } = {}) {
    if (!caseFile || (index === 1 && !getSecondVictim(caseFile))) return caseFile;
    const seenBy = seenList([...getBodySeenBy(caseFile, index), ...names]);
    return normalizeCaseFile(index === 1
        ? { ...caseFile, secondVictim: { ...caseFile.secondVictim, found: true, seenBy } }
        : { ...caseFile, bodyFound: true, bodySeenBy: seenBy });
}

export function countedWitnesses(caseFile, index = 0) {
    return getBodySeenBy(caseFile, index).filter((n) => countsAsWitness(caseFile, n));
}

export function isAnnounceable(caseFile, { index = 0, required = BODY_WITNESSES_NEEDED } = {}) {
    return countedWitnesses(caseFile, index).length >= required;
}

// The evidence the announcement leaves: who had seen the body when it
// played, in order, including people who don't count (the killer).
export function buildBodyAnnouncementBullet(caseFile, { index = 0, day = 1, time = "night", required = BODY_WITNESSES_NEEDED } = {}) {
    const seen = getBodySeenBy(caseFile, index);
    let counted = 0;
    let upTo = seen.length;
    for (let i = 0; i < seen.length; i += 1) {
        if (countsAsWitness(caseFile, seen[i])) counted += 1;
        if (counted >= required) { upTo = i + 1; break; }
    }
    const before = seen.slice(0, upTo);
    const last = before[before.length - 1] || "someone";
    const victim = getCaseBody(caseFile, index)?.victim || "the victim";
    return {
        title: index === 1 ? "Second Body Discovery Announcement" : "Body Discovery Announcement",
        description: `The body discovery announcement for ${victim} played when ${last} saw the body (Day ${day}, ${time === "day" ? "daytime" : "nighttime"}). Seen before it played, in order: ${before.join(", ") || "nobody"}. It plays once three people besides the killer have seen a body.`,
    };
}

// The second body's file is "#N-2".
export function getMonokumaFileTitle(caseFile, index = 0) {
    const base = `Monokuma File #${Math.max(1, Number(caseFile?.chapterIndex) || 1)}`;
    return index === 1 ? `${base}-2` : base;
}

// The victim, body and file of body `index` (0, or 1 for a double's second).
export function getCaseBody(caseFile, index = 0) {
    if (index === 1) {
        const sv = getSecondVictim(caseFile);
        return sv ? { victim: sv.name, killer: sv.killer, body: sv.body, monokumaFile: sv.monokumaFile, discovered: sv.discovered } : null;
    }
    return caseFile ? { victim: caseFile.victim, killer: caseFile.killer, body: caseFile.body, monokumaFile: caseFile.monokumaFile, discovered: caseFile.discovered } : null;
}

// Ends text with exactly one full stop, unless it already ends a sentence.
function sentence(value) {
    const t = String(value || "").trim();
    return /[.!?]$/.test(t) ? t : `${t}.`;
}

// A field's value in the middle of a sentence: "Blunt force trauma" reads
// "blunt force trauma" (acronyms and names like "PM" stay as they are).
function midSentence(value) {
    const t = String(value || "").trim();
    return /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
}

function isUnknown(value) {
    return /^(unknown|unclear|undetermined|n\/?a)\.?$/i.test(String(value || "").trim());
}

// "approximately Approximately 11 PM" never happens: a value that already
// says how sure it is keeps its own word.
function timeOfDeathSentence(value) {
    const t = String(value || "").trim();
    if (isUnknown(t)) return "The time of death is unknown.";
    const hedged = /^(approx(imately|\.)?|around|about|roughly|circa|some ?time|between|sometime|~)\b/i.test(t) || t.startsWith("~");
    return sentence(`The time of death is ${hedged ? midSentence(t) : `approximately ${t}`}`);
}

// The autopsy as Truth Bullet text: only what Monokuma hands everyone.
export function buildMonokumaFileBullet(caseFile, { victimUltimate = "", index = 0 } = {}) {
    const b = getCaseBody(caseFile, index) || getCaseBody(caseFile, 0);
    const mf = b.monokumaFile || {};
    const lines = [
        `The victim is ${b.victim}${victimUltimate ? `, the Ultimate ${victimUltimate}` : ""}.`,
        b.body?.roomLabel ? `The body was found in the ${b.body.roomLabel}.` : "",
        mf.timeOfDeath ? timeOfDeathSentence(mf.timeOfDeath) : "",
        mf.cause ? (isUnknown(mf.cause) ? "The cause of death is unknown." : sentence(`The cause of death is ${midSentence(mf.cause)}`)) : "",
        mf.injuries ? sentence(mf.injuries) : "",
    ].filter(Boolean);
    return { title: getMonokumaFileTitle(caseFile, index === 1 && getSecondVictim(caseFile) ? 1 : 0), description: lines.join(" ") };
}

// Records Truth Bullets found during the investigation that the plan didn't
// list, so the rest of the case stays consistent with them.
export function addEmergentClue(caseFile, { id = "", title = "", text: body = "", roomId = "" } = {}) {
    if (!caseFile || !caseFile.discovered) return caseFile;
    if (caseFile.emergentClues.some((c) => (id && c.id === id) || (title && c.title === title))) return caseFile;
    return normalizeCaseFile({
        ...caseFile,
        emergentClues: [...caseFile.emergentClues, { id, title, text: body, roomId }],
    });
}

export function removeEmergentClue(caseFile, { id = "", title = "" } = {}) {
    if (!caseFile) return caseFile;
    return normalizeCaseFile({
        ...caseFile,
        emergentClues: caseFile.emergentClues.filter((c) => !((id && c.id === id) || (title && c.title === title))),
    });
}

// How many of the plan's clues have been found (emergent clues don't count).
export function countFoundClues(caseFile) {
    const clues = caseFile?.clues || [];
    return { found: clues.filter((c) => c.found).length, total: clues.length };
}

// Plain-text dump for the /case debug command. Full spoilers.
export function describeCaseFile(caseFile) {
    if (!caseFile) return "No case. Start a motive from the Phase HUD.";
    const cf = caseFile;
    const yes = (b) => (b ? "yes" : "no");
    const lines = [
        `CASE FILE (SPOILERS) — ${cf.status.toUpperCase()}${cf.verdict ? ` · vote ${cf.verdict}` : ""}`,
        `Motive: ${cf.motive.title} — ${cf.motive.description} (deadline: night of Day ${cf.motive.deadlineDay})`,
        `Motive kind: ${MOTIVE_KINDS[cf.motive.kind]?.label || cf.motive.kind}${cf.motive.penalty ? ` · penalty${cf.motive.timeLimit ? " (time limit: everyone dies)" : ""}: ${cf.motive.penalty}` : ""}${cf.attempts ? ` · foiled attempts: ${cf.attempts}` : ""}${cf.relented ? " · Monokuma relented" : ""}`,
        ...Object.entries(cf.motive.kind === "object" ? cf.motive.items : {}).map(([owner, it]) => `  Item for ${owner}: ${it.title} — ${it.contents}${it.evidence ? " (evidence)" : ""}`),
        ...(cf.motive.kind === "condition" ? [`  Afflicted: ${cf.motive.afflicted.join(", ")} — ${cf.motive.effect}`] : []),
        `Shape: ${CASE_SHAPES[cf.shape]?.label || cf.shape} · blackened (the vote's answer): ${caseBlackened(cf)}`,
        `Killer: ${cf.killer} · Victim: ${cf.victim}`,
        ...(cf.shape === "wrong_victim" ? [`Meant to kill: ${cf.intendedVictim}`] : []),
        ...(cf.shape === "accomplice" ? [`Accomplices: ${cf.accomplices.join(", ")}`] : []),
        ...(cf.shape === "decoy" ? [`Decoy (believes they did it): ${cf.decoy}`] : []),
        ...(getSecondVictim(cf) ? [`Second body: ${cf.secondVictim.name}, killed by ${cf.secondVictim.killer}, in ${cf.secondVictim.body.roomLabel || cf.secondVictim.body.roomId} · seen: ${yes(cf.secondVictim.found || cf.secondVictim.discovered)}${cf.secondVictim.seenBy.length ? ` (${cf.secondVictim.seenBy.join(", ")})` : ""} · announced: ${yes(cf.secondVictim.discovered)} · file: ${cf.secondVictim.monokumaFile.timeOfDeath || "?"} · ${cf.secondVictim.monokumaFile.cause || "?"}`] : []),
        `Murder: ${cf.murderStyle}, ${cf.murderTime} of Day ${cf.murderDay}${cf.committedAt ? ` · happened: ${cf.committedAt.time} of Day ${cf.committedAt.day}` : ""}`,
        ...(cf.gathering ? [`Gathering: ${cf.gathering.description} [${cf.gathering.roomLabel || cf.gathering.roomId}]`] : []),
        `Body: ${cf.body.roomLabel || "?"} (${cf.body.roomId || "?"}) · seen: ${yes(cf.bodyFound || cf.discovered)} · announced: ${yes(cf.discovered)}${cf.pendingNote ? " · discovery note pending" : ""}`,
        ...(cf.bodySeenBy.length ? [`  Seen by (in order): ${cf.bodySeenBy.map((n) => (countsAsWitness(cf, n) ? n : `${n} (doesn't count)`)).join(", ")}`] : []),
        `Why: ${cf.motiveLink}`,
        `Method: ${cf.method} Weapon: ${cf.weapon}.`,
        `Monokuma File (rev ${cf.monokumaFile.revision}): ${cf.monokumaFile.timeOfDeath || "?"} · ${cf.monokumaFile.cause || "?"}${cf.monokumaFile.injuries ? ` · ${cf.monokumaFile.injuries}` : ""}`,
        ...cf.monokumaFile.concealed.map((c) => `  conceals ${c.field}: ${c.truth}`),
        "Timeline:",
        ...cf.timeline.map((t, i) => `  ${i + 1}. ${t}`),
        "Clues:",
        ...cf.clues.map((c) => `  - ${c.found ? "[found] " : ""}${c.text} [${c.roomLabel || c.roomId || "witness"}${c.witness ? `, ${c.witness}` : ""}]`),
        ...Object.entries(cf.examine).map(([room, r]) => `Examine spots in ${room}: ${r.spots.map((sp) => `${sp.examined ? "✓" : "·"}${sp.label}${sp.clueId ? "*" : ""}`).join(", ")}`),
        `Foreshadowing (last slot: ${cf.lastBeatSlot || "none"}):`,
        ...cf.foreshadowing.map((f) => `  - [${f.used ? "used" : f.skipped ? "set aside" : "unused"}, offered ${f.attempts}x] ${f.text}${f.characters.length ? ` (${f.characters.join(", ")})` : ""}`),
        "Witnesses:",
        ...cf.witnesses.map((w) => `  - ${w.told ? "[told] " : ""}${w.name}: ${w.account}`),
        `Emergent clues (${cf.emergentClues.length}):`,
        ...cf.emergentClues.map((c) => `  - ${c.title}${c.roomId ? ` [${c.roomId}]` : ""}`),
    ];
    return lines.join("\n");
}

// Content words of a moment that a reply including it would likely echo.
const STOP_WORDS = new Set("a an the and or but of to in on at for with from by is are was were be been it its this that these those as into about than then their they them his her he she you your our we i not no so if when while who what where which how".split(" "));

function contentWords(value) {
    return [...new Set(String(value || "").toLowerCase().match(/[a-z0-9']{3,}/g) || [])]
        .filter((w) => !STOP_WORDS.has(w));
}

// Share (0–1) of a moment's content words that appear in a reply. The
// fallback when the hidden check can't run.
export function beatWordOverlap(beatText, replyText) {
    const words = contentWords(beatText);
    if (!words.length) return 0;
    const reply = new Set(contentWords(replyText));
    return words.filter((w) => reply.has(w)).length / words.length;
}

// A moment went out with a reply. `landed` says whether the reply used it.
// Either way the slot counts as spent; a moment that keeps missing is set
// aside after MAX_BEAT_ATTEMPTS.
export function recordBeatAttempt(caseFile, beatId, { landed = false, slot = "" } = {}) {
    if (!caseFile) return caseFile;
    return normalizeCaseFile({
        ...caseFile,
        foreshadowing: caseFile.foreshadowing.map((beat) => {
            if (beat.id !== beatId) return beat;
            const attempts = beat.attempts + 1;
            return { ...beat, attempts, used: beat.used || landed, skipped: !landed && attempts >= MAX_BEAT_ATTEMPTS };
        }),
        lastBeatSlot: landed ? (slot || caseFile.lastBeatSlot) : caseFile.lastBeatSlot,
    });
}

// Whether the gathering of a public murder is happening right now: the
// murder day and time, in the gathering room, with the victim there.
export function isGatheringNow(caseFile, { day = 1, time = "day", roomId = "", presentNames = [] } = {}) {
    if (!caseFile || caseFile.status !== CASE_STATUS.PLANNED || caseFile.murderStyle !== "public") return false;
    if (Number(caseFile.murderDay) !== Number(day) || caseFile.murderTime !== time) return false;
    if (!roomId || roomId !== caseFile.gathering?.roomId) return false;
    return presentNames.some((n) => nameKey(n) === nameKey(caseFile.victim));
}

// The file with a changed field: the next revision.
export function reviseMonokumaFile(caseFile, monokumaFile) {
    const before = caseFile.monokumaFile;
    const changed = FILE_FIELDS.some((f) => (monokumaFile[f] ?? before[f]) !== before[f]);
    return normalizeCaseFile({
        ...caseFile,
        monokumaFile: {
            ...before,
            ...monokumaFile,
            revision: before.revision + (changed && caseFile.discovered ? 1 : 0),
        },
    });
}

export function monokumaFileChanged(before, after) {
    return FILE_FIELDS.some((f) => (before?.monokumaFile?.[f] || "") !== (after?.monokumaFile?.[f] || ""));
}

// Checks a hand-edited case against the real cast and map. Returns an error
// message, or "" when it's fine.
export function validateCaseFile(caseFile, { cast = [], rooms = [], player = "" } = {}) {
    const cf = caseFile;
    if (!cf) return "There's no case.";
    if (!cf.motive.title) return "The motive needs a title.";
    const castNames = cast.map((c) => c.name).filter((n) => n && nameKey(n) !== nameKey(player));
    const inCast = (n) => castNames.some((c) => nameKey(c) === nameKey(n));
    if (!inCast(cf.victim)) return "Pick a victim from the living classmates.";
    if (cf.shape !== "suicide") {
        if (!inCast(cf.killer)) return "Pick a killer from the living classmates.";
        if (nameKey(cf.killer) === nameKey(cf.victim)) return "The killer and the victim can't be the same student (use the Suicide shape for that).";
    }
    const roomIds = new Set(rooms.map((r) => r.id));
    if (!roomIds.has(cf.body.roomId)) return "Pick the room the body is found in.";
    const outsider = (n) => n && nameKey(n) !== nameKey(cf.killer) && nameKey(n) !== nameKey(cf.victim);
    if (cf.shape === "wrong_victim" && !(inCast(cf.intendedVictim) && outsider(cf.intendedVictim))) return "Pick who the killer meant to kill (not the killer or the victim).";
    if (cf.shape === "accomplice" && !(cf.accomplices.length && cf.accomplices.every((n) => inCast(n) && outsider(n)))) return "Pick at least one accomplice (not the killer or the victim).";
    if (cf.shape === "decoy" && !(inCast(cf.decoy) && outsider(cf.decoy))) return "Pick the decoy (not the killer or the victim).";
    if (cf.shape === "double") {
        const sv = cf.secondVictim;
        if (!sv || !inCast(sv.name) || !outsider(sv.name)) return "Pick a second victim (not the killer or the first victim).";
        if (!inCast(sv.killer) || nameKey(sv.killer) === nameKey(sv.name)) return "Pick the second victim's killer.";
        if (!roomIds.has(sv.body.roomId)) return "Pick the room the second body is found in.";
    }
    if (cf.murderStyle === "public" && !roomIds.has(cf.gathering?.roomId)) return "Pick the gathering's room.";
    const badClue = cf.clues.find((c) => c.roomId && !roomIds.has(c.roomId));
    if (badClue) return `The clue "${badClue.text.slice(0, 40)}" is in a room that isn't on the map.`;
    const badName = [...cf.foreshadowing.flatMap((f) => f.characters), ...cf.witnesses.map((w) => w.name)]
        .find((n) => !inCast(n) && nameKey(n) !== nameKey(cf.victim));
    if (badName) return `"${badName}" isn't one of the living classmates.`;
    return "";
}

// A blank case for writing one by hand.
export function createBlankCaseFile({ day = 1, chapterIndex = 0, deadlineDays = DEFAULT_MOTIVE_DEADLINE_DAYS } = {}) {
    return normalizeCaseFile({
        status: CASE_STATUS.PLANNED,
        createdDay: day,
        chapterIndex,
        motive: { title: "", deadlineDay: day + Math.max(0, deadlineDays - 1) },
        murderDay: day + Math.max(0, deadlineDays - 1),
        murderTime: "night",
    });
}

// The Truth Bullet title a witness's testimony is recorded under.
export function accountTitle(name) {
    return `${String(name || "").trim()}'s Account`;
}

// Everyone with something to tell: listed witnesses and the witnesses named
// on clues, with what they know. The killer is never among them.
export function listWitnessTestimony(caseFile) {
    if (!caseFile) return [];
    const byName = new Map();
    const key = (n) => String(n || "").trim().toLowerCase();
    const add = (name, text, told = false) => {
        if (!name || !text || key(name) === key(caseFile.victim) || key(name) === key(getSecondVictim(caseFile)?.name)) return;
        if (secretRolesOf(caseFile, name).some((r) => r !== "attacker")) return;
        const entry = byName.get(key(name)) || { name, facts: [], told: false };
        if (!entry.facts.includes(text)) entry.facts.push(text);
        entry.told = entry.told || told;
        byName.set(key(name), entry);
    };
    for (const w of caseFile.witnesses) add(w.name, w.account, w.told);
    for (const c of caseFile.clues) if (c.witness) add(c.witness, c.text, c.found);
    return [...byName.values()];
}

// A witness's account bullet was found: they've told it, and their clues
// are found.
export function markWitnessTold(caseFile, bulletTitle) {
    if (!caseFile) return caseFile;
    const key = (n) => String(n || "").trim().toLowerCase();
    const who = listWitnessTestimony(caseFile).find((w) => key(accountTitle(w.name)) === key(bulletTitle));
    if (!who) return caseFile;
    return normalizeCaseFile({
        ...caseFile,
        witnesses: caseFile.witnesses.map((w) => (key(w.name) === key(who.name) ? { ...w, told: true } : w)),
        clues: caseFile.clues.map((c) => (key(c.witness) === key(who.name) ? { ...c, found: true } : c)),
    });
}
