// node overworld/room3d/modelMeta.test.mjs
import { detectUpAxis, estimateUnitsPerMeter, estimateScale, sharedUnitsPerMeter, guessIsHallway, modelNameFromFile } from './modelMeta.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }

// A 10x3x10 box room (floor, ceiling, 4 walls) as triangles, Y-up.
function boxRoom(w, h, d) {
    const q = (a, b, c, e) => [...a, ...b, ...c, ...a, ...c, ...e];
    const P = (x, y, z) => [x, y, z];
    return new Float32Array([
        ...q(P(0, 0, 0), P(w, 0, 0), P(w, 0, d), P(0, 0, d)),   // floor
        ...q(P(0, h, 0), P(w, h, 0), P(w, h, d), P(0, h, d)),   // ceiling
        ...q(P(0, 0, 0), P(w, 0, 0), P(w, h, 0), P(0, h, 0)),   // wall z=0
        ...q(P(0, 0, d), P(w, 0, d), P(w, h, d), P(0, h, d)),   // wall z=d
        ...q(P(0, 0, 0), P(0, 0, d), P(0, h, d), P(0, h, 0)),   // wall x=0
        ...q(P(w, 0, 0), P(w, 0, d), P(w, h, d), P(w, h, 0)),   // wall x=w
    ]);
}
const yUp = boxRoom(10, 3, 10);
assert(detectUpAxis(yUp) === 'y', 'Y-up room detected');
const zUp = new Float32Array(yUp.length);
for (let i = 0; i < yUp.length; i += 3) { zUp[i] = yUp[i]; zUp[i + 1] = yUp[i + 2]; zUp[i + 2] = yUp[i + 1]; }
assert(detectUpAxis(zUp) === 'z', 'Z-up room detected');
// A long corridor along Z: its ±Z end walls are tiny, ±Y floor/ceiling dominate.
assert(detectUpAxis(boxRoom(4, 3, 60)) === 'y', 'Y-up corridor');

assert(Math.abs(estimateUnitsPerMeter({ y: 300 }) - 100) < 1e-9, 'cm units');
assert(estimateUnitsPerMeter({ y: 0 }) === 1, 'flat falls back to 1');

assert(guessIsHallway('Hallway 1F', { x: 10, z: 10 }) === true, 'named hallway');
assert(guessIsHallway('Classroom 1-A', { x: 50, z: 5 }) === false, 'named room stays a room');
assert(guessIsHallway('Dining Hall', { x: 54, z: 68 }) === false, 'a Hall is a room');
assert(guessIsHallway('Dormitory 1st Floor Hallway', { x: 65, z: 90 }) === true, 'dorm hallway');
assert(guessIsHallway('Hopes Peak Floor 1 Hallway', { x: 85, z: 47 }) === true, 'school hallway');
assert(guessIsHallway('area_03', { x: 60, z: 5 }) === true, 'long thin footprint');
assert(guessIsHallway('area_04', { x: 10, z: 9 }) === false, 'square footprint');

assert(modelNameFromFile('Classroom_1-A.zip') === 'Classroom 1-A', 'display name');

// Scale from floor and ceiling, like the THH dorm hallway: floor at 0, a
// ceiling at 4 facing down, a small skylight up at 8, a desk top at 0.8.
{
    const quad = (x0, z0, x1, z1, y, up) => up
        ? [x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0]
        : [x0, y, z0, x1, y, z1, x0, y, z1, x0, y, z0, x1, y, z0, x1, y, z1];
    const t = new Float32Array([
        ...quad(0, 0, 10, 60, 0, true),        // floor
        ...quad(0, 0, 10, 60, 4, false),       // ceiling
        ...quad(4, 20, 6, 24, 8, false),       // skylight, small
        ...quad(2, 2, 4, 3, 0.8, true),        // desk top
        ...quad(0, 0, 10, 60, -0.6, false),    // underside of the floor slab
    ]);
    const r = estimateScale(t);
    assert(Math.abs(r.floorY) < 0.1, 'floor at 0: ' + r.floorY);
    assert(Math.abs(r.ceilY - 4) < 0.1, 'ceiling at 4, not the skylight: ' + r.ceilY);
    assert(Math.abs(r.unitsPerMeter - 4 / 3) < 0.05, 'units per metre: ' + r.unitsPerMeter);
}
assert(Math.abs(sharedUnitsPerMeter([1.18, 1.33, 1.53]) - 1.33) < 1e-9, 'median of estimates');
assert(sharedUnitsPerMeter([null, 0, 'x']) === null, 'no estimates');

console.log('modelMeta: all tests passed');
