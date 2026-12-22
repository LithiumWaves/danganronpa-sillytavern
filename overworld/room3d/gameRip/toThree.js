// overworld/room3d/gameRip/toThree.js
//
// An assembled room (rip.js) as a Three.js Group, ready for the importer's
// usual clean-up (processRoomScene): one mesh per piece, vertex colours as
// the game baked them, textures on canvases (so the alpha check and the
// glTF export can read them). GMO UVs count from the top of the texture,
// so textures keep flipY off.

// V3 lightmaps are dark (most texels well under a quarter of full); the
// game brightens them when it lights a wall. MeshBasicMaterial divides a
// lightmap by pi, hence the pi. Shared with the preview (roomViewer.js).
export const LIGHTMAP_GAIN = 2;
export const LIGHTMAP_INTENSITY = LIGHTMAP_GAIN * Math.PI;

// A lightmap from a colour texture: second set of coordinates, no tiling,
// raw values (the game multiplies by them as stored).
export function asLightmap(THREE, t) {
    const lt = t.clone();
    lt.channel = 1;
    lt.wrapS = lt.wrapT = THREE.ClampToEdgeWrapping;
    lt.colorSpace = THREE.NoColorSpace;
    lt.name = `${t.name || 'lightmap'}`;
    lt.needsUpdate = true;
    return lt;
}

// Lightmaps are smooth: past this size they only make the stored room bigger.
const LIGHTMAP_MAX = 2048;

async function canvasFor(tex, maxSize = 0) {
    const c = document.createElement('canvas');
    const k = maxSize && !tex.png ? Math.min(1, maxSize / Math.max(tex.width, tex.height)) : 1;
    if (k < 1) {
        const full = document.createElement('canvas');
        full.width = tex.width; full.height = tex.height;
        full.getContext('2d').putImageData(new ImageData(tex.data, tex.width, tex.height), 0, 0);
        c.width = Math.max(1, Math.round(tex.width * k)); c.height = Math.max(1, Math.round(tex.height * k));
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(full, 0, 0, c.width, c.height);
        return c;
    }
    if (tex.png) {
        const bmp = await createImageBitmap(new Blob([tex.png], { type: 'image/png' }));
        c.width = bmp.width; c.height = bmp.height;
        c.getContext('2d').drawImage(bmp, 0, 0);
        bmp.close?.();
    } else {
        c.width = tex.width; c.height = tex.height;
        c.getContext('2d').putImageData(new ImageData(tex.data, tex.width, tex.height), 0, 0);
    }
    return c;
}

export async function roomToGroup(THREE, assembled) {
    const group = new THREE.Group();
    group.name = 'game room';
    const maps = new Map();
    const asColour = new Set(assembled.meshes.map(m => m.textureKey).filter(Boolean));
    for (const [key, tex] of assembled.textures) {
        try {
            const t = new THREE.CanvasTexture(await canvasFor(tex, asColour.has(key) ? 0 : LIGHTMAP_MAX));
            t.flipY = false;
            t.name = key;
            maps.set(key, t);
        } catch (e) {
            console.warn('[3D rooms] texture', key, e);
        }
    }
    const materials = new Map();
    const lightMaps = new Map();
    for (const m of assembled.meshes) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
        if (m.uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uvs, 2));
        const lightKey = m.uv1 && m.lightKey && maps.has(m.lightKey) ? m.lightKey : '';
        if (lightKey) g.setAttribute('uv1', new THREE.Float32BufferAttribute(m.uv1, 2));
        if (m.colors) {
            const rgb = new Float32Array((m.colors.length / 4) * 3);
            for (let i = 0, j = 0; i < m.colors.length; i += 4, j += 3) {
                rgb[j] = m.colors[i]; rgb[j + 1] = m.colors[i + 1]; rgb[j + 2] = m.colors[i + 2];
            }
            g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
        }
        g.setIndex(new THREE.BufferAttribute(m.indices, 1));
        const mkey = `${m.textureKey || ''}|${m.color.join(',')}|${m.name}|${m.colors ? 1 : 0}|${lightKey}|${m.blend || ''}`;
        if (!materials.has(mkey)) {
            const map = m.textureKey ? maps.get(m.textureKey) || null : null;
            const add = m.blend === 'add';
            const mat = new THREE.MeshBasicMaterial({
                name: m.name,
                map,
                color: new THREE.Color(m.color[0], m.color[1], m.color[2]),
                transparent: add || m.color[3] < 1,
                opacity: m.color[3],
                vertexColors: !!m.colors,
                side: THREE.DoubleSide,
            });
            if (add) {
                // Neon, glows, light shafts: added onto what's behind.
                mat.blending = THREE.AdditiveBlending;
                mat.depthWrite = false;
                mat.userData.blend = 'add';
            }
            if (lightKey) {
                if (!lightMaps.has(lightKey)) lightMaps.set(lightKey, asLightmap(THREE, maps.get(lightKey)));
                mat.lightMap = lightMaps.get(lightKey);
                mat.lightMapIntensity = LIGHTMAP_INTENSITY;
            }
            materials.set(mkey, mat);
        }
        const mesh = new THREE.Mesh(g, materials.get(mkey));
        mesh.name = m.name;
        group.add(mesh);
    }
    return group;
}
