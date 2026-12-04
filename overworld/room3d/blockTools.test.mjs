// node overworld/room3d/blockTools.test.mjs
import { blockCenter, setBlockCenter, blockAxes, closestOnAxis, moveBlock, rotateBlock, resizeBlock } from './blockTools.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const clone = (o) => JSON.parse(JSON.stringify(o));

const wall = { kind: 'wall', pos: [1, 0, 2], size: [4, 3, 0.2], yaw: 0 };
const floor = { kind: 'floor', pos: [0, 0.1, 0], size: [2, 0.02, 2], yaw: 0 };
assert(blockCenter(wall).join() === '1,1.5,2', 'a wall stands on its pos');
assert(near(blockCenter(floor)[1], 0.09), 'a floor patch hangs from its pos');
{ const b = clone(wall); setBlockCenter(b, [0, 2, 0]); assert(near(b.pos[1], 0.5), 'centre back to base'); }

// The ray x = 3, looking down -y from above, meets the x axis at t = 2 from x = 1.
assert(near(closestOnAxis([3, 10, 2], [0, -1, 0], [1, 1.5, 2], [1, 0, 0]), 2), 'closest point on an axis');
assert(closestOnAxis([0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 0, 0]) === null, 'parallel: no answer');

{ const b = clone(wall); moveBlock(b, wall, 0, 0.6, { snap: true, u: 1 }); assert(near(b.pos[0], 1.5), 'move snaps to 0.25 m: ' + b.pos[0]); }
{ const b = clone(wall); moveBlock(b, wall, 1, 1, {}); assert(near(b.pos[1], 1), 'move up'); }
{ const b = clone(wall); rotateBlock(b, wall, 0.3, { snap: true }); assert(near(b.yaw, 15 * Math.PI / 180), 'rotation snaps to 15°'); }

// Resizing the +x face by 1 grows it to 5 long and moves the centre 0.5 that way.
{ const b = clone(wall); resizeBlock(b, wall, 0, 1, 1, {}); assert(near(b.size[0], 5) && near(b.pos[0], 1.5), 'resize +x keeps the -x face'); }
{ const b = clone(wall); resizeBlock(b, wall, 0, -1, 1, {}); assert(near(b.size[0], 5) && near(b.pos[0], 0.5), 'resize -x keeps the +x face'); }
// Up: a wall grows taller from its base.
{ const b = clone(wall); resizeBlock(b, wall, 1, 1, 1, {}); assert(near(b.size[1], 4) && near(b.pos[1], 0), 'taller from the base'); }
// Turned 90°: its length runs along world -z.
{ const w = { ...clone(wall), yaw: Math.PI / 2 }; const ax = blockAxes(w.yaw)[0]; assert(near(ax[0], 0) && near(ax[2], -1), 'turned axes');
  const b = clone(w); resizeBlock(b, w, 0, 1, 2, {}); assert(near(b.pos[2], 1) && near(b.pos[0], 1), 'turned resize moves along -z'); }
// Never smaller than 5 cm.
{ const b = clone(wall); resizeBlock(b, wall, 2, 1, -5, {}); assert(near(b.size[2], 0.05), 'minimum size'); }
console.log('blockTools: all tests passed');
