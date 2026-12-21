// overworld/room3d/gameRip/reportText.js
//
// Small text helpers for the room reports (rip.js, v3/v3rip.js): bounds,
// texture-coordinate ranges, vertex colours and what a decoded texture's
// pixels look like, as numbers. No game data goes into a report.

import { alphaKind } from '../alphaKind.js';

export const fx = (v) => (Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(3));
export const hexBytes = (b) => [...b].map(x => x.toString(16).padStart(2, '0')).join(' ');

export function boundsText(positions) {
    if (!positions?.length) return '-';
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) {
        const v = positions[i + k];
        if (v < lo[k]) lo[k] = v;
        if (v > hi[k]) hi[k] = v;
    }
    return `(${lo.map(fx).join(', ')})..(${hi.map(fx).join(', ')})`;
}

export function colorsText(colors) {
    if (!colors?.length) return 'none';
    const sum = [0, 0, 0, 0], lo = [1, 1, 1, 1], hi = [0, 0, 0, 0];
    const n = colors.length / 4;
    for (let i = 0; i < colors.length; i += 4) for (let k = 0; k < 4; k++) {
        const v = colors[i + k];
        sum[k] += v;
        if (v < lo[k]) lo[k] = v;
        if (v > hi[k]) hi[k] = v;
    }
    const f = (a) => a.map(v => v.toFixed(2)).join(',');
    return `avg ${f(sum.map(v => v / n))} min ${f(lo)} max ${f(hi)}`;
}

export function uvText(uvs) {
    if (!uvs?.length) return 'none';
    let lu = Infinity, lv = Infinity, hu = -Infinity, hv = -Infinity;
    for (let i = 0; i < uvs.length; i += 2) {
        lu = Math.min(lu, uvs[i]); hu = Math.max(hu, uvs[i]);
        lv = Math.min(lv, uvs[i + 1]); hv = Math.max(hv, uvs[i + 1]);
    }
    return `u ${fx(lu)}..${fx(hu)} v ${fx(lv)}..${fx(hv)}`;
}

export function decodedAlphaText(d) {
    if (!d || d.png || !d.data) return d?.png ? 'png' : '-';
    let clear = 0, part = 0, solid = 0;
    const step = Math.max(1, Math.floor(d.width * d.height / 65536));
    const sum = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < d.data.length; i += 4 * step) {
        const a = d.data[i + 3];
        if (a < 16) clear++; else if (a < 240) part++; else solid++;
        sum[0] += d.data[i]; sum[1] += d.data[i + 1]; sum[2] += d.data[i + 2]; n++;
    }
    const t = clear + part + solid;
    return `${d.width}x${d.height}, alpha ${alphaKind(d.data, { step })} (clear ${Math.round(clear * 100 / t)}% part ${Math.round(part * 100 / t)}%), avg rgb ${sum.map(v => Math.round(v / n)).join(',')}`;
}

