// One go at a course, as a little state machine with no three.js or DOM in it (trial.ts drives it from the town).
//
//   idle       nothing running
//   countdown  you stand on the start line while it counts 3, 2, 1 (you can't move yet)
//   running    the clock runs on the fixed step; cross the gates in order, then the start line again to finish
//   finished   the result stays up until you start again or walk off
//
// Time is the sum of the fixed steps (so it doesn't care about the frame rate or a stutter), and a gate's split is
// placed inside the step where you crossed it. The best record is handed in at the start; whether it's beaten is
// worked out here, but saving it is the caller's job (best.ts).

import { gateCross, type Course } from './course';

export type Phase = 'idle' | 'countdown' | 'running' | 'finished';

/** why a run stopped before the finish */
export type EndReason = 'quit' | 'reset' | 'teleport' | 'vehicle' | 'seat' | 'minigame' | 'left' | 'timeout' | 'restart';

/** the best run so far on a course: its time and when it passed each gate (the last is the finish) */
export interface BestRecord { time: number; splits: number[]; at: number }

export interface RunResult {
    time: number;
    splits: number[];
    /** the best before this run (null: the first finish) */
    prev: number | null;
    /** a new best (never with powers on) */
    newBest: boolean;
    /** admin powers changed how you move during the run: it doesn't count as a best */
    assisted: boolean;
    /** chained hops (the second and third hops of a skip chain) during the run */
    skips: number;
}

export type RunEvent =
    | { kind: 'beat'; n: number }
    | { kind: 'go' }
    | { kind: 'gate'; index: number; t: number; delta: number | null }
    | { kind: 'finish'; result: RunResult }
    | { kind: 'abort'; reason: EndReason };

/** how the countdown goes: three beats of this long each, then go */
export const BEAT_S = 0.5;
export const BEATS = 3;

/** where you were before this step and where you are now (y: height above the ground) */
export interface Move { ax: number; az: number; bx: number; bz: number; y: number }

export class TrialRun {
    phase: Phase = 'idle';
    /** the time on the clock (s) */
    t = 0;
    /** the countdown left (s) */
    cd = 0;
    /** the gate to take next: 1..gates.length - 1, then gates.length means the finish (the start line again) */
    next = 1;
    splits: number[] = [];
    assisted = false;
    skips = 0;
    best: BestRecord | null = null;
    result: RunResult | null = null;
    private out: RunEvent[] = [];

    constructor(readonly course: Course) {}

    get active(): boolean { return this.phase === 'countdown' || this.phase === 'running'; }
    /** the gate you're heading for (gates[0] when it's the finish) */
    get target(): number { return this.next % this.course.gates.length; }
    get finishing(): boolean { return this.next === this.course.gates.length; }

    /** start (or start over): the countdown begins */
    start(best: BestRecord | null): void {
        this.phase = 'countdown';
        this.t = 0; this.cd = BEATS * BEAT_S; this.next = 1;
        this.splits = []; this.assisted = false; this.skips = 0; this.result = null;
        this.best = best && best.splits.length === this.course.gates.length ? best : best ? { ...best, splits: [] } : null;
    }

    /** stop a run that's going; returns the event (null if nothing was running) */
    abort(reason: EndReason): RunEvent | null {
        if (!this.active) return null;
        this.phase = 'idle';
        return { kind: 'abort', reason };
    }

    /** put away a finished run's result */
    clear(): void { if (this.phase === 'finished') { this.phase = 'idle'; this.result = null; } }

    /** a hop of a skip chain took off (tier 1..3) */
    hop(tier: number): void { if (this.phase === 'running' && tier >= 2) this.skips++; }

    /** a power changed how you move: this run won't count */
    assist(): void { if (this.active) this.assisted = true; }

    /** one fixed step; returns what happened in it (the array is reused, read it before the next step) */
    step(dt: number, m: Move): readonly RunEvent[] {
        const out = this.out;
        out.length = 0;
        if (this.phase === 'countdown') {
            const before = this.cd;
            this.cd -= dt;
            // a beat as the count passes 3, 2 and 1 (the first at the very start)
            for (let n = BEATS; n >= 1; n--) {
                const at = n * BEAT_S;
                if (before >= at - 1e-9 && this.cd < at - 1e-9 && n < BEATS) out.push({ kind: 'beat', n });
            }
            if (this.cd <= 0) {
                this.phase = 'running';
                this.t = -this.cd;
                this.cd = 0;
                out.push({ kind: 'go' });
            }
            return out;
        }
        if (this.phase !== 'running') return out;
        const t0 = this.t;
        this.t += dt;
        const c = this.course, gate = c.gates[this.target]!;
        const k = gateCross(gate, m.ax, m.az, m.bx, m.bz, m.y);
        if (k >= 0) {
            const at = t0 + dt * k, index = this.next;
            this.splits.push(at);
            const bs = this.best?.splits[index - 1];
            const delta = bs !== undefined ? at - bs : null;
            if (this.finishing) {
                const prev = this.best ? this.best.time : null;
                const result: RunResult = { time: at, splits: this.splits.slice(), prev, newBest: !this.assisted && (prev === null || at < prev), assisted: this.assisted, skips: this.skips };
                this.result = result;
                this.phase = 'finished';
                this.t = at;
                out.push({ kind: 'gate', index, t: at, delta });
                out.push({ kind: 'finish', result });
                return out;
            }
            this.next++;
            out.push({ kind: 'gate', index, t: at, delta });
        }
        if (this.t > c.limit) { this.phase = 'idle'; out.push({ kind: 'abort', reason: 'timeout' }); }
        else if (Math.hypot(m.bx - c.bounds.x, m.bz - c.bounds.z) > c.bounds.r) { this.phase = 'idle'; out.push({ kind: 'abort', reason: 'left' }); }
        return out;
    }
}

/** what to tell the player when a run stops early */
export function endText(r: EndReason): string {
    switch (r) {
        case 'quit': return 'Race cancelled';
        case 'reset': return 'Race cancelled: you reset';
        case 'teleport': return 'Race cancelled: you were moved';
        case 'vehicle': return 'Race cancelled: no cars in the Festival Dash';
        case 'seat': return 'Race cancelled: you sat down';
        case 'minigame': return 'Race cancelled for the minigame';
        case 'left': return 'Race cancelled: you left the plaza';
        case 'timeout': return 'Race cancelled: out of time';
        case 'restart': return 'Restarting';
    }
}
