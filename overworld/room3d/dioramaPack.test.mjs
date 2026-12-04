// node overworld/room3d/dioramaPack.test.mjs
import {
    writeStoredZip, readStoredZip, crc32, sniffImage, checkGlb, sanitizeManifest, buildPackManifest,
    planPackInstall, cleanText, safeAssetName, safeIcon, tagLocationId, sanitizeRoomCfg, PACK_FORMAT, MANIFEST_NAME, describePack,
} from './dioramaPack.js';
import { normalizeRoomCfg } from './room3dConfig.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }
function throws(fn, re, msg) {
    try { fn(); } catch (e) { assert(!re || re.test(e.message), `${msg} (got "${e.message}")`); return; }
    throw new Error('FAIL: expected a throw: ' + msg);
}
const enc = new TextEncoder();

// ── crc / zip round trip ──
assert(crc32(enc.encode('123456789')) === 0xcbf43926, 'crc32 check value');
const zip = writeStoredZip([{ name: 'a.txt', data: enc.encode('hello') }, { name: 'B.bin', data: new Uint8Array([1, 2, 3]) }]);
const files = readStoredZip(zip);
assert(new TextDecoder().decode(files.get('a.txt')) === 'hello', 'zip round trip a');
assert(files.get('b.bin').length === 3, 'names are looked up lowercase');
throws(() => writeStoredZip([{ name: '../evil', data: new Uint8Array(1) }]), /bad entry/, 'writer refuses odd names');

// Corrupt a byte of data: checksum fails.
const bad = zip.slice(); bad[30 + 5] ^= 0xff;
throws(() => readStoredZip(bad), /checksum/, 'checksum checked');
throws(() => readStoredZip(new Uint8Array(100)), /not a zip|isn't/, 'garbage refused');
// A deflated entry (method 8) is refused even if well-formed otherwise.
const deflated = zip.slice();
const dv = new DataView(deflated.buffer);
let cen = -1;
for (let i = 0; i < deflated.length - 4; i++) if (dv.getUint32(i, true) === 0x02014b50) { cen = i; break; }
dv.setUint16(cen + 10, 8, true);
throws(() => readStoredZip(deflated), /compressed/, 'compressed entries refused');
// Path traversal names in the directory are refused.
const trav = writeStoredZip([{ name: 'abcdefghij', data: enc.encode('x') }]);
const tv = new DataView(trav.buffer);
let c2 = -1;
for (let i = 0; i < trav.length - 4; i++) if (tv.getUint32(i, true) === 0x02014b50) { c2 = i; break; }
trav.set(enc.encode('../a/x.txt'), c2 + 46); // same length as the real name
throws(() => readStoredZip(trav), /unexpected entry/, 'folder names refused');
throws(() => readStoredZip(zip, { fileBytes: 10, entries: 400 }), /too big/, 'size limit');

// ── images ──
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
assert(sniffImage(png) === 'image/png', 'png sniffed');
assert(sniffImage(enc.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')) === null, 'svg refused');
assert(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0])) === 'image/jpeg', 'jpeg');

// ── glb ──
function makeGlb(json, bin = new Uint8Array(0)) {
    let j = enc.encode(JSON.stringify(json));
    const jp = (4 - (j.length % 4)) % 4;
    const jj = new Uint8Array(j.length + jp); jj.set(j); jj.fill(0x20, j.length);
    const bp = (4 - (bin.length % 4)) % 4;
    const bb = new Uint8Array(bin.length + bp); bb.set(bin);
    const total = 12 + 8 + jj.length + (bb.length ? 8 + bb.length : 0);
    const out = new Uint8Array(total);
    const v = new DataView(out.buffer);
    v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, total, true);
    v.setUint32(12, jj.length, true); v.setUint32(16, 0x4e4f534a, true); out.set(jj, 20);
    if (bb.length) { const p = 20 + jj.length; v.setUint32(p, bb.length, true); v.setUint32(p + 4, 0x004e4942, true); out.set(bb, p + 8); }
    return out;
}
const goodGlb = makeGlb({ asset: { version: '2.0' }, buffers: [{ byteLength: 4 }], images: [{ bufferView: 0, mimeType: 'image/png' }] }, new Uint8Array(4));
assert(checkGlb(goodGlb) === true, 'self-contained glb passes');
throws(() => checkGlb(makeGlb({ asset: { version: '2.0' }, buffers: [{ byteLength: 4, uri: 'https://evil.example/x.bin' }] })), /outside files/, 'external buffer uri refused');
throws(() => checkGlb(makeGlb({ asset: { version: '2.0' }, images: [{ uri: 'data:image/png;base64,AAAA' }] })), /outside files/, 'data uri image refused too');
throws(() => checkGlb(makeGlb({ asset: { version: '2.0' }, extensions: { X: { nested: [{ uri: 'http://a' }] } } })), /outside files/, 'nested uri refused');
throws(() => checkGlb(makeGlb({ asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] })), /isn't supported/, 'draco refused');
throws(() => checkGlb(makeGlb({ asset: { version: '2.0' }, images: [{ bufferView: 0, mimeType: 'image/svg+xml' }] })), /unsupported format/, 'svg texture refused');
const shortGlb = goodGlb.slice(0, goodGlb.length - 4);
throws(() => checkGlb(shortGlb), /damaged/, 'truncated glb refused');

// ── text ──
assert(cleanText('a\u0000b‮c  ', 80) === 'a b c', 'control and bidi characters stripped');
assert(cleanText({}, 10) === '', 'objects are not text');
assert(safeAssetName('https://evil.example/x.png') === '', 'URLs are not asset names');
assert(safeAssetName('/etc/passwd') === '' && safeAssetName('../x.png') === '', 'paths outside refused');
assert(safeAssetName('assets/bgm/a b.mp3', { allowFolders: true }) === 'assets/bgm/a b.mp3', 'bgm path ok');
assert(safeAssetName('assets/bgm/a.mp3') === '', 'bg names have no folders');
assert(safeIcon('"><img src=x onerror=alert(1)>.svg') === 'classroom.svg', 'icon whitelist');
assert(tagLocationId('1f_to_2f', 'x') === '1f_x_to_2f_x' && tagLocationId('gym', 'x') === 'x_gym', 'tag ids');

// ── room config: prototype keys, door targets ──
const cfg = sanitizeRoomCfg({
    doors: [{ pos: [1, 0, 1], targetPinId: 'p2', label: 'Gym', kind: 'trial' }, { pos: [2, 0, 2], targetPinId: 'p99' }, { pos: [3, 0, 3], kind: 'elevator', image: 'data:image/png;base64,AA' }],
    examine: JSON.parse('{"__proto__": [1,2,3], "Desk": [0,1,0]}'),
    assets: JSON.parse('{"__proto__": {"hidden": true}, "wall": {"image": "javascript:alert(1)"}, "floor": {"hidden": true}}'),
    camera: { pos: [0, 1, 0], yaw: 1, pitch: 0, evil: 1 },
}, (k) => (k === 'p2' ? 'p2' : ''));
assert(cfg.doors[0].targetPinId === 'p2' && cfg.doors[1].targetPinId === '', 'door targets only inside the pack');
assert(cfg.doors[0].kind === 'trial' && cfg.doors[2].kind === 'elevator' && cfg.doors[2].image, 'special doors survive a pack');
assert(cfg.examine.desk && !Object.prototype.hasOwnProperty.call(cfg.examine, '__proto__'), 'examine proto key dropped');
assert(Object.getPrototypeOf(cfg.assets) === Object.prototype && !cfg.assets.wall && cfg.assets.floor?.hidden, 'asset proto key dropped, bad image dropped');
assert(!('evil' in cfg.camera), 'camera keys whitelisted');
const n2 = normalizeRoomCfg({ examine: JSON.parse('{"__proto__": [1,2,3]}'), assets: JSON.parse('{"__proto__": {"hidden": true}}') });
assert(Object.getPrototypeOf(n2.examine) === Object.prototype && Object.getPrototypeOf(n2.assets) === Object.prototype, 'game normaliser ignores proto keys');

// ── export -> import round trip ──
const pins = [
    { id: 'h', type: 'room', label: 'School Hallway', locationId: 'hallway_1f', icon: 'stairs.svg', areaKey: 'hopes_peak', floorKey: 'floor_1', x: 10, y: 20, model: 'idb:A', hub: true },
    { id: 'c', type: 'room', label: 'Classroom 1-A', locationId: 'classroom_1a', icon: 'classroom.svg', areaKey: 'hopes_peak', floorKey: 'floor_1', x: 30, y: 40, model: 'idb:B', connectedTo: ['pin:hallway_1f', 'pin:elsewhere'], bg: 'class.png', bgm: 'assets/bgm/x.mp3' },
    { id: 's', type: 'room', label: 'Stairs up', locationId: '1f_to_2f', icon: 'stairs.svg', areaKey: 'hopes_peak', floorKey: 'floor_1', x: 50, y: 60, parentId: 'h' },
];
const cfgs = {
    h: { doors: [{ id: 'd1', pos: [1, 0, 2], normal: [0, 1], targetPinId: 'c' }, { id: 'd2', pos: [3, 0, 2], targetPinId: 'outside' }], spawn: { pos: [0, 0, 0], yaw: 0 } },
    c: { camera: { pos: [0, 1, 0], yaw: 0, pitch: 0 } },
};
const { manifest, modelIds } = buildPackManifest({
    kind: 'floor', name: 'My Floor', source: { areaKey: 'hopes_peak', floorKey: 'floor_1', builtIn: true },
    area: { label: "HOPE'S PEAK", floors: [{ key: 'floor_1', label: 'FLOOR 1', description: 'd' }] },
    pins, roomCfgOf: (id) => cfgs[id] || null,
    modelOf: (p) => (p.model ? { id: p.model.slice(4), name: p.label, meta: { floorY: 0, unitsPerMeter: 1.4, hallway: p.id === 'h' } } : null),
    floorFileOf: () => 'floor_1.png',
});
assert(modelIds.join() === 'A,B', 'models listed once each');
assert(manifest.pins[0].room3d.doors[0].targetPinId === 'p2' && manifest.pins[0].room3d.doors[1].targetPinId === '', 'door targets keyed, outside dropped');
assert(manifest.pins[1].connectedTo.join() === 'hallway_1f', 'links outside the pack dropped');
assert(manifest.pins[2].parent === 'p1', 'parent keyed');

const glbFile = goodGlb;
const packFiles = new Map([
    [MANIFEST_NAME, enc.encode(JSON.stringify(manifest))],
    ['floor_1.png', png],
    ['model_1.glb', glbFile],
    ['model_2.glb', glbFile],
]);
const pack = sanitizeManifest(JSON.parse(new TextDecoder().decode(packFiles.get(MANIFEST_NAME))), packFiles);
assert(pack.pins.length === 3 && pack.models.length === 2 && pack.area.floors[0].image === 'floor_1.png', 'pack reads back');
assert(describePack(pack).doors === 2, 'describe');

// New map: ids re-made, links remapped, clashing location ids renamed (stairs keep their pairing).
const plan = planPackInstall(pack, { mode: 'new', existingPins: [{ id: 'x', locationId: 'classroom_1a' }], now: 5 });
assert(plan.area && plan.area.key === 'custom_5' && plan.newPins.length === 3, 'new area');
assert(plan.newPins.every(p => p.id.startsWith('shared_5_') && p.areaKey === 'custom_5'), 'fresh ids');
assert(!plan.newPins.some(p => 'model' in p), 'pins never carry a model from the pack');
const hall = plan.newPins[0], cls = plan.newPins[1], stairs = plan.newPins[2];
assert(cls.locationId !== 'classroom_1a', 'clashing id renamed');
assert(/^1f_.+_to_2f_.+$/.test(stairs.locationId), 'stairs keep a_to_b shape');
assert(stairs.parentId === hall.id, 'parent remapped');
assert(cls.connectedTo[0] === `pin:${hall.locationId}`, 'links remapped');
assert(plan.rooms[hall.id].doors[0].targetPinId === cls.id && plan.rooms[hall.id].doors[1].targetPinId === '', 'door targets are final pin ids');
assert(plan.models[hall.id] === 'm1' && plan.models[cls.id] === 'm2', 'models by pin');
assert(cls.bg === 'class.png' && cls.bgm === 'assets/bgm/x.mp3', 'bg and bgm kept');

// Merge onto the same built-in map: matched by location id, the rest added.
const mine = [
    { id: 'H1', type: 'room', label: 'Hallway', locationId: 'hallway_1f', areaKey: 'hopes_peak', floorKey: 'floor_1' },
    { id: 'C1', type: 'room', label: 'Classroom 1-A', locationId: 'classroom_1a', areaKey: 'hopes_peak', floorKey: 'floor_1' },
];
const merge = planPackInstall(pack, { mode: 'merge', target: { key: 'hopes_peak', floors: [{ key: 'floor_1' }] }, existingPins: mine, now: 7 });
assert(merge.matched.length === 2 && merge.newPins.length === 1, 'two matched, stairs added');
assert(merge.rooms.H1.doors[0].targetPinId === 'C1', 'door goes to my classroom');
assert(merge.newPins[0].parentId === 'H1', 'added pin hangs off my hallway');

// One room onto a pin.
const one = planPackInstall(pack, { mode: 'room', targetPin: { id: 'Z' }, existingPins: mine });
assert(one.models.Z === 'm1' && one.newPins.length === 0, 'one room onto a pin');

// ── hostile manifests ──
throws(() => sanitizeManifest({ format: 'x' }), /isn't a diorama/, 'wrong format');
throws(() => sanitizeManifest({ format: PACK_FORMAT, version: 99 }), /newer version/, 'future version');
const evil = sanitizeManifest({
    format: PACK_FORMAT, version: 1, kind: '<script>', name: '<img src=x onerror=alert(1)>',
    area: { label: 'A', floors: [{ key: '../../x', label: 'F', image: 'evil.svg' }, { key: 'constructor', label: 'G', image: 'floor_1.png' }] },
    models: [{ key: 'm1', file: 'notaglb.glb' }, { key: '__proto__', file: 'model_1.glb' }],
    pins: [
        { key: 'p1', type: 'room', label: 'X', locationId: '"><b>', model: 'm1', bg: 'https://evil.example/t.png', bgm: '../../secret', icon: 'javascript:alert(1)', x: 'NaN', y: 1e99, room3d: { doors: 'nope' } },
        { key: 'p2', type: 'body', label: 'Corpse' },
        { key: 'p3', type: 'room', label: 'Y', model: 'idb:victim' },
    ],
}, new Map([['notaglb.glb', enc.encode('hello world, not a model at all')], ['evil.svg', enc.encode('<svg onload=alert(1)>')], ['floor_1.png', png], ['model_1.glb', glbFile]]));
assert(evil.kind === 'map', 'unknown kind falls back');
assert(evil.area.floors[0].image === '' && evil.area.floors[1].image === 'floor_1.png', 'svg floor picture dropped');
assert(evil.area.floors.every(f => /^[a-z0-9_]+$/.test(f.key)), 'floor keys are slugs');
assert(evil.models.length === 0, 'fake glb and odd keys dropped');
assert(evil.pins.length === 2 && evil.pins.every(p => p.type === 'room'), 'unknown pin types dropped');
const e1 = evil.pins[0];
assert(e1.model === '' && e1.bg === '' && e1.bgm === '' && e1.icon === 'classroom.svg', 'model/bg/bgm/icon sanitised');
assert(/^[a-z0-9_]+$/.test(e1.locationId), 'location id is a slug');
assert(e1.x === 0 && e1.y === 4000, 'numbers clamped');
assert(Array.isArray(e1.room3d.doors) && e1.room3d.doors.length === 0, 'bad room config tolerated');
assert(evil.pins[1].model === '', 'idb refs from the pack are never kept');
throws(() => sanitizeManifest({ format: PACK_FORMAT, version: 1, area: { floors: [{ key: 'f' }] }, pins: [] }), /no rooms/, 'no rooms');

console.log('dioramaPack tests passed');
