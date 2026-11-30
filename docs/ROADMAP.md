# Roadmap: closing the gap with DR1, DR2 and V3

## Context
The user approved a roadmap (A–L) to close the gap with DR1, DR2 and V3. The phases marked
done below are built and pushed to `title-screen`, one commit per phase. This file keeps the full detail of each phase, so it
survives a `/clear`.

Phases M–U were added later from a gap analysis against the games' wiki pages (see below).
They are **proposed**: confirm a phase with the user before building it.

## Status
| Phase | What | Status |
|---|---|---|
| A | Case twists | ✅ Done |
| B | The three-witness rule | ✅ Done |
| C | Examine during daily life | ✅ Done |
| D | Motives as objects and conditions, foiled murders | ✅ Done |
| E | Rooms that close at night | ✅ Done |
| F | Group events in daily life | ✅ Done |
| G | Mysteries through the whole game (Flashback Lights optional) | ✅ Done |
| H | Exploring a newly unlocked floor | ✅ Done |
| I | Intermissions: Monokuma Theater, mastermind cutaways | ⬜ To do |
| J | Rules with real punishment | ✅ Done |
| K | A scripted prologue | ⬜ To do |
| L | Evidence readout | ✅ Done |
| M | Closing Argument (V3) | ✅ Done |
| N | Trial results: score, rank, Monocoins | ✅ Done |
| O | Nonstop Debate rule gaps (silencer time, V-Points in Mass Panic) | ✅ Done (Back Routes dropped) |
| P | Logic Dive (DR2) | ✅ Done |
| Q | Psyche Taxi (V3) | ✅ Done |
| R | Rhythm duels: Bullet Time Battle (DR1) and Panic Talk Action (DR2) | ❌ Dropped |
| S | Hangman's Gambit, DR1 and DR2 versions | ✅ Done (DR2 Rebuttal Showdown dropped) |
| T | Report Card and Hope Fragments (Free Time → skills) | ❌ Dropped |
| U | Optional: Pets (DR2), Monopad themes (V3) | ❌ Dropped |

Suggested order for what's left: I, K. Each phase is independent. R, T and U were dropped by the user.

### Decisions from the user
- Planned murders can be foiled. If the deadline passes, the motive's penalty happens.
- The truth of the world is drafted by the AI and editable behind a spoiler gate.
- **Light rules:** Monokuma scolds and threatens.
- **Grave rules:** a Mukuro-style execution in the roleplay: a pink blood splash, the
  character marked dead. `/punishmenttime` doesn't play.
- Side modes (casino, Island Mode) are out of scope.
- **No plot armor:** the player can be punished by death for a grave rule too (after the
  confirm). Then GAME OVER: UNDO rewinds to before the violation, CONTINUE goes on as another
  persona or a classmate. (This replaces Phase J's "the game never kills the player".)
- Flashback Lights (Phase G) are optional: a setting, so the world's secrets can come only
  from exploration and Monokuma.

### Gap analysis (M–U)
Phases M–U come from comparing the extension with the three games' Danganronpa Wiki pages
(the Class Trial pages for DR1, DR2 and V3, plus Daily Life, Free Time Events, Monocoins,
MonoMono Machine, Pets, Hidden Monokumas, Monokuma Theater, Executions, Truth Bullets and
Monopad Themes).
- **Already covered:**
  - **Trial structure:** investigation, body discovery, the Monokuma File, Truth Bullets,
    voting, executions, the final HOPE/DESPAIR choice.
  - **Nonstop Debate:** weak points, Agree, absorbed bullets, White Noise plus silencer,
    Concentration, Lie Bullets and Perjury, V-Points, Mass Panic Debate.
  - **V3 minigames:** Rebuttal Showdown (V3's aimed blade), Hangman's Gambit 3.0 (orbs and
    spotlight), Argument Armament, Debate Scrum, Mind Mine.
  - **Daily life:** Free Time banners, social links, presents, the MonoMono Machine,
    Monocoins, skills, Hidden Monokumas, motives, school rules, day/night announcements.
- **Left out on purpose:** the Casino, the bonus modes (School Mode, Island Mode, Love Across
  the Universe), Death Road of Despair, the Ultimate Talent Development Plan and Hotel
  Kumasutra. Side modes are out of scope (see the decisions above).

### Minigame "game" picker (built in S; for P, Q, R)
- `core/minigameStyle.js` (+ test): `resolveMinigameStyle(style, vnSkin, supported)`.
- A **Trial minigame style** select in Settings → **TRIALS** → Minigames (setting
  `trialMinigameStyle`): *Follow text box style* (the default; `vnSkin` `thh` → DR1,
  `sdr2` → DR2, `v3`/`current` → V3), or a fixed DR1 / DR2 / V3. A minigame without the
  chosen version falls back to the first one it has (pass its list as `supported`).
- The slash command for each minigame also takes `style=dr1|dr2|v3`.

### Reading the Danganronpa Wiki from a cloud session
- `danganronpa.fandom.com` is on the environment's allowed hosts.
- Normal page fetches are refused (the web-fetch tool can't resolve the host, and Fandom
  sends a 403 to plain scripted page requests). The MediaWiki API works with `curl`:
  `curl "https://danganronpa.fandom.com/api.php?action=parse&page=Class_Trials/Danganronpa_V3&prop=wikitext&format=json&formatversion=2"`.
  Python's `urllib` gets a 403, so fetch with `curl` and parse the saved JSON.

### Standing rules
- Nothing immersion-breaking goes into the chat.
- The UI never overlaps existing buttons.
- Every prompt can be edited in EDIT AI INSTRUCTIONS.
- There are debug commands for everything.
- Old saves keep working.
- One commit per phase, pushed to `title-screen`.
- Tests are plain `node *.test.mjs`.

### What A–C added (to build on)
- **`core/case/caseFile.js`:**
  - shapes: `CASE_SHAPES`, `caseBlackened`, `caseSecretHolders`, `secretRolesOf`,
    `getSecondVictim`, `getCaseBody(cf, index)`;
  - witnesses: `noteBodySeen`, `isAnnounceable`, `buildBodyAnnouncementBullet`.
- **`core/case/dailyExamine.js`:** daily spots, coins and hidden Monokumas, with the
  story key `dailyExamine`.
- **index.js:**
  - case flow: `bodySeen`, `maybeAnnounceBody`, `noteBodyWitnesses`;
  - examine: `loadDailySpots`, `examineLookDaily`, `canExamineHere`;
  - `/case shape|witnesses`, `/examine coins`.

---

## Phase D: Motives as objects, conditions and foiled murders (#3) — ✅ done
Built as planned, with these differences: the motive stays inside `caseFile.motive`; the
player's motive item isn't stored in the inventory but shown in Key Items through
`getExtraKeyItems` while the case is open; the planner's motive kind comes from
Settings > Gameplay > Motive kinds; `/case kind <kind>` replans with a new motive. Helpers:
`nextMurderSlot`, `shouldFoil`, `foilAttempt`, `isDeadlinePassed`, `avertCase`,
`getMotiveItem`, `isAfflicted`, `isCaseOver` (`core/case/caseFile.js`); index.js
`foilCaseAttempt`, `handleMotiveDeadline`, `deliverMotiveItem`.

**Motive kind**:
- `motive.kind` is `announcement | object | condition`. `motive.penalty` is what Monokuma
  does if the deadline passes with no murder.
- Both are generated with the plan and editable in EDIT MOTIVE (`truth/motiveEditor.js`,
  still spoiler-free).

**object** (DVDs, secrets envelopes, V3 motive videos):
- Each living student gets a personal item with hidden contents
  (`motive.items: { name: { title, contents } }`).
- The player's goes into Key Items (`inventory.keyItems`, `items/itemsPanel.js`), with
  its contents readable.
- Each character's item is only in their own prompt note.
- The planner may make an item evidence ("Leon's DVD was in the trash"). A key item
  can become a Truth Bullet once the body is found.

**condition** (Despair Disease, hunger):
- `motive.afflicted: [names]` with an effect.
- Each afflicted speaker gets an `[AFFLICTED]` note; everyone else gets a general note.
- It lifts when the case closes.

**Foiling:**
- At the murder slot (`maybeCommitMurder`), if the killer or the victim is one of the
  player's followers, or in the player's room, the attempt is foiled:
  - `attempts += 1`;
  - the murder moves to the next slot, as long as that's on or before the deadline;
  - the killer's note says the attempt failed;
  - a debug toast.
- **Deadline passes with no murder:**
  - Monokuma's penalty announcement (a monitor announcement with `motive.penalty`);
  - a one-time `[MONOKUMA'S PENALTY]` note;
  - the case closes as `averted` (a new status), so a new motive can come.
- **The V3 time limit** ("everyone dies if nobody kills"): the player is asked to confirm
  whether to play it out or have Monokuma relent with a new motive. There are no mass
  deaths without consent.

**Debug:** `/case foil`, `/case deadline`.

## Phase E: Rooms that close at night (#6) — ✅ done
Built with these differences: the night lock is separate from `isPinLocked` (that stays the
chapter lock, so the case planner still lists the rooms): `isPinClosedNow`,
`listNightClosedPins`, `getFloorHubFor` on the map controller, and
`getConnectionsForLocationId(id, { includeClosed })` flags closed connections with `closed`.
`isClosedAtNight(pin)` (`map/defaultPins.js`) applies the Hope's Peak defaults by pin id.
Only the player needs moving out at the night announcement (`leaveRoomClosedAtNight`); the
night shuffle already skips closed rooms. `moveCharactersTo(names, roomId)` was added to the
overworld for Phase F.

- Pins get `closedAtNight`:
  - a CLOSED AT NIGHT toggle in the pin editor (`map/mapPanel.js`);
  - Hope's Peak defaults: the dining hall/cafeteria and kitchen.
- `isConnectionLocked`/`isPinLocked` lock them while it's night. Move To and the minimap
  say "Closed at night".
- Night spawns and routines skip them (`listSpawnableRoomIds`, `applyRoutines`).
- Someone still inside at the night announcement is moved out to the floor hub, with a
  VN aside.
- The case planner gets "Rooms locked at night: …" for alibis. The rules prompt names them.
- **Debug:** `/rooms closed`.

## Phase F: Group events in daily life (#7) — ✅ done
Built with these differences: `core/events/groupEvents.js` holds the pure helpers
(`parseEventMarkers`, `eventFromMarker`, `addGroupEvent`, `eventsForSlot`, `finishPastEvents`,
`eventAttendees`, `buildEventTodayNote`, `describeEventsForCase`); the note goes out on its own
prompt key (`dangan_group_events`, synced with the marker prompts) rather than inside the
room context prompt, and also tells everyone what's planned. The marker takes an optional
fifth part, the invitees (default everyone). A public murder's gathering names `eventId` and
takes the event's room and slot. Extra debug: `/events propose|gather|attend|cancel|open|clear`.

- New story key: `groupEvents: [{ id, title, host, roomId, day, time, attendees, status }]`.
- **How events start:**
  - A classmate proposes one in the roleplay with `V3C| EVENT: Title | room | Day N
    day|night | Host`. It's in the daily life markers block and is parsed once the reply
    has finished.
  - An optional morning hidden call has classmates propose events: **Classmates plan
    events** (off / sometimes).
  - The player can use PLAN EVENT in the Phase HUD menu.
- **The event's slot:**
  - The overworld moves the attendees into the room (the followers path).
  - An `[EVENT TODAY]` note goes to replies in that room.
  - An Events list in the Social tab has attend/cancel.
- `buildCaseGenerationPrompt` gets the upcoming events. A public murder's gathering can
  be one of them.
- **Debug:** `/events`, `/events add …`.

## Phase G: Mysteries that run through the whole game (#4) — ✅ done
Built with these differences:
- Flashback Lights are a setting (**Flashback Lights**, on by default). Off, flashback secrets
  are hidden in rooms and found by exploring (`revealWay`).
- Until Phase I's intermissions exist, Monokuma's secrets come out at a chapter's start, over
  the monitors (`onChapterStartForWorld`, run after the new-floor announcement).
- One WORLD button in the Truth tab holds both the spoiler-free list and the gated editor
  (`truth/worldTruthEditor.js`), so there's no separate `secretsView.js`.
- A secret file's spot in its room is picked the first time the room is examined in its
  chapter (`findSecretAtSpot`); with daily examine off, walking in finds it.
- The MARK AS MASTERMIND stamp only reveals the final truth once the final chapter has come.
- The final trial: `startFinalTrial` sets `worldTruth.finalTrial = "active"`, `caseTruthFor`
  sends `buildWorldTruthBlock`, the vote's answer is the mastermind, and `finishFinalTrial`
  reveals the final secrets, opens the HOPE / DESPAIR screen (`trial/finalTrial.js`), writes the
  ending into the chapter journal and plays Happy or Sad tracks. Leaving the trial before the
  vote resets it.
- Extra debug: `/world chapter [n]`, `/world flashback`, `/world final`, `/world ending [name]`,
  `/world clear`.
- New story key: `worldTruth: { mastermind, goal, outsideWorld, secrets: [{ id, title,
  text, chapter, source: monokuma|exploration|flashback|final, revealed }] }`.
- Drafted by one hidden call (the cast, the lorebook, the map) at New Game or on demand.
- Edited in a spoiler-gated **Secrets of the World** editor (Truth tab WORLD button,
  following the Case File editor pattern).
- **Reveals:**
  - **Exploration:** secret files hidden in daily examine spots (Phase C's `dailyExamine`)
    and on newly unlocked floors.
  - **Flashback Light:** a key item handed out at chapter start. It plays a white-flash
    memory scene in the VN box.
  - **Monokuma:** reveals during the intermissions (Phase I).
- **Revealed secrets** show in a spoiler-free Secrets list (Truth tab) and go in a
  `[WHAT EVERYONE NOW KNOWS]` prompt block.
- **Mastermind:**
  - The MARK AS MASTERMIND stamp is linked: stamping the right person reveals the final
    secret.
  - The mastermind gets a subtle `[SECRET FOR X ONLY]` note across chapters.
- **Final trial:**
  - START FINAL TRIAL (chapter ≥ setting `finalChapter`, or EPILOGUE), with no victim.
  - The trial context comes from the world truth (`trialManager.setTrialContext`), and a
    `purpose: "world"` variant of `buildTrialTruthBlock`.
  - The vote names the mastermind.
  - It ends with a **HOPE / DESPAIR** choice screen, which writes the ending to the
    chapter journal and plays the ending track.
- **Debug:** `/world status`, `/world reveal [id]`, `/world draft`.

## Phase H: Exploring a newly unlocked floor — ✅ done
Built as planned: `core/explore/floorExplore.js` (story key `floorExplore`), the map
controller's `listFloorUnlocks`, `openFloorsForChapter` on a chapter increase (an announcement
over the monitors, label "A NEW AREA IS OPEN"), and the hint in the Phase HUD menu. Debug:
`/newfloors [open <chapter>|clear]`.
- When a floor unlocks at a chapter change (`setCurrentChapterIndex`), Monokuma's
  announcement mentions it.
- An EXPLORE checklist of its rooms shows in the Phase HUD hint until each room has been
  entered once. It's not a gate.

## Phase I: Intermissions — Monokuma Theater and mastermind cutaways
- **Between chapters** (on `/nextchapter`, after a trial closes; setting on):
  - **Monokuma Theater:** a curtain stage, Monokuma's sprite, and a short monologue from
    the chapter journal (a hidden call, editable prompt).
  - **Mastermind cutaway:** a silhouette scene with lines from `worldTruth`. The name is
    never shown, and nothing goes in the chat.
- **Optional:** a short theater piece at each Night Time announcement (off by default).
- **Debug:** `/theater`.

## Phase J: Rules with real punishment — ✅ done
Built as planned: `RULE_SEVERITY`, `setRuleSeverity`, `ruleByNumber`, `buildRuleBreakNote`
(`core/rules/schoolRules.js`; old saves read `default-5` as grave), `vfx/bloodSplash.js`, and
`onSchoolRuleBroken(name, ruleNumber, { mesId, source })` in index.js. The one-time note is
kept per save (`ruleBreakNote`) on its own prompt key and spent once a reply carrying it renders.
A grave punishment turned down at the confirm becomes a final warning.
Follow-up:
- The marker instructions moved to a RULE MARKERS block with the story markers.
- A hidden check (`mightBreakRule`, `buildRuleCheckPrompt`, `parseRuleCheckAnswer`) catches
  unmarked violations in the newest reply.
- RULES has BROKEN… to report one by hand.
- The player can die: `playerDeath`, the GAME OVER screen with UNDO or CONTINUE
  (`vfx/gameOver.js`), and `fallenPlayers`.
- Rules get `severity: light | grave`:
  - a toggle in the RULES view (`truth/schoolRulesView.js`);
  - the defaults: violence against Monokuma or the cameras is grave;
  - `RULE_ADD` rules are light, unless `| grave`.
- The marker becomes `V3C| RULE_BREAK: Name | rule number`.
- **Light:** Monokuma comes on stage, plus a one-time `[RULE BROKEN]` note: scold and
  threaten.
- **Grave:**
  - first, a confirm (setting **Confirm grave punishments**, on);
  - then a full-screen pink blood splash (`vfx/bloodSplash.js`, CSS + sfx);
  - the character is marked dead (the Social DEAD stamp path);
  - Monokuma's next reply narrates it, Mukuro style.
- **When the player breaks a grave rule:** ~~a light punishment with a final warning~~.
  Changed: the player has no plot armor (see the decisions above).
- **Debug:** `/rules break <name> [n]`.

## Phase K: A scripted prologue
- An optional Prologue in NEW GAME and `/prologue`. The per-save `prologue: { step }`
  runs the steps, each as a HUD hint plus a hidden note:
  1. **Waking up** in a classroom: a VN aside.
  2. **Meeting everyone:** done once all are introduced (`introducedCharacters`).
  3. **The gym orientation:** a Monokuma host speech (the `/trigger` path), with the
     regulations.
  4. **Getting the Monopad:** it glows, then opens to RULES. A HUD action moves to
     Chapter 1.
- **Debug:** `/prologue step <n>`, `/prologue skip`.

## Phase L: Evidence readout (optional) — ✅ done
Built as planned: `countFoundClues` (`core/case/caseFile.js`), shown by `bodyFoundSuffix` in
the phase readout.
- A Gameplay setting, **Show key evidence found** (off).
- During an investigation, the Phase HUD adds "EVIDENCE x/y" (the plan's clues that are
  found; emergent clues aren't counted).

---

## Phase M: Closing Argument — ✅ done (V3)
Built as V3's version only (the user asked for V3; DR1/DR2 frames can follow the minigame
picker later). Differences from the plan below:
- **Rules:** one blank per page (4–10 pages), judged as soon as a panel is placed (the user's
  choice); V3's locked panels ("In N more right answer(s)…"); retry on 0 hearts or time out.
  Pure helpers in `trial/closingArgument.js` (+ test): `normalizeComic`, `placePanel`,
  `pickLocks`, `splitHighlights`, `narrationScript`, `buildClosingNote`, `SAMPLE_COMIC_RAW`.
- **UI:** `vfx/closingArgument.js` (the V3 HUD, `renderArt` for composed panels, the
  explanation choice and the argument editor), `vfx/closingArgumentPlayback.js`,
  `styles/systems/trial/closing-argument.css`. Its own BGM playlist (Trial → Closing Argument).
- **Art:** composed by default; optional SillyTavern Image Generation (`/sd quiet=true`), with an
  editable style prefix, falling back per panel.
- **Explanation** (index.js `runClosingExplanation`): you or the AI write it; it goes in chat
  as your message or as a hidden note for N replies (`setTimedPromptNote`), after which it's
  your turn. A choice screen each time, preselected from settings, with "don't ask again".
- **Pull-in camera:** a built-in move `pullInPlayer` (use `pullIn`) in `trial/cameraMoves.js`,
  played by `trialManager.playPullInToPlayer()` out of black with a blur, after the Closing
  Argument, an NSD/MPD refute or agree, and a Rebuttal Showdown win (via `pullInPending` and
  `resumeAfterActivity`). 2D: a zoom on the stage. Setting **pullInShot**; `/trialpullin`.

**Round 2 (the user's review):**
- **Look:** rebuilt from a frame-by-frame study of the V3 videos. `vfx/closingArgumentArt.js` draws
  the pages (V3-style polygon cells, `PAGE_LAYOUTS` / `pickPageLayout` in
  `trial/closingArgument.js`) and the manga panel art (shots, expressions, sound effects, the
  culprit as a dark figure with red eyes), plus the SVG pieces (splats, hearts, the STOCK arrow,
  chains). The HUD sits on a 16:9 stage, with a portrait layout for phones.
- **The explanation is the playback:** modes `self-note`, `self-message` and `ai`
  (`closingExplainMode`). Self modes narrate page by page through an input; the note is condensed
  by `closingCondensePromptTemplate`. Replaces the old choice screen after the playback.
- **Finale:** the culprit reveal, then a canvas glass shatter (`crackWeb`) around "COMPLETE".
- **Pull-in:** about 3.8 s, starts inside the room, and `courtroom3d.playMove` keeps every move's
  camera inside the model.
- **Keys:** global keybinds are off while a minigame or cutscene is on screen (`runKeybind`).

**Round 3:**
- **Pull-in stall:** both segments used ease-in-out, so the camera stopped dead at the middle key. Now a linear
  push-in that meets an "out" glide at the same speed (same path, same 3.8 s); `onTalkLine` / `talkShot` stay
  out of the way while it plays. Test: no stall before 3 s.
- **Update toast** (`core/title/titleUpdate.js`, `styles/systems/title/title-update.css`): the title screen checks
  SillyTavern's `/api/extensions/version` and offers UPDATE NOW (`/api/extensions/update`, then a reload) or DISMISS.
  Setting `updateCheckEnabled`.

### The original plan
- **What the games do:** every trial ends with the crime rebuilt as a manga. Each panel has
  a blank; you pick the right picture from a pool that includes wrong ones. Wrong picks cost
  Influence. When the comic is done it plays back, narrated, ending on the culprit.
- **Build:**
  - `vfx/closingArgument.js`: a comic grid of 6–9 panels (pages of 3), a pool of panel
    cards under it, drag or click to place, Influence hearts, a timer.
  - **Panels from the case:** a hidden call turns the case file (`core/case/caseFile.js`:
    victim, culprit, method, timeline, key clues) into an ordered list of beats. Each beat
    is `{ caption, art: { kind: 'sprite'|'location'|'item'|'silhouette', ref } }`, plus 4–6
    decoys. The prompt is editable in EDIT AI INSTRUCTIONS.
  - **Panel art without image generation:** compose each panel from what exists: a
    location background, character sprites (a silhouette for the culprit until the
    reveal), and item sprites (`items/bundledItemSprites.js`). Caption boxes in manga style.
  - **Playback:** each panel zooms in turn with its caption typed out. The last panel
    unmasks the culprit, then the protagonist's "This is the truth!" line goes to the chat
    as narration.
- **Style:** DR1 / DR2 / V3 frames and colours follow the minigame picker.
- **When:** after the final debate, before voting (`/votingtime` stays separate).
- **Debug:** `/closingargument [style=…]`, `/closingargument test`, which uses a fixed sample case.
- **Tests:** beat ordering and decoy validation as pure helpers.

## Phase N: Trial results — score, rank and Monocoins — ✅ done
Built from a frame-by-frame study of V3's "Rank" screen. Differences from the plan below:
- **When:** right after a correct vote, not after the execution (the user's choice). A correct vote runs
  `runPostVerdict` (index.js): the results screen, then back in the courtroom Monokuma says two scripted
  lines in the talk box (never posted to chat): "Oh my! You all voted correctly! What an unexpected and
  unpredictable outcome!" and "The blackened who killed {victim} is {killer}, {the Ultimate X}!"
  (`trialManager.playScriptedLines`).
- **Standing phase:** a new `TrialPhases.POST_VERDICT` (saved, so a reload resumes it). Everyone stands off the
  podiums: in 3D `courtroom3d.setStanding(true)` puts the living on the floor across from the throne, facing
  the camera, with a wide `standingShot()` and dialogue cuts that frame them where they stand; in 2D
  `body.dangan-trial-standing` hides the lecterns and the horse. The class talks freely; the trial panel offers
  only PUNISHMENT TIME, preset to the blackened.
- **After the execution** (`finishTrialToHallway`): the trial ends and everyone is moved to Corridor F1 (else
  the floor-1 hub of the current area), back to daily life.
- **Wrong vote:** Monokuma names the real blackened, then GAME OVER. UNDO goes back to the trial panel to vote
  again; CONTINUE keeps the wrong verdict, closes the case and ends the trial.
- **Final trial:** the results screen, then the existing HOPE/DESPAIR ending.
- **Tally:** `beginSegment` / `recordSegment` / `getSegments` / `clearSegments` in `trial/trialManager.js`,
  saved per chat. Debates record misses (hearts lost) and time left; minigames are recorded by wrapping each
  controller's `run()` (`instrumentMinigame` in index.js; Mind Mine through its onWin/onEnd). A failed attempt
  folds into the next try at the same minigame as a retry. Minigames other than the debates and the Closing
  Argument don't report their misses yet (0), only won/lost and the time used.
- **Scoring** (`trial/trialResults.js` + test): base per minigame − 300 per miss − 600 per retry + up to 1000 for
  time left + 150 per V-Point, × the Logic and Action multipliers (`trialResult` in `REWARD_PROFILES`: easy
  ×1.0, normal ×1.2, hard ×1.5). Ranks S ≥ 90%, A ≥ 75%, B ≥ 55%, C ≥ 35%, else D. Coins = final score ÷ 200,
  plus the V-Point Monocoins, which are no longer paid on the spot (XP still is).
- **UI:** `vfx/trialResults.js`, `vfx/trialResultsArt.js` (own SVG minigame logos, laurel medallions, the
  certificate frame, the rubber stamp), `styles/systems/trial/trial-results.css`. Rows count up together, then
  Final Results, the rank stamp, Obtained Coins; then Up/Down walk the rows and Details (D / Space / click)
  opens the breakdown. Enter or a click skips the count; Enter is Next. A portrait layout for phones.
- **Debug:** `/trialresults [rank=S|A|B|C|D] [sample=1]` (no coins paid), `/postverdict [blackened=] [skipresults=1]`.

### The original plan
- **What the games do:** after the trial, a results screen totals the performance: a
  rank, and Monocoins scaled by difficulty.
- **Build:**
  - A per-trial tally in the trial state:
    - minigames cleared and Influence lost;
    - wrong bullets and timeouts;
    - V-Points struck (`vPointHits`, already counted);
    - lies landed;
    - time.
  - `vfx/trialResults.js`: a results card in the active trial UI's style (THH / SDR2 / V3,
    `trial/trialSkin.js`), with each line counting up, then a rank letter (S–D), then the
    Monocoin payout.
  - **Payout:** moves V-Point Monocoins from the instant award (`awardVPoint` in
    `trial/trialManager.js`) into this total. Keep the XP awarded instantly.
  - **Reward profiles:** a `trialResult` block in `REWARD_PROFILES`
    (`core/constants.js`), per difficulty.
- **When:** after the execution, or after `/endtrial`.
- **Debug:** `/trialresults [rank]`.

## Phase O: Nonstop Debate rule gaps — ✅ done
Built, with these decisions from the user:
- **Silencer time (DR1), both ways** (`trial/debateTime.js`, `changeDebateTime` in `trial/trialManager.js`): a White
  Noise piece broken with the silencer adds 1.5 s to the debate timer (`hitWhiteNoise`), and a Truth Bullet fired into
  White Noise takes 1.5 s off on top of the heart (`handleShoot`). Non-Stop and Mass Panic share the timer and the White
  Noise code, so both get it. A green or red tag floats up from the timer.
- **V-Points in Mass Panic** (`trial/vPointTarget.js`): the V-Point loop now runs in both debates, on the weak point of
  the panel that carries it (none while its column is locked). Rebuttal Showdown already had V-Points.
- **Back Routes: dropped.** They don't suit a text roleplay game.
- **Stale comment in `vfx/nsdRefute.js`:** not found; its header doesn't list the green grade or red tracers, and the
  "green" code left is live (the Rebuttal Showdown's tint).
- **Test commands:** every `/nonstopdebate*` debug command now ignores the Danganronpa-like rules for that debate
  (`debugStartNonStopDebateWithLines(lines, { ignoreRules: true })`).
- **Debug:** `/nonstopdebatetest whitenoise=1` adds White Noise to every weak-point line.

## Phase P: Logic Dive (DR2) — ✅ done
Matched to the wiki (Class Trials/Danganronpa 2: three questions per dive, 2–3 answers each, a
wrong route throws you off and wastes time; the skills Shred Guitar, Clock Up, Maneuver and
Moonsault) and DR2 Chapter 2 footage the user supplied.
- **Rules** (`vfx/logicDiveCore.js` + test, no DOM): a seeded course of sections (`tube`,
  `halfpipe` with 7 of 12 panels, `ribbon` with 3) with gaps and boost pads, a question zone
  and a fork per question, a yellow run-in and a rainbow run-out. The centreline is sampled
  every 4 units; "down" is world-down made square to the track, rolled by each section's bank.
  The rider is at (s, θ) round the tube. Fork branches leave toward their wall
  (`forkCenters`: 2 answers left/right, 3 at upper-left/bottom/upper-right); `sectorOf`
  picks the branch. `stepRider` (accel, top speed, turn, jump, boost, brake), falls,
  `respawnPoint`, `parseLogicDive` (QUESTION / *ANSWER lines), `questionsFromArgs`.
- **3D** (`vfx/logicDiveScene.js`, the vendored Three.js through the shared
  `vfx/threeLoader.js`, also used by the courtroom): all `MeshBasicMaterial`. Panels are
  translucent fills with neon edges as flat quad strips plus a wider additive copy for the
  glow, jittered so they look cracked. Deep space: a nebula billboard, stars and warp streaks.
  The question zone crossfades to a blue grid with glowing squares drifting past. Branches are
  their own meshes, all alike (a full tube of the same length with an open end), and nothing past a
  junction is drawn until the rider is through it, so the course never shows which branch goes on;
  the one lined up turns orange, with serif answer labels at their mouths and a
  dark orb, ring and red crescent at the junction. The rider is the player's sprite filled
  white with a glow (a drawn figure without one) on a white board, with sparkles. The camera
  rolls with the rider, so the world turns round them.
- **Overlay** (`vfx/logicDive.js`): the "Logic Dive" banner on an orange band, a blue-ringed
  3-2-1, DIVE START. HUD: the 1/2/3 diamond, the timer pill (mm:ss:mmm) with TIME, nested
  squares spinning with speed, the LIFE pixel heart, the question plate. The end: a white
  flash, DIVE RESULTS, the eyes cut-in, a burst, then the Non-Stop Debate's ending
  (`playShatterWord` in `vfx/nsdRefute.js`): the tube shatters into glass carrying the frame
  (`scene.snapshot()`) and "Complete!" is painted on in the brush lettering of "Break". The
  WRONG ROUTE / CLEAR pop-ups use the question plate's serif. ←/→ or A/D,
  Space, Shift; touch buttons. A fall costs 5 s and a piece of LIFE; a wrong branch 10 s.
- **Falls match what's on screen:** the rider is held up by any panel under any part of its board (about
  1.7 × 0.62, `isSupported`, `BOARD_HALF_LEN`, `BOARD_HALF_ANGLE`) and falls only once the whole board is
  over a gap or off an edge, so the damage never lands while it still looks like it's standing on a panel.
  The scene's rings are cut at every gap and section edge (`ringEdges`), so a drawn gap starts and ends exactly
  where the rules say, and the vertices on a half-pipe's or ribbon's open edge no longer wobble.
- **Nothing after a junction:** the scene draws the first `BRANCH_LENGTH` after a question as the chosen
  answer's own plain tube, so `buildCourse` keeps every gap and pad out of it (the first section after a
  junction starts its hazards 110 units in). Before, about half the junctions had a hole in the rules that
  wasn't drawn, and riders fell through "solid" floor right after a correct answer.
- **Wiring:** a Start Logic Dive button in the trial controls; `onStartLogicDive` writes the
  questions with its own line source (`logicDiveLineSource` / `logicDiveProfileId`,
  `DEFAULT_TRIAL_PROMPT_TEMPLATES.logicDive`, EDIT LOGIC DIVE PROMPT, the case truth's
  `logicDive` rule), plays its own playlist (`trialLogicDiveTracks`, BGM → Trial → LOGIC DIVE),
  and sends the chain of answers to the AI (`dangan_logicdive_result`). Trial results kind
  `logicDive`; skills `logicDiveTimer|Accel|Speed|Turn|Jump|Life`; tutorial page `logicDive`.
- **Debug:** `/logicdive test`, `/logicdive q1=… a1=*right|wrong … seed=N`.

## Phase Q: Psyche Taxi (V3) — ✅ done
Matched to the wiki (Class Trials/Danganronpa V3: drive down a road picking up letter cubes that spell
the question, the road edge and other cars cost Influence, then pick up the passenger holding the right
answer; 3–4 questions with 2–4 answers; the skills Clear Mind, Twin Six and Spacewalk) and V3 Chapter 5
footage the user supplied. All art is drawn in code (an original car and generic figures, never the
class's sprites), nothing taken from the game.
- **Rules** (`vfx/psycheTaxiCore.js` + test, no DOM): a seeded road sampled every 4 units (gentle
  curves and hills, straight at the start); the car at (s, x), x from -1 to 1, lanes at ±0.5;
  `stepCar` (gas, brake, drag, steering weaker when slow, the edge bounces you back and makes a hit);
  `buildSlots` / `revealFromCube` (k random letters per cube; spaces aren't slots); cube rows ahead,
  a missed cube comes back further on; slower traffic; `answerLayout(n)` (2 side by side, 3 with the
  middle on top, 4 with 2 and 3 on top); `createRun` / `stepRun` with the phases letters → think
  (2.6 s, the timer stops) → answers → good → gate (NEXT QUESTION) → the next letters, or finish.
  A wrong passenger costs 1 Influence and 10 s and she leaves; a missed zone comes round again.
  An edge hit costs 0.5 Influence, a car 1 (both × the car's shock). 07:00 and 5 Influence.
  `questionsFromArgs(args, 4)` and `parseLogicDive(text, 4)` are shared with Logic Dive.
- **3D** (`vfx/psycheTaxiScene.js`, the shared `vfx/threeLoader.js`, all `MeshBasicMaterial`):
  a chase camera low behind the car that rolls into swerves and widens with speed; road chunks
  (shoulder, surface, edge lines with an additive glow, centre dashes) built ahead and dropped behind;
  a sky backdrop on the camera and a striped ground per scene: `city` (cyan grid towers with lit windows,
  pink glass blocks, street lamps, a moon), `desert` (a magenta-to-blue sky, a white sun, mesas, dead
  trees, billboards), `sunset` (a pink sky, mint clouds, palms, green and yellow edges), `answer`
  (night, a big orange sun, magenta slabs, light streaks, orange lamps), `cityTeal` for a 4th question.
  Translucent iridescent letter cubes with white edges and sparkle bursts; translucent purple traffic;
  four generic drawn figures (hair, outfit and glow differ) with a ring at their feet; green NEXT QUESTION gantries; speed streaks.
- **Overlay** (`vfx/psycheTaxi.js`): the intro (the title brushed on over the trial, "Psyche Taxi
  START!" spaced out on a cyan line, a fade through black into the road, an outlined cyan 3-2-1); the
  bottom bar (striped icon, pink TIME, the cyan mm:ss:mmm timer, rails, pink PHASE, n/N); the round
  speedometer with the pink E→F Influence arc, a heart at F and a green star; the question as pink
  boxes filling with white letters, gold when complete; the Thinking Time neon sign (see below); pink answer pills
  at the footage's positions, tethered to their passengers; "Good" in pink script with rays, "Miss" (black spiky letters over a translucent red ink splat on a magenta wash, redrawn from the game's banner);
  a red vignette and shake on hits; an edge blur at speed. The end: one band per phase (blue/purple,
  yellow, magenta), the shared GOT IT (`showHangmanGotItBanner`), then `playShatterWord` "COMPLETE"
  (a new `neon` tint: pink and white glass, the word in cyan).
- **Thinking Time sign** (matched to the footage, 39.75 s to 45.4 s): it appears 0.75 s after the question
  turns gold, unlit (hollow dark-olive outlines, a few blinking "+"), the script lights up pink at 1.0 s, the
  board and stars at 1.25 s, a flicker at 1.5 s (and the road turns purple under it), another at 5.15 s, and
  it cuts away at 5.65 s (`THINK_SIGN_DELAY_S`, `THINK_SIGN_S`; the timer stays frozen). Lettering: Norican
  (SIL OFL, `assets/fonts/psychetaxi/`) as a pink tube with a pale core, "Thinking" over an indented "Time",
  rotated -6°, on a lime neon board with an orange inner glow and three stars (cyan, yellow, small cyan).
  Questions wrap at 30 characters like the game's and sit lower on screen.
- **Sounds** (`assets/classtrial/minigames/`): `Psychecar_start` (intro, fades at GO), `PsycheCountdown`
  (3-2-1-GO on its beats at 0.15/1.15/2.15/3.15 s, so each number is 1 s), `Psychecar_go` (the drive, a
  Web Audio loop at 1.895-19.693 s picked offline for a click-free join, pitch and level follow the speed),
  `Psychebox_collect` (a cube), `Psychecar_break` (a tyre squeal: road-edge hits and hard braking),
  `Psychecar_runover` (driving into a figure, right or wrong), `PsycheQuestionHigh` (the question turns
  gold), `PsycheThinkingTime` (the sign lights up), `PsycheGood`, `PsycheBad` (with "Miss"),
  `PsycheResults` (the phase bands). Traffic hits keep the old `hit-other.wav`. `PsycheBad.mp4` is the
  game's own banner (it carries a publisher watermark) and is kept only as a visual reference, never played.
- **Wiring:** a Start Psyche Taxi button in the Trial Panel; `onStartPsycheTaxi` with its own line
  source (`psycheTaxiLineSource` / `psycheTaxiProfileId`), prompt (`DEFAULT_TRIAL_PROMPT_TEMPLATES.psycheTaxi`,
  EDIT PSYCHE TAXI PROMPT), the case truth's `psycheTaxi` rule, playlist (`trialPsycheTaxiTracks`), and the answers sent to the AI
  (`dangan_psychetaxi_result`). Trial results kind `psycheTaxi` (a `taxi` icon); skills
  `psycheTaxiTimer|Letters|Speed|Accel|Shock|Life` with Clear Mind, Twin Six and Spacewalk; tutorial
  page `psycheTaxi`.
- **Trial Panel fix (same commit):** the panel's body was clipped at 90vh and ran under the dialogue
  box, which hid Logic Dive's button and the footer. `fitTrialPanel` (`trial/trialManager.js`) now caps
  the body where the dialogue box or the typing bar starts under the panel, and the body scrolls.
- **Debug:** `/psychetaxi test`, `/psychetaxi q1=… a1=*right|wrong … seed=N`.

## Phase R: Rhythm duels — Bullet Time Battle (DR1) and Panic Talk Action (DR2) — ❌ dropped
- **What the games do:** a one-on-one argument to a beat.
  - **DR1:** the opponent's statements float up in bubbles; lock on and fire in time to
    break them. At the end, pick the right Truth Bullet for the final weak point.
  - **DR2:** hold to lock on, release on the beat. Shields orbit the opponent, and the
    finisher is a button sequence that spells the evidence.
- **Build:** variants of `vfx/argumentArmament.js`. It already has the beat clock,
  phases, HP and the final strike, so add a `style` option:
  - **dr1:** bubble targets plus a lock-on reticle; the final weak point takes a
    Truth Bullet pick from the cylinder;
  - **dr2:** a hold-and-release volley, orbiting shields and a sequence finisher;
  - **v3:** today's Argument Armament.
- **Debug:** `/argumentarmament style=dr1|dr2|v3`.

## Phase S: Hangman's Gambit, DR1 and DR2 versions — ✅ done
Built, with DR2's Rebuttal Showdown dropped by the user. From the wiki (Class Trials/Danganronpa 1
and 2): DR1 shoots letters floating across the screen, a wrong letter is a penalty; DR2's letters
cross the screen from all sides, different letters colliding explode and hurt Influence, identical
letters merge into a big one that goes into the blanks, small letters can be captured and
deposited, unwanted big ones destroyed harmlessly. Both games' answers are often phrases (CHESS
PIECE, UNDER THE FLOOR, KILL US ALL).
- **Picker:** see "Minigame game picker" above. Hangman's Gambit has all three versions.
- **Rules** (`vfx/hangmansGambitCore.js` + test, no DOM): answer slots for phrases (blanks fill in
  order, spaces skipped), the letter pool, per-difficulty presets, DR1 spawns that bring the next
  letter within a few spawns, DR2 waves (twins of the needed letter), edge spawns, collisions
  (`merge` / `absorb` / `explode` / `none`), `placeLetter`.
- **Overlay** (`vfx/hangmansGambitClassic.js`), matched to gameplay footage the user supplied
  (a DR1 Chapter 2 clip and a DR2 Chapter 3 clip):
  - **DR1:** the player's sprite as a black silhouette with a cyan rim (a drawn spiky-haired
    bust without one), a blue warp starfield with purple rings. Letters form at the head as
    spinning orange sigils, then drift outward as glossy red / yellow / orange balls that grow
    and fade. About a third of the letters are shown from the start (`pickRevealed`; SCHIZO
    began as ??HI??). HUD: a blue "Letters Left" pill and the count top-left; a blue timer pill
    (m:ss:mmm) with a pink hearts line and a cyan stars line (Focus) top-right; teal blank
    tiles on a cyan line bottom-left (the next one glows cyan); HELP ▶ bottom-right (or H) shows
    the question. A "Hangman's Gambit" streak crosses first; "HIT!!" under the blanks on a hit.
    A wrong letter: a red comet, a heart and 3 s.
  - **DR2:** a blue grid over a nebula with scan lines. Letters are glossy spinning gems, one
    shape and colour per letter (`dr2GemFor`: A pink pentagon, E orange diamond, L red hexagon,
    P green star, R blue circle, W purple clover). HUD: a 10-digit score top-left; the timer
    (mm:ss:mmm), a pink Influence bar with a heart and a cyan Focus bar with a star, and a
    "Display Question" button (or Tab) top-right; white serif letters and cyan "?" boxes
    bottom-left; STOCK bottom-right. Click a small gem to Stock it (coloured rings), click
    again to send it out at the reticle. Merges and crashes throw a big translucent shape in
    the gem's colour; damage washes the screen red with red lines through the reticle.
  - **Fairness (DR2):** gems touch at 80% of their size, new letters pick an entry path that
    won't run into one already moving (`pathsClash`), and crashes within 2.5 s cost Influence
    once. Idle at difficulty 2 costs about 1 Influence per 30 s.
  - Hold Shift: letters ×0.4, the timer ×0.5. Touch: FOCUS and DESTROY buttons. Tutorial pages
    `hangmansGambitDr1` / `hangmansGambitDr2`.
- **Shared with V3** (`vfx/hangmansGambit.js`): `HG_EFFECTS_CSS` (damage flash, shake, banner)
  and `showHangmanGotItBanner`; V3 now normalizes its answer the same way.
- **index.js:** `hangmansGambitController` routes by `style`; `hangmanStyle()`,
  `hangmanRunOptions()` (skills now apply in the trial too, not only the command),
  `hangmanPromptTemplate()`. The puzzle prompt moved to `DEFAULT_TRIAL_PROMPT_TEMPLATES.hangman`
  (EDIT HANGMAN'S GAMBIT PROMPT in Settings → Trials) with `{{answerRules}}`: one word for V3, up
  to three for DR1/DR2; `parseHangmanPuzzle` checks the reply.
- **Debug:** `/hangmansgambit test [style=dr1|dr2|v3]`.

## Phase T: Report Card and Hope Fragments (Free Time → skills) — ❌ dropped
- **What the games do:** the Report Card lists each classmate with their Free Time Event
  progress. Each Free Time Event earns Hope Fragments (DR2) or skill points, spent on
  skills.
- **Build:**
  - A REPORT CARD view in the Monopad's social panel (`social/socialPanel.js`): portrait,
    talent, the social link rank (`trust/`), a few profile lines unlocked rank by rank, and
    the skill earned at max rank.
  - **Hope Fragments:** +1 per social rank-up (`items/rewardSystem.js`, where rank-up
    rewards are already paid), and a bonus at max rank.
  - **Skills:** the skills list (`items/itemsPanel.js`, `SKILL_PARAM_MAP`) gets a cost in
    fragments. Buy to unlock, then equip as now.
  - Old saves get fragments for ranks they already have.
- **Debug:** `/fragments add N`, `/reportcard`.

## Phase U (optional): Pets (DR2) and Monopad themes (V3) — ❌ dropped
- **Pets:** a small Tamagotchi-style pet in the Monopad.
  - It hatches, grows on the player's actions (steps walked, presents given, rules kept or
    broken), and leans Hope or Despair.
  - Each fully raised pet unlocks a skill.
  - It lives in the save.
- **Monopad themes:** collectable Monopad skins (colour plus wallpaper).
  - Unlocked by Monocoins, trial ranks (Phase N) or Hidden Monokuma milestones.
  - A THEMES picker in the Monopad settings.
- **Debug:** `/pet feed|age`, `/monopadtheme unlock all`.

---

## Already built in the 3D courtroom and trial UI work (for context)
- **3D courtroom** (`trial/courtroom3d.js`, a 3D Courtroom toggle in the Controls Panel):
  - a user-supplied GLB, characters as sprites on the podium ring, Monokuma on the
    throne;
  - camera cuts, swoops and orbits; Camera Focus (Controls Panel, Shift+←/→,
    `/trialfocus`).
- **Nonstop Debate in 3D:**
  - statements as 3D text that arrives in phrases (`trial/nsdText3d.js`);
  - the loop-end aside (a Controls Panel toggle);
  - V-Points, and a green tint during Concentration.
- **Trial UI per text box style** (`trial/trialSkin.js`,
  `styles/systems/trial/trial-skins.css`):
  - THH: arcs, a cut-in panel, a grey name bar;
  - SDR2: a case tab, a scrolling banner, a red name bar;
  - V3: the default trial chrome with its own text box.
  - The trial uses the daily-life typing bar. The SillyTavern top bar peeks from the top
    edge.

## Files (main ones)
- **New:**
  - `core/world/worldTruth.js` (+ test), `truth/worldTruthEditor.js`,
    `truth/secretsView.js`, `trial/finalTrial.js`;
  - `core/events/groupEvents.js` (+ test), `social/eventsView.js`;
  - `vfx/bloodSplash.js`, `monokuma/theater.js`, `core/prologue/prologue.js`.
- **Changed:**
  - case: `core/case/*`, `truth/caseFileEditor.js`, `truth/motiveEditor.js`;
  - map and overworld: `map/mapPanel.js`, `overworld/overworldScene.js`;
  - rules: `core/rules/schoolRules.js`, `truth/schoolRulesView.js`;
  - shared: `index.js`, `core/constants.js`, `core/saves/saveStore.js`, `monopad.html`,
    `README.md`.

## Verification
- **Every phase:** unit tests for its pure helpers, `node` on all `*.test.mjs`,
  `node --check index.js`, and headless screenshots of new overlays.
- **Hand-checks for the user:**
  - `/case foil`, then let the deadline pass → the penalty;
  - the dining hall locks at night;
  - a `V3C| EVENT` gathers people;
  - `/world draft`, then a Flashback Light reveals a secret;
  - `/theater`;
  - `/rules break X 5` → a confirm, then the blood splash and X marked dead;
  - `/prologue`;
  - `/closingargument test` (M);
  - `/trialresults` (N);
  - `/logicdive test` (P), then a trial's Start Logic Dive;
  - `/psychetaxi test` (Q);
  - `/hangmansgambit style=dr2` (S);
  - the trial results show a Logic Dive row (P).
