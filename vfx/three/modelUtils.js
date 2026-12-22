// vfx/three/modelUtils.js
//
// Model and texture helpers shared by the 3D courtroom and the 3D overworld
// rooms: URL resolution (with pluggable schemes such as `idb:` for models the
// user imported into the browser), a cached glTF/GLB loader, the unlit
// material conversion game rips need, and a cached sprite-texture loader.

import { loadThree } from '../threeLoader.js';
import { lightmapLoaderPlugin } from './lightmapGltf.js';

// Extra URL schemes, e.g. 'idb' -> async (rest) => blobUrl.
const schemeResolvers = new Map();

export function registerModelScheme(scheme, resolver) {
    schemeResolvers.set(String(scheme).toLowerCase(), resolver);
}

// Plain resolution: absolute URLs pass through, anything else is a path
// inside the extension folder. Synchronous; custom schemes are left alone.
export function resolveModelUrl(url, extensionFolderPath) {
    const u = String(url || '').trim();
    if (!u) return '';
    if (/^(https?:|blob:|data:|\/)/i.test(u)) return u;
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(u)?.[1]?.toLowerCase();
    if (scheme && schemeResolvers.has(scheme)) return u;
    const base = String(extensionFolderPath || '').replace(/\/+$/, '');
    return base ? `${base}/${u.replace(/^\.?\/+/, '')}` : u;
}

// Like resolveModelUrl, but also turns custom schemes into fetchable URLs.
export async function resolveModelUrlAsync(url, extensionFolderPath) {
    const u = resolveModelUrl(url, extensionFolderPath);
    const m = /^([a-z][a-z0-9+.-]*):(.*)$/i.exec(u);
    const resolver = m && schemeResolvers.get(m[1].toLowerCase());
    return resolver ? resolver(m[2]) : u;
}

// Game-rip rooms have their lighting baked into the textures; lit PBR
// materials come out dark or shiny, so render everything unlit.
export function makeUnlit(THREE, root) {
    root.traverse((obj) => {
        if (!obj.isMesh) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const next = mats.map((m) => {
            if (!m) return m;
            const basic = new THREE.MeshBasicMaterial({
                name: m.name || '',
                map: m.map || null,
                color: m.color ? m.color.clone() : 0xffffff,
                vertexColors: !!m.vertexColors,
                transparent: !!m.transparent,
                opacity: m.opacity ?? 1,
                alphaTest: m.alphaTest || 0,
                side: m.side ?? THREE.FrontSide,
                lightMap: m.lightMap || null,
                lightMapIntensity: m.lightMapIntensity ?? 1,
                // Blended pieces (decals, light pools, shadows) don't hide
                // what's behind them, and sit just in front of the surface
                // they lie on instead of flickering against it.
                depthWrite: m.transparent ? false : (m.depthWrite ?? true),
                polygonOffset: !!m.transparent,
                polygonOffsetFactor: m.transparent ? -1 : 0,
                polygonOffsetUnits: m.transparent ? -4 : 0,
            });
            // Additive pieces (neon, glows) from rooms read from the game.
            if (m.userData?.blend === 'add') {
                basic.blending = THREE.AdditiveBlending;
                basic.transparent = true;
                basic.depthWrite = false;
                basic.polygonOffset = false;
                basic.userData.blend = 'add';
            }
            m.dispose?.();
            return basic;
        });
        obj.material = Array.isArray(obj.material) ? next : next[0];
    });
    return root;
}

// Parsed models, cached by URL + options so rebuilding a scene doesn't
// re-download or re-parse them.
const modelCache = new Map();

// Load a glTF/GLB and return a Group holding it, with unlit materials.
//   normalize: { radius }  centre on the origin, floor at y=0, and scale so
//                          the horizontal radius is `radius` (the courtroom).
//   normalize: false       keep the model's own units and placement (rooms,
//                          so a floor's hallway and its rooms share a scale).
// holder.userData.box is the model's bounding box in holder space and
// holder.userData.roomHeight its height.
export function loadModel(url, { normalize = false } = {}) {
    const key = `${url}|${normalize ? normalize.radius : 'raw'}`;
    if (modelCache.has(key)) return modelCache.get(key);
    const promise = (async () => {
        const { THREE, GLTFLoader } = await loadThree();
        const gltf = await new GLTFLoader().register(lightmapLoaderPlugin).loadAsync(url);
        const root = gltf.scene || gltf.scenes?.[0];
        if (!root) throw new Error('model has no scene');

        const box = new THREE.Box3().setFromObject(root);
        if (box.isEmpty()) throw new Error('model is empty');
        const size = box.getSize(new THREE.Vector3());
        const holder = new THREE.Group();
        holder.add(root);
        if (normalize) {
            const centre = box.getCenter(new THREE.Vector3());
            const radius = Math.max(size.x, size.z) / 2 || 1;
            const k = normalize.radius / radius;
            root.position.set(-centre.x, -box.min.y, -centre.z);
            holder.scale.setScalar(k);
            holder.userData.roomHeight = size.y * k;
        } else {
            holder.userData.roomHeight = size.y;
        }
        holder.updateMatrixWorld(true);
        holder.userData.box = new THREE.Box3().setFromObject(holder);
        makeUnlit(THREE, root);
        return holder;
    })();
    modelCache.set(key, promise);
    promise.catch(() => modelCache.delete(key));
    return promise;
}

// Forget cached models whose URL starts with `prefix` (or all of them), e.g.
// after the user deletes or re-imports a model.
export function evictModels(prefix = '') {
    for (const key of [...modelCache.keys()]) {
        if (!prefix || key.startsWith(prefix)) modelCache.delete(key);
    }
}

// Sprite textures, shared across scenes and keyed by URL.
const textureCache = new Map();
let texLoader = null;

export function loadTexture(THREE, renderer, src) {
    if (textureCache.has(src)) return textureCache.get(src);
    texLoader ||= new THREE.TextureLoader();
    const p = new Promise((resolve, reject) => {
        texLoader.load(src, (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
            resolve(tex);
        }, undefined, reject);
    });
    textureCache.set(src, p);
    p.catch(() => textureCache.delete(src));
    return p;
}

export function textureCacheSize() {
    return textureCache.size;
}

// A 1x1 plane with its origin at the bottom centre, for standing sprites.
export function makeSpritePlane(THREE) {
    return new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
}
