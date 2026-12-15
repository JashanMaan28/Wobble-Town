import { describe, expect, it } from 'vitest';
import { STEP_DT, WALK, SPRINT } from '../../engine/constants';
import { PLAZA, RING, SPAWN_AT } from '../layout';
import { bestKey, loadBest, saveBest, type KeyValue } from './best';
import { FESTIVAL_DASH, GATE_SLACK, GATE_TOP, courseLength, crossedGate, fmtDelta, fmtTime, gateCross, guidePath, makeGates, type Course, type Gate } from './course';
import { BEATS, BEAT_S, TrialRun, endText, type BestRecord, type RunEvent } from './run';

const C = FESTIVAL_DASH;

/** a runner going through the middle of every gate in order and back under the arch, `speed` studs a second */
function lap(course: Course, opts: { speed?: number; skip?: number; from?: { x: number; z: number } } = {}): { x: number; z: number }[] {
    const g = course.gates, pts = [opts.from ?? course.start];
    for (let i = 1; i < g.length; i++) if (i !== opts.skip) pts.push(g[i]!);
    // the finish: a little past the arch's line
    const s = g[0]!;
    pts.push({ x: s.x + s.nx * 3, z: s.z + s.nz * 3 });
    return pts;
}

/** step a run along a polyline at a steady speed; returns every event and where it stopped */
function runAlong(run: TrialRun, pts: { x: number; z: number }[], speed: number, y = 0): RunEvent[] {
    const out: RunEvent[] = [];
    let x = pts[0]!.x, z = pts[0]!.z;
    // the countdown first, standing still
    for (let i = 0; i < 200 && run.phase === 'countdown'; i++) out.push(...run.step(STEP_DT, { ax: x, az: z, bx: x, bz: z, y }));
    for (let k = 1; k < pts.length && run.phase === 'running'; k++) {
        const b = pts[k]!;
        while (run.phase === 'running') {
            const dx = b.x - x, dz = b.z - z, d = Math.hypot(dx, dz), stepLen = speed * STEP_DT;
            const nx = d <= stepLen ? b.x : x + dx / d * stepLen, nz = d <= stepLen ? b.z : z + dz / d * stepLen;
            out.push(...run.step(STEP_DT, { ax: x, az: z, bx: nx, bz: nz, y }));
            x = nx; z = nz;
            if (d <= stepLen) break;
        }
    }
    return out;
}

const memory = (): KeyValue & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
};

describe('the Festival Dash course', () => {
    it('is a loop of ten gates, each facing on toward the next', () => {
        expect(C.gates.length).toBe(10);
        C.gates.forEach((g, i) => {
            expect(Math.hypot(g.nx, g.nz)).toBeCloseTo(1, 6);
            const n = C.gates[(i + 1) % C.gates.length]!;
            // the next gate is ahead of this one
            expect((n.x - g.x) * g.nx + (n.z - g.z) * g.nz).toBeGreaterThan(5);
        });
    });

    it('stays on the plaza: every gate inside the ring road, well inside the bounds', () => {
        for (const g of C.gates) {
            const r = Math.hypot(g.x - PLAZA.x, g.z - PLAZA.z);
            // the middle on the plaza's paving; the ends may reach over the kerb, never across the road
            expect(r).toBeLessThanOrEqual(RING.inner - 3);
            expect(r + g.half).toBeLessThanOrEqual(RING.inner + 1.5);
            expect(r).toBeLessThan(C.bounds.r - 20);
        }
    });

    it('is a short lap: about half a minute at a run', () => {
        const len = courseLength(C);
        expect(len).toBeGreaterThan(380);
        expect(len).toBeLessThan(650);
        expect(len / (WALK * SPRINT)).toBeLessThan(30);
    });

    it('starts off the spawn pad\'s line of sight: behind you as you spawn facing the fountain', () => {
        const s = C.gates[0]!;
        const look = { x: PLAZA.x - SPAWN_AT.x, z: PLAZA.z - SPAWN_AT.z }, to = { x: s.x - SPAWN_AT.x, z: s.z - SPAWN_AT.z };
        const cos = (look.x * to.x + look.z * to.z) / Math.hypot(look.x, look.z) / Math.hypot(to.x, to.z);
        expect(cos).toBeLessThan(0);
        expect(Math.hypot(to.x, to.z)).toBeGreaterThan(40);
    });

    it('puts you just behind the start line, facing through it', () => {
        const s = C.gates[0]!, st = C.start;
        const behind = (st.x - s.x) * s.nx + (st.z - s.z) * s.nz;
        expect(behind).toBeLessThan(-2);
        expect(behind).toBeGreaterThan(-5);
        // the camera's forward for that yaw is (-sin, -cos)
        expect(-Math.sin(st.yaw)).toBeCloseTo(s.nx, 6);
        expect(-Math.cos(st.yaw)).toBeCloseTo(s.nz, 6);
    });

    it('guides round the promenade between its gates, straight across the middle of the plaza', () => {
        const prom = guidePath(C, 0, 1);
        expect(prom.length).toBeGreaterThan(10);
        for (const q of prom) expect(Math.abs(Math.hypot(q.x - PLAZA.x, q.z - PLAZA.z) - 80.6)).toBeLessThan(0.01);
        // the arc runs the short way, from near the arch to near the north crossing
        const a = C.gates[0]!, b = C.gates[1]!, first = prom[0]!, last = prom[prom.length - 1]!;
        expect(Math.hypot(first.x - a.x, first.z - a.z)).toBeLessThan(2);
        expect(Math.hypot(last.x - b.x, last.z - b.z)).toBeLessThan(2);
        expect(guidePath(C, 2, 3)).toEqual([{ x: C.gates[2]!.x, z: C.gates[2]!.z }, { x: C.gates[3]!.x, z: C.gates[3]!.z }]);
        // the last leg, east crossing back to the arch, is round the promenade too
        expect(guidePath(C, 9, 0).length).toBeGreaterThan(10);
    });

    it('makeGates squares a gate to the line from the gate before to the gate after', () => {
        const g = makeGates([{ at: { x: 0, z: 0 }, half: 2, label: 'a' }, { at: { x: 10, z: 0 }, half: 2, label: 'b' }, { at: { x: 10, z: 10 }, half: 2, label: 'c' }]);
        expect(g[1]!.nx).toBeCloseTo(Math.SQRT1_2); expect(g[1]!.nz).toBeCloseTo(Math.SQRT1_2);
    });
});

describe('crossing a gate', () => {
    const g: Gate = { x: 0, z: 0, nx: 1, nz: 0, half: 4, label: 'g' };
    it('counts going forward through it, within its width', () => {
        expect(crossedGate(g, -1, 0, 1, 0)).toBe(true);
        expect(crossedGate(g, -1, 3.9, 1, 3.9)).toBe(true);
        expect(crossedGate(g, -1, 4 + GATE_SLACK - 0.01, 1, 4 + GATE_SLACK - 0.01)).toBe(true);
        expect(gateCross(g, -1, 0, 3, 0)).toBeCloseTo(0.25);
    });
    it('not backwards, not beside it, not over it', () => {
        expect(crossedGate(g, 1, 0, -1, 0)).toBe(false);
        expect(crossedGate(g, -1, 6, 1, 6)).toBe(false);
        expect(crossedGate(g, -1, 0, 1, 0, GATE_TOP + 0.1)).toBe(false);
        // a hop at full skip-chain height still counts
        expect(crossedGate(g, -1, 0, 1, 0, 9.5)).toBe(true);
    });
    it('counts once: from on the line forward, but not along it or back to it', () => {
        expect(crossedGate(g, 0, 0, 1, 0)).toBe(true);
        expect(crossedGate(g, 0, 0, 0, 1)).toBe(false);
        expect(crossedGate(g, 1, 0, 0, 0)).toBe(false);
    });
});

describe('a run', () => {
    it('counts 3, 2, 1, then go, and the clock starts from the moment of go', () => {
        const r = new TrialRun(C);
        r.start(null);
        expect(r.phase).toBe('countdown');
        const ev: RunEvent[] = [];
        const s = C.start, still = { ax: s.x, az: s.z, bx: s.x, bz: s.z, y: 0 };
        let steps = 0;
        while (r.phase === 'countdown') { ev.push(...r.step(STEP_DT, still)); steps++; }
        expect(ev.filter((e) => e.kind === 'beat').map((e) => (e as { n: number }).n)).toEqual([2, 1]);
        expect(ev[ev.length - 1]).toEqual({ kind: 'go' });
        expect(steps * STEP_DT).toBeCloseTo(BEATS * BEAT_S, 1);
        expect(r.t).toBeGreaterThanOrEqual(0);
        expect(r.t).toBeLessThan(STEP_DT);
    });

    it('a lap through every gate finishes, with a split at each gate and a first best', () => {
        const r = new TrialRun(C);
        r.start(null);
        const speed = WALK * SPRINT, ev = runAlong(r, lap(C), speed);
        expect(r.phase).toBe('finished');
        const gates = ev.filter((e) => e.kind === 'gate') as Extract<RunEvent, { kind: 'gate' }>[];
        expect(gates.map((g) => g.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        expect(gates.every((g) => g.delta === null)).toBe(true);
        const fin = ev.find((e) => e.kind === 'finish') as Extract<RunEvent, { kind: 'finish' }>;
        expect(fin.result.newBest).toBe(true);
        expect(fin.result.prev).toBeNull();
        expect(fin.result.splits).toHaveLength(10);
        for (let i = 1; i < 10; i++) expect(fin.result.splits[i]!).toBeGreaterThan(fin.result.splits[i - 1]!);
        expect(fin.result.time).toBe(fin.result.splits[9]);
        // about the length of the lap at that speed (from the start spot, through the middles)
        const len = lap(C).reduce((d, p, i, a) => (i ? d + Math.hypot(p.x - a[i - 1]!.x, p.z - a[i - 1]!.z) : 0), 0);
        expect(fin.result.time).toBeGreaterThan((len - 4) / speed - 0.2);
        expect(fin.result.time).toBeLessThan(len / speed + 0.1);
    });

    it('a gate missed out stops you there: later gates don\'t count until you go back for it', () => {
        const r = new TrialRun(C);
        r.start(null);
        runAlong(r, lap(C, { skip: 6 }), 25);
        expect(r.phase).toBe('running');
        expect(r.next).toBe(6);
        expect(r.splits).toHaveLength(5);
    });

    it('against a best: splits ahead or behind, and a new best only when faster', () => {
        const r = new TrialRun(C);
        r.start(null);
        runAlong(r, lap(C), 22);
        const best: BestRecord = { time: r.result!.time, splits: r.result!.splits, at: 1 };
        // slower
        r.start(best);
        let ev = runAlong(r, lap(C), 20);
        let gates = ev.filter((e) => e.kind === 'gate') as Extract<RunEvent, { kind: 'gate' }>[];
        expect(gates.every((g) => g.delta !== null && g.delta > 0)).toBe(true);
        expect(r.result!.newBest).toBe(false);
        expect(r.result!.prev).toBe(best.time);
        // faster
        r.start(best);
        ev = runAlong(r, lap(C), 25);
        gates = ev.filter((e) => e.kind === 'gate') as Extract<RunEvent, { kind: 'gate' }>[];
        expect(gates.every((g) => g.delta !== null && g.delta < 0)).toBe(true);
        expect(r.result!.newBest).toBe(true);
        expect(r.result!.time).toBeLessThan(best.time);
    });

    it('with powers on it finishes but never counts as a best', () => {
        const r = new TrialRun(C);
        r.start(null);
        runAlong(r, lap(C).slice(0, 3), 22);
        r.assist();
        runAlong(r, lap(C).slice(2), 22);
        expect(r.phase).toBe('finished');
        expect(r.result!.assisted).toBe(true);
        expect(r.result!.newBest).toBe(false);
    });

    it('counts the chained hops of skip chains, only while racing', () => {
        const r = new TrialRun(C);
        r.hop(2);
        r.start(null);
        r.hop(3);
        expect(r.skips).toBe(0);
        const s = C.start;
        while (r.phase === 'countdown') r.step(STEP_DT, { ax: s.x, az: s.z, bx: s.x, bz: s.z, y: 0 });
        r.hop(1); r.hop(2); r.hop(3); r.hop(1); r.hop(2);
        expect(r.skips).toBe(3);
    });

    it('is called off when you leave the plaza or run out of time', () => {
        const r = new TrialRun(C);
        r.start(null);
        const ev = runAlong(r, [C.start, { x: C.start.x + 200, z: C.start.z }], 30);
        expect(ev[ev.length - 1]).toEqual({ kind: 'abort', reason: 'left' });
        expect(r.phase).toBe('idle');
        r.start(null);
        const s = C.start;
        const still = { ax: s.x, az: s.z, bx: s.x, bz: s.z, y: 0 };
        let last: RunEvent | undefined;
        for (let i = 0; i < (C.limit + 3) * 60 && r.phase !== 'idle'; i++) { const e = r.step(STEP_DT, still); if (e.length) last = e[e.length - 1]; }
        expect(last).toEqual({ kind: 'abort', reason: 'timeout' });
    });

    it('abort only stops a run that is going, and start over begins afresh', () => {
        const r = new TrialRun(C);
        expect(r.abort('quit')).toBeNull();
        r.start(null);
        expect(r.abort('vehicle')).toEqual({ kind: 'abort', reason: 'vehicle' });
        expect(r.active).toBe(false);
        r.start(null);
        runAlong(r, lap(C).slice(0, 4), 22);
        expect(r.next).toBeGreaterThan(1);
        r.start(null);
        expect(r.next).toBe(1);
        expect(r.splits).toEqual([]);
        expect(r.t).toBe(0);
        expect(endText('vehicle')).toMatch(/cancelled/i);
    });

    it('a best from an older layout (wrong number of splits) still gives a time to beat, without splits', () => {
        const r = new TrialRun(C);
        r.start({ time: 40, splits: [1, 2, 3], at: 0 });
        const ev = runAlong(r, lap(C), 22);
        const gates = ev.filter((e) => e.kind === 'gate') as Extract<RunEvent, { kind: 'gate' }>[];
        expect(gates.every((g) => g.delta === null)).toBe(true);
        expect(r.result!.prev).toBe(40);
    });
});

describe('the best, kept in this browser', () => {
    const rec = (): BestRecord => {
        const r = new TrialRun(C);
        r.start(null);
        runAlong(r, lap(C), 22);
        return { time: r.result!.time, splits: r.result!.splits, at: 123 };
    };

    it('saves and loads back', () => {
        const kv = memory(), b = rec();
        expect(loadBest(C, kv)).toBeNull();
        expect(saveBest(C, b, kv)).toBe(true);
        expect(kv.data.has(bestKey(C))).toBe(true);
        expect(loadBest(C, kv)).toEqual(b);
    });

    it('ignores what doesn\'t make sense, and storage that throws', () => {
        const kv = memory(), b = rec(), k = bestKey(C);
        kv.data.set(k, '{nope'); expect(loadBest(C, kv)).toBeNull();
        kv.data.set(k, JSON.stringify({ ...b, splits: b.splits.slice(1) })); expect(loadBest(C, kv)).toBeNull();
        kv.data.set(k, JSON.stringify({ ...b, time: -1 })); expect(loadBest(C, kv)).toBeNull();
        kv.data.set(k, JSON.stringify({ ...b, time: C.limit + 1 })); expect(loadBest(C, kv)).toBeNull();
        kv.data.set(k, JSON.stringify({ ...b, splits: [...b.splits].reverse() })); expect(loadBest(C, kv)).toBeNull();
        kv.data.set(k, JSON.stringify({ ...b, time: b.time + 1 })); expect(loadBest(C, kv)).toBeNull();
        const bad: KeyValue = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
        expect(loadBest(C, bad)).toBeNull();
        expect(saveBest(C, b, bad)).toBe(false);
        expect(loadBest(C, null)).toBeNull();
    });
});

describe('times on the HUD', () => {
    it('shows hundredths, cut off, with minutes past a minute', () => {
        expect(fmtTime(27.431)).toBe('27.43');
        expect(fmtTime(27.439)).toBe('27.43');
        expect(fmtTime(5)).toBe('5.00');
        expect(fmtTime(83.2)).toBe('1:23.20');
        expect(fmtTime(60)).toBe('1:00.00');
        expect(fmtTime(-1)).toBe('0.00');
        expect(fmtDelta(-0.42)).toBe('-0.42');
        expect(fmtDelta(1.05)).toBe('+1.05');
    });
});
