// vfx/three/lightmapGltf.js
//
// Lightmaps through a stored room's .glb. glTF has no lightmap slot, so a
// material's lightMap goes in a small extension of our own:
//   materials[i].extensions.DANGAN_lightmap = { index, texCoord, intensity, colorSpace }
// (index: a glTF texture). The vertex coordinates it uses travel as
// TEXCOORD_1 on their own. Register the exporter plugin when writing and
// the loader plugin when reading:
//   new GLTFExporter().register(lightmapExporterPlugin)
//   new GLTFLoader().register(lightmapLoaderPlugin)
// The loader can't hand unlit (KHR_materials_unlit) materials to plugins
// while building them, so lightmaps are put on after the scene is built.

export const LIGHTMAP_EXT = 'DANGAN_lightmap';

export function lightmapExporterPlugin(writer) {
    return {
        name: LIGHTMAP_EXT,
        async writeMaterialAsync(material, materialDef) {
            const lm = material.lightMap;
            if (!lm?.image) return;
            materialDef.extensions = materialDef.extensions || {};
            materialDef.extensions[LIGHTMAP_EXT] = {
                index: await writer.processTextureAsync(lm),
                texCoord: lm.channel || 1,
                intensity: material.lightMapIntensity ?? 1,
                colorSpace: lm.colorSpace || '',
            };
            writer.extensionsUsed[LIGHTMAP_EXT] = true;
        },
    };
}

export function lightmapLoaderPlugin(parser) {
    return {
        name: LIGHTMAP_EXT,
        async afterRoot(gltf) {
            const defs = parser.json.materials || [];
            if (!defs.some(d => d.extensions?.[LIGHTMAP_EXT])) return;
            const textures = new Map(); // `${index}|${texCoord}|${colorSpace}` -> Promise<Texture>
            const jobs = [];
            const seen = new Set();
            for (const scene of gltf.scenes || [gltf.scene]) {
                scene?.traverse((o) => {
                    if (!o.isMesh) return;
                    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
                        if (!m || seen.has(m)) continue;
                        seen.add(m);
                        const at = parser.associations.get(m);
                        const def = at && at.materials != null ? defs[at.materials]?.extensions?.[LIGHTMAP_EXT] : null;
                        if (!def || def.index == null) continue;
                        const key = `${def.index}|${def.texCoord}|${def.colorSpace}`;
                        if (!textures.has(key)) {
                            textures.set(key, parser.getDependency('texture', def.index).then((t) => {
                                const lt = t.clone();
                                lt.channel = def.texCoord || 1;
                                if (def.colorSpace) lt.colorSpace = def.colorSpace;
                                lt.needsUpdate = true;
                                return lt;
                            }));
                        }
                        jobs.push(textures.get(key).then((lt) => {
                            m.lightMap = lt;
                            m.lightMapIntensity = def.intensity ?? 1;
                            m.needsUpdate = true;
                        }));
                    }
                });
            }
            await Promise.all(jobs);
        },
    };
}
