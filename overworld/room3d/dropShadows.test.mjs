// node overworld/room3d/dropShadows.test.mjs
import { findDropShadows } from './dropShadows.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }

// An upright quad on the plane x = x0, from (y0, z0) to (y1, z1): 2 triangles.
function wallQuad(x0, y0, z0, y1, z1) {
    const a = [x0, y0, z0], b = [x0, y1, z0], c = [x0, y1, z1], d = [x0, y0, z1];
    return [...a, ...b, ...c, ...a, ...c, ...d];
}
function floorQuad(y, x0, z0, x1, z1) {
    const a = [x0, y, z0], b = [x1, y, z0], c = [x1, y, z1], d = [x0, y, z1];
    return [...a, ...b, ...c, ...a, ...c, ...d];
}

// The dorm hallway's nameplate and its shadow (numbers from the rip), a chime
// and its shadow, a lone plate further down, and two identical plates on
// neighbouring doors (not twins).
const tris = [
    ...wallQuad(2.53, 1.405, -67.695, 1.809, -67.289),   // 0-1 plate
    ...wallQuad(2.54, 1.365, -67.717, 1.769, -67.312),   // 2-3 its shadow
    ...wallQuad(2.637, 1.348, -43.439, 1.556, -43.312),  // 4-5 chime
    ...wallQuad(2.647, 1.334, -43.448, 1.542, -43.321),  // 6-7 its shadow
    ...wallQuad(2.53, 1.405, -72.695, 1.809, -72.289),   // 8-9 another door's plate, alone
    ...floorQuad(0, 0, 0, 0.5, 0.5),                     // 10-11 a floor tile
    ...floorQuad(0.01, 0.01, 0.01, 0.51, 0.51),          // 12-13 a rug just above it
];
const mask = findDropShadows(new Float32Array(tris), 1);
assert(mask.length === 14, 'one flag per triangle');
assert(!mask[0] && !mask[1], 'the plate stays');
assert(mask[2] && mask[3], 'the plate\'s shadow is found');
assert(!mask[4] && !mask[5] && mask[6] && mask[7], 'the chime\'s shadow is found, the chime stays');
assert(!mask[8] && !mask[9], 'a lone plate is not a shadow');
assert(!mask[10] && !mask[11] && !mask[12] && !mask[13], 'flat floor pieces never count');
assert(findDropShadows(new Float32Array(0), 1).length === 0, 'empty');
console.log('dropShadows: all tests passed');
