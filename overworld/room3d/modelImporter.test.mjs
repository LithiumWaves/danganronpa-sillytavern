// node overworld/room3d/modelImporter.test.mjs
// The pure parts of the importer (the rest needs a browser).
import * as THREE from '../../vendor/three/three.module.min.js';
import { fixVertexColors, processRoomScene } from './modelImporter.js';

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }

const none = new Float32Array([0, 0, 0, 0, 0, 0]);
assert(fixVertexColors(none, 1) === false && none.every(v => v === 1), 'all-zero object counts as white');
const nan = new Float32Array([NaN, NaN, NaN]);
fixVertexColors(nan, 1);
assert(nan.every(v => v === 1), 'missing (NaN) colours count as white');
const shade = new Float32Array([0.2, 0.5, 0, 1, 1, 1]);
assert(fixVertexColors(shade, 1) === true, 'real colours kept');
assert(Math.abs(shade[0] - 0.2) < 1e-6 && Math.abs(shade[1] - 0.5) < 1e-6 && shade[2] === 0, 'gain 1 leaves colours unchanged, including a true zero channel');
const bright = new Float32Array([0.2, 0.9]);
fixVertexColors(bright, 2);
assert(bright[0] > 0.2 && bright[1] === 1, 'gain brightens and clamps at 1');

// Twin cards (a sign and its drop shadow just below) get a dark shadow look;
// stacked light shafts drawn added on don't: light casts no shadow (they
// showed as dark slabs across the V3 5th floor's hall).
{
    const wallQuad = (x0, y0, z0, y1, z1) => { const a = [x0, y0, z0], b = [x0, y1, z0], c = [x0, y1, z1], d = [x0, y0, z1]; return [...a, ...b, ...c, ...a, ...c, ...d]; };
    const room = (add) => {
        const root = new THREE.Group();
        const fl = new THREE.BufferGeometry();
        fl.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -70, 5, 0, -70, 5, 0, -65, 0, 0, -70, 5, 0, -65, 0, 0, -65], 3));
        root.add(new THREE.Mesh(fl, new THREE.MeshBasicMaterial({ name: 'floor' })));
        const mat = new THREE.MeshBasicMaterial({ name: 'card' });
        if (add) { mat.blending = THREE.AdditiveBlending; mat.transparent = true; mat.depthWrite = false; mat.userData.blend = 'add'; }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([...wallQuad(2.53, 1.405, -67.695, 1.809, -67.289), ...wallQuad(2.54, 1.365, -67.717, 1.769, -67.312)], 3));
        root.add(new THREE.Mesh(g, mat));
        return root;
    };
    const names = async (add) => { const out = await processRoomScene(THREE, room(add)); const n = []; out.group.traverse(o => { if (o.isMesh) n.push([].concat(o.material)[0].name); }); return n; };
    assert((await names(false)).includes('card_shadow'), 'a sign\'s twin below is drawn as its shadow');
    const lit = await names(true);
    assert(!lit.some(n => n.endsWith('_shadow')), 'added-on light casts no shadow: ' + lit);
}

console.log('modelImporter: all tests passed');
