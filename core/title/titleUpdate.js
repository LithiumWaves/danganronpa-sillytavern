// core/title/titleUpdate.js
//
// "Update available" on the title screen. The check and the update both go
// through SillyTavern's own extension API (the same one the extension manager
// uses, and this extension already uses for /api/extensions/install):
//
//   POST /api/extensions/version { extensionName, global }
//        → { isUpToDate, currentBranchName, currentCommitHash, remoteUrl }
//        (the server runs the git fetch, so no GitHub API is needed)
//   POST /api/extensions/update  { extensionName, global }   (a git pull)
//
// The service has no DOM and takes its fetch, headers and extension-type
// lookup as dependencies, so it is tested with a fake server
// (titleUpdate.test.mjs). mountUpdateToast draws the toast inside the title
// screen. Styles: styles/systems/title/title-update.css.
//
// Anything that stops the check working (not a git clone, offline, an old
// SillyTavern, no admin rights for a global extension) is silent: no toast.

import { escapeHtml } from "./titleUtils.js";

export const CHECK_TTL_MS = 10 * 60 * 1000;
export const RELOAD_DELAY_MS = 900;

// "scripts/extensions/third-party/danganronpa-extension" → "danganronpa-extension".
// It is not always the repo's own name: installing from the repo URL names the
// folder after the repo.
export function extensionFolderName(folderPath = "") {
    const parts = String(folderPath || "").replace(/\\/g, "/").split("/").filter(Boolean);
    return parts[parts.length - 1] || "";
}

// → { upToDate, hash, branch } or null when the reply isn't a version answer.
export function parseVersionResponse(json) {
    if (!json || typeof json !== "object" || typeof json.isUpToDate !== "boolean") return null;
    return {
        upToDate: json.isUpToDate,
        hash: String(json.currentCommitHash || "").slice(0, 7),
        branch: String(json.currentBranchName || ""),
    };
}

// The first line of a server error, short enough for a toast.
export function shortError(text, fallback = "The update failed.") {
    const line = String(text ?? "").replace(/<[^>]*>/g, " ").split(/\r?\n/).map((l) => l.trim()).find(Boolean) || "";
    if (!line) return fallback;
    return line.length > 140 ? `${line.slice(0, 137)}…` : line;
}

export function createUpdateService({
    folderPath = "",
    getRequestHeaders = () => ({ "Content-Type": "application/json" }),
    getExtensionType = null,        // (folderName) => "global" | "local" | "system" | undefined
    fetchImpl = null,
    now = () => Date.now(),
} = {}) {
    const name = extensionFolderName(folderPath);
    const doFetch = (...args) => (fetchImpl || globalThis.fetch)(...args);
    let globalFlag = null;          // remembered once a call worked
    let cached = null;              // { at, result }
    let inflight = null;

    // The order to try the `global` flag in: what SillyTavern says this
    // extension is, then the other one (a 404 "directory does not exist"
    // means it lives in the other place).
    function flagOrder() {
        if (globalFlag !== null) return [globalFlag];
        let hint = false;
        try { hint = getExtensionType?.(name) === "global"; } catch { hint = false; }
        return [hint, !hint];
    }

    async function call(endpoint) {
        let last = { ok: false, status: 0, text: "" };
        for (const flag of flagOrder()) {
            let resp;
            try {
                resp = await doFetch(`/api/extensions/${endpoint}`, {
                    method: "POST",
                    headers: getRequestHeaders(),
                    body: JSON.stringify({ extensionName: name, global: flag }),
                });
            } catch (err) {
                return { ok: false, status: 0, text: String(err?.message || err) };
            }
            if (resp.ok) {
                globalFlag = flag;
                let json = null;
                try { json = await resp.json(); } catch { json = null; }
                return { ok: true, status: resp.status, json };
            }
            let text = "";
            try { text = await resp.text(); } catch { text = ""; }
            last = { ok: false, status: resp.status, text };
            // Only "not found" is worth trying the other place for.
            if (resp.status !== 404) break;
        }
        return last;
    }

    // → { available, hash, branch } or null (can't tell: stay silent).
    async function check({ force = false } = {}) {
        if (!name) return null;
        if (!force && cached && now() - cached.at < CHECK_TTL_MS) return cached.result;
        if (inflight) return inflight;
        inflight = (async () => {
            const res = await call("version");
            let result = null;
            if (res.ok) {
                const v = parseVersionResponse(res.json);
                if (v) result = { available: !v.upToDate, hash: v.hash, branch: v.branch };
            } else {
                console.debug(`[Dangan][Update] check skipped (${res.status || "offline"}): ${shortError(res.text, "")}`);
            }
            cached = { at: now(), result };
            return result;
        })().finally(() => { inflight = null; });
        return inflight;
    }

    // → { ok: true } or { ok: false, error }
    async function apply() {
        if (!name) return { ok: false, error: "Couldn't tell which folder the extension is in." };
        const res = await call("update");
        if (res.ok) {
            cached = null;
            return { ok: true };
        }
        return { ok: false, error: shortError(res.text, res.status ? `The update failed (${res.status}).` : "Couldn't reach SillyTavern.") };
    }

    return { check, apply, folderName: name };
}

// Once dismissed, the toast stays away until the page is reloaded.
let dismissedThisSession = false;
export function isUpdateToastDismissed() { return dismissedThisSession; }
export function resetUpdateToastForTests() { dismissedThisSession = false; }

// Mounts the toast in the title screen's root once an update is found.
// `reload` runs after a successful update. Returns { destroy() }.
export function mountUpdateToast(root, { service, sfx = () => {}, reload = () => window.location.reload() } = {}) {
    let destroyed = false;
    let toast = null;
    if (!root || !service || dismissedThisSession) return { destroy() {} };

    const state = (next) => {
        if (!toast) return;
        toast.dataset.state = next;
        toast.classList.toggle("is-busy", next === "updating" || next === "done");
    };

    const build = (info) => {
        toast = document.createElement("div");
        toast.className = "dgn-title-toast";
        toast.dataset.state = "ready";
        toast.setAttribute("role", "status");
        toast.setAttribute("aria-live", "polite");
        toast.innerHTML = `
            <div class="dgn-title-toast-head">
                <span class="dgn-title-toast-badge">NEW</span>
                <span class="dgn-title-toast-title">UPDATE AVAILABLE</span>
            </div>
            <p class="dgn-title-toast-text"></p>
            <div class="dgn-title-toast-bars" aria-hidden="true"><i></i><i></i><i></i></div>
            <div class="dgn-title-toast-actions">
                <button type="button" class="dgn-title-btn is-primary" data-act="update">UPDATE NOW</button>
                <button type="button" class="dgn-title-btn" data-act="dismiss">DISMISS</button>
            </div>`;
        const text = toast.querySelector(".dgn-title-toast-text");
        const primary = toast.querySelector('[data-act="update"]');
        const dismissBtn = toast.querySelector('[data-act="dismiss"]');
        const idle = info?.hash ? `A new version is ready. You have ${escapeHtml(info.hash)}.` : "A new version of the extension is ready.";
        text.innerHTML = idle;

        // Only the toast takes pointer events, and nothing it does reaches
        // the title screen's own handlers ("click to start", menu keys).
        for (const type of ["click", "mousedown", "pointerdown", "keydown"]) {
            toast.addEventListener(type, (ev) => ev.stopPropagation());
        }
        dismissBtn.addEventListener("click", () => {
            dismissedThisSession = true;
            sfx("close");
            hide();
        });
        primary.addEventListener("click", async () => {
            if (toast.classList.contains("is-busy")) return;
            sfx("click");
            state("updating");
            text.textContent = "UPDATING…";
            primary.disabled = true;
            dismissBtn.disabled = true;
            const res = await service.apply();
            if (destroyed) return;
            if (res.ok) {
                state("done");
                text.textContent = "UPDATED — RELOADING…";
                setTimeout(() => { if (!destroyed) reload(); }, RELOAD_DELAY_MS);
                return;
            }
            state("error");
            text.textContent = res.error;
            primary.textContent = "RETRY";
            primary.disabled = false;
            dismissBtn.disabled = false;
        });
        root.appendChild(toast);
        root.classList.add("has-update-toast");
        // A frame later, so the slide-in plays.
        requestAnimationFrame(() => requestAnimationFrame(() => toast?.classList.add("is-in")));
        sfx("open");
    };

    const hide = () => {
        if (!toast) return;
        const el = toast;
        toast = null;
        root.classList.remove("has-update-toast");
        el.classList.remove("is-in");
        el.classList.add("is-out");
        setTimeout(() => el.remove(), 320);
    };

    Promise.resolve()
        .then(() => service.check())
        .then((info) => {
            if (destroyed || !root.isConnected || dismissedThisSession || !info?.available) return;
            build(info);
        })
        .catch(() => { /* the notice is optional */ });

    return {
        destroy() {
            destroyed = true;
            toast?.remove();
            toast = null;
            root.classList?.remove("has-update-toast");
        },
    };
}
