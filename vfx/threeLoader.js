// The vendored Three.js, loaded once on first use. Shared by the 3D
// courtroom and Logic Dive. A failed load clears the cache so the next call
// retries.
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
