// trial/cameraShots.js
//
// Debate intro camera moves for the 3D courtroom (trial/courtroom3d.js).
// Pure maths, no DOM and no Three.js: rigs are plain { pos: [x,y,z],
// look: [x,y,z], roll (rad), fov (deg) } objects that the courtroom turns
// into vectors.
//
// Every intro opens differently, but all of them are built around the same
// thing: a smooth, continuous rotation across the participants (no cuts, no
// stepping). The cast are flat sprites that face the centre of the ring, so
// the camera always looks outward from inside the ring.
//
// An intro is (ctx, rand) -> { rigAt(t) defined for every t >= 0 }. The
// courtroom runs it as a looping shot until something replaces it.
// ctx:
//     startAng   where the rotation should begin (the first speaker)
//     ringR      podium ring radius (where the cast stand)
//     chestY     chest height of a 170 cm reference character
//     dir        1 / -1: the seating direction
//     throneAng, throneY   Monokuma's throne

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);
// Gentlest peak speed of the three: used for long moves like the dive.
export const easeInOutSine = (t) => (1 - Math.cos(Math.PI * t)) / 2;
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const lerp = (a, b, t) => a + (b - a) * t;

export function lerpRig(a, b, t) {
    return {
        pos: a.pos.map((v, i) => lerp(v, b.pos[i], t)),
        look: a.look.map((v, i) => lerp(v, b.look[i], t)),
        roll: lerp(a.roll, b.roll, t),
        fov: lerp(a.fov, b.fov, t),
    };
}

const ringPoint = (ang, r, y) => [Math.sin(ang) * r, y, Math.cos(ang) * r];

// Angle travelled after t ms at `speed` rad/ms, easing up to speed over
// `accel` ms so a sweep never starts with a jolt.
export function sweepAngle(t, speed, accel = 700) {
    if (t <= 0) return 0;
    if (t < accel) return (speed * t * t) / (2 * accel);
    return speed * (t - accel / 2);
}

// The shared move: the camera stands just behind the ring centre and turns
// smoothly, taking in the participants one after another.
//   back   how far behind the centre the camera stands (wider when larger)
//   y      camera height; lookY: aim height on the podiums
function sweepRig(ctx, ang, { back = 0.7, y = ctx.chestY + 0.2, lookY = ctx.chestY - 0.05, fov = 42, roll = 0 } = {}) {
    return {
        pos: [-Math.sin(ang) * back, y, -Math.cos(ang) * back],
        look: ringPoint(ang, ctx.ringR, lookY),
        roll,
        fov,
    };
}

export const INTRO_SEQUENCES = {
    // Straight down on the ring, turning; dive to the centre; then the sweep.
    birdsEyeDive(ctx, rand) {
        const spin0 = rand() * TAU;
        const A = 1400, B = 1400;
        const speed = 80 * DEG / 1000;
        const overhead = (t) => {
            const a = spin0 + ctx.dir * t * 0.0004;
            return { pos: [Math.sin(a) * 1.1, 15 - 1.6 * easeOut(clamp01(t / A)), Math.cos(a) * 1.1], look: [0, 0.4, 0], roll: 0, fov: 58 };
        };
        const sweep = (t) => sweepRig(ctx, ctx.startAng + ctx.dir * sweepAngle(t, speed, 900));
        return {
            rigAt(t) {
                if (t < A) return overhead(t);
                // The sweep is already turning while the camera dives, so the
                // two moves hand over without a stop.
                if (t < A + B) return lerpRig(overhead(t), sweep(t - A), easeInOutSine((t - A) / B));
                return sweep(t - A);
            },
        };
    },
    // An elevated orbit round the room, looking across at the far podiums.
    orbit(ctx) {
        const speed = 110 * DEG / 1000;
        return {
            rigAt: (t) => sweepRig(ctx, ctx.startAng + ctx.dir * sweepAngle(t, speed, 500), { back: 1.6, y: 3.3, lookY: 1.15, fov: 52 }),
        };
    },
    // Monokuma on the throne, then a smooth swing round into the sweep.
    throneSweep(ctx) {
        const ta = ctx.throneAng;
        const camR = ctx.ringR + 0.6;
        const speed = 75 * DEG / 1000;
        const closeUp = (t) => ({
            pos: ringPoint(ta, camR - 0.4 * easeOut(clamp01(t / 1400)), ctx.throneY + 0.1),
            look: ringPoint(ta, 5.1, ctx.throneY),
            roll: 0,
            fov: 30,
        });
        // Start the sweep beside the throne so the swing is short and smooth.
        const a0 = ta + ctx.dir * 0.6;
        const sweep = (t) => sweepRig(ctx, a0 + ctx.dir * sweepAngle(t, speed, 900), { back: 0.9, fov: 46 });
        const A = 1400, B = 1000;
        return {
            rigAt(t) {
                if (t < A) return closeUp(t);
                if (t < A + B) return lerpRig(closeUp(A), sweep(t - A), easeInOut((t - A) / B));
                return sweep(t - A);
            },
        };
    },
    // Low dolly circling just inside the podiums, looking at the faces ahead.
    lowRingPan(ctx, rand) {
        const s = ctx.dir * (rand() < 0.5 ? 1 : -1);
        const speed = 55 * DEG / 1000;
        const r = Math.max(0.4, ctx.ringR - 1.0);
        return {
            rigAt(t) {
                const a = ctx.startAng - s * 1.2 + s * sweepAngle(t, speed, 600);
                return { pos: ringPoint(a, r, 1.35), look: ringPoint(a + s * 0.75, ctx.ringR, ctx.chestY - 0.1), roll: -s * 3 * DEG, fov: 46 };
            },
        };
    },
    // Starts tight on the faces from the centre and rises and widens as it
    // turns, ending high over the ring.
    risingSweep(ctx) {
        const speed = 70 * DEG / 1000;
        const rise = 5200;
        return {
            rigAt(t) {
                const k = easeInOut(clamp01(t / rise));
                return sweepRig(ctx, ctx.startAng + ctx.dir * sweepAngle(t, speed, 700), {
                    back: lerp(0.3, 1.5, k),
                    y: lerp(ctx.chestY + 0.05, 3.6, k),
                    lookY: lerp(ctx.chestY + 0.05, 1.2, k),
                    fov: lerp(34, 54, k),
                });
            },
        };
    },
};

export const INTRO_NAMES = Object.freeze(Object.keys(INTRO_SEQUENCES));

// Labels for the Controls Panel preview.
export const INTRO_LABELS = Object.freeze({
    birdsEyeDive: "Bird's-eye dive",
    orbit: 'Orbit',
    throneSweep: 'Throne sweep',
    lowRingPan: 'Low ring pan',
    risingSweep: 'Rising sweep',
});

let lastIntro = '';
export function pickIntro(rand = Math.random, names = INTRO_NAMES) {
    const pool = names.filter((n) => n !== lastIntro);
    const list = pool.length ? pool : names;
    lastIntro = list[Math.floor(rand() * list.length)];
    return lastIntro;
}
