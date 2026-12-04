// overworld/room3d/assetOverrides.js
//
// Per-room changes to a model's pictures, set in the diorama's ASSETS tab:
// hide one (a door's nameplate with another cast's name on it) or swap in
// another image. A room model is merged by texture, so a "picture" is every
// piece of the model drawn with one material, named as the rip named it;
// its baked shadow (the same name + "_shadow") follows it.
//
// cfg.assets: { [materialName]: { hidden: true } | { image: dataUrl } }
//
// The same model can serve several rooms (every dorm room), and the cached
// model is shared with the diorama's clone, so nothing is changed in place:
// a changed piece gets its own copy of the material, and the original is
// found again from a module-level map (three copies userData as JSON when it
// clones, so it can't live there).

const SHADOW_SUFFIX = '_shadow';
const original = new WeakMap();      // our copy -> the material it was made from
const textures = new Map();          // image -> THREE.Texture

// The name a picture goes by (its shadow's name without "_shadow").
export function assetKey(material) {
    const n = String(material?.name || '');
    return n.endsWith(SHADOW_SUFFIX) ? n.slice(0, -SHADOW_SUFFIX.length) : n;
}

// The material a mesh was imported with, under any change of ours.
export function baseMaterial(material) {
    let m = material;
    while (m && original.has(m)) m = original.get(m);
    return m;
}

function textureFor(THREE, src, like, onLoad) {
    const key = `${src}|${like?.flipY ? 1 : 0}`;
    let t = textures.get(key);
    if (!t) {
        t = new THREE.TextureLoader().load(src, () => onLoad?.());
        t.colorSpace = THREE.SRGBColorSpace;
        // Models come through glTF, whose pictures aren't flipped.
        t.flipY = !!like?.flipY;
        textures.set(key, t);
    }
    if (like) {
        t.wrapS = like.wrapS;
        t.wrapT = like.wrapT;
    }
    return t;
}

// Puts `model` right for one room's `assets`: everything back as imported,
// then that room's changes on top. onLoad: a new picture finished loading
// (draw again).
export function applyAssetOverrides(THREE, model, assets, { onLoad } = {}) {
    if (!model) return;
    const list = assets && typeof assets === 'object' ? assets : {};
    model.traverse((o) => {
        if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
        const base = baseMaterial(o.material);
        // Our copies (a change, a highlight over it) go; the import's stays.
        for (let m = o.material; m && m !== base; m = original.get(m)) m.dispose();
        o.material = base;
        const ov = list[assetKey(base)];
        if (!ov || (!ov.hidden && !ov.image)) return;
        const m = base.clone();
        original.set(m, base);
        if (ov.hidden) m.visible = false;
        else m.map = textureFor(THREE, ov.image, base.map, onLoad);
        m.needsUpdate = true;
        o.material = m;
    });
}

// Tints every piece drawn with picture `key` (the diorama's pick), on top
// of the room's changes; the next applyAssetOverrides() clears it.
export function highlightAsset(model, key, color = 0x7fe9ff) {
    model?.traverse((o) => {
        if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
        if (assetKey(baseMaterial(o.material)) !== key) return;
        const m = o.material.clone();
        original.set(m, o.material);
        m.color.setHex(color);
        o.material = m;
    });
}

// The pictures of a model a room can change: one per name, with the image
// it's drawn with now (for a thumbnail) and how many pieces use it. Shadows
// go with their picture.
export function listAssets(model) {
    const out = new Map();
    model?.traverse((o) => {
        if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
        const base = baseMaterial(o.material);
        const key = assetKey(base);
        if (!key) return;
        if (!out.has(key)) out.set(key, { key, image: null, meshes: 0 });
        const a = out.get(key);
        a.meshes++;
        if (!a.image && !String(base.name).endsWith(SHADOW_SUFFIX)) a.image = base.map?.image || null;
    });
    return out;
}

// A picked image, shrunk to at most `max` pixels a side, as a PNG data URL
// (kept in the room's settings, so it stays small).
export function imageFileToDataUrl(file, max = 512) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            try {
                const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
                const c = document.createElement('canvas');
                c.width = Math.max(1, Math.round(img.naturalWidth * k));
                c.height = Math.max(1, Math.round(img.naturalHeight * k));
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL('image/png'));
            } catch (err) { reject(err); }
            finally { URL.revokeObjectURL(url); }
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file isn't an image this browser can read.")); };
        img.src = url;
    });
}
