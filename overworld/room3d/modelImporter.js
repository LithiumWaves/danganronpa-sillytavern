// overworld/room3d/modelImporter.js
//
// Turn a user's room file into a stored model:
//   .zip  -> .obj + .mtl + textures, parsed in the browser
//   .glb  -> loaded as-is
// then cleaned up (processRoomScene), analysed, re-exported as one binary
// .glb with textures embedded, and saved to IndexedDB through modelStore.
//
// Rip clean-up done here, once, rather than on every load:
//   - Z-up models are turned Y-up (baked into the geometry)
//   - baked lighting: the OBJ's vertex colours are kept (OBJLoader drops
//     them from MTL materials), objects exported with all-zero colours
//     ("no colour" from Blender) count as white
//   - every material becomes unlit; textures with transparent pixels become
//     alpha cut-outs; faces are double-sided (rips often have mixed winding)
//   - thousands of small objects are merged into one mesh per material and
//     part (floor / furniture / walls / ceiling), tagged userData.part so the scene can
//     play the game's "room assembles" entrance and raycasts stay cheap
//   - the drop-shadow cards behind signs (nameplates, chimes) become dark
//     see-through silhouettes, as the game draws them, instead of a second
//     copy of the sign (dropShadows.js)

import { imageAlphaKind } from './alphaKind.js';
import { loadThreeImport, loadThree } from '../../vfx/threeLoader.js';
import { openZip, baseName } from './zipReader.js';
import { detectUpAxis, estimateScale, estimateUnitsPerMeter, guessIsHallway, modelNameFromFile } from './modelMeta.js';
import { putModel, getModel, newModelId, deleteWalkGrids } from './modelStore.js';
import { findDropShadows } from './dropShadows.js';
import { lightmapExporterPlugin, lightmapLoaderPlugin } from '../../vfx/three/lightmapGltf.js';

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', bmp: 'image/bmp', gif: 'image/gif', webp: 'image/webp', tga: 'image/x-tga', dds: 'image/vnd-ms.dds' };
const extOf = (n) => (/\.([a-z0-9]+)$/i.exec(n)?.[1] || '').toLowerCase();

// Vertex-colour brightness. Compared side by side with Vita footage of the
// same hallway, the rips' colours read right as they are (1); 2x, the PS2
// convention, washes the game's deep shading out. Kept as a knob.
export const COLOR_GAIN = 1.0;
// Bump when processing changes, so the settings can offer to re-process.
export const PROCESS_VERSION = 7;

function collectTriangles(THREE, root) {
    root.updateMatrixWorld(true);
    const out = [];
    const v = new THREE.Vector3();
    root.traverse((o) => {
        if (!o.isMesh || !o.geometry?.attributes?.position) return;
        const pos = o.geometry.attributes.position;
        const idx = o.geometry.index;
        const n = idx ? idx.count : pos.count;
        for (let i = 0; i < n; i++) {
            v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(o.matrixWorld);
            out.push(v.x, v.y, v.z);
        }
    });
    return new Float32Array(out);
}

async function waitForManager(manager, started) {
    if (!started()) return;
    await new Promise((resolve) => {
        const prev = manager.onLoad;
        manager.onLoad = () => { prev?.(); resolve(); };
    });
}

async function sceneFromZip(file, onStage) {
    const { THREE, OBJLoader, MTLLoader } = await loadThreeImport();
    onStage?.('reading zip');
    const zip = await openZip(file);
    const objNames = zip.find(n => extOf(n) === 'obj');
    if (!objNames.length) throw new Error('no .obj file in the zip');

    // Every image in the zip gets a blob URL; texture paths from the .mtl
    // are matched by file name, ignoring case and folders.
    const blobUrls = [];
    const imageUrls = new Map();
    for (const name of zip.find(n => MIME[extOf(n)])) {
        const bytes = await zip.read(name);
        const url = URL.createObjectURL(new Blob([bytes], { type: MIME[extOf(name)] }));
        blobUrls.push(url);
        imageUrls.set(baseName(name).toLowerCase(), url);
    }
    const missing = new Set();
    const manager = new THREE.LoadingManager();
    let didStart = false;
    manager.onStart = () => { didStart = true; };
    manager.setURLModifier((url) => {
        if (/^(blob|data):/i.test(url)) return url;
        const key = baseName(decodeURIComponent(url)).toLowerCase();
        const hit = imageUrls.get(key)
            // "wall.tga" referenced but "wall.png" shipped, a common rip quirk
            || imageUrls.get(key.replace(/\.[a-z0-9]+$/, '.png'));
        if (!hit) missing.add(baseName(url));
        return hit || url;
    });
    manager.onError = (url) => missing.add(baseName(url));

    const group = new THREE.Group();
    try {
        for (const objName of objNames) {
            onStage?.(`parsing ${baseName(objName)}`);
            const objText = await zip.readText(objName);
            const loader = new OBJLoader(manager);
            // Prefer the .mtl the .obj names (mtllib), else one with the same
            // base name, else the only .mtl in the zip.
            const mtllib = /^\s*mtllib\s+(.+?)\s*$/m.exec(objText)?.[1];
            const mtls = zip.find(n => extOf(n) === 'mtl');
            const stem = baseName(objName).replace(/\.obj$/i, '').toLowerCase();
            const mtlName = (mtllib && zip.resolve(mtllib))
                || mtls.find(n => baseName(n).replace(/\.mtl$/i, '').toLowerCase() === stem)
                || (mtls.length === 1 ? mtls[0] : null);
            if (mtlName) {
                const mtl = new MTLLoader(manager).parse(await zip.readText(mtlName), '');
                mtl.preload();
                loader.setMaterials(mtl);
            }
            group.add(loader.parse(objText));
        }
        onStage?.('loading textures');
        await waitForManager(manager, () => didStart);
    } catch (err) {
        blobUrls.forEach(u => URL.revokeObjectURL(u));
        throw err;
    }
    return { THREE, group, blobUrls, missing: [...missing] };
}

// ── Processing ────────────────────────────────────────────────────────────

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linearToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

// One object's colour attribute: all-zero or missing -> white; otherwise
// brightened by `gain` in display (sRGB) space, clamped.
export function fixVertexColors(colors, gain = COLOR_GAIN) {
    let any = false;
    for (let i = 0; i < colors.length; i++) {
        const c = colors[i];
        if (Number.isFinite(c) && c > 1e-6) { any = true; break; }
    }
    for (let i = 0; i < colors.length; i++) {
        const c = colors[i];
        if (!any || !Number.isFinite(c)) { colors[i] = 1; continue; }
        colors[i] = srgbToLinear(Math.min(1, linearToSrgb(c) * gain));
    }
    return any;
}

// Split one (possibly multi-material) mesh into world-space, non-indexed
// pieces with position/normal/uv/color, one per material.
function piecesOf(THREE, mesh, gain) {
    let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    const n = g.attributes.position.count;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    if (g.attributes.color) {
        // Added-on pieces (light shafts) fade to black on purpose: an
        // all-black one is meant to be invisible, not unlit.
        const added = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some(m => m?.userData?.blend === 'add');
        if (!added) fixVertexColors(g.attributes.color.array, gain);
        g.attributes.color.needsUpdate = true;
    } else {
        g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    }
    for (const k of Object.keys(g.attributes)) {
        if (!['position', 'normal', 'uv', 'uv1', 'color'].includes(k)) g.deleteAttribute(k);
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!Array.isArray(mesh.material) || !g.groups.length) return [{ geometry: g, material: mats[0] }];
    const out = [];
    for (const grp of g.groups) {
        const sub = new THREE.BufferGeometry();
        for (const [k, a] of Object.entries(g.attributes)) {
            sub.setAttribute(k, new THREE.Float32BufferAttribute(
                a.array.slice(grp.start * a.itemSize, (grp.start + grp.count) * a.itemSize), a.itemSize));
        }
        out.push({ geometry: sub, material: mats[grp.materialIndex] || mats[0] });
    }
    g.dispose();
    return out;
}

const SHADOW_SUFFIX = '_shadow';

// The rips name their baked shadows: "chairA01_shadow", "Plant_shadow",
// "TV_shadow1", or a short "_s" twin ("poster_s" beside "poster"). A chair
// is a flat picture there, and its shadow is the same picture laid on the
// floor: drawn as it is, it reads as a second chair lying down. Named ones
// are drawn as shadows outright (the geometry check below finds the sign
// cards that aren't named).
const objectName = (n) => String(n || '').replace(/\.\d+$/, '').trim().toLowerCase();
export function isShadowName(name, names = new Set()) {
    const b = objectName(name);
    if (!b) return false;
    if (/shadow|(^|_)kage(\d|$)|(^|_)sdw(\d|$)/.test(b)) return true;
    const m = b.match(/^(.+)_s\d*$/);
    return !!(m && names.has(m[1]));
}

// One shadow mask per bucket, worked out over all of them together. Buckets
// already drawn as shadows take part (they can be the lower twin) but are
// left as they are.
function shadowMasks(buckets, u) {
    let total = 0;
    for (const b of buckets) total += b.merged.attributes.position.array.length;
    const all = new Float32Array(total);
    let o = 0;
    const starts = [];
    for (const b of buckets) {
        const arr = b.merged.attributes.position.array;
        starts.push(o);
        all.set(arr, o);
        o += arr.length;
    }
    const groups = new Int32Array(total / 9);
    buckets.forEach((b, i) => groups.fill(i, starts[i] / 9, (starts[i] + b.merged.attributes.position.array.length) / 9));
    const mask = findDropShadows(all, u, groups);
    return buckets.map((b, i) => {
        if (b.material.name?.endsWith(SHADOW_SUFFIX)) return null;
        // Light added onto the scene (stacked light shafts) casts no shadow.
        if (b.material.userData?.blend === 'add') return null;
        const t0 = starts[i] / 9, n = b.merged.attributes.position.array.length / 9;
        return mask.subarray(t0, t0 + n);
    });
}
function shadowMaterial(THREE, name, map) {
    return new THREE.MeshBasicMaterial({
        name: name.endsWith(SHADOW_SUFFIX) ? name : `${name}${SHADOW_SUFFIX}`,
        map,
        color: 0x000000,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
}

// Lightmap and additive blending kept from the source material (rooms
// read from the game carry them; see gameRip/toThree.js).
function keepExtras(THREE, out, m) {
    if (m?.lightMap) {
        out.lightMap = m.lightMap;
        out.lightMapIntensity = m.lightMapIntensity ?? 1;
    }
    return out;
}

function unlitMaterial(THREE, m, alphaCache) {
    const map = m?.map || null;
    if (m?.userData?.blend === 'add') {
        if (map) map.colorSpace = THREE.SRGBColorSpace;
        const add = new THREE.MeshBasicMaterial({
            name: m.name || '',
            map,
            color: 0xffffff,
            vertexColors: true,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
        });
        add.userData.blend = 'add';
        return keepExtras(THREE, add, m);
    }
    // Already a drop shadow (a stored model being re-processed): keep it one.
    if (String(m?.name || '').endsWith(SHADOW_SUFFIX)) {
        if (map) map.colorSpace = THREE.SRGBColorSpace;
        return shadowMaterial(THREE, m.name, map);
    }
    let cut = !!m?.alphaMap || (m?.opacity ?? 1) < 1 || !!m?.transparent || (m?.alphaTest || 0) > 0;
    let kind = 'opaque';
    if (map?.image) {
        if (!alphaCache.has(map.image)) alphaCache.set(map.image, imageAlphaKind(map.image));
        kind = alphaCache.get(map.image);
        cut = cut || kind !== 'opaque';
    }
    if (map) {
        map.colorSpace = THREE.SRGBColorSpace;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
    }
    // Soft see-through textures (decals, grime, light pools, light shafts,
    // shadows) are blended over what's behind and pulled a hair towards the
    // camera, so one lying on a floor shows on it instead of fighting it.
    if (kind === 'blend') {
        return keepExtras(THREE, new THREE.MeshBasicMaterial({
            name: m?.name || '',
            map,
            color: 0xffffff,
            vertexColors: true,
            transparent: true,
            depthWrite: false,
            alphaTest: 0.01,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -4,
            side: THREE.DoubleSide,
        }), m);
    }
    return keepExtras(THREE, new THREE.MeshBasicMaterial({
        name: m?.name || '',
        map,
        // A textured material's diffuse colour multiplies the texture; rips
        // often leave Kd at 0.6 or so, which darkens everything.
        color: map ? 0xffffff : (m?.color ? m.color.clone() : 0xffffff),
        vertexColors: true,
        alphaTest: cut ? 0.5 : 0,
        transparent: false,
        side: THREE.DoubleSide,
    }), m);
}

// Clean up a parsed or loaded room in place of `root` and return a new Group
// of merged meshes plus measurements. `gain` is the vertex-colour gain
// (1 for a .glb that was already processed).
export async function processRoomScene(THREE, root, { gain = COLOR_GAIN } = {}) {
    const { mergeGeometries } = await import('../../vendor/three/BufferGeometryUtils.js');
    const upAxis = detectUpAxis(collectTriangles(THREE, root));
    if (upAxis === 'z') root.rotation.x -= Math.PI / 2;
    root.updateMatrixWorld(true);

    // Floor and scale first: parts are sorted by height in metres.
    const tris = collectTriangles(THREE, root);
    const scale = estimateScale(tris);
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const u = scale.unitsPerMeter || estimateUnitsPerMeter(size);
    const floorY = Number.isFinite(scale.floorY) ? scale.floorY : box.min.y;

    // Each original object goes to one part, by where it sits.
    // Ceilings: high up, mostly flat faces, bigger than a light fixture.
    // The scene draws this part and caps any gaps in black, as the game's
    // ceilings read; the tag lets the entrance animation drop it in last.
    const flatShare = (mesh) => {
        const pos = mesh.geometry.attributes.position;
        const idx = mesh.geometry.index;
        const n = idx ? idx.count : pos.count;
        const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
        const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nn = new THREE.Vector3();
        let flat = 0, total = 0;
        for (let i = 0; i + 2 < n; i += 3) {
            const g = (j) => (idx ? idx.getX(j) : j);
            a.fromBufferAttribute(pos, g(i)).applyMatrix4(mesh.matrixWorld);
            b.fromBufferAttribute(pos, g(i + 1)).applyMatrix4(mesh.matrixWorld);
            c.fromBufferAttribute(pos, g(i + 2)).applyMatrix4(mesh.matrixWorld);
            nn.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
            const area = nn.length() / 2;
            total += area;
            if (area && Math.abs(nn.y) / (area * 2) > 0.9) flat += area;
        }
        return { flat, total };
    };
    const partOf = (bb, mesh) => {
        const top = bb.max.y - floorY, bottom = bb.min.y - floorY, h = bb.max.y - bb.min.y;
        if (top <= 0.15 * u) return 'floor';
        if (bottom >= 2.0 * u) {
            const { flat, total } = flatShare(mesh);
            if (total > 1.5 * u * u && flat / total > 0.7) return 'ceiling';
        }
        if (bottom >= 2.0 * u || h >= 2.2 * u) return 'walls';
        return 'furniture';
    };

    const alphaCache = new Map();
    const matCache = new Map();          // source material -> unlit material
    const namedShadowMats = new Map();   // unlit material -> its shadow look
    let namedShadowTris = 0;
    // Mesh names (or their node's, as a .glb nests them), for the "_s" twins.
    const nameOf = (o) => o.name || o.parent?.name || '';
    const names = new Set();
    root.traverse((o) => { if (o.isMesh) names.add(objectName(nameOf(o))); });
    const buckets = new Map();           // `${matKey}|${part}` -> { material, part, geoms }
    const bb = new THREE.Box3();
    root.traverse((o) => {
        if (!o.isMesh || !o.geometry?.attributes?.position) return;
        bb.setFromObject(o);
        const part = partOf(bb, o);
        const shadowNamed = isShadowName(nameOf(o), names);
        for (const { geometry, material } of piecesOf(THREE, o, gain)) {
            if (!matCache.has(material)) matCache.set(material, unlitMaterial(THREE, material, alphaCache));
            let mat = matCache.get(material);
            if (shadowNamed && !String(mat.name || '').endsWith(SHADOW_SUFFIX)) {
                if (!namedShadowMats.has(mat)) namedShadowMats.set(mat, shadowMaterial(THREE, mat.name || 'mat', mat.map));
                mat = namedShadowMats.get(mat);
                namedShadowTris += Math.floor((geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3);
            }
            // Second coordinates only where a lightmap uses them, so every
            // piece in a bucket has the same attributes to merge.
            if (!mat.lightMap) geometry.deleteAttribute('uv1');
            else if (!geometry.attributes.uv1) geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
            const key = `${mat.uuid}|${part}`;
            if (!buckets.has(key)) buckets.set(key, { material: mat, part, geoms: [] });
            buckets.get(key).geoms.push(geometry);
        }
    });
    for (const m of new Set([...matCache.keys()])) {
        if (m && m !== matCache.get(m)) m.dispose?.();
    }

    const out = new THREE.Group();
    out.name = 'room';
    let meshes = 0;
    let shadows = namedShadowTris;
    const shadowMats = new Map();
    const addMesh = (geometry, material, part) => {
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = `${material.name || 'mat'}_${part}`;
        mesh.userData.part = part;
        out.add(mesh);
        meshes++;
    };
    const mergedBuckets = [];
    for (const { material, part, geoms } of buckets.values()) {
        const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
        if (!merged) continue;
        geoms.forEach(g => { if (g !== merged) g.dispose(); });
        mergedBuckets.push({ material, part, merged });
    }
    // Shadows are found across every texture at once: a plate's shadow card
    // can use another texture than the plate.
    const masks = shadowMasks(mergedBuckets, u);
    for (const [bi, { material, part, merged }] of mergedBuckets.entries()) {
        const mask = masks[bi];
        const nShadow = mask ? mask.reduce((a, b) => a + b, 0) : 0;
        if (!nShadow) { addMesh(merged, material, part); continue; }
        const [solid, shade] = splitByMask(THREE, merged, mask);
        merged.dispose();
        if (solid) addMesh(solid, material, part);
        if (!shadowMats.has(material)) shadowMats.set(material, shadowMaterial(THREE, material.name || 'mat', material.map));
        addMesh(shade, shadowMats.get(material), part);
        shadows += nShadow;
    }
    const outBox = new THREE.Box3().setFromObject(out);
    return {
        group: out,
        meta: {
            box: { min: outBox.min.toArray(), max: outBox.max.toArray() },
            size: outBox.getSize(new THREE.Vector3()).toArray(),
            floorY,
            ceilY: scale.ceilY,
            unitsPerMeter: u,
            upAxis,
            meshes,
            shadowTris: shadows,
            processVersion: PROCESS_VERSION,
        },
    };
}

// Two non-indexed geometries from one: triangles where mask is 0, and where
// it is 1 (either can be null when empty).
function splitByMask(THREE, geo, mask) {
    const out = [new THREE.BufferGeometry(), new THREE.BufferGeometry()];
    const counts = [0, 0];
    for (const m of mask) counts[m]++;
    for (const [k, attr] of Object.entries(geo.attributes)) {
        const size = attr.itemSize * 3;
        const arrays = counts.map(c => new Float32Array(c * size));
        const at = [0, 0];
        for (let t = 0; t < mask.length; t++) {
            const w = mask[t];
            arrays[w].set(attr.array.subarray(t * size, (t + 1) * size), at[w]);
            at[w] += size;
        }
        arrays.forEach((a, i) => out[i].setAttribute(k, new THREE.Float32BufferAttribute(a, attr.itemSize)));
    }
    return out.map((g, i) => (counts[i] ? g : null));
}

async function exportGlb(THREE, GLTFExporter, group) {
    const scene = new THREE.Scene();
    scene.add(group);
    const result = await new GLTFExporter().register(lightmapExporterPlugin).parseAsync(scene, { binary: true, maxTextureSize: 4096, onlyVisible: true });
    return new Blob([result], { type: 'model/gltf-binary' });
}

async function sceneFromGlb(blob) {
    const { THREE, GLTFLoader } = await loadThree();
    const url = URL.createObjectURL(blob);
    try {
        const gltf = await new GLTFLoader().register(lightmapLoaderPlugin).loadAsync(url);
        return { THREE, group: gltf.scene };
    } finally {
        URL.revokeObjectURL(url);
    }
}

// Import one File. onStage(text) reports progress. Resolves to the stored
// record (without the blob) plus `warnings`.
export async function importRoomFile(file, { onStage, gain: gainOverride } = {}) {
    const name = modelNameFromFile(file.name);
    const ext = extOf(file.name);
    const warnings = [];
    let THREE, group, blobUrls = [], gain = COLOR_GAIN;

    if (ext === 'glb') {
        onStage?.('reading');
        ({ THREE, group } = await sceneFromGlb(new Blob([await file.arrayBuffer()], { type: 'model/gltf-binary' })));
        // A .glb's colours are already final.
        gain = 1;
    } else if (ext === 'zip') {
        let missing;
        ({ THREE, group, blobUrls, missing } = await sceneFromZip(file, onStage));
        if (gainOverride > 0) gain = gainOverride;
        if (missing.length) warnings.push(`missing textures: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`);
    } else {
        throw new Error('expected a .zip (with .obj/.mtl/textures) or a .glb');
    }

    try {
        return await importRoomGroup(THREE, group, { name, fileName: file.name, source: ext, gain, warnings, onStage });
    } finally {
        blobUrls.forEach(u => URL.revokeObjectURL(u));
    }
}

// Clean up, pack and store a room already built as a Three.js group (a
// parsed file, or a room read from the game's own archive). `hallway`
// overrides the size-based guess.
export async function importRoomGroup(THREE, group, { name, fileName, source, gain = COLOR_GAIN, warnings = [], onStage, hallway } = {}) {
    onStage?.('cleaning up');
    const done = await processRoomScene(THREE, group, { gain });
    const meta = done.meta;
    onStage?.('packing');
    const { GLTFExporter } = await loadThreeImport();
    const glb = await exportGlb(THREE, GLTFExporter, done.group);

    const sizeV = { x: meta.size[0], y: meta.size[1], z: meta.size[2] };
    const record = {
        id: newModelId(),
        name,
        fileName,
        glb,
        size: glb.size,
        createdAt: Date.now(),
        meta: { ...meta, source, hallway: typeof hallway === 'boolean' ? hallway : guessIsHallway(name, sizeV), warnings },
    };
    onStage?.('saving');
    await putModel(record);
    const { glb: _omit, ...listed } = record;
    return { ...listed, warnings };
}

// Re-run processing on a stored model (after an update to the importer):
// merging, the floor/ceiling measurement and the part tags are redone.
// Keeps the id, name and hallway choice. Models imported before vertex
// colours were kept need importing again from the zip to get their shading.
export async function reprocessModel(id, { onStage } = {}) {
    const rec = await getModel(id);
    if (!rec?.glb) throw new Error('model not found');
    onStage?.('reading');
    const { THREE, group } = await sceneFromGlb(rec.glb);
    onStage?.('cleaning up');
    const done = await processRoomScene(THREE, group, { gain: 1 });
    const { GLTFExporter } = await loadThreeImport();
    onStage?.('packing');
    const glb = await exportGlb(THREE, GLTFExporter, done.group);
    const next = { ...rec, glb, size: glb.size, meta: { ...rec.meta, ...done.meta } };
    await putModel(next);
    await deleteWalkGrids(id);
    return next;
}
