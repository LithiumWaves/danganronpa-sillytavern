// trial/debateTime.js
//
// Danganronpa 1's White Noise rule, for the Non-Stop and Mass Panic Debates
// (they share one timer): silencing a piece of White Noise buys time, and
// firing a Truth Bullet into one costs time on top of the heart. The rule is
// pure arithmetic here; trialManager applies it to its timer, and
// popTimeDelta draws the "+1.5" / "−1.5" tag that floats up from the timer.
// Styles: styles/systems/trial/trial.css (.dangan-nsd-time-pop).

export const SILENCER_BONUS_MS = 1500;
export const WHITE_NOISE_SHOT_PENALTY_MS = 1500;

// 1500 → "+1.5", -1500 → "−1.5" (a real minus sign), 0 → "0.0".
export function formatTimeDelta(ms) {
    const s = Math.abs(Number(ms) || 0) / 1000;
    const text = s.toFixed(1);
    if (!(Number(ms) > 0 || Number(ms) < 0)) return "0.0";
    return `${ms > 0 ? "+" : "−"}${text}`;
}

// The new debate duration after `deltaMs` (the timer counts down from
// duration - elapsed, so more duration is more time). Never negative.
export function adjustedDuration(durationMs, deltaMs) {
    return Math.max(0, (Number(durationMs) || 0) + (Number(deltaMs) || 0));
}

// A tag floating up from the timer, green for time gained and red for time
// lost; the digits flash the same colour. `wrap` is #dangan-nsd-timer-wrap.
// Returns the tag (or null with no wrap / no change).
export function popTimeDelta(wrap, deltaMs, doc = typeof document !== "undefined" ? document : null) {
    if (!wrap || !doc || !(Number(deltaMs) > 0 || Number(deltaMs) < 0)) return null;
    const gain = deltaMs > 0;
    const tag = doc.createElement("div");
    tag.className = `dangan-nsd-time-pop ${gain ? "is-gain" : "is-loss"}`;
    tag.textContent = formatTimeDelta(deltaMs);
    wrap.appendChild(tag);
    const digits = wrap.querySelector?.("#dangan-nsd-timer");
    if (digits) {
        digits.classList.remove("time-gain", "time-loss");
        void digits.offsetWidth;
        digits.classList.add(gain ? "time-gain" : "time-loss");
        setTimeout(() => digits.classList.remove("time-gain", "time-loss"), 600);
    }
    setTimeout(() => tag.remove?.(), 1000);
    return tag;
}
