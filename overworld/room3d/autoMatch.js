// overworld/room3d/autoMatch.js
//
// Suggest which map pin an imported room model belongs to, from the zip's
// file name. Only a suggestion: the settings list shows it pre-selected and
// the user confirms or changes it.

const STOP = new Set(['the', 'a', 'of', 'room', 'model', 'obj', 'hpa', 'dr1', 'map']);

// "Classroom_1-A (Hope's Peak).zip" -> ['classroom', '1a', 'hope', 'peak']
export function tokens(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/\.(zip|glb|gltf|obj)$/i, '')
        .replace(/'s\b/g, '')
        .replace(/(\d)\s*[-_ ]\s*([a-z])\b/g, '$1$2')   // "1-A" -> "1a"
        .replace(/([a-z])(\d)/g, '$1 $2')              // "corridor2" -> "corridor 2"
        .replace(/\bf\s+(\d)\b/g, 'f$1')               // "corridor f 1" -> keep "f1"
        .split(/[^a-z0-9]+/)
        .map(t => t.replace(/^(\d+)f$/, 'f$1'))          // "1f" -> "f1"
        .filter(t => t && !STOP.has(t));
}

const SYNONYMS = {
    hallway: 'corridor', hall: 'corridor', corridor: 'corridor',
    floor: 'f', bathroom: 'washroom', toilet: 'washroom', restroom: 'washroom',
    canteen: 'cafeteria', dining: 'cafeteria', nurse: 'infirmary', sickbay: 'infirmary',
    dormitory: 'dorm', dorms: 'dorm', bedroom: 'dorm',
};
const canon = (t) => SYNONYMS[t] || t;

// Floor numbers compare bare: "f1", "1f" and "floor 1" all key to "1".
const key = (t) => canon(t).replace(/^f(\d+)$/, '$1');
const keys = (list) => list.map(key).filter(t => t && t !== 'f');

function pinKeys(pin) {
    return new Set(keys([...tokens(pin.label), ...tokens(pin.locationId)]));
}

// Score a model name against one pin: share of the name's tokens the pin
// has, with numbers required to agree (classroom 1a must not match 2b).
export function scoreMatch(name, pin) {
    const nt = keys(tokens(name));
    if (!nt.length) return 0;
    const pt = pinKeys(pin);
    const isNum = (t) => /\d/.test(t);
    const nn = nt.filter(isNum);
    const pn = [...pt].filter(isNum);
    if (nn.length && pn.length && !nn.every(n => pn.includes(n))) return 0;
    if (nn.length && !pn.length) return 0;
    let hit = 0;
    for (const t of nt) if (pt.has(t)) hit++;
    // A pin whose own words the name doesn't cover is a weaker match
    // ("Classroom" alone vs "Classroom 1-A").
    const cover = [...pt].filter(t => nt.includes(t)).length / (pt.size || 1);
    return (hit / nt.length) * 0.8 + cover * 0.2;
}

// Best room pin for a model name, or null. `pins` is the merged map pin
// list; only type 'room' pins are candidates. `taken` is a set of pin ids
// already assigned to another model, which lose ties.
export function suggestPin(name, pins, taken = new Set()) {
    let best = null;
    let bestScore = 0;
    for (const pin of pins || []) {
        if (!pin || pin.type !== 'room') continue;
        let s = scoreMatch(name, pin);
        if (taken.has(pin.id)) s -= 0.01;
        if (s > bestScore) { best = pin; bestScore = s; }
    }
    return bestScore >= 0.5 ? best : null;
}
