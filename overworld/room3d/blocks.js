// overworld/room3d/blocks.js
//
// Walls and floor patches the player adds to a model in the diorama
// (room3dConfig `blocks`): an invisible wall to stop people walking through
// a doorway, a black floor patch over a square the rip left white. They are
// solid to walk into either way; only visible ones are drawn in the game.
// In the diorama (editor: true) invisible ones show as see-through cyan.

export const BLOCK_DEFAULTS = Object.freeze({
    wallHeightM: 3,
    wallThickM: 0.15,
    floorThickM: 0.02,
    floorLiftM: 0.012,    // a patch's top sits this far over the floor it covers
});

export function buildBlockMeshes(THREE, blocks = [], { editor = false } = {}) {
    const group = new THREE.Group();
    group.name = 'blocks';
    for (const b of blocks) {
        const [w, h, d] = b.size;
        const geo = new THREE.BoxGeometry(w, h, d);
        const shown = editor || b.visible;
        const mat = new THREE.MeshBasicMaterial({
            color: editor && !b.visible ? 0x45e0ff : b.color,
            side: THREE.DoubleSide,
            transparent: editor && !b.visible,
            opacity: editor && !b.visible ? 0.35 : 1,
            depthWrite: !(editor && !b.visible),
        });
        // Not drawn, still hit by the walking rays.
        mat.visible = shown;
        const mesh = new THREE.Mesh(geo, mat);
        if (b.kind === 'floor') mesh.position.set(b.pos[0], b.pos[1] - h / 2, b.pos[2]);
        else mesh.position.set(b.pos[0], b.pos[1] + h / 2, b.pos[2]);
        mesh.rotation.y = b.yaw || 0;
        mesh.userData.blockId = b.id;
        group.add(mesh);
    }
    group.updateMatrixWorld(true);
    return group;
}

export function disposeBlockMeshes(group) {
    if (!group) return;
    group.parent?.remove(group);
    group.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.dispose();
        o.material.dispose();
    });
}
