// The particles of a rare roll's moment (RngCut.tsx), on one 2D canvas over the screen: motes spiralling into the
// charging orb, warp streaks rushing at it, lightning arcing into it, the burst and its shockwaves, confetti cannons,
// and each tier's weather after it (sparks rising, gold confetti, petals, twinkling stars, falling feathers, glitch
// squares). Glowing ones are drawn from a cached glow sprite and added
// on; paper ones (confetti, petals, feathers) are painted normally.

export type Kind = 'spark' | 'shard' | 'confetti' | 'petal' | 'feather' | 'twinkle' | 'streak' | 'square' | 'ring' | 'arc';

interface P {
    k: Kind; x: number; y: number; vx: number; vy: number;
    /** gravity (px/s²) and how much speed is kept each second (0..1) */
    g: number; keep: number;
    life: number; max: number; size: number; col: string; rot: number; vr: number;
    /** pull toward a point (motes): the point and the strength */
    tx?: number; ty?: number; pull?: number;
    /** a ring's final radius; an arc's jagged path (x, y pairs) */
    r?: number; pts?: number[];
}

const LIT: ReadonlySet<Kind> = new Set(['spark', 'shard', 'twinkle', 'streak', 'square', 'ring', 'arc']);
const MAX = 1600;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const any = <T,>(l: readonly T[]): T => l[Math.floor(Math.random() * l.length)]!;

export class CutFx {
    w = 0;
    h = 0;
    private dpr = 1;
    private ps: P[] = [];
    private g: CanvasRenderingContext2D;
    private glow = new Map<string, HTMLCanvasElement>();
    private acc = new Map<string, number>();

    constructor(private cv: HTMLCanvasElement) {
        this.g = cv.getContext('2d')!;
        this.resize();
    }

    resize(): void {
        this.dpr = Math.min(2, window.devicePixelRatio || 1);
        this.w = window.innerWidth; this.h = window.innerHeight;
        this.cv.width = Math.round(this.w * this.dpr); this.cv.height = Math.round(this.h * this.dpr);
    }

    clear(): void { this.ps.length = 0; }

    /** `rate` a second, spread over frames (the leftover carries to the next frame) */
    every(key: string, rate: number, dt: number, fn: () => void): void {
        let a = (this.acc.get(key) ?? 0) + rate * dt;
        while (a >= 1) { fn(); a -= 1; }
        this.acc.set(key, a);
    }

    private add(p: P): void { if (this.ps.length < MAX) this.ps.push(p); }

    /** thrown out from a point */
    burst(x: number, y: number, n: number, cols: readonly string[], speed: number, kinds: readonly Kind[] = ['spark']): void {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, v = speed * Math.pow(Math.random(), 0.5) * rnd(0.4, 1), k = any(kinds);
            const paper = !LIT.has(k);
            // (lit ones fly well clear of the middle and go out quickly, so the name isn't sat in a ball of sparks)
            this.add({ k, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: paper ? 220 : 60, keep: paper ? 0.35 : 0.45, life: 0, max: paper ? rnd(0.9, 2.2) : rnd(0.55, 1.4),
                size: k === 'spark' ? rnd(6, 18) : k === 'streak' ? rnd(1.5, 3.5) : rnd(5, 11), col: any(cols), rot: Math.random() * 6.28, vr: rnd(-8, 8) });
        }
    }

    /** a shockwave: a ring racing out to radius r, starting `delay` seconds from now */
    ring(x: number, y: number, r: number, col: string, width = 6, delay = 0, life = 0.8): void {
        this.add({ k: 'ring', x, y, vx: 0, vy: 0, g: 0, keep: 1, life: -delay, max: life, size: width, col, rot: 0, vr: 0, r });
    }

    /** a crack of lightning from one point to another, there for a blink */
    arc(x0: number, y0: number, x1: number, y1: number, col: string, width = 2.5): void {
        const n = 16, pts = new Array<number>((n + 1) * 2), L = Math.hypot(x1 - x0, y1 - y0);
        pts[0] = x0; pts[1] = y0; pts[n * 2] = x1; pts[n * 2 + 1] = y1;
        // midpoint displacement: each level halves the step and the jitter
        for (let step = n, amp = L * 0.22; step > 1; step /= 2, amp *= 0.55) {
            for (let i = step / 2; i < n; i += step) {
                const a = i - step / 2, b = i + step / 2;
                pts[i * 2] = (pts[a * 2]! + pts[b * 2]!) / 2 + (Math.random() - 0.5) * amp;
                pts[i * 2 + 1] = (pts[a * 2 + 1]! + pts[b * 2 + 1]!) / 2 + (Math.random() - 0.5) * amp;
            }
        }
        this.add({ k: 'arc', x: x0, y: y0, vx: 0, vy: 0, g: 0, keep: 1, life: 0, max: rnd(0.09, 0.18), size: width, col, rot: 0, vr: 0, pts });
    }

    /** a cannon of confetti and sparks fired up and in from a point (the bottom corners) */
    cannon(x: number, y: number, dir: number, n: number, cols: readonly string[]): void {
        for (let i = 0; i < n; i++) {
            const a = -Math.PI / 2 + dir * rnd(0.15, 0.7), v = rnd(700, 1400), k: Kind = Math.random() < 0.7 ? 'confetti' : 'spark';
            this.add({ k, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 900, keep: 0.25, life: 0, max: rnd(1.6, 3.2), size: k === 'spark' ? rnd(5, 12) : rnd(7, 13),
                col: any(cols), rot: Math.random() * 6.28, vr: rnd(-10, 10) });
        }
    }

    /** a ring of motes spiralling into the orb */
    mote(cx: number, cy: number, r: number, col: string): void {
        const a = Math.random() * Math.PI * 2, d = r * rnd(1.6, 3.2);
        this.add({ k: 'spark', x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, vx: -Math.sin(a) * 140, vy: Math.cos(a) * 140, g: 0, keep: 0.4,
            life: 0, max: rnd(0.5, 0.9), size: rnd(4, 10), col, rot: 0, vr: 0, tx: cx, ty: cy, pull: 9 });
    }

    /** a streak rushing in from the edge of the screen */
    streak(cx: number, cy: number, col: string): void {
        const a = Math.random() * Math.PI * 2, d = Math.hypot(this.w, this.h) * 0.6;
        const v = rnd(900, 1500);
        this.add({ k: 'streak', x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, vx: -Math.cos(a) * v, vy: -Math.sin(a) * v, g: 0, keep: 1,
            life: 0, max: d / v * 0.92, size: rnd(1.5, 3), col, rot: 0, vr: 0 });
    }

    /** falling in from above the screen (confetti, petals, feathers) */
    fall(kind: Kind, cols: readonly string[]): void {
        const feather = kind === 'feather';
        this.add({ k: kind, x: rnd(-20, this.w + 20), y: -20, vx: rnd(-30, 30), vy: feather ? rnd(40, 80) : rnd(120, 260), g: feather ? 4 : 30, keep: 0.9,
            life: 0, max: rnd(3.5, 6), size: feather ? rnd(14, 24) : rnd(7, 12), col: any(cols), rot: Math.random() * 6.28, vr: rnd(-3, 3) });
    }

    /** rising from the bottom half (sparks, glitter) */
    rise(cols: readonly string[], kind: Kind = 'spark'): void {
        this.add({ k: kind, x: rnd(0, this.w), y: rnd(this.h * 0.55, this.h + 10), vx: rnd(-15, 15), vy: rnd(-120, -40), g: -10, keep: 0.8,
            life: 0, max: rnd(1.6, 3.2), size: rnd(4, 12), col: any(cols), rot: Math.random() * 6.28, vr: rnd(-4, 4) });
    }

    /** a star that twinkles where it is */
    twinkle(cols: readonly string[]): void {
        this.add({ k: 'twinkle', x: rnd(0, this.w), y: rnd(0, this.h), vx: 0, vy: 0, g: 0, keep: 1, life: 0, max: rnd(1.2, 3), size: rnd(5, 13), col: any(cols), rot: rnd(0, 0.8), vr: 0 });
    }

    /** a glitch square that blinks somewhere */
    square(cols: readonly string[]): void {
        this.add({ k: 'square', x: rnd(0, this.w), y: rnd(0, this.h), vx: rnd(-40, 40), vy: 0, g: 0, keep: 1, life: 0, max: rnd(0.15, 0.6), size: rnd(8, 46), col: any(cols), rot: 0, vr: 0 });
    }

    step(dt: number): void {
        const ps = this.ps;
        let j = 0;
        for (let i = 0; i < ps.length; i++) {
            const p = ps[i]!;
            p.life += dt;
            if (p.life >= p.max) continue;
            if (p.life < 0) { ps[j++] = p; continue; }
            if (p.pull && p.tx !== undefined && p.ty !== undefined) {
                p.vx += (p.tx - p.x) * p.pull * dt; p.vy += (p.ty - p.y) * p.pull * dt;
                if (Math.hypot(p.tx - p.x, p.ty - p.y) < 8) continue;
            }
            const k = Math.pow(p.keep, dt);
            p.vx *= k; p.vy = p.vy * k + p.g * dt;
            if (p.k === 'feather' || p.k === 'petal') p.vx += Math.sin(p.life * 2.2 + p.rot) * 40 * dt;
            p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
            ps[j++] = p;
        }
        ps.length = j;
    }

    draw(): void {
        const g = this.g;
        g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        g.clearRect(0, 0, this.w, this.h);
        for (const lit of [false, true]) {
            g.globalCompositeOperation = lit ? 'lighter' : 'source-over';
            for (const p of this.ps) {
                if (LIT.has(p.k) !== lit || p.life < 0) continue;
                const u = p.life / p.max;
                let a = Math.min(1, u * 8) * Math.min(1, (1 - u) * 3);
                if (p.k === 'twinkle') a *= 0.5 + 0.5 * Math.sin(p.life * 9 + p.x);
                if (p.k === 'square') a *= Math.random() < 0.3 ? 0.2 : 0.75;
                if (p.k === 'ring') a = Math.pow(1 - u, 1.4);
                if (p.k === 'arc') a = Math.random() < 0.25 ? 0.35 : 1;
                if (a <= 0.01) continue;
                g.globalAlpha = a;
                this.one(g, p);
            }
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
    }

    private one(g: CanvasRenderingContext2D, p: P): void {
        const s = p.size;
        switch (p.k) {
            case 'spark': { const img = this.glowOf(p.col); g.drawImage(img, p.x - s, p.y - s, s * 2, s * 2); return; }
            case 'streak': {
                g.strokeStyle = p.col; g.lineWidth = s; g.lineCap = 'round';
                g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.06, p.y - p.vy * 0.06); g.stroke();
                return;
            }
            case 'square': g.fillStyle = p.col; g.fillRect(p.x - s / 2, p.y - s / 4, s, s / 2); return;
            case 'ring': {
                const u = p.life / p.max, r = (p.r ?? 100) * (1 - Math.pow(1 - u, 3));
                g.strokeStyle = p.col; g.lineWidth = Math.max(0.5, s * (1 - u));
                g.beginPath(); g.arc(p.x, p.y, Math.max(0.1, r), 0, Math.PI * 2); g.stroke();
                return;
            }
            case 'arc': {
                const pts = p.pts!;
                g.lineJoin = 'round'; g.lineCap = 'round';
                for (const [w, col] of [[s * 4, p.col], [s, '#ffffff']] as const) {
                    g.strokeStyle = col; g.lineWidth = w; g.globalAlpha *= w > s ? 0.45 : 1;
                    g.beginPath(); g.moveTo(pts[0]!, pts[1]!);
                    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i]!, pts[i + 1]!);
                    g.stroke();
                    if (w > s) g.globalAlpha /= 0.45;
                }
                return;
            }
            case 'twinkle': {
                g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.col;
                for (const [w, h] of [[s * 0.18, s], [s, s * 0.18]] as const) { g.beginPath(); g.moveTo(0, -h); g.lineTo(w, 0); g.lineTo(0, h); g.lineTo(-w, 0); g.closePath(); g.fill(); }
                g.drawImage(this.glowOf(p.col), -s * 0.6, -s * 0.6, s * 1.2, s * 1.2);
                g.restore();
                return;
            }
            default: break;
        }
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.col;
        if (p.k === 'shard') { g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.45, s * 0.6); g.lineTo(-s * 0.45, s * 0.6); g.closePath(); g.fill(); }
        else if (p.k === 'confetti') { g.scale(1, Math.cos(p.life * 7 + p.rot)); g.fillRect(-s / 2, -s / 4, s, s / 2); }
        else if (p.k === 'petal') { g.beginPath(); g.ellipse(0, 0, s * 0.55, s * 0.28, 0, 0, Math.PI * 2); g.fill(); }
        else if (p.k === 'feather') {
            g.beginPath(); g.ellipse(0, 0, s * 0.22, s * 0.6, 0, 0, Math.PI * 2); g.fill();
            g.strokeStyle = 'rgba(180,150,80,0.7)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -s * 0.6); g.lineTo(0, s * 0.75); g.stroke();
        }
        g.restore();
    }

    /** a soft round glow in a colour (made once per colour) */
    private glowOf(col: string): HTMLCanvasElement {
        let c = this.glow.get(col);
        if (c) return c;
        c = document.createElement('canvas');
        c.width = c.height = 64;
        const x = c.getContext('2d')!, gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
        gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.18, col); gr.addColorStop(0.5, col + '55'); gr.addColorStop(1, col + '00');
        x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
        this.glow.set(col, c);
        return c;
    }
}
