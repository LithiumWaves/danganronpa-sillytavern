// overworld/monocoinFind.js
//
// Finding Monocoins while examining, as Trigger Happy Havoc shows it: once
// the line is read, a big Monocoin pops up where you looked, glinting, with
// "NICE!" over it; it fades, and a blue bar slides in bottom left with a
// small coin and your count ticking in ("× 005"), then wipes away.
//
//   const done = playMonocoinFind({ at: { x, y }, total, coinUrl, playSound });
//   await done.coin;   // the coin has gone (the bar is still out)
//   await done.all;    // the bar has gone too

const COIN_MS = 1500;      // pop, glint, NICE!, fade
const BAR_IN_AT = 1150;    // the bar starts as the coin fades
const BAR_MS = 2300;       // slide in, count, hold, wipe out

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function playMonocoinFind({ at = null, total = 0, coinUrl = '', playSound = null } = {}) {
    const x = Number.isFinite(at?.x) ? at.x : window.innerWidth / 2;
    const y = Number.isFinite(at?.y) ? at.y : window.innerHeight * 0.42;
    const quick = reducedMotion();

    // The coin and NICE!, where you looked.
    const pop = document.createElement('div');
    pop.className = 'dangan-coinfind';
    pop.setAttribute('aria-hidden', 'true');
    pop.style.left = `${Math.max(80, Math.min(window.innerWidth - 80, x))}px`;
    pop.style.top = `${Math.max(110, Math.min(window.innerHeight - 80, y))}px`;
    pop.innerHTML = `
        <div class="dangan-coinfind-nice">NICE!</div>
        <div class="dangan-coinfind-coin">
            <img src="${coinUrl}" alt="" draggable="false">
            <i class="dangan-coinfind-glint is-a"></i><i class="dangan-coinfind-glint is-b"></i><i class="dangan-coinfind-glint is-c"></i>
        </div>`;
    document.body.appendChild(pop);
    try { playSound?.(); } catch { /* sfx is non-critical */ }

    const coin = wait(quick ? 900 : COIN_MS).then(() => pop.remove());

    // The count, bottom left: the digits come in one at a time.
    const digits = String(Math.max(0, Math.round(Number(total) || 0))).padStart(3, '0');
    const all = wait(quick ? 600 : BAR_IN_AT).then(async () => {
        document.querySelector('.dangan-coinbar')?.remove();
        const bar = document.createElement('div');
        bar.className = 'dangan-coinbar';
        bar.setAttribute('role', 'status');
        bar.setAttribute('aria-label', `Monocoins: ${Number(total) || 0}`);
        bar.innerHTML = `<img src="${coinUrl}" alt="" draggable="false"><span class="dangan-coinbar-count">×</span>`;
        document.body.appendChild(bar);
        const count = bar.querySelector('.dangan-coinbar-count');
        await wait(quick ? 0 : 260);
        for (let i = 1; i <= digits.length; i++) {
            count.textContent = `× ${digits.slice(0, i)}`;
            if (!quick) await wait(90);
        }
        await wait(quick ? 1400 : BAR_MS - 260 - digits.length * 90 - 300);
        bar.classList.add('is-out');
        await wait(320);
        bar.remove();
    });
    return { coin, all };
}

// Finding a gift while examining, the same way: the gift's picture pops up
// where you looked with NICE!, then the blue bar bottom left reads
// "OBTAINED" and the gift's name. Without a picture, a gold gift box.
//
//   const done = playItemFind({ at, name, imageUrl, playSound });
//   await done.coin;   // the picture has gone
//   await done.all;    // the bar has gone too
const GIFT_GLYPH = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="9" y="26" width="46" height="31" rx="3" fill="#f6c81f"/><rect x="6" y="17" width="52" height="12" rx="3" fill="#ffd94a"/><rect x="28" y="17" width="8" height="40" fill="#e0103a"/><path d="M32 17c-6-10-17-10-16-3 1 5 10 4 16 3zm0 0c6-10 17-10 16-3-1 5-10 4-16 3z" fill="#e0103a"/></svg>`;

export function playItemFind({ at = null, name = '', imageUrl = '', playSound = null } = {}) {
    const x = Number.isFinite(at?.x) ? at.x : window.innerWidth / 2;
    const y = Number.isFinite(at?.y) ? at.y : window.innerHeight * 0.42;
    const quick = reducedMotion();
    const pic = (cls) => (imageUrl ? `<img class="${cls}" alt="" draggable="false">` : `<span class="${cls} is-glyph">${GIFT_GLYPH}</span>`);

    const pop = document.createElement('div');
    pop.className = 'dangan-coinfind is-item';
    pop.setAttribute('aria-hidden', 'true');
    pop.style.left = `${Math.max(80, Math.min(window.innerWidth - 80, x))}px`;
    pop.style.top = `${Math.max(110, Math.min(window.innerHeight - 80, y))}px`;
    pop.innerHTML = `
        <div class="dangan-coinfind-nice">NICE!</div>
        <div class="dangan-coinfind-coin">
            ${pic('dangan-itemfind-pic')}
            <i class="dangan-coinfind-glint is-a"></i><i class="dangan-coinfind-glint is-b"></i><i class="dangan-coinfind-glint is-c"></i>
        </div>`;
    if (imageUrl) pop.querySelector('img').src = imageUrl;
    document.body.appendChild(pop);
    try { playSound?.(); } catch { /* sfx is non-critical */ }

    const coin = wait(quick ? 900 : COIN_MS).then(() => pop.remove());
    const all = wait(quick ? 600 : BAR_IN_AT).then(async () => {
        document.querySelector('.dangan-coinbar')?.remove();
        const bar = document.createElement('div');
        bar.className = 'dangan-coinbar is-item';
        bar.setAttribute('role', 'status');
        bar.setAttribute('aria-label', `Obtained: ${name}`);
        bar.innerHTML = `${pic('dangan-itembar-pic')}<span class="dangan-itembar-text"><b>OBTAINED</b><span></span></span>`;
        if (imageUrl) bar.querySelector('img').src = imageUrl;
        bar.querySelector('.dangan-itembar-text > span').textContent = name;
        document.body.appendChild(bar);
        await wait(quick ? 1400 : BAR_MS + 500);
        bar.classList.add('is-out');
        await wait(320);
        bar.remove();
    });
    return { coin, all };
}
