import assert from "node:assert/strict";
import { normalizeMinigameStyle, resolveMinigameStyle } from "./minigameStyle.js";

assert.equal(normalizeMinigameStyle("DR1"), "dr1");
assert.equal(normalizeMinigameStyle("v3"), "v3");
assert.equal(normalizeMinigameStyle("nope"), "follow");
assert.equal(normalizeMinigameStyle(undefined), "follow");

// Follow maps the text box style.
assert.equal(resolveMinigameStyle("follow", "thh"), "dr1");
assert.equal(resolveMinigameStyle("follow", "sdr2"), "dr2");
assert.equal(resolveMinigameStyle("follow", "v3"), "v3");
assert.equal(resolveMinigameStyle("follow", "current"), "v3");
assert.equal(resolveMinigameStyle(undefined, "garbage"), "v3");

// A fixed choice ignores the text box.
assert.equal(resolveMinigameStyle("dr2", "thh"), "dr2");
assert.equal(resolveMinigameStyle("v3", "sdr2"), "v3");

// A version the minigame lacks falls back to the first it has.
assert.equal(resolveMinigameStyle("dr1", "thh", ["dr2", "v3"]), "dr2");
assert.equal(resolveMinigameStyle("follow", "thh", ["v3"]), "v3");
assert.equal(resolveMinigameStyle("dr1", "thh", []), "dr1");

console.log("minigameStyle tests passed");
