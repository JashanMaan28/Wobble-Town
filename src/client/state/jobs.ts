// Jobs around town (shared/jobs.ts): the job board, my shift and what it paid. The World runs the shift: it picks the
// stops and counts each one when it sees me standing there. This store keeps what it last said, and a light timer
// tells it when I've reached the next stop. A finished shift pays Gold Chips and Wobble Pass XP.

import { createStore } from 'zustand/vanilla';
import type { NetClient } from '../net/types';
import type { JobId, JobShift } from '../../shared/jobs';
import { toast } from './hud';
import { reloadCredits } from './credits';

export interface JobState {
    /** the job board is open */
    board: boolean;
    shift: JobShift | null;
    /** shifts I can still be paid for today (null: not asked yet) */
    left: number | null;
    /** the last shift paid, for the tracker's celebration (n counts up each time) */
    paid: { j: JobId; chips: number; xp: number; n: number } | null;
}

export const jobStore = createStore<JobState>(() => ({ board: false, shift: null, left: null, paid: null }));

let net: NetClient | null = null;
/** where I am in town (y at my feet), from the app (null when I'm not walking around town) */
let whereAmI: (() => { x: number; y: number; z: number } | null) | null = null;
/** where I am in town, for the arrow to my next stop (town/jobs.ts) */
export const myJobPlace = (): { x: number; y: number; z: number } | null => whereAmI?.() ?? null;
/** listeners for a paid shift (the Wobble Pass adds the XP) */
const onPaid = new Set<(xp: number) => void>();

export const openJobBoard = (): void => jobStore.setState({ board: true });
export const closeJobBoard = (): void => jobStore.setState({ board: false });
export const onJobPaid = (f: (xp: number) => void): (() => void) => { onPaid.add(f); return () => onPaid.delete(f); };

export function startJob(j: JobId): void {
    if (!net || net.status !== 'on') { toast('You need to be online to work'); return; }
    net.job({ k: 'start', j });
    jobStore.setState({ board: false });
}

export function quitJob(): void {
    net?.job({ k: 'quit' });
    jobStore.setState({ shift: null });
}

/** app wiring: listen to the World, and check every so often whether I'm standing at the next stop */
export function bindJobs(n: NetClient, where: () => { x: number; y: number; z: number } | null): () => void {
    net = n; whereAmI = where;
    const offs = [
        n.on('job', (m) => {
            if (m.t === 'jobpay') {
                const s = jobStore.getState();
                jobStore.setState({ shift: null, left: m.left, paid: { j: m.j, chips: m.chips, xp: m.xp, n: (s.paid?.n ?? 0) + 1 } });
                void reloadCredits();
                for (const f of onPaid) f(m.xp);
                return;
            }
            jobStore.setState({ shift: m.s, ...(m.left !== undefined ? { left: m.left } : {}) });
            if (m.e) toast(m.e, 3000);
        }),
        n.on('status', (st) => { if (st !== 'on') jobStore.setState({ shift: null }); }),
    ];
    // reaching a stop: tell the World (at most every 0.6 s per stop; it checks for itself)
    let sentI = -1, sentT = 0;
    const timer = setInterval(() => {
        const s = jobStore.getState().shift;
        if (!s || s.i >= s.stops.length) { sentI = -1; return; }
        const at = whereAmI?.(), stop = s.stops[s.i]!;
        if (!at || Math.hypot(at.x - stop.x, at.z - stop.z) > stop.r) return;
        const now = performance.now();
        if (sentI === s.i && now - sentT < 600) return;
        sentI = s.i; sentT = now;
        net?.job({ k: 'hit', i: s.i });
    }, 150);
    return () => { clearInterval(timer); offs.forEach((f) => f()); };
}

/** how far I am from the stop I'm on (metres), or null */
export function distToStop(): number | null {
    const s = jobStore.getState().shift, at = whereAmI?.();
    if (!s || !at || s.i >= s.stops.length) return null;
    const stop = s.stops[s.i]!;
    return Math.max(0, Math.hypot(at.x - stop.x, at.z - stop.z) - stop.r);
}
