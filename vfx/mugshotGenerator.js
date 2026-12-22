import { getRequestHeaders } from "../../../../../script.js";
import {
    normalizeMugshotStyle, styleForCharacter, cropRect, shapePath, outlineFromSpans, normalizeCrop,
    SIZE_PRESETS, DEFAULT_MUGSHOT_STYLE,
} from "./mugshotStyle.js";

// Mugshot generator — builds `/characters/<folder>/mugshot.png` for characters
// from their `neutral` sprite, using the trial-card template. The template was
// converted from assets/templates/mugshot-template.xcf into three web PNGs by
// tools/extract-mugshot-template.mjs (run once at build time); here we just
// composite them with the browser <canvas> — no plugins, no libraries.
//
// Composite (per character): background → cropped sprite → texture overlay →
// clip to the frame shape → border → overlay image. The defaults reproduce
// the V3 card (template speckle, angled card mask); the style panel changes
// the background (none / colour / gradient / image), the shape (rectangle,
// rounded, circle, none), the size, an overlay PNG, and the crop; each
// character can override the crop and expression (vfx/mugshotStyle.js).
// The crop is bbox-relative (top fraction of the sprite's opaque bounds) so it
// frames head→waist regardless of how tall the character's sprite is.
//
// Mirrors vfx/spriteManager.js: self-contained, same /api/sprites usage, same
// modal chrome (monopad-vfx-* classes), exports a single init function.

const OVERLAY_ID = "monopad-mugshot-overlay";
const STYLE_ID = "monopad-mugshot-style";

const FRAME_W = 280;
const FRAME_H = 404;
const TEX_OFF_X = -1;          // texture-overlay layer offset in the template
const TEX_OFF_Y = -1;

// Template assets resolved relative to this module, so the generator works
// regardless of where the extension folder is mounted.
const TPL = {
    bg: new URL("../assets/templates/mugshot-bg.png", import.meta.url).href,
    texture: new URL("../assets/templates/mugshot-texture.png", import.meta.url).href,
    mask: new URL("../assets/templates/mugshot-mask.png", import.meta.url).href,
};

const state = {
    scope: "current",          // 'current' | 'all' | 'pick'  (pick = all, manual ticks)
    items: [],                 // [{ name, folder, imgs: {label: img}, exists, checked, status }]
    generating: false,
    style: normalizeMugshotStyle({}),
    overrides: {},             // folder -> { crop }
    adjusting: null,           // index of the character in the Adjust popover
};

let _templates = null;         // cached { bg, texture, mask } HTMLImageElements
let _cardOutline = null;       // { spans, w, h } traced from the card mask
let getPlayerTarget = null;    // () => { name, folder } | null — the player persona's sprite target
let persist = { style: null, overrides: null };   // save callbacks
const _imageCache = new Map(); // data/url -> Promise<Image> (backgrounds, overlays)

// ── helpers ──────────────────────────────────────────────────────────────────
function escapeAttr(s) { return String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;"); }
function escapeText(s) { return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function toast(kind, msg) { const fn = window.toastr?.[kind]; if (typeof fn === "function") fn(msg); }

function loadImage(url, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        let done = false;
        const finish = (fn, arg) => { if (!done) { done = true; clearTimeout(timer); fn(arg); } };
        // A bad/never-resolving URL must not hang forever — it would block the
        // whole preview pass. Reject on timeout so the cell just fails cleanly.
        const timer = setTimeout(() => finish(reject, new Error(`Timed out loading ${url}`)), timeoutMs);
        img.onload = () => finish(resolve, img);
        img.onerror = () => finish(reject, new Error(`Failed to load ${url}`));
        img.src = url;
    });
}

async function loadTemplates() {
    if (_templates) return _templates;
    const [bg, texture, mask] = await Promise.all([loadImage(TPL.bg), loadImage(TPL.texture), loadImage(TPL.mask)]);
    _templates = { bg, texture, mask };
    return _templates;
}

// Resolve the sprite folder the same way getSpriteUrl() / spriteManager do: the
// avatar filename without its extension, falling back to the character name.
function getCharacterList() {
    const ctxChars = window.SillyTavern?.getContext?.()?.characters;
    const chars = Array.isArray(ctxChars) ? ctxChars
        : Array.isArray(window.characters) ? window.characters
            : [];
    return chars
        .map(c => {
            const name = c?.name;
            if (!name) return null;
            const folder = c.avatar ? String(c.avatar).replace(/\.[^.]+$/, "") : name;
            return { name, folder };
        })
        .filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name));
}

// The full target list: the player persona (when a sprite folder is configured)
// at the top, followed by the NPC cast. Deduped so a player sprite that happens
// to be a character folder isn't listed twice.
function getTargetList() {
    const npcs = getCharacterList();
    const player = typeof getPlayerTarget === "function" ? getPlayerTarget() : null;
    if (!player?.folder) return npcs;
    const rest = npcs.filter(c => c.folder !== player.folder);
    return [{ name: `${player.name} (You)`, folder: player.folder, isPlayer: true }, ...rest];
}

// Names of characters participating in the currently-open chat (group members,
// or the single active character in a solo chat).
function getCurrentChatNames() {
    const names = new Set();
    try {
        const ctx = window.SillyTavern?.getContext?.();
        if (!ctx) return names;
        if (ctx.groupId != null) {
            const group = (ctx.groups || []).find(g => String(g.id) === String(ctx.groupId));
            for (const member of (group?.members || [])) {
                const c = (ctx.characters || []).find(ch => ch.avatar === member);
                if (c?.name) names.add(c.name);
            }
        } else if (ctx.characterId != null) {
            const c = ctx.characters?.[ctx.characterId];
            if (c?.name) names.add(c.name);
        }
    } catch { /* fall through with whatever we have */ }
    return names;
}

// Full (non -half) neutral sprite URL for a folder, via the same sprites API
// getSpriteUrl uses. Returns null when the character has no neutral sprite.
async function resolveSpriteUrl(folder, label = "neutral") {
    try {
        const resp = await fetch(`/api/sprites/get?name=${encodeURIComponent(folder)}`);
        if (!resp.ok) return null;
        const sprites = await resp.json();
        const pick = (want) => {
            const list = sprites.filter(s => String(s.label || "").toLowerCase() === want);
            const full = list.find(s => !/-half\.[a-z0-9]+(\?|$)/i.test(String(s.path || "")));
            return (full ?? list[0])?.path ?? null;
        };
        return pick(String(label || "neutral").toLowerCase()) ?? (label !== "neutral" ? pick("neutral") : null);
    } catch { return null; }
}

// The character's style (global + their override) and the sprite it uses.
function itemStyle(it) {
    return styleForCharacter(state.style, state.overrides[it.folder]);
}
async function itemImage(it) {
    const label = itemStyle(it).crop.expression || "neutral";
    it.imgs ||= {};
    if (it.imgs[label] === undefined) {
        const url = await resolveSpriteUrl(it.folder, label);
        it.imgs[label] = url ? await loadImage(url).catch(() => null) : null;
    }
    return it.imgs[label];
}

// Does /characters/<folder>/mugshot.png already exist? (Same probe trialManager
// uses to decide whether to show a mugshot or fall back to the neutral sprite.)
function mugshotExists(folder) {
    return new Promise(resolve => {
        const probe = new Image();
        probe.onload = () => resolve(true);
        probe.onerror = () => resolve(false);
        probe.src = `/characters/${encodeURIComponent(folder)}/mugshot.png?_=${Date.now()}`;
    });
}

// Opaque bounding box (alpha > 16) of a sprite image.
function detectBBox(img) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = 0, maxY = 0, found = false;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3] > 16) {
                found = true;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (!found) return { x: 0, y: 0, w, h };
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

// Left/right opaque edges of the card mask, every 2 rows: the card's outline
// (for a border).
function cardOutline(mask) {
    if (_cardOutline) return _cardOutline;
    const w = mask.naturalWidth || mask.width, h = mask.naturalHeight || mask.height;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(mask, 0, 0);
    const data = ctx.getImageData(0, 0, w, h).data;
    const spans = [];
    for (let y = 0; y < h; y += 2) {
        let l = -1, r = -1;
        for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 128) { if (l < 0) l = x; r = x; }
        if (l >= 0) spans.push({ y, l, r });
    }
    _cardOutline = { spans, w, h };
    return _cardOutline;
}

function cachedImage(url) {
    if (!url) return Promise.resolve(null);
    if (!_imageCache.has(url)) _imageCache.set(url, loadImage(url).catch(() => null));
    return _imageCache.get(url);
}

function drawFitted(ctx, img, W, H, fit) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    const k = fit === "contain" ? Math.min(W / iw, H / ih) : Math.max(W / iw, H / ih);
    const dw = iw * k, dh = ih * k;
    ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
}

// Composite one mugshot canvas from a sprite Image and a resolved style
// (styleForCharacter). `style` may also be a number (old callers: the
// framing fraction with the default style).
async function renderMugshotCanvas(spriteImg, style) {
    const st = typeof style === "number"
        ? styleForCharacter(DEFAULT_MUGSHOT_STYLE, { crop: { frac: style } })
        : normalizeMugshotStyle(style);
    const { bg, texture, mask } = await loadTemplates();
    const W = st.size.w, H = st.size.h;
    const box = detectBBox(spriteImg);

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";

    // Background.
    const b = st.background;
    if (b.type === "template") ctx.drawImage(bg, 0, 0, W, H);
    else if (b.type === "color") { ctx.fillStyle = b.color; ctx.fillRect(0, 0, W, H); }
    else if (b.type === "gradient") {
        const a = (b.angle - 90) * Math.PI / 180;
        const r = Math.hypot(W, H) / 2;
        const g = ctx.createLinearGradient(W / 2 - Math.cos(a) * r, H / 2 - Math.sin(a) * r, W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r);
        g.addColorStop(0, b.color); g.addColorStop(1, b.color2);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
    } else if (b.type === "image") {
        const img = await cachedImage(b.image);
        if (img) drawFitted(ctx, img, W, H, b.fit);
    }

    // The sprite, cropped head→waist (optionally mirrored).
    const cr = cropRect(box, W, H, st.crop);
    ctx.save();
    if (st.crop.mirror) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.drawImage(spriteImg, cr.x, cr.y, cr.w, cr.h, 0, 0, W, H);
    ctx.restore();

    // Texture (the card template's grain), scaled to the output.
    if (st.shape.texture && st.shape.textureOpacity > 0) {
        ctx.globalAlpha = st.shape.textureOpacity;
        ctx.drawImage(texture, TEX_OFF_X * (W / FRAME_W), TEX_OFF_Y * (H / FRAME_H), W, H);
        ctx.globalAlpha = 1;
    }

    // Clip to the frame.
    let outline = null;
    if (st.shape.type === "card") {
        ctx.globalCompositeOperation = "destination-in";
        ctx.drawImage(mask, 0, 0, W, H);
        ctx.globalCompositeOperation = "source-over";
        const o = cardOutline(mask);
        outline = outlineFromSpans(o.spans, o.w, o.h, W, H);
    } else {
        const d = shapePath(st.shape, W, H);
        if (d) {
            ctx.globalCompositeOperation = "destination-in";
            ctx.fill(new Path2D(d));
            ctx.globalCompositeOperation = "source-over";
            outline = shapePath(st.shape, W, H, st.shape.borderWidth / 2);
        }
    }
    if (outline && st.shape.borderWidth > 0) {
        ctx.save();
        ctx.lineWidth = st.shape.borderWidth;
        ctx.strokeStyle = st.shape.borderColor;
        ctx.lineJoin = "round";
        const path = new Path2D(outline);
        // Keep the border inside the frame (it can't spill onto transparency).
        if (st.shape.type === "card") ctx.clip(path);
        ctx.stroke(path);
        ctx.restore();
    }

    // Overlay on top (a frame, a name plate, a logo…).
    if (st.overlay.image) {
        const img = await cachedImage(st.overlay.image);
        if (img) { ctx.globalAlpha = st.overlay.opacity; ctx.drawImage(img, 0, 0, W, H); ctx.globalAlpha = 1; }
    }
    return canvas;
}

export { renderMugshotCanvas };

function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("toBlob returned null")), "image/png");
    });
}

// Upload a generated mugshot as <folder>/mugshot.png (same shape as
// spriteManager.uploadSprite — label/spriteName "mugshot", field "avatar").
async function uploadMugshot(folder, blob) {
    const fd = new FormData();
    fd.append("name", folder);
    fd.append("label", "mugshot");
    fd.append("avatar", new File([blob], "mugshot.png", { type: "image/png" }));
    fd.append("spriteName", "mugshot");
    const resp = await fetch("/api/sprites/upload", {
        method: "POST",
        headers: getRequestHeaders({ omitContentType: true }),
        body: fd,
        cache: "no-cache",
    });
    return resp.ok;
}

// ── modal ────────────────────────────────────────────────────────────────────
function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        #${OVERLAY_ID} .mugshot-controls { display:flex; flex-wrap:wrap; gap:18px; align-items:center; margin-bottom:14px; }
        #${OVERLAY_ID} .mugshot-scope { display:inline-flex; border:1px solid rgba(255,255,255,0.2); border-radius:6px; overflow:hidden; }
        #${OVERLAY_ID} .mugshot-scope button { background:transparent; color:inherit; border:0; padding:6px 12px; cursor:pointer; font:inherit; letter-spacing:1px; }
        #${OVERLAY_ID} .mugshot-scope button.active { background:rgba(120,180,255,0.35); }
        #${OVERLAY_ID} .mugshot-frame-ctl { display:inline-flex; align-items:center; gap:8px; font-size:12px; letter-spacing:1px; }
        #${OVERLAY_ID} .mugshot-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(120px, 1fr)); gap:14px; }
        #${OVERLAY_ID} .mugshot-cell { position:relative; border:1px solid rgba(255,255,255,0.14); border-radius:8px; padding:8px; cursor:pointer; user-select:none; }
        #${OVERLAY_ID} .mugshot-cell.disabled { opacity:0.4; cursor:not-allowed; }
        #${OVERLAY_ID} .mugshot-cell.checked { border-color:rgba(120,180,255,0.8); box-shadow:0 0 0 1px rgba(120,180,255,0.6) inset; }
        #${OVERLAY_ID} .mugshot-cell.adjusting { border-color:#ff5c8a; box-shadow:0 0 0 2px rgba(255,92,138,0.5) inset; }
        #${OVERLAY_ID} .mugshot-thumb { width:100%; aspect-ratio:var(--mug-ar, 280/404); background:repeating-conic-gradient(rgba(255,255,255,0.06) 0 25%, transparent 0 50%) 0 0/12px 12px, rgba(0,0,0,0.25); border-radius:4px; display:block; }
        #${OVERLAY_ID} .mugshot-thumb canvas { width:100%; height:100%; object-fit:contain; display:block; }
        #${OVERLAY_ID} .mugshot-name { margin-top:6px; font-size:12px; text-align:center; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        #${OVERLAY_ID} .mugshot-badge { position:absolute; top:6px; right:6px; font-size:9px; letter-spacing:1px; padding:2px 5px; border-radius:4px; background:rgba(255,170,40,0.85); color:#1a1200; font-weight:700; }
        #${OVERLAY_ID} .mugshot-badge.adj { top:26px; right:6px; background:rgba(255,92,138,0.9); color:#fff; }
        #${OVERLAY_ID} .mugshot-tick { position:absolute; top:6px; left:6px; width:16px; height:16px; }
        #${OVERLAY_ID} .mugshot-adjust { display:block; margin:4px auto 0; font-size:10px; letter-spacing:1px; padding:2px 8px; border-radius:4px; border:1px solid rgba(255,255,255,0.25); background:transparent; color:inherit; cursor:pointer; }
        #${OVERLAY_ID} .mugshot-status { font-size:11px; text-align:center; min-height:14px; margin-top:4px; opacity:0.8; }
        #${OVERLAY_ID} .mugshot-footer { display:flex; align-items:center; gap:14px; margin-top:16px; }
        #${OVERLAY_ID} .mugshot-footer .mugshot-progress { font-size:12px; opacity:0.85; }
        #${OVERLAY_ID} details.mugshot-style { border:1px solid rgba(255,255,255,0.16); border-radius:8px; padding:8px 12px; margin-bottom:14px; }
        #${OVERLAY_ID} details.mugshot-style > summary { cursor:pointer; letter-spacing:2px; font-size:12px; font-weight:700; }
        #${OVERLAY_ID} .mugshot-style-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:10px 18px; margin-top:10px; }
        #${OVERLAY_ID} .mugshot-style fieldset { border:0; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; }
        #${OVERLAY_ID} .mugshot-style legend { font-size:11px; letter-spacing:2px; opacity:0.7; margin-bottom:4px; }
        #${OVERLAY_ID} .mug-row { display:flex; align-items:center; gap:8px; font-size:12px; }
        #${OVERLAY_ID} .mug-row > span:first-child { min-width:74px; opacity:0.85; }
        #${OVERLAY_ID} .mug-row input[type=range] { flex:1; min-width:0; }
        #${OVERLAY_ID} .mug-row select, #${OVERLAY_ID} .mug-row input[type=number], #${OVERLAY_ID} .mug-row input[type=text] { flex:1; min-width:0; background:rgba(0,0,0,0.3); color:inherit; border:1px solid rgba(255,255,255,0.2); border-radius:4px; padding:3px 5px; font:inherit; }
        #${OVERLAY_ID} .mug-row input[type=color] { width:34px; height:24px; padding:0; border:0; background:none; }
        #${OVERLAY_ID} .mug-row button { font:inherit; font-size:11px; padding:3px 8px; border-radius:4px; border:1px solid rgba(255,255,255,0.25); background:rgba(255,255,255,0.06); color:inherit; cursor:pointer; }
        #${OVERLAY_ID} .mug-hide { display:none !important; }
        #${OVERLAY_ID} .mugshot-adjust-pop { border:1px solid #ff5c8a; border-radius:8px; padding:10px 12px; margin-bottom:14px; background:rgba(255,92,138,0.08); }
        #${OVERLAY_ID} .mugshot-adjust-pop .mug-pop-head { display:flex; justify-content:space-between; align-items:center; font-size:12px; letter-spacing:1px; margin-bottom:6px; }
        #${OVERLAY_ID} .mugshot-adjust-pop .mug-pop-body { display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:6px 18px; }
    `;
    document.head.appendChild(style);
}

// Crop sliders, shared by the global style and the per-character popover.
const CROP_FIELDS = [
    ["frac", "Framing", 0.3, 1.0, 0.01, "How much of the figure shows, from the head down"],
    ["zoom", "Zoom", 0.5, 2.5, 0.01, ""],
    ["offsetX", "Left / right", -0.5, 0.5, 0.005, ""],
    ["offsetY", "Up / down", -0.5, 0.5, 0.005, ""],
    ["padTop", "Head room", -0.3, 0.3, 0.005, "Space above the head"],
];
function cropControlsHtml(prefix) {
    return CROP_FIELDS.map(([k, label, min, max, step, title]) =>
        `<label class="mug-row" title="${escapeAttr(title)}"><span>${label}</span><input type="range" data-${prefix}="${k}" min="${min}" max="${max}" step="${step}"></label>`).join("")
        + `<label class="mug-row"><span>Mirror</span><input type="checkbox" data-${prefix}="mirror"></label>`
        + `<label class="mug-row" title="Sprite label to use (falls back to neutral)"><span>Expression</span><input type="text" data-${prefix}="expression" list="dangan_expression_labels" placeholder="neutral"></label>`;
}

function ensureOverlay() {
    let overlay = document.getElementById(OVERLAY_ID);
    if (overlay) return overlay;
    ensureStyle();

    const sizeOpts = Object.entries(SIZE_PRESETS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
    overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.className = "monopad-vfx-overlay monopad-mugshot-overlay";
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML = `
        <div class="monopad-vfx-window" role="dialog" aria-modal="true" aria-labelledby="monopad-mugshot-title">
            <div class="monopad-vfx-header">
                <div>
                    <div class="monopad-vfx-title" id="monopad-mugshot-title">MUGSHOT GENERATOR</div>
                    <div class="monopad-vfx-subtitle">BUILD mugshot.png FROM SPRITES</div>
                </div>
                <div class="monopad-vfx-header-controls">
                    <button id="monopad-mugshot-close" class="monopad-vfx-close" type="button" aria-label="Close mugshot generator">✕</button>
                </div>
            </div>
            <div class="monopad-vfx-body">
                <div class="monopad-vfx-note">Generates <code>mugshot.png</code> for each selected character. The default is the angled V3 trial card; open <strong>STYLE</strong> to change the background, frame, size and overlay, and <strong>ADJUST</strong> on a character to fix their crop or use another expression. Characters that already have a mugshot are tagged <strong>EXISTS</strong> and start unchecked — tick them to overwrite.</div>
                <div class="mugshot-controls">
                    <div class="mugshot-scope" role="group" aria-label="Scope">
                        <button type="button" data-scope="current" class="active">CURRENT CHAT</button>
                        <button type="button" data-scope="pick">PICK FROM LIST</button>
                        <button type="button" data-scope="all">ALL WITH SPRITES</button>
                    </div>
                </div>
                <details class="mugshot-style">
                    <summary>STYLE</summary>
                    <div class="mugshot-style-grid">
                        <fieldset><legend>BACKGROUND</legend>
                            <label class="mug-row"><span>Type</span><select data-st="background.type">
                                <option value="template">V3 speckle (template)</option><option value="none">None (transparent)</option>
                                <option value="color">Solid colour</option><option value="gradient">Gradient</option><option value="image">Image</option></select></label>
                            <label class="mug-row" data-show="bg:color,gradient"><span>Colour</span><input type="color" data-st="background.color"><input type="color" data-st="background.color2" data-show="bg:gradient"></label>
                            <label class="mug-row" data-show="bg:gradient"><span>Angle</span><input type="range" min="0" max="360" step="1" data-st="background.angle"></label>
                            <div class="mug-row" data-show="bg:image"><span>Image</span><button type="button" data-upload="background.image">Choose…</button><button type="button" data-clear="background.image">Clear</button></div>
                            <label class="mug-row" data-show="bg:image"><span>Fit</span><select data-st="background.fit"><option value="cover">Fill</option><option value="contain">Fit inside</option></select></label>
                        </fieldset>
                        <fieldset><legend>FRAME</legend>
                            <label class="mug-row"><span>Shape</span><select data-st="shape.type">
                                <option value="card">V3 angled card</option><option value="rect">Rectangle</option><option value="rounded">Rounded</option>
                                <option value="circle">Circle</option><option value="none">None</option></select></label>
                            <label class="mug-row" data-show="shape:rounded"><span>Corners</span><input type="range" min="0" max="0.5" step="0.01" data-st="shape.radius"></label>
                            <label class="mug-row" data-show="shape:card,rect,rounded,circle"><span>Border</span><input type="color" data-st="shape.borderColor"><input type="range" min="0" max="24" step="1" data-st="shape.borderWidth"></label>
                            <label class="mug-row"><span>Grain</span><input type="checkbox" data-st="shape.texture"><input type="range" min="0" max="1" step="0.05" data-st="shape.textureOpacity"></label>
                        </fieldset>
                        <fieldset><legend>SIZE &amp; OVERLAY</legend>
                            <label class="mug-row"><span>Size</span><select data-st="size.preset">${sizeOpts}</select></label>
                            <label class="mug-row" data-show="size:custom"><span>W × H</span><input type="number" min="32" max="2048" data-st="size.w"><input type="number" min="32" max="2048" data-st="size.h"></label>
                            <div class="mug-row"><span>Overlay</span><button type="button" data-upload="overlay.image">Choose PNG…</button><button type="button" data-clear="overlay.image">Clear</button></div>
                            <label class="mug-row"><span>Opacity</span><input type="range" min="0" max="1" step="0.05" data-st="overlay.opacity"></label>
                            <div class="mug-row"><span></span><button type="button" data-act="reset-style">Reset to V3 card</button></div>
                        </fieldset>
                        <fieldset><legend>CROP (EVERYONE)</legend>${cropControlsHtml("crop")}</fieldset>
                    </div>
                    <input type="file" accept="image/*" class="mug-file" hidden>
                </details>
                <div class="mugshot-adjust-pop mug-hide">
                    <div class="mug-pop-head"><span class="mug-pop-title">ADJUST</span><span><button type="button" class="mug-row-btn" data-act="adj-reset">Reset to everyone's crop</button> <button type="button" class="mug-row-btn" data-act="adj-close">Done</button></span></div>
                    <div class="mug-pop-body">${cropControlsHtml("adj")}</div>
                </div>
                <div id="monopad-mugshot-grid" class="mugshot-grid"></div>
                <div class="mugshot-footer">
                    <button id="monopad-mugshot-generate" class="settings-small-button" type="button">GENERATE SELECTED</button>
                    <span id="monopad-mugshot-progress" class="mugshot-progress"></span>
                </div>
            </div>
        </div>`;
    document.body.appendChild(overlay);
    return overlay;
}

const getPath = (obj, path) => path.split(".").reduce((o, k) => o?.[k], obj);
function setPath(obj, path, v) {
    const ks = path.split(".");
    let o = obj;
    for (const k of ks.slice(0, -1)) o = (o[k] ||= {});
    o[ks[ks.length - 1]] = v;
}

// Put the current style into the panel's controls (and show/hide rows).
function syncStylePanel() {
    const overlay = document.getElementById(OVERLAY_ID);
    if (!overlay) return;
    const st = state.style;
    overlay.querySelectorAll("[data-st]").forEach((el) => {
        const v = getPath(st, el.dataset.st);
        if (el.type === "checkbox") el.checked = !!v; else el.value = v ?? "";
    });
    overlay.querySelectorAll("[data-crop]").forEach((el) => {
        const v = st.crop[el.dataset.crop];
        if (el.type === "checkbox") el.checked = !!v; else el.value = v ?? "";
    });
    const showFor = { bg: st.background.type, shape: st.shape.type, size: st.size.preset };
    overlay.querySelectorAll("[data-show]").forEach((el) => {
        const [k, list] = el.dataset.show.split(":");
        el.classList.toggle("mug-hide", !list.split(",").includes(showFor[k]));
    });
    overlay.querySelector(".mugshot-grid")?.style.setProperty("--mug-ar", `${st.size.w}/${st.size.h}`);
}

function syncAdjustPanel() {
    const overlay = document.getElementById(OVERLAY_ID);
    const pop = overlay?.querySelector(".mugshot-adjust-pop");
    if (!pop) return;
    const it = state.items[state.adjusting];
    pop.classList.toggle("mug-hide", !it);
    overlay.querySelectorAll(".mugshot-cell").forEach((c) => c.classList.toggle("adjusting", Number(c.dataset.idx) === state.adjusting));
    if (!it) return;
    pop.querySelector(".mug-pop-title").textContent = `ADJUST — ${it.name}`;
    const crop = itemStyle(it).crop;
    pop.querySelectorAll("[data-adj]").forEach((el) => {
        const v = crop[el.dataset.adj];
        if (el.type === "checkbox") el.checked = !!v; else el.value = v ?? "";
    });
}

function saveStyleSoon() {
    clearTimeout(saveStyleSoon.t);
    saveStyleSoon.t = setTimeout(() => {
        persist.style?.(JSON.parse(JSON.stringify(state.style)));
        persist.overrides?.(JSON.parse(JSON.stringify(state.overrides)));
    }, 300);
}

// Read an uploaded image as a data URL, scaled down to at most `max` px on
// its long side (they're stored in the settings).
// Store an uploaded style image as a user file (SillyTavern /api/files/upload)
// and keep only its path in the settings: a data URL there was re-serialised
// on every settings save. Falls back to the data URL if the upload fails.
async function storeStyleImage(dataUrl, kind = "image") {
    const m = /^data:image\/[a-z+.-]+;base64,(.+)$/i.exec(String(dataUrl || ""));
    if (!m) return dataUrl;
    try {
        const name = `dangan_mugshot_${kind}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.png`;
        const resp = await fetch("/api/files/upload", {
            method: "POST",
            headers: getRequestHeaders(),
            body: JSON.stringify({ name, data: m[1] }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const out = await resp.json();
        const path = String(out?.path || "");
        if (!path) throw new Error("no path");
        return path.startsWith("/") || /^https?:/i.test(path) ? path : `/${path}`;
    } catch (err) {
        console.warn("[Dangan][Mugshot] couldn't store the image as a file; keeping it in the settings:", err);
        return dataUrl;
    }
}

// Images stored inline by an older version: move them out to files.
async function migrateInlineImages() {
    let moved = false;
    for (const [path, kind] of [["background.image", "bg"], ["overlay.image", "overlay"]]) {
        const v = getPath(state.style, path);
        if (typeof v === "string" && v.startsWith("data:")) {
            const stored = await storeStyleImage(v, kind);
            if (stored !== v) { setPath(state.style, path, stored); moved = true; }
        }
    }
    if (moved) saveStyleSoon();
}

function readImageFile(file, max = 1024) {
    return new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onerror = () => reject(fr.error);
        fr.onload = async () => {
            try {
                const img = await loadImage(String(fr.result));
                const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
                const c = document.createElement("canvas");
                c.width = Math.max(1, Math.round(img.naturalWidth * k));
                c.height = Math.max(1, Math.round(img.naturalHeight * k));
                c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL("image/png"));
            } catch (err) { reject(err); }
        };
        fr.readAsDataURL(file);
    });
}

function setProgress(msg) {
    const el = document.getElementById("monopad-mugshot-progress");
    if (el) el.textContent = msg || "";
}

// Build state.items for the active scope, then render the grid + previews.
async function rebuildItems() {
    const all = getTargetList();
    let list = all;
    if (state.scope === "current") {
        const names = getCurrentChatNames();
        // The player is always a participant of the current chat, so keep them
        // regardless of the chat-member name match used for NPCs.
        list = all.filter(c => c.isPlayer || names.has(c.name));
    }
    // 'pick' and 'all' both show every character; 'pick' just relies on manual
    // ticking (nothing is auto-checked), 'all' auto-checks the missing ones.

    // Probe existence in parallel; default-check missing mugshots only.
    state.items = await Promise.all(list.map(async (c) => {
        const exists = await mugshotExists(c.folder);
        return {
            name: c.name,
            folder: c.folder,
            isPlayer: !!c.isPlayer,
            exists,
            imgs: {},                // sprite per expression label, resolved lazily
            checked: state.scope === "pick" ? false : !exists,
            status: "",
        };
    }));
    state.adjusting = null;
    renderGrid();
    syncAdjustPanel();
    renderPreviews();
}

function renderGrid() {
    const grid = document.getElementById("monopad-mugshot-grid");
    if (!grid) return;
    if (!state.items.length) {
        grid.innerHTML = `<div class="monopad-sprite-placeholder">No characters found for this scope.</div>`;
        return;
    }
    grid.innerHTML = state.items.map((it, i) => `
        <div class="mugshot-cell${it.checked ? " checked" : ""}" data-idx="${i}">
            <input class="mugshot-tick" type="checkbox" data-idx="${i}" ${it.checked ? "checked" : ""} />
            ${it.exists ? `<span class="mugshot-badge">EXISTS</span>` : ""}
            ${state.overrides[it.folder] ? `<span class="mugshot-badge adj">ADJUSTED</span>` : ""}
            <div class="mugshot-thumb" data-thumb="${i}"></div>
            <div class="mugshot-name" title="${escapeAttr(it.name)}">${escapeText(it.name)}</div>
            <button type="button" class="mugshot-adjust" data-adjust="${i}">ADJUST</button>
            <div class="mugshot-status" data-status="${i}"></div>
        </div>`).join("");
}

// Resolve one character's sprite and render its preview canvas.
async function renderOnePreview(i) {
    const it = state.items[i];
    const thumb = document.querySelector(`[data-thumb="${i}"]`);
    const statusEl = document.querySelector(`[data-status="${i}"]`);
    if (!it || !thumb) return;
    try {
        const img = await itemImage(it);
        if (!img) {
            setCellDisabled(i, "no neutral sprite");
            return;
        }
        if (it.disabled) setCellEnabled(i);
        const canvas = await renderMugshotCanvas(img, itemStyle(it));
        thumb.innerHTML = "";
        thumb.appendChild(canvas);
        if (statusEl) statusEl.textContent = it.status || "";
    } catch (err) {
        console.warn("[Dangan][Mugshot] preview failed for", it.name, err);
        setCellDisabled(i, "preview failed");
    }
}

// Render every preview in parallel so one slow/stuck sprite can't block the rest.
async function renderPreviews() {
    await Promise.all(state.items.map((_, i) => renderOnePreview(i)));
}

let rerenderTimer = 0;
function rerenderSoon(only = null) {
    clearTimeout(rerenderTimer);
    rerenderTimer = setTimeout(() => {
        if (only != null) renderOnePreview(only);
        else renderPreviews();
    }, 120);
}

function setCellDisabled(i, reason) {
    const it = state.items[i];
    if (it) { it.checked = false; it.disabled = true; }
    const cell = document.querySelector(`.mugshot-cell[data-idx="${i}"]`);
    const tick = document.querySelector(`.mugshot-tick[data-idx="${i}"]`);
    const statusEl = document.querySelector(`[data-status="${i}"]`);
    if (cell) cell.classList.add("disabled");
    if (tick) { tick.checked = false; tick.disabled = true; }
    if (statusEl) statusEl.textContent = reason;
}
function setCellEnabled(i) {
    const it = state.items[i];
    if (it) it.disabled = false;
    document.querySelector(`.mugshot-cell[data-idx="${i}"]`)?.classList.remove("disabled");
    const tick = document.querySelector(`.mugshot-tick[data-idx="${i}"]`);
    if (tick) tick.disabled = false;
}

async function generateSelected() {
    if (state.generating) return;
    const targets = state.items.filter(it => it.checked && !it.disabled);
    if (!targets.length) { toast("info", "No characters selected."); return; }

    state.generating = true;
    const genBtn = document.getElementById("monopad-mugshot-generate");
    if (genBtn) genBtn.disabled = true;

    let ok = 0, fail = 0;
    for (let n = 0; n < targets.length; n++) {
        const it = targets[n];
        setProgress(`Generating ${n + 1}/${targets.length}: ${it.name}…`);
        const statusEl = document.querySelector(`[data-status="${state.items.indexOf(it)}"]`);
        try {
            const img = await itemImage(it);
            if (!img) throw new Error("no sprite");
            const canvas = await renderMugshotCanvas(img, itemStyle(it));
            const blob = await canvasToBlob(canvas);
            const uploaded = await uploadMugshot(it.folder, blob);
            if (uploaded) {
                ok++; it.exists = true;
                if (statusEl) statusEl.textContent = "saved ✓";
            } else {
                fail++;
                if (statusEl) statusEl.textContent = "upload failed";
            }
        } catch (err) {
            fail++;
            console.warn("[Dangan][Mugshot] generate failed for", it.name, err);
            if (statusEl) statusEl.textContent = "error";
        }
    }

    setProgress(`Done — ${ok} saved${fail ? `, ${fail} failed` : ""}.`);
    toast(fail ? "warning" : "success", `Mugshots: ${ok} saved${fail ? `, ${fail} failed` : ""}.`);
    state.generating = false;
    if (genBtn) genBtn.disabled = false;
}

async function openModal() {
    const overlay = ensureOverlay();
    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
    setProgress("");
    syncStylePanel();
    const grid = document.getElementById("monopad-mugshot-grid");
    if (grid) grid.innerHTML = `<div class="monopad-sprite-placeholder">Loading characters…</div>`;
    await rebuildItems();
}

function closeModal() {
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay) {
        overlay.classList.remove("open");
        overlay.setAttribute("aria-hidden", "true");
    }
}

// ── event wiring ─────────────────────────────────────────────────────────────
// getStyle/saveStyle and getOverrides/saveOverrides persist the options
// (extension settings: mugshotStyle, mugshotOverrides).
export function initMugshotGenerator({
    getPlayerTarget: playerTargetResolver = null,
    getStyle = null, saveStyle = null, getOverrides = null, saveOverrides = null,
} = {}) {
    getPlayerTarget = typeof playerTargetResolver === "function" ? playerTargetResolver : null;
    persist = { style: saveStyle, overrides: saveOverrides };
    const loadSaved = () => {
        try { state.style = normalizeMugshotStyle(getStyle?.() || {}); } catch { state.style = normalizeMugshotStyle({}); }
        const ov = getOverrides?.();
        state.overrides = ov && typeof ov === "object" ? { ...ov } : {};
    };
    loadSaved();
    let pendingUpload = null;

    const onClick = (e) => {
        if (e.target.closest("#dangan_generate_mugshots")) { loadSaved(); openModal(); void migrateInlineImages(); return; }

        const overlay = document.getElementById(OVERLAY_ID);
        if (!overlay || !overlay.classList.contains("open")) return;

        if (e.target.closest("#monopad-mugshot-close")) { closeModal(); return; }
        if (e.target === overlay) { closeModal(); return; }

        const scopeBtn = e.target.closest(".mugshot-scope button");
        if (scopeBtn) {
            state.scope = scopeBtn.dataset.scope;
            overlay.querySelectorAll(".mugshot-scope button").forEach(b => b.classList.toggle("active", b === scopeBtn));
            rebuildItems();
            return;
        }

        if (e.target.closest("#monopad-mugshot-generate")) { generateSelected(); return; }

        const up = e.target.closest("[data-upload]");
        if (up) { pendingUpload = up.dataset.upload; overlay.querySelector(".mug-file").click(); return; }
        const clr = e.target.closest("[data-clear]");
        if (clr) {
            setPath(state.style, clr.dataset.clear, "");
            if (clr.dataset.clear === "background.image" && state.style.background.type === "image") state.style.background.type = "none";
            state.style = normalizeMugshotStyle(state.style);
            syncStylePanel(); saveStyleSoon(); rerenderSoon();
            return;
        }
        const act = e.target.closest("[data-act]")?.dataset.act;
        if (act === "reset-style") {
            state.style = normalizeMugshotStyle({});
            syncStylePanel(); saveStyleSoon(); rerenderSoon();
            return;
        }
        if (act === "adj-close") { state.adjusting = null; syncAdjustPanel(); return; }
        if (act === "adj-reset") {
            const it = state.items[state.adjusting];
            if (it) { delete state.overrides[it.folder]; saveStyleSoon(); syncAdjustPanel(); renderGrid(); syncAdjustPanel(); rerenderSoon(); }
            return;
        }
        const adj = e.target.closest("[data-adjust]");
        if (adj) {
            const i = Number(adj.dataset.adjust);
            state.adjusting = state.adjusting === i ? null : i;
            syncAdjustPanel();
            overlay.querySelector(".mugshot-adjust-pop")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
            return;
        }

        // Toggle a cell via its checkbox or by clicking the cell body.
        const tick = e.target.closest(".mugshot-tick");
        if (tick) {
            const i = Number(tick.dataset.idx);
            const it = state.items[i];
            if (it && !it.disabled) {
                it.checked = tick.checked;
                document.querySelector(`.mugshot-cell[data-idx="${i}"]`)?.classList.toggle("checked", it.checked);
            }
            return;
        }
        const cell = e.target.closest(".mugshot-cell");
        if (cell && !cell.classList.contains("disabled")) {
            const i = Number(cell.dataset.idx);
            const it = state.items[i];
            if (it) {
                it.checked = !it.checked;
                cell.classList.toggle("checked", it.checked);
                const cb = cell.querySelector(".mugshot-tick");
                if (cb) cb.checked = it.checked;
            }
        }
    };

    const readControl = (el) => (el.type === "checkbox" ? el.checked : el.type === "range" || el.type === "number" ? Number(el.value) : el.value);
    const onInput = (e) => {
        const overlay = document.getElementById(OVERLAY_ID);
        if (!overlay || !overlay.contains(e.target)) return;
        const el = e.target;
        if (el.dataset.st) {
            setPath(state.style, el.dataset.st, readControl(el));
            state.style = normalizeMugshotStyle(state.style);
            if (e.type === "change") syncStylePanel();
            saveStyleSoon(); rerenderSoon();
        } else if (el.dataset.crop) {
            state.style.crop = normalizeCrop({ ...state.style.crop, [el.dataset.crop]: readControl(el) });
            saveStyleSoon(); rerenderSoon();
        } else if (el.dataset.adj) {
            const it = state.items[state.adjusting];
            if (!it) return;
            const cur = itemStyle(it).crop;
            state.overrides[it.folder] = { crop: normalizeCrop({ ...cur, [el.dataset.adj]: readControl(el) }, state.style.crop) };
            saveStyleSoon(); rerenderSoon(state.adjusting);
            if (e.type === "change" && !overlay.querySelector(`.mugshot-cell[data-idx="${state.adjusting}"] .adj`)) { renderGrid(); syncAdjustPanel(); renderPreviews(); }
        }
    };
    const onChange = async (e) => {
        const overlay = document.getElementById(OVERLAY_ID);
        if (!overlay || !overlay.contains(e.target)) return;
        if (e.target.classList.contains("mug-file")) {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file || !pendingUpload) return;
            try {
                const dataUrl = await readImageFile(file, pendingUpload === "overlay.image" ? 2048 : 1024);
                const url = await storeStyleImage(dataUrl, pendingUpload === "overlay.image" ? "overlay" : "bg");
                setPath(state.style, pendingUpload, url);
                if (pendingUpload === "background.image") state.style.background.type = "image";
                state.style = normalizeMugshotStyle(state.style);
                syncStylePanel(); saveStyleSoon(); rerenderSoon();
            } catch (err) { toast("error", `Couldn't read that image: ${err?.message || err}`); }
            pendingUpload = null;
            return;
        }
        onInput(e);
    };

    document.addEventListener("click", onClick);
    document.addEventListener("input", onInput);
    document.addEventListener("change", onChange);

    return function cleanup() {
        document.removeEventListener("click", onClick);
        document.removeEventListener("input", onInput);
        document.removeEventListener("change", onChange);
    };
}
