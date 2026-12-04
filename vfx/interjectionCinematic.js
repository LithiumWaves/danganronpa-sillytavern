// vfx/interjectionCinematic.js
//
// The interjection cut-in (/interjection and the trial panel's Interjection
// button): the interjector's sprite slides in over the interjection art.
// Moved out of vfx/rebuttalShowdown.js unchanged when the showdown was
// rebuilt; it never shared anything with the showdown game itself.

import { pushSkippable, runSkippableSequence } from "../core/skip/skipRegistry.js";

const INTERJECT_STYLE_ID = 'dangan-interject-style';

export function createInterjectionCinematicRunner({ extensionFolderPath = '', getSpriteUrl = null } = {}) {
    function buildInterjectionStyles() {
        return `
        #dangan-interject-wrap {
            position: fixed;
            inset: 0;
            z-index: 2147483647;
            pointer-events: none;
            overflow: hidden;
        }
        #dangan-interject-container {
            position: absolute;
            left: 0;
            bottom: 0;
            width: 100%;
            height: 100vh;
            will-change: transform;
        }
        #dangan-interject-wrap .rs-interjection-img {
            display: block;
            width: 100%;
            height: 100%;
            object-fit: cover;
            object-position: bottom left;
        }
        #dangan-interject-wrap .rs-interjection-sprite {
            position: absolute;
            bottom: 0px;
            top: -100px;
            left: 350px;
            transform: rotate(14deg);
            height: 130vh;
            width: auto;
            object-fit: contain;
            object-position: bottom center;
            will-change: opacity;
            filter: drop-shadow(0 0 28px rgba(255,180,0,0.8)) drop-shadow(0 0 60px rgba(255,100,0,0.5));
        }
/* Dedicated 'interjection' sprite is usually a tighter head crop, so it
         * gets its own positioning + size instead of the full 130vh canvas. */
        #dangan-interject-wrap .rs-interjection-sprite.rs-interjection-sprite-dedicated {
            height: 85vh;
            top: 179px;
            left: 224px;
            transform: rotate(5deg);
        }
        `;
    }

    // timed: hold briefly and fade out on its own (AI-started rebuttals),
    // instead of waiting for a click.
    async function run({ characterName = null, timed = false } = {}) {
        if (!document.getElementById(INTERJECT_STYLE_ID)) {
            const styleEl = document.createElement('style');
            styleEl.id = INTERJECT_STYLE_ID;
            styleEl.textContent = buildInterjectionStyles();
            document.head.appendChild(styleEl);
        }

        // Tear down any previous overlay (e.g. one left frozen for styling)
        // so we never end up with duplicate #dangan-interject-wrap nodes.
        document.getElementById('dangan-interject-wrap')?.remove();

        const wrap = document.createElement('div');
        wrap.id = 'dangan-interject-wrap';

        // Single container — PNG and sprite animate together as one unit
        const containerEl = document.createElement('div');
        containerEl.id = 'dangan-interject-container';
        containerEl.style.transform = 'translateY(110vh)';

        const sfxBase = `${(extensionFolderPath || '').replace(/\\/g, '/')}/assets/sfx/rebuttal`;
        const pngSrc  = `${(extensionFolderPath || '').replace(/\\/g, '/')}/assets/images/minigames/rebuttal-interjection.png`;

        const imgEl = document.createElement('img');
        imgEl.className = 'rs-interjection-img';
        imgEl.src = pngSrc;
        imgEl.alt = '';
        containerEl.appendChild(imgEl);

        let spriteEl = null;
        if (characterName && typeof getSpriteUrl === 'function') {
            // Prefer a dedicated `interjection` sprite if the character has
            // one; then `rebuttal`; otherwise fall back to disapproval →
            // anger → neutral.
            // NOTE: getSpriteUrl silently falls back to the character's
            // neutral sprite when the requested label is missing, so we
            // detect a "true" interjection sprite by checking the returned
            // URL differs from the neutral sprite's URL.
            const neutralUrl      = await getSpriteUrl(characterName, 'neutral').catch(() => null);
            const interjectionUrl = await getSpriteUrl(characterName, 'interjection').catch(() => null);
            const hasDedicated    = !!interjectionUrl && interjectionUrl !== neutralUrl;

            let spriteUrl = null;
            let isDedicated = false;
            if (hasDedicated) {
                spriteUrl   = interjectionUrl;
                isDedicated = true;
            } else {
                const rebuttalUrl = await getSpriteUrl(characterName, 'rebuttal').catch(() => null);
                if (rebuttalUrl && rebuttalUrl !== neutralUrl) spriteUrl = rebuttalUrl;
            }
            if (!spriteUrl) {
                spriteUrl = await getSpriteUrl(characterName, 'disapproval').catch(() => null);
                if (!spriteUrl || spriteUrl === neutralUrl) {
                    const anger = await getSpriteUrl(characterName, 'anger').catch(() => null);
                    if (anger && anger !== neutralUrl) spriteUrl = anger;
                }
                if (!spriteUrl) spriteUrl = neutralUrl;
            }
            if (spriteUrl) {
                spriteEl = document.createElement('img');
                spriteEl.className = 'rs-interjection-sprite' + (isDedicated ? ' rs-interjection-sprite-dedicated' : '');
                spriteEl.src = spriteUrl;
                spriteEl.alt = '';
                containerEl.appendChild(spriteEl);
            }
        }

        wrap.appendChild(containerEl);
        document.body.appendChild(wrap);

        new Audio(`${sfxBase}/rebuttal-interjection-noise.wav`).play().catch(() => {});

        const SLIDE_IN_MS = 450;
        const HOLD_MS     = 1200;
        const FADE_MS     = 400;

        // Phase 1: slide up and fade in together
        wrap.style.opacity = '0';
        await new Promise(res => {
            requestAnimationFrame(() => requestAnimationFrame(() => {
                wrap.style.transition        = `opacity ${SLIDE_IN_MS}ms ease`;
                wrap.style.opacity           = '1';
                containerEl.style.transition = `transform ${SLIDE_IN_MS}ms cubic-bezier(0.22,0.61,0.36,1)`;
                containerEl.style.transform  = 'translateY(0)';
                if (spriteEl) spriteEl.style.opacity = '1';
                setTimeout(res, SLIDE_IN_MS + 16);
            }));
        });

        // ── Debug freeze (TEMPORARY) ──────────────────────────────────
        // Pause here instead of holding / fading out so the interjection
        // chrome stays visible for styling. The wrap also gets a
        // `data-frozen` attr and accepts pointer events long enough for a
        // single click anywhere to dismiss it. Set DANGAN_DEBUG_FREEZE_INTERJECTION
        // to `false` (or remove this block) to restore normal playback.
        const DEBUG_FREEZE_INTERJECTION = true;
        if (DEBUG_FREEZE_INTERJECTION && !timed) {
            wrap.setAttribute('data-frozen', '1');
            wrap.style.pointerEvents = 'auto';
            wrap.style.cursor        = 'pointer';
            // Escape dismisses it too.
            const releaseSkip = pushSkippable({ kind: "sequence", skip: () => wrap.remove() });
            const observer = new MutationObserver(() => {
                if (wrap.isConnected) return;
                observer.disconnect();
                releaseSkip();
            });
            observer.observe(document.body, { childList: true, subtree: true });
            wrap.addEventListener('click', () => wrap.remove(), { once: true });
            console.log('[Dangan][Interjection] Frozen for debugging — click anywhere on the overlay to dismiss.');
            return; // skip hold + fade-out + remove
        }

        // Phase 2: brief hold (Escape skips it)
        await runSkippableSequence((token) => token.delay(HOLD_MS));

        // Phase 3: fade out
        await new Promise(res => {
            wrap.style.transition = `opacity ${FADE_MS}ms ease-in`;
            wrap.style.opacity    = '0';
            setTimeout(res, FADE_MS);
        });

        wrap.remove();
    }

    return { run };
}
