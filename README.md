# Danganronpa SillyTavern

Adds a menu based on the Monopad from **Danganronpa V3** with progression, trust tracking, truth-bullet parsing, gift/inventory systems, map navigation, and optional OpenRouter-powered generation.

## Contributing & Contact:
- To raise a bug, visit the Issues tab and [raise a new Issue](https://github.com/LithiumWaves/danganronpa-extension/issues/new). Please use Labels appropriately and accurately.
- To raise a suggestion, visit the Issues tab and [raise a new Issue](https://github.com/LithiumWaves/danganronpa-extension/issues/new) and use the `idea` Label.
- To contribute code, please open a Pull Request. Only `@lithiumwaves_` and `@jojicus` can merge Pull Requests.
- For copyright issues, please DM either `@lithiumwaves_` and `@jojicus` on Discord.

## Installation:
1. Place this folder in:
   `scripts/extensions/third-party/danganronpa-extension`
2. Refresh/reload SillyTavern.
Alternatively, install directly from SillyTavern by accessing the extensions tab and pasting the main link.
3. In chat, click the Monopad crest button to open the UI.

**Recommended way to play: One Main Chat.** Pick NEW GAME on the title screen and keep the selected **One Main Chat** style: one group chat holds the whole story, and exploring the overworld stays inside it (Single-Chat Overworld). Install the [Presence](https://github.com/leandrojofre/SillyTavern-Presence) extension so characters who aren't in the room don't remember what was said there. Several Chats is still available if you prefer separate chats.

Install the [Prome VN](https://github.com/Bronya-Rand/Prome-VN-Extension) extension too and pick your sprite folder as its **User Sprite**: your own character's sprites in Class Trials, minigames, conversations (Settings → Customize → Your sprite in conversations) and the Sprite Manager all come from it. The title screen's SETUP checklist can install both.

## Requirements:
- The Lorebook: You can select one of the supplied Lorebooks in `/sample-lorebooks`, or create your own.
- Character Cards: You can import one (Or multiple) characters from `/sample-character-cards`, or create your own.

## What the Extension Includes:

### Monopad Tabs
- **Truth (🧠):** Stores discovered Truth Bullets, supports detail view, editing the title and description, archival and removal. Archived and deleted bullets stay that way; the message that found them won't add them again.
- **Map (🌐):** Shows the current Map & Floor, supports custom maps, pin locations, and evidence placement. Evidence and body pins belong to the current save; rooms, custom areas and floors are shared by every save and stored with your SillyTavern settings, so they follow you to other browsers. Which areas a save uses is picked in NEW GAME and kept with the save. Lock a floor (or island, or any floor of a custom area) until a chapter with the pencil button → **OPENS IN**: like the original games, it opens when the story reaches that chapter. Until then nobody spawns there and Move To won't lead there; the floor button shows a 🔒. **RESHUFFLE CHARACTERS** moves everyone to new rooms (the same shuffle Pass Time and Sleep do) without changing the time. On Hope's Peak's Inn Floor 1, the dorm rooms are entered only from the **Dorm Corridor** pin, never straight from the main door. A pin of your own with the id `dorm_corridor`, or any pin named like a corridor or hallway on that floor, takes its place. If the floor has no corridor, the built-in one comes back, even if you deleted it.
- **Gifts & Skills (🎁):** Shows the Inventory, item browsing, gifting flow, and skill shop display.
- **Social (👥):** Shows the Roster, trust/distrust progress, and generated profile notes. The − and + buttons next to the trust value correct it one rank at a time, without a ceremony or rewards.
- **Chapters (📖):** Shows a log of your chats in an easy-to-read, easy-to-revisit format to help you build narratives.
- **Settings (⚙️):** Shows Audio/display toggles, progression reset, expression configurer, CG creators, generation provider selection, and Mr. Monokuma's Lesson (replayable).

### Title Screen
SillyTavern opens on a Trigger Happy Havoc-style title screen. Press any key or click to start, then pick from the menu (arrow keys, Enter, Escape/BACK all work):
- **NEW GAME:** a guided setup. If you have progress it first asks whether to start a **NEW SAVE** (your current save is kept and can be loaded again) or **KEEP CURRENT SAVE**. Then:
  1. Choose a play style: **One Main Chat** (recommended, and selected by default) or **Several Chats**.
  2. One Main Chat only: name the story chat and pick its members. The group chat is created for you and Single-Chat Overworld is turned on.
  3. Class roster: tick your classmates, set each one's Ultimate, and choose your persona. Hosts (Monokuma by default, or the cards you pick) stay off the roster; in One Main Chat they join the story chat muted, and speak when you call them in.
  4. Choose the map: **Hope's Peak Academy** (recommended, built in with every room placed), **Jabberwock Island**, or **Upload Your Own**. For your own map, name it and upload one picture per floor, then click on each picture to place its rooms, name them, and pick the room you start in. The save only uses the map you chose: other areas are hidden and characters only spawn in its rooms. **SHOW ALL MAPS** in the Monopad MAP tab brings the other areas back for that save. **Import a Shared Map** uses a `.diorama.zip` someone exported (see *Shared dioramas* below): its floors, rooms, 3D models and doors become this save's map.
  5. 3D mode: **3D Exploration** and **3D Class Trials** are separate switches. With exploration on you can import room models (.zip or .glb; matched to your rooms by name at BEGIN) and have the 3D diorama open right after BEGIN to place doors. With trials on, pick the built-in courtroom or a .glb of your own. If you own *Trigger Happy Havoc*, *Goodbye Despair* or *Killing Harmony* on Steam, **PICK GAME FILE…** takes the game's data archive, and after BEGIN you choose which of its rooms to import (see *Rooms from your game* below).
  6. Pick a text box, then review and **BEGIN**.

  Every step has a **WHAT DOES THIS MEAN?** panel that explains it in more detail.
- **Rooms from your game:** **Import from game…** in Monopad Settings → 3D → 3D rooms (or the NEW GAME 3D step) reads room models from your own Steam copy of *Trigger Happy Havoc*, *Goodbye Despair* or *Killing Harmony*. Pick `dr1_data.wad` or `dr2_data.wad` in the game's folder (`steamapps/common/…`), not the `_us` language archive; for *Killing Harmony*, pick `data/win/partition_data_win.cpk`. A list of the game's rooms opens:
  - Rooms with a name are best guesses from their textures; the rest show the pak number and a few texture words. *Killing Harmony* rooms are listed by their file path for now; the list is a first guess at which packs are rooms and will be tightened once real reports come in. **Preview** draws a room before you import it, and you can rename it.
  - Each room can be matched to one of your map's rooms. Named rooms are matched for you where the names agree.
  - **Parts…** lists the pieces a room is built from. Pieces that look like later states (a broken door, an event) start unticked.
  - Imported rooms go through the same clean-up as .zip rips and appear in the 3D rooms list.
  - Everything is read in your browser, a slice at a time, from the file you picked. Nothing is uploaded, and the extension ships no game data.
  - **SAVE REPORT** writes a text file listing the archive's rooms and what the reader made of each (file names and counts only). Send it along if a room comes out wrong.
  - In **Preview**, click any piece to see what it is: its part file and flags, texture (found, missing or unreadable), how see-through the texture is, colours and size. **H** hides it to see what's behind, **U** shows everything again, **Copy** copies the details. *Killing Harmony* rooms are drawn with their lightmaps where the reader finds them; **L** turns them off and on to compare.
  - *Goodbye Despair* rooms borrow textures kept in other rooms' paks, as the game does. Each room's flat red or grey examine boxes are left out, character shadow spots start unticked, and neon and glow pieces are added onto what's behind them.
  - *Killing Harmony* rooms are put together from their scene trees, so railings, gates and monitors sit where the game puts them. Walls keep their lightmaps in the imported room, not just in the preview. Light shafts and glowing signs are added onto the scene as in the game, and pieces with vertex colours keep them.
  - **Details** on a room saves everything the reader makes of that one room as text, every part included: file names and numbers only (for *Killing Harmony*: vertex layouts, materials, scene trees and the packs beside it).
  - **Save file** saves the room's own file from the archive (a `.pak`, or a `.spc` for *Killing Harmony*). It's game data from your copy: share it privately only, never publicly.
  - A shared diorama includes the room models in it, imported ones too, so only share game rooms with people who own the game.
- **Map pictures from your game:** in the Monopad MAP tab, **Add floor**, **Create area** and **Edit floor** have **FROM GAME…** next to UPLOAD IMAGE. Pick the same game file as for rooms (the `_us` language archives work too, and for *Killing Harmony* any `.cpk` in `data/win`). It searches the archive for pictures, map-like file names first, and shows them as thumbnails as they turn up:
  - Small pictures (icons, buttons) are hidden unless you tick **Show small pictures**; the filter box narrows by file name. **Stop**/**Continue** pauses the search, and reopening the picker on the same file carries on where it stopped.
  - The game's map screens may come in pieces (a floor outline in one picture, labels in another), so pick whichever suits the floor.
  - **USE THIS PICTURE** puts it on the floor. **Edit floor** can also give a built-in floor a new picture, and **ORIGINAL** puts the original back.
  - **SAVE LIST** writes a text file of the pictures found so far and where each one is. Sending it along helps pin down which files hold the maps, so they can be offered by name later.
- **Shared dioramas:** **SHARE** in the 3D diorama's header (or **Export diorama…** in Monopad Settings → 3D → 3D rooms) packs *this room*, *this floor* or *the whole map* into one `.diorama.zip`: the 3D models, floor pictures, rooms and their links, doors, start points, walls, ceilings, map matching and asset changes. Characters, chats and saves are never included, and dorm rooms (made from your roster) are left out. **Import shared diorama…** in the same settings adds one: as a new map, onto the map it came from (its setup goes onto your matching rooms; rooms you don't have are added), or, for a single room, onto any of your rooms. Imports are checked before anything is stored: only uncompressed entries with plain names and matching checksums, size limits on everything, pictures must really be PNG/JPEG/WebP/GIF, models must be self-contained .glb files with no outside links, room backgrounds and music must be plain file names (never web addresses), and every name, id and number is rebuilt and capped. Room names in a diorama are told to the AI like your own, so only import from people you trust.
- **Music:** a few seconds after you leave the title screen, the current phase's music (Daytime, Nighttime or Investigation) starts by itself, unless something is already playing.
- **CONTINUE:** the **SAVES** tab lists your saves with their chapter, day, Truth Bullets and classmates. Picking a One Main Chat save opens its story chat; picking a Several Chats save opens the Monopad map. **ALL CHATS** lists every chat, newest first, with avatars, a last-message preview, message count and time. Search by name or message, or filter by one-on-one / group.
- **Update notice:** when a new version of the extension is out, a toast appears in the bottom-right of the title screen. **UPDATE NOW** updates the extension through SillyTavern and reloads the page; **DISMISS** just hides it until the next reload. It never blocks the menu (it tucks away while a panel is open). It needs the extension to have been installed through SillyTavern (a git clone); otherwise nothing shows. Turn it off with OPTIONS → **UPDATE NOTICE** (or Settings → Display → Update notice).
- **OPTIONS:** the main audio, display and gameplay settings in the title screen's own style. Changes save immediately; **ALL SETTINGS (MONOPAD)** opens the full list.
- **SETUP:** a checklist of what the game needs from SillyTavern: character cards, sprites, a lorebook with Ultimates, the Presence extension (One Main Chat), music, room backgrounds, AI instructions, a persona and a save. Each row says what's missing and has a button that opens the place to fix it. A badge on SETUP counts anything the game can't run without. Also in Monopad Settings → Tools.
  - Music, room backgrounds and lorebooks are set up without leaving the title screen:
    - **MUSIC** picks the tracks for each playlist (phases, moods, locations, trial), with a preview button.
    - **ROOM BACKGROUNDS** gives each room on your save's map a SillyTavern background, shown when you walk in.
    - **LOREBOOKS** is a World Info editor: create, import, rename, delete and turn books on, and add, copy, delete or edit entries (title, keywords, optional filter, content, enabled, always on, position, depth, order and trigger chance).

Assign music under BGM Tracks → Phases → Title. Turn the screen off with the **Title Screen** setting, reopen it with `/title`, or use **Return to Title** in Monopad Settings → Gameplay.

### Save Files
Each save keeps its own story: classmates and trust, Truth Bullets, chapter, day and phase, Monocoins, items, skills and level, introductions, journal and trial state. Settings, music, cinematics and custom item definitions are shared by every save.
- **One Main Chat** saves belong to their story chat (and any Class Trial chats started from it). Opening that chat loads the save by itself.
- **Several Chats** saves are named slots. Chats that don't belong to a save keep whichever save is loaded.
- Manage saves in Monopad Settings → **SAVES**: load, rename, copy, delete, export to a file and import from one. Loading a save switches Single-Chat Overworld to match its play style.
- Updating from an older version wraps your existing progress into a save called **Imported Save**, so nothing is lost.

### Phase HUD
A small readout under the chapter title and level bar at the top right shows where the story is, for example `DAY 4 · INVESTIGATION`. Click it to see what usually comes next and the actions for the current phase:
- **End Investigation:** go back to daily life without starting a trial. Your Truth Bullets are kept.
- **Start Class Trial**, **Pass Time**, **Sleep** and **Start Investigation**, each with a confirmation.
- **Monokuma's Motive:** Monokuma announces a motive (daily life only, one per chapter). See **Motives and the Case File** below.
- **Edit Motive:** change the motive's name, what Monokuma offers and its deadline without seeing anything about the planned murder (no spoiler gate). Moving the deadline moves the hidden murder with it. Available until the murder happens; also from the Case File's spoiler screen (**EDIT MOTIVE (NO SPOILERS)**) and `/case motive`.
- **Cancel Motive:** Monokuma takes the motive back and the planned murder is cancelled. Available until the murder happens; `/case cancel` does the same.
- **Undo:** reverses the last phase change, whether you made it or the story did.

When the story starts an investigation on its own, a toast offers **UNDO** for a few seconds. Turn the readout off under Settings → Display → **Phase HUD**.

### Escape
- **Cutscenes:** Escape ends the one playing now: Monokuma announcements, body discoveries, phase banners, character introductions, the chapter-end roster, vote results, execution cinematics, trust ceremonies, Truth Bullet pop-ups and interjections. Whatever they change still happens (the investigation still starts, the chapter still advances). Queued ones play next.
- **Minigames:** Escape asks to leave. Leaving puts back everything the game changed: Monocoins, Trust Fragments, XP, and the trial phase and debate history. In Non-Stop Debate, Mass Panic Debate and Scrum Debate, holding Escape still fast-forwards; a quick tap asks to leave.

### Motives and the Case File
Like in the games, a chapter's murder starts with Monokuma's motive. Start one from the Phase HUD, or have Monokuma announce it by himself on a set day of each chapter (Settings → Gameplay → **Monokuma's motive**; off by default, never in the Prologue).

When the motive drops, one hidden generation call plans the chapter's murder: the killer, the victim, how and when it happens (by the night of the motive's deadline), and the clues it leaves behind. This is the **Case File**. It's kept with the save and never shown, so the mystery stays a mystery. The cast only learns about the motive itself. If Monokuma is here (called into your room, or the character of a one-on-one chat), he announces it himself in his own reply. Otherwise he announces it over the monitors, like the morning and night announcements, and the next reply reacts to it. Nothing else is posted to the chat: until the murder, the AI is reminded of the motive and its deadline in a short hidden note. The plan's characters and rooms come from your living classmates and the open rooms on this save's map.

The Phase HUD shows the motive and its deadline until the case is over. After the announcement the music switches to a **Tense** or **Dramatic** track (whichever playlist has tracks; otherwise the phase music comes back). **UNDO** on the motive's toast, or **Cancel Motive** in the Phase HUD any time before the murder, throws the plan away (and removes Monokuma's announcement while it's still the last message). Moving on to the next chapter closes the case.

**How the case plays out:**
- **Before the murder**, the plan has a few small foreshadowing moments. When the characters a moment involves are in the scene, the AI is asked to slip it in, at most one per daytime or nighttime. The killer's own character is told their secret only while they are the one replying; nobody else's prompt ever names the killer.
- **The murder** happens during the daytime or the night of the planned day: when you Pass Time out of a daytime murder, or Sleep through a nighttime one. A murder whose time you've already passed happens at the next Pass Time or Sleep, so it can't be skipped. The victim goes missing: out of the overworld and muted, like a student who doesn't show up to breakfast. **Undo** in the Phase HUD takes the murder back with the time change.
- **The body is found** when you walk into the crime scene (the body discovery cutscene and the announcement play, then the investigation starts), or earlier if the roleplay finds it (the investigation-start marker, /bodydiscovery or the Phase HUD).
- **The Monokuma File** opens right away, Killing Harmony-style: a Victim page and a Situation page, read out line by line (click, Enter or Space to go on; Escape to close). It's added to your Truth Bullets, and **OPEN FILE** on that bullet shows it again.
- **During the investigation**, the AI knows what can be found in the room you're in, what the Monokuma File says and which Truth Bullets you already have. It can invent more evidence as long as it fits the case; new Truth Bullets found that way are kept with the case, so the rest of the story stays consistent with them.

**Examine mode:** the **EXAMINE** button in the overworld's right-hand column (under MENU), or `/examine`, lets you look around the room. There are no markers: the exploration cursor roams the room and, over something you can examine, becomes a magnifier in a blue square with a line to its name (over a person, a pink ring and a speech bubble; clicking talks to them). Click to examine it. The spots are made from the room's picture, so they sit on things that are really there (with an AI that can't see pictures, from the room's name). **In a 3D room there's no button:** the room's spots are made when you first walk in, from a picture of the room (or, for an AI that can't see pictures, from the parts of the model the view shows), and you hover and click them with the room's cursor; **Tab** rings everything you can look at or talk to. Edit 3D → **Add spot** places your own; drag a spot to move it, click it to rename or delete it. While it's being looked at the bar reads "Examining…"; then what you notice is shown as your inner monologue in the VN box, which appears for it even while exploring (or in a text box of its own when the VN box is off). **Nothing is posted to the chat.** Evidence you find becomes a Truth Bullet: the evidence the case hid in a spot, and anything else clearly important (the murder weapon, the body, a wound, blood, something out of place). Some spots hide the case's evidence, the rest are ordinary. The prompt for what you notice can be edited under Settings → AI → **EDIT AI INSTRUCTIONS** → EXAMINE.

**Examine during daily life:** EXAMINE always works outside investigations too. It uses the same cursor and VN box, but what you notice is just flavour, never evidence. One or two spots in each room hide **Monocoins** (V3), found once. Each floor has one **hidden Monokuma** (DR2): finding one gives a few coins, and finding every one this chapter gives a bonus. The spots, coins and Monokumas are fresh each chapter; making a room's spots again keeps only the coins nobody took. The prompt can be edited under **EDIT AI INSTRUCTIONS** → EXAMINE IN DAILY LIFE. `/examine coins` lists where this chapter's coins and hidden Monokumas are (spoilers).

**Dorm rooms:** examining a classmate's room (or yours) uses their character card (or your persona), so the spots and what you notice fit them: a baseball star's room has a bat and a guitar case, the victim's room says it's theirs. Spots are made once per room per case; **REGENERATE** (below) makes them again.

While examine mode is open, the room's buttons step aside and the right-hand column shows **EXAMINING** (click to stop), **LOOK AT…** (type anything to examine, in the yellow bar; `/examine the window latch` does the same) and **ARRANGE** (the AI can't see the room's picture, so this shows where the spots are and lets you drag them onto the right objects; remembered for the room) and **REGENERATE** (makes this room's spots again, looking at other things; evidence you've found stays found, and if the AI doesn't answer the old spots stay; `/examine regenerate` does the same, and `/examine reset` just forgets them until next time). Right-click or Escape stops, or ends a line you're reading.

**Investigate With:** during an investigation the explore menu's **Tag Along** becomes **Investigate With**. When you examine something with a partner in the room, one of them reacts to it in the chat. Settings → Gameplay → **Investigation partners react** chooses when: when you find evidence (default), to anything you examine, or never. **Partner reactions show as** chooses how: a normal chat message (default), or **only in the VN box**, generated the same way (the partner's card and the chat) but shown like what you notice and never added to the chat.

**Case twists:** not every case is "one killer, one victim". With Settings → Gameplay → **Case twists** (Never / Sometimes / Often; Sometimes by default), Monokuma's plan can be one of the series' twists, never the same twist twice in a row:
- **Wrong victim:** the killer aims at someone else and the wrong person dies (Teruteru and the Imposter).
- **The attacker dies:** the victim attacked first, meaning to kill, and died in the struggle (Sayaka).
- **Two bodies:** a second body turns up during the investigation, with its own Monokuma File ("#N-2"). Walk into its room to find it. The trial is about the first victim.
- **Suicide:** the victim takes their own life or stages it (Sakura, Nagito). The vote's right answer is the victim.
- **Accomplice:** someone helps the killer, but only the killer is the blackened (Peko and Fuyuhiko).
- **Decoy:** someone tries to kill the victim and believes they did, but the real killer struck (a twist on Kaede).

Each person the twist involves gets their own private note (the accomplice, the decoy, the attacker, a second killer), and nobody else learns anything. The trial minigames and the vote follow the twist: Argument Armament against a decoy or an accomplice knows they aren't the blackened. The Case File editor has a **Case shape** select with the fields each twist uses, and shows the vote's answer. `/case shape double` (or any shape) replans the current case with that twist before the murder; `/case status` shows it.

**Motive kinds and foiled murders:** with Settings → Gameplay → **Motive kinds** on **Mixed** (the default), a motive isn't always an announcement. It can be **personal items**: everyone, you included, gets their own item with hidden contents (DR1's DVDs, V3's motive videos). Yours arrives as a package and goes in **Key Items** with what it shows, and each classmate only knows what's in their own. One item may turn out to be evidence and becomes a Truth Bullet once the body is found. Or it can be a **condition** that afflicts a few students (like Despair Disease) until the case closes. Every motive also has a **penalty** for when nobody kills by the deadline.
A planned murder can be **foiled**: if the killer or the victim is following you, or in the room with you, when its time comes, the attempt fails and moves to the next day or night before the deadline, and the killer knows it failed. If the deadline passes with no murder, Monokuma announces his penalty over the monitors, everyone reacts once, and the case is over (**averted**), so a new motive can come. A V3-style **time limit** ("everyone dies if nobody kills") asks you first: play it out in the roleplay, or have Monokuma relent with a new motive. Nobody is ever marked dead by it. EDIT MOTIVE edits the kind, the penalty, the time limit and your own item without spoilers; the Case File editor has everyone's items and who is afflicted. The penalty and relent notes are under **EDIT AI INSTRUCTIONS**. `/case foil` foils the murder now, `/case deadline` lets the deadline pass now, and `/case kind object|condition|announcement` replans with a new motive of that kind.

**The three-witness rule:** like the games, the body discovery announcement only plays once three people besides the killer (and any accomplice) have seen the body. Walking in alone plays the static shock and the phase readout shows **BODY FOUND**, but there's no announcement and no investigation yet. Classmates who are in the room, who come in (a shuffle, Call Student, someone tagging along) or who speak while you're there count as having seen it. When the third person sees it, the announcement plays and the investigation starts, and a **"Body Discovery Announcement"** Truth Bullet records who had seen the body, in order, including the killer. The killer is told who has seen it, so they can use the rule. A two-body case counts each body separately. Turn it off with Settings → Gameplay → **Body discovery needs 3 witnesses**. `/case witnesses` lists who has seen each body; `/case witnesses add <name>` adds someone.

**Witnesses:** the plan has people who saw or heard something. During the investigation each one privately knows what they saw, and tells it when you ask them about it (or when it comes up naturally); the first time, it becomes a **"<Name>'s Account"** Truth Bullet. Nobody else knows what a witness hasn't said yet, and the killer never gets a witness note about themselves. `/case status` shows who has told.

**The end of the investigation:** whenever you head into the Class Trial (Phase HUD, the Trial Grounds pin, the trial marker or `/startclasstrial`), Monokuma first announces that the investigation is over and everyone should gather at the red door, then the Trial Preparation music plays (if that playlist has tracks). It plays once per case. There's no requirement to have found everything first.

**The Class Trial:** the minigames that have a right answer are built from what really happened: **Hangman's Gambit** (the answer is a key word of the truth, never the killer's name), **Question Time** (the correct answer is true, the others false), **Question Truth** (prefers the bullets that matter), **Mind Mine** (true statements leading toward the truth) and **Argument Armament** (against the real killer, their excuses are lies and the final argument exposes what they did). The **vote**'s right answer is the real killer, so it no longer asks you who it is; after the vote the case is closed and remembers whether you got it right. **Non-Stop Debate, Mass Panic Debate, Scrum Debate and Rebuttal Showdown are left alone on purpose**, so a debate can still go the wrong way. Turn it all off with Settings → Gameplay → **Trial minigames use the case**.

**Evidence readout:** Settings → Gameplay → **Show key evidence found** (off by default) adds "EVIDENCE x/y" to the phase readout during an investigation: how many of the clues the case's plan hid have been found, by examining or a witness telling you. Evidence that turns up in the roleplay on its own isn't counted.

**Evidence on the map:** during an investigation every new Truth Bullet is pinned on the map next to the room you found it in, and the Monokuma File next to the crime scene. Deleting the bullet or swiping its message away removes the pin.

**Complicated cases:**
- **Public murders.** Some plans have the victim die during a gathering with others present (a séance, a party, a blackout), where nobody sees who did it. A foreshadowing moment sets the gathering up. On the murder day, while you're at the gathering with the victim, the AI is asked to play the gathering out and the death during it, and the body is found right there. If the murder's time passes without it, it still happens, and the body is found at once since everyone was there.
- **What the Monokuma File can't say.** A killer's trick can hide or fake the time of death, the cause or the injuries. The file then reports only what Monokuma can establish ("Unknown", a broad range, or what it appears to be). Only the killer's character is told the truth behind it.
- **File updates.** Changing the Monokuma File after it's been handed out (in the Case File editor, or with `/case file`) makes it a new revision: the Truth Bullet and the file screen follow, the screen says UPDATED, and a toast tells you.
- **Foreshadowing that didn't land.** After a reply that was asked to include a foreshadowing moment, a tiny hidden check asks whether it actually did. If not, the moment is offered again (up to 3 times) before it's set aside.
- **Murder in the room you're in.** If the murder happens in the room you're standing in, the body is found right away.
- **Older plans.** A case planned before the Monokuma File had details gets them filled in when the body is found.

**The Case File editor (spoilers):** **CASE FILE** at the top of the Truth tab. It asks before showing anything, and remembers your answer per save (**HIDE AGAIN** puts the gate back). Every part of the case can be edited: the motive, the killer and victim, when and how (hidden or public, with the gathering), the method and timeline, the body's room and scene, the Monokuma File and what it hides, the clues, the foreshadowing, the witnesses and the evidence found during the investigation. Changes apply from the next reply. **REGENERATE** has Monokuma plan the murder again while keeping the motive (before the murder only). **WRITE BY HAND** starts from a blank case, and offers to announce its motive when you save. **CLEAR** throws the case away, and **COMMIT MURDER** / **FIND BODY** move it along for testing.

**Faces:** when a motive is delivered (by Monokuma in person or over the monitors), everyone in the room with you switches to a negative sprite (fear, nervousness, sadness, disgust, anger…, or custom names like `scared`, `shocked`, `sad`), picked from the sprites they have. It lasts until their next line, like a pick from the expression picker. `/case faces` does it on demand to check it.

**Checking it works (spoilers):** `/case status` shows the whole plan, `/case lastraw` shows exactly what the AI sent back for the last plan (handy if a motive fails), `/case prompt` shows what the AI would be told for the next reply (`/case prompt Leon Kuwata` shows it as that character), `/case commit` runs the murder now, `/case discover` finds the body now, `/case file timeOfDeath Unknown` (or `cause`, `injuries`) updates the Monokuma File, and `/case clear` drops the case. Settings → Gameplay → **Case debug toasts** shows a toast each time the case does something.

The generation uses the AI Generation source in Settings, like the trial minigames. It doesn't stop SillyTavern's prompt inspector or your API logs from showing the plan, so don't look there if you want to be surprised.

### School Regulations
**Truth → RULES** (next to CASE FILE) opens the School Regulations, starting with rules close to Hope's Peak's (no leaving the school, nighttime is 10 p.m. to 7 a.m., sleep only in your own room, no violence against Monokuma or the cameras, the blackened graduates unless found out). Add, edit, delete or reset them; they're kept per save. With Settings → AI → **Share school regulations** on, the AI is told them outside Class Trials, so characters follow them and Monokuma enforces them. When Monokuma adds a rule in the story (`V3C| RULE_ADD: <rule>`) it joins the list, marked as his, with a **NEW SCHOOL REGULATION** toast; when someone breaks one (`V3C| RULE_BREAK: <name>`) a **SCHOOL REGULATION VIOLATION** toast shows and Monokuma is brought in if he's a host card. These markers only apply once the reply is finished; swiping the reply away doesn't take an added rule back (delete it from the list). New motive plans see the rules too. Edit the prompt under **EDIT AI INSTRUCTIONS** → SCHOOL REGULATIONS (`{{rules}}` is the numbered list).

**Light and grave rules:** each regulation in RULES is **LIGHT** or **GRAVE** (click to switch). Violence against Monokuma or the cameras is grave by default; rules Monokuma adds are light unless he says breaking them means death (`V3C| RULE_ADD: <rule> | grave`). Breaking a light rule brings Monokuma in to scold and threaten, with a one-time note for the next reply. Breaking a grave one is punished like Mukuro in the first game: with Settings → Gameplay → **Confirm grave punishments** on (the default) you're asked first, then the screen plays out like Mukuro's execution (two white flashes, pink blood splattering over the scene, a pink flood pouring down until everything is pink, then white), the student is marked dead, and the next reply narrates it. It ends on the white: **SHOW A CG** picks one of your backgrounds to fade in from it, or **CONTINUE**. Saying no gives a final warning instead. **Nobody has plot armor, you included:** if you break a grave rule and the punishment goes ahead, the splash plays, Monokuma's next reply narrates your death, and DR1's dot-matrix **GAME OVER** screen follows, with its sound. **UNDO** deletes the messages from the violation on and you live. **CONTINUE** goes on as someone else: pick the persona you play as. You can also take a living classmate's place: they leave the class roster, you choose whether they're **removed** from the group chat or **just muted** there, and besides your own personas you can play as a new persona made from their card. Their messages stay either way. The four notes (RULE MARKERS, RULE BROKEN, PUNISHMENT, FINAL WARNING) are under **EDIT AI INSTRUCTIONS**.

**Why a violation can go unnoticed:** the game only knows a rule was broken when the AI writes a hidden `V3C| RULE_BREAK: Name | number` line. The RULE MARKERS instructions go out with the other story markers. With Settings → Gameplay → **Catch unmarked rule breaks** on (the default), a reply that looks like one (someone hitting Monokuma or a camera) but has no marker gets one small hidden check, and the toast says "(caught by the rule check)". You can always report one yourself: **BROKEN…** next to a rule in Truth → RULES picks who broke it. `/rules break <name> 5` plays a violation of rule 5, and `/gameover` opens the GAME OVER screen.

**Checking it works:** `/rules prompt` shows exactly what the AI is told, `/rules add <text>` and `/rules break <name>` play the markers' effects, `/rules reset` restores the defaults, and `/rules` opens the list.

### Character Routines
**Social → ROUTINES** (in the CLASS ROSTER header) sets where each living classmate usually is during the **daytime** and at **night**: add rooms with **+ room**, remove them with ×, or **CLEAR** a row. **SUGGEST FROM CARDS** asks the AI once (hidden) to fill everyone who has no routine yet from their cards and Ultimates; routines you set by hand are never overwritten. When time passes (Pass Time, Go to Sleep, Reshuffle), each classmate with a routine for that time of day turns up in one of their rooms most of the time (about 70%); otherwise, or when their rooms aren't on the current floor, the random shuffle stands. People tagging along stay with you, and dorm rooms never take visitors. A new motive's murder plan builds its alibis, witnesses and timeline on the routines.

**Mysteries of the world:** besides each chapter's murder, there's a truth behind the whole killing game. With Settings → Gameplay → **Mysteries of the world** on (the default), a NEW GAME quietly writes it with one hidden AI call (from the cast, the map and your lorebook): a **mastermind** among your classmates, their goal, what happened outside, and secrets that come out chapter by chapter:
- **Secret files** are hidden in rooms. Examine the room in daily life once their chapter comes. A chapter's file is often on a floor that just opened.
- **Flashback Lights** (Settings → Gameplay → **Flashback Lights**, optional): at a chapter's start Monokuma leaves one in your Key Items. **USE FLASHBACK LIGHT** in the phase readout's menu plays a white flash and a memory that comes back. Turned off, those secrets are hidden in rooms instead.
- **Monokuma** lets a secret slip over the monitors when a chapter starts.
- **The final truth** comes out at the final trial.

Truth → **WORLD** lists what's been uncovered, without spoilers; everyone knows it, and the AI is told (`[WHAT EVERYONE NOW KNOWS]`). The whole truth is behind a spoiler gate there, editable like the Case File, with **DRAFT WITH AI**. The mastermind's character gets a subtle private note. Stamping the right person **MARK AS MASTERMIND** in Social once the final chapter has come brings the final truth out. From the **Final chapter** (Settings → Gameplay, chapter 6 by default) or the epilogue, **START FINAL TRIAL** in the phase readout's menu runs a Class Trial with no victim: its minigames follow the truth of the world and the vote names the mastermind. It ends with a **HOPE / DESPAIR** choice, written into the chapter journal, with Happy or Sad music. The drafting prompt is under **EDIT AI INSTRUCTIONS**. `/world status` shows it all (spoilers), `/world draft` writes it, `/world reveal [id]`, `/world chapter [n]`, `/world flashback`, `/world final`.

**New floors:** when a chapter change opens a floor (floors get their chapter in the map editor), Monokuma announces it over the monitors, and the Phase HUD menu's hint shows an **EXPLORE** checklist of its rooms, "EXPLORE 2F (1/5): Library, Pool, …", until you've walked into each one. It's only a guide: nothing waits on it. `/newfloors` lists the checklists and the chapter-gated floors; `/newfloors open 2` opens chapter 2's floors now.

**Rooms closed at night:** some rooms lock at night, like the dining hall in the games. Hope's Peak's **Cafeteria** and **Kitchen** do by default; tick or untick **Closed at night** in any pin's editor (dorm rooms too). At night they stay in Move To and on the minimap, greyed out and marked "Closed at night", and nobody is shuffled or routed into them. If you're still inside at the night announcement, Monokuma shoos you (and whoever's following you) out to the floor's hub, shown in the VN box. The murder planner is told which rooms are locked at night for its alibis, and the School Regulations prompt names them. `/rooms closed` lists them and whether they're closed right now.

**Group events:** get-togethers in daily life. A classmate can propose one in the roleplay (the AI writes a hidden `V3C| EVENT` line once others agree), you can plan one with **PLAN EVENT** in the Phase HUD menu, and with Settings → Gameplay → **Classmates plan events** on **Sometimes**, a hidden call some mornings has a classmate propose one. **Social → EVENTS** (next to ROUTINES) lists what's coming up, with **ATTEND** and **CANCEL**. When an event's time comes, everyone invited (or everyone) gathers in its room; if you're attending, a toast offers **GO**. Replies there are told the event is happening, and everyone knows what's planned. A room closed at night can't hold a night event. The murder planner sees upcoming events, so a public murder's gathering can be one of them (its room and time are then the event's). Both prompts are under **EDIT AI INSTRUCTIONS**. `/events` lists them, `/events add Title | room | Day 3 night | Host` adds one, `/events propose` runs the morning call now.

**Checking it works:** `/routines status` lists everyone's routine rooms, the time of day the shuffle uses and which rooms it can use right now.

### Character Introductions
Character Introductions takes a character's `neutral` sprite and renders them on an animated background, grabbing their `name` and `ultimate` values. Commenced through the `/introduce` command.

### Body Discovery

Body Discovery Announcements take a SillyTavern BG and animates randomly over it, using shaking and static effects to create tension. Alternatively, you can create your own, more cinematic Body Discovery CG's in the Settings panel. Commenced through the `/bodydiscovery` command.

### Class Trials

Class Trials are commenced once the user is in a Group Chat and either uses the `/startclasstrial` command, or clicks the blue Trial Grounds pin to access the Class Trial preparation screen. After beginning, the current Group Chat will be converted into a Class Trial Chat. Class Trials are composed of an `objective`, a current `topic`, and a list of `suspects` that grows as the chat continues.

To make someone reply during a trial, use the **Speak** row in the Trial Panel: one chip per living, unmuted classmate, then the hosts (Monokuma and the others, in gold), plus **Anyone**, which lets the chat pick. Click a name and they reply, with no need to open SillyTavern's group panel and press their talk button. The chips lock while a reply is being written. Click the **Speak** heading to fold the row away; it stays folded between trials.

Supplied in this extension are a wide array of minigames, including:

- **Non-Stop Debates (NSD):** Using LLM generation, the characters will provide statements that can contain Weak Spots - Using a Truth Bullet on these Weak Spots will preformat your next response to build the flow of the conversation. Commenced either via the UI, or through the `/nonstopdebate` command.
- **White Noise and the timer (NSD and MPD):** Space over a White Noise piece fires the silencer; each piece you break gives you **+1.5 s** on the debate timer, and a Truth Bullet fired into one costs **−1.5 s** on top of the heart (a green or red tag floats up from the timer). Holding Left Shift (Concentration) reveals a **V-Point** on the weak point in both debates; hitting it is a V-Refute.
- **Mass Panic Debates (MPD):** Also using LLM generation, three characters will talk simultaneously in a frantic debate - Again, using a Truth Bullet on a Weak Spot will preformat your next response. Commenced either via the UI, or through the `/masspanicdebate` command.
- **Interjections (INT) & Rebuttal Showdown (RBS):** Be surprised as a character interrupts your message! Clash against this single character in a one-on-one debate, using the same LLM generation and preformatting as before. Commenced either via the UI, or through the `/interjection` and `/rebuttalshowdown` command.
- **Scrum Debates (SCD):** Splits the group into two teams based on emotion, where the opposition will present an opposing theory; completing a Scrum Debate will align all the characters on your team in terms of thinking and preformat your next response.  Commenced either via the UI, or through the `/scrumdebate` command.
- **Argument Armament (AA):** Acts as a 'boss fight' of sorts against a character; this is purely for roleplay purposes, but rewards Monocoins. Commenced either via the UI, or through the `/argumentarmament` command.
- **Hangman's Gambit (HMG):** Presents a term or sentence that is critical to the current Class Trial, and tasks the user with solving it by matching letters in order. Commenced either via the UI, or through the `/hangmansgambit` command.
  - **Three versions,** picked by Settings → Trials → Minigames → **Trial minigame style** (*Follow text box style* by default: Trigger Happy Havoc plays DR1's, Goodbye Despair DR2's, Killing Harmony and Classic V3's):
    - **DR1:** your character's black silhouette in a starfield. Letters form at the head as spinning sigils, then drift outward as red, yellow and orange balls. Shoot the letter for the glowing blank with a click or Space; a few letters are filled in from the start, and **Letters Left** counts the rest. A wrong letter costs a heart of Influence and 3 seconds. HELP (or H) shows the question.
    - **DR2 (Improved):** a blue grid where every letter is a spinning gem with its own shape and colour, drifting in from the edges. Two of the same letter touching merge into a big gem; click it to fill the next blank. Different letters touching explode and cost Influence. Click a small letter to put it in your **Stock**, and click again to send it back out where you aim, ideally onto its twin. Right-click or X destroys a big gem. The score, the Influence and Focus bars and **Display Question** (or Tab) are along the top.
    - **V3:** spheres in the dark under a spotlight; pair two of the same letter in your Stock.
  - DR1 and DR2 answers can be a short phrase (up to three words, like CHESS PIECE or UNDER THE FLOOR); V3's stay one word. Hold Shift to concentrate in all three. The puzzle prompt is editable under Settings → AI → **EDIT HANGMAN'S GAMBIT PROMPT**.
- **Logic Dive (LGD):** DR2's board ride through your own mind. You ride down a neon tube of glowing panels in deep space; it opens into half-pipes and narrow strips over the void, with gaps to jump and yellow boost pads. At each of the three questions the tube splits into one branch per answer: line up with the right one (it turns orange) and ride into it. A wrong branch breaks off and costs 10 seconds and a piece of your LIFE heart; a fall costs 5 seconds. ←/→ or A/D steer round the tube, Space jumps, Shift brakes (touch: on-screen buttons). The AI writes the questions from the trial so far (the case truth keeps the right answers right). Commenced either via the UI, or through the `/logicdive` command. The prompt is editable under Settings → AI → **EDIT LOGIC DIVE PROMPT**, its AI source has its own setting (**Logic Dive**, next to Mind Mine's), and its music is the **LOGIC DIVE** playlist in the trial BGM tracks. The skills Shred Guitar, Clock Up, Maneuver and Moonsault tune it. It ends like a Non-Stop Debate: the screen shatters and "Complete!" is painted on in the same brush lettering as "Break".
- **Psyche Taxi (PST):** V3's drive through your own mind. You drive a yellow convertible down a two-lane road and through glowing **letter cubes**; each one fills in a few letters of the question at the top (pink boxes that fill with white letters, then turn gold when the question is complete). Hitting the road edge or one of the translucent purple cars slows you and costs **Influence** (the pink arc on the speedometer). When the question is complete it's **Thinking Time**: passengers stand across the road under pink answer labels, and you drive into the one holding the right answer to pick her up. A wrong passenger costs Influence and 10 seconds. Each question has its own scene (a neon city at night, a desert at noon, a synthwave sunset), and NEXT QUESTION signs lead from one to the next. ←/→ or A/D steer, ↑/W/Space accelerate, ↓/S/Shift brake (touch: on-screen buttons, the gas held for you). The AI writes the questions from the trial so far (the case truth keeps the right answers right). Commenced via the Trial Panel's **Start Psyche Taxi** or the `/psychetaxi` command. The prompt is editable under Settings → AI → **EDIT PSYCHE TAXI PROMPT**, its AI source has its own setting (**Psyche Taxi**), and its music is the **PSYCHE TAXI** playlist in the trial BGM tracks. The skills Clear Mind (more letters per cube), Twin Six (a better car) and Spacewalk (half the crash cost) tune it. It ends with one band per phase, GOT IT, and the screen shattering into COMPLETE. The figures you drive into are generic people drawn in code (never your class's sprites). **Thinking Time** is a neon sign that starts unlit and switches on; a wrong answer shows a black spiky **Miss** over a red ink splat; every cue has its own sound (engine, countdown, letter cubes, tyre squeal on the road edge and hard braking, running over a figure, Good, Miss, the phase bands), kept in `assets/classtrial/minigames/`.
- **Question Truth (QTT):** Gets your LLM to generate a question revolving around the current Class Trial that has an associated Truth Bullet answer. Can help you figure new branches of discussion. Commenced either via the UI, or through the `/questiontruth` command.
- **Question Time (QTM):** Gets your LLM to generate a four-answer question revolving around the current Class Trial that has a definitive answer. Can help you figure new branches of discussion. Commenced either via the UI, or through the `/questiontime` command.
- **Suspect Choosing (SCC):** Single out a suspect to direct the flow of the conversation towards them. Commenced either via the UI, or through the `/suspectchoosing` command.
- **Closing Argument (CLA):** Danganronpa V3's comic finale, with V3's look: the "Closing Argument" title card, the blue PAGE band with page thumbnails, the comic page in perspective, the STOCK arrow, the PANEL card and its name box, hearts and TIME. The AI rebuilds the whole crime as a comic (from the case file, the Truth Bullets and the trial so far), one page per moment of the crime, each with a pink blank and a question ("What was used as a partition in the piranha tank?"). Pick the right panel from the **Stock** on the left (↑/↓ or the wheel; the PANEL card in the bottom-left is the one you hold) and throw it in with **Enter**, a click or a drag; turn pages with **Q/E** or ←/→ (the game's own keybinds, like E for the expression picker, are off while it runs). A right panel turns pink with a check under a red ring; a wrong one breaks a heart and flies back. Some panels are **locked** in chains ("In 4 more right answer(s), the lock will be released."). Run out of hearts or time and you can retry.
  - **Panel art:** by default each panel is composed from what the game has: room backgrounds (the map pins'), character sprites (the culprit as a black silhouette until the finale) and Truth Bullet pictures, with a caption. With Settings → Trials → Closing Argument → **Panel art: Image generation**, SillyTavern's Image Generation extension draws each panel instead (a style prefix is editable); any panel that fails keeps the composed art.
  - **The explanation:** once the comic is complete it plays back full screen, page by page, panel by panel, with sound effects lettered on the panels, ending on the culprit's face, the shatter and "COMPLETE". You choose how it's explained (a screen asks each time, preselected from Settings → Trials → Closing Argument → **The explanation**; tick "Don't ask again" to skip it):
    - **I'll explain it:** you narrate. A line at the bottom takes your words; Enter shows the next panel and turns the page after the last one. Nothing is posted: the class gets a short note of what you said (one quick hidden call shortens it) for the next few replies, and it's your turn to speak.
    - **I'll explain it (as my message):** the same, but everything you said is sent as your message.
    - **Let it play out:** the comic's own narration is typed below (AUTO, or click to advance); then a short note of it, and your turn.
  - Commenced from the trial's controls (**Start Closing Argument**, before Voting Time) or with `/closingargument`; `/closingargument test` plays a built-in sample case.
- **Pull-in to you:** when a Truth Bullet ends a debate, a Truth Blade ends a Rebuttal Showdown, or the Closing Argument is complete, the courtroom comes out of black on a high, wide shot from across the room and the camera pushes in to your character (3D courtroom; the 2D stage zooms in the same way). Turn it off with Settings → Trials → Closing Argument → **Pull-in to you after a win**, or replace it with a camera move of your own tagged **Pull-in to the player** in the camera move editor.
- **Voting Time (VTT):** Vote for your choice of suspect. Your other characters will vote too, with the one choice with the most votes being the submitted suspect; if you get it right, fantastic! But if you get it wrong... Commenced either via the UI, or through the `/votingtime` command.
- **Punishment Time (PTT):** Play either an MP4 video, or a custom-made Punishment Time CG to show off the retribution your suspect will face! Commenced either via the UI, or through the `/punishmenttime` command.
 
### Progression and currencies
- **Monocoins** and **XP** are awarded from core actions (for example obtaining Truth Bullets and social progress events).
- **Trust Fragments** are granted on social rank-up and spent in the skill shop.
- Player progression displays **Level** and **XP bar** in the Monopad top bar.

### AI generation
- **Main API Connection** (uses your normal SillyTavern generation flow), or
- **OpenRouter (Direct)** with optional model override and connection test.
- OpenRouter key is session-only by default unless “Remember key” is enabled.

## V3C trigger format (chat parsing)
The extension scans assistant messages for these patterns.

**You don't have to teach the AI these yourself.** With **AI INSTRUCTIONS** on (Settings → AI), the extension adds the rules to the prompt itself and sends only the ones that fit the current phase: evidence markers during investigations, trust markers outside Class Trials, and the investigation-start and announcement markers during daily life. With **Share trust levels** on, it also tells the AI how much each character in the chat trusts or distrusts you (hosts like Monokuma are never included). Edit each block from the same setting. It's on for new players. If you're updating and already pasted the rules from `v3c-marker-prompts/prompts.txt` into your preset, a toast offers to turn it on; remove the pasted rules when you do. The extension warns you if both are active.

- `V3C| TB: <title> || <description>`
- `V3C| SOCIAL: <name>`
- `V3C| SOCIAL_UP: <name>`
- `V3C| SOCIAL_DOWN: <name>`
- `V3C| SOCIAL_DROP: <name> | <2-5>` (loses that many ranks at once; can run past Trust 1 into distrust)
- `V3C| SOCIAL_BREAK: <name> | <1-10>` (trust shatters straight into that level of distrust; someone already in distrust sinks that much further)
- `V3C| INVESTIGATION_START` (plays the Investigation Start banner/sfx and shows a toast with UNDO; with AI INSTRUCTIONS off, it also tries to enable an `Investigation Time` toggle in your current preset)
- `V3C| TRIAL_START` (opens the Class Trial menu, which asks before the trial begins)
- `V3C| BODY_DISCOVERY` (plays a separate static/shake body discovery cutscene using `assets/sfx/etc/despairnoise.mp3`)
- `V3C| DAY_ANNOUN`, `V3C| NIGHT_ANNOUN`, `V3C| BDA` (play Monokuma's daytime, nighttime or body discovery announcement; they don't change the day or phase)
- `V3C| RULE_ADD: <rule>` (Monokuma adds a School Regulation)
- `V3C| RULE_BREAK: <name> | <rule number>` (someone broke a School Regulation; Monokuma is brought in, and a grave rule is punished by death)

### Swipes, deletes and edits
What a message did is remembered per save: Truth Bullets, trust changes, gift reactions, the Monocoins, Trust Fragments and XP that came with them, and an investigation it started. Swiping that message away, deleting it, or editing its markers out takes all of that back, and a toast lists what was undone. Swiping back to it applies it again. Edits that keep the markers change nothing. Truth Bullets and trust changes only land once you've read their message through in the VN box (clicked past its last bit, or moved on to a later line); with the VN box off they apply straight away.

### Examples
```text
V3C| TB: Bloody Handprint || Found on the west hall window.
V3C| SOCIAL: Kyoko Kirigiri
V3C| SOCIAL_UP: Aoi Asahina
V3C| SOCIAL_DOWN: Byakuya Togami
V3C| SOCIAL_DROP: Toko Fukawa | 3
V3C| SOCIAL_BREAK: Leon Kuwata | 4
V3C| INVESTIGATION_START
V3C| TRIAL_START
V3C| BODY_DISCOVERY
```

## Typical usage flow
1. Roleplay/investigate in chat.
2. Let the extension give the AI the V3C rules (AI INSTRUCTIONS), or put them in your own prompt template.
3. Open Monopad to review Truth Bullets and Social updates.
4. Spend rewards in Gifts & Skills and use gifts in conversations.
5. Partake in Class Trials and advance the story


## Settings reference

### Audio
| Setting | Type | Default | Description |
|---|---|---|---|
| **Monopad Volume** | Slider (0–100) | 50 | Master volume for all Monopad UI sounds and SFX |
| **Monopad Jingle** | Toggle | On | Plays the startup jingle when the Monopad is opened |
| **Announcement Volume** | Slider (0–100) | 65 | Volume for Monokuma's announcement voice lines |
| **Announcement Voice Language** | EN / JP | JP | Language used for Monokuma's spoken announcements |
| **Trust Ceremonies** | Toggle | On | Plays a ceremony sequence when a trust rank milestone is reached |
| **Truth Bullets** | Toggle | On | Plays the Truth Bullet obtain animation when one is discovered in chat |
| **MonoMono BGM Volume** | Slider (0–100) | 40 | Volume for the MonoMono machine background track |
| **Play BGM in Assistant Chat** | Toggle | Off | Keeps phase BGM playing outside of group chats |
| **Dynamic Songs** | Toggle | Off | When on, the extension majority-votes the latest sprite of every living character in the current scene (group-chat portraits, or overworld room if portraits are not up) and plays a matching mood track. Only replaces daytime / nighttime / investigation BGM — shop, map-pin BGM, class trials, and minigames are left alone. Neutral and unknown sprites are ignored. Ties keep the current mood if it is still tied for first, otherwise fall back to phase BGM. The media player list button opens assigned songs filtered by mood or phase. SCAN on the player re-reads current sprites and forces a mood change. |
| **Mood Scan Toast** | Toggle | Off | After SCAN, shows a themed HUD toast with sprite vote counts and the track that started playing. |
| **BGM Tracks** | File multi-select | — | Assign audio files to each game phase or mood. Available phases: Title, Shop, Daytime, Nighttime, Investigation, Trial General, Trial Preparation, Non-Stop Debates, Mass Panic Debates, Scrum Debates, Hangman's Gambit, Rebuttal Showdown, Interjection, Suspect Choice, AA Phase 1/2/3. Moods (used by Dynamic Songs): Happy (joy, excitement), Sad (sadness, grief), Dramatic (realization, surprise), Tense (fear, nervousness), Angry (anger, disgust), Romantic (love, embarrassment). A track can belong to both a phase list and a mood list. |
---

### Display
| Setting | Type | Default | Description |
|---|---|---|---|
| **CRT Effects** | Toggle | On | Applies a CRT scanline filter over the Monopad UI |
| **CRT Intensity** | Slider (0–100) | 35 | Controls the strength of the CRT scanline filter |
| **Boot Animations** | Toggle | On | Shows the startup animation sequence when SillyTavern loads |
| **Title Screen** | Toggle | On | Shows the title screen when SillyTavern loads. `/title` opens it any time |
| **Setup Reminder** | Toggle | On | The title screen's SETUP glows while something the game needs isn't set up (sprites, Ultimates and room backgrounds don't count), and NEW GAME / CONTINUE suggest checking it first |
| **Return to Title** | Button | — | Closes the Monopad and opens the title screen |
| **Hide Truth Bullet Images** | Toggle | Off | Hides thumbnail images on Truth Bullet entries in the Monopad |
| **Hide Gift Images** | Toggle | Off | Hides thumbnail images on gift and inventory entries |
---

### Customize
| Setting | Type | Default | Description |
|---|---|---|---|
| **Visual Novel Mode** | Toggle | Off | Enables VN-style character sprite and text presentation in chat |
| **Text Box Style** | Picture picker | Classic | How the VN text box looks: Classic (the original box), Trigger Happy Havoc, Goodbye Despair or Killing Harmony. The game styles change colour at night and during investigations. Also picked during NEW GAME |
| **Daily / Deadly Life Dynamic Themes** | Toggle | On | Automatically switches the UI theme based on daytime, nighttime, or investigation state |
| **Class Trial Podium** | DEFAULT / CUSTOM | Default | Use the built-in lectern sprite or upload a custom replacement image |
| **Hide Hope's Peak Branding** | Toggle | Off | Unlocks Announcement Customization — replace default announcement images, voice lines, and text for Daytime, Nighttime, and Body Discovery announcements |
| **SillyTavern's bar style / position** | CAPSULE / CLASSIC, TOP / LEFT | Capsule, Top | Restyles SillyTavern's top bar as a rounded capsule of grey outlined icons, along the top or down the left edge. With auto-hide on it slides in when you point at its edge |
| **Keybinds** | Key or mouse button | See below | Rebind or clear (Backspace) each action. Keybinds never fire while you type. Defaults: right click shows SillyTavern's bar, M the Monopad, L the transcript, E the expression picker, H hides the interface |
---

### Gameplay
| Setting | Type | Default | Description |
|---|---|---|---|
| **Sprite Click Gifts** | Toggle | Off | Overworld sprite clicks open a gift picker for that character instead of starting a 1-on-1 or cluster chat. They answer right away in the VN box (nothing is written to the chat). Talk to the Room / Grab Group Members still open chats when Single-Chat Overworld is off. |
| **Tell the AI about gifts** | Toggle | On | Gift replies only play in the VN box. With this on, the next story reply gets a one-time hidden note about the gift so the characters remember it. |
| **Single-Chat Overworld** | Toggle | Off | Explore the overworld without leaving your open group chat. Sprites cover the chat UI; the VN talk box and send box stay usable. Who is standing in the current room is unmuted (present) via SillyTavern group mute; everyone else is muted so they will not hear or auto-reply. Requires the [Presence](https://github.com/leandrojofre/SillyTavern-Presence) extension for per-character memory. View conversation and the minimap only show who is in the current room. Explore brings the overlay back. Call Student warps selected students into the room. Sprite clicks do not open new chats (Sprite Click Gifts still gives a gift). Class trials are unchanged. |
| **Share school regulations** | Toggle | On | Tell the AI the School Regulations (Truth → RULES) outside Class Trials, with the RULE_ADD and RULE_BREAK markers. Edit the prompt under EDIT AI INSTRUCTIONS → SCHOOL REGULATIONS. |
| **Room Context Prompt** | Toggle + editor | Off | When on, chat completions receive a short system prompt with the current room (`{{room}}`) and living occupants (`{{characters}}`, or `none`). Cleared during class trials and when no location is set. Edit or reset the template from the same row. |
---

### 3D
| Setting | Type | Default | Description |
|---|---|---|---|
| **3D rooms while exploring** | Toggle | Off | Rooms with a 3D model are shown in 3D: drag to look around, WASD in hallways, click a door to go in. Rooms without a model keep their 2D background. Below it: room model imports (.zip/.glb), **Import from game…** (see *Rooms from your game*), shared dioramas and the 3D sliders. |
| **3D Class Trials** | Toggle | Off | Trials take place in a 3D courtroom instead of the 2D panorama. The same switch as the NEW GAME 3D step and the trial Controls Panel; the courtroom model is chosen there. |
| **Camera moves** | Editor | — | Your own 3D courtroom camera moves (debate intros, Nonstop Debate shots, talk-phase framings), made with keyframes and previewed live. Import / export as JSON. |
---

### FX
| Setting | Type | Description |
|---|---|---|
| **Expression VFX / SFX** | Configure button | Opens a dialog to assign visual effects and sound effects to individual character emotions |
| **Body Discovery Cinematics** | Configure button | Create and manage custom Body Discovery CG sequences used by `/bodydiscovery` |
| **Execution Cinematics** | Configure button | Create and manage custom execution cinematic sequences used by `/punishmenttime` |
---

### Progression
| Setting | Type | Default | Description |
|---|---|---|---|
| **Reward Difficulty** | Easy / Normal / Hard | Normal | Controls how generously Monocoins and XP are awarded for actions |
| **Reset Level Data** | Button | — | Resets player level, XP, and skill points to starting values |
| **Reset Time Data** | Button | — | Resets the in-game time and day tracker |
| **Reset Chapter Data** | Button | — | Resets the chapter counter to PROLOGUE |
---

### AI Generation
| Setting | Type | Default | Description |
|---|---|---|---|
| **Generation Source** | Main API / OpenRouter | Main API | Which provider to use for all LLM generation within the extension |
| **OpenRouter Model** | Text input | `google/gemini-2.5-flash` | Model ID to use when OpenRouter is selected |
| **OpenRouter API Key** | Password input | — | Your OpenRouter API key — session-only unless Remember Key is enabled |
| **Remember Key on This Device** | Checkbox | Off | Persists the OpenRouter API key across sessions |
| **Test Connection** | Button | — | Sends a test request to verify your OpenRouter key and model are working |

## Commands

### Utility

---

#### `/bodydiscovery`
Plays the body discovery static/shake vignette, then the Body Discovery announcement, then triggers Investigation mode and switches to the Investigation theme.

| Option | Required | Default | Description |
| --- | --- | --- | --- |
| `bg` | No | — | Background image to switch to under the static effect (partial name match) |
| `cinematic` | No | — | Name of a configured Body Discovery cinematic to play instead of the default sequence |
---

#### `/punishmenttime`
Plays the execution cinematic for the named character, then marks them as dead in the Monopad roster.

| Option | Required | Default | Description |
|---|---|---|---|
| `name` | **Yes** | — | Character name — must match both a configured execution cinematic and a registered character |
---

#### `/title`
Opens the title screen, even when the **Title Screen** setting is off.

#### `/introduce`
Shows a 4-second character introduction screen for the current SillyTavern speaker.

| Option | Required | Default | Description |
|---|---|---|---|
| `ultimate` | No | Auto-detected from lorebook | Overrides the Ultimate title shown on the card (e.g. `ultimate=Gymnast`) |
---

#### `/nextchapter`
Advances the Chapter counter one step to a maximum of 9 Chapters: `PROLOGUE → CHAPTER 1 → … → CHAPTER 9`.

#### `/epiloguechapter`
Sets the Chapter display to `EPILOGUE`.

#### `/passtime`
Triggers the nighttime announcement, shows a Night Time Start banner, and switches to the Night theme.

#### `/gotosleep`
Advances to the next day, plays the daytime announcement, shows a Free Time Start banner, and switches to the Day theme.

#### `/endinvestigation`
Ends the current investigation and returns to daytime or nighttime. Truth Bullets are kept, and the `Investigation Time` preset toggle is switched back off.

#### `/undophase`
Undoes the last phase change: an investigation starting or ending, passing time, or sleeping.

#### `/endtrial`
Immediately ends the current Class Trial and clears all persistent trial states.

---

#### `/givetruthbullet`
Manually adds a Truth Bullet to the Monopad. You can add an image to the Truth Bullet via the Truth Bullet Monopad tab.
| Option | Required | Default | Description |
|---|---|---|---|
| `name` | **Yes** | — | Truth Bullet title — quote if it contains spaces: `name="Bloody Knife"` |
| *(unnamed)* | **Yes** | — | The Truth Bullet description (everything after the named args) |
---

#### `/setclasstrialgoal`
Sets the overall objective text shown in the Trial Context panel.
| Option | Required | Default | Description |
|---|---|---|---|
| *(unnamed)* | **Yes** | — | The goal text, e.g. `/setclasstrialgoal Who killed Byakuya?` |
---

#### `/suspectchoosing`
Opens the character selection screen to single out a suspect and direct the flow of conversation toward them. Navigate with arrow keys, confirm with Enter. No options.

---

#### `/votingtime`
Spins the class trial vote roulette. A correct guess awards XP; an incorrect one triggers failure.
| Option | Required | Default | Description |
|---|---|---|---|
| `guess` | **Yes** | — | The character that was voted for (partial name match) |
| `result` | No | Random | The actual blackened character — omit to pick randomly |
---

### Minigames

Note that in each Minigame, a `step` or `dialogue` is referred to as a `scenario`. For instance, `"But that's Kaede's lie, isn't it?"` would be `one scenario`.

---

#### `/nonstopdebate`
Force-starts a Non-Stop Debate with manually provided lines. Each line supports `[[weak spot]]` and `((agreement))` markup. Like the other debug debates below, it ignores the Danganronpa-like rules, so no answer is decided and any Truth Bullet works on any weak point.
| Option | Required | Default | Description |
|---|---|---|---|
| `s1-q` … `s8-q` | At least one | — | Dialogue lines for sections 1–8 |
| *(unnamed)* | — | — | Shorthand for a single-line debate |
---

#### Non-Stop Debate test commands
`/startNonStopDebateTest` (24 stubbed lines), `/startNonStopDebateTestSmall|Medium|Large|ExtraLarge` (4, 9, 14 or 20 lines) and `/nonstopdebatetest speakers=<1-8> lines=<1-4> whitenoise=1` (each line a different expression; `whitenoise=1` adds White Noise to every weak-point line, to try the silencer and its +1.5 s). All of them ignore the Danganronpa-like rules for that debate.

---

#### `/masspanicdebate`
Starts a Mass Panic Debate with up to 8 scenarios. Each scenario requires all three columns; mark the weak spot in one column with `[[brackets]]`.
| Option | Required | Default | Description |
|---|---|---|---|
| `sc1-c1-q` … `sc8-c3-q` | At least one full scenario | — | Dialogue text for scenario N, column 1–3 |
| `sc1-c1-speaker` … `sc8-c3-speaker` | No | Auto | Speaker name for each column |
---

#### `/interjection`
Plays the rebuttal interjection cinematic and switches BGM to `New Classmates of the Dead`. After the cinematic the interjecting character immediately replies.
| Option | Required | Default | Description |
|---|---|---|---|
| `character` | No | Last speaker | Character name for the interjection sprite |
---

#### `/rebuttalshowdown`
Starts a default-size Rebuttal Showdown — Cut through scrolling statements with slashes, then land the correct Truth Blade on the weak point. No options.

Also available as sized variants with configurable statements:
| Option | Required | Default | Description |
| --- | --- | --- | --- |
| `opponent` | No | Last speaker | Opponent character name |
| `player` | No | Taken from Prome's current player character profile | Player character name |
| `s1-q` … `sN-q` | No | — | Statement phrases (auto-split into scroll chunks) |
---

#### `/closingargument`
Starts the V3 Closing Argument from the current trial: the comic, its playback, the pull-in to you and your closing argument.

| Option | Required | Default | Description |
| --- | --- | --- | --- |
| `test` / `playback` | No | — | `test` plays a built-in sample comic (no AI call); `playback` shows only the sample's playback |
| `art` | No | The setting | `composed` or `imagegen` (SillyTavern Image Generation) |
| `hearts` | No | 5 | Hearts |
| `time` | No | 40 s per page | Time limit in seconds |

`/trialpullin` plays the pull-in to the player on its own (debug).

---

#### `/scrumdebate`
Starts the Scrum Debate minigame. The group splits into two teams; debunk each opposing claim with the correct Truth Bullet, then win the final tug-of-war to conclude.

---

#### `/argumentarmament`
Starts a Argument Armament boss-fight sequence against the current speaker character. At least one `dialog` line is required.
| Option | Required | Default | Description |
| --- | --- | --- | --- |
| `dialogA` … `dialogK` | At least one | — | Up to 11 dialogue lines displayed during the encounter |
| `enemyHp` | No | `100` | Enemy starting HP |
| `playerHp` | No | `100` | Player starting HP |
| `phases` | No | `3` | Number of phases (1–3) |
| `nSolution` | No | — | Answer word for the North direction prompt |
| `sSolution` | No | — | Answer word for the South direction prompt |
| `eSolution` | No | — | Answer word for the East direction prompt |
| `wSolution` | No | — | Answer word for the West direction prompt |
| `finalSolution` | No | — | Final answer word (shown uppercased), I.E. `Meat on the Bone` |
| `finalSolutionQuote` | No | — | Quote line accompanying the final solution, I.E. `Where would I hide a skewer?!` |
| `bg` | No | — | Background image to display (partial name match) |
---

#### `/hangmansgambit`
Starts a Hangman's Gambit in the DR1, DR2 or V3 version (see Class Trials above). `/hangmansgambit test` plays a sample puzzle.
| Option | Required | Default | Description |
|---|---|---|---|
| `question` | Yes, unless `test` | — | Title or prompt shown to the player |
| `answer` | Yes, unless `test` | — | The word or phrase to find |
| `style` | No | the setting | `dr1`, `dr2` or `v3` |
| `time` | No | `120` | Time limit in seconds (at least 120; skills can change it) |
| `health` | No | `7` | Health (V3) or Influence (DR1, DR2) |
| `difficulty` | No | `2` | Difficulty 1–5: letter speed and how many letters are on screen |
---

#### `/logicdive`
Starts a Logic Dive (see Class Trials above). `/logicdive test` plays DR2 Chapter 2's three questions.
| Option | Required | Default | Description |
|---|---|---|---|
| `q1`, `q2`, `q3` | Yes, unless `test` | — | The questions, in order (1 to 3) |
| `a1`, `a2`, `a3` | With each question | — | 2–4 answers split by `\|`, the right one starting with `*`, e.g. `a1="*Before Hiyoko arrived\|After Hiyoko arrived"` |
| `time` | No | `240` | Time limit in seconds (skills can change it) |
| `life` | No | `5` | Falls you can take |
| `seed` | No | random | The same course every time |
---

#### `/psychetaxi`
Starts a Psyche Taxi (see Class Trials above). `/psychetaxi test` plays a sample case's three questions.
| Option | Required | Default | Description |
|---|---|---|---|
| `q1` … `q4` | Yes, unless `test` | — | The questions, in order (1 to 4) |
| `a1` … `a4` | With each question | — | 2–4 answers split by `\|`, the right one starting with `*`, e.g. `a1="*2\|1\|3\|4"` |
| `time` | No | `420` | Time limit in seconds (skills can change it) |
| `life` | No | `5` | Influence |
| `seed` | No | random | The same road every time |
---

#### `/questiontime`
Displays a timed four-answer multiple choice question. Correct answer triggers the GOT IT banner and awards XP.
| Option | Required | Default | Description |
|---|---|---|---|
| `title` | **Yes** | — | The question text |
| `time` | **Yes** | — | Time limit in seconds |
| `a1` … `a4` | **Yes** | — | The four answer options |
| `correct` | **Yes** | — | Which answer is correct (1–4) |
---

#### `/questiontruth`
Displays the Truth Bullet list and asks the player to select the correct one for a given statement. Correct answer awards Monocoins and the GOT IT banner.
| Option | Required | Default | Description |
|---|---|---|---|
| `question` | **Yes** | — | The statement or prompt to answer |
| `answer` | **Yes** | — | The title of the correct Truth Bullet (exact match) |
| `time` | No | None | Optional time limit in seconds |
---

## Q&A
- **Q: How do gifts work?**
  
  **A: First and foremost, gifts are obtained through a gacha minigame on the MonoMono Machine, accessible through the map tab. To use them, access your inventory, select the gift, press use and pick who gets it (the people in your room, or the class roster), or use Gift on a character while exploring. They answer in their own voice right away, in the VN box only (nothing is written to the chat), and once you've read their reply through you get a rank up, a rank down, or nothing. With Tell the AI about gifts on (Settings → Gameplay, on by default), the next story reply gets a one-time hidden note about the exchange so the characters remember it. If Sprite Click Gifts is on in Settings, clicking an overworld sprite opens the gift picker for that character instead of opening a new chat. Talk to the Room and Grab Group Members still open chats when Single-Chat Overworld is off.**

---

- **Q: I only use one group chat. How do I explore the overworld without creating extra chats?**
  
  **A: Turn on Single-Chat Overworld in Settings → Gameplay, then stay in your main group chat. Walking to a room (Move To) shows whoever is there and toggles SillyTavern group mute (the speech-bubble icons) so only those sprites hear what you type. The VN talk box stays up while you explore. Install [Presence](https://github.com/leandrojofre/SillyTavern-Presence) so absentees also do not remember those messages. Call Student brings chosen students into the room you are standing in. View conversation hides the overworld overlay so you can read the chat — only people in that room appear as portraits or minimap pins. Explore puts the overlay back. Sprite Click Gifts still gives a gift instead of talking if that toggle is also on.**

---

- **Q: There's something you didn't explain here. I'm confused. What do I do?**
  
  **A: On first load, a play-mode overlay explains several chats vs one main chat. Leave Don't show again on and press CONTINUE to hide it for later sessions; Reset Lesson Hints in Settings brings it back. The question mark in the top right of Settings starts Mr. Monokuma's Lesson, which walks you through the Monopad. After that, he explains each tab and minigame the first time you use it. Each minigame's explanation opens with a short looping clip of it being played, then walks through every control.**

---

- **Q: My characters are really small! What do I do?!**

   **A: Click either the Padlock (🔓) icon on the minimap to force non-perspective viewing, or click Edit Character Positions in the top-right (Under the Chapter and Level indicators) to reposition characters (Click Exit Conversation if you're in a chat). Additionally, in your Character Description, include a line that states the character's height (In any unit), such as "`Darumi Amemiya stands at 164cm (5'3").`".**

---

## Troubleshooting
- **Extension not visible:** verify folder path and refresh SillyTavern.
- **No Truth Bullets or Social updates:** confirm your messages output valid `V3C| ...` lines.
- **OpenRouter errors:** confirm API key/model and use **Test Connection** in Settings.
- **Audio missing:** ensure browser autoplay permissions and extension sound toggles are enabled.

## Credits
- Spike Chunsoft for building the Danganronpa franchise.
- Kazutaka Kodaka as Danganronpa's creator.
- /u/xReflexx17 on Reddit for creating the Danganronpa V3 Minigame Cut-In Templates.
- [DrizzleMonster2567](https://www.deviantart.com/drizzlemonster2567/art/New-DanganRonpa-V3-Killing-Harmony-Class-Trial-UI-942741080) for creating the Danganronpa V3 Class Trial Overlay we use.
- [lockheartz](https://www.youtube.com/watch?v=dBXnczvjzj4) for creating the Non-Stop Debate Intro.
- [game-icons.net](https://game-icons.net/) for creating a tonne of icons we use.
