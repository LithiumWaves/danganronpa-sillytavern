// trial/vPointTarget.js
//
// Which element a V-Point (V3) sits on while Concentrating. In a Non-Stop
// Debate it is the weak point, else the agree text; in a Mass Panic Debate
// it is the weak point of the panel that carries it, unless that panel's
// column is locked (nothing can be shot there). Pure so it can be tested
// with stand-in elements; trialManager passes the real ones.

const alive = (el) => !!el && el.isConnected !== false;

export function pickVPointTarget({ isMpd = false, weakEl = null, mpdWeakEl = null, agreeEl = null, mpdLocked = () => false } = {}) {
    if (isMpd) {
        if (!alive(mpdWeakEl)) return null;
        return mpdLocked(mpdWeakEl) ? null : mpdWeakEl;
    }
    if (alive(weakEl) && weakEl.classList?.contains("dangan-weak-point")) return weakEl;
    return alive(agreeEl) ? agreeEl : null;
}
