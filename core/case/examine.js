// Examine mode: the spots in a room the player can look at during an
// investigation. Some hide one of the case's anchor clues, the rest are
// ordinary; nothing on screen says which. Pure helpers, unit tested.

import { parseLooseJson } from "./caseFile.js";

export const MIN_SPOTS = 4;
export const MAX_SPOTS = 6;

function text(value, max = 80) {
    return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

// The anchor clues planted in a room.
export function cluesInRoom(caseFile, roomId) {
    return (caseFile?.clues || []).filter((c) => c.roomId && c.roomId === roomId);
}

// Whose room this is, from their card (dorm rooms): `owner` is
// { name, isPlayer, ultimate, card, dead } or null.
export function describeRoomOwner(owner) {
    if (!owner?.name) return "";
    const who = owner.isPlayer ? `${owner.name} (the player)` : `${owner.name}${owner.ultimate ? `, the Ultimate ${owner.ultimate}` : ""}`;
    const card = String(owner.card || "").replace(/\s+/g, " ").trim().slice(0, 1200);
    return `WHOSE ROOM: this is ${who}'s private room${owner.dead ? ` (${owner.name} is dead)` : ""}.${card ? `\nAbout them: ${card}` : ""}`;
}

// How the AI sees the room when it picks spots, so it only names things
// that are really there: a picture of it attached (`view.image`), or,
// without one, the parts of the room's 3D model its view shows
// (`view.regions`: [{ id, name, part, x, y, cells, heightM }]).
// Returns { intro, shape, rules } to drop into a spots prompt.
export const MAX_VIEW_REGIONS = 40;
export function spotViewInstructions(view = null) {
    if (view?.image) {
        return {
            intro: "A picture of the room, as the player sees it, is attached.\n",
            shape: `, "x": 0-100, "y": 0-100`,
            rules: `\n- Only things you can actually see in the picture, each a different object. Never name anything that isn't in it.\n- "x" and "y": the middle of that object in the picture, in percent from the left edge and from the top edge.`,
        };
    }
    const regions = (Array.isArray(view?.regions) ? view.regions : [])
        .slice()
        .sort((a, b) => (b.cells || 0) - (a.cells || 0))
        .slice(0, MAX_VIEW_REGIONS);
    if (regions.length) {
        const lines = regions.map((r) => `${text(r.id, 12)}: ${text(r.name, 40)} (${text(r.part, 12)}) at ${Math.round(r.x)}%, ${Math.round(r.y)}% · ${r.cells} cells · ${r.heightM} m up`).join("\n");
        return {
            intro: `WHAT THE PLAYER SEES (parts of the room's 3D model: id: name (kind) at % from left, % from top · size in screen cells · height above the floor):\n${lines}\n`,
            shape: `, "part": "id of the part it is on"`,
            rules: `\n- Only things on the parts listed, each on its own part, picked by its id. The names are the model's own and may be cryptic: judge by kind, size, height and place. Skip bare floor, walls and ceiling unless the thing really is there.`,
        };
    }
    return { intro: "", shape: "", rules: "" };
}

// `previous`: the labels the room had before, when its spots are made again,
// so the new set looks at different things. `existing`: spots the room
// already has from daily life; evidence goes into those where it fits.
// `view`: what the AI can see (spotViewInstructions).
export function buildHotspotPrompt({ caseFile, roomId, roomLabel, owner = null, previous = [], existing = [], view = null }) {
    const clues = cluesInRoom(caseFile, roomId);
    const isScene = caseFile?.body?.roomId === roomId;
    const clueLines = clues.map((c, i) => `${i + 1}. ${c.text}`).join("\n");
    const before = previous.map((l) => text(l, 40)).filter(Boolean);
    const known = existing.map((l) => text(l, 40)).filter(Boolean);
    const seen = spotViewInstructions(view);
    return `A Danganronpa investigation. List the things in a room the player can examine up close.

ROOM: ${roomLabel || roomId}
${seen.intro}${owner?.name ? `${describeRoomOwner(owner)}\n` : ""}${isScene ? `This is the crime scene: ${caseFile.victim}'s body is here. ${caseFile.body.state}\n` : ""}EVIDENCE HIDDEN IN THIS ROOM:
${clueLines || "(none)"}
${known.length ? `\nSPOTS THIS ROOM ALREADY HAS:\n${known.map((l, i) => `${i + 1}. ${l}`).join("\n")}\n` : ""}
Reply with one JSON object and nothing else:
{ "spots": [{ "label": "short name of an object or place, 1-4 words", "clue": number of the evidence it hides, or null${seen.shape} }] }

Rules:
- ${MIN_SPOTS} to ${MAX_SPOTS} spots: ordinary furniture and objects of this room${isScene ? ", including the body" : ""}.
- Every piece of evidence above is hidden in exactly one spot. The spot's label must not give it away.
- The other spots hide nothing.${seen.rules}${known.length ? `\n- Keep the spots this room already has, with their labels exactly as written (they need no position). Put each piece of evidence in one of them where it really fits; add a new spot only for evidence that fits none of them.` : ""}${owner?.name ? `\n- Fill the room with belongings and details that fit ${owner.name}: their talent, hobbies and personality. They're only things to look at: never add evidence beyond the list above.` : ""}${before.length ? `\n- This room was already looked at with these spots: ${before.join(", ")}. Pick a fresh set: other objects and places${isScene ? " (the body stays)" : ""}. The evidence still goes in a spot that fits it.` : ""}`;
}

// Turns the model's reply into spots. Every anchor clue gets a spot even if
// the model forgot one, so nothing planned becomes unfindable.
// With `fill: false` (the AI could see the room) no made-up filler spots
// are added: fewer real ones beat spots on nothing. Each spot keeps the
// "x"/"y" (percent of the picture) or "part" the AI gave it.
export function parseHotspots(raw, { caseFile, roomId, isScene = false, fill = true } = {}) {
    const clues = cluesInRoom(caseFile, roomId);
    const data = parseLooseJson(raw).value;
    const spots = [];
    const used = new Set();
    for (const s of Array.isArray(data?.spots) ? data.spots : []) {
        const label = text(s?.label, 40);
        if (!label || spots.some((x) => x.label.toLowerCase() === label.toLowerCase())) continue;
        const n = Number(s?.clue);
        const clue = Number.isInteger(n) && n >= 1 && n <= clues.length && !used.has(n - 1) ? clues[n - 1] : null;
        if (clue) used.add(n - 1);
        const x = Number(s?.x), y = Number(s?.y);
        const at = s?.x != null && s?.y != null && Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 100 && y >= 0 && y <= 100 ? { x, y } : {};
        const part = text(s?.part, 12);
        spots.push({ label, clueId: clue?.id || "", ...at, ...(part ? { part } : {}) });
        if (spots.length >= MAX_SPOTS) break;
    }
    clues.forEach((clue, i) => {
        if (used.has(i)) return;
        const free = spots.find((s) => !s.clueId);
        if (free) free.clueId = clue.id;
        else spots.push({ label: `Something odd #${i + 1}`, clueId: clue.id });
    });
    if (isScene && !spots.some((s) => /body|corpse/i.test(s.label))) spots.unshift({ label: "The body", clueId: "" });
    const fillers = ["Floor", "Corner", "Shelf", "Table", "Door"];
    while (fill && spots.length < MIN_SPOTS) {
        const label = fillers.find((f) => !spots.some((s) => s.label === f)) || `Spot ${spots.length + 1}`;
        spots.push({ label, clueId: "" });
    }
    return spots.map((s, i) => ({ id: `spot${i + 1}`, ...s, examined: false }));
}

// Where spots sit (percent of the room) before the player moves them: spread
// in two loose rows across the lower two thirds, where furniture usually is.
export function layoutHotspots(count) {
    const out = [];
    const top = Math.ceil(count / 2);
    for (let i = 0; i < count; i += 1) {
        const inTop = i < top;
        const row = inTop ? top : count - top;
        const k = inTop ? i : i - top;
        out.push({
            x: Math.round((100 / (row + 1)) * (k + 1) + (inTop ? -4 : 4)),
            y: inTop ? 44 : 70,
        });
    }
    return out;
}

// Spots with their positions: the player's saved ones first, else the layout.
export function placeHotspots(spots, savedPositions = {}) {
    const layout = layoutHotspots(spots.length);
    return spots.map((s, i) => {
        const saved = savedPositions[s.label.toLowerCase()];
        const pos = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) ? saved : layout[i];
        return { ...s, x: clamp(pos.x), y: clamp(pos.y) };
    });
}

function clamp(v) {
    return Math.max(2, Math.min(98, Math.round(Number(v) * 10) / 10));
}

export function normalizeExamine(raw) {
    const out = {};
    for (const [roomId, room] of Object.entries(raw && typeof raw === "object" ? raw : {})) {
        const spots = (Array.isArray(room?.spots) ? room.spots : [])
            .map((s, i) => ({
                id: text(s?.id, 40) || `spot${i + 1}`,
                label: text(s?.label, 40),
                clueId: text(s?.clueId, 40),
                x: clamp(Number.isFinite(Number(s?.x)) ? Number(s.x) : 50),
                y: clamp(Number.isFinite(Number(s?.y)) ? Number(s.y) : 50),
                examined: Boolean(s?.examined),
                // What the player noticed the first time (reused on a second look).
                said: String(s?.said ?? "").trim().slice(0, 2000),
            }))
            .filter((s) => s.label);
        if (spots.length) out[text(roomId, 120)] = { spots };
    }
    return out;
}

const TB_LINE = "end with this on its own line: V3C| TB: Short Title || One-sentence description";

// What the narration may turn up: a clue spot hands over its clue; anything
// else is evidence only if it's clearly important to the case.
function lookFacts(caseFile, { clueId = "", freeText = false, roomId = "" } = {}) {
    const clue = clueId ? caseFile.clues.find((c) => c.id === clueId) : null;
    if (clue) return `They find this, and it matters: ${clue.text}\nIt's evidence: ${TB_LINE}`;
    const important = `If it's clearly important to the case (the murder weapon${caseFile.weapon ? `, ${caseFile.weapon}` : ""}, the body, a wound, blood, something out of place), it's evidence: ${TB_LINE}`;
    const here = cluesInRoom(caseFile, roomId).filter((c) => !c.found);
    if (freeText && here.length) {
        return `If what they examine fits one of these, they find it: ${here.map((c) => c.text).join(" / ")}.\n${important}\nOtherwise give a small detail that fits the case, and no Truth Bullet.`;
    }
    return `${important}\nOtherwise give a small, believable detail that fits the case, and no Truth Bullet.`;
}

const DEFAULT_TEMPLATE = `A Danganronpa investigation. {{player}} examines {{thing}} in the {{room}}.
Also here: {{present}}
{{owner}}

CASE FACTS (hidden; never name the killer):
{{caseFacts}}

RECENT EVENTS:
{{recentChat}}

Write only what {{player}} notices, as their inner monologue: 1-3 short sentences, first person, present tense, like a Danganronpa examination. Wrap the whole narration in single asterisks, like *The shelf is covered in dust.* Otherwise plain prose: no headings, labels, reports, lists, bold text or quotes.
{{findings}}`;

// The hidden call that writes what the player notices, Danganronpa style:
// their inner monologue, shown in the VN box and never posted to the chat.
// `template` is the player's edited prompt (AI instructions), or the default.
export function buildExamineNarrationPrompt(caseFile, look, { player = "", roomLabel = "", caseFacts = "", recentChat = "", present = [], template = "", owner = null } = {}) {
    const values = {
        player: player || "the protagonist",
        thing: `${look.freeText ? "" : "the "}${look.label}`,
        room: roomLabel || "room",
        present: present.length ? present.join(", ") : "nobody else",
        caseFacts: caseFacts || "(none)",
        recentChat: recentChat || "(none)",
        findings: lookFacts(caseFile, look),
        owner: owner?.name ? `${describeRoomOwner(owner)}\nWhat ${player || "the player"} notices fits the person who lives here.` : "",
    };
    const text = typeof template === "string" && template.trim() ? template : DEFAULT_TEMPLATE;
    const filled = text.replace(/\{\{(\w+)\}\}/g, (m, key) => (key in values ? values[key] : m));
    // An edited prompt that dropped {{findings}} still has to know what's found,
    // and one without {{owner}} still learns whose room it is.
    const withOwner = values.owner && !text.includes("{{owner}}") ? `${filled}\n${values.owner}` : filled;
    return text.includes("{{findings}}") ? withOwner : `${withOwner}\n${values.findings}`;
}

export const DEFAULT_EXAMINE_NARRATION_TEMPLATE = DEFAULT_TEMPLATE;

// Splits the narration into the text to show and the Truth Bullets it found.
// Lenient about how the bullet line is written (with or without "V3C|",
// bold, "Truth Bullet:"), and strips report-style formatting.
export function parseExamineNarration(raw) {
    const bullets = [];
    const take = (title, description) => {
        const t = String(title || "").replace(/[*_"]/g, "").trim();
        if (t) bullets.push({ title: t, description: String(description || "").replace(/[*_]/g, "").trim() });
        return "";
    };
    const text = String(raw ?? "")
        .replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1>/gi, "")
        .replace(/^[*_\s]*(?:V3C\s*[|｜]\s*)?(?:TB|Truth Bullet)\s*[:：][*_\s]*([^\n|]+?)\s*(?:\|\||—|–| - )\s*([^\n]*)$/gim, (_, title, description) => take(title, description))
        .replace(/V3C\s*[|｜]\s*TB\s*:\s*([^\n|]+?)\s*\|\|\s*([^\n]*)/gi, (_, title, description) => take(title, description))
        .replace(/^#+\s.*$/gm, "");
    // Narration the AI wrapped in *asterisks* (the default prompt asks for
    // it) stays wrapped, once, as a whole; any other emphasis is dropped.
    const wrapped = /^\s*["“]?\*(?!\*)/.test(text);
    const plain = text
        .replace(/[*_]{1,3}([^*_\n]+)[*_]{1,3}/g, "$1")
        .replace(/\*/g, "")
        .replace(/^\s*["“]|["”]\s*$/g, "")
        .replace(/\s+/g, " ")
        .trim();
    return { text: wrapped && plain ? `*${plain}*` : plain, bullets };
}

// One-time note for the partner who reacts to what the player just found.
export function buildPartnerReactionNote({ player = "", label = "", narration = "", found = "" } = {}) {
    // The player's narration is *inner monologue*; the partner speaks, so
    // they don't get the asterisks to copy.
    const noticed = String(narration || "").replace(/\*/g, "").trim();
    return `[INVESTIGATING TOGETHER]
You are investigating alongside ${player || "the player"}. They just examined ${label} and noticed: ${noticed}${found ? `\nThey found evidence: ${found}.` : ""}
React to it in character in this reply, out loud: what you think it means, or what it reminds you of. Keep it short, and don't wrap what you say in asterisks.`;
}
