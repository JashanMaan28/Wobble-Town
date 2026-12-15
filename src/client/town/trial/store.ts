// What the Festival Dash HUD (ui/hud/Trial.tsx) draws. The town's trial (trial.ts) writes it; the UI only reads it
// and calls the two buttons in trialControls.

import { createStore } from 'zustand/vanilla';
import type { RunResult } from './run';

/** where the next gate is on the screen: a marker over it, or an arrow at the screen's edge pointing to it */
export interface GateMarker {
    /** CSS pixels from the top left of the game canvas (clamped to the edge when it's off screen) */
    x: number; y: number;
    /** on screen (a marker) or not (an arrow at the edge) */
    on: boolean;
    /** the arrow's direction, radians clockwise from up */
    ang: number;
    /** studs to it */
    dist: number;
    /** it's the finish line */
    finish: boolean;
    /** its number on the course (1..), 0 for the finish */
    n: number;
}

/** a split flashed as you pass a gate: how far ahead (-) or behind (+) your best you were there */
export interface SplitFlash { id: number; index: number; delta: number | null }

export interface TrialHud {
    /** near: not racing, but standing by the start arch (the start card shows) */
    phase: 'idle' | 'near' | 'countdown' | 'running' | 'finished';
    name: string;
    /** the countdown's number (3, 2, 1) */
    count: number;
    /** the clock, seconds */
    t: number;
    /** gates passed, and how many there are to pass (the finish counts as the last one) */
    passed: number; total: number;
    /** the label of the gate you're heading for */
    label: string;
    split: SplitFlash | null;
    best: number | null;
    result: RunResult | null;
    marker: GateMarker | null;
    /** admin powers are changing how you move: the run won't be saved as a best */
    assisted: boolean;
}

export const trialStore = createStore<TrialHud>(() => ({
    phase: 'idle', name: 'Festival Dash', count: 0, t: 0, passed: 0, total: 0, label: '', split: null, best: null, result: null, marker: null, assisted: false,
}));

/** the HUD's buttons; the trial sets these when the town is built */
export const trialControls = {
    retry: (): void => {},
    quit: (): void => {},
};

/** set some fields, touching the store only if one really changed (shallow) */
export function setTrial(patch: Partial<TrialHud>): void {
    const s = trialStore.getState();
    for (const k in patch) {
        const key = k as keyof TrialHud;
        if (s[key] !== patch[key] && !sameMarker(s[key], patch[key])) { trialStore.setState(patch); return; }
    }
}

function sameMarker(a: unknown, b: unknown): boolean {
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const x = a as GateMarker, y = b as GateMarker;
    return 'ang' in x && 'ang' in y && x.x === y.x && x.y === y.y && x.on === y.on && x.ang === y.ang && x.dist === y.dist && x.finish === y.finish && x.n === y.n;
}
