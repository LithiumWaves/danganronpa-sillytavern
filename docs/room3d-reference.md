# 3D rooms: how THH exploration behaves (reference)

Notes from going through 10 minutes of Vita *Trigger Happy Havoc* Chapter 1 daily-life footage:
- contact sheets at 0.5 fps;
- 3–5 fps strips around each interaction;
- scene-change detection.

These are the behaviours `overworld/room3d/` aims to match. The wiki couldn't be reached from the build environment, so key bindings are our own choices where the video only shows Vita buttons.

## Units and scale (from the rips)
- The Models Resource THH rips (Ashykins) share the game's units. Floors are at y = 0.
- Ceilings are ~4 units in the dorm hallway and ~5 in the school hallway. Big rooms (dining hall) go higher.
- About **1.45 units per metre** reads right. Characters stand about door height, and the eye sits at about a standing character's eye level (~1.5 m).
- Lighting is baked into **vertex colours** (OBJ `v x y z r g b`). Pure `0 0 0` means "no colour" (Blender export), not black.

## Hallways (free movement)
- **First person** at standing eye height, looking roughly level.
- Characters who are out in the hallway stand there as flat sprites, full body, at real scale.
- **Map overlay:** while walking, a large translucent red floor map covers the centre-left of the screen. It shows rooms, residents' faces on dorm doors, and the player arrow.
  - It hides during dialogue and transitions, then fades back in about 0.4 s after control returns.
  - Ours: **Tab** toggles it, which enlarges the existing minimap.
- **Doors:**
  - Walking up to a door and facing it marks it: a small pink "?" sparkle at the handle.
  - The action button enters it. Dorm doors show the resident's name plate.
  - Locked or taped-off doors give a one-line message instead.
- **Entering a room:**
  1. The pink sparkle bursts; the door opens (~0.3 s).
  2. The camera pushes forward into the doorway (~0.8 s).
  3. Fade to black (~0.7 s).
  4. **The room assembles:**
     - the floor appears first (~0.4 s);
     - furniture pops up from the floor;
     - walls swing or drop into place;
     - it's complete about 3 s after black.
  5. Then the people in the room fade in.
- HUD: time-of-day emblem top-left, BGM meter top-right, HELP bottom-right, nothing else. Ours hides the overworld's buttons and the Monopad button in 3D. Q / E turn the view; a click talks or goes through a door; the middle mouse button frees or recaptures the mouse.
- **Ceilings** are always there and read black: white trim beams in the halls, lamp fixtures in rooms (the dining hall, the dojo). Our cap under the rip's ceiling is black for the same reason.
- **Cursor:** a gold gear, about 5% of the screen wide, turning slowly at the centre. On something usable it becomes a magnifier, a pink ring pulses on the thing, and a gold line runs to an icon box (speech bubble for a person) with the name in gold under it.
- **Turning** is eased and unhurried: about a second for a quarter turn. The camera never gets near a wall.
- **Clicking anything (person, door, object):** the cursor flashes on it, a huge pink neon "?" drops in from the top right, spinning and shrinking, into the clicked point (~0.35 s), and a white-pink starburst goes off there; the interaction starts with the burst. The "?" is not used on loading screens.
- **Talking in the hallway:** after that, their sprite, huge and cut off at the waist, over the *live* 3D view with the name/SPEAKING box; afterwards you're back where you stood.
- **Stairs and doors to other floors** lead straight to the next floor's hallway. Ours: transition pins sit inside their floor's corridor (`parentId`, default automatic), so their door passes through.

## Rooms (fixed camera, "investigation" view)
- **Camera:** one fixed position per room, at about eye height, looking slightly down across the room. The player **pans** a short way left, right, up and down, not free look.
  - Chevrons (‹ › ˄ ˅) at the screen edges show which ways can still pan.
  - Moving the cursor to an edge pans.
- **Cursor:** a small yellow square reticle. Over something interesting, a yellow leader line runs to an icon box: a magnifier for objects, a person for people. A person also shows their name in yellow.
- **Key points (NOTICE · OBSERVING):** rings pulse out on every examinable thing (**blue**) and every person (**pink**) for about 2 s.
  - A "NOTICE / OBSERVING" badge shows bottom-left.
  - Ours: only on demand, with **Tab** (not on arrival); the badge shows only while the rings do, and the rings stay pinned to their people and things as the view pans.
- **Examining:** the camera cuts to a close-up of the thing with a line of narration, then eases back (~0.4 s) to the room view. Hidden coins pop a "NICE!" medal (not implemented).
- **Talking:** clicking a person cuts to their portrait with dialogue.
- **Leaving:** EXIT (bottom-right) asks **"Leave the area?" Yes / No**.
  - Yes fades to black with a small spinning reel bottom-right (~0.7 s).
  - You come back into the hallway **just outside that door, facing it**, and the map overlay fades back in.

## What we keep from our own UI
- Talking, gifts and Call/Tag along stay on the existing sprite clicks and room buttons.
- Examine spots come from our examine mode (generated per room). In 3D they're pinned to surfaces.
