// node overworld/room3d/modelMeta.test.mjs
import { detectUpAxis, estimateUnitsPerMeter, guessIsHallway, modelNameFromFile } from './modelMeta.js';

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

assert(Math.abs(estimateUnitsPerMeter({ y: 320 }) - 100) < 1e-9, 'cm units');
assert(estimateUnitsPerMeter({ y: 0 }) === 1, 'flat falls back to 1');

assert(guessIsHallway('Hallway 1F', { x: 10, z: 10 }) === true, 'named hallway');
assert(guessIsHallway('Classroom 1-A', { x: 50, z: 5 }) === false, 'named room stays a room');
assert(guessIsHallway('area_03', { x: 60, z: 5 }) === true, 'long thin footprint');
assert(guessIsHallway('area_04', { x: 10, z: 9 }) === false, 'square footprint');

assert(modelNameFromFile('Classroom_1-A.zip') === 'Classroom 1-A', 'display name');

console.log('modelMeta: all tests passed');
