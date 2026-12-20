import test from "node:test";
import assert from "node:assert/strict";
import { parseVoteReply, findNameIn } from "./voteParse.js";

const cast = ["Kaede Akamatsu", "Shuichi Saihara", "Kokichi Ouma", "Maki Harukawa"];
const voters = cast.filter((n) => n !== "Shuichi Saihara");

test("full names with colons", () => {
    const { tally } = parseVoteReply("Kaede Akamatsu: Kokichi Ouma\nKokichi Ouma: Kaede Akamatsu\nMaki Harukawa: Kokichi Ouma", voters, cast);
    assert.deepEqual(tally, { "Kokichi Ouma": 2, "Kaede Akamatsu": 1 });
});

test("first names, markdown, numbering and reasons", () => {
    const raw = "1. **Kaede**: Kokichi (he lied)\n- Kokichi - votes for Maki\nMaki votes for Kokichi Ouma because of the knife.";
    const { tally, voted } = parseVoteReply(raw, voters, cast);
    assert.deepEqual(tally, { "Kokichi Ouma": 2, "Maki Harukawa": 1 });
    assert.equal(voted.size, 3);
});

test("each voter once; non-voters and junk ignored", () => {
    const raw = "Shuichi: Kokichi\nKaede: Kokichi\nKaede: Maki\nHere are the votes:\nKokichi:";
    assert.deepEqual(parseVoteReply(raw, voters, cast).tally, { "Kokichi Ouma": 1 });
});

test("an empty vote never counts for someone", () => {
    assert.equal(findNameIn("", cast), null);
    assert.deepEqual(parseVoteReply("Kaede: \nMaki: nobody", voters, cast).tally, {});
});

test("shared surnames need the first name", () => {
    const fam = ["Aoi Kirigiri", "Kyoko Kirigiri", "Byakuya Togami"];
    assert.equal(findNameIn("Kirigiri", fam), null);
    assert.equal(findNameIn("Kyoko", fam), "Kyoko Kirigiri");
});
