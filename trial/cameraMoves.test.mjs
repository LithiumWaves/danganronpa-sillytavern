import { compileMove, normalizeMove, BUILTIN_MOVES, pickMove, cutTimes, MOVE_USES } from "./cameraMoves.js";

function assert(cond, msg) { if (!cond) throw new Error(msg); }
function seeded(seed = 1) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const finite = (r) => [...r.pos, ...r.look, r.roll, r.fov].every(Number.isFinite);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const ctx = (targetAng = 0.8, dir = 1) => ({
    targetAng, targetR: 2.2, lookY: 1.6, camY: 1.55, d0: 1.4, fov0: 34,
    ringR: 2.2, chestY: 1.6, unit: 1.7, dir,
    throne: { ang: Math.PI, r: 3.2, lookY: 2.4, camY: 2.4, d0: 1.6 },
});

// dist 1, yaw 0, height 0 is exactly the standard dialogue framing.
{
    const m = compileMove({ keys: [{ t: 0 }] })(ctx(), seeded(1));
    const r = m.rigAt(0);
    const a = 0.8;
    assert(Math.abs(r.look[0] - Math.sin(a) * 2.2) < 1e-9 && Math.abs(r.look[2] - Math.cos(a) * 2.2) < 1e-9, "aims at the target");
    assert(Math.abs(r.pos[0] - Math.sin(a) * (2.2 - 1.4)) < 1e-9 && Math.abs(r.pos[1] - 1.55) < 1e-9, "camera on the standard framing");
    assert(r.fov === 34 && r.roll === 0, "default lens and level");
}

// Fields carry forward, ranges sample once per play, hold vs loop, cut keys jump.
{
    const spec = { mirror: false, keys: [{ t: 0, dist: 1, roll: [5, 10] }, { t: 1000, dist: 2, ease: "linear" }, { t: 2000, yaw: 30, cut: true }] };
    const m = compileMove(spec)(ctx(), seeded(3));
    const r0 = m.rigAt(0), r1 = m.rigAt(1000);
    assert(r0.roll === r1.roll && r0.roll >= 5 * Math.PI / 180 && r0.roll <= 10 * Math.PI / 180, "range sampled once, roll carried");
    const mid = m.rigAt(500), d = (r) => Math.hypot(r.pos[0] - r.look[0], r.pos[2] - r.look[2]);
    assert(Math.abs(d(mid) - 1.5 * 1.4) < 1e-6, "linear dist halfway");
    assert(dist(m.rigAt(1999).pos, m.rigAt(1000).pos) < 1e-9, "holds until the cut");
    assert(dist(m.rigAt(2000).pos, m.rigAt(1999).pos) > 0.3, "cut jumps");
    assert(dist(m.rigAt(9000).pos, m.rigAt(2000).pos) < 1e-9, "holds after the end");
    assert(m.duration === 2000, "duration = last key");
    const loop = compileMove({ ...spec, end: "loop" })(ctx(), seeded(3));
    assert(dist(loop.rigAt(2500).pos, loop.rigAt(500).pos) < 1e-9, "loops");
    assert(cutTimes(spec).join() === "2000", "cut times");
}

// Mirror flips yaw sign; dir mirrors with seating direction.
{
    const spec = { keys: [{ t: 0, yaw: 20 }] };
    const seen = new Set(), rand = seeded(21);
    const base = compileMove({ keys: [{ t: 0 }] })(ctx(), rand).rigAt(0).pos[0];
    for (let i = 0; i < 20; i++) seen.add(Math.sign(compileMove(spec)(ctx(), rand).rigAt(0).pos[0] - base));
    assert(seen.size === 2, "mirrored both ways");
}

// Normalising: junk in, safe spec out.
{
    const n = normalizeMove({ anchor: "nope", keys: [{ t: 500, yaw: "x" }, { t: -3, dist: "2" }], uses: ["talkLine", "bogus"], weight: 99 });
    assert(n.anchor === "target" && n.keys[0].t === 0 && n.keys[0].dist === 2 && n.keys[1].yaw === undefined, "keys sorted and cleaned");
    assert(n.uses.join() === "talkLine" && n.weight === 10, "uses / weight clamped");
    assert(normalizeMove({}).keys.length === 1, "empty spec gets one key");
}

// Every built-in: finite and smooth (no jumps except at cut keys), with a use.
{
    for (const m of BUILTIN_MOVES) {
        assert(m.uses.length && m.uses.every((u) => u in MOVE_USES), `${m.id} has uses`);
        const cuts = cutTimes(m);
        for (const [ang, dir] of [[0, 1], [2.4, -1], [5.5, 1]]) {
            const seq = compileMove(m)(ctx(ang, dir), seeded(7));
            let prev = seq.rigAt(0);
            for (let t = 16; t < 8000; t += 16) {
                const r = seq.rigAt(t);
                assert(finite(r), `${m.id} finite at ${t}`);
                if (!cuts.some((c) => c > t - 16 && c <= t)) {
                    assert(dist(r.pos, prev.pos) < 0.05 && dist(r.look, prev.look) < 0.05, `${m.id} smooth at ${t}`);
                }
                prev = r;
            }
        }
    }
}

// Built-ins stay on the speaker: target / throne anchors only, never below
// the standard eye level, the aim barely turned, modest yaw and roll.
{
    const vals = (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
    for (const m of BUILTIN_MOVES) {
        assert(m.anchor === "target" || m.anchor === "throne", `${m.id} is framed on someone`);
        for (const k of m.keys) {
            assert(vals(k.height).every((h) => h >= 0), `${m.id} never low`);
            assert(vals(k.lookYaw).every((y) => Math.abs(y) <= 3), `${m.id} aim stays on the speaker`);
            assert(vals(k.yaw).every((y) => Math.abs(y) <= 16), `${m.id} yaw stays modest`);
            assert(vals(k.roll).every((r) => Math.abs(r) <= 14), `${m.id} roll stays modest`);
        }
    }
}

// Debates keep their classic camera: no built-in carries a debate use.
assert(BUILTIN_MOVES.every((m) => !m.uses.some((u) => u.startsWith("debate"))), "no built-in debate shots");

// Geometric focus check: through the whole move the speaker is centred
// horizontally (view direction within 6 deg of the speaker), the aim sits on
// their figure (chest to head), and the camera is never below eye level.
{
    const rand = seeded(29);
    for (const m of BUILTIN_MOVES) {
        for (const [ang, dir] of [[0.8, 1], [2.4, -1], [5.5, 1]]) {
            const c = ctx(ang, dir);
            const f = m.anchor === "throne" ? c.throne : { ang: c.targetAng, r: c.targetR, lookY: c.lookY, camY: c.camY };
            const T = [Math.sin(f.ang) * f.r, f.lookY, Math.cos(f.ang) * f.r];
            for (let s = 0; s < 4; s++) {
                const seq = compileMove(m)(c, rand);
                for (let t = 0; t <= seq.duration + 500; t += 100) {
                    const r = seq.rigAt(t);
                    const vx = r.look[0] - r.pos[0], vz = r.look[2] - r.pos[2];
                    const tx = T[0] - r.pos[0], tz = T[2] - r.pos[2];
                    const off = Math.abs(Math.atan2(vx * tz - vz * tx, vx * tx + vz * tz)) * 180 / Math.PI;
                    assert(off <= 6, `${m.id} keeps the speaker centred (${off.toFixed(1)} deg off at ${t})`);
                    assert(r.look[1] >= f.lookY - 0.3 * c.unit && r.look[1] <= f.lookY + 0.4 * c.unit, `${m.id} aims at the speaker's figure`);
                    assert(r.pos[1] >= f.camY - 1e-9, `${m.id} never below eye level at ${t}`);
                }
            }
        }
    }
}

// pickMove: weighted, honours use and avoid, includes user moves.
{
    const rand = seeded(9);
    let prev = null;
    for (let i = 0; i < 200; i++) {
        const m = pickMove("talkLine", { avoid: prev, rand });
        assert(m && m.uses.includes("talkLine") && m.id !== prev, "picks a different talk shot");
        prev = m.id;
    }
    const user = { id: "user:a", uses: ["intro"], keys: [{ t: 0 }] };
    assert(pickMove("intro", { extra: [user], rand })?.id === "user:a", "user intro picked");
    assert(pickMove("intro", { rand }) === null, "no built-in intros");
}

console.log("cameraMoves tests passed");

// The pull-in starts high and far but inside the courtroom (radius 10,
// walls at the edge): never past 85% of the room, even with a long framing.
{
    const m = BUILTIN_MOVES.find((x) => x.id === "pullInPlayer");
    assert(m && m.uses.includes("pullIn"), "pull-in exists");
    for (const d0 of [1.4, 2.0, 2.6]) {
        const c = { ...ctx(0.8, 1), d0, unit: 2 };
        const seq = compileMove(m)(c, seeded(3));
        assert(seq.duration <= 4000, "pull-in is quick");
        for (let t = 0; t <= seq.duration; t += 100) {
            const r = seq.rigAt(t);
            assert(Math.hypot(r.pos[0], r.pos[2]) <= 8.5, `pull-in inside the room (d0 ${d0}, t ${t})`);
        }
    }
}
console.log("pull-in room test passed");

// The pull-in never stalls in the middle: a steady push-in, then a glide to a
// stop on the player. Until 3 s the camera keeps at least 30% of its average
// speed (ease-in-out on both halves stopped dead at 2.6 s).
{
    const m = BUILTIN_MOVES.find((x) => x.id === "pullInPlayer");
    for (const d0 of [1.4, 2.0, 2.6]) {
        const c = { ...ctx(0.8, 1), d0, unit: 2 };
        const seq = compileMove(m)(c, seeded(5));
        const speed = (t) => {
            const a = seq.rigAt(t), b = seq.rigAt(t + 20);
            return Math.hypot(b.pos[0] - a.pos[0], b.pos[1] - a.pos[1], b.pos[2] - a.pos[2]) / 0.02;
        };
        let total = 0;
        for (let t = 0; t < seq.duration; t += 20) total += speed(t) * 0.02;
        const avg = total / (seq.duration / 1000);
        for (let t = 100; t <= 3000; t += 100) assert(speed(t) >= avg * 0.3, `pull-in doesn't stall (d0 ${d0}, t ${t}: ${speed(t).toFixed(2)} vs avg ${avg.toFixed(2)})`);
        assert(speed(seq.duration - 20) < speed(1500) * 0.1, "pull-in settles at the end");
    }
}
console.log("pull-in stall test passed");
