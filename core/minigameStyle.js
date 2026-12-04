// Which game's version of a trial minigame plays. "follow" uses the text box
// style (Settings > Display): THH → DR1, SDR2 → DR2, V3 and Classic → V3.
// The other choices fix one game. Each minigame lists the versions it has,
// and a version it lacks falls back to the first one it has.

import { normalizeVnSkin } from "./vnSkins.js";

export const MINIGAME_STYLE_CHOICES = Object.freeze([
    { value: "follow", label: "Follow text box style" },
    { value: "dr1", label: "Danganronpa 1" },
    { value: "dr2", label: "Danganronpa 2" },
    { value: "v3", label: "Danganronpa V3" },
]);

export const MINIGAME_STYLES = Object.freeze(["dr1", "dr2", "v3"]);

const SKIN_TO_STYLE = Object.freeze({ thh: "dr1", sdr2: "dr2", v3: "v3", current: "v3" });

export function normalizeMinigameStyle(value) {
    const v = String(value ?? "").trim().toLowerCase();
    return MINIGAME_STYLE_CHOICES.some((c) => c.value === v) ? v : "follow";
}

// The version that plays. `style` is the setting or a `style=` argument.
export function resolveMinigameStyle(style, vnSkin, supported = MINIGAME_STYLES) {
    const list = (Array.isArray(supported) && supported.length ? supported : MINIGAME_STYLES)
        .filter((s) => MINIGAME_STYLES.includes(s));
    const picked = normalizeMinigameStyle(style);
    const wanted = picked === "follow" ? SKIN_TO_STYLE[normalizeVnSkin(vnSkin)] : picked;
    return list.includes(wanted) ? wanted : (list[0] || "v3");
}
