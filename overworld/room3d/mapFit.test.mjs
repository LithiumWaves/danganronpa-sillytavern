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
