// overworld/room3d/room3dSettings.js
//
// The "3D rooms" block in Monopad › Gameplay: import room zips/glbs, see what
// is stored in this browser, and assign each model to a map pin. A pin's
// model lives on the pin itself (pin.model = "idb:<id>"), so the pin editor
// and this list always agree.

import { importRoomFile, reprocessModel, PROCESS_VERSION } from './modelImporter.js';
import { room3dStore } from './room3dConfig.js';
import { sharedUnitsPerMeter } from './modelMeta.js';
import { listModels, deleteModel, updateModel, modelRef, idFromRef } from './modelStore.js';
import { suggestPin } from './autoMatch.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mb = (n) => `${(Number(n || 0) / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB`;

// deps: { getPins() -> pin[] (all maps), setPinModel(pinId, ref), describeArea(pin) -> string,
//         getSettingsRoot(), saveSettings(), onChanged(), toast(type, msg),
//         importShared(), exportShared()   shared dioramas (dioramaShare.js) }
export function mountRoom3dSettings(container, deps) {
    if (!container) return null;
    container.innerHTML = `
        <div class="dangan-r3d-actions">
            <button type="button" class="settings-small-button dangan-r3d-import">Import room models…</button>
            <input type="file" class="dangan-r3d-file" accept=".zip,.glb" multiple hidden />
            <button type="button" class="settings-small-button dangan-r3d-game" title="Read rooms straight from your own copy of Trigger Happy Havoc, Goodbye Despair or Killing Harmony (pick dr1_data.wad, dr2_data.wad or data/win/partition_data_win.cpk from the game's Steam folder)">Import from game…</button>
            <input type="file" class="dangan-r3d-game-file" accept=".wad,.cpk" hidden />
            <button type="button" class="settings-small-button dangan-r3d-share-import" title="Add a room, floor or map someone else exported (.diorama.zip)">Import shared diorama…</button>
            <button type="button" class="settings-small-button dangan-r3d-share-export" title="Pack a room, floor or map with its models and doors into one file to share">Export diorama…</button>
        </div>
        <div class="dangan-r3d-progress" hidden></div>
        <label class="dangan-r3d-slider">
            <span>World scale <b class="dangan-r3d-scale-val"></b></span>
            <input type="range" class="dangan-r3d-scale" min="0" max="4" step="0.05" />
            <span class="settings-note">Model units per metre. 0 = worked out from your models (rips of one game share a scale). Raise it if people look too big.</span>
        </label>
        <label class="dangan-r3d-slider">
            <span>Camera height <b class="dangan-r3d-cam-val"></b></span>
            <input type="range" class="dangan-r3d-cam" min="0.6" max="2.2" step="0.05" />
            <span class="settings-note">Eye height in metres. The game sits low, about 1.1 m.</span>
        </label>
        <label class="dangan-r3d-slider">
            <span>3D quality</span>
            <select class="settings-select dangan-r3d-quality">
                <option value="auto">Auto (lowers resolution while it runs slow)</option>
                <option value="high">High (sharpest)</option>
                <option value="balanced">Balanced</option>
                <option value="low">Low (fastest)</option>
            </select>
            <span class="settings-note">If walking around stutters, try Balanced or Low.</span>
        </label>
        <label class="dangan-r3d-slider">
            <span>Turn speed <b class="dangan-r3d-turn-val"></b></span>
            <input type="range" class="dangan-r3d-turn" min="0.4" max="2.5" step="0.05" />
            <span class="settings-note">How fast the mouse and arrow keys turn you in hallways.</span>
        </label>
        <label class="dangan-r3d-slider">
            <span>Earshot <b class="dangan-r3d-ear-val"></b></span>
            <input type="range" class="dangan-r3d-ear" min="2" max="20" step="0.5" />
            <span class="settings-note">Talking to someone in a 3D hallway: anyone this close (and not behind a wall) hears and can join in; everyone else is muted until you finish.</span>
        </label>
        <label class="dangan-r3d-slider">
            <span>Character size <b class="dangan-r3d-char-val"></b></span>
            <input type="range" class="dangan-r3d-char" min="0.5" max="1.6" step="0.05" />
        </label>
        <div class="dangan-r3d-list"></div>
        <div class="settings-note">Each .zip holds one room's .obj, .mtl and textures (a .glb works too). <b>Import from game…</b> reads rooms straight from your own Steam copy of Trigger Happy Havoc, Goodbye Despair or Killing Harmony: pick <code>dr1_data.wad</code>, <code>dr2_data.wad</code> or <code>data/win/partition_data_win.cpk</code> in the game's folder. Models are stored in this browser only; they don't follow you to another browser or device.</div>`;
    const $list = container.querySelector('.dangan-r3d-list');
    const $progress = container.querySelector('.dangan-r3d-progress');
    const $file = container.querySelector('.dangan-r3d-file');
    const $scale = container.querySelector('.dangan-r3d-scale');
    const $char = container.querySelector('.dangan-r3d-char');
    const $cam = container.querySelector('.dangan-r3d-cam');
    const $turn = container.querySelector('.dangan-r3d-turn');
    const $ear = container.querySelector('.dangan-r3d-ear');
    const $quality = container.querySelector('.dangan-r3d-quality');
    let autoScale = null;

    function cfg() {
        return deps.getSettingsRoot ? room3dStore(deps.getSettingsRoot()) : { worldScale: 0, charScale: 1 };
    }
    function syncSliders() {
        const c = cfg();
        $scale.value = String(c.worldScale || 0);
        container.querySelector('.dangan-r3d-scale-val').textContent = c.worldScale
            ? c.worldScale.toFixed(2)
            : `auto${autoScale ? ` (${autoScale.toFixed(2)})` : ''}`;
        $cam.value = String(c.cameraHeight || 1.1);
        container.querySelector('.dangan-r3d-cam-val').textContent = `${(c.cameraHeight || 1.1).toFixed(2)} m${c.cameraHeight ? '' : ' (default)'}`;
        $turn.value = String(c.turnSpeed || 1);
        container.querySelector('.dangan-r3d-turn-val').textContent = `${Math.round((c.turnSpeed || 1) * 100)}%`;
        $quality.value = c.quality || 'auto';
        $ear.value = String(c.earshotM || 6);
        container.querySelector('.dangan-r3d-ear-val').textContent = `${(c.earshotM || 6).toFixed(1)} m`;
        $char.value = String(c.charScale || 1);
        container.querySelector('.dangan-r3d-char-val').textContent = `${Math.round((c.charScale || 1) * 100)}%`;
        for (const el of [$scale, $cam, $turn, $ear, $char]) {
            const min = Number(el.min), max = Number(el.max);
            el.style.setProperty('--fill', `${((Number(el.value) - min) / (max - min)) * 100}%`);
        }
    }
    $scale.addEventListener('input', () => { cfg().worldScale = Number($scale.value) || 0; syncSliders(); });
    $char.addEventListener('input', () => { cfg().charScale = Number($char.value) || 1; syncSliders(); });
    $cam.addEventListener('input', () => { const v = Number($cam.value) || 0; cfg().cameraHeight = Math.abs(v - 1.1) < 0.001 ? 0 : v; syncSliders(); });
    $turn.addEventListener('input', () => { cfg().turnSpeed = Number($turn.value) || 1; syncSliders(); });
    $ear.addEventListener('input', () => { cfg().earshotM = Number($ear.value) || 6; syncSliders(); });
    $quality.addEventListener('change', () => { cfg().quality = $quality.value; });
    for (const el of [$scale, $char, $cam, $turn, $ear, $quality]) {
        el.addEventListener('change', () => { deps.saveSettings?.(); deps.onChanged?.(); });
    }

    function roomPins() {
        return (deps.getPins() || []).filter(p => p && p.type === 'room' && !p._generated);
    }

    function pinOptions(selectedId) {
        const groups = new Map();
        for (const p of roomPins()) {
            const g = deps.describeArea?.(p) || p.areaKey || 'Other';
            if (!groups.has(g)) groups.set(g, []);
            groups.get(g).push(p);
        }
        let html = `<option value="">— not used —</option>`;
        for (const [g, pins] of groups) {
            html += `<optgroup label="${esc(g)}">` + pins
                .sort((a, b) => String(a.label).localeCompare(String(b.label), undefined, { numeric: true }))
                .map(p => `<option value="${esc(p.id)}"${p.id === selectedId ? ' selected' : ''}>${esc(p.label)}${p.model && idFromRef(p.model) == null ? ' (has URL model)' : ''}</option>`)
                .join('') + `</optgroup>`;
        }
        return html;
    }

    async function render() {
        let models = [];
        try { models = (await listModels()).filter(m => m.meta?.kind !== 'courtroom'); } catch (err) {
            $list.innerHTML = `<div class="settings-note">3D rooms need IndexedDB, which this browser blocked (${esc(err.message)}).</div>`;
            return;
        }
        autoScale = sharedUnitsPerMeter(models.map(m => m.meta?.unitsPerMeter));
        syncSliders();
        if (!models.length) { $list.innerHTML = `<div class="settings-note">No room models imported yet.</div>`; return; }
        const stale = models.filter(m => (m.meta?.processVersion || 1) < PROCESS_VERSION);
        const pinByModel = new Map();
        for (const p of roomPins()) { const id = idFromRef(p.model); if (id) pinByModel.set(id, p.id); }
        const total = models.reduce((s, m) => s + (m.size || 0), 0);
        $list.innerHTML = `<div class="settings-note">${models.length} model${models.length === 1 ? '' : 's'}, ${mb(total)}.</div>`
            + (stale.length ? `<div class="dangan-r3d-stale">${stale.length} model${stale.length === 1 ? ' was' : 's were'} imported with an older version. <button type="button" class="settings-small-button dangan-r3d-reprocess">Re-process</button> <span class="settings-note">For the baked lighting, delete and import the .zip again.</span></div>` : '')
            + models.map(m => `
            <div class="dangan-r3d-row" data-id="${esc(m.id)}">
                <div class="dangan-r3d-name" title="${esc(m.fileName || '')}">${esc(m.name)} <span class="dangan-r3d-size">${mb(m.size)}</span>
                    ${(m.meta?.warnings || []).map(w => `<div class="dangan-r3d-warn">${esc(w)}</div>`).join('')}</div>
                <select class="settings-select dangan-r3d-kind" title="A hallway is walkable with WASD; a room is viewed from one spot">
                    <option value="room"${m.meta?.hallway ? '' : ' selected'}>Room</option>
                    <option value="hallway"${m.meta?.hallway ? ' selected' : ''}>Hallway</option>
                </select>
                <select class="settings-select dangan-r3d-pin" title="Map location that uses this model">${pinOptions(pinByModel.get(m.id) || '')}</select>
                <button type="button" class="settings-small-button dangan-r3d-delete" title="Delete this model">✕</button>
            </div>`).join('');
    }

    function assign(modelId, pinId) {
        const ref = modelRef(modelId);
        // A model is on at most one pin; a pin has at most one model.
        for (const p of roomPins()) if (p.model === ref && p.id !== pinId) deps.setPinModel(p.id, '');
        if (pinId) deps.setPinModel(pinId, ref);
        deps.onChanged?.();
    }

    container.querySelector('.dangan-r3d-import').addEventListener('click', () => $file.click());
    const $gameFile = container.querySelector('.dangan-r3d-game-file');
    container.querySelector('.dangan-r3d-game').addEventListener('click', () => $gameFile.click());
    $gameFile.addEventListener('change', async () => {
        const file = $gameFile.files?.[0];
        $gameFile.value = '';
        if (!file) return;
        const { openGamePicker } = await import('./gameRip/gamePicker.js');
        openGamePicker({
            file,
            pins: roomPins,
            describeArea: deps.describeArea,
            assign,
            toast: deps.toast,
            onDone: render,
        });
    });
    container.querySelector('.dangan-r3d-share-import').addEventListener('click', () => deps.importShared?.());
    container.querySelector('.dangan-r3d-share-export').addEventListener('click', () => deps.exportShared?.());
    $file.addEventListener('change', async () => {
        const files = [...($file.files || [])];
        $file.value = '';
        if (!files.length) return;
        $progress.hidden = false;
        let ok = 0;
        for (const [i, f] of files.entries()) {
            const head = `${i + 1}/${files.length} ${f.name}`;
            try {
                const rec = await importRoomFile(f, { onStage: (s) => { $progress.textContent = `${head}: ${s}…`; } });
                ok++;
                // Assign to the best-matching pin if that pin has no model yet.
                const taken = new Set(roomPins().filter(p => p.model).map(p => p.id));
                const pin = suggestPin(rec.name, roomPins().filter(p => !p.model), taken);
                if (pin) assign(rec.id, pin.id);
                if (rec.warnings?.length) deps.toast?.('warning', `${f.name}: ${rec.warnings.join('; ')}`);
            } catch (err) {
                console.warn('[3D rooms] import failed', f.name, err);
                deps.toast?.('error', `${f.name}: ${err.message || err}`);
            }
        }
        $progress.textContent = `Imported ${ok} of ${files.length}.`;
        setTimeout(() => { $progress.hidden = true; }, 4000);
        await render();
    });

    $list.addEventListener('change', async (e) => {
        const row = e.target.closest('.dangan-r3d-row');
        if (!row) return;
        const id = row.dataset.id;
        if (e.target.classList.contains('dangan-r3d-pin')) {
            assign(id, e.target.value);
            await render();
        } else if (e.target.classList.contains('dangan-r3d-kind')) {
            const rec = await updateModel(id, {}).catch(() => null);
            if (rec) await updateModel(id, { meta: { ...rec.meta, hallway: e.target.value === 'hallway' } });
            deps.onChanged?.();
        }
    });
    $list.addEventListener('click', async (e) => {
        if (e.target.closest('.dangan-r3d-reprocess')) {
            const models = (await listModels()).filter(m => m.meta?.kind !== 'courtroom' && (m.meta?.processVersion || 1) < PROCESS_VERSION);
            $progress.hidden = false;
            for (const [i, m] of models.entries()) {
                try {
                    await reprocessModel(m.id, { onStage: (st) => { $progress.textContent = `${i + 1}/${models.length} ${m.name}: ${st}…`; } });
                } catch (err) {
                    deps.toast?.('error', `${m.name}: ${err.message || err}`);
                }
            }
            $progress.textContent = 'Done.';
            setTimeout(() => { $progress.hidden = true; }, 3000);
            deps.onChanged?.();
            await render();
            return;
        }
        const btn = e.target.closest('.dangan-r3d-delete');
        if (!btn) return;
        const row = btn.closest('.dangan-r3d-row');
        const name = row.querySelector('.dangan-r3d-name')?.firstChild?.textContent?.trim();
        if (!window.confirm(`Delete the 3D model "${name}" from this browser?`)) return;
        assign(row.dataset.id, '');
        await deleteModel(row.dataset.id);
        await render();
    });

    render();
    return { render };
}
