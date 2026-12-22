// overworld/room3d/gameRip/gamePicker.js
//
// "Import from game…": the player picks dr1_data.wad or dr2_data.wad
// (Trigger Happy Havoc, Goodbye Despair) or partition_data_win.cpk
// (Killing Harmony) from their own Steam install, this dialog lists the rooms inside, and the
// chosen ones go through the usual importer. Nothing leaves the browser.
// Reuses the map's modal styling (as the diorama share dialogs do).

import { scanGameArchive, loadRoom, assembleRoom, describeArchive, describeRoom, roomFileBytes } from './rip.js';
import { suggestPin } from '../autoMatch.js';
import { openRoomViewer, closeRoomViewer, PREVIEW_TEXTURE_SIZE } from './roomViewer.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function modal(html) {
    document.querySelector('.dangan-grip-modal')?.remove();
    const el = document.createElement('div');
    el.className = 'map-create-area-modal dangan-grip-modal';
    el.innerHTML = `<div class="map-create-area-box dangan-grip-box" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(el);
    el.addEventListener('click', (e) => { if (e.target === el && !el.dataset.busy) close(el); });
    el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape' && !el.dataset.busy) close(el);
    });
    return el;
}

function close(el) {
    if (!el.isConnected) return;
    el.remove();
    try { el._onClose?.(); } catch (e) { console.warn('[3D rooms] after closing the game picker', e); }
    closeRoomViewer();
}

async function threeParts() {
    const [{ loadThree }, { roomToGroup }] = await Promise.all([
        import('../../../vfx/threeLoader.js'),
        import('./toThree.js'),
    ]);
    const { THREE } = await loadThree();
    return { THREE, roomToGroup };
}

function download(name, data, type = 'text/plain') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// deps: { file, pins() -> room pins, describeArea(pin), assign(modelId, pinId),
//         toast(type, msg), onDone() after an import, onClose() once closed }
export async function openGamePicker(deps) {
    const { file } = deps;
    const el = modal(`
        <div class="map-create-area-title">ROOMS FROM YOUR GAME</div>
        <div class="dangan-grip-status">Reading ${esc(file.name)}…</div>`);
    el._onClose = deps.onClose;
    el.dataset.busy = '1';
    let scan;
    try {
        scan = await scanGameArchive(file);
    } catch (err) {
        delete el.dataset.busy;
        el.querySelector('.dangan-grip-status').innerHTML = `Couldn't read ${esc(file.name)}: ${esc(err?.message || err)}<br><br>Pick <b>dr1_data.wad</b> (Trigger Happy Havoc) or <b>dr2_data.wad</b> (Goodbye Despair) from the game's folder in <code>steamapps/common</code>, or <b>data/win/partition_data_win.cpk</b> (Killing Harmony).`;
        el.querySelector('.dangan-grip-box').insertAdjacentHTML('beforeend', `<div class="map-create-area-actions"><button class="map-create-area-cancel" type="button" data-grip="cancel">CLOSE</button></div>`);
        el.addEventListener('click', (e) => { if (e.target.closest('[data-grip="cancel"]')) close(el); });
        return;
    }
    delete el.dataset.busy;

    const pins = (deps.pins?.() || []).filter(p => !p.model);
    const taken = new Set();
    const pinFor = new Map();
    for (const room of scan.rooms.filter(r => r.known)) {
        const pin = suggestPin(room.name, pins, taken);
        if (pin) { taken.add(pin.id); pinFor.set(room.pak, pin.id); }
    }
    const pinOptions = (selected) => {
        const groups = new Map();
        for (const p of deps.pins?.() || []) {
            const g = deps.describeArea?.(p) || p.areaKey || 'Other';
            if (!groups.has(g)) groups.set(g, []);
            groups.get(g).push(p);
        }
        let html = `<option value="">— don't assign —</option>`;
        for (const [g, list] of groups) {
            html += `<optgroup label="${esc(g)}">${list.sort((a, b) => String(a.label).localeCompare(String(b.label), undefined, { numeric: true }))
                .map(p => `<option value="${esc(p.id)}"${p.id === selected ? ' selected' : ''}>${esc(p.label)}${p.model ? ' (has a model)' : ''}</option>`).join('')}</optgroup>`;
        }
        return html;
    };

    const box = el.querySelector('.dangan-grip-box');
    box.innerHTML = `
        <div class="map-create-area-title">ROOMS FROM ${esc(scan.title.toUpperCase())}</div>
        <div class="map-create-area-confirm-text">${scan.rooms.length} rooms in <strong>${esc(file.name)}</strong>. Tick the ones to import. Named rooms are best guesses; <b>PREVIEW</b> shows a room before you import it. Everything is read here in your browser from your own copy of the game.</div>
        <div class="dangan-grip-tools">
            <label><input type="checkbox" class="dangan-grip-known"> Only named rooms</label>
            <button type="button" class="settings-small-button" data-grip="all">Tick all shown</button>
            <button type="button" class="settings-small-button" data-grip="none">Untick all</button>
        </div>
        <div class="dangan-grip-list">${scan.rooms.map((r) => `
            <div class="dangan-grip-row${r.known ? ' is-known' : ''}" data-pak="${esc(r.pak)}">
                <input type="checkbox" class="dangan-grip-pick" title="Import this room"${pinFor.has(r.pak) ? ' checked' : ''}>
                <div class="dangan-grip-main">
                    <input type="text" class="dangan-grip-name" value="${esc(r.name || r.pak)}" maxlength="80" aria-label="Name for ${esc(r.pak)}">
                    <small>${esc(r.pak)}${r.known ? ' · best guess' : ''}${r.hint.length ? ` · ${esc(r.hint.join(', '))}` : ''} · ${(r.size / 1048576).toFixed(1)} MB</small>
                    <div class="dangan-grip-parts" hidden></div>
                </div>
                <div class="dangan-grip-side">
                    <select class="settings-select dangan-grip-pin" aria-label="Map room for ${esc(r.pak)}">${pinOptions(pinFor.get(r.pak) || '')}</select>
                    <div class="dangan-grip-btns">
                        <button type="button" class="settings-small-button" data-grip="preview">Preview</button>
                        <button type="button" class="settings-small-button" data-grip="parts">Parts…</button>
                        <button type="button" class="settings-small-button" data-grip="details" title="A text file with everything the reader makes of this room: every part, mesh, texture and setting, as names and numbers">Details</button>
                        <button type="button" class="settings-small-button" data-grip="files" title="Save this room's own file from the archive, to share privately if a room needs a closer look. It is game data: please don't post it publicly">Save file</button>
                    </div>
                </div>
            </div>`).join('')}
        </div>
        <div class="dangan-grip-status" hidden></div>
        <div class="map-create-area-actions">
            <button class="map-create-area-save" type="button" data-grip="import">IMPORT</button>
            <button class="map-create-area-cancel" type="button" data-grip="report" title="A text file listing the archive's rooms and what the reader made of each, to send along if a room comes out wrong">SAVE REPORT</button>
            <button class="map-create-area-cancel" type="button" data-grip="cancel">CLOSE</button>
        </div>`;
    const $status = box.querySelector('.dangan-grip-status');
    const say = (t) => { $status.hidden = !t; $status.textContent = t || ''; };
    const roomOf = (row) => scan.rooms.find(r => r.pak === row.dataset.pak);
    const loaded = new Map();
    const load = async (room) => {
        if (!loaded.has(room.pak)) loaded.set(room.pak, await loadRoom(file, scan, room));
        // Keep a handful in memory; paks are a few MB each.
        if (loaded.size > (scan.cacheRooms || 12)) loaded.delete(loaded.keys().next().value);
        return loaded.get(room.pak);
    };
    const chosenParts = (row, data) => {
        const boxes = row.querySelectorAll('.dangan-grip-part');
        if (!boxes.length) return data.parts.filter(p => p.base).map(p => p.index);
        return [...boxes].filter(b => b.checked).map(b => Number(b.value));
    };
    const updateCount = () => {
        const n = box.querySelectorAll('.dangan-grip-pick:checked').length;
        box.querySelector('[data-grip="import"]').textContent = n ? `IMPORT ${n}` : 'IMPORT';
    };
    updateCount();

    const setBusy = (on) => {
        if (on) el.dataset.busy = '1'; else delete el.dataset.busy;
        box.querySelectorAll('button, input, select').forEach(b => { b.disabled = on || !!b.dataset.locked; });
    };

    box.querySelector('.dangan-grip-known').addEventListener('change', (e) => {
        box.querySelectorAll('.dangan-grip-row').forEach(row => { row.hidden = e.target.checked && !row.classList.contains('is-known'); });
    });
    box.addEventListener('change', (e) => {
        if (e.target.classList.contains('dangan-grip-pick')) updateCount();
        if (e.target.classList.contains('dangan-grip-pin') && e.target.value) {
            const row = e.target.closest('.dangan-grip-row');
            row.querySelector('.dangan-grip-pick').checked = true;
            updateCount();
        }
    });

    box.addEventListener('click', async (e) => {
        const act = e.target.closest('[data-grip]')?.dataset.grip;
        if (!act || el.dataset.busy) return;
        const row = e.target.closest('.dangan-grip-row');
        if (act === 'cancel') { close(el); return; }
        if (act === 'all' || act === 'none') {
            box.querySelectorAll('.dangan-grip-row').forEach(r => { if (!r.hidden) r.querySelector('.dangan-grip-pick').checked = act === 'all'; });
            updateCount();
            return;
        }
        if (act === 'parts' && row) {
            const $parts = row.querySelector('.dangan-grip-parts');
            if (!$parts.hidden) { $parts.hidden = true; return; }
            setBusy(true); say(`Reading ${row.dataset.pak}…`);
            try {
                const data = await load(roomOf(row));
                if (!$parts.childElementCount) {
                    $parts.innerHTML = data.parts.map(p => `
                        <label title="${esc(p.error || '')}"><input type="checkbox" class="dangan-grip-part" value="${p.index}"${p.base && p.model ? ' checked' : ''}${p.model ? '' : ' disabled data-locked="1"'}>
                        ${esc(p.fileName)}${p.model ? ` <small>${p.model.stats.triangles} tris</small>` : ' <small>(unreadable)</small>'}</label>`).join('')
                        + `<div class="settings-note">${esc(scan.partsNote || 'Parts with letters after the number are usually later states of the room (a broken door, an event); they start unticked.')}</div>`;
                }
                $parts.hidden = false;
                say('');
            } catch (err) { say(`${row.dataset.pak}: ${err?.message || err}`); }
            setBusy(false);
            return;
        }
        if (act === 'preview' && row) {
            setBusy(true); say(`Drawing ${row.dataset.pak}…`);
            try {
                const data = await load(roomOf(row));
                const assembled = assembleRoom(data, chosenParts(row, data), { previewSize: PREVIEW_TEXTURE_SIZE });
                const { THREE } = await threeParts();
                const name = row.querySelector('.dangan-grip-name').value.trim() || row.dataset.pak;
                openRoomViewer({
                    THREE, assembled, title: name,
                    subtitle: `${row.dataset.pak} · ${assembled.stats.parts} part${assembled.stats.parts === 1 ? '' : 's'}`,
                    onClose: () => row.querySelector('[data-grip="preview"]')?.focus(),
                });
                say(assembled.warnings.length ? `${row.dataset.pak}: ${assembled.warnings.join(' · ')}` : '');
            } catch (err) { say(`${row.dataset.pak}: ${err?.message || err}`); }
            setBusy(false);
            return;
        }
        if (act === 'details' && row) {
            setBusy(true); say(`Checking ${row.dataset.pak}…`);
            try {
                const text = await describeRoom(file, scan, roomOf(row));
                download(`${scan.game}-${row.dataset.pak.split('/').pop()}-details.txt`, text);
                say('Details saved. They list names and numbers only.');
            } catch (err) { say(`${row.dataset.pak}: ${err?.message || err}`); }
            setBusy(false);
            return;
        }
        if (act === 'files' && row) {
            setBusy(true); say(`Reading ${row.dataset.pak}…`);
            try {
                const { name, bytes } = await roomFileBytes(file, scan, roomOf(row));
                download(name, bytes, 'application/octet-stream');
                say(`Saved ${name}. It's game data from your copy: share it privately only.`);
            } catch (err) { say(`${row.dataset.pak}: ${err?.message || err}`); }
            setBusy(false);
            return;
        }
        if (act === 'report') {
            setBusy(true);
            try {
                const text = await describeArchive(file, { onProgress: (i, n, pak) => say(`Checking ${pak} (${i}/${n})…`) });
                download(`${scan.game}-rooms-report.txt`, text);
                say('Report saved. It lists file names and counts only.');
            } catch (err) { say(`Couldn't make the report: ${err?.message || err}`); }
            setBusy(false);
            return;
        }
        if (act === 'import') {
            const rows = [...box.querySelectorAll('.dangan-grip-row')].filter(r => r.querySelector('.dangan-grip-pick').checked);
            if (!rows.length) { say('Tick at least one room.'); return; }
            setBusy(true);
            let ok = 0;
            const problems = [];
            const [{ THREE, roomToGroup }, { importRoomGroup }] = await Promise.all([threeParts(), import('../modelImporter.js')]);
            for (const [i, r] of rows.entries()) {
                const room = roomOf(r);
                const name = r.querySelector('.dangan-grip-name').value.trim() || room.pak;
                const head = `${i + 1}/${rows.length} ${name}`;
                try {
                    say(`${head}: reading…`);
                    const data = await load(room);
                    const assembled = assembleRoom(data, chosenParts(r, data));
                    const group = await roomToGroup(THREE, assembled);
                    const rec = await importRoomGroup(THREE, group, {
                        name,
                        fileName: room.fileName || `${scan.game}/${room.pak}.pak`,
                        source: 'game',
                        gain: 1,
                        warnings: assembled.warnings.slice(0, 4),
                        hallway: room.known ? room.hallway : undefined,
                        onStage: (s) => say(`${head}: ${s}…`),
                    });
                    const pinId = r.querySelector('.dangan-grip-pin').value;
                    if (pinId) deps.assign?.(rec.id, pinId);
                    ok++;
                    r.querySelector('.dangan-grip-pick').checked = false;
                    r.classList.add('is-done');
                } catch (err) {
                    console.warn('[3D rooms] game import failed', room.pak, err);
                    problems.push(`${name}: ${err?.message || err}`);
                }
            }
            setBusy(false);
            updateCount();
            await deps.onDone?.();
            say(`Imported ${ok} of ${rows.length}.${problems.length ? ` ${problems.join(' · ')}` : ''}`);
            if (ok) deps.toast?.('success', `${ok} room${ok === 1 ? '' : 's'} imported from ${scan.title}.`);
        }
    });
    return el;
}
