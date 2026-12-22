// vfx/mugshotStyle.js
//
// Options for the mugshot generator (vfx/mugshotGenerator.js), as pure data
// and maths: no DOM. A style says how every mugshot is built (background,
// frame shape, size, overlay, default crop); per-character overrides adjust
// the crop (and expression) for one character.

export const SIZE_PRESETS = Object.freeze({
    card: { w: 280, h: 404, label: "V3 card (280×404)" },
    square: { w: 512, h: 512, label: "Square (512×512)" },
    portrait34: { w: 384, h: 512, label: "Portrait 3:4 (384×512)" },
    wide43: { w: 512, h: 384, label: "Landscape 4:3 (512×384)" },
    custom: { w: 0, h: 0, label: "Custom" },
});

export const BACKGROUNDS = ["template", "none", "color", "gradient", "image"];
export const SHAPES = ["card", "rect", "rounded", "circle", "none"];

export const DEFAULT_CROP = Object.freeze({ frac: 0.52, zoom: 1, offsetX: 0, offsetY: 0, padTop: 0, mirror: false, expression: "neutral" });

export const DEFAULT_MUGSHOT_STYLE = Object.freeze({
    background: { type: "template", color: "#1b1830", color2: "#7a1f45", angle: 160, image: "", fit: "cover" },
    shape: { type: "card", radius: 0.12, borderColor: "#ffffff", borderWidth: 0, texture: true, textureOpacity: 1 },
    size: { preset: "card", w: 280, h: 404 },
    overlay: { image: "", opacity: 1 },
    crop: { ...DEFAULT_CROP },
});

const num = (v, d, lo = -Infinity, hi = Infinity) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const color = (v, d) => (/^#[0-9a-f]{3,8}$/i.test(String(v || "")) ? String(v) : d);
const str = (v) => (typeof v === "string" ? v : "");

export function normalizeCrop(c = {}, base = DEFAULT_CROP) {
    return {
        frac: num(c.frac, base.frac, 0.2, 1.2),
        zoom: num(c.zoom, base.zoom, 0.4, 3),
        offsetX: num(c.offsetX, base.offsetX, -1, 1),
        offsetY: num(c.offsetY, base.offsetY, -1, 1),
        padTop: num(c.padTop, base.padTop, -0.5, 0.5),
        mirror: c.mirror === undefined ? !!base.mirror : !!c.mirror,
        expression: (str(c.expression).trim() || base.expression || "neutral").toLowerCase(),
    };
}

export function normalizeMugshotStyle(s = {}) {
    const d = DEFAULT_MUGSHOT_STYLE;
    const bg = s.background || {}, sh = s.shape || {}, sz = s.size || {}, ov = s.overlay || {};
    const preset = sz.preset in SIZE_PRESETS ? sz.preset : "card";
    const dims = preset === "custom"
        ? { w: Math.round(num(sz.w, 280, 32, 2048)), h: Math.round(num(sz.h, 404, 32, 2048)) }
        : { w: SIZE_PRESETS[preset].w, h: SIZE_PRESETS[preset].h };
    return {
        background: {
            type: BACKGROUNDS.includes(bg.type) ? bg.type : d.background.type,
            color: color(bg.color, d.background.color),
            color2: color(bg.color2, d.background.color2),
            angle: num(bg.angle, d.background.angle, 0, 360),
            image: str(bg.image),
            fit: bg.fit === "contain" ? "contain" : "cover",
        },
        shape: {
            type: SHAPES.includes(sh.type) ? sh.type : d.shape.type,
            radius: num(sh.radius, d.shape.radius, 0, 0.5),
            borderColor: color(sh.borderColor, d.shape.borderColor),
            borderWidth: num(sh.borderWidth, d.shape.borderWidth, 0, 40),
            texture: sh.texture === undefined ? d.shape.texture : !!sh.texture,
            textureOpacity: num(sh.textureOpacity, d.shape.textureOpacity, 0, 1),
        },
        size: { preset, ...dims },
        overlay: { image: str(ov.image), opacity: num(ov.opacity, 1, 0, 1) },
        crop: normalizeCrop(s.crop || {}),
    };
}

// The style for one character: the global style with that character's crop
// override on top.
export function styleForCharacter(style, override = null) {
    const s = normalizeMugshotStyle(style);
    if (override && typeof override === "object") s.crop = normalizeCrop(override.crop || override, s.crop);
    return s;
}

// Is this the plain V3 card (the look trial skins frame on their own)?
export function isClassicCard(style) {
    const s = normalizeMugshotStyle(style);
    return s.shape.type === "card" && s.background.type === "template" && s.size.preset === "card" && !s.overlay.image;
}

// Source rectangle in the sprite for a figure bounding box `box` and an
// output W×H: the top `frac` of the figure (head→waist), zoomed, offset and
// padded. Returned in sprite pixels.
export function cropRect(box, W, H, crop) {
    const c = normalizeCrop(crop);
    const cropH = (box.h * c.frac) / c.zoom;
    const cropW = cropH * (W / H);
    const cx = box.x + box.w / 2 + c.offsetX * box.w;
    const y = box.y - c.padTop * box.h + c.offsetY * box.h + (box.h * c.frac - cropH) * 0.25;
    return { x: cx - cropW / 2, y, w: cropW, h: cropH };
}

// SVG path for a generated frame shape at W×H (null: no clipping; the V3
// card uses the template mask instead).
export function shapePath(shape, W, H, inset = 0) {
    const s = typeof shape === "string" ? { type: shape } : shape || {};
    const i = inset;
    const w = W - i * 2, h = H - i * 2;
    if (w <= 0 || h <= 0) return null;
    if (s.type === "rect") return `M${i} ${i}H${i + w}V${i + h}H${i}Z`;
    if (s.type === "rounded") {
        const r = Math.min(w, h) * num(s.radius, 0.12, 0, 0.5);
        return `M${i + r} ${i}H${i + w - r}A${r} ${r} 0 0 1 ${i + w} ${i + r}V${i + h - r}A${r} ${r} 0 0 1 ${i + w - r} ${i + h}H${i + r}A${r} ${r} 0 0 1 ${i} ${i + h - r}V${i + r}A${r} ${r} 0 0 1 ${i + r} ${i}Z`;
    }
    if (s.type === "circle") {
        const r = Math.min(w, h) / 2, cx = W / 2, cy = H / 2;
        return `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`;
    }
    return null;
}

// Outline of a mask (rows of [left, right] opaque spans, top to bottom) as
// a closed polygon path scaled to W×H: used to draw a border on the card.
export function outlineFromSpans(spans, srcW, srcH, W, H) {
    const pts = spans.filter((r) => r && r.l <= r.r);
    if (pts.length < 2) return null;
    const sx = W / srcW, sy = H / srcH;
    const left = pts.map((p) => `${(p.l * sx).toFixed(1)} ${(p.y * sy).toFixed(1)}`);
    const right = pts.slice().reverse().map((p) => `${((p.r + 1) * sx).toFixed(1)} ${(p.y * sy).toFixed(1)}`);
    return `M${left.join("L")}L${right.join("L")}Z`;
}
