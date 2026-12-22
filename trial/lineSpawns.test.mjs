import { normalizeSpawn, compileSpawn, pickSpawn, restPoint, SPAWN_TEMPLATES, SPAWN_FIELDS } from "./lineSpawns.js";
function assert(c, m) { if (!c) throw new Error(m); }
function seeded(seed = 1) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// Normalising: junk out, keys sorted, first key at 0, ranges ordered, limits.
{
    const n = normalizeSpawn({ modes: ["nsd", "zzz"], enter: [{ t: 300, x: "0.5" }, { t: 50, opacity: [1, 0] }], exit: [{ t: 0, x: 1 }, { t: 200, scale: 99 }], layouts: ["columns", "nope"], weight: 50, spawn: { x: [0.9, 0.1] } });
    assert(n.modes.join() === "nsd" && n.weight === 10 && n.layouts.join() === "columns", "meta cleaned");
    assert(n.enter[0].t === 0 && n.enter[0].opacity[0] === 0 && n.enter[1].x === 0.5, "keys sorted, first at 0, range ordered");
    assert(n.exit.length === 1 && n.exit[0].scale === 8, "exit t=0 dropped, scale clamped");
    assert(n.spawn.x[0] === 0.1 && n.spawn.y === null, "spawn range");
    assert(normalizeSpawn({}).enter.length === 1 && normalizeSpawn({}).modes[0] === "nsd", "empty spec usable");
}

// Enter / hold / exit timing, carry-forward, at several life lengths.
{
    const spec = { mirror: false,
        enter: [{ t: 0, x: -0.4, opacity: 0 }, { t: 400, x: 0, opacity: 1, ease: "linear" }],
        hold: { x: 0.1 }, exit: [{ t: 200, opacity: 0, ease: "linear" }] };
    const c = compileSpawn(spec, seeded(1));
    assert(c.enterMs === 400 && c.exitMs === 200, "durations");
    const v0 = c.valuesAt(0, 3000), v2 = c.valuesAt(200, 3000);
    assert(near(v0.x, -0.4) && near(v0.opacity, 0) && near(v2.x, -0.2) && near(v2.opacity, 0.5), "enter interpolates");
    assert(v2.scale === 1 && v2.z === 0, "untouched fields default");
    const h = c.valuesAt(1400, 3000);
    assert(near(h.x, 0.1) && near(h.opacity, 1), "hold drifts (0.1/s for 1 s)");
    for (const life of [1000, 3000, 8000]) {
        const atStart = c.valuesAt(life - 200, life), mid = c.valuesAt(life - 100, life), end = c.valuesAt(life, life);
        assert(near(atStart.opacity, 1) && near(mid.opacity, 0.5) && near(end.opacity, 0), `exit fades over the last 200 ms (life ${life})`);
        assert(near(mid.x, atStart.x), "exit keeps the held x when it doesn't set one");
    }
    // A life shorter than enter+exit: the exit starts right after the entrance.
    const s = c.valuesAt(450, 300);
    assert(s.opacity < 1 && s.opacity > 0, "short life still exits");
    assert(c.valuesAt(5000, Infinity).opacity === 1, "infinite life never exits");
}

// Ranges sample once per line; mirror flips x, rotation and the spawn point.
{
    const spec = { enter: [{ t: 0, x: -0.3, rot: [10, 20] }, { t: 100 }], spawn: { x: 0.2, y: 0.5 } };
    const seen = new Set();
    const rand = seeded(7);
    for (let i = 0; i < 30; i++) {
        const c = compileSpawn(spec, rand);
        const a = c.valuesAt(0), b = c.valuesAt(50);
        assert(a.rot === b.rot && Math.abs(a.rot) >= 10 && Math.abs(a.rot) <= 20, "range sampled once");
        assert((c.flip < 0) === (a.x > 0) && (c.flip < 0) === near(c.spawn.x, 0.8), "mirror flips x and the spawn");
        seen.add(c.flip);
    }
    assert(seen.size === 2, "mirrored both ways");
    const fixed = compileSpawn({ ...spec, mirror: false }, seeded(3));
    assert(fixed.flip === 1 && near(fixed.spawn.x, 0.2), "no mirror");
}

// pickSpawn: built-ins (null) share the pool; weight 0 = only user presets;
// templates never picked; mode filter.
{
    const mine = { id: "user:a", modes: ["nsd"], enter: [{ t: 0 }] };
    const rs = { id: "user:b", modes: ["rs"], enter: [{ t: 0 }] };
    const rand = seeded(5);
    let nulls = 0, hits = 0;
    for (let i = 0; i < 400; i++) { const p = pickSpawn("nsd", { extra: [mine, rs], builtinWeight: 1, rand }); if (p) { hits++; assert(p.id === "user:a", "mode filter"); } else nulls++; }
    assert(nulls > 120 && hits > 120, "about half built-in at weight 1");
    for (let i = 0; i < 50; i++) assert(pickSpawn("nsd", { extra: [mine], builtinWeight: 0, rand })?.id === "user:a", "weight 0 = only mine");
    assert(pickSpawn("nsd", { extra: [...SPAWN_TEMPLATES], builtinWeight: 0, rand }) === null, "templates never picked");
    assert(pickSpawn("mpd", { extra: [mine], rand }) === null, "no preset for that mode");
}

// Templates: valid, smooth start (invisible or offscreen-free), rest on screen.
{
    for (const t of SPAWN_TEMPLATES) {
        assert(t.builtin && t.modes.length && t.enter.length >= 2 && t.exit.length >= 1, `${t.id} complete`);
        const r = restPoint(t);
        assert(r.x > 0.02 && r.x < 0.98 && r.y > 0.02 && r.y < 0.98, `${t.id} rests on screen`);
        const c = compileSpawn(t, seeded(9));
        const life = 5000;
        for (let tt = 0; tt <= life; tt += 25) {
            const v = c.valuesAt(tt, life);
            assert(SPAWN_FIELDS.every((f) => Number.isFinite(v[f])), `${t.id} finite at ${tt}`);
        }
        assert(c.valuesAt(life, life).opacity < 0.05 || c.valuesAt(life, life).scale < 0.5, `${t.id} gone at the end`);
    }
}

console.log("lineSpawns tests passed");
