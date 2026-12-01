// overworld/room3d/floorMapOverlay.js
//
// The floor map shown while walking a 3D hallway (Tab hides/shows it), like
// the game's: a large see-through plan over the middle of the view, the
// rooms tinting the scene, and a cyan arrow for you. It draws the same data
// the HUD minimap uses (mapPanelController.getMinimapState) but leaves that
// widget alone. setPlayer({ x, y, heading }) moves the arrow (map
// coordinates; heading in radians, 0 = up); null puts it on the current pin.

const ID = 'dangan-r3d-floormap';

// getState() -> { imageSrc, pins: [{ id, label, x, y, iconUrl, locationId }],
//                 mapWidth, mapHeight, floorLabel } | null
// getHere() -> current locationId
export function createFloorMapOverlay({ getState, getHere }) {
    let el = null;
    let sig = '';
    let data = null;
    let player = null;

    function show() {
        data = getState?.();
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
            pin.className = 'dangan-r3d-floormap-pin';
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
        const arrow = document.createElement('div');
        arrow.className = 'dangan-r3d-floormap-me';
        frame.appendChild(arrow);
        el.appendChild(frame);
        document.body.appendChild(el);
        placeArrow();
    }

    function setPlayer(p) {
        player = p;
        placeArrow();
    }

    function placeArrow() {
        const arrow = el?.querySelector('.dangan-r3d-floormap-me');
        if (!arrow || !data) return;
        let x, y, heading = 0;
        if (player && Number.isFinite(player.x) && Number.isFinite(player.y)) {
            ({ x, y } = player);
            heading = player.heading || 0;
        } else {
            const here = getHere?.();
            const pin = data.pins.find(p => p.locationId === here);
            if (!pin) { arrow.hidden = true; return; }
            x = pin.x; y = pin.y;
        }
        arrow.hidden = false;
        arrow.style.left = `${Math.max(0, Math.min(100, (x / data.mapWidth) * 100))}%`;
        arrow.style.top = `${Math.max(0, Math.min(100, (y / data.mapHeight) * 100))}%`;
        arrow.style.transform = `translate(-50%, -50%) rotate(${heading}rad)`;
    }

    function hide() {
        if (el) el.hidden = true;
    }

    function destroy() {
        el?.remove();
        el = null;
        sig = '';
    }

    return { show, hide, destroy, setPlayer };
}
