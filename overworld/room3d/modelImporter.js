// overworld/room3d/modelImporter.js
//
// Turn a user's room file into a stored model:
//   .zip  -> .obj + .mtl + textures, parsed in the browser, cleaned up and
//            re-exported as a single binary .glb with textures embedded
//   .glb  -> stored as-is
// then analysed (bounds, up axis, units per metre, hallway guess) and saved
// to IndexedDB through modelStore.
//
// Rip clean-up done here, once, rather than on every load:
//   - Z-up models are turned Y-up
//   - every material becomes unlit (lighting is baked into the textures)
//   - textures with transparent pixels become alpha cut-outs (railings,
//     plants, posters), which avoids transparent-sorting glitches
//   - faces are double-sided, because rips often have mixed winding

import { loadThreeImport, loadThree } from '../../vfx/threeLoader.js';
import { openZip, baseName } from './zipReader.js';
import { detectUpAxis, estimateUnitsPerMeter, guessIsHallway, modelNameFromFile } from './modelMeta.js';
import { putModel, newModelId } from './modelStore.js';

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', bmp: 'image/bmp', gif: 'image/gif', webp: 'image/webp', tga: 'image/x-tga', dds: 'image/vnd-ms.dds' };
const extOf = (n) => (/\.([a-z0-9]+)$/i.exec(n)?.[1] || '').toLowerCase();

// Does this image have any meaningfully transparent pixels? Sampled small.
function hasAlpha(image) {
    try {
        if (!image || !image.width) return false;
        const s = 64;
        const c = document.createElement('canvas');
        c.width = s; c.height = s;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(image, 0, 0, s, s);
        const d = g.getImageData(0, 0, s, s).data;
        for (let i = 3; i < d.length; i += 4) if (d[i] < 200) return true;
    } catch { /* tainted or odd image: assume opaque */ }
    return false;
}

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

// Bounds/size/units of a scene that is already Y-up.
function measure(THREE, root) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    return {
        box: { min: box.min.toArray(), max: box.max.toArray() },
        size: size.toArray(),
        unitsPerMeter: estimateUnitsPerMeter(size),
    };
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

// Clean a parsed rip in place: up axis, unlit cut-out materials, double sides.
function cleanUp(THREE, group) {
    const up = detectUpAxis(collectTriangles(THREE, group));
    if (up === 'z') group.rotation.x = -Math.PI / 2;
    group.updateMatrixWorld(true);

    const alphaCache = new Map();
    group.traverse((o) => {
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const next = mats.map((m) => {
            if (!m) return m;
            const map = m.map || null;
            let cut = !!m.alphaMap || (m.opacity ?? 1) < 1 || !!m.transparent;
            if (map?.image) {
                if (!alphaCache.has(map.image)) alphaCache.set(map.image, hasAlpha(map.image));
                cut = cut || alphaCache.get(map.image);
            }
            if (map) {
                map.colorSpace = THREE.SRGBColorSpace;
                map.wrapS = map.wrapT = THREE.RepeatWrapping;
            }
            const basic = new THREE.MeshBasicMaterial({
                name: m.name || '',
                map,
                // A textured material's diffuse colour multiplies the texture;
                // rips often leave Kd at 0.6 or so, which darkens everything.
                color: map ? 0xffffff : (m.color ? m.color.clone() : 0xffffff),
                vertexColors: !!m.vertexColors,
                alphaTest: cut ? 0.5 : 0,
                transparent: false,
                side: THREE.DoubleSide,
            });
            m.dispose?.();
            return basic;
        });
        o.material = Array.isArray(o.material) ? next : next[0];
    });
    return up;
}

async function exportGlb(THREE, GLTFExporter, group) {
    const scene = new THREE.Scene();
    scene.add(group);
    const result = await new GLTFExporter().parseAsync(scene, { binary: true, maxTextureSize: 4096, onlyVisible: true });
    return new Blob([result], { type: 'model/gltf-binary' });
}

async function analyseGlb(blob) {
    const { THREE, GLTFLoader } = await loadThree();
    const url = URL.createObjectURL(blob);
    try {
        const gltf = await new GLTFLoader().loadAsync(url);
        return measure(THREE, gltf.scene);
    } finally {
        URL.revokeObjectURL(url);
    }
}

// Import one File. onStage(text) reports progress. Resolves to the stored
// record (without re-reading the blob) plus `warnings`.
export async function importRoomFile(file, { onStage } = {}) {
    const name = modelNameFromFile(file.name);
    const ext = extOf(file.name);
    let glb;
    let meta;
    const warnings = [];

    if (ext === 'glb') {
        onStage?.('measuring');
        glb = new Blob([await file.arrayBuffer()], { type: 'model/gltf-binary' });
        meta = { ...(await analyseGlb(glb)), upAxis: 'y', source: 'glb' };
    } else if (ext === 'zip') {
        const { THREE, group, blobUrls, missing } = await sceneFromZip(file, onStage);
        try {
            onStage?.('cleaning up');
            const upAxis = cleanUp(THREE, group);
            meta = { ...measure(THREE, group), upAxis, source: 'zip' };
            onStage?.('packing');
            const { GLTFExporter } = await loadThreeImport();
            glb = await exportGlb(THREE, GLTFExporter, group);
        } finally {
            blobUrls.forEach(u => URL.revokeObjectURL(u));
        }
        if (missing.length) warnings.push(`missing textures: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`);
    } else {
        throw new Error('expected a .zip (with .obj/.mtl/textures) or a .glb');
    }

    const sizeV = { x: meta.size[0], y: meta.size[1], z: meta.size[2] };
    const record = {
        id: newModelId(),
        name,
        fileName: file.name,
        glb,
        size: glb.size,
        createdAt: Date.now(),
        meta: { ...meta, hallway: guessIsHallway(name, sizeV), warnings },
    };
    onStage?.('saving');
    await putModel(record);
    const { glb: _omit, ...listed } = record;
    return { ...listed, warnings };
}
