// trial/cameraShots.js
//
// Shot library for the 3D courtroom (trial/courtroom3d.js). Pure maths, no
// DOM and no Three.js: rigs are plain { pos: [x,y,z], look: [x,y,z], roll
// (rad), fov (deg) } objects that the courtroom turns into vectors.
//
// The cast are flat sprites that all face the centre of the ring, so every
// framing stays inside a ~±35° cone in front of the speaker. Variety comes
// from distance, height, pitch, FOV, roll, off-centre framing and motion.
//
// A shot kind is (ctx, rand) -> {
//     rigAt(t)   base framing at t ms (static kinds ignore t),
//     duration   ms of built-in motion (0 = static),
//     drift      { dolly, truck, pedestal, roll(rad) } layered on top,
//     driftMs    how long that drift takes,
//     punch      true if the shot reads best as a hard cut,
// }
// ctx (one actor):
//     ang, r     where the actor stands (radians, units from centre)
//     chestY     chest height of a 170 cm reference character
//     headY      this actor's head height
//     ringR      podium ring radius (where the cast stand)
//     fov        the dialogue-shot field of view
//     visible    world units top-to-bottom of a dialogue shot
//     distMul    Shot Distance setting
//     lift       Shot Height setting

const DEG = Math.PI / 180;

export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const lerp = (a, b, t) => a + (b - a) * t;
const sign = (rand) => (rand() < 0.5 ? -1 : 1);
const range = (rand, a, b) => a + rand() * (b - a);

// How far the camera can back away from the aim point (lx, lz) along the
// unit direction (cx, cz) before it reaches the podium ring, less a margin:
// any further and it ends up behind the cast across from the subject.
const RING_MARGIN = 0.4;
function ringChord(ctx, lx, lz, cx, cz) {
    const R = Math.max(0.3, ctx.ringR - RING_MARGIN);
    const b = lx * cx + lz * cz;
    const c = lx * lx + lz * lz - R * R;
    const disc = b * b - c;
    return disc > 0 ? Math.max(0.3, -b + Math.sqrt(disc)) : 0.3;
}

export function lerpRig(a, b, t) {
    return {
        pos: a.pos.map((v, i) => lerp(v, b.pos[i], t)),
        look: a.look.map((v, i) => lerp(v, b.look[i], t)),
        roll: lerp(a.roll, b.roll, t),
        fov: lerp(a.fov, b.fov, t),
    };
}

// Frame the actor described by ctx.
//   visible  world units top-to-bottom at the subject (sets distance)
//   fov      lens
//   lookY    aim height
//   yOff     camera height relative to lookY (pitch)
//   yaw      swing the camera around the subject (rad, stays frontal)
//   lateral  slide the aim point along the ring (puts the subject off-centre)
//   roll     dutch angle (rad)
//   maxD     cap the horizontal distance
//   ring     also keep the camera inside the podium ring (default), so it
//            never backs into the cast across from the subject
//   fitFov   when capped, widen the lens so `visible` still fits (default);
//            false keeps `fov` (wide shots ask for "as far back as possible")
export function frame(ctx, { visible = ctx.visible, fov = ctx.fov, lookY = ctx.chestY, yOff = -0.05, yaw = 0, lateral = 0, roll = 0, maxD = Infinity, ring = true, fitFov = true } = {}) {
    const sx = Math.sin(ctx.ang), sz = Math.cos(ctx.ang);
    const tx = Math.cos(ctx.ang), tz = -Math.sin(ctx.ang); // along the ring
    const lx = sx * ctx.r + tx * lateral;
    const lz = sz * ctx.r + tz * lateral;
    // From the subject back towards the camera, swung by `yaw`.
    const bx = -sx, bz = -sz;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cx = bx * cy - bz * sy;
    const cz = bx * sy + bz * cy;
    if (ring) maxD = Math.min(maxD, ringChord(ctx, lx, lz, cx, cz));
    let d = (visible / (2 * Math.tan((fov * DEG) / 2))) * (ctx.distMul || 1);
    if (d > maxD) {
        if (fitFov) fov = Math.min(70, (2 * Math.atan((visible * (ctx.distMul || 1)) / (2 * maxD))) / DEG);
        d = maxD;
    }
    return {
        pos: [lx + cx * d, lookY + yOff + (ctx.lift || 0), lz + cz * d],
        look: [lx, lookY, lz],
        roll,
        fov,
    };
}

const staticShot = (rig, extra = {}) => ({ rigAt: () => rig, duration: 0, ...extra });

export const SHOT_KINDS = {
    // Standard waist-up dialogue framing.
    cu(ctx, rand) {
        const drifts = [{ dolly: 0.08 }, { dolly: 0.05, truck: 0.12 }, { dolly: 0.05, truck: -0.12 }, { pedestal: 0.08, dolly: 0.04 }];
        return staticShot(frame(ctx), { drift: drifts[Math.floor(rand() * drifts.length)], driftMs: 9000 });
    },
    // Head and shoulders, a touch looser than cu, slightly lower aim.
    medium(ctx, rand) {
        return staticShot(frame(ctx, { visible: ctx.visible * 1.45, lookY: ctx.chestY - 0.12, lateral: range(rand, -0.15, 0.15) }),
            { drift: { dolly: 0.06, truck: sign(rand) * 0.1 }, driftMs: 8000 });
    },
    // Eyes and mouth fill the frame.
    ecu(ctx, rand) {
        return staticShot(frame(ctx, { visible: ctx.visible * 0.36, fov: range(rand, 18, 22), lookY: ctx.headY, yOff: 0 }),
            { drift: { dolly: 0.03, roll: sign(rand) * 0.6 * DEG }, driftMs: 7000, punch: true });
    },
    // Zoomed right out from across the ring: the neighbours and the room in shot.
    wide(ctx, rand) {
        const fov = range(rand, 46, 54);
        return staticShot(frame(ctx, { visible: 99, fov, fitFov: false, yOff: range(rand, 0.25, 0.55), lateral: range(rand, -0.4, 0.4) }),
            { drift: { truck: sign(rand) * 0.35, dolly: 0.04 }, driftMs: 9000 });
    },
    // High above the podiums on the far side: most of the ring is in frame.
    extremeWide(ctx, rand) {
        return staticShot(frame(ctx, { visible: 99, fov: range(rand, 48, 56), maxD: ctx.r + ctx.ringR + 2.4, ring: false, fitFov: false, yOff: range(rand, 2.2, 2.9), lateral: range(rand, -0.6, 0.6) }),
            { drift: { truck: sign(rand) * 0.6, pedestal: -0.15 }, driftMs: 10000 });
    },
    // Camera down at railing height, looking up.
    lowAngle(ctx, rand) {
        // Not too steep: most rooms have no ceiling to look up into.
        const lookY = ctx.headY - 0.42;
        return staticShot(frame(ctx, { visible: ctx.visible * 1.15, fov: ctx.fov + 2, lookY, yOff: 1.2 - lookY, lateral: range(rand, -0.12, 0.12) }),
            { drift: { pedestal: 0.12, dolly: 0.04 }, driftMs: 8000 });
    },
    // Looking down on the speaker from above head height.
    highAngle(ctx, rand) {
        return staticShot(frame(ctx, { visible: ctx.visible * 1.3, fov: ctx.fov + 4, lookY: ctx.chestY - 0.1, yOff: range(rand, 1.3, 1.7) }),
            { drift: { dolly: 0.07, truck: sign(rand) * 0.08 }, driftMs: 8000 });
    },
    // Canted frame.
    dutch(ctx, rand) {
        const s = sign(rand);
        return staticShot(frame(ctx, { visible: ctx.visible * 1.1, roll: s * range(rand, 8, 13) * DEG, lateral: s * 0.1 }),
            { drift: { roll: -s * 2 * DEG, dolly: 0.05 }, driftMs: 8000 });
    },
    // Swung round to one side (still in front of the sprite).
    threeQuarter(ctx, rand) {
        const s = sign(rand);
        return staticShot(frame(ctx, { visible: ctx.visible * 1.05, yaw: s * range(rand, 20, 28) * DEG }),
            { drift: { truck: -s * 0.18, dolly: 0.04 }, driftMs: 8500 });
    },
    // Rule-of-thirds: subject pushed to one side, room on the other.
    offCenter(ctx, rand) {
        const s = sign(rand);
        return staticShot(frame(ctx, { visible: ctx.visible * 1.35, fov: ctx.fov + 8, yaw: s * 30 * DEG, lateral: s * 0.5 }),
            { drift: { truck: s * 0.15 }, driftMs: 9000 });
    },
    // Starts high and loose, settles into the dialogue framing.
    craneDown(ctx, rand) {
        const end = frame(ctx);
        const start = frame(ctx, { visible: ctx.visible * 1.7, yOff: 2.2, lateral: range(rand, -0.3, 0.3) });
        const duration = 1500;
        return { rigAt: (t) => lerpRig(start, end, easeOut(clamp01(t / duration))), duration, drift: { dolly: 0.04 }, driftMs: 7000 };
    },
    // Slow zoom from a loose medium into a tight close-up.
    pushIn(ctx) {
        const start = frame(ctx, { visible: ctx.visible * 2.0, lookY: ctx.chestY - 0.05 });
        const end = frame(ctx, { visible: ctx.visible * 0.8, lookY: ctx.chestY + 0.12 });
        const duration = 2600;
        return { rigAt: (t) => lerpRig(start, end, easeInOut(clamp01(t / duration))), duration };
    },
    // Crash zoom: the lens snaps tight from where the camera already stands.
    snapZoom(ctx, rand) {
        const base = frame(ctx, { lookY: ctx.chestY + 0.15 });
        const wideFov = Math.min(60, ctx.fov * 1.9);
        const tightFov = ctx.fov * range(rand, 0.55, 0.65);
        const duration = 260;
        return {
            rigAt: (t) => ({ ...base, fov: lerp(wideFov, tightFov, easeOut(clamp01(t / duration))) }),
            duration,
            drift: { roll: sign(rand) * 1.2 * DEG },
            driftMs: 6000,
            punch: true,
        };
    },
};

export const SHOT_KIND_NAMES = Object.freeze(Object.keys(SHOT_KINDS));

// Weights per context. Missing kinds are never picked.
export const SHOT_WEIGHTS = Object.freeze({
    nsd: { cu: 3, medium: 2, ecu: 1.2, wide: 1.5, extremeWide: 0.8, lowAngle: 1.2, highAngle: 1, dutch: 1.2, threeQuarter: 1.6, offCenter: 1.2, craneDown: 0.7, pushIn: 1, snapZoom: 0.8 },
    // MPD panels are a third of the screen: favour tighter, readable shots.
    mpd: { cu: 3, medium: 2.2, ecu: 1.4, wide: 0.8, lowAngle: 1.4, highAngle: 1.1, dutch: 1.4, threeQuarter: 1.8, offCenter: 1, pushIn: 1, snapZoom: 0.6 },
});

// Weighted random kind that never repeats one of the last `avoidRecent`.
export function createShotPicker({ weights = SHOT_WEIGHTS.nsd, avoidRecent = 2, rand = Math.random } = {}) {
    const recent = [];
    const names = Object.keys(weights).filter((k) => SHOT_KINDS[k] && weights[k] > 0);
    return {
        next() {
            const pool = names.filter((k) => !recent.includes(k));
            const list = pool.length ? pool : names;
            const total = list.reduce((s, k) => s + weights[k], 0);
            let x = rand() * total;
            let pick = list[list.length - 1];
            for (const k of list) { x -= weights[k]; if (x <= 0) { pick = k; break; } }
            recent.push(pick);
            while (recent.length > Math.min(avoidRecent, Math.max(0, names.length - 1))) recent.shift();
            return pick;
        },
        reset() { recent.length = 0; },
    };
}

export function buildShot(kind, ctx, rand = Math.random) {
    const fn = SHOT_KINDS[kind] || SHOT_KINDS.cu;
    return { kind: SHOT_KINDS[kind] ? kind : 'cu', ...fn(ctx, rand) };
}

// ── Intro sequences ─────────────────────────────────────────────────────────
// (ctx, rand) -> { rigAt(t) defined for every t >= 0, settle: ms after which
// the move is in its slow tail }. The courtroom runs them as a looping shot
// until the first line swoops away.
// ctx:
//     seats      [shot ctx per seated actor, in seating order] (≥1)
//     start      index into seats to begin from (the first speaker)
//     ringR, chestY, dir (1 / -1 seating direction)
//     throneAng, throneY

const TAU = Math.PI * 2;
const ringPoint = (ang, r, y) => [Math.sin(ang) * r, y, Math.cos(ang) * r];

function orbitRig(ctx, ang) {
    const back = 1.6;
    return {
        pos: [-Math.sin(ang) * back, 3.3, -Math.cos(ang) * back],
        look: ringPoint(ang, ctx.ringR, 1.15),
        roll: 0,
        fov: 52,
    };
}

export const INTRO_SEQUENCES = {
    // Straight down on the ring, turning; dive to the centre; whip round
    // every participant; settle on the first speaker.
    birdsEyeDive(ctx, rand) {
        const n = ctx.seats.length;
        const a0 = ctx.seats[ctx.start].ang;
        const spin0 = rand() * TAU;
        const A = 1700, B = 1100, perSeat = Math.max(260, Math.min(520, 2800 / n));
        const C = perSeat * n;
        const centreY = ctx.chestY + 0.05;
        const overhead = (t) => {
            const a = spin0 + ctx.dir * t * 0.00035;
            return { pos: [Math.sin(a) * 1.1, 15 - 1.6 * easeOut(clamp01(t / A)), Math.cos(a) * 1.1], look: [0, 0.4, 0], roll: 0, fov: 58 };
        };
        const centreLook = (ang, fov) => ({ pos: [0, centreY, 0], look: ringPoint(ang, ctx.ringR, ctx.chestY), roll: 0, fov });
        // Order: start with the seat after the first speaker so the pan ends on them.
        const order = Array.from({ length: n }, (_, i) => ctx.seats[(ctx.start + 1 + i) % n].ang);
        const firstPan = order[0];
        return {
            settle: A + B + C,
            rigAt(t) {
                if (t < A) return overhead(t);
                if (t < A + B) {
                    const k = easeInOut((t - A) / B);
                    return lerpRig(overhead(A), centreLook(firstPan, 42), k);
                }
                if (t < A + B + C) {
                    const u = (t - A - B) / perSeat;
                    const i = Math.min(n - 1, Math.floor(u));
                    const f = u - i;
                    // Snap 55% of the way, hold the rest: a beat on every face.
                    const k = easeInOut(clamp01(f / 0.55));
                    let from = i === 0 ? firstPan : order[i - 1];
                    let to = order[i];
                    let d = to - from;
                    while (d > Math.PI) d -= TAU;
                    while (d < -Math.PI) d += TAU;
                    return centreLook(i === 0 ? firstPan : from + d * k, 42 - 6 * clamp01(u / n));
                }
                // Tail: a slow push on the first speaker from the centre.
                const tail = t - A - B - C;
                const r = centreLook(order[n - 1] ?? a0, 36);
                r.fov = 36 - 6 * easeOut(clamp01(tail / 4000));
                return r;
            },
        };
    },
    // The original: an elevated orbit round the room.
    orbit(ctx) {
        const a0 = ctx.seats[ctx.start].ang;
        const speed = 150 * DEG / 1000;
        return { settle: 0, rigAt: (t) => orbitRig(ctx, a0 + ctx.dir * t * speed) };
    },
    // Hard cuts across the cast, each a different framing.
    podiumMontage(ctx, rand) {
        const n = ctx.seats.length;
        const kinds = ['lowAngle', 'dutch', 'ecu', 'threeQuarter', 'highAngle', 'cu', 'offCenter'];
        const seq = Array.from({ length: n }, (_, i) => (ctx.start + 1 + i) % n);
        const shots = seq.map((s, i) => buildShot(kinds[(i + Math.floor(rand() * kinds.length)) % kinds.length], ctx.seats[s], rand));
        const each = Math.max(380, Math.min(700, 5200 / n));
        return {
            settle: each * n,
            rigAt(t) {
                const i = Math.min(n - 1, Math.floor(t / each));
                const local = t - i * each;
                const shot = shots[i];
                const r = shot.rigAt(Math.min(local, shot.duration || 0));
                // A small push inside every cut so none of them sit dead still.
                const k = Math.min(1, local / each);
                const f = 1 - 0.05 * k;
                const pos = r.pos.map((v, j) => r.look[j] + (v - r.look[j]) * f);
                return { ...r, pos };
            },
        };
    },
    // Monokuma on the throne, then up and back over the ring, turning.
    throneSweep(ctx, rand) {
        const ta = ctx.throneAng;
        const camR = ctx.ringR + 0.6;
        const closeUp = (t) => ({
            pos: ringPoint(ta, camR - 0.4 * easeOut(clamp01(t / 1400)), ctx.throneY + 0.1),
            look: ringPoint(ta, 5.1, ctx.throneY),
            roll: 0,
            fov: 30,
        });
        const s = ctx.dir * (rand() < 0.5 ? 1 : -1);
        const high = (t) => {
            const a = ta + Math.PI + s * t * 0.0011;
            return { pos: [Math.sin(a) * 0.6, 5.2, Math.cos(a) * 0.6], look: ringPoint(a + Math.PI, ctx.ringR + 0.4, 1.3), roll: 0, fov: 56 };
        };
        const A = 1500, B = 1100;
        return {
            settle: A + B,
            rigAt(t) {
                if (t < A) return closeUp(t);
                if (t < A + B) return lerpRig(closeUp(A), high(0), easeInOut((t - A) / B));
                return high(t - A - B);
            },
        };
    },
    // Low dolly circling just inside the podiums, looking at the faces ahead.
    lowRingPan(ctx, rand) {
        const a0 = ctx.seats[ctx.start].ang;
        const s = ctx.dir * (rand() < 0.5 ? 1 : -1);
        const speed = 55 * DEG / 1000;
        const r = Math.max(0.4, ctx.ringR - 1.0);
        return {
            settle: 0,
            rigAt(t) {
                const a = a0 - s * 1.2 + s * t * speed;
                return { pos: ringPoint(a, r, 1.35), look: ringPoint(a + s * 0.75, ctx.ringR, ctx.chestY - 0.1), roll: -s * 3 * DEG, fov: 46 };
            },
        };
    },
};

export const INTRO_NAMES = Object.freeze(Object.keys(INTRO_SEQUENCES));

let lastIntro = '';
export function pickIntro(rand = Math.random, names = INTRO_NAMES) {
    const pool = names.filter((n) => n !== lastIntro);
    const list = pool.length ? pool : names;
    lastIntro = list[Math.floor(rand() * list.length)];
    return lastIntro;
}
