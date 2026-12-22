// The vendored Three.js, loaded once on first use. Shared by the 3D
// courtroom, Logic Dive and the 3D overworld rooms. A failed load clears the
// cache so the next call retries.
let threePromise = null;
export function loadThree() {
    if (!threePromise) {
        threePromise = Promise.all([
            import('../vendor/three/three.module.min.js'),
            import('../vendor/three/GLTFLoader.js'),
        ]).then(([THREE, { GLTFLoader }]) => ({ THREE, GLTFLoader }))
          .catch((err) => { threePromise = null; throw err; });
    }
    return threePromise;
}

// The OBJ/MTL loaders and the glTF exporter, only needed while importing
// room models, so they load separately from the core.
let importPromise = null;
export function loadThreeImport() {
    if (!importPromise) {
        importPromise = Promise.all([
            loadThree(),
            import('../vendor/three/OBJLoader.js'),
            import('../vendor/three/MTLLoader.js'),
            import('../vendor/three/GLTFExporter.js'),
        ]).then(([core, { OBJLoader }, { MTLLoader }, { GLTFExporter }]) => ({ ...core, OBJLoader, MTLLoader, GLTFExporter }))
          .catch((err) => { importPromise = null; throw err; });
    }
    return importPromise;
}
