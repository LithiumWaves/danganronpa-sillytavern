// overworld/room3d/gameRip/toThree.js
//
// An assembled room (rip.js) as a Three.js Group, ready for the importer's
// usual clean-up (processRoomScene): one mesh per piece, vertex colours as
// the game baked them, textures on canvases (so the alpha check and the
// glTF export can read them). GMO UVs count from the top of the texture,
// so textures keep flipY off.

async function canvasFor(tex) {
    const c = document.createElement('canvas');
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
    for (const [key, tex] of assembled.textures) {
        try {
            const t = new THREE.CanvasTexture(await canvasFor(tex));
            t.flipY = false;
            t.name = key;
            maps.set(key, t);
        } catch (e) {
            console.warn('[3D rooms] texture', key, e);
        }
    }
    const materials = new Map();
    for (const m of assembled.meshes) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
        if (m.uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uvs, 2));
        if (m.colors) {
            const rgb = new Float32Array((m.colors.length / 4) * 3);
            for (let i = 0, j = 0; i < m.colors.length; i += 4, j += 3) {
                rgb[j] = m.colors[i]; rgb[j + 1] = m.colors[i + 1]; rgb[j + 2] = m.colors[i + 2];
            }
            g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
        }
        g.setIndex(new THREE.BufferAttribute(m.indices, 1));
        const mkey = `${m.textureKey || ''}|${m.color.join(',')}|${m.name}|${m.colors ? 1 : 0}`;
        if (!materials.has(mkey)) {
            const map = m.textureKey ? maps.get(m.textureKey) || null : null;
            materials.set(mkey, new THREE.MeshBasicMaterial({
                name: m.name,
                map,
                color: new THREE.Color(m.color[0], m.color[1], m.color[2]),
                transparent: m.color[3] < 1,
                opacity: m.color[3],
                vertexColors: !!m.colors,
                side: THREE.DoubleSide,
            }));
        }
        const mesh = new THREE.Mesh(g, materials.get(mkey));
        mesh.name = m.name;
        group.add(mesh);
    }
    return group;
}
