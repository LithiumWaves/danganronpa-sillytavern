import { normalizeName } from "./characterUtils.js";

function assert(cond, msg) {
    if (!cond) throw new Error(msg);
}

function run() {
    assert(normalizeName("  Kyoko   KIRIGIRI ") === "kyoko kirigiri", "lowercased, spaces collapsed");
    // Pass Time / Sleep remember the case's victims for Undo; a case with no
    // second victim hands over undefined, which used to throw.
    assert(normalizeName(undefined) === "", "undefined");
    assert(normalizeName(null) === "", "null");
    assert(normalizeName("") === "", "empty");
    console.log("characterUtils tests passed");
}

run();
