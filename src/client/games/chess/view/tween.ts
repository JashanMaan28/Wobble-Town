// Godot-style tweens as promises: what CAG's client awaited with `ToSignal(tween, Finished)`. Driven by one Tweens per
// scene (update(dt) every drawn frame), so nothing runs while the scene is gone and dispose() stops everything.

export type Trans = 'linear' | 'sine' | 'quad' | 'back';
export type Ease = 'in' | 'out' | 'inOut';

/** Godot's transition curves; Godot's default ease is in-out. */
export function ease(t: number, trans: Trans = 'linear', e: Ease = 'inOut'): number {
    const f = (x: number): number => {
        switch (trans) {
            case 'sine': return 1 - Math.cos(x * Math.PI / 2);
            case 'quad': return x * x;
            case 'back': { const s = 1.70158; return x * x * ((s + 1) * x - s); }
            default: return x;
        }
    };
    if (trans === 'linear') return t;
    if (e === 'in') return f(t);
    if (e === 'out') return 1 - f(1 - t);
    return t < 0.5 ? f(t * 2) / 2 : 1 - f((1 - t) * 2) / 2;
}

interface Job { t: number; seconds: number; step(t: number): void; done(): void; dead: boolean }

export class Tweens {
    private jobs: Job[] = [];
    private stopped = false;
    /** seconds since the scene started (Godot's TIME for shaders and flicker) */
    time = 0;

    /** runs `step` with t going 0 → 1 (eased) over `seconds`, then resolves */
    run(seconds: number, step: (t: number) => void, trans: Trans = 'linear', e: Ease = 'inOut'): Promise<void> {
        return new Promise((resolve) => {
            if (this.stopped) { resolve(); return; }
            if (seconds <= 0) { step(1); resolve(); return; }
            step(0);
            this.jobs.push({ t: 0, seconds, step: (x) => step(ease(x, trans, e)), done: resolve, dead: false });
        });
    }

    wait(seconds: number): Promise<void> {
        return this.run(seconds, () => { /* only time passes */ });
    }

    /** the next drawn frame */
    frame(): Promise<void> {
        return this.run(1e-6, () => { /* nothing */ });
    }

    /** a chain of steps one after the other (Godot's sequential tween) */
    async seq(steps: (() => Promise<void>)[]): Promise<void> {
        for (const s of steps) await s();
    }

    update(dt: number): void {
        this.time += dt;
        if (this.jobs.length === 0) return;
        const jobs = this.jobs;
        this.jobs = [];
        for (const j of jobs) {
            if (j.dead) continue;
            j.t += dt;
            const x = Math.min(1, j.t / j.seconds);
            j.step(x);
            if (x >= 1) { j.dead = true; j.done(); } else this.jobs.push(j);
        }
    }

    /** finish nothing more; pending promises resolve so awaiting code unwinds */
    dispose(): void {
        this.stopped = true;
        for (const j of this.jobs) j.done();
        this.jobs = [];
    }
}

/** Godot's Mathf.AngleDifference: the shortest signed turn from a to b */
export function angleDifference(a: number, b: number): number {
    const d = ((b - a) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    return d;
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
export const smoothstep = (e0: number, e1: number, x: number): number => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
};
