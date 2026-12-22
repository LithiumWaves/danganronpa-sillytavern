// node overworld/room3d/autoMatch.test.mjs
import { DEFAULT_PINS } from '../../map/defaultPins.js';
import { suggestPin, tokens } from './autoMatch.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }
const match = (name) => suggestPin(name, DEFAULT_PINS)?.locationId || null;

assert(tokens('Classroom_1-A.zip').join(' ') === 'classroom 1a', 'tokens: ' + tokens('Classroom_1-A.zip'));
assert(match('Classroom 1-A.zip') === 'classroom_1a', 'classroom 1-A -> ' + match('Classroom 1-A.zip'));
assert(match('classroom_2b') === 'classroom_2b', 'classroom 2b -> ' + match('classroom_2b'));
assert(match('Hallway 1F.zip') === 'corridor_f1', 'hallway 1F -> ' + match('Hallway 1F.zip'));
assert(match('Floor 2 Corridor') === 'corridor_f2', 'floor 2 corridor -> ' + match('Floor 2 Corridor'));
assert(match('Library.zip') === 'library', 'library');
assert(match('Gym') === 'gym', 'gym');
assert(match("Boys' Toilets 2F") === 'boys_toilets_2f', 'boys toilets 2F -> ' + match("Boys' Toilets 2F"));
assert(match('Classroom 9-Z') === null, 'unknown number does not match a different classroom');
assert(match('zzz unrelated') === null, 'no match');

console.log('autoMatch: all tests passed');
