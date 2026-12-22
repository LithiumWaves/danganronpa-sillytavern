// overworld/room3d/dioramaShareUi.js
//
// The two small dialogs for shared dioramas: EXPORT (a room, a floor or the
// whole map) and IMPORT (pick a file, see what's in it, choose where it
// goes). They reuse the map's "create area" modal styling. Everything shown
// from a pack goes through esc().

import { PACK_EXTENSION } from './dioramaPack.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function modal(html) {
    document.querySelector('.dangan-share-modal')?.remove();
    const el = document.createElement('div');
    el.className = 'map-create-area-modal dangan-share-modal';
    el.innerHTML = `<div class="map-create-area-box dangan-share-box" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el && !el.dataset.busy) el.remove(); });
    // Keys stay in the dialog (the diorama listens on the window).
    el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape' && !el.dataset.busy) el.remove();
    });
    return el;
}

// choices: { room: { label } | null, floor: { label } | null, map: { label } | null }
// run(kind, onStage) -> Promise<{ fileName, warnings }>
export function openExportDialog({ choices, run, toast }) {
    const opt = (kind, title, sub) => (choices[kind] ? `
        <label class="dangan-share-choice">
            <input type="radio" name="dangan-share-kind" value="${kind}">
            <span><b>${esc(title)}</b><small>${esc(sub)}</small></span>
        </label>` : '');
    const el = modal(`
        <div class="map-create-area-title">EXPORT A DIORAMA</div>
        <div class="map-create-area-confirm-text">Packs your 3D setup into one <strong>${PACK_EXTENSION}</strong> file that someone else can import: the models, floor pictures, rooms, doors, walls, ceilings and map matching. Characters, chats and saves are never included.</div>
        <div class="dangan-share-choices">
            ${opt('room', 'THIS ROOM', choices.room?.label || '')}
            ${opt('floor', 'THIS FLOOR', choices.floor?.label || '')}
            ${opt('map', 'THE WHOLE MAP', choices.map?.label || '')}
        </div>
        <div class="dangan-share-progress" hidden></div>
        <div class="map-create-area-actions">
            <button class="map-create-area-save" type="button" data-share="go">EXPORT</button>
            <button class="map-create-area-cancel" type="button" data-share="cancel">CANCEL</button>
        </div>`);
    const first = el.querySelector('input[name="dangan-share-kind"]');
    if (first) first.checked = true;
    const $progress = el.querySelector('.dangan-share-progress');
    el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-share]')?.dataset.share;
        if (a === 'cancel' && !el.dataset.busy) el.remove();
        if (a !== 'go' || el.dataset.busy) return;
        const kind = el.querySelector('input[name="dangan-share-kind"]:checked')?.value;
        if (!kind) return;
        el.dataset.busy = '1';
        el.querySelectorAll('button, input').forEach(b => { b.disabled = true; });
        $progress.hidden = false;
        try {
            const res = await run(kind, (s) => { $progress.textContent = `${s}…`; });
            el.remove();
            toast?.('success', `Saved ${res.fileName}.${res.warnings?.length ? ` ${res.warnings.join(' · ')}` : ''}`);
        } catch (err) {
            console.warn('[3D diorama] export failed', err);
            delete el.dataset.busy;
            el.querySelectorAll('button, input').forEach(b => { b.disabled = false; });
            $progress.textContent = `Couldn't export: ${err?.message || err}`;
        }
    });
    return el;
}

// deps:
//   read(file) -> Promise<{ pack, files, summary }>
//   targets(pack) -> { merge: { key, label } | null, rooms: [{ id, label, group, suggested }] }
//   install(read, { mode, targetKey, targetPinId }, onStage) -> Promise<{ text }>
//   toast(type, msg)
export function openImportDialog(deps) {
    const el = modal(`
        <div class="map-create-area-title">IMPORT A SHARED DIORAMA</div>
        <div class="map-create-area-confirm-text">Pick a <strong>${PACK_EXTENSION}</strong> file someone exported. It's checked before anything is added: only its models, pictures and room setups are read, nothing in it can run.</div>
        <label class="map-create-area-upload-label">
            <span class="map-create-area-upload-text">CHOOSE FILE…</span>
            <input type="file" class="dangan-share-file" accept=".zip,application/zip" hidden>
        </label>
        <div class="dangan-share-info"></div>
        <div class="dangan-share-progress" hidden></div>
        <div class="map-create-area-actions">
            <button class="map-create-area-save" type="button" data-share="go" disabled>IMPORT</button>
            <button class="map-create-area-cancel" type="button" data-share="cancel">CANCEL</button>
        </div>`);
    const $info = el.querySelector('.dangan-share-info');
    const $progress = el.querySelector('.dangan-share-progress');
    const $go = el.querySelector('[data-share="go"]');
    let read = null;

    el.querySelector('.dangan-share-file').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        read = null;
        $go.disabled = true;
        $info.innerHTML = `<div class="map-create-area-hint">Checking ${esc(file.name)}…</div>`;
        try {
            read = await deps.read(file);
        } catch (err) {
            $info.innerHTML = `<div class="dangan-share-error">Can't use ${esc(file.name)}: ${esc(err?.message || err)}</div>`;
            return;
        }
        const { pack, summary } = read;
        const t = deps.targets(pack);
        const roomOpts = t.rooms.map(r => `<option value="${esc(r.id)}"${r.suggested ? ' selected' : ''}>${esc(r.group)} · ${esc(r.label)}</option>`).join('');
        $info.innerHTML = `
            <div class="dangan-share-summary"><b>${esc(pack.name)}</b><small>${esc(summary.text)}</small>
                <small>Rooms: ${pack.pins.slice(0, 12).map(p => esc(p.label)).join(', ')}${pack.pins.length > 12 ? '…' : ''}</small></div>
            <div class="dangan-share-choices">
                <label class="dangan-share-choice"><input type="radio" name="dangan-share-to" value="new" checked>
                    <span><b>AS A NEW MAP</b><small>Its floors and rooms become a map of their own, added to this save.</small></span></label>
                ${t.merge ? `<label class="dangan-share-choice"><input type="radio" name="dangan-share-to" value="merge">
                    <span><b>ONTO MY ${esc(t.merge.label)}</b><small>Its 3D setup goes onto the matching rooms there (replacing theirs); rooms you don't have are added.</small></span></label>` : ''}
                ${pack.kind === 'room' && roomOpts ? `<label class="dangan-share-choice"><input type="radio" name="dangan-share-to" value="room">
                    <span><b>ONTO ONE OF MY ROOMS</b><small>Its model and setup replace that room's.</small>
                    <select class="map-create-area-input dangan-share-pin">${roomOpts}</select></span></label>` : ''}
            </div>
            <div class="map-create-area-hint">Room names in it are told to the AI like your own. Only import dioramas from people you trust.</div>`;
        $go.disabled = false;
    });

    el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-share]')?.dataset.share;
        if (a === 'cancel' && !el.dataset.busy) el.remove();
        if (a !== 'go' || !read || el.dataset.busy) return;
        const mode = el.querySelector('input[name="dangan-share-to"]:checked')?.value || 'new';
        const t = deps.targets(read.pack);
        el.dataset.busy = '1';
        el.querySelectorAll('button, input, select').forEach(b => { b.disabled = true; });
        $progress.hidden = false;
        try {
            const res = await deps.install(read, {
                mode,
                targetKey: t.merge?.key || '',
                targetPinId: el.querySelector('.dangan-share-pin')?.value || '',
            }, (s) => { $progress.textContent = `${s}…`; });
            el.remove();
            deps.toast?.('success', res?.text || 'Imported.');
        } catch (err) {
            console.warn('[3D diorama] import failed', err);
            delete el.dataset.busy;
            el.querySelectorAll('button, input, select').forEach(b => { b.disabled = false; });
            $progress.textContent = `Couldn't import: ${err?.message || err}`;
        }
    });
    return el;
}
