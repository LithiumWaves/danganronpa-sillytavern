// node overworld/room3d/zipReader.test.mjs
import { deflateRawSync, crc32 } from 'node:zlib';
import { openZip } from './zipReader.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }

// Build a zip in memory: [{ name, data: Buffer, deflate: bool }].
function makeZip(files) {
    const locals = [];
    const cens = [];
    let offset = 0;
    for (const f of files) {
        const name = Buffer.from(f.name, 'utf8');
        const comp = f.deflate ? deflateRawSync(f.data) : f.data;
        const crc = crc32 ? crc32(f.data) : 0;
        const loc = Buffer.alloc(30);
        loc.writeUInt32LE(0x04034b50, 0);
        loc.writeUInt16LE(20, 4);
        loc.writeUInt16LE(0x800, 6);
        loc.writeUInt16LE(f.deflate ? 8 : 0, 8);
        loc.writeUInt32LE(crc >>> 0, 14);
        loc.writeUInt32LE(comp.length, 18);
        loc.writeUInt32LE(f.data.length, 22);
        loc.writeUInt16LE(name.length, 26);
        loc.writeUInt16LE(0, 28);
        locals.push(loc, name, comp);
        const cen = Buffer.alloc(46);
        cen.writeUInt32LE(0x02014b50, 0);
        cen.writeUInt16LE(20, 4);
        cen.writeUInt16LE(20, 6);
        cen.writeUInt16LE(0x800, 8);
        cen.writeUInt16LE(f.deflate ? 8 : 0, 10);
        cen.writeUInt32LE(crc >>> 0, 16);
        cen.writeUInt32LE(comp.length, 20);
        cen.writeUInt32LE(f.data.length, 24);
        cen.writeUInt16LE(name.length, 28);
        cen.writeUInt32LE(offset, 42);
        cens.push(cen, name);
        offset += 30 + name.length + comp.length;
    }
    const cenBuf = Buffer.concat(cens);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cenBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cenBuf, eocd]);
}

const obj = Buffer.from('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'.repeat(50));
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]);
const zip = makeZip([
    { name: 'classroom/', data: Buffer.alloc(0) },
    { name: 'classroom/Classroom.obj', data: obj, deflate: true },
    { name: 'classroom/classroom.mtl', data: Buffer.from('newmtl a\nmap_Kd Wall01.PNG\n') },
    { name: 'classroom/tex/wall01.png', data: png, deflate: true },
    { name: '__MACOSX/classroom/._Classroom.obj', data: Buffer.from('junk') },
]);

const z = await openZip(zip);
assert(z.entries.length === 3, 'folders and macOS junk are skipped, got ' + z.entries.length);
assert(z.find(n => n.toLowerCase().endsWith('.obj')).length === 1, 'one obj');
const objText = await z.readText('classroom/Classroom.obj');
assert(objText === obj.toString(), 'deflated text round-trips');
const mtl = await z.readText('CLASSROOM.MTL');
assert(mtl.includes('map_Kd'), 'stored entry, case-insensitive basename lookup');
const tex = await z.read('Wall01.PNG');
assert(Buffer.from(tex).equals(png), 'texture found by basename regardless of folder and case');
assert(z.resolve('./tex/WALL01.png') === 'classroom/tex/wall01.png', 'resolve gives the real path');
assert(!z.has('missing.png'), 'missing file');
let threw = false;
try { await openZip(Buffer.from('not a zip at all, just some bytes here')); } catch { threw = true; }
assert(threw, 'non-zip input throws');

console.log('zipReader: all tests passed');
