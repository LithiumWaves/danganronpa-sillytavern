// Phase N: the art for the trial results screen (vfx/trialResults.js), as
// inline SVG strings: the word-logo icon of each minigame, the gold laurel
// medallion, the certificate's frame and watermark, and the rubber stamp.
// Own designs in the style of V3's "Rank" screen.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let uid = 0;
const nextId = (p) => `${p}${++uid}`;

// A small word under / over a shape, like the games' logos.
function word(text, { x = 32, y = 41, size = 11, fill = "#fff", stroke = "#0b3a66", rotate = -8 } = {}) {
    return `<text x="${x}" y="${y}" text-anchor="middle" transform="rotate(${rotate} ${x} ${y})"
        font-family="'Gochi Hand','Comic Sans MS',cursive" font-size="${size}" font-weight="700"
        fill="${fill}" stroke="${stroke}" stroke-width="2.2" paint-order="stroke">${esc(text)}</text>`;
}

const ICONS = {
    // A blue speech cloud with three dots.
    debate: () => {
        const g = nextId("dg");
        return `<defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#8fe0ff"/><stop offset="1" stop-color="#1f86d6"/></linearGradient></defs>
        <path d="M12 26c-6 0-8-8-2-10 0-7 9-9 12-5 3-6 13-6 15 0 6-3 13 2 11 8 6 1 6 9 0 10-1 5-9 6-12 3-4 4-13 4-16 0-4 2-9-1-8-6z"
            fill="url(#${g})" stroke="#0b4f8f" stroke-width="1.6"/>
        <circle cx="22" cy="20" r="2.4" fill="#fff"/><circle cx="30" cy="20" r="2.4" fill="#fff"/><circle cx="38" cy="20" r="2.4" fill="#fff"/>
        ${word("Debate", { y: 44 })}`;
    },
    // A red jagged burst.
    panic: () => `<path d="M32 3l5 9 9-6-1 11 11-1-6 9 9 5-10 4 5 10-11-3-1 11-8-8-7 8-2-11-11 3 5-10-10-4 9-5-6-9 11 1-1-11 9 6z"
            fill="#e8312c" stroke="#7d0b0b" stroke-width="1.4"/>
        <path d="M32 12l3 6 6-3-1 7 7 0-4 5 5 4-7 1 2 7-6-3-2 7-4-6-5 5-1-7-7 1 4-6-6-3 7-2-3-6 7 1 1-7z" fill="#ff7a52" opacity=".55"/>
        ${word("Panic", { y: 37, size: 12, stroke: "#5a0606" })}`,
    // A red-and-white flower.
    scrum: () => {
        const petals = Array.from({ length: 8 }, (_, i) => {
            const a = i * 45;
            return `<ellipse cx="32" cy="14" rx="7" ry="10" transform="rotate(${a} 32 25)" fill="${i % 2 ? "#fff" : "#e23b3b"}" stroke="#8a1414" stroke-width="1.2"/>`;
        }).join("");
        return `${petals}<circle cx="32" cy="25" r="6" fill="#ffd34d" stroke="#8a1414" stroke-width="1.2"/>
            ${word("Scrum", { y: 47, stroke: "#7a1010" })}`;
    },
    // A purple butterfly.
    hangman: () => `<path d="M32 24C24 8 8 6 9 16c1 7 9 9 21 9C18 27 10 33 15 40c5 6 13-2 17-13 4 11 12 19 17 13 5-7-3-13-15-15 12 0 20-2 21-9 1-10-15-8-23 8z"
            fill="#a24de0" stroke="#4b1574" stroke-width="1.5"/>
        <path d="M32 24C27 14 17 11 15 16c-1 4 6 7 15 8M32 24c5-10 15-13 17-8 1 4-6 7-15 8" fill="#d79bff" opacity=".6"/>
        <rect x="31" y="14" width="2" height="22" rx="1" fill="#2c0a46"/>`,
    // Two crossed orange swords.
    rebuttal: () => `<g stroke="#6b2e00" stroke-width="1.4">
            <path d="M14 8l30 30-4 4L10 12z" fill="#ffb347"/><path d="M50 8L20 38l4 4L54 12z" fill="#ff9a1f"/>
            <rect x="34" y="34" width="12" height="4" rx="1" transform="rotate(45 40 36)" fill="#7a3b00"/>
            <rect x="18" y="34" width="12" height="4" rx="1" transform="rotate(-45 24 36)" fill="#7a3b00"/></g>
        ${word("Rebuttal", { y: 50, size: 10, stroke: "#6b2e00" })}`,
    // A yellow pickaxe.
    armament: () => `<path d="M12 14c10-8 30-8 40 0-10-2-30-2-40 0z" fill="#ffe14a" stroke="#6b5600" stroke-width="1.4"/>
        <rect x="30" y="12" width="5" height="32" rx="2" transform="rotate(25 32 28)" fill="#c0e23a" stroke="#4e5c00" stroke-width="1.3"/>
        ${word("Argue", { y: 47, size: 11, fill: "#fffbe0", stroke: "#5c4a00" })}`,
    // Pink blocks.
    mind: () => `<g stroke="#7a1150" stroke-width="1.3">
            <rect x="10" y="10" width="14" height="14" rx="2" fill="#ff7ccf"/><rect x="25" y="10" width="14" height="14" rx="2" fill="#ffa6e0"/>
            <rect x="40" y="10" width="14" height="14" rx="2" fill="#e651b3"/><rect x="17" y="25" width="14" height="14" rx="2" fill="#e651b3"/>
            <rect x="32" y="25" width="14" height="14" rx="2" fill="#ff7ccf"/></g>
        ${word("Mind", { y: 50, stroke: "#6b0d45" })}`,
    // A neon-green tube going into the distance, with a white board.
    dive: () => `<g fill="none" stroke="#3cff38" stroke-width="2">
            <ellipse cx="32" cy="22" rx="22" ry="15" fill="#0b2a5a"/><ellipse cx="32" cy="20" rx="13" ry="9"/>
            <ellipse cx="32" cy="18" rx="6" ry="4" fill="#c9a2ff" stroke="#9b6bff"/>
            <path d="M10 22L26 18M54 22L38 18M32 7v7M32 37v-8M15 12l12 5M49 12l-12 5"/></g>
        <rect x="27" y="30" width="10" height="3" rx="1.5" fill="#fff"/>
        ${word("Dive", { y: 50, stroke: "#0d4a14" })}`,
    // A yellow car from behind on a neon road.
    taxi: () => `<path d="M6 44L26 14h12l20 30z" fill="#1a1440"/><path d="M6 44L26 14M58 44L38 14" stroke="#3fe8ff" stroke-width="2"/>
        <path d="M32 18v6M32 30v6" stroke="#ff4fb8" stroke-width="1.6"/>
        <g stroke="#6b4a00" stroke-width="1.3"><rect x="18" y="28" width="28" height="11" rx="3" fill="#ffd21e"/><rect x="22" y="23" width="20" height="7" rx="2" fill="#e0a812"/></g>
        <rect x="20" y="32" width="5" height="2.4" fill="#ff2a2a"/><rect x="39" y="32" width="5" height="2.4" fill="#ff2a2a"/>
        ${word("Taxi", { y: 50, stroke: "#5a0d45" })}`,
    // A blue round badge with a question mark.
    question: () => `<circle cx="32" cy="24" r="17" fill="#2f6fe0" stroke="#0e2a6b" stroke-width="1.6"/>
        <circle cx="32" cy="24" r="12" fill="none" stroke="#9fd0ff" stroke-width="1.4"/>
        <text x="32" y="31" text-anchor="middle" font-family="Georgia,serif" font-size="20" font-weight="700" fill="#fff">?</text>`,
    // A green clover.
    closing: () => `<g stroke="#145c22" stroke-width="1.4">
            <circle cx="24" cy="17" r="9" fill="#5fd36d"/><circle cx="40" cy="17" r="9" fill="#7de08a"/>
            <circle cx="24" cy="31" r="9" fill="#7de08a"/><circle cx="40" cy="31" r="9" fill="#5fd36d"/></g>
        ${word("Closing", { y: 30, size: 11, stroke: "#0f4a1b" })}`,
};

export function segmentIconSvg(icon) {
    const draw = ICONS[icon] || ICONS.debate;
    return `<svg class="dtr-icon-svg" viewBox="0 0 64 52" aria-hidden="true">${draw()}</svg>`;
}

// Gold laurel wreath around the rank letter.
export function medallionSvg(letter = "A") {
    const g = nextId("mg");
    // Leaves along the ring, from the bottom up each side, tangent to it.
    const leaf = (deg) => {
        const rad = deg * Math.PI / 180;
        const x = 32 + 25 * Math.cos(rad);
        const y = 32 + 25 * Math.sin(rad);
        return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="2.3" ry="5" transform="rotate(${(deg + 90 + (Math.cos(rad) < 0 ? -28 : 28)).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="url(#${g})"/>`;
    };
    const left = [118, 140, 162, 184, 206, 226].map(leaf).join("");
    const right = [62, 40, 18, -4, -26, -46].map(leaf).join("");
    return `<svg class="dtr-medal-svg" viewBox="0 0 64 64" aria-hidden="true">
        <defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#fff2b0"/><stop offset=".45" stop-color="#d8a632"/><stop offset="1" stop-color="#8a5f10"/></linearGradient></defs>
        <circle cx="32" cy="32" r="19" fill="#120c02" stroke="url(#${g})" stroke-width="1.8"/>
        <circle cx="32" cy="32" r="16" fill="none" stroke="url(#${g})" stroke-width=".8" opacity=".7"/>
        ${left}${right}
        <path d="M26 58l6-3 6 3" fill="none" stroke="url(#${g})" stroke-width="1.8" stroke-linejoin="round"/>
        <text x="32" y="40" text-anchor="middle" font-family="'Cardo',Georgia,serif" font-size="21" font-weight="700"
            fill="url(#${g})">${esc(letter)}</text>
    </svg>`;
}

// The certificate's gold frame, corner stars, emblem and watermark (600×860).
export function certificateFrameSvg() {
    const gold = nextId("cg");
    const star = (x, y, r = 14) => {
        const pts = Array.from({ length: 10 }, (_, i) => {
            const a = -Math.PI / 2 + i * Math.PI / 5;
            const rr = i % 2 ? r * 0.45 : r;
            return `${(x + rr * Math.cos(a)).toFixed(1)},${(y + rr * Math.sin(a)).toFixed(1)}`;
        }).join(" ");
        return `<polygon points="${pts}" fill="#fff8de" stroke="url(#${gold})" stroke-width="2"/>`;
    };
    const chain = Array.from({ length: 7 }, (_, i) =>
        `<ellipse cx="${120 + i * 34}" cy="${560 - i * 26}" rx="16" ry="9" transform="rotate(-38 ${120 + i * 34} ${560 - i * 26})"
            fill="none" stroke="#8fa6bd" stroke-width="5"/>`).join("");
    return `<svg class="dtr-cert-frame" viewBox="0 0 600 860" preserveAspectRatio="none" aria-hidden="true">
        <defs>
            <linearGradient id="${gold}" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stop-color="#f1d98a"/><stop offset=".5" stop-color="#c79a2c"/><stop offset="1" stop-color="#e8c66a"/></linearGradient>
        </defs>
        <g class="dtr-cert-watermark" opacity=".22">
            <circle cx="300" cy="520" r="170" fill="none" stroke="#7d93ab" stroke-width="6"/>
            <circle cx="300" cy="520" r="120" fill="none" stroke="#7d93ab" stroke-width="3"/>
            <path d="M300 340l24 180-24 180-24-180z M120 520l180-24 180 24-180 24z" fill="#9fb3c8"/>
            ${chain}
        </g>
        <rect x="22" y="22" width="556" height="816" fill="none" stroke="url(#${gold})" stroke-width="14" stroke-dasharray="3 5"/>
        <rect x="14" y="14" width="572" height="832" fill="none" stroke="url(#${gold})" stroke-width="3"/>
        <rect x="40" y="40" width="520" height="780" fill="none" stroke="url(#${gold})" stroke-width="2.5"/>
        <rect x="46" y="46" width="508" height="768" fill="none" stroke="url(#${gold})" stroke-width="1" opacity=".7"/>
        ${star(40, 40)}${star(560, 40)}${star(40, 820)}${star(560, 820)}
        <g transform="translate(300 62)">
            <circle r="30" fill="#f6e7b4" stroke="url(#${gold})" stroke-width="4"/>
            <circle r="21" fill="none" stroke="url(#${gold})" stroke-width="2"/>
            <path d="M-9 -8a9 9 0 1 1 0 16M-3 -12v24M6 -4h-9" fill="none" stroke="#b8892a" stroke-width="3" stroke-linecap="round"/>
            <path d="M-60 0h26M34 0h26" stroke="url(#${gold})" stroke-width="3"/>
        </g>
    </svg>`;
}

// The red rubber stamp with the trial's rank.
export function stampSvg(letter = "A") {
    const f = nextId("sf");
    return `<svg class="dtr-stamp-svg" viewBox="0 0 160 160" aria-hidden="true">
        <defs><filter id="${f}" x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="7" result="n"/>
            <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.4 1.25" result="m"/>
            <feComposite in="SourceGraphic" in2="m" operator="in"/>
        </filter></defs>
        <g filter="url(#${f})" fill="none" stroke="#e8332e">
            <rect x="8" y="8" width="144" height="144" stroke-width="7"/>
            <rect x="18" y="18" width="124" height="124" stroke-width="2.5"/>
            <text x="80" y="128" text-anchor="middle" font-family="'Cardo',Georgia,serif" font-size="128" font-weight="700"
                fill="#e8332e" stroke="none">${esc(letter)}</text>
        </g>
    </svg>`;
}
