// overworld/room3d/gameRip/imagePicker.js
//
// "FROM GAME…" next to a map floor's UPLOAD IMAGE: search the player's own
// game archive (dr1_data.wad, dr2_data.wad, partition_data_win.cpk, or their
// language/resident siblings) for pictures, show them as thumbnails as they
// turn up, and hand the chosen one back as a PNG data URL. Nothing leaves the
// browser. Searches carry on where they stopped if the picker is reopened
// on the same file in this session.

import { listImageSources, readSourceImages, readGameImage } from './gameImages.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const THUMB = 120;
const MIN_SIDE = 32;
const BATCH = 150;   // pause after this many pictures; Continue carries on
const SLICE_MS = 12; // give the page back this often while searching

let lastFile = null;
const searches = new WeakMap(); // File -> { scan, images, next, error, pauseAt }

function chooseFile(then) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.wad,.cpk';
    input.addEventListener('change', () => { const f = input.files?.[0]; if (f) then(f); });
    input.click();
}

function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// Decoded picture -> canvas at full size.
async function toCanvas(d) {
    const c = document.createElement('canvas');
    if (d.png) {
        const bmp = await createImageBitmap(new Blob([d.png], { type: 'image/png' }));
        c.width = bmp.width; c.height = bmp.height;
        c.getContext('2d').drawImage(bmp, 0, 0);
        bmp.close?.();
    } else {
        c.width = d.width; c.height = d.height;
        c.getContext('2d').putImageData(new ImageData(d.data, d.width, d.height), 0, 0);
    }
    return c;
}

// Decoded picture -> small canvas, without a full-size canvas in between.
async function thumbOf(d, max) {
    const w = d.width || 1, h = d.height || 1;
    const k = Math.min(1, max / Math.max(w, h));
    const tw = Math.max(1, Math.round(w * k)), th = Math.max(1, Math.round(h * k));
    const src = d.png ? new Blob([d.png], { type: 'image/png' }) : new ImageData(d.data, d.width, d.height);
    const bmp = await createImageBitmap(src, { resizeWidth: tw, resizeHeight: th, resizeQuality: 'medium' });
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close?.();
    return c;
}

const isBig = (img) => Math.max(img.width, img.height) >= 256 && Math.min(img.width, img.height) >= 128;

// deps: { onPick(dataUrl, label), toast?(type, msg) }. Call from a click.
export function pickGamePicture(deps) {
    if (lastFile) openImagePicker(lastFile, deps);
    else chooseFile((f) => openImagePicker(f, deps));
}

export async function openImagePicker(file, deps) {
    lastFile = file;
    document.querySelector('.dangan-gimg-modal')?.remove();
    const el = document.createElement('div');
    el.className = 'map-create-area-modal dangan-gimg-modal';
    el.innerHTML = `<div class="map-create-area-box dangan-grip-box dangan-gimg-box" role="dialog" aria-modal="true">
        <div class="map-create-area-title">MAP PICTURES FROM YOUR GAME</div>
        <div class="dangan-grip-status">Reading ${esc(file.name)}…</div></div>`;
    document.body.appendChild(el);
    const box = el.querySelector('.dangan-gimg-box');
    let running = false, closed = false;
    const close = () => { closed = true; running = false; el.remove(); };
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });

    let search = searches.get(file);
    if (!search) {
        search = { scan: null, images: [], next: 0 };
        try { search.scan = await listImageSources(file); }
        catch (err) {
            box.querySelector('.dangan-grip-status').innerHTML = `Couldn't read ${esc(file.name)}: ${esc(err?.message || err)}<br><br>Pick <b>dr1_data.wad</b> or <b>dr2_data.wad</b> (or their <b>_us</b> language archives) from the game's folder in <code>steamapps/common</code>, or a <b>.cpk</b> from Killing Harmony's <code>data/win</code>.`;
            box.insertAdjacentHTML('beforeend', `<div class="map-create-area-actions"><button class="map-create-area-save" type="button" data-gimg="file">PICK ANOTHER FILE…</button><button class="map-create-area-cancel" type="button" data-gimg="cancel">CLOSE</button></div>`);
            box.addEventListener('click', (e) => {
                const act = e.target.closest('[data-gimg]')?.dataset.gimg;
                if (act === 'cancel') close();
                if (act === 'file') chooseFile((f) => { close(); openImagePicker(f, deps); });
            });
            lastFile = null;
            return;
        }
        searches.set(file, search);
    }
    const { scan } = search;

    box.innerHTML = `
        <div class="map-create-area-title">MAP PICTURES FROM ${esc(scan.title.toUpperCase())}</div>
        <div class="map-create-area-confirm-text">Searching <strong>${esc(file.name)}</strong> for pictures, likely map files first. The map screens may come in pieces (an outline here, labels there); pick the one that suits the floor. Everything is read here in your browser from your own copy of the game.</div>
        <div class="dangan-grip-tools">
            <input type="search" class="map-create-area-input dangan-gimg-filter" placeholder="Filter by file name…" aria-label="Filter by file name">
            <label title="Packs whose names look like interface art (flash, menus, CGs…), after the map-looking ones"><input type="checkbox" class="dangan-gimg-ui"> Also interface art</label>
            <label title="Every pack in the archive, 3D room textures included. Slow."><input type="checkbox" class="dangan-gimg-all"> Everything (slow)</label>
            <label><input type="checkbox" class="dangan-gimg-small"> Show small pictures</label>
            <button type="button" class="settings-small-button" data-gimg="toggle">Stop</button>
            <button type="button" class="settings-small-button" data-gimg="file">Change file…</button>
        </div>
        <div class="dangan-grip-status dangan-gimg-progress"></div>
        <div class="dangan-gimg-grid" role="listbox" aria-label="Pictures"></div>
        <div class="dangan-gimg-chosen" hidden>
            <div class="dangan-gimg-view"></div>
            <small class="dangan-gimg-name"></small>
        </div>
        <div class="map-create-area-actions">
            <button class="map-create-area-save" type="button" data-gimg="use" disabled>USE THIS PICTURE</button>
            <button class="map-create-area-cancel" type="button" data-gimg="list" title="A text file listing the pictures found so far and where each is, to send along so map files can be found by name later">SAVE LIST</button>
            <button class="map-create-area-cancel" type="button" data-gimg="cancel">CLOSE</button>
        </div>`;
    const grid = box.querySelector('.dangan-gimg-grid');
    const progress = box.querySelector('.dangan-gimg-progress');
    const $filter = box.querySelector('.dangan-gimg-filter');
    const $small = box.querySelector('.dangan-gimg-small');
    const $toggle = box.querySelector('[data-gimg="toggle"]');
    const $use = box.querySelector('[data-gimg="use"]');
    const $ui = box.querySelector('.dangan-gimg-ui');
    const $all = box.querySelector('.dangan-gimg-all');
    // Sources are sorted by priority, so each scope is a prefix of the list:
    // 0 map-looking names, 1 interface art, 2-3 everything else.
    search.scope ??= 0;
    $ui.checked = search.scope >= 1;
    $all.checked = search.scope >= 3;
    const limit = () => {
        let n = 0;
        while (n < scan.sources.length && scan.sources[n].priority <= search.scope) n++;
        return n;
    };
    search.pauseAt ??= BATCH;
    let chosen = null; // { img, canvas }

    const shows = (img) => {
        const q = $filter.value.trim().toLowerCase();
        return (!q || img.label.toLowerCase().includes(q) || img.ref.path.toLowerCase().includes(q)) && ($small.checked || isBig(img));
    };
    const tileFor = (img, i) => {
        const t = document.createElement('button');
        t.type = 'button';
        t.className = 'dangan-gimg-tile';
        t.dataset.i = String(i);
        t.title = `${img.ref.path}${img.ref.at.length ? ' › ' + img.ref.at.join(' › ') : ''}`;
        t.hidden = !shows(img);
        if (img.thumb) t.appendChild(img.thumb);
        else t.insertAdjacentHTML('beforeend', '<i class="dangan-gimg-nothumb">small</i>');
        t.insertAdjacentHTML('beforeend', `<span>${img.width}×${img.height}</span><small>${esc(img.label)}</small>`);
        return t;
    };
    const updateCount = () => {
        const shown = grid.querySelectorAll('.dangan-gimg-tile:not([hidden])').length;
        const n = search.images.length, total = limit(), all = scan.sources.length;
        const doneAll = search.next >= total;
        const scope = total < all ? ` (${total} of the archive's ${all} files are in scope; tick a box above to search more)` : '';
        const where = doneAll ? `Searched all ${total} files${scope}.`
            : running ? `Searching ${scan.sources[search.next]?.path.split('/').pop() || ''} (${search.next + 1}/${total})…`
            : `Paused at ${search.next}/${total} files; Continue searches on.`;
        progress.textContent = `${where} ${n} picture${n === 1 ? '' : 's'} found${shown !== n ? `, ${shown} shown` : ''}.${search.error ? ' ' + search.error : ''}`;
        $toggle.textContent = doneAll ? 'Done' : running ? 'Stop' : 'Continue';
        $toggle.disabled = doneAll;
    };
    search.images.forEach((img, i) => grid.appendChild(tileFor(img, i)));

    async function run() {
        if (running) return;
        running = true;
        updateCount();
        let sliceStart = performance.now();
        let pending = document.createDocumentFragment();
        const flush = () => { if (pending.childNodes.length) { grid.appendChild(pending); pending = document.createDocumentFragment(); } };
        const breathe = async () => {
            if (performance.now() - sliceStart < SLICE_MS) return;
            flush();
            updateCount();
            await new Promise(r => setTimeout(r, 0));
            sliceStart = performance.now();
        };
        while (running && !closed && search.next < limit()) {
            const source = scan.sources[search.next];
            try {
                const found = await readSourceImages(file, scan, source);
                for (const p of found) {
                    if (closed) return;
                    if (Math.min(p.width, p.height) < MIN_SIDE) continue;
                    // Small pictures are listed by name only; nothing is decoded for them.
                    let thumb = null;
                    if (isBig(p)) {
                        try { thumb = await thumbOf(await p.decode(), THUMB); } catch { continue; }
                    }
                    // Keep only the thumbnail and where to find the picture again.
                    const img = { ref: p.ref, label: p.label, width: p.width, height: p.height, thumb };
                    search.images.push(img);
                    if (thumb) search.bigCount = (search.bigCount || 0) + 1;
                    pending.appendChild(tileFor(img, search.images.length - 1));
                    await breathe();
                }
            } catch (err) {
                search.error = `(${source.path.split('/').pop()}: ${err?.message || err})`;
            }
            search.next++;
            await breathe();
            if ((search.bigCount || 0) >= search.pauseAt) {
                search.pauseAt += BATCH;
                running = false;
            }
        }
        flush();
        running = false;
        if (!closed) updateCount();
    }

    const refilter = () => {
        grid.querySelectorAll('.dangan-gimg-tile').forEach(t => { t.hidden = !shows(search.images[Number(t.dataset.i)]); });
        updateCount();
    };
    $filter.addEventListener('input', refilter);
    $small.addEventListener('change', refilter);
    const rescope = () => {
        search.scope = $all.checked ? 3 : $ui.checked ? 1 : 0;
        if ($all.checked) $ui.checked = true;
        updateCount();
        if (!running && search.next < limit()) run();
    };
    $ui.addEventListener('change', () => { if (!$ui.checked) $all.checked = false; rescope(); });
    $all.addEventListener('change', rescope);

    box.addEventListener('click', async (e) => {
        const tile = e.target.closest('.dangan-gimg-tile');
        if (tile) {
            grid.querySelectorAll('.is-chosen').forEach(t => t.classList.remove('is-chosen'));
            tile.classList.add('is-chosen');
            const img = search.images[Number(tile.dataset.i)];
            const $chosen = box.querySelector('.dangan-gimg-chosen');
            const $view = box.querySelector('.dangan-gimg-view');
            $chosen.hidden = false;
            $view.textContent = 'Loading…';
            box.querySelector('.dangan-gimg-name').textContent = `${img.ref.path}${img.ref.at.length ? ' › ' + img.ref.at.join(' › ') : ''} · ${img.width}×${img.height}`;
            $use.disabled = true;
            chosen = null;
            try {
                const canvas = await toCanvas(await readGameImage(file, scan, img.ref));
                if (!tile.classList.contains('is-chosen')) return;
                chosen = { img, canvas };
                $view.textContent = '';
                $view.appendChild(canvas);
                $use.disabled = false;
            } catch (err) { $view.textContent = `Couldn't read it: ${err?.message || err}`; }
            return;
        }
        const act = e.target.closest('[data-gimg]')?.dataset.gimg;
        if (!act) return;
        if (act === 'cancel') close();
        else if (act === 'toggle') {
            if (running) { running = false; updateCount(); }
            else { search.pauseAt = Math.max(search.pauseAt, (search.bigCount || 0) + BATCH); run(); }
        }
        else if (act === 'file') chooseFile((f) => { close(); openImagePicker(f, deps); });
        else if (act === 'list') {
            const lines = [`${scan.title} — ${file.name}, ${scan.kind}, searched ${search.next} of ${scan.sources.length} files, ${search.images.length} pictures`, ''];
            for (const img of search.images) lines.push(`${img.ref.path}${img.ref.at.length ? '  ' + img.ref.at.join(' / ') : ''}  ${img.width}x${img.height}`);
            download(`${scan.game}-pictures.txt`, lines.join('\n'));
        } else if (act === 'use' && chosen) {
            const url = chosen.canvas.toDataURL('image/png');
            const label = chosen.img.label;
            close();
            try { deps.onPick?.(url, label); } catch (err) { console.warn('[Map] game picture', err); }
        }
    });

    updateCount();
    run();
}
