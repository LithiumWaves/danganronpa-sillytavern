// overworld/room3d/reticle.js
//
// The game's exploration cursor, shared by hallways and rooms:
//   - a gold gear that slowly turns (screen centre in hallways, the captured
//     on-screen cursor in rooms);
//   - over something you can use it becomes a magnifier, a pink ring pulses
//     on the thing, and a gold leader line runs out to a small icon box with
//     its name under it (a speech bubble for people, a door for doors, a
//     magnifier for anything else).
// DOM only; the 3D scene tells it where things are each frame.

const GEAR = `<svg viewBox="-20 -20 40 40" aria-hidden="true">
  <g class="dangan-r3d-gear-teeth">${[0, 45, 90, 135, 180, 225, 270, 315]
        .map(a => `<rect x="-3.2" y="-17" width="6.4" height="7" rx="1.4" transform="rotate(${a})"/>`).join('')}</g>
  <circle r="11.5" class="dangan-r3d-gear-rim"/>
  <circle r="5" class="dangan-r3d-gear-hole"/>
</svg>`;

const LENS = `<svg viewBox="-20 -20 40 40" aria-hidden="true">
  <circle cx="-3" cy="-3" r="9" class="dangan-r3d-lens-rim"/>
  <line x1="4" y1="4" x2="14" y2="14" class="dangan-r3d-lens-handle"/>
</svg>`;

const ICONS = {
    person: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h12a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-4 3v-3H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="M19 9h2a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1v3l-4-3h-4a2 2 0 0 1-2-2v-0.5h5a3 3 0 0 0 3-3z"/></svg>`,
    door: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 2h11a1 1 0 0 1 1 1v19H4V3a1 1 0 0 1 1-1zm8 9.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zM18 6h2v16h-2z"/></svg>`,
    thing: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 2a8 8 0 0 1 6.3 12.9l5.4 5.4-1.4 1.4-5.4-5.4A8 8 0 1 1 10 2zm0 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12z"/></svg>`,
};

export function createReticle(parent) {
    const el = document.createElement('div');
    el.className = 'dangan-r3d-reticle';
    el.innerHTML = `
        <svg class="dangan-r3d-lead" width="100%" height="100%"><polyline points=""/></svg>
        <div class="dangan-r3d-target-ring"></div>
        <div class="dangan-r3d-cursor"><span class="dangan-r3d-gear">${GEAR}</span><span class="dangan-r3d-lens">${LENS}</span></div>
        <div class="dangan-r3d-tag"><span class="dangan-r3d-tag-icon"></span><span class="dangan-r3d-tag-name"></span></div>`;
    parent.appendChild(el);
    const cursor = el.querySelector('.dangan-r3d-cursor');
    const ring = el.querySelector('.dangan-r3d-target-ring');
    const line = el.querySelector('.dangan-r3d-lead polyline');
    const tag = el.querySelector('.dangan-r3d-tag');
    const tagIcon = el.querySelector('.dangan-r3d-tag-icon');
    const tagName = el.querySelector('.dangan-r3d-tag-name');
    let lastKind = '';

    // state: { visible, x, y, dim, hot, target: { x, y, kind, label } | null }
    function update(state) {
        const s = state || {};
        el.classList.toggle('is-on', !!s.visible);
        if (!s.visible) return;
        el.classList.toggle('is-dim', !!s.dim);
        cursor.style.transform = `translate(${s.x}px, ${s.y}px)`;
        const t = s.target;
        el.classList.toggle('is-target', !!t);
        el.classList.toggle('is-hot', !!t || !!s.hot);
        if (!t) { line.setAttribute('points', ''); return; }
        const w = window.innerWidth;
        ring.style.transform = `translate(${t.x}px, ${t.y}px)`;
        // Out to the side with more room, then level, as in the game.
        // Sizes follow the ring (CSS: about 5% of the screen's width).
        const r = Math.min(55, Math.max(24, w * 0.026));
        const dir = t.x > w * 0.62 ? -1 : 1;
        const bendX = t.x + dir * r * 1.9, bendY = t.y + r * 1.4;
        const endX = bendX + dir * r * 4.5;
        line.setAttribute('points', `${t.x + dir * r * 0.72},${t.y + r * 0.72} ${bendX},${bendY} ${endX},${bendY}`);
        tag.classList.toggle('is-left', dir < 0);
        tag.style.transform = `translate(${endX}px, ${bendY}px)`;
        if (t.kind !== lastKind) { tagIcon.innerHTML = ICONS[t.kind] || ICONS.thing; lastKind = t.kind; }
        if (tagName.textContent !== (t.label || '')) tagName.textContent = t.label || '';
    }

    function destroy() { el.remove(); }
    return { el, update, destroy };
}
