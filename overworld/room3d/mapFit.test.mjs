// node overworld/room3d/mapFit.test.mjs
import { fitSimilarity, mapHeading } from './mapFit.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// A known transform: rotate 30 degrees, scale 4, offset (100, 50).
const th = Math.PI / 6, k = 4;
const T = ([x, z]) => [100 + k * (Math.cos(th) * x - Math.sin(th) * z), 50 + k * (Math.sin(th) * x + Math.cos(th) * z)];
const pairs = [[0, 0], [10, 0], [3, 7]].map(a => ({ a, b: T(a) }));
const fit = fitSimilarity(pairs);
assert(fit && !fit.mirror && near(fit.scale, k, 1e-9) && near(fit.angle, th, 1e-9), 'recovers rotation and scale');
const q = fit.apply([5, -2]); const t = T([5, -2]);
assert(near(q[0], t[0], 1e-9) && near(q[1], t[1], 1e-9), 'maps a new point');

// Two points are enough.
assert(fitSimilarity(pairs.slice(0, 2)), 'two pairs fit');
assert(fitSimilarity(pairs.slice(0, 1)) === null, 'one pair does not');

// A mirrored map.
const M = ([x, z]) => [x * 2, -z * 2];
const mfit = fitSimilarity([[0, 0], [5, 0], [0, 5], [3, 3]].map(a => ({ a, b: M(a) })));
const mq = mfit.apply([2, 1]);
assert(mfit.error < 1e-9 && near(mq[0], 4, 1e-9) && near(mq[1], -2, 1e-9), 'mirrored map fits: ' + JSON.stringify(mfit));

// Heading: identity-like map where hallway -Z is map up.
const id = fitSimilarity([[0, 0], [1, 0], [0, 1]].map(a => ({ a, b: a })));
assert(near(mapHeading(id, 0), 0, 1e-9), 'facing -Z points up the map');
assert(near(mapHeading(id, -Math.PI / 2), Math.PI / 2, 1e-9), 'facing +X points right');

console.log('mapFit: all tests passed');

// A map laid on the floor: world <-> map round trip, and recovering the
// placement from a door fit.
{
    const { placedMapFit, mapFitFromSimilarity } = await import('./mapFit.js');
    for (const mf of [{ x: 3, z: -7, rot: 0.6, scale: 0.05, mirror: false }, { x: -2, z: 4, rot: -2.1, scale: 0.12, mirror: true }]) {
        const f = placedMapFit(mf);
        const w = f.toWorld([100, 40]);
        const m = f.apply(w);
        assert(near(m[0], 100, 1e-9) && near(m[1], 40, 1e-9), 'placed map round trip');
        const c = f.toWorld([240, 136]);
        assert(near(c[0], mf.x, 1e-9) && near(c[1], mf.z, 1e-9), 'map centre at (x, z)');
        // Fit from door pairs made with this placement, then recover it.
        const pairs = [[0, 0], [6, 1], [-3, 5]].map(a => ({ a, b: f.apply(a) }));
        const back = mapFitFromSimilarity(fitSimilarity(pairs));
        assert(near(back.scale, mf.scale, 1e-9) && back.mirror === mf.mirror, 'scale and mirror recovered ' + JSON.stringify(back));
        const g = placedMapFit(back);
        const p = g.apply([2.5, -1.5]), q = f.apply([2.5, -1.5]);
        assert(near(p[0], q[0], 1e-7) && near(p[1], q[1], 1e-7), 'same mapping from recovered placement');
    }
    assert(placedMapFit({ x: 0, z: 0, scale: 0 }) === null, 'no scale, no fit');
    console.log('mapFit: placed map ok');
}

// A map in pieces: the spot picks its piece; turning about a piece's middle
// keeps that middle in place.
{
    const { placedMapFit, composeMapFit, mapFitAbout } = await import('./mapFit.js');
    const base = { x: 0, z: 0, rot: 0, scale: 0.1, mirror: false };
    const piece = { rect: [0, 0, 100, 100], x: 50, z: 0, rot: 0, scale: 0.1, mirror: false };
    const f = composeMapFit(base, [piece]);
    const onPiece = placedMapFit(piece).toWorld([50, 50]);
    const m = f.apply(onPiece);
    assert(near(m[0], 50, 1e-9) && near(m[1], 50, 1e-9), 'a spot over the piece maps through the piece');
    const elsewhere = placedMapFit(base).toWorld([300, 200]);
    const m2 = f.apply(elsewhere);
    assert(near(m2[0], 300, 1e-9) && near(m2[1], 200, 1e-9), 'elsewhere maps through the base');
    const turned = mapFitAbout(piece, [50, 50], { rot: 1.2, scale: 0.2 });
    const c0 = placedMapFit(piece).toWorld([50, 50]), c1 = placedMapFit(turned).toWorld([50, 50]);
    assert(near(c0[0], c1[0], 1e-9) && near(c0[1], c1[1], 1e-9), 'turning about the middle keeps it put');
    assert(mapHeading(f, 0, onPiece) !== undefined, 'heading over a piece');
    console.log('mapFit: pieces ok');
}

// Matched points: exact at each pair, smooth between, mirror found.
{
    const { warpFit, hallwayFit } = await import('./mapFit.js');
    const close = (p, q, tol = 1e-6) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol;
    // An L-shaped corridor whose map draws the second leg half as long.
    const pairs = [
        { a: [0, 0], b: [100, 100] },
        { a: [20, 0], b: [300, 100] },
        { a: [20, 20], b: [300, 200] },   // second leg: 20 m -> 100 points
    ];
    const f = warpFit(pairs);
    for (const p of pairs) assert(close(f.apply(p.a), p.b), 'exact at each pair');
    const mid1 = f.apply([10, 0]), mid2 = f.apply([20, 10]);
    assert(Math.abs(mid1[0] - 200) < 15 && Math.abs(mid1[1] - 100) < 15, 'halfway down the first leg: ' + mid1);
    assert(Math.abs(mid2[0] - 300) < 15 && Math.abs(mid2[1] - 150) < 15, 'halfway down the second leg: ' + mid2);
    // Mirrored map.
    const m = warpFit([{ a: [0, 0], b: [0, 0] }, { a: [10, 0], b: [-10, 0] }, { a: [0, 10], b: [0, 10] }]);
    assert(close(m.apply([5, 5]), [-5, 5], 1e-3) && m.mirror, 'mirror found: ' + m.apply([5, 5]));
    assert(warpFit([{ a: [0, 0], b: [0, 0] }]) === null, 'one pair is not enough');
    // hallwayFit: points win over a placement; a half-set point is skipped.
    const cfg = { mapPoints: [{ at: [0, 0], map: [1, 1] }, { at: [1, 0], map: [2, 1] }, { at: [5, 5] }], mapFit: { x: 0, z: 0, rot: 0, scale: 1 } };
    assert(hallwayFit(cfg).warped && close(hallwayFit(cfg).apply([1, 0]), [2, 1]), 'points win');
    assert(!hallwayFit({ mapPoints: [], mapFit: { x: 0, z: 0, rot: 0, scale: 1 } }).warped, 'else the placement');
    console.log('mapFit: matched points ok');
}

// A picture that isn't 480x272 sits fitted and centred in the map space.
{
    const { pictureRect, stretchedToFitted } = await import('./mapFit.js');
    const r = pictureRect(1400, 1000);               // taller than 480:272
    if (Math.abs(r.h - 272) > 1e-9 || Math.abs(r.w - 380.8) > 1e-9 || Math.abs(r.x - 49.6) > 1e-9 || r.y !== 0) throw new Error(`pictureRect: ${JSON.stringify(r)}`);
    const p = stretchedToFitted([480, 136], r);
    if (Math.abs(p[0] - 430.4) > 1e-9 || Math.abs(p[1] - 136) > 1e-9) throw new Error(`stretchedToFitted: ${p}`);
    const same = pictureRect(960, 544);
    if (same.x !== 0 || same.y !== 0 || same.w !== 480 || same.h !== 272) throw new Error('480:272 picture fills the space');
    console.log('mapFit: picture rect ok');
}
