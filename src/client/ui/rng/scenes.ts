// Celestial-and-up rolls get a scene of their own between the orb's climb and the burst (state/rngcut.ts times it):
// the orb turns into a picture of its aura, drawn on a canvas of its own over the dim (RngCut.tsx runs it). Genesis
// Bloom grows roots and blooms; Cosmic Wobble warps through the stars into an orrery; The Last Wobble's hourglass
// stops time (the world goes grey) and shatters; Halcyon's clouds part and wings open under a halo; Everything At Once
// flashes every aura's name round a spinning tesseract; Zero Point opens a black hole that swallows the light; The
// Wobbleverse pulls back from you to the town, the world, the galaxy and everything past it. From the rift: Paradox's
// eye opens and stares through doubles of itself; The Tear rips the screen open onto the colours behind it.

import { AURA, tierRank, type Aura } from '../../../shared/rng/auras';
import type { CutFx } from './cutfx';

/** one frame of a scene: its canvas and size, the orb's centre and a size to draw at, how far through it is (u, 0..1),
 *  seconds since it began (s), and the frame's dt */
export interface SceneFrame {
    g: CanvasRenderingContext2D; w: number; h: number; x: number; y: number; R: number; u: number; s: number; dt: number;
}
export type Scene = (f: SceneFrame) => void;

const TAU = Math.PI * 2;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** how far v is between a and b, 0..1 */
const seg = (u: number, a: number, b: number) => clamp01((u - a) / (b - a));
const easeOut = (v: number) => 1 - Math.pow(1 - v, 3);
const easeIn = (v: number) => v * v * v;
const easeInOut = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
/** overshoots a little, then settles (petals and wings opening) */
const back = (v: number) => (v <= 0 ? 0 : 1 + 2.7 * Math.pow(v - 1, 3) + 1.7 * Math.pow(v - 1, 2));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const smooth = (a: number, b: number, v: number) => { const k = clamp01((v - a) / (b - a)); return k * k * (3 - 2 * k); };

/** '#rrggbb' with an alpha */
function rgba(hex: string, a: number): string {
    const n = parseInt(hex.slice(1, 7), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp01(a).toFixed(3)})`;
}
const hsl = (h: number, l = 65, a = 1) => `hsla(${((h % 360) + 360) % 360},95%,${l}%,${clamp01(a).toFixed(3)})`;

/** a soft round light */
function glow(g: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, a = 1): void {
    if (r <= 0.5 || a <= 0.005) return;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, col.startsWith('#') ? rgba(col, a) : col);
    gr.addColorStop(0.35, col.startsWith('#') ? rgba(col, a * 0.45) : col);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** the canvas the scenes draw on (sized like the particles' canvas) */
export class SceneLayer {
    w = 0;
    h = 0;
    private dpr = 1;
    readonly g: CanvasRenderingContext2D;
    constructor(private cv: HTMLCanvasElement) { this.g = cv.getContext('2d')!; this.resize(); }
    resize(): void {
        this.dpr = Math.min(2, window.devicePixelRatio || 1);
        this.w = window.innerWidth; this.h = window.innerHeight;
        this.cv.width = Math.round(this.w * this.dpr); this.cv.height = Math.round(this.h * this.dpr);
    }
    clear(): void {
        this.g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.g.globalCompositeOperation = 'source-over'; this.g.globalAlpha = 1;
        this.g.clearRect(0, 0, this.w, this.h);
    }
}

/** the scene for a Celestial-or-rarer aura (any other gets a plain swell of light) */
export function sceneFor(a: Aura, fx: CutFx): Scene {
    const make = SCENES[a.id];
    return make ? make(a, fx) : plain(a);
}

const SCENES: Record<string, (a: Aura, fx: CutFx) => Scene> = {
    genesis, cosmic, lastwobble, halcyon, everything, zeropoint, wobbleverse, paradox, tear,
};

function plain(a: Aura): Scene {
    return ({ g, x, y, R, u }) => { g.globalCompositeOperation = 'lighter'; glow(g, x, y, R * (0.5 + u), a.col, 0.8); glow(g, x, y, R * 0.3 * (1 + u), '#ffffff', u); };
}

// ---------------------------------------------------------------- Genesis Bloom: a seed, roots, then the bloom
function genesis(a: Aura, fx: CutFx): Scene {
    // roots wandering out from the seed (in units of R)
    const roots = Array.from({ length: 12 }, (_, i) => {
        const pts: [number, number][] = [[0, 0]];
        let ang = (i / 12) * TAU + rnd(-0.2, 0.2), x = 0, y = 0;
        for (let k = 0; k < 16; k++) { ang += rnd(-0.4, 0.4); const st = rnd(0.06, 0.1); x += Math.cos(ang) * st; y += Math.sin(ang) * st; pts.push([x, y]); }
        return pts;
    });
    let bloomed = false;
    return ({ g, x, y, R, u, s, dt }) => {
        g.globalCompositeOperation = 'lighter';
        g.lineCap = 'round';
        // the orb shrinks to a glowing seed
        glow(g, x, y, R * (0.9 - 0.72 * easeOut(seg(u, 0, 0.18))), a.col, 0.85);
        // roots, then a bud at each tip
        const grow = easeOut(seg(u, 0.1, 0.58)), k1 = R * 1.5;
        for (const pts of roots) {
            const n = Math.floor(grow * (pts.length - 1));
            for (let k = 0; k < n; k++) {
                const [x0, y0] = pts[k]!, [x1, y1] = pts[k + 1]!;
                g.strokeStyle = rgba(a.col, 0.8 * (1 - (k / pts.length) * 0.55));
                g.lineWidth = Math.max(1, 6 * (1 - k / pts.length));
                g.beginPath(); g.moveTo(x + x0 * k1, y + y0 * k1); g.lineTo(x + x1 * k1, y + y1 * k1); g.stroke();
            }
            if (n > 0) { const [tx, ty] = pts[n]!; glow(g, x + tx * k1, y + ty * k1, 12 + 8 * seg(u, 0.5, 0.7), a.col2, 0.9); }
        }
        // three rings of petals unfolding, turning against each other
        for (let ring = 2; ring >= 0; ring--) {
            const open = back(seg(u, 0.36 + ring * 0.08, 0.74 + ring * 0.06));
            if (open <= 0) continue;
            const n = 6 + ring * 3, len = R * (0.62 + ring * 0.2) * open, wid = len * 0.38, spin = s * 0.22 * (ring % 2 ? -1 : 1) + ring * 0.35;
            for (let i = 0; i < n; i++) {
                g.save(); g.translate(x, y); g.rotate(spin + (i / n) * TAU);
                const pg = g.createLinearGradient(0, 0, len, 0);
                pg.addColorStop(0, 'rgba(255,255,255,0.85)'); pg.addColorStop(0.45, rgba(ring % 2 ? a.col : a.col2, 0.5)); pg.addColorStop(1, rgba(a.col2, 0));
                g.fillStyle = pg; g.beginPath(); g.ellipse(len * 0.5, 0, len * 0.5, wid * 0.5, 0, 0, TAU); g.fill();
                g.restore();
            }
        }
        // the heart of it, burning white at the end
        const end = seg(u, 0.8, 1);
        glow(g, x, y, R * (0.2 + 1.1 * end * end), '#ffffff', 0.22 + 0.78 * end);
        fx.every('sc', 8 + 40 * grow, dt, () => fx.rise([a.col, a.col2, '#ffffff']));
        if (!bloomed && u > 0.6) { bloomed = true; fx.burst(x, y, 60, [a.col, a.col2, '#ffffff'], 620, ['petal', 'spark']); }
    };
}

// ---------------------------------------------------------------- Cosmic Wobble: warp through the stars to an orrery
function cosmic(_a: Aura, fx: CutFx): Scene {
    const stars = Array.from({ length: 280 }, () => ({ a: Math.random() * TAU, r: Math.random(), h: Math.random() * 360 }));
    return ({ g, x, y, R, w, h, u, s, dt }) => {
        g.globalCompositeOperation = 'lighter';
        const D = Math.hypot(w, h) * 0.62;
        // the warp: stars rushing past, faster and faster, then easing off as the orrery appears
        const warp = seg(u, 0, 0.5), sp = 0.12 + 2.6 * warp * warp * (1 - seg(u, 0.5, 0.72));
        g.lineCap = 'round';
        for (const st of stars) {
            st.r += (st.r * 1.6 + 0.03) * sp * dt;
            if (st.r > 1.05) { st.r = Math.random() * 0.08; st.a = Math.random() * TAU; }
            const r1 = st.r * D, r0 = r1 * (1 - Math.min(0.5, 0.06 + sp * 0.12));
            g.strokeStyle = hsl(st.h + s * 40, 78, Math.min(1, st.r * 2.5));
            g.lineWidth = 1 + st.r * 2.2;
            g.beginPath(); g.moveTo(x + Math.cos(st.a) * r0, y + Math.sin(st.a) * r0); g.lineTo(x + Math.cos(st.a) * r1, y + Math.sin(st.a) * r1); g.stroke();
        }
        // the orrery: rings drawn round, a rainbow planet on each, turning faster; at the end they close in
        const orr = easeOut(seg(u, 0.28, 0.66)), conv = easeIn(seg(u, 0.82, 1)), tilt = -0.32, ct = Math.cos(tilt), sn = Math.sin(tilt);
        glow(g, x, y, R * (0.3 + 0.08 * Math.sin(s * 6)) * (0.4 + orr), hsl(s * 90, 75), 0.9);
        for (let i = 0; i < 5; i++) {
            const rx = R * (0.34 + i * 0.21) * (1 - 0.8 * conv), ry = rx * 0.34;
            g.strokeStyle = `rgba(255,255,255,${(0.35 * orr).toFixed(3)})`; g.lineWidth = 1.5;
            g.beginPath(); g.ellipse(x, y, rx, ry, tilt, 0, TAU * orr); g.stroke();
            const ang = s * (1.8 / (i + 1)) * (1 + 4 * u) + i * 1.7, cx = Math.cos(ang) * rx, cy = Math.sin(ang) * ry;
            const px = x + cx * ct - cy * sn, py = y + cx * sn + cy * ct, col = hsl(i * 72 + s * 60, 62);
            glow(g, px, py, 14 + i * 3, col, orr);
            g.fillStyle = hsl(i * 72 + s * 60, 75, orr); g.beginPath(); g.arc(px, py, (4 + i * 1.6) * orr, 0, TAU); g.fill();
        }
        fx.every('sc', 30 * orr, dt, () => fx.twinkle(['#ffffff', '#bdf4ff', '#ffd6ff']));
    };
}

// ---------------------------------------------------------------- The Last Wobble: the hourglass stops time, then shatters
function lastwobble(a: Aura, fx: CutFx): Scene {
    const grains: { y: number; x: number; v: number }[] = [];
    const cracks = Array.from({ length: 9 }, () => {
        const pts: [number, number][] = [[rnd(-0.3, 0.3), rnd(-0.5, 0.5)]];
        let ang = Math.random() * TAU;
        for (let k = 0; k < 6; k++) { ang += rnd(-0.6, 0.6); const [px, py] = pts[pts.length - 1]!; pts.push([px + Math.cos(ang) * 0.12, py + Math.sin(ang) * 0.12]); }
        return pts;
    });
    let hand = -Math.PI / 2, shattered = false;
    return ({ g, x, y, R, u, dt }) => {
        const appear = easeOut(seg(u, 0, 0.15)), frozen = u >= 0.58, gone = seg(u, 0.93, 0.97);
        const hw = R * 0.42, hh = R * 0.62, neck = R * 0.045, gold = a.col2;
        // the clock face round it, its hand slowing to a stop
        hand += dt * 7 * (1 - seg(u, 0.3, 0.58));
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = appear * (1 - gone);
        g.strokeStyle = rgba(gold, 0.55); g.lineWidth = 2;
        g.beginPath(); g.arc(x, y, R * 1.02, 0, TAU); g.stroke();
        for (let i = 0; i < 60; i++) {
            const ang = (i / 60) * TAU, l = i % 5 ? 0.04 : 0.1;
            g.lineWidth = i % 5 ? 1 : 2.5;
            g.beginPath(); g.moveTo(x + Math.cos(ang) * R * 1.02, y + Math.sin(ang) * R * 1.02); g.lineTo(x + Math.cos(ang) * R * (1.02 - l), y + Math.sin(ang) * R * (1.02 - l)); g.stroke();
        }
        g.strokeStyle = rgba('#ffffff', 0.8); g.lineWidth = 3;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(hand) * R * 0.9, y + Math.sin(hand) * R * 0.9); g.stroke();
        // the glass
        const bulb = (dir: number) => {
            g.beginPath(); g.moveTo(x - neck, y); g.quadraticCurveTo(x - hw * 1.3, y + dir * hh * 0.45, x - hw, y + dir * hh); g.lineTo(x + hw, y + dir * hh);
            g.quadraticCurveTo(x + hw * 1.3, y + dir * hh * 0.45, x + neck, y); g.closePath();
        };
        g.globalCompositeOperation = 'source-over';
        for (const dir of [-1, 1]) { bulb(dir); g.fillStyle = 'rgba(200,220,255,0.08)'; g.fill(); }
        // the sand: half of it falls, and then it doesn't
        const fall = 0.55 * easeInOut(seg(u, 0.04, 0.58));
        g.save(); bulb(-1); g.clip();
        g.fillStyle = rgba(gold, 0.85); g.fillRect(x - hw * 1.4, y - hh * (1 - fall) * 0.95, hw * 2.8, hh * (1 - fall) * 0.95);
        g.restore();
        g.save(); bulb(1); g.clip();
        const top = y + hh - hh * fall * 0.95;
        g.fillStyle = rgba(gold, 0.85);
        g.beginPath(); g.moveTo(x - hw * 1.4, y + hh); g.lineTo(x - hw * 1.4, top + hh * 0.12); g.quadraticCurveTo(x, top - hh * 0.18, x + hw * 1.4, top + hh * 0.12); g.lineTo(x + hw * 1.4, y + hh); g.fill();
        g.restore();
        if (!frozen) for (let i = 0; i < 3; i++) grains.push({ x: x + rnd(-1.5, 1.5), y, v: rnd(40, 90) });
        g.fillStyle = rgba(gold, 1);
        for (const gr of grains) {
            if (!frozen) { gr.v += 900 * dt; gr.y += gr.v * dt; }
            if (gr.y < top) g.fillRect(gr.x - 1, gr.y - 1, 2.2, 2.2);
        }
        if (!frozen && grains.length > 400) grains.splice(0, grains.length - 400);
        g.strokeStyle = rgba(gold, 0.95); g.lineWidth = 3;
        for (const dir of [-1, 1]) { bulb(dir); g.stroke(); g.fillStyle = rgba(gold, 0.95); g.fillRect(x - hw * 1.25, y + dir * hh - (dir < 0 ? 10 : 0), hw * 2.5, 10); }
        // once it's still: cracks running across the glass, then it shatters
        const cr = seg(u, 0.72, 0.92);
        if (cr > 0) {
            g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 1.6; g.shadowColor = '#ffffff'; g.shadowBlur = 8;
            cracks.forEach((pts, i) => {
                const n = Math.floor(seg(cr, i / cracks.length * 0.6, 1) * (pts.length - 1));
                if (n < 1) return;
                g.beginPath(); g.moveTo(x + pts[0]![0] * R * 2, y + pts[0]![1] * R * 2);
                for (let k = 1; k <= n; k++) g.lineTo(x + pts[k]![0] * R * 2, y + pts[k]![1] * R * 2);
                g.stroke();
            });
            g.shadowBlur = 0;
        }
        g.globalAlpha = 1;
        if (!shattered && u >= 0.93) { shattered = true; fx.burst(x, y, 110, ['#ffffff', gold, a.col], 760, ['shard', 'shard', 'spark']); }
    };
}

// ---------------------------------------------------------------- Halcyon: the clouds part, wings open, a halo
function halcyon(a: Aura, fx: CutFx): Scene {
    const puffs = Array.from({ length: 34 }, (_, i) => ({ side: i % 2 ? 1 : -1, dx: rnd(0, 0.9), dy: rnd(-0.75, 0.75), r: rnd(0.28, 0.55) }));
    return ({ g, x, y, R, w, h, u, s, dt }) => {
        const part = easeInOut(seg(u, 0.04, 0.48));
        // the light pouring down through the gap
        g.globalCompositeOperation = 'lighter';
        const lit = seg(u, 0.15, 0.55);
        if (lit > 0) {
            const lg = g.createLinearGradient(0, 0, 0, y + R * 1.4);
            lg.addColorStop(0, `rgba(255,248,225,${(0.55 * lit).toFixed(3)})`); lg.addColorStop(1, 'rgba(255,248,225,0)');
            g.fillStyle = lg;
            g.beginPath(); g.moveTo(x - R * 0.3, 0); g.lineTo(x + R * 0.3, 0); g.lineTo(x + R * 1.1, y + R * 1.4); g.lineTo(x - R * 1.1, y + R * 1.4); g.fill();
        }
        // wings unfolding from the folded-down position, three rows each side
        const open = back(seg(u, 0.4, 0.84));
        if (open > 0) {
            for (const side of [-1, 1]) {
                for (let row = 2; row >= 0; row--) {
                    const n = 11 - row * 3, L = R * (1.35 - row * 0.38);
                    for (let k = 0; k < n; k++) {
                        const f = k / (n - 1), spread = -1.2 + f * 1.55 + row * 0.12, folded = Math.PI / 2 - 0.15;
                        const ang0 = folded + (spread - folded) * open + Math.sin(s * 1.6) * 0.04 * open;
                        const ang = side > 0 ? ang0 : Math.PI - ang0, len = L * (0.6 + 0.4 * f) * (0.35 + 0.65 * clamp01(open));
                        g.save(); g.translate(x + side * R * 0.1, y - R * 0.08); g.rotate(ang);
                        const fg = g.createLinearGradient(0, 0, len, 0);
                        fg.addColorStop(0, 'rgba(255,255,255,0.22)'); fg.addColorStop(0.55, rgba(row ? a.col : a.col2, 0.4)); fg.addColorStop(0.85, 'rgba(255,255,255,0.35)'); fg.addColorStop(1, rgba(a.col, 0));
                        g.fillStyle = fg; g.beginPath(); g.ellipse(len * 0.5, 0, len * 0.5, len * 0.065 + 2, 0, 0, TAU); g.fill();
                        g.restore();
                    }
                }
            }
        }
        glow(g, x, y, R * 0.55, '#ffffff', 0.4 + 0.4 * lit);
        // the halo
        const halo = seg(u, 0.6, 0.8);
        if (halo > 0) {
            g.strokeStyle = `rgba(255,236,170,${(0.9 * halo).toFixed(3)})`; g.lineWidth = 4; g.shadowColor = '#ffe9a6'; g.shadowBlur = 18;
            g.beginPath(); g.ellipse(x, y - R * 0.62 + Math.sin(s * 2) * 4, R * 0.32 * halo, R * 0.08 * halo, 0, 0, TAU); g.stroke();
            g.shadowBlur = 0;
        }
        // the clouds, drawn over it all, sliding apart
        g.globalCompositeOperation = 'source-over';
        for (const p of puffs) {
            const cx = x + p.side * (w * 0.04 + p.dx * R * 0.9 + part * w * 0.55), cy = y + p.dy * R, r = p.r * R * 1.3;
            if (cx + r < 0 || cx - r > w || cy - r > h) continue;
            glow(g, cx, cy, r, p.dy > 0.2 ? '#ffe3ee' : '#ffffff', 0.75 * (1 - part * 0.5));
        }
        if (u > 0.45) fx.every('sc', 6, dt, () => fx.fall('feather', ['#ffffff', '#fff8e1', a.col]));
    };
}

// ---------------------------------------------------------------- Everything At Once: every aura's name, and a tesseract
function everything(a: Aura, fx: CutFx): Scene {
    const pool = [...AURA.values()].filter((o) => tierRank(o.tier) < tierRank('impossible') && o.id !== a.id).sort(() => Math.random() - 0.5);
    const font = (typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement).getPropertyValue('--wk-font-d').trim() : '') || 'system-ui, sans-serif';
    const V: number[][] = [];
    for (let i = 0; i < 16; i++) V.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1]);
    const E: [number, number][] = [];
    for (let i = 0; i < 16; i++) for (let b = 0; b < 4; b++) { const j = i ^ (1 << b); if (j > i) E.push([i, j]); }
    let idx = 0, next = 0, nx = 0, ny = 0, rot = 0, size = 40;
    return ({ g, x, y, R, w, h, u, s, dt }) => {
        // the names, flashing faster and faster, each in its own colour
        if (u < 0.86 && pool.length) {
            if ((next -= dt) <= 0) {
                idx++; next = 0.3 - 0.265 * seg(u, 0, 0.8);
                nx = x + rnd(-0.32, 0.32) * w; ny = y + rnd(-0.3, 0.38) * h; rot = rnd(-0.25, 0.25); size = rnd(28, 72) * (0.8 + 0.4 * seg(u, 0, 0.8));
            }
            const o = pool[idx % pool.length]!;
            g.globalCompositeOperation = 'source-over';
            g.fillStyle = rgba(o.col, 0.1); g.fillRect(0, 0, w, h);
            g.save(); g.translate(nx, ny); g.rotate(rot);
            g.font = `400 ${size.toFixed(0)}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
            g.shadowColor = o.col; g.shadowBlur = 24; g.fillStyle = o.col; g.globalAlpha = 0.9;
            g.fillText(o.name, 0, 0);
            g.restore(); g.globalAlpha = 1; g.shadowBlur = 0;
        }
        // the tesseract, turning through the fourth dimension, growing
        const S = R * (0.35 + 0.95 * easeOut(seg(u, 0, 0.9))), spin = 1 + 3 * seg(u, 0.75, 1);
        const a1 = s * 0.9 * spin, a2 = s * 0.55 * spin, a3 = s * 0.3;
        const P = V.map(([px, py, pz, pw]) => {
            let X = px! * Math.cos(a1) - pw! * Math.sin(a1); const W = px! * Math.sin(a1) + pw! * Math.cos(a1);
            const Y = py! * Math.cos(a2) - pz! * Math.sin(a2); let Z = py! * Math.sin(a2) + pz! * Math.cos(a2);
            const X2 = X * Math.cos(a3) - Z * Math.sin(a3); Z = X * Math.sin(a3) + Z * Math.cos(a3); X = X2;
            const k = 1 / (2.6 - W), k2 = 1 / (3.4 - Z * k);
            return [x + X * k * k2 * S * 2.2, y + Y * k * k2 * S * 2.2];
        });
        g.globalCompositeOperation = 'lighter'; g.lineWidth = 2.2; g.lineCap = 'round';
        const white = seg(u, 0.84, 1);
        E.forEach(([i, j], n) => {
            g.strokeStyle = white > 0 ? `rgba(255,255,255,${(0.5 + 0.5 * white).toFixed(3)})` : hsl(n * 11 + s * 120, 62, 0.9);
            g.beginPath(); g.moveTo(P[i]![0]!, P[i]![1]!); g.lineTo(P[j]![0]!, P[j]![1]!); g.stroke();
        });
        for (const [px, py] of P) glow(g, px!, py!, 10, '#ffffff', 0.8);
        glow(g, x, y, S * (0.6 + white), hsl(s * 200, 70), 0.35 + 0.4 * white);
        fx.every('sc', 40, dt, () => fx.square(['#ff4d6d', '#ffd60a', '#3ddc84', '#4dabf7', '#b77cff']));
    };
}

// ---------------------------------------------------------------- Zero Point: a black hole swallowing the light
function zeropoint(a: Aura, _fx: CutFx): Scene {
    const bits = Array.from({ length: 300 }, () => ({ r: rnd(0.2, 1.2), a: Math.random() * TAU, c: Math.random() }));
    return ({ g, x, y, R, w, h, u, s, dt }) => {
        const grow = easeOut(seg(u, 0, 0.3)), shut = easeIn(seg(u, 0.78, 0.97)), S = grow * (1 - shut);
        const D = Math.hypot(w, h) * 0.6;
        g.globalCompositeOperation = 'lighter';
        // light from all over the screen spiralling in
        g.lineCap = 'round';
        for (const b of bits) {
            const pull = (0.05 + 0.32 / (b.r + 0.12)) * (0.4 + grow);
            const r0 = b.r;
            b.r -= pull * dt * 0.5; b.a += dt * (0.5 / (b.r + 0.08)) * (0.5 + grow);
            if (b.r < 0.06) { if (u < 0.75) { b.r = rnd(0.9, 1.25); b.a = Math.random() * TAU; } else { b.r = -1; } }
            if (b.r < 0) continue;
            const p0 = r0 * D, p1 = b.r * D;
            g.strokeStyle = b.c < 0.5 ? rgba(a.col, 0.8) : 'rgba(255,255,255,0.75)';
            g.lineWidth = 1 + (1 - Math.min(1, b.r)) * 2;
            g.beginPath(); g.moveTo(x + Math.cos(b.a - 0.05) * p0, y + Math.sin(b.a - 0.05) * p0 * 0.75); g.lineTo(x + Math.cos(b.a) * p1, y + Math.sin(b.a) * p1 * 0.75); g.stroke();
        }
        if (S > 0.001) {
            // the disk: the far half, the hole, then the near half over it
            const disk = (from: number, to: number) => {
                for (let i = 0; i < 36; i++) {
                    const f = i / 36, rr = R * (0.34 + 0.75 * f) * S, start = s * (3.4 - 2.6 * f) + i * 0.7;
                    g.strokeStyle = f < 0.3 ? `rgba(255,255,255,${(0.55 * (1 - f)).toFixed(3)})` : rgba(a.col, 0.55 * (1 - f));
                    g.lineWidth = 2 + (1 - f) * 3;
                    g.beginPath(); g.ellipse(x, y, rr, rr * 0.26, -0.18, from + (start % 0.6), to); g.stroke();
                }
            };
            disk(Math.PI, TAU);
            g.globalCompositeOperation = 'source-over';
            g.fillStyle = '#000'; g.beginPath(); g.arc(x, y, R * 0.28 * S, 0, TAU); g.fill();
            g.globalCompositeOperation = 'lighter';
            g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 2.5; g.shadowColor = a.col; g.shadowBlur = 20;
            g.beginPath(); g.arc(x, y, R * 0.3 * S, 0, TAU); g.stroke(); g.shadowBlur = 0;
            disk(0, Math.PI);
        }
        // what's left: one point of light
        if (shut > 0.5) glow(g, x, y, 6 + 10 * seg(u, 0.9, 1), '#ffffff', seg(shut, 0.5, 1));
    };
}

// ---------------------------------------------------------------- The Wobbleverse: pulling back from you to everything
function wobbleverse(a: Aura, _fx: CutFx): Scene {
    const houses = Array.from({ length: 12 }, (_, i) => ({ a: (i / 12) * TAU + rnd(-0.1, 0.1), r: rnd(40, 58), s: rnd(7, 11) }));
    const arm = Array.from({ length: 900 }, (_, i) => { const t = Math.random(); return { t, arm: i % 3, j: rnd(-0.18, 0.18), jr: rnd(0.9, 1.1) }; });
    const far = Array.from({ length: 70 }, () => ({ a: Math.random() * TAU, r: rnd(25_000, 160_000), s: rnd(2_000, 6_000), rot: Math.random() * TAU, h: Math.random() * 360 }));
    return ({ g, x, y, R, w, u, s }) => {
        const zoom = Math.exp(easeInOut(seg(u, 0.04, 0.86)) * Math.log(900)), shut = easeIn(seg(u, 0.86, 1)), k = (1 - shut) / zoom;
        const vis = (sr: number) => smooth(1.5, 10, sr) * (1 - smooth(w * 0.7, w * 2, sr));
        g.globalCompositeOperation = 'lighter';
        // the orb shrinks to you
        glow(g, x, y, R * 0.8 * (1 - easeOut(seg(u, 0, 0.1))), a.col2, 0.9);
        glow(g, x, y, 10, '#ffffff', 1 - shut);
        // the town round you
        let v = vis(60 * k);
        if (v > 0.01) for (const hs of houses) {
            const hx = x + Math.cos(hs.a) * hs.r * k, hy = y + Math.sin(hs.a) * hs.r * k, sz = hs.s * k;
            g.fillStyle = rgba(a.col2, 0.8 * v); g.fillRect(hx - sz / 2, hy - sz / 2, sz, sz);
            g.beginPath(); g.moveTo(hx - sz * 0.7, hy - sz / 2); g.lineTo(hx, hy - sz * 1.2); g.lineTo(hx + sz * 0.7, hy - sz / 2); g.fill();
        }
        // the world it's on
        v = vis(170 * k);
        if (v > 0.01) {
            g.strokeStyle = rgba(a.col2, 0.7 * v); g.lineWidth = 2; g.beginPath(); g.arc(x, y, 170 * k, 0, TAU); g.stroke();
            glow(g, x, y, 200 * k, '#4dabf7', 0.25 * v);
        }
        // the worlds going round the same star
        v = vis(1_800 * k);
        if (v > 0.01) for (let i = 1; i <= 4; i++) {
            const rr = 450 * i * k; g.strokeStyle = `rgba(255,255,255,${(0.25 * v).toFixed(3)})`; g.lineWidth = 1; g.beginPath(); g.arc(x - 450 * k, y, rr, 0, TAU); g.stroke();
            const pa = s * (0.8 / i) + i * 2; glow(g, x - 450 * k + Math.cos(pa) * rr, y + Math.sin(pa) * rr, 4 + i, hsl(i * 80 + s * 40, 65), v);
        }
        // the galaxy, turning
        v = vis(14_000 * k);
        if (v > 0.01) {
            const gr = 14_000 * k;
            for (const st of arm) {
                const rr = gr * Math.pow(st.t, 0.75) * st.jr, ang = st.arm * (TAU / 3) + st.t * 5 + st.j + s * 0.25;
                const px = x + Math.cos(ang) * rr, py = y + Math.sin(ang) * rr * 0.55;
                g.fillStyle = hsl(st.t * 260 + s * 30, 72, v * (1 - st.t * 0.6)); g.fillRect(px - 1, py - 1, 2, 2);
            }
            glow(g, x, y, gr * 0.25, '#fff3d6', 0.6 * v);
        }
        // and all the galaxies past it
        v = vis(160_000 * k);
        if (v > 0.01) for (const f of far) {
            const px = x + Math.cos(f.a) * f.r * k, py = y + Math.sin(f.a) * f.r * k * 0.7, sz = Math.max(2, f.s * k);
            glow(g, px, py, sz * 2, hsl(f.h + s * 20, 70), 0.7 * v);
        }
        if (shut > 0) glow(g, x, y, 12 + 50 * shut, '#ffffff', shut);
    };
}

// ---------------------------------------------------------------- Paradox: an eye opens in the rift, and sees you
function paradox(a: Aura, fx: CutFx): Scene {
    return ({ g, x, y, R, w, u, s, dt }) => {
        const open = easeOut(seg(u, 0.08, 0.4)) * (1 - easeIn(seg(u, 0.88, 1))), W = R * 1.25, H = R * 0.62 * open;
        const eye = (ox: number, oy: number, col: string, alpha: number) => {
            g.save(); g.translate(x + ox, y + oy); g.globalAlpha = alpha;
            // the lids
            g.beginPath(); g.moveTo(-W, 0); g.quadraticCurveTo(0, -H * 2, W, 0); g.quadraticCurveTo(0, H * 2, -W, 0); g.closePath();
            g.strokeStyle = col; g.lineWidth = 3; g.stroke();
            g.save(); g.clip();
            // the iris, turning rings, and a pupil that widens when it finds you
            const ir = R * 0.42, pupil = R * (0.08 + 0.12 * easeOut(seg(u, 0.45, 0.6)));
            const ig = g.createRadialGradient(0, 0, pupil, 0, 0, ir);
            ig.addColorStop(0, rgba(a.col2, 0.8)); ig.addColorStop(0.5, rgba(a.col2, 0.35)); ig.addColorStop(0.85, rgba(a.col, 0.45)); ig.addColorStop(1, rgba(a.col, 0));
            g.fillStyle = ig; g.beginPath(); g.arc(0, 0, ir, 0, TAU); g.fill();
            g.lineWidth = 1.2;
            for (let i = 0; i < 64; i++) {
                const ang = (i / 64) * TAU + Math.sin(i * 3.1) * 0.05, r1 = ir * (0.7 + 0.25 * Math.abs(Math.sin(i * 1.7)));
                g.strokeStyle = i % 3 ? rgba(a.col, 0.55) : rgba('#ffffff', 0.4);
                g.beginPath(); g.moveTo(Math.cos(ang) * pupil * 1.1, Math.sin(ang) * pupil * 1.1); g.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1); g.stroke();
            }
            g.strokeStyle = rgba('#ffffff', 0.5); g.lineWidth = 1.5;
            for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(0, 0, ir * (0.55 + i * 0.16), s * (i % 2 ? -1.4 : 1.1) + i, s * (i % 2 ? -1.4 : 1.1) + i + 4.2); g.stroke(); }
            g.fillStyle = '#000'; g.beginPath(); g.arc(0, 0, pupil, 0, TAU); g.fill();
            glow(g, -pupil * 0.6, -pupil * 0.6, pupil * 0.7, '#ffffff', 0.9);
            g.restore(); g.restore();
        };
        g.globalCompositeOperation = 'lighter';
        // doubles of it, split into cyan and magenta, drifting apart and back
        const split = 6 + 22 * Math.abs(Math.sin(s * 2.3)) * seg(u, 0.3, 0.9);
        eye(-split, 0, a.col, 0.55); eye(split, 0, a.col2, 0.55);
        eye(0, 0, '#ffffff', 1);
        // and the screen tearing into slices now and then
        if (Math.sin(s * 9) > 0.7) for (let i = 0; i < 4; i++) {
            const sy = y + rnd(-1, 1) * R * 1.2, sh = rnd(4, 18);
            g.fillStyle = rgba(i % 2 ? a.col : a.col2, 0.35); g.fillRect(0, sy, w, sh);
        }
        fx.every('sc', 30, dt, () => fx.square([a.col, a.col2, '#ffffff']));
    };
}

// ---------------------------------------------------------------- The Tear: the screen rips open onto what's behind it
function tear(a: Aura, fx: CutFx): Scene {
    // the rip's jagged path, top to bottom (x offsets in units of R)
    const path = Array.from({ length: 24 }, (_, i) => [rnd(-0.12, 0.12) + Math.sin(i * 0.9) * 0.06, i / 23] as const);
    return ({ g, x, w, h, R, u, s, dt }) => {
        const rip = easeOut(seg(u, 0.05, 0.3)), wide = easeInOut(seg(u, 0.25, 0.75)) * (1 - easeIn(seg(u, 0.86, 0.98)));
        const half = (side: number) => {
            g.beginPath();
            path.forEach(([ox, oy], i) => {
                const yy = oy * h * rip, bulge = Math.sin(oy * Math.PI) * (R * 0.06 + R * 0.9 * wide) * (0.75 + 0.25 * Math.sin(oy * 13 + s * 3));
                const xx = x + ox * R + side * bulge;
                if (i === 0) g.moveTo(xx, yy); else g.lineTo(xx, yy);
            });
        };
        // inside: a stream of colour and falling squares
        g.save();
        half(-1); for (let i = path.length - 1; i >= 0; i--) { const [ox, oy] = path[i]!; const yy = oy * h * rip, bulge = Math.sin(oy * Math.PI) * (R * 0.06 + R * 0.9 * wide) * (0.75 + 0.25 * Math.sin(oy * 13 + s * 3)); g.lineTo(x + ox * R + bulge, yy); }
        g.closePath(); g.clip();
        const ig = g.createLinearGradient(x - R, 0, x + R, 0);
        ig.addColorStop(0, rgba(a.col, 0.9)); ig.addColorStop(0.5, '#ffffff'); ig.addColorStop(1, rgba(a.col2, 0.9));
        g.fillStyle = ig; g.fillRect(x - R * 1.2, 0, R * 2.4, h);
        for (let i = 0; i < 40; i++) {
            const yy = ((s * (200 + i * 13) + i * 97) % (h + 40)) - 20, xx = x + Math.sin(i * 7.7) * R * 0.8;
            g.fillStyle = i % 3 ? rgba(a.col, 0.8) : rgba(a.col2, 0.8); g.fillRect(xx, yy, 6 + (i % 4) * 4, 3 + (i % 3) * 2);
        }
        g.restore();
        // its glowing edges, split into colours
        g.globalCompositeOperation = 'lighter'; g.lineJoin = 'bevel';
        for (const [side, col] of [[-1, a.col], [1, a.col2]] as const) {
            half(side); g.strokeStyle = col; g.lineWidth = 3; g.shadowColor = col; g.shadowBlur = 16; g.stroke();
        }
        g.shadowBlur = 0;
        if (rip > 0 && rip < 1) glow(g, x + path[Math.floor(rip * 23)]![0] * R, rip * h, 40, '#ffffff', 1);
        fx.every('sc', 20 + 60 * wide, dt, () => fx.square([a.col, a.col2, '#ffffff']));
        void w;
    };
}
