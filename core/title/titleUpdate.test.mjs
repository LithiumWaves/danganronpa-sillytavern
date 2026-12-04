import {
    extensionFolderName, parseVersionResponse, shortError, createUpdateService, CHECK_TTL_MS,
    mountUpdateToast, isUpdateToastDismissed,
} from "./titleUpdate.js";

function assert(cond, msg) { if (!cond) throw new Error(msg); }

// A fake SillyTavern: `routes` is { "version:false": reply, … } keyed by
// endpoint and `global`; a reply is { status, json } or { status, text } or
// "throw". Every call is recorded.
function fakeServer(routes) {
    const calls = [];
    const fetchImpl = async (url, init) => {
        const body = JSON.parse(init.body);
        const endpoint = url.split("/").pop();
        calls.push({ endpoint, ...body, method: init.method });
        const r = routes[`${endpoint}:${body.global}`] ?? routes[endpoint];
        if (r === "throw") throw new Error("offline");
        if (!r) return { ok: false, status: 404, text: async () => `Directory does not exist` };
        const status = r.status ?? 200;
        return { ok: status < 400, status, json: async () => r.json, text: async () => r.text ?? "" };
    };
    return { fetchImpl, calls };
}
const svc = (routes, extra = {}) => {
    const s = fakeServer(routes);
    let t = 1000;
    const clock = { now: () => t, advance: (ms) => { t += ms; } };
    return { ...s, clock, service: createUpdateService({ folderPath: "scripts/extensions/third-party/danganronpa-extension", fetchImpl: s.fetchImpl, now: clock.now, ...extra }) };
};

async function run() {
    // Folder names: the folder isn't always called danganronpa-extension.
    assert(extensionFolderName("scripts/extensions/third-party/danganronpa-extension") === "danganronpa-extension", "folder");
    assert(extensionFolderName("/scripts/extensions/third-party/danganronpa-sillytavern/") === "danganronpa-sillytavern", "folder named after the repo");
    assert(extensionFolderName("") === "", "no folder");

    // Parsing.
    assert(parseVersionResponse({ isUpToDate: false, currentCommitHash: "abcdef1234", currentBranchName: "main" }).hash === "abcdef1", "hash");
    assert(parseVersionResponse({}) === null && parseVersionResponse(null) === null && parseVersionResponse({ isUpToDate: "no" }) === null, "junk");
    assert(shortError("Error: pull failed\nmore") === "Error: pull failed", "first line");
    assert(shortError("<html><b>Forbidden</b></html>") === "Forbidden", "tags stripped");
    assert(shortError("x".repeat(300)).length === 138, "clamped");
    assert(shortError("", "fb") === "fb", "fallback");

    // Outdated → available; the right request is sent.
    {
        const { service, calls } = svc({ version: { json: { isUpToDate: false, currentCommitHash: "abcdef1234", currentBranchName: "title-screen" } } });
        const r = await service.check();
        assert(r.available === true && r.hash === "abcdef1" && r.branch === "title-screen", "outdated");
        assert(calls[0].endpoint === "version" && calls[0].extensionName === "danganronpa-extension" && calls[0].global === false && calls[0].method === "POST", "request shape");
    }
    // Up to date → not available.
    {
        const { service } = svc({ version: { json: { isUpToDate: true } } });
        assert((await service.check()).available === false, "up to date");
    }
    // `global` comes from SillyTavern's extension type, and a 404 retries the other place once.
    {
        const { service, calls } = svc({ "version:true": { json: { isUpToDate: false } } }, { getExtensionType: () => "local" });
        const r = await service.check();
        assert(r.available === true, "found after the retry");
        assert(calls.length === 2 && calls[0].global === false && calls[1].global === true, "tried local, then global");
        await service.check({ force: true });
        assert(calls.length === 3 && calls[2].global === true, "remembers the place that worked");
    }
    {
        const { service, calls } = svc({ "version:true": { json: { isUpToDate: true } } }, { getExtensionType: () => "global" });
        await service.check();
        assert(calls.length === 1 && calls[0].global === true, "global extension asks global first");
    }
    // Everything that can't work is silent (null), and never throws.
    for (const [label, routes] of [
        ["not a git clone (500)", { version: { status: 500, text: "fatal: not a git repository" } }],
        ["no admin rights (403)", { version: { status: 403, text: "Forbidden" } }],
        ["offline", { version: "throw" }],
        ["not a version answer", { version: { json: { hello: 1 } } }],
    ]) {
        const { service } = svc(routes);
        assert((await service.check()) === null, `${label}: silent`);
    }
    {
        const { service, calls } = svc({ version: { status: 500, text: "boom" } });
        await service.check();
        assert(calls.length === 1, "a 500 isn't retried with the other flag");
    }
    // Cached for ten minutes; a forced check asks again; calls in flight are shared.
    {
        const { service, calls, clock } = svc({ version: { json: { isUpToDate: false } } });
        await service.check(); await service.check();
        assert(calls.length === 1, "cached");
        clock.advance(CHECK_TTL_MS + 1);
        await service.check();
        assert(calls.length === 2, "asks again after the TTL");
        await service.check({ force: true });
        assert(calls.length === 3, "force");
        const { service: s2, calls: c2 } = svc({ version: { json: { isUpToDate: false } } });
        await Promise.all([s2.check(), s2.check(), s2.check()]);
        assert(c2.length === 1, "one request for simultaneous checks");
    }
    // apply: ok, failures with a readable message, and the cache is dropped.
    {
        const { service, calls } = svc({ version: { json: { isUpToDate: false } }, update: { json: { shortCommitHash: "abc1234", isUpToDate: false } } });
        await service.check();
        const r = await service.apply();
        assert(r.ok === true && calls.at(-1).endpoint === "update", "update ok");
        await service.check();
        assert(calls.filter((c) => c.endpoint === "version").length === 2, "update clears the cache");
    }
    {
        const { service } = svc({ version: { json: { isUpToDate: false } }, update: { status: 500, text: "error: Your local changes would be overwritten\nPlease commit" } });
        await service.check();
        const r = await service.apply();
        assert(r.ok === false && r.error === "error: Your local changes would be overwritten", `update error: ${r.error}`);
    }
    {
        const { service } = svc({ update: "throw" });
        const r = await service.apply();
        assert(r.ok === false && r.error === "offline", "offline update");
        const none = createUpdateService({ folderPath: "" });
        assert((await none.check()) === null && (await none.apply()).ok === false, "no folder: nothing happens");
    }

    // The toast needs a DOM: without one it does nothing and doesn't throw.
    assert(typeof document === "undefined", "node has no document");
    const h = mountUpdateToast(null, {});
    assert(typeof h.destroy === "function" && isUpdateToastDismissed() === false, "no-op mount");

    console.log("titleUpdate tests passed");
}

run().catch((e) => { console.error(e); process.exit(1); });
