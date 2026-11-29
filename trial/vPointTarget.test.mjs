import { pickVPointTarget } from "./vPointTarget.js";

function assert(cond, msg) { if (!cond) throw new Error(msg); }
const el = (classes = [], connected = true) => ({ isConnected: connected, classList: { contains: (c) => classes.includes(c) } });

// Non-Stop: the weak point, else the agree text.
{
    const weak = el(["dangan-weak-point"]), agree = el(["dangan-agree-text"]);
    assert(pickVPointTarget({ weakEl: weak, agreeEl: agree }) === weak, "NSD: the weak point first");
    assert(pickVPointTarget({ weakEl: null, agreeEl: agree }) === agree, "NSD: else the agree text");
    assert(pickVPointTarget({ weakEl: el(["dangan-weak-point"], false), agreeEl: agree }) === agree, "NSD: a detached weak point is skipped");
    assert(pickVPointTarget({ weakEl: el(["something-else"]), agreeEl: null }) === null, "NSD: not a weak point");
    assert(pickVPointTarget({}) === null, "NSD: nothing on screen");
    // MPD inputs don't leak into NSD.
    assert(pickVPointTarget({ weakEl: null, agreeEl: null, mpdWeakEl: el(["x"]) }) === null, "NSD ignores the MPD element");
}

// Mass Panic: the weak point of the panel that carries it, unless locked.
{
    const mpd = el(["mpd-weak-point", "dangan-weak-point"]);
    assert(pickVPointTarget({ isMpd: true, mpdWeakEl: mpd }) === mpd, "MPD: the panel's weak point");
    assert(pickVPointTarget({ isMpd: true, mpdWeakEl: mpd, mpdLocked: () => true }) === null, "MPD: locked column, no dot");
    let asked = null;
    pickVPointTarget({ isMpd: true, mpdWeakEl: mpd, mpdLocked: (e) => { asked = e; return false; } });
    assert(asked === mpd, "MPD: the lock check gets the element");
    assert(pickVPointTarget({ isMpd: true, mpdWeakEl: el([], false) }) === null, "MPD: detached");
    assert(pickVPointTarget({ isMpd: true, mpdWeakEl: null }) === null, "MPD: none yet");
    assert(pickVPointTarget({ isMpd: true, weakEl: el(["dangan-weak-point"]), agreeEl: el(["dangan-agree-text"]) }) === null, "MPD ignores the NSD elements");
}

console.log("vPointTarget tests passed");
