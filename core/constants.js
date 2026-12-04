import { DEFAULT_EXAMINE_NARRATION_TEMPLATE } from "./case/examine.js";
import { DEFAULT_DAILY_NARRATION_TEMPLATE } from "./case/dailyExamine.js";
import { DEFAULT_RULES_PROMPT_TEMPLATE, DEFAULT_RULE_CHECK_TEMPLATE, DEFAULT_RULE_MARKER_TEMPLATE, DEFAULT_RULE_BREAK_GRAVE_TEMPLATE, DEFAULT_RULE_BREAK_LIGHT_TEMPLATE, DEFAULT_RULE_BREAK_WARNING_TEMPLATE } from "./rules/schoolRules.js";
import { DEFAULT_PENALTY_NOTE_TEMPLATE, DEFAULT_RELENT_NOTE_TEMPLATE } from "./case/casePrompts.js";
import { DEFAULT_EVENT_MARKER_TEMPLATE, DEFAULT_EVENT_PROPOSAL_TEMPLATE } from "./events/groupEvents.js";
import { DEFAULT_WORLD_TRUTH_TEMPLATE } from "./world/worldTruth.js";
import { DEFAULT_COMIC_PROMPT, DEFAULT_CONDENSE_PROMPT } from "../trial/closingArgument.js";
import { DEFAULT_HANGMAN_PROMPT } from "../vfx/hangmansGambitCore.js";
import { DEFAULT_LOGIC_DIVE_PROMPT } from "../vfx/logicDiveCore.js";
import { DEFAULT_PSYCHE_TAXI_PROMPT } from "../vfx/psycheTaxiCore.js";
import { DEFAULT_AI_MINIGAME_TEMPLATE, DEFAULT_AI_REBUTTAL_TEMPLATE } from "../trial/aiMinigames.js";
export const extensionName = "danganronpa-extension";

function normalizeWebExtensionPath(pathname = "") {
    const normalized = String(pathname || "").replace(/\\/g, "/");
    const match = normalized.match(/\/(scripts\/extensions(?:\/third-party)?\/[^/]+)/i);
    if (match?.[1]) return match[1].replace(/^\//, "");
    return "";
}

function resolveExtensionFolderPath() {
    const fallbackPaths = [
        `scripts/extensions/third-party/${extensionName}`,
        `scripts/extensions/${extensionName}`,
    ];

    try {
        const moduleUrl = typeof import.meta?.url === "string" ? import.meta.url : "";
        if (moduleUrl) {
            const parsed = new URL(moduleUrl, window.location?.href || undefined);
            const protocol = String(parsed.protocol || "").toLowerCase();
            const normalizedPath = decodeURIComponent(parsed.pathname || "").replace(/\\/g, "/");

            if (protocol === "http:" || protocol === "https:") {
                const scriptRoot = normalizedPath.replace(/\/[^/]*$/, "");
                const extensionRoot = scriptRoot.endsWith("/core") ? scriptRoot.slice(0, -5) : scriptRoot;
                const normalized = normalizeWebExtensionPath(extensionRoot);
                if (normalized) return normalized;
            }

            if (protocol === "file:") {
                const normalized = normalizeWebExtensionPath(normalizedPath);
                if (normalized) return normalized;
            }
        }
    } catch {
        // fall through to script src detection and fallback paths
    }

    try {
        const scriptTags = Array.from(document.querySelectorAll('script[src]'));
        for (const script of scriptTags) {
            const src = String(script.getAttribute('src') || "");
            if (!src.includes(extensionName)) continue;
            const parsedSrc = new URL(src, window.location?.href || undefined);
            const normalized = normalizeWebExtensionPath(parsedSrc.pathname || "");
            if (normalized) return normalized;
        }
    } catch {
        // fallback below
    }

    return fallbackPaths[0];
}

export const extensionFolderPath = resolveExtensionFolderPath();

export const defaultSettings = {
    monopadVolume: 50,
    monopadJingleEnabled: true,
    announcementVolume: 65,
    monokumaLanguage: "JP",
    trustCeremonies: true,
    // Trust ceremony look: "danganronpa" or "persona".
    trustCeremonyStyle: "danganronpa",
    truthBulletAnimations: true,
    monomonoBgmVolume: 40,
    mapPresencePinsEnabled: true,
    vnModeEnabled: false,
    // VN text box look: "current", or a recreation of one game's box.
    vnSkin: "current",
    // Investigation / Free Time / Nighttime banner look: "match" follows the
    // text box, or one of the vnSkin values.
    phaseBannerStyle: "match",
    // AI instructions also tell the AI each present character's trust level.
    markerTrustLevelsEnabled: true,
    // VN typewriter speed in percent (25–300); 100 is the original speed.
    vnTypingSpeed: 100,
    // Show the player's Prome user sprite in a window during conversations.
    playerInsetEnabled: false,
    // The EXPRESSIONS tab on the right edge (conversations and trials).
    expressionPickerEnabled: true,
    // Characters' sprites change with what they say. Off: only by hand.
    autoExpressionsEnabled: true,
    // Your sprite window tucked away behind its stripes.
    playerInsetCollapsed: false,
    // SillyTavern streaming checkboxes VN mode switched off, to switch back on.
    vnPausedStStreaming: [],
    // Half-Sprite Mode global adjustments (apply to every character): a size
    // multiplier on the cropped sprite and a vertical pixel offset.
    halfspriteScale: 1,
    halfspriteOffsetY: 0,
    // Per-chat Half-Sprite size/offset overrides, keyed by chat/group scope
    // (getInvestigationScopeKey). When the adjust panel's "SAVE FOR THIS CHAT"
    // toggle is on, the chat's entry here wins over the global values above.
    // { "<scopeKey>": { scale: <number>, offsetY: <number> } }
    halfspriteChatOverrides: {},
    crtEffects: true,
    crtIntensity: 35,
    // Class Trial courtroom vertical offset (px). Shifts the podiums, gymnasium
    // horses and character sprites together as one. Positive = raised (up),
    // negative = lowered. Applied to #dangan-group-chat-stage via --dgn-podium-offset-y.
    trialPodiumOffsetY: 0,
    bootAnimations: true,
    settingsSubtab: "audio",
    titleScreenEnabled: true,
    // A toast on the title screen when a new version of the extension is out.
    updateCheckEnabled: true,
    setupPulseEnabled: true,
    returningNoticeDismissed: false,
    phaseHudEnabled: true,
    exploreHideComposer: true,
    exploreActionMenu: true,
    moveToOnMinimap: true,
    autoHideStTopBar: true,
    // SillyTavern's bar: "sg" (the capsule) or "classic".
    stTopBarStyle: "sg",
    // Where the capsule sits: "top" or "left".
    stTopBarPosition: "top",
    // Keybinds by action (core/input/keybinds.js); missing ones use defaults.
    keybinds: {},
    dynamicThemes: true,
    hideTruthBulletImages: false,
    hideGiftImages: false,
    spriteClickGiftsEnabled: false,
    giftNoteToAi: true,
    hostEntranceSfx: true,
    hostEntranceBounce: true,
    // Catchphrase on the Rise & Shine entrance (host/hostSplash.js).
    hostSplashText: "Rise and Shine, Ursine—!",
    // What the hosts shout as the splash appears: "default", "custom" (the
    // file in hostSplashVoiceData, a data URL) or "mute".
    hostSplashVoiceMode: "default",
    hostSplashVoiceData: "",
    hudColorSongMode: "phase",
    hudColorChapterMode: "phase",
    hudColorMapMode: "phase",
    hudColorSong: "#f59a1b",
    hudColorChapter: "#f59a1b",
    hudColorMap: "#f59a1b",
    singleChatOverworldEnabled: false,
    // 3D overworld rooms (overworld/room3d/); models are assigned per pin.
    room3dEnabled: false,
    singleChatGroupId: "",
    roomContextPromptEnabled: false,
    roomContextPromptTemplate: "",
    minigameTutorialsEnabled: true,
    featureCoachesEnabled: true,
    onboardingCoachesSeen: {},
    whiteNoiseLineSource: "main",
    nsdLineSource: "main",
    mpdLineSource: "main",
    nsdRules: "explain",             // "explain" | "canon": per game, Danganronpa-like rules
    mpdRules: "explain",
    rsRules: "explain",
    wrongShotReplyLines: "generic",  // "generic" | "ai"
    wrongShotSelfLines: "generic",
    loopAsideLines: "generic",
    silenceReplyLines: "generic",
    silenceSelfLines: "generic",
    playerThinkingSprite: "thinking",
    // The player's sprite on the Counter banner: a sprite label in their
    // user sprite pack ("none": no portrait).
    playerCounterSprite: "counter",
    debateCameraMoves: true,        // debates: play the user's moves tagged "Debate statement/phrase" (no built-ins; classic camera otherwise)
    talkCameraMoves: true,          // talk phase: V3-style framings (trial/cameraMoves.js)
    talkCameraRefresh: "long",      // new framing: "speaker" changes only, "long" also once in a long speech, "line" every line
    lineSpawns: [],                 // user line spawn variations (trial/lineSpawns.js, line spawn editor)
    lineSpawnBuiltinWeight: { nsd: 1, mpd: 1, rs: 1 },   // how often the game's own spawns play next to yours (0 = only yours)
    builtinCameraMoves: true,       // include the built-in shots alongside user camera moves
    cameraMoves: [],                // user camera moves (camera move editor)
    hangmansGambitLineSource: "main",
    questionTimeLineSource: "main",
    questionTruthLineSource: "main",
    argumentArmamentLineSource: "main",
    scrumDebateLineSource: "main",
    mindMineLineSource: "main",
    logicDiveLineSource: "main",
    psycheTaxiLineSource: "main",
    closingArgumentLineSource: "main",
    generationProfileId: "",
    whiteNoiseProfileId: "",
    nsdProfileId: "",
    mpdProfileId: "",
    hangmansGambitProfileId: "",
    questionTimeProfileId: "",
    questionTruthProfileId: "",
    argumentArmamentProfileId: "",
    scrumDebateProfileId: "",
    mindMineProfileId: "",
    logicDiveProfileId: "",
    psycheTaxiProfileId: "",
    closingArgumentProfileId: "",
    whiteNoisePromptTemplate: "",
    nsdPromptTemplate: "",
    mpdPromptTemplate: "",
    rsPromptTemplate: "",
    closingArgumentPromptTemplate: "",
    hangmanPromptTemplate: "",
    closingCondensePromptTemplate: "",
    // Closing Argument: panel art ("composed" from sprites and backgrounds,
    // or "imagegen" through SillyTavern's Image Generation), the style
    // prefix for generated panels, and the explanation defaults (who writes
    // it, how it reaches the chat, whether to ask each time, how many
    // replies the hidden note lasts).
    closingArgumentArt: "composed",
    closingArgumentImageStyle: "black-and-white manga panel, Danganronpa V3 style, dramatic inking, screentone shading",
    // How the comic is explained: "self-note" (you narrate; a short note
    // follows), "self-message" (you narrate; sent as your message), "ai".
    closingExplainMode: "self-note",
    closingExplainAsk: true,
    closingNoteReplies: 3,
    // AI-started minigames (trial/aiMinigames.js): off by default; at least
    // this many AI replies between two; the player's thought before one
    // ("generic" built-in lines or "ai"-written).
    aiMinigamesEnabled: false,
    aiMinigameCooldown: 4,
    aiMinigameThoughtLines: "generic",
    // The pull-in to the player after a debate, a showdown or the Closing Argument is won.
    pullInShot: true,
    talentImagesForAnalysis: false,
    monopadButtonEnabled: true,
    welcomeSeen: false,
    monokumaLessonRewardClaimed: false,
    debugAccessGranted: false,
    debugControlsHidden: false,
    generationProvider: "main",
    openrouterModel: "google/gemini-2.5-flash",
    openrouterRememberApiKey: false,
    openrouterApiKey: "",
    questionTimeUseRecentContext: false,
    questionTimeUseDebateHistory: false,
    questionTruthUseRecentContext: false,
    questionTruthUseDebateHistory: false,
    hangmansGambitUseRecentContext: false,
    hangmansGambitUseDebateHistory: false,
    mindMineUseRecentContext: false,
    mindMineUseDebateHistory: false,
    logicDiveUseRecentContext: false,
    logicDiveUseDebateHistory: false,
    psycheTaxiUseRecentContext: false,
    psycheTaxiUseDebateHistory: false,
    argumentArmamentUseRecentContext: false,
    argumentArmamentUseDebateHistory: false,
    shopTracks: [],
    monokumaTracks: [],
    // Played over the Rise & Shine entrance (the Monokubs' splash).
    monokubsTracks: [],
    // Host / mascot cards for this save (empty = Auto: the card named Monokuma).
    hostCards: [],
    // Hosts in this save that enter with the Rise & Shine splash instead of popping up.
    hostSplashCards: [],
    titleTracks: [],
    daytimeTracks: [],
    nighttimeTracks: [],
    investigationTracks: [],
    // Optional mood playlists for Dynamic Songs (expression majority vote).
    dynamicSongsEnabled: false,
    moodScanToastEnabled: false,
    happyTracks: [],
    sadTracks: [],
    dramaticTracks: [],
    tenseTracks: [],
    angryTracks: [],
    romanticTracks: [],
    trialGeneralTracks: [],
    trialPreparationTracks: [],
    trialDebatesTracks: [],
    trialPanicTracks: [],
    trialScrumTracks: [],
    trialHangmanTracks: [],
    trialRebuttalTracks: [],
    trialMindMineTracks: [],
    trialLogicDiveTracks: [],
    trialPsycheTaxiTracks: [],
    trialClosingTracks: [],
    trialInterjectionTracks: [],
    trialSuspectChoiceTracks: [],
    trialIntroTracks: [],
    trialBreachTracks: [],
    aaPhase1Tracks: [],
    aaPhase2Tracks: [],
    aaPhase3Tracks: [],
    // legacy keys kept for backward compat
    trialAaTracks: [],
    trialReenactmentTracks: [],
    trialClosingTracks: [],
    trialVotingTracks: [],
    bdaCinematics: [],
    chapterIndex: 0,
    chapterJournal: {},
    // Legacy per-open-group journal map. Migrated into chapterJournal on load;
    // FETCH now uses markedJournalChats instead of the open thread's scope.
    chapterJournalByScope: {},
    // Chats included in Chapters FETCH. Identity: group:${groupId}:${chatId}
    // or char:${avatar}:${fileId}. New chats started while the extension is
    // loaded are auto-marked; older chats are toggled from the Chapters picker.
    markedJournalChats: [],
    // New chats with card greetings/scenario: "ask" shows KEEP/CLEAN, or
    // always keep / always clean without prompting. CLEAN is per-chat only.
    cardHygieneDefault: "ask",
    rewardDifficulty: "normal",
    timeTracker: {
        day: 1,
        phase: "day",
        dayActionUsed: false,
    },
    // Whether Investigation Mode is currently active — persisted so it survives
    // page refreshes (cleared when time advances to the next phase/day).
    investigationUnderway: false,
    // How an investigation ends (core/phase/investigationClock.js): "manual"
    // (END INVESTIGATION), "timed" (a countdown of investigationMinutes that
    // pauses while the game is busy) or "bullets" (once every clue the case
    // plan hid is found). The first investigation asks once.
    investigationMode: "manual",
    investigationMinutes: 20,
    investigationModeChosen: false,
    // How many clues ("key evidence") Monokuma's murder plan hides, 3 to 30.
    caseClueCount: 8,
    // The running investigation's countdown ({ mode, totalMs, remainingMs }).
    investigationClock: null,
    // 3D: inside the trial elevator's room ({ pinId }), with no way back out
    // until the ride down to the Class Trial.
    trialElevator: null,
    // The hidden plan for this chapter's murder (core/case/caseFile.js), made
    // when Monokuma announces a motive. Never shown unless the player asks.
    caseFile: null,
    // Day N of a chapter Monokuma announces the motive on by himself; 0 is off.
    motiveAutoDay: 0,
    // How often a murder plan is a twist (core/case/caseFile.js CASE_SHAPES):
    // "off", "sometimes" or "often".
    caseTwists: "sometimes",
    // What kind of motives Monokuma hands out: "announcement" only, or
    // "mixed" (announcements, personal items and conditions).
    motiveKinds: "mixed",
    // Which game's version of a trial minigame plays: "follow" (the text box
    // style), "dr1", "dr2" or "v3". See core/minigameStyle.js.
    trialMinigameStyle: "follow",
    // The last case's shape, so the same twist doesn't come twice in a row.
    caseHistory: null,
    // The body discovery announcement waits until three people besides the
    // killer have seen the body, as in the games.
    bodyDiscoveryWitnesses: true,
    // During an investigation the phase readout shows how many of the case's
    // planned clues were found ("EVIDENCE 2/6").
    showKeyEvidenceFound: false,
    // A grave regulation's punishment (death) asks first.
    confirmGravePunishments: true,
    // A hidden check catches violations the AI didn't mark (only replies
    // that look like one: violence near Monokuma or a camera).
    catchUnmarkedRuleBreaks: true,
    // The player was punished by death (game over pending or shown), and
    // the players who fell before the current one.
    playerDeath: null,
    fallenPlayers: [],
    // A violation's one-time note still waiting for the next reply.
    ruleBreakNote: null,
    // The mysteries running through the whole game (core/world/worldTruth.js):
    // the mastermind and the secrets of the world, per save, and whether the
    // player chose to see them.
    worldMysteries: true,
    worldTruth: null,
    worldTruthRevealed: false,
    // Flashback Lights hand out lost memories at a chapter's start; off, those
    // secrets are found by exploring instead.
    flashbackLights: true,
    // The chapter the final trial can start from.
    finalChapter: 6,
    // This chapter's daily examine spots, coins and hidden Monokumas
    // (core/case/dailyExamine.js).
    dailyExamine: null,
    // Group events in daily life (core/events/groupEvents.js), per save.
    groupEvents: [],
    // Rooms still to see on floors a chapter change opened
    // (core/explore/floorExplore.js).
    floorExplore: null,
    // A hidden call some mornings has a classmate propose an event: "off" or
    // "sometimes".
    classmatesPlanEvents: "off",
    // The School Regulations (core/rules/schoolRules.js); null means the
    // defaults, which a save gets the first time they're read.
    schoolRules: null,
    // Tell the AI the School Regulations (outside Class Trials).
    shareSchoolRules: true,
    // Where each character usually is (overworld/routines.js):
    // { [name]: { day: [roomId], night: [roomId] } }.
    characterRoutines: {},
    // Toasts for each Case File event (beats, the killer's note, the murder,
    // the body being found), for checking the case plays out.
    caseDebugToasts: false,
    // Trial minigames with a right answer (not the debates) and the vote use
    // the hidden Case File.
    trialUseCaseTruth: true,
    // When an investigation partner reacts to what you examine: "clues",
    // "always" or "off".
    examinePartnerReactions: "clues",
    // How a partner's reaction shows: "message" (a chat message) or "aside"
    // (only in the VN box, never added to the chat).
    examinePartnerReactionStyle: "message",
    // Looking at a spot again shows what was written the first time, unless
    // there's something new to find there (evidence, coins, a Monokuma).
    examineReuseNarration: true,
    // Daily life: some rooms hide a gift that fits them (food in the kitchen).
    examineFindItems: true,
};

export const DEFAULT_TRIAL_PROMPT_TEMPLATES = {
    closingArgument: DEFAULT_COMIC_PROMPT,
    closingCondense: DEFAULT_CONDENSE_PROMPT,
    hangman: DEFAULT_HANGMAN_PROMPT,
    logicDive: DEFAULT_LOGIC_DIVE_PROMPT,
    psycheTaxi: DEFAULT_PSYCHE_TAXI_PROMPT,
    nsd: `You are {{speakerName}}.

Write the next spoken line for a Danganronpa-style Non-stop Debate.

Rules:
- Stay fully in character.
- Output ONLY spoken dialogue in double quotes.
- No narration, no actions, no inner thoughts.
- 1-2 sentences.
- Use facts and implications from the context.
- Your line should respond naturally to what others have said so far.
- Inside the quotes, you MUST mark EXACTLY ONE weak point (a contradiction or key claim) using [[WEAK POINT]] format.
- Example: "The [[locked door]] proves that the killer must still be inside this very room!"
- The weak point should be short: 1-3 words.
- No other markup and no speaker labels.

MARKER: {{debateMarker}}

CHARACTER DATA:
{{sourceText}}

DEBATE SO FAR (most recent lines):
{{debateSoFarText}}

RECENT CONTEXT:
{{contextLines}}

SECTION: {{sectionNumber}} / {{sectionsCount}}`,
    whiteNoise: `You are generating background crowd noise for a Danganronpa-style class trial.
The following statement was just made:
"{{statement}}"

Write exactly 4 short, raw reactions from {{nameList}} watching the debate.
Rules:
- Each reaction is 2-7 words. No names, no punctuation beyond ! ? ... or -
- Make them varied: shocked, dismissive, panicked, muttering, angry, etc.
- Output EXACTLY 4 lines, one reaction per line. Nothing else.`,
    mpd: `You are scripting a Danganronpa-style Mass Panic Debate. Three students shout over each other simultaneously - one of them lets slip the weak point that drives the debate.

SCENARIO {{scenarioNumber}} / {{scenarioCount}}

SPEAKERS (left -> right column order):
{{speakerList}}

Rules:
- Output EXACTLY 3 lines, one per column in order, no labels, no numbering, no blank lines.
- Each line is a single spoken sentence (6-18 words), in double quotes.
- Stay in character for each speaker. Lines should feel like they're being shouted simultaneously - overlapping accusations, panic, deflection.
- Column {{weakColumnNumber}}'s line is the WEAK POINT. Wrap its FULL sentence (inside the quotes) in [[double brackets]]. Example: "[[The locked door proves the killer is still in this room!]]"
- The other two lines must NOT contain [[...]] markers.
- No narration, no actions, no inner thoughts, no speaker labels.

DEBATE SO FAR (most recent lines):
{{debateSoFarText}}

RECENT CHAT CONTEXT:
{{contextLines}}`,
    rs: `You are scripting a Danganronpa V3-style Rebuttal Showdown. {{opponentName}} refuses to accept {{playerName}}'s argument and challenges them one-on-one, sword against sword.

OPPONENT: {{opponentName}}
PLAYER: {{playerName}}
EVIDENCE THE PLAYER HOLDS (Truth Blades): {{evidenceList}}

Write two rounds of {{opponentName}}'s spoken lines, fully in character:
- "phase1": 4-6 short lines attacking {{playerName}}'s latest argument - mocking, aggressive, rapid-fire.
- "phase2": 3-5 lines of {{opponentName}}'s comeback after {{playerName}} pushes back, more desperate and pointed.
- Every line is one spoken sentence of 4-14 words. No narration, actions, labels or quotes.
- Exactly ONE phase2 line - the last - contains the WEAK POINT: a specific, checkable claim that one of the evidence above contradicts. Wrap only that claim in [[double brackets]].
- No other line contains [[ or ]].

Reply with ONLY this JSON:
{"phase1": ["...", "..."], "phase2": ["...", "... [[weak point]] ..."]}

RECENT TRIAL CONTEXT:
{{contextLines}}`,
};

export const DEFAULT_GAMEPLAY_PROMPT_TEMPLATES = {
    roomContext: `Location: {{room}}
Present: {{characters}}`,
    markerTruth: `[EVIDENCE MARKERS]
An investigation is underway. When a concrete, verifiable discovery is made, record it as a Truth Bullet on its own line:
V3C| TB: Short Title || One-sentence description
- Only record facts that are new and could matter at the Class Trial.
- Keep titles short, neutral and factual.
- If nothing new is found, write no marker.`,
    markerSocial: `[TRUST MARKERS]
When the player's interaction with a character meaningfully deepens trust, understanding or connection, add this on its own line at the very end of the reply:
V3C| SOCIAL: Character Full Name
When it seriously damages trust (betrayal, hostility, real harm; not playful teasing), add this instead:
V3C| SOCIAL_DOWN: Character Full Name
If something drastic badly damages trust (a serious betrayal or cruelty), use this instead, with how many ranks they lose (2 to 5):
V3C| SOCIAL_DROP: Character Full Name | 3
If it destroys their trust in the player outright, turning it into distrust, use this instead, with how deep their distrust now runs (1 to 10):
V3C| SOCIAL_BREAK: Character Full Name | 4
- Use the character's full name as it's displayed.
- At most one trust marker per character per reply. Use them sparingly; not every friendly moment counts, and SOCIAL_DROP and SOCIAL_BREAK are rare: most bad moments are a plain SOCIAL_DOWN.`,
    markerTrustLevels: `[TRUST LEVELS]
How each character here currently feels about the player. Let it color how they act toward them; never mention ranks or numbers.
{{trust_levels}}`,
    markerInvestigation: `[INVESTIGATION MARKER]
If a body is discovered and the story moves into the investigation, put this on its own line at the start of that reply:
V3C| INVESTIGATION_START
Don't use it at any other time.`,
    // What the player notices when examining something (core/case/examine.js
    // fills the placeholders; {{findings}} says whether there's evidence).
    examineNarration: DEFAULT_EXAMINE_NARRATION_TEMPLATE,
    // What the player notices when examining something in daily life.
    examineDailyNarration: DEFAULT_DAILY_NARRATION_TEMPLATE,
    // The School Regulations ({{rules}} is the numbered list).
    schoolRules: DEFAULT_RULES_PROMPT_TEMPLATE,
    // The one-time note after someone breaks a regulation
    // (core/rules/schoolRules.js): light, grave (punished by death), and the
    // final warning (the player, or a punishment turned down).
    // How the AI marks adding or breaking a regulation (sent with the story
    // markers), and the hidden check for violations it didn't mark.
    markerRules: DEFAULT_RULE_MARKER_TEMPLATE,
    aiMinigames: DEFAULT_AI_MINIGAME_TEMPLATE,
    aiRebuttal: DEFAULT_AI_REBUTTAL_TEMPLATE,
    ruleBreakCheck: DEFAULT_RULE_CHECK_TEMPLATE,
    ruleBreakLight: DEFAULT_RULE_BREAK_LIGHT_TEMPLATE,
    ruleBreakGrave: DEFAULT_RULE_BREAK_GRAVE_TEMPLATE,
    ruleBreakWarning: DEFAULT_RULE_BREAK_WARNING_TEMPLATE,
    // What everyone is told once when a motive's deadline passes with no
    // murder (core/case/casePrompts.js): the penalty, or Monokuma relenting.
    motivePenalty: DEFAULT_PENALTY_NOTE_TEMPLATE,
    motiveRelent: DEFAULT_RELENT_NOTE_TEMPLATE,
    // How classmates propose a group event in a reply, and the morning call
    // that sometimes has one propose an event (core/events/groupEvents.js).
    markerEvents: DEFAULT_EVENT_MARKER_TEMPLATE,
    eventProposal: DEFAULT_EVENT_PROPOSAL_TEMPLATE,
    // The hidden call that writes the truth of the world
    // (core/world/worldTruth.js); the JSON format is added if it's left out.
    worldTruthDraft: DEFAULT_WORLD_TRUTH_TEMPLATE,
    markerAnnouncements: `[ANNOUNCEMENT MARKERS]
When Monokuma makes an announcement in the story, add the matching marker on its own line:
V3C| DAY_ANNOUN for the morning announcement
V3C| NIGHT_ANNOUN for the nighttime announcement
V3C| BDA for a body discovery announcement`,
};

export function getDefaultPromptTemplate(templateKey) {
    return DEFAULT_TRIAL_PROMPT_TEMPLATES[templateKey]
        || DEFAULT_GAMEPLAY_PROMPT_TEMPLATES[templateKey]
        || "";
}

export const REWARD_DIFFICULTY_LABELS = {
    easy: "EASY",
    normal: "NORMAL",
    hard: "HARD",
};

export const REWARD_PROFILES = {
    easy: {
        // Phase N results screen: difficulty multipliers and the score → Monocoin rate.
        trialResult: { logic: { name: 'Easy', mult: 1.0 }, action: { name: 'Easy', mult: 1.0 }, coinDivisor: 200 },
        monocoins: {
            vPoint: 30,
            truthBullet: 5,
            socialRankUp: 8,
            trustMaxed: 30,
            tutorialCompletion: 40,
        },
        xp: {
            vPoint: 12,
            truthBullet: 7,
            socialRankUp: 8,
            trustMaxed: 16,
            giftGiven: 4,
            walkStep: 1,
            questionTime: 5,
            questionTruth: 7,
            hangmansGambit: 10,
            argumentArmament: 12,
            nonStopDebate: 10,
            massPanicDebate: 12,
            closingArgument: 20,
        },
    },
    normal: {
        // Phase N results screen: difficulty multipliers and the score → Monocoin rate.
        trialResult: { logic: { name: 'Normal', mult: 1.2 }, action: { name: 'Normal', mult: 1.2 }, coinDivisor: 200 },
        monocoins: {
            vPoint: 20,
            truthBullet: 3,
            socialRankUp: 5,
            trustMaxed: 18,
            tutorialCompletion: 24,
        },
        xp: {
            vPoint: 10,
            truthBullet: 5,
            socialRankUp: 6,
            trustMaxed: 12,
            giftGiven: 3,
            walkStep: 1,
            questionTime: 8,
            questionTruth: 10,
            hangmansGambit: 15,
            argumentArmament: 18,
            nonStopDebate: 15,
            massPanicDebate: 18,
            closingArgument: 25,
        },
    },
    hard: {
        // Phase N results screen: difficulty multipliers and the score → Monocoin rate.
        trialResult: { logic: { name: 'Hard', mult: 1.5 }, action: { name: 'Hard', mult: 1.5 }, coinDivisor: 200 },
        monocoins: {
            vPoint: 12,
            truthBullet: 2,
            socialRankUp: 3,
            trustMaxed: 12,
            tutorialCompletion: 14,
        },
        xp: {
            vPoint: 8,
            truthBullet: 3,
            socialRankUp: 4,
            trustMaxed: 8,
            giftGiven: 2,
            walkStep: 1,
            questionTime: 12,
            questionTruth: 15,
            hangmansGambit: 20,
            argumentArmament: 25,
            nonStopDebate: 22,
            massPanicDebate: 25,
            closingArgument: 32,
        },
    },
};

export const MONOCOIN_REWARDS = {
    ...REWARD_PROFILES.normal.monocoins,
};

export const XP_REWARDS = {
    ...REWARD_PROFILES.normal.xp,
};

export const SOCIAL_REGEX = /V3C\|\s*SOCIAL:\s*([^\n\r]+)/g;
export const SOCIAL_UP_REGEX = /V3C\|\s*SOCIAL_UP:\s*([^\n\r]+)/g;
export const SOCIAL_DOWN_REGEX = /V3C\|\s*SOCIAL_DOWN:\s*([^\n\r]+)/g;
// Several ranks at once: "V3C| SOCIAL_DROP: Name | 3" (2–5 ranks).
export const SOCIAL_DROP_REGEX = /V3C\|\s*SOCIAL_DROP:\s*([^\n\r]+)/g;
// Trust shattered into Distrust N: "V3C| SOCIAL_BREAK: Name | 4" (1–10).
export const SOCIAL_BREAK_REGEX = /V3C\|\s*SOCIAL_BREAK:\s*([^\n\r]+)/g;

// "Name | 3" (or "Name, 3" / "Name 3") → { name, amount }; amount is null
// when the marker gives no number.
export function parseSocialMarkerTarget(text) {
    const raw = String(text || "").trim();
    const m = raw.match(/^(.*?)(?:\s*[|｜,:]\s*|\s+)(\d{1,2})\s*[|｜]?\s*$/);
    const name = (m ? m[1] : raw).replace(/[|｜,:\s]+$/, "").trim();
    return { name, amount: m ? Number(m[2]) : null };
}
export const INVESTIGATION_START_REGEX = /V3C\s*[|｜]\s*INVESTIGATION(?:\s*[_\-]?\s*)START\b/gi;
export const TRIAL_START_REGEX = /V3C\s*[|｜]\s*TRIAL(?:\s*[_\-]?\s*)START\b/gi;
export const TRIAL_CONTEXT_REGEX = /V3C\|\s*TRIAL_CONTEXT:\s*([^|\n\r]+?)(?:\|\|\s*([^|\n\r]+?))?(?:\|\|\s*([^\n\r]+))?$/gm;
