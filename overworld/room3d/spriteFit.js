// overworld/room3d/spriteFit.js
//
// Character sprites come with transparent padding, and many are cropped
// above the knees. Sizing the whole image to a character's height makes
// people too small, float, or sink. These pure helpers find the figure in
// the image and work out how big the image plane must be so the figure is
// the character's height with its feet on the floor.

// Opaque bounds of an RGBA buffer (w x h), as fractions of the image:
// { top, bottom, left, right, cropped }. Rows/columns count as opaque when
// any pixel's alpha is above `alphaMin`.
// `cropped` means a bust or thigh-up sprite cut off by the bottom edge. A
// full-body sprite often touches the bottom edge too (its shoes), so
// touching it isn't enough: what touches it must be wide and solid, like
// cut-off thighs, not two small feet; or the figure must be too short and
// wide to be a whole standing body.
export function figureBounds(rgba, w, h, { alphaMin = 24 } = {}) {
    let top = -1, bottom = -1, left = w, right = -1;
    const rowFill = new Uint32Array(h);
    for (let y = 0; y < h; y++) {
        let rowHit = false;
        let n = 0;
        for (let x = 0; x < w; x++) {
            if (rgba[(y * w + x) * 4 + 3] > alphaMin) {
                rowHit = true;
                n++;
                if (x < left) left = x;
                if (x > right) right = x;
            }
        }
        rowFill[y] = n;
        if (rowHit) {
            if (top < 0) top = y;
            bottom = y;
        }
    }
    if (top < 0) return { top: 0, bottom: 1, left: 0, right: 1, cropped: false };
    const touches = bottom >= h - Math.max(1, Math.round(h * 0.01));
    let cropped = false;
    if (touches) {
        const figW = Math.max(1, right - left + 1);
        const figH = bottom - top + 1;
        // How much of the figure's width the bottom few rows fill.
        const band = Math.max(1, Math.round(figH * 0.02));
        let fill = 0;
        for (let y = bottom - band + 1; y <= bottom; y++) fill += rowFill[y];
        fill /= band * figW;
        cropped = fill > 0.36 || figH / figW < 1.6;
    }
    return {
        top: top / h,
        bottom: (bottom + 1) / h,
        left: left / w,
        right: (right + 1) / w,
        cropped,
    };
}

// The share of a full body a cropped sprite still shows (head to about
// mid-thigh), as the courtroom assumes for cut-off sprites.
export const CROPPED_SHOWS = 0.62;

// Size and place the image plane (origin at its bottom centre) for a figure
// `heightU` tall in world units. Returns { planeH, planeW, lift } where lift
// is how far the plane's bottom sits above the floor (negative = below, to
// hide padding under the feet).
export function fitSprite(bounds, aspect, heightU) {
    const b = bounds || { top: 0, bottom: 1, cropped: false };
    const figFrac = Math.max(0.05, b.bottom - b.top);
    // How much of the body the figure in the image shows.
    const shows = b.cropped ? CROPPED_SHOWS : 1;
    const figH = heightU * shows;
    const planeH = figH / figFrac;
    const planeW = planeH * (aspect || 0.5);
    // Feet (or the crop line, at thigh height) on their spot.
    const figBottomAbove = b.cropped ? heightU * (1 - CROPPED_SHOWS) : 0;
    const lift = figBottomAbove - (1 - b.bottom) * planeH;
    return { planeH, planeW, lift };
}
