// overworld/room3d/gameRip/games.js
//
// What is where in each game's data .wad, and best guesses at which room a
// background pak (bg_NNN.pak) is. The guesses come from the textures each
// pak uses (gatling guns, billiard tables, beds...) and the door numbers on
// the hallways; they only name rooms in the picker and seed the match to
// your map's rooms, which you can always change.

export const GAMES = {
    dr1: {
        title: 'Trigger Happy Havoc',
        roomPath: /^Dr1\/data\/all\/modelbg\/(bg_\d+)\.pak$/i,
        archive: 'dr1_data.wad',
        rooms: {
            bg_001: { name: 'Corridor F1', hallway: true },
            bg_003: { name: 'Entrance Hall' },
            bg_004: { name: 'Trophy Room' },
            bg_005: { name: 'Trophy Room (later)' },
            bg_006: { name: 'Gym' },
            bg_007: { name: 'Gym (later)' },
            bg_009: { name: 'Classroom' },
            bg_010: { name: 'School Store' },
            bg_011: { name: 'School Infirmary' },
            bg_016: { name: 'Toilets' },
            bg_017: { name: 'Toilets' },
            bg_021: { name: 'Corridor F2', hallway: true },
            bg_022: { name: 'Library' },
            bg_026: { name: 'Pool' },
            bg_027: { name: 'Pool Lounge' },
            bg_028: { name: "Boys' Changing Rooms" },
            bg_029: { name: "Girls' Changing Rooms" },
            bg_041: { name: 'Corridor F3', hallway: true },
            bg_042: { name: 'Rec-Room' },
            bg_043: { name: 'Rec-Room (later)' },
            bg_061: { name: 'Corridor F4', hallway: true },
            bg_068: { name: 'Data Processing Room' },
            bg_081: { name: 'Corridor F5', hallway: true },
            bg_083: { name: 'Garden' },
            bg_101: { name: 'Dorm Corridor', hallway: true },
            bg_103: { name: 'Dorm Room' },
            bg_105: { name: 'Dorm Bathroom' },
            bg_135: { name: 'Cafeteria' },
            bg_136: { name: 'Kitchen' },
            bg_137: { name: 'Trash Room' },
            bg_141: { name: 'Changing Room' },
            bg_144: { name: 'Sauna' },
            bg_201: { name: 'Class Trial Elevator' },
        },
    },
    dr2: {
        title: 'Goodbye Despair',
        roomPath: /^Dr2\/data\/all\/modelbg\/(bg_\d+)\.pak$/i,
        archive: 'dr2_data.wad',
        rooms: {
            bg_022: { name: 'Hotel Despair Diner' },
            bg_100: { name: 'Hotel Despair' },
            bg_104: { name: 'Cottage' },
            bg_180: { name: 'Classroom' },
        },
    },
};

// Texture-name words that say nothing about which room it is.
const DULL = new Set(('floor wall walls door doors ceiling celling light lights knob nob blend shadow chara temp dummy '
    + 'uv ref add dimen environment object iron metal black white glass tex plate step bg dr2 dr1 '
    + 'mono monotv monotv2 cam camera kabe hasira yuka e01 e1 e0 d2 sdw a b c d').split(' '));

export function detectGame(paths) {
    let dr1 = 0, dr2 = 0;
    for (const p of paths) {
        if (/^Dr1\//i.test(p)) dr1++;
        else if (/^Dr2\//i.test(p)) dr2++;
    }
    if (!dr1 && !dr2) return null;
    return dr1 >= dr2 ? 'dr1' : 'dr2';
}

// A few words from a pak's texture names, for rooms without a known name.
export function hintFromNames(pak, names) {
    const count = new Map();
    for (const n of names || []) {
        if (!/\.(tga|gim|png)$/i.test(n)) continue;
        const words = n.replace(/\.[a-z]+$/i, '').replace(new RegExp(`^${pak}_?`, 'i'), '')
            .toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2 && !DULL.has(w));
        for (const w of new Set(words)) count.set(w, (count.get(w) || 0) + 1);
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(e => e[0]);
}

export function roomInfo(game, pak) {
    return GAMES[game]?.rooms?.[pak] || null;
}

// Part file names carry flags after the number (bg_001_p09b1, p03s01...).
// A guess from the names alone: "sN" looks like a switchable state (s0 or
// s00 the first) and "bN" a later, changed version of the room, so those
// start unticked; everything else is ticked.
export function isBasePart(fileName) {
    const m = /_p\d+([a-z0-9_]*)\.gmo$/i.exec(fileName || '');
    if (!m) return true;
    const flags = m[1].toLowerCase();
    if (/b\d/.test(flags)) return false;
    const s = /s(\d+)/.exec(flags);
    return !s || Number(s[1]) === 0;
}
