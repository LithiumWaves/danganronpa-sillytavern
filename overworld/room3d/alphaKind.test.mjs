// node overworld/room3d/alphaKind.test.mjs
import { alphaKind } from './alphaKind.js';
function assert(c, m) { if (!c) throw new Error('FAIL: ' + m); }
const img = (f) => { const d = new Uint8Array(64 * 64 * 4); for (let i = 0; i < 64 * 64; i++) d[i * 4 + 3] = f(i % 64, Math.floor(i / 64)); return d; };
assert(alphaKind(img(() => 255)) === 'opaque', 'solid');
assert(alphaKind(img((x) => (x < 32 ? 0 : 255))) === 'cutout', 'half clear, half solid');
// a fence: bars with a one-pixel antialiased rim
assert(alphaKind(img((x) => (x % 8 < 3 ? 255 : x % 8 === 3 ? 128 : 0))) === 'cutout', 'antialiased bars stay a cut-out');
// a soft blob (light pool / shadow decal)
assert(alphaKind(img((x, y) => Math.max(0, 255 - Math.hypot(x - 32, y - 32) * 8) | 0)) === 'blend', 'soft blob blends');
assert(alphaKind(img(() => 140)) === 'blend', 'uniform half alpha blends');
console.log('alphaKind: all passed');
