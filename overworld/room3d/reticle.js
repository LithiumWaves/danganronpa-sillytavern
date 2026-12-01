// overworld/room3d/reticle.js
//
// Trigger Happy Havoc's exploration cursor, shared by hallways (screen
// centre) and rooms (the captured on-screen cursor). Measured from the PC
// footage at 1080p; sizes scale with the viewport height as the game's do:
//   idle      a small white ring inside four gold arcs (top, bottom, left,
//             right), glowing gold                         ~8.8% of height
//   on a person
//             a pink neon ring springs out around the cursor (~15.7%), the
//             cursor becomes a gold magnifier, and a gold line draws itself
//             from the handle: 45° down, then level, to a gold square with
//             a white speech bubble; the name sits in gold under the line
//   on a door or a thing
//             the same, inside a blue neon square (~17%) instead of the ring,
//             with a magnifier in the gold square
// The line runs right, or left when the cursor is on the right of the screen.
// Motion, as in the footage: the four arcs swing round while you turn, walk
// or move the cursor (update's `spin`, in degrees) and ease back square when
// you stop; the pink ring closes in from wide and faint, then a highlight
// runs round it.
// DOM only: the scene says where the cursor is and what is under it.

const IDLE = `<svg viewBox="-50 -50 100 100" aria-hidden="true">
  <g class="r3d-idle-arcs">${[0, 90, 180, 270].map(a => `<path d="M -16.5 -38.6 A 42 42 0 0 1 16.5 -38.6" transform="rotate(${a})"/>`).join('')}</g>
  <circle r="23" class="r3d-idle-ring"/>
</svg>`;

const LENS = `<svg viewBox="-50 -50 100 100" aria-hidden="true">
  <circle r="24" class="r3d-lens-rim"/>
  <line x1="17" y1="17" x2="40" y2="40" class="r3d-lens-handle"/>
</svg>`;

const ICONS = {
    person: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 14c0-4 3-7 7-7h22c4 0 7 3 7 7v11c0 4-3 7-7 7H22l-9 7v-7h0c-3 0-5-3-5-7z"/><path d="M48 20h3c3 0 5 2 5 5v10c0 3-2 5-5 5h-1v6l-8-6H30c-3 0-5-2-5-5v-1h12c6 0 11-5 11-11z"/></svg>`,
    thing: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M27 9a18 18 0 0 1 14.6 28.5l12.9 12.9-4.2 4.2-12.9-12.9A18 18 0 1 1 27 9zm0 6a12 12 0 1 0 0 24 12 12 0 0 0 0-24z"/></svg>`,
};
ICONS.door = ICONS.thing;

export function createReticle(parent) {
    const el = document.createElement('div');
    el.className = 'dangan-r3d-reticle';
    el.innerHTML = `
        <svg class="r3d-lead" width="100%" height="100%"><polyline pathLength="1" points=""/></svg>
        <div class="r3d-cur">
            <div class="r3d-frame r3d-frame-ring"><span class="r3d-ring-shine"></span></div>
            <div class="r3d-frame r3d-frame-square"></div>
            <span class="r3d-idle">${IDLE}</span>
            <span class="r3d-lens">${LENS}</span>
        </div>
        <div class="r3d-tag"><span class="r3d-tag-box"></span><span class="r3d-tag-name"></span></div>`;
    parent.appendChild(el);
    const cur = el.querySelector('.r3d-cur');
    const line = el.querySelector('.r3d-lead polyline');
    const tag = el.querySelector('.r3d-tag');
    const box = el.querySelector('.r3d-tag-box');
    const name = el.querySelector('.r3d-tag-name');
    let lastKey = null;
    let lastKind = '';
    const arcs = el.querySelector('.r3d-idle-arcs');
    let arcAngle = 0;
    let lastSpinAt = 0;
    let settleRaf = 0;
    let settleLast = 0;
    const setArcs = () => arcs.setAttribute('transform', `rotate(${arcAngle.toFixed(2)})`);
    // Back to square, a moment after the motion stops.
    function settle(now) {
        settleRaf = 0;
        const dt = Math.min(0.05, (now - (settleLast || now)) / 1000);
        settleLast = now;
        if (now - lastSpinAt > 90) {
            const target = Math.round(arcAngle / 90) * 90;
            arcAngle = target + (arcAngle - target) * Math.exp(-dt / 0.12);
            if (Math.abs(arcAngle - target) < 0.3) { arcAngle = target % 360; setArcs(); el.classList.remove('is-moving'); settleLast = 0; return; }
            setArcs();
        }
        settleRaf = requestAnimationFrame(settle);
    }
    function spin(deg) {
        if (!deg || !Number.isFinite(deg)) return;
        arcAngle += Math.max(-40, Math.min(40, deg));
        lastSpinAt = performance.now();
        setArcs();
        el.classList.add('is-moving');
        if (!settleRaf) settleRaf = requestAnimationFrame(settle);
    }

    // state: { visible, x, y, dim, hot, target: { kind: 'person'|'door'|'thing', label, id } | null }
    function update(state) {
        const s = state || {};
        el.classList.toggle('is-on', !!s.visible);
        if (!s.visible) { lastKey = null; return; }
        el.classList.toggle('is-dim', !!s.dim);
        cur.style.transform = `translate(${s.x}px, ${s.y}px)`;
        spin(s.spin);
        const t = s.target;
        const key = t ? `${t.kind}|${t.id ?? t.label}` : null;
        if (key !== lastKey) {
            // A new target: the frame springs out and the line draws again.
            el.classList.remove('is-target', 'is-person', 'is-thing');
            void el.offsetWidth;
            if (t) el.classList.add('is-target', t.kind === 'person' ? 'is-person' : 'is-thing');
            lastKey = key;
        }
        el.classList.toggle('is-hot', !!t || !!s.hot);
        if (!t) { line.setAttribute('points', ''); return; }
        const W = window.innerWidth, H = window.innerHeight;
        const dir = s.x > W * 0.6 ? -1 : 1;
        cur.classList.toggle('is-flip', dir < 0);
        const h0 = 0.034 * H;                 // end of the magnifier's handle
        const diag = 0.105 * H;               // the 45° run
        const room = dir > 0 ? W - 24 - (s.x + diag) : s.x - diag - 24;
        const run = Math.max(0.12 * H, Math.min(0.42 * H, room));
        const sx = s.x + dir * h0, sy = s.y + h0;
        const bx = s.x + dir * diag, by = s.y + diag;
        const ex = bx + dir * run;
        line.setAttribute('points', `${sx},${sy} ${bx},${by} ${ex},${by}`);
        tag.classList.toggle('is-left', dir < 0);
        tag.style.transform = `translate(${ex}px, ${by}px)`;
        if (t.kind !== lastKind) { box.innerHTML = ICONS[t.kind] || ICONS.thing; lastKind = t.kind; }
        const label = t.label || '';
        if (name.textContent !== label) name.textContent = label;
    }

    function destroy() { cancelAnimationFrame(settleRaf); el.remove(); }
    return { el, update, destroy };
}
