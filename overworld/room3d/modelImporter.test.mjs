// node overworld/room3d/modelImporter.test.mjs
// The pure parts of the importer (the rest needs a browser).
import { fixVertexColors } from './modelImporter.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }

const none = new Float32Array([0, 0, 0, 0, 0, 0]);
assert(fixVertexColors(none, 1) === false && none.every(v => v === 1), 'all-zero object counts as white');
const nan = new Float32Array([NaN, NaN, NaN]);
fixVertexColors(nan, 1);
assert(nan.every(v => v === 1), 'missing (NaN) colours count as white');
const shade = new Float32Array([0.2, 0.5, 0, 1, 1, 1]);
assert(fixVertexColors(shade, 1) === true, 'real colours kept');
assert(Math.abs(shade[0] - 0.2) < 1e-6 && Math.abs(shade[1] - 0.5) < 1e-6 && shade[2] === 0, 'gain 1 leaves colours unchanged, including a true zero channel');
const bright = new Float32Array([0.2, 0.9]);
fixVertexColors(bright, 2);
assert(bright[0] > 0.2 && bright[1] === 1, 'gain brightens and clamps at 1');

console.log('modelImporter: all tests passed');
