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

// A bolted window plate (2.1 x 1.3 m) and its shadow ~20 cm down and aside;
// a TV tilted down from the wall with its shadow; a plate whose shadow uses
// another texture (group).
{
    const tilt = (x0, y0, z0, w, h, back) => {
        // A card leaning: top edge `back` further from the wall than the bottom.
        const a = [x0, y0, z0], b = [x0 + back, y0 + h, z0], c = [x0 + back, y0 + h, z0 + w], d = [x0, y0, z0 + w];
        return [...a, ...b, ...c, ...a, ...c, ...d];
    };
    const tris = [
        ...wallQuad(5, 1.0, 10, 3.09, 11.31),      // 0-1 plate
        ...wallQuad(5.01, 0.83, 9.87, 2.92, 11.18), // 2-3 its shadow
        ...tilt(8, 2.0, 0, 0.6, 0.5, 0.15),        // 4-5 TV
        ...tilt(8.02, 1.92, 0.07, 0.6, 0.5, 0.15), // 6-7 its shadow
        ...wallQuad(5, 1.0, 20, 3.09, 21.31),      // 8-9 plate, texture A
        ...wallQuad(5.01, 0.83, 19.87, 2.92, 21.18), // 10-11 its shadow, texture B
        ...wallQuad(5, 3.12, 10, 3.5, 11.31),      // 12-13 a strip touching the plate's top in another texture
    ];
    const groups = new Int32Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2]);
    const m = findDropShadows(new Float32Array(tris), 1, groups);
    assert(!m[0] && m[2] && m[3], 'a window plate\'s shadow 20 cm off is found');
    assert(!m[4] && m[6] && m[7], 'a tilted TV\'s shadow is found');
    assert(!m[8] && m[10] && m[11], 'a shadow in another texture is found');
    assert(!m[12], 'the strip is left alone');
}
console.log('dropShadows: all tests passed');
