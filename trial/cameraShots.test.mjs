import { INTRO_SEQUENCES, INTRO_NAMES, INTRO_LABELS, CAMERA_MOVES, pickIntro, sweepAngle } from "./cameraShots.js";

function assert(cond, msg) {
    if (!cond) throw new Error(msg);
}

function seeded(seed = 1) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const finite = (rig) => [...rig.pos, ...rig.look, rig.roll, rig.fov].every(Number.isFinite);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const ctxFor = (startAng, dir) => ({ startAng, ringR: 2.2, chestY: 1.72, dir, throneAng: Math.PI, throneY: 1.9 });

// sweepAngle eases in and is continuous with a constant-speed tail.
{
    const speed = 0.001;
    assert(sweepAngle(0, speed, 700) === 0, "starts at 0");
    const a = sweepAngle(699.999, speed, 700), b = sweepAngle(700.001, speed, 700);
    assert(Math.abs(a - b) < 1e-5, "continuous at the end of the ease");
    const v1 = sweepAngle(2001, speed) - sweepAngle(2000, speed);
    assert(Math.abs(v1 - speed) < 1e-9, "constant speed after the ease");
}

// Every intro: finite everywhere and smooth, with no cuts. A cut would show up
// as a jump in camera position or aim between two frames 16 ms apart.
{
    const rand = seeded(11);
    for (const name of INTRO_NAMES) {
        assert(INTRO_LABELS[name], `${name} has a label`);
        for (const [startAng, dir] of [[0, 1], [2.5, -1], [5.9, 1]]) {
            const seq = INTRO_SEQUENCES[name](ctxFor(startAng, dir), rand);
            let prev = seq.rigAt(0);
            for (let t = 16; t < 12000; t += 16) {
                const r = seq.rigAt(t);
                assert(finite(r), `${name} finite at ${t}`);
                assert(dist(r.pos, prev.pos) < 0.35, `${name} camera jumps at ${t}`);
                assert(dist(r.look, prev.look) < 0.35, `${name} aim jumps at ${t}`);
                assert(Math.abs(r.fov - prev.fov) < 2, `${name} lens jumps at ${t}`);
                prev = r;
            }
        }
    }
}

// Every intro keeps turning across the participants after its opening: the
// aim point's angle around the ring keeps moving in its tail.
{
    const rand = seeded(5);
    for (const name of INTRO_NAMES) {
        const seq = INTRO_SEQUENCES[name](ctxFor(0, 1), rand);
        const ang = (t) => { const l = seq.rigAt(t).look; return Math.atan2(l[0], l[2]); };
        let moved = 0;
        for (let t = 4000; t < 6000; t += 50) {
            let d = ang(t + 50) - ang(t);
            while (d > Math.PI) d -= Math.PI * 2;
            while (d < -Math.PI) d += Math.PI * 2;
            moved += Math.abs(d);
        }
        assert(moved > 0.5, `${name} rotates across the ring (${moved.toFixed(2)} rad in 2 s)`);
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

// The extra camera moves (Mass Panic opening): finite and smooth, and never
// offered as a random Nonstop Debate intro.
{
    const rand = seeded(17);
    for (const [name, fn] of Object.entries(CAMERA_MOVES)) {
        assert(!INTRO_NAMES.includes(name), `${name} stays out of the NSD pool`);
        const seq = fn(ctxFor(1.2, -1), rand);
        let prev = seq.rigAt(0);
        for (let t = 16; t < 8000; t += 16) {
            const r = seq.rigAt(t);
            assert(finite(r), `${name} finite at ${t}`);
            assert(dist(r.pos, prev.pos) < 0.35 && dist(r.look, prev.look) < 0.35, `${name} smooth at ${t}`);
            prev = r;
        }
    }
}

console.log("cameraShots tests passed");
