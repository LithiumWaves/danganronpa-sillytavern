import { normalizeMugshotStyle, styleForCharacter, isClassicCard, cropRect, shapePath, outlineFromSpans, DEFAULT_MUGSHOT_STYLE } from "./mugshotStyle.js";
function assert(c, m) { if (!c) throw new Error(m); }

// Defaults reproduce the original generator exactly.
const d = normalizeMugshotStyle({});
assert(d.size.w === 280 && d.size.h === 404 && d.shape.type === "card" && d.background.type === "template", "defaults = V3 card");
assert(isClassicCard({}) && isClassicCard(DEFAULT_MUGSHOT_STYLE), "classic card detected");
const box = { x: 100, y: 50, w: 400, h: 1000 };
const r = cropRect(box, 280, 404, {});
assert(Math.abs(r.h - 520) < 1e-9 && Math.abs(r.y - 50) < 1e-9 && Math.abs(r.x + r.w / 2 - 300) < 1e-9, "default crop = top 52% centred");

// Junk is clamped / replaced.
const j = normalizeMugshotStyle({ background: { type: "lava", color: "red", angle: 999 }, shape: { type: "star", radius: 9 }, size: { preset: "custom", w: 5, h: 99999 }, crop: { zoom: 50, mirror: 1, expression: "  Smug " } });
assert(j.background.type === "template" && j.background.color === "#1b1830" && j.background.angle === 360, "background cleaned");
assert(j.shape.type === "card" && j.shape.radius === 0.5, "shape cleaned");
assert(j.size.w === 32 && j.size.h === 2048, "custom size clamped");
assert(j.crop.zoom === 3 && j.crop.mirror === true && j.crop.expression === "smug", "crop cleaned");
assert(!isClassicCard({ shape: { type: "circle" } }), "circle isn't classic");

// Per-character override changes only the crop.
const s = styleForCharacter({ shape: { type: "rounded" } }, { crop: { zoom: 1.5, offsetX: 0.1 } });
assert(s.shape.type === "rounded" && s.crop.zoom === 1.5 && s.crop.offsetX === 0.1 && s.crop.frac === 0.52, "override merged");
const z = cropRect(box, 280, 404, { zoom: 2 });
assert(z.h < r.h && z.y > r.y, "zoom crops tighter, keeps the face");
const sq = cropRect(box, 512, 512, {});
assert(Math.abs(sq.w - sq.h) < 1e-9, "square output → square crop");

// Shapes.
assert(shapePath("rect", 100, 50).startsWith("M0 0H100"), "rect path");
assert(/A/.test(shapePath({ type: "rounded", radius: 0.2 }, 100, 50)), "rounded path");
assert(/A50 50/.test(shapePath("circle", 100, 120)), "circle radius = half the short side");
assert(shapePath("card", 100, 100) === null && shapePath("none", 100, 100) === null, "card/none: no generated path");
const o = outlineFromSpans([{ y: 0, l: 10, r: 20 }, { y: 10, l: 0, r: 30 }], 40, 20, 80, 40);
assert(o.startsWith("M20.0 0.0") && o.endsWith("Z"), "mask outline scaled");

console.log("mugshotStyle tests passed");
