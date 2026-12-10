// Mr. Sigma's rig: every jump is graphed. While he is in the air a chalk line follows his path from little x/y axes
// at the take-off point. When he lands the line stays on the board for a moment with its formula written at the top
// of the arc, then fades. A full-charge jump is his top lesson from Wobble Defense, the chirp: the chalk wiggles along
// the arc and the label reads y = sin x². Chalk dust puffs off him on take-off and landing. Visual only.

import { GROUND } from '../rules';
import type { Actor } from '../physics';
import type { Rig } from './index';

const STEP = 1000 / 60;
/** frames a finished graph stays up (the last third fades) */
const KEEP = 110;
/** how far (px) he must rise for it to count as a jump: a drop (the kick-off, a bump) isn't graphed */
const RISE = 18;

interface Graph {
    xs: number[]; ys: number[];
    /** how far it has risen above where it left the ground */
    rise: number;
    /** where it took off: the axes' origin */
    ox: number; oy: number;
    chirp: boolean;
    /** frames since landing; -1 while still being drawn */
    age: number;
}
interface State { t: number; px: number; py: number; cur: Graph | null; done: Graph[]; chirpNext: boolean }

const states = new WeakMap<Actor, State>();
const floorOf = (p: Actor) => GROUND + p.radius * 0.7 - 2;
const airborne = (p: Actor) => p.y + p.radius < GROUND - 4;

function step(st: State, p: Actor): void {
    if (airborne(p)) {
        if (!st.cur) { st.cur = { xs: [], ys: [], rise: 0, ox: p.x, oy: floorOf(p) - 6, chirp: st.chirpNext, age: -1 }; st.chirpNext = false; }
        st.cur.xs.push(p.x); st.cur.ys.push(p.y);
        st.cur.rise = Math.max(st.cur.rise, st.cur.ys[0]! - p.y);
        if (st.cur.xs.length > 400) { st.cur.xs.shift(); st.cur.ys.shift(); }
    } else if (st.cur) {
        // landed: keep the graph if it was a real jump, not a bump
        if (st.cur.rise >= RISE) { st.cur.age = 0; st.done.push(st.cur); if (st.done.length > 3) st.done.shift(); }
        st.cur = null;
    }
    for (const g of st.done) g.age++;
    st.done = st.done.filter((g) => g.age < KEEP);
}

/** a cheap, steady wobble for the chalk's second stroke */
const jit = (i: number, k: number) => Math.sin(i * 12.9898 + k * 78.233) * 1.2;

function chalkPath(g: CanvasRenderingContext2D, xs: number[], ys: number[], chirp: boolean, k: number): void {
    const n = xs.length;
    g.beginPath();
    for (let i = 0; i < n; i++) {
        let x = xs[i]!, y = ys[i]!;
        if (chirp && n > 2) {
            // sin x²: the wiggle quickens along the arc, across the path
            const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
            let nx = -(ys[b]! - ys[a]!), ny = xs[b]! - xs[a]!;
            const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
            const s = (i / 30) * 2.2, w = Math.sin(s * s) * 9;
            x += nx * w; y += ny * w;
        }
        x += jit(i, k); y += jit(i + 7, k);
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
}

function drawGraph(g: CanvasRenderingContext2D, gr: Graph): void {
    const n = gr.xs.length;
    if (n < 2 || gr.rise < RISE) return;
    const fade = gr.age < 0 ? 1 : Math.min(1, (KEEP - gr.age) / (KEEP / 3));
    const dir = gr.xs[n - 1]! >= gr.ox ? 1 : -1;
    // the axes at take-off
    g.strokeStyle = `rgba(255,255,255,${0.5 * fade})`; g.lineWidth = 1.5; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(gr.ox - dir * 10, gr.oy); g.lineTo(gr.ox + dir * 34, gr.oy);
    g.moveTo(gr.ox + dir * 34, gr.oy); g.lineTo(gr.ox + dir * 28, gr.oy - 4); g.moveTo(gr.ox + dir * 34, gr.oy); g.lineTo(gr.ox + dir * 28, gr.oy + 4);
    g.moveTo(gr.ox, gr.oy + 8); g.lineTo(gr.ox, gr.oy - 36);
    g.moveTo(gr.ox, gr.oy - 36); g.lineTo(gr.ox - 4, gr.oy - 30); g.moveTo(gr.ox, gr.oy - 36); g.lineTo(gr.ox + 4, gr.oy - 30);
    g.stroke();
    g.fillStyle = `rgba(255,255,255,${0.55 * fade})`; g.font = 'italic 11px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('x', gr.ox + dir * 40, gr.oy + 1); g.fillText('y', gr.ox + dir * 7, gr.oy - 40);
    // the graph: a solid chalk stroke and a fainter, rougher one over it
    g.lineJoin = 'round';
    chalkPath(g, gr.xs, gr.ys, gr.chirp, 0);
    g.strokeStyle = `rgba(250,250,245,${0.7 * fade})`; g.lineWidth = 3; g.stroke();
    chalkPath(g, gr.xs, gr.ys, gr.chirp, 1);
    g.strokeStyle = `rgba(255,255,255,${0.3 * fade})`; g.lineWidth = 1.2; g.stroke();
    // the formula at the top of the arc, once it has one
    let top = 0;
    for (let i = 1; i < n; i++) if (gr.ys[i]! < gr.ys[top]!) top = i;
    if (gr.age >= 0 || top < n - 4) {
        g.font = `italic 700 ${gr.chirp ? 17 : 15}px Georgia, serif`;
        const text = gr.chirp ? 'y = sin x²' : 'y = −x²', x = gr.xs[top]!, y = gr.ys[top]! - 52;
        g.lineWidth = 3; g.strokeStyle = `rgba(20,40,60,${0.35 * fade})`; g.strokeText(text, x, y);
        g.fillStyle = `rgba(255,255,250,${0.92 * fade})`; g.fillText(text, x, y);
    }
}

export const sigma: Rig = {
    behind(g, p, t) {
        let st = states.get(p);
        if (!st || t < st.t || t - st.t > 1000 || Math.hypot(p.x - st.px, p.y - st.py) > 140) {
            st = { t, px: p.x, py: p.y, cur: null, done: [], chirpNext: st?.chirpNext ?? false };
            states.set(p, st);
        }
        const n = Math.min(4, Math.round((t - st.t) / STEP));
        for (let i = 0; i < n; i++) step(st, p);
        if (n > 0) st.t += n * STEP;
        st.px = p.x; st.py = p.y;
        g.save();
        for (const gr of st.done) drawGraph(g, gr);
        if (st.cur) drawGraph(g, st.cur);
        g.restore();
    },
    splash(kind, p, power, emit) {
        const floor = floorOf(p), chalk = ['#ffffff', '#f3f1ea', '#dcdad2', 'rgba(255,255,255,0.7)'];
        if (kind === 'jump') {
            const full = power > 0.95, st = states.get(p);
            // the jump's own graph picks this up (it may already have started: the splash can come a frame late)
            if (st) { if (st.cur && st.cur.xs.length < 6) st.cur.chirp = full; else st.chirpNext = full; }
            emit(p.x, floor - 4, 10 + Math.round(power * 14), { color: chalk, speed: 1.6 + power * 2.2, angle: -Math.PI / 2, spread: Math.PI * 0.9, life: 40, size: 3.4, gravity: -0.01, drag: 0.93 });
            if (full) emit(p.x, p.y, 22, { color: ['#ffffff', '#fff6c8'], speed: 3.5, spread: Math.PI * 2, life: 34, size: 2.2, gravity: 0.02, drag: 0.92 });
        } else {
            if (power < 2) return;
            const k = Math.min(1, power / 14);
            for (const s of [-1, 1]) emit(p.x + s * p.radius * 0.6, floor - 3, 5 + Math.round(k * 10), { color: chalk, speed: 1.2 + k * 2.4, angle: -Math.PI / 2 + s * 1.1, spread: 0.6, life: 38, size: 3.2, gravity: -0.01, drag: 0.92 });
        }
    },
};
