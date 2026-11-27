import {
    SHOT_KIND_NAMES, SHOT_WEIGHTS, buildShot, createShotPicker, frame,
    INTRO_SEQUENCES, INTRO_NAMES, pickIntro,
} from "./cameraShots.js";

function assert(cond, msg) {
    if (!cond) throw new Error(msg);
}

function seeded(seed = 1) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const finite = (rig) => [...rig.pos, ...rig.look, rig.roll, rig.fov].every(Number.isFinite);

function actorCtx(ang) {
    return { ang, r: 2.2, chestY: 1.72, headY: 2.1, ringR: 2.2, fov: 32, visible: 1.8, distMul: 1, lift: 0 };
}

// frame() with defaults reproduces the old dialogue framing: camera across
// the ring centre, aimed at the chest.
{
    const ctx = actorCtx(0.7);
    const r = frame(ctx);
    const d = 1.8 / (2 * Math.tan((32 * Math.PI / 180) / 2));
    assert(Math.abs(r.look[0] - Math.sin(0.7) * 2.2) < 1e-9, "look x on the actor");
    assert(Math.abs(r.pos[0] - Math.sin(0.7) * (2.2 - d)) < 1e-9, "camera across the centre");
    assert(Math.abs(r.pos[1] - (1.72 - 0.05)) < 1e-9, "camera at chest height");
}

// Every kind builds a finite rig at the start and end of its motion, from
// every angle, and stays in front of the sprite (the cast face the centre).
{
    const rand = seeded(7);
    for (const kind of SHOT_KIND_NAMES) {
        for (let i = 0; i < 16; i++) {
            const ang = (i / 16) * Math.PI * 2;
            const ctx = actorCtx(ang);
            const shot = buildShot(kind, ctx, rand);
            assert(shot.kind === kind, `kind name kept: ${kind}`);
            for (const t of [0, (shot.duration || 0) / 2, shot.duration || 0, 99999]) {
                const r = shot.rigAt(t);
                assert(finite(r), `${kind} finite at t=${t}`);
                // Facing check: the camera must sit on the inward side of the actor.
                const inward = [-Math.sin(ang), -Math.cos(ang)];
                const toCam = [r.pos[0] - Math.sin(ang) * 2.2, r.pos[2] - Math.cos(ang) * 2.2];
                const len = Math.hypot(...toCam) || 1;
                const cos = (toCam[0] * inward[0] + toCam[1] * inward[1]) / len;
                assert(cos > Math.cos((40 * Math.PI) / 180), `${kind} stays frontal (cos ${cos.toFixed(2)})`);
                assert(r.fov > 5 && r.fov < 90, `${kind} sane fov`);
                // Below head height the camera must stay inside the podium
                // ring, or it backs into the cast across from the subject.
                if (r.pos[1] < 2.6) assert(Math.hypot(r.pos[0], r.pos[2]) < 2.2 - 0.2, `${kind} inside the ring at t=${t}`);
            }
        }
    }
}

// Picker never repeats one of the last two picks.
{
    const picker = createShotPicker({ weights: SHOT_WEIGHTS.nsd, avoidRecent: 2, rand: seeded(3) });
    const picks = Array.from({ length: 400 }, () => picker.next());
    for (let i = 2; i < picks.length; i++) {
        assert(picks[i] !== picks[i - 1] && picks[i] !== picks[i - 2], `no repeat at ${i}`);
    }
    const used = new Set(picks);
    assert(used.size >= SHOT_KIND_NAMES.length - 1, `picker covers the library (${used.size})`);
}

// Picker with a two-kind table still alternates instead of locking up.
{
    const picker = createShotPicker({ weights: { cu: 1, ecu: 1 }, avoidRecent: 2, rand: seeded(5) });
    const picks = Array.from({ length: 10 }, () => picker.next());
    for (let i = 1; i < picks.length; i++) assert(picks[i] !== picks[i - 1], "alternates");
}

// Intros: finite everywhere, for 1 and many seats, every start seat.
{
    const rand = seeded(11);
    for (const name of INTRO_NAMES) {
        for (const n of [1, 3, 8, 16]) {
            const seats = Array.from({ length: n }, (_, i) => actorCtx((i / n) * Math.PI * 2));
            for (const start of [0, n - 1]) {
                const seq = INTRO_SEQUENCES[name]({ seats, start, ringR: 2.2, chestY: 1.72, dir: 1, throneAng: Math.PI, throneY: 1.9 }, rand);
                for (let t = 0; t < 12000; t += 97) assert(finite(seq.rigAt(t)), `${name} n=${n} finite at ${t}`);
                assert(Number.isFinite(seq.settle), `${name} settle`);
            }
        }
    }
}

// pickIntro never picks the same intro twice in a row.
{
    const rand = seeded(13);
    let prev = pickIntro(rand);
    for (let i = 0; i < 100; i++) {
        const next = pickIntro(rand);
        assert(next !== prev, "intro varies");
        prev = next;
    }
}

console.log("cameraShots tests passed");
