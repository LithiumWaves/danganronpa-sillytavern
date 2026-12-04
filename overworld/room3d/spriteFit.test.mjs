// node overworld/room3d/spriteFit.test.mjs
import { figureBounds, fitSprite, CROPPED_SHOWS } from './spriteFit.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// A 10x20 image whose figure fills rows 4..15 and columns 3..6.
function img(w, h, fill) {
    const d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (fill(x, y)) d[(y * w + x) * 4 + 3] = 255;
    return d;
}
const padded = figureBounds(img(10, 20, (x, y) => y >= 4 && y <= 15 && x >= 3 && x <= 6), 10, 20);
assert(near(padded.top, 0.2) && near(padded.bottom, 0.8) && near(padded.left, 0.3) && near(padded.right, 0.7), 'padded bounds ' + JSON.stringify(padded));
assert(!padded.cropped, 'padded is not cropped');
const cut = figureBounds(img(10, 20, (x, y) => y >= 2), 10, 20);
assert(cut.cropped && near(cut.bottom, 1), 'figure touching the bottom is cropped');
// A full body whose shoes touch the bottom edge: not cropped (it used to be,
// which stood people 40% of their height up in the air).
const body = (x, y) => (y >= 2 && y < 16 && x >= 4 && x <= 9) || (y >= 16 && (x === 5 || x === 8));
const fullTouch = figureBounds(img(14, 20, body), 14, 20);
assert(near(fullTouch.bottom, 1) && !fullTouch.cropped, 'feet at the edge are not a crop ' + JSON.stringify(fullTouch));
// A wide bust cut off at the waist is still cropped.
const bust = figureBounds(img(20, 20, (x, y) => y >= 8 && x >= 2 && x <= 17 && (y > 12 || (x >= 7 && x <= 12))), 20, 20);
assert(bust.cropped, 'a bust is cropped');
const empty = figureBounds(new Uint8ClampedArray(4 * 4 * 4), 4, 4);
assert(empty.top === 0 && empty.bottom === 1, 'empty image falls back to the whole image');

// Padded: the figure (60% of the image) is exactly the height, feet at 0.
const f = fitSprite(padded, 0.5, 1.7);
assert(near(f.planeH * 0.6, 1.7), 'figure height = character height');
assert(near(f.lift + (1 - 0.8) * f.planeH, 0), 'feet on the floor');
// Cropped: shows the top 62% of the body, crop line at thigh height.
const c = fitSprite(cut, 0.5, 1.7);
assert(near(c.planeH * (1 - 0.1), 1.7 * CROPPED_SHOWS), 'cropped figure shows the top of the body');
assert(near(c.lift, 1.7 * (1 - CROPPED_SHOWS)), 'crop line at thigh height');
// Head always at the character's height.
const headTop = (fit, b) => fit.lift + (1 - b.top) * fit.planeH;
assert(near(headTop(f, padded), 1.7) && near(headTop(c, cut), 1.7), 'head at full height either way');

console.log('spriteFit: all tests passed');
