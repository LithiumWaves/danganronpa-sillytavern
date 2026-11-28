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

// Debate statement shots stay near the standard framing (3D text is placed against it).
{
    for (const m of BUILTIN_MOVES.filter((x) => x.anchor === "target" && x.uses.some((u) => u.startsWith("debate")))) {
        for (const k of m.keys) {
            const yaw = Array.isArray(k.yaw) ? Math.max(...k.yaw.map(Math.abs)) : Math.abs(k.yaw ?? 0);
            assert(yaw <= 16, `${m.id} yaw stays small`);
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
