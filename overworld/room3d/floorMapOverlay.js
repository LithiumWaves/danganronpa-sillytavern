// overworld/room3d/floorMapOverlay.js
//
// The floor map shown while walking a 3D hallway (Tab hides/shows it): a
// large see-through plan of the current floor with its rooms and where you
// are, centre-left like the game's overlay. It draws the same data the HUD
// minimap uses (mapPanelController.getMinimapState) but leaves that widget
// alone.

const ID = 'dangan-r3d-floormap';

// getState() -> { imageSrc, pins: [{ id, label, x, y, iconUrl, locationId }],
//                 mapWidth, mapHeight, floorLabel } | null
// getHere() -> current locationId
export function createFloorMapOverlay({ getState, getHere }) {
    let el = null;
    let sig = '';

    function show() {
        const data = getState?.();
        if (!data?.imageSrc) { hide(); return; }
        const here = getHere?.() || '';
        const nextSig = `${data.imageSrc}|${here}|${data.pins.map(p => `${p.id}:${p.x}:${p.y}`).join(';')}`;
        if (el?.isConnected && sig === nextSig) { el.hidden = false; return; }
        sig = nextSig;
        el?.remove();
        el = document.createElement('div');
        el.id = ID;
        el.setAttribute('aria-hidden', 'true');
        const frame = document.createElement('div');
        frame.className = 'dangan-r3d-floormap-frame';
        frame.style.aspectRatio = `${data.mapWidth} / ${data.mapHeight}`;
        const img = document.createElement('img');
        img.src = data.imageSrc;
        img.alt = '';
        img.draggable = false;
        frame.appendChild(img);
        for (const p of data.pins) {
            const pin = document.createElement('div');
            pin.className = 'dangan-r3d-floormap-pin' + (p.locationId === here ? ' is-here' : '');
            pin.style.left = `${(p.x / data.mapWidth) * 100}%`;
            pin.style.top = `${(p.y / data.mapHeight) * 100}%`;
            pin.title = p.label || '';
            if (p.iconUrl) {
                const i = document.createElement('img');
                i.src = p.iconUrl;
                i.alt = '';
                pin.appendChild(i);
            }
            frame.appendChild(pin);
        }
        if (data.floorLabel) {
            const cap = document.createElement('div');
            cap.className = 'dangan-r3d-floormap-label';
            cap.textContent = data.floorLabel;
            el.appendChild(cap);
        }
        el.appendChild(frame);
        document.body.appendChild(el);
    }

    function hide() {
        if (el) el.hidden = true;
    }

    function destroy() {
        el?.remove();
        el = null;
        sig = '';
    }

    return { show, hide, destroy };
}
