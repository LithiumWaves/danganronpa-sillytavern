// overworld/room3d/floorMapOverlay.js
//
// The floor map shown while walking a 3D hallway (Tab hides/shows it), like
// the game's: a large see-through plan over the middle of the view, the
// rooms tinting the scene, and a cyan arrow for you. It draws the same data
// the HUD minimap uses (mapPanelController.getMinimapState) but leaves that
// widget alone. setPlayer({ x, y, heading }) moves the arrow (map
// coordinates; heading in radians, 0 = up); null puts it on the current pin.

const ID = 'dangan-r3d-floormap';

// The map, pre-tinted once so it can be laid over the 3D view with plain
// transparency. Blending it live (multiply, plus a filter) made the browser
// repaint and re-blend the whole map every frame the view moved. White goes
// see-through; colours keep about what multiply over white would give.
const baked = new Map();
export function bakeMap(src) {
    if (baked.has(src)) return baked.get(src);
    const p = new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            try {
                const c = document.createElement('canvas');
                c.width = img.naturalWidth; c.height = img.naturalHeight;
                const g = c.getContext('2d', { willReadFrequently: true });
                g.drawImage(img, 0, 0);
                const d = g.getImageData(0, 0, c.width, c.height);
                const px = d.data;
                for (let i = 0; i < px.length; i += 4) {
                    // Saturate a little (the old CSS saturate(1.4)).
                    let r = px[i] / 255, gg = px[i + 1] / 255, b = px[i + 2] / 255;
                    const l = 0.299 * r + 0.587 * gg + 0.114 * b;
                    r = Math.min(1, Math.max(0, l + (r - l) * 1.4));
                    gg = Math.min(1, Math.max(0, l + (gg - l) * 1.4));
                    b = Math.min(1, Math.max(0, l + (b - l) * 1.4));
                    // Multiply over white is the colour itself; over the
                    // scene it darkens by how far from white it is.
                    const a = (1 - Math.min(r, gg, b)) * (px[i + 3] / 255);
                    if (a < 0.02) { px[i + 3] = 0; continue; }
                    px[i] = Math.round(((r - 1 + a) / a) * 255);
                    px[i + 1] = Math.round(((gg - 1 + a) / a) * 255);
                    px[i + 2] = Math.round(((b - 1 + a) / a) * 255);
                    px[i + 3] = Math.round(a * 255);
                }
                g.putImageData(d, 0, 0);
                resolve(c.toDataURL('image/png'));
            } catch { resolve(src); }
        };
        img.onerror = () => resolve(src);
        img.src = src;
    });
    baked.set(src, p);
    return p;
}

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
        img.style.visibility = 'hidden';
        bakeMap(data.imageSrc).then((url) => { img.src = url; img.style.visibility = ''; });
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
        arrow.hidden = true;
        arrow.innerHTML = '<span class="dangan-r3d-floormap-pulse"></span><span class="dangan-r3d-floormap-dot"></span>';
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
        // Only where you really are (a map laid in the diorama, or placed
        // doors); no fixed marker on the hallway's pin.
        if (!player || !Number.isFinite(player.x) || !Number.isFinite(player.y)) {
            if (!arrow.hidden) arrow.hidden = true;
            return;
        }
        const { x, y } = player;
        const heading = player.heading || 0;
        if (arrow.hidden) arrow.hidden = false;
        // Only when it moved visibly: this runs every frame you walk.
        const l = `${Math.max(0, Math.min(100, (x / data.mapWidth) * 100)).toFixed(2)}%`;
        const t = `${Math.max(0, Math.min(100, (y / data.mapHeight) * 100)).toFixed(2)}%`;
        const r = `translate(-50%, -50%) rotate(${heading.toFixed(3)}rad)`;
        if (arrow.style.left !== l) arrow.style.left = l;
        if (arrow.style.top !== t) arrow.style.top = t;
        if (arrow.style.transform !== r) arrow.style.transform = r;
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
