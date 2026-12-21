// overworld/room3d/alphaKind.js
//
// What kind of see-through a texture is, from its RGBA pixels:
//   'opaque' - nothing meaningfully transparent
//   'cutout' - pixels are either clear or solid (railings, fences, leaves):
//              drawn with an alpha test, sharp edges, no sorting trouble
//   'blend'  - many pixels part-way (decals, grime, pools of light, light
//              shafts, shadows): drawn blended over what's behind. Drawn as
//              cut-outs these turn into solid smears and black slabs.
// Antialiased edges on a cut-out are a thin rim, so it takes a good share of
// part-way pixels among the visible ones to count as 'blend'.

export function alphaKind(rgba, { step = 1 } = {}) {
    let seen = 0, clear = 0, partial = 0;
    for (let i = 3; i < rgba.length; i += 4 * step) {
        const a = rgba[i];
        seen++;
        if (a < 16) clear++;
        else if (a < 240) partial++;
    }
    if (!seen || clear + partial < seen * 0.01) return 'opaque';
    const visible = seen - clear;
    if (visible > 0 && partial / visible > 0.25) return 'blend';
    return 'cutout';
}

// Sample an image (canvas, ImageBitmap, <img>) small, without smoothing, so
// a cut-out's hard edges don't turn into part-way pixels.
export function imageAlphaKind(image, size = 64) {
    try {
        if (!image || !image.width) return 'opaque';
        const c = document.createElement('canvas');
        c.width = size; c.height = size;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.imageSmoothingEnabled = false;
        g.drawImage(image, 0, 0, size, size);
        return alphaKind(g.getImageData(0, 0, size, size).data);
    } catch { /* tainted or odd image: assume opaque */ }
    return 'opaque';
}
