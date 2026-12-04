import { SILENCER_BONUS_MS, WHITE_NOISE_SHOT_PENALTY_MS, formatTimeDelta, adjustedDuration, popTimeDelta } from "./debateTime.js";

function assert(cond, msg) { if (!cond) throw new Error(msg); }

assert(SILENCER_BONUS_MS === 1500 && WHITE_NOISE_SHOT_PENALTY_MS === 1500, "1.5 s each way");
assert(formatTimeDelta(1500) === "+1.5", "gain");
assert(formatTimeDelta(-1500) === "−1.5", "loss uses a real minus");
assert(formatTimeDelta(0) === "0.0" && formatTimeDelta(undefined) === "0.0", "none");
assert(formatTimeDelta(250) === "+0.3", "rounds to a tenth");

assert(adjustedDuration(120000, SILENCER_BONUS_MS) === 121500, "more duration is more time");
assert(adjustedDuration(120000, -WHITE_NOISE_SHOT_PENALTY_MS) === 118500, "less time");
assert(adjustedDuration(1000, -5000) === 0, "never negative");
assert(adjustedDuration(undefined, 1500) === 1500, "junk duration");

// A stand-in DOM: just enough for popTimeDelta.
function fakeEl() {
    const classes = new Set();
    return {
        className: "", textContent: "", children: [], removed: false, offsetWidth: 1,
        classList: { add: (c) => classes.add(c), remove: (...cs) => cs.forEach((c) => classes.delete(c)), has: (c) => classes.has(c) },
        appendChild(c) { this.children.push(c); return c; },
        remove() { this.removed = true; },
        querySelector() { return this._digits || null; },
    };
}
const doc = { createElement: () => fakeEl() };
{
    const wrap = fakeEl();
    wrap._digits = fakeEl();
    const tag = popTimeDelta(wrap, 1500, doc);
    assert(tag && tag.textContent === "+1.5" && tag.className.includes("is-gain") && wrap.children.length === 1, "gain tag");
    assert(wrap._digits.classList.has("time-gain"), "digits flash green");
    const loss = popTimeDelta(wrap, -1500, doc);
    assert(loss.textContent === "−1.5" && loss.className.includes("is-loss"), "loss tag");
    assert(wrap._digits.classList.has("time-loss") && !wrap._digits.classList.has("time-gain"), "digits flash red, not both");
    assert(popTimeDelta(null, 1500, doc) === null, "no timer, no tag");
    assert(popTimeDelta(wrap, 0, doc) === null, "no change, no tag");
}

console.log("debateTime tests passed");
setTimeout(() => process.exit(0), 1100);   // the pop's cleanup timers
