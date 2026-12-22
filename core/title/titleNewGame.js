import { escapeHtml, isTypingTarget } from "./titleUtils.js";
import { isHostName, resolveHostNames } from "../../host/hostCards.js";
import {
    BUILT_IN_MAP_CHOICES,
    CUSTOM_MAP_CHOICE,
    DEFAULT_ROOM_ICON,
    SHARED_MAP_CHOICE,
    ROOM_ICON_CHOICES,
    buildMapPayload,
    emptyCustomMap,
    toMapPoint,
    validateCustomMapDetails,
    validateCustomMapRooms,
} from "./titleMapSetup.js";
import { VN_SKIN_CHOICES, normalizeVnSkin } from "../vnSkins.js";

export const DEFAULT_STORY_CHAT_NAME = "Hope's Peak - Killing Game";
export const DEFAULT_MAP_CHOICE = "hopes_peak";
const STEP_ORDER = Object.freeze(["style", "group", "roster", "map", "rooms", "threed", "textbox", "summary"]);
const STEP_TITLES = Object.freeze({
    style: "HOW DO YOU WANT TO PLAY?",
    group: "CREATE THE STORY CHAT",
    roster: "CLASS ROSTER",
    map: "CHOOSE THE MAP",
    rooms: "PLACE YOUR ROOMS",
    threed: "3D MODE",
    textbox: "PICK A TEXT BOX",
    summary: "READY?",
});

// The "WHAT DOES THIS MEAN?" panel under each step: the detail behind the
// one-line note, in short pieces.
const STEP_HELP = Object.freeze({
    style: [
        "<strong>A chat</strong> is a SillyTavern conversation. The play style decides how many of them the game uses.",
        "<strong>One Main Chat:</strong> the whole story happens in one group chat with your classmates in it. When you walk into a room, the characters standing there are unmuted and can talk. Everyone else is muted until you meet them. Use <em>Call Student</em> on the Monopad to bring someone to you.",
        "<strong>Several Chats:</strong> Talk to the Room, Grab Group and clicking a sprite each open their own chat (a 1-on-1, a room thread, a trial chat). Use this if you like separate conversations for every scene.",
        "Class trials, Truth Bullets, trust and the map work the same in both styles. You can switch later in <em>Options</em>.",
    ],
    group: [
        "This step creates a new <strong>SillyTavern group chat</strong>. That chat is where the story happens.",
        "Tick everyone who should take part in the story. Usually that's the whole class. Two members is the minimum for a group chat.",
        "The name is only a label, so you can find the chat in SillyTavern's chat list later. It doesn't change the story.",
        "You can add or remove members later from SillyTavern's group settings.",
    ],
    roster: [
        "<strong>The class roster</strong> is who the game treats as a student. Roster characters get sprites in rooms, trust levels, Social tab entries, and places in trials and votes.",
        "Everyone in the story chat is already ticked. You can add more classmates or untick some.",
        "<strong>Ultimate:</strong> each student's talent, like \"Ultimate Lucky Student\". It's shown on their profile and in trials. Leave it blank and it shows \"???\" until a lorebook entry or the Social tab fills it in.",
        "<strong>You are:</strong> your SillyTavern persona, the character you play as. Your persona never appears as a sprite next to you.",
    ],
    map: [
        "<strong>The map</strong> is the place the killing game happens in. You'll see it in the Monopad's MAP tab, and the overworld uses it to work out where everyone is.",
        "It's built from <strong>areas</strong> (a whole place, like the academy), <strong>floors</strong> (one picture each, like \"Floor 1\"), and <strong>rooms</strong> (pins on a floor, like \"Classroom 1-A\").",
        "<strong>Rooms are what make exploring work.</strong> Characters are placed in rooms, <em>Move To</em> walks you between them, and the AI is told which room you're in.",
        "<strong>Playing in 3D?</strong> The map is still needed: each 3D model belongs to one of its rooms, and the rooms are how doors, <em>Move To</em> and characters find their way. <em>Hope's Peak</em> and <em>Jabberwock Island</em> already have the rooms that Trigger Happy Havoc and Goodbye Despair models match by name. For other places (Killing Harmony, your own models), <em>Upload your own</em> map so the models have rooms to belong to. A rough picture is enough; in 3D you hardly see it.",
        "<strong>This save only uses the map you pick here.</strong> Other maps stay installed but are hidden for this save. You can bring them back later with <em>SHOW ALL MAPS</em> in the MAP tab.",
        "<strong>Upload your own:</strong> use one picture per floor, as PNG, JPG or WebP. Wide pictures fit best (16:9, about 480×272 pixels or bigger). On the next step you'll click on each picture to place its rooms.",
        "<strong>Import a shared map:</strong> a <em>.diorama.zip</em> file someone made with EXPORT in the 3D diorama. It brings its floors, rooms, 3D models, doors and walls, ready to walk around. It's checked before anything is added; nothing in it can run.",
    ],
    rooms: [
        "<strong>Click anywhere on the floor picture</strong> to put a room there. A numbered marker appears, and the room shows up in the list so you can name it.",
        "<strong>Name each room</strong> the way you'd say it in the story, like \"Dining Hall\" or \"Kaede's Bedroom\". That name is what the AI is told when you're in the room.",
        "The <strong>icon</strong> is only how the pin looks on the map. Drag a marker to move it. Use ✕ to remove a room.",
        "<strong>Starting room:</strong> where you are when the game begins. Classmates will be spread across your rooms.",
        "This step covers what you need to start. Later, open the Monopad MAP tab and use <em>Edit Pins</em> to link rooms with doors, set a background or music for each room, or add more.",
    ],
    threed: [
        "<strong>3D exploration</strong> shows rooms that have a 3D model in 3D: hallways you walk with WASD, rooms you look around from one spot. Rooms without a model keep their 2D background, so it's safe to turn on before you have any models.",
        "<strong>3D class trials</strong> stage the trials in a 3D courtroom with the camera swooping between podiums. It's separate from exploring: you can have one, both or neither.",
        "<strong>Room models</strong> are .zip files (a room's .obj, .mtl and textures) or .glb files. When you press BEGIN they're matched by name to the rooms of the map you picked on the map step. Anything left over can be assigned to any of that map's rooms later, in the Monopad under <em>Settings → 3D</em>.",
        "<strong>The diorama</strong> is where a floor's doors, start point, walls and ceiling are set up. Tick <em>Open the 3D diorama</em> to go straight there after BEGIN. A <em>shared map</em> (picked on the map step) already has all of that done.",
        "<strong>Your own courtroom</strong> must be one self-contained .glb file. Everything here can be changed later: 3D rooms in the Monopad's settings, the courtroom in a trial's Controls Panel.",
    ],
    textbox: [
        "<strong>Visual Novel mode</strong> shows replies one line at a time in a text box over the scene, like the games, instead of as a chat log.",
        "<strong>The text box style</strong> is only how that box looks. <em>Classic</em> is the extension's original box; the others recreate each game's box and change colour at night and during investigations.",
        "You can change both later in the Monopad under <em>Settings → Customize</em>, or in <em>Options</em>.",
    ],
    summary: [
        "Pressing <strong>BEGIN</strong> sets everything up: it creates or picks the save, sets up the class roster, switches your persona, saves the map, and creates the story chat (One Main Chat only).",
        "Nothing is created until you press BEGIN. Use BACK to change anything first.",
    ],
});

function helpBlock(step) {
    const items = STEP_HELP[step];
    if (!items?.length) return "";
    return `
        <details class="dgn-title-explain">
            <summary>WHAT DOES THIS MEAN?</summary>
            <ul>${items.map((t) => `<li>${t}</li>`).join("")}</ul>
        </details>`;
}

// Takes the wizard state (or, for older callers, just the play style).
export function stepsFor(stateOrMode) {
    const s = typeof stateOrMode === "object" && stateOrMode ? stateOrMode : { mode: stateOrMode };
    return STEP_ORDER.filter((step) => {
        if (step === "group") return s.mode === "single";
        if (step === "rooms") return s.mapChoice === CUSTOM_MAP_CHOICE;
        return true;
    });
}

export function nextStep(state) {
    const steps = stepsFor(state);
    const idx = steps.indexOf(state?.step);
    return idx >= 0 && idx < steps.length - 1 ? steps[idx + 1] : null;
}

export function prevStep(state) {
    const steps = stepsFor(state);
    const idx = steps.indexOf(state?.step);
    return idx > 0 ? steps[idx - 1] : null;
}

// Returns an error message for the current step, or "" when it can advance.
export function validateStep(state) {
    switch (state?.step) {
        case "style":
            return state.mode === "single" || state.mode === "multi" ? "" : "Pick a play style.";
        case "group":
            if (!String(state.groupName || "").trim()) return "Give the story chat a name.";
            if ((state.groupMembers?.size ?? 0) < 2) return "Pick at least two members for the story chat.";
            return "";
        case "roster":
            return (state.roster?.size ?? 0) >= 1 ? "" : "Pick at least one classmate.";
        case "map":
            if (state.mapChoice === CUSTOM_MAP_CHOICE) return validateCustomMapDetails(state.customMap);
            if (state.mapChoice === SHARED_MAP_CHOICE) return state.sharedMap?.pack ? "" : "Choose a .diorama.zip file, or pick another map.";
            return BUILT_IN_MAP_CHOICES[state.mapChoice] ? "" : "Pick a map.";
        case "rooms":
            return validateCustomMapRooms(state.customMap);
        case "threed":
            if (state.trial3d && state.courtroomChoice === "custom" && !state.courtroomFile) return "Choose your courtroom .glb, or use the built-in courtroom.";
            return "";
        default:
            return "";
    }
}

// The cards picked as hosts, or Auto's pick (the Monokuma card) when none are.
export function effectiveHosts(state, candidateNames = null) {
    return resolveHostNames([...(state?.hosts || [])], candidateNames);
}

export function buildFinishPayload(state) {
    const hosts = [...(state.hosts || [])];
    const hostNames = effectiveHosts(state);
    return {
        fresh: !!state.fresh,
        mode: state.mode,
        groupName: state.mode === "single" ? String(state.groupName || "").trim() : "",
        groupMembers: state.mode === "single" ? [...state.groupMembers] : [],
        roster: [...state.roster.entries()]
            .filter(([name]) => !isHostName(name, hostNames))
            .map(([name, ultimate]) => ({ name, ultimate: String(ultimate || "").trim() })),
        // Empty means Auto (the card named Monokuma).
        hosts,
        // The hosts join the story chat (muted until called in), but never
        // the class roster. Names without a card are skipped when it's made.
        hostMembers: state.mode === "single" ? hostNames : [],
        persona: state.persona || "",
        vnSkin: normalizeVnSkin(state.vnSkin),
        vnMode: state.vnMode !== false,
        map: buildMapPayload(state.mapChoice ?? DEFAULT_MAP_CHOICE, state.customMap, state.sharedMap),
        threeD: buildThreeDPayload(state),
    };
}

// The 3D step: exploring and trials are separate switches.
export function buildThreeDPayload(state) {
    const explore = !!state?.explore3d;
    const trial = !!state?.trial3d;
    return {
        explore,
        trial,
        roomModelFiles: explore ? [...(state.roomModelFiles || [])] : [],
        gameArchive: explore ? state.gameArchive || null : null,
        openDiorama: explore && !!state.openDiorama,
        courtroomFile: trial && state.courtroomChoice === "custom" ? state.courtroomFile || null : null,
    };
}

function renderCardGrid(candidates, selected, { withUltimate = false, ultimates = null } = {}) {
    if (!candidates.length) {
        return `<div class="dgn-title-empty">NO CHARACTER CARDS FOUND. Import some characters into SillyTavern first.</div>`;
    }
    return candidates.map((c) => {
        const on = selected.has(c.name);
        return `
            <div class="dgn-title-card${on ? " is-on" : ""}" data-name="${escapeHtml(c.name)}">
                <button type="button" class="dgn-title-card-pick" aria-pressed="${on}">
                    <span class="dgn-title-card-img">${c.avatarUrl ? `<img src="${escapeHtml(c.avatarUrl)}" alt="" loading="lazy" draggable="false">` : ""}</span>
                    <span class="dgn-title-card-name">${escapeHtml(c.name)}</span>
                    <span class="dgn-title-card-check" aria-hidden="true"></span>
                </button>
                ${withUltimate && on ? `
                    <input type="text" class="dgn-title-input dgn-title-card-ultimate" placeholder="Ultimate ???"
                        aria-label="${escapeHtml(c.name)}'s Ultimate" value="${escapeHtml(ultimates?.get(c.name) ?? "")}">
                ` : ""}
            </div>`;
    }).join("");
}

export function mountNewGamePanel(container, api) {
    const { services, sfx, confirm, close, back } = api;
    const candidates = (() => {
        try { return services.getCandidates?.() || []; } catch { return []; }
    })();
    const personas = (() => {
        try { return services.getPersonas?.() || { list: [], current: "" }; } catch { return { list: [], current: "" }; }
    })();

    const setting = (key) => {
        try { return services.settings?.get?.(key); } catch { return undefined; }
    };

    const state = {
        step: "style",
        fresh: false,
        // One Main Chat is the recommended way to play, so it starts selected.
        mode: "single",
        groupName: DEFAULT_STORY_CHAT_NAME,
        groupMembers: new Set(),
        roster: new Map(),
        rosterSeeded: false,
        // Host / mascot cards. Empty means Auto (the card named Monokuma).
        hosts: new Set(),
        hostChoosing: false,
        persona: personas.current || "",
        mapChoice: DEFAULT_MAP_CHOICE,
        customMap: emptyCustomMap(),
        // A read .diorama.zip: { pack, files, summary, fileName }.
        sharedMap: null,
        sharedMapStatus: "",
        explore3d: !!setting("room3dEnabled"),
        trial3d: (() => { try { return !!services.get3dTrialEnabled?.(); } catch { return false; } })(),
        roomModelFiles: [],
        // dr1_data.wad / dr2_data.wad / partition_data_win.cpk from the player's own install.
        gameArchive: null,
        openDiorama: false,
        courtroomChoice: "builtin",
        courtroomFile: null,
        vnSkin: normalizeVnSkin(setting("vnSkin")),
        // Visual Novel mode is how the text boxes are seen, so it starts on.
        vnMode: true,
        placeFloor: 0,
        query: "",
        busy: false,
        error: "",
    };
    const ultimateOf = (name) => candidates.find((c) => c.name === name)?.ultimate || "";
    const candidateNames = candidates.map((c) => c.name);
    const hostNames = () => effectiveHosts(state, candidateNames);
    const isHost = (name) => isHostName(name, hostNames());
    // Hosts aren't classmates: picking one takes them off the class roster.
    const dropHostsFromRoster = () => {
        for (const name of [...state.roster.keys()]) if (isHost(name)) state.roster.delete(name);
    };
    const assetUrl = (rel) => {
        try { return services.assetUrl?.(rel) || ""; } catch { return ""; }
    };

    let disposed = false;
    let ready = false;

    container.innerHTML = `
        <div class="dgn-title-wizard">
            <ol class="dgn-title-steps" aria-label="Progress"></ol>
            <div class="dgn-title-wizard-body"></div>
            <div class="dgn-title-wizard-foot">
                <span class="dgn-title-error" role="alert"></span>
                <button type="button" class="dgn-title-btn" data-nav="prev">BACK</button>
                <button type="button" class="dgn-title-btn is-primary" data-nav="next">NEXT</button>
            </div>
        </div>
    `;
    const stepsEl = container.querySelector(".dgn-title-steps");
    const bodyEl = container.querySelector(".dgn-title-wizard-body");
    const errorEl = container.querySelector(".dgn-title-error");
    const prevBtn = container.querySelector('[data-nav="prev"]');
    const nextBtn = container.querySelector('[data-nav="next"]');

    const seedRoster = () => {
        if (state.rosterSeeded) return;
        state.rosterSeeded = true;
        const names = state.mode === "single"
            ? [...state.groupMembers]
            : (state.fresh ? [] : candidates.filter((c) => c.inRoster).map((c) => c.name));
        names.filter((name) => !isHost(name)).forEach((name) => state.roster.set(name, ultimateOf(name)));
    };

    const visibleCandidates = () => {
        const q = state.query.trim().toLowerCase();
        const pool = state.step === "roster" ? candidates.filter((c) => !isHost(c.name)) : candidates;
        return q ? pool.filter((c) => c.name.toLowerCase().includes(q)) : pool;
    };

    const renderGridOnly = () => {
        const grid = bodyEl.querySelector(".dgn-title-grid");
        if (!grid) return;
        const selected = state.step === "group" ? state.groupMembers : new Set(state.roster.keys());
        grid.innerHTML = renderCardGrid(visibleCandidates(), selected, {
            withUltimate: state.step === "roster",
            ultimates: state.roster,
        });
        const count = bodyEl.querySelector(".dgn-title-count");
        if (count) count.textContent = `${selected.size} SELECTED`;
    };

    const gridToolbar = () => `
        <div class="dgn-title-toolbar">
            <input type="search" class="dgn-title-input dgn-title-grid-search" placeholder="Search characters…" aria-label="Search characters" value="${escapeHtml(state.query)}">
            <button type="button" class="dgn-title-btn is-small" data-select="all">ALL</button>
            <button type="button" class="dgn-title-btn is-small" data-select="none">NONE</button>
            <span class="dgn-title-count"></span>
        </div>
        <div class="dgn-title-grid"></div>
    `;

    // HOSTS: Auto (the Monokuma card) or any number of cards, e.g. Monomi and
    // the Monokubs. Hosts pop up when called in instead of wandering the rooms.
    const renderHostPicker = () => {
        const auto = state.hosts.size === 0;
        const chip = (c, on) => `
            <button type="button" class="dgn-title-persona${on ? " is-on" : ""}" data-host="${escapeHtml(c.name)}" aria-pressed="${on}">
                ${c.avatarUrl ? `<img src="${escapeHtml(c.avatarUrl)}" alt="" loading="lazy" draggable="false">` : ""}
                <span>${escapeHtml(c.name)}</span>
            </button>`;
        const shown = state.hostChoosing
            ? candidates
            : candidates.filter((c) => state.hosts.has(c.name));
        const autoName = auto ? hostNames()[0] : "";
        return `
            <div class="dgn-title-field">
                <span>HOSTS</span>
                <div class="dgn-title-personas">
                    <button type="button" class="dgn-title-persona${auto ? " is-on" : ""}" data-host-auto aria-pressed="${auto}">
                        <span>AUTO (${escapeHtml(autoName || "MONOKUMA")})</span>
                    </button>
                    ${shown.map((c) => chip(c, state.hosts.has(c.name))).join("")}
                    <button type="button" class="dgn-title-btn is-small" data-host-choose>${state.hostChoosing ? "DONE" : "CHOOSE…"}</button>
                </div>
                <p class="dgn-title-note">Hosts like Monokuma, Monomi or the Monokubs aren't classmates. They never wander the rooms: call one in or make them speak and they pop up from the bottom with the MONOKUMA playlist.${auto && !autoName ? " No card is named Monokuma, so there's no host yet." : ""}</p>
            </div>`;
    };

    const renderMapStep = () => {
        const cards = Object.entries(BUILT_IN_MAP_CHOICES).map(([key, c]) => {
            const on = state.mapChoice === key;
            const preview = assetUrl(c.preview);
            return `
                <button type="button" class="dgn-title-mode dgn-title-mapcard${on ? " is-on" : ""}" data-map="${escapeHtml(key)}" aria-pressed="${on}">
                    ${preview ? `<span class="dgn-title-mapcard-preview"><img src="${escapeHtml(preview)}" alt="" loading="lazy" draggable="false"></span>` : ""}
                    <span class="dgn-title-mode-name">${escapeHtml(c.name)}</span>
                    <span class="dgn-title-mode-tag">${escapeHtml(c.tag)}</span>
                    <span class="dgn-title-mode-text">${escapeHtml(c.text)}</span>
                </button>`;
        }).join("");
        const custom = state.mapChoice === CUSTOM_MAP_CHOICE;
        const shared = state.mapChoice === SHARED_MAP_CHOICE;
        const m = state.customMap;
        const floorRows = m.floors.map((f, i) => `
            <li class="dgn-title-floor" data-floor="${i}">
                <span class="dgn-title-floor-num">${i + 1}</span>
                <input type="text" class="dgn-title-input dgn-title-floor-name" maxlength="60" placeholder="Floor name, e.g. Floor 1" aria-label="Floor ${i + 1} name" value="${escapeHtml(f.label)}">
                <label class="dgn-title-btn is-small dgn-title-floor-upload">
                    ${f.image ? "CHANGE PICTURE" : "UPLOAD PICTURE"}
                    <input type="file" class="dgn-title-floor-file" accept="image/*" hidden>
                </label>
                ${f.image ? `<img class="dgn-title-floor-thumb" src="${escapeHtml(f.image)}" alt="" draggable="false">` : `<span class="dgn-title-floor-missing">No picture yet</span>`}
                ${m.floors.length > 1 ? `<button type="button" class="dgn-title-btn is-small" data-floor-remove="${i}" aria-label="Remove floor ${i + 1}">✕</button>` : ""}
            </li>`).join("");
        bodyEl.innerHTML = `
            <p class="dgn-title-note">Pick where the killing game takes place. The built-in maps are ready to play, in 2D or in 3D. Playing in 3D? You still pick a map here: its rooms are what your 3D models are attached to (on the next step).</p>
            <div class="dgn-title-modes dgn-title-mapcards">
                ${cards}
                <button type="button" class="dgn-title-mode dgn-title-mapcard${custom ? " is-on" : ""}" data-map="${CUSTOM_MAP_CHOICE}" aria-pressed="${custom}">
                    <span class="dgn-title-mode-name">UPLOAD YOUR OWN</span>
                    <span class="dgn-title-mode-tag">CUSTOM</span>
                    <span class="dgn-title-mode-text">Use your own floor plan pictures. You'll name the map, add a picture for each floor, then click on the pictures to place rooms. Also the way to give 3D rooms from other games (like Killing Harmony) a map.</span>
                </button>
                <button type="button" class="dgn-title-mode dgn-title-mapcard${shared ? " is-on" : ""}" data-map="${SHARED_MAP_CHOICE}" aria-pressed="${shared}">
                    <span class="dgn-title-mode-name">IMPORT A SHARED MAP</span>
                    <span class="dgn-title-mode-tag">3D · .DIORAMA.ZIP</span>
                    <span class="dgn-title-mode-text">A map someone exported from their 3D diorama: floors, rooms, 3D models, doors and walls, all set up.</span>
                </button>
            </div>
            ${shared ? `
                <div class="dgn-title-mapsetup">
                    <div class="dgn-title-field">
                        <span>SHARED MAP FILE</span>
                        <label class="dgn-title-btn is-small dgn-title-floor-upload">
                            ${state.sharedMap ? "CHOOSE ANOTHER FILE" : "CHOOSE FILE…"}
                            <input type="file" class="dgn-title-shared-file" accept=".zip,application/zip" hidden>
                        </label>
                        ${state.sharedMap ? `
                            <p class="dgn-title-note"><strong>${escapeHtml(state.sharedMap.pack.name)}</strong> · ${escapeHtml(state.sharedMap.summary.text)}</p>
                            <p class="dgn-title-note">Rooms: ${state.sharedMap.pack.pins.slice(0, 16).map((p) => escapeHtml(p.label)).join(", ")}${state.sharedMap.pack.pins.length > 16 ? "…" : ""}</p>` : ""}
                        ${state.sharedMapStatus ? `<p class="dgn-title-note">${escapeHtml(state.sharedMapStatus)}</p>` : ""}
                        <p class="dgn-title-note">Room names in it are told to the AI like your own, so only use maps from people you trust.</p>
                    </div>
                </div>` : ""}
            ${custom ? `
                <div class="dgn-title-mapsetup">
                    <label class="dgn-title-field">
                        <span>MAP NAME</span>
                        <input type="text" class="dgn-title-input dgn-title-map-name" maxlength="60" placeholder="e.g. Ultimate Academy" value="${escapeHtml(m.name)}">
                    </label>
                    <div class="dgn-title-field">
                        <span>FLOORS: ONE PICTURE EACH</span>
                        <ol class="dgn-title-floors">${floorRows}</ol>
                        <button type="button" class="dgn-title-btn is-small dgn-title-floor-add" data-floor-add>+ ADD FLOOR</button>
                    </div>
                </div>` : ""}
            ${helpBlock("map")}
        `;
    };

    const renderRoomsStep = () => {
        const m = state.customMap;
        const floors = m.floors;
        state.placeFloor = Math.max(0, Math.min(floors.length - 1, state.placeFloor));
        const floor = floors[state.placeFloor];
        const roomsHere = m.rooms.map((r, i) => ({ r, i })).filter(({ r }) => r.floorIdx === state.placeFloor);
        const markers = roomsHere.map(({ r, i }) => `
            <button type="button" class="dgn-title-marker${m.startIdx === i ? " is-start" : ""}" data-room-marker="${i}"
                style="left:${(r.x / 480) * 100}%;top:${(r.y / 272) * 100}%" title="${escapeHtml(r.label || `Room ${i + 1}`)}">${i + 1}</button>`).join("");
        const iconOptions = (sel) => ROOM_ICON_CHOICES.map(([file, label]) =>
            `<option value="${escapeHtml(file)}"${file === sel ? " selected" : ""}>${escapeHtml(label)}</option>`).join("");
        const roomRows = m.rooms.map((r, i) => `
            <li class="dgn-title-room${r.floorIdx === state.placeFloor ? "" : " is-other-floor"}" data-room="${i}">
                <span class="dgn-title-room-num">${i + 1}</span>
                <img class="dgn-title-room-icon" src="${escapeHtml(assetUrl(`rooms/${r.icon || DEFAULT_ROOM_ICON}`))}" alt="" draggable="false">
                <input type="text" class="dgn-title-input dgn-title-room-name" maxlength="60" placeholder="Room name" aria-label="Room ${i + 1} name" value="${escapeHtml(r.label)}">
                <select class="dgn-title-input dgn-title-room-icon-select" aria-label="Room ${i + 1} icon">${iconOptions(r.icon || DEFAULT_ROOM_ICON)}</select>
                <label class="dgn-title-room-start" title="Start the game in this room">
                    <input type="radio" name="dgn-start-room" class="dgn-title-room-start-radio" ${m.startIdx === i ? "checked" : ""}> START
                </label>
                <small class="dgn-title-room-floor">${escapeHtml(floors[r.floorIdx]?.label || "")}</small>
                <button type="button" class="dgn-title-btn is-small" data-room-remove="${i}" aria-label="Remove room ${i + 1}">✕</button>
            </li>`).join("");
        bodyEl.innerHTML = `
            <p class="dgn-title-note">Click on the floor picture to add a room, then name it in the list. Every map needs at least one room, because that's where you and your classmates stand.</p>
            ${floors.length > 1 ? `
                <div class="dgn-title-tabs dgn-title-floor-tabs" role="tablist">
                    ${floors.map((f, i) => `<button type="button" class="dgn-title-tab${i === state.placeFloor ? " is-active" : ""}" role="tab" aria-selected="${i === state.placeFloor}" data-place-floor="${i}">${escapeHtml(f.label || `Floor ${i + 1}`)} <small>(${m.rooms.filter((r) => r.floorIdx === i).length})</small></button>`).join("")}
                </div>` : ""}
            <div class="dgn-title-place">
                <div class="dgn-title-place-box">
                    <img class="dgn-title-place-img" src="${escapeHtml(floor?.image || "")}" alt="${escapeHtml(floor?.label || "Floor")} picture" draggable="false">
                    <div class="dgn-title-place-markers">${markers}</div>
                </div>
                <div class="dgn-title-place-side">
                    <div class="dgn-title-count">${m.rooms.length} ROOM${m.rooms.length === 1 ? "" : "S"}</div>
                    ${m.rooms.length
                        ? `<ol class="dgn-title-rooms">${roomRows}</ol>`
                        : `<div class="dgn-title-empty dgn-title-rooms-empty">No rooms yet. Click on the picture to place your first one.</div>`}
                </div>
            </div>
            ${helpBlock("rooms")}
        `;
    };

    const switchRow = (label, attr, on) => `
        <div class="dgn-title-vn-mode">
            <span>${label}</span>
            <button type="button" class="dgn-title-switch${on ? " is-on" : ""}" ${attr} role="switch" aria-checked="${on}" aria-label="${label}"><span></span></button>
        </div>`;

    const chosenMapName = () => {
        if (state.mapChoice === SHARED_MAP_CHOICE) return state.sharedMap?.pack?.name || "the shared map";
        if (state.mapChoice === CUSTOM_MAP_CHOICE) return String(state.customMap?.name || "").trim() || "your own map";
        return BUILT_IN_MAP_CHOICES[state.mapChoice]?.name || "the map";
    };

    const renderThreeDStep = () => {
        const sharedModels = state.mapChoice === SHARED_MAP_CHOICE ? state.sharedMap?.pack?.models?.length || 0 : 0;
        const files = state.roomModelFiles.map((f, i) => `
            <li class="dgn-title-room">
                <span class="dgn-title-room-num">${i + 1}</span>
                <span class="dgn-title-3d-file">${escapeHtml(f.name)}</span>
                <button type="button" class="dgn-title-btn is-small" data-model-remove="${i}" aria-label="Remove ${escapeHtml(f.name)}">✕</button>
            </li>`).join("");
        bodyEl.innerHTML = `
            ${switchRow("3D EXPLORATION", "data-3d-explore", state.explore3d)}
            <div class="dgn-title-3d-block${state.explore3d ? "" : " is-off"}">
                <p class="dgn-title-note">Rooms with a 3D model are explored in 3D; the rest stay 2D. Models attach to the rooms of the map you picked (${escapeHtml(chosenMapName())}).${sharedModels ? ` Your shared map brings ${sharedModels} 3D model${sharedModels === 1 ? "" : "s"} with its doors already placed.` : ""}</p>
                ${state.explore3d ? `
                    <div class="dgn-title-field">
                        <span>ROOM MODELS (OPTIONAL)</span>
                        <label class="dgn-title-btn is-small dgn-title-floor-upload">
                            IMPORT ROOM MODELS…
                            <input type="file" class="dgn-title-3d-models" accept=".zip,.glb" multiple hidden>
                        </label>
                        ${files ? `<ol class="dgn-title-rooms">${files}</ol>` : ""}
                        <p class="dgn-title-note">.zip (.obj, .mtl and textures) or .glb, one room each. They're matched to your rooms by name when you press BEGIN.</p>
                    </div>
                    <div class="dgn-title-field">
                        <span>ROOMS FROM YOUR GAME (OPTIONAL)</span>
                        <label class="dgn-title-btn is-small dgn-title-floor-upload">
                            ${state.gameArchive ? "CHANGE GAME FILE…" : "PICK GAME FILE…"}
                            <input type="file" class="dgn-title-3d-game" accept=".wad,.cpk" hidden>
                        </label>
                        ${state.gameArchive ? `<ol class="dgn-title-rooms"><li class="dgn-title-room"><span class="dgn-title-room-num">★</span><span class="dgn-title-3d-file">${escapeHtml(state.gameArchive.name)}</span><button type="button" class="dgn-title-btn is-small" data-game-remove aria-label="Don't use ${escapeHtml(state.gameArchive.name)}">✕</button></li></ol>` : ""}
                        ${state.gameArchive && /\.cpk$/i.test(state.gameArchive.name || "") && BUILT_IN_MAP_CHOICES[state.mapChoice] ? `<p class="dgn-title-note"><strong>Killing Harmony's rooms won't match this map's rooms.</strong> Assign them by hand in the picker, or go BACK and upload your own map.</p>` : ""}
                        <p class="dgn-title-note">Own Trigger Happy Havoc, Goodbye Despair or Killing Harmony on Steam? Pick <b>dr1_data.wad</b>, <b>dr2_data.wad</b> or <b>data/win/partition_data_win.cpk</b> from the game's folder. After BEGIN you choose which of its rooms to bring in. It's all read here, from your own copy.</p>
                    </div>
                    <label class="dgn-title-3d-check"><input type="checkbox" class="dgn-title-3d-diorama"${state.openDiorama ? " checked" : ""}> Open the 3D diorama after BEGIN, to place doors, the start point and walls</label>` : ""}
            </div>
            ${switchRow("3D CLASS TRIALS", "data-3d-trial", state.trial3d)}
            <div class="dgn-title-3d-block${state.trial3d ? "" : " is-off"}">
                <p class="dgn-title-note">Trials take place in a 3D courtroom instead of the 2D panorama.</p>
                ${state.trial3d ? `
                    <div class="dgn-title-field">
                        <span>COURTROOM</span>
                        <label class="dgn-title-3d-check"><input type="radio" name="dgn-court" value="builtin"${state.courtroomChoice === "builtin" ? " checked" : ""}> The built-in courtroom</label>
                        <label class="dgn-title-3d-check"><input type="radio" name="dgn-court" value="custom"${state.courtroomChoice === "custom" ? " checked" : ""}> My own courtroom model (.glb)</label>
                        ${state.courtroomChoice === "custom" ? `
                            <label class="dgn-title-btn is-small dgn-title-floor-upload">
                                ${state.courtroomFile ? "CHOOSE ANOTHER .GLB" : "CHOOSE .GLB…"}
                                <input type="file" class="dgn-title-3d-court" accept=".glb" hidden>
                            </label>
                            ${state.courtroomFile ? `<p class="dgn-title-note">${escapeHtml(state.courtroomFile.name)}</p>` : ""}` : ""}
                    </div>` : ""}
            </div>
            ${helpBlock("threed")}
        `;
    };

    const renderStep = () => {
        const steps = stepsFor(state);
        const current = steps.indexOf(state.step);
        stepsEl.innerHTML = steps.map((s, i) => `
            <li class="${i === current ? "is-current" : ""}${i < current ? " is-done" : ""}">
                <span>${i + 1}</span>${escapeHtml(STEP_TITLES[s])}
            </li>`).join("");
        errorEl.textContent = state.error;
        prevBtn.textContent = current === 0 ? "MENU" : "BACK";
        nextBtn.textContent = state.step === "summary" ? (state.busy ? "STARTING…" : "BEGIN") : "NEXT";
        nextBtn.disabled = state.busy;
        prevBtn.disabled = state.busy;

        if (state.step === "style") {
            bodyEl.innerHTML = `
                <div class="dgn-title-modes">
                    <button type="button" class="dgn-title-mode${state.mode === "single" ? " is-on" : ""}" data-mode="single" aria-pressed="${state.mode === "single"}">
                        <span class="dgn-title-mode-name">ONE MAIN CHAT</span>
                        <span class="dgn-title-mode-tag">RECOMMENDED · SINGLE-CHAT OVERWORLD</span>
                        <span class="dgn-title-mode-text">The main way to play. One group chat is the whole story. Exploring stays in it: whoever is in the room is unmuted, everyone else is muted. Call Student brings people to you. You'll create that chat next.</span>
                    </button>
                    <button type="button" class="dgn-title-mode${state.mode === "multi" ? " is-on" : ""}" data-mode="multi" aria-pressed="${state.mode === "multi"}">
                        <span class="dgn-title-mode-name">SEVERAL CHATS</span>
                        <span class="dgn-title-mode-tag">ALTERNATIVE</span>
                        <span class="dgn-title-mode-text">Talk to the Room, Grab Group, and sprite clicks each open or switch to their own chat. Good for separate 1-on-1s, room threads and trial chats.</span>
                    </button>
                </div>
                <p class="dgn-title-note">You can switch later in Options. Class trials work in both styles.${state.fresh ? " This game gets a new save. Your previous save is kept." : ""}</p>
                ${helpBlock("style")}
            `;
        } else if (state.step === "group") {
            bodyEl.innerHTML = `
                <label class="dgn-title-field">
                    <span>CHAT NAME</span>
                    <input type="text" class="dgn-title-input dgn-title-group-name" maxlength="80" value="${escapeHtml(state.groupName)}">
                </label>
                <p class="dgn-title-note">Pick who is in the story chat. They'll be ticked on the class roster next.</p>
                ${helpBlock("group")}
                ${gridToolbar()}
            `;
            renderGridOnly();
        } else if (state.step === "roster") {
            const personaOptions = personas.list.map((p) => `
                <button type="button" class="dgn-title-persona${p.key === state.persona ? " is-on" : ""}" data-persona="${escapeHtml(p.key)}" aria-pressed="${p.key === state.persona}">
                    ${p.avatarUrl ? `<img src="${escapeHtml(p.avatarUrl)}" alt="" loading="lazy" draggable="false">` : ""}
                    <span>${escapeHtml(p.name)}</span>
                </button>`).join("");
            bodyEl.innerHTML = `
                ${personas.list.length ? `
                    <div class="dgn-title-field">
                        <span>YOU ARE</span>
                        <div class="dgn-title-personas">${personaOptions}</div>
                    </div>` : ""}
                ${renderHostPicker()}
                <p class="dgn-title-note">Tick your classmates and set each one's Ultimate. Blank Ultimates stay "???" until the lorebook or Social tab fills them in.</p>
                ${helpBlock("roster")}
                ${gridToolbar()}
            `;
            renderGridOnly();
        } else if (state.step === "map") {
            renderMapStep();
        } else if (state.step === "rooms") {
            renderRoomsStep();
        } else if (state.step === "threed") {
            renderThreeDStep();
        } else if (state.step === "textbox") {
            bodyEl.innerHTML = `
                <div class="dgn-title-vn-mode">
                    <span>PLAY IN VISUAL NOVEL MODE</span>
                    <button type="button" class="dgn-title-switch${state.vnMode ? " is-on" : ""}" data-vn-mode role="switch" aria-checked="${state.vnMode}" aria-label="Play in Visual Novel mode"><span></span></button>
                </div>
                <div class="dgn-title-textboxes${state.vnMode ? "" : " is-off"}" role="radiogroup" aria-label="Text box style">
                    ${VN_SKIN_CHOICES.map((c) => `
                        <button type="button" class="dgn-title-textbox${state.vnSkin === c.value ? " is-on" : ""}" data-vnskin="${c.value}" role="radio" aria-checked="${state.vnSkin === c.value}">
                            <span class="dgn-title-textbox-img"><img src="${escapeHtml(assetUrl(c.image))}" alt="" loading="lazy" draggable="false"></span>
                            <span class="dgn-title-textbox-name">${escapeHtml(c.label.toUpperCase())}</span>
                            <span class="dgn-title-textbox-game">${escapeHtml(c.game)}</span>
                        </button>`).join("")}
                </div>
                <p class="dgn-title-note">${state.vnMode ? "Replies appear line by line in the box you pick." : "Replies stay in SillyTavern's normal chat log. The box you pick is used if you turn Visual Novel mode on later."}</p>
                ${helpBlock("textbox")}
            `;
        } else if (state.step === "summary") {
            const payload = buildFinishPayload(state);
            const removed = state.fresh
                ? []
                : candidates.filter((c) => c.inRoster && !state.roster.has(c.name)).map((c) => c.name);
            const personaName = personas.list.find((p) => p.key === state.persona)?.name || "";
            const mapText = state.mapChoice === SHARED_MAP_CHOICE
                ? `${escapeHtml(state.sharedMap?.pack?.name || "")} <small>(shared · ${escapeHtml(state.sharedMap?.summary?.text || "")})</small>`
                : state.mapChoice === CUSTOM_MAP_CHOICE
                ? `${escapeHtml(state.customMap.name.trim())} <small>(your own · ${state.customMap.floors.length} floor${state.customMap.floors.length === 1 ? "" : "s"} · ${state.customMap.rooms.length} room${state.customMap.rooms.length === 1 ? "" : "s"} · start: ${escapeHtml(state.customMap.rooms[state.customMap.startIdx]?.label || "")})</small>`
                : `${escapeHtml(BUILT_IN_MAP_CHOICES[state.mapChoice]?.name || "")} <small>(built-in)</small>`;
            bodyEl.innerHTML = `
                <dl class="dgn-title-summary">
                    <dt>SAVE</dt><dd>${state.fresh ? "New save (your previous save is kept)" : "Current save"}</dd>
                    <dt>PLAY STYLE</dt><dd>${state.mode === "single" ? "One main chat" : "Several chats"}</dd>
                    ${state.mode === "single" ? `<dt>STORY CHAT</dt><dd>${escapeHtml(payload.groupName)} <small>(${payload.groupMembers.length} members)</small></dd>` : ""}
                    ${personaName ? `<dt>YOU</dt><dd>${escapeHtml(personaName)}</dd>` : ""}
                    <dt>MAP</dt><dd>${mapText}</dd>
                    <dt>3D</dt><dd>${threeDText(payload.threeD)}</dd>
                    <dt>TEXT BOX</dt><dd>${escapeHtml(VN_SKIN_CHOICES.find((c) => c.value === payload.vnSkin)?.label || "")}${payload.vnMode ? "" : " <small>(Visual Novel mode off)</small>"}</dd>
                    <dt>HOSTS</dt><dd>${payload.hosts.length ? payload.hosts.map(escapeHtml).join(", ") : `Auto <small>(${escapeHtml(hostNames()[0] || "no card named Monokuma")})</small>`}${state.mode === "single" ? " <small>(in the story chat, muted until called in)</small>" : ""}</dd>
                    <dt>CLASS (${payload.roster.length})</dt>
                    <dd><ul class="dgn-title-summary-roster">${payload.roster.map((r) => `<li><strong>${escapeHtml(r.name)}</strong><span>${escapeHtml(r.ultimate ? `Ultimate ${r.ultimate}` : "Ultimate ???")}</span></li>`).join("")}</ul></dd>
                    ${removed.length ? `<dt>LEAVING</dt><dd>${removed.map(escapeHtml).join(", ")} <small>(removed from the roster)</small></dd>` : ""}
                </dl>
                ${helpBlock("summary")}
            `;
        }
    };

    const threeDText = (t) => {
        const parts = [];
        parts.push(t.explore ? `Exploration on${t.roomModelFiles.length ? ` <small>(${t.roomModelFiles.length} room model${t.roomModelFiles.length === 1 ? "" : "s"} to import)</small>` : ""}${t.gameArchive ? ` <small>(rooms from ${escapeHtml(t.gameArchive.name)})</small>` : ""}` : "Exploration off");
        parts.push(t.trial ? `Trials on <small>(${t.courtroomFile ? escapeHtml(t.courtroomFile.name) : "built-in courtroom"})</small>` : "Trials off");
        return parts.join(" · ");
    };

    const go = (step) => {
        state.step = step;
        state.error = "";
        state.query = "";
        if (step === "roster") seedRoster();
        renderStep();
        requestAnimationFrame(() => {
            const first = bodyEl.querySelector(".dgn-title-map-name, .dgn-title-mode.is-on, .dgn-title-textbox.is-on, .dgn-title-mode, .dgn-title-group-name, .dgn-title-card-pick") || nextBtn;
            first?.focus({ preventScroll: true });
        });
    };

    const finish = async () => {
        if (state.busy) return;
        state.busy = true;
        state.error = "";
        renderStep();
        try {
            const result = await services.finishNewGame?.(buildFinishPayload(state));
            if (disposed) return;
            close(() => result?.afterClose?.());
        } catch (e) {
            console.warn("[Dangan][Title] New game failed:", e);
            if (disposed) return;
            state.busy = false;
            state.error = `Couldn't start: ${e?.message || e}`;
            renderStep();
        }
    };

    const advance = () => {
        if (!ready || state.busy) return;
        const error = validateStep(state);
        if (error) {
            state.error = error;
            errorEl.textContent = error;
            sfx("close");
            return;
        }
        sfx("click");
        if (state.step === "summary") {
            finish();
            return;
        }
        const next = nextStep(state);
        if (next) go(next);
    };

    const retreat = () => {
        if (state.busy) return true;
        const prev = prevStep(state);
        if (!prev) return false;
        sfx("close");
        go(prev);
        return true;
    };

    const toggleName = (name) => {
        if (state.step === "group") {
            if (state.groupMembers.has(name)) state.groupMembers.delete(name);
            else state.groupMembers.add(name);
            // Newly added story-chat members join the class too.
            if (state.rosterSeeded && state.groupMembers.has(name) && !state.roster.has(name)) {
                state.roster.set(name, ultimateOf(name));
            }
        } else if (state.step === "roster") {
            if (state.roster.has(name)) state.roster.delete(name);
            else state.roster.set(name, ultimateOf(name));
        }
        sfx("hover");
        renderGridOnly();
        bodyEl.querySelector(`.dgn-title-card[data-name="${CSS.escape(name)}"] .dgn-title-card-pick`)?.focus({ preventScroll: true });
    };

    const selectAll = (on) => {
        const names = visibleCandidates().map((c) => c.name);
        names.forEach((name) => {
            if (state.step === "group") {
                if (on) state.groupMembers.add(name); else state.groupMembers.delete(name);
            } else if (on) {
                if (!state.roster.has(name)) state.roster.set(name, ultimateOf(name));
            } else {
                state.roster.delete(name);
            }
        });
        sfx("click");
        renderGridOnly();
    };

    const focusRoomName = (idx) => {
        bodyEl.querySelector(`.dgn-title-room[data-room="${idx}"] .dgn-title-room-name`)?.focus({ preventScroll: false });
    };

    const removeFloor = (idx) => {
        const m = state.customMap;
        if (m.floors.length <= 1) return;
        const startRoom = m.rooms[m.startIdx];
        m.floors.splice(idx, 1);
        m.rooms = m.rooms
            .filter((r) => r.floorIdx !== idx)
            .map((r) => (r.floorIdx > idx ? { ...r, floorIdx: r.floorIdx - 1 } : r));
        const kept = startRoom && startRoom.floorIdx !== idx
            ? m.rooms.findIndex((r) => r.label === startRoom.label && r.x === startRoom.x && r.y === startRoom.y)
            : -1;
        m.startIdx = Math.max(0, kept);
    };

    const removeRoom = (idx) => {
        const m = state.customMap;
        m.rooms.splice(idx, 1);
        if (m.startIdx === idx) m.startIdx = 0;
        else if (m.startIdx > idx) m.startIdx -= 1;
    };

    // Dragging a room marker on the Place Rooms picture. A drag swallows the
    // click that follows it.
    let drag = null;
    let suppressMarkerClick = false;
    const markerPoint = (ev) => {
        const img = bodyEl.querySelector(".dgn-title-place-img");
        const rect = img?.getBoundingClientRect();
        return rect ? toMapPoint(ev.clientX - rect.left, ev.clientY - rect.top, rect.width, rect.height) : null;
    };
    container.addEventListener("pointerdown", (ev) => {
        const marker = ev.target.closest?.("[data-room-marker]");
        if (!marker || ev.button !== 0) return;
        drag = { idx: Number(marker.dataset.roomMarker), el: marker, moved: false, x0: ev.clientX, y0: ev.clientY };
        marker.setPointerCapture?.(ev.pointerId);
    });
    container.addEventListener("pointermove", (ev) => {
        if (!drag) return;
        if (!drag.moved && Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0) < 4) return;
        drag.moved = true;
        const pt = markerPoint(ev);
        const room = state.customMap.rooms[drag.idx];
        if (!pt || !room) return;
        room.x = pt.x;
        room.y = pt.y;
        drag.el.style.left = `${(pt.x / 480) * 100}%`;
        drag.el.style.top = `${(pt.y / 272) * 100}%`;
    });
    const endDrag = () => {
        if (drag?.moved) suppressMarkerClick = true;
        drag = null;
    };
    container.addEventListener("pointerup", endDrag);
    container.addEventListener("pointercancel", endDrag);

    container.addEventListener("click", (ev) => {
        const t = ev.target;
        const nav = t.closest?.("[data-nav]");
        if (nav) {
            if (nav.dataset.nav === "next") advance();
            else if (!retreat()) back();
            return;
        }
        const mapCard = t.closest?.("[data-map]");
        if (mapCard) {
            state.mapChoice = mapCard.dataset.map;
            state.error = "";
            sfx("click");
            renderStep();
            if (state.mapChoice === CUSTOM_MAP_CHOICE) {
                requestAnimationFrame(() => bodyEl.querySelector(".dgn-title-map-name")?.focus({ preventScroll: false }));
            } else if (state.mapChoice === SHARED_MAP_CHOICE) {
                // A shared map brings 3D rooms: exploring them needs 3D on.
                if (!state.sharedMap) bodyEl.querySelector(".dgn-title-shared-file")?.click();
            } else {
                advance();
            }
            return;
        }
        if (t.closest?.("[data-floor-add]")) {
            const n = state.customMap.floors.length + 1;
            state.customMap.floors.push({ label: `FLOOR ${n}`, image: "", fileName: "" });
            sfx("click");
            renderStep();
            return;
        }
        const floorRemove = t.closest?.("[data-floor-remove]");
        if (floorRemove) {
            removeFloor(Number(floorRemove.dataset.floorRemove));
            sfx("close");
            renderStep();
            return;
        }
        const placeTab = t.closest?.("[data-place-floor]");
        if (placeTab) {
            state.placeFloor = Number(placeTab.dataset.placeFloor);
            sfx("click");
            renderStep();
            return;
        }
        const roomRemove = t.closest?.("[data-room-remove]");
        if (roomRemove) {
            removeRoom(Number(roomRemove.dataset.roomRemove));
            sfx("close");
            renderStep();
            return;
        }
        const marker = t.closest?.("[data-room-marker]");
        if (marker) {
            if (suppressMarkerClick) { suppressMarkerClick = false; return; }
            const idx = Number(marker.dataset.roomMarker);
            sfx("hover");
            focusRoomName(idx);
            return;
        }
        if (t.classList?.contains("dgn-title-place-img")) {
            const pt = markerPoint(ev);
            if (!pt) return;
            const m = state.customMap;
            m.rooms.push({ label: "", icon: DEFAULT_ROOM_ICON, floorIdx: state.placeFloor, x: pt.x, y: pt.y });
            state.error = "";
            sfx("click");
            renderStep();
            focusRoomName(m.rooms.length - 1);
            return;
        }
        if (t.closest?.("[data-3d-explore]")) {
            state.explore3d = !state.explore3d;
            sfx("click");
            renderStep();
            bodyEl.querySelector("[data-3d-explore]")?.focus({ preventScroll: true });
            return;
        }
        if (t.closest?.("[data-3d-trial]")) {
            state.trial3d = !state.trial3d;
            state.error = "";
            sfx("click");
            renderStep();
            bodyEl.querySelector("[data-3d-trial]")?.focus({ preventScroll: true });
            return;
        }
        if (t.closest?.("[data-game-remove]")) {
            state.gameArchive = null;
            sfx("close");
            renderStep();
            return;
        }
        const modelRemove = t.closest?.("[data-model-remove]");
        if (modelRemove) {
            state.roomModelFiles.splice(Number(modelRemove.dataset.modelRemove), 1);
            sfx("close");
            renderStep();
            return;
        }
        if (t.closest?.("[data-vn-mode]")) {
            state.vnMode = !state.vnMode;
            sfx("click");
            renderStep();
            bodyEl.querySelector("[data-vn-mode]")?.focus({ preventScroll: true });
            return;
        }
        const skin = t.closest?.("[data-vnskin]");
        if (skin) {
            state.vnSkin = normalizeVnSkin(skin.dataset.vnskin);
            sfx("click");
            renderStep();
            bodyEl.querySelector(".dgn-title-textbox.is-on")?.focus({ preventScroll: true });
            return;
        }
        const mode = t.closest?.("[data-mode]");
        if (mode) {
            if (state.mode !== mode.dataset.mode) {
                state.mode = mode.dataset.mode;
                state.rosterSeeded = false;
                state.roster.clear();
            }
            sfx("click");
            renderStep();
            advance();
            return;
        }
        const pick = t.closest?.(".dgn-title-card-pick");
        if (pick) {
            toggleName(pick.closest(".dgn-title-card").dataset.name);
            return;
        }
        const sel = t.closest?.("[data-select]");
        if (sel) {
            selectAll(sel.dataset.select === "all");
            return;
        }
        if (t.closest?.("[data-host-auto]")) {
            state.hosts.clear();
            dropHostsFromRoster();
            sfx("click");
            renderStep();
            return;
        }
        if (t.closest?.("[data-host-choose]")) {
            state.hostChoosing = !state.hostChoosing;
            sfx("click");
            renderStep();
            return;
        }
        const hostChip = t.closest?.("[data-host]");
        if (hostChip) {
            const name = hostChip.dataset.host;
            if (state.hosts.has(name)) {
                state.hosts.delete(name);
                // No longer a host: back on the class if they're in the story chat.
                if (state.groupMembers.has(name) && !state.roster.has(name)) state.roster.set(name, ultimateOf(name));
            } else {
                state.hosts.add(name);
            }
            dropHostsFromRoster();
            sfx("click");
            renderStep();
            return;
        }
        const persona = t.closest?.("[data-persona]");
        if (persona) {
            state.persona = persona.dataset.persona;
            bodyEl.querySelectorAll(".dgn-title-persona").forEach((el) => {
                const on = el.dataset.persona === state.persona;
                el.classList.toggle("is-on", on);
                el.setAttribute("aria-pressed", String(on));
            });
            sfx("click");
        }
    });

    container.addEventListener("input", (ev) => {
        const t = ev.target;
        if (t.classList.contains("dgn-title-group-name")) {
            state.groupName = t.value;
        } else if (t.classList.contains("dgn-title-grid-search")) {
            state.query = t.value;
            renderGridOnly();
        } else if (t.classList.contains("dgn-title-card-ultimate")) {
            const name = t.closest(".dgn-title-card")?.dataset.name;
            if (name && state.roster.has(name)) state.roster.set(name, t.value);
        } else if (t.classList.contains("dgn-title-map-name")) {
            state.customMap.name = t.value;
        } else if (t.classList.contains("dgn-title-floor-name")) {
            const floor = state.customMap.floors[Number(t.closest(".dgn-title-floor")?.dataset.floor)];
            if (floor) floor.label = t.value;
        } else if (t.classList.contains("dgn-title-room-name")) {
            const idx = Number(t.closest(".dgn-title-room")?.dataset.room);
            const room = state.customMap.rooms[idx];
            if (room) room.label = t.value;
            const marker = bodyEl.querySelector(`[data-room-marker="${idx}"]`);
            if (marker) marker.title = t.value || `Room ${idx + 1}`;
        }
    });

    container.addEventListener("change", (ev) => {
        const t = ev.target;
        if (t.classList.contains("dgn-title-shared-file")) {
            const file = t.files?.[0];
            t.value = "";
            if (!file) return;
            state.sharedMapStatus = `Checking ${file.name}…`;
            state.error = "";
            renderStep();
            Promise.resolve()
                .then(() => services.readDioramaFile?.(file))
                .then((read) => {
                    if (disposed) return;
                    if (!read?.pack) throw new Error("shared maps aren't available");
                    state.sharedMap = read;
                    state.sharedMapStatus = "";
                    if (read.pack.models.length) state.explore3d = true;
                    sfx("click");
                })
                .catch((e) => {
                    if (disposed) return;
                    state.sharedMap = null;
                    state.sharedMapStatus = "";
                    state.error = `Can't use ${file.name}: ${e?.message || e}`;
                })
                .finally(() => { if (!disposed && state.step === "map") renderStep(); });
            return;
        }
        if (t.classList.contains("dgn-title-3d-game")) {
            const file = t.files?.[0];
            t.value = "";
            if (!file) return;
            if (!/\.(wad|cpk)$/i.test(file.name)) {
                state.error = `${file.name} isn't a .wad or .cpk file. Pick dr1_data.wad, dr2_data.wad or data/win/partition_data_win.cpk from the game's folder.`;
            } else {
                state.gameArchive = file;
                state.error = "";
                sfx("click");
            }
            renderStep();
            return;
        }
        if (t.classList.contains("dgn-title-3d-models")) {
            const picked = [...(t.files || [])].filter((f) => /\.(zip|glb)$/i.test(f.name));
            t.value = "";
            const have = new Set(state.roomModelFiles.map((f) => `${f.name}|${f.size}`));
            for (const f of picked) if (!have.has(`${f.name}|${f.size}`)) state.roomModelFiles.push(f);
            sfx("click");
            renderStep();
            return;
        }
        if (t.classList.contains("dgn-title-3d-court")) {
            const file = t.files?.[0];
            t.value = "";
            if (!file) return;
            if (!/\.glb$/i.test(file.name)) {
                state.error = `"${file.name}" isn't a .glb model.`;
                errorEl.textContent = state.error;
                return;
            }
            state.courtroomFile = file;
            state.error = "";
            sfx("click");
            renderStep();
            return;
        }
        if (t.name === "dgn-court") {
            state.courtroomChoice = t.value === "custom" ? "custom" : "builtin";
            state.error = "";
            sfx("click");
            renderStep();
            return;
        }
        if (t.classList.contains("dgn-title-3d-diorama")) {
            state.openDiorama = t.checked;
            return;
        }
        if (t.classList.contains("dgn-title-floor-file")) {
            const idx = Number(t.closest(".dgn-title-floor")?.dataset.floor);
            const file = t.files?.[0];
            if (!file || !state.customMap.floors[idx]) return;
            if (!String(file.type || "").startsWith("image/")) {
                state.error = `"${file.name}" isn't a picture. Use a PNG, JPG or WebP file.`;
                errorEl.textContent = state.error;
                return;
            }
            const reader = new FileReader();
            reader.onload = (e) => {
                if (disposed) return;
                const floor = state.customMap.floors[idx];
                if (!floor) return;
                floor.image = String(e.target?.result || "");
                floor.fileName = file.name;
                state.error = "";
                sfx("click");
                if (state.step === "map") renderStep();
            };
            reader.onerror = () => {
                state.error = `Couldn't read "${file.name}". Try another picture.`;
                errorEl.textContent = state.error;
            };
            reader.readAsDataURL(file);
        } else if (t.classList.contains("dgn-title-room-icon-select")) {
            const row = t.closest(".dgn-title-room");
            const room = state.customMap.rooms[Number(row?.dataset.room)];
            if (!room) return;
            room.icon = t.value;
            const img = row.querySelector(".dgn-title-room-icon");
            if (img) img.src = assetUrl(`rooms/${room.icon}`);
        } else if (t.classList.contains("dgn-title-room-start-radio")) {
            const idx = Number(t.closest(".dgn-title-room")?.dataset.room);
            if (!Number.isInteger(idx)) return;
            state.customMap.startIdx = idx;
            bodyEl.querySelectorAll("[data-room-marker]").forEach((el) => {
                el.classList.toggle("is-start", Number(el.dataset.roomMarker) === idx);
            });
            sfx("click");
        }
    });

    const moveCardFocus = (ev) => {
        const cards = Array.from(bodyEl.querySelectorAll(".dgn-title-card-pick"));
        const idx = cards.indexOf(ev.target);
        if (idx < 0) return false;
        const top = cards[0].getBoundingClientRect().top;
        const cols = Math.max(1, cards.filter((c) => Math.abs(c.getBoundingClientRect().top - top) < 4).length);
        const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[ev.key];
        if (!delta) return false;
        const next = cards[Math.max(0, Math.min(cards.length - 1, idx + delta))];
        if (next !== ev.target) sfx("hover");
        next?.focus({ preventScroll: false });
        return true;
    };

    const start = async () => {
        let fresh = false;
        try {
            if (services.hasProgress?.()) {
                fresh = await confirm({
                    title: "NEW SAVE?",
                    message: "NEW SAVE starts this game in a save of its own when you press BEGIN. Your current progress stays in its save, and CONTINUE can load it again. KEEP CURRENT SAVE sets up chats and the roster in the save you have loaded now.",
                    confirmLabel: "NEW SAVE",
                    cancelLabel: "KEEP CURRENT SAVE",
                });
            }
        } catch { /* keep progress */ }
        if (disposed) return;
        state.fresh = !!fresh;
        ready = true;
        go("style");
    };

    renderStep();
    start();

    return {
        unmount() { disposed = true; },
        onBack: retreat,
        onKey(ev) {
            if (isTypingTarget(ev.target)) {
                if (ev.key === "Enter" && !ev.target.matches(".dgn-title-card-ultimate, .dgn-title-room-name, .dgn-title-floor-name, select")) {
                    advance();
                    return true;
                }
                return false;
            }
            if (ev.key.startsWith("Arrow")) {
                if (moveCardFocus(ev)) return true;
                const modes = Array.from(bodyEl.querySelectorAll(".dgn-title-mode"));
                const mi = modes.indexOf(ev.target);
                if (mi >= 0) {
                    const next = modes[(mi + 1) % modes.length];
                    sfx("hover");
                    next.focus({ preventScroll: true });
                    return true;
                }
            }
            if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
                advance();
                return true;
            }
            return false;
        },
    };
}
