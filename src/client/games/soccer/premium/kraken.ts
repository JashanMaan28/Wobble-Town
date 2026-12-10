// The Kraken's rig: eight arms, each a chain of points with its own physics (verlet: gravity, drag, a pull back
// toward the arm's resting curl, a slow wriggle), hanging from the bottom of the blob. They trail behind a jump,
// splay out on the grass when it sits, and flick when it lands. Jumps and landings splash. Visual only.

import { GROUND } from '../rules';
import type { Actor } from '../physics';
import type { Emit, Rig } from './index';

interface ArmDef {
    /** the root on the blob's bottom, × the radius (local, before the blob turns) */
    ax: number; ay: number;
    /** the resting direction (radians, 0 = straight down, + toward the blob's right) */
    dir: number;
    /** how much it curls toward its tip (radians, + clockwise) */
    curl: number;
    nodes: number; seg: number; width: number;
    /** the two long hunting tentacles end in a club */
    club: boolean;
    phase: number;
}

// six arms round the rim and two long tentacles from the middle, drawn back to front
const ARMS: ArmDef[] = [
    { ax: -0.3, ay: 1.45, dir: -0.35, curl: -0.9, nodes: 11, seg: 6.2, width: 3.6, club: true, phase: 0.4 },
    { ax: 0.3, ay: 1.45, dir: 0.35, curl: 0.9, nodes: 11, seg: 6.2, width: 3.6, club: true, phase: 2.1 },
    { ax: -0.78, ay: 1.05, dir: -1.25, curl: -1.6, nodes: 8, seg: 5.2, width: 5.6, club: false, phase: 1.3 },
    { ax: 0.78, ay: 1.05, dir: 1.25, curl: 1.6, nodes: 8, seg: 5.2, width: 5.6, club: false, phase: 3.7 },
    { ax: -0.58, ay: 1.3, dir: -0.85, curl: -1.3, nodes: 8, seg: 5.4, width: 6, club: false, phase: 5.2 },
    { ax: 0.58, ay: 1.3, dir: 0.85, curl: 1.3, nodes: 8, seg: 5.4, width: 6, club: false, phase: 0.9 },
    { ax: -0.24, ay: 1.5, dir: -0.4, curl: -1.1, nodes: 7, seg: 5.4, width: 6.4, club: false, phase: 4.4 },
    { ax: 0.24, ay: 1.5, dir: 0.4, curl: 1.1, nodes: 7, seg: 5.4, width: 6.4, club: false, phase: 2.8 },
];

const STEP = 1000 / 60;
const GRAVITY = 0.32, DRAG = 0.9, ITER = 3;

interface Arm { d: ArmDef; x: Float32Array; y: Float32Array; ox: Float32Array; oy: Float32Array }
interface Ripple { x: number; age: number; big: number }
interface State { arms: Arm[]; t: number; px: number; py: number; ripples: Ripple[] }

const states = new WeakMap<Actor, State>();

/** where the blobs' bottoms rest: they sit a little into the grass (the body reaches 1.7 × the radius down) */
const floorOf = (p: Actor) => GROUND + p.radius * 0.7 - 2;

/** a root and its resting direction in the world, for the blob as it is now */
function root(p: Actor, d: ArmDef, sx: number, sy: number): [number, number, number] {
    const r = p.radius, c = Math.cos(p.angle), s = Math.sin(p.angle);
    const lx = d.ax * r * sx, ly = d.ay * r * sy;
    return [p.x + lx * c - ly * s, p.y + lx * s + ly * c, d.dir - p.angle];
}

function fresh(p: Actor, t: number, sx: number, sy: number): State {
    const arms = ARMS.map((d): Arm => {
        const n = d.nodes, x = new Float32Array(n), y = new Float32Array(n);
        const [rx, ry, a0] = root(p, d, sx, sy);
        let a = a0, cx = rx, cy = ry;
        for (let i = 0; i < n; i++) {
            x[i] = cx; y[i] = Math.min(cy, floorOf(p));
            a += d.curl / n; cx += Math.sin(a) * d.seg; cy += Math.cos(a) * d.seg;
        }
        return { d, x, y, ox: x.slice(), oy: y.slice() };
    });
    return { arms, t, px: p.x, py: p.y, ripples: [] };
}

function step(st: State, p: Actor, t: number, sx: number, sy: number): void {
    const floor = floorOf(p), lean = Math.max(-1, Math.min(1, p.vx / 8));
    for (const arm of st.arms) {
        const { d, x, y, ox, oy } = arm, n = d.nodes;
        const [rx, ry, a0] = root(p, d, sx, sy);
        // move: verlet with drag and gravity, then a pull toward the resting curl (firm at the root, loose at the tip)
        let a = a0 - lean * 0.35, cx = rx, cy = ry;
        for (let i = 1; i < n; i++) {
            const k = i / (n - 1);
            a += (d.curl / n) * (1 + 0.4 * Math.sin(t * 0.0035 + d.phase + i * 0.7));
            cx += Math.sin(a) * d.seg; cy += Math.cos(a) * d.seg;
            const vx = (x[i]! - ox[i]!) * DRAG, vy = (y[i]! - oy[i]!) * DRAG;
            ox[i] = x[i]!; oy[i] = y[i]!;
            const pull = 0.16 * (1 - k) + 0.025;
            x[i] = x[i]! + vx + (cx - x[i]!) * pull;
            y[i] = y[i]! + vy + GRAVITY * (0.3 + k) + (cy - y[i]!) * pull;
        }
        x[0] = rx; y[0] = ry; ox[0] = rx; oy[0] = ry;
        // keep every link its length (the root is pinned), then keep the arm out of the ground
        for (let it = 0; it < ITER; it++) {
            for (let i = 1; i < n; i++) {
                const dx = x[i]! - x[i - 1]!, dy = y[i]! - y[i - 1]!, len = Math.hypot(dx, dy) || 1e-3, diff = (len - d.seg) / len;
                if (i === 1) { x[i] = x[i]! - dx * diff; y[i] = y[i]! - dy * diff; }
                else { x[i] = x[i]! - dx * diff * 0.5; y[i] = y[i]! - dy * diff * 0.5; x[i - 1] = x[i - 1]! + dx * diff * 0.5; y[i - 1] = y[i - 1]! + dy * diff * 0.5; }
            }
            for (let i = 1; i < n; i++) if (y[i]! > floor) { y[i] = floor; x[i] = x[i]! - (x[i]! - ox[i]!) * 0.35; }
        }
    }
    for (const rp of st.ripples) rp.age++;
    st.ripples = st.ripples.filter((rp) => rp.age < 42);
}

// ---------- drawing ----------
const SKIN = ['#b52a4a', '#7a1a3c', '#3d0a1f'];

/** a smooth path through the points */
function smooth(g: CanvasRenderingContext2D, xs: number[], ys: number[], from: number, to: number, move: boolean): void {
    const dir = to > from ? 1 : -1;
    if (move) g.moveTo(xs[from]!, ys[from]!); else g.lineTo(xs[from]!, ys[from]!);
    for (let i = from + dir; i !== to; i += dir) g.quadraticCurveTo(xs[i]!, ys[i]!, (xs[i]! + xs[i + dir]!) / 2, (ys[i]! + ys[i + dir]!) / 2);
    g.lineTo(xs[to]!, ys[to]!);
}

function drawArm(g: CanvasRenderingContext2D, arm: Arm): void {
    const { d, x, y } = arm, n = d.nodes;
    // the outline: both edges of a ribbon tapering from the root to a fine tip
    const lx: number[] = [], ly: number[] = [], rx: number[] = [], ry: number[] = [], nx: number[] = [], ny: number[] = [], w: number[] = [];
    for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
        let tx = x[b]! - x[a]!, ty = y[b]! - y[a]!;
        const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
        const k = i / (n - 1), wi = d.width * (1 - k * (d.club ? 0.72 : 0.86)) * (d.club && k > 0.75 ? 1 + (k - 0.75) * 3.2 : 1);
        nx.push(-ty); ny.push(tx); w.push(wi);
        lx.push(x[i]! - ty * wi); ly.push(y[i]! + tx * wi); rx.push(x[i]! + ty * wi); ry.push(y[i]! - tx * wi);
    }
    g.beginPath();
    smooth(g, lx, ly, 0, n - 1, true);
    g.quadraticCurveTo(x[n - 1]! + (x[n - 1]! - x[n - 2]!) * 0.9, y[n - 1]! + (y[n - 1]! - y[n - 2]!) * 0.9, rx[n - 1]!, ry[n - 1]!);
    smooth(g, rx, ry, n - 1, 0, false);
    g.closePath();
    const grad = g.createLinearGradient(x[0]!, y[0]!, x[n - 1]!, y[n - 1]!);
    grad.addColorStop(0, SKIN[0]!); grad.addColorStop(0.6, SKIN[1]!); grad.addColorStop(1, SKIN[2]!);
    g.fillStyle = grad; g.fill();
    g.strokeStyle = 'rgba(40,0,18,0.55)'; g.lineWidth = 1.5; g.stroke();
    // a lighter stripe on top, and suckers on the underside (the side the arm curls toward)
    const side = d.curl >= 0 ? -1 : 1;
    g.beginPath();
    for (let i = 0; i < n - 1; i++) { const px = x[i]! - nx[i]! * side * w[i]! * 0.45, py = y[i]! - ny[i]! * side * w[i]! * 0.45; if (i) g.lineTo(px, py); else g.moveTo(px, py); }
    g.strokeStyle = 'rgba(255,150,165,0.35)'; g.lineWidth = Math.max(1, d.width * 0.3); g.lineCap = 'round'; g.stroke();
    for (let i = 1; i < n; i++) {
        const k = i / (n - 1);
        if (d.club && k < 0.72) continue;
        const s = Math.max(0.9, w[i]! * 0.42);
        const px = x[i]! + nx[i]! * side * w[i]! * 0.5, py = y[i]! + ny[i]! * side * w[i]! * 0.5;
        g.beginPath(); g.arc(px, py, s, 0, Math.PI * 2);
        g.fillStyle = '#ffd6de'; g.fill();
        g.strokeStyle = 'rgba(120,20,50,0.6)'; g.lineWidth = 0.8; g.stroke();
        if (s > 1.6) { g.beginPath(); g.arc(px, py, s * 0.4, 0, Math.PI * 2); g.fillStyle = 'rgba(150,40,70,0.55)'; g.fill(); }
    }
}

function drawRipples(g: CanvasRenderingContext2D, st: State, floor: number): void {
    for (const rp of st.ripples) {
        const k = rp.age / 42, a = (1 - k) * 0.85;
        for (const ring of [1, 0.6]) {
            const rx = (12 + k * 70 * rp.big) * ring;
            g.beginPath(); g.ellipse(rp.x, floor + 1, rx, rx * 0.18, 0, 0, Math.PI * 2);
            g.strokeStyle = `rgba(160,230,255,${a * ring})`; g.lineWidth = 2.5 * (1 - k) + 0.5; g.stroke();
        }
    }
}

export const kraken: Rig = {
    headroom: 1.6,
    behind(g, p, t, sx, sy) {
        let st = states.get(p);
        // new, or the blob jumped somewhere (a kick-off, a reset): start the arms again where it is
        if (!st || t < st.t || t - st.t > 1000 || Math.hypot(p.x - st.px, p.y - st.py) > 140) { st = fresh(p, t, sx, sy); states.set(p, st); }
        const n = Math.min(4, Math.round((t - st.t) / STEP));
        for (let i = 0; i < n; i++) step(st, p, st.t + (i + 1) * STEP, sx, sy);
        if (n > 0) st.t += n * STEP;
        st.px = p.x; st.py = p.y;
        g.save();
        drawRipples(g, st, floorOf(p));
        g.lineJoin = 'round';
        for (const arm of st.arms) drawArm(g, arm);
        g.restore();
    },
    splash(kind, p, power, emit) {
        const floor = floorOf(p), st = states.get(p);
        const water = ['#e6fbff', '#9ee6ff', '#4cc3f0', '#ffffff'];
        if (kind === 'jump') {
            const c = power;
            emit(p.x, floor - 4, 12 + Math.round(c * 22), { color: water, speed: 3 + c * 4.5, angle: -Math.PI / 2, spread: Math.PI * 0.55, life: 34, size: 3, gravity: 0.26, drag: 0.985 });
            for (const s of [-1, 1]) emit(p.x + s * p.radius * 0.8, floor - 2, 6 + Math.round(c * 8), { color: water, speed: 2.5 + c * 3, angle: -Math.PI / 2 + s * 0.75, spread: 0.5, life: 28, size: 2.4, gravity: 0.24 });
            // a full-power jump: a puff of ink left hanging where it went up
            if (c > 0.95) emit(p.x, floor - 8, 16, { color: ['rgba(38,8,48,0.85)', 'rgba(70,18,84,0.7)', 'rgba(20,4,30,0.8)'], speed: 1.4, angle: Math.PI / 2, spread: Math.PI * 1.6, life: 46, size: 7, gravity: -0.015, drag: 0.93 });
            st?.ripples.push({ x: p.x, age: 0, big: 0.6 + c * 0.6 });
        } else {
            const v = power;
            if (v < 2) return;
            const k = Math.min(1, v / 14);
            for (const s of [-1, 1]) emit(p.x + s * p.radius * 0.5, floor - 2, 6 + Math.round(k * 14), { color: water, speed: 2 + k * 4, angle: -Math.PI / 2 + s * 0.55, spread: 0.7, life: 30, size: 2.8, gravity: 0.25 });
            emit(p.x, floor - 2, 4 + Math.round(k * 8), { color: water, speed: 1.5 + k * 2, angle: -Math.PI / 2, spread: 0.6, life: 24, size: 2.2, gravity: 0.22 });
            st?.ripples.push({ x: p.x, age: 0, big: 0.5 + k * 0.8 });
        }
    },
};
