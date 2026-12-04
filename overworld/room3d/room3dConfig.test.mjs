// node overworld/room3d/room3dConfig.test.mjs
import { normalizeRoom3dSettings, normalizeRoomCfg, room3dStore, roomCfg } from './room3dConfig.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }

const empty = normalizeRoom3dSettings(undefined);
assert(empty.charScale === 1 && Object.keys(empty.rooms).length === 0, 'defaults');

const c = normalizeRoomCfg({
    camera: { pos: [1, '2', 3], yaw: 0.5, pitch: 9 },
    spawn: { pos: [1, 2] },
    scale: 'x',
    doors: [{ pos: [1, 0, 2], targetPinId: 'p1', label: 'Classroom' }, { pos: 'bad' }],
    examine: { Desk: [1, 1, 1], Bad: [1] },
});
assert(c.camera.pos[1] === 2 && c.camera.pitch === 1.2, 'camera parsed, pitch clamped');
assert(c.spawn === null, 'short spawn vector dropped');
assert(c.scale === 1, 'bad scale falls back');
assert(c.doors.length === 1 && c.doors[0].id === 'door0' && c.doors[0].normal.length === 2, 'bad door dropped, id filled');
assert(c.examine.desk && !c.examine.bad, 'examine keys lowercased, bad dropped');
assert(c.doors[0].kind === '' && !('image' in c.doors[0]), 'an ordinary door');

// The courtroom door and the trial elevator.
const img = 'data:image/jpeg;base64,AAAA';
const special = normalizeRoomCfg({
    doors: [
        { pos: [0, 0, 0], targetPinId: 'elev', kind: 'trial', image: img },
        { pos: [1, 0, 0], kind: 'elevator', image: img },
        { pos: [2, 0, 0], kind: 'elevator', image: 'javascript:alert(1)' },
        { pos: [3, 0, 0], targetPinId: 'x', kind: 'portal' },
    ],
});
assert(special.doors[0].kind === 'trial' && !special.doors[0].image, 'trial door, no ride image');
assert(special.doors[1].kind === 'elevator' && special.doors[1].targetPinId === '' && special.doors[1].image === img, 'elevator kept with no target, image kept');
assert(!special.doors[2].image, 'only picture data URLs');
assert(special.doors[3].kind === '', 'unknown kind is an ordinary door');

const root = { room3d: { charScale: 99, rooms: { a: { scale: 2 } } } };
const store = room3dStore(root);
assert(store.charScale === 3, 'charScale clamped');
assert(roomCfg(store, 'a').scale === 2, 'existing room kept');
roomCfg(store, 'b').doors.push({ id: 'd', pos: [0, 0, 0], normal: [1, 0], targetPinId: 'x', label: '' });
assert(root.room3d.rooms.b.doors.length === 1, 'store mutates in place');

console.log('room3dConfig: all tests passed');

// The store keeps one object, so held references stay live.
{
    const r = {};
    const a = roomCfg(room3dStore(r), 'hall');
    a.spawn = { pos: [1, 2, 3], yaw: 0 };
    assert(room3dStore(r).rooms.hall === a, 'same room object on later calls');
    assert(r.room3d.rooms.hall.spawn.pos[2] === 3, 'mutation is visible in settings');
    console.log('room3dConfig: store identity ok');
}

// Turn speed and the ceiling cap.
{
    const st = normalizeRoom3dSettings({ turnSpeed: 9 });
    assert(st.turnSpeed === 3, 'turnSpeed clamped');
    assert(normalizeRoom3dSettings({}).turnSpeed === 1, 'turnSpeed default');
    assert(normalizeRoom3dSettings({}).earshotM === 6 && normalizeRoom3dSettings({ earshotM: 99 }).earshotM === 40, 'earshot default and clamp');
    assert(normalizeRoomCfg({}).ceiling === null, 'no ceiling setting by default');
    assert(normalizeRoomCfg({ ceiling: { cap: false } }).ceiling.cap === false, 'cap can be turned off');
    assert(normalizeRoomCfg({ ceiling: { color: 'auto' } }).ceiling.color === 'auto', 'auto colour kept');
    assert(normalizeRoomCfg({ ceiling: { color: 'red' } }).ceiling.color === '#050505', 'bad colour falls back to black');
    assert(normalizeRoom3dSettings({}).showMapOnArrival === false && normalizeRoom3dSettings({ showMapOnArrival: true }).showMapOnArrival === true, 'map on arrival default off, can be turned on');
    assert(normalizeRoomCfg({ mapPoints: [{ id: 'a', map: [1, 2], at: [3, '4'] }, { map: [1] }, { at: [5, 6] }] }).mapPoints.length === 2, 'map points: bad ones dropped, half-set kept');
    assert(normalizeRoomCfg({ mapPoints: [{ id: 'a', map: [1, 2], at: [3, '4'] }] }).mapPoints[0].at[1] === 4, 'map point numbers parsed');
    console.log('room3dConfig: turn speed and ceiling ok');
}

// Walls and floor patches.
{
    const c = normalizeRoomCfg({ blocks: [
        { kind: 'wall', pos: [1, 0, 2], size: [2, 3, 0.15], yaw: 0.5 },
        { kind: 'floor', pos: [0, 0.01, 0], size: [2, 0.02, 2], visible: true, color: '#101010' },
        { kind: 'wall', pos: [1, 0, 2], size: [0, 3, 0.1] },
        { pos: 'x' },
    ] });
    assert(c.blocks.length === 2, 'bad blocks dropped');
    assert(c.blocks[0].visible === false && c.blocks[0].color === '#000000' && c.blocks[0].id === 'block0', 'walls default invisible');
    assert(c.blocks[1].kind === 'floor' && c.blocks[1].visible && c.blocks[1].color === '#101010', 'floor patch kept');
    assert(normalizeRoomCfg({}).blocks.length === 0, 'none by default');
    console.log('room3dConfig: blocks ok');
}

// The floor map's placement.
{
    assert(normalizeRoomCfg({}).mapFit === null, 'no map placement by default');
    const m = normalizeRoomCfg({ mapFit: { x: '1', z: 2, rot: 0.5, scale: 0.04, mirror: true } }).mapFit;
    assert(m && m.x === 1 && m.scale === 0.04 && m.mirror === true, 'map placement kept');
    assert(normalizeRoomCfg({ mapFit: { x: 0, z: 0, scale: 0 } }).mapFit === null, 'zero scale dropped');
    console.log('room3dConfig: mapFit ok');
}

// Map pieces.
{
    const c = normalizeRoomCfg({ mapPieces: [{ rect: [0, 0, 50, 40], x: 1, z: 2, rot: 0, scale: 0.1 }, { rect: [5, 5, 1, 1], scale: 0.1 }, { rect: [0, 0, 1, 1] }] });
    assert(c.mapPieces.length === 1 && c.mapPieces[0].id === 'piece0' && c.mapPieces[0].rect[2] === 50, 'good piece kept, bad ones dropped');
    console.log('room3dConfig: mapPieces ok');
}
