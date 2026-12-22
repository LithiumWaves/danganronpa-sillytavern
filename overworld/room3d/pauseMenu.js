// overworld/room3d/pauseMenu.js
//
// The 3D mode's pause menu (Esc): tabs of rows, worked with the mouse or
// the keyboard. ↑/↓ move, ←/→ change a slider or choice (or switch tab on
// any other row), Q/E switch tab, Enter picks, Esc / Backspace go back a
// page and then close.
//
// sections: [{ id, label, rows: () => row[] }]
// row:
//   { kind: 'action', label, note?, key?, disabled?, run() }      a button
//   { kind: 'page', label, note?, key?, title, rows: () => row[] } opens a list
//   { kind: 'slider', label, min, max, step, get(), set(v), format(v), commit?() }
//   { kind: 'choice', label, options: [{ value, label }], get(), set(v) }
//   { kind: 'toggle', label, note?, get(), set(on) }
//   { kind: 'heading', label }                                     not selectable

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const PAUSE_ID = 'dangan-r3d-pause';

export function createPauseMenu({ sections, title = 'PAUSE', onClose, onResume, sfx } = {}) {
    let root = null;
    let tab = 0;
    const stack = [];        // open pages: { title, rows }
    let sel = 0;
    let rows = [];

    const play = (name) => { try { sfx?.(name); } catch { /* ignore */ } };

    function open(startTab = 0) {
        if (root) return;
        tab = Math.max(0, Math.min(sections.length - 1, startTab));
        stack.length = 0;
        root = document.createElement('div');
        root.id = PAUSE_ID;
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-label', 'Pause menu');
        root.innerHTML = `
            <div class="dangan-r3d-pause-backdrop"></div>
            <div class="dangan-r3d-pause-panel">
                <div class="dangan-r3d-pause-title" data-text="${esc(title)}">${esc(title)}</div>
                <div class="dangan-r3d-pause-tabs" role="tablist"></div>
                <div class="dangan-r3d-pause-crumb"></div>
                <div class="dangan-r3d-pause-list" role="menu"></div>
                <div class="dangan-r3d-pause-hint"><kbd>↑</kbd><kbd>↓</kbd> choose <kbd>Enter</kbd> pick <kbd>Q</kbd><kbd>E</kbd> tab <kbd>Esc</kbd> back</div>
            </div>`;
        root.querySelector('.dangan-r3d-pause-backdrop').addEventListener('click', (e) => { e.stopPropagation(); onResume?.(e); });
        root.addEventListener('pointerdown', (e) => e.stopPropagation());
        document.body.appendChild(root);
        document.body.classList.add('dangan-r3d-paused');
        window.addEventListener('keydown', onKey, true);
        render();
        play('open');
    }

    function close({ silent = false } = {}) {
        if (!root) return;
        window.removeEventListener('keydown', onKey, true);
        root.remove();
        root = null;
        document.body.classList.remove('dangan-r3d-paused');
        if (!silent) { play('close'); onClose?.(); }
    }

    const isOpen = () => !!root;

    function currentRows() {
        const page = stack[stack.length - 1];
        return (page ? page.rows() : sections[tab].rows()) || [];
    }

    function render({ keepSel = false } = {}) {
        if (!root) return;
        const tabsEl = root.querySelector('.dangan-r3d-pause-tabs');
        tabsEl.innerHTML = sections.map((s, i) =>
            `<button type="button" role="tab" class="dangan-r3d-pause-tab${i === tab ? ' is-on' : ''}" data-tab="${i}" aria-selected="${i === tab}">${esc(s.label)}</button>`).join('');
        tabsEl.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', (e) => {
            e.stopPropagation();
            switchTab(Number(b.dataset.tab));
        }));
        const page = stack[stack.length - 1];
        const crumb = root.querySelector('.dangan-r3d-pause-crumb');
        crumb.innerHTML = page ? `<button type="button" class="dangan-r3d-pause-back"><span>‹</span> ${esc(page.title)}</button>` : '';
        crumb.querySelector('.dangan-r3d-pause-back')?.addEventListener('click', (e) => { e.stopPropagation(); back(); });

        rows = currentRows();
        const list = root.querySelector('.dangan-r3d-pause-list');
        list.classList.toggle('is-page', !!page);
        list.innerHTML = '';
        let n = 0;
        rows.forEach((r, i) => {
            const el = document.createElement('div');
            el.className = `dangan-r3d-pause-row is-${r.kind}`;
            el.dataset.i = String(i);
            if (r.kind === 'heading') {
                el.textContent = r.label;
                list.appendChild(el);
                return;
            }
            el.style.setProperty('--n', String(n++));
            el.setAttribute('role', 'menuitem');
            if (r.disabled) el.classList.add('is-disabled');
            const keyCap = r.key ? `<kbd class="dangan-r3d-pause-key">${esc(r.key)}</kbd>` : '';
            const note = r.note ? `<span class="dangan-r3d-pause-note">${esc(r.note)}</span>` : '';
            if (r.kind === 'action' || r.kind === 'page') {
                el.innerHTML = `<span class="dangan-r3d-pause-num">${String(n).padStart(2, '0')}</span><span class="dangan-r3d-pause-text"><span class="dangan-r3d-pause-label">${esc(r.label)}</span>${note}</span>${r.kind === 'page' ? '<span class="dangan-r3d-pause-more">›</span>' : ''}${keyCap}`;
                el.addEventListener('click', (e) => { e.stopPropagation(); select(i); activate(); });
            } else if (r.kind === 'slider') {
                el.innerHTML = `<span class="dangan-r3d-pause-label">${esc(r.label)}</span>
                    <input type="range" min="${r.min}" max="${r.max}" step="${r.step}" value="${esc(r.get())}" tabindex="-1" aria-label="${esc(r.label)}">
                    <span class="dangan-r3d-pause-val">${esc(r.format(r.get()))}</span>`;
                const input = el.querySelector('input');
                input.addEventListener('input', () => { r.set(Number(input.value)); el.querySelector('.dangan-r3d-pause-val').textContent = r.format(r.get()); });
                input.addEventListener('change', () => r.commit?.());
                el.addEventListener('pointerdown', () => select(i));
            } else if (r.kind === 'choice') {
                const cur = r.options.find(o => o.value === r.get()) || r.options[0];
                el.innerHTML = `<span class="dangan-r3d-pause-label">${esc(r.label)}</span>
                    <span class="dangan-r3d-pause-choice"><button type="button" data-d="-1" aria-label="Previous">‹</button><span class="dangan-r3d-pause-val">${esc(cur?.label)}</span><button type="button" data-d="1" aria-label="Next">›</button></span>`;
                el.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); select(i); adjust(Number(b.dataset.d)); }));
                el.addEventListener('click', () => select(i));
            } else if (r.kind === 'toggle') {
                el.innerHTML = `<span class="dangan-r3d-pause-text"><span class="dangan-r3d-pause-label">${esc(r.label)}</span>${note}</span><span class="dangan-r3d-pause-switch${r.get() ? ' is-on' : ''}"><span>${r.get() ? 'ON' : 'OFF'}</span></span>`;
                el.addEventListener('click', (e) => { e.stopPropagation(); select(i); activate(); });
            }
            el.addEventListener('mouseenter', () => select(i, { quiet: true }));
            list.appendChild(el);
        });
        if (!keepSel) sel = firstSelectable(0, 1);
        sel = Math.min(sel, rows.length - 1);
        if (!selectable(sel)) sel = firstSelectable(sel, 1);
        paintSel();
    }

    const selectable = (i) => rows[i] && rows[i].kind !== 'heading' && !rows[i].disabled;
    function firstSelectable(from, dir) {
        for (let k = 0; k < rows.length; k++) {
            const i = ((from + dir * k) % rows.length + rows.length) % rows.length;
            if (selectable(i)) return i;
        }
        return -1;
    }

    function paintSel() {
        root?.querySelectorAll('.dangan-r3d-pause-row').forEach((el) => {
            const on = Number(el.dataset.i) === sel;
            el.classList.toggle('is-sel', on);
            if (on) el.scrollIntoView?.({ block: 'nearest' });
        });
    }

    function select(i, { quiet = false } = {}) {
        if (!selectable(i) || i === sel) return;
        sel = i;
        paintSel();
        if (!quiet) play('move');
    }

    function move(dir) {
        if (sel < 0) return;
        const next = firstSelectable(sel + dir, dir);
        if (next >= 0 && next !== sel) { sel = next; paintSel(); play('move'); }
    }

    function switchTab(i) {
        const n = (i + sections.length) % sections.length;
        if (n === tab && !stack.length) return;
        tab = n;
        stack.length = 0;
        play('move');
        render();
    }

    function back() {
        if (stack.length) { stack.pop(); play('back'); render(); return true; }
        return false;
    }

    function adjust(dir) {
        const r = rows[sel];
        if (!r) return false;
        if (r.kind === 'slider') {
            const v = Math.max(r.min, Math.min(r.max, Math.round((Number(r.get()) + dir * r.step) / r.step) * r.step));
            r.set(Number(v.toFixed(4)));
            r.commit?.();
        } else if (r.kind === 'choice') {
            const i = r.options.findIndex(o => o.value === r.get());
            r.set(r.options[(i + dir + r.options.length) % r.options.length].value);
        } else if (r.kind === 'toggle') {
            r.set(!r.get());
        } else return false;
        play('move');
        render({ keepSel: true });
        return true;
    }

    function activate() {
        const r = rows[sel];
        if (!r || r.disabled) return;
        if (r.kind === 'page') {
            stack.push({ title: r.title || r.label, rows: r.rows });
            play('pick');
            render();
        } else if (r.kind === 'action') {
            play('pick');
            r.run();
        } else if (r.kind === 'toggle' || r.kind === 'choice') {
            adjust(1);
        }
    }

    function onKey(e) {
        if (!root) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const k = e.key;
        const own = () => { e.preventDefault(); e.stopImmediatePropagation(); };
        if (k === 'Escape' || k === 'Backspace') {
            own();
            if (!back()) close();
            return;
        }
        if (e.repeat && (k === 'Enter' || k === ' ')) { own(); return; }
        if (k === 'ArrowUp' || k === 'w' || k === 'W') { own(); move(-1); return; }
        if (k === 'ArrowDown' || k === 's' || k === 'S') { own(); move(1); return; }
        if (k === 'ArrowLeft' || k === 'a' || k === 'A') { own(); if (!adjust(-1) && !stack.length) switchTab(tab - 1); return; }
        if (k === 'ArrowRight' || k === 'd' || k === 'D') { own(); if (!adjust(1) && !stack.length) switchTab(tab + 1); return; }
        if (k === 'q' || k === 'Q') { own(); switchTab(tab - 1); return; }
        if (k === 'e' || k === 'E') { own(); switchTab(tab + 1); return; }
        if (k === 'Enter' || k === ' ') { own(); activate(); return; }
        // A row's own key (C: call someone) works from the menu too.
        if (k.length === 1) {
            const i = rows.findIndex(r => r.kind === 'action' && !r.disabled && String(r.key || '').toLowerCase() === k.toLowerCase());
            if (i >= 0) { own(); sel = i; paintSel(); activate(); return; }
        }
        // Everything else (walking keys, keybinds) waits until it closes.
        own();
    }

    return { open, close, isOpen, refresh: () => render({ keepSel: true }) };
}
